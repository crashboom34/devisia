// Offline only. No credential, provider, upload or request retry in this tool.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const rates = new Map([['gpt-6.1-terra', 20_000], ['gpt-6.2-sol', 40_000]]);
const maximum = 1_000_000;
export function estimate(pages) {
  assert(Number.isSafeInteger(pages) && pages > 0);
  const total = pages * [...rates.values()].reduce((a,b) => a+b);
  assert(total <= maximum, 'Plafond cumulé de qualification dépassé');
  return total;
}

// Coordinates in points, origin at top left. The answer key is separate from the PDF.
const sheets = [
  { id: 'niveau', type: 'floor_plan', title: 'VILLA A / RDC',
    drawing: '100 160 283.465 226.772 re S 383.465 160 170.079 226.772 re S',
    expected: [['room','SALON',204,266],['room','BUREAU',430,266],['scale','ECHELLE 1:50',650,56],
      ['dimension','5.00 m',213,427],['dimension','4.00 m',35,281],['dimension','3.00 m',442,427]],
    extra: [['Niveau: RDC',52,80]], reference: { livingM2:20, officeM2:12 } },
  { id: 'masse', type: 'site_plan', title: 'VILLA A / MASSE',
    drawing: '140 140 113.386 56.693 re S 425 340 m 445 340 l S 435 330 m 435 350 l S',
    expected: [['scale','ECHELLE 1:200',650,56],['dimension','8.00 m',159,451],['annotation','+113.70 NGF',465,224],
      ['element','CLOTURE',302,378]], reference:{ elevationIsLength:false } },
  { id: 'coupe', type: 'section', title: 'VILLA A / COUPE AA',
    drawing: '120 180 m 120 321.732 l 403.465 321.732 l 403.465 180 l S 120 321.732 m 261.732 392.598 l 403.465 321.732 l S',
    expected: [['scale','ECHELLE 1:50',650,56],['room','SALON',223,315],['dimension','HSP SALON: 2.50 m',447,300],
      ['material','BETON',207,401 ]], extra: [['Niveau: RDC',52,80]], reference:{ livingVolumeM3:50 } },
  { id: 'toiture', type: 'roof_plan', title: 'VILLA A / TOITURE',
    drawing: '105 130 226.772 113.386 re S 105 186.693 m 331.772 186.693 l S',
    expected: [['scale','ECHELLE 1:100',650,56],['material','TUILES',175,356],['annotation','PENTE 30 %',166,410],
      ['contradiction','30 % / 40 %',512,264]],
    extra: [['PENTE DU MEME PAN 40 %',465,264]], reference:{ slopeConflict:true, slopedAreaM2:null } },
];

export function fixture(sheet) {
  const cmd = ['1.2 w',sheet.drawing];
  for (const [label,x,y] of [[sheet.title,52,56],...sheet.expected.filter(([k])=>k!=='contradiction').map(a=>a.slice(1)),...(sheet.extra??[])]) {
    assert(/^[A-Za-z0-9 .+:/%]+$/.test(label));
    cmd.push('BT /F1 15 Tf '+x+' '+(560-y)+' Td ('+label+') Tj ET');
  }
  const stream=cmd.join('\n')+'\n';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 800 560] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream'];
  let pdf='%PDF-1.4\n';
  const offsets=[];
  objects.forEach((s,i)=>{ offsets.push(pdf.length); pdf+=(i+1)+' 0 obj\n'+s+'\nendobj\n'; });
  const start=pdf.length;
  pdf+='xref\n0 6\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('');
  return Buffer.from(pdf+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n','ascii');
}
export const corpus=sheets.map(s=>({...s,sha256:createHash('sha256').update(fixture(s)).digest('hex')}));
const clean=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/gu,'').toLowerCase().replace(/,/g,'.').replace(/\s+/gu,'');
export function score(sheet, observations) {
  assert(Array.isArray(observations) && observations.length<=6);
  const todo=new Set(sheet.expected);
  const matches=[], unexpected=[];
  for(const {kind,text,zone} of observations) {
    assert(typeof text==='string' && text.trim() && text.length<=160);
    assert(Array.isArray(zone) && zone.length===4 && zone.every(n=>Number.isFinite(n)&&n>=0&&n<=1));
    const [l,t,r,b]=zone;
    assert(l<r&&t<b);
    const fact=[...todo].find(([k,label])=> k===kind && (k==='contradiction'
      ? /\b30\s*%/.test(text)&&/\b40\s*%/.test(text) : clean(text)===clean(label)));
    if (!fact) { unexpected.push({kind,text}); continue; }
    todo.delete(fact);
    const [,label,x,y]=fact;
    const located=l<=x/800&&x/800<=r&&t<=y/560&&y/560<=b&&(r-l)*(b-t)<=.25;
    matches.push({kind,label,located});
  }
  return {hits:matches.length,located:matches.filter(x=>x.located).length,missing:todo.size,falsePositives:unexpected.length,
    recall:matches.length/sheet.expected.length,precision:observations.length?matches.length/observations.length:null,
    matches,omissions:[...todo],unexpected};
}

export function compare(rows) {
  return compareWithLimits(rows, rates);
}

// Evaluation only. Never add Astra to the historical manifest or dispatch list.
export function compareAstra(rows) {
  return compareWithLimits(rows, new Map([['gpt-6.3-astra', 160_000]]));
}

function compareWithLimits(rows, limits) {
  const seen=new Set();
  assert(Array.isArray(rows) && rows.length<=limits.size*corpus.length);
  return rows.map(row=>{
    const sheet=corpus.find(s=>s.id===row.sheet);
    assert(sheet && sheet.sha256===row.sha256 && limits.has(row.model));
    const key=row.sheet+'/'+row.model;
    assert(!seen.has(key),'Doublon, rapprochement nécessaire');seen.add(key);
    for(const n of [row.input,row.output,row.reasoning,row.costMicros,row.durationMs]) assert(Number.isSafeInteger(n)&&n>=0);
    assert(row.input<=10000&&row.output<=1500&&row.reasoning<=row.output&&row.durationMs>0);
    assert(row.costMicros<=limits.get(row.model));
    assert(['completed','incomplete','refused','error'].includes(row.status));
    if(row.status==='completed') assert(row.costMicros>0&&row.input>0&&row.output>0);
    return {key,status:row.status,documentCorrect:row.status==='completed'?sheet.type===row.documentType:null,
      score:row.status==='completed'?score(sheet,row.observations):null,
      costMicros:row.costMicros,durationMs:row.durationMs,input:row.input,output:row.output,reasoning:row.reasoning};
  });
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const [, , mode, file]=process.argv;
  if(mode==='prepare') {
    mkdirSync(file,{recursive:false});
    for(const s of corpus)writeFileSync(join(file,s.id+'.pdf'),fixture(s),{flag:'wx'});
    const jobs=corpus.flatMap(s=>[...rates].map(([model,limitMicros])=>({sheet:s.id,sha256:s.sha256,model,limitMicros,
      effort:'low',inputLimit:10000,outputLimit:1500,authorized:false})));
    writeFileSync(join(file,'campaign.json'),JSON.stringify({syntheticOnly:true,budgetMicros:estimate(4),jobs,corpus},null,2));
  } else if(mode==='score') console.log(JSON.stringify(compare(JSON.parse(readFileSync(file,'utf8'))),null,2));
  else throw Error('prepare <nouveau répertoire> ou score <résultats JSON>');
}
