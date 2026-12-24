import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,globSync} from 'node:fs'
import {material,observe,estimate,audit,profit,safeDiscount,reconcile,purchaseTask} from '../src/index.ts'
import {num} from '../src/core.ts'
const fixture=k=>JSON.parse(readFileSync(globSync('reference/btp-*/references/devisia_'+k+'.json')[0],'utf8'))

test('Identification, achat, chiffrage, audit, marge et révision distincte',()=>{
  const candidate=material(fixture('mat')).candidates[0]
  assert.equal(candidate.approval_required,true)
  const series=fixture('obs')
  Object.assign(series,{article:'bloc',unit:'u',purchases:[],alternatives:[]})
  series.prices.forEach((p,i)=>Object.assign(p,{article:'bloc',unit:'u',content:1,
    list_ht:i?candidate.unit_ht:'1.25',approved:i===0}))
  assert.throws(()=>observe(series))
  series.prices[1].approved=true // synthetic manual approval
  const prices=observe(series)
  assert.equal(prices.trend_pct,'8.00')
  const input=fixture('est')
  Object.assign(input.lines[0],{source:'bloc-Q',unit_cost:prices.prices[1].unit_ht})
  const result=estimate(input)
  assert.equal(result.total_ht,'3126.60')
  assert.equal(result.stress.retard.extra,'556.26')
  const quote=fixture('audit')
  quote.lines[0].total_cost=result.total_ht
  const reviewed=audit(quote)
  assert.equal(reviewed.margin_ht,'873.40')
  const accepted=JSON.stringify(quote)
  const task={org:'DEMO',id:'T',actual:1000,ordered:1500,billed_on_order:500,
    uncommitted:'1126.60',budget:result.total_ht,risk:100}
  const out=profit({org:'DEMO',sale:reviewed.sale_ht,budget:result.total_ht,
    tasks:[task],min_margin_pct:20,scenarios:[]})
  assert.equal(out.forecast.margin,reviewed.margin_ht)
  assert.equal(out.forecast.risk_alert,true)
  input.lines[0].unit_cost='1.50'
  assert.notEqual(estimate(input).total_ht,result.total_ht)
  assert.equal(JSON.stringify(quote),accepted)
})
test('Hausses et économies non cumulables',()=>{
  const p=observe(fixture('obs'))
  assert.equal(p.trend_pct,'11.42')
  assert.equal(p.negotiation.potential_ht,'165.00')
  assert.equal(p.claims[0].potential_credit,'378.00')
})
test('Marge après remise et contre-offre',()=>{
  const p=profit(fixture('profit'))
  assert.deepEqual(Object.values(p.scenarios).map(s=>s.margin),['10200.00','13700.00','17100.00'])
})
test('Prix inconnu, liste vide ou transport manquant',()=>{
  for(const edit of [q=>q.lines[0].total_cost=null,q=>q.required=[],q=>q.lines[0].includes.splice(1,1)]){
    const q=fixture('audit')
    edit(q)
    const result=audit(q)
    assert.equal(result.margin_ht,null)
    assert.equal(result.decision,'block')
  }
})
test('Mauvaise entreprise rejetée par chaque moteur',()=>{
  for(const [key,field,fn] of [['mat','items',material],['est','lines',estimate],['obs','prices',observe],
      ['audit','lines',audit],['profit','tasks',profit]]){
    const data=fixture(key)
    data[field][0].org='autre'
    assert.throws(()=>fn(data))
  }
})
test('Décimaux exacts et refus des flottants ou valeurs non finies',()=>{
  assert.equal(num('1.005').decimal(),'1.01')
  assert.equal(num(0).sub(num('1.005')).decimal(),'-1.01')
  for(const bad of [1.01,true,null,NaN,'Infinity','1e40','-1','']) assert.throws(()=>num(bad))
})
test('Remise sûre après arrondi, y compris si le seuil est inaccessible',()=>{
  assert.equal(safeDiscount(100,81,20),null)
  for(let i=1;i<=200;i++){
    const sale=i*113, cost=i*73, target=23
    const cap=safeDiscount((sale/100).toFixed(2),(cost/100).toFixed(2),target)
    const bps=Math.round(Number(cap)*100)
    const pass=k=>Math.floor((sale*(10000-k)+5000)/10000)*(100-target)>=cost*100
    assert.ok(pass(bps)&&!pass(bps+1))
  }
})
test('Coût fixe invariant, hausse des coûts sans amélioration de marge',()=>{
  const d=fixture('est'), p=fixture('profit')
  let previous=Infinity
  for(let i=1;i<=100;i++){
    d.quantity=i
    assert.equal(estimate(d).lines[3].amount,'180.00')
    p.tasks[0].actual+=i
    const margin=Number(profit(p).forecast.margin)
    assert.ok(margin<previous)
    previous=margin
  }
})
const scope={org:'DEMO',order_line:'C1-1',supplier:'A',article:'bloc',unit:'u'}
const line=(kind,doc,qty)=>({...scope,id:doc,document:doc,line:'1',kind,qty,unit_price:'1.41'})
function order(){
  return {...scope,ordered:4200,order_price:'1.32',documents:[line('delivery','BL1',2000),line('invoice','F1',2000)]}
}
test('Facture partielle à prix différent, puis solde et avoir',()=>{
  const d=order()
  assert.equal(reconcile(d).open,'2904.00')
  assert.equal(reconcile(d).eac,'5724.00')
  d.documents.push(line('delivery','BL2',2200),line('invoice','F2',2200))
  assert.equal(reconcile(d).possible_credit,'378.00')
  d.documents.push({...line('price_credit','AV1'),amount:100})
  assert.equal(reconcile(d).possible_credit,'278.00')
  assert.equal(reconcile(d).open,'0.00')
})
test('Blocage du double import sous un nouvel identifiant',()=>{
  const d=order()
  d.documents.push({...d.documents[1],id:'nouvel-import'})
  assert.throws(()=>reconcile(d))
})
test('Retour non régularisé suspend la projection',()=>{
  const d=order()
  d.documents.push(line('return','R1',10))
  assert.equal(reconcile(d).eac,null)
})
test('Annulation du reliquat',()=>{
  const d=order()
  d.documents.push(line('cancel','X1',2200))
  assert.equal(reconcile(d).open,'0.00')
})

test('Projection par ligne après écart de prix et rejet des doublons',()=>{
  const task=purchaseTask(order(),5544,0,0)
  const project={org:'DEMO',sale:8000,budget:5544,min_margin_pct:20,tasks:[task],scenarios:[]}
  assert.equal(profit(project).eac,'5724.00')
  assert.equal(profit(project).drift,'180.00')
  project.tasks.push(task)
  assert.throws(()=>profit(project))
})
test('Quantité entière et prix de vente arrondi au seuil',()=>{
  const est=fixture('est')
  est.quantity=1
  est.lines[0].pack=60
  assert.equal(estimate(est).lines[0].purchased,'60.0000000000')
  const s=estimate(est)
  for(const [name,value] of Object.entries(s.scenarios)){
    const cents=BigInt(value.price_ht.replace('.',''))
    const cost=BigInt(s.total_ht.replace('.',''))
    const factor=100n-BigInt(est.targets[name])
    assert.ok(cents*factor>=cost*100n&&(cents-1n)*factor<cost*100n)
  }
})
