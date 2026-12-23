import {type Entry} from './dmh'
import {deltaLabel,format,old,timeLabel} from './view'

// Los nombres llegan de las fuentes: se quitan los signos que WhatsApp interpreta como formato.
const plain=(s='')=>s.replace(/[*_~`\s]+/g,' ').trim()

// El mensaje se reenvía y puede leerse horas después: siempre lleva la fecha de la lectura y el origen de los datos.
export function shareText(s:Entry,state:string|undefined,archived:boolean,now:number,origin:string){
 const late=archived||old(s,now)
 const lines=s.kind==='weather'?[
  `*El tiempo en ${plain(s.name)}*`,
  s.temp!=null&&`Temperatura: ${format(s.temp)} °C`,
  s.rain!=null&&`Precipitación: ${format(s.rain)} mm`
 ]:[
  `*${plain(s.sub)} en ${plain(s.name)}*`,
  `Nivel: ${s.level==null?'sin dato':format(s.level,2)+' m'}`,
  s.level!=null&&s.delta!=null&&`Variación diaria: ${deltaLabel(s.delta)}`,
  state&&!late&&`Estado según SIAGUAPY: ${plain(state)}`
 ]
 return [...lines,`${late?'Última lectura disponible':'Lectura'}: ${timeLabel(s)}`,'',
  s.kind==='weather'?'Datos de la DMH.':'Datos de la DMH. El nivel no indica si una calle o vivienda se va a inundar.',
  'Para emergencias, llamá al 911.',
  origin+'/?estacion='+encodeURIComponent(s.id)].filter(l=>typeof l==='string').join('\n')
}
export const whatsapp=(text:string)=>'https://wa.me/?text='+encodeURIComponent(text)

// Estación pedida en un enlace compartido. Solo se acepta la forma de los códigos que usa el panel.
export function linkedStation(search:string){
 const id=new URLSearchParams(search).get('estacion')||''
 return /^(\d{10}|met-[\w-]{1,30}|auto-[\p{L}\d .-]{1,60})$/u.test(id)?id:''
}
