import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const target = new URL(process.argv[2] || 'http://127.0.0.1:3183/demo/plans');
assert(['127.0.0.1', 'localhost'].includes(target.hostname) || /^devisia-.*\.vercel\.app$/.test(target.hostname));
assert.equal(target.pathname, '/demo/plans');
const output = resolve(process.argv[3] || 'test-results/project-knowledge');
await mkdir(output, { recursive: true });

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const browser = await chromium.launch({ executablePath, channel: !executablePath && process.platform === 'win32' ? 'msedge' : undefined });
const receipt = [];
const fixture = 'chantier-temoin-v133.pdf';
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.setDefaultTimeout(20_000);
    const errors = [];
    const foreign = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route(/.*/, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === target.origin) return route.continue();
      const passiveFont = process.env.PLANS_CI_BLOCK_STATIC_FONTS === 'true'
        && ['font', 'stylesheet'].includes(request.resourceType()) && ['fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname);
      if (!passiveFont) foreign.push(url.hostname);
      return route.abort();
    });
    const dossier = page.getByRole('region', { name: 'Analyse du dossier' });
    const results = page.getByTestId('takeoff-results');
    const knowledge = page.getByRole('region', { name: 'Informations du chantier' });
    const volumeView = page.getByRole('region', { name: 'Vue volumique des plans' });
    const measures = page.getByText('Métrés du dossier', { exact: true }).locator('../..');

    async function openFixture() {
      await dossier.waitFor();
      await page.getByRole('button', { name: 'Ouvrir le dossier témoin V1.3.3' }).click();
      await dossier.getByText('Choisir les PDF', { exact: true }).click();
      await dossier.getByRole('checkbox', { name: fixture + ' · v1' }).waitFor();
      await dossier.getByRole('checkbox', { name: /maison-plain-pied/ }).uncheck();
      await dossier.getByRole('checkbox', { name: /atelier-cote/ }).uncheck();
      await dossier.getByRole('button', { name: 'Analyser le dossier', exact: true }).click();
      await dossier.getByText('4 pages lues · voir par niveau').waitFor();
    }

    async function addAndValidate(label) {
      const proposal = results.getByRole('button', { name: new RegExp('^' + label) }).locator('..');
      await proposal.getByRole('button', { name: 'Ajouter aux métrés' }).click();
      await page.getByRole('button', { name: 'Valider ce métré', exact: true }).click();
      await measures.getByRole('button', { name: new RegExp('^' + label + '.*Validé') }).waitFor();
    }

    await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    await openFixture();
    // The sample has no building reference in its filename. Do not combine
    // different pages until the operator explicitly identifies their scope.
    assert.equal(await dossier.getByRole('button', { name: 'Utiliser après contrôle' }).count(), 0);
    for (const number of [1, 2, 3]) {
      const row = dossier.locator('form').filter({ hasText: fixture + ' · v1 · p. ' + number + ' ·' });
      await row.locator('input[name="building"]').fill('Villa A');
      await row.locator('input[name="level"]').fill('RDC');
      await row.locator('select[name="kind"]').selectOption({ label: number === 1 ? 'Plan de niveau' : 'Coupe' });
      await row.getByRole('button', { name: 'Confirmer la planche' }).click();
      await row.getByRole('button', { name: 'Actualiser', exact: true }).waitFor();
    }
    await dossier.getByText(/Hauteurs incompatibles/).waitFor();
    assert.equal(await dossier.getByRole('button', { name: 'Utiliser après contrôle' }).count(), 0);
    await dossier.getByText('4 pages lues · voir par niveau').click();
    await dossier.getByRole('checkbox', { name: 'Retenir ' + fixture + ', page 3' }).uncheck();
    await dossier.getByRole('button', { name: 'Utiliser après contrôle' }).click();
    await page.getByRole('button', { name: 'Valider ce métré', exact: true }).click();
    await measures.getByRole('button', { name: /Volume intérieur · Séjour.*50.*Validé/ }).waitFor();
    await knowledge.getByRole('button', { name: 'Corriger Hauteur sous plafond · Séjour' }).click();
    await knowledge.getByRole('textbox', { name: /Nouvelle valeur/ }).fill('2,60');
    await knowledge.getByRole('button', { name: 'Enregistrer la valeur validée' }).click();
    await measures.getByRole('button', { name: /Volume intérieur · Séjour.*50.*Obsolète/ }).waitFor();
    await knowledge.getByText('Historique des corrections').click();
    await knowledge.getByText(/Hauteur sous plafond · Séjour · 2.5 m · v1/).waitFor();
    await dossier.getByRole('button', { name: 'Utiliser après contrôle' }).click();
    await page.getByRole('button', { name: 'Valider ce métré', exact: true }).click();
    await measures.getByRole('button', { name: /Volume intérieur · Séjour.*52.*Validé/ }).waitFor();

    await addAndValidate('Sol · Séjour');
    await results.getByText('Cotes et annotations', { exact: true }).click();
    await results.getByRole('button', { name: 'Afficher la source de Surface totale des travaux' }).click();
    await results.getByRole('button', { name: 'Valider cette information' }).click();
    await knowledge.getByText('Surface totale des travaux · 32 m²').waitFor();
    await page.getByRole('button', { name: 'Préparer l’affinage' }).click();
    await page.getByText(/Repris dans l’affinage · 32 m²/).waitFor();
    assert.equal(await page.getByText('Quelle est la surface totale des travaux ?', { exact: true }).count(), 0);
    await page.getByText('Quelles sont les contraintes d’accès au chantier ?', { exact: true }).waitFor();
    await dossier.getByRole('button', { name: /chantier-temoin-v133\.pdf · v1 · p\. 4 · plan de niveau/i }).click();
    await addAndValidate('Sol · Bureau');
    await addAndValidate('Volume intérieur · Bureau');
    await volumeView.getByRole('button', { name: 'Sélectionner Séjour' }).waitFor();
    await volumeView.getByRole('button', { name: 'Sélectionner Bureau' }).waitFor();
    await volumeView.getByLabel('Niveau').selectOption('R+1');
    assert.equal(await volumeView.getByRole('button', { name: 'Sélectionner Séjour' }).count(), 0);
    await volumeView.getByRole('button', { name: 'Dessus' }).click();
    await volumeView.getByLabel('Niveau').selectOption('all');
    await volumeView.getByRole('button', { name: 'Réinitialiser la vue' }).click();
    const scene = volumeView.locator('svg').filter({ has: page.getByRole('button', { name: 'Sélectionner Bureau' }) });
    const shapes = scene.locator('g[transform]');
    const framed = await shapes.evaluate((element) => {
      const { x, y, width, height } = element.getBBox();
      const frame = element.ownerSVGElement.viewBox.baseVal;
      return x >= frame.x && y >= frame.y && x + width <= frame.x + frame.width
        && y + height <= frame.y + frame.height;
    });
    assert.equal(framed, true);
    const roomFace = scene.locator('g[role=button] > path').first();
    const beforeRotation = await roomFace.getAttribute('d');
    await scene.scrollIntoViewIfNeeded();
    const bounds = await scene.boundingBox();
    assert(bounds);
    await page.mouse.move(bounds.x + bounds.width * .15, bounds.y + bounds.height * .25);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width * .3, bounds.y + bounds.height * .25, { steps: 4 });
    await page.mouse.up();
    assert.notEqual(await roomFace.getAttribute('d'), beforeRotation);
    await volumeView.getByRole('button', { name: 'Agrandir' }).click();
    await scene.locator('g[transform="scale(1.15)"]').waitFor();
    await volumeView.getByRole('button', { name: 'Réinitialiser la vue' }).click();
    await volumeView.getByRole('button', { name: 'Sélectionner Bureau' }).press('Enter');
    await volumeView.getByRole('button', { name: 'Voir la mesure liée' }).waitFor();
    await volumeView.screenshot({ path: resolve(output, 'maquette-' + width + '.png') });

    const pricing = page.getByRole('region', { name: 'Base de préchiffrage' }).getByRole('article').filter({ hasText: 'Sol · Séjour' });
    await pricing.getByLabel('Pertes (%)').fill('10');
    await pricing.getByLabel('Conditionnement (m²)').fill('5');
    const purchases = page.getByRole('region', { name: 'Liste d’approvisionnement' });
    const row = purchases.getByRole('article').filter({ hasText: 'Sol · Séjour' });
    await row.getByText('25 m²', { exact: true }).waitFor();
    await row.getByText('5 × 5 m²', { exact: true }).waitFor();
    await row.getByText('Saisir un prix d’achat').click();
    await row.getByLabel('Prix HT (€)').fill('40');
    await row.getByLabel('Base du prix').selectOption('pack');
    await row.getByLabel('Fournisseur', { exact: true }).fill('Négoce témoin');
    await row.getByRole('button', { name: 'Calculer l’achat' }).click();
    await row.getByText(/200,00\s*€/u).waitFor();
    await purchases.screenshot({ path: resolve(output, 'achats-' + width + '.png') });
    await page.getByRole('button', { name: 'Utiliser dans mon devis' }).click();
    await page.getByRole('button', { name: 'Créer le brouillon' }).click();
    await page.getByText('Brouillon synthétique créé localement.', { exact: true }).waitFor();
    await page.screenshot({ path: resolve(output, 'parcours-' + width + '.png'), fullPage: true });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await openFixture();
    await dossier.getByText(/4 page\(s\) reprise\(s\) depuis le cache privé/).waitFor();
    assert.deepEqual(errors, []);
    assert.deepEqual(foreign, []);
    receipt.push({ width, pages: 4, heightConflict: true, heightBeforeM: 2.5, heightAfterM: 2.6,
      volumeBeforeM3: 50, volumeAfterM3: 52, prefillingM2: 32, redundantQuestion: false,
      roomVolumes: 2, purchasePacks: 5, purchaseHtCents: 20_000, browserCacheAfterReload: 4,
      draft: true, externalRequests: 0 });
    await page.close();
  }
} finally {
  await browser.close();
  await writeFile(resolve(output, 'recette.json'), JSON.stringify(receipt, null, 2));
}
