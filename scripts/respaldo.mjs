// Descarga el respaldo diario del sitio y comprueba que sirva antes de guardarlo.
// Uso: SITE_URL=https://ejemplo.py node scripts/respaldo.mjs [archivo de destino]
import {createWriteStream} from 'node:fs'
import {copyFile,rm} from 'node:fs/promises'
import {pipeline} from 'node:stream/promises'
import {openStore} from '../server/store.ts'
import {shift} from '../lib/model.ts'

const asuncion='2000086218'
export function verify(file,today){
  const store=openStore(file)
  try{
    const days=Object.keys(store.levels([asuncion],'2000-01-01',today)[asuncion]).sort()
    if(days.length<30)throw Error('El respaldo tiene muy pocos niveles de Asunción: '+days.length)
    if(days.at(-1)<shift(today,-4))throw Error('El respaldo está atrasado: su último nivel es del '+days.at(-1))
    if(!store.count('predictions'))throw Error('El respaldo no tiene predicciones')
    return {niveles:store.count('levels'),predicciones:store.count('predictions'),boletines:store.count('bulletins'),clima:store.count('weather'),ultimo:days.at(-1)}
  }finally{store.close()}
}
async function main(){
  if(!process.env.SITE_URL)throw Error('Falta SITE_URL')
  const target=process.argv[2]||'cauce-respaldo.db',copy=target+'.revision'
  const load=async()=>{
    const res=await fetch(new URL('/api/respaldo',process.env.SITE_URL),{signal:AbortSignal.timeout(300_000)})
    if(!res.ok)throw Error('No se pudo descargar el respaldo, HTTP '+res.status)
    await pipeline(res.body,createWriteStream(target))
  }
  await load().catch(async()=>{await new Promise(r=>setTimeout(r,30_000));await load()})
  // Se revisa una copia para guardar el archivo tal como llegó.
  await copyFile(target,copy)
  try{console.log('Respaldo correcto:',JSON.stringify(verify(copy,new Date(Date.now()-10800000).toISOString().slice(0,10))))}
  finally{await rm(copy,{force:true})}
}
if(process.argv[1]?.endsWith('respaldo.mjs'))await main()
