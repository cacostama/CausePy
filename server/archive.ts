import type {Entry} from '../lib/dmh'
import {localDay} from '../lib/dmh'
import {clean, estimate, shift, type Levels, type ModelFeed, type Prediction, type Trained} from '../lib/model'
import trained from '../lib/modelo-entrenado.json'
import {series} from './sources'

// Niveles diarios acumulados y predicciones emitidas. La DMH solo publica 60 días, así que nada se borra.
export type Archive = {levels:Record<string, Levels>; predictions:Prediction[]}
const model = trained as unknown as Trained
const stations = [...new Set(model.ports.flatMap(port => [port.id, ...port.inputs]))]
let archive:Archive = {levels:{}, predictions:[]}
let synced = '', retryAt = 0

export function restore(saved:Archive|undefined) {
  if (saved?.levels && Array.isArray(saved.predictions)) archive = saved
}
function put(id:string, day:string, metres:number|null|undefined) {
  if (metres == null || !Number.isFinite(metres) || !day) return
  const levels = archive.levels[id] ??= {}
  // Una corrección de la DMH reemplaza el valor de ese día.
  levels[day] = Math.round(metres * 100)
}
async function fill(today:string) {
  const queue = [...stations]
  let failed = 0
  await Promise.all([0, 1].map(async () => {
    for (let id; (id = queue.shift());) {
      try { for (const point of (await series(id)).points) if (point.day <= today) put(id, point.day, point.value) }
      catch { failed++ }
    }
  }))
  if (failed) retryAt = Date.now() + 1_800_000
  else synced = today
}

// La primera predicción de cada fecha queda fija. Recalcularla después del hecho falsearía el acierto en vivo.
function record(today:string) {
  const known = new Set(archive.predictions.map(p => p.port + p.base + p.days))
  for (const port of run(today)) for (const e of port.estimates) {
    if (e.day > today && !known.has(port.id + port.base + e.days))
      archive.predictions.push({port:port.id, base:port.base, day:e.day, days:e.days, cm:e.cm, low:e.low, high:e.high})
  }
}
function run(today:string) {
  const series = Object.fromEntries(Object.entries(archive.levels).map(([id, levels]) => {
    const from = shift(today, -100)
    return [id, clean(Object.fromEntries(Object.entries(levels).filter(([day]) => day >= from && day <= today)))]
  }))
  return model.ports.map(port => estimate(port, series, today, model.target))
}

export async function collect(entries:Entry[]):Promise<Archive> {
  const today = localDay(Date.now())
  if (synced !== today && Date.now() >= retryAt) await fill(today)
  for (const e of entries) if (e.kind === 'daily' && stations.includes(e.id) && !e.maintenance && e.date <= today) put(e.id, e.date, e.level)
  record(today)
  return archive
}

export function modelFeed():ModelFeed {
  const today = localDay(Date.now())
  return {
    target:model.target, trained:model.trained, from:model.from, to:model.to, examFrom:model.examFrom,
    ports:run(today).map(result => {
      const port = model.ports.find(p => p.id === result.id)!
      const checked = archive.predictions.filter(p => p.port === port.id && p.day <= today && archive.levels[port.id]?.[p.day] != null)
      const hits = checked.filter(p => { const real = archive.levels[port.id][p.day]; return real >= p.low && real <= p.high }).length
      return {...result, live:{cases:checked.length, hits},
        pending:port.horizons.filter(h => !h.published).map(h => ({days:h.days, coverage:h.metrics.coverage, recentCoverage:h.metrics.recentCoverage}))}
    })
  }
}
