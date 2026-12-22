/* 工作台公共任务层 · 缩略图缓存，门面装配。 */
export function createWbThumbs(ctx) {
  const { esc } = ctx;
/* 过期签名任务的共享换新队列（_healJob 用）：攒 800ms 一批，同一素材在途只发一次。 */
let HEAL_QUEUE = [], HEAL_TIMER = 0, HEAL_WAIT = null;
  return {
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

  };
}
