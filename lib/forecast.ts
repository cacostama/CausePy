import type {Entry} from './dmh'

export const publications = 'https://www.meteorologia.gov.py/publicaciones/'
export const gauges = [
  ['2000086033', 'Bahía Negra'],
  ['2000086134', 'Concepción'],
  ['2000086218', 'Asunción'],
  ['2000086254', 'Alberdi'],
  ['2000086255', 'Pilar']
] as const
export type Projection = {
  id: string
  name: string
  // Integer centimetres, referenced to the gauge at this port.
  observed: number
  levels: [number, number]
}
export type Bulletin = {
  issued: string
  next: string
  days: [string, string]
  margin: number
  url: string
  ports: Projection[]
}
export type ForecastFeed = {
  bulletin: Bulletin
  checked?: number
  state: 'verified' | 'saved' | 'newer' | 'loading'
  pending?: string
}

// Verified against the table on page 3. Never advance these dates on a failed refresh.
export const savedBulletin: Bulletin = {
  issued: '2026-12-21', next: '2026-12-28',
  days: ['2026-12-28','2027-01-04'], margin: 20,
  url: 'https://www.meteorologia.gov.py/wp-content/uploads/2026/12/Boletin_hidrologico_21dic2026-3.pdf',
  ports: [
    { id:'2000086033', name:'Bahía Negra', observed:444, levels:[452,459] },
    { id:'2000086134', name:'Concepción', observed:930, levels:[975,989] },
    { id:'2000086218', name:'Asunción', observed:850, levels:[984,997] },
    { id:'2000086254', name:'Alberdi', observed:910, levels:[1039,1097] },
    { id:'2000086255', name:'Pilar', observed:847, levels:[967,1007] }
  ]
}
export function addDays(day:string,n:number) {
  return new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
}
export function gaugeReading(port:Projection,b:Bulletin,entries:Entry[],today:string,copy:boolean) {
  const e=entries.find(e=>e.id===port.id && e.kind==='daily' && e.sub==='Río Paraguay')
  if(e?.level!=null && Number.isFinite(e.level) && e.date>=b.issued && e.date<=today && !e.maintenance) {
    return {date:e.date,cm:Math.round(e.level*100),source:copy?'Copia':'Medido'}
  }
  return {date:b.issued,cm:port.observed,source:'Boletín'}
}
export const metres=(cm:number)=>(cm/100).toFixed(2).replace('.',',')+' m'
export function change(cm:number) {
  if(!cm)return 'Sin cambio'
  const size=Math.abs(cm)
  return (cm>0?'+':'−')+(size>=100?metres(size):size+' cm')
}
export function forecastPhase(b:Bulletin,today:string,state:ForecastFeed['state']){
  if(state==='newer')return 'replaced'
  if(today>b.days[1]||today<b.issued)return 'expired'
  return today>=b.next?'due':'open'
}
