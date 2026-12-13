import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const file = new URL('../index.html', import.meta.url);
const get = () => vm.runInNewContext(readFileSync(new URL('../orders.js', import.meta.url), 'utf8') + '\n;Orders');

test('HTML loads the local stylesheet and classic scripts in dependency order', () => {
  const html = readFileSync(file, 'utf8');
  assert.match(html, /<link rel="stylesheet" href="\.\/style\.css">/);
  assert.match(html, /<script defer src="\.\/orders\.js"><\/script>\s*<script defer src="\.\/app\.js"><\/script>/);
  assert.doesNotMatch(html, /<style\b|<script\b(?![^>]*\bsrc=)/i);
});
const input='\uFEFForder_id,status,amount,date\r\nA1,paid,"10.25",2026-12-06\r\nA2,refunded,20,2026-12-07\r\nA3,paid,1.10,2026-12-08\r\nA4,paid,2.20,2026-12-21\r\n';
const plain=x=>JSON.parse(JSON.stringify(x));
const chart={metric:'revenue',groupBy:'week',excludeRefunds:true};
const call=(name,args)=>({name,args});
const wire=(mode,name,args)=>mode==='native'?[{type:'function',function:{name,arguments:JSON.stringify(args)}}]:mode==='manual'?JSON.stringify({name,arguments:args}):'<tool_call>'+JSON.stringify({name,arguments:args})+'</tool_call>';
test('CSV with BOM, quoted amount, CRLF and reordered columns charts exact cents, Monday starts and a missing week',()=>{const o=get();const rows=o.parse(input);assert.deepEqual(plain(o.aggregate(rows,chart)),[{date:'2026-11-30',value:1025},{date:'2026-12-07',value:110},{date:'2026-12-14',value:0},{date:'2026-12-21',value:220}]);assert.equal(rows.length,4)});
test('daily count and inclusive amount use their own definitions',()=>{const o=get(),r=o.parse(input);assert.equal(o.aggregate(r,{metric:'orders',groupBy:'day',excludeRefunds:false}).reduce((a,b)=>a+b.value,0),4);assert.equal(o.aggregate(r,{...chart,excludeRefunds:false}).reduce((a,b)=>a+b.value,0),3355)});
test('rejects invalid civil dates, duplicates, unsafe IDs and unterminated fields',()=>{const o=get();for(const s of [input.replace('2026-12-06','2026-02-30'),input.replace('A2','A1'),input.replace('A1','=1'), input+'"'])assert.throws(()=>o.parse(s));});
test('approved-copy input round-trips; source rows remain unchanged',()=>{const o=get(),r=o.parse(input), result=r.filter(x=>x.status!=='refunded');assert.equal(r.length,4);assert.deepEqual(plain(o.parse(o.csv(result))),plain(result));});
for(const mode of ['native','manual','tag']){
 test(`${mode} validates chart arguments and blocks a valid chart outside chart scope`,()=>{const o=get(), c=o.decode(mode,wire(mode,'build_chart',chart));assert.equal(o.decide(c,'chart'),'chart');assert.equal(o.decide(c,'blocked'),'blocked');assert.throws(()=>o.decode(mode,wire(mode,'build_chart',{...chart,excludeRefunds:'true'})));assert.throws(()=>o.decode(mode,wire(mode,'build_chart',{...chart,metric:'profit'})));});
 test(`${mode} only stages refund removal in explicit edit scope`,()=>{const o=get(),c=o.decode(mode,wire(mode,'remove_refund_rows',{status:'refunded'}));assert.equal(o.decide(c,'edit'),'preview');assert.equal(o.decide(c,'chart'),'blocked');assert.throws(()=>o.decode(mode,wire(mode,'remove_refund_rows',{status:'paid'})));assert.throws(()=>o.decode(mode,wire(mode,'remove_refund_rows',{status:'refunded',path:'test.csv'})));});
}