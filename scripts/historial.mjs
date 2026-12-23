// Descarga el historial diario de niveles para entrenar el modelo: ANA (Brasil) y, para Alberdi, la serie
// pública de Puerto Formosa (Prefectura Naval, vía INA de Argentina), que está en la orilla de enfrente.
// Uso: node scripts/historial.mjs   Guarda data/historial.json, que no se versiona.
// Solo baja las estaciones que faltan. Con --todo las vuelve a bajar todas.
import {mkdir,readFile,writeFile} from 'node:fs/promises'

const service='https://telemetriaws1.ana.gov.br/ServiceANA.asmx/HidroSerieHistorica'
// Código DMH en uso, código ANA de entrenamiento. Isla Margarita está frente a Porto Murtinho y Alberdi frente a
// Formosa: comparten río pero no el cero de la regla. El modelo usa variaciones, no niveles absolutos.
export const stations=[
  ['2000082001','66825000','Ladario'],['2000086033','67005000','Bahía Negra'],['2000086010','67024000','Fuerte Olimpo'],
  ['2000086009','67100000','Isla Margarita'],['2000086088','67120000','Vallemi'],['2000086134','67400000','Concepción'],
  ['2000086183','67550000','Rosario'],['2000086218','67650000','Asunción'],['2000086211','67700000','Villeta'],
  ['2000086254','ina:57','Alberdi'],['2000086255','67900000','Pilar']
]
export function parse(xml){
  const best=new Map()
  for(const block of xml.split(/<SerieHistorica /).slice(1)){
    const get=tag=>block.match(new RegExp('<'+tag+'>([^<]*)</'+tag+'>'))?.[1]
    const month=get('DataHora')?.slice(0,7)
    if(!/^\d{4}-\d\d$/.test(month||''))continue
    // Se prefiere el dato consistido (2) y la media diaria sobre una lectura suelta.
    const rank=Number(get('NivelConsistencia'))*2+Number(get('MediaDiaria')==='1')
    for(let d=1;d<=31;d++){
      const raw=get('Cota'+String(d).padStart(2,'0'))
      if(raw==null||raw==='')continue
      const day=month+'-'+String(d).padStart(2,'0'),cm=Number(raw)
      if(!Number.isFinite(cm)||new Date(day).toISOString().slice(0,10)!==day)continue
      if(!best.has(day)||best.get(day)[0]<rank)best.set(day,[rank,cm])
    }
  }
  return Object.fromEntries([...best].sort(([a],[b])=>a<b?-1:1).map(([day,[,cm]])=>[day,cm]))
}
const headers={'User-Agent':'CaucePY/1.0 (monitor hidrologico de Paraguay)'}
async function formosa(series,end){
  const levels={},years=Array.from({length:end-2009},(_,i)=>2010+i)
  await Promise.all([0,1,2].map(async()=>{
    for(let year;(year=years.shift());){
      const res=await fetch('https://alerta.ina.gob.ar/a5/obs/puntual/series/'+series+'/observaciones?format=json&timestart='+year+'-01-01&timeend='+year+'-12-31',{signal:AbortSignal.timeout(60000),headers})
      if(!res.ok)throw Error('INA HTTP '+res.status)
      for(const o of await res.json())if(Number.isFinite(o.valor))levels[new Date(Date.parse(o.timestart)-10800000).toISOString().slice(0,10)]??=Math.round(o.valor*100)
    }
  }))
  return Object.fromEntries(Object.entries(levels).sort(([a],[b])=>a<b?-1:1))
}
async function ana(code,end){
  const query=new URLSearchParams({codEstacao:code,dataInicio:'01/01/2000',dataFim:'31/12/'+end,tipoDados:'1',nivelConsistencia:''})
  const res=await fetch(service+'?'+query,{signal:AbortSignal.timeout(25000),headers})
  if(!res.ok)throw Error('ANA HTTP '+res.status)
  return parse(await res.text())
}
async function main(){
  const end=new Date().getUTCFullYear(),out=await readFile('data/historial.json','utf8').then(JSON.parse,()=>({})),queue=stations.filter(([id])=>process.argv.includes('--todo')||!out[id])
  let failed=0
  await mkdir('data',{recursive:true})
  await Promise.all([0,1,2,3].map(async()=>{
    for(let next;(next=queue.shift());){
      const [id,code,name]=next,load=()=>code.startsWith('ina:')?formosa(code.slice(4),end):ana(code,end)
      try{
        const levels=await load().catch(load),days=Object.keys(levels)
        if(days.length<1000)throw Error('serie demasiado corta')
        out[id]={ana:code,name,levels}
        console.log(name.padEnd(15),code,String(days.length).padStart(5),'días',days[0],'a',days.at(-1))
      }catch(error){
        failed++
        console.error(name,error.message,out[id]?'(se conserva la copia anterior)':'(sin copia)')
      }
    }
  }))
  await writeFile('data/historial.json',JSON.stringify(out))
  if(failed)process.exitCode=1
}
if(process.argv[1]?.endsWith('historial.mjs'))await main()
