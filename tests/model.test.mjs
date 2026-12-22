import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {adapt,clean,conformal,estimate,features,ridge,rise,shift} from '../lib/model.ts'
import {parse} from '../scripts/historial.mjs'

const start='2025-01-01'
const make=(n,f)=>Object.fromEntries(Array.from({length:n},(_,i)=>[shift(start,i),f(i)]))
const metrics={cases:100,coverage:.95,within20:.9,mae:1,naive:2,width:5,risingCases:20,risingCoverage:.95,recentCases:30,recentCoverage:.93}
const horizon=(days,published,extra={})=>({days,published,q:1,floor:10,eta:.2,metrics,fit:{mean:[0,0,0,0],scale:[1,1,1,1],beta:[days,0,0,0],bias:0},...extra})
const port=horizons=>({id:'a',name:'Puerto',inputs:['a'],max:500,horizons})

test('La regresión recupera pesos conocidos',()=>{
  let seed=7
  const random=()=>(seed=seed*16807%2147483647)/2147483647-.5
  const rows=Array.from({length:400},()=>[random()*40,random()*9])
  const fit=ridge(rows,rows.map(([a,b])=>3+2*a-5*b),1e-9)
  assert.ok(Math.abs(rise(fit,[10,1])-18)<1e-4)
})
test('El cuantil conforme usa la posición ⌈0,9(n+1)⌉',()=>{
  assert.equal(conformal(Array.from({length:99},(_,i)=>99-i),.9),90)
  assert.equal(conformal([1,2,3],.9),Infinity)
})
test('Los errores ensanchan el rango y los aciertos nunca lo achican por debajo de su base',()=>{
  assert.equal(adapt(Array(50).fill(.2),.2,.9),1)
  assert.ok(adapt([5,5,5],.2,.9)>1.6)
  assert.ok(adapt([5,5,5,0,0,0],.2,.9)<adapt([5,5,5],.2,.9))
})
test('Las variables no cambian si se alteran datos futuros',()=>{
  const levels=make(40,i=>100+i*3),day=shift(start,25)
  const changed=Object.fromEntries(Object.entries(levels).map(([d,v])=>[d,d>day?9999:v]))
  assert.deepEqual(features({a:levels},['a'],day),features({a:changed},['a'],day))
  const upTo=l=>Object.fromEntries(Object.entries(clean(l)).filter(([d])=>d<=day))
  assert.deepEqual(upTo(levels),upTo(changed))
})
test('Tolera huecos cortos y se abstiene con huecos largos',()=>{
  const levels=make(40,i=>100+i),day=shift(start,30)
  const without=(...back)=>Object.fromEntries(Object.entries(levels).filter(([d])=>!back.some(n=>shift(day,-n)===d)))
  assert.ok(features({a:without(3,4)},['a'],day))
  assert.equal(features({a:without(3,4,5,6)},['a'],day),undefined)
})
test('Un error de carga aislado se descarta y una subida confirmada se conserva',()=>{
  const spike=clean({'2025-01-01':300,'2025-01-02':3010,'2025-01-03':305})
  assert.deepEqual(Object.values(spike),[300,305])
  assert.equal(clean({'2025-01-01':300,'2025-01-02':520,'2025-01-03':530})['2025-01-03'],530)
})
test('Publica solo plazos aprobados y no predice con lecturas viejas',()=>{
  const levels=make(80,i=>100+i*2),today=shift(start,79)
  const result=estimate(port([horizon(1,true),horizon(3,false)]),{a:levels},today)
  assert.deepEqual(result.estimates.map(e=>e.days),[1])
  const [e]=result.estimates
  assert.equal(e.cm,260)
  assert.ok(e.low<e.cm&&e.high>e.cm)
  assert.deepEqual(estimate(port([horizon(1,true)]),{a:levels},shift(today,3)).estimates,[])
  assert.match(estimate(port([horizon(1,false)]),{a:levels},today).reason,/En evaluación/)
  assert.equal(estimate({...port([horizon(1,true)]),max:200},{a:levels},today).beyond,true)
  assert.equal(estimate({...port([horizon(1,true)]),max:259},{a:levels},today).beyond,true)
  assert.equal(result.beyond,false)
})
test('Un plazo corto que falla ensancha también los más largos',()=>{
  const levels=make(80,i=>100+(i>70?(i-70)**2*4:0)),today=shift(start,79)
  const wrong=horizon(1,false,{q:.05,fit:{mean:[0,0,0,0],scale:[1,1,1,1],beta:[0,0,0,0],bias:0}})
  const width=hs=>{const e=estimate(port(hs),{a:levels},today).estimates[0];return e.high-e.low}
  const long=horizon(14,true)
  assert.ok(width([wrong,long])>width([long]))
})
test('El modelo guardado solo publica plazos que cumplen todas las condiciones',async()=>{
  const model=JSON.parse(await readFile('lib/modelo-entrenado.json','utf8'))
  assert.equal(model.ports.length,5)
  for(const p of model.ports)for(const h of p.horizons){
    const m=h.metrics
    assert.equal(h.fit.beta.length,p.inputs.length*4)
    assert.equal(h.published,m.coverage>=.9&&m.risingCoverage>=.9&&m.recentCoverage>=.9&&m.mae<m.naive,p.name+' '+h.days)
  }
})
test('El historial prefiere el dato consistido',()=>{
  const row=(level,cm)=>`<SerieHistorica a="1"><NivelConsistencia>${level}</NivelConsistencia><DataHora>2020-02-01 00:00:00</DataHora><MediaDiaria>1</MediaDiaria><Cota01>${cm}</Cota01><Cota30>5</Cota30></SerieHistorica>`
  assert.deepEqual(parse(row(2,410)+row(1,999)),{'2020-02-01':410})
})
