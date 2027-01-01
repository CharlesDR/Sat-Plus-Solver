"""Say whether a merged PR (or a commit on main) is live on GitHub Pages, waiting for the deploy if it is running.

usage: pnpm check-live [<PR number> | <commit>] [--wait MINUTES]   (default: main's newest commit, 15 minutes)

It reads GitHub through `gh api`: the PR's merge commit, the CI runs on main and the github-pages deployments.
A commit is live once a successful deployment's commit contains it (CI cancels a run when a newer merge
starts, so the deploy that carries a merge can be a later one). It exits 0 when live, 1 when not (a failed
or cancelled run with nothing newer, or still waiting when the time is up), 2 when the PR isn't merged.
"""
import argparse, json, re, subprocess, sys, time

a = argparse.ArgumentParser(description=__doc__.split('\n')[0])
a.add_argument('target', nargs='?')
a.add_argument('--wait', type=float, default=15)
A = a.parse_args()
url = subprocess.run(['git', 'remote', 'get-url', 'origin'], capture_output=True, text=True).stdout
m = re.search(r'github\.com[:/]([^/]+)/([^/.\s]+)', url) or re.search(r'/git/([^/]+)/([^/.\s]+)', url)
if not m: sys.exit(f'no GitHub repository in the origin remote: {url.strip()}')
REPO = f'{m[1]}/{m[2]}'


def gh(path):
    p = subprocess.run(['gh', 'api', f'repos/{REPO}/{path}'], capture_output=True, text=True)
    if p.returncode: raise RuntimeError(p.stderr.strip() or p.stdout.strip())
    return json.loads(p.stdout)


def contains(newer, sha):
    if newer.startswith(sha) or sha.startswith(newer): return True
    try: return gh(f'compare/{sha}...{newer}')['status'] in ('ahead', 'identical')
    except RuntimeError: return False


t = A.target
if t and t.isdigit():
    pr = gh(f'pulls/{t}')
    if not pr.get('merged'): print(f'PR {t} is not merged'); sys.exit(2)
    sha, what = pr['merge_commit_sha'], f'PR {t}'
else:
    sha = gh(f'commits/{t or "main"}')['sha']; what = f'commit {sha[:7]}'

deadline = time.time() + A.wait * 60
while True:
    for d in gh('deployments?environment=github-pages&per_page=10'):
        if not contains(d['sha'], sha): continue
        st = gh(f"deployments/{d['id']}/statuses?per_page=1")
        if st and st[0]['state'] == 'success':
            print(f"{what} is live: deployed in {d['sha'][:7]} at {st[0]['created_at']}" + (f" ({st[0]['environment_url']})" if st[0].get('environment_url') else ''))
            sys.exit(0)
    runs = [r for r in gh('actions/runs?branch=main&event=push&per_page=10')['workflow_runs'] if contains(r['head_sha'], sha)]
    running = [r for r in runs if r['status'] != 'completed']
    if not running:
        done = sorted(runs, key=lambda r: r['created_at'])[-1:] if runs else []
        why = f"its last run {done[0]['html_url']} ended {done[0]['conclusion']}" if done else 'no CI run on main contains it yet'
        if not done or time.time() > deadline: print(f'{what} is not live: {why}'); sys.exit(1)
        if done[0]['conclusion'] not in (None, 'success'): print(f'{what} is not live: {why}'); sys.exit(1)
    if time.time() > deadline: print(f"{what} is not live yet: {running[0]['name']} is still {running[0]['status']} ({running[0]['html_url']})"); sys.exit(1)
    time.sleep(30)
