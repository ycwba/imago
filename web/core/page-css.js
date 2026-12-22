/* 页面样式表按需挂进 head —— 全站只有这一处 createElement('link')。
   href 是相对外壳文档的路径；tag 是 data-* 键（`spa-assets` → `data-spa-assets="1"`），
   同一份表按 data 键或 href 文件名已经挂过就不再插第二张（两页共用一份表是正常情况）。
   modulepreload 走的是同一个出口：同一件事（往 head 挂一枚 <link>）
   只留一处创建点，加一种 rel 只是在下面多一个包装，不是第二条注入口。 */
function mountLink(rel, href, key, as) {
  const l = document.createElement('link');
  l.rel = rel;
  if (as) l.as = as;
  l.href = href;
  if (key) l.setAttribute('data-' + key, '1');
  document.head.appendChild(l);
  return l;
}

/* 页面样式挂进 head 末尾：公共层（ui/sidebar/chat）在 shell.html 里先加载，
   页面根类作用域的规则后到胜出是设计意图，不再需要覆盖层压它。
   返回 Promise：切页挂载等它 load 完再画，首切不闪一帧无页面样式的版；
   加载失败也 resolve（退化成没有私有样式，不挡页面）。已挂过的直接 resolve。 */
const cssReady = new Map();
export function ensureCss(href, tag) {
  if (typeof document === 'undefined') return Promise.resolve();
  const file = String(href || '').split('/').pop();
  const key = String(tag || '');
  if (cssReady.has(file)) return cssReady.get(file);
  const sel = (key ? 'link[data-' + key + '], ' : '') + 'link[href$="' + file + '"]';
  let p;
  try {
    if (document.querySelector(sel)) p = Promise.resolve();
    else {
      const l = mountLink('stylesheet', href, key);
      p = new Promise(res => { l.addEventListener('load', res, { once: true }); l.addEventListener('error', res, { once: true }); });
    }
  } catch (e) { /* 只是补一张样式表：重复 / 被 CSP 拦都退化成没有这一页的私有样式，不该让页面挂不上 */ p = Promise.resolve(); }
  cssReady.set(file, p);
  return p;
}

/* 已发过预取的地址（绝对 URL）。href 属性会被浏览器归一成绝对地址，选择器比不回来时的相对写法，
   所以这一份只按「实际发出去的 URL」去重。 */
const preloaded = new Set();
/* 路由表的 `src` / `chunk` 是相对 `web/app.js` 写的（见 routes.js），动态 import() 也按那个基准解析。
   预取必须用同一个基准：按文档地址（外壳在根上）直接解析会得到 `/pages/x.js` —— 那个地址不存在，
   预取取回 404，真正切页时仍要按原地址再取一遍。`web/app.js` 在任何外壳地址下都落在同一处
   （外壳只从根上取，见 server/static.js 的放行范围）。 */
const APP_BASE = new URL('web/app.js', document.baseURI);
/* 让这一份模块与它的静态依赖图现在就下载、解析，但不执行 —— 执行时机仍由真正的 import() 决定。 */
export function preloadModule(href) {
  if (typeof document === 'undefined' || !href) return;
  let url = String(href);
  try { url = new URL(url, APP_BASE).href; } catch (e) { return; }
  if (preloaded.has(url)) return;
  preloaded.add(url);
  try {
    mountLink('modulepreload', url, '');
  } catch (e) { /* 预取只是让后面那一次 import 更早开始：挂不上就照原样走 waterfall，不影响正确性 */ }
}

/* 经典脚本的字节预取：只下载不执行。needs 取回即执行，空闲预取若走执行那一路，
   按需加载就被抵消了；真正切页 / 悬停侧栏时才走 __spaNeeds 执行。 */
export function preloadScript(href) {
  if (typeof document === 'undefined' || !href) return;
  let url = String(href);
  try { url = new URL(url, document.baseURI).href; } catch (e) { return; }
  if (preloaded.has(url)) return;
  preloaded.add(url);
  try { mountLink('prefetch', url, '', 'script'); } catch (e) { /* 同上：预取失败不影响切页 */ }
}
