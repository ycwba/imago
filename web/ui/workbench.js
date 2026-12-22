/* ============================================================================
   workbench.js —— 三个工作台（图片 / 视频 / 语音）的公共任务层
   ---------------------------------------------------------------------------
   为什么要有这个文件：这三个页面 80% 的行为是同一件事 —— 拉任务、轮询状态、
   渲染卡片、取消 / 重试 / 删除、保存产物、分页搜索、本地历史。以前每个页面各写
   一套，于是同一个功能出现三种行为（例如「取消」只有视频台有，「重试」图片台没有，
   历史条数上限三个台各不相同）。这里把它收敛成一份实现，三个页面共用。

   用法（页面里）：
     Wb.ST              状态文案（三台统一）
     Wb.isRunning(t) / Wb.isFailed(t) / Wb.stText(s)
     Wb.actsHTML(t, o)  卡片底部那排按钮的 HTML（顺序/文案/危险色三台一致）
     Wb.actsHTML(t, { items })  非任务卡的私有动作条也走这一份（结构 / 危险色 / 转义一致）
     Wb.bindActs(el, t, o)  给上面那排按钮接线（取消/重试/删除都带确认与报错）
     Wb.favBtnHTML(e) / Wb.bindFavBtn(el, e)  卡面那颗星（★ 收藏），资产库与工作台共用
     Wb.History.read(kind) / Wb.History.write(kind, list)   带版本与上限的本地历史
     Wb.Blobs.put(k, blob) / get(k) / del(k)               大文件（参考音频等）存 IndexedDB
     Wb.blob(url) / Wb.save(url, name)                       产物下载（先判 HTTP 状态，再走浏览器默认下载）
     Wb.poller({...})   轮询器：没任务就休眠、连续失败会提示并退避、切走标签页自动暂停
     Wb.searchNote(n)   搜索框旁的「仅筛选已加载的 N 条」说明
     Wb.ready({...})    生成按钮的就绪状态：禁用 + 悬停说明一直在，按钮下方那行原因等用户动过手才显示
     Wb.thumbs.*        缩略图缓存（视频首帧 + 图片，全站共用一份）
     Wb.vframe.*        浏览器内取视频帧（首帧槽位选视频 / 接上一镜尾帧，共用一份）
   ========================================================================== */
(function () {
/* 过期签名任务的共享换新队列（_healJob 用）：攒 800ms 一批，同一素材在途只发一次。 */
let HEAL_QUEUE = [], HEAL_TIMER = 0, HEAL_WAIT = null;
  const esc = s => window.esc(s);          // 唯一实现在 ui.js
  const kindRank = t => window.mediaKindRank(t);   // 文件类型档位顺序的唯一实现在 ui.js

  /* ---------- 状态：三台共用同一套文案与判定 ----------
     文案表尽量把各家平台的措辞都收进来（succeeded / success / completed、queued / pending / waiting…），
     否则卡片上会直接摆一个英文原词，看着像状态没解析出来。 */
  const ST = {
    creating: '创建中', created: '创建中', init: '创建中', initialized: '创建中', submitted: '已提交',
    queued: '排队中', queue: '排队中', queuing: '排队中', pending: '排队中', waiting: '排队中', scheduled: '排队中',
    running: '生成中', processing: '生成中', progress: '生成中', synthesizing: '合成中',
    succeeded: '已完成', succeed: '已完成', success: '已完成', successful: '已完成',
    done: '已完成', completed: '已完成', complete: '已完成', finished: '已完成', ready: '已完成',
    failed: '生成失败', fail: '生成失败', error: '生成失败', aborted: '已中止', rejected: '被拒绝',
    uncertain: '结果未知',
    cancelled: '已取消', canceled: '已取消', expired: '已过期', invalid: '无效',
  };
  /* 兜底词表：判定的**唯一判据**是 api.js 的 Api.classifyStatus（它认 registry 的 statusMap），
     下面这两份补的是「这一个词平台没进 statusMap」那一种，不是「api.js 没加载」那一种
     （api.js 由外壳静态加载，页面脚本顺序不该成为判据）。 */
  const RUNNING = ['creating', 'created', 'init', 'initialized', 'submitted', 'queued', 'queue', 'queuing',
    'pending', 'waiting', 'scheduled', 'running', 'processing', 'progress', 'synthesizing'];
  const FAILED = ['failed', 'fail', 'error', 'aborted', 'rejected', 'cancelled', 'canceled', 'expired', 'invalid'];
  const cls = s => Api.classifyStatus(null, s);
  /* 空状态不算「活的」：本地记录刚建出来时 status 可能还没写，判成在跑会让轮询器永远扫它。 */
  const norm = s => String(s == null ? '' : s).trim().toLowerCase();
  const stLive = s => { const t = norm(s); if (!t) return false;
    const c = cls(t); return c ? (c === 'running' || c === 'queued') : RUNNING.includes(t); };
  const stBad = s => { const t = norm(s); if (!t) return false;
    const c = cls(t); return c ? c === 'failed' : FAILED.includes(t); };

  /* ---------- 本地历史：统一 key / 上限，各台都走这一份 ---------- */
  /* 条数上限：2026-10 用户要求「各种功能都不要加限制」，从 200 提到 2000。
     它仍然不是「随便定的一个数」：localStorage 总共只有 5MB，而列表是**整批重新序列化**
     写回去的，一条不受限地堆下去，迟早撞配额 —— 那时的表现是所有历史一起写不进去。
     所以这里留一个很宽的上限，同时保留下面的降级路径（写不下就砍半、再只留最近 20 条，
     并且**返回真正存下来的那一段**，不让调用方以为全存上了）。
     上限只对「本机历史」这一类**冗余记录**有意义：真正的产物在平台上、在 .assets 里，
     这里丢的是索引不是东西。
     注意：视频/图像两类任务卡片全部来自平台接口，本地不留任务记录（只有首屏缓存），
     只有**同步合成的语音**例外 —— 上游没有任务号，本机记录就是它唯一的凭据。
     image 这一条是三个工作台合并成 studio.html 之前留下的键（sparkcine_gallery）：
     新页面不再写它，但用户的 localStorage 里还有，所以规格留着 —— 设置页「清缓存」那一节
     按这张表渲染，直接删掉这一条会让这份用户数据既没人写、也没人能清。 */
  const HISTORY = {
    image: { key: 'sparkcine_gallery', cap: 2000, label: '生图历史（已不再写入）',
      strip: it => { const o = { ...it }; delete o._blob; return o; } },
    audio: { key: 'audio_tasks', cap: 2000, label: '语音任务',
      // 参考音频的 base64 有十几 MB，绝不能进 localStorage（以前就是它把整批历史写崩的）
      strip: t => { const o = { ...t }; delete o.voiceRef; return o; } },
  };

  /* ---------- 历史落盘的通用瘦身 ----------
     单条记录里出现「内联二进制」（dataURL / 超长 base64）时绝不能进 localStorage：
     一条参考音频就有十几 MB，写一次就把整批历史顶掉。
     以前靠每个台在 strip 里手工 delete 字段，新加一个字段漏了就再炸一次
     （历史上真发生过：语音台参考音频把整批历史写崩）。这里按**体积特征**兜底，
     与字段名无关 —— 以后新加的字段不会再踩同一个坑。 */
  const SLIM_TEXT = 20000;      // 短于此的字符串直接当正常文本留下；再长还要看下一条那个「像不像内联二进制」的判据，所以一篇几万字、带空格与换行的提示词照样原样留着
  function looksInlineBinary(v) {
    if (typeof v !== 'string') return false;
    if (v.startsWith('data:') && v.length > 512) return true;             // dataURL：一律不落盘
    if (v.length < SLIM_TEXT) return false;
    // 超长、不含空白、且全是 base64 字符 → 视为内联二进制（正常文本几乎不会长这样）
    return /^[A-Za-z0-9+/=]+$/.test(v.slice(0, 4096));
  }
  function slimForStorage(v, depth) {
    if (depth > 6) return undefined;
    if (Array.isArray(v)) return v.map(x => slimForStorage(x, depth + 1)).filter(x => x !== undefined);
    if (v && typeof v === 'object') {
      const out = {};
      Object.keys(v).forEach(k => {
        const val = v[k];
        if (k === '_blob' || looksInlineBinary(val)) return;
        const w = slimForStorage(val, depth + 1);
        if (w !== undefined) out[k] = w;
      });
      return out;
    }
    return v === undefined ? undefined : v;
  }

  /* ---------- 大文件存储（IndexedDB）：参考音频、参考视频这类大对象 ----------
     开库与事务用 ui.js 的 Kv（全项目唯一一份），库/表名也只在那边的登记表里写一次（blobs = wb_blobs/blobs）。
     取用时才查登记表：ui.js 理论上可能晚于本模块加载，别在模块顶层就 window.Kv.* */
  const blobsKv = () => window.Kv.at('blobs');
  const tx = (mode, fn) => blobsKv().tx(mode, fn);

  /* ---------- 续拉的「什么时候该拉」：哨兵与容器滚共用的一份判据 ----------
     提前量按**视口高度**算，不写死 300px：一次冷请求要好几秒（实测 VGENV 一页 5.2 秒、
     SparkCine 2.9 秒），余量只有 300px 时用户永远是在底部原地等满一轮。
     追轮上限（一次触发最多连着拉几批）也从这一处来 —— 页面各自 guard 20 的写法会失控。 */
  const LEAD_VH = 1.5;
  const PULL_MAX_ROUNDS = 8;
  const pullLeadPx = h => Math.max(240, Math.round((Number(h) || 0) * LEAD_VH) || 240);
  /* near() 判「还贴着底」，step() 真去拉一批。
     **只有 step 返回 Promise 才追下一轮** —— 角色库 / 收藏那两页的回调是纯本地翻页（同步返回），
     给它们追轮就是一圈空转；反过来资产库 / 工作台返回真请求，才需要「拉完还贴着就接着拉」。
     单飞锁 busy 也在这里：一次滚动会连发几十个事件，同一个续拉不许排成一串。 */
  function makePuller(near, step) {
    let busy = false;
    return async () => {
      if (busy) return;
      busy = true;
      try {
        for (let round = 0; round < PULL_MAX_ROUNDS && near(); round++) {
          let r;
          try { r = step(); } catch (e) { console.warn('[pager] 续拉回调出错', e); break; }
          if (!r || typeof r.then !== 'function') break;
          try { await r; } catch (e) { console.warn('[pager] 续拉失败，这一轮不再追', e); break; }
        }
      } finally { busy = false; }
    };
  }

  /* ---------- 跨页 / 跨标签的「这边数据变了」总线 ----------
     为什么要有这一份：旧外壳换页时会把那一份 iframe 整个拆掉重建（现在是常驻页面池），
     所以每一页的轮询器只在自己活着的那段时间管用。用户停在资产库上时，工作台的轮询器已经不存在了，
     那边刚提交的任务这一页既不在列表里、也没人去问；反过来停在工作台时，导演台/短剧提交的任务同理。
     表现就是用户说的那句「任务状态变了，不手动刷新页面卡片就不会自动变」。
     BroadcastChannel 同源通用（同一标签页里的各个 iframe 之间、以及各标签页之间都能收到），
     但**不会回声给发消息的那一个 channel 对象** —— 而本页恰恰也需要收到（刚存好一份产物的那
     一页正是「右栏该出现成品」的那一页），所以 busEmit 里先手动跑一遍本地订阅者，再交给 channel。
     三种消息：
       · 'create' —— 某处提交了一条真任务（api.js 的 Api.request 那一个出口）
       · 'task'   —— 某页的轮询器问到了状态变化（Wb.poller 自己判的 dirty）
       · 'local'  —— 某页刚往本机落了一份产物字节（AssetLocal 的镜像队列）
     发的人只管发，收的人自己决定怎么补（各页订阅后按 Wb.busRefresh 合流，重拉一次列表）。
     不会形成回声风暴：'task' 只在**状态真的翻转**那一次发，收到重拉列表并不再翻转；
     'create'/'local' 同理各只发一次。没有 BroadcastChannel 的老浏览器只剩本页那一份，
     行为不比原来差（原来连这一份都没有）。 */
  const BUS = (function () {
    let ch = null;
    try { if (window.BroadcastChannel) ch = new BroadcastChannel('wb-bus'); } catch (e) { ch = null; }
    const subs = new Set();
    if (ch) ch.onmessage = e => {
      const d = e.data || {};
      for (const f of subs) { try { f(d.kind || '', d.detail || null); } catch (err) { console.warn('[Wb] 总线订阅者出错：', err); } }
    };
    return { ch, subs };
  })();

  /* 卡片列表的焦点锚（全站唯一一份，Wb.cards 与各页 v-for 列表共用）。
     重画会把焦点所在的输入框整片换掉：正在打字那一格丢了焦点、光标跳到开头。这里记下
     「焦点在 root 里、挂在哪一格、锚点名是什么、光标第几个字符」，返回重画之后放回去那一句；
     焦点本来不在列表里时返回空转，调用方不用判。
     锚点名默认 data-f / data-act / data-a（输入框、按钮、素材行都挂这三枚之一）。 */
  function anchorCardFocus(root, attrs) {
    const box = (typeof root === 'string') ? document.getElementById(root) : root;
    const a = document.activeElement;
    if (!box || !a || a === document.body || !box.contains(a)) return () => {};
    const ks = (attrs && attrs.length) ? attrs : ['data-f', 'data-act', 'data-a'];
    let key = '';
    for (const k of ks) { const v = a.getAttribute(k); if (v) { key = v; break; } }
    if (!key) return () => {};
    const pos = typeof a.selectionStart === 'number' ? a.selectionStart : -1;
    let host = a;
    while (host.parentElement && host.parentElement !== box) host = host.parentElement;
    const sel = ks.map(k => '[' + k + '="' + CSS.escape(key) + '"]').join(', ');
    return () => {
      /* 还在原来那一格里就只在那一格找：两格都有 `data-act="copy"` 时不会点错卡片 */
      const where = (host.isConnected && box.contains(host)) ? host : box;
      const t = where.querySelector(sel);
      if (!t) return;
      /* preventScroll：这一格是为了**续上打字**才把焦点放回去的，不是要把视口拽过去。
         不带这个旗标，浏览器会把这一格滚进视野 —— 用户明明在看别处（列表轮询每几秒重画一次），
         视角却被这一格拽走，正是「点一下 / 等一下，视口就跳了」那一族。 */
      try { t.focus({ preventScroll: true }); } catch (e) { try { t.focus(); } catch (e2) { /* 放不回去就算了 */ } }
      if (pos >= 0 && t.setSelectionRange) { try { t.setSelectionRange(pos, pos); } catch (e) { /* 只读与 number 这类输入框没有选区：放不回去就算了，焦点已经回到这一格 */ } }
    };
  }

  /* 空态（全站一份）：`why` 是给人看的几行字（逐行转义），`action` 是页面给的一小段按钮 HTML。
     以前各页各拼 `<div class="empty">…</div>`，间距与「为什么空 / 下一步做什么」的写法都不同。 */
  const emptyHTML = (why, action) => {
    const lines = Array.isArray(why) ? why : [why];
    return '<div class="empty">' + lines.map(x => esc(String(x == null ? '' : x))).join('<br>')
      + (action ? ' ' + action : '') + '</div>';
  };

  /* 筛选工具条（全站一份）：芯片行 + 搜索框 +（可选）调用方按钮 + 计数。
     以前收藏 / 素材库 / 资产库 / 工作台 / 画布各自拼这一段（连搜索防抖都有的页有、有的页没有），
     改一处宽度或焦点样式要挨个页面追。这里只收「结构 + 接线」：
       · 芯片仍由 ui.js 的 Chips.render 画，本模块不另写一份芯片渲染；
       · 各页自己的 AI 按钮等通过 extraHTML / betweenHTML / headHTML / tailHTML 传入，
         它们与动态值一样由调用方负责转义（本模块只把 input / cnt 里的文本 esc 一遍）。
     html(o)  纯拼字符串：<span class="chips"> + <input type="search"> + extraHTML + <span class="cnt">；
              外层默认 .toolbar，资产库那种 .frow 由 o.cls 指定，o.cls:'' 表示不要外层（页面自己给）。
              o.chips === null 时整格芯片不画（画布库那种只有搜索框的档）。
     bind(host, o) 把 html 生成物灌进 host 并接线，返回把手：
              setChips(list, value, onPick, opt) / setCount(text) / setQuery(text, run) /
              setPlaceholder(text) / value() / focus() / markApplied(text) / destroy()
     o 的搜索项：q（初始文字）、placeholder、inputId / inputClass / inputAttrs、
              onSearch(q)、onEscape、onKey。
     搜索只有这三条出口，不另画「搜索」按钮：回车 = 搜 / 失焦（点到框外）= 搜 /
     清空输入框 = 当场取消筛选。AI 搜索那颗由调用方放进 extraHTML（AiFind.btnHTML）。
     markApplied(text)：AI 已经把这句话消化成条件 / 挑选集合时由调用方登记 ——
     之后失焦不会再把同一句当普通搜索跑一遍（那样会把 AI 的结果当场冲掉）。
     计数不算芯片：o.cnt:false 表示这一行没有计数（studio 搜索框那一组）。 */
  const filterBar = {
    html(o = {}) {
      const oo = o || {};
      const attrText = obj => Object.keys(obj || {}).map(k => {
        if (!/^[A-Za-z_:][-A-Za-z0-9_:.]*$/.test(k)) return '';    // 属性名只认合法形状，别让调用方拼出事件处理器
        const v = obj[k];
        if (v === false || v == null) return '';
        return v === true ? ' ' + k : ' ' + k + '="' + esc(String(v)) + '"';
      }).join('');
      const cls = oo.cls == null ? 'toolbar' : String(oo.cls);
      const bits = [];
      bits.push(oo.headHTML || '');
      if (oo.chips !== null) bits.push('<span class="chips"></span>');
      bits.push(oo.betweenHTML || '');
      bits.push('<input type="search"' + (oo.inputClass ? ' class="' + esc(String(oo.inputClass)) + '"' : '')
        + attrText({ id: oo.inputId, placeholder: oo.placeholder, value: oo.value, 'aria-label': oo.ariaLabel })
        + attrText(oo.inputAttrs) + '>');
      bits.push(oo.extraHTML || '');
      if (oo.cnt !== false) {
        bits.push('<span class="cnt' + (oo.cntClass ? ' ' + esc(String(oo.cntClass)) : '') + '">'
          + esc(oo.cntText == null ? '' : oo.cntText) + '</span>');
      }
      bits.push(oo.tailHTML || '');
      const body = bits.join('');
      return cls ? '<div class="' + esc(cls) + '">' + body + '</div>' : body;
    },
    bind(host, o = {}) {
      const el = typeof host === 'string' ? document.getElementById(host) : host;
      if (!el) return null;
      const oo = o || {};
      el.innerHTML = filterBar.html({ ...oo, cls: '' });   // host 自己就是这一行的外层（.toolbar / .frow / .pgroup 里的 .fb-host）
      const chipsEl = el.querySelector('.chips');
      const input = el.querySelector('input[type="search"]');
      const cntEl = el.querySelector('.cnt');
      let onFilter = oo.onFilter || null;
      /* 上一次真正跑过的词：失焦时拿它判「变没变」，AI 消化过的那句由调用方 markApplied 登记。 */
      let lastQ = input ? String(input.value || '') : '';
      if (input && oo.q != null) { input.value = String(oo.q); lastQ = input.value; }
      const applyQ = v => {
        const s = v == null ? '' : String(v);
        lastQ = s;
        if (oo.onSearch) oo.onSearch(s);
      };
      /* 清空输入框 = 取消筛选（普通词与 AI 条件一起收回）：不等回车，也不等失焦。 */
      const onInputEvt = () => {
        if (!input || input.value !== '' || lastQ === '') return;
        applyQ('');
      };
      const onSearchKey = e => {
        if (e.key === 'Enter' && oo.onSearch) { e.preventDefault(); if (input) applyQ(input.value); }
        else if (e.key === 'Escape' && oo.onEscape) {
          e.preventDefault();
          if (input) input.value = '';
          oo.onEscape(e);
        }
        if (oo.onKey) oo.onKey(e);
      };
      /* 失焦 = 普通搜索（用户点去了别处）。焦点落在组内（AI 搜索按钮、芯片的 ✕）时不算离开；
         词没变就不重跑：翻到后面的页再点卡片，不该被弹回第一页。 */
      const onBlur = () => {
        setTimeout(() => {
          if (!input || el.contains(document.activeElement)) return;
          if (input.value !== lastQ) applyQ(input.value);
        }, 0);
      };
      if (input) {
        input.addEventListener('input', onInputEvt);
        input.addEventListener('keydown', onSearchKey);
        input.addEventListener('blur', onBlur);
      }
      const api = {
        el, input, chipsEl, cntEl,
        setCount(text) { if (cntEl) cntEl.textContent = text == null ? '' : String(text); return api; },
        setChips(list, value, onPick, opt) {
          if (onPick) onFilter = onPick;
          if (chipsEl && window.Chips) {
            window.Chips.render(chipsEl, list || [], value, v => { if (onFilter) onFilter(v); }, opt || oo.chipOpt);
          }
          return api;
        },
        setQuery(text, run) {
          if (input) input.value = text == null ? '' : String(text);
          if (run) applyQ(input ? input.value : '');
          return api;
        },
        setPlaceholder(text) { if (input) input.placeholder = text == null ? '' : String(text); return api; },
        value() { return input ? input.value : ''; },
        /* AI 已经把这句话消化掉了：登记成「跑过的词」，失焦时不再当普通搜索重跑。 */
        markApplied(text) { lastQ = text == null ? '' : String(text); return api; },
        /* 焦点送进搜索框只是为了「光标接着打」→ 不许抢视口（window.focusQuiet） */
        focus() { if (input) { if (window.focusQuiet) window.focusQuiet(input); else input.focus(); } return api; },
        destroy() {
          if (input) {
            input.removeEventListener('input', onInputEvt);
            input.removeEventListener('keydown', onSearchKey);
            input.removeEventListener('blur', onBlur);
          }
        },
      };
      if (chipsEl && oo.chips) api.setChips(oo.chips, oo.value, oo.onFilter);
      if (cntEl && oo.cntText != null) cntEl.textContent = String(oo.cntText);
      return api;
    },
  };

  /* 文件类型筛选（全部 / 视频 / 图片 / 音频）：全站一份 —— 工作台 / 收藏页 / 资产库三处共用。
     形状照工作台原来那副：.ui-seg 分段控件 + 每档一枚计数芯片（.seg-n）。
     以前三页三副样子：工作台自己拼 innerHTML、收藏页走 filterBar 的芯片行、资产库走 Chips.render 的芯片行
     —— 用户点名：这几页的「文件类型筛选」该用工作台那一副。先把它收成公共件，三页共用。

     公共件只管「画与接线」：档位表、每档条数、点完之后做什么，都由页面给。
     各页的内部值口径不一样（工作台用 mtype、收藏页用中文、资产库经 typeKey 归一），**都不归这里管**。

     行为照搬工作台原来那份（studio.js 的 paintCounts），别另发明：
       · 档位集合不变时**不重建 DOM**（照 dataset.kinds 那套口径）—— 每次重画都重建会闪、丢焦点；
       · 计数刷新只改文本 + .on，不重排；
       · **页面给的每一档恒画**：「这一档现在 0 条」不许多藏一颗 —— 资产是分几批到的（本机账 → 各平台列表），
         藏掉会让音频那一档过一会儿才冒出来、整排跟着左右挪。
       · **顺序在这里定一次**：按 ui.js 的 mediaKindRank 排（全部 → 视频 → 图片 → 音频），
         页面给数组的顺序不作数；三档之外的档名落到末尾并保持页面自己的相对顺序。
     选中态统一 .on（与 Chips.render 同一枚 class，不分两派）。 */
  const kindFilter = {
    normKinds(list) {
      return (list || []).map(k => (Array.isArray(k)
        ? [String(k[0]), k[1] != null ? String(k[1]) : String(k[0])]
        : [String(k), String(k)]))
        .sort((a, b) => kindRank(a[0]) - kindRank(b[0]));
    },
    html(o = {}) {
      const oo = o || {};
      const kinds = kindFilter.normKinds(oo.kinds);
      return kinds.map(k => '<button type="button" data-k="' + esc(k[0]) + '">' + esc(k[1])
        + (oo.count ? '<span class="seg-n">0</span>' : '') + '</button>').join('');
    },
    bind(host, o = {}) {
      const el = typeof host === 'string' ? document.getElementById(host) : host;
      if (!el) return null;
      /* 挂一枚旗标：全站认「文件类型筛选」就认它（页面上还有别的 .ui-seg ——
         工作台左栏那颗是「生成类型」开关，不是这一族）。判据也靠它定位。 */
      el.setAttribute('data-kind-filter', '1');
      const oo = o || {};
      let kinds = kindFilter.normKinds(oo.kinds);
      let value = oo.value != null ? String(oo.value) : (kinds.length ? kinds[0][0] : '');
      let countFn = typeof oo.count === 'function' ? oo.count : null;
      let onPick = oo.onPick || null;

      const rebuild = () => {
        const want = kinds.map(k => k[0]).join('|');
        if (el.dataset.kinds === want) return;
        el.dataset.kinds = want;
        el.innerHTML = kindFilter.html({ kinds, count: countFn });
      };
      const paint = () => {
        rebuild();
        el.querySelectorAll('button[data-k]').forEach(b => {
          const k = b.dataset.k || '';
          const segN = b.querySelector('.seg-n');
          if (segN) segN.textContent = countFn ? Number(countFn(k) || 0) : 0;
          b.classList.toggle('on', k === value);
        });
      };
      const onClick = e => {
        const b = e.target && e.target.closest ? e.target.closest('button[data-k]') : null;
        if (!b || !el.contains(b)) return;
        value = b.dataset.k || '';
        paint();
        if (onPick) onPick(value);
      };
      el.addEventListener('click', onClick);
      paint();
      return {
        el,
        value() { return value; },
        setValue(v) { value = v == null ? '' : String(v); paint(); },
        setCounts(fn) { countFn = typeof fn === 'function' ? fn : null; paint(); },
        paint,
        destroy() { el.removeEventListener('click', onClick); },
      };
    },
  };

  /* ---------- 视口不许被重画甩回顶（公共件） ----------
     以前外壳装一份 web/core/scroll-guard.js：猴补 Element.prototype.innerHTML /
     outerHTML / replaceChildren —— 在全局原型上动手脚，只罩得住「整片重画把滚动容器**换掉**」，
     罩不住「重画后内容变短 → 浏览器把滚动位**夹回上限（=0）**」。
     现在改成**在实际代码里防**：要重画一块
     「含滚动容器的区域」时，走这一份。

     keep(el, fn, opts)：重画前后把视口还回去 ——
       · 锚点 = 重画前那只滚动容器里**第一个露着一点的可见节点**（往下一层是整组 / 整栏那种
         大壳子就接着钻，直到「一行 / 一张卡」那种尺度；连它的路径与身份一起记下）；
       · 重画后按同一条**路径**找回那只滚动容器（重画可能把容器本身换掉），
         再按锚点（同一路径，末级身份对不上就在同层里按身份找回）把它挪回原来离容器顶那么远的地方；
       · 锚点没了（那一段被换掉了）就退回原来的 scrollTop（浏览器自己夹上限）；
       · 只动**被点名那一棵子树**里的滚动容器（含 el 自己），横向 scrollLeft 同一趟一起还。
       · opts.outer：连**外面那一层在滚的祖先**一起稳住（只它一只，不展开它的子树）。
         用在「这一页在窄窗里改由外层滚」的那一种：外层不是重画的那一块，它自己的子节点
         不会被换掉，所以按锚点还回来就是「外层一格不动」。
       · opts.absolute：整栏内容被**换掉**（工作台切视频 / 图像 / 语音那种，两边没有同一件事），
         按锚点还原会把位还到结构上同名的邻块身上；这一档直接还原来的像素位。
     为什么按**锚点**而不是像素偏移：锚点以上的内容高度变了，按偏移还原会漂。
     为什么**不**自动往上罩祖先：调用点里常挂着「重画完故意滚一次」的那一路（翻页回页首、
     会话贴底、设置页跳到某一组），keep 一无条件还原祖先的滚动位就把它们抹掉了；
     规矩是**点名即罩住** —— 要稳住哪一只容器，就把那一只、或它的任一个祖先当 el 传进来，
     或者点名要外层兜底就传 opts.outer。
     容器自己也得有身份（_keyOf 认得出）：卡片流会重排与增删，只按下标链找回会把
     A 卡的滚动位还到 B 卡上 —— 那种容器要带一枚身份属性（设置页账号卡的 data-mid）。 */
  const viewport = {
    /* 只认**真的能滚**的容器（竖或横某一轴超出可视区）；client 为 0 的是还没排版，跳过。 */
    _scrolls(n) {
      if (!n || n.nodeType !== 1) return false;
      if (n.clientHeight > 0 && n.scrollHeight > n.clientHeight + 1) return true;
      return n.clientWidth > 0 && n.scrollWidth > n.clientWidth + 1;
    },
    /* 从浅到深铺一遍子节点（BFS），数够预算就收 —— 而不是整棵子树逐格读。
       一次「找谁在滚」在长列表上是有价的：一张卡约 24 个节点，1500 张卡就是 3.6 万格，
       每格最多四枚布局度量（实测每枚约 1.5µs，布局脏时更贵 —— 都是盒子那一份的读数，
       不碰 `scrollHeight` / `scrollWidth`，那种读整棵子树可滚范围的那一枚还会把
       `content-visibility` 故意跳过的一格重新排一遍）→ 而 `Wb.cards.paint` 每轮轮询都要走这一趟。
       预算花在哪儿不心疼：会滚的容器是结构性那几只（列表自己、卡里展开的那一节），都在浅层；
       预算见底时剩下的全是卡内部那些不会滚的文字行。
       小子树（设置页的账号卡、导演台面板、侧栏卡片）整棵都在预算里，行为与逐格扫完全一致。 */
    _VSCAN_MAX: 6000,
    _eachNode(root, fn) {
      let budget = this._VSCAN_MAX;
      let frontier = [root];
      while (frontier.length && budget > 0) {
        const next = [];
        for (let f = 0; f < frontier.length; f++) {
          const kids = frontier[f].children;
          for (let i = 0; i < kids.length; i++) {
            if (--budget <= 0) break;
            fn(kids[i]);
            next.push(kids[i]);
          }
          if (budget <= 0) break;
        }
        frontier = next;
      }
    },
    /* 这一格**此刻**在某一条轴上真的滚开过没有（离顶 / 离左不是 0 —— 亚像素的偏移也算，
       那一格的锚点本来就要按当前位置量）。
       与 `_scrolls` 的分工：`_scrolls` 问「会不会滚」，要读 `scrollHeight` / `scrollWidth` ——
       那两枚读的是整棵子树的可滚范围，比 `clientHeight` 贵得多，而且会把 `content-visibility`
       故意跳过的那一格重新排一遍。重画前找「该还哪几只」用不到「会不会滚」：
       停在 0 的那一根本来就没有要还的位置（`_anchorOf` 对 ≤0 直接返回 null）。
       所以扫描那一趟只读 `client*` 与 `scroll*`（当前位置），一次 `scrollHeight` 都不碰。 */
    _scrolled(n) {
      if (!n || n.nodeType !== 1) return false;
      /* P2.1：先判 scrollTop / scrollLeft（大多数节点都是 0，直接短路，省掉一次布局读数），
         再读 client* 确认真能滚动；SVG / <option> 这类叶子节点不可能是滚动容器，先过滤掉。 */
      const tag = n.nodeName;
      if (tag === 'SVG' || tag === 'svg' || tag === 'OPTION' || tag === 'PATH' || tag === 'path') return false;
      if (n.scrollTop > 0) return n.clientHeight > 0;
      if (n.scrollLeft > 0) return n.clientWidth > 0;
      return false;
    },
    /* 子节点在父节点里的下标链（不是 CSS 路径）：重画之后按同一条链找回**新**节点。 */
    _pathOf(el, root) {
      const idx = [];
      let n = el;
      while (n && n !== root) {
        const p = n.parentElement;
        if (!p) return null;
        let i = 0;
        const kids = p.children;
        for (let k = 0; k < kids.length; k++) { if (kids[k] === n) { i = k + 1; break; } }
        if (!i) return null;
        idx.unshift(i);
        n = p;
      }
      return n === root ? idx : null;
    },
    _byPath(root, idx, key) {
      let n = root;
      for (let d = 0; d < idx.length; d++) {
        const kids = n.children;
        let next = kids[idx[d] - 1];
        /* 只有最后一级比对身份：中间每一级是壳（组、卡片的外框），重排也不会换掉它。
           最后一级被重排过 → 「第 i 格」不是当初那一颗，在同层子节点里按身份找回；
           整格被这一趟重画**删掉了**（折叠 / 删除那一族）→ 返回 null，让还位退回原像素位
           （再被夹回新的可滚上限）—— 按下标接别的行，等于把位还到邻行身上。 */
        if (key && d === idx.length - 1 && (!next || this._keyOf(next) !== key)) {
          let hit = null;
          for (let i = 0; i < kids.length; i++) {
            if (this._keyOf(kids[i]) === key) { hit = kids[i]; break; }
          }
          if (!hit) return null;
          next = hit;
        }
        if (!next) return null;
        n = next;
      }
      return n;
    },
    /* 锚点的身份：先找稳定键（列表项多半有），没有就按下标。
       后面那几枚是「就地展开」那一族的行身份：设置页账号卡里的一行（data-crow）、
       展开出来的那一块（data-mblk）、装它们的那只容器（data-mid）与那张卡（data-acct）；
       再加导演台左栏/顺序条的镜头行（data-sid）与场景头（data-scid）——
       卡片流会重排或增删，容器没有身份就只能够「第几格」，还位置时会还到邻卡身上。
       导演台的历史行（data-hist-i）同理：回退会在日志末尾追加一条，倒序画的新行把整列顶下去。 */
    _keyOf(n) {
      if (!n || !n.getAttribute) return '';
      const d = n.getAttribute('data-key') || n.getAttribute('data-id') || n.getAttribute('data-k')
        || n.getAttribute('data-tkey') || n.getAttribute('data-nav') || n.getAttribute('data-gid')
        || n.getAttribute('data-task') || n.getAttribute('data-crow') || n.getAttribute('data-mblk')
        || n.getAttribute('data-mid') || n.getAttribute('data-acct') || n.getAttribute('data-sid')
        || n.getAttribute('data-scid') || n.getAttribute('data-hist-i');
      if (d) return 'k:' + d;
      if (n.id) return 'i:' + n.id;
      return '';
    },
    /* 这一轴上的锚点：第一个「还露着一格」的子元素 + 它离容器起点的偏移。
       这一轴根本没滚（≤0）的返回 null —— 没滚过的轴本来就不该被还原。
       往下钻：整屏滚的那一页，滚动容器的直接子节点是一整组 / 一整栏（几千像素高），
       它的顶边早就不在视野里了 —— 拿它当锚点量不出「用户正看到哪儿」，组里塌掉一截
       （筛选后少了几张卡、面板收起）界面就整体上移，谁也没还。所以挑中的那一格只要
       顶边还在容器上缘之上、而且露出的那一截比半屏还高，就钻进它的子节点接着找（最多 4 层，
       到「一行 / 一张卡」那种尺度就停，再钻就钻到行内文字上了）。
       钉住的那一格（position:sticky/fixed）永远停在容器上缘，量不出滚动位 —— 不选它也不钻它。 */
    _anchorOf(el, axis) {
      const horiz = axis === 'x';
      const cur = Math.round(horiz ? el.scrollLeft : el.scrollTop);
      if (cur <= 0) return null;
      const er = el.getBoundingClientRect();
      const start = horiz ? er.left : er.top;
      const half = (horiz ? er.width : er.height) / 2;
      const along = n => {
        const r = n.getBoundingClientRect();
        return [horiz ? r.left : r.top, horiz ? r.right : r.bottom];
      };
      const pinned = n => {
        try { const p = window.getComputedStyle(n).position; return p === 'sticky' || p === 'fixed'; }
        catch (e) { return false; }
      };
      const path = [];
      let node = el, top = 0, bottom = 0;
      for (let depth = 0; depth < 4; depth++) {
        const kids = node.children;
        let next = null;
        for (let i = 0; i < kids.length; i++) {
          /* 先读矩形，再看钉没钉住：滚过去的那一截占绝大多数，它们本来就不配当锚点，
             不必为每一格付一次 getComputedStyle（实测约 1.6µs / 格，长列表上一趟几千格）。
             两个条件是「与」关系，换次序挑中的还是同一格。 */
          const e2 = along(kids[i]);
          if (e2[1] <= start + 1) continue;
          if (pinned(kids[i])) continue;
          next = kids[i]; path.push(i + 1); top = e2[0]; bottom = e2[1]; break;
        }
        if (!next) break;
        node = next;
        if (top >= start - 1 || bottom <= start + half || !node.children.length) break;
      }
      if (node === el) return { cur, key: '', path: null, delta: 0 };
      return { cur, key: this._keyOf(node), path, delta: top - start };
    },
    _grab(root) {
      const keep = [];
      if (!root || root.nodeType !== 1) return keep;
      const grabOne = n => {
        if (!this._scrolled(n)) return;
        const path = this._pathOf(n, root);
        if (!path) return;
        const y = this._anchorOf(n, 'y'), x = this._anchorOf(n, 'x');
        if (!y && !x) return;
        keep.push({ path, skey: this._keyOf(n), y, x });
      };
      grabOne(root);
      this._eachNode(root, grabOne);
      return keep;
    },
    /* 重画之后「这一只容器还是不是原来那一只」：只给 `_grab` 记下的那几枚身份建表。
       卡片流会重排或增删，只按下标链找回会把位还到邻卡身上，所以身份优先、下标兜底。
       先比对身份、再问「会不会滚」：一次 `getAttribute` 链不碰布局，而 `_scrolls` 要读
       `scrollHeight` / `scrollWidth` —— 刚重画完那一下布局正脏，逐格问等于把整份布局催起来。
       与 `_grab` 同一趟有预算的铺法（`_eachNode`）：两边看到的是同一批节点，
       `_grab` 认出在滚的那几只，这里一定也建得上身份
       —— 不然找回时只剩按下标，卡片流重排过就会把位还到邻卡身上。 */
    _keyMap(root, keep) {
      const want = new Set();
      for (const k of keep || []) if (k.skey) want.add(k.skey);
      const map = new Map();
      if (!want.size) return map;
      this._eachNode(root, n => {
        const key = this._keyOf(n);
        if (!key || !want.has(key) || map.has(key)) return;
        if (this._scrolls(n)) map.set(key, n);
      });
      return map;
    },
    _putAxis(el, a, axis, absolute) {
      if (!a) return;
      const horiz = axis === 'x';
      const readPos = () => (horiz ? el.scrollLeft : el.scrollTop);
      const writePos = v => { if (horiz) el.scrollLeft = v; else el.scrollTop = v; };
      /* 整栏内容被换掉（切类型那种）：锚点两边的节点不是同一件事，按像素位还才不会漂。 */
      if (absolute) { writePos(a.cur); return; }
      const node = a.path ? this._byPath(el, a.path, a.key) : null;
      if (!node) { writePos(a.cur); return; }        /* 锚点整段没了：退回原来的像素位 */
      const er = el.getBoundingClientRect(), nr = node.getBoundingClientRect();
      writePos(readPos() + ((horiz ? nr.left : nr.top) - (horiz ? er.left : er.top)) - a.delta);
    },
    _put(root, keep, absolute) {
      let map = null;
      const keyed = () => map || (map = this._keyMap(root, keep));
      for (const k of keep) {
        try {
          const el = (k.skey && keyed().get(k.skey)) || this._byPath(root, k.path);
          if (!el || !el.isConnected) continue;
          this._putAxis(el, k.y, 'y', absolute);
          this._putAxis(el, k.x, 'x', absolute);
        } catch (e) { /* 放不回去就算了：这一处不许把重画带崩 */ }
      }
    },
    /* 重画一块**会换掉滚动容器**的区域：前后把视口还回去。
       opts.outer：这一页在窄窗里改由外层滚（外层是 el 的祖先）—— 连那一只一起稳住。
       外壳把 html/body 钉成 overflow:hidden，所以「整页滚」在这个产品里永远是某一只元素
       （导演台的 .director-page、整页滚那些页的 .page-shell），不是文档 —— 用 host 找它。 */
    keep(el, fn, opts) {
      const o = opts || {};
      /* P2.1：避免嵌套 keep 重复扫描——同一只容器正在被外层 keep 记录/还原时，
         内层再调用 keep(el, ...) 直接跑 fn()，不再重复 _grab/_put 这一整趟扫描
         （外层收尾时会连带把内层改动后的位置一起还原）。 */
      if (!this._keeping) this._keeping = new WeakSet();
      if (el && this._keeping.has(el)) return fn();
      if (el) this._keeping.add(el);
      /* 从 el 的**上一层**起找：el 自己要是就在滚，_grab 那一趟已经把它算进去了。 */
      const outer = o.outer ? this.host(el && el.parentElement) : null;
      const absolute = !!o.absolute;
      let keep = null, oy = null, ox = null;
      try { keep = this._grab(el); } catch (e) { keep = null; }
      if (outer) {
        try { oy = this._anchorOf(outer, 'y'); ox = this._anchorOf(outer, 'x'); }
        catch (e) { oy = null; ox = null; }
      }
      let out;
      try { out = fn(); } finally {
        try { if (keep && keep.length) this._put(el, keep, absolute); } catch (e) {}
        try {
          if (outer && outer.isConnected) { this._putAxis(outer, oy, 'y'); this._putAxis(outer, ox, 'x'); }
        } catch (e) {}
        if (el) this._keeping.delete(el);
      }
      return out;
    },
    /* 谁在滚我：从 el（含它自己）往上找最近一只真的竖着能滚的容器，到文档根为止。
       「重画的那一块」与「该稳住的容器」不是同一只时用它 —— 工作台左栏在窄窗里会把滚动位
       交还给整块布局，那一种搬家不用调用点自己判窗宽。 */
    host(el) {
      let n = (el && el.nodeType === 1) ? el : null;
      while (n && n !== document.documentElement && n !== document.body) {
        if (n.clientHeight > 0 && n.scrollHeight > n.clientHeight + 1) return n;
        n = n.parentElement;
      }
      return null;
    },
    /* 就地展开一块东西时把它露出来，但**绝不允许把点中的那一行推出视野**：
       先按「最小滚动把整块带进视野」算，再用点中的那一行夹住 —— 往下最多滚到「那一行的顶
       贴着容器上缘」，往上最多滚到「它的底贴着容器下缘」。展开块比容器还高时，容器里留下的是
       「那一行 + 块露出的那一截」，剩下的在容器自己里滚（等高卡不许为了展开而变高）。
       这里**不用** scrollIntoView：它会把外面那条文档一起滚（页面整个上跳），而就地展开只需要
       动最近那一只容器；整页那一格的跳转归各页自己的滚动出口。
       el 已经整个在视野里 → 一格都不动（浏览器自己的 scroll anchoring 补过之后再滚一次是多余）。 */
    reveal(el, opts) {
      if (!el || !el.isConnected) return;
      const o = opts || {};
      const c = o.in || this.host(el);
      if (!c || c === document.documentElement || c === document.body) return;
      const cr = c.getBoundingClientRect();
      if (cr.height <= 0) return;
      const pad = o.pad == null ? 8 : o.pad;
      const r = el.getBoundingClientRect();
      let want = c.scrollTop;
      if (r.top < cr.top - 1) want = c.scrollTop - (cr.top - r.top) - pad;
      else if (r.bottom > cr.bottom + 1) want = c.scrollTop + (r.bottom - cr.bottom) + pad;
      const pin = o.pin;
      if (pin && pin.isConnected) {
        const p = pin.getBoundingClientRect();
        const hi = c.scrollTop + (p.top - cr.top);
        const lo = c.scrollTop - (cr.bottom - p.bottom);
        want = Math.min(Math.max(want, Math.min(lo, hi)), Math.max(lo, hi));
      }
      const to = Math.max(0, Math.min(c.scrollHeight - c.clientHeight, Math.round(want)));
      if (to !== Math.round(c.scrollTop)) c.scrollTop = to;
    },
    /* 把第 pageNo 页的头一条滚进视野（动态加载档跳页的落点）：工作台右栏与资产库同一份算式。
       cards 是页面上按列表顺序排好的卡片节点；条目不够那一页（平台没有那么多页）就落到最后一条。
       只滚、不重画 —— 调用方在 render 之后调它（卡片得先在 DOM 里）。 */
    revealPage(cards, pageNo, pageSize) {
      const list = (cards || []).filter(el => el && el.isConnected);
      if (!list.length) return;
      const size = Math.max(1, Number(pageSize) || 20);
      const idx = Math.min(list.length - 1, Math.max(0, (Math.max(1, pageNo) - 1) * size));
      this.reveal(list[idx], { pad: 8 });
    },
  };

  /* 页头与列表之间的那点几何（普通页 .page-shell 这一族）。
     · track(root)：量 root 直接子级 .phead 的高度写进 --phead-h —— 多选条也要粘顶
       （.bulkbar 的 top），不让开就会压在标题上；0px 是「这一页没画页头」，不覆盖已知值。
     · scrollToList(root, el)：把列表顶落到页头（与开着的多选条）下缘，翻页后回到这一屏的开头。
       滚动发生在 .page-shell 自己身上，所以按它自己的 rect 算，而不是 window 的。 */
  const pageHead = {
    track(root) {
      if (!root) return null;
      const head = root.querySelector(':scope > .phead');
      if (!head) return null;
      const set = () => {
        const h = Math.round(head.getBoundingClientRect().height);
        if (h > 0) root.style.setProperty('--phead-h', h + 'px');
      };
      set();
      if (typeof ResizeObserver !== 'function') {
        window.addEventListener('resize', set);
        return () => window.removeEventListener('resize', set);
      }
      const ro = new ResizeObserver(set);
      ro.observe(head);
      return () => ro.disconnect();
    },
    scrollToList(root, el) {
      if (!root || !el) return;
      const rr = root.getBoundingClientRect(), er = el.getBoundingClientRect();
      const head = root.querySelector(':scope > .phead');
      let top = head ? head.getBoundingClientRect().height : 0;
      const bar = root.querySelector(':scope > .bulkbar');
      if (bar && bar.offsetParent !== null) top += bar.getBoundingClientRect().height;
      root.scrollTop = Math.max(0, root.scrollTop + (er.top - rr.top) - top);
    },
  };

  window.Wb = {
    ST,
    emptyHTML,
    filterBar,
    kindFilter,
    viewport,
    pageHead,
    stText(s) { const t = norm(s); return ST[t] || s || ''; },
    /* 活 / 失败的判定只看状态串，页面别再自己列 ['failed','cancelled'] 这种词表
       （少一个同义词就会把已完成的任务画成失败，或者把在跑的任务从轮询集合里漏掉）。 */
    stLive,
    stBad,
    isRunning(t) { return !!t && stLive(t.status); },
    isFailed(t) { return !!t && stBad(t.status); },
    /* 「提交结果未知」：平台可能已经受理。不是失败，所以不许画成一按就重发的普通「重试」。 */
    isUncertain(t) { return !!t && cls(norm(t.status)) === 'uncertain'; },

    /* ---------- 卡片身份键（右栏 DOM 复用、详情展开状态、灯箱定位都靠它） ----------
       以前各页写成 `vid || assetId || prompt`：同一段提示词提交两条、两条又都没有任务号时
       （详情 404 后页面会把 vid 清空），两张卡撞同一个键 —— Wb.cards 认成同一张，
       展开状态和内容互相串（表现为「卡片点详情串到另一条」「两条任务显示同一张图」）。
       兜底因此换成「平台 + 创建时间 + 提示词长度与前缀」：这三项都来自平台返回的那条记录，
       刷新列表后仍能稳定复现，同时几乎不可能撞车。
       ids：本页字段优先级（图片台一条任务出多张图，asset_id 必须排在 gen_id 前）。 */
    taskKey(t, ids) {
      if (!t) return '';
      const cand = ids || [t.vid, t.gen_id, t.genId, t.asset_id, t.assetId, t.taskId, t.id];
      const id = cand.find(v => v != null && String(v) !== '');
      if (id != null) return 'i:' + String(id);
      const p = String(t.prompt || '');
      return 'x:' + (t.provider || t.providerName || '') + ':' + (t.ts || 0) + ':' + p.length + ':' + p.slice(0, 40);
    },

    /* ---------- 文件大小 ---------- */
    /* 统一的体积文案（原来只有图片台有，三台各写一份迟早会不一致） */
    /* 与 ui.js 的 window.fmtBytes 逐字相同（同一个守卫、同一个换算循环），只差形参名。
       原来是第三份，ui.js 那份的注释写着「界面各处共用一份」，这里没跟上。
       走惰性查找而不是模块顶层引用：这样模块加载顺序不用动。 */
    fmtSize(bytes) { return window.fmtBytes(bytes); },

    /* ---------- 时间文案（全站一份） ---------- */
    /* 「跑了多久」那一行的写法。原来有三份逐字相同的式子：详情面板这一处、下面 1289 行那个每秒重画的
       计时器、导演台的候选卡。三份会各自漂（比如「不足一分钟要不要写 0 分」这种口径），
       而它恰好是最容易「改了一处、另外两处没人知道」的那类文案。 */
    fmtSec(sec) {
      const s = Math.max(0, Math.round(Number(sec) || 0));
      return s >= 60 ? Math.floor(s / 60) + ' 分 ' + (s % 60) + ' 秒' : s + ' 秒';
    },
    /* 播放器上那行 mm:ss。导演台三处各抄过一份同样的 padStart 式子（剪辑甲板 / 候选播放器 / 插针跳转后
       的读数），一处改成就同时显示 1:05 与 01:05 两种写法。
       函数体**不许用 `this`**：导演台把它包成 `fmtClock: (...a) => Wb.fmtClock(...a)`（engine.js 递给
       play / timeline 那一层的依赖表），脱离对象调用时 `this` 是 undefined（拿对象方法当裸函数调的那一类坑）。 */
    fmtClock(t) {
      const v = (!isFinite(t) || t < 0) ? 0 : Number(t);
      /* 这一行刻意保留 `padStart(2, '0') + ':' + padStart(2, '0')` 那个原始形状（不抽 `p2`）：
         播放器读数是全站唯一一份手拼 mm:ss（「格式化」），形状保持一眼认得出。 */
      return String(Math.floor(v / 60)).padStart(2, '0') + ':' + String(Math.floor(v % 60)).padStart(2, '0');
    },
    /* 实测某个媒体文件的体积 —— 上游接口基本都不返回体积（实测 VGENV / SparkCine 都没有），
       而下载整个文件只为量一下大小显然不行。这里只发一个 Range: bytes=0-0 的探测请求：
       服务端会回 Content-Range: bytes 0-0/<总大小>，拿到头就立刻断开，不下载正文。
       外部链接走代理的 /getv（同源，所以 JS 读得到这些响应头）。结果按 URL 缓存。 */
    _sizes: new Map(),
    async mediaSize(src) {
      const s = String(src || '');
      if (!s) return 0;
      if (this._sizes.has(s)) return this._sizes.get(s);
      const url = /^https?:/i.test(s) ? '/getv?url=' + encodeURIComponent(s) : s;
      const ctl = new AbortController();
      try {
        const r = await fetch(url, { headers: { Range: 'bytes=0-0' }, signal: ctl.signal });
        /* 只认 206（服务端支持 Range，响应头是 bytes 0-0/总长）与 200（忽略 Range、回整份）。
           416 / 403 这类错误响应的 content-length 是错误页的大小，拿它当体积会显示成错的值。 */
        if (r.status !== 206 && r.status !== 200) { ctl.abort(); return 0; }
        const cr = r.headers.get('content-range') || '';
        const total = /\/(\d+)\s*$/.exec(cr);
        let size = total ? Number(total[1]) : Number(r.headers.get('content-length') || 0);
        ctl.abort();                       // 只要响应头，正文不要
        if (!Number.isFinite(size) || size <= 0) return 0;   // 拿不到就当没有，不显示
        if (this._sizes.size > 200) this._sizes.clear();
        this._sizes.set(s, size);
        return size;
      } catch { return 0; }
    },
    /* 设置页「清空缓存」：体积探测结果（每条地址一次 Range 请求）也是缓存，清掉下次重新探 */
    clearSizes() {
      const n = this._sizes.size;
      this._sizes.clear();
      return n;
    },

    History: {
      spec(kind) { return HISTORY[kind] || { key: kind, cap: 2000, label: kind }; },
      read(kind) {
        const s = this.spec(kind);
        const v = window.Store.read(s.key, []);
        return Array.isArray(v) ? v : [];
      },
      write(kind, list) {
        const s = this.spec(kind);
        const arr = (Array.isArray(list) ? list : []).map(it => (s.strip ? s.strip(it) : it));
        const clean = arr.map(it => slimForStorage(it, 0));      // 通用瘦身：内联二进制不落盘
        let r = window.Store.write(s.key, clean, { cap: s.cap, label: s.label });
        /* 还是写不下（配额满）时降级，而不是整批失败：
           先砍一半、再只留最近 20 条 —— 「少存几条」比「一条都没存下」有用，
           Store.write 失败时已经弹过一次提示，这里只需尽力保住历史。 */
        if (!r.ok) {
          let n = 0;
          for (const cand of [Math.floor(clean.length / 2), 20]) {
            /* n 必须至少 1 且真比现有少：Math.floor(1/2)=0 时写 slice(0,0) 等于**清空历史**，
               而调用方看到的还是完整列表，以为都存下了。 */
            if (cand < 1 || cand >= clean.length) continue;
            r = window.Store.write(s.key, clean.slice(0, cand), { cap: s.cap, label: s.label });
            if (r.ok) { n = cand; break; }
          }
          /* 降级写入成功时返回真正存下来的那一段，别把没写进去的也报成已保存 */
          if (n) return clean.slice(0, n);
        }
        return r.ok ? clean.slice(0, s.cap) : null;      // 写失败返回 null：调用方据此知道「历史没保存」
      },
      /* 设置页的「清空缓存」要用：列出有哪些本地任务记录、按类清掉。
         只清 HISTORY 里声明过的（生图历史 / 语音任务），不要凭 key 乱删别的存储。 */
      kinds() { return Object.keys(HISTORY).map(k => ({ kind: k, key: HISTORY[k].key, label: HISTORY[k].label })); },
      clear(kind) {
        const s = HISTORY[kind];
        if (!s) return false;
        /* Store.write 返回的是 { ok, ... }，不是布尔值：按 ok 判断，别把失败当成功报给用户 */
        const r = window.Store.write(s.key, [], { label: s.label });
        return !!(r && r.ok);
      },
    },

    Blobs: {
      put(key, blob) { return tx('readwrite', st => st.put(blob, key)); },
      get(key) { return tx('readonly', st => st.get(key)).catch(() => null); },
      del(key) { return tx('readwrite', st => st.delete(key)).catch(() => {}); },
      /* 存一个 Blob 并生成引用键（任务里只存这个键，不存内容本身） */
      async save(blob) {
        const key = 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        await this.put(key, blob);
        return key;
      },
    },

    /* ---------- 浏览器内取视频帧（首帧槽位选视频时用） ----------
       <video> 解码 → seek → canvas 抓帧，全程在本机做，不经过任何服务端。
       素材地址必须同源：外链统一走 /getv 或 /fetch（同源、支持 Range），否则 canvas 被抓污、
       toBlob / toDataURL 直接抛错。视频台的「首帧槽位选视频」与导演台的「接上一镜尾帧 /
       用视频当首帧」共用这一份实现（以前两个页面各写一套：一个出 PNG File、一个出 JPEG dataURL）。 */
    vframe: {
      /* 统一取帧器（web/media-backend.js，经典脚本挂 window.MediaBackend）的按需补载。
         主档 mediabunny（vendor 的 ESM，动态 import）、兜底 <video> —— 两条链都在那一份里。
         这里只留转发壳：Wb.vframe 是经典脚本不能 import ESM，而 MediaBackend 内部能。 */
      _mb: null,
      _mbReady() {
        if (window.MediaBackend) { this._mb = window.MediaBackend; return Promise.resolve(this._mb); }
        if (this._mb) return this._mb;
        this._mb = new Promise(res => {
          const done = () => res(window.MediaBackend || null);
          /* ⚠ __spaLoadScript 的第二个参数是「加载完应该出现的那个全局」的检测函数，不是回调：
             以前这里把 done 当 test 传进去 —— test() 当场返回 undefined，加载器于是判定「已经就绪」，
             一个 <script> 都不插，MediaBackend 永远不存在（切片退 <video>、导入读不到时长、导出退精确 seek，
             全都优雅降级，界面上看不出坏）。路径也要带前导斜杠，否则相对当前文档解析会歪。 */
          if (window.__spaLoadScript) window.__spaLoadScript('/web/media-backend.js', () => !!window.MediaBackend).then(done, done);
          else {                                     // 没有 SPA 加载器时（独立页）用裸 script
            const s = document.createElement('script');
            s.src = '/web/media-backend.js';
            s.onload = done;
            s.onerror = done;
            document.head.appendChild(s);
          }
        });
        return this._mb;
      },
      /* 解码器只看 media-backend.js 那一份：`createElement('video')` 只许出现在那里。
         这一层只留转发；那一份没就位就照实报错，不再自己造第二只 <video>。
         调用方拿这些原语的路径（导演台切片）都在取活之前 await 过 `_mbReady()`。 */
      _video() {
        const mb = window.MediaBackend;
        if (!mb || !mb._video) throw new Error('浏览器内媒体后端没加载起来');
        return mb._video;
      },
      el(src) { return this._video().el(src); },
      /* 用完把解码器交出去：不摘 src 的话一路解码一直挂着，几十格就把整页拖慢 */
      release(v) { return this._video().release(v); },
      meta(v) { return this._video().meta(v); },
      seek(v, t) { return this._video().seek(v, t); },
      /* which：'last' 取最后一帧（默认）/ 'first' 取第一帧；atSeconds 有值时截该时刻（用于剪辑后的尾帧）。
         返回 { blob, w, h }。转发给 MediaBackend.grab（主档 mediabunny → 兜底 <video>）。 */
      async grab(src, which, atSeconds) {
        const mb = await this._mbReady();
        if (!mb) throw new Error('浏览器内媒体后端没加载起来，取不了帧');
        return mb.grab(src, which, atSeconds);
      },
      /* 抓一帧 → 最长边 maxSide（默认 1600）的 JPEG dataURL：直接当首帧图存放（要写本地存档，不能太大）。
         转发给 MediaBackend.dataURL（它内部走 grab → 缩放 → JPEG）。 */
      async dataURL(src, which, atSeconds, maxSide) {
        const mb = await this._mbReady();
        if (!mb) throw new Error('浏览器内媒体后端没加载起来，取不了帧');
        return mb.dataURL(src, which, atSeconds, maxSide);
      },
      async dataURLFromFile(f, which, maxSide) {
        /* File 直接交给解码层：MediaBackend 会选 BlobSource。
           自己再包一层 blob: 地址交给 UrlSource 会在部分文件上卡住（见 MediaBackend 的说明）。 */
        return await this.dataURL(f, which, null, maxSide);
      },
      /* 地址直接取一帧 → 首帧槽位要的图片素材（不下载整段视频）。
         src 可以是同源 /asset、/getv、外链（内部会包 /fetch）或 File / Blob。 */
      async fromSrc(src, which, label) {
        const last = which !== 'first' && which !== 'start';
        const { blob } = await this.grab(src, which);
        const base = String(label || 'video').replace(/\.[^.]+$/, '') || 'video';
        const png = new File([blob], base + (last ? '-尾帧' : '-首帧') + '.png', { type: 'image/png' });
        return { file: png, url: URL.createObjectURL(png), name: png.name, type: '图片', fromVideo: label || '视频' };
      },
      /* 视频文件 → 首帧槽位要的图片素材（PNG，文件名保留来源视频名，方便用户认出来源）。
         返回 { file, url, name, type:'图片', fromVideo }；槽位 kind 由调用方补。 */
      async fromFile(f, which) {
        return await this.fromSrc(f, which, f && f.name);
      },
    },

    /* ---------- 缩略图缓存：视频首帧 + 图片，全站共用一份 ----------
       问题：视频卡片一律用 <video preload="metadata"> 当缩略图 —— 每开一次页面、每翻一页都要
       重新取一次元数据（还要经本地代理去上游解析一次签名地址）。几十张卡一起发请求，
       观感就是「缩略图慢，而且每次都重新加载」。图片同理：上游地址带一次性签名，换了页面
       就等于换了一个 URL，浏览器缓存永远命不中。
       做法（原导演台的实现收敛到这里，所有页面共用一份）：
         · 视频出画后用 canvas 抽一张小图，图片加载完后缩一份小图，都存 IndexedDB 同一张表：
           下次直接当 <img> 用 —— 秒出、零请求，且各页面之间互通（同一份素材只取一次字节）
         · 没有缓存时视频用 IntersectionObserver 懒加载：滚到附近才发请求，一屏外的卡片不抢带宽；
           图片沿用浏览器自己的懒加载（loading="lazy"）
         · 视频出画前用 .tph 占位层盖着（不再是黑块）；抽帧失败不影响播放
         · 缓存键一律过 keyOf 归一化：签名/时间戳参数被剥掉，同一份素材在任何页面算出同一个键
       用法：
         html 里放 Wb.thumbs.mediaHTML(src)（图片传 { type:'image' }）；渲染后对同一元素调
         Wb.thumbs.bind(wrap, media, src)（wrap 是外层容器，视频出画后会自动加 .ready 类） */
    thumbs: {
      _map: new Map(),            // 稳定身份键 → dataURL
      _loaded: null,
      _dirty: new Set(),
      /* 这一页真的读到过首帧的那些键（get() 里记）。_prune 先淘汰没读过的：
         表里的 ts 只在**写入**时刷新，读到不会 —— 所以「最早写入」不等于「最有用」，
         天天在看的那批恰恰是第一次抽帧时写的，按 ts 淘汰会把它们最先挤掉，
         下次打开又得重抽（这就是「每次打开都需要加载」的一半原因）。 */
      _touched: new Set(),
      _aliases: new Map(),        // 旧签名键 → 归一化键，提交成功后才移除旧缓存
      _bindings: new WeakMap(),
      _jobs: new Map(),           // 每个 key 一个任务，多个 wrap 订阅同一帧
      _queue: [],
      /* 并发按「字节从哪来」分两档，不是一个数管全部：
         外链一路要过公网、量的是别人的带宽与连接数，2 张已经不少（原来就是这个值）；
         而「优先用本机文件」打开以后，产物地址是同源 /asset/la_xxx —— 读的是本机磁盘、
         由本地代理回给同一个浏览器，慢不了。以前两者共用 2 这一档，290 条视频的素材库
         首开就是 145 轮串行抽帧：整排先灰着、然后一张一张亮起来，
         看着就像「每次打开都要重新加载、还一闪一闪」。 */
      _active: { 外链: 0, 本机: 0 },
      /* 页面池把内容页藏起来（display:none）之后，它照样在排队抽帧 ——
         一次几百条会把浏览器的连接占满，刚切过去的新页面连脚本都排在后面。
         隐藏页只收队不抽；回来时从原队列继续（已抽到的都还在缓存里）。 */
      _visible: true,
      setVisible(v) {
        const on = !!v;
        if (this._visible === on) return;
        this._visible = on;
        if (on) { this._pump(); this._pumpImg(); return; }
        try { document.querySelectorAll('video,audio').forEach(m => { try { m.pause(); } catch (e) {} }); } catch (e) {}
      },
      CONCURRENCY: 2,                 // 外链（要过公网）同时在抽几张
      LOCAL_CONC: 6,                  // 本机 /asset/ 同时在抽几张
      /* 一个任务算哪一档，看它**真正去取的那个地址**（_source 会把有镜像的 /getv 换成本机地址） */
      _cls(job) {
        if (job.slow) return '外链';      // 量出来的：这个地址第一次没在「本机那么快」的时间里出帧（见 _retry）
        if (!job.cls) job.cls = /^\/asset\//.test(String(this._source(job.src) || '')) ? '本机' : '外链';
        return job.cls;
      },
      /* 一次抽帧的时间预算（三条道各有各的判据，见 _pump 里选预算那一段）：
         本机第一次只给 8 秒 —— 真落在本机磁盘上的文件（`/asset/la_*`、以及镜像回来存过的那批）
         在同源回环上取首帧远用不到 8 秒；8 秒还没出来的，多半是代理**现从上游回源**的大文件
         （`GET /asset/<id>` 是「本地优先，否则回源上游」，客户端光看地址分辨不了这两种）。
         以前一律按「本机」给 6 个并发、20 秒预算：实测一条 13MB 的产物整包要 51 秒，
         6 路同时抢同一条上游带宽 → 每路都超 20 秒 → 重试两次全超时 →
         「勾了优先用本机文件，视频卡却一片灰并且写着缩略图暂不可用」，正是用户报的那条。
         所以下一次换到慢道（并发 2）并给足 90 秒，让它**抽得到**，而不是快而空。 */
      LOCAL_FIRST_MS: 8000,
      SLOW_MS: 90000,
      EXT_MS: 20000,
      RETRIES: 2,                     // 抽帧失败后自动重试几次（见 _retry）
      RUN_TEXT: '正在取首帧…',
      /* 容量闸：**字节才是真闸，条数只当安全网**。
         实测（从 wb_thumbs 里把真实帧读出来量，.tmp-thumbsize.cjs）：
         512px JPEG dataURL 的中位 21KB、最大 25KB、平均 ~20KB —— 以前这条注释写的
         「平均 ~100KB/帧，600 条约 60MB」**高估了 5 倍**，于是 CAP 看起来正好卡在预算上，
         实际上 BYTES 那 64MB 只够装三千多条，**先被卡住的一直是 CAP=600**。
         290 条本机文件 + 上百条平台产物 + 收藏/导演台/短剧各自那一批，
         600 条正好卡在边缘上：刚好看完一轮就开始淘汰 → 「每次打开都要重新加载」复发。
         单条的硬上限是 MAXBYTES(200KB)，所以把 CAP 抬到 3000 不会让最坏情况失控 ——
         真正兜住总量的是 BYTES（3000 × 20KB ≈ 60MB，正好也在预算内）。 */
      CAP: 3000,
      BYTES: 64 * 1024 * 1024,      // 缓存总量上限（图片缩略图比视频帧大，条数之外再加一道字节闸）
      PRUNE_MIN_MS: 8000,           // 两次全表淘汰之间至少隔这么久（见 _prune 的节流注释）
      _lastPruneAt: 0,
      /* 持久层走代理的 /cache/thumbs（与浏览器 origin 无关的一份：换端口、换浏览器都只有一份）。
         内存层 _map 仍存 dataURL（渲染路径不变）；写入时 dataURL → Blob PUT，读回时 Blob → dataURL。
         容量闸（3000 条 / 64MB、LRU）在代理那边；这里只管取放与内存。 */
      _store: 'thumbs',
      async _cacheGet(key) {
        if (!window.Api || !Api.cacheGet) return '';
        const b = await Api.cacheGet(this._store, key);
        if (!b) return '';
        try {
          /* dataURL 以 base64 文本存（一条 20KB 左右），读回直接就是 dataURL */
          return await b.text();
        } catch (e) { return ''; }
      },
      _cachePut(key, dataUrl) {
        if (!window.Api || !Api.cachePut) return Promise.resolve(false);
        return Api.cachePut(this._store, key, new Blob([dataUrl], { type: 'text/plain' }));
      },
      /* 地址归一化：同一份素材无论经过什么包装，都要算出同一个键 —— 否则缩略图缓存永远命不中、
         观感就是「每次都重新加载」。要去掉三类每次都变的东西：
           · #t=0.1        播放/抽帧用的媒体片段
           · ?r=时间戳      重试时的防缓存参数
           · ?v=2           各页面固定的防缓存版本号（全站都写 2）
           · /getv?url=<签名地址> 里的签名（VGENV 走 OSS，Expires 与 Signature 每次刷新都不同）
             这种情况用内层地址的 host + path 当键（path 里带 asset/job id，是稳定的） */
      /* 内层地址里「每次签名都会变」的参数怎么剥、素材身份怎么算，只在 api.js 有一份
         （Api.mediaKey / Api.innerMedia）—— 缩略图缓存键和「过期回源」必须算出同一个身份，
         否则换到新鲜地址就等于换了一个键，缓存永远命不中。 */
      keyOf(src) {
        const s = String(src == null ? '' : src).split('#')[0];
        if (!s || /^(?:blob:|data:|fav-file:)/i.test(s)) return s;
        try {
          /* 有本机镜像的那一份，键按**本机那一条**算：同一个产物在资产库是 /asset/la_xxx、
             在收藏 / 导演台是 /getv?url=<签名外链>，两个键 → 抽两次帧、缓存里存两份，
             而过期那一个还永远抽不出来 —— 表现就是「资产库有预览图，别的页面没有」。
             这一步走 localAssetIdOf（**只看身份、不看「优先用本机文件」开关**）：
             以前串的是 localCopyOf，那个函数被开关挡着，于是关掉开关同一份产物又变两个键
             （抽两次帧、闪两次，而平台外链一过期就整排空白）。开关管的是画面上取哪个字节，
             不是「这是哪一份东西」。 */
          const AL = window.AssetLocal;
          if (AL && AL.localAssetIdOf) {
            const la = AL.localAssetIdOf(s);
            if (la) return '/asset/' + la;
          }
          const inner = Api.innerMedia(s);
          /* 外链本身、或 /getv?url=<外链>：都用内层地址的素材身份当键（签名换了键不变） */
          if (inner && /^https?:\/\//i.test(inner)) return '/getv?url=' + Api.mediaKey(inner);
          const u = new URL(s, location.href);
          if (u.origin !== location.origin && /^https?:$/.test(u.protocol)) return '/getv?url=' + Api.mediaKey(u.href);
          if (u.searchParams.has('r')) u.searchParams.delete('r');
          /* ?v=2 是各页面自己加的固定版本号（全站都写 2，从没变过），留着它会把同一份素材拆成
             /asset/x 与 /asset/x?v=2 两个键 —— 同一张首帧被抽两次、缓存里存两份。统一剥掉。 */
          if (u.searchParams.has('v')) u.searchParams.delete('v');
          return u.origin === location.origin ? u.pathname + u.search : s;
        } catch { return s; }
      },
      get(src, key) {
        const k = this.keyOf(key || src);
        if (!k) return '';
        const v = this._map.get(k);
        /* 记一笔「这一页真的用到了它」—— _prune 按使用淘汰，不按写入时间淘汰（见那里的说明） */
        if (v) this._touched.add(k);
        return v || '';
      },
      /* 设置页「清空缩略图缓存」：缩略图随时能重建（重新抽帧/缩放），清掉最多让列表重新加载一次，
         不动任何用户数据。先等落盘事务收尾，否则刚 clear 完 dirty 又被 _flush 写回去。 */
      async clearAll() {
        const n = this._map.size;
        try { await this._flush(); } catch (e) {}
        this._map.clear();
        this._dirty.clear();
        this._touched.clear();
        this._aliases.clear();
        this._loaded = Promise.resolve(0);   // 表已空，别让下次 hydrate 再把整表读回来
        try { if (window.Api && Api.cacheClear) await Api.cacheClear(this._store); } catch (e) {}
        return n;
      },
      /* 把代理读回的 {k,v,ts} 行并进内存表；返回新读回的条数。hydrate 与 hydrateKeys 共用。 */
      _ingest(rows) {
        let n = 0;
        (rows || []).filter(r => r && r.k && typeof r.v === 'string' && r.v)
          .sort((a, b) => (b.ts || 0) - (a.ts || 0)).forEach(r => {
            const key = this.keyOf(r.k);
            if (!this._map.has(key)) { this._map.set(key, r.v); n++; }
            if (key !== r.k) { this._aliases.set(r.k, key); this._dirty.add(key); }
          });
        if (n) this._flush();
        return n;
      },
      /* 只拉指定 key 的缓存（首屏已知当前页要用哪几十条时走这条，别整表拉回几十 MB）。
         返回新读回条数；已整表 hydrate 过就没必要再拉。 */
      async hydrateKeys(keys) {
        if (!this._lifecycle) {
          this._lifecycle = true;
          window.addEventListener('pagehide', () => { this._flush(); });
          document.addEventListener('visibilitychange', () => { if (document.hidden) this._flush(); });
        }
        if (this._loaded) return 0;
        const want = (Array.isArray(keys) ? keys : []).map(k => this.keyOf(k)).filter(Boolean)
          .filter(k => !this._map.has(k));
        if (!want.length) return 0;
        try {
          const rows = (window.Api && Api.cacheGetMany) ? await Api.cacheGetMany(this._store, want) : [];
          return this._ingest(rows);
        } catch (e) { return 0; }
      },
      /* bind 驱动的按需取数：一次重画里的几十个 bind 各带一个 key，30ms 窗口里的
         合并成一次批量端点（?keys=）。不再「第一个 bind 就把整表（几十 MB）拉回」。
         整表 hydrate() 仍留给明确要全表的场景（挂树直读 _map 的那几处），退到
         requestIdleCallback 里做，不跟首屏抢带宽。 */
      _wantT: 0,
      _wantSet: null,
      _wantP: null,
      _want(keys) {
        if (this._loaded) return this._loaded;
        if (!this._wantSet) this._wantSet = new Set();
        (Array.isArray(keys) ? keys : [keys]).forEach(k => this._wantSet.add(k));
        if (this._wantP) return this._wantP;
        this._wantP = new Promise(res => {
          this._wantT = setTimeout(() => {
            const want = [...this._wantSet];
            this._wantSet = null;
            this._wantP = null;
            this.hydrateKeys(want).then(n => res(n), () => res(0));
          }, 30);
        });
        return this._wantP;
      },
      /* bind 等待 hydrate 后原地换图；返回「这次读回了多少条」——
         页面拿它决定要不要整表重画（0 条就不用动）。 */
      async hydrate() {
        if (!this._lifecycle) {
          this._lifecycle = true;
          window.addEventListener('pagehide', () => { this._flush(); });
          document.addEventListener('visibilitychange', () => { if (document.hidden) this._flush(); });
        }
        if (this._loaded) return this._loaded;
        this._loaded = (async () => {
          let n = 0;
          try {
            const rows = (window.Api && Api.cacheAll) ? await Api.cacheAll(this._store) : [];
            n = this._ingest(rows);
          } catch (e) { console.warn('[Wb] 缩略图缓存读取失败（不影响播放）：', e && e.message); }
          return n;
        })();
        return this._loaded;
      },
      _flushT: 0,
      _flushSoon() {
        if (this._flushT) return;
        this._flushT = setTimeout(() => { this._flushT = 0; this._flush(); }, 200);
      },
      _save(k, v) {
        const key = this.keyOf(k);
        // 体积闸只挡「写缓存」：四档都缩不下的帧照样要显示（调用方拿到的还是那张图），
        // 但不能让它把 wb_thumbs 撑爆 —— 缩略图丢了最多下次再抽，塞爆存储是另一回事。
        if (!key || !v || v.length > this.MAXBYTES) return;
        this._map.set(key, v);
        this._dirty.add(key);
        /* 200ms 合并：一批缩略图接连出图时逐条 PUT 会把代理刷爆（每次 PUT 都改内存索引 +
           满表时重排），而内存表已经即时更新，晚 200ms 落盘不影响同页命中。
           切页 / 关标签的 visibilitychange 会调 _flush 立刻补发（见 hydrate 里那一份监听）。 */
        this._flushSoon();
      },
      /* 别处已经解码出同一份素材的首帧时（导演台切片那一趟 WebCodecs 解码），把这张图回填
         公共缓存：之后任务卡 / 素材卡 / 任何用 Wb.thumbs 的地方直接命中，不必再开一只解码器
         解第二遍。键走 keyOf 归一化，与导演台 sliceKey 是同一把尺（见 frames.js）。
         only-if-empty：已经有图就不覆盖（已有的是 512px 的正经缩略图，切片帧只有 160px）；
         同时把在途的抽帧任务认成已完成，避免回填后队列里那只旧任务又解一遍。 */
      putFrame(src, dataUrl) {
        const key = this.keyOf(src);
        if (!key || !dataUrl || this.get(key)) return false;
        this._save(key, dataUrl);
        const job = this._jobs.get(key);
        if (job && job.running) {
          job.running = false;
          try { this._finish(job, dataUrl); } catch (e) {}
        }
        return true;
      },
      _flush() {
        if (this._flushT) { clearTimeout(this._flushT); this._flushT = 0; }
        if (this._saving) return this._saving;
        const batch = new Map([...this._dirty].map(k => [k, this._map.get(k)]).filter(([, v]) => v));
        if (!batch.size) return Promise.resolve(true);
        const aliases = [...this._aliases].filter(([, key]) => batch.has(key));
        /* 逐条 PUT 到代理的 /cache/thumbs（代理那边有条数 + 字节 + LRU 闸）；
           别名（旧键）逐条 DELETE。全部发出即算收尾，不等逐条 ack（后台事，不挡渲染）。 */
        const jobs = [
          ...[...batch].map(([k, v]) => () => this._cachePut(k, v)),
          ...aliases.map(([old]) => () => (window.Api && Api.cacheDel) ? Api.cacheDel(this._store, old) : null),
        ];
        let cursor = 0, failed = false;
        const flushWorker = async () => {
          while (cursor < jobs.length) {
            try { await jobs[cursor++](); } catch (e) { failed = true; }
          }
        };
        this._saving = Promise.all(Array.from({ length: Math.min(6, jobs.length) }, flushWorker))
          .then(() => { if (failed) throw new Error('缩略图缓存写入失败'); }).then(() => {
          for (const [k, v] of batch) { if (this._map.get(k) === v) this._dirty.delete(k); }
          for (const [old, key] of aliases) { if (this._aliases.get(old) === key) this._aliases.delete(old); }
          return true;
        }, () => false).then(ok => {
          this._saving = null;
          if (ok && this._dirty.size) return this._flush();
          if (ok) {
            clearTimeout(this._pruneT);
            const wait = Math.max(1000, this.PRUNE_MIN_MS - (Date.now() - this._lastPruneAt));
            this._pruneT = setTimeout(() => { this._lastPruneAt = Date.now(); this._prune(); }, wait);
          }
          return ok;                      // 失败保留 dirty，下一次保存 / hide 再试，不循环重试
        });
        return this._saving;
      },
      /* 内存层容量控制：代理那边有持久层的 LRU（3000 条 / 64MB），这里只管**这一页面的内存**
         不被撑爆 —— 超过 CAP / BYTES 就按「先删没读到过的、再删在用的」从内存里摘掉，
         让下一次 get() 走代理回源（而不是把 64MB 的 dataURL 一直挂在 Map 上）。 */
      async _prune() {
        try {
          const size = v => String(v || '').length;
          const drop = [];
          const rows = [...this._map.entries()].map(([k, v]) => ({ k, v, ts: 0 }))
            .sort((a, b) => (a.ts || 0) - (b.ts || 0));
          const gone = new Set();
          let total = rows.reduce((n, r) => n + size(r.v), 0);
          const free = r => {
            if (!r || this._dirty.has(r.k) || gone.has(r.k)) return;
            gone.add(r.k); drop.push(r); total -= size(r.v);
          };
          const over = () => (rows.length - gone.size) > this.CAP || total > this.BYTES;
          for (const r of rows) { if (!over()) break; if (!this._touched.has(r.k)) free(r); }
          for (const r of rows) { if (!over()) break; free(r); }
          for (const r of drop) {
            if (!this._dirty.has(r.k)) this._map.delete(r.k);
            this._touched.delete(r.k);
          }
        } catch (e) {}
      },
      /* key 可显式指定稳定身份（如 fav-file:<fileKey>），实际取帧地址仍用 src。
         opts.type === 'image' → 图片缩略图：有缓存就直接用缓存（小图，秒出、零请求），
         没有就给原地址让浏览器渐进显示，同时在后台把这张图缩一份存进同一份缓存。
         opts.inline === true → **卡片里就地播放**：即使缓存里已有首帧也仍然出 <video>，
         把那一帧当 poster（缓存命中时不出 .tph 占位层）。给「视频要能在小栏里直接看、
         点画面不强制打开灯箱」的列表用；默认行为不变（列表里仍然是一张静帧海报）。
         视频与图片共用同一套键（keyOf 归一化）与同一个 IndexedDB 存储。 */
      /* 缩略图上的掩码回显（全站一份）：放在 thumb 容器（position:relative）里盖在媒体上。
         黑底掩码靠 screen 混色隐形，彩色笔画留在预览图上 —— 「这张图带过标记」不用点开就知道。 */
      maskHTML(url) {
        const u = String(url || '');
        if (!u) return '';
        return '<img class="mask-echo" src="' + esc(u) + '" alt="" aria-hidden="true">';
      },
      mediaHTML(src, opts) {
        if (!src) return '';
        const key = this.keyOf((opts && opts.key) || src);
        // 尺寸/内联样式要同时作用到「缓存里的图」和「原地址的元素」，否则出画前后会跳版式
        /* mediaAttrs/videoAttrs 是调用方写死的属性串（可信标记，与 UiDialog o.html 同级）：
           外来文本不许拼进这两格，要带动态值先 esc。 */
        const extra = (opts && opts.mediaAttrs) ? ' ' + String(opts.mediaAttrs).trim() : '';
        const cached = this.get(key);
        const live = esc(this._source(src));
        const inline = !!(opts && opts.inline);
        if (opts && opts.type === 'image') {
          if (!live && !cached) return '';      // 地址取不回来（非 http 的怪协议）就别放一个空 src 让浏览器去请求本页
          // 图片不盖占位层：原生 <img> 自己会渐进显示，缓存命中时直接用缓存的小图
          return `<img${this._kattr(key)} data-src="${live}" src="${cached ? esc(cached) : live}"`
            + ` alt="" decoding="async"${extra}>`;
        }
        if (cached && !inline) return `<img${this._kattr(key)} src="${esc(cached)}" alt="" decoding="sync"${extra}><span class="tph"></span>`;
        const tag = (opts && opts.videoAttrs) || 'preload="metadata" muted playsinline';
        const poster = cached ? ` poster="${esc(cached)}"` : '';
        /* inline（卡片里就地播放）直接给 src：静默模式下那个 <video> 只是抽帧用的，
           地址由 Wb.thumbs.bind 在滚到旁边时再给；但就地播放的卡片必须自己就能播 ——
           只给 data-src 的话浏览器根本不会取字节，视频永远是一帧黑屏（这就是「卡片里的视频播不动」）。
           底图仍然用缓存里那张首帧（poster），并打上 data-thumb-play 供 bind 认出。 */
        const srcAttr = inline ? ` src="${live}"` : ` data-src="${live}"`;
        const playMark = inline ? ' data-thumb-play="1"' : '';
        return `<video${this._kattr(key)}${playMark}${srcAttr} ${tag}${poster}${extra}></video>`
          + (cached ? '' : '<span class="tph"></span>');
      },
      /* data: URL 当键会算出几 MB 的字符串：留着做内存里的查表键没问题，写进 DOM 属性就是灾难
         （每次重画都要序列化一遍）。超过 200 字符就不落到属性上，bind 会退回按 src 现算。 */
      _kattr(key) { return key && key.length <= 200 ? ` data-thumb-key="${esc(key)}"` : ''; },
      _source(src) {
        const s = String(src || '');
        if (!s) return '';
        if (/^(data:|blob:)/i.test(s)) return s;
        try {
          const u = new URL(s, location.href);
          if (!/^https?:$/.test(u.protocol)) return '';
          /* 同源的本地路由也要过 mediaSrc：/getv?url=<过期签名> 在这里换成会话内回源到的
             新鲜地址（只查内存表）。抽帧和播放用的是同一个地址，过期就一起过期。 */
          if (u.origin === location.origin) {
            const local = u.pathname + u.search + u.hash;
            return Api.mediaSrc(local);
          }
          return Api.mediaSrc(u.href);
        } catch { return ''; }
      },
      _valid(b) { return this._bindings.get(b.wrap) === b && b.wrap.isConnected && b.wrap.contains(b.media); },
      _release(video) {
        if (!video || video.tagName !== 'VIDEO') return;
        video.removeAttribute('src');
        video.removeAttribute('data-src');
        try { video.load(); } catch {}
      },
      /* 保持占位 / 旧帧直到图片加载并解码完成；换图时保留导演台 sthumb 等样式。 */
      _show(b, frame) {
        if (b.showing) return;
        /* 就地播放的视频：封面只当 poster，节点一直是那个 <video>。
           曾经在这里直接把它换成 <img> → 卡片里的视频根本播不动（很快就能从缓存命中，
           所以是「第一次能播、刷一下就不行」的那种）。 */
        if (b.inline && b.media && b.media.tagName === 'VIDEO') {
          b.showing = true;
          const w = b.wrap;
          if (frame) {
            try { b.media.setAttribute('poster', frame); } catch (e) {}
            w.classList.add(b.rc);          // 有封面就直接变亮
            return;
          }
          const lit = () => w.classList.add(b.rc);
          if (b.media.readyState >= 2) lit();
          else ['loadeddata', 'canplay', 'playing', 'error'].forEach(ev => b.media.addEventListener(ev, lit, { once: true }));
          return;
        }
        b.showing = true;
        const old = b.media;
        const im = old.tagName === 'IMG' ? old : document.createElement('img');
        if (im !== old) {
          for (const attr of ['class', 'style', 'width', 'height']) {
            if (old.hasAttribute(attr)) im.setAttribute(attr, old.getAttribute(attr));
          }
          im.alt = '';
          im.decoding = 'sync';
          if (b.key && b.key.length <= 200) im.setAttribute('data-thumb-key', b.key);
          im.src = frame;
        }
        const done = async () => {
          im.removeEventListener('load', done);
          im.removeEventListener('error', fail);
          if (im.decode) { try { await im.decode(); } catch { if (!im.naturalWidth) return fail(); } }
          if (!this._valid(b) || !im.naturalWidth) return;
          if (im !== old) { old.replaceWith(im); b.media = im; this._release(old); }
          b.wrap.classList.add(b.rc);
        };
        const fail = () => {
          im.removeEventListener('load', done);
          im.removeEventListener('error', fail);
          b.showing = false;
        };
        if (im.complete && im.naturalWidth) done();
        else { im.addEventListener('load', done); im.addEventListener('error', fail); }
      },
      _io: null,
      _observer() {
        if (this._io || !('IntersectionObserver' in window)) return this._io;
        this._io = new IntersectionObserver(es => {
          es.forEach(e => { if (e.isIntersecting) { this._io.unobserve(e.target); this._attach(e.target); } });
        }, { rootMargin: '320px 0px' });
        return this._io;
      },
      /* 「这一张现在就摆在视口里」的判据只有一份 —— 观察器不回调的那些容器（弹窗的 top layer、
         没有 IntersectionObserver 的老浏览器）都读它，不要在调用点各量各的。 */
      _inView(el) {
        const r = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
        if (!r || !r.width || !r.height) return false;
        const vh = window.innerHeight || document.documentElement.clientHeight || 0;
        return r.bottom > 0 && r.top < vh;
      },
      _attach(wrap) {
        const b = this._bindings.get(wrap);
        if (!b || !this._valid(b)) return;
        const frame = this.get(b.key);
        if (frame) { this._show(b, frame); return; }
        const job = this._jobs.get(b.key);
        if (!job || job.queued || job.running) return;
        job.queued = true;
        this._queue.push(job);
        this._pump();
      },
      _sweep() {
        for (const [key, job] of this._jobs) {
          for (const b of job.subs) {
            if (!this._valid(b)) { job.subs.delete(b); if (this._io) this._io.unobserve(b.wrap); }
          }
          if (!job.subs.size && !job.running) this._jobs.delete(key);
        }
      },
      /* 占位层上的一句实话：只在真的开始抽帧时写（并发 2，同时最多两张卡显示），
         排队中的不写 —— 否则快速滚动会刷出一屏「正在取首帧」，那不是当下发生的事。 */
      _note(job, text) {
        for (const b of job.subs) {
          const ph = b.wrap && b.wrap.querySelector('.tph');
          if (ph && ph.textContent !== text) ph.textContent = text;
        }
      },
      /* 抽帧失败不再一次性判死：网络抖动、/getv 一时取不回来、签名刚好过期而后台回源还没换完，
         过几秒自己就好了。有限次重试（5s / 20s），用完才把原因写在占位层上。
         以前失败即删 job + 解绑观察，卡片就永远是一块灰，只能整页重画才有机会再试一次。 */
      _retry(job) {
        /* 先降级、再数重试次数：本机道第一次是**超时**（不是播放错误）说明这个地址其实
           是代理现从上游回源的大文件（实测 13MB 整包 51 秒），8 秒预算对它本来就不够。
           给它换到慢道重跑，并且**不占** RETRIES 那两次额度 —— 记进去的话慢道那次会被算成
           「第一次重试」，剩下两次仍在快道预算里，一次都出不来，卡片照样一片灰。 */
        const slowNow = job.timedOut && !job.slow && job.cls === '本机';
        if (slowNow) { job.slow = true; job.timedOut = false; }
        const n = (job.tries || 0) + (slowNow ? 0 : 1);
        if (!job.subs.size || (!slowNow && n > this.RETRIES)) return false;
        job.tries = n;
        job.running = false;
        job.queued = true;              // 等重试期间 _attach 不要重复入队
        setTimeout(() => {
          if (this._jobs.get(job.key) !== job || !job.subs.size) return;
          this._queue.push(job);
          this._pump();
        }, slowNow ? 1000 : (n === 1 ? 5000 : 20000));
        return true;
      },
      _finish(job, frame) {
        this._note(job, '');
        if (!frame && this._retry(job)) return;
        /* 抽到的帧当场落缓存（内存 + /cache/thumbs）：这一条不写，重建出来的卡片永远查不到
           「上一次抽到的首帧」，每次整列重画（导演台切顺序/剪辑、轮询重建）都要重新解码一遍
           —— 正是「缩略图总是重新取首帧」。_save 自带体积闸与 keyOf 归一化，重复写同值无副作用。 */
        if (frame) this._save(job.key, frame);
        for (const b of job.subs) {
          if (this._io) this._io.unobserve(b.wrap);
          if (!this._valid(b)) continue;
          if (frame) this._show(b, frame);
          else {
            const ph = b.wrap.querySelector('.tph');
            if (!ph) continue;
            /* 说清原因：签名过期是「换个地址就好」，不是素材坏了。这种外链一旦被存进本机记录
               （导演台的候选、收藏）就会天天 403，后台回源换到新地址后页面会重画这一张。 */
            ph.textContent = Api.mediaExpired(job.src)
              ? '外链签名已过期，等待换新…' : '缩略图暂不可用';
          }
        }
        job.subs.clear();
        if (this._jobs.get(job.key) === job) this._jobs.delete(job.key);
      },
      /* 这一条任务有没有「现在就摆在屏幕上」的订阅者（一次接线会排上几百条，
         而其中看得见的只有十几条）。 */
      _jobVisible(job) {
        for (const b of job.subs) if (this._valid(b) && this._inView(b.wrap)) return true;
        return false;
      },
      /* 已迁到 Vue 的页面在外壳文档里以 .spa-frame-wrap 隐藏：那些卡片上的缩略图任务
         虽然“还有订阅者”，但一个都看不见。不筛掉它们会在切到别的 Vue 页后继续占抽帧名额。 */
      _subsVisible(job) {
        for (const b of job.subs) {
          if (!this._valid(b)) continue;
          const page = b.wrap && b.wrap.closest ? b.wrap.closest('.spa-frame-wrap') : null;
          if (page && page.style.display === 'none') continue;
          return true;
        }
        return false;
      },
      _pump() {
        if (!this._visible) return;
        this._sweep();
        /* 按档取任务，不是「队头拿不到就整队停下」：
           一处素材库往往本机与外链混着（有镜像的那几条还是签名外链），
           外链那 2 个位置被慢请求占住时，本机那一批照样往下抽。
           两轮扫：**先给看得见的那十几张**，再把位置给屏幕外的。按追加顺序排队时，
           慢道只有 2 个位置、一条最贵 90 秒，而滚到底一次能排上 180 多条 ——
           实测视口里的 14 张在 232 秒里一张都没出帧（「视频卡一片灰」正是这么来的）。
           只在「这个档还有空位」时才去量矩形，档排满时整轮扫是廉价的。 */
        for (let pass = 0; pass < 2; pass++) {
          const vis = pass === 0;
          /* 摘除用写入指针原地压实，不逐个 splice：队列几百条时每次 pump 的
             O(n·k) 摘除是白付的（k = 本轮失效数）。 */
          let w = 0;
          for (let i = 0; i < this._queue.length; i++) {
            const job = this._queue[i];
            if (this._jobs.get(job.key) !== job) continue;   // 失效单：跳过，压实指针不跟进
            this._queue[w++] = job;
            if (!this._subsVisible(job)) continue;
            const cls = this._cls(job);
            const cap = cls === '本机' ? this.LOCAL_CONC : this.CONCURRENCY;
            if (this._active[cls] >= cap) continue;
            if (vis !== this._jobVisible(job)) continue;
            w--;                                             // 这一单出队：压实指针退一格
            const frame = this.get(job.key);
            if (frame) { this._finish(job, frame); continue; }
            job.running = true;
            /* 时间预算按道给，并在每次开跑前把「这一次有没有超时」清掉（_retry 靠它判降级）：
               本机第一次只给 LOCAL_FIRST_MS，慢道（降级过 / 本来就是外链的）给足。 */
            job.timedOut = false;
            job.ms = job.slow ? this.SLOW_MS : (cls === '本机' ? this.LOCAL_FIRST_MS : this.EXT_MS);
            this._active[cls]++;
            this._note(job, this.RUN_TEXT);
            this._extract(job).then(v => this._finish(job, v), () => this._finish(job, '')).finally(() => {
              this._active[cls]--;
              /* 任务之间隔一个宏任务再取下一条：解码 / canvas 编码都是主线程的活，
                 背靠背连跑时排队的点击要等整批抽完才有反应。 */
              setTimeout(() => this._pump(), 0);
            });
          }
          this._queue.length = w;
        }
      },
      /* 提帧器不依附卡片 DOM：滚动 / 重画不会新开同 key 的视频流；结束、失败、超时都卸载。 */
      _extract(job) {
        /* 已知签名过期（mediaExpired 连 60 秒余量都算上）的任务**不发必 403 的请求**：
           一屏十几张过期卡就是十几趟注定失败的整包请求，控制台一轮 403 刷屏全是它们。
           改走共享的换新通道（_healJob：同一素材只发一次、攒一批按平台整批回源），
           换到新地址 job.src 跟着更新重新入队；换不到的走 _finish 的占位文案与退避。 */
        if (window.Api && Api.mediaExpired && Api.mediaExpired(job.src)) {
          return this._healJob(job).then(() => '');
        }
        /* 统一走 MediaBackend.frame（主档 mediabunny → 兜底 <video>）——
           不再自己 createElement('video')：八处取帧点全收在 media-backend.js 一份。 */
        return this._mbFrame(job).then(v => v || '');
      },
      /* 过期任务的共享换新队列（模块级 HEAL_*）：同一素材在途只发一次；攒 800ms 合一批
         （healMedia 内部按平台整批打列表），批内 onFresh 把 job.src 换成新地址重新入队。 */
      _healJob(job) {
        const th = this;
        /* job 上没有 provider：healMedia 那侧会按 src 的域名回查平台（providerByUpstream）。 */
        const rec = { provider: '', id: job.key, url: job.src };
        HEAL_QUEUE.push({ job, rec });
        if (HEAL_TIMER) return HEAL_WAIT;
        HEAL_WAIT = new Promise(res => {
          HEAL_TIMER = setTimeout(() => {
            HEAL_TIMER = 0;
            const batch = HEAL_QUEUE.splice(0, HEAL_QUEUE.length);
            const wait = HEAL_WAIT;
            HEAL_WAIT = null;
            const finHeal = () => { if (wait) res(); };
            if (!(window.Api && Api.healMedia)) { finHeal(); return; }
            Api.healMedia(batch.map(x => x.rec), {
              limit: 80,
              onFresh(rec2, next) {
                for (const x of batch) {
                  if (String(x.rec.id) !== String(rec2.id)) continue;
                  x.job.src = next;
                  x.job.tries = 0;
                  x.job.running = false;
                  x.job.timedOut = false;
                  setTimeout(() => {
                    if (th._jobs.get(x.job.key) === x.job && x.job.subs.size) {
                      x.job.queued = false;
                      th._queue.push(x.job);
                      th._pump();
                    }
                  }, 0);
                }
              },
            }).then(finHeal, finHeal);
          }, 800);
        });
        return HEAL_WAIT;
      },
      async _mbFrame(job) {
        const src = this._source(job.src);
        if (!src) return '';
        try {
          const mb = await (Wb.vframe ? Wb.vframe._mbReady() : Promise.resolve(window.MediaBackend));
          if (!mb) return '';
          return (await mb.frame(src, { at: 0.1, w: 512, quality: 0.82 })) || '';
        } catch (e) { return ''; }   // 抽帧失败保持占位，不影响播放
      },
      /* 批量接线：把一段 HTML 里所有带 data-thumb-key 的 img / video 一次接上（wrap = 它们的父节点）。
         给「整块 innerHTML 重画、但每个媒体节点不值得单独 bind」的面板用（如导演台的素材槽）。
         重复 bind 是安全的（同一个 media 会被 bind 开头的那段直接返回）。 */
      bindAll(root) {
        if (!root || !root.querySelectorAll) return;
        root.querySelectorAll('img[data-thumb-key], video[data-thumb-key]').forEach(m => {
          const wrap = m.parentElement;
          if (!wrap) return;
          this.bind(wrap, m, m.getAttribute('data-src') || m.getAttribute('src') || '');
        });
      },
      bind(wrap, media, src, readyClass, identity) {
        const rc = readyClass || 'ready';
        if (!wrap || !media) { if (wrap) wrap.classList.add(rc); return; }
        if (media.tagName !== 'VIDEO' && media.tagName !== 'IMG') return;
        // 兼容只写 data-src 的旧调用（bind(t, media, media.getAttribute('src')) 会拿到 null）
        const raw = src || media.getAttribute('data-src') || media.getAttribute('src') || '';
        const key = this.keyOf(identity || media.getAttribute('data-thumb-key') || raw);
        const prev = this._bindings.get(wrap);
        if (prev && prev.media === media && prev.key === key && prev.rc === rc) {
          if (prev.src === raw || media.tagName === 'IMG') return;
          prev.src = raw;
          const job = this._jobs.get(key);
          if (job) { job.src = raw; return; } // 只更新等待中的地址，不重建媒体 / 重启在途请求
        }
        if (this._io) this._io.unobserve(wrap);
        /* 卡片里就地播放的视频（mediaHTML 的 inline）：它自己就是最终面，不能被尺寸缓存换成静帧。 */
        const inline = media.tagName === 'VIDEO' && media.getAttribute('data-thumb-play') === '1';
        const b = { wrap, media, src: raw, key, rc, ident: identity || '', inline };
        this._bindings.set(wrap, b);
        // <img> 已经是最终画面（缓存小图或原图）：标 ready，图片再顺手补一份缩略到缓存里
        if (media.tagName === 'IMG') { this._show(b); this._watchImg(b); return; }
        /* 兼容旧调用者直接给 video.src 的情况；公共 HTML 始终只生成 data-src。
           inline（卡片里就地播）例外 —— 它的 src 就是这张卡要播的那一路，
           抹掉等于把它变成一个永远黑屏、永远不能播的元素。 */
        if (!inline && media.getAttribute('src')) this._release(media);
        /* 就地播放卡另给一条「自己有画面了」的快捷路：卡片里的视频不能只靠
           抽帧缓存出帧才变亮（抽帧要另开一个视频元素去 seek，耗时）。
           播放期间会自己触发 loadeddata/canplay，那时占位层就去掉。 */
        if (inline) {
          const w = b.wrap;
          const lit = () => w.classList.add(rc);
          if (media.readyState >= 2) lit();
          else ['loadeddata', 'canplay', 'playing', 'timeupdate', 'error'].forEach(ev =>
            media.addEventListener(ev, lit, { once: true }));
        }
        this._want([key]).then(() => {
          if (!this._valid(b)) return;
          this._sweep();
          const frame = this.get(key);
          if (frame) { this._show(b, frame); return; }
          let job = this._jobs.get(key);
          if (!job) { job = { key, src, subs: new Set() }; this._jobs.set(key, job); }
          job.src = b.src;
          job.subs.add(b);
          if (job.running) this._note(job, this.RUN_TEXT);   // 半路加入的卡片也要有同一句状态
          const io = this._observer();
          if (!io) { this._attach(wrap); return; }
          io.observe(wrap);
          /* 观察器只判「相对视口相交」，而 **`<dialog>` 打开以后内容在 top layer**：
             实测 root=null 的观察器对弹窗里的卡片**一次回调都没有** —— job 一直停在
             queued:false / running:false，而同一时刻手动跑一次 `_extract` **6 毫秒**就出帧。
             素材选择器（导演台/工作台那些槽位弹出的那一片）里的视频卡因此永远灰着，
             同一份素材在资产库却有预览图 —— 这正是「其他页面没有预览图」的其中一条。
             所以除了等回调，接上以后当场量一次：已经在视口里的立刻走同一条 `_attach`
             （`_attach` 自己认「已入队/在跑就不重复」，多条卡片同一 key 也不会抽两遍）。 */
          if (this._inView(wrap)) this._attach(wrap);
        });
      },
      /* 缩略图规格：图片与视频首帧共用同一套尺寸 / 编码参数 / 存储上限 —— 「不同地方的
         视频和图片缩略图走同一套缓存」的前提是它们长一个样，否则同一张网格里清晰度会打架。
         512 够资产库紧凑网格（卡片最宽 ~300px，2x 屏 600 设备像素）用，又不至于把缓存撑爆。 */
      MAXSIDE: 512, Q: 0.72, MAXBYTES: 200 * 1024,
      /* 逐级降尺寸 + 降质量，直到落到 MAXBYTES 以内（四档都不到位就用最小的那张，只是不再写缓存）。
         以前这里是「超过 200KB 就整张丢掉」（return ''）：暗场 + 颗粒感的 512px JPEG 完全可能超限，
         于是帧明明抽到了却被丢掉 → 缓存里没写、下次重画再抽再丢，表现就是「这条视频的缩略图永远加载不出来」。
         图片看不出这个问题，是因为 mediaHTML 里图片有「原图」兜底；视频没有。丢帧不是保护，是死循环。 */
      _shrinkPasses() {
        return [[this.MAXSIDE, this.Q], [384, 0.6], [320, 0.5], [256, 0.42]];
      },
      _shrink(el, w, h, opaque) {
        let smallest = '';
        for (const pass of this._shrinkPasses()) {
          const out = this._shrinkOnce(el, w, h, pass[0], pass[1], opaque);
          if (out === null) return '';                 // 画不出来 / 画布被污染：继续换尺寸也没用
          if (out.length <= this.MAXBYTES) return out;
          smallest = out;                              // 记下这一档（越往后越小），留给最后兜底
        }
        return smallest;
      },
      /* 把已解码的图/帧按「最长边 side + 质量 q」缩一份（有透明像素走 PNG，否则 JPEG）。
         返回 null = 根本画不出来（调用方别再重试别的档位）；返回 '' = 画出来是空的。 */
      _shrinkOnce(el, w, h, side, q, opaque) {
        const k = Math.min(1, side / Math.max(w, h));
        const cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
        const c = document.createElement('canvas');
        c.width = cw; c.height = ch;
        const ctx = c.getContext('2d');
        if (!ctx) return null;
        if (opaque) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cw, ch); }
        try { ctx.drawImage(el, 0, 0, cw, ch); } catch (e) { return null; }
        try {
          const d = ctx.getImageData(0, 0, cw, ch).data;
          let alpha = false;
          for (let i = 3; i < d.length; i += 40) { if (d[i] < 250) { alpha = true; break; } }   // 每 10 个像素抽一次
          return alpha ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', q);
        } catch (e) { return null; }   // 画布被污染 / 内存不足
      },
      /* ---- 图片缩略图：不挡画面，等它自己加载完再缩一份进缓存 ----
         为什么不在渲染时就把 <img> 换成缓存图：原图本来就是最好的显示效果，抢在 onload 前换成
         小图会「先清晰后变糊」。所以只补缓存，命中缓存的下一次渲染（别的页面 / 下次打开）才用小图。 */
      _imgQ: [], _imgBusy: false, _imgSeen: new Set(),
      _watchImg(b) {
        /* 图片取不到字节的兜底**不在这里，也不在任何页面**：一份全局捕获阶段的 error 监听
           （local.js 的 onMediaError → AssetLocal.watch）先按别名表换地址回退一次（本机 ↔ 外链，
           内存没命中再问一次代理），两边都不通才插「已丢失」角标。以前三个页面各自往 `<img>` 上塞
           `onerror="…"` 内联属性，严格 CSP（`script-src 'self'`）把内联处理器整条拦掉 ——
           那三份兜底一次都没生效过，画面上留下的只有浏览器那枚碎图标。 */
        if (this.get(b.key) || b.armed) return;
        b.armed = true;
        const m = b.media;
        const grab = () => this._queueImg(b);
        if (m.complete && m.naturalWidth) { grab(); return; }
        m.addEventListener('load', grab, { once: true });
      },
      _queueImg(b) {
        if (!b || !b.key || this._map.has(b.key) || this._imgSeen.has(b.key)) return;
        if (this._imgSeen.size > 2000) this._imgSeen.clear();
        this._imgSeen.add(b.key);
        this._imgQ.push(b);
        this._pumpImg();
      },
      /* 一次只缩一张，且让出主线程（缩图是同步的 canvas 编码，几十张连做会卡手） */
      _pumpImg() {
        if (!this._visible || this._imgBusy || !this._imgQ.length) return;
        this._imgBusy = true;
        const next = () => {
          this._imgBusy = false;
          let b = this._imgQ.shift();
          /* 已迁到 Vue 的隐藏页排进来的图不再缩（更不为它去解码） */
          while (b) {
            const page = b.wrap && b.wrap.closest ? b.wrap.closest('.spa-frame-wrap') : null;
            if (!page || page.style.display !== 'none') break;
            b = this._imgQ.shift();
          }
          if (b) { try { this._grabImg(b); } catch (e) {} }
          if (this._imgQ.length) this._pumpImg();
        };
        if (window.requestIdleCallback) requestIdleCallback(next, { timeout: 1500 }); else setTimeout(next, 60);
      },
      _grabImg(b) {
        const m = b.media, key = b.key;
        if (!key || this._map.has(key) || !m || m.tagName !== 'IMG' || !m.naturalWidth || !m.naturalHeight) return;
        // blob: / data: 这类临时地址（又没有稳定身份键）算出来的键下次命不中，别白占存储
        if (/^(data:|blob:)/i.test(String(b.src || '')) && !/^(fav-file:|local:|asset:)/i.test(b.ident || '')) return;
        const frame = this._shrink(m, m.naturalWidth, m.naturalHeight, false);
        if (frame) this._save(key, frame);
      },
    },

    /* ---------- 任务卡片「详情」面板（资产库 / 图片 / 视频 / 语音共用一份） ----------
       以前四页各写一份 renderDetail + fmtDetail + promptBlockHTML：同一个字段四种解释，
       连「耗时」算法都不一致（VGENV 完成的任务没有 completed_at，只看它会显示成「进行中」）。
       现在统一在这里，页面只提供适配器：
         cfg = {
           prompt(item)     提示词（默认 item.prompt）
           status(item)     状态原文（默认 item.status）
           provider(item)   平台对象（经 Api.pollTask 取详情，认 pollVia；没有就只显示本地信息）
           taskId(item)     平台任务号（空 = 只显示本地信息）
           rows(item, g)    页面专有行 [[标签, 值]]（如音色 / tokens / 服务端润色）
           refs(item, g)    参考图 [{assetId,url,role}]（默认取 g.inputs 里的图片）
           openRef(ids, idx, item, g, refs)  点参考图的查看器（refs = [{assetId,url,role}]，url 优先于 id）
           actions(item, g) 额外按钮 HTML；bindActions(host, item, g) 负责接线
           onData(item, g)  拿到详情后的回调（页面保存当前详情用）
         }
       渲染入口：Wb.detail.render(item, host)（异步、可重复调用；同一任务 60 秒内不重复请求） */
    detail: {
      cfg: {}, _cache: new Map(),
      init(cfg) { this.cfg = cfg || {}; },
      /* 详情这一半与灯箱那一半同属「前台页要用哪份取数规则」：登记进 lightbox 那张表，
         换回这一页时由 spa:page 一起装回来（见 Wb.lightbox.use）。 */
      use(file, cfg) {
        this.cfg = cfg || {};
        const L = window.Wb && window.Wb.lightbox;
        if (L && L.use) L.use(file, { detail: cfg });
      },
      _isFinished(status) { return /succeed|complet|done|fail|cancel/i.test(String(status || '')); },
      async _fetch(item) {
        const c = this.cfg;
        const prov = c.provider ? c.provider(item) : null;
        const id = c.taskId ? c.taskId(item) : '';
        if (!prov || !id || !prov.endpoints) return null;
        /* 走 Api.pollTask：它认 registry 的 pollVia:'list'，详情端点不可用时退回列表按任务号找。
           以前这里按 endpoints.detail/poll 自己拼 —— VGENV 声明了 pollVia:'list'（详情端点是 404 空壳），
           于是卡片「详情」永远只剩本地那几行，上游真实参数/参考素材看不到。 */
        const key = prov.id + '|' + id;
        const hit = this._cache.get(key);
        if (hit && Date.now() - hit.ts < hit.ttl) return hit.g;
        let g = null;
        try { g = (await window.Api.pollTask(prov, id)).raw || null; } catch (e) { return null; }
        if (!g) return null;
        const p = window.Api.parseItem(prov, g);
        if (this._cache.size > 200) this._cache.clear();
        this._cache.set(key, { ts: Date.now(), ttl: this._isFinished(p && p.status) ? 60000 : 5000, g });
        return g;
      },
      /* 详情里的提示词格（双稿时带语言切换钮）：显示哪份、切换钮出不出，唯一口径 Wb.promptViews。 */
      _promptHTML(pv) {
        const btn = pv.both
          ? '<button type="button" class="ghost mini" data-langprompt title="在这条提示词的中英文稿之间切换">' + esc(pv.otherLabel) + '</button>'
          : '';
        return '<div class="det-prompt-hd">完整提示词'
          + (pv.text ? btn + '<button type="button" class="ghost mini" data-copyprompt>复制</button>' : '')
          + '</div>'
          + '<div class="det-prompt' + (pv.text ? '' : ' t-sub') + '">' + esc(pv.text || '（无提示词）') + '</div>';
      },
      /* 提示词那一格固定高度、框内滚动（卡片里还要摆参数与参考图）：**不做展开**，
         超出靠滚动看。 */
      _shell(pv) {
        return this._promptHTML(pv)
          + '<div class="det-sep"></div><div class="det-body">加载中…</div><div class="det-extra"></div>';
      },
      /* 本机归档的提示词在索引里只存了前 300 字（省内存、省流量，够列表卡片用）：
         详情面板要给人看全文，就按任务号回源取整份再换掉这一段。
         顺带覆盖另一种情况：条目压根没提示词（索引里查不到），但归档文件其实存在（索引只带最近若干条）。 */
      async _upgradePrompt(host, provId, id, shown, seq) {
        if (!window.PromptLog || !id) return;
        let full = '';
        try { full = await PromptLog.findByTask(provId, id); } catch { return; }
        full = String(full || '');
        /* 等回来的这一份要确认「这块面板还是在问这一条」：面板可能已经被别的条目重画过了
           （host.isConnected 一直是 true，挡不住这种覆盖 —— 表现是新那条的提示词被旧的顶掉）。 */
        if (!full || full.length <= String(shown || '').length || !host.isConnected || (seq != null && host._detSeq !== seq)) return;
        const hd = host.querySelector('.det-prompt-hd'), el = host.querySelector('.det-prompt');
        if (!hd || !el) return;
        /* 回源拿到的不只是全文：对照稿（随同一次 /find 一起回来）也在这里补上 ——
           条目上原有的 promptAlt 只有索引里的 300 字，详情这一格要的是整份。 */
        const item = host._detItem || {};
        const a = (window.Api && Api.promptAltFullFor) ? Api.promptAltFullFor(id) : null;
        const pv = Wb.promptViews({
          prompt: full,
          promptLang: (a && a.lang) || item.promptLang || '',
          promptAlt: (a && a.alt) || item.promptAlt || '',
          promptAltLang: (a && a.altLang) || item.promptAltLang || '',
        });
        host._pv = pv;
        hd.outerHTML = this._promptHTML(pv);
        el.remove();
        this._bindPrompt(host);
      },
      _defaultRefs(g) {
        return ((g && g.inputs) || []).filter(i => i && (i.role === 'reference_image' || i.role === 'first_frame'
          || i.role === 'last_frame' || i.media_type === 'image'))
          .map(i => ({ assetId: i.asset_id || i.assetId, url: i.url, role: i.role || '参考图' }));
      },
      /* 行数据：先放「本地记录里就有的」，拿到上游详情后再补「只有接口才知道的」 */
      /* 行数据：**只显示这条任务真的有的字段** ——
         上游详情优先（它给的是实际请求值），本地记录兜底；
         空值 / 空数组 / 平台占位值（none / auto）一律不显示，
         参数里已展示过的字段（比例/分辨率/时长…）不再重复出现。 */
      _rows(item, g) {
        const c = this.cfg, it = item || {}, rows = [];
        const pm = (g && g.parameters) || {};
        const seen = new Set();
        const NOISE = new Set(['none', 'auto', 'null', 'undefined', 'n/a', 'na', '-']);
        const push = (k, v) => {
          if (v === '' || v == null) return;
          if (Array.isArray(v) && !v.length) return;                 // 空数组（如没有资产 ID）不占一行
          if (typeof v === 'number' && Number.isNaN(v)) return;
          if (typeof v === 'string' && NOISE.has(v.trim().toLowerCase())) return;
          if (seen.has(k)) return;                                    // 同名行只留第一条
          seen.add(k);
          rows.push([k, v]);
        };
        const QZ = { draft: '草稿', standard: '标准', final: '精修' };
        const MODE_ZH = { text_to_image: '文生图', image_edit: '参考图编辑', text_to_video: '文生视频',
          first_last_frame: '首尾帧', reference_images: '参考图', reference_video: '参考视频', reference_audio: '参考音频' };
        const P_ZH = { aspect_ratio: '比例', quality: '画质', resolution: '分辨率', output_count: '数量',
          duration: '时长', output_format: '格式', optimize_prompt: '优化提示词', width: '宽', height: '高', seed: '种子' };
        const T_ZH = { duration: '时长', resolution: '分辨率', aspect_ratio: '比例', progress: '进度(%)',
          queue_position: '队列位置', note: '备注', priority: '优先级', webhook: '回调',
          /* VGENV 顶层回的那些（文档 02 节的参数表；turbo_requested 是「用户请求了」、
             turbo 是「平台这一次真给了」，两个都留在详情里才对得上报价与账单） */
          seed: '随机种子', upscale: '超分', turbo: 'Turbo', turbo_requested: '请求了 Turbo',
          motion_start_seconds: '动作起点(秒)', preserve_source_audio: '保留原声音',
          creation_intent: '创作意图' };
        /* 平台返回但「对人没用」的字段：对象类型名、内部 id、原始时间戳 */
        const T_SKIP = new Set(['object', 'source', 'route_goal', 'workspace_id', 'user_id', 'project_id',
          'revision', 'api_version', 'status_code', 'metadata', 'optimized_prompt', 'id', 'prompt',
          'inputs', 'input', 'outputs', 'output', 'parameters',
          /* 原始时间戳：上面已经用「创建时间 / 耗时 / 完成时间」表达过了，再列 ISO 串只是噪音 */
          'created_at', 'completed_at', 'updated_at', 'queued_at', 'started_at', 'finished_at', 'expires_at',
          'download_expires_at', 'uploaded_at', 'expires']);
        const isTypeName = v => typeof v === 'string' && /^(video|image|audio|list|asset|generation|job)./.test(v);
        const upParam = k => (pm[k] != null && !isTypeName(pm[k]) ? pm[k] : undefined);
        const finished = g ? this._isFinished(g.status) : false;
        const rawStatus = g ? g.status : (c.status ? c.status(item) : it.status);

        push('状态', ST[rawStatus] || rawStatus);
        push('型号', (g && g.model) || it.model);
        push('平台', it.providerName);
        push('类型', it.type);
        push('模式', g && (MODE_ZH[g.mode] || g.mode));
        push('档位', (g && g.tier) || it.tier);
        push('格式', String(it.format || upParam('output_format') || '').toUpperCase());
        push('比例', it.ar || upParam('aspect_ratio'));
        push('分辨率', it.res || upParam('resolution'));
        const qv = it.quality || upParam('quality');
        push('画质', qv ? (QZ[qv] || qv) : '');
        /* 时长：上游参数优先（那是实际请求值），本地记录兜底；两者只留一行 */
        const durUp = upParam('duration');
        const dur = durUp != null ? durUp : (it.duration != null ? it.duration : it.dur);
        push('时长', (dur != null && dur !== '') ? dur + ' 秒' : '');
        push('数量', upParam('output_count'));
        push('大小', it.size ? window.Wb.fmtSize(it.size) : '');
        const cost = (window.AssetLib && AssetLib.costOf) ? AssetLib.costOf(it) : { cost: null, unit: '' };
        push('费用', it.priceText || (cost.cost != null ? (cost.unit === '元' ? '¥' + Number(cost.cost).toFixed(4) : cost.cost + ' ' + cost.unit) : ''));
        if (g && g.credits) push('积分', (g.credits.charged ?? 0) + ' 已扣 / ' + (g.credits.held ?? 0) + ' 冻结');
        const micros = g ? ((g.price && g.price.amount_micros) ?? g.amount_micros) : null;
        if (micros != null) push('费用', '¥' + (Number(micros) / 1e6).toFixed(4));
        push('创建时间', window.fmtWhen((g && g.created_at) || it.ts));
        if (g && g.created_at) {
          /* 是否跑完要看**状态**，不能只看 completed_at —— VGENV 完成的任务只给 updated_at */
          const endAt = g.completed_at || g.updated_at;
          const end = (finished && endAt) ? new Date(endAt) : new Date();
          const sec = Math.max(0, Math.round((end - new Date(g.created_at)) / 1000));
          const txt = window.Wb.fmtSec(sec);
          push('耗时', txt + ((finished && endAt) ? '' : '（进行中）'));
          push('完成时间', finished ? window.fmtWhen(endAt) : '');
        }
        if (c.rows) (c.rows(item, g) || []).forEach(r => push(r[0], r[1]));
        if (!g) { push('错误', it.error || it.failMsg); return rows; }
        /* 剩下的参数与顶层标量：只补还没出现过的，且跳过噪音字段 */
        Object.entries(pm).forEach(([k, v]) => {
          if (v == null || typeof v === 'object' || isTypeName(v) || T_SKIP.has(k)) return;
          if (k === 'progress' && finished) return;                   // 已完成还显示「进度 100%」没意义
          push(P_ZH[k] || T_ZH[k] || k, v);
        });
        Object.entries(g).forEach(([k, v]) => {
          if (v == null || typeof v === 'object' || T_SKIP.has(k) || isTypeName(v)) return;
          if (k === 'status' || k === 'model' || k === 'mode' || k === 'tier' || k === 'error') return;
          if (k === 'progress' && finished) return;                   // 已完成还显示「进度 100%」没意义
          push(T_ZH[k] || k, v);
        });
        const outs = g.outputs || [];
        const sizes = outs.map(o => (o && o.byte_length ? window.Wb.fmtSize(o.byte_length) : '')).filter(Boolean);
        if (sizes.length) push('大小', sizes.join(' / '));
        const outIds = outs.map(o => o && o.asset_id).filter(Boolean);
        push('资产ID', outIds.length ? outIds : (it.assetId ? [it.assetId] : []));
        if (g.error) push('错误', (g.error && (g.error.message || g.error.code)) || JSON.stringify(g.error));
        push('任务ID', g.id || it.genId || it.vid || it.gen_id || '');
        return rows;
      },
      _rowsHTML(rows) {
        return (rows || []).map(r => {
          const v = Array.isArray(r[1])
            ? '<span class="det-ids">' + r[1].map(x => '<span class="did" data-id="' + esc(String(x)) + '" title="点击复制">' + esc(String(x)) + '</span>').join('') + '</span>'
            : esc(String(r[1]));
          return '<div class="det-row"><span class="k">' + esc(r[0]) + '</span><span>' + v + '</span></div>';
        }).join('');
      },
      _extraHTML(item, g) {
        const c = this.cfg;
        const refs = c.refs ? (c.refs(item, g) || []) : this._defaultRefs(g);
        let html = '';
        if (refs.length) {
          html += '<div class="det-k">参考图 / 输入图（' + refs.length + '）</div><div class="det-refs">'
            + refs.map((r, i) => {
              const src = r.assetId ? Api.assetSrc(r.assetId) : Api.mediaSrc(r.url || '');
              return '<img src="' + esc(src) + '" data-i="' + i + '" title="' + esc(r.role || '参考图') + '">';
            }).join('') + '</div>';
        }
        if (c.actions) {
          const a = c.actions(item, g);
          if (a) html += '<div class="det-sep"></div><div class="det-acts">' + a + '</div>';
        }
        return html;
      },
      /* 提示词的「复制」**画完就要能点**：以前它挂在 _bind 里，而 _bind 要等平台详情回来才跑
         （慢的家十几秒）—— 那段时间面板停在「加载中…」，提示词看得见、复制却是死的。 */
      _bindPrompt(host) {
        const cp = host.querySelector('[data-copyprompt]');
        if (cp) cp.onclick = async e => {
          e.stopPropagation(); e.preventDefault();
          const el = host.querySelector('.det-prompt');
          const txt = el ? el.textContent || '' : '';
          if (!txt || txt === '（无提示词）') return;
          const ok = window.copyText ? await window.copyText(txt) : false;
          cp.textContent = ok ? '已复制 ✓' : '复制失败';
          setTimeout(() => { cp.textContent = '复制'; }, 1300);
        };
        /* 双稿切换（详情里的语言钮）：点一下在中文 / 英文两份之间换，复制跟着换。 */
        const sw = host.querySelector('[data-langprompt]');
        if (sw) sw.onclick = e => {
          e.stopPropagation(); e.preventDefault();
          const v = host._pv;
          if (!v || !v.both) return;
          const el = host.querySelector('.det-prompt');
          const next = sw.dataset.cur === 'en' ? 'zh' : 'en';
          if (el) el.textContent = next === 'zh' ? v.zh : v.en;
          sw.dataset.cur = next;
          sw.textContent = next === 'zh' ? '看中文稿' : '看英文稿';
        };
      },
      _bind(host, item, g) {
        const c = this.cfg;
        this._bindPrompt(host);
        host.querySelectorAll('.did').forEach(el => {
          el.onclick = async e => {
            e.stopPropagation();
            /* 走公共剪贴板（copyText 里带 execCommand 降级）：非安全上下文下
               navigator.clipboard 压根没有，直接调它等于这颗按钮永远「复制失败」。 */
            const ok = window.copyText ? await window.copyText(el.dataset.id || '') : false;
            el.title = ok ? '已复制 ✓' : '复制失败';
          };
        });
        const imgs = [...host.querySelectorAll('.det-refs img')];
        if (imgs.length && c.openRef) {
          const refs = c.refs ? (c.refs(item, g) || []) : this._defaultRefs(g);
          /* 第 5 个参数把 refs 原样给页面：里面可能带 url（别家平台的参考图没有本家 asset_id，
             只给 id 就只能去 /asset/<id> 撞运气，多半是 404）。 */
          imgs.forEach((im, i) => im.onclick = e => { e.stopPropagation(); c.openRef(refs.map(r => r.assetId).filter(Boolean), i, item, g, refs); });
        }
        if (c.bindActions) c.bindActions(host, item, g);
      },
      /* 进行中的任务：耗时每秒跳一下（只看本地状态，不需要再请求接口） */
      _liveDuration(host, item, g) {
        if (host._detTimer) { clearInterval(host._detTimer); host._detTimer = null; }
        if (!g || !g.created_at || this._isFinished(g.status)) return;
        const row = [...host.querySelectorAll('.det-row')].find(r => {
          const k = r.querySelector('.k');
          return k && k.textContent === '耗时';
        });
        if (!row) return;
        const cell = row.lastElementChild;
        const hidden = el => { for (let n = el; n; n = n.parentElement) { if (n.hidden) return true; } return false; };
        host._detTimer = setInterval(() => {
          if (!host.isConnected || hidden(host)) { clearInterval(host._detTimer); host._detTimer = null; return; }
          if (window.__spaActivity && !window.__spaActivity.visible()) return;   // 切走的页不空转，回来下一秒自己补上
          const sec = Math.max(0, Math.round((Date.now() - new Date(g.created_at)) / 1000));
          cell.textContent = window.Wb.fmtSec(sec) + '（进行中）';
        }, 1000);
      },
      /* 进行中的任务：进度只在接口里 —— 每 5 秒回源一次，只把「进度(%)」那一行原地换掉
         （整块重画会把展开的参考图、滚到的位置与选中的文字甩掉）。跑完 / 失败再整块重画一次收尾。
         进度条与状态行的「实时」就靠这一份；关掉面板、切走页面、任务结束都会停表。 */
      _liveProgress(host, item, g) {
        if (host._detProgTimer) { clearInterval(host._detProgTimer); host._detProgTimer = null; }
        if (!g || this._isFinished(g.status)) return;
        const c = this.cfg;
        const prov = c.provider ? c.provider(item) : null;
        const id = c.taskId ? c.taskId(item) : '';
        if (!prov || !id || !prov.endpoints) return;
        const seq = host._detSeq;
        const hidden = el => { for (let n = el; n; n = n.parentElement) { if (n.hidden) return true; } return false; };
        const stop = () => { clearInterval(host._detProgTimer); host._detProgTimer = null; };
        const gone = () => !host.isConnected || host._detSeq !== seq || hidden(host) || !host.offsetParent;
        host._detProgTimer = setInterval(async () => {
          if (gone()) { stop(); return; }
          if (window.__spaActivity && !window.__spaActivity.visible()) return;
          if (host._detProgBusy) return;               // 上一轮还没回来就不叠发
          host._detProgBusy = true;
          this._cache.delete(prov.id + '|' + id);        // 绕过「进行中 5 秒」那一档缓存，这一轮要的是最新进度
          let fresh = null;
          try { fresh = await this._fetch(item); } catch (e) { host._detProgBusy = false; return; }
          host._detProgBusy = false;
          if (gone()) { stop(); return; }
          if (!fresh) return;
          const p = window.Api.parseItem(prov, fresh);
          const val = (p && p.progress != null) ? p.progress : (fresh.progress != null ? fresh.progress : null);
          const row = [...host.querySelectorAll('.det-row')].find(r => {
            const k = r.querySelector('.k');
            return k && k.textContent === '进度(%)';
          });
          if (row && val != null) {
            const cell = row.lastElementChild;
            if (cell && cell.textContent !== String(val)) cell.textContent = String(val);
          }
          if (!p || p.done || p.failed) { stop(); this.render(item, host); }
        }, 5000);
      },
      async render(item, host) {
        if (!host || !item) return;
        /* 一块面板只认「最后一次点开的那一条」。详情与提示词归档都是异步的：
           A 还在路上时用户去点 B，A 的回话后到就把 B 的面板写成了 A 的内容 ——
           原来只判 host.isConnected，而面板一直连在文档上，拦不住这种覆盖。
           序号在每次重画开头自增，回话到达时不再是最新那一份就直接丢弃。 */
        const seq = (host._detSeq || 0) + 1;
        host._detSeq = seq; host._detItem = item;
        const c = this.cfg;
        const prompt = String((c.prompt ? c.prompt(item) : item.prompt) || '');
        const pv = Wb.promptViews({
          prompt,
          promptLang: item.promptLang || '',
          promptAlt: item.promptAlt || '',
          promptAltLang: item.promptAltLang || '',
        });
        host._pv = pv;
        host.innerHTML = this._shell(pv);
        /* 提示词的按钮不等平台详情：画出来这一刻就接线（详情那一段到了再补参数行）。 */
        this._bindPrompt(host);
        /* 卡上那份可能来自本机归档的 300 字索引（平台接口不返回提示词的家尤其如此）：
           详情要的是全文，所以只要拿得到任务号就回源问一次 —— 归档那份更长才替换。 */
        {
          const id = c.taskId ? c.taskId(item) : (item.genId || item.id || '');
          if (id) this._upgradePrompt(host, item.provider, id, prompt, seq);
        }
        const body = host.querySelector('.det-body');
        const extra = host.querySelector('.det-extra');
        let g = null, err = '';
        try { g = await this._fetch(item); }
        catch (e) { err = '详情读取失败：' + e.message + '（以下为本机记录）'; }
        if (!host.isConnected || host._detSeq !== seq) return;   // 面板关掉了，或已经被别的条目重画过
        body.innerHTML = (err ? '<div class="det-row"><span class="k">详情</span><span>' + esc(err) + '</span></div>' : '')
          + this._rowsHTML(this._rows(item, g));
        extra.innerHTML = this._extraHTML(item, g);
        this._bind(host, item, g);
        this._liveDuration(host, item, g);
        this._liveProgress(host, item, g);
        if (c.onData) { try { c.onData(item, g); } catch (e) {} }
      },
    },

    /* ---------- 产物取回与保存（统一先判 HTTP 状态，不再把错误页存成成品） ---------- */
    blob(url, opts) { return window.Net.blob(url, { timeout: 180000, ...(opts || {}) }); },

    /* 下载：**一律走浏览器默认方式**（Net.save = createObjectURL + <a download>，存哪由浏览器/系统决定）。
       本项目不再有「下载位置 / 另存为」这一层：没有 File System Access 的目录句柄、
       没有 showSaveFilePicker、页面也不准自己再写一份下载落点 —— 全站只有 Net.save 这一份实现。 */
    async save(url, name) {
      const b = await this.blob(url);
      window.Net.save(b, name);
      return { ok: true };
    },

    /* 批量下载：资产库 / 工作台共用这一份（逐条下载 + 进度 + 成功/失败数）。
       items: [{ url, name }]（也认 { dl } / { src } 两个别名 —— 任务条目的地址就叫这两个）。
       nameOf: 可选，自己给文件名（不传就用条目上的 name，再不传就叫 download）。 */
    async downloadList(items, nameOf) {
      const list = (items || []).filter(x => x && (x.url || x.dl || x.src));
      if (!list.length) { window.Toast.warn('选中的条目里没有可下载的产物'); return { ok: 0, fail: 0 }; }
      const go = await window.Confirm.ask({
        title: '批量下载', body: '下载选中的 ' + list.length + ' 个产物？',
        okLabel: '开始下载', cancelLabel: '取消',
      });
      if (!go) return { ok: 0, fail: 0, canceled: true };
      let ok = 0, fail = 0;
      /* 逐条下载以前一个字不显示：三四十个文件要跑一两分钟，看上去就是「点了没反应」。
         进度只走 Toast.progress（全站这一处进度提示的实现）。 */
      const prog = window.Toast.progress('正在下载 0/' + list.length + '…');
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        const name = (nameOf ? nameOf(a) : '') || a.name || 'download';
        prog.set('正在下载 ' + (i + 1) + '/' + list.length + '：' + name);
        try { await this.save(a.url || a.dl || a.src, name); ok++; }
        catch (e) { fail++; console.warn('[Wb] 下载失败', a, e); }
      }
      prog.done(fail ? ('下载完成：成功 ' + ok + ' 个，失败 ' + fail + ' 个')
        : ('已下载 ' + ok + ' 个文件'), fail ? 9000 : 3200);
      return { ok, fail };
    },

    /* 多选：一份状态 + 一套操作（资产库与工作台共用这一份）。
       勾选框 `.pick`、批量条 `.bulkbar` 是公共样式；这里管的是「哪些条目被勾中了」这一份状态。
       两页的差别只有三处，别的都一样：条目身份（keyOf）、当前这一屏看得见的条目（visible）、
       改完之后怎么重画（onChange）与怎么切多选态（onMode）。 */
    multi(opts) {
      const o = opts || {};
      const keyOf = o.keyOf || (x => String(x));
      const visible = o.visible || (() => []);
      const onChange = o.onChange || (() => {});
      /* 多选态本身归页面（Vue ref / 普通变量都行）：模式 = mode.isOn() / mode.set(v)。
         没给 mode 时这里自己存一份 st.on。 */
      const mode = o.mode || null;
      /* 勾选集合：页面自己有就传进来（它自己的卡片签名要读），不给就这里新建。 */
      const sel = o.sel || new Set();
      /* 收藏这一族（批量收藏 / 批量取消收藏）：**语义由页面给，批量那一圈只有这一份**。
         三页都要这两颗动作，但「哪些条目算同一条」「怎么算已收藏」三页不一样
         （资产库按产物号、工作台按任务产物、收藏页按收藏项自己的键）→ 页面给：
         fav: { can, isOn, add, remove }。 */
      const favCfg = o.fav || null;
      const st = { on: false };
      const api = {
        st, sel,
        get on() { return mode ? !!mode.isOn() : st.on; },
        has(it) { return sel.has(keyOf(it)); },
        setMode(v) {
          const on = !!v;
          if (!on) sel.clear();
          if (mode) mode.set(on); else st.on = on;
          onChange();
        },
        toggle(it, on) {
          const k = keyOf(it);
          if (on === undefined) on = !sel.has(k);
          if (on) sel.add(k); else sel.delete(k);
          onChange();
        },
        selected() { return visible().filter(it => sel.has(keyOf(it))); },
        /* 「全选」按下去到底做什么，取决于当前这一屏是不是已经全选了 —— 判据只写这一处，
           按钮文案与点击行为都读它。 */
        allOn(list) { const l = list || visible(); return l.length > 0 && l.every(it => sel.has(keyOf(it))); },
        setAll(on) {
          const l = visible();
          if (!l.length) return;
          const cur = api.allOn(l);
          const want = on === undefined ? !cur : !!on;
          l.forEach(it => { if (want) sel.add(keyOf(it)); else sel.delete(keyOf(it)); });
          onChange();
        },
        clear() { sel.clear(); onChange(); },
        /* ---------- 批量收藏：选中那几条里「还没收藏的」收进去，「已收藏的」拿出来 ---------- */
        /* 计数与批量循环只有这一份；页面只给「这一条算不算已收藏 / 怎么收怎么拿」。 */
        favState() {
          if (!favCfg) return { on: 0, off: 0, can: 0 };
          let on = 0, off = 0, can = 0;
          for (const it of api.selected()) {
            if (favCfg.can && !favCfg.can(it)) continue;
            can++;
            if (favCfg.isOn(it)) on++; else off++;
          }
          return { on, off, can };
        },
        /* 收：只收「还能收且还没收藏」的 —— 已经收藏的再收一次没有意义。 */
        favAdd() {
          if (!favCfg) return 0;
          let n = 0;
          for (const it of api.selected()) {
            if (favCfg.can && !favCfg.can(it)) continue;
            if (favCfg.isOn(it)) continue;
            favCfg.add(it); n++;
          }
          onChange();
          return n;
        },
        /* 拿：只拿「已经收藏在收藏里」的。 */
        favRemove() {
          if (!favCfg) return 0;
          let n = 0;
          for (const it of api.selected()) {
            if (!favCfg.isOn(it)) continue;
            favCfg.remove(it); n++;
          }
          onChange();
          return n;
        },
        /* 批量条上那句提示：选中的这些里有多少还没收 / 已经收着（三页同一句）。 */
        favTip() {
          const f = api.favState();
          if (!f.can) return '';
          const bits = [];
          if (f.off) bits.push(f.off + ' 条还没收藏');
          if (f.on) bits.push(f.on + ' 条已收藏');
          return bits.join(' · ');
        },
        /* 批量条那三处读数直接写进页面的 ref：Vue 的那几页（资产库 / 收藏页）接法一样，
         所以这一份收在这里，页面只把自己的 ref 递进来 —— 不各写一份 paintBar。 */
      paintRefs(refs) {
        if (!refs) return;
        this.paintBar({
          count: t => { refs.count.value = t; },
          all: t => { refs.all.value = t; },
          canDown: ok => { refs.canDown.value = !ok; },
          allDisabled: none => { refs.allDisabled.value = none; },
          favAdd: ok => { if (refs.favAddDisabled) refs.favAddDisabled.value = !ok; },
          favRemove: ok => { if (refs.favRemoveDisabled) refs.favRemoveDisabled.value = !ok; },
        });
      },
      /* ---------- 批量条那三处读数（两页同一句）：已选几项 / 全选那颗的文案 / 下载键能不能点。 */
        countText(n) {
          return n === sel.size ? ('已选 ' + sel.size + ' 项')
            : ('已选 ' + sel.size + ' 项（当前筛选下可见 ' + n + ' 项）');
        },
        allText(list) {
          const l = list || visible();
          return api.allOn(l) ? '取消全选' : ('全选当前列表' + (l.length ? '（' + l.length + ' 项）' : ''));
        },
        /* 批量条：两页的批量条长得不一样（资产库是 Vue 绑的，工作台是 DOM 节点），
           写的却是同一件事 —— 页面给一组 setter，判据与文案只有这一份。 */
        paintBar(bar) {
          if (!bar) return;
          if (bar.show) bar.show(api.on);
          if (!api.on) return;
          const items = api.selected();
          bar.count(api.countText(items.length));
          bar.all(api.allText());
          if (bar.canDown) bar.canDown(items.some(o.canDownload));
          if (bar.allDisabled) bar.allDisabled(!visible().length);
          /* 收藏那两颗：能不能点由「选中的这些里还有没有能收 / 能拿的」决定。 */
          if (favCfg) {
            const f = api.favState();
            if (bar.favAdd) bar.favAdd(f.off > 0);
            if (bar.favRemove) bar.favRemove(f.on > 0);
          }
        },
      };
      return api;
    },

    /* ---------- 就地展开（资产库与收藏页共用这一份） ----------
       展开的**行为**（一次只开一条、按钮的字跟着变、Esc 收起、连线落在哪儿）
       与展开的**长相**（`.exp` / `.is-open`，在 ui.css 的公共层）是同一件事的两半 ——
       两页各写一半，早晚会长歪。 */
    expand: {
      /* 打开 / 收起一张卡。
         o: { force: true|false }   不给就切换
         返回：现在是不是开着 */
      open(card, o) {
        if (!card) return false;
        const opt = o || {};
        const want = opt.force === undefined ? !card.classList.contains('is-open') : !!opt.force;
        /* 一次只开一条：同时开几条会把页面拉扯得不像话。
           范围 = 最近的列表容器（页面给 data-kit-scope），没有就整份文档。 */
        const scope = opt.scope || card.closest('[data-kit-scope]') || document;
        scope.querySelectorAll('.is-open').forEach(c => { if (c !== card) this.close(c); });
        card.classList.toggle('is-open', want);
        this.sync(card);
        return want;
      },
      /* 按钮上的字跟着状态走：「展开详情」↔「收起详情」。
         文字装在 .tx 里、chevron 装在 .ic 里，改字与 aria-expanded 都在这一处；
         chevron 的朝向由 aria-expanded 的样式规则翻转。 */
      sync(card) {
        const btn = card && card.querySelector('[data-kit-toggle]');
        if (!btn) return;
        const on = card.classList.contains('is-open') || card.classList.contains('open')
          || card.classList.contains('is-band');
        window.btnText(btn, on ? '收起详情' : '展开详情');
        btn.setAttribute('aria-expanded', String(on));
      },
      close(card) {
        if (!card) return;
        card.classList.remove('is-open');
        this.sync(card);
      },
      closeAll(scope) {
        (scope || document).querySelectorAll('.is-open').forEach(c => this.close(c));
      },
      /* 连线落在哪儿是**量出来的**，不是猜的：量那个格子与带子的矩形，
         把横坐标写进带子上的 CSS 变量（--kit-anchor）。
         换成第 2 列、第 3 列，线也跟着挪。 */
      anchor(band, tile) {
        if (!band || !tile) return;
        const b = band.getBoundingClientRect();
        const t = tile.getBoundingClientRect();
        band.style.setProperty('--kit-anchor', Math.round(t.left - b.left + t.width / 2) + 'px');
      },
    },

    /* ---------- 卡片动作区：三台同一套按钮、同一套顺序 ---------- */
    /* 失败原因那一行**永远画**（没有就空着）：卡片列是一格一格的网格，
       有那一行与没有那一行差两行字的高度，同一屏就会出现高一片矮一片的卡片。
       样式那边把这一格钉成固定两行（ui.css 的 .terr），所以空着与写满占的位置一样。 */
    /* ---------- 任务卡的「状态牌」占位（资产库与工作台共用这一份） ----------
       没有画面的那一格用同一套牌子说话：排队 / 进行中（带进度条）/ 失败（带短因）/
       结果未知（可能已扣费）。以前资产库有这套牌子、工作台自己画一行转圈小字 ——
       同一类任务在两页的底色、结构与信息量都不一样。 */
    plateHTML(o) {
      const it = o || {};
      if (it.kind !== 'task') return '';
      const st = String(it.status || '').toLowerCase();
      const txt = this.stText(it.status);
      const CALMED = ['cancelled', 'canceled', 'expired', 'invalid', 'aborted', 'rejected'];
      if (CALMED.includes(st)) {
        return '<div class="timg"><span class="plate plate--plain"><span class="plate-st">' + esc(txt) + '</span></span></div>';
      }
      if (this.isUncertain(it.status)) {
        return '<div class="timg"><span class="plate plate--unc"><span class="plate-st">' + esc(txt) + '</span>'
          + '<span class="plate-t">可能已扣费</span></span></div>';
      }
      if (this.stBad(it.status)) {
        /* 短因取平台原话的头一截（429 / 内容审核…），完整原话在下面那一行与展开的详情里。 */
        const short = String(it.failMsg || '').replace(/\s+/g, ' ').trim().slice(0, 22);
        return '<div class="timg"><span class="plate plate--fail"><span class="plate-st">' + esc(txt) + '</span>'
          + (short ? '<span class="plate-t">' + esc(short) + '</span>' : '') + '</span></div>';
      }
      if (st === 'queued') {
        return '<div class="timg"><span class="plate plate--plain"><span class="plate-st">' + esc(txt) + '</span></span></div>';
      }
      if (this.stLive(it.status)) {
        return '<div class="timg"><span class="plate plate--live"><span class="plate-st">' + esc(txt) + '</span>'
          + '<span class="plate-bar"><i style="width:' + (Number(it.progress) || 0) + '%"></i></span></span></div>';
      }
      return '';
    },
    /* 卡片内就地播放的那一格（工作台右栏与资产库共用一份）：inline 视频 + 左下角播放钮；
       点画面本体进灯箱（接线归页面）。外观在 ui.css 的 .timg.playable 一族；
       接线是 bindCardPlay。 */
    playableMediaHTML(src, opts = {}) {
      return '<div class="timg playable">' + window.Wb.thumbs.mediaHTML(src, {
        inline: true, videoAttrs: 'playsinline preload=metadata',
        mediaAttrs: 'title="点画面全屏观看"' + (opts.mediaAttrs ? ' ' + opts.mediaAttrs : ''),
      }) + '<button class="tplay" type="button" title="播放 / 暂停">' + icon('play', 22) + '</button></div>';
    },
    /* playableMediaHTML 那一格的接线：左下角那颗在 播放 / 暂停 之间换图标，播放中整颗淡出、
       鼠标移回画面才回来（.playing 归 CSS）。wrap 是 .timg 那一格；音频卡同吃这一份。 */
    bindCardPlay(wrap) {
      const btn = wrap && wrap.querySelector('.tplay');
      const media = wrap && wrap.querySelector('video, audio');
      if (!btn || !media) return;
      const setState = playing => { wrap.classList.toggle('playing', !!playing); btn.innerHTML = icon(playing ? 'pause' : 'play', 22); };
      btn.onclick = e => {
        e.stopPropagation();
        if (media.paused) { const pr = media.play(); if (pr && pr.catch) pr.catch(() => {}); }
        else media.pause();
      };
      ['play', 'pause', 'ended'].forEach(ev => media.addEventListener(ev, () => setState(ev === 'play')));
      setState(false);
    },
    /* ---------- 音频卡缩略图（资产库 / 工作台共用一副） ----------
       音频没有画面，缩略图槽里铺一块 `plate--audio` 牌：格式名（WAV / MP3）+ 时长徽标。
       两页各写一份迟早漂开（工作台那一份是话筒图标深底块，用户点名要跟资产库一致），
       所以画法只有这一份；时长读法也只有 audioDur 一份（见下）。 */
    audioPlateHTML(o) {
      const oo = o || {};
      const dur = Number(oo.duration);
      return '<div class="timg"><span class="plate plate--audio"><span class="plate-st">'
        + esc(String(oo.ext || '').toUpperCase() || '音频') + '</span>'
        + (dur > 0 ? '<span class="plate-t">' + esc((Math.round(dur * 10) / 10) + 's') + '</span>' : '')
        + '</span></div>';
    },
    /* 音频的真实时长：条目字段里常常没有（本机索引 / 平台列表都不记音频时长），
       从媒体元数据现探一次 —— Audio preload=metadata 只拉文件头，本机 /asset/ 几乎瞬时。
       缓存键与缩略图同一份身份（Api.mediaKey，剥签名），探过一次全站都有；
       探到就自动填进 wrap 里那块 `plate--audio`（没有徽标节点就补一个），
       页面不用自己管「探完重画」。探不出（断链 / 超时 10 秒）缓存 0，不再重探。 */
    audioDur: {
      _map: new Map(),
      _jobs: new Map(),
      secondsOf(src) {
        const key = (window.Api && Api.mediaKey) ? Api.mediaKey(src) : String(src || '');
        return this._map.get(key) || 0;
      },
      probe(src, wrap, onGot) {
        const key = (window.Api && Api.mediaKey) ? Api.mediaKey(src) : String(src || '');
        const fillBadge = v => {
          if (!v) return;
          const plate = wrap && wrap.querySelector && wrap.querySelector('.plate--audio');
          if (!plate) return;
          let t = plate.querySelector('.plate-t');
          if (!t) { t = document.createElement('span'); t.className = 'plate-t'; plate.appendChild(t); }
          t.textContent = (Math.round(v * 10) / 10) + 's';
          if (onGot) onGot(v);
        };
        if (this._map.has(key)) { fillBadge(this._map.get(key)); return; }
        if (this._jobs.has(key)) { this._jobs.get(key).then(fillBadge).catch(() => {}); return; }
        const p = new Promise(resolve => {
          const a = document.createElement('audio');
          a.preload = 'metadata';
          let done = false;
          const done1 = v => {
            if (done) return;
            done = true;
            this._map.set(key, v || 0);
            resolve(v || 0);
            try { a.removeAttribute('src'); a.load(); } catch (e) {}
          };
          a.onloadedmetadata = () => done1(Number.isFinite(a.duration) ? Number(a.duration) : 0);
          a.onerror = () => done1(0);
          setTimeout(() => done1(0), 10000);
          a.src = (window.Api && Api.mediaSrc) ? Api.mediaSrc(src) : String(src || '');
        });
        this._jobs.set(key, p.finally(() => this._jobs.delete(key)));
        p.then(fillBadge).catch(() => {});
      },
    },
    /* 双稿提示词的显示口径（唯一一份）：默认显示中文那份，可切另一语言。
       rec 带 prompt 与可选的 promptLang / promptAlt / promptAltLang —— 两边语言各出得来一份
       且不相同时才算双稿（给切换钮）；只有一份（旧任务 / 没润过 / 模型没按两段式来）就原样显示。
       为什么默认中文：对照稿是给人读的那一份，任务卡与详情先让人对着读，要看提交原文再切。 */
    promptViews(rec) {
      const p = String((rec && rec.prompt) || '');
      const alt = String((rec && rec.promptAlt) || '');
      const lang = String((rec && rec.promptLang) || '');
      const altLang = String((rec && rec.promptAltLang) || '');
      const zh = (lang === 'zh' ? p : '') || (altLang === 'zh' ? alt : '');
      const en = (lang === 'en' ? p : '') || (altLang === 'en' ? alt : '');
      const both = !!(zh && en && zh !== en);
      return { zh, en, both, text: both ? zh : (zh || p || alt || ''), other: both ? en : '', otherLabel: '看英文稿' };
    },
    taskHTML(o) {
      const err = String(o.error || '');
      const pv = this.promptViews(o);
      const langBtn = pv.both
        ? '<button type="button" class="ui-linkbtn tlang" data-langsw="1" data-cur="zh" title="在这条提示词的中英文稿之间切换">' + esc(pv.otherLabel) + '</button>'
        : '';
      return o.mediaHTML + '<div class="tmain">'
        + '<div class="card-top"><div class="card-badge">'
        + (o.type ? '<span class="task-kind">' + esc(o.type) + '</span>' : '')
        + '<span class="task-status ' + esc(o.tone || '') + '">' + esc(o.status) + '</span>'
        + (o.badgeHTML || '') + '</div><span class="date">' + esc(o.date) + '</span></div>'
        + '<div class="tprompt" title="' + esc(pv.text) + '"><span class="tp-tx">' + esc(pv.text || '(无提示词)') + '</span>' + langBtn + '</div>'
        + '<div class="terr"' + (err ? ' title="' + esc(err) + '"' : '') + '>' + esc(err) + '</div>'
        + '<div class="meta2" title="' + esc(o.meta) + '">' + esc(o.meta) + '</div>'
        + '<div class="acts">' + o.actionsHTML + '</div>' + o.detailHTML + '</div>';
    },
    /* o = { preview, previewLabel, download, cancel, retry, remove, removeFile, hasMedia }
       标准那一族（详情 / 预览 / 下载 / 取消 / 重试 / 删除）的显隐判据只在这里；
       页面私有动作走 `o.items`（`o.attr` 选事件委托属性）或 `extraHTML` + `extraBind`。
       文字在 .tx、图标在 .ic：换字只走 btnText，换图标只走 iconSet。 */
    actsHTML(t, o = {}) {
      const button = it => '<button type="button" class="ghost card-act'
        + (it.danger ? ' danger' : '') + (it.mini ? ' mini' : '') + (it.primary ? ' card-act-primary' : '')
        + (it.cls ? ' ' + esc(it.cls) : '') + '"'
        + (it.act !== undefined ? ' ' + (o.attr || 'data-a') + '="' + esc(it.act) + '"' : '')
        + Object.entries(it.data || {}).map(([k, v]) => ' data-' + k + '="' + esc(v) + '"').join('')
        /* 窄列里的定高按钮会把长文字截断（ui.css 的 .tx），所以没写 title 的那一颗把整句文字放进 title ——
           截掉的半句只在 hover 时才看得见，没有第二处出处。 */
        + ((it.title || it.label) ? ' title="' + esc(it.title || it.label) + '"' : '')
        + (it.expanded === undefined ? '' : ' aria-expanded="' + !!it.expanded + '"')
        + (it.pressed === undefined ? '' : ' aria-pressed="' + !!it.pressed + '"')
        + (it.busy ? ' data-busy="1" aria-busy="true"' : '')
        + (it.disabled || it.busy ? ' disabled' : '') + '>'
        + (it.icon ? '<span class="ic">' + icon(it.icon, 15) + '</span>' : '')
        + '<span class="tx">' + esc(it.label) + '</span></button>';
      if (o.items) return o.items.map(button).join('') + (o.extraHTML || '');
      const run = this.isRunning(t), failed = this.isFailed(t), unc = this.isUncertain(t);
      const B = [button({ cls: 'dt', icon: 'chevronDown', label: '展开详情', expanded: false, data: { 'kit-toggle': '' } })];
      if (o.afterDetailHTML) B.push(o.afterDetailHTML);
      if (o.preview) B.push(button({ cls: 'pv', icon: 'expand', label: o.previewLabel || '预览' }));
      if ((o.preview || o.hasMedia) && o.download !== false) {
        B.push(button({ cls: 'dl2', icon: 'download', label: '下载', primary: true }));
      }
      if (run && (o.cancel || o.cancelWhy)) {
        B.push(button({ cls: 'cx', icon: 'stop', label: '取消', danger: true, disabled: !o.cancel, title: o.cancelWhy }));
      }
      if ((failed || unc) && o.retry) {
        B.push(button({ cls: 'rt' + (unc ? ' warn' : ''), icon: 'refresh',
          label: o.retryLabel || (unc ? '重发（可能再扣一次费）' : '重试') }));
      }
      if (o.saveLocal) B.push(button({ cls: 'sv', icon: 'download', label: '再存一次本机' }));
      if (o.remove) B.push(button({ cls: 'del', icon: 'trash', label: '删除记录', danger: true }));
      if (o.removeFile) B.push(button({ cls: 'delfile', icon: 'trash', label: '删除文件', danger: true, title: '删除本机文件' }));
      return B.join('') + (o.extraHTML || '');
    },
    /* 给动作区接线。回调都由页面提供，但「取消 / 删除」的确认、报错、按钮忙碌态在这里统一处理 */
    bindActs(el, t, o = {}) {
      const q = s => el.querySelector(s);
      const on = (sel, fn) => { const b = q(sel); if (b) b.onclick = e => { e.stopPropagation(); e.preventDefault(); fn(b); }; };

      /* 双稿切换钮（卡片提示词行）：点一下在中文 / 英文两份之间换。
         停止冒泡 —— .tprompt 整行点开详情是页面自己的监听，换语言不能把详情也拽开。 */
      el.querySelectorAll('.tprompt [data-langsw]').forEach(b => {
        b.onclick = e => {
          e.stopPropagation(); e.preventDefault();
          const v = this.promptViews(t);
          if (!v.both) return;
          const line = b.closest('.tprompt');
          const tx = line && line.querySelector('.tp-tx');
          if (!tx) return;
          const next = b.dataset.cur === 'en' ? 'zh' : 'en';
          tx.textContent = next === 'zh' ? v.zh : v.en;
          line.title = tx.textContent;
          b.dataset.cur = next;
          b.textContent = next === 'zh' ? '看中文稿' : '看英文稿';
        };
      });

      on('.dt', () => o.onDetail && o.onDetail());
      on('.pv', () => o.onPreview && o.onPreview());
      const busy = async (btn, busyText, fn) => {
        const old = btn.innerHTML;
        btn.disabled = true;
        btn.dataset.busy = '1'; btn.setAttribute('aria-busy', 'true');
        window.btnText(btn, busyText);
        try { await fn(); }
        catch (e) { window.Toast.err(errText(e)); }
        finally {
          btn.disabled = false; btn.innerHTML = old;
          delete btn.dataset.busy; btn.removeAttribute('aria-busy');
        }
      };
      on('.dl2', btn => busy(btn, '下载中…', () => this.save(o.dlUrl || t.dl || t.media, o.fileName || 'download')));

      on('.cx', async btn => {
        const ok = await window.Confirm.ask({
          title: '取消这个任务？', danger: true, okLabel: '取消任务', cancelLabel: '继续等',
          body: '取消后可能仍会计费。',
        });
        if (!ok) return;
        await busy(btn, '取消中…', async () => {
          // 取消失败必须让用户知道（以前是静默吞掉、界面还谎报「已取消」）
          if (o.onCancel) await o.onCancel(t);
        });
      });

      on('.rt', btn => {
        /* 结果未知那一档先确认：用户要的往往是「核对」，不是「再买一次」。 */
        if (this.isUncertain(t)) {
          window.Confirm.ask({
            title: '这条的结果还没核对清楚', danger: true, okLabel: '仍然重发', cancelLabel: '先去核对',
            body: '上一次提交可能已扣费，先刷新核对再重发。',
          }).then(ok => { if (ok) retry(btn); });
          return;
        }
        retry(btn);
      });
      /* 重发/重试共用的那一段。失败分两种，界面必须说不同的话：
         「提交结果未知」（那次提交可能已受理 = 已扣费）不能报成「重试失败」，
         也不许把按钮恢复成「重试」再让用户点一次 —— 判据全站只有 Api.maybeSubmitted 一份。 */
      async function retry(btn) {
        if (btn.disabled) return;                       // 同步上锁：等 await 再锁就晚了，连点会发出去两次
        const old = btn.innerHTML;
        btn.disabled = true;
        btn.dataset.busy = '1'; btn.setAttribute('aria-busy', 'true');
        window.btnText(btn, '重试中…');
        let uncertain = false;
        try { if (o.onRetry) await o.onRetry(t); }
        catch (e) {
          uncertain = !!Api.maybeSubmitted(e);
          window.btnText(btn, uncertain ? '结果未知 · 先去核对' : '重试失败');
          if (uncertain) window.Toast.warn('这次重发可能已建新任务并扣费，先刷新核对。');
          else window.Toast.err(e);
        } finally {
          delete btn.dataset.busy; btn.removeAttribute('aria-busy');
        }
        setTimeout(() => {
          if (!btn.isConnected || uncertain) return;
          btn.disabled = false; btn.innerHTML = old;
        }, 2500);
      }

      on('.sv', btn => busy(btn, '存本机中…', async () => { if (o.onSaveLocal) await o.onSaveLocal(t); }));

      on('.del', async () => {
        const ok = await window.Confirm.ask({
          title: '删除这条记录？', danger: true, okLabel: '删除', 
          body: '只删本地记录，平台上的任务与文件不受影响。',
        });
        if (ok && o.onRemove) o.onRemove(t);
      });
      on('.delfile', async () => {
        const ok = await window.Confirm.ask({
          title: '删除本机文件？', danger: true, okLabel: '删除文件',
          body: '删除后不可恢复。',
        });
        if (ok && o.onRemoveFile) await o.onRemoveFile(t);
      });
      /* 页面私有那几颗（与 extraHTML 成对）：接线也归页面，公共件只负责在这一排装完之后交出去。 */
      if (o.extraBind) o.extraBind(el, t);
      return el;
    },

    /* ---------- 总线对外那几个口（定义见文件前面的 BUS） ---------- */
    busEmit(kind, detail) {
      const msg = { kind: kind, detail: detail || null };
      /* 本页自己那份先走：BroadcastChannel 不会把消息投给发消息的那一个 channel 对象，
         而「本页刚存好一份产物」恰恰是本页最该重拉列表的那一刻
         （勾了「不显示云端任务」时，右栏那条卡片只有在本机出现这份字节之后才会变成成品）。
         跨页 / 跨标签那一份交给 channel。 */
      for (const f of BUS.subs) { try { f(msg.kind, msg.detail); } catch (e) { console.warn('[Wb] 总线订阅者出错：', e); } }
      try { if (BUS.ch) BUS.ch.postMessage(msg); }
      catch (e) { console.warn('[Wb] 总线发送失败：', e); }
    },
    /* 订阅：返回退订函数。没有 BroadcastChannel 时也照样收得到本页自己那一份
       （上面 busEmit 里本地先走的那一圈），只是收不到别的标签页的。 */
    busOn(fn) {
      if (typeof fn !== 'function') return () => {};
      BUS.subs.add(fn);
      return () => BUS.subs.delete(fn);
    },
    /* 把「收到一条变化」包成「一段时间内最多反应一次」：一次批量镜像能连发几十条 'local'
       （还有 'task' / 'create'），逐条重拉列表就是把平台的列表接口打爆
       （它动辄 6~14 秒，而这一页正在等人家的结果）。
       先立即跑一次、这段时间内的后续都攒到末尾再跑一次 —— 只攒不跑会漏掉最后那一条，
       只跑不攒就是上面那个打爆；两头都要。 */
    busRefresh(fn, ms) {
      if (typeof fn !== 'function') return () => {};
      const every = Math.max(1000, Number(ms) || 8000);
      let last = 0, timer = null;
      const go = () => {
        timer = null; last = Date.now();
        try { fn(); } catch (e) { console.warn('[Wb] 收到别处的变化之后刷新失败：', e); }
      };
      return () => {
        if (timer) return;                       // 已经排了末尾那一次
        const wait = every - (Date.now() - last);
        if (wait <= 0) go(); else timer = setTimeout(go, wait);
      };
    },

    /* ---------- 卡面那颗星（★ 收藏 / ★ 已收藏）：资产库与工作台共用 ----------
       收藏的身份与落盘在 domain/fav.js（Fav.assetKey / isEntry / toggleEntry）。
       **ui 层不读 domain 的收藏表**（分层方向），所以：
         · favBtnHTML(on)  只按「在不在收藏里」画按钮，on 由页面给；
         · bindFavBtn(el, act)  收 / 拿是 act.toggle()，当前状态是 act.isOn()，都由页面接进来。
       按钮结构、切完的字与亮灭、提示只有这一份 —— 两个页面各写一份的话，
       迟早会漂成两套（资产库那份曾经就是这么长出来的）。
       两个页面的条目字段本来就不一样（资产库 src / type / duration，工作台 raw / mtype / durationSec），
       归一化只在 favEntryOf 里做一次：src 优先取原始地址（raw），media 是已经拼好的播放地址，
       拿它去存收藏会带上会话参数。没有产物号的任务收不进收藏（还没字节），
       页面按「有没有 assetId」决定画不画这颗星。 */
    favEntryOf(e) {
      return {
        provider: e.provider || '', providerName: e.providerName || '',
        assetId: e.assetId || e.id || '', genId: e.genId || e.taskId || '', taskId: e.taskId || '',
        type: e.type || e.mtype || '', prompt: e.prompt || '',
        promptAlt: e.promptAlt || '', promptLang: e.promptLang || '', promptAltLang: e.promptAltLang || '',
        src: e.src || e.raw || e.media || '', dl: e.dl || '', rawSrc: e.rawSrc || '',
        format: e.format || '',
        duration: e.duration != null ? e.duration : (e.durationSec != null ? e.durationSec : null),
      };
    },
    favBtnHTML(on) {
      const starred = !!on;
      return this.actsHTML(null, { items: [{ act: 'favorite', cls: 'favbtn',
        icon: starred ? 'starFill' : 'star', label: starred ? '已收藏' : '收藏', pressed: starred }] });
    },
    bindFavBtn(el, act) {
      const fb = el && el.querySelector('.favbtn');
      if (!fb || !act) return;
      fb.onclick = ev => {
        ev.stopPropagation();
        const before = !!act.isOn();
        const on = !!act.toggle();
        fb.setAttribute('aria-pressed', String(on));
        window.iconSet(fb, on ? 'starFill' : 'star', 15);
        window.btnText(fb, on ? '已收藏' : '收藏');
        if (on !== before) window.Toast.ok(on ? '已收藏' : '已取消收藏');   // 星标自己会亮，归安静档
      };
    },

    /* ---------- 轮询器 ---------- */
    /* 统一了三个台各自的轮询行为：
         · 没有进行中的任务 → 完全不发请求（不再每 3 秒空转）
         · 连续失败 3 次 → 提示一次并退避到最长 30 秒（网络/代理断了会明确告诉你）
         · 切到别的标签页 → 暂停；切回来立刻补一次
         · 只有状态真的变了才回调 onChange（避免整列表反复重绘） */
    poller(o) {
      /* 设置页的「任务刷新间隔」优先于页面写死的 interval：
         以前是 interval || 设置值，而三个工作台与资产库都传了固定值，那项设置形同虚设。
         区间与默认值不在这里写（那是 net.js 的 Net.NUMS 一张表）；
         storedNum 返回 null = 本机没存过，才退回页面自己传的那一个。
         **每次排下一次都现读**，所以设置页改完不必刷新页面 —— 至多再等一轮就换节奏。 */
      const baseMs = () => {
        const sec = window.Net && Net.storedNum ? Net.storedNum('poll') : null;
        return sec == null ? (o.interval || 4000) : sec * 1000;
      };
      const label = o.label || '任务';
      let timer = null, fails = 0, warned = false, stopped = false, ticking = false, tickGen = 0;
      const inFlight = new WeakSet();        // 已在问的任务：看门狗放行后下一轮不重复问同一条
      const taskFails = new WeakMap();       // 单任务连续失败计数（只提示一次）
      /* 连续失败时退避到最长 30 秒，但**不能短于用户设的那一档**。
         以前写的是 `Math.min(乘完的毫秒, 30000)`：30 秒这道封顶本来是给「连续失败」那一支的，
         顺手压在产品上就把「把刷新间隔设成 60 秒」的人永远按 30 秒轮 ——
         正是「设置页填得进去那个数、运行层按另一个上限走、界面上一个字都不说」。 */
      const BACKOFF_CAP = 30000;
      const delay = () => {
        const b = baseMs();
        return Math.max(b, Math.min(b * Math.pow(2, Math.max(0, fails - 2)), BACKOFF_CAP));
      };

      const runningList = () => (o.tasks() || []).filter(t => o.isRunning(t) && (o.filter ? o.filter(t) : true));
      const page = String(o.page || '');
      const visible = () => {
        if (window.__spaActivity ? !window.__spaActivity.visible() : document.hidden) return false;
        /* 常驻页面池里所有页面都还挂在一个文档里：只判 document.hidden 会把
           「切到别的页」当成仍然可见，隐藏页的轮询就不会停。 */
        if (page) {
          try { const r = window.__spaRoute && window.__spaRoute(); if (r && r.file !== page) return false; } catch (e) {}
        }
        return true;
      };

      async function tick() {
        if (stopped || ticking) return;
        /* 不可见就不排表：回页靠 spa:page、回标签页靠 visibilitychange 立刻补一轮，
           不再每 5 秒醒来空判一次。 */
        if (!visible()) return;
        const rs = runningList().filter(t => !inFlight.has(t));
        if (!rs.length) { fails = 0; return schedule(); }
        ticking = true;
        const gen = ++tickGen;
        /* 看门狗：某一轮 pollOne 永远不回（半开连接）时 ticking 会卡死、轮询从此停摆。
           超时先放行下一轮（在途任务由 inFlight 挡住不重复问），迟到那一轮的结果作废。 */
        const watchdog = setTimeout(() => {
          if (gen !== tickGen || stopped) return;
          tickGen++; ticking = false;
          schedule();
        }, 90000);
        let dirty = false;
        /* 并发上限：任务一多就几十条请求同一秒打出去。工作池逐个补位。 */
        const results = new Array(rs.length);
        let cursor = 0;
        const pollWorker = async () => {
          while (cursor < rs.length) {
            const i = cursor++, t = rs[i];
            inFlight.add(t);
            try {
              const before = o.sig ? o.sig(t) : t.status;
              await o.pollOne(t);
              const after = o.sig ? o.sig(t) : t.status;
              if (before !== after) dirty = true;
              results[i] = { status: 'fulfilled' };
            } catch (e) { results[i] = { status: 'rejected', reason: e }; }
            finally { inFlight.delete(t); }
          }
        };
        await Promise.all(Array.from({ length: Math.min(6, rs.length) }, pollWorker));
        clearTimeout(watchdog);
        if (gen !== tickGen) return;          // 已被看门狗作废：不拿旧结果报失败/重画
        ticking = false;
        const bad = results.filter(r => r.status === 'rejected');
        if (bad.length && bad.length === results.length) {
          fails++;
          if (fails >= 3 && !warned) {
            warned = true;
            window.Toast.warn(`${label}状态刷新连续失败：${bad[0].reason && bad[0].reason.message ? bad[0].reason.message : '网络异常'}`);
          }
        } else { fails = 0; warned = false; }
        /* 单任务持续失败也要说一声：以前只统计「全军覆没」，
           某一条任务的详情端点坏了（例如 404 / 上游改了形状）时，它会永远转圈、界面却一声不吭。 */
        results.forEach((r, i) => {
          const t = rs[i];
          if (!t) return;
          if (r.status === 'rejected') {
            const n = (taskFails.get(t) || 0) + 1;
            taskFails.set(t, n);
            if (n === 3) {
              const msg = (r.reason && r.reason.message) ? r.reason.message : '上游没有返回状态';
              window.Toast.warn(`${label}：有一条任务连续 ${n} 次刷新失败：${msg}`);
            }
          } else taskFails.delete(t);
        });
        if (dirty && o.onChange) { try { o.onChange(); } catch (e) { console.warn('[Wb] onChange 出错：', e); } }
        /* 状态真的翻了才说一声（'task' 只在 dirty 那一次发）：别的页面据此重拉自己的列表。 */
        if (dirty) window.Wb.busEmit('task', { label: label });
        schedule();
      }
      function schedule(wait) {
        if (stopped) return;
        clearTimeout(timer);
        timer = setTimeout(tick, Math.max(0, Number(wait) || delay()));
      }
      function onVisible() { if (visible()) { fails = 0; tick(); } }
      function onPage(e) {
        const d = e && e.detail;
        if (d && d.visible === false) return;
        if (page && d && d.file && d.file !== page) return;
        if (visible()) { fails = 0; tick(); }
      }
      function onUnload() { stopped = true; clearTimeout(timer); }
      document.addEventListener('visibilitychange', onVisible);
      window.addEventListener('spa:page', onPage);
      window.addEventListener('beforeunload', onUnload);

      schedule();
      return {
        tick,
        stop() {
          stopped = true; tickGen++; clearTimeout(timer);
          document.removeEventListener('visibilitychange', onVisible);
          window.removeEventListener('spa:page', onPage);
          window.removeEventListener('beforeunload', onUnload);
        },
        kick() { clearTimeout(timer); tick(); },
      };
    },

    /* ---------- 搜索框旁的说明：视频 / 语音台只能过滤「已加载」的条目 ---------- */
    searchNote(n) {
      return n + ' 条已加载（搜索只筛已加载的）';
    },

    /* ---------- 列表「部分来源没取回来」的悬浮提示卡 ----------
       平台列表接口一慢/一挂，右栏最容易的表现是「静默变空」或「只剩一半卡片」，
       用户不知道是没数据还是没取到。errs 是 { 来源: 错误文字 }，没有失败时收卡。
       这张卡**悬浮**（固定挂在页头下方，不占列表的布局位——以前插在列表头顶，
       一条提示把整列卡片往下顶一大截）且**可关闭**（× 收掉；同一批错误关掉后不再打扰，
       错误变化——新挂了一家 / 换了原因——才再浮出来；错误清零自动消失）。
       卡片自己管理自己：调用方照旧每轮渲染把当前 errs 递进来（返回值恒为空串，
       不再借调用方的容器占布局），`onRetry` 直接绑在重试钮上（悬浮卡不随列表重建，
       以前那套「页面事件委托按 id 接」的回路整个撤掉）。 */
    _loadNote: null,
    loadNote(errs, retryId, onRetry) {
      const ks = Object.keys(errs || {});
      const st = this._loadNote || (this._loadNote = { el: null, sig: '', gone: '', onRetry: null });
      if (!ks.length) {
        if (st.el) { st.el.remove(); st.el = null; }
        st.sig = ''; st.gone = '';
        return '';
      }
      const sig = ks.sort().map(k => k + '\u0001' + String(errs[k] || '')).join('\u0001');
      if (st.el && st.sig === sig) { st.onRetry = onRetry || null; return ''; }   // 同一批错误还挂着：不动
      if (st.gone === sig) { st.onRetry = onRetry || null; return ''; }           // 用户刚关掉这一批：不再打扰
      const detail = ks.slice(0, 3).map(k => esc(k) + '：' + esc(String(errs[k] || '读取失败'))).join('；')
        + (ks.length > 3 ? ' 等 ' + ks.length + ' 个平台' : '');
      if (!st.el) {
        const el = document.createElement('div');
        el.className = 'list-note';
        el.setAttribute('role', 'status');
        el.innerHTML = '<span class="txt"></span>'
          + '<button type="button" class="ghost mini" id="' + esc(retryId || 'listRetry') + '">重试</button>'
          + '<button type="button" class="bx" title="关闭">' + icon('close', 11) + '</button>';
        el.querySelector('.bx').onclick = () => {
          st.gone = st.sig;
          el.remove(); st.el = null; st.sig = '';
        };
        el.querySelector('.ghost').onclick = () => {
          if (st.onRetry) { try { st.onRetry(); } catch (e) { /* 重试回调自己报错，这里不拦 */ } }
        };
        document.body.appendChild(el);
        st.el = el;
      }
      st.el.querySelector('.txt').innerHTML = '<b>有 ' + ks.length + ' 个平台的任务这次没取回来</b>（'
        + detail + '）。下面只列已取到的。';
      const rb = st.el.querySelector('.ghost');
      if (rb && retryId && rb.id !== retryId) rb.id = retryId;
      st.onRetry = onRetry || null;
      st.sig = sig;
      return '';
    },

    /* ---------- 任务卡片列表（右栏）：按键复用 DOM、指纹变了才重绘 ----------
       这一层原来三个台各写一份（「列表里不再有的卡片怎么移除」都写得不一样，图片台还有
       一张卡片逃出轮询的 bug —— 见 addGalleryItem 的注释）。现在统一在这里，页面只提供适配器：
         box        容器元素或 id
         keyOf(item)  稳定键（同一个条目两次渲染必须得到同一个键）
         sigOf(item)  指纹：变了才重绘这一张（避免轮询/翻页把整列重建）
         htmlOf(item) 卡片 innerHTML
         bind(el,item)     新建后绑定交互（按钮、展开状态恢复…）
         paint(el,item)    重绘已有卡片（默认 htmlOf + bind；页面想复用媒体节点就自己实现）
         emptyHTML()       空态 HTML
         notesHTML()       列表上方的提示条（如「无效记录」）：返回 '' 表示没有
         itemClass         卡片节点用的类（默认 `task`）：别的列表（收藏 / 素材库的 `card`）
                           靠这一项才用得了同一份对齐逻辑
       用法：const list = Wb.cards.create({...}); list.paint(items);

       重画会把焦点所在的输入框整片换掉：正在打字那一格丢了焦点、光标跳到开头。所以
       `paint()` 每次先 `anchorCardFocus(box)` 记住「在哪一格、第几个字符」，对齐完再放回去 ——
       焦点本来不在列表里时这两句都是空转，页面不用各写一份（素材库那种自己 v-for 的列表
       也直接调 `Wb.cards.anchorFocus`，全站只此一处实现）。 */
    cards: {
      anchorFocus: anchorCardFocus,
      create(o) {
        const els = new Map();
        const box = (typeof o.box === 'string') ? document.getElementById(o.box) : o.box;
        const CLS = o.itemClass || 'task';
        const sigOf = o.sigOf || (() => '');
        const paint = (el, it) => {
          if (o.paint) o.paint(el, it);                      // 页面自己画（可复用媒体节点）
          else { el.innerHTML = o.htmlOf(it); if (o.bind) o.bind(el, it); }
        };
        return {
          els, box,
          el: key => els.get(String(key)),
          count: () => els.size,
          /* 全量对齐：位置没变就不动 DOM（缩略图不重解码、不闪）。
             这一箱 DOM 动完，**视口要跟着走**（重画不许把视线甩回顶）：
             整片重画这一箱时按锚点把位置放回去 —— 公共件 Wb.viewport.keep
             （以前靠外壳那份全局猴补，已撤掉）。
             `outer` 罩的是**外面那一层在滚的**那一只：同一箱卡片在宽窗里由 `#result` 自己滚，
             在 ≤960px 那一档 CSS 把它放开成 `overflow:visible`、改由整块布局滚（资产库那页更是
             从头到尾由页根滚）。列表变短时被夹回上限的是当时真正在滚的那一只，调用点不该各判一次窗宽。 */
          paint(items) {
            const back = anchorCardFocus(box);
            const list = items || [];
            viewport.keep(box, () => {
              if (!list.length) {
                /* els 不清：整片重画把节点从 DOM 里摘走，但「这一张卡长什么样」还在这些节点上。
                   搜一个不命中的词再清空，是这一箱最贵的一趟 —— 1500 张卡从零重建实测约 1.2 秒，
                   留着节点直接插回去就掉到「同一批节点对一遍序」那一档（约 0.25 秒）。
                   内容变了照旧重画：下一次对齐按 key 找回节点，sig 对不上就走 paint。 */
                box.innerHTML = (o.emptyHTML ? o.emptyHTML() : emptyHTML('暂无内容')) + (o.notesHTML ? o.notesHTML() : '');
                return;
              }
              box.querySelectorAll('.empty').forEach(e => e.remove());
              if (o.notesHTML) {
                const html = o.notesHTML();
                const note = box.querySelector('.list-note');
                if (note) { if (html) note.outerHTML = html; else note.remove(); }
                else if (html) box.insertAdjacentHTML('afterbegin', html);
              }
              let ref = box.querySelector('.' + CLS);
              for (const it of list) {
                const key = String(o.keyOf(it));
                let el = els.get(key);
                if (!el) {
                  el = document.createElement('div');
                  el.className = CLS;
                  el.dataset.tkey = key;
                  els.set(key, el);
                  paint(el, it);                                  // 新建也走页面的 paint：样式与重绘完全一致
                  el._sig = sigOf(it);
                  el._item = it;
                  if (o.onNew) o.onNew(el, it);
                } else {
                  el._item = it;
                  if (el._sig !== sigOf(it)) { paint(el, it); el._sig = sigOf(it); }
                }
                if (el === ref) ref = ref.nextElementSibling;
                else box.insertBefore(el, ref);
              }
              while (ref) {
                const nx = ref.nextElementSibling;
                if (ref.classList && ref.classList.contains(CLS)) ref.remove();
                ref = nx;
              }
              /* 摘下来的那些仍挂在 els 上（见空列表那一段），所以这里要给它一个上限：
                 只多留「这一屏这么多」的一份，超出的按插入顺序（最旧的先）剪掉。
                 不然反复筛几轮，节点数只涨不落。 */
              const hold = list.length + 64;
              if (els.size > hold * 2) {
                for (const [k, n] of els) {
                  if (els.size <= hold) break;
                  if (!n.isConnected) els.delete(k);
                }
              }
            }, { outer: true });
            back();
          },
          clear() { els.clear(); box.innerHTML = ''; },
        };
      },
    },

    /* ---------- 右栏分页 / 动态加载（三个工作台共用一份口径） ----------
       两种模式：
         'page'  上一页 / 下一页 + 「第 N 页 / 共 M 页」
         'more'  滚到底自动续拉（翻页按钮隐藏，避免一出一隐把右边那排挤动），
                 但**页数照样显示** —— 按已加载条数折算成第几页
       页面提供：items()（已加载的全部条目）、hasMore()、render()（重画列表）、
                fill()（把当前页需要的条目补齐，通常是「继续拉服务端列表」）、
                total()（可选：后台数准的平台总条数，没数准返回 0/null）
       `localMore: true`（收藏 / 素材库）：'more' 模式里**条目全在本地**、滚到底只是多显示一页。
       这一档的 `morePages` 计数器归 pager 自己管，页面因此多了四个现成的读法：
         slice(list)  两种模式都返回「这一屏该显示的条目」（不用再自己判 PAGE_MODE）
         shown(n)     当前显示到第几条
         reveal(i)    让第 i 条落到可见范围里（跳页 / 多放一页），范围变了返回 true
         morePage()   滚到底再多放一页；reset() 回到第一屏
       搜索说明（「只筛已加载」）由本模块挂在 pgInfo 的 title 上，页面不用各写一份。 */
    pager: {
      /* 页面级滚动的续拉触发器（唯一一份）：观察一根哨兵，进了视口就回调 onMore。
         与 create().bindScroll 的区别只在于**滚动发生在哪一层** —— 那份是列表容器自己滚
         （工作台的结果区），这份是整页滚（角色 / 收藏 / 资产库都是这样，列表不自带滚动条）。
         老浏览器没有 IntersectionObserver 时退回 window scroll，用同一个提前量判断。

         为什么单独立这一份：这三页原来各写一遍，机制逐字相同（哨兵 + rootMargin 300 +
         window scroll 回退 + 300 余量），只有「触发之后做什么」不同。
         **「拉完之后还要不要再来一轮」现在归这里**（IntersectionObserver 只在相交状态
         **翻转**时回调，哨兵一直留在视口里就永远不再触发 —— 这正是「滚到底等了半天什么都没出来」
         里最难复现的那一半），而**「要不要开始拉」的守卫仍留在页面手里**：
         翻页模式 / 已经到底 / 这一批读失败，页面自己 return（同步返回就等于「别追轮」）。 */
      sentinel(sel, onMore) {
        const box = (typeof sel === 'string') ? document.getElementById(sel) : sel;
        if (!box || typeof onMore !== 'function') return null;
        if (box._sentinelBound) return box._sentinelBound;   /* 同一根哨兵只绑一次 */
        const lead = pullLeadPx(window.innerHeight);
        const pull = makePuller(
          () => box.getBoundingClientRect().top < window.innerHeight + lead, onMore);
        if ('IntersectionObserver' in window) {
          const io = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) pull(); },
            { rootMargin: lead + 'px' });
          io.observe(box);
          box._sentinelBound = io;
        } else {
          /* 回退那一档给**同一个形状**（带 disconnect 的对象）。以前这里存的是一个裸函数，
             调用方那句 `if (h && h.disconnect) h.disconnect()` 永远不成立 —— 没有
             IntersectionObserver 的内核里 scroll 监听一次都没摘过：页面切走还在拉下一页，
             而且每绑一次多叠一份（同一根哨兵只认 `_sentinelBound`，换 DOM 节点就再叠一份）。 */
          const off = () => pull();
          window.addEventListener('scroll', off, { passive: true });
          box._sentinelBound = { disconnect: () => window.removeEventListener('scroll', off) };
        }
        return box._sentinelBound;
      },
      /* 分页行（上一页 / 第几页 / 下一页）：结构只此一份。
         三处以前各写一遍同样的三颗节点，`id` 也各起一套。**id 必须带页面前缀**：
         外壳把七页都留在 KeepAlive 里，同一份文档里同时存在七套分页行，写死 `pgPrev`
         就是重复 id（`getElementById` 永远拿到第一页那颗，点谁的翻页都只动首页）。
         统一成「前缀 + PgPrev/PgInfo/PgNext」，前缀由页面按自己那一页给。 */
      rowHTML(prefix, o = {}) {
        const p = prefix || '';
        const hide = o.hidden ? ' style="display:none"' : '';
        return '<button type="button" class="ghost" id="' + p + 'PgPrev"' + hide + '>‹ 上一页</button>'
          + '<span class="pginfo" id="' + p + 'PgInfo"' + hide + '>' + esc(o.info || '') + '</span>'
          + '<button type="button" class="ghost" id="' + p + 'PgNext"' + hide + '>下一页 ›</button>';
      },
      /* 分页信息文案（唯一一份）：图片台自己的游标分页也用它，三个台的文字不会各写各的。
         平台的列表接口只有游标和 has_more，**根本没有任务总数**（SparkCine / VGENV 实测都一样），
         所以「共 M 页」有两种来历：
           ① 页面后台把游标翻到底数准了（Wb.tally / AssetLib.countAll）→ 传 total，显示精确的「共 M 页」；
           ② 还没数准（首屏刚打开、或数到一半超了轮数上限）→ 只能按**已经取回本地的条数**折算，
              后面还有内容就标加号（共 M+ 页），取完了才不带。
         收藏 / 资产库是本地全量，总数一开始就是准的。 */
      infoText({ mode, page, loaded, pageSize, hasMore, total }) {
        const size = Math.max(1, Number(pageSize) || 20);
        const n = Math.max(0, Number(loaded) || 0);
        const cur = mode === 'more' ? Math.max(0, Math.ceil(n / size) - 1) : Math.max(0, Number(page) || 0);
        const t = Number(total) > 0 ? Math.max(Number(total), n) : 0;   // 数准的总数不会比已经拿到的还少
        const pages = Math.max(1, Math.ceil((t || n) / size));
        return '第 ' + (cur + 1) + ' 页 / 共 ' + pages + (!t && hasMore ? '+' : '') + ' 页';
      },
      /* 条件一变就把页码收回第 1 页（实例可能还没建好）。 */
      reset(p) { if (p) p.reset(); },
      create(o) {
        const mode = o.mode === 'more' ? 'more' : 'page';
        const PAGE_SIZE = Math.max(1, Number(o.pageSize) || 20);
        /* 本地全量的「滚到底再多放一页」（收藏 / 素材库）：与工作台那种「还没取回来的要先 fill」
           不同，这一档条目全在手里，只差「显示到第几页」。这两页原来各自维护一个 `morePages`
           与 `shownCount()`，翻页模式下「把第 i 条跳出来」也各写一份 —— 现在都收在这里。 */
        const localMore = mode === 'more' && !!o.localMore;
        const el = id => document.getElementById(o[id + 'Id'] || id);
        const all = () => o.items() || [];
        let page = 0;
        let morePages = 1;
        /* 上一次经 pager 重画的页码：「真翻页才滚回列表顶」由它判 —— 续拉（more 档）
           页码不动，页面自己的筛选重画也不走这里，那两种都不该动视口。 */
        let paintedPage = 0;
        let reqSeq = 0;        // 翻页/续拉的代际号：慢的旧请求回来时用它作废
        const paint = () => {
          const changed = page !== paintedPage;
          paintedPage = page;
          if (o.render) o.render(changed);
        };
        const shown = n => {
          const t = Math.max(0, Number(n === undefined ? all().length : n) || 0);
          /* P3.1（修正）：渐进放出只对 localMore（本地全量续拉，如收藏/素材库）生效；
             没设 localMore 的服务端分页页面（资产库用 sentinel+fetchMore、工作台用
             bindScroll+fill）靠自己的 fill 逐页拉、拉到的就该全展示——误套上这层截断，
             会把它们钉在第一批，后面永久拉不出来（服务端 fill 不认 morePages 这个计数）。 */
          return localMore ? Math.min(t, morePages * PAGE_SIZE) : t;
        };
        const more = () => (localMore ? shown() < all().length : !!(o.hasMore && o.hasMore()));
        const api = {
          mode, PAGE_SIZE,
          get page() { return page; },
          setPage(n) { page = Math.max(0, (Number(n) || 0) | 0); },
          /* 最后一页的页码（条目都按本地这一份算）：跳页输入、刷新后落位都要按它收口，
             算式只留这一处 —— slice() 里面那份 clamp 读的是同一个数。 */
          get lastPage() { return Math.max(0, Math.ceil(all().length / PAGE_SIZE) - 1); },
          shown, hasMore: more,
          /* 筛选/换档之后回到第一页（两页原来各写一遍「morePages=1 + setPage(0)」）。
             paintedPage 一并归零：不然「第 2 页 → 改条件回第 1 页 → 再翻第 2 页」
             会与上一轮页码相等，翻页那一下就不滚回列表顶了。 */
          reset() { page = 0; morePages = 1; paintedPage = 0; },
          /* 让第 index 条落到可见范围里：返回 true 表示范围变了、页面要重画。
             翻页模式跳页；本地续拉模式放开到覆盖这一条的那一页。
             服务端续拉（工作台右栏）里这一条可能根本没取回来，返回 false 让页面自己决定怎么补。 */
          reveal(index) {
            const i = Math.floor(Number(index));
            if (!Number.isFinite(i) || i < 0) return false;
            const want = Math.floor(i / PAGE_SIZE);
            if (mode === 'more') {
              if (!localMore || want + 1 <= morePages) return false;
              morePages = want + 1;
              return true;
            }
            if (page === want) return false;
            page = want;
            return true;
          },
          /* 滚到底再多放一页（本地续拉）：已经全放开了返回 false，页面不用自己比条数 */
          morePage() {
            if (!localMore || shown() >= all().length) return false;
            morePages++;
            return true;
          },
          /* 当前页要显示的条目 */
          slice(list) {
            const l = list || all();
            if (mode === 'more') return localMore ? l.slice(0, shown(l.length)) : l;
            const total = Math.max(1, Math.ceil(l.length / PAGE_SIZE));
            if (page > total - 1) page = total - 1;
            return l.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
          },
          update() {
            const list = all();
            /* 这一份算式（能不能点、第几页、搜索时那行提示）只留一处。
               页面是 Vue 渲染的（资产库：按钮 `:disabled` 绑的是 ref）就传 `onState(st)`，
               由页面把状态写进自己的 ref；没传就直接写 DOM（三个工作台右栏、收藏、素材库）。 */
            const st = {
              mode, page,
              prevDisabled: page <= 0,
              /* 「下一页」在最后一页要禁用：以前只禁用上一页，末页点下一页会把页码 clamp 回原地，
                 按钮看着能点却什么都不发生（收藏页只有几条时尤其明显）。
                 服务端分页（有 fill/hasMore）时没取完就还允许点，点了由 fill 去补。 */
              nextDisabled: !more() && page >= Math.max(0, Math.ceil(list.length / PAGE_SIZE) - 1),
              info: window.Wb.pager.infoText({
                mode, page,
                /* 本地续拉这一档：「已经显示到第几条」才是用户看到的页数，不是整份列表的长度
                   （原来传的是全量，第 1 页就显示成「共 M 页」的最后那一页）。 */
                loaded: localMore ? shown(list.length) : list.length,
                pageSize: PAGE_SIZE,
                hasMore: more(),
                /* 后台数准的总条数（Wb.tally）：数好了才传，正在搜的时候不传 ——
                   搜索只筛**已经加载到本地**的条目，平台总数跟筛选结果没关系，用它折页数会骗人。 */
                total: (o.searchQ && o.searchQ()) ? 0 : (o.total ? Number(o.total()) || 0 : 0),
              }),
              title: (o.searchQ && o.searchQ()) ? window.Wb.searchNote(list.length) : '',
            };
            if (o.onState) { o.onState(st); return; }
            const info = el('pgInfo');
            if (!info) return;
            const prev = el('pgPrev'), next = el('pgNext');
            if (mode === 'more') {
              /* 动态加载模式没有翻页按钮（避免按钮一出一隐把右边那排挤动），
                 但**当前页数照样显示** —— 按已加载条数折算成第几页 */
              if (prev) prev.style.display = 'none';
              if (next) next.style.display = 'none';
            } else {
              if (prev) { prev.style.display = ''; prev.disabled = st.prevDisabled; }
              if (next) { next.style.display = ''; next.disabled = st.nextDisabled; }
            }
            info.textContent = st.info;
            if (st.title) info.title = st.title;
            else info.removeAttribute('title');
          },
          /* 跳页：先把这一页需要的条目补齐（fill），再重画。
             连点页码 / 边滚边点时会有好几个 fill 在途，慢的那个晚回来会把新页覆盖掉，
             所以每次跳页都领一个代际号，回来发现已经不是最新的一次就什么都不做。 */
          async go(n) {
            const target = Math.max(0, n);
            const g = ++reqSeq;
            if (target > 0 && mode === 'page') {
              // 目标页需要 (target+1)*PAGE_SIZE 条：交给页面的 fill 去拉
              if (o.fill) { try { await o.fill(target + 1); } catch (e) { if (g !== reqSeq) return; throw e; } }
            }
            if (g !== reqSeq) return;
            api.setPage(target);
            paint();
          },
          /* 滚到底自动续拉（动态加载模式）：提前量与「拉完还贴着就再拉」都走 pullLeadPx / makePuller
             （与哨兵同一份判据，只是滚动发生在容器自己身上）。
             **返回那颗 kick（pull）**，页面「刷新后补一屏」「窗口变高了一屏没填满」都用它 —— 判据只有这一份。
             （这里原来被页面当成 `pager.fill(n)` 调过：api 上根本没有 `fill` 这个方法，调用点是
             `try { pager.fill(...) } catch {}`，于是那两条补齐的路**一次都没跑到过**。）
             绑定后先跑一次：内容不足一屏时**根本不会有任何 scroll 事件**，
             不主动跑这一次，这一屏就永远停在「看着像加载完了」。 */
          bindScroll(boxSel) {
            const box = (typeof boxSel === 'string') ? document.getElementById(boxSel) : (boxSel || o.box);
            if (!box) return null;
            if (box._pagerPull) return box._pagerPull;   // 同一个容器只绑一次
            const lead = pullLeadPx(box.clientHeight || window.innerHeight);
            const pull = makePuller(
              () => box.scrollTop + box.clientHeight >= box.scrollHeight - lead,
              () => {
                if (mode !== 'more' || !more()) return;
                if (!localMore && !o.fill) return;
                const g = ++reqSeq;
                /* P3.1（修正）：只有 localMore（本地全量续拉）才走「内存里先切下一批」；
                   服务端分页仍是原先那条路——直接调 o.fill() 去拉下一页。 */
                const step = localMore ? Promise.resolve().then(() => { api.morePage(); })
                  : Promise.resolve(o.fill());
                return step.then(() => { if (g === reqSeq) paint(); });
              });
            box._pagerPull = pull;
            box.addEventListener('scroll', () => { pull(); }, { passive: true });
            pull();
            return pull;
          },
          bindButtons() {
            const prev = el('pgPrev'), next = el('pgNext');
            if (prev) prev.onclick = () => api.go(page - 1);
            if (next) next.onclick = () => api.go(page + 1);
          },
          /* 搜索框回车 / 跳页输入 */
          gotoInput(inputId) {
            const inp = document.getElementById(o[inputId] || inputId);
            if (!inp) return;
            const v = Math.max(1, Math.floor(Number(inp.value) || 1)) - 1;
            inp.value = '';
            api.go(v);
          },
        };
        return api;
      },
    },

    /* ---------- 后台数总数（三个工作台共用一份） ----------
       平台没有「总条数」接口，要显示精确的「共 N 页」只能自己把游标一路翻到底数。
       这件事**不挡首屏**：页面照常先显示「共 M+ 页」，后台数完了回调里重画列表，
       文案就变成精确的「共 N 页」。规则：
         · 单飞 —— 首屏、刷新、提交后都会叫它，同一时刻只跑一趟（重复调用共享同一个 Promise）；
         · run(true) 强制重数：重数期间先按「还没数准」处理（value() 返回 0），
           不要把上一个快照当成现在的准数；
         · 数不完（超过页数上限 / 某个来源读失败）→ 继续带加号，不给「已经数完」的假承诺；
         · 不做 +1/-1 的猜测式校正 —— 新建的任务在完成前只算 1 条、完成后变成 N 条产物，
           猜一个数不如回头再数一趟（一趟也就两三个请求），所以提交/删除后调 run(true)。
       用法：const tally = Wb.tally(() => AssetLib.countAll({ accept: e => e.type === '视频' }));
             tally.onDone.push(() => renderAll());
             const pager = Wb.pager.create({ …, total: () => tally.value() });  tally.run(); */
    tally(count) {
      let res = { total: 0, exact: false };
      let p = null, again = false;
      const api = {
        run(force) {
          if (p) { if (force) again = true; return p; }   // 正在数：强制请求先记账，这趟结束再补一趟
          if (force) res = { total: res.total, exact: false };   // 重数期间先退回「共 M+ 页」，别显示旧总数
          p = Promise.resolve().then(() => count()).then(r => {
            res = { total: Math.max(0, Number(r && r.total) || 0), exact: !!(r && r.exact) };
          }, e => {
            console.warn('[Wb.tally] 后台数总数失败：', errText(e));
            res = { total: res.total, exact: false };
          }).then(() => {
            p = null;
            api.onDone.forEach(fn => { try { fn(); } catch (e) { console.warn('[Wb.tally] 数完后的回调出错：', e); } });
            if (again) { again = false; api.run(true); }
          });
          return p;
        },
        /* 数准了才给数字（没数准返回 0，分页文案据此退回带加号的折算值） */
        value() { return res.exact ? res.total : 0; },
        onDone: [],
      };
      return api;
    },

    /* ---------- 展示样式切换（资产库 / 素材库 / 收藏三页共用） ----------
       三处以前各写一份图标 + localStorage 读写 + 高亮逻辑 + 「把 view-xxx 抹掉再贴当前那一档」，
       现在只留这一份。清名单**由声明的档位现算**（`views` 里有几档就清几个类）：
       页面自己抄 remove 清单会各抄一份不一样的 —— 资产库那份连早已全局删除的 `view-card` 还留着，
       另外两页压根没那一行；将来谁再加一档而 remove 里没它，切回来就是两个类同时挂在一个容器上，
       而 CSS 谁赢看的是源码顺序（表现就是「切了档位没反应」）。
       用法：const vt = Wb.viewToggle.create({ el:'fView', key:'dir_asset_view', target:'grid' });
       档位与名字不在这儿传（也不许页面各传一份）：默认读 ui.js 的 `window.VIEW_MODES` —— 那一处点一次名，
       设置页那张表（UI_PREFS 的 opts）与这三页的开关读的是同一个数组，改名只改那一个地方。
       图标按**档名**在这里配（iconOf），认不出名字的新档不画空按钮、退回写档位名两个字。
       vt.value 取当前档；坏值 / 旧值一律回落到第一档；vt.apply() 把当前档贴到 target 容器上
       （整块重画之后再问一次，容器节点被换掉时类不会丢）。样式（.viewtoggle）在 ui.css。 */
    viewToggle: {
      iconOf(v) { return v === 'compact' ? icon('grid', 15) : v === 'list' ? icon('list', 15) : ''; },
      create(o) {
        const el = typeof o.el === 'string' ? document.getElementById(o.el) : o.el;
        if (!el) return null;
        /* 调用期现读，不在模块求值期抓死：这一层加载时 ui.js 那份未必已经挂上。
           拿不到就**不猜一份名字**（那正是这一条要消灭的第二份清单），宁可不画这颗开关 ——
           三页的调用点都写成 `vt && vt.apply()`，返回 null 是它们已经认得的形状。 */
        const modes = (window.VIEW_MODES || []).map(m => [m[0], m[1], this.iconOf(m[0])]);
        const views = (o.views && o.views.length) ? o.views : modes;
        if (!views.length) return null;
        const key = o.key || 'wb_view';
        let val = views[0][0];
        try { const s = localStorage.getItem(key); if (s && views.some(v => v[0] === s)) val = s; } catch (e) {}
        const apply = () => {
          if (!o.target) return;
          /* 每次现查容器，不在 create 时抓死：整块重画可能把那个节点换掉，
             抓住旧节点就等于「类贴在了一个已经不在文档里的盒子上」。 */
          const g = typeof o.target === 'string'
            ? (document.getElementById(o.target) || document.querySelector(o.target)) : o.target;
          if (!g) return;
          views.forEach(v => g.classList.remove('view-' + v[0]));
          g.classList.add('view-' + val);
        };
        const paint = () => {
          el.classList.add('viewtoggle');
          el.setAttribute('role', 'group');
          el.setAttribute('aria-label', o.label || '展示样式切换');
          el.innerHTML = views.map(([v, t, ic]) =>
            `<button type="button" class="${val === v ? 'active' : ''}" data-v="${v}" title="展示样式：${t}" aria-label="${t}">${ic || t}</button>`).join('');
          el.querySelectorAll('[data-v]').forEach(b => b.onclick = () => {
            if (val === b.dataset.v) return;
            val = b.dataset.v;
            try { localStorage.setItem(key, val); } catch (e) {}
            paint();
            apply();
            if (o.onPick) o.onPick(val);
          });
        };
        paint();
        apply();
        return { get value() { return val; }, paint, apply };
      },
    },

    /* ---------- 可拖拽分栏（三个工作台 + 导演台） ----------
       拖拽条的 DOM 由这里创建：页面只要保证容器定位过（position:relative）、栏宽走 CSS 变量。
       三个工作台共用一个存储键 wb_split —— 任意一页拖过一次，另外两页立刻同宽，切页栏宽不再跳
       （这是「三页右栏必须同宽」那条约定的延续）。
       用法：Wb.split.enable({ box:'.layout', key:'wb_split',
              cols:[{ el:'.col-left' }, { el:'.col-right' }],
              handles:[{ left:0, right:1, resize:0, varName:'sp0', min:300, max:900 }] })
       handles 里 resize 指「拖这条时改哪一栏的宽度」：导演台中间那条拖的是右栏（resize:2），
       往右拖反而变窄，所以方向要按 resize 在缝隙左边还是右边自动取反。 */
    split: {
      _read(key) { try { const v = JSON.parse(localStorage.getItem(key) || '{}'); return (v && typeof v === 'object') ? v : {}; } catch { return {}; } },
      enable(o) {
        const box = typeof o.box === 'string' ? document.querySelector(o.box) : o.box;
        if (!box || box._wbSplit) return null;
        /* 轴：x = 左右分栏（工作台两栏 / 导演台三栏），y = 上下分栏（导演台底栏那条轨道坞）。
           两条轴共用**同一份把手外观与落盘口径** —— 底栏那根把手以前是手写的第二套，
           悬停的样子、拖动的手感、双击复位都和左右栏不一样（用户点名）。 */
        const axis = o.axis === 'y' ? 'y' : 'x';
        const cols = (o.cols || []).map(c => (typeof c.el === 'string' ? box.querySelector(c.el) : c.el)).filter(Boolean);
        /* resize 是**列下标**，0 是合法值（导演台轨道坞就拖第 0 栏）——
           以前这里按真假过滤，`resize: 0` 被当成「没给」，那条把手从来没生成过。 */
        const hs = (o.handles || []).filter(h => cols[h.left] != null && cols[h.right] != null && Number.isInteger(h.resize) && cols[h.resize] != null);
        if (!hs.length) return null;
        box._wbSplit = true;
        const key = o.key || 'wb_split';
        const st = this._read(key);
        const clamp = (h, w) => Math.round(Math.min(h.max || 1200, Math.max(h.min || 160, w)));
        /* 落盘加 trailing debounce：拖拽期间 `move` 按屏幕刷新率触发（60~120 Hz），
           以前每一个 pointermove 都同步写一次 localStorage（还连带 Storage 钩子的 queue）。
           wb_split 在同步名单里，queue 的 800 ms 合并窗口只压得住 PUT，压不住 setItem 本身。
           拖拽中最多每 250 ms 写一次，松手时 flush 一次落定 —— 观感与「实时保存」无异。 */
        let saveT = 0;
        const flush = () => { if (saveT) { clearTimeout(saveT); saveT = 0; } try { localStorage.setItem(key, JSON.stringify(st)); } catch (e) {} };
        const save = () => { if (saveT) clearTimeout(saveT); saveT = setTimeout(flush, 250); };
        /* 「这一栏的尺寸已经被写死了」的旗标，挂在**被拖的那一栏**上：
           拖过 / 有存下来的值 → 挂上；双击复位 → 摘掉。
           页面靠它分两种口径（导演台轨道坞就是这一种）：没拖过时那一栏按内容算，
           拖过之后那个像素就是它的尺寸 —— 与左右栏「默认弹性、拖过写死」同一套。 */
        const markFixed = (h, on) => {
          const t = cols[h.resize];
          if (!t) return;
          if (on) { if (!t.hasAttribute('data-split-fixed')) t.setAttribute('data-split-fixed', '1'); }
          else if (t.hasAttribute('data-split-fixed')) t.removeAttribute('data-split-fixed');
        };
        const put = (h, w) => { st[h.varName] = w; box.style.setProperty('--' + h.varName, w + 'px'); markFixed(h, true); save(); };
        const clear = h => { delete st[h.varName]; box.style.removeProperty('--' + h.varName); markFixed(h, false); save(); };
        hs.forEach(h => { if (Number(st[h.varName]) > 0) { box.style.setProperty('--' + h.varName, clamp(h, st[h.varName]) + 'px'); markFixed(h, true); } });
        const made = hs.map(h => {
          const el = document.createElement('div');
          const target = cols[h.resize];
          el.className = 'wb-split' + (axis === 'y' ? ' wb-split-y' : '');
          el.title = axis === 'y' ? '拖动调整上下高度 · 双击恢复默认' : '拖动调整左右占比 · 双击恢复默认';
          el.innerHTML = '<i></i>';
          if (axis === 'y') {
            /* 上下那条：把手挂进被拖那一栏，由 CSS 绝对定位到它的**上沿正中**（骑在边线上）——
               所以宿主必须是那一栏自己（它得是定位祖先），而不是外层 box。
               那一栏藏起来（生成态坞是 hidden）把手也跟着藏：它是那一栏的一部分。 */
            const host = (typeof o.handleHost === 'string' ? document.querySelector(o.handleHost) : o.handleHost) || target;
            if (host) host.insertBefore(el, host.firstChild);
          } else {
            box.appendChild(el);
          }
          el.addEventListener('pointerdown', e => {
            if (e.button !== 0 || el._hide) return;
            const target = cols[h.resize];
            const rect = target.getBoundingClientRect();
            /* 上下那条：把手在**顶上**，往上拖 = 变高（与左右栏「拖缝隙右边那栏就反向」同一套反向逻辑）。 */
            const start = axis === 'y' ? e.clientY : e.clientX;
            const startW = axis === 'y' ? rect.height : rect.width;
            const sign = axis === 'y' ? -1 : (h.resize <= h.left ? 1 : -1);
            el.setPointerCapture(e.pointerId);
            el.classList.add('on');
            document.body.classList.add(axis === 'y' ? 'wb-splitting-y' : 'wb-splitting');
            e.preventDefault();
            const move = ev => put(h, clamp(h, startW + sign * ((axis === 'y' ? ev.clientY : ev.clientX) - start)));
            const up = () => {
              el.removeEventListener('pointermove', move);
              el.removeEventListener('pointerup', up);
              el.removeEventListener('pointercancel', up);
              el.classList.remove('on');
              document.body.classList.remove(axis === 'y' ? 'wb-splitting-y' : 'wb-splitting');
              flush();                       // 松手落定：把拖拽期间防抖掉的那一次补上（见 save 那段）
              layout();
            };
            el.addEventListener('pointermove', move);
            el.addEventListener('pointerup', up);
            el.addEventListener('pointercancel', up);
          });
          /* 复位是一次性动作，不属于「拖拽期间防抖那一串」：当场落定（与松手那条 flush 同理），
             否则双击之后立刻关标签页，复位还没写进去，下次开页又读回旧的那一档。 */
          el.addEventListener('dblclick', () => { clear(h); flush(); layout(); });
          return { h, el };
        });
        /* 拖拽条贴在两栏之间那条缝的正中：位置完全按实际渲染结果算，
           所以没拖过时（弹性栏宽）和拖过之后（写死 px）都能对齐；窄到堆叠成单列时直接藏掉。 */
        function layout() {
          const b = box.getBoundingClientRect();
          made.forEach(({ h, el }) => {
            if (axis === 'y') {
              /* 上下那条的几何全在 CSS 里（贴在宿主上沿、左右通长），这里只判「那一栏还在不在」：
                 生成态整条坞是 hidden，把手跟着藏掉，别留一根拖不动的死把手。 */
              const t = cols[h.resize].getBoundingClientRect();
              const hide = t.height <= 0 || t.width <= 0;
              el._hide = hide;
              el.classList.toggle('hide', hide);
              return;
            }
            const r = cols[h.left].getBoundingClientRect(), nr = cols[h.right].getBoundingClientRect();
            const gapL = r.right - b.left, gapR = nr.left - b.left;
            // 上下堆叠（窄窗口断点）或缝隙被挤没 → 这条不可用
            const hide = nr.top - r.bottom > 4 || r.height <= 0 || gapR - gapL < 6;
            el._hide = hide;
            el.classList.toggle('hide', hide);
            if (hide) return;
            el.style.left = Math.round((gapL + gapR) / 2 - el.offsetWidth / 2) + 'px';
            el.style.top = Math.round(r.top - b.top) + 'px';
            el.style.height = Math.round(Math.max(24, Math.min(r.height, nr.height))) + 'px';
          });
        }
        layout();
        let ro = null;
        if (window.ResizeObserver) {
          ro = new ResizeObserver(layout);
          ro.observe(box);
          cols.forEach(c => ro.observe(c));        // 左栏自己变高/变矮时条子要跟着
        }
        const onSplitVisible = () => { if (!document.hidden) layout(); };
        window.addEventListener('resize', layout);
        // 文档在后台时 ResizeObserver 不出帧（比如 iframe 刚切走又切回），回到前台要补算一次
        window.addEventListener('load', layout);
        document.addEventListener('visibilitychange', onSplitVisible);
        box._wbSplitLayout = layout;
        /* 这一套东西（观察器 + 三个全局监听 + 拖拽条 DOM）必须能整套摘掉：
           页面重建时 enable 会换一个新 box（_wbSplit 在新 box 上还是 undefined），
           旧监听留在 window 上就会越叠越多，每个 resize 都去算已经不存在的 DOM。 */
        const destroy = () => {
          if (saveT) { clearTimeout(saveT); saveT = 0; }
          try { if (ro) ro.disconnect(); } catch (e) { /* 观察器已经断开：继续摘监听 */ }
          window.removeEventListener('resize', layout);
          window.removeEventListener('load', layout);
          document.removeEventListener('visibilitychange', onSplitVisible);
          made.forEach(({ el }) => { try { el.remove(); } catch (e) { /* 条子可能已被页面重建移走 */ } });
          try { box._wbSplit = false; } catch (e) { /* 只做标记，失败也不影响销毁 */ }
          box._wbSplitOff = null;
          delete box._wbSplitLayout;
        };
        box._wbSplitOff = destroy;
        return { layout, cols, handles: made, destroy };
      },
    },

    /* ---------- 灯箱「详情」（三个工作台共用，外观与资产库灯箱一致） ----------
       预览大图 / 视频 / 音频时，底部那排会自动多一个「详情」按钮，点开就是完整的详情面板
       （与卡片上的「详情」是同一个渲染器，所以两处信息一致）。
       用法：
         Wb.lbDetail.init({ render: (item, host) => {…}, label: '详情' });
         Wb.lbDetail.show(item);     // 每次灯箱换内容时调用：收起详情并记住当前条目
       约定：页面提供 render(item, host)，host 是写入目标（页面自己的 .det-* 样式直接生效）。 */
    lbDetail: {
      _cfg: null, _item: null, _box: null, _btn: null,
      init(cfg) {
        const lb = document.getElementById('lightbox');
        const bar = document.getElementById('lbBar');
        if (!lb || !bar) return;
        this._cfg = cfg || {};
        let box = document.getElementById('lbDetailBox');
        if (!box) {
          box = document.createElement('div');
          box.id = 'lbDetailBox';
          lb.appendChild(box);
        }
        this._box = box;
        let btn = document.getElementById('lbDetailBtn');
        if (!btn) {
          btn = document.createElement('button');
          btn.className = 'ghost';
          btn.id = 'lbDetailBtn';
          btn.title = '查看这条产物的完整信息';
          bar.appendChild(btn);      // 放最右，和资产库灯箱同序：信息 · 下载 · 详情
        }
        btn.textContent = this._cfg.label || '详情';
        btn.onclick = e => { e.stopPropagation(); this.toggle(); };
        this._btn = btn;
      },
      /* 切换灯箱内容时调用：收起详情并记住当前条目 */
      show(item) { this._item = item; this.close(); },
      close() {
        const box = this._box;
        if (box) {
          if (box._detTimer) { clearInterval(box._detTimer); box._detTimer = null; }   // 页面可能挂了状态轮询
          box.style.display = 'none';
          box.innerHTML = '';
        }
        if (this._btn) this._btn.classList.remove('on');
      },
      toggle() {
        if (!this._box || !this._item || !this._cfg || !this._cfg.render) return;
        if (this._box.style.display === 'block') { this.close(); return; }
        this._box.style.display = 'block';
        if (this._btn) this._btn.classList.add('on');
        try { this._cfg.render(this._item, this._box); }
        catch (e) {
          this._box.textContent = '详情加载失败：' + errText(e);
          console.warn('[Wb] 灯箱详情渲染失败：', e);
        }
      },
    },

    /* ---------- 灯箱底部操作条（全站共用：信息 · 下载） ----------
       以前三台各写一份，长得不一样：图片台是两个 <button type="button">（有 hover），视频/语音台是一个 <a>
       （没有 hover、带下划线）。现在按钮在这里统一生成，样式统一放在 ui.css 的 #lbBar 一段
       —— 结构上保证各台一致。下载走浏览器默认方式（Wb.save → Net.save）。
       页面只要提供两件事：
         fileName(item)  下载时的文件名
         urlOf(item)     下载地址；返回空字符串表示这条没有文件可下载（按钮自动隐藏） */
    lbBar: {
      _cfg: null, _item: null,
      init(cfg) {
        const bar = document.getElementById('lbBar');
        if (!bar) return;
        this._cfg = cfg || {};
        if (document.getElementById('lbSave')) return;      // 已经建过就不重复建
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ghost';
        b.id = 'lbSave';
        b.textContent = '下载';
        b.onclick = async e => {
          e.stopPropagation();
          const it = this._item;
          const url = (it && this._cfg.urlOf) ? this._cfg.urlOf(it) : '';
          if (!url) { window.Toast.warn('这条没有可下载的文件'); return; }
          const name = (this._cfg.fileName ? this._cfg.fileName(it) : '') || 'download';
          const old = b.textContent;
          b.disabled = true;
          b.textContent = '下载中…';
          try {
            await window.Wb.save(url, name);
          } catch (err) { window.Toast.err(errText(err)); }
          finally { b.disabled = false; b.textContent = old; }
        };
        bar.appendChild(b);
      },
      /* 灯箱换内容时调用：更新计数与信息，并按「有没有可下载地址」决定按钮显隐。
         o.parts 可以是字符串，也可以是 Promise<string>（例如体积要探测、尺寸要等媒体元数据），
         每个 Promise 落定后立刻重画 —— 所以信息是「逐步补齐」的，不用等全部就绪。 */
      show(item, o = {}) {
        this._item = item;
        const c = document.getElementById('lbCount');
        if (c) c.textContent = o.count || '';
        const parts = Array.isArray(o.parts) ? o.parts.slice() : (o.info != null ? [o.info] : []);
        const paint = () => this.setInfo(parts.filter(x => x != null && x !== '').join(' · '));
        paint();
        parts.forEach((p, i) => {
          if (p && typeof p.then === 'function') {
            p.then(v => { parts[i] = v || ''; if (this._item === item) paint(); })
             .catch(() => { parts[i] = ''; });
          }
        });
        const url = (this._cfg && this._cfg.urlOf) ? this._cfg.urlOf(item) : '';
        const sb = document.getElementById('lbSave');
        if (sb) sb.hidden = !url;
      },
      /* 媒体元数据加载完后再补信息（尺寸/体积等）：只改文字，不动按钮 */
      setInfo(text) {
        const i = document.getElementById('lbInfo');
        if (i) i.textContent = text || '';
      },
    },

    /* ---------- 灯箱（全站一份：资产库 / 收藏 / 三个工作台） ----------
       五个页面原来各写一份灯箱，还各有一套 DOM（#lbImg / #lbVideo / #lbAudio / #lbStage）
       与各自的信息条；收藏页干脆没有预览。现在收敛到这里：
         · DOM 由本模块创建（#lightbox > ‹ + #lbStage + › + #lbBar），页面不用再手写一遍
         · 信息条与「下载 / 详情」直接用 Wb.lbBar + Wb.lbDetail
         · 图片 / 视频 / 音频 / 「进行中的任务」占位都在这里渲染
       页面只声明（cfg）：
         list()            翻页范围（通常是当前视图的条目）
         keyOf(item)       在列表里定位用
         srcOf(item)       媒体地址；可以是 Promise（收藏的本地文件要先读 IndexedDB）
         nameOf(item)      下载时的文件名
         kindOf(item)      'image' | 'video' | 'audio' | 'task'（其它值按图片处理）
         info(item, el)    信息行内容数组（可含 Promise）
         detail            详情渲染（默认 Wb.detail.render）
         onShow(item)      每次换内容后的回调 */
    lightbox: {
      cfg: null, list: [], idx: 0, _cur: null, _lb: null,
      init(cfg) {
        this.cfg = cfg || {};
        this._mount();                    // 补结构本身就是幂等的：已有就只补缺的节点
        /* 老写法（页面在挂载时 init 一次）也按当前前台登记这一份，别只等新的 use() */
        this.use(null, { lb: cfg });
        /* 幂等闸：KeepAlive 的页面每次切回来都会再跑一次 onMounted → 再 init 一次。
           以前每次都在 document 上多挂一份 keydown / spa:page 监听，而灯箱全站只有这一副：
           先开过其他页再进收藏，按一次 → 一次翻两页（监听有几份就翻几页）。
           所以「换配置」随时允许，「装监听」只此一次。 */
        if (this._inited) return;
        this._inited = true;
        const W = window.Wb;
        W.lbBar.init({
          fileName: it => (W.lightbox.cfg.nameOf ? W.lightbox.cfg.nameOf(it) : '') || 'download',
          urlOf: it => (it && it.__lbUrl) || '',
        });
        W.lbDetail.init({
          label: (cfg && cfg.detailLabel) || '详情',
          render: (item, host) => (cfg && cfg.detail ? cfg.detail(item, host) : W.detail.render(item, host)),
        });
        const lb = document.getElementById('lightbox');
        const clickOut = e => {
          if (e.target.id === 'lightbox' || e.target.id === 'lbStage') {
            const m = lb.querySelector('video, audio');
            if (m) { try { m.pause(); } catch (err) {} }
            W.lightbox.close();
          }
        };
        lb.onclick = clickOut;
        document.getElementById('lbPrev').onclick = e => { e.stopPropagation(); W.lightbox.step(-1); };
        document.getElementById('lbNext').onclick = e => { e.stopPropagation(); W.lightbox.step(1); };
        document.addEventListener('keydown', e => {
          if (lb.style.display !== 'flex') return;
          if (e.key === 'ArrowLeft') W.lightbox.step(-1);
          else if (e.key === 'ArrowRight') W.lightbox.step(1);
          else if (e.key === 'Escape') {
            /* Esc 只关灯箱：preventDefault 掐掉浏览器的默认动作，不然开着灯箱预览时
               一按 Esc 会把它借宿的那张模态表单一起关掉（用户只想关预览）。 */
            e.preventDefault();
            const m = lb.querySelector('video, audio');
            if (m) { try { m.pause(); } catch (err) {} }
            W.lightbox.close();
          }
        });
        /* 常驻页面池：切走这一页时灯箱是挂在外壳 body 上的，不关就会盖住下一页。
           切进来时把「这一页登记过的那份配置」装上（见 use）——不然看过资产库再回收藏，
           收藏的灯箱还在按资产库的 list 翻页。 */
        window.addEventListener('spa:page', e => {
          const d = e && e.detail;
          if (!d) return;
          if (d.visible === false) { W.lightbox.close(); return; }
          W.lightbox._applyFront(d.file);
        });
      },
      /* 前台页配置登记处。灯箱与详情全站只有这一份，而 Vue 页面是 KeepAlive 常驻的：
         以前四页各写一套「进来了抢占、走了归还」，只要有一页忘了归还（收藏就是那一份），
         切回别的页时翻的还是上一家那一份 list / keyOf。现在只登记「这一页要哪一份」，
         换前台由 spa:page 装上：登过记的那页换自己那份，没登记过的页保持现状（不抢别人家的）。
         file 传 null = 按当前前台页登记。pair 的 lb / detail 都可以不给，给了才换。 */
      use(file, pair) {
        const W = window.Wb;
        W.lightbox._owners = W.lightbox._owners || new Map();
        const f = file || (window.__spaActivity && window.__spaActivity.file ? window.__spaActivity.file() : null);
        if (!f) return;
        if (!pair) { W.lightbox._owners.delete(f); return; }
        /* 合并而不是整份替换：init 只带灯箱那一份，页面后来补 detail 时不能把灯箱那份冲掉 */
        const prev = W.lightbox._owners.get(f) || {};
        const next = Object.assign({}, prev, pair);
        W.lightbox._owners.set(f, next);
        const cur = window.__spaActivity && window.__spaActivity.file ? window.__spaActivity.file() : null;
        if (f === cur) W.lightbox._applyPair(next);
      },
      _applyPair(pair) {
        const W = window.Wb;
        if (pair.lb) W.lightbox.cfg = pair.lb;
        if (pair.detail) W.detail.cfg = pair.detail;
      },
      _applyFront(file) {
        const W = window.Wb;
        const p = file && (W.lightbox._owners || new Map()).get(file);
        if (p) W.lightbox._applyPair(p);
      },
      /* 灯箱节点：在文档里就用文档里那一枚；被模态宿主带走但节点还完整时捡回来。
         不另建第二副，灯箱上的监听与底条都省得重绑。 */
      _node() {
        const lb = document.getElementById('lightbox');
        if (lb) return lb;
        return this._lb && !this._lb.isConnected ? this._lb : null;
      },
      /* 创建灯箱 DOM；页面里已经有 #lightbox（老标记：只有 #lbImg/#lbVideo/#lbAudio）时补齐结构并清掉老节点，
         这样「标记换成共用结构」这件事是自愈的，不会因为某个页面忘了改而少了 #lbStage。 */
      _mount() {
        let lb = this._node();
        if (!lb) {
          lb = document.createElement('div');
          lb.id = 'lightbox';
          lb.innerHTML = '<button type="button" class="lb-btn" id="lbPrev">‹</button>'
            + '<div id="lbStage"></div>'
            + '<button type="button" class="lb-btn" id="lbNext">›</button>'
            + '<div id="lbBar"><span id="lbCount"></span><span id="lbInfo"></span></div>';
          document.body.appendChild(lb);
          this._lb = lb;
          return;
        }
        if (!lb.querySelector('#lbStage')) {
          const stage = document.createElement('div');
          stage.id = 'lbStage';
          const next = lb.querySelector('#lbNext');
          lb.insertBefore(stage, next || null);
        }
        if (!lb.querySelector('#lbBar')) {
          const bar = document.createElement('div');
          bar.id = 'lbBar';
          bar.innerHTML = '<span id="lbCount"></span><span id="lbInfo"></span>';
          lb.appendChild(bar);
        }
        this._lb = lb;
      },
      isOpen() { const lb = document.getElementById('lightbox'); return !!lb && lb.style.display === 'flex'; },
      /* 模态对话框（showModal 的 <dialog>）在浏览器的 top layer 里，body 下的普通元素永远画在它
         下面 —— 拆分镜表单里点开随附素材预览，灯箱就被整张表单盖住（用户实测「无法正常查看」）。
         所以打开时若屏上有模态对话框，就把灯箱节点**搬进那张对话框**（与它同进 top layer），
         关掉再搬回 body：搬的是同一个节点，<img>/<video> 不重新加载。取**最后一个**模态
         （后开的表单在上）。 */
      _adoptModal() {
        const lb = this._node();
        if (!lb) return;
        const modals = Array.from(document.querySelectorAll('dialog[open]'))
          .filter(d => { try { return d.matches(':modal'); } catch (e) { return true; } });
        const host = modals.length ? modals[modals.length - 1] : null;
        if (host && lb.parentNode !== host) {
          host.appendChild(lb);
          /* 模态一关就搬回 body：调用方多是 `dlg.close()` 紧跟 `dlg.remove()`，
             不搬的话灯箱跟着宿主一起被摘掉，下一次打开就拿不到 #lbStage。 */
          if (!host.__lbHold) {
            host.__lbHold = true;
            const held = lb;
            host.addEventListener('close', () => {
              host.__lbHold = false;
              /* close 事件是排队发的：宿主可能已经被摘掉，这时 getElementById 找不到它，
                 用挂上去的那一枚把节点接回 body。 */
              const l = document.getElementById('lightbox') || held;
              if (l && (l.parentNode === host || !l.isConnected)) document.body.appendChild(l);
            }, { once: true });
          }
        } else if (!host && lb.parentNode !== document.body) document.body.appendChild(lb);
      },
      /* 打开：优先在当前视图里定位（找不到就单张显示被点的那条，别打开别的）。
         第二个参数可以显式给一组翻页范围（例如「详情里的参考图」这种临时列表）。 */
      open(item, listOverride) {
        const c = this.cfg || {};
        let list = (Array.isArray(listOverride) && listOverride.length) ? listOverride.slice() : ((c.list ? c.list() : []) || []);
        const key = c.keyOf ? String(c.keyOf(item) || '') : '';
        /* keyOf 在个别条目上抛错（例如老数据少了 id）不该把整个预览带崩：退回按对象定位 */
        let i = -1;
        try { i = key ? list.findIndex(x => String(c.keyOf(x)) === key) : list.indexOf(item); }
        catch (e) { i = list.indexOf(item); }
        if (i < 0) { list = [item]; i = 0; }
        this.list = list;
        this.idx = i;
        this.show();
      },
      step(d) {
        if (!this.list.length) return;
        this.idx = ((this.idx + d) % this.list.length + this.list.length) % this.list.length;
        this.show();
      },
      async show() {
        if (!this.list.length) return;
        const c = this.cfg || {};
        const it = this.list[this.idx];
        this._cur = it;
        const W = window.Wb;
        /* 灯箱节点可能跟着开预览的那张模态一起被摘掉：每次画之前补齐结构。
           拿不到节点就安静收手 —— 一次预览不该变成未处理 Promise。 */
        this._mount();
        this._adoptModal();
        let stage = document.getElementById('lbStage');
        let lb = document.getElementById('lightbox');
        if (!stage || !lb) return;
        stage.innerHTML = '<div class="lb-hint">加载中…</div>';
        lb.style.display = 'flex';
        W.lbDetail.show(it);
        let src = '';
        try { src = await Promise.resolve(c.srcOf ? c.srcOf(it) : (it.src || '')); }
        catch (e) { stage.innerHTML = '<div class="lb-hint">' + esc('读取失败：' + errText(e)) + '</div>'; return; }
        /* cfg 的取数规则不认这个条目形状时（别的页面留下的 cfg、老条目少字段）退回条目
           自己带的地址：灯箱不该因为「规则对不上」就宣判「没有可预览的内容」。 */
        if (!src && it) src = it.src || it.url || it.dl || '';
        if (this._cur !== it) return;                       // 期间又换了一条：丢弃这次结果
        /* 等地址这一小段里宿主模态可能已经关掉（节点随 dlg.remove() 一起没了）：
           重新挂一副再把内容画进去，别画在脱离文档的壳里。 */
        if (!stage.isConnected) {
          this._mount();
          this._adoptModal();
          stage = document.getElementById('lbStage');
          lb = document.getElementById('lightbox');
          if (!stage || !lb) return;
          lb.style.display = 'flex';
        }
        it.__lbUrl = src || '';                             // lbBar 的下载按钮用它（同步取）
        /* kind 同理：cfg 说不出（返回空 / 没声明）就先问条目自己的 kind，最后才当图片 */
        const kind = (c.kindOf ? c.kindOf(it) : null) || (it && it.kind) || 'image';
        const mk = tag => { const el = document.createElement(tag); el.src = src; el.controls = true; el.autoplay = true; return el; };
        /* 视频 / 音频也要有加载失败的兜底：图片那一支本来就有（下面 im.onerror），
           媒体这两支漏了 —— 于是盘上那份成片没了之后灯箱里是一片黑，界面上什么都不说。 */
        const mediaBad = el => {
          el.onerror = () => {
            const tip = document.createElement('div');
            tip.className = 'lb-hint';
            tip.textContent = '读不出来：文件可能被移走或清理，上游地址也可能过期。重新「存回本机」或再导出一遍。';
            stage.innerHTML = '';
            stage.appendChild(tip);
          };
        };
        stage.innerHTML = '';
        if (kind === 'task') {
          stage.innerHTML = '<div class="lb-hint">' + esc(it.status === 'failed' ? '生成失败' : '生成中…') + '</div>';
        } else if (kind === 'video') {
          const v = mk('video');
          mediaBad(v);
          stage.appendChild(v);
        } else if (kind === 'audio') {
          const au = mk('audio');
          mediaBad(au);
          stage.appendChild(au);
        } else if (src) {
          const im = document.createElement('img');
          im.src = src;
          im.loading = 'lazy';
          im.onerror = () => { stage.innerHTML = '<div class="lb-hint">图片不可用</div>'; };
          stage.appendChild(im);
        } else {
          stage.innerHTML = '<div class="lb-hint">这条没有可预览的内容</div>';
        }
        const parts = (c.info ? (c.info(it, stage.firstElementChild) || []) : []);
        W.lbBar.show(it, { count: (this.idx + 1) + ' / ' + this.list.length, parts });
        /* 媒体自己的尺寸/时长要等元数据：到点后重算一次信息行（页面只写 cfg.info 就行） */
        const media = stage.firstElementChild;
        if (media && (media.tagName === 'IMG' || media.tagName === 'VIDEO' || media.tagName === 'AUDIO')) {
          const ev = media.tagName === 'IMG' ? 'load' : 'loadedmetadata';
          media.addEventListener(ev, () => {
            if (this._cur !== it) return;
            W.lbBar.show(it, { count: (this.idx + 1) + ' / ' + this.list.length, parts: (c.info ? (c.info(it, media) || []) : []) });
          }, { once: true });
        }
        if (c.onShow) { try { c.onShow(it); } catch (e) {} }
      },
      close() {
        const lb = this._node();
        if (lb) lb.style.display = 'none';
        const stage = lb ? lb.querySelector('#lbStage') : null;
        if (stage) stage.innerHTML = '';
        this._adoptModal();                       // 关掉搬回 body：别跟着某张已关的对话框一起消失
        window.Wb.lbDetail.close();
      },
    },

    /* ---------- 统一「生成按钮就绪状态」（三个工作台共用一份，别各写一套）----------
       这里把两件事分开：
       ① 按钮禁用 + title（悬停能看到原因）始终生效 —— 这是「拦住别提交」；
       ② 按钮下方那行说明文案**不在首屏显示**：空输入框是正常初始态，不是用户做错了，
          一打开页面就顶着「请输入提示词」等于拿一句警示色刷屏。
       只有用户在输入区真改过内容 / 动过参数（input、change）之后，卡住的原因才显示出来；
       之后它跟着实时变化，改对了自行消失。 */
    ready(o) {
      const el = x => (typeof x === 'string' ? (document.getElementById(x) || document.querySelector(x)) : x);
      const btn = el(o.btn);
      if (!btn) return;
      btn.__rdOpt = o;                                   // 每次都记下最新的 reason / tip
      if (!btn.__rdBound) {
        btn.__rdBound = true;
        btn.__rdRun = () => {
          const c = btn.__rdOpt || {};
          const why = (c.reason && c.reason()) || '';
          btn.disabled = !!why;
          btn.title = why || '';
          const tip = el(c.tip);
          if (tip) {
            tip.textContent = why;
            // 默认隐藏写在 ui.css（#goWhy{display:none}），所以这里要显式给 block，不能置空
            tip.style.display = (why && btn.__rdTouched) ? 'block' : 'none';
          }
        };
        const scope = el(o.scope) || document;
        const touch = () => { btn.__rdTouched = true; btn.__rdRun(); };
        scope.addEventListener('input', touch, true);
        scope.addEventListener('change', touch, true);
      }
      btn.__rdRun();
    },

    /* ---------- 统一「取消失败要说出来」的调用 ---------- */
    async cancelTask(prov, id) {
      /* 平台对象必须由调用方给准：这里不再回退到某一家平台 —— 任务号在别家平台上可能是另一条（还扣着钱的）任务，
         猜错家等于取消别人的任务。 */
      const p = prov || null;
      if (!p) throw new Error('不知道这条任务属于哪个平台，先刷新列表再取消');
      if (!window.Api.canCancel(p)) throw new Error(window.Wb.cancelWhyNot(p));
      await window.Api.cancel(p, id);
    },
    /* 「这一家取不取消」那句话只在这里写一份：卡片上那颗压暗按钮的 title 与点下去的报错都用它。
       说清后果（任务会跑完、可能计费）而不是只说「不支持」，否则用户会以为按钮坏了。 */
    cancelWhyNot(prov) {
      const n = prov && (prov.displayName || prov.name || prov.id) || '这个平台';
      return n + ' 不支持取消：任务还是会跑完并计费。';
    },
  };
})();

/* 三个工作台（<body class="wb2">）的分栏拖拽统一在这里装：
   页面不各写一遍，就不会出现某一页忘了装、切过去占比行为不一样。三页共用 wb_split 这一个键。 */
(function () {
  const boot = () => {
    if (!document.body || !document.body.classList || !document.body.classList.contains('wb2')) return;
    try {
      window.Wb.split.enable({
        box: '.layout', key: 'wb_split',
        cols: [{ el: '.col-left' }, { el: '.col-right' }],
        handles: [{ left: 0, right: 1, resize: 0, varName: 'sp0', min: 300, max: 900 }],
      });
    } catch (e) { console.warn('[Wb] 分栏拖拽初始化失败（不影响使用）：', e && e.message); }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

/* 页面池的「前台 / 后台」：抽帧队列与后台缩图只在看得见时跑。
   旧页面在 iframe 里（事件由外壳投到它自己的 window），Vue 页面与外壳同文档，
   只在切走时收到一条 visible:false —— 两种形态共用同一个语义。 */
(function () {
  const apply = v => { try { Wb.thumbs.setVisible(v); } catch (e) {} };
  window.addEventListener('spa:page', e => apply(!(e.detail && e.detail.visible === false)));
  document.addEventListener('visibilitychange', () => apply(!document.hidden));
  /* 这份模块可能比页面池晚加载：那时已经错过「现在藏着」那一条事件；
     后台标签页里首次加载也收不到 visibilitychange。 */
  if (window.__spaActivity ? !window.__spaActivity.visible() : document.hidden) apply(false);
})();
