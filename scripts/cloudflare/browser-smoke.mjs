#!/usr/bin/env node
// Browser smoke test of the gated Cloudflare qualification Worker (docs/operations/DEVIZIA_CLOUDFLARE_FREE.md § 5).
// Synthetic pilot account of the Supabase isolat only. Inputs (environment): QUAL_GATE_PASSWORD, QA_PILOT_EMAIL,
// QA_PILOT_PASSWORD. Usage: node scripts/cloudflare/browser-smoke.mjs <output-dir>
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const APP = 'https://devisia-qualification.piecolorama.workers.dev';
const PILOT_PROJECT = '1a353f3b-ef51-4dcb-bbb8-74fd973cdc8a';
const WITNESS_PROJECT = 'aa4cf625-be76-4671-8a56-bfddd3a77d78';
const [outDir] = process.argv.slice(2);
assert.ok(outDir, 'usage: browser-smoke.mjs <output-dir>');
for (const name of ['QUAL_GATE_PASSWORD', 'QA_PILOT_EMAIL', 'QA_PILOT_PASSWORD']) assert.ok(process.env[name], `${name} missing`);
await mkdir(outDir, { recursive: true });

// Installed Google Chrome by default: no browser download is needed.
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
const report = { target: APP, startedAt: new Date().toISOString(), viewports: {} };
try {
  for (const [label, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
    const context = await browser.newContext({
      viewport,
      httpCredentials: { username: 'qualification', password: process.env.QUAL_GATE_PASSWORD, origin: APP },
    });
    const page = await context.newPage();
    const consoleErrors = [];
    const foreignHosts = new Set();
    page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 200)); });
    page.on('request', (request) => {
      const host = new URL(request.url()).hostname;
      if (!['devisia-qualification.piecolorama.workers.dev', 'vibvekzkhadsiabfvhkp.supabase.co'].includes(host)) foreignHosts.add(host);
    });
    const checks = {};

    await page.goto(`${APP}/auth/login`);
    await page.fill('#email', process.env.QA_PILOT_EMAIL);
    await page.fill('#password', process.env.QA_PILOT_PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForURL('**/dashboard', { timeout: 30_000 });
    checks.login = 'dashboard';

    await page.goto(`${APP}/project/${PILOT_PROJECT}`);
    const title = page.locator('h1').first();
    await title.waitFor({ timeout: 30_000 });
    checks.projectTitle = (await title.textContent())?.trim();
    checks.tabs = await page.locator('[role="tab"]').allTextContents();
    await page.screenshot({ path: `${outDir}/project-${label}.png`, fullPage: false });

    const plansTab = page.getByRole('tab', { name: /plans/i });
    if (await plansTab.count()) {
      await plansTab.first().click();
      await page.waitForTimeout(3_000);
      checks.plansTab = 'opened';
      await page.screenshot({ path: `${outDir}/plans-${label}.png`, fullPage: false });
    } else {
      checks.plansTab = 'absent';
    }

    await page.goto(`${APP}/project/${WITNESS_PROJECT}`);
    await page.waitForTimeout(5_000);
    checks.otherCompany = { url: page.url().replace(APP, ''), heading: (await page.locator('h1').first().textContent().catch(() => null))?.trim() ?? null };

    checks.consoleErrors = consoleErrors;
    checks.foreignHosts = [...foreignHosts];
    report.viewports[label] = checks;
    await context.close();
  }
} finally {
  await browser.close();
  report.finishedAt = new Date().toISOString();
  await writeFile(`${outDir}/browser-smoke.json`, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
}
