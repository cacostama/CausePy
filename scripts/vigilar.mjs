// Revisa desde afuera que el sitio funcione. Escribe un informe en Markdown y termina siempre bien:
// el resultado va en `estado`, para que el flujo de GitHub abra o cierre un solo aviso por problema.
// Uso: SITE_URL=https://ejemplo.py node scripts/vigilar.mjs
import {appendFile,writeFile} from 'node:fs/promises'
import {connect} from 'node:tls'

const hour=3_600_000
const names={notice:'Avisos meteorológicos',daily:'Niveles diarios',auto:'Niveles automáticos',weather:'Clima',status:'Estados de SIAGUAPY',forecast:'Boletín oficial'}
// Horas sin una consulta correcta antes de avisar. Las fallas cortas de las fuentes son normales.
const limits={notice:1,daily:3,auto:3,weather:3,status:3,forecast:24}

export function review(health,now){
  const problems=[]
  if(!health||typeof health!=='object'||!health.feeds)return ['El estado del servidor no se pudo interpretar.']
  if(health.diskOk!==true)problems.push('El servidor no puede guardar datos en el disco.')
  for(const [id,limit] of Object.entries(limits)){
    // Tras un reinicio todavía no hay éxitos: se cuenta desde el arranque.
    const last=Date.parse(health.feeds[id]?.lastSuccess||health.since||'')
    if(!Number.isFinite(last))problems.push(names[id]+': sin información.')
    else if(now-last>limit*hour)problems.push(`${names[id]}: sin una consulta correcta desde hace ${Math.floor((now-last)/hour)} horas.`)
  }
  return problems
}
function certificateDays(url){
  return new Promise((resolve,reject)=>{
    const socket=connect({host:url.hostname,port:url.port||443,servername:url.hostname,timeout:10_000},()=>{
      resolve((Date.parse(socket.getPeerCertificate().valid_to)-Date.now())/(24*hour));socket.end()
    })
    socket.on('timeout',()=>socket.destroy(Error('sin respuesta')))
    socket.on('error',reject)
  })
}
async function check(site){
  const get=path=>fetch(new URL(path,site),{signal:AbortSignal.timeout(15_000),headers:{'User-Agent':'CaucePY-vigilancia/1.0'}})
  try{
    const page=await get('/')
    if(!page.ok||!(await page.text()).includes('Cauce PY'))return ['La página principal no responde bien (HTTP '+page.status+').']
    const health=await get('/healthz')
    if(!health.ok)return ['El control de estado no responde bien (HTTP '+health.status+').']
    const problems=review(await health.json().catch(()=>null),Date.now())
    if(site.protocol==='https:'){
      const days=await certificateDays(site)
      if(!(days>10))problems.push('El certificado HTTPS vence en '+Math.floor(days)+' días y no se renovó.')
    }
    return problems
  }catch{return ['El sitio no responde.']}
}
async function main(){
  if(!process.env.SITE_URL)throw Error('Falta SITE_URL')
  const site=new URL(process.env.SITE_URL)
  let problems=[]
  // Tres intentos en unos dos minutos, para no avisar por un corte pasajero.
  for(let attempt=1;attempt<=3;attempt++){
    problems=await check(site)
    if(!problems.length)break
    if(attempt<3)await new Promise(r=>setTimeout(r,Number(process.env.PAUSE_MS||45_000)))
  }
  const report=problems.length?'La vigilancia encontró un problema:\n\n'+problems.map(p=>'- '+p).join('\n')+'\n\nEste aviso se cierra solo cuando todo vuelve a la normalidad.':'Todo funciona.'
  console.log(report)
  await writeFile(process.env.REPORT||'vigilancia.md',report+'\n')
  if(process.env.GITHUB_OUTPUT)await appendFile(process.env.GITHUB_OUTPUT,'estado='+(problems.length?'mal':'bien')+'\n')
}
if(process.argv[1]?.endsWith('vigilar.mjs'))await main()
