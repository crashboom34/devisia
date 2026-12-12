import { expect, test } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const evidenceDir = 'D:/Devisia-v131-preuves/interface';
mkdirSync(evidenceDir, { recursive: true });

const viewports = [
  { width: 390, height: 844, name: 'mobile-390' },
  { width: 768, height: 1024, name: 'tablette-768' },
  { width: 1440, height: 1000, name: 'bureau-1440' },
  { width: 1920, height: 1080, name: 'bureau-1920' },
];

const isKnownGlobalFontCspError = (text: string) =>
  text.includes('fonts.googleapis.com') && text.includes('Content Security Policy');

test('analyse, corrige, valide un lot et prépare un brouillon sans réseau métier', async ({ page }) => {
  const businessRequests: string[] = [];
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && !isKnownGlobalFontCspError(message.text())) consoleErrors.push(message.text());
  });
  page.on('request', (request) => {
    const url = request.url();
    if (/\/api\/projects\/|supabase\.co|analyze-plan-page|analyze-plan-visual/.test(url)) businessRequests.push(url);
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/demo/plans', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Du plan au métré vérifiable' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'atelier-cote.pdf' })).toBeVisible();
  await page.getByRole('button', { name: /^maison-plain-pied\.pdf v1/ }).click();
  await expect(page.getByRole('heading', { name: 'maison-plain-pied.pdf' })).toBeVisible();
  await expect(page.getByTestId('plan-canvas').locator('canvas')).not.toHaveJSProperty('width', 300);
  await page.getByRole('button', { name: 'Analyser automatiquement' }).click();
  const results = page.getByTestId('takeoff-results');
  await expect(results).toBeVisible();
  await expect(results.getByText('Sol · Séjour')).toBeVisible();
  const factsDisclosure = results.locator('details').filter({ hasText: 'Cotes et annotations' });
  await expect(factsDisclosure).not.toHaveAttribute('open', '');
  await factsDisclosure.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(factsDisclosure).toHaveAttribute('open', '');
  const writtenWidth = factsDisclosure.getByRole('button', { name: 'Afficher la source de largeur · 5.00 x 4.00 m' });
  await expect(writtenWidth).toContainText('5 m');
  await expect(writtenWidth).toContainText('Source : 5.00 x 4.00 m');
  await writtenWidth.focus();
  await page.keyboard.press('Enter');
  await expect(writtenWidth).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('takeoff-fact-source')).toBeVisible();
  const sejourProposal = results.locator('[data-testid^="takeoff-proposal-"]').filter({ hasText: 'Sol · Séjour' });
  await sejourProposal.getByRole('button', { name: 'Ajouter aux métrés' }).click();
  await expect(page.getByText('Proposition ajoutée aux métrés. Contrôlez-la puis validez-la.')).toBeVisible();
  await page.getByLabel('Corriger la quantité').fill('25');
  await page.getByRole('button', { name: 'Corriger', exact: true }).click();
  await expect(page.getByRole('button', { name: /Sol · Séjour.*25 m².*À vérifier/ })).toBeVisible();
  await page.getByRole('button', { name: 'Valider le lot' }).click();
  await expect(page.getByText('1 métré(s) du lot « Revêtements de sol » validé(s).')).toBeVisible();
  await page.getByRole('button', { name: 'Utiliser dans mon devis' }).click();
  await expect(page.getByText('Métré validé.')).toHaveCount(0);
  await expect(page.getByText('Prix à compléter')).toBeVisible();
  await page.getByRole('button', { name: 'Créer le brouillon' }).click();
  await expect(page.getByText('Brouillon synthétique créé localement.')).toBeVisible();
  expect(businessRequests).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test('lit réellement un plan scanné avec les ressources OCR locales', async ({ page }) => {
  const externalOcrRequests: string[] = [];
  const localOcrRequests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/plans-ocr/')) localOcrRequests.push(url.pathname);
    if (/tesseract|jsdelivr|unpkg|githubusercontent/i.test(url.hostname)) externalOcrRequests.push(request.url());
  });
  await page.goto('/demo/plans', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'atelier-cote.pdf' })).toBeVisible();
  await page.locator('input[type="file"][multiple]').setInputFiles({
    name: 'plan-scanne.pdf',
    mimeType: 'application/pdf',
    buffer: readFileSync(path.join(process.cwd(), 'public/plans-takeoff-corpus/plan-scanne.pdf')),
  });
  await page.getByRole('button', { name: /^plan-scanne\.pdf v1/ }).click();
  await expect(page.getByRole('heading', { name: 'plan-scanne.pdf' })).toBeVisible();
  await page.getByRole('button', { name: 'Analyser automatiquement' }).click();
  await expect(page.getByText(/ligne\(s\) lue\(s\) localement|Aucune quantité fiable proposée/)).toBeVisible({ timeout: 45_000 });
  expect(localOcrRequests).toEqual(expect.arrayContaining([
    '/plans-ocr/tesseract-7.0.0-core-7.0.0-fra-1.0.0/worker.min.js',
    '/plans-ocr/tesseract-7.0.0-core-7.0.0-fra-1.0.0/fra.traineddata.gz',
  ]));
  expect(externalOcrRequests).toEqual([]);
});

test('refuse un fichier trop volumineux avant tout envoi', async ({ page }) => {
  const businessRequests: string[] = [];
  page.on('request', (request) => {
    if (/\/api\/projects\/|supabase\.co|analyze-plan-page|analyze-plan-visual/.test(request.url())) businessRequests.push(request.url());
  });
  await page.goto('/demo/plans', { waitUntil: 'domcontentloaded' });
  await page.locator('input[type="file"][multiple]').setInputFiles({
    name: 'plan-trop-lourd.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.alloc(20 * 1024 * 1024 + 1),
  });
  await expect(page.getByText('plan-trop-lourd.pdf : plus de 20 Mo')).toBeVisible();
  expect(businessRequests).toEqual([]);
});

for (const viewport of viewports) {
  test(`reste lisible en ${viewport.name}`, async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' && !isKnownGlobalFontCspError(message.text())) consoleErrors.push(message.text());
    });
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto('/demo/plans', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('plans-workspace')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Choisir des fichiers' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'atelier-cote.pdf' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Analyser automatiquement' })).toBeVisible();
    await page.waitForFunction(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="plan-canvas"] canvas');
      return Boolean(canvas && canvas.width > 450 && canvas.height > 250);
    });
    await expect(page.locator('.animate-spin')).toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: path.join(evidenceDir, `${viewport.name}.png`), fullPage: true });
    expect(consoleErrors).toEqual([]);
  });
}
