import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { parseCoord, formatCoord, formatDms } from '../lib/coord.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)

test('coord：网页版与小程序的经纬度解析必须一致', () => {
  // 小程序 utils 是 CommonJS，但本仓库 package.json 是 type:module，
  // 直接 require 会被当成 ESM；这里按 CJS 语义就地求值。
  const source = readFileSync(join(ROOT, 'miniprogram', 'utils', 'coord.js'), 'utf8')
  const sandbox = { exports: {} }
  new Function('module', 'exports', source)(sandbox, sandbox.exports)
  const mp = sandbox.exports
  const samples = ['39.9042', '116.4074', '39°54′15″N', '116°24′27″E', '39 54 15 N', '39:54:15', '39.9 S', '116 W', '95', 'abc', '39°61′00″']
  for (const text of samples) {
    for (const kind of ['lat', 'lon']) {
      assert.equal(mp.parseCoord(text, kind), parseCoord(text, kind), `${text} / ${kind} 两端应一致`)
    }
  }
  assert.equal(mp.formatCoord(39.9042), formatCoord(39.9042))
  assert.equal(mp.formatDms(39.9042, 'lat'), formatDms(39.9042, 'lat'))
})

test('coord：角分秒与小数互转', () => {
  assert.equal(parseCoord('39°54′15″N', 'lat'), 39.904167)
  assert.equal(formatCoord(parseCoord('116°24′27″E', 'lon')), '116.407500')
  assert.match(formatDms(39.9042, 'lat'), /^39°54′\d+″N$/u)
  assert.match(formatDms(-118.5, 'lon'), /^118°30′0″W$/u)
})

test('云函数：meta / search / bortle / night 与非法 action', async () => {
  const fn = require(join(ROOT, 'cloud', 'astroPlan', 'index.js'))
  const meta = await fn.main({ action: 'meta' })
  assert.equal(meta.ok, true)
  assert.ok(meta.stats.total >= 173)
  assert.ok(meta.eventTypes.length >= 10)

  const search = await fn.main({
    action: 'search',
    opts: { eventType: 'meteor', dateStart: '2026-12-14', dateEnd: '2026-12-14', pageSize: 2, siteLimit: 6 },
  })
  assert.equal(search.ok, true)
  assert.ok(search.ranked.length >= 1)
  assert.equal(search.ranked[0].target.type, 'meteor')
  assert.equal(search.ranked[0].site.id.length > 0, true)

  const bortle = await fn.main({ action: 'bortle', lat: 31.2304, lon: 121.4737 })
  assert.equal(bortle.ok, true)
  assert.ok(bortle.bortle >= 8, '上海市中心应 ≥B8')

  const night = await fn.main({ action: 'night', siteLat: 38.737, siteLon: 93.332, date: '2026-12-14' })
  assert.equal(night.ok, true)
  assert.equal(night.site.custom, true)

  const bad = await fn.main({ action: 'nope' })
  assert.equal(bad.ok, false)
  assert.equal(bad.error, 'bad_action')
})

test('云函数运行时：产物存在、未过期、体积受控', () => {
  const runtime = join(ROOT, 'cloud', 'astroPlan', 'runtime')
  assert.ok(existsSync(join(runtime, 'app.mjs')), '缺少 runtime/app.mjs')
  assert.ok(existsSync(join(runtime, 'planner.js')), '缺少 runtime/planner.js')
  assert.ok(existsSync(join(runtime, 'data', 'targets.json')), '缺少运行时数据')
  const stamp = JSON.parse(readFileSync(join(runtime, 'VERSION.json'), 'utf8'))
  assert.ok(stamp.libHash && stamp.builtAt, 'VERSION.json 应记录 libHash 与构建时间')
  const pkg = JSON.parse(readFileSync(join(runtime, 'package.json'), 'utf8'))
  assert.equal(pkg.type, 'module', 'runtime 需要 ESM')
  const entry = readFileSync(join(ROOT, 'cloud', 'astroPlan', 'package.json'), 'utf8')
  assert.ok(!JSON.parse(entry).type, '云函数入口目录必须是 CommonJS')
})

test('小程序工程：页面与组件文件齐全', () => {
  const app = JSON.parse(readFileSync(join(ROOT, 'miniprogram', 'app.json'), 'utf8'))
  assert.deepEqual(app.pages, ['pages/splash/index', 'pages/note/index', 'pages/search/index', 'pages/results/index', 'pages/map/index', 'pages/manual/index'])
  for (const page of app.pages) {
    for (const ext of ['js', 'wxml', 'json']) {
      assert.ok(existsSync(join(ROOT, 'miniprogram', `${page}.${ext}`)), `缺少 ${page}.${ext}`)
    }
  }
  for (const ext of ['js', 'wxml', 'wxss', 'json']) {
    assert.ok(existsSync(join(ROOT, 'miniprogram', 'components', 'sky-canvas', `index.${ext}`)), `天球组件缺少 index.${ext}`)
  }
  assert.ok(!existsSync(join(ROOT, 'miniprogram', 'components', 'note-sheet')), '便签弹层组件应已删除（改为独立页面）')
  const project = JSON.parse(readFileSync(join(ROOT, 'project.config.json'), 'utf8'))
  assert.equal(project.compileType, 'miniprogram')
  assert.equal(project.miniprogramRoot, 'miniprogram/')
  assert.equal(project.cloudfunctionRoot, 'cloud/')
  assert.equal(project.appid, 'wx4b10ca10c39f00ab', 'AppID 应已填好')
})

test('小程序：npm 包不包含小程序与云函数源码（避免插件包膨胀）', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  for (const pattern of pkg.files) {
    assert.ok(!pattern.startsWith('miniprogram'), 'files 不应包含 miniprogram')
    assert.ok(!pattern.startsWith('cloud'), 'files 不应包含 cloud')
  }
})

/** 极简 WXML 校验：标签配对 + 自定义组件必须在 usingComponents 里声明。 */
function checkWxml(source, file) {
  const BUILTIN_HYPHEN = new Set(['scroll-view', 'picker-view', 'picker-view-column', 'swiper-item', 'cover-view',
    'cover-image', 'movable-view', 'movable-area', 'rich-text', 'web-view', 'functional-page-navigator',
    'official-account', 'open-data', 'live-player', 'live-pusher', 'live-pusher', 'video', 'camera', 'ad',
    'page-meta', 'navigation-bar', 'match-media', 'root-portal', 'share-element', 'voip-room'])
  const stack = []
  const tagRe = /<(\/?)([a-zA-Z][-\w]*)([^>]*?)(\/?)>/gu
  let match = tagRe.exec(source)
  while (match) {
    const [, closing, name, attrs, selfClose] = match
    const tag = name.toLowerCase()
    if (closing) {
      const top = stack.pop()
      assert.equal(top, tag, `${file}: </${tag}> 与 <${top ?? '?'}> 不配对`)
    } else if (!selfClose && !attrs.endsWith('/')) {
      stack.push(tag)
    }
    match = tagRe.exec(source)
  }
  assert.deepEqual(stack, [], `${file}: 有未闭合的标签 ${stack.join(', ')}`)
  return BUILTIN_HYPHEN
}

test('小程序 WXML：标签配对 + 自定义组件已声明（开发者工具会报这类错）', () => {
  const app = JSON.parse(readFileSync(join(ROOT, 'miniprogram', 'app.json'), 'utf8'))
  const files = app.pages.map((page) => `${page}.wxml`)
  files.push('components/sky-canvas/index.wxml')
  for (const rel of files) {
    const file = join(ROOT, 'miniprogram', rel)
    const source = readFileSync(file, 'utf8')
    checkWxml(source, rel)

    // 找出用到的自定义组件
    const builtin = checkWxml(source, rel)
    const used = new Set()
    for (const m of source.matchAll(/<([a-z][a-z0-9]*-[a-z0-9-]+)[\s/>]/gu)) {
      if (!builtin.has(m[1])) used.add(m[1])
    }
    if (!used.size) continue
    const jsonPath = join(ROOT, 'miniprogram', rel.replace(/\.wxml$/u, '.json'))
    const conf = JSON.parse(readFileSync(jsonPath, 'utf8'))
    for (const tag of used) {
      assert.ok(conf.usingComponents && conf.usingComponents[tag],
        `${rel} 用了 <${tag}> 但 ${rel.replace(/\.wxml$/u, '.json')} 没声明 usingComponents`)
    }
  }
})

test('小程序页面脚本：能在 stub 环境里加载（无语法/顶层引用错误）', () => {
  const vm = require('node:vm')
  const path = require('node:path')

  function resolveSpec(fromFile, spec) {
    if (!spec.startsWith('.')) return spec
    let target = path.join(path.dirname(fromFile), spec)
    if (!target.endsWith('.js')) target += '.js'
    return target
  }

  function loadCjs(file, globals) {
    const module = { exports: {} }
    const sandbox = {
      module,
      exports: module.exports,
      console,
      require: (spec) => loadCjs(resolveSpec(file, spec), globals),
      ...globals,
    }
    vm.runInNewContext(readFileSync(file, 'utf8'), sandbox, { filename: file })
    return module.exports
  }

  const app = JSON.parse(readFileSync(join(ROOT, 'miniprogram', 'app.json'), 'utf8'))
  const pages = app.pages.concat(['components/sky-canvas/index'])
  for (const page of pages) {
    const file = join(ROOT, 'miniprogram', `${page}.js`)
    const captured = []
    const globals = {
      Page: (config) => captured.push(config),
      Component: (config) => captured.push(config),
      getApp: () => ({ globalData: { meta: null, query: null, pickedPoint: null, cloudEnv: 'x' } }),
      wx: {
        cloud: { init() {}, callFunction() {} },
        getLocation() {}, showToast() {}, showLoading() {}, hideLoading() {},
        navigateTo() {}, navigateBack() {}, stopPullDownRefresh() {},
        createSelectorQuery() { return { in() { return this }, select() { return this }, fields() { return this }, exec() {} } },
        getWindowInfo() { return { pixelRatio: 2 } },
      },
    }
    loadCjs(file, globals)
    assert.equal(captured.length, 1, `${page}.js 应调用一次 Page/Component`)
  }
})

test('云函数：超时与内存配置、天气预算已压到 2.5 秒', () => {
  const conf = JSON.parse(readFileSync(join(ROOT, 'cloud', 'astroPlan', 'config.json'), 'utf8'))
  assert.equal(conf.timeout, 60, 'config.json 应声明 60 秒超时（控制台仍以此为准）')
  const app = readFileSync(join(ROOT, 'cloud', 'astroPlan', 'runtime', 'app.mjs'), 'utf8')
  assert.ok(app.includes('setWeatherBudget(2500)'), '云函数里天气预算应为 2.5 秒')
})

test('小程序端：超时只提示「查询超时」', () => {
  const src = readFileSync(join(ROOT, 'miniprogram', 'utils', 'api.js'), 'utf8')
  assert.ok(src.includes('-504003'), '应识别超时错误码')
  assert.ok(src.includes("reject(new Error('查询超时'))"), '文案应只有「查询超时」')
  assert.ok(!src.includes('超时时间'), '不应提示去改控制台超时时间')
})

test('开屏页：首页是 splash，1 秒后跳查询页', () => {
  const app = JSON.parse(readFileSync(join(ROOT, 'miniprogram', 'app.json'), 'utf8'))
  assert.equal(app.pages[0], 'pages/splash/index', 'splash 必须是首个页面')
  assert.equal(app.window.navigationBarTitleText, '星野计划', '全局标题不应带 byline')
  const js = readFileSync(join(ROOT, 'miniprogram', 'pages', 'splash', 'index.js'), 'utf8')
  assert.match(js, /setTimeout\([\s\S]*?, 1000\)/u, '开屏应 1 秒后跳转')
  assert.ok(js.includes("wx.redirectTo({ url: '/pages/search/index' })"), '应跳转到查询页')
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'splash', 'index.wxml'), 'utf8')
  assert.ok(wxml.includes('/assets/splash.jpg'), '开屏应使用附件图')
  assert.ok(wxml.includes('欢迎使用星野计划'), '开屏应显示欢迎语')
})

test('标题：导航栏不带 byline', () => {
  const app = JSON.parse(readFileSync(join(ROOT, 'miniprogram', 'app.json'), 'utf8'))
  assert.equal(app.window.navigationBarTitleText, '星野计划')
  for (const page of ['pages/search/index.json', 'pages/results/index.json', 'pages/map/index.json', 'pages/splash/index.json', 'pages/note/index.json']) {
    const conf = JSON.parse(readFileSync(join(ROOT, 'miniprogram', page), 'utf8'))
    assert.ok(!/© Sirius YANG/u.test(conf.navigationBarTitleText || ''), page + ' 标题不应带 byline')
  }
})

test('筛选条件：按网页版分为三组', () => {
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.wxml'), 'utf8')
  for (const title of ['拍摄日期', '目的地及出发地', '拍摄目标']) {
    assert.ok(wxml.includes(title), `缺少分组「${title}」`)
  }
  const js = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.js'), 'utf8')
  assert.ok(js.includes('onReset'), '应有重置按钮逻辑')
})

test('便签：右侧列不越界（可收缩 + 可换行）', () => {
  const css = readFileSync(join(ROOT, 'miniprogram', 'pages', 'note', 'index.wxss'), 'utf8')
  assert.match(css, /grid-template-columns:\s*170rpx minmax\(0, 1fr\)/u, '两列布局应允许右列收缩')
  assert.ok(css.includes('min-width: 0'), '右列需要 min-width:0')
  assert.ok(css.includes('overflow-wrap: anywhere'), '长文本需要断行')
})

test('3D 天球：渲染模块可加载，云端 sim 接口可用', async () => {
  const source = readFileSync(join(ROOT, 'miniprogram', 'utils', 'skyrender.js'), 'utf8')
  const sandbox = { exports: {} }
  new Function('module', 'exports', source)(sandbox, sandbox.exports)
  assert.equal(typeof sandbox.exports.skyRender, 'function', 'skyrender 应导出 skyRender')

  // 用真 sim 数据喂给渲染函数：假 ctx 全 noop，不应抛错
  const { search } = await import('../lib/planner.js')
  const result = await search({ eventType: 'milkyway', dateStart: '2026-12-14', dateEnd: '2026-12-14', pageSize: 1, withSim: true })
  const sim = result.ranked[0].sim
  const { meta } = await import('../lib/planner.js')
  const noop = () => {}
  const ctx = {
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    fillRect: noop, strokeRect: noop, fillText: noop, beginPath: noop, closePath: noop,
    moveTo: noop, lineTo: noop, arc: noop, fill: noop, stroke: noop, save: noop, restore: noop,
    clip: noop, setLineDash: noop, rect: noop, measureText: () => ({ width: 10 }),
    translate: noop, scale: noop, rotate: noop,
  }
  assert.doesNotThrow(() => {
    sandbox.exports.skyRender(ctx, { sim, sky: meta().sky, camera: sim.camera, mode: 'altaz', w: 480, h: 270 }, 0)
  }, 'skyRender 在假 ctx 上不应抛错')

  const fn = require(join(ROOT, 'cloud', 'astroPlan', 'index.js'))
  const simResult = await fn.main({
    action: 'sim',
    opts: { eventType: 'milkyway', minAltitude: 0, maxBortle: 6 },
    siteId: 'lenghu',
    date: '2026-12-14',
    targetId: result.ranked[0].target.id,
  })
  assert.equal(simResult.ok, true, simResult.message || '')
  assert.ok(simResult.sim.frames.length > 0, '云端 sim 应返回帧')
  assert.ok(JSON.stringify(simResult.sim).length < 300 * 1024, 'sim 体积应小于 300 KB')
})

test('小程序：合规与交互修复都在位', () => {
  const app = JSON.parse(readFileSync(join(ROOT, 'miniprogram', 'app.json'), 'utf8'))
  assert.deepEqual(app.requiredPrivateInfos, ['getLocation', 'chooseLocation'], '需要声明定位与微信地图搜索用途')

  const results = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.js'), 'utf8')
  assert.ok(results.includes('pagination.totalPages'), '翻页要读 totalPages')
  assert.ok(!/wx\.setEnablePullDownRefresh\s*\(/u.test(results), '不存在该 API，不能再调用')
  assert.ok(!results.includes('sheetVisible'), '结果页不再有弹层状态')
  assert.ok(results.includes('pageScrollTo'), '翻页后回到顶部')

  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.wxml'), 'utf8')
  assert.ok(!wxml.includes('冷启动'), '加载文案不应再提冷启动')

  const notePage = readFileSync(join(ROOT, 'miniprogram', 'pages', 'note', 'index.js'), 'utf8')
  assert.ok(notePage.includes('notePayload'), '便签页从 globalData 取数据')
  assert.ok(notePage.includes('api.sim('), '便签页懒加载画面模拟')

  const sky = readFileSync(join(ROOT, 'miniprogram', 'components', 'sky-canvas', 'index.js'), 'utf8')
  assert.ok(sky.includes('this.camera.pitch + dy'), '单指纵向应能改俯仰')
  assert.ok(sky.includes('baseDist'), '双指缩放要有动态基准')
  assert.ok(/FOV_MIN = 5/u.test(sky) && /FOV_MAX = 180/u.test(sky), '缩放范围应对齐渲染器 5–180°')
  const skyWxml = readFileSync(join(ROOT, 'miniprogram', 'components', 'sky-canvas', 'index.wxml'), 'utf8')
  assert.ok(skyWxml.includes('catchtouchmove'), 'canvas 区域需要拦截页面滚动')
})

test('小程序：筛选页三组齐全且顺序为 目标/日期/地点', () => {
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.wxml'), 'utf8')
  const iTarget = wxml.indexOf('拍摄目标')
  const iDate = wxml.indexOf('拍摄日期')
  const iWhere = wxml.indexOf('目的地及出发地')
  assert.ok(iDate >= 0 && iWhere > iDate && iTarget > iWhere, '顺序应为 拍摄日期 → 目的地及出发地 → 拍摄目标')
})

test('文案：仓库里不再出现「18 类」，统一为「16 类拍摄目标」', () => {
  const files = ['README.md', 'docs/user-guide.md', 'package.json', 'market.config.json', 'miniprogram/pages/search/index.wxml']
  for (const rel of files) {
    const text = readFileSync(join(ROOT, rel), 'utf8')
    assert.ok(!/18\s*类/u.test(text), `${rel} 仍有「18 类」`)
  }
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  const market = JSON.parse(readFileSync(join(ROOT, 'market.config.json'), 'utf8'))
  assert.ok(pkg.description.includes('16 类拍摄目标'))
  assert.equal(pkg.description, market.description.zh)
  assert.ok(market.description.zh.includes('最长 5 年'))
})

test('网页版：拍摄目标分组在最前', () => {
  const src = readFileSync(join(ROOT, 'lib', 'webui.js'), 'utf8')
  const iTarget = src.indexOf('拍摄目标</div>')
  const iDate = src.indexOf('拍摄日期</div>')
  assert.ok(iTarget > 0 && iDate > iTarget, '拍摄目标应在拍摄日期之前')
})

test('翻页：云端 collectAll + 缓存切片，第 2 页不重算', async () => {
  const { search } = await import('../lib/planner.js')
  const base = { eventType: 'deepsky', dateStart: '2027-03-10', dateEnd: '2027-03-10', pageSize: 20, siteLimit: 3, maxBortle: 9, collectAll: true }
  const all = await search(base)
  assert.equal(all.all.length, all.pagination.total, 'collectAll 应返回完整列表')
  assert.equal(all.all[0].rank, 1)
  assert.equal(all.all[all.all.length - 1].rank, all.all.length, 'rank 应连续')

  const fn = require(join(ROOT, 'cloud', 'astroPlan', 'index.js'))
  const opts = { eventType: 'deepsky', dateStart: '2027-03-10', dateEnd: '2027-03-10', pageSize: 20, siteLimit: 3, maxBortle: 9 }
  const p1 = await fn.main({ action: 'search', opts: { ...opts, page: 1 } })
  const p2 = await fn.main({ action: 'search', opts: { ...opts, page: 2 } })
  assert.equal(p2.cached, true, '第 2 页应命中云端缓存')
  assert.equal(p2.ranked[0].rank, 21, '第 2 页首条 rank 应为 21')
  assert.equal(p1.ranked[0].rank, 1, '第 1 页首条 rank 应为 1')
  assert.equal(p2.ranked.length <= 20, true)
})

test('便签与查询页：弹层可点开、首页内容完整', () => {
  const splashCss = readFileSync(join(ROOT, 'miniprogram', 'pages', 'splash', 'index.wxss'), 'utf8')
  assert.ok(!/inset:/u.test(splashCss), '不要用 inset（部分安卓 WebView 不支持）')

  const results = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.wxml'), 'utf8')
  assert.ok(!results.includes('note-sheet'), '结果页不再内嵌弹层')
  assert.ok(results.includes('catchtap="openNote"'), '卡片上要有明确可点的「查看便签」')

  const search = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.wxml'), 'utf8')
  for (const label of ['拍摄目标', '拍摄日期', '目的地及出发地', '目标地区', '目标省份', '目标地点', '出发地点']) {
    assert.ok(search.includes(label), `查询页缺字段「${label}」`)
  }
  assert.ok(search.includes('multiSelector'), '拍摄目标应为两级筛选')
  assert.ok(!search.includes('全国 173 站'), '不应再有 173 站小字')
  assert.ok(!search.includes('波特尔越低越好'), '不应再有波特尔说明小字')
  assert.ok(search.includes('bindchanging'), '滑块应实时更新数字')
})

test('结果页：翻页优先用本地缓存', () => {
  const js = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.js'), 'utf8')
  assert.ok(js.includes('pageCache'), '应有页面级翻页缓存')
  assert.ok(js.includes('options.force'), '下拉刷新应强制重查')
})

test('app.json：定位权限声明齐全', () => {
  const app = JSON.parse(readFileSync(join(ROOT, 'miniprogram', 'app.json'), 'utf8'))
  assert.deepEqual(app.requiredPrivateInfos, ['getLocation', 'chooseLocation'])
  assert.ok(app.permission && app.permission['scope.userLocation'] && app.permission['scope.userLocation'].desc)
  assert.ok(app.permission['scope.userLocation'].desc.length <= 30, 'desc 不能超过 30 字')
})

test('小程序：不得调用不存在的 wx.setEnablePullDownRefresh', () => {
  const files = []
  const walk = (dir) => {
    for (const name of require('node:fs').readdirSync(dir)) {
      const abs = join(dir, name)
      const stat = require('node:fs').statSync(abs)
      if (stat.isDirectory()) walk(abs)
      else if (name.endsWith('.js')) files.push(abs)
    }
  }
  walk(join(ROOT, 'miniprogram'))
  for (const file of files) {
    const text = readFileSync(file, 'utf8')
    assert.ok(!/wx\.setEnablePullDownRefresh\s*\(/u.test(text), `${file} 调用了不存在的 API`)
  }
})

test('手势：单指同时改 yaw/pitch，双指捏合改 fov（第二根手指后到也生效）', () => {
  const vm = require('node:vm')
  const caught = []
  const sandbox = {
    module: { exports: {} },
    exports: {},
    console,
    require: () => ({ skyRender: () => {} }),
    Component: (config) => caught.push(config),
    wx: {},
  }
  const source = readFileSync(join(ROOT, 'miniprogram', 'components', 'sky-canvas', 'index.js'), 'utf8')
  vm.runInNewContext(source, sandbox, { filename: 'sky-canvas.js' })
  const def = caught[0]
  assert.ok(def, '应能加载 sky-canvas 组件')

  const inst = {
    data: { mode: 'altaz', ready: false, k: 0 },
    properties: { sim: null, sky: null },
    camera: { yaw: 180, pitch: 30, fov: 100 },
    setData(patch) { Object.assign(this.data, patch) },
    draw() {},
  }
  // 组件 methods 都挂到实例上（pinchDist 之类会被内部调用）
  for (const [name, fn] of Object.entries(def.methods)) inst[name] = fn.bind(inst)
  const call = (name, event) => inst[name](event)

  // 单指斜向拖动：yaw 与 pitch 都要变化
  call('onTouchStart', { touches: [{ clientX: 0, clientY: 0 }] })
  call('onTouchMove', { touches: [{ clientX: 12, clientY: 40 }] })
  assert.notEqual(inst.camera.yaw, 180, '横向拖动应改 yaw')
  assert.ok(inst.camera.pitch > 30, '纵向拖动应改 pitch')

  // 双指：先单指触摸，再两指进入（模拟第二根手指后到）
  inst.camera.fov = 100
  call('onTouchStart', { touches: [{ clientX: 0, clientY: 0 }] })
  call('onTouchMove', { touches: [{ clientX: 0, clientY: 0 }, { clientX: 100, clientY: 0 }] })
  call('onTouchMove', { touches: [{ clientX: 0, clientY: 0 }, { clientX: 200, clientY: 0 }] })
  assert.ok(Math.abs(inst.camera.fov - 50) < 1, `双指距离翻倍应让 fov 减半，实际 ${inst.camera.fov}`)

  // fov 边界与全屏/复位
  inst.camera.fov = 6
  inst.setFov(1)
  assert.equal(inst.camera.fov, 5, 'fov 不应低于 5°')
  inst.setFov(999)
  assert.equal(inst.camera.fov, 180, 'fov 不应超过 180°')
  assert.equal(typeof inst.toggleFullscreen, 'function', '应有全屏显示')
  assert.equal(typeof inst.reset, 'function')
})

test('两级筛选：分组变化时类型列重建', () => {
  const js = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.js'), 'utf8')
  assert.ok(js.includes('onTargetColumnChange'), '需要列变化联动')
  assert.ok(js.includes('targetColumns'), '需要两列数据')
  assert.ok(js.includes("'any'"), '默认应是不限')
  assert.ok(js.includes('eventType: this.data.eventType'), '查询应使用选中的 eventType')
})

test('地图页：小标点、单选、连线与预设地点按钮', () => {
  const js = readFileSync(join(ROOT, 'miniprogram', 'pages', 'map', 'index.js'), 'utf8')
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'map', 'index.wxml'), 'utf8')
  assert.ok(js.includes('width: active ? 12 : 6'), '站点标点应小（6/12px）')
  assert.ok(js.includes('width: 14'), '自定义点红标也应缩小（14px）')
  assert.ok(js.includes('bindmarkertap') || wxml.includes('bindmarkertap'), '需要 marker 点击事件')
  assert.ok(js.includes('buildMarkers(site.id)'), '选中时只保留一个高亮')
  assert.ok(js.includes('polyline') && wxml.includes('polyline="{{polyline}}"'), '需要有连线')
  assert.ok(js.includes('pickedMarker'), '需要有选中点标记')
  assert.ok(!js.includes('选择预设地点'), '不再有预设地点选择器')
  assert.ok(!js.includes('useNearestCity'), '不应再有北京按钮')
  assert.ok(wxml.includes('搜索任意地点'), '应有地点搜索按钮')
})

test('画面模拟：去掉缩放/俯仰按钮与双击说明，保留横屏与实时拖动', () => {
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'components', 'sky-canvas', 'index.wxml'), 'utf8')
  const js = readFileSync(join(ROOT, 'miniprogram', 'components', 'sky-canvas', 'index.js'), 'utf8')
  for (const handler of ['pitchUp', 'pitchDown', 'zoomIn', 'zoomOut']) {
    assert.ok(!wxml.includes(`bindtap="${handler}"`), `不应再有 ${handler} 按钮`)
    assert.ok(!js.includes(`${handler}(`), `应删除 ${handler} 方法`)
  }
  assert.ok(!wxml.includes('双击复位'), '不应再提示双击复位')
  assert.ok(wxml.includes('全屏显示'), '应有全屏显示按钮')
  assert.ok(wxml.includes('bindchanging="onSlide"'), '拖动进度条要实时重绘')
  assert.ok(js.includes('toggleFullscreen') && js.includes('onWindowResize'), '全屏与尺寸变化处理')
  const sky = readFileSync(join(ROOT, 'lib', 'skyview.js'), 'utf8')
  assert.ok(sky.includes("ctx.textAlign = 'right'") && sky.includes('W - 9 * S, H - 6 * S'), '最佳时段应在右下角')
})

test('结果页：加载文案为「计划中」且字号更大', () => {
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.wxml'), 'utf8')
  assert.ok(wxml.includes('计划中'), '加载文案应为计划中')
  assert.ok(!wxml.includes('正在计算'), '不应再显示正在计算')
  const css = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.wxss'), 'utf8')
  assert.ok(/\.loading \{[^}]*font-size: 30rpx/u.test(css), '加载文字应加大')
})

test('查询页：三张卡片有色差 class', () => {
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.wxml'), 'utf8')
  for (const cls of ['card-target', 'card-date', 'card-place']) {
    assert.ok(wxml.includes(cls), `缺少 ${cls}`)
  }
})

test('查询页：日期标签、页眉副标题同行、行间距放宽', () => {
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.wxml'), 'utf8')
  assert.ok(wxml.includes('开始日期') && wxml.includes('结束日期'), '日期要有标签')
  const heroLine = wxml.slice(wxml.indexOf('hero-line'), wxml.indexOf('hero-line') + 400)
  assert.ok(heroLine.includes('hero-title') && heroLine.includes('hero-sub'), 'byline 应与标题同行')
  assert.ok(!/class="hero"\s*>[\s\S]{0,120}<\/view>\s*<view class="hero-sub"/u.test(wxml), '不应再有独立一行的 byline')

  const css = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.wxss'), 'utf8')
  assert.match(css, /\.frow \{[^}]*padding: 10rpx 0/u, '行间距应放宽到 10rpx')
  assert.match(css, /\.card \{[^}]*margin-bottom: 14rpx/u, '卡片间距应放宽')

  const app = JSON.parse(readFileSync(join(ROOT, 'miniprogram', 'app.json'), 'utf8'))
  assert.equal(app.window.navigationBarTitleText, '星野计划', '导航栏标题不应再带 byline')
})

test('地图页：去掉预设选择、保留站点点选与搜索按钮', () => {
  const js = readFileSync(join(ROOT, 'miniprogram', 'pages', 'map', 'index.js'), 'utf8')
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'map', 'index.wxml'), 'utf8')
  assert.ok(!js.includes('preset'), '不应再有预设选择逻辑')
  assert.ok(!wxml.includes('preset-row') && !wxml.includes('onPresetChange'), '不应再有预设选择器')
  assert.ok(wxml.includes('搜索任意地点'), '应有搜索地点按钮')
  assert.ok(js.includes('wx.chooseLocation'), '直接进入微信地图搜索')
  assert.ok(js.includes('hemiText') && js.includes("'N' : 'S'") && js.includes("'E' : 'W'"), '经纬度要带 N/S/E/W')
})

test('查询页：去掉清除按钮、文案与按钮尺寸调整、自定义点可切回', () => {
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.wxml'), 'utf8')
  assert.ok(!wxml.includes('clearCustom'), '不应再有清除按钮')
  assert.ok(wxml.includes('拍摄目标高度角'), '高度角文案应改')
  assert.ok(wxml.includes('光污染波特尔指数'), '波特尔文案应改')
  assert.ok(!wxml.includes('disabled="{{custom}}"'), '目标地点不应被禁用')
  assert.ok(wxml.indexOf('reset-btn') < wxml.indexOf('search-btn'), '重置应在左、查询在右')

  const css = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.wxss'), 'utf8')
  assert.match(css, /\.reset-btn \{[^}]*flex: 0 0 180rpx/u, '重置按钮窄一些')
  assert.match(css, /\.reset-btn \{[^}]*font-size: 28rpx/u, '重置字号')
  assert.match(css, /\.search-btn \{[^}]*font-size: 28rpx/u, '开始计划字号与重置一致')
  assert.match(css, /\.search-btn \{[^}]*flex: 1/u, '查询按钮应更宽')

  const js = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.js'), 'utf8')
  assert.ok(!js.includes('clearCustom'), '处理函数也应移除')
})

test('出发地：查询页解析后传给地图页，地图优先用它', () => {
  const search = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.js'), 'utf8')
  assert.ok(search.includes('async openMap'), 'openMap 应先解析')
  assert.ok(search.includes('globalData.origin = origin'), '解析结果要缓存')
  assert.ok(search.includes('getApp().globalData.origin = origin || null'), '查询后也要缓存')

  const map = readFileSync(join(ROOT, 'miniprogram', 'pages', 'map', 'index.js'), 'utf8')
  const iOrigin = map.indexOf('g.origin &&')
  const iQuery = map.indexOf('query.originLat')
  assert.ok(iOrigin > 0 && iOrigin < iQuery, '应先读 globalData.origin')
  assert.ok(map.includes('已连线：出发地'), '有出发地时应提示已连线')
  assert.ok(map.includes('未设置出发地，不显示连线'), '无出发地时保留提示')
})

test('渲染器：hideHud 打开时不画内置 HUD', async () => {
  const { search, meta } = await import('../lib/planner.js')
  const r = await search({ eventType: 'milkyway', dateStart: '2026-12-14', dateEnd: '2026-12-14', pageSize: 1, withSim: true })
  const sim = r.ranked[0].sim
  const src = readFileSync(join(ROOT, 'miniprogram', 'utils', 'skyrender.js'), 'utf8')
  const sandbox = { exports: {} }
  new Function('module', 'exports', src)(sandbox, sandbox.exports)
  const calls = []
  const noop = () => {}
  const ctx = {
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    fillRect: noop, strokeRect: noop, beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop,
    arc: noop, fill: noop, stroke: noop, save: noop, restore: noop, clip: noop, setLineDash: noop,
    rect: noop, translate: noop, scale: noop, rotate: noop, measureText: () => ({ width: 10 }),
    fillText: (text) => calls.push(String(text)),
  }
  const view = { sim, sky: meta().sky, camera: sim.camera, mode: 'altaz', w: 480, h: 270 }
  sandbox.exports.skyRender(ctx, view, 0)
  const withHud = calls.filter((x) => x.includes('最佳时段')).length
  assert.ok(withHud > 0, '默认应画 HUD')
  calls.length = 0
  sandbox.exports.skyRender(ctx, { ...view, hideHud: true }, 0)
  assert.equal(calls.filter((x) => x.includes('最佳时段')).length, 0, 'hideHud 时不应画 HUD')
})

test('全屏布局：顶/底操作栏、信息区、长按与动画', () => {
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'components', 'sky-canvas', 'index.wxml'), 'utf8')
  const js = readFileSync(join(ROOT, 'miniprogram', 'components', 'sky-canvas', 'index.js'), 'utf8')
  const css = readFileSync(join(ROOT, 'miniprogram', 'components', 'sky-canvas', 'index.wxss'), 'utf8')

  assert.ok(wxml.includes('bindtap="onTap"'), '双击切换全屏（onTap 内判定）')
  assert.ok(wxml.includes('{{hud.modeLabel}}'), '坐标按钮显示当前坐标系')
  assert.ok(wxml.includes('toggleTracker'), '应有跟踪开关')
  assert.ok(!wxml.includes('地平坐标</view>'), '按钮不再显示坐标名')
  assert.ok(!wxml.includes('fs-top'), '全屏不再有顶部操作栏')
  assert.ok(wxml.includes('fs-bottom'), '全屏操作在底部')
  assert.ok(!wxml.includes('fs-info-top'), '全屏不再有顶部信息栏')
  assert.ok(wxml.includes('fs-info-bottom'), '参数在底部信息区')
  for (const word of ['高度角', '赤经', '最佳时段', '视野']) {
    assert.ok(wxml.includes(word), `信息区应含「${word}」`)
  }
  assert.ok(!js.includes('北纬'), 'HUD 数据不再含拍摄地经纬度')
  assert.ok(wxml.includes('bindchanging="onSlide"'), '进度条拖动实时')
  assert.ok(!wxml.includes('北纬'), '不应再显示拍摄地经纬度')
  assert.ok(js.includes('hideHud: this.data.fullscreen'), '全屏时隐藏 canvas HUD')
  assert.ok(js.includes('syncHud()') && js.includes('raText'), 'HUD 由组件同步')
  assert.ok(css.includes('zoomIn') && css.includes('zoomOut'), '应有缩放动画')
  const search = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.wxml'), 'utf8')
  assert.ok(search.includes('光污染波特尔指数'), '光污染文案已调整')
  const searchCss = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.wxss'), 'utf8')
  assert.ok(searchCss.includes('white-space: nowrap'), '标签不换行')
})

test('天气：不再展示逐时行与多源一致性', () => {
  const f = readFileSync(join(ROOT, 'miniprogram', 'utils', 'format.js'), 'utf8')
  assert.ok(!f.includes('w.hours'), '小程序便签不应再渲染逐时')
  assert.ok(!f.includes('多源一致性'), '已去掉多源一致性')
  const w = readFileSync(join(ROOT, 'lib', 'webui.js'), 'utf8')
  assert.ok(!w.includes('逐时云量'), '网页便签不应再渲染逐时')
  assert.ok(!w.includes('多源一致性'))
})

test('小程序：版本号、星座开关、间距与文案', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  const ver = readFileSync(join(ROOT, 'lib', 'version.js'), 'utf8')
  assert.ok(ver.includes(pkg.version), 'lib/version.js 应等于 package.json 版本')

  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.wxml'), 'utf8')
  assert.ok(wxml.includes('hero-ver') && wxml.includes('{{miniVersion}}'), '标题应显示小程序版本号')

  const note = readFileSync(join(ROOT, 'miniprogram', 'pages', 'note', 'index.wxml'), 'utf8')
  assert.ok(!note.includes('1–3 秒'), '加载文案不应再写约 1–3 秒')

  const css = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.wxss'), 'utf8')
  assert.match(css, /\.frow \{[^}]*gap: 2em/u, '标签与控件之间应留两个字符')

  const skyWxml = readFileSync(join(ROOT, 'miniprogram', 'components', 'sky-canvas', 'index.wxml'), 'utf8')
  assert.ok(skyWxml.includes('toggleConstellations'), '应有星座名开关')
  assert.ok(skyWxml.includes("key {{trackerOn ? 'on' : ''}}"), '跟踪开启时按钮变色')
})

test('小程序：预设点回首页带出省市、评分条、全屏五行与翻面', () => {
  const search = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.js'), 'utf8')
  assert.ok(search.includes('带出目标地区 / 省份 / 地点'), '预设点应联动省市')
  assert.ok(search.includes('const site = picked.siteId'), '按 siteId 反查站点')

  const fmt = readFileSync(join(ROOT, 'miniprogram', 'utils', 'format.js'), 'utf8')
  for (const label of ['数据源', '综合评分', '平均云量', '晴夜小时', '最佳 3h 窗口', '降水概率峰值', '最低温', '露点差', '最大风速', '能见度']) {
    assert.ok(fmt.includes(label), `天气缺少「${label}」`)
  }
  assert.ok(fmt.includes('buildGrades'), '应有评分条数据')

  const note = readFileSync(join(ROOT, 'miniprogram', 'pages', 'note', 'index.wxml'), 'utf8')
  assert.ok(note.includes('grade-bar') && note.includes('grade-fill'), '应有横向评分条')

  const sky = readFileSync(join(ROOT, 'miniprogram', 'components', 'sky-canvas', 'index.wxml'), 'utf8')
  const order = ['hud.time', 'hud.window', 'hud.altaz', 'hud.radec', 'hud.fov'].map((k) => sky.indexOf(k))
  assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])), '全屏信息应 5 行按序')
  assert.ok(sky.includes('{{hud.modeLabel}}'), '按钮显示当前坐标系')
  assert.ok(sky.includes("flipping === 'mode' ? 'flipping' : ''"), '坐标按钮应有翻面动画类')
  assert.ok(sky.includes("flipping === 'const' ? 'flipping' : ''"), '星座名按钮应有翻面动画类')
  assert.ok(sky.includes("flipping === 'track' ? 'flipping' : ''"), '跟踪按钮应有翻面动画类')
})

test('列表：前三名奖牌 + 目前所在地 + 包版本移除', () => {
  const noteWxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.wxml'), 'utf8')
  assert.ok(noteWxml.includes('{{item.medal}}'), '结果卡片应有奖牌')
  const results = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.js'), 'utf8')
  assert.ok(results.includes("item.rank === 1 ? '🥇'"), '第 1 名金牌')
  assert.ok(results.includes("item.rank === 2 ? '🥈'"), '第 2 名银牌')
  assert.ok(results.includes("item.rank === 3 ? '🥉'"), '第 3 名铜牌')

  const search = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.js'), 'utf8')
  assert.ok(search.includes("id: '__here__'"), '地点应有目前所在地')
  const hero = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.wxml'), 'utf8')
  assert.ok(!hero.includes('包 {{miniVersion}}'), '标题后不应有包版本')
  const css = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.wxss'), 'utf8')
  assert.match(css, /\.frow \{[^}]*grid-template-columns: max-content/u, '标签列应贴合文字')
  const canvas = readFileSync(join(ROOT, 'miniprogram', 'components', 'sky-canvas', 'index.js'), 'utf8')
  assert.ok(!canvas.includes('视角 视野角度'), '视野行不应再有视角前缀')
})

test('目标地点：目前所在地在四处列表都保留', () => {
  const js = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.js'), 'utf8')
  assert.match(js, /function siteOptions\(list\)/u, '应有统一的站点列表构造函数')
  const literal = (js.match(/label: '全部推荐地点'/g) || []).length
  assert.equal(literal, 1, '只有 siteOptions 里应有该选项')
  const idxHere = js.indexOf("label: '目前所在地'")
  const idxAll = js.indexOf("label: '全部推荐地点'")
  assert.ok(idxHere >= 0 && idxHere < idxAll, '目前所在地应排在全部推荐地点之前')
  assert.ok(js.includes("label: '目前所在地'"), '含目前所在地')
  assert.ok(js.includes('siteOptions(sites)') && js.includes('siteOptions([])'), '各处都用 helper')

  const client = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  assert.ok(client.includes("{ value: '__here__', label: '目前所在地' }"), 'Tab 下拉含目前所在地')
  const view = readFileSync(join(ROOT, 'lib', 'mapview.js'), 'utf8')
  assert.ok(view.includes('setOrigin: function'), '地图应支持补设出发地')
  const web = readFileSync(join(ROOT, 'lib', 'webui.js'), 'utf8')
  assert.ok(web.includes('mapView.setOrigin'), '打开地图时应对无出发地做定位兜底')
})

test('选点：索引按 siteOptions 计算，两个滑块等长', () => {
  const js = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.js'), 'utf8')
  assert.ok(!js.includes("[{ id: '' }].concat(sites)"), '不得再用旧列表算索引')
  assert.ok(js.includes('options.findIndex((s) => s.id === id)'), '按 siteOptions 结果取索引')
  assert.ok(js.includes('options.findIndex((s) => s.id === site.id)'), '地图返回预设点同样按 options 取索引')

  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.wxml'), 'utf8')
  assert.equal((wxml.match(/frow slider-row/g) || []).length, 2, '两个滑块行都要有 slider-row')
  const css = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.wxss'), 'utf8')
  assert.match(css, /\.frow\.slider-row \{[^}]*grid-template-columns: 232rpx/u, '滑块列宽固定，长度一致')
})

test('小程序：加载页轮播、目前所在地默认、光圈文案', () => {
  const tips = readFileSync(join(ROOT, 'miniprogram', 'utils', 'tips.js'), 'utf8')
  const mod = { exports: {} }
  new Function('module', 'exports', tips)(mod, mod.exports)
  const tipsMod = mod.exports
  assert.ok(tipsMod.KNOWLEDGE.length >= 12, '知识库至少 12 条')
  for (const k of tipsMod.KNOWLEDGE) assert.ok(k.text.length >= 30, '每条知识 ≥30 字：' + k.title)
  assert.ok(tipsMod.MINI_TIPS.length >= 12, '使用提示至少 12 条')
  for (const t of tipsMod.MINI_TIPS) assert.ok(Array.from(t.text).length >= 20, '使用提示 ≥20 字：' + t.title)
  const titles = tipsMod.MINI_TIPS.map((t) => t.title)
  assert.equal(new Set(titles).size, titles.length, '每条使用提示标题应互不相同')
  for (const t of titles) assert.ok(t.trim().length > 0, '标题不能为空')
  const redTip = tipsMod.MINI_TIPS.find((t) => t.title.includes('红色'))
  assert.ok(redTip && /预设站点/.test(redTip.text) && /自定义/.test(redTip.text), '第 6 条应说明红色预设站点与自定义点')
  assert.ok(tips.includes("tag: '使用提示'"), '使用提示标签')
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.wxml'), 'utf8')
  assert.ok(wxml.includes('class="loading">计划中') && wxml.includes('feed'), '加载页含单行状态与轮播')
  assert.ok(wxml.includes('fade-in'), '过渡类由数据驱动')
  const css = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.wxss'), 'utf8')
  assert.ok(css.includes('.feed.fade-out') && css.includes('.feed-bar.hot'), '轮播背景与淡入淡出')
  assert.ok(!wxml.includes('feed-dots'), '不应有进度点')
  const js = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.js'), 'utf8')
  assert.ok(js.includes('setInterval(() => this.nextFeed(), 10000)'), '10 秒切换')
  assert.ok(js.includes('clearInterval(this.feedTimer)'), '离开清理定时器')
  const search = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.js'), 'utf8')
  assert.ok(search.includes('siteIndex: 0'), '默认目前所在地（列表第 1 项）')
  assert.ok(search.includes('applyRegion(0, true)'), '保持选中项')
})

test('加载页与焦距显示：随机轮播、单 mm、HUD 黄色标签', () => {
  const tips = readFileSync(join(ROOT, 'miniprogram', 'utils', 'tips.js'), 'utf8')
  assert.ok(tips.includes('function shuffle'), '轮播应随机')
  const results = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.js'), 'utf8')
  assert.ok(results.includes('shuffle(buildFeed(meta))'), '构建后洗牌')

  const fmt = readFileSync(join(ROOT, 'miniprogram', 'utils', 'format.js'), 'utf8')
  assert.ok(fmt.includes('function withMm'), '应有 withMm')
  assert.ok(!/\$\{params\.ffFocal\} mm/.test(fmt), '不应再直接拼 mm')
  const mm = /function withMm\(value\) \{([\s\S]*?)\n\}/.exec(fmt)
  assert.ok(mm && /\/mm\$\/[a-z]*\.test\(s\)/u.test(mm[1]), '已带 mm 不再追加')

  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.wxml'), 'utf8')
  assert.ok(wxml.includes('class="loading">计划中'), '状态行恢复单行')
  assert.ok(!wxml.includes('feed-dots'), '无进度点')

  const hud = readFileSync(join(ROOT, 'miniprogram', 'components', 'sky-canvas', 'index.wxml'), 'utf8')
  assert.ok((hud.match(/fs-key/g) || []).length >= 5, '五行标签都用 fs-key')
  const css = readFileSync(join(ROOT, 'miniprogram', 'components', 'sky-canvas', 'index.wxss'), 'utf8')
  assert.ok(css.includes('.fs-key { color: #ffd479'), '标签为黄色')
})

test('小程序：轮播合并使用提示、HUD 两列左对齐', () => {
  const tips = readFileSync(join(ROOT, 'miniprogram', 'utils', 'tips.js'), 'utf8')
  assert.ok(!tips.includes("kind: 'news'") && tips.includes("tag: '使用提示'"), '使用提示进入轮播且标签独立')
  const css = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.wxss'), 'utf8')
  assert.ok(css.includes('.feed-bar.tip'), '提示类型条颜色')
  const hudCss = readFileSync(join(ROOT, 'miniprogram', 'components', 'sky-canvas', 'index.wxss'), 'utf8')
  assert.ok(hudCss.includes('width: 150rpx') && hudCss.includes('text-align: left'), 'HUD 标签列固定宽度并左对齐')
})

test('小程序：加载页固定位置与字号', () => {
  const app = readFileSync(join(ROOT, 'miniprogram', 'app.js'), 'utf8')
  assert.ok(app.includes("miniVersion: '1.1.33'"), '包版本 1.1.33')
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.wxml'), 'utf8')
  assert.ok(wxml.includes('loading-wrap'), '加载块容器')
  const css = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.wxss'), 'utf8')
  assert.match(css, /\.loading \{[^}]*position: absolute[^}]*top: 29%/u, '计划中固定在中上')
  assert.match(css, /\.feed-block \{[^}]*top: 52%/u, '轮播固定在下半页')
  assert.ok(css.includes('font-size: 42rpx'), '计划中字号更大')
})

test('小程序：目标类型标签、加载页固定位置与天文动态', () => {
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.wxml'), 'utf8')
  assert.ok(wxml.includes('<text class="flabel">目标类型</text>'), '首页标签应为目标类型')
  const tips = readFileSync(join(ROOT, 'miniprogram', 'utils', 'tips.js'), 'utf8')
  assert.ok(tips.includes("tag: '使用提示'") && !tips.includes('天文动态'), '标签改为使用提示')
  const results = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.wxml'), 'utf8')
  assert.ok(results.includes('feed-tag') && results.includes('feed-block'), '轮播类型标签独立显示')
  const css = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.wxss'), 'utf8')
  assert.match(css, /\.loading \{[^}]*position: absolute[^}]*top: 29%/u, '计划中固定在中上')
  assert.match(css, /\.feed-block \{[^}]*top: 52%/u, '轮播固定在下半页')
})

test('小程序：推荐度明细去重且含总分', () => {
  const fmt = readFileSync(join(ROOT, 'miniprogram', 'utils', 'format.js'), 'utf8')
  assert.equal((fmt.match(/title: '推荐度明细'/g) || []).length, 0, '分节里不再重复推荐度明细')
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'note', 'index.wxml'), 'utf8')
  assert.equal((wxml.match(/推荐度明细/g) || []).length, 1, '只保留一个推荐度明细')
  assert.ok(wxml.includes('总分 {{score}} 分'), '标题带总分')
  assert.ok(wxml.includes('grade-bar'), '仍是评分条版本')
})

test('小程序：使用手册页与入口', () => {
  const app = JSON.parse(readFileSync(join(ROOT, 'miniprogram', 'app.json'), 'utf8'))
  assert.ok(app.pages.includes('pages/manual/index'), '应注册手册页')
  assert.ok(app.requiredPrivateInfos.includes('chooseLocation'), '微信地图搜索需要 chooseLocation 声明')
  const search = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.wxml'), 'utf8')
  assert.ok(search.includes('manual-fab') && search.includes('openManual'), '首页右下角应有帮助图标')
  const js = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.js'), 'utf8')
  assert.ok(js.includes("'/pages/manual/index'"), '图标应跳转手册页')
  const manual = readFileSync(join(ROOT, 'miniprogram', 'pages', 'manual', 'index.js'), 'utf8')
  for (const s of ['选拍摄日期', '选目的地与出发地', '选目标类型', '画面模拟', '常见问题']) {
    assert.ok(manual.includes(s), '手册缺步骤：' + s)
  }
  assert.ok(manual.includes('最佳时段前后各扩展 6 个小时'), '时间轴说明')
  assert.ok(!manual.includes('9. 地图选点与地点搜索'), '地图选点应合并到第二步')
  assert.ok(manual.includes('直接进入微信地图搜索'), '第二步应说明微信地图搜索')
})

test('小程序：地图页支持搜索任意地点', () => {
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'map', 'index.wxml'), 'utf8')
  const js = readFileSync(join(ROOT, 'miniprogram', 'pages', 'map', 'index.js'), 'utf8')
  assert.ok(wxml.includes('onSearchPlace') && wxml.includes('搜索任意地点'), '地图页搜索按钮')
  assert.ok(js.includes('wx.chooseLocation'), '应直接打开微信地图搜索')
  assert.ok(js.includes('extra.name ? extra.name'), '搜索结果应显示地点名')
  assert.ok(js.includes('scale: 12'), '选中后应放大定位')
})

test('小程序手册：文案调整', () => {
  const js = readFileSync(join(ROOT, 'miniprogram', 'pages', 'manual', 'index.js'), 'utf8')
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'manual', 'index.wxml'), 'utf8')
  assert.ok(!js.includes('周末出门'), '不再保留周末出行建议')
  assert.ok(js.includes('在 Deepseek Harness 安装 dsh-astro-dsh 插件，可获得网页版星野计划功能。'), '常见问题应含网页版入口说明')
  assert.ok(wxml.includes('© Sirius YANG'), '页脚版权')
})

test('小程序：日期卡提示与地名带入', () => {
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.wxml'), 'utf8')
  assert.ok(!wxml.includes('跨度上限 5 年'), '日期卡不再显示跨度提示')
  const js = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.js'), 'utf8')
  assert.ok(js.includes('opts.siteName = this.data.custom.name'), '自定义点应带地名')
})

test('小程序：自定义地点显示在目标地点并带经纬度', () => {
  const js = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.js'), 'utf8')
  assert.ok(js.includes('__custom__'), '地点列表应有自定义项')
  assert.ok(js.includes('function customLabel'), '应拼接名称与经纬度')
  assert.ok(js.includes('options.length - 1'), 'siteIndex 应指向自定义项')
  assert.ok(js.includes('opts.siteName = this.data.custom.name'), '查询应带地名')
})

test('小程序手册：打开小节的小字与数据规模', () => {
  const js = readFileSync(join(ROOT, 'miniprogram', 'pages', 'manual', 'index.js'), 'utf8')
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'manual', 'index.wxml'), 'utf8')
  const css = readFileSync(join(ROOT, 'miniprogram', 'pages', 'manual', 'index.wxss'), 'utf8')
  assert.ok(!js.includes('右上角显示当前版本号'), '删除版本号说明')
  assert.ok(js.includes('如果你是第一次使用这个小程序，不用把所有条件都改一遍'), '首次使用句子')
  assert.ok(js.includes('305 个推荐地点、282 个目标'), '数据规模说明')
  assert.ok(wxml.includes('item.small') && css.includes('.small {'), '小字渲染')
})

test('小程序：加载页显示查询参数并放大状态字', () => {
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.wxml'), 'utf8')
  const css = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.wxss'), 'utf8')
  const js = readFileSync(join(ROOT, 'miniprogram', 'pages', 'results', 'index.js'), 'utf8')
  assert.ok(wxml.includes('loading-params'), '参数块')
  assert.ok(js.includes('fillParams'), '参数计算')
  assert.match(css, /\.loading-params \{[^}]*font-size: 22rpx/u, '参数小字')
  assert.match(css, /\.loading \{[^}]*font-size: 42rpx/u, '状态字更大')
})

test('小程序手册：小字前缀、副标题与红色站点文案', () => {
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'manual', 'index.wxml'), 'utf8')
  const js = readFileSync(join(ROOT, 'miniprogram', 'pages', 'manual', 'index.js'), 'utf8')
  assert.ok(wxml.includes('· {{s}}'), '小字带点前缀')
  assert.ok(wxml.includes('从零开始规划一次星空拍摄'), '副标题')
  assert.ok(js.includes('红色标记是预设的站点，可直接点击选择'), '红色站点说明')
})

test('小程序：长按三个卡片恢复默认', () => {
  const wxml = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.wxml'), 'utf8')
  const js = readFileSync(join(ROOT, 'miniprogram', 'pages', 'search', 'index.js'), 'utf8')
  for (const h of ['resetDates', 'resetPlace', 'resetTarget']) {
    assert.ok(wxml.includes('bindlongpress="' + h + '"'), '绑定 ' + h)
    assert.ok(js.includes(h + '()'), '实现 ' + h)
  }
  assert.ok(js.includes("wx.showToast({ title: '日期已恢复默认'"), '日期提示')
})
