import {check,num,str,rows,zero,cash,max,type Row} from './core.ts'

// A single order allocation. IDs must identify immutable, already authorized
// document lines, not import attempts. Monetary credits are price credits only.
export function reconcile(d:Row){
  const qty=num(d.ordered,true), price=num(d.order_price,true)
  const scope=['order_line','supplier','article','unit']
  for(const k of scope) str(d[k])
  const documents=rows(d,'documents')
  const seen=new Set<string>()
  let cancelled=zero,delivered=zero,returned=zero,billed=zero,actual=zero,credits=zero
  for(const r of documents){
    check(scope.every(k=>r[k]===d[k]),'pièce hors périmètre')
    const key=JSON.stringify([str(r.kind),str(r.document),str(r.line)])
    check(!seen.has(key),'ligne justificative dupliquée')
    seen.add(key)
    if(r.kind==='price_credit'){
      credits=credits.add(cash(r.amount))
      continue
    }
    const units=num(r.qty,true)
    switch(r.kind){
      case 'cancel': cancelled=cancelled.add(units); break
      case 'delivery': delivered=delivered.add(units); break
      case 'return': returned=returned.add(units); break
      case 'invoice':
        billed=billed.add(units)
        actual=actual.add(units.mul(num(r.unit_price)).round())
        break
      default: throw new RangeError('type de pièce inconnu')
    }
  }
  check(cancelled.cmp(qty)<=0n&&returned.cmp(delivered)<=0n&&credits.cmp(actual)<=0n,'pièces incohérentes')
  const ordered=qty.sub(cancelled),received=delivered.sub(returned)
  const flags:string[]=[]
  if(received.cmp(ordered)>0n) flags.push('overdelivery')
  if(billed.cmp(received)>0n) flags.push('invoice_exceeds_receipt')
  if(billed.cmp(ordered)>0n) flags.push('invoice_exceeds_order')
  const net=actual.sub(credits), covered=billed.mul(price).round()
  // Release the ordered value of billed units, not the higher/lower invoice value.
  const commitment=ordered.mul(price).round().sub(covered)
  return {ordered:ordered.rate(),received:received.rate(),billed:billed.rate(),actual:net.decimal(),
    open:flags.length?null:commitment.decimal(),flags,
    eac:flags.length?null:net.add(commitment).decimal(),
    possible_credit:flags.length?null:max(zero,net.sub(covered)).decimal()}
}

// Task subset for one order only. Actual and commitment are already disjoint.
// Never combine this with the same order from another source.
export function purchaseTask(d:Row, budget:unknown, uncommitted:unknown, risk:unknown){
  const r=reconcile(d)
  check(r.open!==null,'rapprochement à régulariser')
  return {org:str(d.org),id:str(d.order_line),actual:r.actual,ordered:r.open,billed_on_order:0,
    budget:cash(budget).decimal(),uncommitted:cash(uncommitted).decimal(),risk:cash(risk).decimal()}
}
