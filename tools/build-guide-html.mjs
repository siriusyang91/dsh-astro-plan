#!/usr/bin/env node
/**
 * 把 docs/user-guide.md 渲染成自包含的深色 HTML（/astro-plan/guide 用）。
 * 零依赖，只实现手册用到的 Markdown 子集：标题、段落、列表、表格、代码块、图片、粗体、行内代码、链接。
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const md = readFileSync(join(ROOT, 'docs', 'user-guide.md'), 'utf8')
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<figure><img src="$2" alt="$1"><figcaption>$1</figcaption></figure>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
}

const lines = md.split('\n')
const out = []
let toc = []
let i = 0
let list = null
function closeList() { if (list) { out.push('</' + list + '>'); list = null } }

while (i < lines.length) {
  const line = lines[i]
  const t = line.trim()
  if (!t) { closeList(); i += 1; continue }
  if (t.startsWith('```')) {
    closeList()
    const buf = []
    i += 1
    while (i < lines.length && !lines[i].trim().startsWith('```')) { buf.push(lines[i]); i += 1 }
    i += 1
    out.push('<pre><code>' + esc(buf.join('\n')) + '</code></pre>')
    continue
  }
  const h = /^(#{1,4})\s+(.*)$/.exec(t)
  if (h) {
    closeList()
    const level = h[1].length
    const text = inline(h[2])
    if (level === 1) out.push('<h1>' + text + ' <small class="ver">v' + pkg.version + '</small></h1>')
    else if (level === 2) {
      const id = 's' + (toc.length + 1)
      toc.push({ id, text: h[2] })
      out.push('<h2 id="' + id + '">' + text + '</h2>')
    } else out.push('<h' + level + '>' + text + '</h' + level + '>')
    i += 1
    continue
  }
  if (t.startsWith('|') && lines[i + 1] && /^\|[\s:|-]+\|$/.test(lines[i + 1].trim())) {
    closeList()
    const head = lines[i].split('|').slice(1, -1).map((c) => inline(c.trim()))
    i += 2
    const rows = []
    while (i < lines.length && lines[i].trim().startsWith('|')) {
      rows.push(lines[i].split('|').slice(1, -1).map((c) => inline(c.trim())))
      i += 1
    }
    out.push('<table><thead><tr>' + head.map((c) => '<th>' + c + '</th>').join('') + '</tr></thead><tbody>'
      + rows.map((r) => '<tr>' + r.map((c) => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</tbody></table>')
    continue
  }
  const ul = /^[-*]\s+/.test(t)
  const ol = /^\d+\.\s+/.test(t)
  if (ul || ol) {
    const kind = ul ? 'ul' : 'ol'
    if (list !== kind) { closeList(); out.push('<' + kind + '>'); list = kind }
    out.push('<li>' + inline(t.replace(/^([-*]|\d+\.)\s+/, '')) + '</li>')
    i += 1
    continue
  }
  closeList()
  out.push('<p>' + inline(t) + '</p>')
  i += 1
}
closeList()

const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
  + '<meta name="viewport" content="width=device-width,initial-scale=1">'
  + '<title>星野计划 · 用户手册</title><style>'
  + '*{box-sizing:border-box}body{margin:0;background:#0b0f17;color:#dfe7f5;font:16px/1.8 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif}'
  + '.layout{display:flex;max-width:1180px;margin:0 auto;gap:28px;padding:28px 20px 80px}'
  + 'nav{position:sticky;top:18px;align-self:flex-start;width:168px;flex:0 0 168px;font-size:12.5px;line-height:1.65}'
  + 'nav b{display:block;color:#ffd479;margin-bottom:8px}nav a{display:block;color:#8fa0b8;text-decoration:none;padding:2px 0}nav a:hover{color:#ffd479}'
  + 'main{flex:1;min-width:0}h1{font-size:30px;margin:0 0 18px}h2{font-size:23px;margin:34px 0 12px;color:#ffd479;border-bottom:1px solid rgba(120,150,200,.2);padding-bottom:6px}'
  + 'h1 small{font-size:15px;color:#8fa0b8;font-weight:400;margin-left:8px}h3{font-size:18px;margin:22px 0 8px}p{margin:10px 0}ul,ol{padding-left:24px}li{margin:5px 0}'
  + 'code{background:rgba(255,255,255,.08);padding:1px 6px;border-radius:5px;font-size:14px}'
  + 'pre{background:#111827;padding:14px;border-radius:10px;overflow:auto}pre code{background:none;padding:0}'
  + 'figure{margin:16px 0}figure img{max-width:100%;border-radius:10px;border:1px solid rgba(120,150,200,.25);display:block}figcaption{font-size:13px;color:#8fa0b8;margin-top:6px}'
  + 'table{border-collapse:collapse;width:100%;margin:14px 0;font-size:14px}th,td{border:1px solid rgba(120,150,200,.22);padding:7px 10px;text-align:left}th{background:rgba(255,255,255,.05)}'
  + 'footer{text-align:center;color:#8fa0b8;font-size:13px;padding:24px 0 8px}a{color:#7fb3ff}@media(max-width:860px){nav{display:none}.layout{padding:18px 14px 60px}}'
  + '</style></head><body><div class="layout"><nav><b>目录</b>'
  + toc.map((x) => '<a href="#' + x.id + '">' + esc(x.text) + '</a>').join('')
  + '</nav><main>' + out.join('\n') + '</main></div></body></html>\n'

mkdirSync(join(ROOT, 'lib', 'data'), { recursive: true })
const finalHtml = html.replace(/src="images\//g, 'src="/astro-plan/guide/img/').replace('</body>', '<footer>© Sirius YANG</footer></body>')
writeFileSync(join(ROOT, 'lib', 'data', 'guide.html'), finalHtml)
console.log('guide.html', (html.length / 1024).toFixed(1) + ' KB, sections', toc.length)
