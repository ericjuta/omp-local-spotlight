import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {plan} from '../src/shape.ts';
export const hash=(x:string)=>createHash('sha256').update(x).digest('hex');
const pins:Record<string,string>={
HTTPRequest:'bce74ab7058f25f29e801020e00e35a20fecd4f1b5c74fac9d9a8722db920adf',
ElementHandle:'156b2409e302229c5544267106f59972443b2782da89f16fb6b33c280bfcd672',
Page:'4d02246d094c39895748fd89cbc1196ae68ce62dfce7a933ee36dfab8faa4722',
};
const tasks:[string,string,number[]][]=[
['HTTPRequest','How are queued interception handlers sequenced and cleared before dispatch?',[187,188,190]],
['HTTPRequest','What happens to a missing response when finalizing intercepted requests?',[186,191,197]],
['ElementHandle','When does scrolling an element into view get skipped?',[1320,1322,1326]],
['ElementHandle','How does viewport visibility compare the intersection ratio to an optional threshold?',[1345,1351,1352]],
['Page','How does waiting for a response match a string URL and race cancellation?',[687,692,695]],
['Page','How is full page screenshot size calculated when capture beyond viewport is disabled?',[1153,1159,1160]]];
export const cases=tasks.map(([name,intent,lines])=>{
 const text=readFileSync(new URL(`../node_modules/puppeteer-core/lib/puppeteer/api/${name}.js`,import.meta.url),'utf8');
 assert.equal(hash(text),pins[name]);
 const source=text.split('\n');
 const gold=lines.map(n=>source[n-1]!);
 for(const line of gold)assert(line.trim() && source.filter(x=>x===line).length===1,line);
 return {text,intent,gold,arms:[false,true].map(q=>plan(text,intent,new Set(),q))};
});
