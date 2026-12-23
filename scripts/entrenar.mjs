// Entrena y examina el modelo. Uso: node scripts/entrenar.mjs [--guardar]
// Necesita data/historial.json (scripts/historial.mjs) y data/cauce.db, que el servidor va completando.
// Examen: cada año se predice con ajustes, λ y rangos obtenidos solo de años anteriores.
import {readFile,writeFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {openStore} from '../server/store.ts'
import {adapt,clean,conformal,features,horizons,replayDays,ridge,rise,shift} from '../lib/model.ts'

const target=0.9
const order=['2000082001','2000086033','2000086010','2000086009','2000086088','2000086134','2000086183','2000086218','2000086211','2000086254','2000086255']
const targets=[['2000086033','Bahía Negra'],['2000086134','Concepción'],['2000086218','Asunción'],['2000086254','Alberdi'],['2000086255','Pilar']]
const lambdas=[0.001,0.01,0.1,1], floors=[1,3,6,12,25,50]
const [firstPredicted,firstExam]=[2013,2015]
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length
const share=(a,f)=>a.length?a.filter(f).length/a.length:0

const raw=JSON.parse(await readFile('data/historial.json','utf8'))
const past=Object.fromEntries(Object.entries(raw).map(([id,s])=>[id,clean(s.levels)]))
function stored(){
  const store=openStore('data/cauce.db')
  try{return store.levels(order,'2000-01-01','2999-12-31')}finally{store.close()}
}
const recentRaw=existsSync('data/cauce.db')?stored():JSON.parse(await readFile('data/archivo.json','utf8')).levels
const recent=Object.fromEntries(Object.entries(recentRaw).map(([id,s])=>[id,clean(s)]))

function dataset(series,id,inputs,h,from){
  const rows=[]
  for(const day of Object.keys(series[id]).sort()){
    if(day<from)continue
    const end=series[id][shift(day,h)]
    if(end==null)continue
    const f=features(series,inputs,day)
    if(f)rows.push({day,until:shift(day,h),x:f.x,activity:f.activity,y:end-series[id][day]})
  }
  return rows
}
// λ de menor error medio y piso de menor ancho, usando únicamente residuos ya conocidos.
function choose(residuals,level){
  const lambda=lambdas.reduce((best,l)=>mean(residuals.map(r=>Math.abs(r.e[l])))<mean(residuals.map(r=>Math.abs(r.e[best])))?l:best)
  const options=floors.map(floor=>{
    const q=conformal(residuals.map(r=>Math.abs(r.e[lambda])/(floor+r.activity)),level)
    return {floor,q,width:mean(residuals.map(r=>q*(floor+r.activity)))}
  })
  return {lambda,...options.reduce((a,b)=>b.width<a.width?b:a)}
}
// Agrega a cada predicción el ajuste que habría tenido ese día: solo cuentan errores con fecha final ya vencida.
function recalibrate(items,eta,shorter){
  return items.map(r=>{
    const from=shift(r.day,-replayDays),ratios=[]
    for(let i=r.index-1;i>=0&&items[i].day>=from;i--)if(items[i].until<=r.day)ratios.push(items[i].err/items[i].half)
    const factor=Math.max(shorter.get(r.day)??1,adapt(ratios.reverse(),eta,target))
    return {...r,factor,half:r.half*factor}
  })
}
const hit=r=>r.err<=r.half
const moving=items=>{const limit=items.map(r=>r.activity).sort((a,b)=>a-b)[Math.floor(items.length*.8)];return items.filter(r=>r.activity>=limit)}
const examFrom='2019-01-01', levels=[.9,.93,.95,.97], margin=.93
const plans=levels.flatMap(level=>[0,.05,.1,.2,.4].map(eta=>({level,eta})))

const report={trained:new Date().toISOString().slice(0,10),from:'2010-09-01',to:'2024-05-17',examFrom,target,ports:[]}
for(const [id,name] of targets){
  if(!past[id]){console.log(name,'sin historial');report.ports.push({id,name,inputs:[],max:0,horizons:[]});continue}
  const inputs=order.slice(0,order.indexOf(id)+1).filter(i=>past[i])
  // Formosa y Alberdi tienen distinto cero: el máximo histórico se traslada con la diferencia medida en días comunes.
  const shared=Object.keys(recent[id]).filter(d=>past[id][d]!=null),offset=id==='2000086254'&&shared.length?mean(shared.map(d=>recent[id][d]-past[id][d])):0
  const port={id,name,inputs,max:Math.round(Math.max(...Object.entries(past[id]).filter(([d])=>d<'2026-10').map(([,v])=>v))+offset),horizons:[]}
  let shorter=new Map(),shorterNow=new Map()
  for(const h of horizons){
    const rows=dataset(past,id,inputs,h,'2010-09-01').filter(r=>r.until<'2024-06-01')
    const residuals=[],predicted=Object.fromEntries(levels.map(l=>[l,[]]))
    for(let year=firstPredicted;year<=2024;year++){
      const start=year+'-01-01',train=rows.filter(r=>r.until<start),test=rows.filter(r=>r.day>=start&&r.day<(year+1)+'-01-01')
      if(!test.length||train.length<300)continue
      const known=residuals.filter(r=>r.until<start),ready=year>=firstExam&&known.length>200
      const fits=Object.fromEntries(lambdas.map(l=>[l,ridge(train.map(r=>r.x),train.map(r=>r.y),l)]))
      for(const r of test)r.e=Object.fromEntries(lambdas.map(l=>[l,r.y-rise(fits[l],r.x)]))
      if(ready)for(const level in predicted){
        const rule=choose(known,Number(level))
        for(const r of test)predicted[level].push({index:predicted[level].length,day:r.day,until:r.until,err:Math.abs(r.e[rule.lambda]),half:rule.q*(rule.floor+r.activity),y:Math.abs(r.y),activity:r.activity})
      }
      residuals.push(...test)
    }
    // El nivel nominal y la velocidad de ajuste se eligen con 2015-2018. El examen empieza después.
    const tried=plans.map(plan=>{
      const all=recalibrate(predicted[plan.level],plan.eta,shorter),dev=all.filter(r=>r.until<examFrom)
      return {...plan,all,low:Math.min(share(dev,hit),share(moving(dev),hit)),width:mean(dev.map(r=>r.half))}
    })
    const good=tried.filter(t=>t.low>=margin)
    const plan=good.length?good.reduce((a,b)=>b.width<a.width?b:a):tried.reduce((a,b)=>b.low>a.low?b:a)
    const exam=plan.all.filter(r=>r.day>=examFrom),fast=moving(exam)
    const rule=choose(residuals,plan.level),fit=ridge(rows.map(r=>r.x),rows.map(r=>r.y),rule.lambda)
    const now=recalibrate(dataset(recent,id,inputs,h,'2026-01-01').map((r,index)=>({index,day:r.day,until:r.until,err:Math.abs(r.y-rise(fit,r.x)),half:rule.q*(rule.floor+r.activity),y:Math.abs(r.y)})),plan.eta,shorterNow)
    shorter=new Map(plan.all.map(r=>[r.day,r.factor]));shorterNow=new Map(now.map(r=>[r.day,r.factor]))
    const metrics={cases:exam.length,coverage:share(exam,hit),within20:share(exam,r=>r.err<=20),mae:mean(exam.map(r=>r.err)),naive:mean(exam.map(r=>r.y)),width:mean(exam.map(r=>r.half)),
      risingCases:fast.length,risingCoverage:share(fast,hit),recentCases:now.length,recentCoverage:share(now,hit)}
    const published=metrics.coverage>=target&&metrics.risingCoverage>=target&&metrics.recentCoverage>=target&&metrics.mae<metrics.naive
    port.horizons.push({days:h,fit,q:rule.q,floor:rule.floor,eta:plan.eta,published,metrics})
    const pc=v=>(100*v).toFixed(1).padStart(5)+'%',cm=v=>v.toFixed(0).padStart(4)
    console.log(name.padEnd(12),String(h).padStart(2)+'d n',String(exam.length).padStart(4),'| cobertura',pc(metrics.coverage),'movido',pc(metrics.risingCoverage),'±20',pc(metrics.within20),
      '| error',cm(metrics.mae),'vs',cm(metrics.naive),'±',cm(metrics.width),'| 2026 n',now.length,pc(metrics.recentCoverage),'error',cm(mean(now.map(r=>r.err))),'vs',cm(mean(now.map(r=>r.y))),'±',cm(mean(now.map(r=>r.half))),'| nominal',plan.level,'η',plan.eta,'λ',rule.lambda,'piso',rule.floor,published?'PUBLICA':'')
  }
  report.ports.push(port)
}
if(process.argv.includes('--guardar')){
  const round=(k,v)=>typeof v==='number'&&!Number.isInteger(v)?Number(v.toPrecision(6)):v
  await writeFile('lib/modelo-entrenado.json',JSON.stringify(report,round)+'\n')
}
