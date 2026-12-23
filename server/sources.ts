import {setDefaultAutoSelectFamilyAttemptTimeout} from 'node:net'
import {dmh, links, history, localDay, notice, rivers, stations, status} from '../lib/dmh'
import {publications, type ForecastFeed} from '../lib/forecast'
import {latestPublication, parseReport} from '../lib/forecast-reader'

export type Source = keyof typeof links | 'forecast'
export const period: Record<Source,number> = {
  notice:60_000, daily:600_000, auto:600_000, weather:180_000, status:600_000, forecast:1_800_000
}

// La DMH publica dos direcciones y a veces una no contesta. Node espera 250 ms antes de pasar a la siguiente,
// menos de lo que tarda la conexión desde Europa, y terminaba abandonando la que sí funciona.
setDefaultAutoSelectFamilyAttemptTimeout(1500)

async function download(url:string, limit=3_000_000) {
  const res=await fetch(url, {
    signal:AbortSignal.timeout(12000), redirect:'error',
    headers:{'User-Agent':'CaucePY/1.0 (monitor hidrologico de Paraguay)', 'Cache-Control':'no-cache'}
  })
  if(!res.ok || !res.body || Number(res.headers.get('content-length'))>limit) {
    await res.body?.cancel()
    throw Error('Respuesta no utilizable, HTTP '+res.status)
  }
  const reader=res.body.getReader()
  const chunks:Uint8Array[]=[]
  let size=0
  for(;;){
    const {value,done}=await reader.read()
    if(done)break
    size+=value.length
    if(size>limit){await reader.cancel();throw Error('Documento demasiado grande')}
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}

export async function observations(id:keyof typeof links) {
  const raw=(await download(links[id],id==='weather'?8_000_000:3_000_000)).toString('utf8')
  switch(id) {
    case 'notice':return notice(raw)
    case 'status':return status(raw)
    case 'weather':return stations(raw)
    default:return rivers(raw,id)
  }
}

export async function series(id:string){
  if(!/^\d{10}$/.test(id)) throw Error('Código de estación desconocido')
  return history((await download(dmh+'nivel-rio/vermas.php?id='+id)).toString('utf8'))
}

export async function projection(last:ForecastFeed, onNew:(url:string)=>Promise<void>):Promise<ForecastFeed>{
  const html=(await download(publications)).toString('utf8')
  const issue=latestPublication(html)
  if(issue.issued>localDay(Date.now()) || issue.issued<last.bulletin.issued)
    throw Error('Fecha del boletín fuera de rango')
  if(issue.url!==last.bulletin.url) await onNew(issue.url)
  else if(last.pending && issue.url!==last.pending) throw Error('Índice anterior al último reporte detectado')
  const bulletin=parseReport(await download(issue.url,8_000_000),issue)
  return {bulletin,checked:Date.now(),state:'verified'}
}
