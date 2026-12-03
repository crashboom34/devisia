import { expect, test } from '@playwright/test';

const viewports = [
  { width: 390, height: 844, name: 'mobile-390' },
  { width: 768, height: 1024, name: 'tablette-768' },
  { width: 1440, height: 1000, name: 'bureau-1440' },
  { width: 1920, height: 1080, name: 'bureau-1920' },
];

const isKnownGlobalFontCspError = (text: string) =>
  text.includes('fonts.googleapis.com') && text.includes('Content Security Policy');

test('mesure un plan coté et prépare un brouillon sans réseau métier', async ({ page }) => {
  const businessRequests: string[] = [];
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && !isKnownGlobalFontCspError(message.text())) consoleErrors.push(message.text());
  });
  page.on('request', (request) => {
    const url = request.url();
    if (/\/api\/projects\/|supabase\.co|analyze-plan-page/.test(url)) businessRequests.push(url);
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/demo/plans', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Du plan au métré vérifiable' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'atelier-cote.pdf' })).toBeVisible();
  const canvas = page.getByTestId('plan-canvas');
  await expect(canvas.locator('canvas')).toHaveJSProperty('width', 960);
  const excerpts = page.getByRole('group', { name: 'Extraits à transmettre à l’analyse' });
  await expect(excerpts.locator('input[type="checkbox"]:checked')).toHaveCount(2);
  await excerpts.locator('input[type="checkbox"]:not(:checked)').first().check();
  await expect(excerpts.locator('input[type="checkbox"]:checked')).toHaveCount(3);

  await page.getByRole('button', { name: 'Calibrer' }).click();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('Plan non affiché');
  const clickAt = (x: number, y: number) => canvas.click({ position: { x: box.width * x, y: box.height * y } });
  await clickAt(110 / 600, 118 / 400);
  await clickAt(410 / 600, 118 / 400);
  await page.getByRole('button', { name: "Valider l’échelle" }).click();
  await expect(page.getByText('Échelle calibrée')).toBeVisible();

  await page.getByRole('button', { name: 'Surface' }).click();
  await clickAt(110 / 600, 118 / 400);
  await clickAt(410 / 600, 118 / 400);
  await clickAt(410 / 600, 318 / 400);
  await clickAt(110 / 600, 318 / 400);
  await page.getByRole('button', { name: 'Ajouter le métré' }).click();
  await expect(page.getByText(/24,0\d m²/)).toBeVisible();
  await page.getByLabel('Corriger la quantité').fill('25');
  await page.getByRole('button', { name: 'Corriger', exact: true }).click();
  await expect(page.getByText('25 m²')).toBeVisible();
  await page.getByRole('button', { name: 'Valider ce métré' }).click();
  await expect(page.getByText('Métré validé.')).toBeVisible();
  await page.getByRole('button', { name: 'Utiliser dans mon devis' }).click();
  await expect(page.getByText('Métré validé.')).toHaveCount(0);
  await expect(page.getByText('Prix à compléter')).toBeVisible();
  await page.getByRole('button', { name: 'Créer le brouillon' }).click();
  await expect(page.getByText('Brouillon synthétique créé localement.')).toBeVisible();
  expect(businessRequests).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test('refuse un fichier trop volumineux avant tout envoi', async ({ page }) => {
  const businessRequests: string[] = [];
  page.on('request', (request) => {
    if (/\/api\/projects\/|supabase\.co|analyze-plan-page/.test(request.url())) businessRequests.push(request.url());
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
  test(`reste lisible en ${viewport.name}`, async ({ page }, testInfo) => {
    const consoleErrors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' && !isKnownGlobalFontCspError(message.text())) consoleErrors.push(message.text());
    });
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto('/demo/plans', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('plans-workspace')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Choisir des fichiers' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'atelier-cote.pdf' })).toBeVisible();
    await expect(page.getByText('Cotes explicites détectées')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath(`${viewport.name}.png`), fullPage: true });
    expect(consoleErrors).toEqual([]);
  });
}
