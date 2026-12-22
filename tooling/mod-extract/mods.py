"""The installed mods folder: where it is, what is in it, and its DataForge patches."""
import glob, os, sys

def mods_root(path):
    """The folder holding `GameFeatures/`: `path` itself or a folder below it (2026.4.842 added `Windows/`)."""
    found = sorted(d for d in [path] + glob.glob(path + '/*') + glob.glob(path + '/*/*') if os.path.isdir(d + '/GameFeatures'))
    if len(found) != 1: sys.exit(f'{path}: expected one folder with GameFeatures/, found {found}')
    return found[0]

def installed(root):
    """Names of the mods in the zip, from their .uplugin files."""
    return sorted(os.path.basename(f)[:-len('.uplugin')] for f in glob.glob(root + '/**/*.uplugin', recursive=True))

def patch_properties(patch):
    """A cdo patch's `properties:` as (path, value) pairs: a list of path/value, or since 2026.4.842 a map."""
    props = patch.get('properties') or []
    if isinstance(props, dict): return list(props.items())
    return [(p.get('path'), p.get('value')) for p in props]
