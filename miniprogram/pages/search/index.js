const api = require('../../utils/api')
const { today } = require('../../utils/format')

const HERE = '@here'

function siteOptions(list) {
  return [{ id: '__here__', label: '目前所在地' }, { id: '', label: '全部推荐地点' }].concat(list || [])
}

/** 自定义点：名称 + 经纬度 */
function customLabel(custom) {
  if (!custom) return ''
  const name = custom.name || '自定义点'
  return `${name}（${Number(custom.lat).toFixed(3)}, ${Number(custom.lon).toFixed(3)}）`
}

Page({
  data: {
    loading: true,
    miniVersion: getApp().globalData.miniVersion || '',
    error: '',
    targetGroups: [{ label: '不限', types: [{ id: 'any', label: '不限' }] }],
    targetColumns: [['不限'], ['不限']],
    targetIndex: [0, 0],
    targetLabel: '不限',
    eventType: 'any',
    regions: ['全国'],
    regionIndex: 0,
    provinces: [{ name: '', label: '全部省份' }],
    provinceIndex: 0,
    sites: siteOptions([]),
    siteIndex: 0,
    d1: today(0),
    d2: today(6),
    minAlt: 0,
    bortle: 6,
    origins: [{ name: '', label: '不计算距离' }, { name: HERE, label: '目前所在地' }],
    originIndex: 1,
    originLabel: '目前所在地',
    custom: null,
    customLabel: '',
  },

  openManual() {
    wx.navigateTo({ url: '/pages/manual/index' })
  },

  onLoad() {
    this.loadMeta()
  },

  onShow() {
    const app = getApp()
    const picked = app.globalData.pickedPoint
    if (picked) {
      app.globalData.pickedPoint = null
      const site = picked.siteId ? (this.meta.sites || []).find((s) => s.id === picked.siteId) : null
      if (site) {
        // 预设站点：带出目标地区 / 省份 / 地点
        const regionIndex = Math.max(0, this.data.regions.indexOf(site.region))
        const provinces = (this.meta.provinces || [])
          .filter((p) => !site.region || site.region === '全国' || p.region === site.region)
          .map((p) => ({ name: p.name, label: p.name }))
        const list = [{ name: '', label: '全部省份' }].concat(provinces)
        const provinceIndex = Math.max(0, list.findIndex((p) => p.name === site.province))
        const sites = (this.meta.sites || [])
          .filter((s) => s.region === site.region && s.province === site.province)
          .sort((a, b) => a.bortle - b.bortle)
          .map((s) => ({ id: s.id, label: `${s.name}（B${s.bortle}）` }))
        const options = siteOptions(sites)
        const siteIndex = Math.max(0, options.findIndex((s) => s.id === site.id))
        this.setData({
          custom: null,
          customLabel: '',
          regionIndex,
          provinces: list,
          provinceIndex,
          sites: options,
          siteIndex,
        })
        return
      }
      // 自定义点：重置地区/省份
      this.setData({
        custom: picked,
        customLabel: customLabel(picked),
        regionIndex: 0,
        provinceIndex: 0,
      })
      if (this.meta) this.applyRegion(0)
    }
  },

  loadMeta() {
    api.meta()
      .then((meta) => {
        const regions = ['全国'].concat(meta.regions || [])
        const origins = [{ name: '', label: '不计算距离' }, { name: HERE, label: '目前所在地' }]
          .concat((meta.cities || []).map((c) => ({ name: c.name, label: c.name })))
        this.meta = meta
        getApp().globalData.meta = meta
        const allTypes = meta.eventTypes || []
        const groupDefs = meta.eventTypeGroups || []
        const targetGroups = [{
          label: '不限',
          types: allTypes.filter((t) => t.id === 'any').length
            ? allTypes.filter((t) => t.id === 'any')
            : [{ id: 'any', label: '不限' }],
        }]
        for (const group of groupDefs) {
          const types = allTypes.filter((t) => t.group === group.id)
          if (types.length) targetGroups.push({ label: group.label, types })
        }
        this.setData({
          loading: false,
          version: meta.version || '',
          targetGroups,
          targetColumns: [targetGroups.map((g) => g.label), targetGroups[0].types.map((t) => t.label)],
          regions,
          origins,
        })
        this.applyRegion(0, true)
        this.setData({ siteIndex: 0 })
      })
      .catch((error) => this.setData({ loading: false, error: error.message }))
  },

  /** 地区 → 省份列表；选地区后省份/地点清零 */
  applyRegion(regionIndex, keepSite) {
    const region = this.data.regions[regionIndex]
    const provinces = (this.meta.provinces || [])
      .filter((p) => !region || region === '全国' || p.region === region)
      .map((p) => ({ name: p.name, label: p.name }))
    this.setData({
      regionIndex,
      provinces: [{ name: '', label: '全部省份' }].concat(provinces),
      provinceIndex: 0,
    })
    this.applyProvince(0)
  },

  /** 省份 → 地点列表 */
  applyProvince(provinceIndex, keepSite) {
    const region = this.data.regions[this.data.regionIndex]
    const province = this.data.provinces[provinceIndex].name
    const sites = (this.meta.sites || [])
      .filter((s) => {
        if (region && region !== '全国' && s.region !== region) return false
        if (province && s.province !== province) return false
        return true
      })
      .sort((a, b) => a.bortle - b.bortle)
      .map((s) => ({ id: s.id, label: `${s.name}（B${s.bortle}）` }))
    let options = siteOptions(sites)
    if (this.data.custom) options = options.concat([{ id: '__custom__', label: customLabel(this.data.custom) }])
    const data = {
      provinceIndex,
      sites: options,
    }
    if (!keepSite) data.siteIndex = this.data.custom ? options.length - 1 : 0
    this.setData(data)
  },

  /** 两级筛选：滚动第一列（分组）时重建第二列（类型） */
  onTargetColumnChange(e) {
    const column = Number(e.detail.column)
    const value = Number(e.detail.value)
    if (column !== 0) {
      const index = this.data.targetIndex.slice()
      index[1] = value
      this.setData({ targetIndex: index })
      return
    }
    const groups = this.data.targetGroups
    const types = (groups[value] || groups[0]).types.map((t) => t.label)
    this.setData({
      targetColumns: [groups.map((g) => g.label), types],
      targetIndex: [value, 0],
    })
  },

  onTargetChange(e) {
    const value = e.detail.value || [0, 0]
    const groupIndex = Number(value[0]) || 0
    const typeIndex = Number(value[1]) || 0
    const group = this.data.targetGroups[groupIndex] || this.data.targetGroups[0]
    const type = group.types[typeIndex] || group.types[0]
    const label = group.label === '不限' ? type.label : `${group.label} · ${type.label}`
    this.setData({
      eventType: type.id,
      targetLabel: label,
      targetIndex: [groupIndex, typeIndex],
      targetColumns: [this.data.targetGroups.map((g) => g.label), group.types.map((t) => t.label)],
    })
  },

  onRegion(e) {
    this.setData({ custom: null, customLabel: '' })
    this.applyRegion(Number(e.detail.value))
  },

  onProvince(e) {
    const index = Number(e.detail.value)
    const name = this.data.provinces[index].name
    // 选省份时自动带出地区
    const region = name ? (this.meta.provinces.find((p) => p.name === name) || {}).region : ''
    const regionIndex = region ? Math.max(0, this.data.regions.indexOf(region)) : 0
    this.setData({ regionIndex, custom: null, customLabel: '' })
    this.applyRegionProvinces(regionIndex, index)
  },

  /** 重新按地区构建省份列表并保持选中，然后刷新地点 */
  applyRegionProvinces(regionIndex, wantProvinceIndex) {
    const region = this.data.regions[regionIndex]
    const provinces = (this.meta.provinces || [])
      .filter((p) => !region || region === '全国' || p.region === region)
      .map((p) => ({ name: p.name, label: p.name }))
    const list = [{ name: '', label: '全部省份' }].concat(provinces)
    const index = Math.min(wantProvinceIndex, list.length - 1)
    this.setData({ regionIndex, provinces: list, provinceIndex: index })
    this.applyProvince(index)
  },

  onSite(e) {
    const index = Number(e.detail.value)
    const id = this.data.sites[index].id
    if (id === '__custom__') {
      this.setData({ siteIndex: index })
      return
    }
    if (id === '__here__') {
      this.setData({ siteIndex: index, custom: null, customLabel: '', regionIndex: 0, provinceIndex: 0 })
      if (this.meta) this.applyRegion(0, true)
      this.setData({ siteIndex: index })
      return
    }
    const site = id ? (this.meta.sites || []).find((s) => s.id === id) : null
    if (site) {
      // 选地点 → 自动带出地区与省份
      const regionIndex = Math.max(0, this.data.regions.indexOf(site.region))
      const provinces = (this.meta.provinces || [])
        .filter((p) => !site.region || site.region === '全国' || p.region === site.region)
        .map((p) => ({ name: p.name, label: p.name }))
      const list = [{ name: '', label: '全部省份' }].concat(provinces)
      const provinceIndex = Math.max(0, list.findIndex((p) => p.name === site.province))
      const sites = (this.meta.sites || [])
        .filter((s) => s.region === site.region && s.province === site.province)
        .sort((a, b) => a.bortle - b.bortle)
        .map((s) => ({ id: s.id, label: `${s.name}（B${s.bortle}）` }))
      const options = siteOptions(sites)
      const siteIndex = Math.max(0, options.findIndex((s) => s.id === id))
      this.setData({
        regionIndex,
        provinces: list,
        provinceIndex,
        sites: options,
        siteIndex,
        custom: null,
        customLabel: '',
      })
      return
    }
    this.setData({ siteIndex: index, custom: null, customLabel: '' })
  },

  onDate1(e) { this.setData({ d1: e.detail.value }) },
  onDate2(e) { this.setData({ d2: e.detail.value }) },
  onAlt(e) { this.setData({ minAlt: Number(e.detail.value) }) },
  onAltChanging(e) { this.setData({ minAlt: Number(e.detail.value) }) },
  onBortle(e) { this.setData({ bortle: Number(e.detail.value) }) },
  onBortleChanging(e) { this.setData({ bortle: Number(e.detail.value) }) },

  onOrigin(e) {
    const index = Number(e.detail.value)
    this.setData({ originIndex: index, originLabel: this.data.origins[index].label })
  },

  async openMap() {
    wx.showLoading({ title: '定位中', mask: true })
    const origin = await this.resolveOrigin()
    getApp().globalData.origin = origin
    wx.hideLoading()
    wx.navigateTo({ url: '/pages/map/index' })
  },

  /** 出发地坐标：目前所在地 → 定位；未授权/失败则不计算距离（与网页版一致） */
  resolveOrigin() {
    return new Promise((resolve) => {
      const picked = this.data.origins[this.data.originIndex]
      if (!picked || !picked.name) { resolve(null); return }
      if (picked.name !== HERE) {
        const city = (this.meta.cities || []).find((c) => c.name === picked.name)
        resolve(city ? { lat: city.lat, lon: city.lon } : null)
        return
      }
      wx.getLocation({
        type: 'gcj02',
        success: (res) => resolve({ lat: res.latitude, lon: res.longitude }),
        fail: () => {
          this.setData({ originIndex: 0, originLabel: '不计算距离' })
          wx.showToast({ title: '未获取到定位，不计算距离', icon: 'none' })
          resolve(null)
        },
      })
    })
  },

  /** 长按日期卡：恢复默认日期 */
  resetDates() {
    this.setData({ d1: today(0), d2: today(6) })
    wx.showToast({ title: '日期已恢复默认', icon: 'none' })
  },

  /** 长按目的地卡：目的地与出发地恢复默认 */
  resetPlace() {
    const app = getApp()
    app.globalData.pickedPoint = null
    this.setData({ custom: null, customLabel: '', originIndex: 1, originLabel: '目前所在地' })
    this.applyRegion(0)
    wx.showToast({ title: '目的地已恢复默认', icon: 'none' })
  },

  /** 长按目标卡：目标类型/高度角/波特尔恢复默认 */
  resetTarget() {
    this.setData({
      eventType: 'any',
      targetLabel: '不限',
      targetIndex: [0, 0],
      targetColumns: [this.data.targetGroups.map((g) => g.label), this.data.targetGroups[0].types.map((t) => t.label)],
      minAlt: 0,
      bortle: 6,
    })
    wx.showToast({ title: '目标已恢复默认', icon: 'none' })
  },

  onReset() {
    const app = getApp()
    app.globalData.pickedPoint = null
    app.globalData.query = null
    this.setData({
      eventType: 'any',
      targetLabel: '不限',
      targetIndex: [0, 0],
      targetColumns: [this.data.targetGroups.map((g) => g.label), this.data.targetGroups[0].types.map((t) => t.label)],
      d1: today(0),
      d2: today(6),
      minAlt: 0,
      bortle: 6,
      custom: null,
      customLabel: '',
      originIndex: 1,
      originLabel: '目前所在地',
    })
    this.applyRegion(0)
    wx.showToast({ title: '已恢复默认条件', icon: 'none' })
  },

  async onSearch() {
    if (this.data.d1 > this.data.d2) {
      wx.showToast({ title: '开始日期不能晚于结束日期', icon: 'none' })
      return
    }
    wx.showLoading({ title: '准备中', mask: true })
    const origin = await this.resolveOrigin()
    const site = this.data.sites[this.data.siteIndex]
    const opts = {
      eventType: this.data.eventType,
      dateStart: this.data.d1,
      dateEnd: this.data.d2,
      minAltitude: this.data.minAlt,
      maxBortle: this.data.bortle,
      pageSize: 20,
      page: 1,
    }
    getApp().globalData.origin = origin || null
    if (origin) { opts.originLat = origin.lat; opts.originLon = origin.lon }
    if (site && site.id === '__here__') {
      // 目标地点=目前所在地：优先缓存，失败静默回退「全部具体地点」
      let here = null
      try { here = wx.getStorageSync('ap:here') || null } catch (e) { here = null }
      if (!here) {
        here = await new Promise((resolve) => {
          wx.getLocation({
            type: 'gcj02',
            success: (res) => resolve({ lat: res.latitude, lon: res.longitude }),
            fail: () => resolve(null),
          })
        })
        if (here) { try { wx.setStorageSync('ap:here', here) } catch (e) { /* 忽略 */ } }
      }
      if (here) {
        opts.siteLat = here.lat
        opts.siteLon = here.lon
        opts.siteName = '目前所在地'
      } else {
        // 静默回退：不提示，直接按全部具体地点检索
        this.setData({ siteIndex: 0 })
      }
    } else if (this.data.custom) {
      opts.siteLat = this.data.custom.lat
      opts.siteLon = this.data.custom.lon
      if (this.data.custom.bortle) opts.siteBortle = this.data.custom.bortle
      if (this.data.custom.name) opts.siteName = this.data.custom.name
    } else {
      if (site && site.id) opts.location = site.id
      const province = this.data.provinces[this.data.provinceIndex].name
      const region = this.data.regions[this.data.regionIndex]
      if (province) opts.province = province
      if (region && region !== '全国') opts.region = region
    }
    getApp().globalData.query = opts
    wx.hideLoading()
    wx.navigateTo({ url: '/pages/results/index' })
  },
})
