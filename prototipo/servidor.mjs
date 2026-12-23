// Servidor local del prototipo. Solo escucha en este equipo y guarda en data/ lo que ya bajó.
// Uso: SITE_URL=https://… node prototipo/servidor.mjs   y abrir http://127.0.0.1:3457
import {createServer} from 'node:http'
import {createHash} from 'node:crypto'
import {mkdir,readFile,readdir,rm,stat,writeFile} from 'node:fs/promises'
import {build} from 'esbuild'

const cache='data/prototipo/',minute=60_000,forever=365*24*60*minute
await mkdir(cache+'nubes',{recursive:true})
// AHORA permite probar otra hora, por ejemplo de noche: AHORA=2026-12-23T04:00:00Z
const shift=process.env.AHORA?Date.parse(process.env.AHORA)-Date.now():0,clock=()=>Date.now()+shift
const running=new Map()
async function remote(url,age){
  const file=cache+(url.includes('/GOES-East_')?'nubes/':'')+createHash('sha1').update(url).digest('hex')
  const known=await stat(file).catch(()=>null)
  if(known&&Date.now()-known.mtimeMs<age)return readFile(file)
  if(!running.has(url))running.set(url,(async()=>{
    for(let k=0;;k++)try{
      const r=await fetch(url,{headers:{'User-Agent':'CaucePY/1.0 (prototipo local)'},signal:AbortSignal.timeout(k?15_000:6_000)})
      if(!r.ok)throw Object.assign(Error('HTTP '+r.status),{status:r.status})
      const body=Buffer.from(await r.arrayBuffer());await writeFile(file,body);return body
    }catch(e){if(e.status===404||e.status===400||k>1)throw e}
  })().finally(()=>running.delete(url)))
  try{return await running.get(url)}catch(e){if(known)return readFile(file);throw e}
}
const goes=(layer,time,z,y,x)=>`https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GOES-East_ABI_${layer}/default/${time}/GoogleMapsCompatible_Level${layer==='GeoColor'?7:6}/${z}/${y}/${x}.png`
// La última imagen disponible llega con cerca de una hora de demora: se busca hacia atrás de a 10 minutos.
async function latest(){
  const start=Math.floor(clock()/600_000)*600_000-20*minute
  const times=Array.from({length:16},(_,i)=>new Date(start-i*600_000).toISOString().slice(0,19)+'Z')
  const ok=await Promise.all(times.map(t=>remote(goes('GeoColor',t,6,36,21),forever).then(b=>b.length>3000,()=>false)))
  return times.filter((_,i)=>ok[i])
}
// Deja listas las imágenes que va a pedir la página y borra las de hace más de 6 horas.
async function warm(){
  try{
    const times=await latest(),last=Date.parse(times[0])
    for(const t of times.filter(t=>(last-Date.parse(t))%(20*minute)===0).slice(0,7))await Promise.all(Array.from({length:12},(_,i)=>remote(goes('GeoColor',t,6,35+(i/4|0),20+i%4),forever)))
    for(const f of await readdir(cache+'nubes'))if(Date.now()-(await stat(cache+'nubes/'+f)).mtimeMs>360*minute)await rm(cache+'nubes/'+f)
  }catch(e){console.warn('precarga',e.message)}
}
void warm();setInterval(warm,5*minute).unref()
const grid=(()=>{const a=[],b=[];for(let lat=-32;lat<=-17;lat+=1.5)for(let lon=-67.5;lon<=-45;lon+=1.5){a.push(lat);b.push(lon)}return {a,b}})()
const wind=`https://api.open-meteo.com/v1/forecast?latitude=${grid.a}&longitude=${grid.b}&minutely_15=precipitation,wind_speed_10m,wind_direction_10m,temperature_2m&past_minutely_15=16&forecast_minutely_15=10&wind_speed_unit=ms&timezone=GMT`
const routes=[
  [/^\/sat\/(1[0-4])\/(\d{1,5})\/(\d{1,5})$/,([z,x,y])=>remote(`https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z}/${y}/${x}.jpg`,forever),'image/jpeg'],
  [/^\/goes\/(20\d\d-\d\d-\d\dT\d\d:\d0:00Z)\/6\/(\d\d)\/(\d\d)$/,([t,x,y])=>remote(goes('GeoColor',t,6,y,x),forever),'image/png'],
  [/^\/goes\/tiempos$/,async()=>JSON.stringify(await latest()),'application/json'],
  [/^\/viento$/,()=>remote(wind,30*minute),'application/json'],
  [/^\/sitio\/(datos|estimaciones)$/,([p])=>process.env.SITE_URL?remote(process.env.SITE_URL+'/api/'+(p==='datos'?'datos?feed=daily':p),5*minute):Promise.reject(Error('Falta SITE_URL')),'application/json'],
  [/^\/paraguay\.svg$/,()=>readFile('public/paraguay.svg'),'image/svg+xml'],
  [/^\/fonts\/(400Regular|700Bold)\.woff$/,([f])=>readFile(`public/fonts/${f}.woff`),'font/woff'],
  [/^\/ciudades\.json$/,()=>readFile('prototipo/ciudades.json'),'application/json'],
  [/^\/ciudad\/([a-z]+)\.(bin|json|edificios|satelite|satelite\.json)$/,([c,e])=>readFile(`data/prototipo/ciudades/${c}.${e}`),'application/octet-stream'],
  [/^\/estilo\.css$/,()=>readFile('prototipo/estilo.css'),'text/css; charset=utf-8'],
  [/^\/main\.js$/,async()=>(await build({entryPoints:['prototipo/main.ts'],bundle:true,format:'esm',target:'es2022',write:false,sourcemap:'inline'})).outputFiles[0].text,'text/javascript; charset=utf-8'],
  [/^\/$/,()=>readFile('prototipo/index.html'),'text/html; charset=utf-8']
]
createServer(async(req,res)=>{
  const path=new URL(req.url,'http://x').pathname
  for(const [pattern,work,type] of routes){
    const m=path.match(pattern);if(!m)continue
    try{const body=await work(m.slice(1));res.writeHead(200,{'Content-Type':type,'Cache-Control':/^\/(sat|goes\/20)/.test(path)?'max-age=86400':'no-store'});res.end(body)}
    catch(e){console.warn(path,e.message);res.writeHead(502);res.end()}
    return
  }
  res.writeHead(404);res.end()
}).listen(Number(process.env.PORT||3457),'127.0.0.1',()=>console.log('Prototipo en http://127.0.0.1:'+(process.env.PORT||3457)))
