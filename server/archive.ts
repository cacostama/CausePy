import type {Entry} from '../lib/dmh'
import {localDay} from '../lib/dmh'
import {clean, estimate, shift, type ModelFeed, type PortModel, type Trained} from '../lib/model'
import trained from '../lib/modelo-entrenado.json'
import {series} from './sources'
import type {Level, Store} from './store'

// Niveles diarios acumulados y predicciones emitidas. La DMH solo publica 60 días, así que nada se borra.
const model = trained as unknown as Trained
const stations = [...new Set(model.ports.flatMap(port => [port.id, ...port.inputs]))]
const synced = new Map<string, string>()
let retryAt = 0
let ready:{day:string; feed:ModelFeed}|undefined

function level(station:string, day:string, metres:number|null|undefined):Level[] {
  return metres == null || !Number.isFinite(metres) || !day ? [] : [{station, day, cm:Math.round(metres * 100)}]
}
// Completa los huecos con la serie de 60 días. Si una estación falla, solo se vuelve a pedir esa.
async function fill(store:Store, today:string) {
  const queue = stations.filter(id => synced.get(id) !== today)
  await Promise.all([0, 1].map(async () => {
    for (let id; (id = queue.shift());) {
      try {
        const {points} = await series(id)
        store.saveLevels(points.filter(p => p.day <= today).flatMap(p => level(id!, p.day, p.value)), Date.now())
        synced.set(id, today)
      } catch { retryAt = Date.now() + 600_000 }
    }
  }))
}

function run(store:Store, today:string, port:PortModel, all:boolean) {
  const levels = Object.fromEntries(Object.entries(store.levels(port.inputs.concat(port.id), shift(today, -100), today))
    .map(([id, days]) => [id, clean(days)]))
  return estimate(port, levels, today, model.target, all)
}
// También se guardan los plazos en evaluación, sin mostrarlos, para saber si con el tiempo merecen publicarse.
function record(store:Store, today:string) {
  store.savePredictions(model.ports.flatMap(port => {
    const {base, estimates} = run(store, today, port, true)
    return estimates.filter(e => e.day > today).map(e => ({port:port.id, base, day:e.day, days:e.days, cm:e.cm, low:e.low, high:e.high,
      published:port.horizons.some(h => h.days === e.days && h.published)}))
  }), model.trained, Date.now())
}

export async function collect(store:Store, entries:Entry[]) {
  const today = localDay(Date.now())
  if (Date.now() >= retryAt) await fill(store, today)
  store.saveLevels(entries.filter(e => e.kind === 'daily' && !e.maintenance && e.date <= today).flatMap(e => level(e.id, e.date, e.level)), Date.now())
  record(store, today)
  ready = undefined
}

// Se calcula una vez por actualización y no en cada visita.
export function modelFeed(store:Store):ModelFeed {
  const today = localDay(Date.now())
  if (ready?.day === today) return ready.feed
  const scores = store.scores(today).filter(s => s.published)
  const feed:ModelFeed = {
    target:model.target, trained:model.trained, from:model.from, to:model.to, examFrom:model.examFrom,
    ports:model.ports.map(port => {
      const own = scores.filter(s => s.port === port.id)
      const cases = own.reduce((n, s) => n + s.cases, 0)
      const average = (pick:'error'|'naive') => cases ? own.reduce((n, s) => n + s[pick] * s.cases, 0) / cases : 0
      return {...run(store, today, port, false),
        live:{cases, hits:own.reduce((n, s) => n + s.hits, 0), error:average('error'), naive:average('naive')},
        pending:port.horizons.filter(h => !h.published).map(h => ({days:h.days, coverage:h.metrics.coverage, recentCoverage:h.metrics.recentCoverage}))}
    })
  }
  ready = {day:today, feed}
  return feed
}
