import {mkdir, open, readFile, rename, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {links, localDay, type Entry} from '../lib/dmh'
import {savedBulletin, type ForecastFeed} from '../lib/forecast'
import {collect, modelFeed} from './archive'
import {period, observations, projection, series, type Source} from './sources'
import {backupFile, startStore, type Store} from './store'

type Packet={data:unknown, at:number, archived?:boolean}
type Feed=keyof typeof links
const sources=Object.keys(period) as Source[]
const persist=['daily','auto','weather'] as const
const folder=process.env.DATA_DIR || './data'
const records=new Map<string,Packet>()
const failures=new Set<Source>()
const first=new Map<Source,Promise<void>>()
const running=new Map<string,Promise<void>>()
const retryAfter=new Map<string,number>()
let forecast:ForecastFeed={bulletin:savedBulletin,state:'saved'}
// Último éxito de cada fuente. Se conserva aunque el dato se retire por estar sin verificar.
const succeeded=new Map<Source,number>()
const since=new Date().toISOString()
let diskOk=true
let store:Store
let durable=false
let copied=''
let modelReady:Promise<void>=Promise.resolve()

async function save(id:string, value:unknown){
  const file=join(folder,id+'.json')
  try {
    await writeFile(file+'.tmp',JSON.stringify(value),{mode:0o600})
    await rename(file+'.tmp',file)
  }catch{
    diskOk=false
    console.error('No se pudo persistir',id)
  }
}

async function read(id:string){
  try{return JSON.parse(await readFile(join(folder,id+'.json'),'utf8'))}
  catch{return undefined}
}

// Guardar para el análisis es secundario: si falla, el panel sigue mostrando los datos.
function keep(work:()=>void){
  try{work()}catch(error){
    diskOk=false
    console.error('No se pudo escribir en la base',error instanceof Error?error.message:'')
  }
}
async function copyDaily(){
  const today=localDay(Date.now())
  // Una base en memoria está incompleta: nunca debe reemplazar un respaldo bueno.
  if(!durable||copied===today)return
  copied=today
  await store.copyTo(backupFile(folder)).catch(()=>{copied='';console.error('No se pudo hacer el respaldo')})
}

async function refresh(id:Source){
  try{
    if(id==='forecast'){
      forecast=await projection(forecast,async pending=>{
        forecast={...forecast,pending,state:'newer'}
        await save('forecast',forecast)
      })
      await save(id,forecast)
      keep(()=>store.saveBulletin(forecast.bulletin))
    }else{
      const data=await observations(id)
      const packet={data, at:Date.now()}
      records.set(id,packet)
      if(id!=='notice' && id!=='status') await save(id,packet)
      // El modelo es un agregado: si falla, los niveles medidos se siguen publicando.
      if(id==='daily') modelReady=collect(store,data as Entry[]).then(()=>{void copyDaily()}).catch(()=>console.warn('No se pudo actualizar el modelo'))
      if(id==='weather') keep(()=>store.saveWeather(data as Entry[],Date.now()))
      if(id==='auto') keep(()=>store.saveLevels((data as Entry[]).flatMap(e=>e.level==null||e.maintenance||e.date>localDay(Date.now())?[]:[{station:e.id,day:e.date,cm:Math.round(e.level*100)}]),Date.now(),false))
    }
    failures.delete(id)
    succeeded.set(id,Date.now())
  }catch(error){
    failures.add(id)
    if(id==='forecast'){
      forecast={...forecast,state:forecast.pending?'newer':'saved'}
    }else if(id==='notice'||id==='status'){
      records.delete(id)
    }else{
      const prior=records.get(id)
      if(prior) records.set(id,{...prior,archived:true})
    }
    const cause=error instanceof Error&&error.cause as {code?:string}|undefined
    console.warn(new Date().toISOString(),id,error instanceof Error?error.message:'fuente no disponible',cause?cause.code||'':'')
  }
  keep(()=>store.countFetch(id,localDay(Date.now()),!failures.has(id)))
}

// One timer per feed. A slow request can delay its own next run but cannot overlap it.
async function tick(id:Source){
  const started=Date.now()
  await refresh(id)
  const interval=failures.has(id)?Math.min(120_000,period[id]):period[id]
  setTimeout(()=>void tick(id),Math.max(5000,interval-(Date.now()-started)))
}

export async function startMonitor(){
  await mkdir(folder,{recursive:true})
  for(const id of persist){
    const previous=await read(id)
    if(previous?.at>0 && previous.at<=Date.now() && Array.isArray(previous.data) && previous.data.length)
      records.set(id,{...previous,archived:true})
  }
  const opened=await startStore(folder)
  store=opened.store
  durable=opened.durable
  if(!durable)diskOk=false
  const older=await read('archivo')
  keep(()=>{if(store.importArchive(older,Date.now()))console.log('Se importó archivo.json a la base')})
  const saved=await read('forecast')
  if(saved?.bulletin?.ports?.length===5 && saved.bulletin.issued>=savedBulletin.issued)
    forecast={...saved,state:saved.pending?'newer':'saved'}
  sources.forEach((id,n)=>{
    first.set(id,delay(n*350).then(()=>tick(id)))
  })
}

export function health(){
  const feeds=Object.fromEntries(sources.map(id=>{
    const at=id==='forecast'?forecast.checked:records.get(id)?.at
    const fresh=at && Date.now()-at<=period[id]+30_000
    const ok=fresh && !failures.has(id) && (id==='forecast'?forecast.state==='verified':!records.get(id)?.archived)
    const last=succeeded.get(id)??at
    return [id,{ok:Boolean(ok), lastSuccess:last?new Date(last).toISOString():null}]
  }))
  return {status:diskOk && Object.values(feeds).every(f=>f.ok)?'ok':'degraded',since,diskOk,feeds}
}

// La copia diaria, abierta para descargar. Solo tiene datos públicos de las fuentes y las predicciones.
export async function openBackup(){
  try{
    const file=await open(backupFile(folder))
    return {file,size:(await file.stat()).size}
  }catch{return undefined}
}

export async function currentForecast(){
  await first.get('forecast')
  if(forecast.state==='verified' && Date.now()-(forecast.checked||0)>period.forecast+30000)
    return {...forecast,state:'saved'}
  return forecast
}

export async function currentModel(){
  await first.get('daily')
  await modelReady
  return modelFeed(store)
}

async function updateHistory(id:string){
  try{
    records.set(id,{data:await series(id),at:Date.now()})
    retryAfter.delete(id)
  }catch{
    retryAfter.set(id,Date.now()+120_000)
    const prior=records.get(id)
    if(prior)records.set(id,{...prior,archived:true})
  }finally{running.delete(id)}
}

export async function current(id:string):Promise<Packet|undefined|null>{
  if(Object.hasOwn(links,id)){
    const feed=id as Feed
    await first.get(feed)
    const packet=records.get(id)
    if(!packet||Date.now()-packet.at<=period[feed]+30000)return packet
    return feed==='notice'||feed==='status'?undefined:{...packet,archived:true}
  }
  if(!/^\d{10}$/.test(id))return null
  await first.get('daily')
  const allowed=records.get('daily')?.data as Entry[]|undefined
  if(!allowed?.some(entry=>entry.id===id))return null
  const hit=records.get(id)
  if(hit && Date.now()-hit.at<900_000 && !hit.archived)return hit
  if(!running.has(id) && Date.now()>=(retryAfter.get(id)||0)){
    if(running.size>=4) return hit?{...hit,archived:true}:undefined
    running.set(id,updateHistory(id))
  }
  await running.get(id)
  return records.get(id)
}
