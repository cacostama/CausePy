// Modelo experimental de niveles: regresión ridge sobre las subidas recientes de las estaciones río arriba,
// con un rango conforme cuyo ancho crece cuando el río se mueve. Sin red ni disco: lo usan el servidor,
// el entrenamiento y las pruebas, para que los tres calculen exactamente lo mismo.
export type Levels = Record<string, number>
export type Fit = {mean:number[]; scale:number[]; beta:number[]; bias:number}
export type Horizon = {
  days:number
  fit:Fit
  // Medio rango en centímetros = q * (floor + activity) * ajuste reciente.
  q:number
  floor:number
  // Velocidad con que el rango se ensancha después de un error.
  eta:number
  published:boolean
  metrics:Metrics
}
export type Metrics = {
  cases:number; coverage:number; within20:number; mae:number; naive:number; width:number
  risingCases:number; risingCoverage:number; recentCases:number; recentCoverage:number
}
export type PortModel = {id:string; name:string; inputs:string[]; max:number; horizons:Horizon[]}
export type Trained = {trained:string; from:string; to:string; examFrom:string; target:number; ports:PortModel[]}
export type Estimate = {day:string; days:number; cm:number; low:number; high:number; coverage:number; cases:number; recentCoverage:number; recentCases:number}
export type PortEstimate = {id:string; name:string; base:string; cm:number; beyond:boolean; estimates:Estimate[]; reason?:string}
export type Prediction = {port:string; base:string; day:string; days:number; cm:number; low:number; high:number}
export type ModelFeed = Pick<Trained, 'target'|'trained'|'from'|'to'|'examFrom'> & {
  ports:(PortEstimate & {live:{cases:number; hits:number; error:number; naive:number}; pending:{days:number; coverage:number; recentCoverage:number}[]})[]
}

export const horizons = [1, 3, 7, 14]
// Cada estación aporta su cambio en cuatro ventanas hacia atrás. Así el ajuste encuentra solo el retardo del agua.
const windows = [[0, 1], [1, 3], [3, 7], [7, 14]] as const
const memory = 14
const dayMs = 86_400_000
export const shift = (day:string, n:number) => new Date(Date.parse(day) + n * dayMs).toISOString().slice(0, 10)

// Descarta un error de carga aislado: un salto imposible que la lectura siguiente no confirma.
// Solo mira hacia atrás, igual que en vivo.
export function clean(levels:Levels):Levels {
  const out:Levels = {}
  let last:[string, number]|undefined, doubt:[string, number]|undefined
  for (const day of Object.keys(levels).sort()) {
    const cm = levels[day]
    if (!Number.isFinite(cm)) continue
    const near = (ref:[string, number]) => Math.abs(cm - ref[1]) <= 100 * Math.min(10, (Date.parse(day) - Date.parse(ref[0])) / dayMs)
    if (last && !near(last) && !(doubt && near(doubt))) { doubt = [day, cm]; continue }
    out[day] = cm
    last = [day, cm]
    doubt = undefined
  }
  return out
}

// Última lectura disponible hasta ese día, con tolerancia de tres días. Nunca usa una lectura posterior.
function reading(levels:Levels, day:string) {
  for (let back = 0; back <= 3; back++) {
    const value = levels[back ? shift(day, -back) : day]
    if (value != null) return value
  }
}

export type Features = {x:number[]; activity:number}
export function features(series:Record<string, Levels>, inputs:string[], day:string):Features|undefined {
  const x:number[] = []
  let moved = 0, own = 0
  for (const id of inputs) {
    const levels = series[id]
    if (!levels) return
    const at = new Map<number, number>()
    for (const back of [0, 1, 3, 7, memory]) {
      const value = reading(levels, shift(day, -back))
      if (value == null) return
      at.set(back, value)
    }
    for (const [a, b] of windows) x.push(at.get(a)! - at.get(b)!)
    // El puerto que se predice es siempre el último de la lista.
    own = Math.abs(at.get(0)! - at.get(3)!)
    moved += own
  }
  // Movimiento de tres días: el del propio puerto o el promedio del río, el que sea mayor.
  return {x, activity:Math.max(own, moved / inputs.length)}
}

// Resuelve (X'X + λI)b = X'y por Cholesky, con las variables estandarizadas.
export function ridge(rows:number[][], targets:number[], lambda:number):Fit {
  const n = rows.length, p = rows[0].length
  const mean = Array(p).fill(0), scale = Array(p).fill(0)
  for (const r of rows) for (let j = 0; j < p; j++) mean[j] += r[j] / n
  for (const r of rows) for (let j = 0; j < p; j++) scale[j] += (r[j] - mean[j]) ** 2 / n
  for (let j = 0; j < p; j++) scale[j] = Math.sqrt(scale[j]) || 1
  const bias = targets.reduce((a, b) => a + b, 0) / n
  const a = Array.from({length:p}, () => new Float64Array(p)), b = new Float64Array(p), z = new Float64Array(p)
  rows.forEach((r, i) => {
    for (let j = 0; j < p; j++) z[j] = (r[j] - mean[j]) / scale[j]
    for (let j = 0; j < p; j++) {
      b[j] += z[j] * (targets[i] - bias)
      for (let k = 0; k <= j; k++) a[j][k] += z[j] * z[k]
    }
  })
  for (let j = 0; j < p; j++) a[j][j] += lambda * n
  for (let j = 0; j < p; j++) for (let k = 0; k <= j; k++) {
    let sum = a[j][k]
    for (let m = 0; m < k; m++) sum -= a[j][m] * a[k][m]
    a[j][k] = j === k ? Math.sqrt(sum) : sum / a[k][k]
  }
  for (let j = 0; j < p; j++) { for (let m = 0; m < j; m++) b[j] -= a[j][m] * b[m]; b[j] /= a[j][j] }
  for (let j = p - 1; j >= 0; j--) { for (let m = j + 1; m < p; m++) b[j] -= a[m][j] * b[m]; b[j] /= a[j][j] }
  return {mean, scale, beta:[...b], bias}
}
export function rise(fit:Fit, x:number[]) {
  return x.reduce((sum, v, j) => sum + fit.beta[j] * (v - fit.mean[j]) / fit.scale[j], fit.bias)
}

// Cuantil conforme: el valor en la posición ⌈target·(n+1)⌉ de los errores ordenados.
export function conformal(scores:number[], target:number) {
  const rank = Math.ceil(target * (scores.length + 1))
  return rank > scores.length ? Infinity : [...scores].sort((a, b) => a - b)[rank - 1]
}

// Recalibración: cada acierto reciente no cambia el rango o lo devuelve a su base, cada error lo ensancha.
// `ratios` son los errores ya comprobados, en orden, divididos por el medio rango base.
export function adapt(ratios:number[], eta:number, target:number) {
  let factor = 1
  for (const ratio of ratios) factor = Math.max(1, factor * Math.exp(eta * ((ratio > factor ? 1 : 0) - (1 - target))))
  return factor
}
export const replayDays = 60
// Repite las predicciones de los últimos 60 días que ya se pueden comparar con una medición.
function recentRatios(port:PortModel, h:Horizon, series:Record<string, Levels>, base:string) {
  const own = series[port.id], ratios:number[] = []
  for (let back = replayDays; back >= h.days; back--) {
    const day = shift(base, -back), real = own[shift(day, h.days)]
    if (own[day] == null || real == null) continue
    const f = features(series, port.inputs, day)
    if (f) ratios.push(Math.abs(real - own[day] - rise(h.fit, f.x)) / (h.q * (h.floor + f.activity)))
  }
  return ratios
}

// Con `all` calcula también los plazos en evaluación. Sirve para medirlos, no para mostrarlos.
export function estimate(port:PortModel, series:Record<string, Levels>, today:string, target = 0.9, all = false):PortEstimate {
  const own = series[port.id] ?? {}
  const base = Object.keys(own).filter(day => day <= today).sort().at(-1) ?? ''
  const result:PortEstimate = {id:port.id, name:port.name, base, cm:own[base] ?? 0, beyond:(own[base] ?? 0) > port.max, estimates:[]}
  if (!base || base < shift(today, -1)) return {...result, reason:'Falta una medición reciente de este puerto.'}
  if (!all && !port.horizons.some(h => h.published)) return {...result, reason:'En evaluación: ningún plazo superó el 90% en todas las pruebas.'}
  const now = features(series, port.inputs, base)
  if (!now) return {...result, reason:'Faltan mediciones de estaciones río arriba.'}
  // Un plazo corto comprueba sus errores antes. Si ya se ensanchó, los plazos más largos también se ensanchan.
  let factor = 1
  for (const h of port.horizons) {
    factor = Math.max(factor, adapt(recentRatios(port, h, series, base), h.eta, target))
    if (!all && !h.published) continue
    const cm = Math.round(result.cm + rise(h.fit, now.x)), half = Math.ceil(h.q * (h.floor + now.activity) * factor)
    result.estimates.push({day:shift(base, h.days), days:h.days, cm, low:cm - half, high:cm + half, coverage:h.metrics.coverage, cases:h.metrics.cases,
      recentCoverage:h.metrics.recentCoverage, recentCases:h.metrics.recentCases})
  }
  // También cuenta si el modelo proyecta un nivel que nunca vio.
  result.beyond ||= result.estimates.some(e => e.cm > port.max)
  return result
}
