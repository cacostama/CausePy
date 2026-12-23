import {createServer, type IncomingMessage, type ServerResponse} from 'node:http'
import {readFile, readdir} from 'node:fs/promises'
import {extname, join, sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {pipeline} from 'node:stream/promises'
import {current, currentForecast, currentModel, health, openBackup, startMonitor} from './monitor'

const root=fileURLToPath(new URL('./public/',import.meta.url))
const mime:Record<string,string>={
  '.html':'text/html; charset=UTF-8','.js':'text/javascript; charset=UTF-8',
  '.css':'text/css; charset=UTF-8','.woff':'font/woff','.svg':'image/svg+xml','.txt':'text/plain; charset=UTF-8'
}
const assets=new Map<string,{body:Buffer,type:string}>()
for(const path of await readdir(root,{recursive:true})){
  const type=mime[extname(path)]
  if(type)assets.set('/'+path.split(sep).join('/'),{body:await readFile(join(root,path)),type})
}

await startMonitor()

let downloads=0
async function sendBackup(req:IncomingMessage,res:ServerResponse){
  // Pocas a la vez: la base puede crecer y no debe quitarle capacidad al panel.
  const backup=downloads<2?await openBackup():undefined
  if(!backup){
    res.writeHead(503,{'Content-Type':'application/json; charset=UTF-8','Retry-After':'60'})
    return void res.end(JSON.stringify({error:'El respaldo no está disponible ahora'}))
  }
  downloads++
  try{
    res.writeHead(200,{'Content-Type':'application/vnd.sqlite3','Content-Length':backup.size,'Content-Disposition':'attachment; filename="cauce-respaldo.db"'})
    if(req.method==='HEAD'||!backup.size)return void res.end()
    res.setTimeout(60_000,()=>res.destroy())
    // Un lector que se va a mitad de camino no es un error del servidor.
    await pipeline(backup.file.createReadStream({end:backup.size-1,autoClose:false}),res).catch(()=>res.destroy())
  }finally{downloads--;await backup.file.close()}
}

async function handle(req:IncomingMessage,res:ServerResponse){
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Cross-Origin-Opener-Policy','same-origin')
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=(), usb=()')
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; form-action 'none'")
  const json=(code:number,data:unknown)=>{
    res.writeHead(code,{'Content-Type':'application/json; charset=UTF-8'})
    res.end(JSON.stringify(data))
  }
  if(!['GET','HEAD'].includes(req.method||''))return json(405,{error:'Método no permitido'})
  let url:URL
  try{url=new URL(req.url||'/','http://localhost')}catch{return json(400,{error:'URL inválida'})}
  const path=url.pathname
  if(path==='/healthz')return json(200,health())
  if(path==='/api/respaldo')return sendBackup(req,res)
  if(path==='/api/estimaciones')return json(200,await currentForecast())
  if(path==='/api/modelo')return json(200,await currentModel())
  if(path==='/api/datos'){
    const result=await current(url.searchParams.get('feed')||'')
    if(result===null)return json(400,{error:'Fuente desconocida'})
    if(!result)return json(503,{error:'No se pudo verificar la fuente'})
    return json(200,result)
  }
  const asset=assets.get(path==='/'?'/index.html':path)
  if(!asset)return json(404,{error:'Página no encontrada'})
  res.writeHead(200,{'Content-Type':asset.type,'Cache-Control':'public, max-age=0, must-revalidate','Content-Length':asset.body.length})
  res.end(asset.body)
}

const server=createServer((req,res)=>{
  handle(req,res).catch(()=>{
    if(!res.headersSent)res.writeHead(500)
    res.end()
  })
})
// Límites para que conexiones lentas o en exceso no agoten el proceso.
server.headersTimeout=10_000
server.requestTimeout=15_000
server.maxConnections=500
server.listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1',()=>{
  const addr=server.address()
  if(addr && typeof addr!=='string') console.log('Cauce PY en puerto '+addr.port)
})
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{
  server.close(()=>process.exit(0))
  setTimeout(()=>process.exit(0),4000).unref()
})
