'use client'
import {useEffect, useState} from 'react'
import {CalendarDays,FileText,Info,TriangleAlert} from 'lucide-react'
import {key,localDay,type Point} from '@/lib/dmh'
import {shortDay,base} from '@/lib/view'
import {addDays,change,forecastPhase,gaugeReading,metres,publications,type Bulletin,type Projection} from '@/lib/forecast'
import type {useData} from './useData'
import Modelo from './Modelo'
type Data=ReturnType<typeof useData>
type Reading=ReturnType<typeof gaugeReading>
const dayMs=86400000

function Trend({b,p,reading,history,today}:{b:Bulletin;p:Projection;reading:Reading;history:Point[];today:string}){
 const future=b.days.flatMap((day,i)=>day>=today&&day>reading.date?[{day,cm:p.levels[i]}]:[])
 const start=addDays(b.issued,-5)
 const observations=new Map<string,number>()
 for(const h of history){
   if(h.day>=start&&h.day<=reading.date&&h.value!=null)observations.set(h.day,Math.round(h.value*100))
 }
 observations.set(b.issued,p.observed)
 observations.set(reading.date,reading.cm)
 const measured=Array.from(observations,([day,cm])=>({day,cm})).sort((a,z)=>a.day.localeCompare(z.day))
 if(!future.length)return <p className="fc-empty">El último día proyectado ya tiene una medición. Podés comparar ambos valores en la tabla.</p>
 const min=Math.min(...measured.map(x=>x.cm),...future.map(x=>x.cm-b.margin))
 const max=Math.max(...measured.map(x=>x.cm),...future.map(x=>x.cm+b.margin))
 const range=Math.max(max-min,30)
 const origin=Date.parse(measured[0].day)
 const x=(day:string)=>(Date.parse(day)-origin)*100/(Date.parse(b.days[1])-origin)
 const y=(cm:number)=>93-(cm-min)*79/range
 const path=measured.map(({day,cm},i)=>(i===0||Date.parse(day)-Date.parse(measured[i-1].day)!==dayMs?'M':'L')+x(day)+' '+y(cm)).join(' ')
 // The dashed segment joins only published milestones. No daily estimates are generated.
 const dashes=[{day:reading.date,cm:reading.cm},...future].map(({day,cm},i)=>(i?'L':'M')+x(day)+' '+y(cm)).join(' ')
 const dots=[{day:reading.date,cm:reading.cm},...future]
 const compact=x(future[0].day)-x(reading.date)<24
 return <div className={'fc-graph'+(compact?' fc-compact':'')} aria-label={'Medición y proyecciones de '+p.name} role="img">
   <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    {[0,33,66,100].map(v=><path key={v} d={'M0 '+v+'H100'} stroke="#dde6ec" strokeDasharray="4 4" vectorEffect="non-scaling-stroke"/>)}
    <path d={path} fill="none" stroke="#1478d4" strokeWidth="2.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
    <path d={dashes} fill="none" stroke="#7051bc" strokeWidth="2.4" strokeDasharray="6 5" vectorEffect="non-scaling-stroke"/>
   </svg>
   {measured.slice(0,-1).map(m=><i className="fc-tiny" key={m.day} style={{left:x(m.day)+'%',top:y(m.cm)+'%'}}/>)}
   {dots.map(({day,cm},i)=>{
     const lo=i?y(cm-b.margin):y(cm),hi=i?y(cm+b.margin):y(cm)
     return <div key={day} className={i?'fc-event fc-est':'fc-event fc-anchor'} style={{left:x(day)+'%'}}>
       {i>0&&<i className="fc-error" style={{top:hi+'%',height:(lo-hi)+'%'}}/>}
       <i className="fc-dot" style={{top:y(cm)+'%'}}/>
       <strong style={{top:hi+'%'}}>{metres(cm)}</strong>
       <span>{shortDay(day)}</span>
     </div>
   })}
 </div>
}
export function ForecastLink({data:d}:{data:Data}){
 const b=d.forecast.bulletin
 const match=b.ports.find(p=>p.id===d.selected?.id)
 if(!match||!d.now)return null
 const today=localDay(d.now)
 const phase=forecastPhase(b,today,d.forecast.state)
 const index=b.days.findIndex(day=>day>today)
 return <a href="#estimaciones" className="fc-jump">
  <CalendarDays/> Ver estimaciones
  {phase==='open'&&index!==-1&&<span>{shortDay(b.days[index])} · {metres(match.levels[index])}</span>}
 </a>
}
export default function Estimaciones({data:d}:{data:Data}){
 const {bulletin:b,state,pending}=d.forecast
 const [port,setPort]=useState(base)
 const selected=b.ports.find(p=>p.id===d.selected?.id)
 useEffect(()=>{if(selected)setPort(selected.id)},[selected?.id])
 const today=d.now?localDay(d.now):''
 const phase=forecastPhase(b,today,state)
 const active=b.ports.find(p=>p.id===port)??b.ports[0]
 const daily=d.feeds.daily.data??[]
 const read=(p:Projection)=>gaugeReading(p,b,daily,today,d.archive.includes('daily'))
 const reading=read(active)
 const hist=d.history.data
 const history=selected?.id===active.id&&hist&&key(hist.name)===key(active.name)
  &&hist.points.at(-1)?.day===reading.date&&hist.points.at(-1)?.value===reading.cm/100?hist.points:[]
 function select(p:Projection){
    setPort(p.id)
    d.selectPort(p.id)
 }
 const stale=phase==='expired'||phase==='replaced'
 return <section className="card fc" id="estimaciones" aria-labelledby="fc-title">
  <div className="fc-title">
    <div><h2 id="fc-title">Estimaciones del río Paraguay</h2>
     <p>Boletín del {shortDay(b.issued,true)} · {phase==='open'?'Próxima actualización':'Actualización prevista'} el {shortDay(b.next,true)}</p>
    </div>
    <a href={phase==='replaced'&&pending?pending:b.url+'#page=3'} target="_blank" rel="noreferrer"><FileText/>{phase==='replaced'?'Abrir nuevo informe':'Boletín oficial'}</a>
  </div>
  {!today?<div className="fc-empty">Consultando el pronóstico…</div>:stale?
   <div className="fc-warning" role="status"><TriangleAlert/><span>{phase==='replaced'?'Hay un boletín nuevo que no pudimos verificar. Revisá la tabla del informe oficial.':'Este boletín está fuera de vigencia. No hay estimaciones actualizadas disponibles.'} <a href={publications} target="_blank" rel="noreferrer">Consultar publicaciones de la DMH</a></span></div>
  :<>
   {(phase==='due'||state!=='verified')&&<div className={'fc-warning'+(state==='loading'&&phase==='open'?' wait':'')} role="status"><Info/><span>
   {phase==='due'?'Está pendiente la actualización semanal. Estas cifras pertenecen al informe anterior.':state==='loading'?'Comprobando si hay un informe más reciente…':'Se muestra una copia del boletín. No se pudo comprobar si hay una edición más reciente.'} <a href={publications} target="_blank" rel="noreferrer">Ver publicaciones</a></span></div>}
   <div className="fc-grid">
    <div className="fc-data">
     <table aria-label="Mediciones y estimaciones en metros por puerto">
      <thead><tr><th scope="col">Puerto</th><th scope="col">Medición</th>
       {b.days.map((day,i)=><th key={day} scope="col"><b>{shortDay(day)}</b><span>{day<today?'Fecha pasada':'A '+(i+1)*7+' días'}</span></th>)}
      </tr></thead>
      <tbody>{b.ports.map(p=>{
        const obs=read(p)
        return <tr key={p.id} className={p.id===active.id?'fc-focus':''} onClick={()=>select(p)}>
          <th scope="row"><button aria-pressed={p.id===active.id} onClick={e=>{e.stopPropagation();select(p)}}>{p.name}</button></th>
          <td><b>{metres(obs.cm)}</b><span>{obs.source==='Copia'?'Copia · ':obs.source==='Boletín'?'Base · ':''}{shortDay(obs.date)}</span></td>
          {p.levels.map((cm,i)=><td key={b.days[i]} className={b.days[i]<today?'fc-past':'fc-pred'}><b>{metres(cm)}</b>
            <span>{b.days[i]<today?'Anterior':b.days[i]===obs.date?'Misma fecha':change(cm-obs.cm)}</span></td>)}
        </tr>
      })}</tbody>
     </table>
     <p className="fc-note">Elegí un puerto para ver el gráfico. Los plazos parten de la emisión del boletín y el cambio se calcula desde la medición de cada fila.</p>
    </div>
    <div className="fc-detail" aria-live="polite">
      <div className="fc-subtitle"><h3>{active.name}</h3><div className="fc-key"><span>Medido</span><span>Estimado</span></div></div>
      <Trend b={b} p={active} reading={reading} history={history} today={today}/>
      <div className="fc-bands">{b.days.map((day,i)=>day>=today?<div key={day}><span>{shortDay(day,true)}</span><strong>{metres(active.levels[i]-b.margin)} a {metres(active.levels[i]+b.margin)}</strong></div>:null)}</div>
    </div>
   </div>
   <div className="fc-foot"><Info/><span><strong>Margen informado de ±{b.margin} cm.</strong> El nivel real puede quedar fuera de ese rango. La línea punteada une las fechas del informe y no predice los días intermedios ni qué barrios se inundarán.</span></div>
  </>}
  {today&&<Modelo feed={d.model} id={active.id} name={active.name} history={hist&&selected?.id===active.id&&key(hist.name)===key(active.name)?hist.points:[]}/>}
 </section>
}
