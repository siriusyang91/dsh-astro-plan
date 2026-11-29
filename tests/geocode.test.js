import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { localPlaces, searchPlaces, __parsePhoton } from '../lib/geocode.js'
import * as catalog from '../lib/catalog.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

function options() {
  return { sites: catalog.SITES, provinces: catalog.PROVINCES, cities: catalog.CITIES }
}

test('地点搜索：本地地标命中常见地点', async () => {
  const cases = [
    ['西湖', '西湖', 30.246, 120.143],
    ['杭州西湖', '西湖', 30.246, 120.143],
    ['西湖景区', '西湖', 30.246, 120.143],
    ['外滩', '外滩', 31.235, 121.488],
    ['太子尖', '太子尖', 30.176, 118.900],
    ['冷嘎措', '冷嘎措', 29.651, 101.680],
  ]
  for (const [q, name, lat, lon] of cases) {
    const r = await searchPlaces(q, { ...options(), localOnly: true })
    assert.ok(r.length > 0, q + ' 应有结果')
    assert.equal(r[0].name, name, q + ' 首条应为 ' + name)
    assert.ok(Math.abs(r[0].lat - lat) < 0.05 && Math.abs(r[0].lon - lon) < 0.05, q + ' 坐标不对：' + r[0].lat + ',' + r[0].lon)
  }
})

test('地点搜索：站点优先于远端', () => {
  const r = localPlaces('冷湖', options())
  assert.equal(r[0].name, '冷湖俄博梁')
  assert.equal(r[0].source, 'site')
})

test('地点搜索：地标库坐标均在中国范围且名称唯一', () => {
  const raw = JSON.parse(readFileSync(join(ROOT, 'lib', 'data', 'landmarks.json'), 'utf8'))
  const names = new Set()
  for (const item of raw.landmarks) {
    assert.ok(item.name && !names.has(item.name), '重复或空名称：' + item.name)
    names.add(item.name)
    assert.ok(item.lon >= 73 && item.lon <= 135, item.name + ' 经度越界')
    assert.ok(item.lat >= 3 && item.lat <= 54, item.name + ' 纬度越界')
  }
})

test('Photon 解析：中国过滤、类型映射与经纬度顺序', () => {
  const json = {
    features: [
      { properties: { name: '太子尖', state: '浙江省', city: '杭州市', country: '中国', osm_key: 'natural', osm_value: 'peak' }, geometry: { coordinates: [118.8997, 30.1756] } },
      { properties: { name: '西湖', state: '浙江省', city: '杭州市', country: '中国', osm_key: 'water', osm_value: 'lake' }, geometry: { coordinates: [120.1431, 30.246] } },
      { properties: { name: '西湖', state: '山梨県', country: '日本', osm_key: 'water', osm_value: 'lake' }, geometry: { coordinates: [138.6854, 35.4985] } },
    ],
  }
  const out = __parsePhoton(json, '太子尖')
  assert.equal(out[0].name, '太子尖')
  assert.equal(out[0].lat, 30.1756)
  assert.equal(out[0].lon, 118.8997)
  assert.ok(out[0].sub.includes('山峰'))
  assert.ok(!out.some((x) => x.name === '西湖' && x.lat > 35), '国外结果应被过滤')
})

test('地点搜索：Photon 不可用时返回本地结果且不抛错', async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = async () => { throw new Error('offline') }
  try {
    const r = await searchPlaces('一个不存在的小村子', options())
    assert.ok(Array.isArray(r))
  } finally {
    globalThis.fetch = realFetch
  }
})
