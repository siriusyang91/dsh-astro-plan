import test from 'node:test'
import assert from 'node:assert/strict'

import { forecastCoverage, weatherCoverage, weatherBeyond7, weatherAvailable } from '../lib/weather.js'

test('天气：7 天以上仍可尝试取数，并标注仅供参考', () => {
  const now = new Date('2026-11-30T12:00:00+08:00')
  const cov = weatherCoverage(now)
  const ext = forecastCoverage(now)
  assert.ok(ext.to > cov.to, '扩展窗口应更长')
  const tenDays = new Date(now.getTime() + 10 * 86400000).toISOString().slice(0, 10)
  assert.equal(weatherBeyond7(tenDays, now), true)
  assert.equal(weatherAvailable(tenDays, now), true, '10 天内仍可尝试取数')
})
