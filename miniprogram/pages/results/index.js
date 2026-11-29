function tagOf(item) {
  if (!item) return '摄影知识'
  if (item.tag) return item.tag
  return item.kind === 'hot' ? '近期天象' : '摄影知识'
}

const api = require('../../utils/api')
const { buildFeed, shuffle } = require('../../utils/tips')
const { weatherText, km } = require('../../utils/format')

Page({
  data: {
    loading: true,
    feed: [],
    feedIndex: 0,
    feedItem: {},
    feedTag: '',
    fading: false,
    error: '',
    items: [],
    page: 1,
    pageSize: 20,
    total: 0,
    pages: 1,
    poolText: '',
    elapsed: 0,
    paramDate: '',
    paramSite: '',
    paramType: '',
  },

  startFeed() {
    const meta = (getApp().globalData || {}).meta
    const feed = shuffle(buildFeed(meta))
    if (!feed.length) return
    this.setData({ feed, feedIndex: 0, feedItem: feed[0], feedTag: feed[0].tag || tagOf(feed[0]) })
    clearInterval(this.feedTimer)
    this.feedTimer = setInterval(() => this.nextFeed(), 10000)
  },

  nextFeed() {
    if (!this.data.feed.length) return
    this.setData({ fading: true })
    clearTimeout(this.fadeTimer)
    this.fadeTimer = setTimeout(() => {
      const next = (this.data.feedIndex + 1) % this.data.feed.length
      this.setData({ feedIndex: next, feedItem: this.data.feed[next], feedTag: this.data.feed[next].tag || tagOf(this.data.feed[next]), fading: false })
    }, 200)
  },

  /** 把本次查询条件压成三行小字（加载页展示） */
  fillParams() {
    const query = (getApp().globalData || {}).query || {}
    const meta = (getApp().globalData || {}).meta
    const d1 = query.dateStart || ''
    const d2 = query.dateEnd || ''
    const date = d1 && d2 && d1 !== d2 ? d1 + ' ~ ' + d2 : (d1 || d2 || '—')
    let site = query.siteName || ''
    if (!site && query.location) {
      const hit = ((meta && meta.sites) || []).find((s) => s.id === query.location)
      site = hit ? hit.name : query.location
    }
    if (!site && query.siteLat != null && query.siteLon != null) {
      site = '自定义点 ' + Number(query.siteLat).toFixed(3) + ', ' + Number(query.siteLon).toFixed(3)
    }
    if (!site && query.province) site = query.province
    if (!site && query.region) site = query.region
    if (!site) site = '全部地点'
    const types = (meta && meta.eventTypes) || []
    const t = types.find((x) => x.id === query.eventType)
    const type = t ? t.label : (query.eventType === 'any' ? '不限' : (query.eventType || '不限'))
    this.setData({ paramDate: date, paramSite: site, paramType: type })
  },

  onLoad() {
    this.startFeed()
    const query = getApp().globalData.query
    if (!query) {
      this.setData({ loading: false, error: '没有查询条件，请先回到查询页设置' })
      return
    }
    this.query = { ...query }
    this.fillParams()
    // 翻页缓存：命中后不再调云函数（云端也有整份结果缓存）
    this.pageCache = new Map()
    const app = getApp()
    if (!app.globalData.meta) {
      api.meta().then((meta) => { app.globalData.meta = meta; this.fillParams(); this.startFeed() }).catch(() => {})
    }
    this.load(1)
  },

  onUnload() {
    if (this.timer) { clearInterval(this.timer); this.timer = null }
    clearInterval(this.feedTimer)
    clearTimeout(this.fadeTimer)
  },

  onPullDownRefresh() {
    if (this.pageCache) this.pageCache.clear()
    this.load(1, { force: true }).then(() => wx.stopPullDownRefresh())
  },

  /** 把云端返回的一页渲染出来 */
  applyResult(result, page) {
    const pagination = result.pagination || {}
    const pages = pagination.totalPages || pagination.pages || 1
    const items = (result.ranked || []).map((item, index) => ({
      key: `${page}-${index}`,
      rank: item.rank,
      medal: item.rank === 1 ? '🥇' : item.rank === 2 ? '🥈' : item.rank === 3 ? '🥉' : '',
      score: item.score,
      targetName: item.target.name,
      typeLabel: item.target.typeLabel || item.target.type,
      siteName: item.site.name,
      siteMeta: `${item.site.province || ''} · B${item.site.bortle}`,
      date: item.date,
      window: `${item.window.startShort} → ${item.window.endShort}`,
      altMax: item.geometry.altMax,
      direction: item.geometry.directionAtMax || item.geometry.direction,
      distance: km(item.distanceKm),
      weather: weatherText(item.weather),
      raw: item,
    }))
    this.setData({
      loading: false,
      error: '',
      items,
      page: pagination.page || page,
      total: pagination.total || items.length,
      pages,
      poolText: result.poolSize
        ? `候选 ${result.poolSize.candidates} 条 · 评估站点 ${result.poolSize.sites} 个`
        : '',
    })
  },

  load(page, options = {}) {
    const cached = !options.force && this.pageCache && this.pageCache.get(page)
    if (cached) {
      this.applyResult(cached, page)
      return Promise.resolve()
    }
    this.setData({ loading: true, error: '', elapsed: 0 })
    if (this.timer) clearInterval(this.timer)
    const startedAt = Date.now()
    this.timer = setInterval(() => {
      this.setData({ elapsed: Math.round((Date.now() - startedAt) / 1000) })
    }, 1000)
    const done = () => {
      if (this.timer) { clearInterval(this.timer); this.timer = null }
    }
    return api.search({ ...this.query, page, pageSize: this.data.pageSize })
      .then((result) => {
        if (!result.ok) {
          this.setData({ loading: false, error: result.message || result.error || '查询失败' })
          return
        }
        if (this.pageCache) this.pageCache.set(page, result)
        this.applyResult(result, page)
      })
      .catch((error) => this.setData({ loading: false, error: error.message }))
      .then(done, done)
  },

  openNote(e) {
    const index = Number(e.currentTarget.dataset.index)
    const item = this.data.items[index]
    if (!item) return
    // 便签改为独立页面：canvas 在普通页面里才会正常跟随滚动
    getApp().globalData.notePayload = { item: item.raw, query: this.query }
    wx.navigateTo({ url: '/pages/note/index' })
  },

  prevPage() {
    if (this.data.page <= 1) return
    this.load(this.data.page - 1)
    wx.pageScrollTo({ scrollTop: 0, duration: 200 })
  },

  nextPage() {
    if (this.data.page >= this.data.pages) return
    this.load(this.data.page + 1)
    wx.pageScrollTo({ scrollTop: 0, duration: 200 })
  },

  backToSearch() {
    wx.navigateBack()
  },
})
