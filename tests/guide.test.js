import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { guideFacts } from '../tools/guide-facts.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const guide = readFileSync(join(ROOT, 'docs', 'user-guide.md'), 'utf8')
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const market = JSON.parse(readFileSync(join(ROOT, 'market.config.json'), 'utf8'))
const readme = readFileSync(join(ROOT, 'README.md'), 'utf8')
const facts = guideFacts()

const SECTIONS = [
  '打开与第一次查询', '第一步：选拍摄日期', '第二步：选目的地与出发地', '第三步：选目标类型',
  '点「开始计划」之后', '读结果列表', '展开便签', '画面模拟', '微信小程序版本', '常见问题',
]

test('用户手册：10 个流程章节齐全且按顺序编号', () => {
  SECTIONS.forEach((title, index) => {
    const heading = `## ${index + 1}. ${title}`
    assert.ok(guide.includes(heading), `缺少章节：${heading}`)
  })
  assert.ok(guide.startsWith('# 星野计划 · 用户手册'), '一级标题应为「星野计划 · 用户手册」')
})

test('用户手册：配图存在、被引用且 alt 不为空', () => {
  const links = [...guide.matchAll(/!\[([^\]]*)\]\((images\/[^)]+\.(?:png|jpg))\)/gu)]
  assert.ok(links.length >= 12, `配图至少 12 张，实际 ${links.length}`)
  for (const [, alt, rel] of links) {
    assert.ok(alt.trim().length > 0, `${rel} 的 alt 不能为空`)
    const file = join(ROOT, 'docs', rel)
    assert.ok(existsSync(file), `缺图：${rel}（先跑 node tools/make-guide-images.mjs）`)
    const size = statSync(file).size
    assert.ok(size > 5 * 1024, `${rel} 只有 ${size} 字节，像是渲染失败`)
    assert.ok(size < 900 * 1024, `${rel} 有 ${Math.round(size / 1024)} KB，太大了`)
  }
  for (const need of ['01-overview', '02-panel-date-place', '07-type-menu', '04-results', '05-note', '06-note-scores', '07-sim-meteor', '10-sim-fullscreen', '11-map-search', 'mini-qr']) {
    assert.ok(links.some((x) => x[2].includes(need)), '缺核心配图 ' + need)
  }
})

test('用户手册：数字与数据一致', () => {
  assert.ok(guide.includes(`${facts.sites.total} 个`), `站点数应为 ${facts.sites.total}`)
  assert.ok(guide.includes(`${facts.sites.provinces} 个省级行政区`), `省级数应为 ${facts.sites.provinces}`)
  assert.ok(guide.includes(`${facts.targets.total} 个`), `目标数应为 ${facts.targets.total}`)
  assert.ok(guide.includes(`${facts.targets.deepsky}（星系`), `深空数应为 ${facts.targets.deepsky}`)
  for (const [label, count] of Object.entries(facts.targets.bySubtype)) {
    assert.ok(guide.includes(`${label} ${count}`), `深空细分 ${label} 应为 ${count}`)
  }
  assert.ok(guide.includes(`${facts.comets.total} 颗`), `彗星数应为 ${facts.comets.total}`)
  assert.ok(guide.includes(`${facts.sky.stars} 颗亮星`), `亮星数应为 ${facts.sky.stars}`)
  assert.ok(guide.includes(`${facts.sky.constellations} 个星座`), `星座数应为 ${facts.sky.constellations}`)
  assert.ok(guide.includes(`${facts.sky.milkywayLevels} 级银河`), `银河等值线应为 ${facts.sky.milkywayLevels} 级`)
})

test('用户手册：16 类目标与四个分组齐全', () => {
  for (const group of facts.types.groups) {
    assert.ok(guide.includes(group.label), `缺少分组 ${group.label}`)
    for (const type of group.types) assert.ok(guide.includes(type), `缺少类型 ${type}`)
  }
})

test('用户手册：画面模拟包含控件、全屏与各题材说明', () => {
  for (const k of ['播放/暂停', '进度条', '坐标系', '跟踪', '星座名', '全屏', '查看不同时刻', '地平系坐标', '赤道系坐标', '视野角度']) {
    assert.ok(guide.includes(k), '画面模拟缺 ' + k)
  }
  assert.ok(guide.includes('最佳时段前后各扩展 6 个小时'), '时间轴范围说明')
  assert.ok(guide.includes('不要移动'), '地图选点操作说明')
})

test('介绍文本：中英都在 200 字符以内，且 package.json 与市场配置一致', () => {
  assert.ok(pkg.description.length <= 200, `package.json description ${pkg.description.length} 字符`)
  assert.ok(market.description.zh.length <= 200, `市场中文描述 ${market.description.zh.length} 字`)
  assert.ok(market.description.en.length <= 200, `市场英文描述 ${market.description.en.length} 字符`)
  assert.equal(pkg.description, market.description.zh, 'package.json 与 market.config.json 的中文描述应一字不差')
  assert.ok(readme.includes(pkg.description), 'README 首段应引用同一句介绍')
  assert.ok(readme.includes('docs/user-guide.md'), 'README 要链接到用户指南')
})

test('更新总览：分类齐全且包含最新版本', () => {
  const file = join(ROOT, 'docs', 'updates.md')
  assert.ok(existsSync(file), '缺 docs/updates.md')
  const md = readFileSync(file, 'utf8')
  assert.ok(md.includes('0.4.37'), '应包含最新 0.4.37')
  for (const h of ['## 1. 数据与星表', '## 2. 检索与评分', '## 3. 地点搜索', '## 4. 结果与详情', '## 5. 画面模拟', '## 6. 小程序与交互', '## 7. 工程与发布', '## 版本时间线']) {
    assert.ok(md.includes(h), '缺章节 ' + h)
  }
})

test('网页手册页：生成 guide.html 且包含流程章节', () => {
  const file = join(ROOT, 'lib', 'data', 'guide.html')
  assert.ok(existsSync(file), '缺 lib/data/guide.html（先跑 node tools/build-guide-html.mjs）')
  const html = readFileSync(file, 'utf8')
  assert.ok(html.includes('星野计划'), '手册页应含标题')
  for (const t of SECTIONS.slice(0, 4)) assert.ok(html.includes(t), '手册页缺章节 ' + t)
})

test('发布包：guide.html 必须随包发布', () => {
  assert.ok(pkg.files.includes('lib/data/*.html'), 'package.json files 需包含 lib/data/*.html')
})

test('更新总览：版本时间线完整且无重复', () => {
  const md = readFileSync(join(ROOT, 'docs', 'updates.md'), 'utf8')
  for (const v of ['0.1.1', '0.4.19', '0.4.20', '0.4.30', '0.4.33', '0.4.34']) {
    assert.ok(md.includes(v), '缺少版本 ' + v)
  }
  const rows = [...md.matchAll(/^\| (\d+\.\d+\.\d+) \|/gmu)].map((m) => m[1])
  assert.equal(new Set(rows).size, rows.length, '版本时间线有重复版本号')
  assert.ok(rows.length >= 50, '版本行数不足：' + rows.length)
})

test('文档：数量措辞统一为推荐地点', () => {
  for (const f of ['README.md', 'docs/user-guide.md', 'docs/miniprogram.md']) {
    const s = readFileSync(join(ROOT, f), 'utf8')
    assert.ok(!/305 个站点|305 站|站点库 \*\*305/.test(s), f + ' 仍有旧站点措辞')
  }
})
