import assert from 'node:assert/strict';
import scores from './heldout-scores.json';
import {cases,hash} from './heldout.ts';
const base='../node_modules/@oh-my-pi/pi-coding-agent/src/spotlight/shape';
const {countTokens}=await import(`${base}/shape.ts`);
for(const [arm,reserve,expected] of [[0,false,6],[1,false,6],[1,true,15],[1,'overflow',15]] as const){
 let longest=0;
 let sampled=0,kept=0,complete=0,input=0,output=0;
 const rows=[];
 for(const {intent,arms,text,gold} of cases){
  const p=arms[arm]!;
  const key=hash(JSON.stringify([intent,p.items]));
  const r=scores.find(x=>x.key===key);
  assert(r && r.scores.length===p.items.length && p.items.length<=12);
  const rendered=p.render('00000000-0000-0000-0000-000000000000',r.scores,reserve);
  longest=Math.max(longest, rendered.length);
  const hits=(s:string)=>gold.filter(line=>s.split('\n').includes(line)).length;
  const a=hits(p.items.join('\n')),b=hits(rendered);
  rows.push([a,b]);sampled+=a;kept+=b;complete+=Number(b===gold.length);
  input+=countTokens(text);output+=countTokens(rendered);
 }
 assert.equal(kept,expected);
 console.log(JSON.stringify({arm,reserve,longest,rows,sampled,kept,complete,input,output,saved:1-output/input}));
}
