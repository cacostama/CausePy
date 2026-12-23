'use client'
import {useEffect,useRef,useState} from 'react'
import {BookOpen,ChartNoAxesCombined,ChevronDown,ChevronRight,CloudRain,CloudSun,CloudLightning,Clock3,Info,List,Map as MapIcon,Phone,RefreshCw,Search,Star,TriangleAlert,Wind,Droplets,Waves,Thermometer,X,TrendingUp,TrendingDown,Minus,CircleAlert,MessageCircle} from 'lucide-react'
import {links,dmh,key,localDay,localTime,type Entry} from '@/lib/dmh'
import {format,deltaLabel,timeLabel,old,shortDay,freq,base,luque} from '@/lib/view'
import {course} from '@/lib/flow'
import {shareText,whatsapp} from '@/lib/share'
import {useData} from './useData'
import Grafico from './Grafico'
import Mapa from './Mapa'
import Estimaciones,{ForecastLink} from './Estimaciones'
import {publications} from '@/lib/forecast'

type Data=ReturnType<typeof useData>
type Modal='help'|'sources'|'notice'|'picker'|null
const titles={help:'Teléfonos de emergencia',sources:'Fuentes y cobertura',notice:'Aviso meteorológico',picker:'Elegí una estación'}
const urls=[
 ['Niveles diarios',links.daily,'Lecturas convencionales de la DMH. Incluye Asunción.'],
 ['Estimaciones del río Paraguay',publications,'Boletín hidrometeorológico conjunto de la DMH. El servidor busca nuevas ediciones cada 30 minutos. Las proyecciones se publican semanalmente para cinco puertos.'],
 ['Niveles automáticos',links.auto,'La DMH actualiza la tabla cada 10 minutos. Solo publica la fecha en esta vista.'],
 ['Estaciones meteorológicas',dmh+'emas/','La DMH renueva el archivo cada 3 minutos. Cada estación transmite a su ritmo.'],
 ['Avisos meteorológicos',links.notice,'Consultamos los avisos de la DMH cada minuto.'],
 ['Estados hidrológicos',links.status,'SIAGUAPY del MADES clasifica seis estaciones del río Paraguay según sus propios umbrales.'],
 ['Mapa de estaciones','https://siaguapy.mades.gov.py/monitoreo-cuencas-y-acuiferos/mapa','Coordenadas de referencia de SIAGUAPY y de la DMH. Cartografía de Natural Earth.']
]
function Stamp({s,now,archive}:{s:Entry;now:number;archive:boolean}){
 return <span className={'stamp'+(archive||old(s,now)?' outdated':'')}><Clock3/>{archive?'Copia guardada · ':old(s,now)&&s.date?'Lectura anterior · ':''}{timeLabel(s)}</span>
}
function Delta({s}:{s:Entry}){
 return <span className={'delta '+(!s.delta?'flat':s.delta<0?'down':'up')}>{!s.delta?<Minus/>:s.delta>0?<TrendingUp/>:<TrendingDown/>}{deltaLabel(s.delta)}</span>
}
function readings(s:Entry){
 return [['Temperatura',format(s.temp),'°C',Thermometer],['Precipitación',format(s.rain),'mm',CloudRain],['Humedad',format(s.humidity,0),'%',Droplets],['Viento'+(s.dir?' '+s.dir:''),format(s.wind),'km/h',Wind]] as const
}
function matching(list:Entry[],term:string){
 return list.filter(s=>key([s.name,s.dept,s.sub,freq(s)].join(' ')).includes(key(term)))
}
function sortStations(list:Entry[],now:number,stars:string[]){
 const preferred=[base,luque,'2000086134','2000086255','2000086211','2000086297']
 const score=(s:Entry)=>stars.includes(s.id)?-2:old(s,now)?100:preferred.includes(s.id)?preferred.indexOf(s.id):10
 return [...list].sort((a,b)=>score(a)-score(b)||a.name.localeCompare(b.name,'es'))
}
function Details({data:d,star,pick}:{data:Data;star:React.ReactNode;pick:()=>void}){
 const {selected:s,now,archive,history:h}=d
 if(!s)return <section className="card empty">{d.busy?'Consultando las estaciones…':<div>No se pudo consultar esta red. <a href={d.weather?dmh+'emas/':links.daily} target="_blank" rel="noreferrer">Ver fuente oficial</a></div>}</section>
 const archived=archive.includes(s.kind)
 const state=d.stateOf(s)
 const daily=s.kind==='daily'
 const weather=s.kind==='weather'
 const points=h.data&&key(h.data.name)===key(s.name)?h.data.points:[]
 const complete=points.length&&points.at(-1)?.day===s.date&&points.at(-1)?.value===s.level
 return <section className="card details" id="detalle">
  <div className="row spread topdetail">
   <button onClick={pick} className="stationpick" aria-label={'Cambiar estación, actual '+s.name}>
    <span className="watericon">{weather?<CloudSun/>:<Waves/>}</span>
    <span><strong>{s.name}<ChevronDown/></strong><span>{weather?s.dept:s.sub+' · '+(daily?'Lectura diaria':'Automática')}</span></span>
   </button>{star}
  </div>
  {weather?<><div className="weathertitle">{s.sub}</div><Stamp s={s} now={now} archive={archived}/>
   <div className="readings">{readings(s).map(([name,v,u,Icon])=><div key={name}><span><Icon/>{name}</span><strong>{v} <small>{v==='—'?'':u}</small></strong></div>)}</div>
   <p className="note">La precipitación corresponde al dato que informó la estación en esa lectura. Los guiones indican que no hay medición disponible.</p>
   <a className="sourcelink" href={dmh+'emas/'} target="_blank" rel="noreferrer">Ver observaciones de la DMH</a></>:<>
   <div className="level"><div><div className="caption">{archived||old(s,now)?'Nivel histórico':'Nivel registrado'}</div><div className="big">{format(s.level,2)} {s.level!=null&&<small>m</small>}</div></div>
    <div className="diff"><Delta s={s}/><span>Variación diaria</span></div>
   </div>
   <Stamp s={s} now={now} archive={archived}/>
   {course[s.sub]&&<div className="course"><Waves/>{course[s.sub]}</div>}
   {daily&&complete?<><Grafico points={points}/>{h.archived&&!archived&&<span className="outdated">Serie guardada</span>}</>:<div className="summary">
   <h3>{s.maintenance?'En mantenimiento':daily?'Evolución del nivel':'Medición automática'}</h3>
   <p>{daily?(!h.failed&&!h.data?'Consultando el historial…':'No hay una serie verificada para esta lectura.'):s.maintenance?'La DMH no informa lecturas en este momento.':'La DMH actualiza la tabla cada 10 minutos. La tabla indica la fecha, sin hora exacta para esta medición.'}</p>
   <a href={daily?dmh+'nivel-rio/vermas_convencional.php?code='+s.id:links.auto} target="_blank" rel="noreferrer">Consultar la estación en la DMH</a></div>}
   <ForecastLink data={d}/>
   <a href={links.status} target="_blank" rel="noreferrer" className={'classification '+(state&&state!=='Normal'?'risk':'')}>
    {state&&state!=='Normal'?<TriangleAlert/>:<Info/>}<span>{state?<><strong>Estado según SIAGUAPY · {state}</strong><span>Clasificación para esta estación</span></>:<><strong>Consultar alertas hidrológicas</strong><span>SIAGUAPY · Ministerio del Ambiente</span></>}</span><ChevronRight/>
   </a>
  </>}
  <a className="whatsapp" href={whatsapp(shareText(s,state,archived,now,location.origin))} target="_blank" rel="noreferrer"><MessageCircle/>Compartir por WhatsApp</a>
 </section>
}
function Report({data:d,open,full=false}:{data:Data;open?:()=>void;full?:boolean}){
 const packet=d.feeds.notice
 const n=packet.data
 const verified=!!(n&&packet.at&&d.now-packet.at<150000)
 const published=n?.active&&n.date&&n.time?Date.parse(n.date+'T'+n.time+':00-03:00'):0
 const recent=verified&&n?.active&&published<=Date.now()+300000&&Date.now()-published<6*3600000
 const link=<a className="sourcelink" href={links.notice} target="_blank" rel="noreferrer">Ver aviso en la DMH</a>
 if(!recent)return <div className={'report quiet'+(full?' full':'')}><Info/><span>{!verified?(!packet.failed&&d.busy?'Consultando los avisos de la DMH…':'Avisos meteorológicos sin verificar. Consultá la DMH.'):!n?.active?'La DMH no informa un aviso meteorológico vigente.':'Verificá la vigencia del último aviso en la DMH.'}</span>{link}</div>
 if(full)return <div className="bulletin"><span className="muted">DMH · {shortDay(n.date!,true)} a las {n.time} · Hora de Paraguay</span><h3>{n.title}</h3><p>{n.description}</p><h4>Zona de cobertura</h4><p>{n.area}</p><h4>Departamentos afectados</h4><p>{n.zones}</p>{link}</div>
 return <button className="report" onClick={open}><CloudLightning/><span><strong>Aviso meteorológico <em>DMH · {shortDay(n.date!)} · {n.time}</em></strong><span>{n.title} {n.area}</span></span><b>Ver detalle <ChevronRight/></b></button>
}
function Field({q,set}:{q:string;set:(x:string)=>void}){
 return <label className="field"><Search/><input type="search" aria-label="Buscar estación" value={q} onChange={e=>set(e.target.value)} placeholder="Buscar ciudad, río o estación"/></label>
}
export default function Page(){
 const d=useData(),s=d.selected
 const [modal,show]=useState<Modal>(null),[query,search]=useState(''),[filter,change]=useState('all'),[term,look]=useState(''),[limit,more]=useState(8)
 const [stars,save]=useState<string[]>([]),[section,setSection]=useState('mapa')
 const dialog=useRef<HTMLDialogElement>(null)
 useEffect(()=>{
  try{const ids=JSON.parse(localStorage.getItem('cauce-fav')||'[]');if(Array.isArray(ids))save(ids)}catch{}
  const onScroll=()=>setSection(['estaciones','estimaciones'].find(id=>(document.getElementById(id)?.getBoundingClientRect().top??500)<145)??'mapa')
  onScroll()
  window.addEventListener('scroll',onScroll);return ()=>window.removeEventListener('scroll',onScroll)
 },[])
 useEffect(()=>{if(modal){dialog.current?.showModal();look('')}else dialog.current?.close()},[modal])
 const toggle=(id:string)=>{
  const a=stars.includes(id)?stars.filter(e=>e!==id):[...stars,id]
  save(a);try{localStorage.setItem('cauce-fav',JSON.stringify(a))}catch{}
 }
 const star=(e:Entry)=>{
  const saved=stars.includes(e.id)
  const label=(saved?'Quitar de favoritas':'Guardar como favorita')+' · '+e.name
  return <button aria-label={label} title={label} aria-pressed={saved} className="star" onClick={()=>toggle(e.id)}><Star fill={saved?'currentColor':'none'}/></button>
 }
 const all=sortStations([...(d.feeds.daily.data||[]),...(d.feeds.auto.data||[]),...(d.feeds.weather.data||[])],d.now,stars)
 const rows=matching(all.filter(e=>filter==='all'||(filter==='fav'?stars.includes(e.id):filter==='river'?e.kind!=='weather':e.kind==='weather')),query)
 const candidates=matching(all,term)
 function select(e:Entry,fromMap=false){
  const isSmall=window.innerWidth<=850
  d.choose(e); show(null)
  if(!fromMap||isSmall)setTimeout(()=>document.getElementById(isSmall?'detalle':'mapa')?.scrollIntoView({behavior:'smooth'}),40)
 }
 const reference=(q:string)=>/mariano roque|^mra$/.test(key(q))?<div className="mra">No encontramos una estación de Mariano Roque Alonso en estas redes. Como referencia regional podés consultar <button onClick={()=>{const a=all.find(e=>e.id===base);if(a)select(a)}}>el río en Asunción</button> y <button onClick={()=>{const a=all.find(e=>e.id===luque);if(a)select(a)}}>el tiempo en Luque</button>. Estas lecturas no indican qué calles están inundadas.</div>:null
 return <>
 <header><div className="wrap bar">
  <a className="brand" href="#mapa" aria-label="Cauce PY, inicio"><img src="/favicon.svg" width="38" height="38" alt=""/>Cauce<span>PY</span></a>
  <nav><a href="#mapa" className={section==='mapa'?'active':''}><MapIcon/>Mapa</a><a href="#estimaciones" className={section==='estimaciones'?'active':''}><ChartNoAxesCombined/>Estimaciones</a><a href="#estaciones" className={section==='estaciones'?'active':''}><List/>Estaciones</a>
  <button onClick={()=>show('sources')}><BookOpen/>Fuentes</button></nav>
  <button className="help" onClick={()=>show('help')}><Phone/>Emergencias</button>
 </div></header>
 <main className="wrap" id="mapa">
  <div className="heading"><h1>Ríos y clima de Paraguay</h1>
  <div className="fresh"><span><Clock3/>{d.lastCheck?'Última consulta '+(localDay(d.lastCheck)!==localDay(d.now)?shortDay(localDay(d.lastCheck))+' · ':'')+localTime(d.lastCheck):d.busy?'Consultando fuentes…':'Sin conexión verificada'}</span>
  <button className="refresh" disabled={d.busy} onClick={d.refresh}><RefreshCw className={d.busy?'spin':''}/>Actualizar</button></div></div>
  <Report data={d} open={()=>show('notice')}/>
  {d.archive.length>0&&<div className="warn" role="status"><CircleAlert/>Sin actualización de {d.archive.map(k=>({daily:'niveles diarios',auto:'niveles automáticos',weather:'clima'})[k]).join(', ')}. Revisá las fechas de las copias guardadas.</div>}
  <div className="dashboard">
  <Mapa list={d.entries} selected={s} now={d.now} archive={d.archive} stateOf={d.stateOf} statusReady={d.statusReady} weather={d.weather} onMode={d.mode} onChange={e=>select(e,true)}/>
  <Details data={d} pick={()=>show('picker')} star={s&&star(s)}/>
  </div>
  <Estimaciones data={d}/>
  <section id="estaciones" className="card list">
   <div className="listtop"><h2>Estaciones <span>{rows.length}</span></h2>
    <div className="tabs">{[['all','Todas'],['river','Ríos'],['weather','Clima'],['fav','Favoritas']].map(([id,title])=><button key={id} aria-pressed={filter===id} onClick={()=>{change(id);more(8)}}>{id==='fav'&&<Star/>}{title}</button>)}</div>
    <Field q={query} set={q=>{more(8);search(q)}}/>
   </div>
   {reference(query)}
   <div className="tablehead trow"><span>Estación</span><span>Red</span><span>Nivel o temperatura</span><span>Variación o lluvia</span><span>Última lectura</span><span/></div>
   {rows.slice(0,limit).map(e=><div className="tableline" key={e.id}>
    <button className="trow" onClick={()=>select(e)}>
     <span className="tplace"><strong>{e.name}</strong><span>{e.sub}</span></span>
     <span className="network">{freq(e)}</span>
     <strong className="val">{e.kind==='weather'?format(e.temp)+' °C':format(e.level,2)+' m'}</strong>
     <span className="var">{e.kind==='weather'?<><CloudRain/>{format(e.rain)} mm</>:<Delta s={e}/>}</span>
     <Stamp s={e} now={d.now} archive={d.archive.includes(e.kind)}/>
    </button>{star(e)}
   </div>)}
   {!rows.length&&!reference(query)&&<div className="norows">{d.busy?'Buscando estaciones…':filter==='fav'&&!stars.length?'Tocá la estrella de una estación para guardarla en este dispositivo.':'No hay estaciones para esta búsqueda.'}</div>}
   {limit<rows.length&&<button className="more" onClick={()=>more(limit+15)}>Mostrar más estaciones <ChevronDown/></button>}
  </section>
  <footer><span>Proyecto independiente. Confirmá los avisos con las autoridades. Horarios de Paraguay.</span><button onClick={()=>show('sources')}>Fuentes y cobertura</button></footer>
 </main>
 <dialog ref={dialog} onClose={()=>show(null)} onClick={e=>{if(e.target===dialog.current)show(null)}} aria-labelledby="title">
 {modal&&<div className="dialogbody">
   <div className="row spread"><h2 id="title">{titles[modal]}</h2><button className="x" aria-label="Cerrar" onClick={()=>show(null)}><X/></button></div>
   {modal==='notice'&&<Report data={d} full/>}
   {modal==='help'&&<div className="calls"><p>Si estás en peligro, llamá al servicio que corresponda. Indicá tu ubicación y qué ocurrió.</p>
   {[['911','Policía Nacional'],['132','Bomberos Voluntarios'],['141','Emergencias médicas · SEME']].map(([num,name])=><a key={num} href={'tel:'+num}><Phone/><strong>{num}</strong><span>{name}</span></a>)}
   <p>Este sitio no recibe pedidos de rescate.</p><a target="_blank" rel="noreferrer" className="sourcelink" href="https://www.paraguay.gov.py/estado/poder-ejecutivo/interior">Ver teléfonos en el Portal Paraguay</a></div>}
   {modal==='sources'&&<div className="sources"><p>El servidor consulta las fuentes incluso sin visitantes. La hora de consulta y la de medición pueden ser distintas.</p>
   <p>El mapa ubica estaciones de forma aproximada. La lista también incluye las que no tienen coordenadas. El color de cada punto es la clasificación oficial de SIAGUAPY, que solo cubre seis puertos: un punto azul no significa que no haya peligro. Un nivel en metros corresponde a la escala de esa estación y no determina el riesgo de una calle o vivienda.</p>
   {urls.map(([name,url,desc])=><a key={url} href={url} target="_blank" rel="noreferrer"><strong>{name}</strong><span>{desc}</span></a>)}
   <p>Marcamos como anteriores las lecturas de clima de más de 30 minutos y los niveles con fecha anterior a hoy. Las favoritas se guardan en este navegador.</p></div>}
   {modal==='picker'&&<div className="picker"><Field q={term} set={look}/>{reference(term)}
    {candidates.map(e=><button key={e.id} onClick={()=>select(e)}>{e.kind==='weather'?<CloudSun/>:<Waves/>}<span><strong>{e.name} · {freq(e)}</strong><span>{e.sub}</span></span><ChevronRight/></button>)}
    {!candidates.length&&!reference(term)&&<p>No hay coincidencias.</p>}</div>}
 </div>}
 </dialog>
 </>
}
