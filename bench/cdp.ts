import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {plan} from '../src/shape.ts';
export const hash=(x:string)=>createHash('sha256').update(x).digest('hex');
const pins:Record<string,string>={
NetworkManager:'08957578a56ded5346c91d431b28881da445737a9fffa91d7555e8d9ecf8557a',
FrameManager:'e33e3c3271b4db4c5640107739f06de2cfef4d2a53cd40a0fc7b4f28a2fc17b8',
ExecutionContext:'2472c45246e0841607fd34838e72fa2964bfd70c365768c4ac6614c51579b6de',
};
const tasks:[string,string,number[]][]=[
['NetworkManager','How does an authentication challenge avoid sending credentials twice?',[370,373,374]],
['NetworkManager','How is a redirect response body handled and the request chain updated?',[586,587,588]],
['FrameManager','When does a frame target override its parent frame ID?',[528,529,530]],
['FrameManager','Which events are emitted on a frame swap rather than removal?',[655,656,657]],
['ExecutionContext','How are bigint, negative zero and NaN serialized as arguments?',[430,433,442]],
['ExecutionContext','What checks reject an invalid JSHandle and how is its object ID passed?',[449,452,462]]];
export const cases=tasks.map(([name,intent,lines])=>{
 const text=readFileSync(new URL(`../node_modules/puppeteer-core/lib/puppeteer/cdp/${name}.js`,import.meta.url),'utf8');
 assert.equal(hash(text),pins[name]);
 const source=text.split('\n');
 const gold=lines.map(n=>source[n-1]!);
 for(const line of gold)assert(line.trim() && source.filter(x=>x===line).length===1,line);
 return {text,intent,gold,arms:[false,true].map(q=>plan(text,intent,new Set(),q))};
});
