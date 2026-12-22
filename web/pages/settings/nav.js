/* 设置页域：目录轨与卡片流（折叠 / 索引 / 搜索命中 / 滚动跟随） —— 由 settings.js 按卡片域机械拆出（纯搬移，不改逻辑与文案）。
   跨域依赖只走 createSettingsNav(deps) 递入；后建域的函数由装配层给转发、调用时现取，
   与拆分前同一闭包里函数声明提升同义。注册表与环境密钥住 state.js。 */
import { watch } from '../../../vue.runtime.esm-browser.prod.js';

export function createSettingsNav(deps) {
  const {
    ic, qa, rootEl, setDocEl, setQ, setQEl, setRailEl,
    navHasFilter, navPos, navSum, navSumErr, navSumShort,
    dataMsg, backupMsg, cloudMsg, cacheMsg, promptMsg, skillMsg, asrMsg, searchMsg,
  } = deps;

  /* ---------- 可折叠的一块（供应商卡里的「型号清单」） ----------
     小器一只：data-fold-key = 状态存哪个键；带 data-fold-once 的一类**不记**（每次都折着）。
     幂等靠 el._foldWired；每次 renderProv 换掉 innerHTML 之后要重新 initFolds。 */
  function initFolds(host) {
    const scope = host || rootEl.value;
    if (!scope) return;
    [...scope.querySelectorAll('[data-fold-key]')].forEach(c => {
      if (c._foldWired) return;
      const btn = c.querySelector('.fold-toggle');
      if (!btn) return;
      c._foldWired = true;
      const once = c.hasAttribute('data-fold-once');
      const paint = () => {
        const open = c.classList.contains('open');
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        const txt = btn.querySelector('.fold-txt') || btn;
        txt.textContent = open ? '收起' : '展开';
      };
      /* 程序也要能开这一处（搜到「本机维护」那一组里的行时得先展开才看得见命中）：
         留一个不写盘的口，免得外面靠 classList 手改之后按钮上的「展开/收起」文字与 aria 留在旧状态。 */
      c._foldPaint = paint;
      c._foldSet = v => { if (c.classList.contains('open') === !!v) return; c.classList.toggle('open', !!v); paint(); };
      c.classList.toggle('open', !once && window.LS.get(c.dataset.foldKey) === '1');
      paint();
      btn.onclick = () => {
        c.classList.toggle('open');
        paint();
        if (once) return;
        window.LS.set(c.dataset.foldKey, c.classList.contains('open') ? '1' : '0');
      };
    });
  }

  /* ---------- 左：目录轨（索引） + 右：那条连续的文档 ----------
     这一页有两栏：左边是目录（5 组 15 行，一行一个栏目标题），
     右边是 15 张卡排成的一条文档（组标题钉在顶上，状态行钉在底下）。
     目录、组名、栏目标题全部**从 DOM 现读**（下面这几个函数），JS 里没有第二份清单 ——
     否则轨上那一行与卡里画着的那一项就会各说各话。 */
  let navQueued = 0;
  let navRO = null;
  let navMO = null;
  let navScrollQueued = 0;
  let flashTimer = null;
  let settleTimer = 0;
  let curNavId = '';           /* 现在停在文档里的哪一栏（轨上亮的那一行） */
  let scrollHolding = false;
  /* 这一轮每张卡里命中的行（syncNav 现算一次，卡标题那枚「N 处命中」与轨上那枚数都读它）。 */
  const cardHits = new Map();
  /* 组名读 DOM 里那一行标题；折叠那一组的标题在按钮里（后面还跟着「展开」两个字，只取 .fold-title）。 */
  const groupNameOf = sec => {
    const h = sec && sec.querySelector ? sec.querySelector('.set-group-h') : null;
    const t = h ? ((h.querySelector('.fold-title') || h).textContent || '') : '';
    return t.trim() || (sec && sec.dataset ? sec.dataset.group : '') || '';
  };
  const groupEls = () => (rootEl.value ? [...rootEl.value.querySelectorAll('.set-group[data-group]')] : []);
  /* 卡 = 组下面那一层的 .card（折叠那一组的卡在 .fold-body 里）；hidden 的卡（自定义那张还没展开）不算一栏。 */
  function cardsOf(sec) {
    if (!sec) return [];
    return [...sec.querySelectorAll(':scope > .card, :scope > .fold-body > .card')].filter(c => c && !c.hidden);
  }
  function navCards() { return groupEls().flatMap(cardsOf); }
  /* 目录轨上的行 = **每一张卡**（一张卡一行）。
     语音识别 / 联网搜索各有自己的一张卡（通道设置不属于任何一家供应商），
     所以它们与别的卡一样各占一行；供应商卡里只留能力行，不再把这两张表单塞进账号卡。 */
  function navRows() { return navCards().filter(c => c.dataset && c.dataset.nav); }
  /* 卡标题里只认文字：命中数那枚 .set-hcnt 是自己塞进去的，读数前先摘掉。 */
  function navTitleOf(c) {
    const h = c.querySelector('h2');
    if (!h) return '（这一栏没有标题）';
    const clone = h.cloneNode(true);
    clone.querySelectorAll('.set-hcnt').forEach(x => x.remove());
    return clone.textContent.trim() || '（这一栏没有标题）';
  }

  /* ---------- 目录轨：画那棵树 ----------
     一行 = 图标 + 栏目标题。只做索引：不摆当前值（用户点名：左栏右边那一列压短字太吵，
     值到右边那张卡里看）。 */
  function paintRail() {
    const box = setRailEl.value;
    if (!box) return;
    const filtering = !!(setQ.value || '').trim();
    let html = '';
    groupEls().forEach(sec => {
      const rows = cardsOf(sec).filter(c => c.dataset && c.dataset.nav);
      if (!rows.length) return;
      html += '<div class="set-rail-g"><span class="t">' + window.esc(groupNameOf(sec)) + '</span>'
        + '<span class="n">' + rows.length + '</span></div>';
      rows.forEach(c => {
        const id = c.dataset.nav;
        const hits = cardHits.get(c) || [];
        const on = id === curNavId;
        const icEl = c.querySelector('.card-h .card-ic');
        const ico = (icEl && icEl.innerHTML) || window.icon('folder', 16);
        html += '<a class="set-rail-i' + (on ? ' on' : '') + (filtering && !hits.length ? ' dim' : '')
          + '" href="#" data-nav="' + window.esc(id) + '" title="' + window.esc(navTitleOf(c)) + '">'
          + '<span class="set-rail-ic">' + ico + '</span>'
          + '<span class="set-rail-n">' + window.esc(navTitleOf(c)) + '</span></a>';
      });
    });
    /* 整棵树是 innerHTML 重来的，而这一栏自己就是滚动容器（宽窗竖滚 / 窄窗横滚）：
       筛选时每敲一个字重画一次，滚到下半截的目录轨会被夹回起点。公共件按「第几行」还位。
       ⚠ 轨上那一行的跳转（scrollToEl）走的是**右边那条文档**，不在这一次重画里，不受影响。 */
    window.Wb.viewport.keep(box, () => {
      box.innerHTML = html;
      /* 点哪一行 → 右栏平滑滚到那一张卡（走本页唯一的滚动出口 scrollToEl）。
         筛选期间点的是没命中的那一行 → 先把筛选撤了再滚过去（否则滚过去看不见）。
         这一栏在收着的组里（本机维护默认收着）→ 先展开再滚过去；
         展开这一下**不写盘**（openFold 走的是程序化展开，见 initFolds）。 */
      box.querySelectorAll('.set-rail-i').forEach(el => {
        el.onclick = e => {
          e.preventDefault();
          const id = el.getAttribute('data-nav') || '';
          if (el.classList.contains('dim')) { setQ.value = ''; syncNav(); }
          const doc = setDocEl.value;
          const card = doc ? doc.querySelector('.card[data-nav="' + id + '"]') : null;
          setCurNav(id);
          if (!card) return;
          const sec = card.closest('.set-group');
          if (sec) openFold(sec);
          requestAnimationFrame(() => scrollToEl(card));
        };
      });
    });
  }
  /* 滚动时只换高亮，不重画整棵树（重画会把滚动位置与展开状态弄丢）。 */
  function markCurRail(id) {
    const box = setRailEl.value;
    if (!box) return;
    box.querySelectorAll('.set-rail-i').forEach(el => {
      el.classList.toggle('on', el.getAttribute('data-nav') === id);
    });
    /* 窄屏目录轨是横向条：当前项要跟着滚到能看见的位置。
       只动 scrollLeft，不调 scrollIntoView —— 这一页的滚动出口仍然只有 scrollToEl。 */
    const cur = box.querySelector('.set-rail-i.on');
    if (cur && box.scrollWidth > box.clientWidth + 2) {
      const br = box.getBoundingClientRect(), cr = cur.getBoundingClientRect();
      box.scrollLeft += (cr.left - br.left) - (box.clientWidth - cr.width) / 2;
    }
  }
  /* 底部那一行：现在在第几项（在一条 8000px 的文档里，「我在哪」得一直看得见）。 */
  function updatePos() {
    const rows = navRows();
    const i = rows.findIndex(c => (c.dataset.nav || '') === curNavId);
    navPos.value = i < 0 ? '' : ('第 ' + (i + 1) + ' / ' + rows.length + ' 项 · ' + navTitleOf(rows[i]));
  }
  function setCurNav(id) {
    if (id === curNavId) return;
    curNavId = id;
    markCurRail(id);
    updatePos();
  }

  /* 这一页**唯一**的滚动出口（目录轨跳转、搜索命中、打开自定义供应商卡都走它）：
     右边那条文档自己滚（.set-doc-scroll），卡顶要停在**钉住的组标题**下面，
     靠的是 CSS 里那条 scroll-margin-top = --setanchor（组标题多高就让多少）。
     命中行（.krow / .sub …）根本不带那条 margin —— 按旧高度算出来的位置就差那一截。
     所以先重测高度再滚，并在滚动落定后补一次校正：
     折叠里那几栏的行是异步补出来的（体检 / 用量 / 清单行），高度会在滚动途中变。
     跳转途中 scrollHolding 挂起滚动跟随（onScrollNav），落定才交还 —— 不然平滑滚动路过
     上一组时，事件会把点完的那一行改回去，一闪再闪。
     ⚠ 别再在这一页写第二处裸 `scrollIntoView`：那一种滚法不给钉住的组标题让位，也不会补校正。 */
  function anchorH() {
    const doc = setDocEl.value;
    if (!doc) return 44;
    const hs = doc.querySelectorAll('.set-group-h');
    let h = 0;
    hs.forEach(x => { const r = x.getBoundingClientRect(); if (r.height > h) h = r.height; });
    return Math.round(h) + 14;
  }
  function setDocAnchor() {
    const doc = setDocEl.value;
    if (!doc) return;
    doc.style.setProperty('--setanchor', anchorH() + 'px');
    /* Skill 轨的 max-height 要按**这条文档的滚动口**算：100vh 里还含着页头与状态行，
       矮窗下按它算出来的轨比滚动口还高，轨底被裁掉。0 是还没排版的读数，不覆盖。 */
    const h = Math.round(doc.clientHeight);
    if (h > 0) doc.style.setProperty('--setdoc-h', h + 'px');
  }
  function scrollToEl(el, block) {
    const doc = setDocEl.value;
    if (!doc || !el) return;
    scrollHolding = true;
    setDocAnchor();
    el.scrollIntoView({ block: block || 'start', behavior: 'smooth' });
    let tries = 0;
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(settleJump, 520);
    function settleJump() {
      settleTimer = 0;
      if (!setDocEl.value || !el.isConnected) { scrollHolding = false; navFollow(); return; }
      setDocAnchor();
      const r = el.getBoundingClientRect(), rr = doc.getBoundingClientRect();
      const want = block === 'center' ? Math.round(rr.height / 2) : anchorH();
      if (Math.abs((r.top - rr.top) - want) > 10) {
        /* 补校正也是平滑滚，落定再验一遍；最多补三回，用户中途抢滚就不拉扯了。 */
        if (++tries > 3) { scrollHolding = false; navFollow(); return; }
        doc.scrollTo({ top: doc.scrollTop + (r.top - rr.top) - want, behavior: 'smooth' });
        settleTimer = setTimeout(settleJump, 520);
        return;
      }
      scrollHolding = false;
      navFollow();
    }
  }
  /* 折叠那一段（本机维护那一组）：命中落在里面时得先展开，否则「命中 3 处」点在收着的组里看不见。
     只借这一页已有的 fold-key 机制，展开这一动作**不写盘**（下次打开照旧是收着的）。 */
  function openFold(sec) {
    if (!sec || !sec.classList.contains('foldable')) return;
    if (sec._foldSet) sec._foldSet(true); else sec.classList.add('open');
  }
  /* 搜的是这一行里看得见的字（标题、说明、标签、提示），不含输入框里用户自己敲的内容。 */
  const hayOf = c => ((c.textContent || '') + ' '
    + [...c.querySelectorAll('input,textarea,select,button')].map(x => x.placeholder || x.title || '').join(' ')).toLowerCase();
  /* 命中落到**行**上。一行 = 一个 krow / 一张账号卡 / 一段说明 …
     大盒里套小盒的（账号卡里面有 krow 与型号行）只标最里面那一条，免得两层底色叠在一起。
     几个词凑不齐在同一行时退回「含任一个词的行」—— 搜「密钥 同步」这种，别一个命中都不给。 */
  const ROW_SEL = '.krow, .sub-line, .acct, .crow, .capadd, .polish-block, .cloud-box, .cloud-row, .sk-item,'
    + ' .ui-note, .cus-acts, .search-hit, .ref, .mlist-row, .preset';
  function rowHits(card, terms) {
    if (!terms.length) return [];
    const cand = [...card.querySelectorAll(ROW_SEL)];
    const hay = cand.map(hayOf);
    const filterRows = mode => cand.filter((r, i) => (mode === 'all'
      ? terms.every(t => hay[i].indexOf(t) >= 0)
      : terms.some(t => hay[i].indexOf(t) >= 0)));
    const hits = filterRows('all');
    const list = hits.length ? hits : filterRows('any');
    return list.filter(r => !list.some(o => o !== r && r.contains(o)));
  }
  /* 卡标题后面那一枚「N 处命中」：没有命中就整枚摘掉，读数时才不会被它带进去（见 navTitleOf）。 */
  function paintCardMark(c, n) {
    const h = c.querySelector('h2');
    if (!h) return;
    const b = h.querySelector(':scope > .set-hcnt');
    if (!n) { if (b) b.remove(); return; }
    if (b) b.textContent = n + ' 处命中';
    else {
      const el = document.createElement('span');
      el.className = 'set-hcnt';
      el.textContent = n + ' 处命中';
      h.appendChild(el);
    }
  }
  let navWasFiltering = false;
  function syncNav() {
    const secs = groupEls();
    const terms = (setQ.value || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    const filtering = !!terms.length;
    /* P5.1：空搜索、且上一轮也没在筛选时，不必逐卡逐行再扫一遍——
       terms 为空时 rowHits 必然返回 []，这一趟的落点与慢路径完全一致，
       只是省掉整页卡片的 querySelectorAll + paintCardMark。
       刚从「筛选中」切回空搜索的那一次仍走下面的慢路径，把标记收拾干净。 */
    if (!filtering && !navWasFiltering) {
      navHasFilter.value = false;
      navSumErr.value = false;
      navSum.value = '';
      const total = navRows().length;
      navSumShort.value = secs.length + ' 组 · ' + total + ' 项';
      paintRail();
      navFollow();
      return;
    }
    navWasFiltering = filtering;
    qa('.set-hit').forEach(el => el.classList.remove('set-hit'));
    const groupHits = {};
    let hitCards = 0, hitRows = 0;
    secs.forEach(sec => {
      let gRows = 0;
      cardsOf(sec).forEach(c => {
        const hits = rowHits(c, terms);
        cardHits.set(c, hits);
        c.classList.toggle('set-off', filtering && !hits.length);
        paintCardMark(c, hits.length);
        hits.forEach(r => r.classList.add('set-hit'));
        gRows += hits.length;
        if (!filtering || hits.length) hitCards++;
      });
      groupHits[sec.dataset.group] = gRows;
      /* 整组都没有命中的，连组标题一起收起来（不然筛选完只剩几栏还挂着五个组名）。 */
      sec.classList.toggle('set-off', filtering && !gRows);
      if (gRows) openFold(sec);
      hitRows += gRows;
    });
    navHasFilter.value = filtering;
    navSumErr.value = filtering && !hitRows;
    const total = navRows().length;
    navSumShort.value = !filtering
      ? (secs.length + ' 组 · ' + total + ' 项')
      : ('「' + terms.join(' ') + '」命中 ' + hitRows + ' 行 · ' + hitCards + ' / ' + total + ' 项');
    /* 轨上那一句只在「一个字都没命中」时出现：命中数已经在轨底那一行里。 */
    navSum.value = navSumErr.value
      ? ('「' + terms.join(' ') + '」没有命中')
      : '';
    paintRail();
    navFollow();
  }
  function clearNav() {
    setQ.value = '';
    syncNav();
    if (setQEl.value) window.focusQuiet(setQEl.value);
  }
  /* 回车滚到第一处**画得出来的**命中，再短暂亮一下（底色本来就在，闪的是「就是这一行」）。
     命中落在收着的那一组里时屏幕上没有：计数照实算，跳转只滚到画得出来的第一处 ——
     一处都画不出来就说明白是「收着的那一组」，不假装跳过去了。 */
  function gotoFirstHit() {
    const all = qa('.set-hit');
    const first = all.filter(painted)[0];
    if (!first) {
      if (all.length) Toast.warn('这一轮命中的 ' + all.length + ' 行在收起的那一组里 —— 先展开那一组再按回车');
      else if ((setQ.value || '').trim()) Toast.warn('这一轮没有命中行，改一两个字再试');
      return;
    }
    scrollToEl(first, 'center');
    qa('.set-flash').forEach(el => el.classList.remove('set-flash'));
    first.classList.add('set-flash');
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      qa('.set-flash').forEach(el => el.classList.remove('set-flash'));
      flashTimer = null;
    }, 1400);
  }
  function onNavKey(e) {
    if (e.key === 'Escape') { setQ.value = ''; syncNav(); return; }
    if (e.key === 'Enter') { e.preventDefault(); gotoFirstHit(); }
  }
  /* 画不出来的行（hidden 的那一块）不算命中点 —— 按回车跳到那样一行时落点被夹回页面顶，
     用户看见的是「什么都没发生」。口径：计数照实算，跳转只滚到**画得出来的第一处**。 */
  const painted = el => !!el && el.offsetParent !== null;
  /* 滚到哪儿，目录轨就亮哪一项：拿视口上三分之一那条线当锚点 ——
     锚点落在哪张卡里就亮哪张；正好在两张卡之间（组标题那一段）就亮刚过去的那张。
     滚到底了：最后一张卡算当前（否则最后一栏永远亮不到）。 */
  function activeCard() {
    const doc = setDocEl.value;
    if (!doc) return null;
    const rows = navCards().filter(c => c.dataset && c.dataset.nav);
    if (!rows.length) return null;
    const dr = doc.getBoundingClientRect();
    const line = dr.top + Math.min(180, Math.round(doc.clientHeight * 0.32));
    let best = null;
    for (const c of rows) {
      const r = c.getBoundingClientRect();
      if (r.top <= line) best = c; else break;
    }
    if (doc.scrollTop + doc.clientHeight >= doc.scrollHeight - 6) best = rows[rows.length - 1];
    return best;
  }
  /* 按当前滚动位置改判一次（滚动事件与程序化跳转落定共用这一份）。
     ⚠ 跳转途中（scrollHolding）不许改判 —— 平滑滚动路过的那几栏会把刚点的那一行改回去，
     一闪再闪。落定之后 settleJump 交还 scrollHolding 再判一次，那一次才是真的。 */
  function navFollow() {
    if (scrollHolding) return;
    const c = activeCard();
    if (!c) return;
    setCurNav(c.dataset.nav || '');
  }
  function onScrollNav() {
    if (navScrollQueued || scrollHolding) return;
    navScrollQueued = requestAnimationFrame(() => {
      navScrollQueued = 0;
      navFollow();
    });
  }
  function setupNav() {
    setDocAnchor();
    const doc = setDocEl.value;
    if (doc) {
      doc.addEventListener('scroll', onScrollNav, { passive: true });
      /* 组标题那几行的高度会随窗口宽度变（说明那一行折行）—— 停靠位跟着它挪。 */
      if (window.ResizeObserver) {
        navRO = new ResizeObserver(() => { setDocAnchor(); });
        doc.querySelectorAll('.set-group-h').forEach(h => {
          try { navRO.observe(h); } catch (e) { /* 观察不了就罢了：停靠位退回初始值 44px */ }
        });
        /* 文档滚动口自己的高度也跟着窗口 / 状态行变（--setdoc-h 的来路）。 */
        try { navRO.observe(doc); } catch (e) {}
      }
    }
    window.addEventListener('resize', setDocAnchor);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(setDocAnchor).catch(() => {});
    /* 两类变化都要跟着重算：① 某一栏被页面自己临时打开 / 收起（hidden 一变，目录就该变）；
       ② 栏里的行是异步补出来的（体检、用量、供应商卡、清单行）—— 命中数与底色得跟上。
       自己刚写进去的那几处（目录轨、卡标题上那枚命中数）不算「页面变了」，否则就是自己勾自己。 */
    try {
      const main = rootEl.value;
      navMO = new MutationObserver(ms => {
        if (!ms.some(x => {
          const t = x.target;
          return !!t && t.nodeType === 1 && !(t.closest && (t.closest('.set-rail') || t.closest('.set-hcnt')));
        })) return;
        clearTimeout(navQueued);
        navQueued = setTimeout(syncNav, 120);
      });
      navMO.observe(main, { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true });
    } catch (e) {}
    syncNav();
  }

  /* 临时回执只进浮层；消费后清空，同一句操作结果再次发生时也能显示。 */
  [dataMsg, backupMsg, cloudMsg, cacheMsg, promptMsg, skillMsg, asrMsg, searchMsg].forEach(message => {
    watch(message, text => {
      if (!text) return;
      message.value = '';
      Toast.status(window.esc(text));
    }, { flush: 'sync' });
  });

  return {
    initFolds, groupEls, cardsOf, navTitleOf, syncNav, clearNav, onNavKey,
    setupNav, onScrollNav, setDocAnchor,
    disposeNav: () => {
      if (setDocEl.value) setDocEl.value.removeEventListener('scroll', onScrollNav);
      window.removeEventListener('resize', setDocAnchor);
      if (navRO) { try { navRO.disconnect(); } catch (e) {} navRO = null; }
      if (navMO) { try { navMO.disconnect(); } catch (e) {} navMO = null; }
      clearTimeout(navQueued);
      if (navScrollQueued) cancelAnimationFrame(navScrollQueued);
      if (flashTimer) clearTimeout(flashTimer);
    },
  };
}
