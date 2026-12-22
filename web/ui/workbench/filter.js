/* 工作台公共任务层 · 筛选工具条/类型筛选/空态/焦点锚，门面装配。 */
export function createWbFilter(ctx) {
  const { esc, kindRank } = ctx;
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
      bits.push('<span class="ui-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input type="search" class="ui-inp' + (oo.inputClass ? ' ' + esc(String(oo.inputClass)) : '') + '"'
        + attrText({ id: oo.inputId, placeholder: oo.placeholder, value: oo.value, 'aria-label': oo.ariaLabel })
        + attrText(oo.inputAttrs) + '></span>');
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
       · **顺序在这里定一次**：按 ui-pure.js 的 mediaKindRank 排（全部 → 视频 → 图片 → 音频），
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
  return { emptyHTML, filterBar, kindFilter, anchorCardFocus };
}
