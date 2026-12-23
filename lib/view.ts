import {key,localDay,localTime,type Entry,type Status} from './dmh'
export const base='2000086218', luque='met-0000086218'
export const format=(n:number|null|undefined,precision=1)=>n==null?'—':n.toFixed(precision).replace('.',',')
export const shortDay=(iso:string,year=false)=>iso?Number(iso.slice(-2))+' '+('ene feb mar abr may jun jul ago sep oct nov dic'.split(' ')[Number(iso.slice(5,7))-1])+(year?' '+iso.slice(0,4):''):'Sin fecha'
export const timeLabel=(s:Entry)=>s.maintenance?'Mantenimiento':s.date?shortDay(s.date,true)+(s.observed?' · '+localTime(s.observed):''):'Sin lectura'
export const freq=(s:Entry)=>s.kind==='daily'?'Diaria':s.kind==='auto'?'Automática':'Meteorológica'
export function old(s:Entry,now:number){
 if(!s.date||s.maintenance)return true
 if(s.kind==='weather')return !s.observed||s.observed>now+300000||now-s.observed>1800000
 return s.date!==localDay(now)||s.level==null
}
export function classification(s:Entry,states:Status[],now:number){
 if(s.kind!=='daily'||s.sub!=='Río Paraguay'||old(s,now))return
 return states.find(t=>key(t.name)===key(s.name)&&t.day===s.date&&s.level===t.level)?.state
}
// Clase de color de un estado de SIAGUAPY. Un estado desconocido no recibe color.
export const levels=[['normal','Normal'],['alerta','Alerta'],['critico','Crítico'],['desastre','Desastre']] as const
export const stateClass=(state?:string)=>levels.find(([k])=>k===key(state||''))?.[0]
export const trend=(n:number|null|undefined)=>n==null?undefined:n>0?'sube':n<0?'baja':'sin cambio'
export const deltaLabel=(n:number|null|undefined)=>n==null?'Sin dato':n===0?'Sin cambio':(n>0?'+':'−')+format(Math.abs(n),0)+' cm'
