import assert from 'node:assert/strict';
import scores from './heldout-scores.json';
import {cases,hash} from './heldout.ts';
const base='../node_modules/@oh-my-pi/pi-coding-agent/src/spotlight/shape';
const {countTokens}=await import(`${base}/shape.ts`);
for(const arm of [0,1]){
 let sampled=0,kept=0,complete=0,input=0,output=0;
 const rows=[];
 for(const {intent,arms,text,gold} of cases){
  const p=arms[arm]!;
  const key=hash(JSON.stringify([intent,p.items]));
  const r=scores.find(x=>x.key===key);
  assert(r && r.scores.length===p.items.length && p.items.length<=12);
  const rendered=p.render('00000000-0000-0000-0000-000000000000',r.scores);
  const hits=(s:string)=>gold.filter(line=>s.split('\n').includes(line)).length;
  const a=hits(p.items.join('\n')),b=hits(rendered);
  rows.push([a,b]);sampled+=a;kept+=b;complete+=Number(b===gold.length);
  input+=countTokens(text);output+=countTokens(rendered);
 }
 console.log(JSON.stringify({arm,rows,sampled,kept,complete,input,output,saved:1-output/input}));
}
