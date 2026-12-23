import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'

async function withServer(dir,fail,verify){
  const child=spawn(process.execPath,['--import','./tests/fixtures.mjs','dist/server.mjs'],{
    env:{...process.env,HOST:'127.0.0.1',PORT:'0',DATA_DIR:dir,SIMULATE_FAILURE:fail?'yes':'no'}
  })
  child.stderr.resume()
  const exited=once(child,'exit')
  try{
    const lines=createInterface({input:child.stdout})
    const [line]=await Promise.race([once(lines,'line'),exited.then(()=>{throw Error('El servidor se cerró')})])
    const origin='http://127.0.0.1:'+line.match(/puerto (\d+)/)[1]
    const request=(path,options)=>fetch(origin+path,{signal:AbortSignal.timeout(8000),...options})
    await verify(request,async id=>request('/api/datos?feed='+id).then(r=>r.json()))
  }finally{child.kill();await exited}
}

test('El servidor entrega solo activos públicos y estaciones conocidas',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cauce-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  await withServer(dir,false,async (request,packet)=>{
    assert.match(await (await request('/')).text(),/Cauce PY/)
    for(const name of ['/app.css','/app.js','/paraguay.svg','/fonts/400Regular.woff'])
      assert.equal((await request(name)).status,200)
    for(const name of ['/.env','/data/daily.json','/data/cauce.db','/cauce.db','/..%2fdata%2fcauce.db','/server.mjs','/package.json'])
      assert.equal((await request(name)).status,404)
    assert.equal((await request('/',{method:'POST'})).status,405)
    assert.equal((await request('/api/datos?feed=1234567890')).status,400)
    assert.equal((await request('/api/datos?feed=constructor')).status,400)
    const daily=await packet('daily')
    assert.equal(daily.data[0].level,1.25)
    assert.equal((await packet('daily')).at,daily.at)
    assert.equal((await packet('2000086218')).data.points[0].value,1.25)
    assert.equal((await packet('notice')).data.active,false)
    assert.equal((await packet('status')).data[0].state,'Normal')
    assert.equal((await request('/api/datos?feed=weather')).status,503)
    assert.equal((await (await request('/api/estimaciones')).json()).state,'saved')
    // Con una lectura de 2020 no hay base para predecir.
    const model=await (await request('/api/modelo')).json()
    assert.equal(model.ports.length,5)
    assert.ok(model.ports.every(p=>p.estimates.length===0&&p.reason))
    assert.deepEqual(model.ports[0].live,{cases:0,hits:0,error:0,naive:0})
    const page=await request('/')
    for(const name of ['content-security-policy','permissions-policy','cross-origin-opener-policy','x-content-type-options'])assert.ok(page.headers.get(name),name)
    for(let i=0;i<40&&!(await readdir(dir)).includes('cauce-respaldo.db');i++)await new Promise(r=>setTimeout(r,100))
    const [copy,again]=await Promise.all(['/api/respaldo','/api/respaldo'].map(async p=>Buffer.from(await (await request(p)).arrayBuffer())))
    assert.equal(copy.subarray(0,15).toString(),'SQLite format 3')
    assert.deepEqual(copy,again)
    const head=await request('/api/respaldo',{method:'HEAD'})
    assert.equal(Number(head.headers.get('content-length')),copy.length)
    const health=await (await request('/healthz')).json()
    assert.ok(Date.parse(health.since)&&Date.parse(health.feeds.notice.lastSuccess))
    assert.equal(health.feeds.weather.lastSuccess,null)
  })
  assert.deepEqual((await readdir(dir)).sort(),['cauce-respaldo.db','cauce.db','daily.json'])
  await withServer(dir,true,async (request,packet)=>{
    const daily=await packet('daily')
    assert.equal(daily.archived,true)
    assert.equal(daily.data[0].date,'2020-01-01')
    for(const id of ['notice','status'])
      assert.equal((await request('/api/datos?feed='+id)).status,503)
    assert.equal((await request('/api/modelo')).status,200)
    const health=await (await request('/healthz')).json()
    assert.equal(health.status,'degraded')
    assert.equal(health.feeds.daily.ok,false)
  })
})
