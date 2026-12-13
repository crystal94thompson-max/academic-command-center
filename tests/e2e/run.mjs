/**
 * End-to-end checks for Phases 1–6: navigation, responsiveness, accessibility
 * (axe-core, WCAG 2.1 AA), keyboard use and data persistence.
 *
 * Usage: npm run build && npm run preview (in another terminal) && npm run test:e2e
 * BASE_URL defaults to http://localhost:4173.
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const BASE = process.env.BASE_URL ?? 'http://localhost:4173';
const SHOTS = path.join(here, 'screenshots');
mkdirSync(SHOTS, { recursive: true });

const MODULES = [
  ['/', 'Academic Dashboard'],
  ['/calendar', 'Academic Calendar'],
  ['/courses', 'Course Manager'],
  ['/assignments', 'Assignment Tracker'],
  ['/schedule', 'Weekly Schedule'],
  ['/grades', 'Grade Tracker'],
  ['/study', 'Study Center'],
  ['/exams', 'Exam Planner'],
  ['/resources', 'Academic Resources'],
  ['/goals', 'Academic Goals'],
  ['/automation', 'Automation Center'],
  ['/settings', 'Settings'],
];

let passed = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`  ✗ ${name}\n    ${String(e?.message ?? e).split('\n').join('\n    ')}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function axe(page, label) {
  await page.addScriptTag({ content: axeSource });
  const res = await page.evaluate(async () =>
    // eslint-disable-next-line no-undef
    axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] } }),
  );
  const bad = res.violations;
  assert(
    bad.length === 0,
    `${label}: ${bad.map((v) => `${v.id} [${v.impact}] ×${v.nodes.length}: ${v.nodes[0].target.join(' ')} — ${v.nodes[0].failureSummary}`).join('\n')}`,
  );
}

async function noHorizontalScroll(page, label) {
  const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  assert(sw <= iw, `${label}: page is ${sw}px wide in a ${iw}px viewport`);
}

const browser = await chromium.launch();

async function freshContext(viewport = { width: 1280, height: 860 }) {
  // bypassCSP only so the test can inject axe-core; the app itself runs under its strict CSP.
  const ctx = await browser.newContext({ viewport, acceptDownloads: true, bypassCSP: true });
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector('h1');
  return { ctx, page, errors };
}

console.log('Navigation');
{
  const { ctx, page, errors } = await freshContext();
  await test('dashboard loads with a single next step', async () => {
    assert((await page.locator('h1').count()) === 1, 'expected exactly one h1');
    assert(await page.getByRole('link', { name: 'Set up my school' }).isVisible(), 'next-step action missing');
  });
  await test('sidebar shows all 12 modules in the fixed order', async () => {
    const labels = await page.locator('aside nav .nav-link').allInnerTexts();
    assert(JSON.stringify(labels.map((s) => s.trim())) === JSON.stringify(MODULES.map((m) => m[1])), `got ${labels.join(', ')}`);
  });
  for (const [route, label] of MODULES) {
    await test(`navigates to ${label}, marks it current and focuses its heading`, async () => {
      await page.locator('aside nav').getByRole('link', { name: label, exact: true }).click();
      await page.waitForFunction((r) => location.hash === `#${r}`, route);
      await page
        .waitForFunction((l) => document.querySelector('aside nav [aria-current="page"]')?.textContent?.trim() === l, label, { timeout: 3000 })
        .catch(async () => assert(false, `aria-current on "${await page.locator('aside nav [aria-current="page"]').innerText()}"`));
      await page.waitForFunction((l) => document.title.startsWith(l), label, { timeout: 3000 }).catch(() => {});
      if (route !== '/' && route !== '/settings') assert((await page.locator('h1').innerText()) === label, 'wrong heading');
      if (route !== '/') {
        const focused = await page.evaluate(() => document.activeElement?.hasAttribute('data-page-heading'));
        assert(focused, 'focus did not move to the page heading');
      }
      assert((await page.title()).startsWith(label), `document title is "${await page.title()}"`);
    });
  }
  await test('unknown routes show a calm not-found page', async () => {
    await page.goto(`${BASE}/#/nope`);
    assert((await page.locator('h1').innerText()).includes('isn’t here'), 'no not-found heading');
  });
  await test('first Tab reaches the skip link', async () => {
    await page.goto(BASE);
    await page.waitForSelector('h1');
    await page.keyboard.press('Tab');
    assert((await page.evaluate(() => document.activeElement?.textContent)) === 'Skip to main content', 'skip link not first');
    await page.keyboard.press('Enter');
    assert((await page.evaluate(() => document.activeElement?.id)) === 'main', 'skip link did not move focus');
  });
  await test('no console errors while navigating', async () => assert(errors.length === 0, errors.join('\n')));
  await ctx.close();
}

console.log('Accessibility (axe-core, WCAG 2.1 AA + best practices)');
{
  const { ctx, page } = await freshContext();
  // Sample data so lists, badges and progress bars are on screen while checking.
  await page.getByRole('button', { name: 'Explore with sample data' }).click();
  await page.getByText('Suggested main focus').waitFor();
  for (const mode of ['standard', 'detailed']) {
    if (mode === 'detailed') {
      await page.goto(`${BASE}/#/settings`);
      await page.getByRole('radio', { name: 'Detailed' }).check({ force: true });
    }
    for (const [route, label] of MODULES) {
      await test(`${label} (${mode} view) has no violations`, async () => {
        await page.goto(`${BASE}/#${route}`);
        await page.waitForSelector('h1');
        await page.waitForTimeout(150);
        await axe(page, label);
      });
    }
  }
  await test('high contrast + large text + Atkinson font has no violations', async () => {
    await page.goto(`${BASE}/#/settings`);
    await page.getByRole('switch', { name: 'Higher contrast' }).click();
    await page.getByRole('radio', { name: 'Larger' }).check({ force: true });
    await page.getByRole('radio', { name: 'Atkinson Hyperlegible' }).check({ force: true });
    await page.waitForTimeout(150);
    await axe(page, 'Settings (high contrast)');
    const attrs = await page.evaluate(() => ({ ...document.documentElement.dataset }));
    assert(attrs.contrast === 'high' && attrs.textSize === 'larger' && attrs.font === 'atkinson', JSON.stringify(attrs));
  });
  await test('confirmation dialog has no violations and traps Escape', async () => {
    await page.goto(`${BASE}/#/settings`);
    await page.getByRole('button', { name: 'Erase all data…' }).click();
    await page.getByRole('dialog').waitFor();
    await axe(page, 'Erase dialog');
    await page.keyboard.press('Escape');
    assert(!(await page.getByRole('dialog').isVisible()), 'dialog did not close on Escape');
  });
  await ctx.close();
}

console.log('Responsiveness');
const VIEWPORTS = [
  ['phone', { width: 375, height: 812 }],
  ['tablet', { width: 768, height: 1024 }],
  ['laptop', { width: 1280, height: 860 }],
  ['wide', { width: 1680, height: 1000 }],
];
for (const [name, viewport] of VIEWPORTS) {
  const { ctx, page } = await freshContext(viewport);
  await page.getByRole('button', { name: 'Explore with sample data' }).click();
  await page.getByText('Suggested main focus').waitFor();
  await test(`${name} ${viewport.width}px: no sideways scrolling on any page`, async () => {
    for (const [route, label] of MODULES) {
      await page.goto(`${BASE}/#${route}`);
      await page.waitForSelector('h1');
      await noHorizontalScroll(page, label);
    }
  });
  if (viewport.width < 1024) {
    await test(`${name}: menu button opens the drawer, navigates, and Escape returns focus`, async () => {
      await page.goto(BASE);
      assert(!(await page.locator('aside.sidebar').isVisible()), 'sidebar should be hidden');
      const btn = page.getByRole('button', { name: 'Open menu' });
      await btn.click();
      const drawer = page.getByRole('dialog', { name: 'Main menu' });
      await drawer.waitFor();
      await drawer.getByRole('link', { name: 'Grade Tracker' }).click();
      await page.waitForFunction(() => location.hash === '#/grades');
      assert(!(await drawer.isVisible()), 'drawer stayed open after navigating');
      await btn.click();
      await drawer.waitFor();
      await page.keyboard.press('Escape');
      assert(!(await drawer.isVisible()), 'Escape did not close drawer');
      assert(await btn.evaluate((b) => b === document.activeElement), 'focus did not return to menu button');
    });
    await test(`${name}: tap targets are at least 44px tall`, async () => {
      await page.goto(`${BASE}/#/settings`);
      const small = await page.evaluate(() =>
        [...document.querySelectorAll('.btn:not(.btn-sm), .nav-link, .input, .select')]
          .filter((el) => el.offsetParent !== null)
          .filter((el) => el.getBoundingClientRect().height < 43.5)
          .map((el) => el.textContent?.trim() || el.id),
      );
      assert(small.length === 0, `too small: ${small.join(', ')}`);
    });
  }
  for (const [route, file] of [['/', 'dashboard'], ['/settings', 'settings'], ['/courses', 'courses']]) {
    await page.goto(`${BASE}/#${route}`);
    await page.waitForSelector('h1');
    await page.waitForTimeout(100);
    await page.screenshot({ path: path.join(SHOTS, `${file}-${name}.png`), fullPage: route !== '/settings' });
  }
  await ctx.close();
}

console.log('Data persistence and records');
{
  const { ctx, page, errors } = await freshContext();
  await test('adding a school persists across a reload and updates the dashboard', async () => {
    await page.goto(`${BASE}/#/settings#academic-structure`);
    await page.getByRole('button', { name: 'Add a school' }).click();
    await page.getByLabel('School name (required)').fill('Riverside College');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('list', { name: 'schools' }).getByText('Riverside College').waitFor();
    await page.reload();
    await page.getByRole('list', { name: 'schools' }).getByText('Riverside College').waitFor();
    await page.goto(BASE);
    await page.getByRole('heading', { name: 'Add your current term' }).waitFor();
  });
  await test('validation explains what is needed without losing input', async () => {
    await page.goto(`${BASE}/#/settings#academic-structure`);
    await page.getByRole('button', { name: 'Add a term' }).click();
    await page.getByLabel('Term name (required)').fill('Spring');
    await page.getByLabel('Starts (required)').fill('2027-05-01');
    await page.getByLabel('Ends (required)').fill('2027-01-10');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('The end date needs to be after the start date.').waitFor();
    assert((await page.getByLabel('Term name (required)').inputValue()) === 'Spring', 'input lost');
    assert(await page.getByLabel('Ends (required)').evaluate((e) => e === document.activeElement), 'focus not moved to the field');
  });
  await test('unfinished form work is saved as a draft and restored later', async () => {
    await page.waitForTimeout(500); // let the draft save
    await page.goto(`${BASE}/#/grades`);
    await page.reload();
    await page.goto(`${BASE}/#/settings#academic-structure`);
    await page.getByRole('button', { name: 'Add a term' }).click();
    await page.getByText('We kept what you had typed last time').waitFor();
    assert((await page.getByLabel('Term name (required)').inputValue()) === 'Spring', 'draft not restored');
    await page.getByLabel('Ends (required)').fill('2027-08-10');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('list', { name: 'academic terms' }).getByText('Spring').waitFor();
  });
  await test('preferences persist across reloads', async () => {
    await page.getByRole('radio', { name: 'Simple' }).check({ force: true });
    await page.getByRole('radio', { name: /24-hour/ }).check({ force: true }).catch(async () => {
      await page.getByRole('button', { name: 'Time & calendar' }).click();
      await page.getByRole('radio', { name: /24-hour/ }).check({ force: true });
    });
    await page.waitForTimeout(300); // let the background save finish, as a person would
    await page.reload();
    await page.waitForSelector('h1');
    const mode = await page.evaluate(() => document.documentElement.dataset.mode);
    assert(mode === 'simple', `mode is ${mode}`);
    assert(await page.getByRole('radio', { name: /24-hour/ }).isChecked(), '24h not kept');
    await page.getByRole('radio', { name: 'Standard' }).check({ force: true });
  });
  await test('collapsed sections stay collapsed after reload', async () => {
    const toggle = page.getByRole('button', { name: 'Display & accessibility' });
    await toggle.click();
    assert((await toggle.getAttribute('aria-expanded')) === 'false', 'did not collapse');
    await page.waitForTimeout(300); // let the background save finish, as a person would
    await page.reload();
    await page.waitForSelector('h1');
    assert((await page.getByRole('button', { name: 'Display & accessibility' }).getAttribute('aria-expanded')) === 'false', 'did not persist');
    await page.getByRole('button', { name: 'Display & accessibility' }).click();
  });
  await test('archiving hides a record, keeps it, and Undo restores it', async () => {
    await page.getByRole('button', { name: 'Archive Spring' }).click();
    await page.getByRole('button', { name: 'Show archived (1)' }).waitFor();
    await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
    await page.getByRole('list', { name: 'academic terms' }).getByText('Spring').waitFor();
  });
  await test('deleting a school with linked records needs a typed confirmation and lists the impact', async () => {
    await page.getByRole('button', { name: 'Delete Riverside College' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText('1 academic term will also be removed').waitFor();
    const confirm = dialog.getByRole('button', { name: 'Delete permanently' });
    assert(await confirm.isDisabled(), 'confirm should be disabled before typing');
    await dialog.getByRole('button', { name: 'Keep it' }).click();
    assert((await page.getByRole('list', { name: 'schools' }).getByText('Riverside College').count()) === 1, 'school vanished after cancel');
  });
  await test('sample data connects across modules and removes cleanly', async () => {
    await page.getByRole('button', { name: 'Add sample data' }).click();
    await page.goto(`${BASE}/#/courses`);
    await page.getByText('HSC 201 · Anatomy & Physiology I (sample)').waitFor();
    await page.goto(BASE);
    await page.getByText('Suggested main focus').waitFor();
    await page.goto(`${BASE}/#/settings#data`);
    await page.getByRole('button', { name: 'Remove sample data' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Remove sample data' }).click();
    await page.getByRole('button', { name: 'Add sample data' }).waitFor();
    await page.goto(`${BASE}/#/courses`);
    await page.getByText('No courses yet').waitFor();
    await page.goto(`${BASE}/#/settings#academic-structure`);
    await page.getByRole('list', { name: 'schools' }).getByText('Riverside College').waitFor();
  });
  await test('backup → erase everything → restore brings data back', async () => {
    await page.goto(`${BASE}/#/settings#data`);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()]);
    const file = path.join(SHOTS, 'backup.json');
    await download.saveAs(file);
    const json = JSON.parse(readFileSync(file, 'utf8'));
    assert(json.app === 'academic-command-center' && json.tables.schools.length === 1, 'backup content wrong');

    await page.getByRole('button', { name: 'Erase all data…' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Type “erase” to confirm').fill('erase');
    await dialog.getByRole('button', { name: 'Erase all data' }).click();
    await page.goto(`${BASE}/#/settings#academic-structure`);
    await page.getByText('No schools yet').waitFor();

    await page.goto(`${BASE}/#/settings#data`);
    await page.locator('input[type=file]').setInputFiles(file);
    await page.getByRole('dialog').getByRole('button', { name: 'Replace and restore' }).click();
    await page.goto(`${BASE}/#/settings#academic-structure`);
    await page.getByRole('list', { name: 'schools' }).getByText('Riverside College').waitFor();
  });
  await test('focus mode hides navigation and Escape exits', async () => {
    await page.goto(BASE);
    await page.getByRole('button', { name: 'Focus mode' }).click();
    await page.locator('aside.sidebar').waitFor({ state: 'hidden' });
    await page.screenshot({ path: path.join(SHOTS, 'focus-mode-laptop.png') });
    await page.reload();
    await page.waitForSelector('h1');
    assert(!(await page.locator('aside.sidebar').isVisible()), 'focus mode not persisted');
    await page.keyboard.press('Escape');
    await page.locator('aside.sidebar').waitFor();
  });
  await test('no console errors during data work', async () => assert(errors.length === 0, errors.join('\n')));
  await ctx.close();
}


console.log('Phase 2 · Academic Dashboard');
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const region = (page, name) => page.getByRole('region', { name, exact: true });
const widgetTitles = (page) => page.locator('.widget > .collapsible-head .h').allInnerTexts();
{
  const { ctx, page, errors } = await freshContext();
  await test('empty dashboard explains each section and has no accessibility issues', async () => {
    await region(page, 'Today’s priorities').getByText('Nothing open right now').waitFor();
    await region(page, 'Upcoming assignments').getByText('Nothing due in the next 7 days').waitFor();
    await region(page, 'Your courses').getByText('No active courses yet').waitFor();
    await region(page, 'Routines').getByText('Daily academic check-in').waitFor(); // starter routines
    await axe(page, 'Empty dashboard');
  });
  await page.getByRole('button', { name: 'Explore with sample data' }).click();
  await page.getByText('Suggested main focus').waitFor();

  await test('all ten sections show in the default order', async () => {
    const t = await widgetTitles(page);
    assert(JSON.stringify(t) === JSON.stringify(['Today’s priorities', 'Today’s schedule', 'Upcoming assignments', 'Academic overview', 'Your courses', 'Quick actions', 'This week', 'Workload outlook', 'Routines', 'Study next']), t.join(', '));
  });
  await test('priorities: one main focus, at most three more, past-due work first, with reasons', async () => {
    const r = region(page, 'Today’s priorities');
    assert((await r.locator('.priority-title').innerText()) === 'Reading quiz: chapter 3', 'past-due quiz should lead');
    assert((await r.locator('.secondary-list > li').count()) <= 3, 'more than three secondary items');
    await r.getByRole('list', { name: 'Why this is suggested' }).getByText('Past due').waitFor();
  });
  await test('manual priority order persists for today and can be reset', async () => {
    const r = region(page, 'Today’s priorities');
    const second = (await r.locator('.secondary-list > li strong').first().innerText()).trim();
    await r.getByRole('button', { name: 'Make main focus' }).first().click();
    await page.waitForTimeout(300);
    await page.reload();
    await page.waitForSelector('h1');
    assert((await r.locator('.priority-title').innerText()) === second, 'override not kept');
    await r.getByText('Your main focus').waitFor();
    await r.getByRole('button', { name: 'Go back to the suggested order' }).click();
    await r.getByText('Suggested main focus').waitFor();
    assert((await r.locator('.priority-title').innerText()) === 'Reading quiz: chapter 3', 'reset failed');
  });
  await test('schedule merges classes, work and study, marks fixed vs flexible, and reports the overlap', async () => {
    const r = region(page, 'Today’s schedule');
    await r.getByText('HSC 201 · Anatomy & Physiology I (sample)').waitFor();
    await r.locator('.tl-title', { hasText: 'Work shift (sample)' }).waitFor();
    assert((await r.getByText('Fixed', { exact: true }).count()) > 0 && (await r.getByText('Flexible', { exact: true }).count()) > 0, 'fixed/flexible labels missing');
    await r.getByText(/overlap by 30 min/).waitFor();
    await r.getByRole('radio', { name: 'Tomorrow' }).check({ force: true });
    await r.locator('.tl-title', { hasText: 'HSC 201 · Anatomy & Physiology I (sample) (lab)' }).waitFor();
    await r.getByRole('radio', { name: 'Today' }).check({ force: true });
  });
  await test('assignment filters: today, 7 days, 14 days and past due — remembered', async () => {
    const r = region(page, 'Upcoming assignments');
    await r.getByRole('radio', { name: 'Past due (1)' }).check({ force: true });
    await r.getByText('Reading quiz: chapter 3').waitFor();
    assert((await r.getByText('Discussion post: introductions').count()) === 0, 'submitted work shown as past due');
    await r.getByRole('radio', { name: '14 days' }).check({ force: true });
    await r.getByText('Essay draft').waitFor();
    await page.waitForTimeout(300);
    await page.reload();
    await page.waitForSelector('h1');
    assert(await r.getByRole('radio', { name: '14 days' }).isChecked(), 'filter not remembered');
    await r.getByText('No estimate').first().waitFor().catch(() => {}); // the care plan has an estimate; nothing guessed
    await r.getByRole('radio', { name: '7 days' }).check({ force: true });
  });
  await test('open an assignment from the dashboard and update its progress', async () => {
    const r = region(page, 'Upcoming assignments');
    await r.getByRole('button', { name: 'Open Discussion post: source evaluation' }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel('New step').fill('Find two sources');
    await d.getByRole('button', { name: 'Add step' }).click();
    await d.getByRole('checkbox', { name: 'Find two sources' }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('dialog input[type=checkbox]')].some((c) => c.checked));
    await d.getByRole('button', { name: 'Done', exact: true }).click();
    const row = r.locator('.assignment-row', { hasText: 'Discussion post: source evaluation' });
    await row.getByText('100%').waitFor();
    await row.getByText('In progress').waitFor();
  });

  await test('quick actions: add course, assignment and grade without leaving the dashboard', async () => {
    const qa = region(page, 'Quick actions');
    await qa.getByRole('button', { name: 'Add course' }).click();
    let d = page.getByRole('dialog');
    await d.getByLabel('Course code (required)').fill('BIO 150');
    await d.getByLabel('Course name (required)').fill('Biology Test');
    await d.getByLabel('Instructor', { exact: true }).fill('Prof. Test');
    await d.getByLabel('Grading categories from the syllabus').fill('Essays 100');
    await d.getByRole('button', { name: 'Save' }).click();
    await region(page, 'Your courses').getByText('BIO 150 · Biology Test').waitFor();

    await qa.getByRole('button', { name: 'Add assignment' }).click();
    d = page.getByRole('dialog');
    await d.getByLabel('Course (required)').selectOption({ label: 'BIO 150 · Biology Test' });
    await d.getByLabel('Title (required)').fill('Cell essay');
    await d.getByLabel('Due date').fill(dayKey(2));
    await d.getByLabel('Estimated time (minutes)').fill('90');
    await d.getByLabel('Points possible').fill('20');
    await d.getByLabel('Grading category').selectOption({ label: 'Essays (100%)' });
    await d.getByLabel('Break it into steps').fill('Outline\nDraft');
    await d.getByRole('button', { name: 'Save' }).click();
    const row = region(page, 'Upcoming assignments').locator('.assignment-row', { hasText: 'Cell essay' });
    await row.getByText('1 h 30 min').waitFor();
    await row.getByText('100%').waitFor(); // grade weight: only item in a 100% category

    await qa.getByRole('button', { name: 'Record grade' }).click();
    d = page.getByRole('dialog');
    await d.getByLabel('Course (required)').selectOption({ label: 'BIO 150 · Biology Test' });
    await d.getByLabel('For').selectOption({ label: 'Cell essay' });
    await d.getByLabel('Points earned (required)').fill('18');
    await d.getByRole('button', { name: 'Save' }).click();
    await region(page, 'BIO 150 · Biology Test').getByText('90%').waitFor();
    assert((await region(page, 'Upcoming assignments').getByText('Cell essay').count()) === 0, 'graded work still listed as upcoming');
  });
  await test('quick actions: calendar event and study block appear in today’s schedule', async () => {
    const qa = region(page, 'Quick actions');
    await qa.getByRole('button', { name: 'Add calendar event' }).click();
    let d = page.getByRole('dialog');
    await d.getByLabel('Title (required)').fill('Dentist');
    await d.getByLabel('Type').selectOption({ label: 'Appointment' });
    await d.getByLabel('Starts').fill('23:00');
    await d.getByLabel('Ends').fill('23:30');
    await d.getByRole('button', { name: 'Save' }).click();
    await region(page, 'Today’s schedule').getByText('Dentist').waitFor();

    await qa.getByRole('button', { name: 'Schedule study time' }).click();
    d = page.getByRole('dialog');
    await d.getByLabel('Date (required)').fill(dayKey(1));
    await d.getByLabel('Start (required)').fill('11:00');
    await d.getByRole('button', { name: 'Save' }).click();
    const s = region(page, 'Today’s schedule');
    await s.scrollIntoViewIfNeeded();
    await s.getByRole('radio', { name: 'Tomorrow' }).check({ force: true });
    await s.locator('.tl-flex', { hasText: /Work on|Prepare|Study for/ }).first().waitFor();
    await s.getByRole('radio', { name: 'Today' }).check({ force: true });
  });
  await test('quick actions: class notes and document upload are saved to Academic Resources', async () => {
    const qa = region(page, 'Quick actions');
    await qa.getByRole('button', { name: 'Add class notes' }).click();
    let d = page.getByRole('dialog');
    await d.getByLabel('Title').fill('Mitosis notes');
    await d.getByLabel('Notes').fill('Prophase, metaphase, anaphase, telophase.');
    await d.getByRole('button', { name: 'Save' }).click();
    await qa.getByRole('button', { name: 'Upload academic document' }).click();
    d = page.getByRole('dialog');
    await d.getByLabel('File (required)').setInputFiles({ name: 'rubric.txt', mimeType: 'text/plain', buffer: Buffer.from('Rubric') });
    await d.getByRole('button', { name: 'Upload' }).click();
    await page.goto(`${BASE}/#/resources`);
    await page.getByText('Mitosis notes').waitFor();
    await page.getByText('rubric.txt', { exact: true }).waitFor();
    await page.goto(BASE);
    await page.waitForSelector('h1');
  });
  await test('unfinished quick-action forms are kept as drafts', async () => {
    const qa = region(page, 'Quick actions');
    await qa.getByRole('button', { name: 'Add assignment' }).click();
    await page.getByRole('dialog').getByLabel('Title (required)').fill('Half-written idea');
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    await page.reload();
    await page.waitForSelector('h1');
    await qa.getByRole('button', { name: 'Add assignment' }).click();
    const d = page.getByRole('dialog');
    await d.getByText('We kept what you had typed last time').waitFor();
    assert((await d.getByLabel('Title (required)').inputValue()) === 'Half-written idea', 'draft lost');
    await d.getByRole('button', { name: 'Cancel' }).click();
  });

  await test('focus mode shows only the essentials, and the timer survives leaving and reloading', async () => {
    await region(page, 'Quick actions').getByRole('button', { name: 'Start study session' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Start timer' }).click();
    for (const h of ['Instructions', 'Next step', 'Estimated work left', 'Study timer']) await page.getByRole('heading', { name: h }).waitFor();
    assert((await page.locator('.widget').count()) === 0, 'widgets visible in focus mode');
    assert(!(await page.locator('aside.sidebar').isVisible()), 'sidebar visible in focus mode');
    await page.waitForTimeout(1300);
    assert((await page.getByRole('timer').innerText()) !== '00:00', 'timer not running');
    await page.screenshot({ path: path.join(SHOTS, 'p2-focus-laptop.png') });
    await page.keyboard.press('Escape');
    const banner = page.getByRole('region', { name: 'Paused study session' });
    await banner.waitFor();
    await page.reload();
    await banner.waitFor();
    await banner.getByRole('button', { name: 'Resume focus' }).click();
    await page.getByRole('timer').waitFor();
    await page.getByRole('button', { name: 'Finish & log time' }).click();
    await page.getByRole('button', { name: 'Start timer' }).waitFor();
    await page.getByRole('button', { name: 'Exit focus mode' }).click();
    await page.locator('.widget').first().waitFor();
  });

  await test('customize: hide and reorder sections, remembered after reload', async () => {
    await page.getByRole('button', { name: 'Customize' }).click();
    const d = page.getByRole('dialog');
    await d.getByRole('checkbox', { name: 'Workload outlook' }).uncheck();
    await d.getByRole('button', { name: 'Move Quick actions up' }).click();
    await d.getByRole('button', { name: 'Done' }).click();
    await page.waitForTimeout(300);
    await page.reload();
    await page.waitForSelector('h1');
    const t = await widgetTitles(page);
    assert(!t.includes('Workload outlook'), 'hidden section still shown');
    assert(t.indexOf('Quick actions') === t.indexOf('Academic overview') + 1 || t.indexOf('Quick actions') < t.indexOf('Your courses'), `order: ${t.join(', ')}`);
    await page.getByRole('button', { name: 'Customize' }).click();
    await d.getByRole('radio', { name: 'Today', exact: true }).check({ force: true });
    await d.getByRole('button', { name: 'Done' }).click();
    const today = await widgetTitles(page);
    assert(JSON.stringify([...today].sort()) === JSON.stringify(['Quick actions', 'Today’s priorities', 'Today’s schedule', 'Upcoming assignments']), today.join(', '));
    await page.getByRole('button', { name: 'Customize' }).click();
    await d.getByRole('button', { name: 'Reset layout' }).click();
    await d.getByRole('button', { name: 'Done' }).click();
    assert((await widgetTitles(page)).length === 10, 'reset did not restore all sections');
  });
  await test('course colour and collapsed course cards are remembered', async () => {
    const card = region(page, 'HSC 201 · Anatomy & Physiology I (sample)');
    await card.getByRole('button', { name: 'Colour & unit for HSC 201' }).click();
    const d = page.getByRole('dialog');
    await d.getByRole('radio', { name: 'Sage' }).check({ force: true });
    await d.getByRole('button', { name: 'Save' }).click();
    const toggle = card.getByRole('button', { name: /HSC 201/ }).first();
    await toggle.click();
    await page.waitForTimeout(300);
    await page.reload();
    await page.waitForSelector('h1');
    const bg = await card.locator('.course-dot').evaluate((e) => getComputedStyle(e).backgroundColor);
    assert(bg === 'rgb(184, 199, 177)', `colour is ${bg}`);
    assert((await card.getByRole('button', { name: /HSC 201/ }).first().getAttribute('aria-expanded')) === 'false', 'collapse not kept');
    await card.getByRole('button', { name: /HSC 201/ }).first().click();
  });
  await test('routines: tick, pause, resume and reschedule without losing progress', async () => {
    const r = region(page, 'Daily academic check-in');
    await r.getByRole('checkbox', { name: 'Review upcoming deadlines' }).click();
    await r.getByText('1 of 3 done').waitFor();
    await r.getByRole('button', { name: 'Pause Daily academic check-in' }).click();
    await page.getByRole('button', { name: 'Resume Daily academic check-in' }).click();
    await r.getByText('1 of 3 done').waitFor();
    await r.getByRole('button', { name: 'Move to tomorrow' }).click();
    await r.getByText(/Moved to/).waitFor();
    await page.reload();
    await page.waitForSelector('h1');
    await r.getByRole('button', { name: 'Bring it back now' }).click();
    await r.getByText('1 of 3 done').waitFor();
  });
  await test('filters narrow the dashboard to one course and are remembered', async () => {
    await page.getByRole('region', { name: 'Dashboard filters' }).getByLabel('Course').selectOption({ label: 'ENG 102' });
    await page.waitForTimeout(300);
    await page.reload();
    await page.waitForSelector('h1');
    const courses = region(page, 'Your courses');
    await courses.getByText('ENG 102 · Academic Writing (sample)').waitFor();
    assert((await courses.getByText('HSC 201').count()) === 0, 'filter not applied');
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await courses.getByText('HSC 201 · Anatomy & Physiology I (sample)').waitFor();
  });
  await test('dashboard updates when records change elsewhere (archiving a term)', async () => {
    await page.goto(`${BASE}/#/settings#academic-structure`);
    await page.getByRole('button', { name: 'Archive Sample Term' }).click();
    await page.getByRole('status').getByText(/Archived/).waitFor();
    await page.goto(BASE);
    await page.waitForSelector('h1');
    const courses = region(page, 'Your courses');
    await courses.getByText('CBE 110 · Foundations Competency (sample)').waitFor();
    assert((await courses.getByText('HSC 201').count()) === 0, 'archived courses still shown');
    await page.goto(`${BASE}/#/settings#academic-structure`);
    await page.getByRole('button', { name: 'Show archived (1)' }).click();
    await page.getByRole('button', { name: 'Restore' }).click();
    await page.getByRole('status').getByText(/Restored/).waitFor();
    await page.goto(BASE);
    await region(page, 'Your courses').getByText('HSC 201 · Anatomy & Physiology I (sample)').waitFor();
  });
  await test('simple view shows only the main focus, schedule and quick actions', async () => {
    await page.getByRole('button', { name: 'Customize' }).click();
    await page.getByRole('dialog').getByRole('radio', { name: 'Simple' }).check({ force: true });
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
    const t = await widgetTitles(page);
    assert(JSON.stringify(t) === JSON.stringify(['Today’s priorities', 'Today’s schedule', 'Quick actions']), t.join(', '));
    assert((await page.locator('.secondary-list').count()) === 0, 'secondary priorities shown in simple view');
    await page.getByRole('button', { name: 'Customize' }).click();
    await page.getByRole('dialog').getByRole('radio', { name: 'Standard' }).check({ force: true });
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
  });
  for (const mode of ['Standard', 'Detailed']) {
    await test(`dashboard (${mode.toLowerCase()} view) has no accessibility violations`, async () => {
      await page.getByRole('button', { name: 'Customize' }).click();
      await page.getByRole('dialog').getByRole('radio', { name: mode }).check({ force: true });
      await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
      await page.waitForTimeout(200);
      await axe(page, `Dashboard ${mode}`);
    });
  }
  await test('every quick-action form and the customize panel pass accessibility checks', async () => {
    const names = ['Add assignment', 'Add calendar event', 'Record grade', 'Start study session', 'Add class notes', 'Update assignment progress', 'Schedule study time', 'Upload academic document', 'Add course'];
    for (const n of names) {
      await region(page, 'Quick actions').getByRole('button', { name: n }).click();
      await page.getByRole('dialog').waitFor();
      await axe(page, `Modal: ${n}`);
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
    }
    await page.getByRole('button', { name: 'Customize' }).click();
    await axe(page, 'Customize panel');
    await page.keyboard.press('Escape');
  });
  await test('focus view passes accessibility checks', async () => {
    await page.getByRole('button', { name: 'Focus mode' }).click();
    await page.getByRole('heading', { name: 'Study timer' }).waitFor();
    await page.waitForTimeout(400); // let the button's colour transition finish
    await axe(page, 'Focus view');
    await page.keyboard.press('Escape');
  });
  await test('no console errors on the dashboard', async () => assert(errors.length === 0, errors.join('\n')));
  await ctx.close();
}
for (const [name, viewport] of VIEWPORTS) {
  const { ctx, page } = await freshContext(viewport);
  await page.getByRole('button', { name: 'Explore with sample data' }).click();
  await page.getByText('Suggested main focus').waitFor();
  await test(`dashboard at ${name} ${viewport.width}px: no sideways scrolling, including forms and focus view`, async () => {
    await noHorizontalScroll(page, 'dashboard');
    await page.screenshot({ path: path.join(SHOTS, `p2-dashboard-${name}.png`), fullPage: true });
    await region(page, 'Quick actions').getByRole('button', { name: 'Add assignment' }).click();
    await page.getByRole('dialog').waitFor();
    const fits = await page.getByRole('dialog').evaluate((d) => d.scrollWidth <= d.clientWidth + 1 && d.getBoundingClientRect().right <= window.innerWidth);
    assert(fits, 'form wider than the screen');
    if (name === 'phone') await page.screenshot({ path: path.join(SHOTS, 'p2-form-phone.png') });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Start focus session' }).click();
    await page.getByRole('timer').waitFor();
    await noHorizontalScroll(page, 'focus view');
    if (name === 'phone') await page.screenshot({ path: path.join(SHOTS, 'p2-focus-phone.png'), fullPage: true });
  });
  await ctx.close();
}

console.log('\nPhase 3 · Courses & terms');
{
  const { ctx, page, errors } = await freshContext();
  const dialog = () => page.getByRole('dialog');
  const tab = (name) => page.getByRole('navigation', { name: 'Course sections' }).getByRole('link', { name, exact: true });
  let courseUrl = '';

  await test('guided setup creates a school, term and course with only the essentials', async () => {
    await page.goto(`${BASE}/#/courses/new`);
    await page.getByRole('heading', { name: /Step 1 of 5/ }).waitFor();
    await axe(page, 'Course setup');
    await page.getByLabel('School name (required)').fill('Northfield College (test)');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('heading', { name: /Step 2 of 5/ }).waitFor();
    await page.getByRole('button', { name: 'Next' }).click(); // empty term → errors, stays on step 2
    await page.getByText('A term name is needed').waitFor();
    await page.getByLabel('Term name (required)').fill('Spring 2027');
    await page.getByLabel('Starts (required)').fill('2027-01-11');
    await page.getByLabel('Ends (required)').fill('2027-05-14');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByLabel('Course code').fill('BIO 210');
    await page.getByLabel('Course name').fill('Microbiology');
    await page.getByLabel('Credit hours').fill('4');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Review' }).click();
    await page.getByText('Northfield College (test) (new)').waitFor();
    await page.getByRole('button', { name: 'Create course' }).click();
    await page.getByRole('heading', { name: 'Next steps' }).waitFor();
    await axe(page, 'Course created');
    await page.getByRole('link', { name: /Open the course/ }).click();
    await page.getByRole('heading', { level: 1, name: 'BIO 210 · Microbiology' }).waitFor();
    courseUrl = page.url();
  });

  await test('the wizard keeps a half-finished setup as a draft', async () => {
    await page.goto(`${BASE}/#/courses/new`);
    await page.getByRole('radio', { name: 'A new school' }).check({ force: true });
    await page.getByLabel('School name (required)').fill('Half-typed school');
    await page.waitForTimeout(500);
    await page.reload();
    await page.getByText('We kept your progress from last time.').waitFor();
    assert((await page.getByLabel('School name (required)').inputValue()) === 'Half-typed school', 'draft lost');
  });

  await test('overlapping and self-paced terms are both allowed, and the overlap is explained', async () => {
    await page.goto(`${BASE}/#/courses/manage/terms`);
    await page.getByRole('button', { name: 'Add a term' }).click();
    await dialog().getByLabel('Term name (required)').fill('Summer accelerated (test)');
    await dialog().getByLabel('Kind of term').selectOption('accelerated');
    await dialog().getByLabel('First day (required)').fill('2027-05-01');
    await dialog().getByLabel('Last day (required)').fill('2027-06-20');
    await dialog().getByRole('button', { name: 'Save' }).click();
    await page.getByText(/Overlaps with Spring 2027/).first().waitFor();
    await page.getByRole('button', { name: 'Add a term' }).click();
    await dialog().getByLabel('Term name (required)').fill('Self-paced (test)');
    await dialog().getByLabel('Kind of term').selectOption('self_paced');
    await dialog().getByLabel('First day (required)').fill('2027-01-01');
    await dialog().getByRole('button', { name: 'Save' }).click();
    await page.getByRole('heading', { name: 'Self-paced (test)' }).waitFor();
    await axe(page, 'Terms');
  });

  const importSyllabus = async () => {
    await page.goto(courseUrl);
    await tab('Syllabus').click();
    await page.getByRole('button', { name: 'Import from a syllabus' }).click();
    await dialog().getByLabel('Syllabus file').setInputFiles(path.join(here, '../fixtures/sample-syllabus.txt'));
    await page.getByRole('dialog', { name: 'Review before importing' }).waitFor();
  };
  const confirmAll = async () => {
    const d = page.getByRole('dialog', { name: 'Review before importing' });
    for (let i = 0; i < 40; i++) {
      const box = d.getByRole('checkbox', { name: /I checked/, checked: false }).first();
      if (!(await box.count())) break;
      await box.check();
    }
  };

  await test('syllabus import: review first, ambiguous items need confirmation, then everything is linked', async () => {
    await importSyllabus();
    const d = page.getByRole('dialog', { name: 'Review before importing' });
    await d.getByText('Jordan Ellis').first().waitFor();
    const importBtn = d.getByRole('button', { name: 'Import selected' });
    assert(await importBtn.isDisabled(), 'import allowed before ambiguous dates were confirmed');
    await axe(page, 'Syllabus review');
    await confirmAll();
    assert(await importBtn.isEnabled(), 'import still blocked after confirming');
    await importBtn.click();
    await page.getByRole('dialog', { name: 'Syllabus imported' }).getByText(/Added .*assignment/).waitFor();
    await page.getByRole('button', { name: 'Done' }).click();
    await tab('Instructor').click();
    await page.getByRole('heading', { name: /Jordan Ellis/ }).waitFor();
    await tab('Exams').click();
    await page.getByText('Midterm exam').waitFor();
    await tab('Syllabus').click();
    await page.getByText('sample-syllabus.txt').first().waitFor(); // the original file is kept
  });

  await test('importing the same syllabus again adds nothing twice', async () => {
    await importSyllabus();
    await page.getByText(/You imported this same syllabus/).waitFor();
    await confirmAll();
    const d = page.getByRole('dialog', { name: 'Review before importing' });
    const btn = d.getByRole('button', { name: 'Import selected' });
    if (await btn.isEnabled()) {
      await btn.click();
      await page.getByRole('dialog', { name: 'Syllabus imported' }).waitFor();
      await page.getByRole('button', { name: 'Done' }).click();
    } else await d.getByRole('button', { name: 'Cancel' }).click();
    await tab('Exams').click();
    await page.locator('.item-title', { hasText: /^Midterm exam$/ }).first().waitFor();
    const mids = await page.locator('.item-title', { hasText: /^Midterm exam$/ }).count();
    assert(mids === 1, `midterm listed ${mids} times`);
    await tab('Quizzes').click();
    await page.locator('.item-title', { hasText: /^Quiz 1$/ }).first().waitFor();
    assert((await page.locator('.item-title', { hasText: /^Quiz 1$/ }).count()) === 1, 'quiz duplicated');
  });

  await test('a PDF syllabus is read on this device and shown for review', async () => {
    const pdfPage = await ctx.newPage();
    const text = readFileSync(path.join(here, '../fixtures/sample-syllabus.txt'), 'utf8');
    await pdfPage.setContent(`<pre style="font: 12px sans-serif; white-space: pre-wrap">${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>`);
    const pdf = await pdfPage.pdf();
    await pdfPage.close();
    await page.goto(courseUrl);
    await tab('Syllabus').click();
    await page.getByRole('button', { name: 'Import from a syllabus' }).click();
    await dialog().getByLabel('Syllabus file').setInputFiles({ name: 'syllabus.pdf', mimeType: 'application/pdf', buffer: pdf });
    const d = page.getByRole('dialog', { name: 'Review before importing' });
    await d.getByText('Microbiology for Health Sciences').waitFor({ timeout: 20000 });
    await d.getByText('Already in this course').first().waitFor(); // everything from the .txt import is recognised
    await d.getByRole('button', { name: 'Cancel' }).click();
  });

  await test('units: weekly units from the dates, current-unit override, completed units can be hidden', async () => {
    await tab('Units').click();
    await page.getByRole('button', { name: 'Create weekly units from the dates' }).click();
    await page.getByRole('region', { name: /^Week 4/ }).waitFor();
    assert((await page.getByRole('region', { name: /^Week 1\b/ }).count()) === 1, 'week 1 duplicated by the generator');
    const w1 = page.getByRole('region', { name: /^Week 1\b/ });
    await w1.getByLabel('Status').selectOption('completed');
    await page.getByRole('switch', { name: /Hide completed units/ }).or(page.getByRole('checkbox', { name: /Hide completed units/ })).first().click();
    await page.getByText(/1 hidden/).waitFor();
    assert((await page.getByRole('region', { name: /^Week 1\b/ }).count()) === 0, 'completed unit still shown');
    await page.getByRole('switch', { name: /Hide completed units/ }).or(page.getByRole('checkbox', { name: /Hide completed units/ })).first().click();
    await tab('Overview').click();
    await page.getByLabel('Current unit').selectOption({ label: 'Week 2: Bacterial cell structure' });
    await page.getByText('Chosen by you').waitFor();
    await axe(page, 'Course overview');
  });

  await test('grading uses this course’s own structure and scale', async () => {
    await tab('Grades').click();
    await page.getByRole('heading', { name: 'Categories' }).waitFor();
    await page.getByText('drops lowest 1').waitFor();
    await page.getByRole('button', { name: 'Record a grade' }).click();
    await dialog().getByLabel('For').selectOption({ label: '— Something else —' });
    await dialog().getByLabel('Name (required)').or(dialog().getByLabel('Name')).first().fill('Lab check-in');
    await dialog().getByLabel('Grading category').selectOption({ index: 2 });
    await dialog().getByLabel(/Points earned/).fill('45');
    await dialog().getByLabel(/Points possible/).fill('50');
    await dialog().getByRole('button', { name: 'Save' }).click();
    await page.locator('.standing-big', { hasText: '90% · A-' }).waitFor();
    await page.getByRole('button', { name: 'Grading structure' }).click();
    await axe(page, 'Grading structure');
    await dialog().getByRole('radio', { name: 'Pass / fail' }).check({ force: true });
    await dialog().getByRole('button', { name: 'Save' }).click();
    await page.getByText('Pass / fail ·').waitFor();
    await page.getByRole('button', { name: 'Grading structure' }).click();
    await dialog().getByRole('radio', { name: 'Weighted categories' }).check({ force: true });
    await dialog().getByRole('button', { name: 'Save' }).click();
    await page.locator('.standing-big', { hasText: '90%' }).waitFor();
  });

  await test('every course tab is present in the same order and passes accessibility checks', async () => {
    const names = await page.getByRole('navigation', { name: 'Course sections' }).getByRole('link').allInnerTexts();
    assert(names.length === 14 && names[0] === 'Overview' && names[13] === 'Instructor', names.join(', '));
    for (const n of names) {
      await tab(n).click();
      await page.waitForTimeout(150);
      await axe(page, `Course tab ${n}`);
    }
  });

  await test('records persist after a reload', async () => {
    await page.reload();
    await page.getByRole('heading', { level: 1, name: 'BIO 210 · Microbiology' }).waitFor();
    await tab('Grades').click();
    await page.getByText('Lab check-in').waitFor();
  });

  await test('archiving a course keeps its grades, units and documents, and it can be restored', async () => {
    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('button', { name: 'Archive course' }).click();
    await page.goto(`${BASE}/#/courses`);
    await page.getByRole('button', { name: /Show archived courses \(1\)/ }).click();
    await page.getByRole('button', { name: 'Restore' }).click();
    await page.getByRole('link', { name: 'Open course BIO 210 · Microbiology' }).click();
    await tab('Grades').click();
    await page.getByText('Lab check-in').waitFor();
    await tab('Units').click();
    await page.getByRole('region', { name: /^Week 4/ }).waitFor();
    await tab('Syllabus').click();
    await page.getByText('sample-syllabus.txt').first().waitFor();
  });

  await test('one-course focus narrows the course list and the dashboard', async () => {
    await page.getByRole('button', { name: 'Focus on this course' }).click();
    await page.goto(`${BASE}/#/courses`);
    await page.getByText(/Focusing on BIO 210/).waitFor();
    await page.getByRole('button', { name: 'Show all courses' }).click();
  });

  await test('no console errors during course work', async () => assert(errors.length === 0, errors.join('\n')));
  await ctx.close();
}
{
  const { ctx, page, errors } = await freshContext();
  await page.getByRole('button', { name: 'Explore with sample data' }).click();
  await page.getByText('Suggested main focus').waitFor();
  await test('Course Manager sections, Grade Tracker and Resources pass accessibility checks with sample data', async () => {
    for (const [route, label] of [['/courses', 'Courses'], ['/courses/manage/terms', 'Terms'], ['/courses/manage/schools', 'Schools'], ['/courses/manage/instructors', 'Instructors'], ['/courses/manage/history', 'History'], ['/grades', 'Grade Tracker'], ['/resources', 'Resources']]) {
      await page.goto(`${BASE}/#${route}`);
      await page.waitForSelector('[data-page-heading]');
      await page.waitForTimeout(200);
      await axe(page, label);
    }
  });
  await test('history keeps completed courses, earned credits and achievements', async () => {
    await page.goto(`${BASE}/#/courses/manage/history`);
    await page.getByText('BIO 101 · Introductory Biology (sample)').waitFor();
    await page.getByText('Dean’s List (sample)').waitFor();
  });
  await test('completed units start collapsed; the current unit is marked', async () => {
    await page.goto(`${BASE}/#/courses`);
    await page.getByRole('link', { name: /Open course HSC 201/ }).click();
    await page.getByRole('navigation', { name: 'Course sections' }).getByRole('link', { name: 'Units', exact: true }).click();
    const w1 = page.getByRole('region', { name: 'Week 1: Body organisation' });
    assert((await w1.getByRole('button').first().getAttribute('aria-expanded')) === 'false', 'completed unit open');
    await page.getByRole('region', { name: 'Week 5: Integumentary system' }).getByText('Current').waitFor();
  });
  await test('no console errors with sample course data', async () => assert(errors.length === 0, errors.join('\n')));
  await ctx.close();
}
for (const [name, viewport] of VIEWPORTS) {
  const { ctx, page } = await freshContext(viewport);
  await page.getByRole('button', { name: 'Explore with sample data' }).click();
  await page.getByText('Suggested main focus').waitFor();
  await test(`course pages at ${name} ${viewport.width}px: no sideways scrolling`, async () => {
    await page.goto(`${BASE}/#/courses`);
    await page.waitForSelector('[data-page-heading]');
    await noHorizontalScroll(page, 'Course Manager');
    await page.screenshot({ path: path.join(SHOTS, `p3-courses-${name}.png`), fullPage: true });
    await page.getByRole('link', { name: /Open course HSC 201/ }).click();
    await page.waitForSelector('[data-page-heading]');
    await noHorizontalScroll(page, 'course overview');
    await page.screenshot({ path: path.join(SHOTS, `p3-course-${name}.png`), fullPage: true });
    await page.getByRole('navigation', { name: 'Course sections' }).getByRole('link', { name: 'Units', exact: true }).click();
    await noHorizontalScroll(page, 'units');
    if (name === 'laptop' || name === 'phone') await page.screenshot({ path: path.join(SHOTS, `p3-units-${name}.png`), fullPage: true });
    for (const r of ['/grades', '/courses/new', '/courses/manage/history']) {
      await page.goto(`${BASE}/#${r}`);
      await page.waitForSelector('[data-page-heading]');
      await noHorizontalScroll(page, r);
    }
    if (name === 'laptop') await page.screenshot({ path: path.join(SHOTS, 'p3-history-laptop.png'), fullPage: true });
  });
  await ctx.close();
}

console.log('\nPhase 4 · Assignments & deadlines');
const isoDay = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const monthDay = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};
async function setView(page, name) {
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: new RegExp(`^${name}`) }).click();
}
/** Drags like a person: grab the handle, hold at the board's edge until the column scrolls into view, drop. */
async function dragCard(page, title, stage) {
  const handle = page.locator('.board-card', { hasText: title }).locator('.drag-handle');
  await handle.scrollIntoViewIfNeeded();
  const h = await handle.boundingBox();
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x + 30, h.y + 10, { steps: 4 });
  const board = await page.locator('.board').boundingBox();
  const col = page.locator(`.board-col[data-stage="${stage}"]`);
  for (let i = 0; i < 80; i++) {
    const c = await col.boundingBox();
    if (c.x >= board.x - 1 && c.x + 60 <= board.x + board.width) {
      await page.mouse.move(c.x + Math.min(c.width / 2, 80), h.y + 10, { steps: 6 });
      await page.waitForTimeout(100);
      const c2 = await col.boundingBox(); // re-aim once the board has stopped scrolling
      await page.mouse.move(c2.x + c2.width / 2, h.y + 10, { steps: 3 });
      break;
    }
    await page.mouse.move(c.x < board.x ? board.x + 20 : board.x + board.width - 20, h.y + 10);
    await page.waitForTimeout(50);
  }
  await page.mouse.up();
}
{
  const { ctx, page, errors } = await freshContext();
  await page.getByRole('button', { name: 'Explore with sample data' }).click();
  await page.getByText('Suggested main focus').waitFor();
  const sheet = () => page.locator('dialog.sheet');
  const modal = () => page.locator('dialog.modal[open]');

  await test('Assignment Tracker lists real sample work with deadline and priority badges', async () => {
    await page.locator('aside nav').getByRole('link', { name: 'Assignment Tracker' }).click();
    await page.getByRole('heading', { level: 1, name: 'Assignment Tracker' }).waitFor();
    const quiz = page.locator('.asg-item', { hasText: 'Reading quiz: chapter 3' });
    await quiz.getByText(/^Overdue/).waitFor();
    await quiz.getByText('Critical priority').waitFor();
    await page.locator('.asg-item', { hasText: 'Weekly reflection 1' }).waitFor();
    await axe(page, 'Assignment Tracker (all)');
  });

  await test('views: today, week, upcoming, overdue, completed, inbox, by course, by semester, calendar and board', async () => {
    await setView(page, 'Overdue');
    await page.locator('.asg-item', { hasText: 'Reading quiz: chapter 3' }).waitFor();
    assert((await page.locator('.asg-item').count()) === 1, 'overdue view shows other work');
    await setView(page, 'Completed');
    await page.locator('.asg-item', { hasText: 'Discussion post: introductions' }).waitFor();
    await setView(page, 'Inbox');
    await page.locator('.asg-item', { hasText: 'Library research workshop sign-up (sample)' }).getByText(/needs a course and due date/).waitFor();
    await setView(page, 'By course');
    await page.getByRole('region', { name: 'ENG 102 · Academic Writing (sample)' }).waitFor();
    await setView(page, 'By semester');
    await page.getByRole('region', { name: 'Sample 8-Week Session' }).waitFor();
    await axe(page, 'Assignment Tracker (by semester)');
    await setView(page, 'Calendar');
    await page.locator('.cal-head h2').waitFor();
    await axe(page, 'Assignment Tracker (calendar)');
    await setView(page, 'Board');
    await page.getByRole('region', { name: /^Ready to submit, / }).waitFor();
    await axe(page, 'Assignment Tracker (board)');
    for (const v of ['Due today', 'This week', 'Upcoming', 'All']) await setView(page, v);
  });

  await test('filters and sort are kept when switching views and after a refresh', async () => {
    const tools = page.getByRole('region', { name: 'Views and filters' });
    await tools.getByLabel('Course').selectOption({ label: 'ENG 102 · Academic Writing (sample)' });
    await tools.getByLabel('Sort by').selectOption('priority');
    await page.getByText(/1 filter on/).waitFor();
    assert((await page.locator('.asg-item', { hasText: 'Reading quiz' }).count()) === 0, 'course filter ignored');
    await setView(page, 'Board');
    assert((await page.locator('.board-card', { hasText: 'Reading quiz' }).count()) === 0, 'filter lost on board');
    await page.locator('.board-card', { hasText: 'Essay draft' }).waitFor();
    await page.waitForTimeout(300);
    await page.reload();
    await page.getByRole('heading', { level: 1, name: 'Assignment Tracker' }).waitFor();
    assert((await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Board' }).getAttribute('aria-pressed')) === 'true', 'view not remembered');
    assert((await tools.getByLabel('Sort by').inputValue()) === 'priority', 'sort not remembered');
    await tools.getByRole('searchbox', { name: 'Search' }).fill('outline');
    await page.waitForTimeout(400);
    assert((await page.locator('.board-card').count()) === 1, 'search did not narrow the board');
    await tools.getByRole('button', { name: 'Clear filters' }).click();
    await page.locator('.board-card', { hasText: 'Reading quiz' }).waitFor();
  });

  await test('Kanban: drag a card to another stage; the change shows everywhere', async () => {
    await dragCard(page, 'Lab report: cell structure', 'review');
    await page.getByText('Moved “Lab report: cell structure” to Ready for review.').waitFor();
    await page.locator('.board-col[data-stage="review"] .board-card', { hasText: 'Lab report: cell structure' }).waitFor();
    // Keyboard alternative: the stage menu on the card.
    await page.getByLabel('Stage for Essay outline').selectOption('ready');
    await page.locator('.board-col[data-stage="ready"] .board-card', { hasText: 'Essay outline' }).waitFor();
    const activeBefore = Number(await page.locator('.tile', { hasText: 'Active' }).locator('.tile-value').innerText());
    await dragCard(page, 'Reading quiz: chapter 3', 'submitted');
    await page.locator('.board-col[data-stage="submitted"] .board-card', { hasText: 'Reading quiz: chapter 3' }).waitFor();
    await page.waitForFunction((n) => Number(document.querySelector('.tile .tile-value')?.textContent) === n - 1, activeBefore);
    await page.locator('.tile', { hasText: 'Overdue' }).locator('.tile-value', { hasText: '0' }).waitFor();
    await dragCard(page, 'Essay outline', 'graded');
    await page.getByRole('button', { name: 'Record grade' }).waitFor(); // toast offers to record the grade
    await page.goto(`${BASE}/#/`);
    await page.getByRole('heading', { name: 'Today’s academic checklist' }).waitFor().catch(() => {});
    const r = page.getByRole('region', { name: 'Upcoming assignments', exact: true });
    await r.getByRole('radio', { name: /^Past due/ }).check({ force: true });
    await r.getByText('Nothing past due. Nicely kept.').waitFor();
    await r.getByRole('radio', { name: '7 days' }).check({ force: true });
  });

  await test('Quick add needs only a title and files it in the Assignment Inbox', async () => {
    await page.goto(`${BASE}/#/assignments`);
    await page.getByRole('heading', { level: 1, name: 'Assignment Tracker' }).waitFor();
    await page.keyboard.press('Alt+KeyN');
    await modal().getByRole('heading', { name: 'Quick add' }).waitFor();
    await axe(page, 'Quick add');
    await modal().getByRole('button', { name: 'Save', exact: true }).click();
    await modal().getByText('Give it a title').waitFor();
    await modal().getByLabel('What is it? (required)').fill('Ask about clinical hours');
    await modal().getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('Saved “Ask about clinical hours” to your Assignment Inbox.').waitFor();
    await setView(page, 'Inbox');
    await page.locator('.asg-item', { hasText: 'Ask about clinical hours' }).waitFor();
    await page.getByRole('button', { name: 'Quick add' }).click();
    await modal().getByLabel('What is it? (required)').fill('ask about clinical hours');
    await modal().getByRole('button', { name: 'Save', exact: true }).click();
    await modal().getByText(/already in your inbox/).waitFor();
    await modal().getByRole('button', { name: 'Cancel' }).click();
  });

  await test('pasted Canvas instructions: only what is written is suggested, and kept word for word', async () => {
    await page.getByRole('button', { name: 'Quick add' }).click();
    const text = `Week 6 Discussion: Ethics in Practice\nDue ${monthDay(9)} by 11:59pm   Points 25   Submitting a text entry box\nAvailable ${monthDay(2)} at 12am - ${monthDay(9)} at 11:59pm\nRespond to the prompt in 250 words.`;
    await modal().getByLabel('Paste instructions (optional)').fill(text);
    await modal().getByText('Found in your pasted text.').waitFor();
    await modal().getByRole('button', { name: 'Use “Week 6 Discussion: Ethics in Practice” as the title' }).click();
    await modal().getByLabel('Course').selectOption({ label: 'ENG 102 · Academic Writing (sample)' });
    assert(await modal().getByRole('checkbox', { name: /^Due / }).isChecked(), 'due date not offered');
    assert(await modal().getByRole('checkbox', { name: '25 points' }).isChecked(), 'points not offered');
    await modal().getByRole('button', { name: 'Save and add details' }).click();
    await sheet().getByRole('heading', { name: 'Week 6 Discussion: Ethics in Practice' }).waitFor();
    assert((await sheet().getByLabel('Due date').inputValue()) === isoDay(9), 'wrong due date');
    assert((await sheet().getByLabel('Due time').inputValue()) === '23:59', 'wrong due time');
    assert((await sheet().getByLabel('Total points').inputValue()) === '25', 'points not saved');
    assert((await sheet().getByRole('textbox', { name: 'Instructions' }).inputValue()) === text, 'instructions changed');
    assert((await sheet().getByText('In your Assignment Inbox.').count()) === 0, 'filed item still in inbox');
    assert((await sheet().getByLabel('Estimated time (minutes)').inputValue()) === '', 'an estimate was invented');
  });

  await test('detail panel: autosave, validation, steps from a template, progress and priority override', async () => {
    await axe(page, 'Assignment panel');
    await sheet().getByLabel('Weight (% of course grade)').fill('150');
    await sheet().getByLabel('Weight (% of course grade)').blur();
    await sheet().getByText('Use a percentage from 0 to 100.').waitFor();
    await sheet().getByLabel('Weight (% of course grade)').fill('15');
    await sheet().getByLabel('Estimated time (minutes)').fill('90');
    await sheet().getByLabel('Your notes').fill('Use the case study from week 5.');
    await sheet().getByLabel('Your notes').blur();
    await sheet().getByText('All changes saved').waitFor();
    await sheet().getByLabel('Add steps from a template').selectOption({ label: 'Research paper' });
    await sheet().getByRole('button', { name: 'Add these steps' }).click();
    await page.getByText('Added 10 steps from “Research paper”.').waitFor();
    await sheet().getByLabel('Add steps from a template').selectOption({ label: 'Research paper' });
    await sheet().getByRole('button', { name: 'Add these steps' }).click();
    await page.getByText('Those steps are already here.').waitFor();
    for (const s of ['Review instructions', 'Review grading rubric', 'Find sources', 'Create outline', 'Write introduction']) await sheet().getByRole('checkbox', { name: s, exact: true }).check();
    await sheet().getByText('5 of 10 done').waitFor();
    await sheet().getByRole('progressbar', { name: /^Progress on Week 6/ }).and(page.locator('[aria-valuenow="50"]')).waitFor();
    await sheet().getByLabel('Deadline for Write conclusion').fill(isoDay(0));
    await sheet().getByLabel('Priority', { exact: true }).selectOption('critical');
    await sheet().getByText(/You set this to critical/).waitFor();
    await sheet().getByRole('button', { name: 'Done', exact: true }).click();
    await page.reload();
    await page.getByRole('heading', { level: 1, name: 'Assignment Tracker' }).waitFor();
    await setView(page, 'All');
    const row = page.locator('.asg-item', { hasText: 'Week 6 Discussion: Ethics in Practice' });
    await row.getByText('Critical priority (yours)').waitFor();
    await row.getByText('5 of 10 steps').waitFor();
    await row.getByRole('button', { name: 'Week 6 Discussion: Ethics in Practice' }).click();
    assert((await sheet().getByLabel('Your notes').inputValue()) === 'Use the case study from week 5.', 'notes lost after refresh');
    assert((await sheet().getByLabel('Weight (% of course grade)').inputValue()) === '15', 'weight lost after refresh');
    await sheet().getByRole('button', { name: 'Done', exact: true }).click();
  });

  await test('the daily checklist on the dashboard shows steps due today and ticks them off', async () => {
    await page.goto(`${BASE}/#/`);
    const today = page.getByRole('region', { name: 'Due today', exact: true });
    await today.getByRole('checkbox', { name: /Write conclusion/ }).check();
    await page.goto(`${BASE}/#/assignments`);
    await page.locator('.asg-item', { hasText: 'Week 6 Discussion' }).getByText('6 of 10 steps').waitFor();
  });

  await test('repeating assignments: generated once, never duplicated, deletions remembered', async () => {
    await page.getByRole('button', { name: 'Repeating assignment' }).click();
    await modal().getByRole('button', { name: 'Create repeating assignment' }).click();
    await modal().getByText('Choose the course.').waitFor();
    await modal().getByLabel('Course (required)').selectOption({ label: 'HSC 201 · Anatomy & Physiology I (sample)' });
    await modal().getByLabel('Title (required)').fill('Clinical log');
    await modal().getByLabel('Category').selectOption('clinical');
    const wd = new Date(`${isoDay(2)}T12:00:00`).getDay();
    await modal().getByLabel('Due day (required)').selectOption(String(wd));
    await modal().getByLabel('Due time (required)').fill('20:00');
    await modal().getByLabel('Starts (required)').fill(isoDay(1));
    await modal().getByLabel('Ends (required)').fill(isoDay(29));
    await modal().getByText('This schedule has 4 due dates.').waitFor();
    await modal().getByRole('button', { name: 'Create repeating assignment' }).click();
    await page.getByText('Repeating “Clinical log”: 4 added.').waitFor();
    await sheet().getByRole('heading', { name: 'Clinical log 1' }).waitFor();
    await sheet().getByRole('button', { name: 'Edit repeating schedule' }).click();
    await modal().getByRole('button', { name: 'Save schedule' }).click();
    await page.getByText('Saved. Nothing new needed adding.').waitFor();
    // Delete occurrence 1; saving again must not bring it back.
    await sheet().getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('dialog', { name: 'Delete this assignment?' }).getByText('This occurrence will not be created again.').waitFor();
    await page.getByRole('dialog', { name: 'Delete this assignment?' }).getByRole('button', { name: 'Delete permanently' }).click();
    await page.getByText('Deleted “Clinical log 1”.').waitFor();
    await setView(page, 'All');
    await page.getByRole('region', { name: 'Views and filters' }).getByRole('searchbox', { name: 'Search' }).fill('Clinical log');
    await page.waitForTimeout(400);
    assert((await page.locator('.asg-item').count()) === 3, `expected 3 clinical logs, got ${await page.locator('.asg-item').count()}`);
    await page.locator('.asg-item', { hasText: 'Clinical log 2' }).getByRole('button', { name: 'Clinical log 2' }).click();
    await sheet().getByRole('button', { name: 'Edit repeating schedule' }).click();
    await modal().getByRole('button', { name: 'Save schedule' }).click();
    await page.getByText('Saved. Nothing new needed adding.').waitFor();
    await sheet().getByRole('button', { name: 'Done', exact: true }).click();
    assert((await page.locator('.asg-item').count()) === 3, 'deleted occurrence came back');
    await page.getByRole('region', { name: 'Views and filters' }).getByRole('button', { name: 'Clear filters' }).click();
  });

  await test('grades, submission and archive from the panel; archive can be undone', async () => {
    const row = page.locator('.asg-item', { hasText: 'Discussion post: source evaluation' });
    await row.getByRole('button', { name: 'Discussion post: source evaluation' }).click();
    await sheet().getByRole('button', { name: 'Mark as submitted' }).click();
    await sheet().getByText(/^Submitted /).waitFor();
    await sheet().getByLabel('Points received').fill('18');
    await sheet().getByRole('button', { name: 'Record grade' }).click();
    await page.getByText('Grade recorded. The course grade is updated.').waitFor();
    await sheet().getByText(/18 \/ 20/).waitFor();
    assert((await sheet().getByLabel('Stage for Discussion post: source evaluation').inputValue()) === 'graded', 'not graded');
    await sheet().getByRole('button', { name: 'Archive' }).click();
    await page.getByText('Archived “Discussion post: source evaluation”.').waitFor();
    await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
    await row.waitFor();
  });

  await test('course workspace and term cards show the same assignments; Open uses the side panel', async () => {
    await page.goto(`${BASE}/#/courses/manage/terms`);
    await page.getByRole('article', { name: 'Sample Term', exact: true }).getByText(/Assignments:.*open/).waitFor();
    await page.getByRole('link', { name: 'See assignments for Sample Term' }).click();
    await page.getByText(/1 filter on/).waitFor();
    await page.getByRole('region', { name: 'Views and filters' }).getByRole('button', { name: 'Clear filters' }).click();
    await page.goto(`${BASE}/#/courses`);
    await page.getByRole('link', { name: /Open course ENG 102/ }).click();
    await page.getByRole('navigation', { name: 'Course sections' }).getByRole('link', { name: 'Assignments', exact: true }).click();
    const r = page.locator('li', { hasText: 'Essay draft' }).first();
    await r.locator('.due-badge').waitFor();
    await r.getByRole('button', { name: 'Open Essay draft' }).click();
    await sheet().getByRole('heading', { name: 'Essay draft' }).waitFor();
    assert((await sheet().getByText('Waiting on: Essay outline').count()) === 0, 'still waiting on a graded outline');
    await sheet().getByText(/^Your target: /).waitFor();
    await sheet().getByRole('button', { name: 'Close assignment details' }).click();
  });

  await test('no console errors during assignment work', async () => assert(errors.length === 0, errors.join('\n')));
  await ctx.close();
}
for (const [name, viewport] of VIEWPORTS) {
  const { ctx, page } = await freshContext(viewport);
  await page.getByRole('button', { name: 'Explore with sample data' }).click();
  await page.getByText('Suggested main focus').waitFor();
  await test(`assignment views at ${name} ${viewport.width}px: no sideways scrolling`, async () => {
    await page.goto(`${BASE}/#/assignments`);
    await page.getByRole('heading', { level: 1, name: 'Assignment Tracker' }).waitFor();
    if (viewport.width <= 700) {
      // Filters fold away on small screens; the toggle brings them back.
      assert(!(await page.getByLabel('Sort by').isVisible()), 'filters not folded on a phone');
      await page.getByRole('button', { name: /^Filters & sort/ }).click();
      await page.getByLabel('Sort by').waitFor();
      await page.getByRole('button', { name: /^Filters & sort/ }).click();
    }
    for (const v of ['All', 'Calendar', 'Board', 'By course']) {
      await setView(page, v);
      await page.waitForTimeout(150);
      await noHorizontalScroll(page, v);
      if (name !== 'tablet') await page.screenshot({ path: path.join(SHOTS, `p4-${v.toLowerCase().replace(' ', '-')}-${name}.png`), fullPage: v !== 'Board' || name === 'phone' });
    }
    await setView(page, 'All');
    await page.locator('.asg-title').first().click();
    await page.locator('dialog.sheet').getByRole('heading', { level: 2 }).waitFor();
    await page.waitForTimeout(300); // let the panel finish sliding in
    await noHorizontalScroll(page, 'panel');
    if (name === 'laptop' || name === 'phone') await page.screenshot({ path: path.join(SHOTS, `p4-panel-${name}.png`) });
  });
  await ctx.close();
}

console.log('\nPhase 5 · Calendar & schedule');
async function pickOption(locator, text) {
  const value = await locator.evaluate((el, t) => [...el.options].find((o) => o.textContent.includes(t))?.value, text);
  assert(value != null, `no option containing ${text}`);
  await locator.selectOption(value);
}
async function calView(page, name) {
  await page.getByRole('group', { name: 'Calendar view' }).getByRole('button', { name, exact: true }).click();
}
/** Reads one record table straight from IndexedDB, to prove what was (and was not) changed. */
async function readTable(page, table) {
  return page.evaluate(
    (t) =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('academic-command-center');
        req.onsuccess = () => {
          const tx = req.result.transaction(t, 'readonly');
          const all = tx.objectStore(t).getAll();
          all.onsuccess = () => {
            resolve(all.result);
            req.result.close();
          };
          all.onerror = () => reject(all.error);
        };
        req.onerror = () => reject(req.error);
      }),
    table,
  );
}
{
  const { ctx, page, errors } = await freshContext();
  await page.getByRole('button', { name: 'Explore with sample data' }).click();
  await page.getByText('Suggested main focus').waitFor();
  const modal = () => page.locator('dialog.modal[open]');

  await test('calendar: every view renders, and previous / next / Today navigate', async () => {
    await page.goto(`${BASE}/#/calendar?view=week&date=${isoDay(0)}`);
    await page.getByRole('heading', { level: 1, name: 'Academic Calendar' }).waitFor();
    for (const v of ['Day', 'Week', 'Month', 'Semester', 'Year', 'Agenda', 'Timeline']) {
      await calView(page, v);
      await page.waitForTimeout(100);
      assert((await page.getByRole('group', { name: 'Calendar view' }).getByRole('button', { name: v, exact: true }).getAttribute('aria-pressed')) === 'true', `${v} not selected`);
    }
    await calView(page, 'Month');
    const label = await page.locator('.cal-label').innerText();
    await page.getByRole('button', { name: /^Next/ }).click();
    const next = await page.locator('.cal-label').innerText();
    assert(next !== label, 'next did not move');
    await page.getByRole('button', { name: 'Today', exact: true }).click();
    assert((await page.locator('.cal-label').innerText()) === label, 'Today did not come back');
    await axe(page, 'Calendar month view');
    await calView(page, 'Agenda');
    await axe(page, 'Calendar agenda view');
    await calView(page, 'Week');
  });

  await test('calendar: hiding a calendar hides its items, and the choice is kept', async () => {
    await calView(page, 'Agenda');
    await page.locator('.agenda-item', { hasText: 'Work shift (sample)' }).first().waitFor();
    await page.getByRole('checkbox', { name: 'Work', exact: true }).uncheck();
    await page.waitForTimeout(150);
    assert((await page.locator('.agenda-item', { hasText: 'Work shift (sample)' }).count()) === 0, 'work shifts still shown');
    await page.reload();
    await page.getByRole('heading', { level: 1, name: 'Academic Calendar' }).waitFor();
    assert(!(await page.getByRole('checkbox', { name: 'Work', exact: true }).isChecked()), 'hidden calendar not remembered');
    await page.getByRole('checkbox', { name: 'Work', exact: true }).check();
  });

  await test('repeating event: create weekly, change one occurrence only, then delete the series', async () => {
    await calView(page, 'Agenda');
    await page.getByRole('button', { name: 'New event' }).first().click();
    await modal().getByLabel('Title').fill('Study group (e2e)');
    await modal().getByLabel(/^Date/).fill(isoDay(1));
    await modal().locator('input[type=time]').nth(0).fill('10:00');
    await modal().locator('input[type=time]').nth(1).fill('11:00');
    await pickOption(modal().getByLabel('Repeats'), 'Every week');
    await modal().getByRole('button', { name: 'Save' }).click();
    await modal().waitFor({ state: 'detached' }).catch(() => {});
    await page.waitForTimeout(200);
    const items = page.locator('.agenda-item', { hasText: 'Study group (e2e)' });
    assert((await items.count()) >= 2, `expected weekly occurrences, got ${await items.count()}`);
    await items.first().click();
    await modal().getByRole('heading', { name: 'Edit repeating event' }).waitFor();
    await modal().getByLabel('Title').fill('Study group moved (e2e)');
    await modal().getByRole('button', { name: 'Save' }).click();
    await page.getByLabel('This occurrence only').check();
    await page.getByRole('button', { name: 'Apply' }).click();
    await page.waitForTimeout(300);
    assert((await page.locator('.agenda-item', { hasText: 'Study group moved (e2e)' }).count()) === 1, 'the one occurrence did not change');
    assert((await page.locator('.agenda-item', { hasText: /Study group \(e2e\)/ }).count()) >= 1, 'the rest of the series changed too');
    // Persists across a reload.
    await page.reload();
    await page.locator('.agenda-item', { hasText: 'Study group moved (e2e)' }).waitFor();
    await page.locator('.agenda-item', { hasText: /Study group \(e2e\)/ }).first().click();
    await modal().getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Delete series' }).click();
    await page.waitForTimeout(300);
    assert((await page.locator('.agenda-item', { hasText: /Study group/ }).count()) === 0, 'series not deleted');
  });

  await test('dragging a study block moves it and never changes the assignment deadline', async () => {
    const before = (await readTable(page, 'assignments')).find((a) => a.title === 'Discussion post: source evaluation');
    await page.goto(`${BASE}/#/calendar?view=day&date=${isoDay(0)}`);
    const ev = page.locator('.tg-event', { hasText: 'Draft the discussion post' }).locator('.tg-event-btn');
    // Put the block at the top of the grid, clear of the toast at the bottom of the screen.
    await ev.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    const b = await ev.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + 8);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + 40, { steps: 4 });
    await page.mouse.move(b.x + b.width / 2, b.y + 8 + 96, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(500);
    const block = (await readTable(page, 'studySessions')).find((x) => x.title === 'Draft the discussion post');
    const h = new Date(block.plannedStart).getHours() + new Date(block.plannedStart).getMinutes() / 60;
    assert(Math.abs(h - 16.5) < 0.01, `block starts at ${h}, expected 16.5`);
    const after = (await readTable(page, 'assignments')).find((a) => a.id === before.id);
    assert(after.dueAt === before.dueAt, 'deadline changed');
  });

  await test('moving an official deadline asks first, and cancelling leaves it alone', async () => {
    const before = (await readTable(page, 'assignments')).find((a) => a.title === 'Essay outline');
    await page.goto(`${BASE}/#/calendar?view=month&date=${isoDay(0)}`);
    const chip = page.locator('.month-items .occ-chip', { hasText: 'Essay outline' }).first();
    await chip.focus();
    await page.keyboard.press('Alt+ArrowRight');
    await page.getByRole('button', { name: 'Change official deadline' }).waitFor();
    await page.getByRole('button', { name: 'Leave it as it is' }).click();
    await page.waitForTimeout(200);
    const after = (await readTable(page, 'assignments')).find((a) => a.id === before.id);
    assert(after.dueAt === before.dueAt, 'deadline changed without confirmation');
  });

  await test('assignment panel: changing a set due date needs confirmation', async () => {
    await page.goto(`${BASE}/#/assignments`);
    await page.locator('.asg-title', { hasText: 'Essay outline' }).first().click();
    const sheet = page.locator('dialog.sheet');
    await sheet.getByLabel('Due date').fill(isoDay(9));
    await sheet.getByLabel('Due date').blur();
    await page.getByRole('heading', { name: 'Change the official due date?' }).waitFor();
    await page.getByRole('button', { name: 'Keep the current date' }).click();
    await page.waitForTimeout(200);
    assert((await sheet.getByLabel('Due date').inputValue()) === isoDay(5), 'field did not revert');
    await sheet.getByRole('button', { name: 'Find time for this' }).click();
    await page.getByRole('heading', { name: /^Find time for Essay outline/ }).waitFor();
    await page.locator('dialog.modal[open]').getByRole('button', { name: 'Close' }).last().click();
    await sheet.getByRole('button', { name: 'Close assignment details' }).click();
  });

  await test('class schedule: sessions are generated within the term and skip breaks', async () => {
    await page.goto(`${BASE}/#/schedule?tab=recurring`);
    await page.getByRole('heading', { level: 1, name: 'Weekly Schedule' }).waitFor();
    await page.getByRole('button', { name: 'Add class schedule' }).click();
    await pickOption(modal().getByLabel('Course'), 'ENG 102');
    await modal().getByLabel('Tuesday').check();
    await modal().getByLabel(/^Starts/).fill('13:00');
    await modal().getByLabel(/^Ends/).fill('14:15');
    await modal().getByRole('button', { name: /^Use .*dates/ }).click();
    const preview = await modal().getByRole('status').innerText();
    assert(/skipping 1 on breaks/.test(preview), `preview: ${preview}`);
    await modal().getByRole('button', { name: 'Save' }).click();
    await page.locator('.list-row', { hasText: 'ENG 102' }).getByText(/sessions \(1 skipped for breaks\/holidays\)/).waitFor();
  });

  await test('clinicals: rotation, logged hours kept apart from scheduled hours, patient-info guard', async () => {
    await page.goto(`${BASE}/#/schedule?tab=clinicals`);
    await page.getByRole('button', { name: 'Add clinical rotation' }).click();
    await modal().getByLabel('Rotation name').fill('Med-surg rotation (e2e)');
    await modal().getByLabel('Facility').fill('Sample teaching hospital');
    await modal().getByLabel('Monday').check();
    await modal().getByLabel('Shift starts').fill('07:00');
    await modal().getByLabel('Shift ends').fill('15:00');
    await modal().getByLabel('First shift').fill(isoDay(-14));
    await modal().getByLabel('Last shift').fill(isoDay(42));
    await modal().getByLabel('Required hours').fill('90');
    await modal().getByRole('button', { name: 'Save' }).click();
    const card = page.locator('section.card', { hasText: 'Med-surg rotation (e2e)' });
    await card.getByText('0 of 90 required hours logged').waitFor();
    await card.getByRole('button', { name: 'Log hours' }).click();
    await modal().getByLabel('Hours completed').fill('8');
    await modal().getByLabel('Reflection (optional)').fill('Patient John Smith in room 12, DOB 01/02/1960');
    await modal().getByRole('button', { name: 'Log hours' }).click();
    await modal().getByText(/patient/i).first().waitFor();
    assert(await modal().isVisible(), 'saved text that looks like patient information without asking');
    await modal().getByLabel('Reflection (optional)').fill('Practised medication passes with my preceptor.');
    await modal().getByRole('button', { name: 'Log hours' }).click();
    await card.getByText('8 of 90 required hours logged').waitFor();
    const scheduled = await card.locator('dt', { hasText: 'Scheduled in total' }).locator('xpath=following-sibling::dd').innerText();
    assert(scheduled !== '8 h', 'scheduled hours were replaced by logged hours');
  });

  await test('.ics import adds events once, and exporting downloads a calendar file', async () => {
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//e2e//EN', 'BEGIN:VEVENT', 'UID:e2e-1@example.edu', `DTSTART;VALUE=DATE:${isoDay(20).replaceAll('-', '')}`, 'SUMMARY:Reading day (e2e)', 'END:VEVENT', 'BEGIN:VEVENT', 'UID:e2e-2@example.edu', `DTSTART:${isoDay(21).replaceAll('-', '')}T150000`, `DTEND:${isoDay(21).replaceAll('-', '')}T160000`, 'SUMMARY:Advising appointment (e2e)', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const file = { name: 'school.ics', mimeType: 'text/calendar', buffer: Buffer.from(ics) };
    await page.goto(`${BASE}/#/calendar?view=agenda&date=${isoDay(19)}`);
    await page.locator('summary', { hasText: 'Import, export & print' }).click();
    await page.getByRole('button', { name: 'Import .ics file' }).click();
    await modal().getByLabel('Calendar file (.ics)').setInputFiles(file);
    await modal().getByText('2 events found').waitFor();
    await modal().getByRole('button', { name: 'Import 2 events' }).click();
    await page.locator('.agenda-item', { hasText: 'Advising appointment (e2e)' }).waitFor();
    await page.getByRole('button', { name: 'Import .ics file' }).click();
    await modal().getByLabel('Calendar file (.ics)').setInputFiles(file);
    await modal().getByText('2 already on your calendar and will be skipped.').waitFor();
    await modal().getByRole('button', { name: 'Cancel' }).click();
    assert((await page.locator('.agenda-item', { hasText: 'Advising appointment (e2e)' }).count()) === 1, 'duplicate created');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export what is shown (.ics)' }).click()]);
    const body = readFileSync(await dl.path(), 'utf8');
    assert(body.startsWith('BEGIN:VCALENDAR') && body.includes('Advising appointment (e2e)'), 'export content wrong');
  });

  await test('reminders and sync are honest: in-app only, Google/Outlook not connected', async () => {
    await page.getByRole('button', { name: /^Reminders/ }).click();
    await modal().getByText(/In-app reminders only/).waitFor();
    await modal().getByRole('button', { name: 'Close' }).click();
    await page.goto(`${BASE}/#/settings#integrations`);
    await page.getByText('Phone, email and desktop notifications are not set up.').waitFor({ state: 'attached' });
    await page.locator('.list-row', { hasText: 'Google Calendar' }).getByText('Not connected').waitFor();
  });

  await test('weekly planning: goals and steps are saved', async () => {
    await page.goto(`${BASE}/#/schedule?tab=week`);
    await page.getByPlaceholder(/e\.g\./).first().fill('Finish the essay outline');
    await page.getByRole('button', { name: 'Add goal' }).click();
    await page.getByRole('checkbox', { name: 'Finish the essay outline' }).waitFor();
    await page.getByRole('button', { name: 'Mark step done' }).first().click();
    await page.getByText('1 of 5 steps').waitFor();
    await page.reload();
    await page.getByText('1 of 5 steps').waitFor();
    await axe(page, 'Weekly planning');
  });

  await test('no console errors during calendar and schedule work', async () => assert(errors.length === 0, errors.join('\n')));
  await ctx.close();
}
for (const [name, viewport] of VIEWPORTS) {
  const { ctx, page } = await freshContext(viewport);
  await page.getByRole('button', { name: 'Explore with sample data' }).click();
  await page.getByText('Suggested main focus').waitFor();
  await test(`calendar and schedule at ${name} ${viewport.width}px: no sideways scrolling`, async () => {
    await page.goto(`${BASE}/#/calendar`);
    await page.getByRole('heading', { level: 1, name: 'Academic Calendar' }).waitFor();
    for (const v of ['Day', 'Week', 'Month', 'Semester', 'Year', 'Agenda', 'Timeline']) {
      await calView(page, v);
      await page.waitForTimeout(150);
      await noHorizontalScroll(page, `calendar ${v}`);
      if (name !== 'tablet' && ['Week', 'Month', 'Agenda'].includes(v)) await page.screenshot({ path: path.join(SHOTS, `p5-cal-${v.toLowerCase()}-${name}.png`) });
    }
    for (const t of ['today', 'week', 'recurring', 'clinicals', 'insights']) {
      await page.goto(`${BASE}/#/schedule?tab=${t}`);
      await page.getByRole('heading', { level: 1, name: 'Weekly Schedule' }).waitFor();
      await page.waitForTimeout(150);
      await noHorizontalScroll(page, `schedule ${t}`);
      if (name !== 'tablet' && (t === 'today' || t === 'week')) await page.screenshot({ path: path.join(SHOTS, `p5-schedule-${t}-${name}.png`), fullPage: true });
    }
  });
  await ctx.close();
}

console.log('\nPhase 6 · Study Center (bottom-up learning)');
{
  const { ctx, page, errors } = await freshContext();
  await page.getByRole('button', { name: 'Explore with sample data' }).click();
  await page.getByText('Suggested main focus').waitFor();
  const modal = () => page.locator('dialog.modal[open]');
  const addConcept = async (name, level, extra = {}) => {
    await page.goto(`${BASE}/#/study`);
    await page.getByRole('heading', { level: 1, name: 'Study Center' }).waitFor();
    await page.getByRole('button', { name: 'Add a concept' }).first().click();
    await modal().getByLabel(/^Name/).fill(name);
    await pickOption(modal().getByLabel('Level'), level);
    if (extra.template) await pickOption(modal().getByLabel('Template'), extra.template);
    if (extra.definition) await modal().getByLabel('Definition, in your own words').fill(extra.definition);
    await modal().getByRole('button', { name: 'Add concept' }).click();
    await modal().waitFor({ state: 'detached' });
  };
  const open = async (name) => {
    const id = (await readTable(page, 'concepts')).find((c) => c.title === name).id;
    await page.goto(`${BASE}/#/study/concept/${id}`);
    await page.getByRole('heading', { level: 1, name }).waitFor();
    return id;
  };

  await test('study center opens on Learn with bottom-up as the default mode', async () => {
    await page.goto(`${BASE}/#/study`);
    await page.getByRole('heading', { level: 1, name: 'Study Center' }).waitFor();
    await page.getByRole('group', { name: 'Study Center section' }).getByRole('button', { name: 'Learn' }).waitFor();
    const mode = await page.getByLabel('Learning mode for this course').locator('option:checked').innerText();
    assert(/Your default \(Bottom-up\)/.test(mode), `mode: ${mode}`);
    // Sample data includes a small, bottom-up example in HSC 201 › Cells.
    const ladder = page.getByRole('list', { name: 'Learning levels, from foundations up' });
    await ladder.getByRole('link', { name: 'Selectively permeable membrane' }).waitFor();
    await page.locator('.rec').first().waitFor();
    assert((await page.locator('.rec').count()) <= 3, 'more than 3 recommendations shown at once');
    await axe(page, 'Study Center learn');
  });

  await test('concepts are added from terminology up and start as “Not introduced”', async () => {
    await addConcept('Osmosis (e2e)', 'Foundational terminology', { definition: 'Movement of water across a semipermeable membrane.' });
    await addConcept('Fluid balance (e2e)', 'Mechanisms');
    await addConcept('Heart failure (e2e)', 'Integrated understanding', { template: 'Disease process' });
    const cs = await readTable(page, 'concepts');
    const hf = cs.find((c) => c.title === 'Heart failure (e2e)');
    assert(hf && hf.mastery === 'not_introduced', 'mastery should start at not introduced');
    assert(hf.sections.some((s) => s.title === 'Pathophysiology') && hf.sections.some((s) => s.title === 'Normal anatomy'), 'disease template sections missing');
    await page.goto(`${BASE}/#/study`);
    const ladder = page.getByRole('list', { name: 'Learning levels, from foundations up' });
    const levels = await ladder.locator('.collapsible-toggle .h').allInnerTexts();
    assert(levels[0].includes('Foundational terminology') && levels[6].includes('Knowledge assessment'), `levels: ${levels.join(' | ')}`);
    await ladder.getByRole('link', { name: 'Osmosis (e2e)' }).waitFor();
    await axe(page, 'Study Center with concepts');
  });

  await test('prerequisites link foundations, and loops are refused', async () => {
    await open('Fluid balance (e2e)');
    const termsSection = page.locator('#section-terminology');
    if (!(await termsSection.locator('.section-body').isVisible())) await termsSection.locator('.collapsible-toggle').click();
    await pickOption(termsSection.getByLabel('Link a term'), 'Osmosis (e2e)');
    await termsSection.getByRole('button', { name: 'Link' }).click();
    await termsSection.getByText('Movement of water across a semipermeable membrane.').waitFor();
    await open('Heart failure (e2e)');
    const found = page.locator('#section-anatomy');
    if (!(await found.locator('.section-body').isVisible())) await found.locator('.collapsible-toggle').click();
    await pickOption(found.getByLabel('Add a foundation'), 'Fluid balance (e2e)');
    await found.getByRole('button', { name: 'Link' }).click();
    await found.locator('.chip', { hasText: 'Fluid balance (e2e)' }).waitFor();
    // Fluid balance cannot now build on Heart failure: it is not even offered.
    await open('Fluid balance (e2e)');
    const fb = page.locator('#section-foundations');
    if (!(await fb.locator('.section-body').isVisible())) await fb.locator('.collapsible-toggle').click();
    const offered = await fb.getByLabel('Add a foundation').locator('option').allInnerTexts().catch(() => []);
    assert(!offered.some((o) => o.includes('Heart failure')), 'a loop was offered');
  });

  await test('advanced sections wait until the basics are understood, then can be revealed', async () => {
    await open('Heart failure (e2e)');
    await page.getByText(/more advanced sections/).waitFor();
    assert((await page.locator('#section-interventions').count()) === 0, 'advanced section shown too early');
    await page.getByRole('button', { name: 'Show them now' }).click();
    await page.locator('#section-interventions').waitFor();
  });

  await test('sections can be written, marked as source text with a citation, and are remembered', async () => {
    await open('Heart failure (e2e)');
    const def = page.locator('#section-definition');
    if (!(await def.locator('.section-body').isVisible())) await def.locator('.collapsible-toggle').click();
    await def.getByRole('button', { name: /Write|Edit/ }).click();
    await def.getByRole('textbox', { name: 'Definition' }).fill('The heart cannot pump enough blood to meet the body’s needs.');
    await def.getByLabel('Copied word-for-word from a source').check();
    await def.getByRole('button', { name: 'Save section' }).click();
    await def.getByText('Say where this text comes from').waitFor();
    await def.getByLabel(/^Source/).fill('Med-surg textbook, ch. 24');
    await def.getByRole('button', { name: 'Save section' }).click();
    await def.getByText('From source').waitFor();
    await def.getByText('Source: Med-surg textbook, ch. 24').waitFor();
    await page.reload();
    await page.locator('#section-definition').getByText('The heart cannot pump enough blood').waitFor();
    await axe(page, 'Concept workspace');
  });

  await test('a custom section can be added, moved and hidden', async () => {
    await page.getByRole('button', { name: 'Add a section' }).click();
    await modal().getByLabel(/^Title/).fill('Memory hooks (e2e)');
    await modal().getByRole('button', { name: 'Add section' }).click();
    const sec = page.locator('.section-card', { hasText: 'Memory hooks (e2e)' });
    await sec.waitFor();
    if (!(await sec.locator('.section-body').isVisible())) await sec.locator('.collapsible-toggle').click();
    await sec.getByRole('button', { name: /^Hide/ }).click();
    await page.locator('.section-card', { hasText: 'Memory hooks (e2e)' }).waitFor({ state: 'detached' });
    await page.getByText(/1 hidden section/).click();
    await page.locator('.hidden-sections').getByRole('button', { name: 'Show' }).click();
    await page.locator('.section-card', { hasText: 'Memory hooks (e2e)' }).waitFor();
  });

  await test('mastery is set by you, never by finishing a study session, and Mastered asks first', async () => {
    const id = await open('Fluid balance (e2e)');
    await page.getByRole('button', { name: 'Study in focus mode' }).click();
    await page.getByRole('heading', { name: 'Study timer' }).waitFor();
    await page.getByRole('button', { name: 'Finish & log time' }).click();
    await page.waitForTimeout(300);
    assert((await readTable(page, 'concepts')).find((c) => c.id === id).mastery === 'not_introduced', 'a study session changed mastery');
    const sess = (await readTable(page, 'studySessions')).find((s) => s.conceptId === id);
    assert(sess, 'the focus session was not linked to the concept');
    await page.goto(`${BASE}/#/study/concept/${id}`);
    await page.getByRole('heading', { level: 1, name: 'Fluid balance (e2e)' }).waitFor();
    await pickOption(page.getByLabel('Where you are now'), 'Mastered');
    await page.getByRole('button', { name: 'Save mastery' }).click();
    await modal().getByRole('button', { name: 'Not yet' }).click();
    assert((await readTable(page, 'concepts')).find((c) => c.id === id).mastery === 'not_introduced', 'mastered without confirming');
    await pickOption(page.getByLabel('Where you are now'), 'Understanding');
    await page.getByRole('button', { name: 'Save mastery' }).click();
    await page.locator('.concept-badges').getByText('Understanding').waitFor();
    const c = (await readTable(page, 'concepts')).find((x) => x.id === id);
    assert(c.masteryHistory.length === 1 && c.masteryHistory[0].via === 'self', 'history not recorded');
  });

  await test('practice: wrong answers are classified, and the gap drives targeted review', async () => {
    await open('Heart failure (e2e)');
    const pr = page.locator('#section-practice');
    if (!(await pr.locator('.section-body').isVisible())) await pr.locator('.collapsible-toggle').click();
    await pr.getByRole('button', { name: 'Add a practice question' }).click();
    await modal().getByLabel(/^Question/).fill('Why does left-sided failure cause crackles? (e2e)');
    await modal().getByLabel(/^Answer/).fill('Blood backs up into the pulmonary circulation and fluid moves into the alveoli.');
    await modal().getByRole('button', { name: 'Add question' }).click();
    await modal().waitFor({ state: 'detached' });
    const card = pr.locator('.practice-card');
    await card.getByRole('button', { name: 'Show answer' }).click();
    await card.getByRole('button', { name: 'I got it wrong' }).click();
    await card.getByRole('radio', { name: 'Missing foundational knowledge' }).check();
    await card.getByRole('button', { name: 'Save reason' }).click();
    await page.waitForTimeout(200);
    const q = (await readTable(page, 'practiceQuestions')).find((x) => x.prompt.includes('(e2e)'));
    assert(q.attempts.length === 1 && q.attempts[0].gap === 'foundation', 'gap not recorded');
    await page.goto(`${BASE}/#/study?tab=practice`);
    const gap = page.locator('.gap-item', { hasText: 'Missing foundational knowledge' });
    await gap.waitFor();
    // Bottom-up: review the missing foundation, not the advanced concept again.
    await gap.getByRole('link', { name: /Review “Osmosis \(e2e\)”|Review “Fluid balance \(e2e\)”/ }).waitFor();
    await axe(page, 'Practice & gaps');
  });

  await test('“I’m struggling” points back to the foundations underneath', async () => {
    await open('Heart failure (e2e)');
    await page.getByRole('button', { name: 'I’m struggling with this' }).click();
    const card = page.getByRole('region', { name: 'Finding this hard?' });
    await card.getByText('Review these foundations first').waitFor();
    await card.getByRole('link', { name: 'Osmosis (e2e)' }).waitFor();
    await page.goto(`${BASE}/#/study`);
    await page.locator('.rec', { hasText: /Review “Osmosis \(e2e\)” first/ }).waitFor();
  });

  await test('question inbox: capture, answer with references, and it leaves recommendations', async () => {
    await page.goto(`${BASE}/#/study?tab=questions`);
    await page.getByRole('button', { name: 'Add a question' }).click();
    await modal().getByLabel(/^Your question/).fill('Why do loop diuretics cause hypokalemia? (e2e)');
    await pickOption(modal().getByLabel('Where it came up'), 'Clinical');
    await pickOption(modal().getByLabel('Priority'), 'High');
    await modal().getByRole('button', { name: 'Add question' }).click();
    const item = page.locator('.question-item', { hasText: 'loop diuretics' });
    await item.waitFor();
    await item.getByRole('button', { name: 'Answer' }).click();
    await item.getByRole('button', { name: 'Mark answered' }).click();
    await item.getByText('Write the answer before marking it answered.').waitFor();
    await item.getByLabel('Answer').fill('More sodium reaches the distal tubule, where it is exchanged for potassium.');
    await item.getByLabel('Supporting references').fill('Pharmacology text, ch. 30');
    await item.getByRole('button', { name: 'Mark answered' }).click();
    await page.locator('.question-item', { hasText: 'loop diuretics' }).waitFor({ state: 'detached' });
    const saved = (await readTable(page, 'learningQuestions')).find((x) => x.question.includes('(e2e)'));
    assert(saved.status === 'answered' && saved.references[0] === 'Pharmacology text, ch. 30' && saved.capturedIn === 'clinical', 'answer not saved');
    await axe(page, 'Question inbox');
  });

  await test('importing terms copies definitions exactly, keeps the citation and never duplicates', async () => {
    await open('Fluid balance (e2e)');
    const t = page.locator('#section-terminology');
    if (!(await t.locator('.section-body').isVisible())) await t.locator('.collapsible-toggle').click();
    await t.getByRole('button', { name: 'Import terms from your notes' }).click();
    await modal().getByLabel('Text to import').fill('Osmosis (e2e): already here\nTonicity (e2e): the ability of a solution to change cell volume\nLecture at 10:30: bring textbook');
    await modal().getByText('Found 2 terms').waitFor();
    await modal().getByRole('button', { name: /^Import 2 terms/ }).click();
    await modal().getByText(/Say where these terms come from/).waitFor();
    await modal().getByLabel(/^Where it comes from/).fill('Week 2 glossary');
    await modal().getByRole('button', { name: /^Import 2 terms/ }).click();
    await modal().waitFor({ state: 'detached' });
    const cs = await readTable(page, 'concepts');
    assert(cs.filter((c) => c.title === 'Osmosis (e2e)').length === 1, 'duplicate term created');
    const ton = cs.find((c) => c.title === 'Tonicity (e2e)');
    const def = ton.sections.find((s) => s.key === 'definition');
    assert(def.body === 'the ability of a solution to change cell volume' && def.origin === 'source' && def.sources[0].citation === 'Week 2 glossary', 'source text not preserved');
  });

  await test('concept map: concepts are buttons, selecting one shows foundations and the sequence', async () => {
    await page.goto(`${BASE}/#/study?tab=map`);
    await page.getByRole('button', { name: /Heart failure \(e2e\)/ }).first().click();
    const detail = page.locator('.map-detail');
    await detail.getByRole('heading', { name: 'Heart failure (e2e)' }).waitFor();
    await detail.getByRole('button', { name: 'Fluid balance (e2e)' }).first().waitFor();
    const seq = await page.locator('.sequence li').allInnerTexts();
    const pos = (s) => seq.findIndex((x) => x.includes(s));
    assert(pos('Osmosis (e2e)') < pos('Fluid balance (e2e)') && pos('Fluid balance (e2e)') < pos('Heart failure (e2e)'), `sequence: ${seq.join(' | ')}`);
    await axe(page, 'Concept map');
  });

  await test('each course can use its own learning mode; quick review hides nonessential sections', async () => {
    const id = await open('Heart failure (e2e)');
    await pickOption(page.getByLabel('Learning mode for this course'), 'Quick review');
    await page.locator('#section-pathophysiology').waitFor();
    assert((await page.locator('#section-etiology').count()) === 0, 'nonessential section shown in quick review');
    const prefs = (await readTable(page, 'preferences'))[0];
    assert(prefs.learning.mode === 'bottom_up' && Object.values(prefs.learning.courseModes).includes('quick_review'), 'course mode not saved separately');
    await pickOption(page.getByLabel('Learning mode for this course'), 'Your default');
    await page.locator('#section-etiology').waitFor();
    assert(id, 'no id');
  });

  await test('exam prep and progress tabs render with honest AI status', async () => {
    await page.goto(`${BASE}/#/study?tab=exams`);
    await page.getByRole('heading', { level: 1, name: 'Study Center' }).waitFor();
    await axe(page, 'Exam prep');
    await page.goto(`${BASE}/#/study?tab=progress`);
    await page.getByText('Understood or better').waitFor();
    await axe(page, 'Progress');
    await page.goto(`${BASE}/#/settings#integrations`);
    await page.locator('.list-row', { hasText: 'AI learning support' }).getByText('Not configured', { exact: true }).waitFor();
  });

  await test('deleting a concept asks first and removes every link to it', async () => {
    const id = await open('Fluid balance (e2e)');
    await page.getByRole('button', { name: 'Delete concept' }).click();
    await modal().getByLabel(/Type/).fill('delete');
    await modal().getByRole('button', { name: 'Delete concept' }).click();
    await page.getByRole('heading', { level: 1, name: 'Study Center' }).waitFor();
    const cs = (await readTable(page, 'concepts')).filter((c) => !c.archived);
    assert(!cs.some((c) => c.id === id), 'not deleted');
    assert(!cs.some((c) => c.prerequisites.includes(id) || c.related.includes(id)), 'dangling link');
  });

  await test('integrations: dashboard, course page, assignment panel and calendar link to concepts', async () => {
    await page.goto(BASE);
    // The earlier focus session leaves focus mode on, as it does for any session.
    const exit = page.getByRole('button', { name: 'Exit focus mode' });
    if (await exit.isVisible()) await exit.click();
    const w = region(page, 'Study next');
    await w.locator('.rec').first().waitFor();
    await w.getByRole('link', { name: 'Study Center' }).waitFor();
    // Course page → Study Center opens on that course.
    const hsc = (await readTable(page, 'courses')).find((c) => c.code === 'HSC 201');
    await page.goto(`${BASE}/#/courses/${hsc.id}`);
    await page.getByRole('button', { name: 'Study concepts' }).click();
    await page.getByRole('heading', { level: 1, name: 'Study Center' }).waitFor();
    assert((await page.getByLabel('Course').first().locator('option:checked').innerText()).startsWith('HSC 201'), 'course not carried over');
    // Assignment panel: link a concept; completing work never changes mastery.
    await page.goto(`${BASE}/#/assignments`);
    await page.locator('.asg-item', { hasText: 'Lab report: cell structure' }).locator('.asg-title').click();
    const sheet = page.locator('dialog.sheet');
    const rel = sheet.getByRole('region', { name: 'Related concepts' });
    await rel.getByRole('button', { name: 'Choose concepts' }).click();
    await modal().getByRole('checkbox', { name: 'Diffusion' }).check();
    await modal().getByRole('button', { name: 'Save' }).click();
    await rel.getByRole('link', { name: 'Diffusion' }).waitFor();
    const a = (await readTable(page, 'assignments')).find((x) => x.title === 'Lab report: cell structure');
    const diff = (await readTable(page, 'concepts')).find((x) => x.title === 'Diffusion');
    assert(a.conceptIds.includes(diff.id), 'concept not linked to the assignment');
    await page.keyboard.press('Escape');
    // Exam on the calendar → Review concepts.
    const exam = (await readTable(page, 'exams'))[0];
    await page.goto(`${BASE}/#/calendar?view=agenda&date=${exam.startsAt.slice(0, 10)}`);
    await page.locator('.agenda-item', { hasText: exam.title }).first().click();
    await modal().getByRole('link', { name: 'Review concepts' }).click();
    await page.locator('.card', { hasText: exam.title }).getByRole('link', { name: 'Osmosis' }).waitFor();
    await axe(page, 'Exam prep with linked concepts');
  });

  await test('no console errors in the Study Center', async () => assert(errors.length === 0, errors.join('\n')));
  await ctx.close();
}
for (const [name, viewport] of VIEWPORTS) {
  const { ctx, page } = await freshContext(viewport);
  await page.getByRole('button', { name: 'Explore with sample data' }).click();
  await page.getByText('Suggested main focus').waitFor();
  await test(`study center at ${name} ${viewport.width}px: no sideways scrolling`, async () => {
    for (const t of ['learn', 'map', 'questions', 'practice', 'exams', 'progress']) {
      await page.goto(`${BASE}/#/study?tab=${t}`);
      await page.getByRole('heading', { level: 1, name: 'Study Center' }).waitFor();
      await page.waitForTimeout(150);
      await noHorizontalScroll(page, `study ${t}`);
      if (name !== 'tablet' && (t === 'learn' || t === 'map')) await page.screenshot({ path: path.join(SHOTS, `p6-study-${t}-${name}.png`), fullPage: true });
    }
    const id = (await readTable(page, 'concepts'))[0]?.id;
    if (id) {
      await page.goto(`${BASE}/#/study/concept/${id}`);
      await page.waitForTimeout(200);
      await noHorizontalScroll(page, 'concept workspace');
      if (name !== 'tablet') await page.screenshot({ path: path.join(SHOTS, `p6-concept-${name}.png`), fullPage: true });
    }
  });
  await ctx.close();
}

await browser.close();
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
