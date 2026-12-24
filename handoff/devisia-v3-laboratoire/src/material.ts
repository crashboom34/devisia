import {check,num,str,rows,strings,obj,type Row} from './core.ts'

const units=new Map<string,[string,string]>([
  ['u',['u','1']],['kg',['kg','1']],['g',['kg','0.001']],['t',['kg','1000']],
  ['mm',['m','0.001']],['cm',['m','0.01']],['m',['m','1']],['m2',['m2','1']],
  ['l',['m3','0.001']],['m3',['m3','1']]
])
// Screening fields, never a certification of suitability.
const profiles=new Map(Object.entries({
 bloc:'length_mm height_mm width_mm strength type',isolant:'thickness_mm lambda type',
 ciment:'type class',tube:'diameter_mm type pressure',brique:'length_mm height_mm width_mm type strength',
 mortier:'type class',beton:'strength exposure consistency',granulat:'grading type',
 acier:'grade diameter_mm',bois:'section grade use_class',plaque:'type thickness_mm width_mm length_mm',
 couverture:'type profile finish',etancheite:'type thickness_mm support',carrelage:'type length_mm width_mm finish',
 plomberie:'type diameter_mm connection',electricite:'type rating protection',
 peinture:'type finish support',menuiserie:'type width_mm height_mm performance'
}))
function normalize(r:Row){
  const pair=units.get(str(r.unit).toLowerCase().replace('²','2').replace('³','3'))
  check(pair,'unité inconnue')
  const [unit,factor]=pair, count=num(r.count===undefined?1:r.count,true)
  check(count.d===1n,'colis fractionnaire')
  const size=num(r.size,true).mul(num(factor)).mul(count)
  const g=r.gtin==null?'':str(r.gtin)
  if(g){
    check(/^(?:\d{8}|\d{12,14})$/.test(g)&&/[1-9]/.test(g)&&
      [...g].reverse().reduce((s,c,i)=>s+Number(c)*(i%2?3:1),0)%10===0,'GTIN invalide')
  }
  const spec=obj(r.spec)
  for(const [k,v] of Object.entries(spec)) if(k.endsWith('_mm')||k==='lambda') num(v,true)
  return {unit,size,code:g?g.padStart(14,'0'):null,spec}
}
export function material(d:Row){
  const [ref,...options]=rows(d,'items')
  check(ref && options.length,'référence et candidats requis')
  const base=normalize(ref), family=str(ref.family)
  const required=new Set([...(profiles.get(family)?.split(' ')??[]),...strings(d.required??[])])
  check(required.size,'propriétés requises')
  const candidates=options.map(r=>{
    const {size,unit,code,spec}=normalize(r)
    const conflicts=Object.keys(spec).filter(k=>Object.hasOwn(base.spec,k)&&base.spec[k]!==spec[k]).sort()
    const missing=[...required].filter(k=>!Object.hasOwn(base.spec,k)||!Object.hasOwn(spec,k)||!base.spec[k]||!spec[k]).sort()
    const sameCode=!!code&&code===base.code, sameSize=size.cmp(base.size)===0n
    const keys=['maker','mpn'], sameRef=keys.every(k=>!!ref[k]&&ref[k]===r[k])
    const evidence=[...(sameCode?['gtin']:[]),...(sameRef?['maker+mpn']:[])]
    let status='possible_substitute'
    if(unit!==base.unit||family!==r.family||conflicts.length) status='incompatible'
    else if(missing.length||(sameCode&&(!sameSize||keys.some(k=>ref[k]&&r[k]&&ref[k]!==r[k])))) status='review'
    else if(sameCode||(sameRef&&sameSize&&!(code&&base.code))) status='possible_duplicate'
    else if(sameRef&&!sameSize) status='repack'
    return {id:r.id,status,evidence,conflicts,missing,unit,content:size.rate(),approval_required:true,
      confidence:status==='possible_duplicate'?'high':status==='repack'?'medium':'low',
      unit_ht:r.pack_ht==null?null:num(r.pack_ht).div(size).rate()}
  })
  return {reference:ref.id,family,unit:base.unit,content:base.size.rate(),candidates}
}
