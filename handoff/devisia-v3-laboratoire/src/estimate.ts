import {check,num,str,rows,pct,zero,one,hundred,min,max,sum,obj,type Q,type Row} from './core.ts'

export function estimate(d:Row) {
  check(d.coverage_confirmed===true,'couverture non confirmée')
  const lots=new Map<string,Q>(), quantity=num(d.quantity,true)
  const lines=rows(d,'lines').map(r=>{
    const lot=str(r.lot),kind=str(r.kind),source=str(r.source),unit=str(r.unit)
    check(['material','labor','machine','transport','subcontract','overhead'].includes(kind),'type inconnu')
    check((r.mode==='fixed'||r.mode==='variable')&&typeof r.round_pack==='boolean','mode ou arrondi absent')
    const needed=num(r.qty,true).mul(r.mode==='fixed'?one:quantity).mul(one.add(num(r.loss_pct).div(hundred)))
    const pack=num(r.pack,true)
    const purchased=r.round_pack?needed.div(pack).round(0,'ceil').mul(pack):needed
    const amount=purchased.mul(num(r.unit_cost)).round()
    lots.set(lot,(lots.get(lot)??zero).add(amount))
    return {id:r.id,lot,kind,source,unit,needed:needed.rate(),purchased:purchased.rate(),amount}
  })
  check(lines.length,'aucune ligne')
  const total=sum(lines.map(l=>l.amount))
  const machines=Object.fromEntries(rows(d,'machines').map(m=>{
    const depreciation=num(m.purchase).sub(num(m.resale))
    check(depreciation.n>=0n,'valeur résiduelle excessive')
    const hourly=depreciation.div(num(m.life_years,true)).add(num(m.annual_fixed))
      .div(num(m.annual_hours,true)).add(num(m.variable_hour))
    const own=hourly.mul(num(m.hours,true)).add(num(m.mobilization)).round()
    const rental=num(m.rental_all_in).round()
    return [m.id,{hourly:hourly.rate(),own:own.decimal(),rental:rental.decimal(),rental_minus_own:rental.sub(own).decimal()}]
  }))
  const samples=rows(d,'history').filter(h=>h.approved===true&&['assembly','unit','context'].every(k=>str(d[k])===h[k]))
  const rates=samples.map(h=>num(h.hours,true).div(num(h.quantity,true)))
  const productivity_proposal=samples.length?{
    hours_per_unit:sum(samples.map(h=>num(h.hours))).div(sum(samples.map(h=>num(h.quantity)))).rate(),
    minimum:rates.reduce(min).rate(),maximum:rates.reduce(max).rate(),sources:samples.map(h=>h.id),approval_required:true
  }:null
  const targets=obj(d.targets)
  const scenarios=['competitive','balanced','protected'].map(name=>{
    const price=total.div(one.sub(pct(targets[name]))).round(2,'ceil')
    return {name,price,margin:price.sub(total)}
  })
  check(scenarios.every((s,i)=>i===0||s.price.cmp(scenarios[i-1].price)>=0n),'ordre des scénarios')
  const stress=Object.fromEntries(rows(d,'stress').map(s=>{
    const extra=num(s.days).mul(num(s.daily_delay_cost)).add(sum(lines.filter(l=>['material','labor'].includes(l.kind))
      .map(l=>l.amount.mul(num(s[l.kind+'_pct'])).div(hundred)))).round()
    return [s.id,{extra:extra.decimal(),margins:Object.fromEntries(scenarios.map(v=>[v.name,v.margin.sub(extra).decimal()]))}]
  }))
  return {total_ht:total.decimal(),lines:lines.map(l=>({...l,amount:l.amount.decimal()})),
    by_lot:Object.fromEntries([...lots].map(([k,v])=>[k,v.decimal()])),machines,productivity_proposal,stress,
    scenarios:Object.fromEntries(scenarios.map(v=>[v.name,{price_ht:v.price.decimal(),margin:v.margin.decimal()}]))}
}
