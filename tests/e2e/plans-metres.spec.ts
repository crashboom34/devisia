import { expect, test } from '@playwright/test';

const viewports = [
  { width: 390, height: 844, name: 'mobile-390' },
  { width: 768, height: 1024, name: 'tablette-768' },
  { width: 1440, height: 1000, name: 'bureau-1440' },
  { width: 1920, height: 1080, name: 'bureau-1920' },
];

test('mesure un plan coté et prépare un brouillon sans réseau métier', async ({ page }) => {
  const businessRequests: string[] = [];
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
  await page.getByRole('button', { name: 'Valider ce métré' }).click();
  await page.getByRole('button', { name: 'Utiliser dans mon devis' }).click();
  await expect(page.getByText('Prix à compléter')).toBeVisible();
  await page.getByRole('button', { name: 'Créer le brouillon' }).click();
  await expect(page.getByText('Brouillon synthétique créé localement.')).toBeVisible();
  expect(businessRequests).toEqual([]);
});

for (const viewport of viewports) {
  test(`reste lisible en ${viewport.name}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto('/demo/plans', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('plans-workspace')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Choisir des fichiers' })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath(`${viewport.name}.png`), fullPage: true });
  });
}
