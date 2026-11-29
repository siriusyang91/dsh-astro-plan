/**
 * 地点搜索：本地站点 / 省市 / 地标 + OpenStreetMap Photon + Open-Meteo 兜底。
 *
 * 实测：Photon 能覆盖山峰、湖泊、垭口、营地等小地名（太子尖、冷嘎措、西湖）；
 * Open-Meteo（GeoNames）只适合城市/村镇兜底，且中文同名村庄较多，故排在最后。
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const API = 'https://geocoding-api.open-meteo.com/v1/search'
const PHOTON = 'https://photon.komoot.io/api'
const CACHE_TTL_MS = 10 * 60 * 1000
const cache = new Map() // key -> { at, results }

const HERE = dirname(fileURLToPath(import.meta.url))
const LANDMARKS = (() => {
  try {
    const raw = JSON.parse(readFileSync(join(HERE, 'data', 'landmarks.json'), 'utf8'))
    return Array.isArray(raw.landmarks) ? raw.landmarks : []
  } catch {
    return []
  }
})()

const KIND_LABELS = {
  peak: '山峰',
  saddle: '垭口',
  lake: '湖泊',
  water: '水域',
  camp_site: '营地',
  viewpoint: '观景点',
  attraction: '景点',
  museum: '博物馆',
  monument: '纪念地',
  castle: '古建',
  ruins: '遗址',
  village: '村落',
  hamlet: '村落',
  town: '城镇',
  city: '城市',
  river: '河流',
  stream: '溪流',
  waterfall: '瀑布',
  forest: '森林',
  wood: '林地',
  glacier: '冰川',
  beach: '海滩',
  island: '海岛',
  islet: '海岛',
  ridge: '山脊',
  valley: '山谷',
  park: '公园',
  nature_reserve: '保护区',
}

export function resetGeocodeCache() {
  cache.clear()
}

/** 去掉「景区 / 风景名胜区 / 公园」等后缀，便于命中本地地标 */
function normalizeQuery(query) {
  return String(query ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/(风景名胜区|风景区|景区|国家森林公园|森林公园|公园)$/u, '')
    .trim()
}

function weight(text, q) {
  if (!text || !q) return 0
  if (text === q) return 4
  if (text.startsWith(q) || q.startsWith(text)) return 3
  if (text.includes(q) || q.includes(text)) return 2
  return 0
}

function landmarkScore(item, q) {
  let score = Math.max(weight(item.name, q), ...(item.aliases || []).map((a) => weight(a, q)))
  if (item.city && (q === item.city + item.name || q === item.city + (item.aliases?.[0] || ''))) score = Math.max(score, 4)
  if (item.province && q.startsWith(item.province)) score = Math.max(score, 3)
  return score
}

/** 本地命中：站点、省市、地标。 */
export function localPlaces(query, { sites = [], provinces = [], cities = {}, landmarks = LANDMARKS } = {}) {
  const q = normalizeQuery(query)
  if (!q) return []
  const out = []
  for (const site of sites) {
    const score = Math.max(weight(site.name, q), weight(site.id, q))
    if (score) out.push({ name: site.name, sub: `${site.province ?? ''} · 站点`, lat: site.lat, lon: site.lon, source: 'site', score, id: site.id })
  }
  for (const item of landmarks) {
    const score = landmarkScore(item, q)
    if (!score) continue
    out.push({
      name: item.name,
      sub: [item.province, item.city, item.kind].filter(Boolean).join(' · ') || '地标',
      lat: item.lat,
      lon: item.lon,
      source: 'landmark',
      score,
      kind: item.kind,
    })
  }
  const provinceEntries = Array.isArray(provinces)
    ? provinces.map((item) => [typeof item === 'string' ? item : item.name, item.center ?? null])
    : Object.entries(provinces ?? {}).map(([name, box]) => [
      name,
      Array.isArray(box) && box.length >= 5 ? [Math.round((box[3] + box[4]) / 2 * 100) / 100, Math.round((box[1] + box[2]) / 2 * 100) / 100] : null,
    ])
  for (const [name, center] of provinceEntries) {
    if (!name) continue
    const score = weight(name, q)
    if (score) out.push({ name, sub: '省级行政区', lat: center?.[1] ?? null, lon: center?.[0] ?? null, source: 'province', score })
  }
  for (const [name, coord] of Object.entries(cities ?? {})) {
    const score = Math.max(weight(name, q), weight(`${name}市`, q))
    if (score && Array.isArray(coord)) out.push({ name, sub: '城市', lat: coord[0], lon: coord[1], source: 'city', score })
  }
  out.sort((a, b) => b.score - a.score || a.name.length - b.name.length)
  return dedupe(out).slice(0, 6)
}

function dedupe(list) {
  const seen = new Set()
  const out = []
  for (const item of list) {
    if (item.lat == null || item.lon == null) { out.push(item); continue }
    const key = `${Number(item.lat).toFixed(3)},${Number(item.lon).toFixed(3)}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }
  return out
}

function inChina(lat, lon, country) {
  if (/中国|China/i.test(String(country || ''))) return true
  return lon >= 73 && lon <= 135 && lat >= 3 && lat <= 54
}

function kindLabel(props) {
  const key = props.osm_key || props.osm_value
  const value = props.osm_value
  if (value && KIND_LABELS[value]) return KIND_LABELS[value]
  if (key && KIND_LABELS[key]) return KIND_LABELS[key]
  if (props.type && KIND_LABELS[props.type]) return KIND_LABELS[props.type]
  return '地点'
}

/** 解析 Photon GeoJSON（导出便于单测） */
export function __parsePhoton(json, query = '') {
  const q = normalizeQuery(query)
  const features = Array.isArray(json?.features) ? json.features : []
  const out = []
  for (const f of features) {
    const p = f?.properties || {}
    const c = f?.geometry?.coordinates
    if (!Array.isArray(c) || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) continue
    const lat = c[1]
    const lon = c[0]
    if (!inChina(lat, lon, p.country)) continue
    const name = String(p.name || p.street || '').trim()
    if (!name) continue
    const score = weight(name, q) || 1
    out.push({
      name,
      sub: [p.state, p.city || p.county, kindLabel(p)].filter(Boolean).join(' · ') || '地点',
      lat: Math.round(lat * 1e6) / 1e6,
      lon: Math.round(lon * 1e6) / 1e6,
      source: 'osm',
      score,
      kind: kindLabel(p),
    })
  }
  return dedupe(out).sort((a, b) => b.score - a.score).slice(0, 8)
}

/** Photon 搜索；失败返回 []，不抛错。 */
export async function photonPlaces(query, { timeoutMs = 8000 } = {}) {
  const q = normalizeQuery(query)
  if (!q) return []
  const key = 'p:' + q
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.results
  const url = `${PHOTON}?q=${encodeURIComponent(q)}&limit=8`
  const headers = { accept: 'application/json', 'user-agent': 'dsh-astro-plan/0.4.30 (+https://github.com/SiriusYANG91/dsh-astro-plan)' }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const res = await fetch(url, { headers, signal: controller.signal })
      if (!res.ok) throw new Error('HTTP ' + res.status)
      const json = await res.json()
      const results = __parsePhoton(json, q)
      cache.set(key, { at: Date.now(), results })
      return results
    } catch {
      if (attempt === 1) {
        cache.set(key, { at: Date.now(), results: [] })
        return []
      }
    } finally {
      clearTimeout(timer)
    }
  }
  return []
}

/** 远端地名搜索（Open-Meteo/GeoNames 兜底）。失败返回 []，不抛。 */
export async function remotePlaces(query, { timeoutMs = 4000 } = {}) {
  const q = normalizeQuery(query)
  if (!q) return []
  const key = 'g:' + q
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.results
  const url = `${API}?name=${encodeURIComponent(q)}&count=6&language=zh&format=json`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'dsh-astro-plan/0.4.30' }, signal: controller.signal })
    if (!res.ok) throw new Error('HTTP ' + res.status)
    const json = await res.json()
    const results = (json?.results ?? [])
      .filter((item) => Number.isFinite(item.latitude) && Number.isFinite(item.longitude))
      .map((item) => ({
        name: item.name,
        sub: [item.admin1, item.country].filter(Boolean).join(' · ') || '地名',
        lat: item.latitude,
        lon: item.longitude,
        source: 'geonames',
        score: 1,
      }))
    cache.set(key, { at: Date.now(), results })
    return results
  } catch {
    cache.set(key, { at: Date.now(), results: [] })
    return []
  } finally {
    clearTimeout(timer)
  }
}

/** 合并：本地优先；本地精确命中直接返回；否则 Photon，最后 GeoNames 兜底。 */
export async function searchPlaces(query, options = {}) {
  const q = normalizeQuery(query)
  if (!q) return []
  const local = localPlaces(q, options)
  const exact = local.some((x) => (x.score ?? 0) >= 4)
  if (options.localOnly || exact) return dedupe(local).slice(0, 8)
  const osm = await photonPlaces(q, { timeoutMs: options.timeoutMs })
  let out = [...local, ...osm]
  if (osm.length < 3) out = out.concat(await remotePlaces(q, { timeoutMs: options.timeoutMs }))
  return dedupe(out).slice(0, 8)
}
