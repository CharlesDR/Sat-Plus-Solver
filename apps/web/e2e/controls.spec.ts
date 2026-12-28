/**
 * M6 acceptance (docs/archive/PLAN.md) in the factory view: several targets, a
 * single alternate turned on and used, the max-tier filter, resource limits
 * below usage (A33), and settings that inherit the world defaults.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addFactory, openFactory } from './helpers';

/** The plan's recipe names, without the "(alternate · …)" mark an alternate's cell carries (DF-10). */
const recipeNames = async (page: Page) =>
  (
    await page
      .locator('[data-testid=plan] table[aria-label=Recipes] tbody tr td:first-child')
      .allTextContents()
  ).map((t) => t.replace(/ \(alternate[^)]*\)$/, ''));

async function plan(page: Page, item: string, rate: string) {
  await openFactory(page);
  await page.getByLabel('Per minute').fill(rate);
  await page.getByLabel('Target item').fill(item);
  await expect(page.getByTestId('plan-status')).toContainText('Status: ok');
}

/**
 * Waits for the plan of the latest edit. A re-solve with alternates on and two
 * objectives can take longer than the default 5 s on a busy CI runner.
 */
async function settled(page: Page) {
  await expect(page.locator('[aria-busy=true]')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByTestId('plan')).toBeVisible();
}

test('several targets are planned together', async ({ page }) => {
  await plan(page, 'Iron Plate', '60');
  await page.getByRole('button', { name: 'Add target' }).click();
  // A new target asks for its rate: Kept, then For links, both blank.
  const row = page.locator('.targets .row').nth(1);
  await expect(row.locator('input[type=number]')).toHaveCount(2);
  await expect(row.locator('label:has(input[type=number])')).toHaveText([
    /^Kept 2/,
    /^For links per minute 2/,
  ]);
  await expect(page.getByLabel('Per minute 2')).toHaveValue('');
  await page.getByLabel('Target item 2').fill('Iron Rod');
  await page.getByLabel('Per minute 2').fill('30');
  await settled(page);
  const targets = page.locator('[data-testid=plan] table[aria-label=Targets] tbody tr');
  await expect(targets).toHaveText([/Iron Plate\s*60/, /Iron Rod\s*30/]);

  await page.getByRole('button', { name: 'Remove target 2' }).click();
  await settled(page);
  await expect(targets).toHaveText([/Iron Plate\s*60/]);
});

test('an alternate turned on is used when better; the tier filter takes it away', async ({
  page,
}) => {
  await plan(page, 'Reinforced Iron Plate', '10');
  expect(await recipeNames(page)).not.toContain('Stitched Iron Plate');
  // The objective value is a tooltip on the status (UX-7).
  const objective = page.getByTestId('plan-status').locator('[title^="Objective"]');
  const before = await objective.getAttribute('title');

  await page.locator('summary', { hasText: 'Recipes' }).click();
  await page.getByLabel('Search recipes').fill('stitched iron plate');
  const toggle = page.getByRole('checkbox', { name: 'Stitched Iron Plate' });
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await settled(page);
  expect(await recipeNames(page)).toContain('Stitched Iron Plate');
  await expect(objective).not.toHaveAttribute('title', before!);

  // The plan's alternates: a badge on the row, and a chip that lists only them (DF-10).
  const recipes = page.locator('[data-testid=plan] table[aria-label=Recipes]');
  await expect(
    recipes.getByRole('row', { name: /^Stitched Iron Plate/ }).locator('.badge'),
  ).toHaveText(/^alternate/);
  const chip = page.getByRole('button', { name: 'Alternates (1)' });
  await expect(chip).toHaveAttribute('aria-pressed', 'false');
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  expect(await recipeNames(page)).toEqual(['Stitched Iron Plate']);
  await chip.click();
  expect((await recipeNames(page)).length).toBeGreaterThan(1);

  // Stitched Iron Plate is tier 2-1: a T1 limit leaves it out even though it is on.
  await page.getByLabel('Max tier').selectOption('T1');
  await settled(page);
  expect(await recipeNames(page)).not.toContain('Stitched Iron Plate');
  // No alternate left: the chip stays, greyed (DF-10).
  await expect(page.getByRole('button', { name: 'Alternates (0)' })).toBeDisabled();
  await expect(toggle).toBeDisabled();
  await expect(page.getByText('above max tier')).toBeVisible();

  // The Target picker says what the limit leaves out (R2), and names the
  // tier a search's only matches need.
  await expect(page.getByTestId('hidden-by-tier')).toHaveText(
    /^\d+ items need a higher Max tier than T1 and aren’t listed\.$/,
  );
  const target = page.getByLabel('Target item', { exact: true });
  await target.fill('TITAN Fra');
  await expect(page.getByTestId('above-tier')).toHaveText(
    /^Needs a higher Max tier than T1: TITAN Frame \(T\d+\)\.$/,
  );
  await target.fill('Iron Pl');
  await expect(page.getByTestId('above-tier')).toHaveCount(0);
});

test('a resource limit below usage gives the infeasibility diagnostic', async ({ page }) => {
  await plan(page, 'Iron Plate', '60');
  await page.locator('summary', { hasText: 'Resources' }).click();
  const limits = page.getByRole('table', { name: 'Resource limits' });
  // One row per resource; Water only turns on and off.
  await expect(limits.getByRole('row', { name: /Water/ }).getByRole('spinbutton')).toHaveCount(0);
  await expect(limits.getByRole('row', { name: /Water/ })).toContainText('unlimited');

  // Limit every node-limited resource to 1/min.
  for (const max of await limits.getByRole('spinbutton').all()) await max.fill('1');
  await settled(page);
  await expect(page.getByTestId('plan-status')).toContainText('Status: infeasible');
  await expect(page.locator('.diagnostics')).toContainText(/Infeasible: needs .* than its limit/);

  // Turned off, a resource reports what the plan would need of it.
  for (const use of await limits.getByRole('checkbox').all()) await use.uncheck();
  await settled(page);
  await expect(page.locator('.diagnostics')).toContainText(/which is turned off/);
  await expect(page.locator('summary', { hasText: 'Resources' })).toContainText(/\d+ off/);

  await page.getByRole('button', { name: 'Clear limits' }).click();
  await settled(page);
  await expect(page.getByTestId('plan-status')).toContainText('Status: ok');
  await expect(page.locator('summary', { hasText: 'Resources' })).toContainText(
    'all on, no limits',
  );
});

test('settings inherit the world defaults until the factory overrides them', async ({ page }) => {
  await plan(page, 'Iron Plate', '60');
  const alternates = page.getByLabel('All alternate recipes');
  const setting = page.locator('[data-setting=alternates]');
  await expect(alternates).not.toBeChecked();
  await expect(setting.getByText('world default')).toBeVisible();

  // World scope: turning alternates on reaches the factory, which inherits it.
  const scope = page.getByLabel('Settings apply to');
  await scope.selectOption('World defaults (all factories)');
  await alternates.check();
  await scope.selectOption('This factory');
  await expect(alternates).toBeChecked();
  await expect(setting.getByText('world default')).toBeVisible();

  // A factory override, then back to the default.
  await alternates.uncheck();
  await expect(setting.getByRole('button', { name: /Use the world default/ })).toBeVisible();
  await setting.getByRole('button', { name: /Use the world default/ }).click();
  await expect(alternates).toBeChecked();

  // Objective stack and a clamped tolerance.
  await page.getByLabel('Add objective').selectOption('machines');
  await expect(page.getByRole('list', { name: 'Objective stack' }).locator('li')).toHaveCount(2);
  // Tolerance sits in the Advanced subpanel, closed on load (UX-5).
  await page.locator('details.advanced > summary').click();
  const tolerance = page.getByLabel('Tolerance (%)');
  await tolerance.fill('500');
  await tolerance.press('Enter');
  await expect(tolerance).toHaveValue('90');
  await settled(page);
  await expect(page.getByTestId('plan-status')).toContainText('Status: ok');
});

test('a new factory starts on scarcity-weighted resources, first in the list', async ({ page }) => {
  await page.goto('/');
  await addFactory(page, 'Fresh');
  await page.getByRole('button', { name: 'Open Fresh', exact: true }).click();
  const stack = page.getByRole('list', { name: 'Objective stack' }).locator('li');
  await expect(stack).toHaveCount(1);
  await expect(stack.first()).toContainText('Scarcity-weighted resources');
  // Scarcity is in the stack, so the add list starts with the next one; remove it to see it first.
  await page.getByLabel('Add objective').selectOption('resources');
  await page.getByRole('button', { name: 'Remove Scarcity-weighted resources' }).click();
  await expect(page.getByLabel('Add objective').locator('option').nth(1)).toHaveText(
    'Scarcity-weighted resources',
  );
});

test('Objectives fold like the other sections; target labels head their columns (DF-8, DF-9)', async ({
  page,
}) => {
  await plan(page, 'Iron Plate', '60');
  const summary = page.locator('details.settings > summary');
  await expect(summary).toHaveText('Objectives and options (Scarcity)');
  await expect(page.getByLabel('Add objective')).toBeVisible();
  await summary.click();
  await expect(page.getByLabel('Add objective')).toBeHidden();
  // The closed state is remembered, as Advanced's is.
  expect(await page.evaluate(() => localStorage.getItem('sps:pref:open:objectives:active'))).toBe(
    'closed',
  );
  await summary.click();
  await page.getByLabel('Add objective').selectOption('power');
  await expect(page.locator('details.settings > summary')).toHaveText(
    'Objectives and options (Scarcity, then Power)',
  );

  // A second target's labels are for screen readers only; its fields keep their names.
  await page.getByRole('button', { name: 'Add target' }).click();
  await page.getByLabel('Target item 2').fill('Iron Rod');
  const rows = page.locator('fieldset.targets .row');
  await expect(rows.nth(0).getByText('Target item', { exact: true })).toBeVisible();
  await expect(rows.nth(1).locator('label > span.visually-hidden')).toHaveCount(3);
  const [first, second] = [await rows.nth(0).boundingBox(), await rows.nth(1).boundingBox()];
  // The second row is only its fields: about half the first row's height.
  expect(second!.height).toBeLessThan(first!.height * 0.7);
});
