'use client'
import {FlaskConical,TriangleAlert} from 'lucide-react'
import type {Point} from '@/lib/dmh'
import {shortDay} from '@/lib/view'
import {metres} from '@/lib/forecast'
import type {ModelFeed} from '@/lib/model'

const percent=(v:number)=>(Math.floor(v*1000)/10).toFixed(1).replace('.',',')+'%'
const plural=(n:number)=>n===1?'1 día':n+' días'
const centimetres=(v:number)=>v.toFixed(1).replace('.',',')+' cm'
const list=(days:number[])=>days.map(String).join(', ').replace(/, (\d+)$/,' y $1')+(days.length===1&&days[0]===1?' día':' días')
type Port=ModelFeed['ports'][number]

function Band({port,history}:{port:Port;history:Point[]}){
 const from=Date.parse(port.base)-7*86400000
 const measured=history.filter(p=>p.value!=null&&Date.parse(p.day)>=from&&p.day<port.base).map(p=>({day:p.day,cm:Math.round(p.value!*100)}))
 measured.push({day:port.base,cm:port.cm})
 const last=port.estimates.at(-1)!
 const all=[...measured.map(p=>p.cm),...port.estimates.flatMap(e=>[e.low,e.high])]
 const min=Math.min(...all),range=Math.max(Math.max(...all)-min,30)
 const start=Date.parse(measured[0].day),span=Date.parse(last.day)-start
 const x=(day:string)=>(Date.parse(day)-start)*100/span
 const y=(cm:number)=>95-(cm-min)*88/range
 const line=(points:{day:string;cm:number}[])=>points.map((p,i)=>(i?'L':'M')+x(p.day)+' '+y(p.cm)).join(' ')
 const now={day:port.base,cm:port.cm}
 const area=line([now,...port.estimates.map(e=>({day:e.day,cm:e.high})),...[...port.estimates].reverse().map(e=>({day:e.day,cm:e.low}))])+'Z'
 return <div className="md-graph" role="img" aria-label={'Nivel medido y rango previsto para '+port.name}>
  <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
   <path d={area} fill="#0c77731f"/>
   <path d={line(measured)} fill="none" stroke="#1478d4" strokeWidth="2.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
   <path d={line([now,...port.estimates])} fill="none" stroke="#0c7773" strokeWidth="2.4" strokeDasharray="6 5" vectorEffect="non-scaling-stroke"/>
  </svg>
  {port.estimates.map(e=><i key={e.days} style={{left:x(e.day)+'%',top:y(e.cm)+'%'}}/>)}
  <i className="md-now" style={{left:x(port.base)+'%',top:y(port.cm)+'%'}}/>
  <span style={{left:x(port.base)+'%'}}>{shortDay(port.base)}</span>
  {(port.estimates.length>1||last.days>3)&&<span style={{left:'100%'}}>{shortDay(last.day)}</span>}
 </div>
}
export default function Modelo({feed,id,name,history}:{feed?:ModelFeed;id:string;name:string;history:Point[]}){
 const port=feed?.ports.find(p=>p.id===id)
 return <div className="md" aria-labelledby="md-title">
  <div className="md-head"><h3 id="md-title"><FlaskConical/>Predicción propia · {name}</h3><b>Experimental</b></div>
  {!feed||!port?<p className="md-text">La predicción propia no está disponible en este momento. El boletín oficial no depende de ella.</p>:<>
   {port.reason?<p className="md-text"><strong>Sin predicción para mostrar.</strong> {port.reason}</p>:<>
    {port.beyond&&<p className="md-alert"><TriangleAlert/><span>El nivel actual o el previsto supera todos los niveles con los que aprendió el modelo. El rango puede fallar más de lo que indican las pruebas.</span></p>}
    <div className="md-grid">
     <ul>{port.estimates.map(e=><li key={e.days}>
      <span>{shortDay(e.day,true)} · a {plural(e.days)}</span>
      <strong>{metres(e.low)} a {metres(e.high)}</strong>
      <span>Valor central {metres(e.cm)}</span>
      <em>Acertó el {percent(e.coverage)} de {e.cases} pruebas y el {percent(e.recentCoverage)} de {e.recentCases} en la crecida de 2026</em>
     </li>)}</ul>
     <Band port={port} history={history}/>
    </div>
   </>}
   {port.pending.length>0&&port.estimates.length>0&&<p className="md-text">En evaluación y sin publicar: a {list(port.pending.map(p=>p.days))}. Falta alcanzar el 90% en alguna de las pruebas.</p>}
   {port.live.cases>0&&<p className="md-text">Desde que se publica: {port.live.hits} de {port.live.cases} predicciones comprobadas quedaron dentro del rango. El valor central se alejó {centimetres(port.live.error)} en promedio; suponer que el nivel no cambia, {centimetres(port.live.naive)}.</p>}
   <details><summary>Cómo se calcula</summary>
    <p>El agua que sube río arriba llega días después a {name}. El modelo mide cuánto cambió el nivel en cada estación desde Ladario hasta el puerto durante los últimos 14 días, y suma esos cambios con pesos aprendidos de {feed.from.slice(0,4)} a {feed.to.slice(0,4)}.</p>
    <p className="md-formula">nivel previsto = nivel de hoy + β₀ + Σ βⱼ · cambio en la estación j</p>
    <p>Los pesos β salen de una regresión ridge, que reduce el error y evita pesos exagerados. El rango parte del error que no se superó en al menos el 90% de los casos pasados. Se ensancha cuando el río se mueve rápido o cuando las últimas predicciones fallaron.</p>
    <p>“Acertar” significa que la medición cayó dentro del rango. Un plazo se publica solo si llegó al 90% desde {feed.examFrom.slice(0,4)}, en los días de mayor movimiento y en la crecida de 2026. No incluye lluvias futuras.</p>
   </details>
  </>}
 </div>
}
