/* 工作台公共任务层 · 视口滚动位与页头几何，门面装配。 */
export function createWbViewport() {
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

  return { viewport, pageHead };
}
