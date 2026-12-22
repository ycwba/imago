/* ============================================================================
   ui.js —— 公共面有状态层：下拉 / 芯片 / 多选 / 错误横幅 / 视图档 /
   界面偏好 / 本机存储包装 / 侧栏余额。无状态层（转义 / 图标 / 格式化 /
   文件名 / 媒体类型等）在 ui-pure.js，加载顺序 ui-pure.js → ui.js；
   弹窗与表单族（InlinePolish / PromptReview / Confirm / UiDialog / PromptForm / DatePicker）
   在 forms.js，排在 ui.js 之后，调用点不变。
   ----------------------------------------------------------------------------
   其中 Dropdowns 是自定义下拉组件（与图片工作台完全同一套）
   用法：
     1) 页面 <script src="ui.js"></script>
     2) 静态下拉：DOM 就绪后 Dropdowns.build(document)；
        动态重建的下拉：重建 HTML 之后再 Dropdowns.build(容器)
     3) 页面代码改完 <select> 的 <option> 后调用 Dropdowns.sync(sel)
        （`sel._ddRebuild` 是组件内部的事，页面不碰： 只认 Dropdowns 这一个面）
   说明：原生 <select> 仍作为唯一数据源（保留 value / change 事件 / 表单行为），
        只是被隐藏，改用 .dd 组件渲染，观感与图片工作台一致。
   ========================================================================== */
(function () {
  /* 下拉浮层**挂到容器外面用 fixed 定位**（挂在哪一个容器见下面的 `hostFor`），不留在 <select> 原来的位置上。
     以前是原地展开（.dd-list 是 .dd 的子节点），于是任何祖先的 overflow 都会把它裁掉：
     工作台的高级设置面板 .adv 是 overflow:hidden、左右两栏是 overflow-y:auto、外层
     .layout 还是 overflow:hidden —— 一个下拉要穿过三层裁剪，表现就是「点开了但只露出一条边」。
     逐个容器去改 overflow 等于把同一个毛病抄 N 份（而且 `overflow:visible` 常常会让布局更难看），
     浮层脱离文档流之后裁剪与层叠都不再受祖先影响。 */
  const DD_LIST_MAXH = 264;      // 与 .dd-list 的 max-height 一致（这里还要用来算「往哪边开」）
  const DD_GAP = 6;              // 浮层与按钮的间距
  const DD_EDGE = 10;            // 离视口边缘留一点，贴着边会被裁

  /* 已挂出去的浮层（收起时留着节点，只是不显示 —— 省得每次展开重画一遍） */
  const portals = [];
  let openDd = null;

  /* 浮层挂在**哪一个**容器里：默认 body，但 select 在 `<dialog>` 里时必须挂进那一个 dialog。
     `showModal()` 的弹窗在 top layer 上，那一层盖过任何 z-index —— 浮层挂 body 就被整块压在弹窗底下，
     看不见也点不着，表现是「下拉里只有当前这一项、换不了」，而界面上一处报错都没有
     （新建素材那个「类型」下拉就是这么只剩「角色」的：三个选项一直在，列表开在弹窗背面）。
     挂进 dialog 自己里面就跟着进 top layer；fixed 定位仍按视口摆（dialog 没有 transform，不成为固定元素的包含块）。 */
  function hostFor(dd) {
    const dlg = dd.closest && dd.closest('dialog');
    return dlg && dlg.isConnected ? dlg : document.body;
  }

  /* 把已经不连在文档里的浮层回收掉。为什么排在 `build` 的最前面：页面每次重画一块区域都会再调一次
     build，那正是「上一批 .dd 刚被 innerHTML 换掉」的时刻 —— 那些浮层节点还在 host 上挂着
     （每个都带着自己的一份选项副本），不收就是每重画一次攒一串。
     弹窗里的那一类更明显：`.dd` 跟着 dialog 一起 remove 了，`portals` 数组里那条引用却留着，
     开一次收一次就攒一条，永远不清。 */
  function sweepPortals() {
    for (let i = portals.length - 1; i >= 0; i--) {
      const dd = portals[i];
      if (dd.isConnected) continue;
      if (dd._ddList && dd._ddList.isConnected) dd._ddList.remove();
      portals.splice(i, 1);
      if (openDd === dd) openDd = null;
    }
  }

  function place(dd) {
    const btn = dd._ddBtn, list = dd._ddList;
    if (!btn || !list || !btn.isConnected) return;
    const r = btn.getBoundingClientRect();
    if (!r.width && !r.height) return;              // 还在隐藏的容器里（切页/折叠中）：不乱摆
    const vh = window.innerHeight || 800;
    const below = vh - r.bottom - DD_EDGE;
    const above = r.top - DD_EDGE;
    /* 下方够就用下方（视觉上更符合直觉）；下方不够而上方更宽裕才往上开。
       两者都不够时取较大的一边，并按可用高度压低 max-height（仍然内部滚动）。 */
    const up = below < 160 && above > below;
    const room = Math.max(80, up ? above : below);
    const h = Math.min(DD_LIST_MAXH, room);
    list.style.maxHeight = h + 'px';
    list.style.minWidth = Math.round(r.width) + 'px';
    list.style.maxWidth = Math.min(window.innerWidth - DD_EDGE * 2, Math.max(r.width, 340)) + 'px';
    if (up) {
      list.classList.add('up');
      /* 必须显式写 `auto`，不能只 `= ''`：清空的是**内联**的 top，而 `ui.css` 的 `.dd-list` 自己带着 `top: 0`。
         固定定位 + 高度确定（内容撑到 max-height 就是确定的）时，`top` 与 `bottom` 同时有值属于「过约束」，
         按 CSS 2.1 规矩**丢弃 bottom** —— 于是往上开的面板整块钉在视口顶上，离按钮差几百 px。
         这就是「时段那一栏点开，选项跑到屏幕最上面」的根因：时段行在表单底部，下方不够才走这一支。
         往下开那支看不出问题，只是因为内联的 top 正好把样式表的 0 盖掉了。 */
      list.style.top = 'auto'; list.style.bottom = Math.round(vh - r.top + DD_GAP) + 'px';
    } else {
      list.classList.remove('up');
      list.style.top = Math.round(r.bottom + DD_GAP) + 'px'; list.style.bottom = 'auto';
    }
    /* 横向也别顶出视口 */
    const lw = list.offsetWidth || r.width;
    const left = Math.max(DD_EDGE, Math.min(r.left, window.innerWidth - lw - DD_EDGE));
    list.style.left = Math.round(left) + 'px';
  }

  function openDd_(dd) {
    if (openDd && openDd !== dd) closeDd(openDd);
    if (!dd._ddList.isConnected) hostFor(dd).appendChild(dd._ddList);
    dd.classList.add('open');
    dd._ddList.classList.add('on');
    openDd = dd;
    place(dd);
    /* 选项多的时候把当前选中项滚到可见处（浮层是独立滚动容器了，这一行走的是它自己的 scrollTop） */
    const cur = dd._ddList.querySelector('.dd-opt.sel');
    if (cur && cur.scrollIntoView) { try { cur.scrollIntoView({ block: 'nearest' }); } catch (e) { dd._ddList.scrollTop = Math.max(0, cur.offsetTop - 40); } }
  }
  function closeDd(dd) {
    dd.classList.remove('open');
    if (dd._ddList) dd._ddList.classList.remove('on');
    if (openDd === dd) openDd = null;
  }

  /* 页面滚动 / 窗口变化时重新定位：浮层是 fixed，不跟着按钮走，
     不重新摆就会停在原地对着空气（原来靠「在祖先里」才碰巧跟着滚）。 */
  let rafPending = false;
  function onViewportChange() {
    if (!openDd) return;
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => { rafPending = false; if (openDd) place(openDd); });
  }
  window.addEventListener('scroll', onViewportChange, true);
  window.addEventListener('resize', onViewportChange);

  function buildOne(sel) {
    if (!sel || sel._ddBuilt) return;
    if (sel.closest('.dd')) return;
    /* 配置条里的密集小下拉保持原生：装饰层会把它换成一颗宽按钮，一行塞不下几格。 */
    if (sel.hasAttribute('data-native')) return;
    const dd = document.createElement('div');
    dd.className = 'dd';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dd-btn';
    const lbl = document.createElement('span');
    lbl.className = 'lbl';
    btn.append(lbl, fromHTML('<span class="arw">' + window.icon('chevronDown', 14) + '</span>'));
    const list = document.createElement('div');
    list.className = 'dd-list';

    const sync = () => {
      const o = sel.options[sel.selectedIndex];
      lbl.textContent = (o && (o.dataset.ddLabel || o.textContent)) || '请选择';
      [...list.children].forEach(it => it.classList.toggle('sel', it.dataset.val === sel.value));
    };
    /* P2.3：选项签名——值 / 隐藏态 / 文案与 optgroup 标签拼成一串，选项集合没变时
       `_ddRebuild` 只重走 sync()（更新选中态），不必每次都清空重建整份 .dd-list。 */
    const sigOf = () => {
      let s = '';
      [...sel.children].forEach(node => {
        if (node.tagName === 'OPTGROUP') {
          s += '#' + (node.label || '') + '\u0002';
          [...node.children].forEach(o => {
            s += (o.value || '') + '\u0001' + (o.hidden ? '1' : '0') + '\u0001' + (o.dataset.ddLabel || o.textContent || '') + '\u0002';
          });
        } else {
          s += (node.value || '') + '\u0001' + (node.hidden ? '1' : '0') + '\u0001' + (node.dataset.ddLabel || node.textContent || '') + '\u0002';
        }
      });
      return s;
    };
    const buildList = () => {
      const frag = document.createDocumentFragment();
      const addOpt = o => {
        if (!o || o.tagName !== 'OPTION' || o.hidden) return;
        const item = document.createElement('div');
        item.className = 'dd-opt';
        item.dataset.val = o.value;
        item.innerHTML = `<span class="chk">✓</span><span class="tx"></span>`;
        item.querySelector('.tx').textContent = o.dataset.ddLabel || o.textContent;
        if (o.title) item.title = o.title;
        item.onclick = e => {
          e.stopPropagation();
          if (sel.value !== o.value) {
            sel.value = o.value;
            sel.dispatchEvent(new Event('input', { bubbles: true }));
            sel.dispatchEvent(new Event('change', { bubbles: true }));
          }
          sync();
          closeDd(dd);
        };
        frag.appendChild(item);
      };
      /* optgroup 也要渲染出来（模型列表按 API 来源分组：同一个平台的模型在同一组下）。
         原生 select 仍是数据源，这里只是照着它的结构重画一遍。 */
      [...sel.children].forEach(node => {
        if (node.tagName === 'OPTGROUP') {
          const g = document.createElement('div');
          g.className = 'dd-grp';
          g.textContent = node.label || '';
          frag.appendChild(g);
          [...node.children].forEach(addOpt);
        } else addOpt(node);
      });
      list.innerHTML = '';
      list.appendChild(frag);
      list._ddSig = sigOf();
      sync();
      /* 开着的时候重画了内容（页面改完 option 调 _ddRebuild）→ 重新摆一次，高度可能变了 */
      if (dd.classList.contains('open')) place(dd);
    };
    sel._ddRebuild = () => {
      /* 选项集合（值/隐藏态/文案）没变时，只是选中项变了——不必重建整份列表 DOM。 */
      if (list._ddSig !== undefined && list._ddSig === sigOf()) { sync(); return; }
      buildList();
    };
    buildList();

    btn.onclick = e => {
      e.stopPropagation();
      if (openDd === dd) closeDd(dd);
      else openDd_(dd);
    };
    dd._ddBtn = btn;
    dd._ddList = list;
    dd.append(btn);            // 浮层不进 .dd：它挂到 hostFor 选出的容器上（弹窗里就进那一个 dialog）
    sel.before(dd);
    dd.appendChild(sel);   // 原生 select 留在里面并隐藏，作为数据源
    sel._ddBuilt = true;
    portals.push(dd);
  }

  function fromHTML(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  /* ---------- 筛选芯片行（与 Dropdowns 同一类：一排可点的档位按钮） ----------
     四个页面（资产库 / 角色库 / 收藏 / 用量）原先各写一份「拼 innerHTML + querySelectorAll 绑 onclick」，
     连选中态的 class 字符串都是各拼各的（一度还分 ' active' 与 ' on' 两派）。
     真正不同的只有两点，收成参数：标签后面跟不跟一个条数（count）、点完之后各自做什么（onPick）。 */
  window.Chips = {
    /* items: ['值'] 或 ['值', '显示文字']；cur 是当前值（相等就标上 .on）。 */
    render(el, items, cur, onPick, opt) {
      const box = typeof el === 'string' ? document.getElementById(el) : el;
      if (!box) return;
      const o = opt || {};
      /* 选中判据默认是「值 === 当前值」。有一行的判据不一样：资产库的日期预设里，
         手动填了起止日期时 presetDays 还停在 0，但「全部」那颗不该再亮着 ——
         所以那一行自己给 isOn，别为了迁就它把公共那份改松。 */
      const on = v => (o.isOn ? !!o.isOn(v) : v === cur);
      box.innerHTML = items.map(it => {
        const pair = Array.isArray(it);
        const v = pair ? it[0] : it, label = pair ? it[1] : it;
        const n = o.count ? Number(o.count(v)) || 0 : 0;
        /* 值与标签都过一遍 esc：标签里有平台名 / 计量单位这种外来词，
           原先五份里 assets 用 textContent（天然安全）、另几份直接拼进 innerHTML。统一到安全的那一侧。 */
        const ti = o.title ? ' title="' + window.esc(o.title(v)) + '"' : '';
        return '<button type="button" class="chip' + (o.cls ? ' ' + o.cls : '') + (on(v) ? ' on' : '') + '" data-v="' + window.esc(v) + '"' + ti + '>'
          + window.esc(label) + (n ? ' ' + n : '') + '</button>';
      }).join('');
      box.querySelectorAll('.chip').forEach(b => { b.onclick = () => onPick(b.dataset.v); });
    },
  };

  /* ---------- AI 芯片：那一颗写着「AI 挑了哪几条 / 按什么筛」并带 ✕ 的东西 ----------
     原先四处各拼一份 innerHTML（资产库 / 素材库 / 收藏 / 统一选择器），文案与尺寸各漂各的：
     清除按钮的 title 分「回到完整名单」与「回到完整列表」两句话，✕ 的图标一颗 10 另一颗 11。
     各页真正不同的只有**芯片上写几段话**（那是它自己的数据）与**清掉之后各自重画什么**，
     所以公共层只收两件事：拼一颗带 ✕ 的芯片、把 ✕ 绑回调用方给的函数。 */
  const AiChip = {
    CLEAR_TITLE: '清除 AI 结果',
    /* 若干段话用「 · 」连起来；空串 / null / undefined 丢掉，不留下悬空的分隔符。 */
    text(bits) { return (bits || []).filter(Boolean).join(' · '); },
    /* 「AI 挑的 N 条（+ 它说的那句话）」—— 素材库与收藏这两页以前逐字抄过同一段。 */
    picked(n, why) { return AiChip.text(['AI 挑的 ' + (Number(n) || 0) + ' 条', why]); },
    /* 页面那一层「把这一屏的 AI 结果画成一颗芯片」也只有这一份：
       o: { on, picked, why, text, desc, summary, asc, scope[], tip, cls, iconSize, clearId, clearTitle, onClear }
       给了 text 就用它；否则按 picked / why / desc / summary / asc / scope 拼。
       on === false 或最终文本为空 → 收掉（与 paint 的空串一致）。 */
    show(el, o) {
      const oo = o || {};
      const text = oo.text != null ? String(oo.text)
        : (oo.on === false ? '' : AiChip.text([oo.picked != null ? AiChip.picked(oo.picked, oo.why) : oo.why,
          oo.desc, oo.summary, oo.asc].concat(oo.scope || [])));
      AiChip.paint(el, { text, clearId: oo.clearId, clearTitle: oo.clearTitle, cls: oo.cls,
        iconSize: oo.iconSize, tip: oo.tip, onClear: oo.onClear });
      return text;
    },
    /* o: { text 空串=整颗收掉, clearTitle, clearId(默认 aiClear), cls(默认 ai-chip), tip, onClear }
       text / tip / clearTitle 都传**纯文本**，转义只在这一处做。 */
    paint(el, o) {
      const box = typeof el === 'string' ? document.getElementById(el) : el;
      if (!box) return;
      const oo = o || {};
      const t = String(oo.text || '');
      if (!t) { box.innerHTML = ''; return; }
      const cid = oo.clearId || 'aiClear';
      box.innerHTML = '<span class="' + (oo.cls || 'ai-chip') + '"'
        + (oo.tip ? ' title="' + window.esc(oo.tip) + '"' : '') + '>'
        + window.icon('sparkles', oo.iconSize || 12) + ' ' + window.esc(t)
        + '<button type="button" id="' + window.esc(cid) + '" title="' + window.esc(oo.clearTitle || AiChip.CLEAR_TITLE) + '">'
        + window.icon('close', 10) + '</button></span>';
      const c = document.getElementById(cid);
      if (c) c.onclick = oo.onClear;
    },
  };
  window.AiChip = AiChip;

  window.Dropdowns = {
    build(root) {
      sweepPortals();
      const scope = root && root.querySelectorAll ? root : document;
      if (scope.matches && scope.matches('select')) buildOne(scope);
      scope.querySelectorAll('select').forEach(buildOne);
    },
    /* 页面代码直接改了 select.value / 换了整份 options 之后，同步显示文字并**重画选项列表**。
       root 可以是容器，也可以**直接是那个 select 本身**（与 build 对称）——
       少了这一条就会出现「下拉里空空的」：select 明明已经有选项，浮层那份列表还是页面加载时的快照
       （那时 options 还没填），点开什么都没有。填完 options 一定要调它。 */
    sync(root) {
      const scope = root && root.querySelectorAll ? root : document;
      if (scope.matches && scope.matches('select')) { if (scope._ddBuilt) scope._ddRebuild(); }
      scope.querySelectorAll('select').forEach(sel => { if (sel._ddBuilt) sel._ddRebuild(); });
      if (openDd) place(openDd);
    },
    /* 程序化展开某一格：调用点已经替用户点过旁边那颗按钮（「就地摊开」那一类），
       不必让他再点一次下拉本身。参数可以是 select，也可以是装着它的容器。 */
    open(root) {
      const sel = root && root.matches && root.matches('select')
        ? root
        : (root && root.querySelector ? root.querySelector('select') : null);
      const dd = sel && sel.closest ? sel.closest('.dd') : null;
      if (dd && dd.isConnected) openDd_(dd);
    },
    /* 没有对外的 `sweep()`：回收浮层是 `build` 自己开头做的一件事（见 `sweepPortals`）。
       以前它是一个导出的方法而**全站零调用** —— 于是「重画一块区域就攒一串孤立 .dd-list」
       这件事从来没被解决过，只是没人看见。接在唯一那个自然的时机上，比留一颗等人记得按的按钮可靠。 */
  };

  document.addEventListener('click', e => {
    /* 浮层已经不在 .dd 里面了，命中判断要同时看按钮与浮层本身 */
    const hit = e.target && e.target.closest && e.target.closest('.dd, .dd-list');
    if (openDd && hit && (hit === openDd || hit === openDd._ddBtn || (openDd._ddList && openDd._ddList.contains(hit)))) return;
    if (openDd) closeDd(openDd);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && openDd) closeDd(openDd);
  });
  /* 页面池切走这一页时，浮层挂在 body 上、不属于任何会被藏起来的容器 ——
     不主动收掉就会飘在下一页上（旧架构里整份文档销毁，没有这一态）。 */
  window.addEventListener('spa:page', e => {
    if (openDd && e && e.detail && e.detail.visible === false) closeDd(openDd);
  });
  window.Dropdowns.closeAll = () => { if (openDd) closeDd(openDd); };

  /* DOM 就绪时自动包一遍全页的 <select>（不等到异步数据回来）。
     以前只有各页在自己的渲染链路里调 Dropdowns.build —— 而那条链要等 /registry、
     能力声明回来才跑（工作台首屏几百毫秒到几秒），于是每次切页都先画出
     一排**原生控件**、等数据回来才整批换成公共样式（「基础组件闪一下再变样」）。
     build 本身幂等（_ddBuilt），页面后来的 build/sync 只剩「补增量新节点」一件事。
     包早了不怕选项没填：lbl 退回「请选择」，页面填完 options 照旧要调 sync。 */
  const autoBuild = () => { try { window.Dropdowns.build(document); } catch (e) { /* Dropdowns 那一层还没加载就跳过这一次自动包装 */ } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoBuild);
  else autoBuild();
})();

/* ============================================================================
   PickSel —— 「在一堆卡片里点选多个」那一份判据（只此一份）
   统一选择器（assetlib.js 的 AssetPicker）与素材库挑选（拍短剧「认角色」）共用同一套语义：
     · 普通点 = 选中 / 取消这一张（**不要求按 Ctrl**）
     · Shift 点 = 从上一次点过的那张连选一整段
     · 到上限当场拦下并说明原因（「已选满，先取消一个再选」），不是点下去没反应
     · 可见顺序变了（筛选 / 切档 / 翻页）→ 连选锚点作废，否则 Shift 会选到不相邻的一段
   条目身份用引用（Set），所以调用方要**复用同一批对象**；池子换了就 prune 一次。
   只管「选了哪些」，卡片长什么样、缩略图怎么加载都还是页面 / AssetPicker 自己的事。
   用法：
     const ps = PickSel({ limit: 8, onSync: paintSel, onNote: t => cnt.textContent = t });
     card.onclick = e => ps.click(visibleList, item, e.shiftKey);
     cnt.textContent = ps.countText();
   ========================================================================== */
window.PickSel = function PickSel(o) {
  const opt = o || {};
  const cap = Math.max(0, Number(opt.limit) || 0);        // 本次还能加几个（0 = 不限）
  const total = Math.max(0, Number(opt.total) || 0);      // 这个槽位一共收几个（只为把话说清楚）
  const multiple = opt.multiple !== false;
  const picked = new Set();
  let anchor = -1, sig = '';
  /* 锚点的「那一段顺序」签名：从列表开头一直签到锚点那一张为止。
     keyOf 可选：条目没有稳定 id 时用引用拼串没意义，交给调用方给键。 */
  const keysUpTo = (arr, i) => arr.slice(0, i >= 0 ? i + 1 : arr.length)
    .map((e, j) => (opt.keyOf ? opt.keyOf(e) : j)).join('|');
  const setAnchor = (arr, i) => { anchor = i; sig = keysUpTo(arr, i); };
  const sync = () => { if (opt.onSync) { try { opt.onSync(); } catch { /* 回调是调用方给的，抛错不该把下拉的交互带崩 */ } } };
  const note = t => { if (opt.onNote) { try { opt.onNote(t); } catch { /* 同上：提示回调抛错不影响浮层本身 */ } } };
  /* 外部（本地上传）把条目塞进**同一个** picked：点卡片与传文件必须是同一份选中，
     否则计数只数点过的那一边，「确定」交出去的也只有点过的那一批
     （症状就是「传了本地文件却加不进参考槽」）。上限判据仍只在这里一份。 */
  const addOne = e => {
    if (!e || picked.has(e)) return false;
    if (cap && picked.size >= cap) return false;
    picked.add(e);
    return true;
  };

  return {
    get size() { return picked.size; },
    has: e => picked.has(e),
    list: () => [...picked],
    clear() { picked.clear(); sync(); },
    /* 返回真正加进去的个数，差值就是被上限挡掉的（调用方照实说，别自己再编一套上限） */
    add: addOne,
    addMany(list) { let n = 0; for (const e of list || []) if (addOne(e)) n++; if (n) sync(); return n; },
    /* 列表重画：锚点之前那一段没变就留着，变了才作废。
「一次画 200 条、滚到底再追加 200 条」时前面顺序一个字没动 —— 作废的表现是
       Shift 连选忽然退成单选，用户以为连选坏了；而真换了筛选 / 档位、或者锚点那一张
       已经不在列表里时，这一串键必然跟着变，照样作废（那条「顺序变了锚点作废」守的就是这个）。 */
    reflow(order) {
      const arr = order || [];
      if (anchor >= 0 && keysUpTo(arr, anchor) === sig) return;
      setAnchor(arr, -1);
    },
    click(order, e, shift) {
      const arr = order || [];
      const idx = arr.indexOf(e);
      if (!multiple) { picked.clear(); picked.add(e); setAnchor(arr, idx); sync(); return; }
      if (shift && anchor >= 0 && idx >= 0) {
        const a = Math.min(anchor, idx), b = Math.max(anchor, idx);
        let overflow = 0;
        for (let i = a; i <= b; i++) {
          const it = arr[i];
          if (!it || picked.has(it)) continue;
          if (cap && picked.size >= cap) { overflow++; continue; }
          picked.add(it);
        }
        setAnchor(arr, idx);
        sync();
        if (overflow) note('这一段有 ' + (b - a + 1) + ' 个，已选满 ' + cap + ' 个，多的没选中');
        return;
      }
      setAnchor(arr, idx);
      if (picked.has(e)) picked.delete(e);
      else {
        if (cap && picked.size >= cap) { note('已选满 ' + cap + ' 个，先取消一个再选'); return; }
        picked.add(e);
      }
      sync();                       // 只改选中态，不重建卡片（否则缩略图又闪一次）
    },
    /* 池子变了（新到的一批把这一条并掉了）→ 选中跟着挪到留任的那一条上。
       没有这一步，「同一份文件换了个来路」就等于把用户已经点中的东西无声丢掉
       （选择器里收藏那一批先画、平台列表几秒后才到，正好撞上）。 */
    replace(oldE, newE) {
      if (!oldE || !picked.has(oldE)) return false;
      picked.delete(oldE);
      if (newE) picked.add(newE);
      sync();
      return true;
    },
    /* 池子变了（换筛选条件、刷新列表）→ 已经不在池里的选择要作废，别把幽灵条目交出去 */
    prune(keep) { [...picked].forEach(e => { if (!keep.has(e)) picked.delete(e); }); },
    countText() {
      const room = total && cap && total > cap ? (' / 还能加 ' + cap) : (cap ? ' / ' + cap : '');
      return cap ? ('已选 ' + picked.size + room)
        : (picked.size ? '已选 ' + picked.size + ' 个' : '');
    },
  };
};



/* ============================================================================
   Net —— 统一网络层（全站唯一的 fetch 出口）
     · 默认带超时（AbortController）：不会再有「按钮永久禁用、请求还挂着」的状态
     · 网络错误 / 5xx / 429 自动重试（退避）；4xx 不重试（参数错，重试也没用）
     · 非 JSON 响应给可读错误，而不是把 HTML 错误页当数据用
     · blob() 先判 r.ok —— 下载/取素材统一走它，不再把 404 页面存成 .mp4
   用法：
     await Net.json(url, { timeout: 8000, retry: 2 })
     const b = await Net.blob(url, { timeout: 120000 })
     await Net.save(b, 'xxx.mp4')          // 触发浏览器下载（自动回收 blob URL）
   ========================================================================== */


/* ============================================================================
   Toast —— 全站统一的轻提示（实现只在 web/ui/toast.js 那一份）
     Toast.receipt('已删掉 3 条')  数据真的变了：必定显示（安静档不能吞）
     Toast.ok('已保存') / Toast.err(e) / Toast.warn('…') / Toast.info('…')
     ok / info 归安静档（默认只复述状态的那种不弹），warn / err 与回执一律显示。
   ========================================================================== */


/* ============================================================================
   ErrBanner —— 顶部那条「出错了」横幅，全站只有一份（样式在 ui.css 的 #banner）
     ErrBanner.show(那句话的 html, 'err' | 'warn')
   为什么要收成公共这一份：以前只有导演台接了（<head> 里内联的 window.onerror +
   unhandledrejection 两段），工作台另写一份（把错误打进 #status 那一行小字），
   **其余八页什么都没接** —— 页面初始化是一条长链（注册表 → 能力 → 列表 → 渲染），
   任何一步抛错后面全都不跑，而界面上只剩「空白」；页面脚本的错误又只落在浏览器控制台，
   于是「打开就是空的」根本查不动。
   干净 profile 第一次进导演台就是撞上这一类（加载期竞态抛 TypeError），
   当时能看出来正是因为导演台有这条横幅。现在引了 ui.js 的页面自动都有，
   全局那两个错误监听器在 web/core/report.js（全站只装一次，页面里不要再写第二份），
   这一层只留 show()：谁都可以调它，横幅本身仍然只有这一处。
   资源加载失败（图片 / 视频 404）故意**不**报：那多半是过期签名外链，
   公共层为它准备了回退与「已丢失」角标（assetlib.js 的 AssetLocal），
   混进这条横幅只会把真错误淹掉。
   ========================================================================== */
(function () {
  const pending = [];
  let feedbackBox = null, feedbackDialog = null;
  function feedbackHost() {
    if (!feedbackBox) {
      feedbackBox = document.createElement('div');
      feedbackBox.className = 'toast-box';
      feedbackBox.popover = 'manual';
    }
    const dialog = Array.from(document.querySelectorAll('dialog:modal')).at(-1) || null;
    if (feedbackDialog !== dialog) {
      if (feedbackDialog) feedbackDialog.removeEventListener('close', feedbackHost);
      feedbackDialog = dialog;
      if (dialog) dialog.addEventListener('close', feedbackHost);
    }
    const parent = dialog || document.body;
    if (feedbackBox.matches(':popover-open')) feedbackBox.hidePopover();
    if (feedbackBox.parentNode !== parent) parent.appendChild(feedbackBox);
    if (feedbackBox.showPopover && !feedbackBox.matches(':popover-open')) feedbackBox.showPopover();
    return feedbackBox;
  }
  window.UiFeedback = {
    mount(el) {
      const host = feedbackHost();
      host.appendChild(el);
      return host;
    },
  };
  function hostEl() {
    const old = document.getElementById('banner');
    if (old) return old;                     // 页面自己写了标记就用那一个（导演台）
    const d = document.createElement('div');
    d.id = 'banner';
    d.hidden = true;
    document.body.insertBefore(d, document.body.firstChild);
    return d;
  }
  window.ErrBanner = {
    show(html, kind) {
      const msg = String(html == null ? '' : html).trim();
      if (!msg) return;                       // 空调用不许顺手收起已经在亮着的错误
      const put = () => {
        const b = hostEl();
        b.hidden = false;
        b.className = kind === 'warn' ? 'warn' : 'err';
        b.innerHTML = '<span class="msg"></span><button type="button" class="bx" title="关闭">' + window.icon('close', 11) + '</button>';
        b.querySelector('.msg').innerHTML = window.sanitizeHTML(msg);
        b.setAttribute('role', 'alert');
        window.UiFeedback.mount(b);
        b.querySelector('.bx').onclick = () => { b.hidden = true; b.innerHTML = ''; };
      };
      if (document.body) put(); else pending.push(put);   // body 还没开始排时就先攒着
    },
  };
  if (document.addEventListener) {
    document.addEventListener('DOMContentLoaded', () => { while (pending.length) pending.shift()(); }, { once: true });
  }
  /* window.error / unhandledrejection 这两个监听器不在这里了：
     横幅只负责「显示」，「显示 + 进代理那本账」由 web/core/report.js 那一份统一装。
     这一层只留 show()，谁都可以调，但它自己不再听全局错误。 */
})();

/* ============================================================================
   Store —— 带上限的本地存储（各页面历史记录统一走它）
     · 唯一格式：信封 { data: 值, ts: 写入时间 }（ts 给数据文件对账比新旧用）
     · 写入失败（配额满 / 隐私模式）会**返回错误并提示**，不再静默丢数据
   用法：
     const list = Store.read('img_hist', []);
     Store.write('img_hist', list, { cap: 200, label: '图片历史' });
   ========================================================================== */


/* ============================================================================
   Kv —— IndexedDB 的唯一一份「开库 + 事务」实现
   ---------------------------------------------------------------------------
   以前每个用 IndexedDB 的地方各写一份：导演台一份（最完整，带缺仓库补建与版本让路）、
   设置页、资产库页、收藏与缩略图缓存各各写了一份。
   重复的代价不只是长：
     · 连接不共用 —— 导演台每 3 秒存一次工作区，自己那份连接池一路堆积；
     · 「库存在但没有仓库」的补建只有导演台那份有，别的库一旦被不带版本的
       open 凭空建成 v1 空壳，任何 transaction 都抛 "object stores was not found"；
     · 失败缓存不一致 —— 有的把失败的 Promise 缓存住，隐私模式下永远写不进去。
   所以：连接按库名缓存在这里，读写只有这一套。
   用法：页面与模块都走登记表 —— Kv.at('ws').get(key)、Kv.at('blobs').put(key, val)，
   名字见下面的 TARGETS（ws / fav / blobs / thumbs）；一次事务里混着写多条用
   Kv.at(名字).tx(mode, fn)，整表键值对（备份/恢复）用 Kv.at(名字).entries()。
   底层的 Kv.get/put/del/entries(db, store, …) 只留给登记表自己与 DataSync 遍历用，
   别在页面里抄库/表字符串。
   ========================================================================== */


/* ============================================================================
   SbBal —— 侧栏「账户余额」显示哪几个接口的余额（设置页勾选，侧栏现读）
   ---------------------------------------------------------------------------
   存的是**隐藏**名单而不是显示名单：这样新接入的平台默认就会出现在侧栏，
   不用回到设置页再勾一次。读写只有这一份实现（设置页跑在 iframe 里、侧栏在外壳里，
   两边靠 storage 事件联动，所以必须共用键名与结构）。
   ========================================================================== */
(function () {
  const KEY = 'sb_bal_show';
  const LABEL = '侧栏余额显示设置';
  window.SbBal = {
    KEY,
    off() { return (window.Store && Store.read(KEY, {}, { label: LABEL }) || {}).off || []; },
    isOff(kid) { return this.off().indexOf(kid) >= 0; },
    /* 一次写整份名单（设置页那一排「侧栏余额」勾选走这里：勾一次就把整份名单落盘）
       —— 没有「单个切一下」的入口，勾选一律走这份名单，避免两条写入路径打架。 */
    setList(list) {
      const off = [...new Set((list || []).map(String).filter(Boolean))];
      const r = Store.write(KEY, { off }, { label: LABEL });
      return { off, ok: !r || r.ok !== false };
    },
    /* 名单里会攒下**已经不存在**的 kid：平台下架、registry 改名、keyId 改了，
       或者当初手动改过 localStorage。清掉它们，名单才不会越滚越长、也免得以后
       「同 id 复现」时莫名其妙被藏起来。只有真有陈旧项时才写盘（避免每次刷新都动 .data/）。 */
    prune(kids) {
      const keep = new Set((kids || []).map(String));
      const cur = this.off().map(String);
      const next = cur.filter(k => keep.has(k));
      if (next.length === cur.length) return 0;
      Store.write(KEY, { off: next }, { label: LABEL });
      return cur.length - next.length;
    },
    /* 按勾选过滤余额行（rows 里每条要带 kid = registry 的 keyId） */
    filter(rows) { const s = new Set(this.off()); return (rows || []).filter(r => !s.has(r.kid)); },
  };
})();

/* 「哪几个页面有列表分页设置」只这一份：设置页渲染那张表，AI 助手校验 page_mode_ / page_size_ 的页面名
   都从这里现取。以前它在 settings.html 的闭包里，助手那一侧要拦一个错键名就只能再抄一份键名表。
   新增页面时把它加进来（和 web/core/routes.js 的 pages 一起改）。 */
window.PAGE_TARGETS = {
  rows: [
    /* 三个工作台合并成 studio.html 之后只有一行：类型在页面里切，分页是整个右栏一起翻 */
    { key: 'studio', name: '工作台', defMode: 'more', defSize: 24 },
    { key: 'assets', name: '资产库', defMode: 'more', defSize: 24 },
    { key: 'favorites', name: '我的收藏', defMode: 'page', defSize: 24 },
    { key: 'chars', name: '素材库', defMode: 'page', defSize: 18 },
  ],
  /* 每页条数的可填区间与「显示方式」的取值：设置页的输入框与助手的校验共用这一组数 */
  size: { min: 1, max: 100 },
  modes: ['page', 'more'],
};

/* 「这一页现在到底怎么翻 / 一页几条」的读法只在这一处。
   以前四个工作台页面各抄一遍「取存储 || 退回默认档」，兜底那个数还各自写死（24 / 18 / 12），
   设置页那张表与 AI 助手的读数又各抄一遍 —— 于是「素材库默认 18 条」这件事在六个地方有六种说法，
   改哪一页的默认档都得挨个文件找。默认档一律现读上面那张表；存储里是坏值就退回默认档。 */
function pageRowOf(k) {
  const t = window.PAGE_TARGETS || { rows: [] };
  return (t.rows || []).find(r => r.key === k) || {};
}
function pageLS(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
window.pageModeOf = k => {
  const t = window.PAGE_TARGETS || {};
  const md = t.modes || ['page', 'more'], v = pageLS('page_mode_' + k);
  return md.indexOf(v) >= 0 ? v : (pageRowOf(k).defMode || md[0]);
};
window.pageSizeOf = k => {
  const sz = (window.PAGE_TARGETS || {}).size || { min: 1, max: 100 };
  const n = Number(pageLS('page_size_' + k));
  /* 上下都要夹：以前只夹下限，localStorage 里一个 9999（手改 / 旧版本写坏）
     会让一页画几千张卡片；设置页的输入框本来也只许填到 max。 */
  const v = Math.floor(Math.max(sz.min || 1, n || pageRowOf(k).defSize || sz.min || 1));
  return sz.max ? Math.min(sz.max, v) : v;
};

/* 「界面偏好有哪几项」只这一份：设置页按它渲染那几张卡，AI 助手按它列可改白名单，
   侧栏 / 资产库 / 收藏页读写的是同一批键。取值也写在这里 —— 每一页的档位名不一样
   （资产库 card/compact，收藏 list/compact），让页面自己猜就会写进那一页根本不认的值。
   `group` 点名一项归哪张卡（以前全画进「外观与界面」，「产物自动存本机」也混在里面）；
   `keep:1` = 「恢复默认」不清这一项。

   一项设置的「待遇」也全在这一张表的三节里现取，不再各抄一份名单：设置页的渲染与写盘、
   DataSync 的同步名单、设置导出与恢复默认、助手可改白名单都问下面那几个派生读法
   （syncOf / exportOf / keepOf / assistOf）。三节是：
     · rows     —— 界面偏好（上面这批），默认同步 / 进导出 / 助手可改；
     · setRows  —— 设置页「一行一个控件」的普通设置（网络 / 产物存放 / 助手 / 润色），
                   默认进设置导出、不进云同步、助手默认不能改；
     · families —— 不是「一行一个控件」、但同步 / 导出 / 恢复默认 / 助手白名单要认得出的键族
                   （数据本体、供应商与型号、分页、导演台与工作台的界面状态、缓存），
                   三项默认都是「不动数据」，要动就逐条写。
   一个键的待遇 = **先认它落在哪一节，再套那一节的默认值，最后才看条目上写着的显式标记** ——
   顺序反过来的话，一条精确键会被后面宽前缀那一族的默认值截走（ai_chat_off 是界面开关要进导出，
   而 ai_chat_ 那一族整体是「本机的事」不进）。 */
/* 展示样式的档位名只在这里点一次名（2026-10 从 7 处收成 1 处）：这一对名字以前散在
   三页各自的 `views:`、这里三行 `opts:` 与 workbench.js 的兜底默认档里，漏改哪一处都不报错，
   而 `opts` 与页面认的取值不一致时，助手按设置页写进去的值那一页根本不认。
   图标几何不进这里（那是 workbench.js 那一层的事），这里只管「有几档、每档叫什么」。 */
window.VIEW_MODES = [['list', '列表'], ['compact', '紧凑']];

window.UI_PREFS = {
  /* 卡内的小节。设置页按它分小节渲染，助手那边拿同一个词当前缀。 */
  groups: [
    { id: 'look', name: '界面本身' },
    { id: 'list', name: '列表默认摆法' },
    { id: 'store', name: '产物存哪、读哪' },
  ],
  rows: [
    { key: 'dir_palette', group: 'look', name: '主题配色', kind: 'seg', def: 'ocean', keep: 1, swatches: 1,
      opts: [['ocean', '海洋'], ['teal', '青碧'], ['berry', '莓果'], ['amber', '琥珀']] },
    { key: 'dir_theme', group: 'look', name: '日间 / 夜间', kind: 'seg', def: 'system', keep: 1,
      opts: [['light', '浅色'], ['dark', '深色'], ['system', '跟随系统']] },
    { key: 'sb_open', group: 'look', name: '侧栏默认展开', kind: 'bool', keep: 1 },
    { key: 'sk_quiet_ok', group: 'look', name: '操作成功也给一声提示', kind: 'bool' },
    { key: 'dir_asset_view', group: 'list', name: '资产库', kind: 'seg', def: 'list', keep: 1,
      opts: window.VIEW_MODES },
    { key: 'dir_fav_view', group: 'list', name: '我的收藏', kind: 'seg', def: 'list', keep: 1,
      opts: window.VIEW_MODES },
    /* 这一档只管「历史产物 / 列表里的云端条目要不要补齐」：**导演台刚生成的**
       产物一律存本机，不受它管（见 local.js 的 mustSave）。名字写清边界，免得关掉开关
       的人以为新生成的片子也不会落盘。工作台产物不走 mustSave —— 那边仍听这一档。 */
    { key: 'sk_media_local', group: 'store', name: '历史产物自动存本机', kind: 'seg', def: 'on', keep: 1,
      opts: [['on', '开'], ['off', '关']] },
    { key: 'sk_media_prefer', group: 'store', name: '优先用本机文件', kind: 'seg', def: 'on', keep: 1,
      opts: [['on', '开'], ['off', '关']] },
    /* 第三档依附前两档：不存本机就永远没有本机副本，不优先读本机就谈不上「只看本机」，
       所以它只在两者都开着时才画出来（`needs` 由设置页渲染处现判），
       而**真生效**的判据在 assetlib.js 的 AssetLocal.localOnly —— 页面不许自己再拼一次「三个开关都开着」。
       键名刻意不叫 sk_media_local_only：这一族只认精确键（上面那一行与 setRows 里那两条），
       形似的名字不会自动继承待遇 —— 想加一档就在这张表里写清楚。 */
    { key: 'sk_media_badge', group: 'store', name: '卡片显示「本机 / 云端」标识', kind: 'seg', def: 'on', keep: 1,
      opts: [['on', '显示'], ['off', '不显示']] },
    { key: 'sk_media_cloud_hide', group: 'store', name: '不显示云端任务', kind: 'bool', keep: 1,
      needs: ['sk_media_local', 'sk_media_prefer'] },
    /* 参考素材选进槽位时超过平台声明的上限：图片在本机先压到装得下（尽量无损），
       视频 / 音频压不动，就地提示。措辞与判据同一份在 asset-transfer.js 的 fitSlot。 */
    { key: 'sk_auto_compress', group: 'store', name: '素材超限自动压缩', kind: 'seg', def: 'on', keep: 1,
      opts: [['on', '开'], ['off', '关']] },
  ],
  /* 设置页「一行一个控件」的那批：kind 只有 num / check / sel 三档。
     num 行的存储键在 `num` 上（三个网络数字的键名与区间由 Net.NUMS 管），其余行在 `key` 上；
     check 行的三态写盘规则：on / off 各存什么值，null = 删键，def = 键不存在时算不算勾上。
     `keep:1` 与 rows 同义。 */
  setRows: [
    { card: 'net', kind: 'num', name: 'timeout', num: 'sk_net_timeout', label: '请求超时', unit: '秒', sync: 1 },
    { card: 'net', kind: 'num', name: 'retry', num: 'sk_net_retry', label: '失败重试', unit: '次', sync: 1 },
    { card: 'net', kind: 'num', name: 'poll', num: 'sk_poll_sec', label: '任务刷新间隔', unit: '秒', sync: 1 },
    /* 产物存放：历史补齐的边界与左栏两块开关。库根位置不在这里 —— 那是代理读的配置，
       由「本机资产库」那一卡直接写 `sk_local_dir`。补存边界跟着数据文件走：
       它是「存哪」的一部分，换台机器还该照这个口径补。 */
    { card: 'store', kind: 'sel', key: 'sk_media_local_scope', label: '历史产物补存哪一档', def: 'all', keep: 1, sync: 1,
      opts: [['all', '连历史一起补齐（推荐）'], ['new', '只补开启之后生成的']] },
    { card: 'store', kind: 'check', key: 'sb_bal_on', label: '左栏显示余额', on: '1', off: '0', def: true, keep: 1 },
    { card: 'store', kind: 'check', key: 'sb_mirror_on', label: '左栏显示本机产物', on: '1', off: '0', def: true, keep: 1 },
    /* AI 助手：四颗开关（after: 'notice' 在通知那一行追加「现在授权」与授权状态说明）。
       这一批不同步：执行前不确认、边缘吸附、系统通知授权都是**这台机器**的事。 */
    { card: 'assistant', kind: 'check', key: 'ai_chat_off', label: '启用 AI 助手', on: null, off: '1', def: true, keep: 1 },
    { card: 'assistant', kind: 'check', key: 'ai_chat_auto', label: '执行前不确认', on: '1', off: null, def: false },
    { card: 'assistant', kind: 'check', key: 'ai_chat_snap', label: '悬浮球拖到边上时吸住', on: null, off: '0', def: true },
    { card: 'assistant', kind: 'check', key: 'ai_chat_notice', label: '任务出结果时系统通知', on: '1', off: null, def: false, after: 'notice' },
    /* 引用发给助手时带哪些字段（默认全带）。
       ⚠ 它只裁**给助手看的那份清单**（refBlock）—— 工具侧（asset_open 按序号取）读的是这一轮
          真正发出去的那份完整记录，所以裁了清单，助手照样能按序号把字节取回来。
          你拖进来的东西、输入框里的高亮、消息下方那排记录，一样都不受影响。 */
    { card: 'assistant', kind: 'sel', key: 'ai_chat_ref_send', label: '引用发给助手时带哪些', def: 'all',
      opts: [['all', '全带（推荐）'],
             ['image', '只带地址'],
             ['task', '只带任务号'],
             ['asset', '只带资产号'],
             ['name', '只带名字与类型']] },
    /* 润色行为（导演台的拆分镜 / 改分镜反问也读这一档）：它是生成规矩，换台机器照旧。 */
    { card: 'polish', kind: 'sel', key: 'sk_polish_ask', label: 'AI 动手前要不要先反问', def: 'ai',
      sync: 1, assist: 1, aName: 'AI 润色前是否反问', aSay: 'ai = 由文字 AI 自己判断要不要先问要点',
      opts: [['ai', 'AI 判断（推荐）'], ['on', '强制先问'], ['off', '从不问']] },
  ],
  /* 键族：一类键的待遇。`key` 是精确键，`suffix` / `prefix` 是两头认；
     同一档里精确键优先，前缀取**最长**的那一条（sk_model_meta_ 因此压过 sk_model_）。
     这一节点名的键不进设置页渲染 —— 它们不是「一行一个控件」的设置，
     但同步 / 导出 / 恢复默认 / 助手白名单要认得出它们。要动的待遇都写在条目上。 */
  families: [
    /* —— 数据本体（跟着 .data 走，不进设置导出：换机器要接着用，但不是「设置」） ——
       char_lib 的键名由 drama_chars 改来（拍短剧页删掉后旧前缀名不副实）。旧名**刻意不进声明**：
       进了就意味着「服务器上有一份也要拉回来」，而键名迁移正是要把那份删掉的 —— 留着会让一次
       失败的 DELETE（代理不在 / 超时）变成「下次 boot 又拉回来」，每次开页面重复一遍拉回 / 删掉。 */
    { key: 'char_lib', sync: 1 },
    { key: 'char_groups', sync: 1 },
    /* 素材库那一页的设置（音色怎么定、候选张数…）跟着数据文件走，也进设置导出；
       助手能改的那几项在 chars.js 的 Chars.SET（键都在这条前缀下），所以带上 chars 档，
       由调用方拿 assistDynamic('chars') 判完再拼清单。 */
    { prefix: 'char_', sync: 1, export: 1, assist: 'chars' },
    { key: 'fav_items', sync: 1 },
    { key: 'audio_tasks', sync: 1 },
    { key: 'ai_usage', sync: 1 },
    { key: 'sparkcine_gallery', sync: 1 },
    /* 对话记录：换浏览器还想接着问，所以跟着 .data 走；它不是「设置」，不进导出。
       固定右栏那一档是用户调出来的界面，进导出也认同步。
       下面那一条前缀把助手自己那一族的**本机状态**整族挡在外面：
       附件身份（files）、悬浮球坐标（xy）、抽屉宽高（w / h）、未看提醒（watch）、
       素材引用清单（refs）都只对这台机器有意义 —— 同步过去只会指向另一台上不存在的本机号。 */
    { key: 'ai_chat', sync: 1 },
    { key: 'ai_chat_dock', sync: 1, export: 1 },
    { prefix: 'ai_chat_', sync: 0, export: 0 },

    /* —— 供应商与型号 —— */
    /* 密钥只在本机与 .data 之间走：换机器同步得过去，设置导出默认不带（导出时另问一次） */
    { prefix: 'sk_key_', sync: 1, export: 1, secret: 1 },
    { prefix: 'sk_base_', sync: 1, export: 1 },
    /* 型号面板的本机草稿（哪个型号被手动关掉 / 拉取过）：按机器重建，不跟着走.
       （这一条是前缀，压过下面 sk_model_ 那一条：最长前缀先认。） */
    { prefix: 'sk_model_meta_', sync: 0, export: 0 },
    /* 每一家当前用哪个型号（含 sk_model_prefs 那份型号偏好）：换台机器要重选一遍，跟着走 */
    { prefix: 'sk_model_', sync: 1, export: 1, assist: 'model' },
    /* 导演台关键帧估算的生成规矩与参数草稿（sk_kf_model / sk_kf_params / sk_kf_adv_closed）：
       与 sk_polish_ 同一类「生成规矩，换台机器照旧」。 */
    { prefix: 'sk_kf_', sync: 1, export: 1 },
    /* 停用的平台（sk_off_<家>）：换机器照样不想看见它们 */
    { prefix: 'sk_off_', sync: 1, export: 1 },
    { key: 'sk_text_prov', sync: 1, export: 1 },
    /* 旧键：v13 起已并进 sk_model_prefs（型号偏好那一份）。这一条**先留着**——
       迁移是把旧键删掉的，键不在这份声明里就轮不到同步，那次删除不会镜像到 .data/，
       旧文件留在服务器上，下次对账又把它拉回来。 */
    { prefix: 'sk_text_models_', sync: 1, export: 1 },
    { key: 'sk_text_vision', sync: 1, export: 1, assist: 1,
      aName: '文字 AI 识图', aVals: ['auto', 'on', 'off'],
      aSay: 'auto = 先看接口字段再看平台声明；按型号名猜是禁止的' },
    { key: 'sk_text_audio', sync: 1, export: 1, assist: 1,
      aName: '文字 AI 听声音', aVals: ['auto', 'on', 'off'],
      aSay: 'auto = 先看接口字段再看平台声明' },
    { key: 'sk_text_video', sync: 1, export: 1, assist: 1,
      aName: '文字 AI 看视频', aVals: ['auto', 'on', 'off'],
      aSay: 'auto = 先看接口字段再看平台声明' },
    { prefix: 'sk_polish_', sync: 1, export: 1 },
    /* 网络与刷新：sk_net_timeout / sk_net_retry 在这一族里（sk_poll_sec 在 setRows） */
    { prefix: 'sk_net_', sync: 1, export: 1 },
    /* 导演台「这一家的高级参数面板关着」这类本机界面状态：进导出，不跟云同步 */
    { prefix: 'sk_dir_', sync: 0, export: 1 },
    /* 本机资产库根：代理要读的那一份（恢复默认也不清） */
    { key: 'sk_local_dir', sync: 1, export: 1, keep: 1 },
    /* 自定义供应商登记（一份 JSON 数组）：代理读它的镜像 .data/sk_custom.json 合并进 /registry，
       必须跟着数据文件走才能换机器还在。清单里只有「照哪一家的形状 + 地址 + 型号 id」，
       密钥仍按 keyId 存 sk_key_<id>，同步这一份不会把凭据带出去。 */
    { key: 'sk_custom', sync: 1, export: 1 },
    /* 「只补开启之后生成的」那个起点时刻：跟 scope 一起走，否则换台机器一拉就整批补。
       它是游标不是设置，不进设置导出。 */
    { key: 'sk_media_local_since', sync: 1 },
    /* 云同步三格与两个附带开关：只在本机（页面填了就压过 .env，换机器带过去等于替人做主），
       也不进导出。地址 / 账号 / 密码算凭据，导出时不带。 */
    { key: 'sk_cloud_url', secret: 1 },
    { key: 'sk_cloud_user', secret: 1 },
    { key: 'sk_cloud_pass', secret: 1 },
    { key: 'sk_cloud_keys' },
    { key: 'sk_cloud_prompts' },

    /* —— 分页与分栏 —— */
    { prefix: 'page_mode_', sync: 1, export: 1, assist: 'page' },
    { prefix: 'page_size_', sync: 1, export: 1, assist: 'page' },
    /* 导演台 / 工作台 / 素材库调出来的界面状态：进导出，不跟云同步（窗口尺寸各台不一样）。
       下面两条精确键要先于 dir_ 那一族被认出来：dock_h 是写错变量名留下的死值、
       ws_unload 是整个工作区的救生包 —— 两个都不算设置，导出也不带。 */
    { key: 'dir_dock_h', sync: 0, export: 0 },
    { key: 'dir_ws_unload', sync: 0, export: 0 },
    { key: 'dir_split', sync: 1, export: 1 },
    { key: 'dir_dock', sync: 1, export: 1 },
    { key: 'dir_cand_expand', sync: 1, export: 1 },
    { key: 'dir_muted', sync: 1, export: 1 },
    /* 整族兜底（导演台 / 工作台 / 素材库各自的界面状态）。dir_img / dir_video / dir_audio /
       dir_render 是**本机磁盘路径**，换台机器就不成立，所以整族只进导出、不跟云同步。 */
    { prefix: 'dir_', sync: 0, export: 1 },
    { key: 'wb_split', sync: 1, export: 1 },
    { key: 'sb_bal_show', sync: 1, export: 1 },
    /* 首屏 / 列表缓存：随时能重建，既不进同步也不进导出 */
    { suffix: '_cache_v1', sync: 0, export: 0 },
  ],
  /* 三节的默认待遇（条目上写了显式标记就以条目为准）。 */
  sections: {
    rows: { sync: 1, export: 1, assist: 1 },
    setRows: { sync: 0, export: 1, assist: 0 },
    families: { sync: 0, export: 0, assist: 0 },
  },
  /* 一个键落在哪一节：返回 { d: 声明那一行, s: 节名 }，认不出返回 null。
     顺序 = rows 精确 → setRows 精确 → families 精确 → families 后缀 → families 最长前缀。 */
  markOf(k) {
    if (!k) return null;
    const r = (this.rows || []).find(x => x.key === k);
    if (r) return { d: r, s: 'rows' };
    const s = (this.setRows || []).find(x => (x.key || x.num) === k);
    if (s) return { d: s, s: 'setRows' };
    const fams = this.families || [];
    const exact = fams.find(x => x.key && x.key === k);
    if (exact) return { d: exact, s: 'families' };
    const suf = fams.find(x => x.suffix && k.endsWith(x.suffix));
    if (suf) return { d: suf, s: 'families' };
    let best = null;
    for (const f of fams) {
      if (f.prefix && k.startsWith(f.prefix) && (!best || f.prefix.length > best.prefix.length)) best = f;
    }
    return best ? { d: best, s: 'families' } : null;
  },
  /* 某一项待遇（sync / export / keep / secret / assist）：条目上写了显式标记就用它，
     否则套那一节的默认值；认不出的键一律 false（不说「能动」）。 */
  flagOf(k, name) {
    const m = this.markOf(k);
    if (!m) return false;
    const v = m.d[name];
    if (v != null) return v !== 0 && v !== false && v !== '0';
    return !!((this.sections || {})[m.s] || {})[name];
  },
  syncOf(k) { return this.flagOf(k, 'sync'); },
  exportOf(k) { return this.flagOf(k, 'export'); },
  keepOf(k) { return this.flagOf(k, 'keep'); },
  /* 导出设置时「含密钥」那一次确认读它：这里只标哪些键算凭据。 */
  secretOf(k) { return this.flagOf(k, 'secret'); },
  assistOf(k) { return this.flagOf(k, 'assist'); },
  /* 助手可改的静态那部分：名 / 取值 / 说都从声明现拼。动态三族（分页 / 素材库设置 / 各家型号）
     要等清单，由调用方拿 assistDynamic 判完再拼，不在这里假装有形状。 */
  assistSpecs() {
    const out = {};
    const addSpec = (d, section) => {
      const key = d.key || d.num;
      if (!key || !this.flagOf(key, 'assist')) return;
      if (d.assist === 'page' || d.assist === 'chars' || d.assist === 'model') return;
      const name = d.aName || (section === 'rows' ? this.groupName(d.group) + ' · ' + d.name : d.label);
      const opts = d.opts || [];
      const ofOpts = opts.map(o => o[0] + ' = ' + o[1]).join('；');
      if (d.kind === 'num') {
        out[key] = { 名: name, 数值: true,
          说: (d.unit ? '单位是' + d.unit + '，' : '') + '要大于 0。' + (d.hint || '') };
      } else if (d.kind === 'bool' || d.kind === 'check') {
        out[key] = { 名: name, 取值: ['1', '0'], 说: '1 = 开启，0 = 关掉。' + (d.hint || '') };
      } else {
        out[key] = { 名: name, 取值: d.aVals || opts.map(o => o[0]),
          说: (d.aSay ? d.aSay + (ofOpts ? '。' + ofOpts : '') : ofOpts) };
      }
    };
    (this.rows || []).forEach(d => addSpec(d, 'rows'));
    (this.setRows || []).forEach(d => addSpec(d, 'setRows'));
    (this.families || []).forEach(d => addSpec(d, 'families'));
    return out;
  },
  /* 助手白名单里那几族要等清单的：分页表 / 素材库设置 / 各家当前型号。
     声明在、才去取那一份清单 —— 声明撤掉之后助手就不能改，不会「页面没了它还认」。 */
  assistDynamic(group) {
    return (this.families || []).some(f => f.assist === group);
  },
  /* 这一项现在是不是「开着」：seg 的关档存的是 'off'，bool 的关是根本没这个键（或空值）。
     只有这一份读法，设置页判「该不该画」与别处判「生效没」都走它，别各自 getItem 一遍。 */
  isOn(k) {
    const r = (this.rows || []).find(x => x.key === k);
    if (!r) return false;
    let v = null;
    try { v = localStorage.getItem(k); } catch (e) { return r.kind === 'bool' ? !!r.def : r.def !== 'off'; }
    if (r.kind === 'bool') return v == null ? (r.def === true || r.def === '1') : (v !== '' && v !== '0');
    return (v == null ? (r.def != null ? r.def : '') : v) !== 'off';
  },
  /* 这一行现在画不画（needs 点名的那几项全开着才画）。 */
  visible(r) {
    const need = (r && r.needs) || [];
    return !need.length || need.every(k => this.isOn(k));
  },
  /* 某一组的显示名（助手取名时用）。认不出 group 的一律算「界面」，与旧口径一致。 */
  groupName(id) {
    const g = (this.groups || []).find(x => x.id === id);
    return (g && g.name) || '界面';
  },
  /* 界面偏好那 10 个键名（设置页渲染与旧调用点用）；keepKeys() 是「恢复默认不清」那份，
     三节里写了 keep:1 的都算。 */
  keys() { return (this.rows || []).map(r => r.key); },
  keepKeys() {
    const out = [];
    const pickKeep = d => { if (d && d.keep && d.key && out.indexOf(d.key) < 0) out.push(d.key); };
    (this.rows || []).forEach(pickKeep);
    (this.setRows || []).forEach(pickKeep);
    (this.families || []).forEach(pickKeep);
    return out;
  },
};

/* ============================================================================
   DataSync —— 与本地代理的数据文件同步（方案 A：把浏览器私有数据变成磁盘上的普通文件）
   ---------------------------------------------------------------------------
   为什么要有它：localStorage / IndexedDB 是「浏览器私有且随时可能被清掉」的 —— 清一次浏览器数据、
   换浏览器、开无痕，工作区和设置就没了。这里把业务数据同时写一份到项目目录 .data/ 下的 JSON 文件，
   于是它看得见、能备份、也能被云盘或 /cloud 同步。
     · mirror(key, body)  写完 localStorage 后顺带写一份到服务器（提前 800ms 合并突发写）
     · boot()             启动时和服务器比时间戳：谁新用谁（服务器新 → 覆盖本地并刷新一次）；
                          本地有而服务器没有（首次启用）也会补传上去
     · pushAll()/pullAll()  手动全量推/拉（设置页按钮与云同步前用）
   ========================================================================== */


/* ============================================================================
   键改名 —— 一次性，把「功能改了、键名还留着旧前缀」的那批搬过去
   ---------------------------------------------------------------------------
   2026-10 拍短剧页删除之后，素材库那一族键名里的 drama_ / dr_ 已经名不副实：
   短剧没了，键还在（而且是**用户本机已有的数据** —— 几百条素材、改过的提示词）。
   这里把它们搬成 char_ 前缀。

   三条纪律（每一条都对应踩过或预判过的坑）：
     ① **按原始字符串搬，不重新序列化**。这一族键的形状**不统一**：
        char_lib / char_* 走 `Store`，存的是 `{data, ts}` 信封；
        `sk_polish_*` 是设置页直接 setItem 的**裸值**。
        getItem → setItem(同一个串) 两种都原样过去；重新 JSON.stringify 一遍，
        裸值那份必被包成信封，于是 `prompt()` 读出来是 `{"data":"……"}` 这种源码。
     ② **新键已经有值就不搬**（以新键为准）。万一是另一台机器同步回来的陈旧值，
        拿它覆盖本机刚填的那份就是倒退 —— 与 `ModelPrefs.migrate()` 同一立场。
     ③ **`.data/` 里那份镜像要显式删**，不能只 removeItem：旧键已经不在同步名单里了（UI_PREFS.syncOf 判 false），
        存储钩子不认它，服务器上那份会留下来；下一次 boot 看见「服务器有、本地没有」
        就把它拉回 localStorage，于是每次开页面重复一遍「拉回来 / 删掉」。
        这就是下面 DELETE 用 `?nobak=1` 的原因（同 sweepLegacyKeys）：
        这几个键是「已经换过名、宣告作废」的，留 .bak 只会让备份清单里永远挂着旧键名。

   排在 `DataSync.boot()` **之后** —— 理由见上面 afterSynced 那段注释。
   ========================================================================== */
const KEY_RENAME = {
  /* 素材库本体（几百条角色 / 场景 / 道具）—— 唯一一份不能丢的 */
  'drama_chars': 'char_lib',
  /* 素材库那一页的设置项 */
  'dr_tts_mode': 'char_tts_mode',
  'dr_cand_n': 'char_cand_n',
};
async function migrateRenamedKeys() {
  if (!window.Store || !Store.available) return [];
  const moved = [];
  for (const [from, to] of Object.entries(KEY_RENAME)) {
    let raw = null;
    try { raw = localStorage.getItem(from); } catch { continue; }
    if (raw == null) continue;
    /* ② 新键已有值 → 以新键为准，不搬 */
    let cur = null;
    cur = window.LS.get(to);   // LS 把「读不到」统一变成 null，这一层不需要 try
    if (cur == null) {
      try { localStorage.setItem(to, raw); } catch (e) { console.warn('[Store] 键改名失败 ' + from + ' → ' + to, e); continue; }
    }
    /* ① 搬的是原始字符串，形状原样过去；搬过就删旧键（搬失败上面已经 continue 了） */
    window.LS.del(from);
    /* ③ 服务器上那份也要删（见上面那段注释：旧键已不在同步名单里，钩子不会替你发） */
    try { await Net.fetch('/data/' + encodeURIComponent(from) + '?nobak=1', { method: 'DELETE', timeout: 8000, retry: 0 }); } catch (e) { /* 服务器上那份删不掉只留一份旧数据，本机改名照旧生效 */ }
    moved.push(from + ' → ' + to);
  }
  if (moved.length) console.info('[Store] 改了几个键名：' + moved.join('、'));
  return moved;
}

/* ============================================================================
   旧键清理 —— 一次性，删掉「功能已经改了、键却还留着」的那批
   ---------------------------------------------------------------------------
   这些键**现在没有任何一处代码在读**了。留着不只是占地方：① 每次同步都要带着它们跑一趟；
   ② 整包备份 / 云同步会把它们一起带走，换台机器又是一份死数据；③ 让人以为
   「这些设置还在管用」，去改一个改了也没人看的地方。
   每一项为什么作废都写在后面 —— 以后再删掉一个功能，照着加一行，别让它再攒起来：
     · page_mode_image / page_mode_video / page_mode_audio 与 page_size_ 同名三项 ——
       2026-10 三个工作台合并进 studio.html，分页只剩 page_mode_studio / page_size_studio
       （一张表在 window.PAGE_TARGETS，studio.html 那句注释写的就是「不再沿用其中任何一份」）。
     · sk_text_provider —— 2026-10 独立的「文字 AI 模型与识图」那张卡删了，
       供应方 / 型号 / 识图并进了「文字」那一档的每一家卡里。
     · video_tasks —— 视频台的卡片改成从接口取，本机不再留任务副本。
       **audio_tasks 还在用**（workbench.js 的历史仓），别顺手一起删。
     · dir_studio_sort / dir_asset_sort / dir_fav_sort / dir_char_sort —— 2026-10 把四页
       （工作台右栏 / 资产库 / 收藏 / 素材库）那一排排序芯片全去掉了，公共的 window.SortBy
       也整块删除：那是个纯显示偏好，换台机器要重配，而「找最早的那一张」在资产库有日期筛选、
       在收藏与素材库有「AI 搜索」（AI 给的名次照样生效，只是不再是可挑的档位）。
       那份「档位:方向」从此再没有读者。
     · drama_ 那一族（2026-10 拍短剧页删除）——
       `dramas` / `drama_active` 是短剧本体（剧本、每一段的每一次拍摄）；
       `dr_adv_open` / `dr_story_open` 是那个页两个折叠面板的开合偏好。
       素材库那一侧（`drama_chars` 与 `dr_ai_voice` / `dr_tts_mode` / `dr_cand_n`）**不在这里** ——
       那几份数据还要用，`migrateRenamedKeys()` 搬到 char_ 前缀的新键。
       提示词正文那一族（`sk_polish_*`，含改名前的 sk_polish_drama_image / _voice）也不再读：
       正文现在只来自启用的 Skill 与 TextAI.DEF，盘上旧键残留代码不再读。
     · sk_polish_drama_story / _split / _prop / _video / _open / _subshot / _retouch /
       _camera / _look / _scenedesc / _propdesc —— 那 11 条是拍短剧页的 AI 指令，
       页面删了之后指令本身也从 TextAI.DEF 里删了，设置页那一张卡不再列它们。
       用户改过的文案留着也没人读，跟着云同步整包带走还是一份死数据。
   两处都要清：localStorage 里的本体，和 `.data/` 里那份镜像。
   镜像走 `DELETE /data/<键>?nobak=1`（代理删东西默认留一份 .bak，这条路**特意绕开**）：
   这几个键是「已经宣告作废」的，为它们留后悔药只会让设置页的「备份清单」里永远挂着
   几行用户认不出、也永远不会去恢复的键名。
   本机一个都没有就什么都不做 —— 不为了「可能有」去打扰代理。
   ========================================================================== */
const LEGACY_KEYS = [
  'page_mode_image', 'page_size_image', 'page_mode_video', 'page_size_video',
  'page_mode_audio', 'page_size_audio', 'sk_text_provider', 'video_tasks',
  'dir_studio_sort', 'dir_asset_sort', 'dir_fav_sort', 'dir_char_sort',
  /* 拍短剧页删除（2026-10）：短剧本体与那个页的界面偏好。素材库那一侧另有搬运用，见上。 */
  'dramas', 'drama_active', 'dr_adv_open', 'dr_story_open',
  /* 拍短剧页的 11 条 AI 指令 —— 指令条目已随页面从 TextAI.DEF 删除，设置页也不再列它们。 */
  'sk_polish_drama_story', 'sk_polish_drama_split', 'sk_polish_drama_prop', 'sk_polish_drama_video',
  'sk_polish_drama_open', 'sk_polish_drama_subshot', 'sk_polish_drama_retouch', 'sk_polish_drama_camera',
  'sk_polish_drama_look', 'sk_polish_drama_scenedesc', 'sk_polish_drama_propdesc',
  /* 任意脚本注入整族删除（2026-10）：权限模型只留 ActionRegistry，不再给模型执行代码的入口。 */
  'ai_chat_inject', 'ai_chat_inject_auto',
  /* 提示词编辑器整块删除（2026-10）：折叠状态已经没有对应的卡。 */
  'set_fold_polish',
  /* 「按类型另存一份到指定文件夹」整族撤销（2026-10-23）：产物只有一份，就住在资产库根的类型子目录里，
     而那个根默认就是用户翻得到的 下载\成像。`sk_autosave` 是那三档的开关与目录，`sk_autosave_log`
     是「上一趟另存没成的原因」，两者都再没有读者。库根本身改由 `sk_local_dir` 那**一个**目录承担，
     它是代理要读的那份（localStorage → .data/sk_local_dir.json），不在这里。 */
  'sk_autosave', 'sk_autosave_log',
  /* 画布页删除（2026-10-24）：`canvas_index` 是画布的项目索引（标题 / 节点数 / 时间），
     画布的文档本体在 IndexedDB（canvas_db），那边跟着「清站点数据」走，不在这里清。
     索引键要在这里点名的原因和其它旧键一样：不删的话下次 boot 会从服务器镜像恢复回来。 */
  'canvas_index',
  /* 供应商那一排「按类型分档」的分段开关撤掉（2026-10-27）：一家账号一张卡，卡里列着它能开的每一档，
     所以「当前哪一档」这个状态本身没有了。不在这里点掉的话，那份镜像会在下次 boot 把它恢复回来。 */
  'sk_prov_tab',
  /* 浮窗「被拖走、此后不再跟球」的标记作废：浮窗只能随球挪，没有「拖走就不再跟」这一档。
     它要在这一张表里点名，而不是谁开机顺手 removeItem 一下：`ai_chat` 那一条前缀在同步名单里，
     服务器上那份镜像不会被一次 localStorage 删除带走，下次对账又把它拉回来。 */
  'ai_chat_fxy',
  /* 「让 AI 给角色定音色」那一枚设置项整族作废（2026-10-27）：这一条从来没有被任何一处生成
     路径读过 —— 界面上画了一颗能点的勾选框，扣下去什么也不会变（正是 chars.js 顶部注释
     「提示说会、其实没发」那一条禁令所禁止的形状）。
     `dr_ai_voice` 是 2026-10 换前缀之前的旧名，`char_ai_voice` 是换到前缀之后的名字，两份都清。 */
  'dr_ai_voice', 'char_ai_voice',
  /* 素材库的「紧凑 / 列表」视图开关撤掉（2026-10-28）：这一页只剩紧凑网格。
     `dir_char_view` 是那个开关的偏好，不再有人读；镜像里那份也要一起清。 */
  'dir_char_view',
  /* 余额卡「就地展开」那一档偏好撤掉（2026-10-29）：卡列表现在恒为全量、定高三张自己滚，
     不再有「展开 / 收起」这个状态。`sb_bal_exp` 不再有人读，留着只会在盘上攒一串死数据。 */
  'sb_bal_exp',
  /* 浏览器那份「本机镜像指针」撤掉（2026-10-30）：哪条产物在本机改由代理的别名表说了算
     （`/local-assets/aliases` / `/local-assets/locate`），页面只留一份内存表。
     `sk_local_mirror` 是那张表在 localStorage 的暖缓存，盘上那份留着没人读；
     库本体 `mirror_db` 由 LEGACY_IDB 整库删。 */
  'sk_local_mirror',
  /* 「拿去生成」整族删除（2026-11-03）：`sk_reuse` 只是那一次跳转的一次性载荷，写它的人和读它的人
     同时没了。去工作台只剩工作台自己那两条「送过去」（`pages/studio/cross-col.js`），同一页换栏
     不需要往本机递载荷。 */
  'sk_reuse',
  /* 中栏顺序条拖高撤掉后的旧高度。 */
  'dir_strip',
  /* 素材库的「本页默认」作废（默认型号与张数归设置页 `Chars.SET`）：`char_opts` 存的是「上次在这页
     挑过什么」，而「按上次那个跑」不是这一页该有的行为。chars.js 开页时那一句 `LS.del` 一起删 ——
     它每开一次页发一次不带 `nobak` 的 `DELETE /data/char_opts`，还挡不住下次 boot 从镜像恢复回来。 */
  'char_opts',
  /* 提示词归档曾经单独存一格目录（`prompt_dir`）：现在归档固定是库根下的「提示词\」，
     跟着设置页「本机资产库」那一个位置走，不再有第二个位置可存。 */
  'prompt_dir',
  /* 建模台「AI 可调用的白模库」多选撤掉（2026-11-09）：AI 自己按用户那句话在全部白模库里检索，
     「勾了哪几个库」这个状态没有了。`sk_model_ai_libs` 留着只会在镜像里恢复回来。 */
  'sk_model_ai_libs',
  /* 建模台整页删除（2026-11-18）：这三族键再没有人写、没有人读。
     `sk_model_vframes` / `sk_model_vframe_n` 是设置页「建模台」卡里的两行取帧偏好；
     `model3d_handoff` 是建模台与工作台 / 导演台之间递东西的一次性口袋；
     `sk_model3d_reuse` 是建模台的生成规矩（复用历史白膜那一档）。
     注意 `sk_model_` 那条**前缀**待遇还在（每家文字型号偏好跟着走），LEGACY_KEYS 只认精确键，
     不会误伤它。 */
  'sk_model_vframes',
  'sk_model_vframe_n',
  'model3d_handoff',
  'sk_model3d_reuse',
];
async function sweepLegacyKeys() {
  if (!window.Store || !Store.available) return;
  const hit = LEGACY_KEYS.filter(k => { try { return localStorage.getItem(k) != null; } catch { return false; } });
  if (!hit.length) return;
  for (const k of hit) window.LS.del(k);
  /* 镜像那份也删：留着的话下次 boot 会把它当「服务器上有更新的数据」恢复回 localStorage。 */
  for (const k of hit) {
    try { await Net.fetch('/data/' + encodeURIComponent(k) + '?nobak=1', { method: 'DELETE', timeout: 8000, retry: 0 }); } catch (e) { /* 镜像删不掉下次 boot 顶多再清一遍，不拦本机这次的清理 */ }
  }
  console.info('[Store] 清掉了几个不再使用的旧键：' + hit.join('、'));
}

/* IndexedDB 里的同一类残留：整库随页作废的（画布页删除后的 canvas_db），不再进 Kv 登记表，
   登记表读不到它，只能在这里点名 deleteDatabase。库没有活跃连接时立即删掉，
   有连接时浏览器等连接关了再删（画布页已删，不会再有连接）；删不掉就下次 boot 再来一遍，幂等。
   `mirror_db` 是同一类：本机镜像指针改由代理别名表承担，浏览器这一份整库作废。 */
const LEGACY_IDB = ['canvas_db', 'mirror_db'];
function sweepLegacyDbs() {
  if (typeof indexedDB === 'undefined') return;
  for (const name of LEGACY_IDB) {
    try {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = () => console.info('[Store] 清掉了不再使用的旧库：' + name);
      req.onerror = () => { /* 删不掉不拦 boot：下次开机再清一遍 */ };
    } catch (e) { /* 隐私模式拿不到 indexedDB：那份残留本来也存不下 */ }
  }
}

/* ---------- 本机存储：裸 localStorage 的唯一包装 ----------
   `Store` 管的是「带信封、有上限、会同步」的那一份；这里只收字符串 / JSON 的读写，
   并把「隐私模式 / 配额满 / 读坏了」统一变成返回值，页面不再各写一层 try。
   静态判据（tests/static-guards.cjs）要求 web/ 里的 localStorage 读写都在 try 里或经这一份。 */
window.LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? (d === undefined ? null : d) : v; } catch (e) { return d === undefined ? null : d; } },
  set(k, v) { try { localStorage.setItem(k, String(v)); return true; } catch (e) { return false; } },
  del(k) { try { localStorage.removeItem(k); return true; } catch (e) { return false; } },
  json(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  setJson(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  /* 键清单也走这一份：隐私模式下 `localStorage` 一读就抛，遍历要能退化成空表。
     拿到的是一次快照，边遍历边删不受影响（遍历 `localStorage.key(i)` 会因下标前移漏键）。 */
  keys() { try { return Object.keys(localStorage); } catch (e) { return []; } },
};

/* ---------- 跨标签页广播：storage 事件的唯一入口 ----------
   keys 为 null = 任意键；fn 抛错不影响别的订阅者。返回退订函数（页面卸载时调用）。 */
window.StorageBus = {
  on(keys, fn) {
    const set = keys ? new Set(keys) : null;
    const h = e => {
      if (!e || !e.key) return;
      if (set && !set.has(e.key)) return;
      try { fn(e); } catch (err) { console.warn('[StorageBus]', err); }
    };
    window.addEventListener('storage', h);
    return () => window.removeEventListener('storage', h);
  },
};

/* ---------- 程序性 focus 不许抢视口（全站只此一份） ----------
   拿 focus() 只是为了「把光标续上」时，浏览器会把那一格**滚进视野** ——
   用户明明在看别处，视角却被拽走（用户报过：点一颗按钮，页面就跳回最上面）。
   规矩：一律带 { preventScroll: true }；
   真要「把某处滚过来」走滚动那一族（scrollIntoView），别拿 focus 当滚动用。
   页面与公共件都调它，不各写一遍 try/catch。 */
window.focusQuiet = function focusQuiet(el) {
  if (!el || typeof el.focus !== 'function') return false;
  try { el.focus({ preventScroll: true }); return true; }
  catch (e) {
    /* 老浏览器不认 preventScroll：这时宁可别抢视口，也别把整页拽走 */
    try { el.focus(); return true; } catch (e2) { return false; }
  }
};
