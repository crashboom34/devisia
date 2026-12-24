import {check,num,cash,rows,pct,zero,one,hundred,sum,type Q,type Row} from './core.ts'

export function profit(d:Row){
  const sale=cash(d.sale), budget=cash(d.budget), threshold=pct(d.min_margin_pct)
  check(sale.n>0n,'vente nulle')
  const inputs=rows(d,'tasks')
  check(inputs.length&&sum(inputs.map(t=>cash(t.budget))).cmp(budget)===0n,'budget non ventilé')
  const tasks=inputs.map(t=>{
    const [actual,order,billed,remaining,risk]=['actual','ordered','billed_on_order','uncommitted','risk'].map(k=>cash(t[k]))
    check(billed.cmp(actual)<=0n&&billed.cmp(order)<=0n,'facturation incohérente')
    const open=order.sub(billed),eac=actual.add(open).add(remaining)
    return {id:t.id,actual,open,remaining,risk,eac,variance:eac.sub(cash(t.budget))}
  })
  const cost=sum(tasks.map(t=>t.eac)), risk=sum(tasks.map(t=>t.risk)), free=sum(tasks.map(t=>t.remaining))
  function simulate(discount:Q,saving:Q){
    const revenue=sale.mul(one.sub(discount)).round()
    check(revenue.n>0n&&saving.cmp(free)<=0n,'simulation impossible')
    const margin=revenue.sub(cost).add(saving),downside=margin.sub(risk)
    return {revenue:revenue.decimal(),margin:margin.decimal(),margin_pct:margin.mul(hundred).div(revenue).decimal(),
      downside:downside.decimal(),below_target:margin.cmp(revenue.mul(threshold))<0n,
      risk_alert:downside.cmp(revenue.mul(threshold))<0n}
  }
  return {tasks:tasks.map(t=>({id:t.id,actual:t.actual.decimal(),open:t.open.decimal(),remaining:t.remaining.decimal(),
    risk:t.risk.decimal(),eac:t.eac.decimal(),variance:t.variance.decimal()})),eac:cost.decimal(),risk:risk.decimal(),
    baseline_margin:sale.sub(budget).decimal(),drift:cost.sub(budget).decimal(),
    forecast:simulate(zero,zero),scenarios:Object.fromEntries(rows(d,'scenarios').map(s=>[s.id,simulate(pct(s.discount_pct),cash(s.savings))])),
    max_discount_pct:one.sub(cost.div(sale.mul(one.sub(threshold)))).mul(hundred).round(2,'floor').decimal()}
}

// Highest nonnegative discount at 0.01 percentage-point increments after invoicing rounding.
// null means even the undiscounted price misses the target.
export function safeDiscount(saleHT:unknown,costHT:unknown,targetPct:unknown){
  const sale=cash(saleHT),cost=cash(costHT),factor=one.sub(pct(targetPct))
  check(sale.n>0n,'vente nulle')
  let lo=-1,hi=10000
  while(hi-lo>1){
    const mid=Math.floor((lo+hi)/2)
    const revenue=sale.mul(one.sub(num(mid).div(hundred).div(hundred))).round()
    if(revenue.n>0n&&revenue.mul(factor).cmp(cost)>=0n) lo=mid
    else hi=mid
  }
  return lo<0?null:num(lo).div(hundred).decimal()
}
