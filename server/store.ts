// Base SQLite con todo lo que sirve para comprobar y mejorar las predicciones. Usa el módulo incluido en Node.
// Todas las consultas llevan parámetros: los textos que llegan de las fuentes nunca forman parte del SQL.
import {DatabaseSync, backup} from 'node:sqlite'
import {chmod, copyFile, rename, rm} from 'node:fs/promises'
import {join} from 'node:path'
import type {Entry} from '../lib/dmh'
import type {Bulletin} from '../lib/forecast'
import type {Levels, Prediction} from '../lib/model'

export type Level = {station:string; day:string; cm:number}
export type Issued = Prediction & {published:boolean}
export type Score = {port:string; days:number; published:number; cases:number; hits:number; error:number; naive:number}
export type BulletinScore = {port:string; days:number; cases:number; hits:number; error:number; naive:number}

const schema = `
CREATE TABLE IF NOT EXISTS levels(
  station TEXT NOT NULL, day TEXT NOT NULL, cm INTEGER NOT NULL, seen INTEGER NOT NULL,
  PRIMARY KEY(station, day)) STRICT, WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS corrections(
  station TEXT NOT NULL, day TEXT NOT NULL, before INTEGER NOT NULL, after INTEGER NOT NULL, seen INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS predictions(
  port TEXT NOT NULL, base TEXT NOT NULL, days INTEGER NOT NULL, day TEXT NOT NULL,
  cm INTEGER NOT NULL, low INTEGER NOT NULL, high INTEGER NOT NULL,
  published INTEGER NOT NULL, model TEXT NOT NULL, issued INTEGER NOT NULL,
  PRIMARY KEY(port, base, days)) STRICT, WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS bulletins(
  port TEXT NOT NULL, issued TEXT NOT NULL, day TEXT NOT NULL,
  cm INTEGER NOT NULL, margin INTEGER NOT NULL, observed INTEGER NOT NULL, url TEXT NOT NULL,
  PRIMARY KEY(port, issued, day)) STRICT, WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS weather(
  station TEXT NOT NULL, hour INTEGER NOT NULL, observed INTEGER NOT NULL,
  temp REAL, humidity REAL, rain REAL, wind REAL,
  PRIMARY KEY(station, hour)) STRICT, WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS fetches(
  feed TEXT NOT NULL, day TEXT NOT NULL, ok INTEGER NOT NULL, failed INTEGER NOT NULL,
  PRIMARY KEY(feed, day)) STRICT, WITHOUT ROWID;
`
// 2 GiB como máximo, para que la base nunca pueda llenar el disco del servidor.
const maxPages = 524_288
const hourMs = 3_600_000
const isDay = (s:string) => /^\d{4}-\d\d-\d\d$/.test(s)
const isId = (s:string) => s.length > 0 && s.length <= 80

export type Store = ReturnType<typeof openStore>
export function openStore(file:string) {
  const db = new DatabaseSync(file)
  try {
    db.exec('PRAGMA busy_timeout=2000')
    const check = db.prepare('PRAGMA quick_check(1)').get() as {quick_check?:string}
    if (check?.quick_check !== 'ok') throw Error('Base dañada')
    db.exec('PRAGMA max_page_count=' + maxPages)
    db.exec(schema)
  } catch (error) { db.close(); throw error }

  const findLevel = db.prepare('SELECT cm FROM levels WHERE station=? AND day=?')
  const putLevel = db.prepare(`INSERT INTO levels VALUES(?,?,?,?)
    ON CONFLICT DO UPDATE SET cm=excluded.cm, seen=excluded.seen`)
  const putCorrection = db.prepare('INSERT INTO corrections VALUES(?,?,?,?,?)')
  // La primera predicción de cada fecha queda fija. Recalcularla después del hecho falsearía el acierto en vivo.
  const putPrediction = db.prepare('INSERT INTO predictions VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING')
  const putBulletin = db.prepare(`INSERT INTO bulletins VALUES(?,?,?,?,?,?,?)
    ON CONFLICT DO UPDATE SET cm=excluded.cm, margin=excluded.margin, observed=excluded.observed, url=excluded.url`)
  const putWeather = db.prepare(`INSERT INTO weather VALUES(?,?,?,?,?,?,?)
    ON CONFLICT DO UPDATE SET observed=excluded.observed, temp=excluded.temp, humidity=excluded.humidity,
      rain=excluded.rain, wind=excluded.wind WHERE excluded.observed>weather.observed`)
  const putFetch = db.prepare(`INSERT INTO fetches VALUES(?,?,?,?)
    ON CONFLICT DO UPDATE SET ok=ok+excluded.ok, failed=failed+excluded.failed`)
  const someLevels = db.prepare('SELECT day, cm FROM levels WHERE station=? AND day BETWEEN ? AND ? ORDER BY day')

  function atomic(work:() => void) {
    db.exec('BEGIN IMMEDIATE')
    try { work(); db.exec('COMMIT') }
    catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error }
  }
  // `track` registra cuando la DMH corrige una lectura. En las automáticas el valor del día cambia siempre.
  function saveLevels(list:Level[], now:number, track = true) {
    atomic(() => {
      for (const {station, day, cm} of list) {
        if (!isId(station) || !isDay(day) || !Number.isInteger(cm)) continue
        const known = (findLevel.get(station, day) as {cm:number}|undefined)?.cm
        if (known === cm) continue
        if (known != null && track) putCorrection.run(station, day, known, cm, now)
        putLevel.run(station, day, cm, now)
      }
    })
  }
  function savePredictions(list:Issued[], model:string, now:number) {
    atomic(() => {
      for (const p of list) putPrediction.run(p.port, p.base, p.days, p.day, p.cm, p.low, p.high, Number(p.published), model, now)
    })
  }
  return {
    saveLevels, savePredictions,
    saveBulletin(b:Bulletin) {
      atomic(() => {
        for (const port of b.ports) b.days.forEach((day, i) =>
          putBulletin.run(port.id, b.issued, day, port.levels[i], b.margin, port.observed, b.url))
      })
    },
    // Una fila por estación y hora, con la última observación de esa hora.
    saveWeather(entries:Entry[], now:number) {
      atomic(() => {
        for (const e of entries) {
          if (!isId(e.id) || !e.observed || e.observed > now + hourMs || e.observed < now - 48 * hourMs) continue
          putWeather.run(e.id, Math.floor(e.observed / hourMs), e.observed, e.temp ?? null, e.humidity ?? null, e.rain ?? null, e.wind ?? null)
        }
      })
    },
    countFetch(feed:string, day:string, ok:boolean) { putFetch.run(feed, day, Number(ok), Number(!ok)) },
    levels(stations:string[], from:string, to:string):Record<string, Levels> {
      return Object.fromEntries(stations.map(id =>
        [id, Object.fromEntries((someLevels.all(id, from, to) as {day:string; cm:number}[]).map(r => [r.day, r.cm]))]))
    },
    // Copia única de archivo.json, el formato anterior. Solo se usa si la base está vacía.
    importArchive(saved:{levels?:Record<string, Levels>; predictions?:Prediction[]}|undefined, now:number) {
      if (!saved?.levels || !Array.isArray(saved.predictions)) return false
      if (db.prepare('SELECT 1 FROM levels LIMIT 1').get() || db.prepare('SELECT 1 FROM predictions LIMIT 1').get()) return false
      saveLevels(Object.entries(saved.levels).flatMap(([station, days]) => Object.entries(days).map(([day, cm]) => ({station, day, cm}))), now)
      savePredictions(saved.predictions.map(p => ({...p, published:true})), 'archivo.json', now)
      return true
    },
    // Compara cada predicción ya vencida con la medición y con suponer que el nivel no cambia.
    scores(today:string) {
      return db.prepare(`SELECT p.port, p.days, p.published, COUNT(*) AS cases, SUM(r.cm BETWEEN p.low AND p.high) AS hits,
          AVG(ABS(r.cm-p.cm)) AS error, AVG(ABS(r.cm-b.cm)) AS naive
        FROM predictions p JOIN levels r ON r.station=p.port AND r.day=p.day JOIN levels b ON b.station=p.port AND b.day=p.base
        WHERE p.day<=? GROUP BY p.port, p.days, p.published ORDER BY p.port, p.days`).all(today) as Score[]
    },
    bulletinScores(today:string) {
      return db.prepare(`SELECT b.port, CAST(julianday(b.day)-julianday(b.issued) AS INTEGER) AS days, COUNT(*) AS cases,
          SUM(ABS(r.cm-b.cm)<=b.margin) AS hits, AVG(ABS(r.cm-b.cm)) AS error, AVG(ABS(r.cm-b.observed)) AS naive
        FROM bulletins b JOIN levels r ON r.station=b.port AND r.day=b.day
        WHERE b.day<=? GROUP BY b.port, days ORDER BY b.port, days`).all(today) as BulletinScore[]
    },
    fetches(from:string) {
      return db.prepare('SELECT feed, SUM(ok) AS ok, SUM(failed) AS failed FROM fetches WHERE day>=? GROUP BY feed ORDER BY feed')
        .all(from) as {feed:string; ok:number; failed:number}[]
    },
    count(table:'levels'|'corrections'|'predictions'|'bulletins'|'weather') {
      return (db.prepare('SELECT COUNT(*) AS n FROM ' + table).get() as {n:number}).n
    },
    // Copia coherente aunque haya escrituras. Se arma aparte y reemplaza a la anterior solo cuando está completa.
    async copyTo(target:string) {
      const draft = target + '.tmp'
      await rm(draft, {force:true})
      await backup(db, draft)
      await chmod(draft, 0o600)
      await rename(draft, target)
    },
    close() { db.close() }
  }
}

export const databaseFile = (folder:string) => join(folder, 'cauce.db')
export const backupFile = (folder:string) => join(folder, 'cauce-respaldo.db')

// Si la base está dañada se aparta sin borrarla y se sigue con el último respaldo.
// Si el disco no sirve, el panel funciona igual con una base en memoria.
export async function startStore(folder:string):Promise<{store:Store; durable:boolean}> {
  const file = databaseFile(folder)
  const open = async () => { const store = openStore(file); await chmod(file, 0o600); return {store, durable:true} }
  try { return await open() } catch { console.error('No se pudo abrir la base') }
  try {
    const aside = file + '.danada-' + Date.now()
    await rename(file, aside)
    await rename(file + '-journal', aside + '-journal').catch(() => {})
    await copyFile(backupFile(folder), file).then(() => console.warn('Se recuperó el último respaldo'), () => {})
    return await open()
  } catch { console.error('Se sigue sin guardar en disco') }
  return {store:openStore(':memory:'), durable:false}
}
