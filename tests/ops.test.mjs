import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {execFile} from 'node:child_process'
import {once} from 'node:events'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {promisify} from 'node:util'
import {review} from '../scripts/vigilar.mjs'
import {verify} from '../scripts/respaldo.mjs'
import {openStore} from '../server/store.ts'
import {shift} from '../lib/model.ts'

const now=Date.parse('2026-12-23T18:00:00Z'),ago=h=>new Date(now-h*3600000).toISOString()
const feeds=(extra={})=>({...Object.fromEntries(['notice','daily','auto','weather','status','forecast'].map(id=>[id,{ok:true,lastSuccess:ago(.2)}])),...extra})

test('La vigilancia tolera fallas cortas y avisa de las largas',()=>{
  const health=(extra={},rest={})=>({since:ago(100),diskOk:true,feeds:feeds(extra),...rest})
  assert.deepEqual(review(health(),now),[])
  assert.deepEqual(review(health({notice:{ok:false,lastSuccess:ago(.5)},forecast:{ok:false,lastSuccess:ago(20)}}),now),[])
  assert.match(review(health({notice:{ok:false,lastSuccess:ago(2)}}),now).join(),/Avisos meteorológicos.*2 horas/)
  assert.match(review(health({},{diskOk:false}),now).join(),/disco/)
  assert.deepEqual(review(health({status:{ok:false,lastSuccess:null}},{since:ago(.1)}),now),[])
  assert.equal(review(health({status:{ok:false,lastSuccess:null}}),now).length,1)
  for(const bad of [null,{},'x'])assert.equal(review(bad,now).length,1)
})
test('La vigilancia informa si el sitio está caído o funciona',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cauce-ops-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const recent=Object.fromEntries(Object.keys(feeds()).map(id=>[id,{ok:true,lastSuccess:new Date().toISOString()}]))
  const site=createServer((req,res)=>res.end(req.url==='/healthz'?JSON.stringify({since:new Date().toISOString(),diskOk:true,feeds:recent}):'Cauce PY')).listen(0,'127.0.0.1')
  await once(site,'listening')
  const SITE_URL='http://127.0.0.1:'+site.address().port
  const run=async name=>{
    const output=join(dir,name)
    await promisify(execFile)(process.execPath,['scripts/vigilar.mjs'],{env:{...process.env,SITE_URL,PAUSE_MS:'10',GITHUB_OUTPUT:output,REPORT:output+'.md'}})
    return [await readFile(output,'utf8'),await readFile(output+'.md','utf8')]
  }
  assert.equal((await run('a'))[0],'estado=bien\n')
  site.close();site.closeAllConnections()
  const [state,report]=await run('b')
  assert.equal(state,'estado=mal\n')
  assert.match(report,/no responde/)
  assert.ok(!report.includes('127.0.0.1'))
})
test('Un respaldo vacío o atrasado no se da por bueno',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cauce-ops-')),file=join(dir,'r.db'),today='2026-12-23'
  t.after(()=>rm(dir,{recursive:true,force:true}))
  assert.throws(()=>verify(file,today),/pocos niveles/)
  const store=openStore(file)
  store.saveLevels(Array.from({length:40},(_,i)=>({station:'2000086218',day:shift(today,-i),cm:800-i})),1)
  store.savePredictions([{port:'2000086218',base:today,day:shift(today,1),days:1,cm:1,low:0,high:2,published:false}],'m',1)
  store.close()
  assert.equal(verify(file,today).ultimo,today)
  assert.throws(()=>verify(file,shift(today,10)),/atrasado/)
})
