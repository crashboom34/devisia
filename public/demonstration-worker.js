const userId = '11111111-1111-4111-8111-111111111111';
const projectId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const user = {
  id: userId,
  aud: 'authenticated',
  role: 'authenticated',
  email: 'artisan.qa@example.test',
  app_metadata: {},
  user_metadata: {},
  created_at: '2026-01-01T00:00:00Z',
};

const project = {
  id: projectId,
  organization_id: userId,
  user_id: userId,
  title: 'Rénovation complète · Maison des Oliviers',
  description: 'Rénovation d’une maison de 145 m² avec reprise de la cuisine, de deux salles d’eau, des peintures et de l’installation électrique.',
  client_name: 'Client démonstration',
  client_address: '12 chemin des Oliviers\n34000 Montpellier',
  work_type: 'Rénovation tous corps d’état',
  notes: 'Prévoir une estimation préliminaire avant la visite technique.',
  status: 'draft',
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-02T10:00:00Z',
};

const refinement = {
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  project_id: projectId,
  version: 3,
  status: 'questions_pending',
  questions: [
    { id: 'surface-cuisine', status: 'OPEN', text: 'Quelle est la surface de la cuisine à rénover ?', why: 'Cette surface détermine les quantités de revêtements, de peinture et la durée de pose.' },
    { id: 'gamme-sanitaire', status: 'OPEN', text: 'Quelle gamme d’équipements sanitaires souhaitez-vous retenir ?', why: 'Le niveau de gamme influence directement le budget des deux salles d’eau.' },
    { id: 'electricite', status: 'OPEN', text: 'L’installation électrique doit-elle être reprise entièrement ?', why: 'Une rénovation complète demande un contrôle du tableau, des circuits et des appareillages.' },
    { id: 'surface-maison', status: 'ANSWERED', text: 'Quelle est la surface habitable ?', answer: 'Environ 145 m².' },
    { id: 'occupation', status: 'ANSWERED', text: 'Le logement sera-t-il occupé pendant les travaux ?', answer: 'Non, la maison sera vide.' },
  ],
};

const aiSettings = {
  allowed_modes: ['automatic'],
  allow_manual_model: false,
  show_model_names: false,
  allowed_models: [{ id: 'luna' }],
  preferred_mode: 'automatic',
  default_mode: 'automatic',
  preferred_profile: 'automatic',
  monthly_request_limit: 10,
  monthly_request_used: 2,
  monthly_token_limit: 50000,
  monthly_token_used: 8500,
};

const organization = {
  id: userId,
  name: 'Atelier Bâtiment QA',
  company_address: '12 rue des Artisans\n34000 Montpellier',
  company_vat_number: 'FR00123456789',
  company_website: 'https://example.test',
  company_phone: '04 00 00 00 00',
  company_logo_url: null,
  brand_color: '#22c55e',
  company_legal_details: 'SARL au capital de 10 000 € · RCS Montpellier 123 456 789 · SIREN 123 456 789',
  company_insurance_details: 'Assureur QA · police QA-2026 · couverture France',
  quote_payment_terms: 'Acompte de 30 %, puis situations mensuelles',
  quote_special_conditions: 'Sous réserve de la visite technique et de l’état des supports.',
};

function estimateItem(key, poste, quantity, unit, unitPrice, vat) {
  const amountHt = Number((quantity * unitPrice).toFixed(2));
  const vatAmount = Number((amountHt * vat / 100).toFixed(2));
  const materialsCost = Number((amountHt * 0.42).toFixed(2));
  const laborCost = Number((amountHt * 0.28).toFixed(2));
  return {
    cost_line_key: key,
    poste,
    description: '',
    quantity,
    unit,
    unit_price_ht: unitPrice,
    amount_ht: amountHt,
    tva_percent: vat,
    tva_amount: vatAmount,
    amount_ttc: Number((amountHt + vatAmount).toFixed(2)),
    materials_cost: materialsCost,
    labor_cost: laborCost,
    cost_price: Number((materialsCost + laborCost).toFixed(2)),
    sell_price: amountHt,
  };
}

const categories = [
  { name: 'Préparation et dépose', description: 'Protection, installations et déposes sélectives', items: [
    estimateItem('prep-1', 'Installation et protection du chantier', 1, 'forfait', 1250, 20),
    estimateItem('prep-2', 'Dépose de la cuisine existante', 1, 'forfait', 980, 10),
    estimateItem('prep-3', 'Dépose des sanitaires', 2, 'u', 260, 10),
    estimateItem('prep-4', 'Dépose des revêtements de sol', 72, 'm²', 18, 10),
    estimateItem('prep-5', 'Évacuation et traitement des gravats', 8, 'm³', 145, 20),
    estimateItem('prep-6', 'Nettoyage intermédiaire', 3, 'passage', 180, 20),
  ] },
  { name: 'Second œuvre', description: 'Électricité, plomberie et cloisons', items: [
    estimateItem('second-1', 'Mise en sécurité du tableau électrique', 1, 'forfait', 1850, 10),
    estimateItem('second-2', 'Création de circuits spécialisés', 8, 'u', 245, 10),
    estimateItem('second-3', 'Réseaux plomberie cuisine', 1, 'forfait', 1480, 10),
    estimateItem('second-4', 'Réseaux plomberie salles d’eau', 2, 'u', 1320, 10),
    estimateItem('second-5', 'Cloisons hydrofuges', 38, 'm²', 76, 10),
    estimateItem('second-6', 'Faux plafond technique', 24, 'm²', 68, 10),
  ] },
  { name: 'Finitions', description: 'Revêtements, peinture et équipements', items: [
    estimateItem('finish-1', 'Carrelage grès cérame', 72, 'm²', 92, 10),
    estimateItem('finish-2', 'Faïence des pièces d’eau', 46, 'm²', 88, 10),
    estimateItem('finish-3', 'Préparation et peinture des murs', 310, 'm²', 34, 10),
    estimateItem('finish-4', 'Meubles vasque et robinetterie', 2, 'u', 1180, 20),
    estimateItem('finish-5', 'Ensemble douche à l’italienne', 2, 'u', 2350, 20),
    estimateItem('finish-6', 'Nettoyage de livraison', 1, 'forfait', 640, 20),
  ] },
];

const allItems = categories.flatMap((category) => category.items);
const totalHt = Number(allItems.reduce((sum, item) => sum + item.amount_ht, 0).toFixed(2));
const totalVat = Number(allItems.reduce((sum, item) => sum + item.tva_amount, 0).toFixed(2));
const estimate = {
  id: 'f54766c7-0bc8-45a5-89a5-c2be415b9eba',
  project_id: projectId,
  organization_id: userId,
  revision: 1,
  scenario_type: 'standard',
  estimate_kind: 'final',
  estimate_number: 'DEV-2026-0042',
  quote_title: 'Rénovation complète · Maison des Oliviers',
  client_name: 'Client démonstration',
  client_address: '24 rue du Client\n34000 Montpellier',
  estimate_date: '2026-12-03',
  validity_days: 30,
  payment_terms: 'Acompte de 30 %, solde selon avancement',
  execution_delay: '10 à 12 semaines après préparation',
  deposit_required: 30,
  special_conditions: 'Sous réserve de la visite technique et de la confirmation des supports.',
  options_not_included: 'Remplacement des menuiseries extérieures, à chiffrer séparément.',
  categories,
  total_ht: totalHt,
  total_tva: totalVat,
  total_ttc: Number((totalHt + totalVat).toFixed(2)),
  discount_amount: 0,
  discount_percent: 0,
  quote_status: 'draft',
  model_used: null,
  scenario_justification: null,
};


self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
const output = (body,status=200) => Response.json(body,{status});
const backend = 'https://devizia-v12.invalid';
async function query(request,url) {
  const path = url.pathname;
  if (request.method === 'OPTIONS') return new Response(null,{status:204});
  if (path === '/auth/v1/user') return output(user);
  if (path.startsWith('/functions/v1/')) return output({code:'ai_emergency_stop',message:'Génération suspendue dans la démonstration.'},503);
  const ownCache = await caches.open('devizia-v12-synthetic-quotes');
  const savedKey = new URL('/demo-cache/estimate', self.location.origin).href;
  const previous = await ownCache.match(savedKey);
  const current = previous ? await previous.json() : estimate;
  if (path === '/rest/v1/estimates' && request.method === 'PATCH') {
    if(url.searchParams.get('id')!=='eq.'+estimate.id || url.searchParams.get('revision')!=='eq.'+current.revision) return output(null);
    const patch=await request.json();
    const fields=['categories','total_ht','total_tva','total_ttc','discount_percent','discount_amount','client_name','client_address','quote_title','payment_terms','execution_delay','deposit_required','special_conditions','options_not_included'];
    for (const field of fields) if (Object.hasOwn(patch,field)) current[field]=patch[field];
    current.revision+=1;
    await ownCache.put(savedKey,output(current));
    return output({id:current.id});
  }
  if (request.method !== 'GET' && !path.includes('/rpc/')) return output({message:'Action indisponible sur le chantier de démonstration.'},405);
  if (path.endsWith('/rpc/get_project_estimates_for_client')) return output([current]);
  if (path.endsWith('/rpc/get_organization_entitlements')) return output([{tier:'starter',feature_key:'job_management',enabled:false,limits:null}]);
  if (path.endsWith('/rpc/get_ai_client_settings')) return output(aiSettings);
  const rows={projects:project, organizations:organization, estimates:current, project_refinements:refinement, quote_classifications:{complexity:2}, organization_members:{role:'owner'}, admin_users:null};
  const key=path.split('/').pop();
  return output(Object.hasOwn(rows,key) ? rows[key] : []);
}
self.addEventListener('fetch',event=>{
  const url = new URL(event.request.url);
  if (url.origin === backend) event.respondWith(query(event.request,url));
});
