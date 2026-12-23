'use client'
import {useEffect,useState} from 'react'
import {links,type Entry,type Notice,type Status,type Point} from '@/lib/dmh'
import {savedBulletin,type ForecastFeed} from '@/lib/forecast'
import type {ModelFeed} from '@/lib/model'
import {base,classification,luque} from '@/lib/view'
import {linkedStation} from '@/lib/share'
type Packet<T>={data?:T;archived?:boolean;at?:number;failed?:boolean}
type Feeds={daily:Packet<Entry[]>;auto:Packet<Entry[]>;weather:Packet<Entry[]>;notice:Packet<Notice>;status:Packet<Status[]>}
const initial:Feeds={daily:{},auto:{},weather:{},notice:{},status:{}}
const linked=linkedStation(location.search)
const delays={daily:600000,auto:600000,weather:180000,status:600000,notice:60000}
async function read<T=unknown>(id:string){
 const res=await fetch('/api/datos?feed='+encodeURIComponent(id),{cache:'no-store',signal:AbortSignal.timeout(16000)})
 if(!res.ok)throw Error()
 return res.json() as Promise<Packet<T>>
}
export function useData(){
 const [forecast,setForecast]=useState<ForecastFeed>({bulletin:savedBulletin,state:'loading'})
 const [model,setModel]=useState<ModelFeed>()
 const [feeds,put]=useState<Feeds>(initial)
 const [now,setNow]=useState(0),[attempt,force]=useState(0),[busy,mark]=useState(true)
 const [weather,mode]=useState(linked.startsWith('met-'))
 const [river,chooseRiver]=useState(linked&&!linked.startsWith('met-')?linked:base),[met,chooseMet]=useState(linked.startsWith('met-')?linked:luque)
 const [historical,series]=useState<Packet<{name:string;points:Point[]}>&{id?:string}>({})
 const list=[...(feeds.daily.data||[]),...(feeds.auto.data||[])],clima=feeds.weather.data||[]
 const entries=weather?clima:list
 const chosen=weather?met:river
 const ready=weather?feeds.weather:chosen.startsWith('auto-')?feeds.auto:feeds.daily
 const selected=entries.find(s=>s.id===chosen)||(ready.failed||ready.data?entries.find(s=>s.id===(weather?luque:base))||entries[0]:undefined)
 const id=selected?.kind==='daily'?selected.id:undefined
 useEffect(()=>{
  let alive=true
  const last:Record<string,number>={}
  const pending=new Set<string>()
  const check=()=>{
   const t=Date.now();setNow(t)
   if(document.hidden)return
   for(const f of Object.keys(links) as (keyof Feeds)[]){
    if(pending.has(f)||t-(last[f]||0)<delays[f])continue
    pending.add(f);last[f]=t
    read(f).then(packet=>{if(alive)put(prev=>({...prev,[f]:packet}))}).catch(()=>{
     last[f]=Date.now()-delays[f]+60000
     if(alive)put(prev=>({...prev,[f]:{failed:true,...(['notice','status'].includes(f)?{}:{data:prev[f].data,archived:true})}}))
    }).finally(()=>{pending.delete(f);if(alive&&!pending.size)mark(false)})
   }
  }
  mark(true); check()
  const timer=setInterval(check,15000)
  const retry=()=>{Object.keys(last).forEach(k=>last[k]=0);check()}
  window.addEventListener('online',retry);document.addEventListener('visibilitychange',check)
  return ()=>{alive=false;clearInterval(timer);window.removeEventListener('online',retry);document.removeEventListener('visibilitychange',check)}
 },[attempt])
 useEffect(()=>{
  if(!id)return
  let alive=true
  read<{name:string;points:Point[]}>(id).then(packet=>{if(alive)series({...packet,id})}).catch(()=>{if(alive)series({id,failed:true})})
  return ()=>{alive=false}
 },[id,selected?.date,selected?.level,attempt])
 function choose(s:Entry){
  // Al elegir otra estación, el enlace compartido deja de corresponder.
  if(location.search)history.replaceState(null,'',location.pathname+location.hash)
  mode(s.kind==='weather')
  if(s.kind==='weather')chooseMet(s.id);else chooseRiver(s.id)
 }
 useEffect(()=>{
  let alive=true, next=0, pending=false
  async function check(){
   if(document.hidden||pending||Date.now()<next)return
   pending=true
   try{
    const res=await fetch('/api/estimaciones',{cache:'no-store',signal:AbortSignal.timeout(16000)})
    if(!res.ok)throw Error()
    const f:ForecastFeed=await res.json()
    if(!f.bulletin?.ports?.length)throw Error()
    if(alive)setForecast(old=>old.bulletin.issued>f.bulletin.issued?
     {...old,state:old.pending?'newer':'saved'}:f)
    next=Date.now()+(f.state==='verified'?1800000:300000)
   }catch{
    if(alive)setForecast(old=>({...old,state:old.pending?'newer':'saved'}))
    next=Date.now()+300000
   }finally{pending=false}
  }
  function retry(){next=0;void check()}
  void check()
  const timer=setInterval(check,60000)
  window.addEventListener('online',retry)
  document.addEventListener('visibilitychange',check)
  return ()=>{alive=false;clearInterval(timer);window.removeEventListener('online',retry);document.removeEventListener('visibilitychange',check)}
 },[attempt])
 useEffect(()=>{
  let alive=true
  fetch('/api/modelo',{cache:'no-store',signal:AbortSignal.timeout(16000)}).then(r=>r.ok?r.json():Promise.reject()).then((m:ModelFeed)=>{if(alive)setModel(m)}).catch(()=>{if(alive)setModel(undefined)})
  return ()=>{alive=false}
 },[feeds.daily.at,attempt])
 function selectPort(id:string){
  mode(false)
  chooseRiver(id)
 }
 const archive=(['daily','weather','auto'] as const).filter(k=>feeds[k].archived||feeds[k].failed||!!feeds[k].at&&now-(feeds[k].at||0)>delays[k]*2)
 const statusReady=!!feeds.status.data&&now-(feeds.status.at||0)<1200000
 const stateOf=(s:Entry)=>statusReady&&s.kind==='daily'&&!archive.includes(s.kind)?classification(s,feeds.status.data!,now):undefined
 const checkTimes=Object.values(feeds).flatMap(f=>f.at&&!f.archived?[f.at]:[])
 const lastCheck=checkTimes.length?Math.max(...checkTimes):0
 return {statusReady,stateOf,forecast,model,selectPort,entries,weather,mode,selected,choose,now,feeds,archive,lastCheck,busy,history:historical.id===id?historical:{},refresh:()=>force(x=>x+1)}
}
