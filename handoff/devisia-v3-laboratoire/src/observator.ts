import {check,num,str,rows,iso,pct,zero,one,hundred,min,max,sum,type Q,type Row} from './core.ts'

export function observe(d:Row){
  const scope=['article','unit','supplier','agency']
  const match=(r:Row)=>check(scope.every(k=>str(d[k])===r[k]),'série hétérogène')
  const prices=rows(d,'prices'), purchases=rows(d,'purchases')
  check(prices.length,'série vide')
  const changes:Row[]=[], history:{date:string,net:Q,unit:Q,id:string}[]=[]
  prices.forEach((p,i)=>{
    match(p)
    check(p.approved===true,'prix non validé')
    const date=iso(p.date), net=num(p.list_ht,true).mul(one.sub(pct(p.discount_pct)))
    const unit=net.add(num(p.freight)).add(num(p.eco)).div(num(p.content,true))
    if(i){
      const old=history[i-1],prev=prices[i-1]
      check(date>old.date,'chronologie invalide')
      const changed=['list_ht','discount_pct','freight','eco','content'].filter(k=>num(p[k]).cmp(num(prev[k]))!==0n)
      changes.push({id:p.id,changed,hidden:unit.cmp(old.unit)>0n&&net.cmp(old.net)<=0n,
        lost_discount:num(p.discount_pct).cmp(num(prev.discount_pct))<0n,
        change_pct:unit.div(old.unit).sub(one).mul(hundred).decimal()})
    }
    history.push({id:p.id,date,net,unit})
  })
  const claims=purchases.map(r=>{
    match(r)
    const [tariff,offer,order,invoice,ordered,delivered,billed,credit]=
      ['tariff','offer','order','invoice','ordered','delivered','billed','credit'].map(k=>num(r[k]))
    check(credit.cmp(billed.mul(invoice))<=0n,'avoir excessif')
    const matched=min(min(ordered,delivered),billed),diff=matched.mul(invoice.sub(order)).round()
    const gap=max(zero,diff.sub(credit)).round()
    const flags=['offer','order','delivery','billing','invoice'].filter((_,i)=>
      [tariff.cmp(offer),offer.cmp(order),ordered.cmp(delivered),delivered.cmp(billed),order.cmp(invoice)][i]!==0n)
    return {id:r.id,flags,price_gap:diff.decimal(),credit:credit.rate(),quantity_gap:billed.sub(delivered).rate(),
      potential_credit:gap.decimal(),draft:gap.n>0n?'Merci de vérifier la ligne '+r.id+' et l’écart résiduel de '+gap.decimal()+
      ' EUR HT sur '+matched.rate().replace(/\.?0+$/,'')+' unités.':null}
  })
  const best=new Map<string,{supplier:string,baseline:string,target:string,opportunity:string,evidence:string}>()
  for(const a of rows(d,'alternatives')){
    check(a.approved===true&&a.article===d.article&&a.unit===d.unit,'alternative non comparable')
    const need=str(a.need),base=num(a.current_delivered),target=num(a.alternative_delivered),prev=best.get(need)
    if(prev){
      check(num(prev.baseline).cmp(base)===0n,'bases différentes')
      if(num(prev.target).cmp(target)<=0n) continue
    }
    best.set(need,{supplier:str(a.supplier),baseline:base.rate(),target:target.rate(),
      opportunity:max(zero,base.sub(target)).decimal(),evidence:a.id})
  }
  const last=history[history.length-1]
  return {prices:history.map(p=>({id:p.id,date:p.date,net_pack:p.net.rate(),unit_ht:p.unit.rate()})),
    delivered_volume:sum(purchases.map(p=>num(p.delivered))).rate(),changes,claims,
    trend_pct:last.unit.div(history[0].unit).sub(one).mul(hundred).decimal(),
    negotiation:{supplier:d.supplier,article:d.article,by_need:Object.fromEntries(best),
      potential_ht:sum([...best.values()].map(v=>num(v.opportunity))).decimal()}}
}
