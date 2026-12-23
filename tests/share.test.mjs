import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const {outputFiles:[file]}=await build({stdin:{contents:"export * from './lib/share';export {classification,stateClass,trend} from './lib/view'",resolveDir:'.',loader:'ts'},bundle:true,format:'esm',write:false})
const {classification,linkedStation,shareText,stateClass,trend,whatsapp}=await import('data:text/javascript;base64,'+Buffer.from(file.text).toString('base64'))
const now=Date.parse('2026-12-23T17:00:00Z')
const port={id:'2000086218',kind:'daily',name:'Asunción',sub:'Río Paraguay',date:'2026-12-23',level:8.82,delta:14,maintenance:false}

test('El mensaje compartido lleva nivel, fecha, estado y enlace',()=>{
  const text=shareText(port,'Desastre',false,now,'https://ejemplo.py')
  for(const part of ['*Río Paraguay en Asunción*','Nivel: 8,82 m','+14 cm','Estado según SIAGUAPY: Desastre','Lectura: 23 dic 2026','911','https://ejemplo.py/?estacion=2000086218'])assert.ok(text.includes(part),part)
  assert.equal(new URL(whatsapp(text)).searchParams.get('text'),text)
})
test('Una lectura anterior se comparte como tal y sin estado',()=>{
  for(const text of [shareText({...port,date:'2026-12-20'},'Desastre',false,now,''),shareText(port,'Desastre',true,now,'')]){
    assert.match(text,/Última lectura disponible/)
    assert.doesNotMatch(text,/SIAGUAPY/)
  }
  assert.match(shareText({...port,level:null},undefined,false,now,''),/Nivel: sin dato/)
  assert.ok(shareText({...port,name:'*A*\n_B_'},undefined,false,now,'').startsWith('*Río Paraguay en A B*\n'))
})
test('El estado solo se asigna si coinciden puerto, fecha y nivel',()=>{
  const state=(extra={})=>[{name:'Asuncion',day:'2026-12-23',level:8.82,state:'Crítico',...extra}]
  assert.equal(classification(port,state(),now),'Crítico')
  for(const extra of [{name:'Pilar'},{day:'2026-12-22'},{level:8.8}])assert.equal(classification(port,state(extra),now),undefined)
  assert.deepEqual(['Normal','Alerta','Crítico','Desastre','Otro',undefined].map(stateClass),['normal','alerta','critico','desastre',undefined,undefined])
  assert.deepEqual([3,-3,0,null].map(trend),['sube','baja','sin cambio',undefined])
})
test('El enlace solo acepta códigos de estación',()=>{
  for(const id of ['2000086218','met-0000086218','auto-villa florida'])assert.equal(linkedStation('?estacion='+encodeURIComponent(id)),id)
  for(const id of ['','<script>','123','javascript:alert(1)','auto-'+'a'.repeat(61)])assert.equal(linkedStation('?estacion='+encodeURIComponent(id)),'')
})
