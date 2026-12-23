import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readdir,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {backupFile,databaseFile,openStore,startStore} from '../server/store.ts'

const day=n=>'2026-01-'+String(n).padStart(2,'0')
const issued=(extra={})=>({port:'a',base:day(1),day:day(2),days:1,cm:105,low:100,high:110,published:true,...extra})
async function folder(t){
  const dir=await mkdtemp(join(tmpdir(),'cauce-db-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}

test('Guarda niveles, registra correcciones y trata los textos externos como datos',()=>{
  const store=openStore(':memory:')
  store.saveLevels([{station:'a',day:day(1),cm:100},{station:'a',day:day(2),cm:110}],1)
  store.saveLevels([{station:'a',day:day(1),cm:100},{station:'a',day:day(2),cm:112}],2)
  assert.equal(store.count('corrections'),1)
  store.saveLevels([{station:'a',day:day(2),cm:113}],3,false)
  assert.equal(store.count('corrections'),1)
  const hostile="x'); DROP TABLE levels;--"
  store.saveLevels([{station:hostile,day:day(1),cm:5},{station:'b',day:'ayer',cm:5},{station:'b',day:day(1),cm:NaN},{station:'z'.repeat(81),day:day(1),cm:5}],4)
  assert.equal(store.count('levels'),3)
  assert.deepEqual(store.levels(['a',hostile],day(1),day(2)),{a:{[day(1)]:100,[day(2)]:113},[hostile]:{[day(1)]:5}})
  store.close()
})
test('La primera predicción queda fija y se compara con la medición',()=>{
  const store=openStore(':memory:')
  store.savePredictions([issued(),issued({days:3,day:day(4),published:false})],'m',1)
  store.savePredictions([issued({cm:500,low:490,high:510})],'m',2)
  store.saveLevels([{station:'a',day:day(1),cm:100},{station:'a',day:day(2),cm:108}],1)
  assert.deepEqual(store.scores(day(1)),[])
  assert.deepEqual(store.scores(day(9)).map(r=>({...r})),[{port:'a',days:1,published:1,cases:1,hits:1,error:3,naive:8}])
  store.saveBulletin({issued:day(1),next:day(8),days:[day(2),day(9)],margin:20,url:'u',ports:[{id:'a',name:'A',observed:100,levels:[130,140]}]})
  assert.deepEqual(store.bulletinScores(day(9)).map(r=>({...r})),[{port:'a',days:1,cases:1,hits:0,error:22,naive:8}])
  store.close()
})
test('El clima guarda la última observación de cada hora y descarta fechas imposibles',()=>{
  const store=openStore(':memory:'),now=Date.parse('2026-01-02T12:50:00Z')
  const at=(minutes,rain)=>({id:'met-1',kind:'weather',name:'',sub:'',date:day(2),observed:now+minutes*60000,rain})
  store.saveWeather([at(-30,1),at(-10,2),at(-20,9),at(-120,4),at(600,7),at(-60*24*30,7)],now)
  assert.equal(store.count('weather'),2)
  store.close()
})
test('Importa archivo.json una sola vez',()=>{
  const store=openStore(':memory:'),{published,...old}=issued()
  assert.equal(store.importArchive(undefined,1),false)
  assert.equal(store.importArchive({levels:{a:{[day(1)]:100}},predictions:[old]},1),true)
  assert.equal(store.importArchive({levels:{b:{[day(1)]:100}},predictions:[]},1),false)
  assert.deepEqual([store.count('levels'),store.count('predictions')],[1,1])
  store.close()
})
test('Una base dañada se aparta y se recupera el respaldo',async t=>{
  const dir=await folder(t)
  const first=await startStore(dir)
  first.store.saveLevels([{station:'a',day:day(1),cm:100}],1)
  await first.store.copyTo(backupFile(dir))
  first.store.close()
  await writeFile(databaseFile(dir),'esto no es una base de datos '.repeat(300))
  const second=await startStore(dir)
  assert.equal(second.durable,true)
  assert.equal(second.store.count('levels'),1)
  second.store.close()
  assert.ok((await readdir(dir)).some(name=>name.startsWith('cauce.db.danada-')))
})
test('Sin un disco utilizable sigue con una base en memoria',async t=>{
  const {store,durable}=await startStore(join(await folder(t),'no-existe'))
  assert.equal(durable,false)
  store.saveLevels([{station:'a',day:day(1),cm:100}],1)
  assert.equal(store.count('levels'),1)
  store.close()
})
