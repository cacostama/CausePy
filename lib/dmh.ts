export const dmh='https://www.meteorologia.gov.py/';
export const links={
  daily:dmh+'nivel-rio/indexconvencional.php',
  auto:dmh+'nivel-rio/indexautomatica.php',
  weather:dmh+'emas/data.json', notice:dmh+'avisos/',
  status:'https://siaguapy.mades.gov.py/alertas-hidrologicas',
};
export type Entry={
 id:string; name:string; sub:string; kind:'daily'|'auto'|'weather'; date:string;
 lat?:number;lon?:number; level?:number|null; delta?:number|null; maintenance?:boolean;
 observed?:number; temp?:number|null; rain?:number|null; humidity?:number|null; wind?:number|null;
 dept?:string; dir?:string
}
export type Notice={active:boolean; title?:string; area?:string; zones?:string; date?:string; time?:string; description?:string}
export type Point={day:string;value:number|null}
export type Status={name:string;day:string;level:number;state:string}
export function key(s:string){return s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()}
export function localDay(ms:number){return new Date(ms-10800000).toISOString().slice(0,10)}
export function localTime(ms:number){return new Date(ms-10800000).toISOString().slice(11,16)}
function date(s:string){
 const m=s.trim().match(/^(\d\d)[/-](\d\d)[/-](\d{4}|\d\d)$/)
 if(!m)return ''
 const iso=(m[3].length===2?'20':'')+m[3]+'-'+m[2]+'-'+m[1]
 return Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().startsWith(iso)?iso:''
}
function clean(s:string){
 const entities:Record<string,string>={aacute:'á',eacute:'é',iacute:'í',oacute:'ó',uacute:'ú',ntilde:'ñ',nbsp:' ',amp:'&',quot:'"',ordm:'º'}
 return s.replace(/<[^>]*>/g,' ').replace(/&([a-z]+);/gi,(_,t)=>entities[t]||' ').replace(/&#(\d{1,5});/g,(_,n)=>String.fromCharCode(+n)).replace(/\s+/g,' ').trim()
}
function cells(tr:string){return [...tr.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>clean(m[1]))}
const number=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:null
function measure(s:string,unit:string){
 const m=s?.match(/^([+-]?\d+(?:[.,]\d+)?)\s*([a-z]+)$/i)
 return m&&m[2].toLowerCase()===unit?number(Number(m[1].replace(',','.'))):null
}
// Estaciones con coordenadas publicadas por SIAGUAPY. El mapa es de referencia regional.
const positions:Record<string,[number,number]>={
 '2000086254':[-26.1667,-58.15],'2000086218':[-25.275,-57.64],'2000086261':[-27.31,-56.94],
 '2000086033':[-20.227,-58.3],'2000086248':[-25.519,-54.612],'2000086134':[-23.44,-57.43],
 '2000086297':[-27.305,-55.886],'2000086010':[-21.0375,-57.87083],'2000086252':[-27.07,-58.50222],
 '2000086009':[-21.6246151,-57.9727],'2000086219':[-25.35611,-57.64],'2000086257':[-27.2879,-58.56786],
 '2000086263':[-27.389603,-57.28897],'2000086258':[-27.25,-58.55],'2000086255':[-26.881,-58.318],
 '2000086067':[-22.4778,-62.51849],'2000086184':[-24.1,-57.17],'2000082001':[-19.005,-57.60194],
 '2000086183':[-24.427809,-57.165856],'2000086210':[-24.032,-54.353],'2000086295':[-27.305,-56.35],
 '2000086088':[-22.1346626,-58.046136],'2000086211':[-25.506747,-57.575242]
}
const autoList:[string,string,string,number?,number?][]=[
 ['jeju','Liberación','Río Jejuí'], ['aguaray','Santa Rosa del Aguaray','Río Aguaray',-23.869574,-56.508903],
 ['azotey','Azotey','Río Ypané',-23.42418,-56.493036],['naranjahai','Naranjahai','Cuenca del río Paraguay',-24.974343,-57.213917],
 ['alberdi','Alberdi','Río Paraguay',-26.1667,-58.15],['pilar','Pilar','Río Paraguay',-26.869056,-58.322828],
 ['yuty','Yuty','Río Tebicuary',-26.715513,-56.281186],['villa florida','Villa Florida','Río Tebicuary',-26.403361,-57.129472],
 ['san bernardino','San Bernardino','Lago Ypacaraí'],['aregua','Areguá','Arroyo Yukyrymi'],['yhahuy','Arroyos y Esteros','Río Yhaguy',-25.046557,-57.053708]
]
const groups:Record<string,string>={'rio paraguay':'Río Paraguay','rio parana':'Río Paraná','rio pilcomayo':'Río Pilcomayo','rio negro':'Río Negro','rio tebicuary':'Río Tebicuary'}
export function rivers(html:string,kind:'auto'|'daily'){
 const out:Entry[]=[]
 for(const group of html.replace(/<!--[\s\S]*?-->/g,'').split(/<h3\b[^>]*>/i).slice(1)){
  const label=clean(group.split(/<\/h3>/i)[0])
  for(const row of group.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
   const c=cells(row[1])
   if(c.length<4)continue
   const day=date(c[1]),level=measure(c[2],'m'),delta=measure(c[3],'cm'),maintenance=/mantenimiento/i.test(c[1])
   if(!day&&!maintenance&&!/s\/d/i.test(c[1]))continue
   const common={kind,date:day,level,delta,maintenance}
   if(kind==='daily'){
    const id=row[1].match(/vermas_convencional\.php\?code=(\d{10})\b/i)?.[1]
    if(id)out.push({...common,id,name:c[0],sub:groups[key(label)]||label,lat:positions[id]?.[0],lon:positions[id]?.[1]})
   }else{
    const a=autoList.find(([k])=>key(c[0]).includes(k))
    out.push({...common,id:'auto-'+(a?.[0]||key(c[0])),name:a?.[1]||c[0],sub:a?.[2]||groups[key(label)]||label,lat:a?.[3],lon:a?.[4]})
   }
  }
 }
 if(!out.length)throw Error('Tabla de niveles no reconocida')
 return out
}
export function stations(raw:string){
 const feed=JSON.parse(raw)
 const out:Entry[]=[]
 for(const id of Object.keys(feed.estaciones)){
  const {metadatos:m,ultima_observacion:o}=feed.estaciones[id]
  if(!m?.ciudad||!m.nombre)continue
  const t=Date.parse(String(o?.fecha?.utc).replace(/([+-]\d\d)(\d\d)$/,'$1:$2'))
  const val=(id:string,unit:string)=>o?.[id]?.unidad_medida===unit?number(o[id].valor):null
  const wind=val('velocidad_viento','m/s')
  out.push({id:'met-'+id,kind:'weather',name:m.ciudad.trim(),sub:m.nombre.trim(),dept:m.departamento,lat:number(m.latitud)??undefined,lon:number(m.longitud)??undefined,
   date:Number.isFinite(t)?localDay(t):'',observed:Number.isFinite(t)?t:undefined,temp:val('temperatura_aire','°C'),humidity:val('humedad_relativa','%'),
   rain:val('precipitacion','mm'),wind:wind==null?null:wind*3.6,dir:o?.direccion_viento?.texto||''})
 }
 if(!out.some(x=>x.observed))throw Error('Sin observaciones')
 return out
}
export function notice(raw:string):Notice{
 const html=raw.replace(/<!--[\s\S]*?-->/g,'').match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1]||''
 const title=clean(html.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i)?.[1]||'')
 if(/no hay aviso meteorol[oó]gico vigente/i.test(clean(html))&&!/fen[oó]meno esperado/i.test(title))return {active:false}
 const ps=[...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map(x=>clean(x[1]))
 const get=(prefix:string)=>ps.find(p=>key(p).startsWith(prefix+':'))?.split(':').slice(1).join(':').trim()||''
 const day=date(get('fecha')),time=get('hora de emision').match(/^([01]\d|2[0-3]):[0-5]\d/)?.[0]
 const zones=get('departamentos afectados'),area=get('zona de cobertura')
 if(!day||!time||!title||(!zones&&!area))throw Error('No se pudo verificar el aviso')
 return {active:true,title:title.replace(/^Fen[oó]meno esperado:\s*/i,''),date:day,time,area,zones,description:ps.find(p=>p.length>35&&!/^(fecha|hora |zona de |departamentos )/i.test(p))}
}
export function status(html:string){
 const out:Status[]=[]
 for(const row of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
  const c=cells(row[1])
  if(c.length!==4||!['normal','alerta','critico','desastre'].includes(key(c[3])))continue
  const level=measure(c[2],'mts'),day=date(c[1])
  if(level!=null&&day)out.push({name:c[0],level,day,state:c[3]})
 }
 if(!out.length)throw Error('Sin clasificación')
 return out
}
export function history(html:string){
 const s=html.match(/var\s+php_vars\s*=\s*(\{[^;]+\})\s*;/)?.[1]
 if(!s)throw Error('Serie no disponible')
 const {nombre,categories,data}=JSON.parse(s)
 if(!nombre||!Array.isArray(categories)||categories.length!==data?.length)throw Error('Serie incompleta')
 const points:Point[]=categories.map((day,i)=>({day,value:number(data[i])})).filter(p=>/^20\d\d-\d\d-\d\d$/.test(p.day))
 if(!points.some(p=>p.value!==null))throw Error('Sin valores')
 return {name:nombre,points}
}
