/* 助手域：历史任务卡片 —— 由 chat.js 按域机械拆出（纯搬移，不改逻辑与文案）。
   跨域状态住 state.js（活绑定读、setter 写），跨域函数经 deps 递入
   （后建域先给转发、调用时现取，与拆分前同一闭包里函数声明提升同义）。 */
import { CACHES, SCOPE_TYPE, esc, cap, num, when } from './state.js';

export function createChatCards(deps) {
  const {
    reg, push, node, openPanel, note,
  } = deps;

  /* ---------- 历史任务卡片：把本机缓存里的产物直接画进对话 ----------
     用户问「我之前做过什么」时，光念一份列表没用 —— 他要的是看见。
     图片直接显示、视频就地播、语音给播放器；媒体一律走 Api.mediaSrc
     （「统一路由」，绝不把上游签名外链直接塞进 src）。
     缩略图/抽帧/占位层/接线全交给 Wb.thumbs：标记、data-thumb-key、.tph 都是它生成的，
     接线放在**所有渲染路径的汇合处**（node() 每次重画都从这里走），所以不会再出现
  「新建的那几张永远不抽帧」那类只在某一条路径上接线的问题。 */
  const STUDIO_TAB = { 图片: 'image', 视频: 'video', 音频: 'audio', 音乐: 'audio' };
  /* ---------- history 的两条路：本地缓存 / 真去平台接口 ---------- */
  const HIST_NOTE = '这几张卡片和上面那份列表是同一批条目，用户已经能直接看图、播视频、听语音了 —— 照着说，别再让他去某一页自己找。';
  const histWhen = v => {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return n;                 // 毫秒时间戳
    const t = Date.parse(String(v == null ? '' : v));
    return Number.isFinite(t) ? t : 0;                          // ISO 字符串
  };
  const histMatch = (e, a, scope) => {
    if (scope !== 'all' && SCOPE_TYPE[scope].indexOf(String(e.type || '')) < 0) return false;
    const want = String(a.status || '').toLowerCase();
    if (want && String(e.status || '').toLowerCase() !== want) return false;
    const q = String(a.q || '').toLowerCase();
    if (!q) return true;
    return [e.prompt, e.providerName, e.provider, e.model, e.type, e.genId, e.id, e.status]
      .map(x => String(x == null ? '' : x)).join(' ').toLowerCase().indexOf(q) >= 0;
  };
  /* 两条路共用的收尾。**卡片与列表必须是同一批** —— 画一套、念另一套，
     用户盯着眼前的东西却听你报别的数字，那比查不到更坏。
     排序按时间倒序：limit 越小越该给「最近的」，而平台列表的顺序不保证（有的按创建、有的按更新）。 */
  function histOut(rows, a, extra) {
    const n = Math.min(num(a.limit, 6), 24);
    const draw = a.show !== false;
    const sorted = rows.slice().sort((x, y) => histWhen(y.created || y.ts) - histWhen(x.created || x.ts));
    const pick = sorted.slice(0, n);
    const out = Object.assign({}, extra || {});
    delete out.tag; delete out.卡片标题;      // 只给界面用的字段，不进模型看到的返回值
    if (draw && pick.length) {
      const tag = (extra && extra.tag) || '';
      showCards(pick, (tag ? tag + ' · ' : '') + ((extra && extra.卡片标题) || '本机历史任务'));
    }
    out.命中 = rows.length;
    out.画在下面 = draw ? pick.length + ' 条' : '0 条（show=false）';
    out.条目 = pick.map(e => ({
      类型: e.type || '', 平台: e.providerName || e.provider || '', 型号: e.model || '',
      状态: e.status || '', 有产物: !!e.src, 时长: e.duration || null,
      时间: when(e.created || e.ts), 任务号: e.genId || e.id || '', 提示词: cap(e.prompt, 200),
    }));
    out.说明 = pick.length ? HIST_NOTE
      : (rows.length ? '命中 ' + rows.length + ' 条，一次只画 ' + n + ' 条；要看更多就带上更明确的 status 或 q。'
        : ((extra && extra.没命中) || '没有命中的条目。'));
    return out;
  }
  /* ① 本机缓存：立刻返回，但**只反映「这个浏览器上次拉到过什么」**。 */
  function localHistory(a) {
    if (!window.AssetLib) return '没加载资产库模块';
    const scope = String(a.kind || a.scope || 'all').toLowerCase();
    if (scope !== 'all' && !SCOPE_TYPE[scope]) return 'kind 只认 image / video / audio / all';
    const all = [];
    Object.keys(CACHES).forEach(k => AssetLib.listCache(k).read().forEach(e => { if (e) all.push(e); }));
    const rows = all.filter(e => histMatch(e, a, scope));
    return histOut(rows, a, {
      来源: '本机列表缓存（这个浏览器上次拉到过什么）',
      卡片标题: '本机历史任务',
      本机共: all.length,
      tag: scope === 'all' ? '' : window.provKindZh(scope),
      没命中: '本机缓存里没有命中的条目。这**只反映这个浏览器上次拉到过什么**，不代表平台上真的没有 —— '
        + '别把空结果说成「你没做过」。要平台账号里的全部任务，改用 history {"remote": true} 去问接口。',
    });
  }
  /* ② 真去平台列表接口查。走 **AssetLib.load** —— 它按 Api.listSources() 把所有声明了
     endpoints.list 的平台挨个拉一遍，并归一成与本机缓存同构的条目。
     刻意不自己拼 URL、不写第二份归一化：接口形状各家不同，registry 的 list.map 就是那份映射。
     三件必须照实说的：
       · 没声明 endpoints.list 的平台**查不了**（上游只给单任务查询，比如 MiniMax 视频）——
         那不是「那边没有任务」，是那个平台根本没有列表接口。
       · 列表接口动辄 6~14 秒，所以先在对话里说一声「去问平台了」，别让人对着「正在写…」干等。
       · 这条路会顺手把这批产物存进本机资产库（AssetLocal.scan，默认开，可在设置页关）。 */
  async function remoteHistory(a) {
    if (!window.AssetLib) return '没加载资产库模块';
    const scope = String(a.kind || a.scope || 'all').toLowerCase();
    if (scope !== 'all' && !SCOPE_TYPE[scope]) return 'kind 只认 image / video / audio / all';
    const r = await reg();
    const only = String(a.provider || '').trim();
    const ids = only ? [only] : null;
    const srcs = Api.listSources({ kinds: scope === 'all' ? null : [scope], ids: ids });
    push('step', '去平台问一次（' + (only ? (Api.prov(only) || {}).name || only : '所有有列表接口的平台')
      + '：' + (srcs.length ? srcs.map(s => (s.prov && s.prov.name) || s.key).join('、') : '一家都没有')
      + '）—— 列表接口可能要十几秒…');
    const res = await AssetLib.load({
      reg: r,
      kinds: scope === 'all' ? null : [scope],
      ids: ids,
      pages: Math.min(num(a.pages, 2), 5),
      accept: scope === 'all' ? null : e => SCOPE_TYPE[scope].indexOf(String(e.type || '')) >= 0,
    });
    const all = res.entries || [];
    const rows = all.filter(e => histMatch(e, a, scope));
    /* 查不了的那几家要说清是「没有列表接口」，不是「没查到任务」。
       也跟本次的 kind / provider 过滤对齐 —— 用户只问图片时，别拿一堆视频平台来烦他。 */
    const noList = (r.providers || [])
      .filter(p => p.kind && p.kind !== 'text' && (scope === 'all' || p.kind === scope))
      .filter(p => !only || p.id === only)
      .filter(p => !(p.list && p.endpoints && p.endpoints.list))
      .map(p => p.name || p.id);
    const failed = Object.keys(res.failed || {}).map(k => {
      const p = Api.prov(k);
      return ((p && (p.name || p.id)) || k) + '：' + cap((res.errors || {})[k] || '读不到');
    });
    const out = histOut(rows, a, {
      来源: '平台列表接口（刚拉的实时数据）',
      卡片标题: '平台历史任务（刚拉的）',
      问了哪些平台: srcs.length ? srcs.map(s => (s.prov && s.prov.name) || s.key) : ['（一家都没有）'],
      拉到: all.length,
      tag: scope === 'all' ? '' : window.provKindZh(scope),
      没命中: all.length
        ? '这次拉到 ' + all.length + ' 条，但按条件没命中。要看全部就去掉 q / status。'
        : '这次一家都没拉到条目。注意：**没有列表接口的平台根本查不了**（见下面「查不了的平台」），'
          + '别把「查不了」说成「那边没有」。',
    });
    if (res.hasMore) out.还有更多 = '还有没翻到的页；要数全部就调大 pages（每页一次请求，别开太大）';
    if (noList.length) out.查不了的平台 = noList.concat(' —— 这几家上游只给单任务查询，没有列表接口，问了也查不到');
    if (failed.length) out.这次没拉通 = failed;
    return out;
  }
  /* 卡片标题要说清这批条目是从哪来的：remote 那批是刚拉的实时数据。
     两条路都写成「本机历史任务」的话，用户会以为眼前看到的还是老缓存。 */
  function showCards(items, title) {
    push('cards', (title || '本机历史任务') + ' ' + items.length + ' 条', { items: items });
  }
  function cardsNode(m) {
    const wrap = document.createElement('div');
    wrap.className = 'ac-cards';
    const hd = document.createElement('div');
    hd.className = 'ac-cards-hd';
    hd.textContent = m.t || '本机历史任务';
    wrap.appendChild(hd);
    (m.items || []).forEach(e => wrap.appendChild(cardEl(e)));
    return wrap;
  }
  function cardEl(e) {
    const d = document.createElement('div');
    d.className = 'ac-card';
    const type = String(e.type || '');
    const kind = window.mediaKindOf(type);
    const th = (window.Wb && Wb.thumbs) ? Wb.thumbs : null;
    let src = '';
    try { src = e.src ? Api.mediaSrc(e.src) : ''; } catch (err) { src = ''; }
    if (src) {
      const box = document.createElement('div');
      box.className = 'ac-card-media';
      if (window.isAudioType(type)) {
        box.innerHTML = '<audio class="ac-aud" controls preload="none" src="' + esc(src) + '"></audio>';
      } else if (th) {
        /* inline：即使抽帧缓存里已有首帧也仍然出 <video>，把那一帧当 poster ——
           对话里要看的就是「能播」，不是一张点不动的静帧海报。 */
        box.innerHTML = kind === 'video'
          ? th.mediaHTML(src, { inline: true, mediaAttrs: 'class="ac-vid" controls preload="metadata" playsinline' })
          : th.mediaHTML(src, { type: 'image', mediaAttrs: 'class="ac-img" loading="lazy" alt=""' });
      } else {
        box.innerHTML = kind === 'video'
          ? '<video class="ac-vid" controls preload="metadata" playsinline src="' + esc(src) + '"></video>'
          : '<img class="ac-img" loading="lazy" alt="" src="' + esc(src) + '">';
      }
      d.appendChild(box);
      const m0 = box.querySelector('video, img');
      if (m0 && th) { try { th.bind(box, m0, src); } catch (err) {} }
    }
    const bd = document.createElement('div');
    bd.className = 'ac-card-bd';
    const meta = [type, e.providerName || e.provider, e.model, e.status,
      e.duration ? (window.Wb && Wb.fmtSec ? Wb.fmtSec(e.duration) : (e.duration + ' 秒')) : '', when(e.created || e.ts)].filter(x => x != null && x !== '').join(' · ');
    const metaEl = document.createElement('div');
    metaEl.className = 'ac-card-meta';
    metaEl.textContent = meta;
    bd.appendChild(metaEl);
    if (e.prompt) {
      const p = document.createElement('div');
      p.className = 'ac-card-prompt';
      p.textContent = cap(e.prompt, 220);
      bd.appendChild(p);
    }
    const ft = document.createElement('div');
    ft.className = 'ac-card-ft';
    const id = e.genId || e.id || '';
    if (id) { const s = document.createElement('span'); s.className = 'ac-card-id'; s.textContent = '任务号 ' + id; ft.appendChild(s); }
    const tab = STUDIO_TAB[type];
    if (tab) {
      const go = document.createElement('button');
      go.className = 'ac-card-go';
      go.textContent = '去工作台看';
      go.onclick = () => { try { location.hash = '#studio.html?t=' + tab; openPanel(); } catch (err) { Toast.warn('跳转失败：' + errText(err)); } };
      ft.appendChild(go);
    }
    if (src) {
      const dl = document.createElement('button');
      dl.className = 'ac-card-go';
      dl.textContent = '下载';
      /* 扩展名与资产库 / 工作台 / 收藏同一个口径（ui-pure.js 的 `fileExtOf`）：
         先认条目自带的 format，推不出才按类型兜底。以前这一份兜底猜的是 mp3，
         而语音台的默认产物档是 wav —— 同一条没带 format 的配音从助手卡片下回来是 .mp3。 */
      const ext = window.fileExtOf(e);
      /* 优先用条目自带的下载路由（/asset/…?dl=1 或 /fetch?url=…&dl=1）：
         那条路由已经把「取哪个字节」准备好了，直接拿显示用的 src 去取有时会命中签名地址的缩略档。 */
      const url = e.dl || src;
      /* Wb.save 是 async：try/catch 接不住它的 reject，得 await（和 workbench.js 里那处一样）。
         先禁用再点，否则连点两下就是两个下载。 */
      dl.onclick = async () => {
        const old = dl.textContent;
        dl.disabled = true; dl.textContent = '下载中…';
        try { await Wb.save(url, (id || type || 'media') + '.' + ext); }
        catch (err) { note('下载失败：' + cap((err && err.message) || err, 90), 'warn'); }
        finally { dl.disabled = false; dl.textContent = old; }
      };
      ft.appendChild(dl);
    }
    bd.appendChild(ft);
    d.appendChild(bd);
    return d;
  }


  return {
    STUDIO_TAB, HIST_NOTE, histWhen, histMatch, histOut, localHistory, remoteHistory, showCards, cardsNode, cardEl,
  };
}
