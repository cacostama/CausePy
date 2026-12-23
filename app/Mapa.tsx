'use client'
import {useEffect,useRef,useState} from 'react'
import {Plus,Minus,Scan,CloudSun,Waves} from 'lucide-react'
import type {Entry} from '@/lib/dmh'
import {old,freq,format} from '@/lib/view'
import {flow} from '@/lib/flow'
const Arrow=()=><svg viewBox="-8 -8 16 16" aria-hidden="true"><path d="M-4.5 -5.5 6 0 -4.5 5.5 -2 0Z"/></svg>
const labels:[string,number,number,string][]=[
 ['BOLIVIA',-63.85,-20.55,'c'],['BRASIL',-54.1,-21.8,'c'],['ARGENTINA',-61.9,-26.5,'c'],
 ['PARAGUAY',-60.42,-21.66,'home'],['Río Paraguay',-58.68,-21.47,'river1'],
 ['Río Paraná',-53.1,-26.37,'river2'],['Río Pilcomayo',-61.9,-23.87,'river3']
]
const sides:Record<string,string>={'Asunción':'left','Bahía Negra':'right','Concepción':'left','Pilar':'left','Ciudad del Este':'right','Encarnación':'right','Fuerte Olimpo':'right','Pozo Hondo':'left','Salto del Guairá':'right','Rosario':'right','Vallemi':'right','Alberdi':'left','Ayolas':'above','Pedro Juan Caballero':'right','Luque':'left','Mariscal José Félix Estigarribia':'left','Filadelfia':'left','San Pedro de Ycuamandiyu':'right'}
const main=['Concepción','Asunción','Bahía Negra','Pilar','Encarnación','Ciudad del Este','Luque']
const x=(lon:number)=>(lon+58.45)*91.7
const y=(lat:number)=>(-lat-23.45)*100
type Props={list:Entry[];selected?:Entry;onChange:(e:Entry)=>void;weather:boolean;onMode:(m:boolean)=>void;now:number;archive:string[]}
export default function Mapa({list,selected,onChange,weather,onMode,now,archive}:Props){
 const el=useRef<HTMLDivElement>(null)
 const [box,size]=useState({w:700,h:470})
 const [zoom,setZoom]=useState(1)
 const [pan,move]=useState([0,0])
 const drag=useRef<number[]|null>(null)
 const [hover,over]=useState('')
 useEffect(()=>{
  if(!el.current)return
  const ob=new ResizeObserver(([s])=>size({w:s.contentRect.width,h:s.contentRect.height}))
  ob.observe(el.current);return ()=>ob.disconnect()
 },[])
 const scale=Math.min((box.w-26)/925,(box.h-48)/910)*zoom
 const narrow=box.w<530
 const midX=box.w*.5+pan[0], midY=box.h*.5+pan[1]+(narrow?17:10)
 const project=(lon:number,lat:number)=>({left:midX+x(lon)*scale,top:midY+y(lat)*scale})
 function changeZoom(level:number){
  const n=Math.min(10,Math.max(1,level))
  if(n===1)move([0,0])
  else if(selected?.lat&&selected.lon)move([-x(selected.lon)*scale*n/zoom,-y(selected.lat)*scale*n/zoom])
  setZoom(n)
 }
 useEffect(()=>{
  if(zoom>1&&selected?.lat&&selected.lon)move([-x(selected.lon)*scale,-y(selected.lat)*scale])
 },[selected?.id,scale,zoom,selected?.lat,selected?.lon])
 const seen:string[]=[]
 const stations=list.filter(e=>e.lat&&e.lon).sort((a,b)=>Number(old(a,now))-Number(old(b,now))||Number(b.kind==='daily')-Number(a.kind==='daily'))
 return <section aria-label="Mapa de estaciones" className="map card">
 <div className={'canvas'+(zoom>1?' movable':'')} ref={el}
 onPointerDown={e=>{if(zoom===1||(e.target as HTMLElement).closest('button'))return;drag.current=[e.clientX,e.clientY,...pan];e.currentTarget.setPointerCapture(e.pointerId)}}
 onPointerMove={e=>{if(!drag.current)return;const [px,py,dx,dy]=drag.current
  move([Math.min(480*scale,Math.max(-480*scale,e.clientX-px+dx)),Math.min(490*scale,Math.max(-490*scale,e.clientY-py+dy))])}}
 onPointerUp={()=>drag.current=null} onPointerCancel={()=>drag.current=null}>
 <div className="base" style={{width:2500*scale,height:1500*scale,left:midX,top:midY}}/>
 {labels.map(([name,lon,lat,c])=><span key={name} className={'baselabel '+c} style={project(lon,lat)}>{name}</span>)}
 {!weather&&Object.values(flow).flat().map(([px,py,turn])=><span key={px+','+py} className="flow" style={{left:midX+px*scale,top:midY+py*scale,transform:`translate(-50%,-50%) rotate(${turn}deg)`}}><Arrow/></span>)}
 {stations.map((s,i)=>{
  const pos=project(s.lon!,s.lat!), is=s.id===selected?.id,hot=s.id===hover
  const stale=old(s,now)||archive.includes(s.kind)
  const label=(is||hot||(!seen.includes(s.name)&&(!weather||!stale)&&sides[s.name]&&(!narrow||main.includes(s.name)||zoom>1)&&!(s.kind==='auto'&&['Pilar','Alberdi'].includes(s.name))&&(!weather||main.includes(s.name)||zoom>=2)))
  if(!stale||!weather)seen.push(s.name)
  const side=pos.left<110?'right':pos.left>box.w-130?'left':sides[s.name]||'right'
  const value=s.kind==='weather'?format(s.temp)+' °C':format(s.level,2)+' m'
  return <button key={s.id} style={{...pos,zIndex:hot?55:is?40:stale?2:label?15:s.kind==='daily'?8:5}}
   className={'marker '+(stale?'aged':s.kind)+(is?' chosen':'')} aria-pressed={is}
   aria-label={s.name+' · '+freq(s)} title={s.name+' · '+s.sub+' · '+freq(s)}
   onPointerEnter={e=>{if(e.pointerType==='mouse')over(s.id)}} onPointerLeave={()=>over('')} onFocus={()=>over(s.id)} onBlur={()=>over('')}
   onClick={()=>{over('');onChange(s)}}>
   <i/>{label&&<span className={'pinname '+side+(is||hot?' selected':'')}>{s.name}{(hot||is)&&!stale&&value[0]!=='—'?<em>{value}</em>:null}</span>}
  </button>
 })}
 <div className="modes">
 <button aria-pressed={!weather} onClick={()=>{changeZoom(1);onMode(false)}}><Waves/> Ríos</button>
 <button aria-pressed={weather} onClick={()=>{changeZoom(1);onMode(true)}}><CloudSun/> Clima</button>
 </div>
 <div className="zoom">
 <button title="Acercar" aria-label="Acercar" disabled={zoom>=10} onClick={()=>changeZoom(zoom*1.65)}><Plus/></button>
 <button title="Alejar" aria-label="Alejar" disabled={zoom===1} onClick={()=>changeZoom(zoom/1.65)}><Minus/></button>
 <button title="Ver todo Paraguay" aria-label="Ver todo Paraguay" onClick={()=>changeZoom(1)}><Scan/></button>
 </div>
 {!selected?.lat&&selected&&<div className="nopoint">Sin coordenadas para esta estación</div>}
 <span className="credits">Natural Earth</span>
 </div>
 <div className="legend">{!weather?<><span><i className="daily"/>Diaria</span><span><i className="auto"/>Automática</span></>:<span><i className="weather"/>Últimos 30 min</span>}<span><i className="aged"/>Sin dato reciente</span>{!weather&&<span className="flowkey"><Arrow/>Hacia dónde corre el río</span>}</div>
 </section>
}
