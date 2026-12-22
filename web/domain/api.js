/* 网络 / 接口层：媒体地址、状态归类、统一取数与 Api（全站唯一出口）。
   从 assetlib.js 拆出（按已有的 window 面切文件，不改调用点）。
   这里仍是浏览器经典脚本：顶层函数就是全站共享的那一份 —— AssetLib / TextAI /
   asset-transfer / local 都裸调 mediaKey / netFetch / respBody / readSseStream。
   加载顺序见 shell.html：api.js → assetlib.js → gen-forms.js。 */

/* ----------------------------------------------------------------------------
   签名外链：过期判定 + 会话内回源（全站唯一一份实现）
   平台产物多是对象存储的**签名地址**（VGENV 的 OSS 链接实测只管一天）。这种地址一旦被
   存进本机记录（收藏、导演台工作区里的候选镜头），第二天它必然 403，而界面上只会表现为
   「这条视频的缩略图永远加载不出来、点开只报一句 Format error」，真实原因（换个签名地址
   就好）完全看不出来。所以判定和回源都必须只有一份，放在媒体地址的出口上：
     · mediaExpired(u)  只看地址里的 Expires，不发请求 —— 首屏判定是免费的
     · healMedia(recs)  按 (provider, 任务号) 批量回源（一次列表请求解出一批），换到的新鲜
                        地址按**素材身份**（host + path，签名参数已剥）记进内存表
     · mediaSrc(u)      顺手查这张内存表 —— 页面一行都不用改：播放器、缩略图抽帧、灯箱、
                        下载链接全部跟着换成新鲜地址
   本模块不碰任何页面的数据：落盘写回由调用方在 onFresh 回调里做（收藏写 fav_items、
   导演台写 workspace），换回来的地址下次开机直接能用，不必每回都吃一轮 403。

   注意：这些必须定义在**模块作用域**。AssetLib 的 normalize() 与 Fav 都是裸调用；
   写成 Api 闭包内会让 VGENV 列表在 Promise.allSettled 里静默整批消失，收藏一起坏。 */
/* 「剥哪些签名参数」「怎么从 /getv 包装里取内层」这两条判据只在 ident.js 有一份。
   以前这里是本文件自己抄的一份正则，proxy.js 那边又抄了一份，注释里写着
   「两边必须一致」却没有任何东西保证它一致 —— 漂一次的后果是同一份产物被反复
   下载落盘、资产库里同一张卡重复出现 N 次。
   ident.js 没加载就在下面这行当场炸（TypeError 指向 MediaId），**不要在这加兜底副本**：
   悄悄退回第二份判据，正好是这次要拆掉的东西。 */
const { innerMedia, upKeyOf } = window.MediaId;
/* 素材身份：内外层地址都算得出来，签名换了它不变。相对地址靠 location.href 当 base；
   代理那边只吃绝对外链所以不用 base —— 那一层差异留在各自的薄壳里，
   共享的是 upKeyOf（「剥哪些参数、怎么拼」那一条真正会漂的判据）。 */
function mediaKey(u) {
  const inner = innerMedia(u);
  if (!inner) return '';
  try { return upKeyOf(new URL(inner, location.href)); } catch (e) { return inner; }
}
/* 列表接口一页多少条的兜底值（平台自己在 registry 的 `list.limit` 里声明过就用它声明的那一个）。
   写在模块作用域：`Api` 与 `AssetLib` 两个闭包都要用它，而资产库页把「跳到第 N 页」换算成
   「要拉几批」时问的也是这同一份 —— 以前那个 100 在六个调用点各抄一遍、页面再抄第七遍，
   改了声明就只对一半的地方生效。 */
const LIST_LIMIT_DEF = 100;
/* 签名过期时刻（毫秒）：读不到过期参数就返回 0（本地 /asset/<id>、平台长期地址都不该反复回源）。 */
function signedExpiry(u) {
  const inner = innerMedia(u);
  if (!inner) return 0;
  try {
    const x = new URL(inner, location.href);
    const e = Number(x.searchParams.get('Expires') || x.searchParams.get('expires')
      || x.searchParams.get('x-oss-expires') || 0);
    if (!e || !isFinite(e)) return 0;
    return e < 1e11 ? e * 1000 : e;
  } catch (e) { return 0; }
}
/* 快过期的也算过期：抽帧/下载动辄几秒，卡在边界上取到一半失效更难查。 */
function mediaExpired(u) { const exp = signedExpiry(u); return !!exp && exp <= Date.now() + 60000; }

/* ---------- 上游状态串 → 四档标准状态（done / queued / running / failed）----------
   **全项目只有这一份判据**：轮询（Api.parseItem）与列表（AssetLib 的 normalize）都调它。
   以前两边各判一次、口径还不一样 —— normalize 只认 'queued' / 'running' 两个词是活的，
   其余一律当失败；而平台真的会回 creating / pending / processing / synthesizing
   （workbench.js 的 Wb.ST 里就列着这几个）。后果正是「任务由生成中变成已完成时先显示失败」：
   还在跑的那一轮列表刷新把它算成 failed，而它又不在轮询集合里（判据同样只认两个词），
   于是卡片停在失败上不动，要等用户手动刷新（那时已经 succeeded）才变回已完成。
   规则：① registry 的 statusMap 明确映射过 → 照它；② 常见的成功 / 排队措辞直接认；
   ③ 状态串本身是失败词根 → failed；④ 其余（认不出的）→ 活的，继续等。
   宁可多等一轮，也不能把在跑的说成失败 —— 说成失败用户就会去重试，那是重复扣费。 */
const ST_DONE_RE = /^(done|succeeded|succeed|success|successful|completed|complete|finished|ready)$/i;
const ST_QUEUE_RE = /^(queued|queue|queuing|pending|waiting|scheduled)$/i;
const ST_FAIL_RE = /(fail|error|cancel|abort|reject|expire|invalid)/i;
function classifyStatus(spec, rawStatus) {
  const raw = String(rawStatus == null ? '' : rawStatus).trim();
  if (!raw) return 'running';                       // 没给状态 = 还不知道，接着等
  const declared = ((spec && spec.statusMap) || {})[raw];
  const mapped = String(declared || raw);
  if (mapped === 'done' || ST_DONE_RE.test(mapped)) return 'done';
  if (mapped === 'queued' || ST_QUEUE_RE.test(mapped)) return 'queued';
  if (mapped === 'running') return 'running';
  /* 「提交结果未知」是独立的一档，既不算失败也不算在跑：算失败就会画出「重试」，用户点下去是第二次
     扣费；算在跑就会进轮询集合，而这条根本没有任务号可问。判据只有 Api.maybeSubmitted 一处。 */
  if (mapped === 'uncertain') return 'uncertain';
  /* 平台在 statusMap 里明确把它映射成了别的（例如 canceled → cancelled）→ 认它是终局失败；
     没声明过、又不带失败词根的陌生状态 → 当作还在跑。 */
  if (declared || ST_FAIL_RE.test(raw)) return 'failed';
  return 'running';
}
const FRESH = new Map();      // 素材身份 → 本次会话换回的新鲜地址
const FRESHING = new Set();   // 在途的素材身份：并发批量回源不重复问同一份素材
/* 换地址时保留调用方原本的包装形式（/fetch 的下载语义不能丢）。
   新鲜值自己是同源本地路径（/asset/la_…）时原样交回：再包一层 /getv?url=/asset/… 会被出站护栏拒掉。 */
function rewrapMedia(old, fresh) {
  if (!fresh) return old;
  if (/^\//.test(fresh) && !/^\/(getv|fetch)\?/i.test(fresh)) return fresh;
  const inner = innerMedia(fresh) || fresh;
  if (/^\/fetch\?/i.test(old)) return '/fetch?url=' + encodeURIComponent(inner) + (/dl=1/i.test(old) ? '&dl=1' : '');
  if (/^\/getv\?/i.test(old)) return '/getv?url=' + encodeURIComponent(inner);
  return mediaSrc(fresh);
}
function mediaSrc(url) {
  const u = String(url == null ? '' : url);
  if (!u) return '';
  /* 产物在本机存过（自动镜像）→ 用本机那一份。这一步放在**地址层**而不是列表层：
     以前只有 AssetLib.decorate 会换（它只服务列表条目），于是设置页那个
     「优先用本机文件」的开关只管得着资产库那张列表 —— 收藏、导演台里存着的
     还是当年的签名外链，第二天 403，表现就是「视频没有预览图、点开只回一句 Format error」，
     而本机明明有那一个文件。勾了「优先用本机」却照打外链 = 开关在骗人。
     认 http(s)、/getv 包装与 /asset/<平台产物号>（这一路 localAssetIdOf 走别名表认得出
     本机副本；/asset/la_ 本身就是本机地址，换了也是它自己，白问但不伤）。/fetch 的下载语义、
     本机地址都不用再换。 */
  if (/^(https?:|\/getv\?|\/asset\/)/i.test(u)) {
    const AL = window.AssetLocal;
    const loc = (AL && AL.localCopyOf) ? AL.localCopyOf(u) : '';
    if (loc) return loc;
  }
  /* 外链统一改走本地代理：页面里的 <img>/<video>/fetch 只碰本地地址，字节由代理取回
     （/getv 支持 Range，播放、抽帧、量体积、下载都能用），所以「所有外部访问都经过本地路由」
     这条规则没有例外，也不会因为上游没给 CORS 头而抽不出帧。 */
  const out = /^https?:\/\//i.test(u) ? '/getv?url=' + encodeURIComponent(u) : u;
  if (!mediaExpired(out)) return out;
  /* 过期地址先查会话内回源结果：只查内存表、不发请求，所以不拖首屏；
     还没换到就把旧的给出去（让画面先出来，回源在后台跑）。 */
  return rewrapMedia(out, FRESH.get(mediaKey(out)));
}
/* 本机资产地址的唯一拼法（「页面不许拿 assetId 自己拼 /asset/<id>」以前只是一句
   规定、没有可走的入口，所以全站拼了 36 处，`?v=2` 这种缓存位与 `?dl=1&name=` 的编码各写各的）。
   缓存位 `v` 是这一份实现说了算：资产内容不可变，但同一号可能被重新落盘覆盖一次，
   所以留一个版本号；要按条目失效就把 vOf 换进来。 */
function assetSrc(id, opts) {
  const a = String((opts && opts.v) != null ? (opts.v) : '2');
  const s = String(id == null ? '' : id).trim();
  return s ? '/asset/' + encodeURIComponent(s) + '?v=' + encodeURIComponent(a) : '';
}
/* 已经拼好的本机地址（可能带 ?v=2）→ 下载地址：`?dl=1` 这一笔也只在这一处出现。
   收的是**地址**不是号：取字节那两条路（导演台转 dataURL、资产层取回）手上本来就是一条 src，
   不是本机资产地址的原样返回。 */
function assetDlSrc(src, name) {
  const s = String(src == null ? '' : src);
  if (!s.startsWith('/asset/')) return s;
  const n = String((name == null ? '' : name) || '').trim();
  return s + (s.includes('?') ? '&' : '?') + 'dl=1' + (n ? '&name=' + encodeURIComponent(n) : '');
}
function assetDl(id, name, opts) {
  const s = String(id == null ? '' : id).trim();
  if (!s) return '';
  return assetDlSrc(assetSrc(s, opts), name);
}
/* 一批记录换新鲜地址：rec = { provider, id|genId|assetId, url|src }（多余的字段原样留着，
   调用方靠 onFresh(rec, 新地址, 旧地址) 把它写回自己的存储）。
   按平台分组走 Api.pollMany —— 声明了 pollVia:'list' 的平台（VGENV）一次列表请求就解出
   整批；逐条问的话 N 条就是 N 次「100 条的列表」（实测 2.4 秒/次），上游被打爆、请求互相排队。
   返回真换到的条数。 */
async function healMedia(recs, opts) {
  const limit = (opts && opts.limit) || 40;
  const onFresh = opts && opts.onFresh;
  if (window.Api && Api.registry) await Api.registry().catch(() => {});   // 注册表有 60 秒缓存，不重复发包
  const stale = [], seen = new Set();
  for (const rec of (recs || [])) {
    const url = String((rec && (rec.url || rec.src)) || '');
    const id = String((rec && (rec.id || rec.genId || rec.assetId)) || '');
    if (!rec || !url || !id || !mediaExpired(url)) continue;   // provider 没写的走下面按域名回查
    const key = mediaKey(url);
    if (!key || seen.has(key) || FRESHING.has(key)) continue;
    const hit = FRESH.get(key);
    if (hit) { if (onFresh) { try { onFresh(rec, hit, url); } catch (e) {} } continue; }
    seen.add(key);
    FRESHING.add(key);
    stale.push({ rec, url, id, key });
    if (stale.length >= limit) break;
  }
  let done = 0;
  /* provider 没写的记录（缩略图队列那一路只有 url + key）：先按 src 的域名回查平台，
     查不出就放掉（本机 /asset 地址本来就不需要换新），不占 FRESHING 名额。 */
  for (const s2 of stale) {
    if (s2.rec.provider) continue;
    const pid = (window.Api && Api.providerByUpstream) ? Api.providerByUpstream(s2.url) : '';
    if (pid) s2.rec.provider = pid; else FRESHING.delete(s2.key);
  }
  const byProv = new Map();
  for (const s of stale) {
    const prov = s.rec.provider && window.Api && Api.prov ? Api.prov(s.rec.provider) : null;
    if (!prov) { FRESHING.delete(s.key); continue; }
    if (!byProv.has(prov)) byProv.set(prov, []);
    byProv.get(prov).push(s);
  }
  for (const [prov, items] of byProv) {
    let got = null;
    try { got = await Api.pollMany(prov, items.map(x => x.id)); } catch (e) {}   // 整批失败：留着下次再换
    for (const x of items) {
      FRESHING.delete(x.key);
      const p = got && got.get(x.id) && got.get(x.id).p;
      /* 只换回同类地址：接口没给外链就不动（别拿资产号拼 /asset/<id> —— 那条本地路由只服务
         本工作台自己落盘的产物，别平台的资产号进去就是 404 破图）。 */
      const next = p && p.done && p.url ? mediaSrc(p.url) : '';
      if (next && next !== x.url) {
        FRESH.set(x.key, next);
        if (FRESH.size > 500) FRESH.delete(FRESH.keys().next().value);
        done++;
        if (onFresh) { try { onFresh(x.rec, next, x.url); } catch (e) {} }
        continue;
      }
      /* 平台没换到新地址而本机存过这份产物 → 会话内退回本机副本（只写 FRESH 画面层，
         不调 onFresh：存储里那条平台外链留着）。没有这一档，续签失败就是「直接不显示」。 */
      const AL = window.AssetLocal;
      const la = (AL && AL.localAssetIdOf) ? AL.localAssetIdOf(x.url) : '';
      if (la) {
        FRESH.set(x.key, Api.assetSrc(la));
        if (FRESH.size > 500) FRESH.delete(FRESH.keys().next().value);
      }
    }
  }
  for (const x of stale) FRESHING.delete(x.key);
  return done;
}
/* 统一取数出口：优先走 ui.js 的 Net（带超时、退避重试、可读错误文案）；
   没有 Net（极少见）时退回原生 fetch。
   —— 页面与模块里的每一次取数都应该走它：裸 fetch 没有超时，
   上游挂起时请求会永久挂着（按钮一直转、状态永远不变），错误文案也是原始英文。 */
function netFetch(url, opts) {
  return (window.Net && window.Net.fetch) ? window.Net.fetch(url, opts) : fetch(url, opts);
}
/* 响应体只读一次，交出「解析出的 JSON」与「不是 JSON 时的那段原文」。
   为什么要有它：TextAI 那几处（型号列表 / 对话 / 流式 / 余额）自己发请求、不走 Api.rawFetch，
   以前每个调用点各写一遍 `try { r.json() } catch {}` —— 解析一失败正文就被扔掉，于是本地代理写在
   text/plain 里的那句真原因（打到哪一台、为什么连不上）在界面上只剩「HTTP 502」。
   `plain` 只在解析失败时才有内容：JSON 响应本来就该走 d，把整包 JSON 当错误文案糊到界面上是另一种难读
   （「没有返回内容」那种 200 空回复以前靠 'HTTP 200' 这句兜底才说得清，别把它换成一段正文）。
   原文交给 Api.errorMessage 兜底（见那里的 textMsg），两条路共用同一份「状态码 → 一句人话」。 */
async function respBody(r) {
  const x = await window.Net.readRes(r);
  return { d: (x.d && typeof x.d === 'object') ? x.d : {}, plain: x.parseErr ? x.txt : '' };
}

/* 读 OpenAI 风格的 SSE 流（文字 AI 的 stream:true）：一帧 `data: {json}`，收尾一帧 `data: [DONE]`。
   onDelta(片段, 种类) 按到达顺序回调，种类是 'content'（正文）或 'reasoning'（模型的思考过程）。
   返回 { text, reasoning, usage, done }；usage 取流里最后带的那一帧（要请求体带 stream_options 才有）。
   放在模块作用域、由 TextAI 调用：闭包里定义的函数跨闭包裸调会直接 ReferenceError。 */
async function readSseStream(res, onDelta, opts) {
  const out = { text: '', reasoning: '', usage: null, done: false };
  /* content / reasoning 可能是分段数组（[{type:'text',text:…}]）：只取文本段拼，
     直接 String(数组) 会把 [object Object] 写进正文。 */
  const sseText = v => {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    if (Array.isArray(v)) return v.map(x => (typeof x === 'string' ? x : sseText(x && (x.text || x.content)))).join('');
    return '';
  };
  const feed = frame => {
    const s = String(frame || '').trim();
    if (!s.startsWith('data:')) return;          // event:/id:/`: 心跳` 都不是内容
    const body = s.slice(5).trim();
    if (body === '[DONE]') { out.done = true; return; }
    let d = null;
    try { d = JSON.parse(body); } catch { return; }
    if (d && d.usage) out.usage = d.usage;
    const err = d && d.error && (d.error.message || d.error.code || d.error);
    if (err) throw new Error(typeof err === 'string' ? err : '上游在流里报了错');   // 流中途上游报错：让调用方拿到原因，别当成「说完了」
    const ch = (d && d.choices && d.choices[0]) || {};
    const delta = ch.delta || ch.message || {};
    const rc = sseText(delta.reasoning_content || delta.reasoning);
    if (rc) { out.reasoning += rc; if (onDelta) onDelta(rc, 'reasoning'); }
    const c = sseText(delta.content);
    if (c) { out.text += c; if (onDelta) onDelta(c, 'content'); }
  };
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    /* idle 超时：上游挂起且调用方没传 signal 时不能永久转圈。默认 60 秒无新帧判死并 cancel。 */
    const idleMs = (opts && opts.idleMs) || 60000;
    let buf = '', pos = 0;
    const drain = () => {
      /* SSE 的一条帧以空行结尾，但按行切就够：帧里的 JSON 不会带裸换行。
         用 pos 指针推进，长行不反复 slice 整串（旧写法 O(n²)）。 */
      let i;
      while ((i = buf.indexOf('\n', pos)) >= 0) { feed(buf.slice(pos, i)); pos = i + 1; }
      if (pos > 65536) { buf = buf.slice(pos); pos = 0; }
    };
    try {
      for (;;) {
        let timer = null;
        const chunk = await Promise.race([
          reader.read(),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('流式响应 ' + Math.round(idleMs / 1000) + ' 秒没有新内容，已停止等待')), idleMs);
          }),
        ]).finally(() => { if (timer) clearTimeout(timer); });
        if (chunk.done) break;
        buf += dec.decode(chunk.value, { stream: true });
        drain();
      }
      buf += dec.decode();
      drain();
      feed(buf.slice(pos));
    } catch (e) {
      try { await reader.cancel(); } catch (err) { /* 流已断，cancel 失败无事可做 */ }
      throw e;
    }
  } else {
    String(await res.text()).split('\n').forEach(feed);
  }
  return out;
}

/* ============================================================================
   Api —— 统一接口层（全站唯一出口）
     Api.setRegistry(REG) / Api.registry()      注册表（页面已有的 REG 传进来即可，避免重复请求）
     Api.prov(id|keyId|kind|relay)              找平台
     Api.key(prov) / Api.keyId(prov)            密钥（keyId 由 registry 声明，兼容早期别名）
     Api.request(prov, 'create'|'poll'|'list'…) 按端点名拼 URL 并请求（自动带密钥、错误可读）
     Api.create(prov, fields)                   按 registry 的 create 声明拼请求体
     Api.cancel(prov, id) / Api.detail(prov, id)
     Api.balance(prov, raw)                     按 balance.style 解析余额
     Api.listSources()                          按 relay+list 去重后的列表来源
     Api.mediaSrc / mediaKey / mediaExpired     媒体地址：外链→本地路由、素材身份、签名是否过期
     Api.healMedia(recs, {onFresh})             一批过期签名地址批量回源换新（页面不用自己判过期）
   ========================================================================== */
/* 顶层开关（create.topBools）在线上真正发什么值 —— **一处判据**，提交体与报价体都用它。
   默认就是布尔的开 / 关；声明了 `send: { on, off }` 的按那一对发别的形状 ——
   VGENV 的提示词优化就是这种：prompt_optimization 必须是**对象**（{mode:'enhance'} / {mode:'raw'}），
   发布尔或字符串上游一律 400（2026-10 实测）。 */
function topBoolValue(decl, on) {
  if (decl && decl.send) return on ? decl.send.on : decl.send.off;
  return !!on;
}
/* Api 本体按域拆在 web/domain/api/（core 注册表状态与错误文案 / registry 注册表与请求 /
   create 创建体拼装 / tasks 落盘缓存与轮询 / balance 余额与列表来源），域文件是经典脚本、
   在 shell.html 里排在本文件之前（只定义工厂、不求值业务），本文件保留顶层取数函数
   （mediaKey / netFetch / respBody 等全站裸调的全局面与 LIST_LIMIT_DEF，加载顺序
   api → assetlib → gen-forms 不变）并装配 Api 门面：对外接口与键序不变，调用方零改动。
   跨域件经 S 传递，注册表可变状态（_reg 一族）经访问器活绑定。 */
(function () {
  const S = {};
  const putApi = o => Object.defineProperties(S, Object.getOwnPropertyDescriptors(o));
  putApi(createApiCore(S));
  window.Api = Object.assign({},
    createApiRegistry(S), createApiCreate(S), createApiTasks(S), createApiBalance(S));
})();
