/* 工作台公共任务层 · 分页/续拉/计数/展示切换与列表说明，门面装配。 */
export function createWbPager(ctx) {
  const { esc, anchorCardFocus, emptyHTML } = ctx;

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

  return {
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
        /* more 模式 DOM 上限：窗口最多留 12 页卡片（pageSize 24 时 288 张），
           再往下续拉时最早的卡片从 DOM 摘掉（数据仍在 items 里，筛选/计数不受影响；
           reveal 跳回早期条目时窗口跟着移过去）。不设上限时滚到底就是几千张卡
           全挂在 DOM 里，布局与内存一起涨。翻页模式本来就只画一页，不受此限。 */
        const MORE_CAP = PAGE_SIZE * 12;
        let windowEnd = null;   /* reveal 点名早期条目时窗口的右端；null = 跟着尾巴走 */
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
          reset() { page = 0; morePages = 1; paintedPage = 0; windowEnd = null; },
          /* 让第 index 条落到可见范围里：返回 true 表示范围变了、页面要重画。
             翻页模式跳页；本地续拉模式放开到覆盖这一条的那一页。
             服务端续拉（工作台右栏）里这一条可能根本没取回来，返回 false 让页面自己决定怎么补。 */
          reveal(index) {
            const i = Math.floor(Number(index));
            if (!Number.isFinite(i) || i < 0) return false;
            const want = Math.floor(i / PAGE_SIZE);
            if (mode === 'more') {
              if (!localMore) return false;
              const end = windowEnd == null ? shown() : Math.min(windowEnd, shown());
              if (i >= Math.max(0, end - MORE_CAP) && i < end) return false;
              if (want + 1 > morePages) morePages = want + 1;
              windowEnd = Math.max((want + 1) * PAGE_SIZE, i + 1);
              return true;
            }
            if (page === want) return false;
            page = want;
            return true;
          },
          /* 滚到底再多放一页（本地续拉）：已经全放开了返回 false，页面不用自己比条数 */
          morePage() {
            if (!localMore || shown() >= all().length) return false;
            windowEnd = null;   /* 继续往下滚：窗口回到尾巴 */
            morePages++;
            return true;
          },
          /* 当前窗口是否已顶到 DOM 上限（判据与排查用）。 */
          get capped() { return mode === 'more' && (localMore ? shown() : all().length) > MORE_CAP; },
          MORE_CAP,
          /* 当前页要显示的条目 */
          slice(list) {
            const l = list || all();
            if (mode === 'more') {
              const endAll = localMore ? shown(l.length) : l.length;
              const end = windowEnd == null ? endAll : Math.min(windowEnd, endAll);
              return l.slice(Math.max(0, end - MORE_CAP), end);
            }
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

  };
}
