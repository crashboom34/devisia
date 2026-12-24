// Inputs are already authorized and scoped by the caller. Never rely on org alone.
export type Row = Record<string, unknown>
export function check(value: unknown, reason: string): asserts value {
  if (!value) throw new RangeError(reason)
}
export function str(value:unknown):string {
  check(typeof value === 'string' && value.trim(), 'texte obligatoire')
  return value
}
export function obj(value:unknown):Row {
  check(typeof value === 'object' && value !== null && !Array.isArray(value), 'objet attendu')
  return value as Row
}
export function strings(value:unknown) {
  check(Array.isArray(value),'liste attendue')
  return value.map(str)
}
export function rows(d: Row, key: string) {
  const org=str(d.org), list=d[key], seen=new Set<string>()
  check(Array.isArray(list),'liste manquante '+key)
  return list.map(item=>{
    const row=obj(item), id=str(row.id)
    check(row.org===org && !seen.has(id),'entreprise incohérente ou doublon '+key)
    seen.add(id)
    return {...row,id} as Row & {id:string}
  })
}
export function iso(x:unknown) {
  const s=str(x)
  check(/^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(s).toISOString().slice(0,10)===s,'date invalide')
  return s
}
// Reduced rational numbers. No floating point arithmetic for prices or rates.
export class Q {
  readonly n:bigint
  readonly d:bigint
  constructor(n:bigint,d=1n){
    check(d>0n,'diviseur non positif')
    let a=n<0n?-n:n, b=d
    while(b) [a,b]=[b,a%b]
    this.n=n/a
    this.d=d/a
  }
  add(x:Q){return new Q(this.n*x.d+x.n*this.d,this.d*x.d)}
  sub(x:Q){return new Q(this.n*x.d-x.n*this.d,this.d*x.d)}
  mul(x:Q){return new Q(this.n*x.n,this.d*x.d)}
  div(x:Q){return new Q(this.n*x.d,this.d*x.n)}
  cmp(x:Q){return this.n*x.d-x.n*this.d}
  round(scale=2,mode:'ceil'|'floor'|'half'='half'){
    const base=10n**BigInt(scale), n=this.n*base, r=n%this.d, sign=r<0n?-1n:1n
    const step=mode==='ceil'?r>0n:mode==='floor'?r<0n:2n*r*sign>=this.d
    return new Q(n/this.d+(step?sign:0n),base)
  }
  decimal(scale=2){
    const base=10n**BigInt(scale), rounded=this.round(scale), z=rounded.n*base/rounded.d
    const digits=(z<0n?-z:z).toString().padStart(scale+1,'0')
    return (z<0?'-':'')+(scale?digits.slice(0,-scale)+'.'+digits.slice(-scale):digits)
  }
  rate(){return this.decimal(10)}
}
export const zero=new Q(0n), one=new Q(1n), hundred=new Q(100n)
export function num(v:unknown,positive=false) {
  check(typeof v==='string'||Number.isSafeInteger(v),'décimal en chaîne ou entier requis')
  const s=String(v)
  check(/^\d{1,12}(\.\d{1,10})?$/.test(s),'nombre hors limites')
  const [a,b='']=s.split('.')
  const x=new Q(BigInt(a+b),10n**BigInt(b.length))
  check(!positive||x.n>0n,'quantité positive requise')
  return x
}
export function cash(v:unknown) {
  const q=num(v)
  check(q.cmp(q.round())===0n,'montant au centime requis')
  return q
}
export function pct(v:unknown){
  const q=num(v)
  check(q.cmp(hundred)<0n,'pourcentage invalide')
  return q.div(hundred)
}
export const max=(a:Q,b:Q)=>a.cmp(b)>0n?a:b
export const min=(a:Q,b:Q)=>a.cmp(b)<0n?a:b
export const sum=(xs:Q[])=>xs.reduce((a,b)=>a.add(b),zero)
