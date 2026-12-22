'use client'
import {useState} from 'react'
import type {Point} from '@/lib/dmh'
import {format,shortDay} from '@/lib/view'
export default function Grafico({points}:{points:Point[]}){
 const [days,range]=useState(7),[hover,inspect]=useState<number|null>(null)
 const end=Date.parse(points.at(-1)!.day)
 const serie=Array.from({length:days},(_,i)=>{
  const day=new Date(end-(days-i-1)*86400000).toISOString().slice(0,10)
  return {day,value:points.find(p=>p.day===day)?.value??null}
 })
 const vals=serie.flatMap(p=>p.value==null?[]:[p.value])
 const step=Math.max(.05,Math.ceil((Math.max(...vals)-Math.min(...vals))*1.15/3*20)/20)
 const min=Math.floor((Math.min(...vals)-.1*step)*20)/20,max=min+step*3
 const gap=100/(serie.length-1)
 const xy=(v:number,i:number)=>[i*gap,(max-v)/(max-min)*100]
 let line='',area='',start=0
 serie.forEach(({value:v},i)=>{
  if(v==null)return
  const first=serie[i-1]?.value==null
  if(first)start=i*gap
  const part=(first?'M':'L')+xy(v,i).join(' ')
  line+=part;area+=part
  if(serie[i+1]?.value==null)area+='L'+i*gap+' 100L'+start+' 100Z'
 })
 const idx=hover!=null&&hover<days?hover:null
 const current=idx==null?null:serie[idx]
 return <div className="chart">
  <div className="row spread"><h3>Evolución del nivel</h3>
   <div className="ranges">{[7,15,30,60].map(d=><button key={d} aria-label={d+' días'} aria-pressed={days===d} onClick={()=>{range(d);inspect(null)}}>{d} d</button>)}</div>
  </div>
  {!vals.length?<p>Sin mediciones en este período.</p>:<div className="plot" role="slider" tabIndex={0} aria-label="Explorar niveles por día en metros" aria-valuenow={idx??days-1} aria-valuemin={0} aria-valuemax={days-1}
   aria-valuetext={shortDay(serie[idx??days-1].day)+' · '+format(serie[idx??days-1].value,2)+' m'}
   onKeyDown={e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();inspect(Math.max(0,Math.min(days-1,(idx??days-1)+(e.key==='ArrowRight'?1:-1))))}}}
   onPointerMove={e=>{const r=e.currentTarget.getBoundingClientRect(); inspect(Math.min(days-1,Math.max(0,Math.round((e.clientX-r.left)/r.width*(days-1)))))}}
   onPointerLeave={()=>inspect(null)} onBlur={()=>inspect(null)}>
   {[0,1,2,3].map(i=><div className="gridline" key={i} style={{top:i*100/3+'%'}}><span>{format(max-i*step,2)}</span></div>)}
   <svg className="drawing" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="azul" x1="0" x2="0" y1="0" y2="1"><stop stopColor="#157fde" stopOpacity=".24"/><stop offset="1" stopColor="#157fde" stopOpacity=".015"/></linearGradient></defs>
    <path fill="url(#azul)" d={area}/><path d={line} stroke="#1479d4" strokeLinejoin="round" strokeWidth="2.7" vectorEffect="non-scaling-stroke" fill="none"/>
   </svg>
   {serie.map(({value:v,day},i)=>v!=null&&(days<=15||i===days-1||idx===i||serie[i-1]?.value==null&&serie[i+1]?.value==null)?<i key={day} className={'point'+(i===days-1?' last':'')} style={{left:i*gap+'%',top:xy(v,i)[1]+'%'}}/>:null)}
   {[0,1,2,3].map(i=>{const n=Math.round(i*(days-1)/3);return <span key={i} className="axis" style={{left:n*gap+'%'}}>{shortDay(serie[n].day)}</span>})}
   {current&&idx!==null&&<div className="guide" style={{left:gap*idx+'%'}}><span style={{transform:'translateX('+(idx>days*.6?'-94%':idx<days*.3?'-6%':'-50%')+')'}}>{shortDay(current.day)} · {current.value==null?'Sin dato':format(current.value,2)+' m'}</span></div>}
  </div>}
 </div>
}
