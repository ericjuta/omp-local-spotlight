import {telemetry} from './fixture.ts';
import assert from 'node:assert/strict';
const mode=process.env.MODE;
const mains=[], pages=new Map<string,string[]>();
for(const line of (await Bun.file('requests').text()).trim().split('\n')){
 const {messages:m}=JSON.parse(line), last=m.at(-1);
 if(m.length!==2){mains.push(last);continue}
 const task=last.content.at(-1).text;
 assert(task.startsWith('Compaction:'));
 assert(!task.includes('[spotlight_read '));
 const match=task.match(/^Compaction: compress message (\d+), part (\d+), source bytes (\d+) to (\d+) of (\d+),/);
 if(!match)continue;
 const [,id,num,start,end,total]=match;
 const page=task.split('<input>\n')[1].split('\n</input>')[0];
 const parts=pages.get(id)??[];
 assert.equal(parts.length+1,+num);assert.equal(Buffer.byteLength(parts.join('')),+start);assert.equal(Buffer.byteLength(page),+end- +start);assert.equal(+total,34086);
 parts.push(page);pages.set(id,parts);
}
assert.equal(mains.length,6);assert.equal(pages.size,4);
for(const t of [1,2,4,5]){
 const expected=telemetry.replaceAll('alpine','alpin'+t)+'\n';
 const s:string=mains[t].content;assert.equal(mains[t].role,'tool');assert(s.includes('station=alpin'+t));
 assert.equal(s.includes('[spotlight_read id='),mode==='local');
 assert.equal(s.includes(expected.split('\n')[199]),mode==='off');
 assert([...pages.values()].some(p=>p.join('')==='echo: '+expected));
 console.log(mode,t,s.length,s.match(/station=/g)?.length,'full compressor input OK');
}
