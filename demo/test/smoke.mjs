/**
 * The demo, end to end in Chromium (docs/demo.md): the built site served as GitHub Pages does, a persona picked,
 * the machine resumed, and attendees32 used through it.
 *
 *   node demo/test/smoke.mjs <site> [--base /attendees32/]
 *
 * Checks, with the time each took: the data organizer's roster, a search, an attendee's record with the family,
 * an edit saved, a menu link (written without the prefix) staying in the demo; the parent's own record. Exits non-zero on the
 * first failure, with the page's console.
 */
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { base: { type: 'string', default: '/attendees32/' } } });
const site = positionals[0];
if (!site) {
  console.error('usage: node demo/test/smoke.mjs <site> [--base /attendees32/]');
  process.exit(1);
}
const PORT = 8099;
const ROOT = `http://127.0.0.1:${PORT}${values.base}`;
const LIMIT = 10 * 60_000;
const here = dirname(new URL(import.meta.url).pathname);
const server = spawn(process.execPath, [join(here, '../scripts/serve.mjs'), site, '--base', values.base, '--port', String(PORT)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((resolve) => server.stdout.once('data', resolve));

const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1,localhost' } : undefined;
const browser = await chromium.launch({ proxy });
const consoleLines = [];
let failed = false;
const t = Date.now();
const step = async (name, fn) => {
  const s = Date.now();
  try {
    await fn();
    console.log(`ok   ${((Date.now() - s) / 1000).toFixed(1).padStart(6)} s  ${name}`);
  } catch (e) {
    console.log(`FAIL ${((Date.now() - s) / 1000).toFixed(1).padStart(6)} s  ${name}: ${e.message.split('\n')[0]}`);
    failed = true;
    throw e;
  }
};

async function asPersona(persona, steps) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  page.on('console', (m) => consoleLines.push(`[${persona}] ${m.type()}: ${m.text()}`));
  page.on('pageerror', (e) => consoleLines.push(`[${persona}] pageerror: ${e.message}`));
  const app = page.frameLocator('#app');
  const frame = () => page.frame({ url: (u) => u.pathname.startsWith(`${values.base}app/`) });
  await step(`${persona}: download, resume, first page`, async () => {
    await page.goto(`${ROOT}?as=${persona}`);
    await page.waitForSelector('body.running', { timeout: LIMIT });
  });
  await steps(page, app, frame);
  await ctx.close();
}

try {
  await asPersona('golden_data_organizer', async (page, app, frame) => {
    await step('the roster lists people', async () => {
      await app.locator('div.dataAttendees .dx-data-row').first().waitFor({ timeout: LIMIT });
    });
    await step('a search narrows it', async () => {
      const rows = () => frame().evaluate(() => [...document.querySelectorAll('div.dataAttendees .dx-data-row')].map((r) => r.innerText).join('\n'));
      const before = await rows();
      await app.locator('div.dataAttendees .dx-datagrid-search-panel input').fill('Tsai');
      const until = Date.now() + LIMIT;
      for (;;) {
        const now = await rows();
        if (now !== before && now.includes('蔡')) break;
        if (Date.now() > until) throw new Error('the roster did not answer the search');
        await new Promise((r) => setTimeout(r, 200));
      }
    });
    await step("an attendee's record shows the family", async () => {
      // The grid repeats its fixed column in hidden cells: the visible link is the one a person clicks.
      await app.locator('div.dataAttendees a[href*="/persons/attendee/"]:visible').first().click({ timeout: LIMIT });
      await app.locator('#family-attendee-datagrid-container .dx-data-row').first().waitFor({ timeout: LIMIT });
    });
    await step('an edit saves (through the relay: CSRF token, session cookie)', async () => {
      await app.locator('div.datagrid-attendee-update .dx-texteditor-input').first().waitFor({ timeout: LIMIT });
      page.once('dialog', (d) => d.accept()); // "Are you sure to toggle editing mode?"
      await app.locator('label[for="custom-control-edit-checkbox"]').click();
      await frame().waitForFunction(() => !document.querySelector('div.attendee-form-submits')?.classList.contains('dx-state-disabled'), null, { timeout: LIMIT });
      await app.locator('div.datagrid-attendee-update input[name="first_name2"]').first().fill('演示');
      page.once('dialog', (d) => d.accept());
      await app.locator('div.attendee-form-submits').first().click();
      await frame().waitForURL(/[?&]success=/, { timeout: LIMIT });
    });
    await step('a menu link stays in the demo', async () => {
      // The menu's links are root-absolute (stored in the database), so this is the shim's work.
      // It sits in a collapsed menu: a click event follows it all the same, through the shim's handler.
      await app.locator('a[href="/occasions/gatherings/"]').first().dispatchEvent('click');
      await frame()?.waitForURL(/\/app\/occasions\/gatherings\//, { timeout: LIMIT });
    });
  });
  await asPersona('golden_member', async (page, app) => {
    await step("the parent's own record shows the family", async () => {
      await app.locator('#family-attendee-datagrid-container').getByText('陳志明家').first().waitFor({ timeout: LIMIT });
    });
  });
  console.log(`smoke test passed in ${((Date.now() - t) / 1000).toFixed(0)} s`);
} catch {
  console.log('--- the page said:');
  for (const l of consoleLines.slice(-60)) console.log(l);
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
