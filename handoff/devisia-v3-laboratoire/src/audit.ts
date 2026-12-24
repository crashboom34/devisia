import {check,num,str,rows,iso,pct,zero,one,strings,type Row,type Q} from './core.ts'

export function audit(d:Row){
  const today=iso(d.as_of), threshold=pct(d.min_margin_pct), alerts:Row[]=[]
  const seen=new Set<string>(), coverage=new Set<string>()
  let sale=zero, cost=zero, complete=true
  function warn(code:string,line:string|null,x:Q|null=null,severity='review'){
    alerts.push({code,line,exposure_ht:x?.decimal()??null,severity})
  }
  for(const r of rows(d,'lines')){
    const i=r.id,scope=str(r.scope),qty=num(r.qty,true)
    const amount=qty.mul(num(r.unit_sale)).mul(one.sub(pct(r.discount_pct))).round()
    sale=sale.add(amount)
    if(seen.has(scope)) warn('possible_double_charge',i,amount)
    seen.add(scope)
    if(!r.unit||r.unit!==r.expected_unit) warn('unit',i,null,'block')
    if(r.expected_qty==null) warn('quantity_unverified',i)
    else if(qty.cmp(num(r.expected_qty,true))!==0n) warn('quantity',i)
    if(r.technical_ok!==true) warn('technical_review',i)
    if(!r.valid_until||iso(r.valid_until)<today) warn('price_expired_or_unknown',i)
    if(r.vat_checked!==true) warn('vat_review',i)
    for(const k of strings(r.includes)) coverage.add(k)
    if(r.total_cost==null||r.cost_complete!==true){
      complete=false
      warn('unknown_cost',i,null,'block')
      continue
    }
    const c=num(r.total_cost)
    cost=cost.add(c)
    if(c.cmp(amount)>0n) warn('below_cost',i,c.sub(amount),'block')
    else if(!amount.n||amount.sub(c).cmp(threshold.mul(amount))<0n)
      warn('low_margin',i,c.div(one.sub(threshold)).sub(amount))
  }
  check(seen.size,'devis vide')
  const required=rows(d,'required')
  if(!required.length){complete=false;warn('empty_checklist',null,null,'block')}
  for(const r of required) if(!coverage.has(r.id)){
    complete=false
    warn('missing:'+r.id,null,r.risk==null?null:num(r.risk),'block')
  }
  const docs=new Set(strings(d.documents_checked))
  for(const doc of [...new Set(strings(d.documents_required))].sort()) if(!docs.has(doc)) warn('document:'+doc,null)
  if(d.scope_checked!==true){complete=false;warn('scope_unverified',null,null,'block')}
  return {alerts,sale_ht:sale.decimal(),known_cost_ht:cost.decimal(),
    margin_ht:complete?sale.sub(cost).decimal():null,
    decision:alerts.some(a=>a.severity==='block')?'block':alerts.length?'review':'clear_on_supplied_checks'}
}
