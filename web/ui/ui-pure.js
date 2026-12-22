/* ============================================================================
   ui-pure.js —— 公共面无状态层：转义 / 链接放行 / 弹窗兑现 / Markdown /
   流式绘制 / 图标 / AI 按钮外壳 / 跳页 / 格式化 / 文件名 / 媒体类型 / 供应商类型
   ----------------------------------------------------------------------------
   从 ui.js 按层机械拆出（纯搬移）：这一层不持有跨调用状态、只往 window 上挂
   自己的那一面，加载顺序 ui-pure.js → ui.js（shell.html），调用点不变。
   Dropdowns / Chips / AiChip / PickSel / ErrBanner / 界面偏好仍在 ui.js。
   ========================================================================== */

/* ============================================================================
   esc —— HTML 转义（拼 innerHTML 时统一用它包住用户/接口文本）
   场景名、镜头名、提示词、AI 摘要、平台名这些都可能带 < & " ，直接拼进模板会显示错乱甚至注入。
   用法：`<div>${esc(name)}</div>`
   导演台那几个「node 判据也要跑」的纯模块（subtitles / fcpxml）拿不到 window，用
   `web/director/util.js` 的 `escHTML` —— 那是登记在案的浏览器/Node 两份例外（同 `fileSafe`），
   字符表必须与这里逐字一致，改一边就改另一边。
   ========================================================================== */
window.esc = function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
};

/* 链接地址的唯一放行判据：只放 http/https、站内单斜杠、锚点与相对路径。
   esc 只挡引号、挡不住 javascript: 这类危险协议；协议相对地址（//host）看着像站内路径，
   实际跳去外站，也一律不放。控制字符先剔掉再判，免得用制表符把协议名拆开绕过。 */
window.safeHref = function safeHref(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  const compact = s.replace(/[\u0000-\u0020\u007f]/g, '');
  if (/^[\\/]{2}/.test(compact)) return '';
  if (/^https?:\/\//i.test(compact)) return s;
  if (/^[/#?]/.test(compact) || /^\.{1,2}\//.test(compact)) return s;
  if (!/^[A-Za-z][A-Za-z0-9+.-]*:/.test(compact)) return s;
  return '';
};

/* 弹窗 Promise 的统一兑现口：每个弹窗把「怎么关、关了交什么」登记在自己身上，
   切页强关、开口清旧弹窗、Esc 与按钮都走同一份 settle，Promise 不会悬空。
   cancel 值由弹窗自己声明（确认类 false、表单类 null、选择器空数组）。 */
window.DialogSettle = {
  arm(dlg, cancelValue, settle) {
    let done = false;
    dlg.__dialogDone = false;
    dlg.__dialogCancel = cancelValue;
    dlg.__dialogSettle = v => {
      if (done) return false;
      done = true;
      dlg.__dialogDone = true;
      settle(v === undefined ? cancelValue : v);
      return true;
    };
    return dlg.__dialogSettle;
  },
  settle(dlg, v) {
    if (dlg && typeof dlg.__dialogSettle === 'function') return dlg.__dialogSettle(v);
    if (dlg) { try { dlg.close(); } catch (e) { /* 已关的弹窗 close 会抛，摘节点照做 */ } dlg.remove(); }
    return false;
  },
  /* 只兑现登记过的弹窗；没登记的（页面自己的 dialog）交回调用方按原样关，不摘节点。 */
  cancel(dlg) {
    if (!dlg || typeof dlg.__dialogSettle !== 'function') return false;
    return dlg.__dialogSettle(dlg.__dialogCancel);
  },
};

/* ============================================================================
   sanitizeHTML —— 「拼好的 HTML 片段」进 innerHTML 前的统一清洗
   状态行/信息行到处是这种写法：setStatus('<span class="err">失败：' + e.message + '</span>')，
   而 e.message、文件名、平台名、AI 文本都来自上游或用户 —— 里面带一个 <img src=x onerror=…>
   就在工作台本源里执行了（那一页有密钥与设置）。字数阈值、逐点转义都堵不住几十处调用点，
   所以在**进 innerHTML 之前**清洗一次：
     · 只保留白名单标签（排版用的那几个），属性也只留 class/title/href
     · href 只留 http/https/站内相对路径，javascript: 一律丢掉
     · 其它标签整棵子树换成它的纯文本 —— 注入串不会再被解析成元素
   DOMParser 不执行脚本、也不加载资源，解析这一步本身是安全的。
   ========================================================================== */
(function () {
  const OK = {
    SPAN: ['class'], DIV: ['class'], P: ['class'], B: [], STRONG: [], I: [], EM: [], SMALL: [],
    CODE: [], PRE: [], BR: [], UL: [], OL: [], LI: [], DEL: [], S: [],
    /* 下面这批是 Md（markdown 渲染，见下）要用的排版标签：标题、引用、分隔线、表格。
       仍然只放行标签本身、一个属性都不给 —— 表格能显示就够，
       对齐、宽度、背景色那些属性带来的风险不值得。 */
    H1: [], H2: [], H3: [], H4: [], H5: [], H6: [], BLOCKQUOTE: [], HR: [],
    TABLE: [], THEAD: [], TBODY: [], TR: [], TH: [], TD: [],
    A: ['href', 'title', 'class', 'target', 'rel'],
  };
  const safeHref = v => window.safeHref(v);
  const attrsOf = (el, names) => names.map(n => {
    let v = el.getAttribute(n);
    if (!v) return '';
    if (n === 'href') v = safeHref(v);
    /* class 只留普通类名 token：任意 class 能借全站样式伪装成系统提示。 */
    else if (n === 'class') v = v.split(/\s+/).filter(t => /^[A-Za-z_][A-Za-z0-9_-]*$/.test(t)).join(' ');
    else if (n === 'target') v = v === '_blank' ? v : '';
    else if (n === 'rel') v = v.split(/\s+/).filter(t => t === 'noopener' || t === 'noreferrer').join(' ');
    if (!v) return '';
    return ' ' + n + '="' + window.esc(v) + '"';
  }).join('');
  function walk(node, out) {
    node.childNodes.forEach(child => {
      if (child.nodeType === 3) { out.push(window.esc(child.nodeValue)); return; }
      if (child.nodeType !== 1) return;
      const allow = OK[child.tagName];
      if (!allow) { out.push(window.esc(child.textContent)); return; }     // 非白名单 → 纯文本
      const tag = child.tagName.toLowerCase();
      if (tag === 'br' || tag === 'hr') { out.push('<' + tag + '>'); return; }   // 这两个没有内容，也没有结束标签
      out.push('<' + tag + attrsOf(child, allow) + '>');
      walk(child, out);
      out.push('</' + tag + '>');
    });
  }
  window.sanitizeHTML = function sanitizeHTML(html) {
    const s = String(html == null ? '' : html);
    if (s.indexOf('<') < 0) return window.esc(s);                          // 纯文本：直接转义
    const doc = new DOMParser().parseFromString(s, 'text/html');
    const out = [];
    walk(doc.body, out);
    return out.join('');
  };
})();

/* ============================================================================
   Md —— markdown → HTML（模型写给人看的正文；全站只此一份实现）
   ============================================================================
   给「一整段散文」用：AI 助手的回答、任务结果通知。以后别处要显示 AI 输出也从这儿走，
   别再各写一个正则渲染器。

   为什么不引第三方库：这是个纯本地工具，AI 正文里会带提示词、JSON、代码与外链，
   而项目已经有一套成型的安全口径（sanitizeHTML 的标签白名单 + href 协议过滤，
   以及「页面不直连外部域名」那条硬性路由约定）。换成一个黑箱库等于把这套口径退回去。
   所以这里照着那套口径手写，产出**再过一遍 sanitizeHTML**：
   解析器只可能漏、不会「多放行」，这一遍就是最后一道闸。

   三条硬约定：
     ① 转义只发生在 inline() 一处、且发生在最前面，所以不存在「某个分支忘了转义」。
        块级判定跑在**原文**上，所以 `>` / `-` 这些标记在代码里照写，不用变成转义后的样子。
        本模块不认原始 HTML —— 用户要贴一段 HTML，出来就是字面量，本地工具该是这个行为。
     ② 图片降级成一行文字、不出 <img>：本项目的字节一律走本机代理，
        一个外链 <img> 就是页面自己在直连外部域名（「统一路由」）。
     ③ 单换行当换行。聊天里另起一行通常是作者刻意的（列步骤、列参数），折成一段就丢了。
   用法：Md.html(text) → HTML 字符串；Md.mount(el, text) → 写进元素（流式时用这个）。
   ========================================================================== */
(function () {
  const E = s => window.esc(s);
  /* 解析过程用两个私用区字符占位：围栏代码块与行内代码。
     先占位、解析完再还原 —— 代码内容就不会在解析阶段被当成强调、链接或标题。
     用私用区是因为正常正文里见不到这两个字符。占位符在下面各处都写成字面量，
     改的时候要一起改（isBlk、blocks、inline、html 四处）。 */
  const BUL = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  const isBlk = l => /^\s*(?:\u0000\d+\u0000|```|#{1,6}\s|>|[-*+]\s|\d+[.)]\s|\||-{3,}\s*$)/.test(String(l));
  const isSep = l => {                       // 表格的表头分隔行：|---|---| 或 --- | ---
    const s = String(l == null ? '' : l).trim();
    if (s.indexOf('-') < 0) return false;
    return s.replace(/^\||\|$/g, '').split('|').every(c => /^:?-+:?$/.test(c.trim()));
  };
  const cells = l => {
    let s = String(l == null ? '' : l).trim();
    if (s.charAt(0) === '|') s = s.slice(1);
    if (s.charAt(s.length - 1) === '|') s = s.slice(0, -1);
    return s.split('|').map(x => x.trim());
  };
  /* 行内：代码 → 图片 → 链接 → 强调 → 删除线 → 换行。顺序不能换 ——
     行内代码摘出来之后，里面那些 * _ [ ] 才不会被当成别的标记。 */
  function inline(t) {
    const codes = [];
    let s = E(t);
        /* 行内代码最多认两个反引号：三个及以上的是围栏，已经在上面摘走了；
       没摘走的说明围栏没闭合（模型忘了写结尾、或流式正写到一半）——
       那串反引号就该照字面显示，而不是被当成一段空代码（内容用 +? 而不是 *?：
       内容还要求**不以反引号开头**（上面那个 [^`]）：否则「```」会被配成
       「一个反引号 + 内容是另一个反引号」，界面上就出现一个莫名其妙的空代码块）。 */
    s = s.replace(/(`{1,2})([^`][\s\S]*?)\1/g, (m, f, c) => { codes.push(c); return '\u0001' + (codes.length - 1) + '\u0001'; });
    /* 图片降级成文字（约定②）。alt 与地址都随整段一起转义过了，这里直接拼 ——
       再 E() 一次会把 & 变成 &amp;amp;，点开链接就带着一串转义符。 */
    s = s.replace(/!\[([^\]\n]*)\]\(([^)\s]*)\)/g, (m, alt, u) => '［图：' + (alt || u) + '］');
    s = s.replace(/\[([^\]\n]*)\]\(([^)\s]*)\)/g, (m, txt, u) =>
      '<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + (txt || u) + '</a>');
    s = s.replace(/\*\*\*([^*\n]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[\s(（*])_([^_\n]+)_(?=$|[\s)）。,，!！?？:：])/g, '$1<em>$2</em>');
    s = s.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
    s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
    s = s.replace(/\n/g, '<br>');                                       // 约定③
    return s.replace(/\u0001(\d+)\u0001/g, (m, i) => '<code>' + codes[+i] + '</code>');
  }
  function table(ls, i) {
    const h = ['<table><thead><tr>' + cells(ls[i]).map(c => '<th>' + inline(c) + '</th>').join('') + '</tr></thead><tbody>'];
    i += 2;
    while (i < ls.length && ls[i].trim() && ls[i].indexOf('|') >= 0) {
      h.push('<tr>' + cells(ls[i]).map(c => '<td>' + inline(c) + '</td>').join('') + '</tr>');
      i++;
    }
    h.push('</tbody></table>');
    return { h: h.join(''), i: i };
  }
  /* 列表按缩进递归。一层最常见，两层（子项）也认；再深就当一层 ——
     聊天里的回答用不到更深，认不出来反而会把缩进当正文显示出来。 */
  function list(ls, i, base, ord) {
    let h = ord ? '<ol>' : '<ul>', any = false;
    while (i < ls.length) {
      const m = BUL.exec(ls[i]);
      if (!m) {
        if (any && ls[i].trim() && !isBlk(ls[i])) { h += '<br>' + inline(ls[i]); i++; continue; }   // 列表项的续行
        break;
      }
      const ind = m[1].length;
      if (ind > base) { const c = list(ls, i, ind, /\d/.test(m[2])); h += '<li>' + c.h + '</li>'; i = c.i; continue; }
      if (ind < base) break;
      h += '<li>' + inline(m[3]);
      i++;
      while (i < ls.length && ls[i].trim() && !BUL.test(ls[i]) && !isBlk(ls[i])) { h += '<br>' + inline(ls[i]); i++; }
      h += '</li>';
      any = true;
    }
    return { h: h + (ord ? '</ol>' : '</ul>'), i: i };
  }
  function blocks(raw) {
    const ls = String(raw == null ? '' : raw).split('\n');
    const out = [];
    let i = 0;
    while (i < ls.length) {
      const L = ls[i];
      if (!L.trim()) { i++; continue; }
      /* 整行就是一个围栏代码块占位：留给最后一步还原，别裹进 <p>（<p> 里不能放 <pre>） */
      if (/^\u0000\d+\u0000$/.test(L.trim())) { out.push(L.trim()); i++; continue; }
      const hd = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(L);
      if (hd) { const n = hd[1].length; out.push('<h' + n + '>' + inline(hd[2]) + '</h' + n + '>'); i++; continue; }
      if (/^\s{0,3}(?:[-*_]\s*){3,}$/.test(L)) { out.push('<hr>'); i++; continue; }
      if (/^\s{0,3}>/.test(L)) {
        const buf = [];
        while (i < ls.length && /^\s{0,3}>/.test(ls[i])) { buf.push(ls[i].replace(/^\s{0,3}>\s?/, '')); i++; }
        out.push('<blockquote>' + blocks(buf.join('\n')) + '</blockquote>');
        continue;
      }
      if (L.indexOf('|') >= 0 && i + 1 < ls.length && isSep(ls[i + 1])) { const t = table(ls, i); out.push(t.h); i = t.i; continue; }
      const b = BUL.exec(L);
      if (b) { const l = list(ls, i, b[1].length, /\d/.test(b[2])); out.push(l.h); i = l.i; continue; }
      const buf = [];
      while (i < ls.length && ls[i].trim() && !isBlk(ls[i]) && !BUL.test(ls[i])) { buf.push(ls[i]); i++; }
      /* 兜底：这一行既不构成块、也不是段落起点（以 | 开头而下一行不是表分隔线那种）。
         必须自己吃掉它 —— 不吃的话上面那个 while 一次都不进，就是原地打转。 */
      if (buf.length) out.push('<p>' + inline(buf.join('\n')) + '</p>');
      else { out.push('<p>' + inline(L) + '</p>'); i++; }
    }
    return out.join('');
  }
  function html(text) {
    const fences = [];
    /* 围栏代码块先摘出来：里面的 * _ # | 都只是代码，不能当 markdown 标记 */
    const src = String(text == null ? '' : text)
      .replace(/```[\w+#.-]*[ \t]*\r?\n?([\s\S]*?)```/g, (m, code) => {
        fences.push(String(code).replace(/[\s\n]+$/, ''));
        return '\u0000' + (fences.length - 1) + '\u0000';
      });
    const out = blocks(src).replace(/\u0000(\d+)\u0000/g, (m, i) =>
      fences[+i] == null ? m : '<pre><code>' + E(fences[+i]) + '</code></pre>');
    return window.sanitizeHTML(out);
  }
  /* 代码块上的「复制」按钮。复制的是 code 的 textContent —— 不是 pre 的：
     按钮自己就挂在 pre 里，取 pre 会把「复制」两个字一起复制走。 */
  function wire(root) {
    if (!root || !root.querySelectorAll) return;
    const ps = root.querySelectorAll('pre');
    for (let i = 0; i < ps.length; i++) {
      const pre = ps[i], code = pre.querySelector('code');
      if (!code || pre.querySelector('.md-copy')) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'md-copy';
      btn.textContent = '复制';
      btn.addEventListener('click', async () => {
        /* 走 window.copyText 这一个出口：它带 textarea + execCommand 降级，
           而 http 本机环境下 navigator.clipboard 本身就是 undefined（只判它等于「复制不了」）。 */
        if (await window.copyText(code.textContent)) {
          btn.textContent = '已复制'; setTimeout(() => { btn.textContent = '复制'; }, 1400);
        } else Toast.show('浏览器不让直接复制，手动选中复制', 'warn');
      });
      pre.appendChild(btn);
    }
  }
  /* ---------- 流式增量渲染 ----------
     一次流里要重画几十次。整篇重解析在几百字时就开始掉帧，所以把文本按「稳定边界」切开：
     边界之前的内容是定型的（模型不会再回头改它），只在第一次到达时追加一次；边界之后的
     尾巴每次整段重画。稳定边界取最后一个空行之后，且必须在围栏代码块之外 ——
     段落 / 列表 / 表格 / 引用全在空行处结束，只有围栏块允许内部有空行。 */
  const streaming = new WeakMap();
  const STREAM_ANCHOR = 'md-stream';
  /* start 之前是已定型段（必在围栏外），只扫尾巴：全文重扫是 O(n²)。 */
  function stableCut(text, start) {
    let cut = start || 0, fence = false;
    for (let i = start || 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (c === 96 && text.charCodeAt(i + 1) === 96 && text.charCodeAt(i + 2) === 96) { fence = !fence; i += 2; continue; }
      if (fence || c !== 10) continue;
      let j = i + 1;
      while (j < text.length && (text.charCodeAt(j) === 32 || text.charCodeAt(j) === 9)) j++;
      if (text.charCodeAt(j) === 10) { cut = j + 1; i = j; }
      else if (text.charCodeAt(j) === 13 && text.charCodeAt(j + 1) === 10) { cut = j + 2; i = j + 1; }
    }
    return cut;
  }
  function clearTail(anchor) {
    let n = anchor.nextSibling;
    while (n) { const next = n.nextSibling; n.remove(); n = next; }
  }
  /* 锚点是注释节点：没有 insertAdjacentHTML，先把 HTML 解析成片段再插在它前后。
     整篇走 DOMParser，表格那种依赖上下文的标签才不会被拆散。 */
  function mdFrag(h) {
    const frag = document.createDocumentFragment();
    if (!h) return frag;
    const doc = new DOMParser().parseFromString(h, 'text/html');
    while (doc.body.firstChild) frag.appendChild(doc.body.firstChild);
    return frag;
  }
  function streamMd(el, text) {
    if (!el) return;
    const t = String(text == null ? '' : text);
    let s = streaming.get(el);
    /* 不是接着往后写（换了内容、被裁短、节点被外部清过）→ 丢掉进度从头来 */
    if (!s || !t.startsWith(s.text) || t.length < s.rendered || !el.firstChild) {
      el.textContent = '';
      s = { text: '', rendered: 0, anchor: null };
      streaming.set(el, s);
    }
    s.text = t;
    if (!t) { el.textContent = ''; s.anchor = null; s.rendered = 0; return; }
    let anchor = s.anchor;
    if (!anchor || anchor.parentNode !== el) {
      el.textContent = '';
      anchor = document.createComment(STREAM_ANCHOR);
      el.appendChild(anchor);
      s.anchor = anchor;
      s.rendered = 0;
    }
    const cut = stableCut(t, s.rendered);
    if (cut > s.rendered) {
      /* 锚点之前的节点是定型的，追加进去就不再碰；不包容器 —— `.md > *:first-child`
         与 `:last-child` 的全靠直接子节点，包一层这两条就失效。 */
      el.insertBefore(mdFrag(html(t.slice(s.rendered, cut))), anchor);
      s.rendered = cut;
    }
    clearTail(anchor);
    anchor.after(mdFrag(html(t.slice(cut))));
    wire(el);
  }
  window.Md = {
    html: html,
    /* 流式时用这个：一次流里要重画几十次，代码块按钮每次重挂一遍
       （wire 里有幂等判断，不会堆出第二个「复制」）。 */
    mount(el, text) {
      if (!el) return;
      streaming.delete(el);
      el.innerHTML = html(text);
      wire(el);
    },
    stream: streamMd,
  };
})();

/* StreamPaint —— 流式重画的节拍器
   把「每个 SSE 片段都碰 DOM + 读布局」压成「每帧最多一次，相邻两次至少隔 minMs」。
   首次立即（leading edge），之后的调用合并到下一个窗口；fn 必须幂等（从累积状态整块重画）。 */
window.StreamPaint = {
  coalesce(fn, minMs) {
    let raf = 0, timer = 0, last = 0, pending = false;
    const paintNow = () => { raf = 0; pending = false; last = Date.now(); fn(); };
    const arm = () => {
      pending = true;
      if (raf || timer) return;
      const wait = (minMs || 0) - (Date.now() - last);
      if (wait <= 0) { raf = requestAnimationFrame(paintNow); return; }
      timer = setTimeout(() => { timer = 0; raf = requestAnimationFrame(paintNow); }, wait);
    };
    return {
      run: arm,
      /* 同步执行：停止 / 失败 / pagehide 那几处等不到下一帧，必须当场画完最后一屏 */
      flush() {
        if (!pending) return;
        if (raf) { try { cancelAnimationFrame(raf); } catch (e) { /* 已经画过了：句柄失效，取消不到也无害 */ } raf = 0; }
        if (timer) { clearTimeout(timer); timer = 0; }
        paintNow();
      },
      cancel() {
        pending = false;
        if (raf) { try { cancelAnimationFrame(raf); } catch (e) { /* 已经画过了：句柄失效，取消不到也无害 */ } raf = 0; }
        if (timer) { clearTimeout(timer); timer = 0; }
      },
    };
  },
};

window.ICONS = {
  film: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  video: '<rect x="3" y="5" width="12" height="14" rx="2"/><path d="m15 10 6-4v12l-6-4"/>',
  mic: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8"/>',
  box: '<path d="m12 3 9 5v8l-9 5-9-5V8zM3 8l9 5 9-5M12 13v8M7.5 5.5l9 5"/>',
  chart: '<path d="M3 3v18h18M8 16v-5M13 16V6M18 16v-8"/>',
  gear: '<path d="m10 3-.6 2.4-2.1 1.2L5 6l-2 3.5 1.7 1.8v2.4L3 15.5 5 19l2.3-.6 2.1 1.2L10 22h4l.6-2.4 2.1-1.2 2.3.6 2-3.5-1.7-1.8v-2.4L21 9.5 19 6l-2.3.6-2.1-1.2L14 3z"/><circle cx="12" cy="12.5" r="3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19"/>',
  moon: '<path d="M20.8 13A9 9 0 0 1 11 3.2 9 9 0 1 0 20.8 13Z"/>',
  /* 「跟随系统」那一档：一台显示器、屏幕右半暗 —— 由系统（这台机器）决定日夜。 */
  auto: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/><path d="M12 5h6.6a1.4 1.4 0 0 1 1.4 1.4v9.2a1.4 1.4 0 0 1-1.4 1.4H12z" fill="currentColor" stroke="none"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path d="M15 8.5H10.5a2 2 0 0 0 0 4h3a2 2 0 0 1 0 4H9M12 6v13"/>',
  sparkles: '<path d="m10 3 2.5 6.5L19 12l-6.5 2.5L10 21l-2.5-6.5L1 12l6.5-2.5zM19 2v4M17 4h4M20 17v4M18 19h4"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  download: '<path d="M12 3v13m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  refresh: '<path d="M20 7a9 9 0 1 0 1 8M20 3v5h-5"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 13a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-13"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="m8 8 13 13M8 16 21 3"/>',
  list: '<path d="M8 5h13M8 12h13M8 19h13M3 5h.01M3 12h.01M3 19h.01"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  // 播放控制保留实心主体，缩到按钮尺寸仍能辨认。
  play: '<path d="m8 4 13 8-13 8z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="5" y="4" width="5" height="16" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4" width="5" height="16" rx="1" fill="currentColor" stroke="none"/>',
  speaker: '<path d="M3 9h4l5-5v16l-5-5H3z" fill="currentColor" stroke="none"/><path d="M16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14"/>',
  speakerOff: '<path d="M3 9h4l5-5v16l-5-5H3z" fill="currentColor" stroke="none"/><path d="m16 9 6 6M22 9l-6 6"/>',
  expand: '<path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="m3 3 18 18M10.5 5.1 12 5c6.5 0 10 7 10 7a19 19 0 0 1-3 4M6 6a22 22 0 0 0-4 6s3.5 7 10 7c1.6 0 3-.4 4.2-1M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  key: '<circle cx="8" cy="15" r="5"/><path d="m11.5 11.5 9-9M16 7l3 3 3-3-3-3"/>',
  brain: '<path d="M12 5a3 3 0 0 0-5.8-1A4 4 0 0 0 4 11a4 4 0 0 0 1 7 3.5 3.5 0 0 0 7 0V5Zm0 0a3 3 0 0 1 5.8-1A4 4 0 0 1 20 11a4 4 0 0 1-1 7 3.5 3.5 0 0 1-7 0M8 9l4 3 4-3M8 16l4-2 4 2"/>',
  pencil: '<path d="m16 3 5 5L8 21H3v-5zM13 6l5 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z"/>',
  starFill: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z" fill="currentColor"/>',
  search: '<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>',
  link: '<path d="m10 13 4-4M8 16l-1 1a4.2 4.2 0 0 1-6-6l4-4a4.2 4.2 0 0 1 6 0M13 8l1-1a4.2 4.2 0 0 1 6 6l-4 4a4.2 4.2 0 0 1-6 0" transform="translate(1 0)"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 11h18M7 15h2M15 15h2"/>',
  folder: '<path d="M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  folderDoc: '<path d="M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM8 12h8M8 16h5"/>',
  layers: '<path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  docTab: '<path d="M14 3H5v18h14V8zM14 3v5h5M8 12h8M8 16h6"/>',
  panelRight: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
  panelLeft: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  checkBox: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m7 12 3 3 7-7"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor" stroke="none"/>',
  wand: '<path d="m3 17 14-14 4 4L7 21zM12 8l4 4M5 3v4M3 5h4M19 17v4M17 19h4"/>',
  users: '<circle cx="9" cy="7" r="4"/><path d="M2 21v-2a7 7 0 0 1 14 0v2M17 3a4 4 0 0 1 0 8M22 21v-2a7 7 0 0 0-4-6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronUp: '<path d="m6 15 6-6 6 6"/>',
  arrowLeft: '<path d="M20 12H4m7-7-7 7 7 7"/>',
  undo: '<path d="M3 9h11a7 7 0 0 1 0 14M8 4 3 9l5 5" transform="translate(0 -1)"/>',
  arrowUp: '<path d="M12 20V4m-7 7 7-7 7 7"/>',
  arrowDown: '<path d="M12 4v16m-7-7 7 7 7-7"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  stepBack: '<path d="M4 4v16M20 4 8 12l12 8z"/>',
  stepNext: '<path d="M20 4v16M4 4l12 8-12 8z"/>',
  merge: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M12 6v3M12 15v3M7 12h10"/>',
  grip: '<path d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01" stroke-width="3"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',
  flag: '<path d="M4 22V3h15l-3 5 3 5H4"/>',
  chapter: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 3v18M13 8h3M13 12h3"/>',
  note: '<path d="M3 3h18v12l-6 6H3zM15 21v-6h6M7 8h10M7 12h6"/>',
  redo: '<path d="M21 9H10a7 7 0 0 0 0 14M16 4l5 5-5 5" transform="translate(0 -1)"/>',
  magnet: '<path d="M4 3h5v10a3 3 0 0 0 6 0V3h5v10a8 8 0 0 1-16 0zM4 8h5M15 8h5"/>',
  ripple: '<path d="M12 5v14M8 8a5 5 0 0 0 0 8M16 8a5 5 0 0 1 0 8M4 4a11 11 0 0 0 0 16M20 4a11 11 0 0 1 0 16"/>',
  select: '<path d="m4 3 16 10-7 1 4 6-3 2-4-7-5 5z"/>',
  selectEdge: '<path d="M3 3v18M7 3l14 9-6 1 3 5-3 2-3-6-4 4z"/>',
  slip: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 12h10M9 9l-3 3 3 3M15 9l3 3-3 3"/>',
  slide: '<rect x="3" y="5" width="10" height="14" rx="2"/><path d="M16 12h6M19 9l3 3-3 3"/>',
  skipBack: '<path d="M4 4v16"/><path d="m20 4-12 8 12 8z" fill="currentColor" stroke="none"/>',
  segAdd: '<rect x="2" y="6" width="11" height="12" rx="2"/><path d="M16 12h6M19 9v6"/>',
  segRemove: '<rect x="2" y="6" width="11" height="12" rx="2"/><path d="M16 12h6"/>',
  shorten: '<rect x="9" y="6" width="6" height="12" rx="1"/><path d="M2 12h5M4 9l3 3-3 3M22 12h-5M20 9l-3 3 3 3"/>',
  lengthen: '<rect x="9" y="6" width="6" height="12" rx="1"/><path d="M7 12H2M5 9l-3 3 3 3M17 12h5M19 9l3 3-3 3"/>',
};
window.icon = function icon(name, size) {
  const b = window.ICONS[name];
  if (!b) return '';
  const s = size || 14;
  return '<svg class="ui-icon" viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor"'
    + ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + b + '</svg>';
};

/* HTML 静态标记里的图标：写 <span class="ic" data-icon="sparkles" data-size="17"></span>，
   由这里一次性填成 SVG。图标几何只允许有 ICONS 一份 —— 之前三台各自手抄 sparkles/trash
   的 path，改一套漏两套。
   页面挂载后各调一次（外壳只在启动时填过一次全表）。这一层自己兜住两种「没什么可填」：
   传进来的根节点还没挂上（ref 是 null）、或某一颗图标画不出来 —— 调用点因此不需要
   再包一层 `try { fillIcons(...) } catch {}`（全站原来有七处那么写，把真错误一起吞了）。 */
window.fillIcons = function fillIcons(root) {
  const box = (root === null || root === undefined) ? document : root;
  if (!box || typeof box.querySelectorAll !== 'function') return;
  box.querySelectorAll('[data-icon]').forEach(el => {
    try {
      el.innerHTML = window.icon(el.getAttribute('data-icon'), +el.getAttribute('data-size') || 14);
      el.removeAttribute('data-icon');
    } catch (e) { /* 一颗图标画不出来不许拖垮整页：宁可空着，下面的内容照常出来 */ }
  });
};
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => window.fillIcons());
else window.fillIcons();

/* ---------------------------------------------------------------------------
   带图标的按钮有两个改法，别用 textContent：
   iconSet(btn, 'play') —— 就地换**那一颗图标**，按钮上的字一个字不动
   btnText(btn, '下载中…') —— 只改**那行字**，图标原样留着
   以前这些按钮是纯文本（'⬇ 下载成片' / '▶'），textContent 还原没问题；
   换成 SVG 之后 `btn.textContent = '⬇ 下载成片'` 会把图标一起抹掉 ——
   不报错，只是「图标忽然不见了」，按钮从此变成一个没图标的口袋按钮。
   写成 `<span class="ic">…</span><span class="tx">…</span>` 后两个入口各管一头。
   iconSet 找不到 .ic 时整个换掉（那种按钮本来就只有一颗图标，比如舞台上的 ⏸）。
   --------------------------------------------------------------------------- */
window.iconSet = function iconSet(el, name, size) {
  if (!el) return;
  const box = (el.querySelector ? el.querySelector('.ic') : null) || el;
  box.innerHTML = window.icon(name, size || 14);
};
window.btnText = function btnText(el, txt) {
  if (!el) return;
  const tx = el.querySelector ? el.querySelector('.tx') : null;
  if (tx) { tx.textContent = txt; return; }
  el.textContent = txt;
};

/* ---------------------------------------------------------------------------
   AI 动作按钮的唯一一副画法：`.tool.acc` + sparkles 14（mini 那一档 13）+ `.tx` 那一行字。
   「让 AI 干一件事」这颗按钮以前在七处是七副样子：图标各挑 12 / 13 / 14 / 17，外壳是 .chip、
   是没有图标的 .ghost、是 .tool、是导演台自己写的 .polish；忙的时候把整副 innerHTML 重写一遍 ——
   于是一会儿有 .ic 包一层一会儿没有，图标一会儿是强调色一会儿跟字同色，
   而「闲时那句话」在页面里另存了一份副本，可以各自漂开。
   现在两句话都只写在画的那一刻（`data-idle` / `data-busy` 跟着节点走，整栏重画也不丢），
   页面上线后只切状态：`aiBtnState(btn, true|false)`。
   o = { label（必填）, busy（忙时那一句话）, busyOn（当前是不是忙）, title, id, mini, disabled }
   --------------------------------------------------------------------------- */
window.aiBtnHTML = function aiBtnHTML(o) {
  const oo = o || {};
  const label = String(oo.label || '');
  const busy = String(oo.busy || '');
  const on = !!oo.busyOn && !!busy;
  return '<button class="tool ai' + (oo.mini ? ' mini' : '') + '" type="button"'
    + (oo.id ? ' id="' + window.esc(oo.id) + '"' : '')
    + (oo.title ? ' title="' + window.esc(oo.title) + '"' : '')
    + ' data-idle="' + window.esc(label) + '"' + (busy ? ' data-busy="' + window.esc(busy) + '"' : '')
    + ((oo.disabled || on) ? ' disabled' : '')
    + '><span class="ic">' + window.icon('sparkles', oo.mini ? 13 : 14) + '</span>'
    + '<span class="tx">' + window.esc(on ? busy : label) + '</span></button>';
};
/* 忙 / 闲只换 `.tx` 那一行字，顺带把 disabled 一起切了（一颗写着「正在跑」却能连点的按钮，
   双击就是两轮并行请求、双倍扣费）。取不到 `.tx`（那颗按钮本来只有图标没有字）时一个字都不动 ——
   不许把图标抹掉。没有 `data-busy`（画的时候没登记忙话）就只切 disabled。 */
window.aiBtnState = function aiBtnState(el, on) {
  if (!el || !el.querySelector) return;
  el.disabled = !!on;
  const tx = el.querySelector('.tx');
  if (!tx) return;
  const idle = el.getAttribute('data-idle');
  if (idle == null) return;
  const busy = el.getAttribute('data-busy');
  tx.textContent = (on && busy) ? busy : idle;
};

/* ============================================================================
   GoPage —— 「跳到另一页」只有这一份
   页面都住在同一份文档里（web/app.js 的 hash 路由 + KeepAlive 页面池），所以换页必须
   交给外壳的 appShow：侧栏高亮跟着动、地址栏跟着变、已建过的页面只切可见性不重建。
   页面自己 `location.href = 'usage.html'` 会把整份 SPA 重新加载一遍。
   只有「这一份页面是独立打开的、没有外壳」时才回退到 href（旧地址别名也走这条）。
   带查询串的写法由路由解析：GoPage.go('assets.html?q=…') / ('studio.html?t=video')。
   用法：GoPage.btn('usage.html', '用量与余额') 出标记 → GoPage.bind(root) 接点击。
   ========================================================================== */
window.GoPage = {
  go(file) {
    const f = String(file || '');
    if (!f) return;
    try {
      /* 外壳里（iframe）交给 parent；已经迁到 Vue、与路由同文档的页面交给 window.appShow。
         少了后面那一半，Vue 页面点「去用量」会走 location.href —— 整份 SPA 重新加载。 */
      const host = (window.parent && window.parent !== window) ? window.parent : window;
      if (typeof host.appShow === 'function') { host.appShow(f, true); return; }
    } catch (e) { /* 跨域 / 没有外壳：走下面那条 */ }
    location.href = f;
  },
  btn(file, label) {
    return '<button type="button" class="tool mini" data-go="' + String(file || '').replace(/"/g, '') + '">'
      + String(label || '去看看') + '</button>';
  },
  /* 用一个委托接住整个容器里的所有入口：`setStatus` 写进去的按钮是后来才出现的，
     逐个找 id 绑定会在重画之后漏掉。 */
  bind(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('[data-go]').forEach(b => {
      if (b._goBound) return;
      b._goBound = 1;
      b.onclick = e => { e.stopPropagation(); this.go(b.getAttribute('data-go')); };
    });
  },
};

/* 只有「从窗口外拖进来的文件」才算上传。在页面里拖一张图，浏览器也会把它塞进
   dataTransfer.files，但它同时带 text/html / text/uri-list —— 拿它当上传，
   收藏页拖一下卡片就多出一条收藏，画布上拖一下节点就多出一个节点。 */
window.isExternalFileDrag = function isExternalFileDrag(e) {
  const dt = e && e.dataTransfer;
  if (!dt) return false;
  const types = Array.from(dt.types || []);
  if (!types.includes('Files')) return false;
  return !types.includes('text/html') && !types.includes('text/uri-list');
};

/* ============================================================================
   copyText —— 复制文本到剪贴板（统一入口）
   优先用 Clipboard API；被浏览器策略拒绝时回退到临时 textarea + execCommand，
   保证在 http 本地环境 / 各种内嵌浏览器里也能复制成功。
   用法：const ok = await copyText('要复制的文本')
   ========================================================================== */
window.copyText = async function copyText(txt) {
  const s = String(txt == null ? '' : txt);
  if (!s) return false;
  try { await navigator.clipboard.writeText(s); return true; } catch { /* Clipboard API 被拒就退回下面那份临时 textarea 兜底 */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = s;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-1000px;left:-1000px;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, s.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
};

/* ============================================================================
   uploadStageText —— 素材上传的阶段文案（AssetTransfer 的 onStage 回调 → 页面状态行）
   阶段由 assetlib.js 的 AssetTransfer 报出：
     fetch     正在取回素材（外部链接经代理 /getfile 取回；同源地址直接读）
     intent    正在向平台申请上传地址（POST uploads）
     put       拿到地址，开始上传字节
     progress  真实进度（{sent,total,pct}）—— 由本地代理按「本机 → 对象存储」那一段回传，
               不是浏览器 → 本机的回环那一段（后者通常一两秒就完了，量它没有意义）
   用法：onStage: (st, info) => { const t = uploadStageText(st, info, '参考图'); if (t) setStatus(t); }
   ========================================================================== */
(function () {
  function fmtBytes(b) {
    const n = Number(b);
    if (!Number.isFinite(n) || n <= 0) return '';
    const u = ['B', 'KB', 'MB', 'GB'];
    let i = 0, v = n;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return (i ? v.toFixed(1) : v) + ' ' + u[i];
  }
  window.fmtBytes = fmtBytes;      // 界面各处「≤ 10 MB」这类文案共用一份
  /* ---------- 日期与时刻文案（全站一份） ----------
     改这一族之前全站有六种抄法：裸 `toLocaleString()`、`'zh-CN' + hour12:false`、
     `toLocaleDateString()` 拼 `toLocaleTimeString([], {2-digit})`、手拼 padStart……
     差别都落在「带不带秒」「显不显示年份」「跟不跟着浏览器 locale 漂」上 ——
     同一条记录在详情面板写「2026/10/15 下午10:59:07」，在资产库写「10/15/2026, 10:59 PM」，
     在用量页写「10/15 22:59」，在收藏页又不带秒。裸调那几个 locale API 更是换台机器就换一种写法。
     统一成手拼的 ASCII 数字：dayKey `2026-10-15` / fmtHM `22:59` / fmtHMS `22:59:07` / fmtWhen `2026-10-15 22:59`
     / fmtWhenSec `2026-10-15 22:59:07`。
     **放在 ui.js 而不是 workbench.js**：用量页与外壳不加载 workbench.js，而每一页都加载 ui.js
     （与上面 fmtBytes 同一层的理由一模一样）。
     ⚠ 这一族不许写成 `String(…).padStart(2, '0') + ':' + String(…).padStart(2, '0')` 那个形状 ——
       播放器读数那一份（workbench.js 的 Wb.fmtClock）是全站唯一的手拼 mm:ss，
       所以这里走 pad2。
     「没值显示什么」（空串 / '—' / 「还没同步过」）是各个界面自己的事，这一族只管有值时怎么拼。 */
  const pad2 = n => String(Math.max(0, Math.floor(Number(n) || 0))).padStart(2, '0');
  window.pad2 = pad2;               // 导演台命名（naming.js）与全站日期读数共用这一份
  /* null / 空串 / 0 一律当「没有这个时间」，不当 1970 年 —— 调用点普遍写 `ts ? fmtWhen(ts) : '—'`，
     但 `new Date(null)` 是 1970-01-01，漏一层判空就会把「没有时间」显示成一个日期。 */
  const asDate = t => (t instanceof Date ? t : (t == null || t === '' || t === 0 ? new Date(NaN) : new Date(t)));
  function dayKey(t) {
    const d = asDate(t);
    if (!isFinite(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function fmtHM(t) {
    const d = asDate(t);
    return isFinite(d.getTime()) ? pad2(d.getHours()) + ':' + pad2(d.getMinutes()) : '';
  }
  function fmtHMS(t) {
    const d = asDate(t);
    return isFinite(d.getTime()) ? fmtHM(d) + ':' + pad2(d.getSeconds()) : '';
  }
  function fmtWhen(t) {
    const k = dayKey(t);
    return k ? k + ' ' + fmtHM(t) : '';
  }
  /* 带秒那两种是给「同一分钟里会有好几条」的地方：账单 CSV 导出、设置页那两张清单（云同步结果 /
     备份 / 提示词归档）用 fmtWhenSec（导出与清单要能对得上是哪一次），只到时分的那一列旁边另有
     「已耗时」的用 fmtHMS（导演台任务卡片的提交时间、用量页「更新于」）。
     界面上一行一个时间默认一律 fmtWhen —— 别为了「看着更精确」到处换成带秒的那两支。 */
  function fmtWhenSec(t) {
    const k = dayKey(t);
    return k ? k + ' ' + fmtHMS(t) : '';
  }
  window.dayKey = dayKey; window.fmtHM = fmtHM; window.fmtHMS = fmtHMS;
  window.fmtWhen = fmtWhen; window.fmtWhenSec = fmtWhenSec;
  /* ---------- 下载文件名（全站一份） ----------
     收拢前有八处各写一遍，而且**四种口径各不相同**：
       · 非法字符名单：有的带控制字符（页面那三处写 \x00-\x1f）、有的不带（assetlib 那两处、代理那份带）；
       · 换法：换成 -（资产库 / 工作台 / 导演台成片）、换成 _（素材库 / 转存本机）、直接删掉（assetlib 的 nameOf）；
       · 截断：20 / 24 / 60 / 80 各一份；兜底名：file / asset / 素材 / merged / 未命名 各一份。
     于是同一张图从资产库下载与从工作台下载出来的文件名不一样，而「结尾的点与空格会被 Windows
     悄悄去掉」「名字里有换行会被截断成两半」这两条只有素材库那一份处理过。
     收成两块**读法**：`fileSafe` 洗一个字、`fileStamp` 拼一个「年月日-时分秒」。
     **各页那个 `fileNameOf` 留着** —— 它决定「这一页的文件名长什么样」（前缀、标签、扩展名从哪个字段取），
     那是页面自己的事；但它只能用这两块拼，不许再自己写一遍字符名单或 padStart 那一串。
     ⚠ 代理（Node 进程）够不着这里，`proxy.js` 另留一份同名 `fileSafe`，与上面 dayKey / dayPart 同一安排：
       浏览器一份、Node 一份，各自是那一侧的唯一落点。 */
  function fileSafe(s, max) {
    const t = String(s == null ? '' : s)
      .replace(/[\r\n\t]+/g, ' ')        // 换行与制表留着会被文件系统截断成两半
      .replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-')
      .replace(/\s+/g, ' ')
      .replace(/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)/i, '$1_')  // Windows 保留设备名建不出文件
      .replace(/[. ]+$/, '')            // 结尾的点与空格：Windows 保存时悄悄去掉，名字就对不上账
      .trim();
    return (t || '素材').slice(0, max || 24);
  }
  /* 没给时间 = 「现在」；给了但读不出 = 也当现在（`new Date(坏值)` 是 Invalid Date，
     直接拼会出来一串 NaN —— 文件名里出现 NaN 是本项目见过的那种「看着像代码坏」的产物）。 */
  function fileStamp(ts) {
    const raw = (ts == null || ts === '' || ts === 0) ? new Date() : new Date(ts);
    const d = isFinite(raw.getTime()) ? raw : new Date();
    return '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate())
      + '-' + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
  }
  window.fileSafe = fileSafe; window.fileStamp = fileStamp;
  /* 「这一条素材是不是声音」全站只在这里点一次名：同一类有两种写法 —— 本机产物按字节判出来是
     「音频」，平台声明里写的是「音乐」（`assetlib.js` 的 `slotTypes` 两种都给），所以任何判据都得两个名字一起认。
     收拢前它抄了十几遍，其中资产库那份下载名**只认「视频」**，于是一条没有 format 字段的音频
     下载回来叫 `.png`（存进下载文件夹的是一张打不开的图）。
     ⚠ 数组形状不算这一条判据：`types: ['音频', '音乐']`（素材选择器的槽位过滤）是一张给人看的数据表，
        不是「是不是声音」的判断。 */
  function isAudioType(t) { return t === '音频' || t === '音乐'; }
  window.isAudioType = isAudioType;
  /* 「这一条素材按哪种媒体来放」只有三个取值（video / audio / image），且是从类型名推出来的：
     灯箱、工作台、素材挑选器都要问它，所以推法只留这一份 —— 以后多认一种类型名（上面
     isAudioType 里「音频」与「音乐」并排就是这么加进来的）只改这一处，不必挨个页面找。 */
  function mediaKindOf(t) {
    const s = String(t || '');
    return s === '视频' ? 'video' : isAudioType(s) ? 'audio' : 'image';
  }
  window.mediaKindOf = mediaKindOf;
  /* 「文件类型筛选」那一排的档位与顺序全站只有这一份：全部 → 视频 → 图片 → 音频。
     以前四个入口各排各的：收藏与资产库写「图片 视频 音频」，工作台按「这一屏出现过的类型」现攒 ——
     于是音频那一档要等第一条音频到账才冒出来，整排跟着左右挪；同一排 chips 在四页顺序还不一样。
     档位与顺序是用户看着记的东西，不跟着数据到达顺序漂。 */
  const MEDIA_KIND_ORDER = ['视频', '图片', '音频'];
  /* 「全部」那一颗的内部键两页不同（工作台与收藏用 all，资产库用 全部），都算档首。
     三档之外的档名排在末尾，靠稳定排序保持页面自己给它们的相对顺序 —— 不硬塞进三档里的哪一档。 */
  const MEDIA_ALL_KEYS = ['all', '全部'];
  function mediaKindRank(t) {
    const s = String(t || '');
    if (MEDIA_ALL_KEYS.includes(s)) return -1;
    const i = MEDIA_KIND_ORDER.indexOf(s);
    return i < 0 ? MEDIA_KIND_ORDER.length : i;
  }
  /* 一整排档位表：`[内部键, 显示名]` 的数组，直接交给 Wb.kindFilter 的 kinds。
     四档一次给全 —— 「这一档现在 0 条」不是少画一颗的理由。 */
  function mediaKindTabs(allKey) {
    const all = allKey != null ? String(allKey) : 'all';
    return [[all, '全部']].concat(MEDIA_KIND_ORDER.map(k => [k, k]));
  }
  window.mediaKindRank = mediaKindRank; window.mediaKindTabs = mediaKindTabs;
  /* 一份「东西」属于哪一类媒体（image / video / audio），认不出给空串。
     与 mediaKindOf 的分工：那个按**素材条目的类型名**决定画哪种播放器，认不出按图片；
     这个按**来源**判（扩展名 / MIME / 类型名 / 上传的 File），认不出就是认不出 ——
     不能把一份 txt 当图片去存、也不能把一条任务当图片去画。
     以前本机镜像、助手附件、画布生成各写一份 kindOf，扩展名与 MIME 的优先级还不同。 */
  const MEDIA_KIND_EXTS = {
    image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'],
    video: ['mp4', 'webm', 'mov', 'mkv'],
    audio: ['mp3', 'wav', 'flac', 'ogg', 'aac', 'm4a', 'opus'],
  };
  function mediaKindFrom(v) {
    const kindOfName = s => {
      const t = String(s || '').trim().toLowerCase();
      if (t === 'image' || t === '图片' || t === '图像') return 'image';
      if (t === 'video' || t === '视频') return 'video';
      if (t === 'audio' || t === '音频' || t === '音乐') return 'audio';
      return '';
    };
    const kindOfExt = e => {
      const x = String(e || '').toLowerCase().replace(/^\./, '');
      if (!x) return '';
      return Object.keys(MEDIA_KIND_EXTS).find(k => MEDIA_KIND_EXTS[k].indexOf(x) >= 0) || '';
    };
    if (typeof v === 'string') {
      const byName = kindOfName(v);
      if (byName) return byName;
      const byExt = kindOfExt(v.replace(/^.*[\\/]/, '').replace(/^.*\./, ''));
      if (byExt) return byExt;
      return String(v).indexOf('image/') === 0 ? 'image'
        : String(v).indexOf('video/') === 0 ? 'video'
          : String(v).indexOf('audio/') === 0 ? 'audio' : '';
    }
    if (!v || typeof v !== 'object') return '';
    const byExt = kindOfExt(v.ext || v.format);
    if (byExt) return byExt;
    const byName = kindOfName(v.type || v.kind);
    if (byName) return byName;
    const mime = String(v.mime || v.type || '').toLowerCase();
    if (mime.indexOf('image/') === 0) return 'image';
    if (mime.indexOf('video/') === 0) return 'video';
    if (mime.indexOf('audio/') === 0) return 'audio';
    const m = /\.([a-z0-9]{2,5})$/i.exec(String(v.name || ''));
    return m ? kindOfExt(m[1]) : '';
  }
  window.mediaKindFrom = mediaKindFrom;
  /* 一条素材的下载扩展名（`fileSafe` 那一族的一块读法，2026-10 从四处收成一份）。
     收成之前四份口径互不相同，同一个条目从哪一页下载决定它叫什么：
       · 资产库 `format || (视频?mp4:png)` —— 音频漏了，落到 png；
       · 工作台 `视频?mp4:图片?png:(format||wav)` —— 图片/视频**不看 format**，一张 jpeg 下回来是 .png；
       · AI 助手 `format || (音频?mp3:…)` —— 音频兜底 mp3，与语音台的默认档 wav 不同；
       · 收藏 `format ? '.'+format : ''` —— 没有 format 就没有扩展名，双击打不开。
     口径只有一条：**先认条目自己带的 `format`**（平台列表与本机资产都会填，它就是产物真正的尾缀），
     认不出来（空、带空格、带斜杠）才按类型猜 —— 图片 png / 视频 mp4 / 音频 wav（无损兜底，与语音台默认档一致）。
     类型字段两页不同名（资产库与收藏写 `type`、工作台写 `mtype`），这里两个都认。 */
  function fileExtOf(it) {
    const t = String((it && (it.mtype || it.type)) || '');
    const fmt = String((it && it.format) || '').toLowerCase().replace(/^[.\s]+|[.\s]+$/g, '');
    if (/^[a-z0-9]+$/.test(fmt)) return fmt === 'jpeg' ? 'jpg' : fmt;
    return t === '视频' ? 'mp4' : isAudioType(t) ? 'wav' : 'png';
  }
  window.fileExtOf = fileExtOf;
  /* 一个**上传文件 / Blob** 的扩展名（不带点）。与上面 fileExtOf 的区别是输入不是素材条目：
     先认调用方给的 format（导演台镜像：条目上声明的产物尾缀），再认文件名里的尾缀，
     最后按 MIME 查表；都没有给 bin（素材转存与助手附件以前各写一份，口径还不一样）。 */
  const MIME_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif',
    'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'audio/mpeg': 'mp3',
    'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/flac': 'flac', 'audio/ogg': 'ogg', 'audio/aac': 'aac' };
  function blobExtOf(blob, format) {
    const fmt = String(format || '').replace(/[^a-z0-9]/gi, '').toLowerCase();
    if (fmt) return fmt;
    const m = /\.([a-z0-9]{2,5})$/i.exec(String((blob && blob.name) || ''));
    if (m) return m[1].toLowerCase();
    const full = String((blob && blob.type) || '').toLowerCase();
    if (MIME_EXT[full]) return MIME_EXT[full];
    const sub = (full.split('/')[1] || '').replace(/[^a-z0-9]/g, '');
    return sub ? sub.slice(0, 5) : 'bin';
  }
  window.blobExtOf = blobExtOf;
  /* 「这两个名字算不算同一个」全站只有一把尺子（2026-10-17 从 director.html 的场景名归一收成公共层）。
     它管三件事：导演台判「同一个场景」（AI 分镜追加时并场、手动 `#` 换场、素材库里同名那条认领场景图）、
     素材库判「同一个分组」（`Chars.Lib.groups()` 把「校园篇」与「校园篇 」与「校园 篇」算成一组）、
     以及拆分镜落盘时把 AI 写的 `@名字` 对回库里那一条。
     以前它是 director.html 里一个页面私有函数，于是素材库那三份组名判据各按字面 trim ——
     下拉写着「校园篇（12）」而筛出来只有 10 条，正是「界面上的数字与真筛得动的东西分家」。
     ⚠ 它只抹空白与大小写，**不做近似匹配**（「小雅」与「小雅雅」仍是两个名字）：
       归一判据一旦开始"顺手猜"，并场与筛组就会把不该合的东西合掉，而合掉的东西拿不回来。 */
  function nameKey(t) { return String(t == null ? '' : t).replace(/\s+/g, '').toLowerCase(); }
  window.nameKey = nameKey;
  /* 「供应商类型」那一族的名字与顺序全站只有一份（2026-10-15 从 settings.html 与 ai-chat.js 两份逐字相同的表、
     外加两处手抄的键序收成一份）。
     ⚠ 这一族说的是**一型供应方**，与上面 `isAudioType` / `mediaKindOf` 那一族（**一条素材**）不是同一张表：
       `audio` 在这里叫「语音」（设置页那一排档名、助手报告里的类型），在素材那一族叫「音频」。
       合成一张表会让设置页的档名变成「音频类」、资产库的筛选项变成「语音」—— 差的就是这两句话。
     `PROV_KINDS` 以前页面写一份、助手再抄一份：注册表加了第五类时那一排 tab 不会跟着长。 */
  /* 四档 = **供应商提供哪一类服务**（不是模型能吃什么：文字型号能收图片 / 声音 / 视频
     是那个型号的输入能力，设置放在那个账号卡的型号面板里）。
     名字写全，免得「语音」被当成「声音输入」、「文字」与「多模态输入」混成一件事。 */
  const PROV_KIND_ZH = { image: '图片生成', video: '视频生成', audio: '语音合成', text: '文字 AI' };
  function provKindZh(k) { return PROV_KIND_ZH[k] || String(k || ''); }
  /* 四档的顺序 = 设置页那一排 tab 的顺序 = 助手报告里分档的顺序 */
  function provKinds() { return Object.keys(PROV_KIND_ZH); }
  window.provKindZh = provKindZh; window.provKinds = provKinds;
  /* base64 → Uint8Array → Blob 的那段循环以前在 4 个地方各抄一份（导演台导出、拍短剧音色试听、
     资产库字节转存、ui.js 自己的 DataSync 还原 Blob 行）。放在 ui.js 是因为它是唯一
     每个页面都先加载的那一层 —— 放 assetlib.js 的话 ui.js 内部要用它就多一个加载顺序前提。 */
  function b64Bytes(b64) {
    const bin = atob(String(b64 || ''));
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }
  window.b64Bytes = b64Bytes;
  window.uploadStageText = function uploadStageText(stage, info, label) {
    const who = label || '素材';
    if (stage === 'fetch') return '正在取回' + who + '…';
    if (stage === 'prepare') return '正在检查' + who + '音轨…';
    if (stage === 'prepared') return info ? who + '已补静音音轨…' : who + '已有音轨，原文件不变…';
    if (stage === 'intent') return '正在申请' + who + '上传地址…';
    if (stage === 'put') return '正在上传' + who + '…';
  if (stage === 'transfer') return '正在转存' + who + '…';
    if (stage === 'progress') {
      const i = info || {};
      const fmt = (window.Wb && window.Wb.fmtSize) ? window.Wb.fmtSize : fmtBytes;
      const sent = i.sent ? fmt(i.sent) : '';
      const total = i.total ? fmt(i.total) : '';
      const size = (sent && total) ? sent + ' / ' + total : (sent || total || '');
      /* 100% 只说明「字节发完了」：对象存储还要处理一会儿才回结果（大文件可能要等几秒），
         所以这里换成「等待确认」，别让界面看着像卡住了。 */
      if (i.pct != null && i.pct >= 100) return '正在上传' + who + '… 已发完' + (size ? ' ' + size : '') + '，等待服务器确认';
      const pct = (i.pct != null && i.pct >= 0) ? i.pct + '%' : '';
      const tail = [pct, size].filter(Boolean).join(' ');
      return '正在上传' + who + '…' + (tail ? ' ' + tail : '');
    }
    return '';
  };
})();
