#!/usr/bin/env node
/* 前端修复批次回归判据：链接放行、弹窗兑现、网络超时/重试真值、
   缓存配额回退读新值、型号偏好迁移不丢数据、healMedia 无供应商回查、
   注入扫描（href/src 裸拼）。装真源码片段，只换最外层探针。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
let n = 0;
const ok = (c, m) => { n += 1; assert.ok(c, m); };

/* ---------- safeHref / DialogSettle（ui-pure.js 真片段） ---------- */
{
  const src = read('web/ui/ui-pure.js') + read('web/ui/ui.js');
  const at = src.indexOf('window.esc = function esc');
  const end = src.indexOf('/* ============================================================================\n   sanitizeHTML');
  assert.ok(at > 0 && end > at, 'ui-pure.js 里应当找得到 esc/safeHref/DialogSettle 那一段');
  const ctx = { window: {}, console };
  vm.createContext(ctx);
  vm.runInContext(src.slice(at, end), ctx);
  const { safeHref, DialogSettle } = ctx.window;
  ok(safeHref('https://example.com/x') === 'https://example.com/x', 'https 放行');
  ok(safeHref('/asset/1') === '/asset/1' && safeHref('#a') === '#a' && safeHref('page.html') === 'page.html', '站内/锚点/相对放行');
  ok(safeHref('javascript:alert(1)') === '', 'javascript: 挡下');
  ok(safeHref('java\tscript:alert(1)') === '', '制表符拆协议挡下');
  ok(safeHref('//evil.example/x') === '' && safeHref('\\\\evil.example') === '', '协议相对挡下');
  ok(safeHref('data:text/html,x') === '' && safeHref('') === '', 'data: 与空挡下');

  let got = 'unset';
  const dlg = { close() { this.closed = true; }, remove() { this.removed = true; } };
  DialogSettle.arm(dlg, false, v => { got = v; });
  ok(DialogSettle.cancel(dlg) === true && got === false, 'cancel 以登记的取消值兑现');
  ok(DialogSettle.cancel(dlg) === false && got === false, '重复 cancel 幂等');
  const plain = { close() { this.closed = true; }, remove() { this.removed = true; } };
  ok(DialogSettle.cancel(plain) === false && !plain.removed, '未登记弹窗 cancel 不摘节点');
  DialogSettle.settle(plain);
  ok(plain.closed && plain.removed, '未登记弹窗 settle 关并摘（清旧弹窗用）');

  /* AiChip 清除按钮 title 引号闭合 */
  ok(/title="' \+ window\.esc\(oo\.clearTitle \|\| AiChip\.CLEAR_TITLE\) \+ '">/.test(src), 'AiChip title 属性闭合');
}

/* ---------- Net：setNum 真值 / 超时罩正文 / 重试策略 ---------- */
{
  const store = new Map([['sk_net_timeout', '30']]);
  let failWrite = false;
  const localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { if (failWrite) throw new Error('quota'); store.set(k, String(v)); },
    removeItem: k => store.delete(k),
  };
  let fetchImpl = () => Promise.reject(new Error('no net'));
  const ctx = {
    window: {}, console, setTimeout, clearTimeout, AbortController, URL,
    localStorage, fetch: (...a) => fetchImpl(...a),
    document: { createElement: () => ({}) },
  };
  ctx.window = ctx;
  ctx.addEventListener = () => {};
  ctx.LS = { get: k => localStorage.getItem(k) };
  vm.createContext(ctx);
  vm.runInContext(read('web/ui/net.js'), ctx);
  const Net = ctx.Net;
  ok(Net.setNum('timeout', 60).value === 60, 'setNum 成功回夹后值');
  failWrite = true;
  const r = Net.setNum('timeout', 90);
  ok(r.ok === false && r.value === 60 && r.intended === 90, 'setNum 写失败回旧值+ok=false');
  failWrite = false;
  ok(Net.errorText({ message: { x: 1 } }) === '未知错误', 'errorText 不产生 [object Object]');

  /* 超时罩正文：响应头立刻到、正文永远不回，text() 必须被超时打断 */
  fetchImpl = (url, opts) => Promise.resolve({
    ok: true, status: 200, headers: { get: () => null }, body: null,
    text: () => new Promise((_, rej) => {
      opts.signal.addEventListener('abort', () => {
        const e = new Error('aborted'); e.name = 'AbortError'; rej(e);
      });
    }),
  });
  await assert.rejects(Net.fetch('/x', { timeout: 60, retry: 0 }).then(res => res.text()), /请求超时/);
  n += 1;

  /* PUT 无幂等键不重试；带键重试且 5xx 响应体被 cancel */
  let calls = 0, cancelled = 0;
  fetchImpl = () => {
    calls += 1;
    return Promise.resolve({
      ok: calls > 1, status: calls > 1 ? 200 : 500,
      headers: { get: h => (h === 'retry-after' ? '0' : null) },
      body: { cancel: () => { cancelled += 1; return Promise.resolve(); } },
      text: () => Promise.resolve('{}'),
    });
  };
  calls = 0;
  const put = await Net.fetch('/x', { method: 'PUT', retry: 3, timeout: 1000 });
  ok(put.status === 500 && calls === 1, 'PUT 无幂等键不重试');
  calls = 0; cancelled = 0;
  const put2 = await Net.fetch('/x', { method: 'PUT', retry: 3, timeout: 1000, headers: { 'Idempotency-Key': 'k1' } });
  ok(put2.status === 200 && calls === 2 && cancelled === 1, '带幂等键重试且旧响应体被 cancel');
}

/* ---------- listCache 配额回退读新值（assetlib 真源码） ---------- */
{
  const mk = () => {
    const m = new Map();
    return {
      map: m, fail: false,
      getItem: k => (m.has(k) ? m.get(k) : null),
      setItem(k, v) { if (this.fail) throw new Error('quota'); m.set(k, String(v)); },
      removeItem: k => m.delete(k),
    };
  };
  const local = mk(), session = mk();
  const ctx = {
    console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    Promise, JSON, Math, Date, Number, String, Object, Array, Map, Set, WeakMap, WeakSet,
    URL, URLSearchParams, encodeURIComponent, decodeURIComponent, isFinite, RegExp, Error,
    localStorage: local, sessionStorage: session,
    location: { href: 'http://localhost:5175/shell.html' },
    navigator: { userAgent: 'node' },
    document: {
      hidden: false, addEventListener() {}, removeEventListener() {},
      createElement: () => ({ style: {}, dataset: {}, appendChild() {}, setAttribute() {} }),
      querySelector: () => null, querySelectorAll: () => [],
    },
    fetch: () => Promise.reject(new Error('no net')),
    btoa: s => Buffer.from(s, 'binary').toString('base64'),
    atob: s => Buffer.from(s, 'base64').toString('binary'),
    Blob: class {}, FileReader: class {},
    CustomEvent: class { constructor(t, x) { this.type = t; this.detail = x && x.detail; } },
    fileExtOf: () => 'png', isAudioType: () => false,
    errText: e => String((e && e.message) || e || ''),
    esc: s => String(s == null ? '' : s),
    LS: { get: () => '', set() {}, del() {} },
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  ctx.addEventListener = () => {}; ctx.removeEventListener = () => {}; ctx.dispatchEvent = () => {};
  ctx.URL.revokeObjectURL = () => {}; ctx.URL.createObjectURL = () => 'blob:x';
  vm.createContext(ctx);
  vm.runInContext(read('web/domain/ident.cjs'), ctx);
  for (const d of ['core', 'registry', 'create', 'tasks', 'balance']) vm.runInContext(read('web/domain/api/' + d + '.js'), ctx);
  vm.runInContext(read('web/domain/api.js'), ctx);
  vm.runInContext(read('web/domain/assetlib.js'), ctx);
  const cache = ctx.AssetLib.listCache('probe_key', 10);
  const entry = id => ({ id, status: 'done', src: 'https://example.com/' + id + '.png' });
  cache.write([entry('old')]);
  ok(cache.read().length === 1, 'listCache 正常读写');
  local.fail = true;
  cache.write([entry('new1'), entry('new2')]);
  const back = cache.read();
  ok(back.length === 2 && back[0].id === 'new1', '配额回退后读到新值不是旧值');
  ok(cache.ageMs() < 60000, 'ageMs 按新的一份算');
}

/* ---------- ModelPrefs：migrate 写失败不删旧键 / _set 真值 ---------- */
{
  const src = read('web/domain/gen-forms.js');
  const at = src.indexOf('window.ModelPrefs = {');
  const end = src.indexOf('\n};', at) + 3;
  const store = new Map();
  let failWrite = false;
  const localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { if (failWrite) throw new Error('quota'); store.set(k, String(v)); },
    removeItem: k => store.delete(k),
    key: i => [...store.keys()][i] || null,
    get length() { return store.size; },
  };
  const ctx = { window: {}, localStorage, console };
  vm.createContext(ctx);
  vm.runInContext(src.slice(at, end), ctx);
  const MP = ctx.window.ModelPrefs;
  store.set(MP.LEGACY_PREFIX + 'p1', JSON.stringify(['m-old']));
  failWrite = true;
  ok(MP.migrate().length === 0 && store.has(MP.LEGACY_PREFIX + 'p1'), 'migrate 写失败旧键原样保留');
  failWrite = false;
  ok(MP.migrate().length === 1 && !store.has(MP.LEGACY_PREFIX + 'p1'), 'migrate 成功后才删旧键');
  const prov = { id: 'p1-text', keyId: 'p1', kind: 'text' };
  ok(MP.typed(prov).includes('m-old'), '迁移的型号读得回来');
  failWrite = true;
  ok(MP._set(prov, { typed: ['x'] }) === false, '_set 写失败回 false');
  ok(MP.drop('p1') === false, 'drop 写失败回 false');
}

/* ---------- healMedia：无供应商记录走域名回查 ---------- */
{
  const src = read('web/domain/api.js');
  ok(!/if \(!rec\.provider\) \{ done\.add\(k\); continue; \}/.test(src), 'healMedia 不再跳过无供应商记录');
  ok(/providerByUpstream\(s2\.url\)/.test(src), 'healMedia 按地址回查供应商');
}

/* ---------- 注入扫描：href/src 裸拼变量必须过 esc/safeHref ---------- */
{
  const files = [];
  const walk = dir => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === 'vendor' || e.name === 'render' || e.name.startsWith('.')) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.js')) files.push(p);
    }
  };
  walk(path.join(root, 'web'));
  /* 存量只减不增：下面这些是已盘点的存量（值来自本机资产号/已转义的上游），
     新增裸拼必须先过 esc/safeHref，不许往表里加。 */
  const ALLOW = new Set([
    'web/director/engine/media.js',
    'web/director/engine/render.js', 'web/domain/asset-picker.js',
    'web/features/chat.js', 'web/pages/assets.js', 'web/pages/chars.js', 'web/pages/favorites.js',
    'web/pages/settings.js', 'web/pages/usage.js',
    'web/ui/sidebar.js', 'web/ui/ui-pure.js', 'web/ui/workbench.js', 'web/core/routes.js',
  ]);
  const bad = [];
  for (const f of files) {
    const rel = path.relative(root, f).replace(/\\/g, '/');
    const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
    lines.forEach((line, i) => {
      const t = line.trim();
      if (t.startsWith('*') || t.startsWith('/*') || t.startsWith('//')) return;
      const m = line.match(/(?<![\w-])(?:href|src)="'\s*\+\s*([A-Za-z_$][\w$.]*)/);
      if (m && !/^(esc|xe|window\.esc|safeHref|window\.safeHref|ic|icon)/.test(m[1]) && !ALLOW.has(rel)) {
        bad.push(rel + ':' + (i + 1) + ' ' + m[0]);
      }
    });
  }
  ok(bad.length === 0, 'href/src 裸拼无新增：' + bad.join('；'));
}

/* ---------- pager more 模式 DOM 上限（批次 10 大列表安全子集） ---------- */
{
  const { createWbPager } = await import('../web/ui/workbench/pager.js');
  const pager = createWbPager({ esc: x => String(x), anchorCardFocus: () => {}, emptyHTML: () => '' }).pager;
  const items = Array.from({ length: 10000 }, (_, i) => i);
  const local = pager.create({ mode: 'more', pageSize: 24, localMore: true, items: () => items });
  ok(local.slice(items).length === 24, 'more 首屏只画一页');
  for (let i = 0; i < 500 && local.morePage(); i++) { /* 滚到底 */ }
  ok(local.slice(items).length === 288, 'more 窗口上限 12 页=288 张，实际 ' + local.slice(items).length);
  ok(local.slice(items)[287] === 9999, '窗口跟着尾巴走');
  ok(local.capped === true, 'capped 应报真');
  ok(local.reveal(0) === true && local.slice(items)[0] === 0, 'reveal 早期条目窗口移过去');
  ok(local.reveal(0) === false, '已在窗口内 reveal 不重画');
  const server = pager.create({ mode: 'more', pageSize: 24, items: () => items, hasMore: () => false });
  ok(server.slice(items).length === 288 && server.slice(items)[287] === 9999,
    '服务端 more 同样封顶 288');
  const paged = pager.create({ mode: 'page', pageSize: 24, items: () => items });
  ok(paged.slice(items).length === 24, '翻页模式仍只画一页');
  /* assets 同轮缓存与 settings 同 HTML 跳过：源码形状判据（真机行为靠 e2e） */
  const assetsSrc = read('web/pages/assets.js');
  ok(/queueMicrotask\(\(\) => \{ filterCache = null; \}\)/.test(assetsSrc),
    'assets applyFilters 缓存只活一个微任务轮次');
  const acctSrc = read('web/pages/settings/accounts.js');
  ok(/provHTML !== lastProvHTML/.test(acctSrc), 'settings 卡片 HTML 不变不重建 DOM');
}

/* ---------- WSOLA worker 子集（批次 10）：唯一实现 + worker 共用同一份 ---------- */
{
  await import('../web/media-stretch.js');
  const f = globalThis.MediaStretch.timeStretchCh;
  const src = new Float32Array(48000);
  for (let i = 0; i < src.length; i++) src[i] = Math.sin(i / 50) * 0.5;
  ok(f(src, 1.5).length === 32000, 'WSOLA 1.5 倍输出长度');
  ok(f(src, 1).length === 48000, 'WSOLA 1 倍原样');
  ok(f(new Float32Array(0), 2).length === 1, 'WSOLA 空输入不崩');
  const workerSrc = read('web/media-stretch-worker.js');
  ok(/importScripts\('\/web\/media-stretch\.js'\)/.test(workerSrc),
    'worker importScripts 同一份实现，不抄第二份');
  const exportSrc = read('web/media-export.js');
  ok(!/function timeStretchCh/.test(exportSrc), 'media-export 不再自带 WSOLA 实现');
  ok(/media-stretch-worker\.js/.test(exportSrc) && /stretchOnMain/.test(exportSrc),
    'media-export 走 worker 且有主线程回退');
  ok(/captionLayoutCache/.test(exportSrc), '字幕布局有有界缓存');
}

console.log('✓ frontend-batch3：' + n + ' 项全过');
