// Muestra cuánto acertaron las predicciones guardadas y cómo respondieron las fuentes. Solo lee la base.
// Uso: node scripts/informe.mjs [ruta a cauce.db]
import {existsSync} from 'node:fs'
import {openStore} from '../server/store.ts'
import {shift} from '../lib/model.ts'

const file=process.argv[2]||'data/cauce.db'
if(!existsSync(file)){console.error('No existe '+file);process.exit(1)}
const names={'2000086033':'Bahía Negra','2000086134':'Concepción','2000086218':'Asunción','2000086254':'Alberdi','2000086255':'Pilar'}
const today=new Date(Date.now()-10800000).toISOString().slice(0,10)
const cm=v=>v.toFixed(1).padStart(6)+' cm'
const show=(title,rows,label)=>{
  console.log('\n'+title)
  if(!rows.length)return console.log('  Todavía no hay fechas vencidas para comparar.')
  for(const r of rows)console.log(' ',(names[r.port]||r.port).padEnd(12),(r.days+'d').padStart(3),'| en rango',(r.hits+'/'+r.cases).padStart(7),'| error',cm(r.error),'| sin cambio',cm(r.naive),label?.(r)??'')
}
const store=openStore(file)
try{
  console.log('Guardado:',['levels','corrections','predictions','bulletins','weather'].map(t=>t+' '+store.count(t)).join(', '))
  show('Predicción propia',store.scores(today),r=>r.published?'':'(en evaluación)')
  show('Boletín oficial de la DMH',store.bulletinScores(today))
  console.log('\nConsultas de los últimos 7 días')
  for(const f of store.fetches(shift(today,-6)))console.log(' ',f.feed.padEnd(9),'bien',String(f.ok).padStart(6),'| fallidas',String(f.failed).padStart(5))
}finally{store.close()}
