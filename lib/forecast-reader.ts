import {Buffer} from 'node:buffer'
import {inflateSync} from 'node:zlib'
import {addDays,gauges,publications,type Bulletin} from './forecast'
import {key} from './dmh'

const months='enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ')
function iso(year:string,m:number,day:string){
  const s=[year,String(m).padStart(2,'0'),day.padStart(2,'0')].join('-')
  if(!Number.isFinite(Date.parse(s))||addDays(s,0)!==s)throw Error('Fecha inválida')
  return s
}
export function latestPublication(html:string){
  const items:{issued:string,url:string}[]=[]
  for(const a of html.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>([^<]*)<\/a>/gi)){
    const m=key(a[2]).replace(/\s+/g,' ').match(/^pronostico hidrologico,?\s+(\d{1,2}) de ([a-z]+) de (20\d\d)$/)
    if(!m)continue
    const u=new URL(a[1],publications)
    if(u.origin!==new URL(publications).origin||u.username||u.password||u.search||u.hash||
       !/^\/wp-content\/uploads\/20\d\d\/\d\d\/[a-z0-9_.-]+\.pdf$/i.test(u.pathname))continue
    items.push({issued:iso(m[3],months.indexOf(m[2])+1,m[1]),url:u.href})
  }
  const first=items.sort((a,b)=>b.issued.localeCompare(a.issued))[0]
  if(!first)throw Error('Falta el enlace semanal de la DMH')
  return first
}

// Accept only the DMH's text-based weekly template. Skip images and embedded
// fonts. A change in text encoding, dates, row order or precision fails closed.
function reportText(file:Uint8Array){
  const buf=Buffer.from(file.buffer,file.byteOffset,file.byteLength)
  if(buf.length>8_000_000||buf.toString('ascii',0,5)!=='%PDF-')throw Error('Archivo inválido')
  const raw=buf.toString('latin1')
  const objects=/<{2}\s*\/Filter\s*\/FlateDecode\s*\/Length\s+(\d{1,7})\s*>>\s*stream\r?\n/g
  const pages:string[]=[]
  let match, count=0
  while((match=objects.exec(raw)) && ++count<=24){
    const start=objects.lastIndex, size=Number(match[1])
    if(!size||size>220000||start+size>buf.length)continue
    objects.lastIndex=start+size
    const page=inflateSync(buf.subarray(start,start+size),{maxOutputLength:600000}).toString('latin1')
    if(!page.includes('BT')||!page.includes('TJ'))continue
    const parts=[...page.matchAll(/\(([^()]{0,500})\)/g)].map(m=>m[1])
    const plain=key(parts.join('').replace(/es-(ES|419|MX)/g,' ')).replace(/\s+/g,' ')
    pages.push(plain)
    if(plain.includes('rango de incertidumbre'))break
  }
  return pages.join(' ')
}

function printedDate(day:string) {
  const m=months[Number(day.slice(5,7))-1].slice(0,3)
  return String(Number(day.slice(8)))+' '+m
}
export function parseReport(file:Uint8Array, publication:{issued:string,url:string}):Bulletin {
  const text=reportText(file)
  const cover=text.match(/fecha de elaboracion:\s*(\d\d)-(\d\d)-(20\d\d)\s+proxima actualizacion:\s*(\d\d)-(\d\d)-(20\d\d)/)
  if(!cover||!text.includes('del rio paraguay'))throw Error('Portada desconocida')
  const issued=iso(cover[3],+cover[2],cover[1]),next=iso(cover[6],+cover[5],cover[4])
  const days:[string,string]=[addDays(issued,7),addDays(issued,14)]
  if(issued!==publication.issued || next!==days[0])throw Error('La emisión no coincide con el índice')
  const table=text.match(/estacion\s*\/\s*fecha\s+(.{1,600}?)\s+rango de incertidumbre:\s*(?:\+\/-|±)\s*(\d{1,3})\s*cm/)
  if(!table||Number(table[2])<1||Number(table[2])>200)throw Error('Falta el margen de error')
  const header=[issued,...days].map(printedDate).join(' ')
  let body=table[1].replace(/\b0(\d) (?=[a-z]{3}\b)/g,'$1 ')
  if(!body.startsWith(header+' '))throw Error('Fechas de pronóstico inesperadas')
  body=body.slice(header.length).trim()
  const ports=gauges.map(([id,name])=>{
    const city=key(name)
    if(!body.startsWith(city+' '))throw Error('Puerto desconocido')
    const m=body.slice(city.length).match(/^\s+(-?\d{1,2},\d\d)\s+[+\-]?\d{1,3}\s+(-?\d{1,2},\d\d)\s+(-?\d{1,2},\d\d)(?= |$)/)
    if(!m)throw Error('Fila incompleta')
    const [observed,a,b]=m.slice(1).map(v=>Number(v.replace(',','')))
    if([observed,a,b].some(n=>!Number.isInteger(n)||n< -500||n>3000))throw Error('Nivel fuera de escala')
    body=body.slice(city.length+m[0].length).trim()
    return {id,name,observed,levels:[a,b] as [number,number]}
  })
  if(body.length)throw Error('La tabla contiene datos adicionales')
  return {issued,next,days,ports,margin:Number(table[2]),url:publication.url}
}
