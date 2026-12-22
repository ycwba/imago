/* 本机资产的动作：写盘前问余量、启动清扫临时文件、用量清点、本地文件发字节。
   身份在 identity.js、扫描在 scan.js、账在 ledger.js，装配在 server/local-assets-store.js。 */
'use strict';
const fs = require('fs');
const path = require('path');
const { SIG_SAMPLE_BYTES: SIG_SAMPLE } = require('./identity.js');

function createLocalActions(deps) {
  const { DIR, INDEX_DIR, dataDirPath, log, MIME, SKIP_DIR_NAMES,
    absKey, absInRoot, realInRoot, entryAbsOf, localSigOf,
    dirScan, resolveInScan, indexStore, localIndexRead,
    localUpKey, productKindOfName, typeLabel, localAssetWhen, LOCAL_INDEX_MAX } = deps;

  /* ---------- 写媒体之前先问一句「这块盘还剩多少」 ----------
     以前是等 ENOSPC 抛出来才报错，而那一句多半落在 handler 的 catch 里只进日志：
     界面上看到的是卡片当场换图、toast 说「已保存」，刷新后资产库里没有它 ——
     「说成功了而其实没落盘」是本项目反复拦的那一类（「存盘失败必须看得见」）。
     三条口径：
     ① **只在本机问、不起子进程**：`fs.statfsSync` 拿 `bsize × bavail`（Node 19.6+）。
        老 Node 上没有这个 API 就当「问不出来」，**照原样继续写** —— 量不到空间不是拒绝服务的理由；
     ② 留一份**余量**再比（不是「装得下就写」）：写到刚好把盘填满，下一步失败的会是
        rename / `.bak.json` 备份 / 索引写入，那些失败比这一条难解释得多；
     ③ 说的是人话并且点名是哪一个目录、还差多少 —— 「磁盘错误」四个字没人知道该清哪一块。 */
  const DISK_HEADROOM = 32 * 1024 * 1024;
  const mbOf = b => (b / 1048576).toFixed(b >= 1048576 ? 1 : 2) + ' MB';
  function freeBytesOf(dir) {
    if (typeof fs.statfsSync !== 'function') return null;
    try { const s = fs.statfsSync(dir); return s.bsize * s.bavail; } catch { return null; }
  }
  /* 够 → 返回 null；不够 → 返回那句要回给调用方的话（**不抛**：各条路由的失败出口不一样，
     落盘那条回 JSON、FCPXML 包写进 missing / 错误回执，让调用方自己决定怎么说）。 */
  function whyNoSpace(dir, need, what) {
    const free = freeBytesOf(dir);
    if (free === null || free >= need + DISK_HEADROOM) return null;
    return (what ? what + ' ' : '') + '要写 ' + mbOf(need) + '，而「' + dir + '」所在的盘只剩 ' + mbOf(free)
      + '（还要留 ' + mbOf(DISK_HEADROOM) + ' 余量给改名与备份）—— 腾点空间或换一个盘再试';
  }
  /* ---------- 启动时清掉崩溃残留的临时写入文件 ----------
     两处原子写（`.data/<key>.json` 与 `.data/local-assets/index.json`）都是「写 <目标名>.tmp-<pid>-<随机串> → rename」，
     正常路径要么 rename 走、要么 catch 里 unlink 掉，**只有进程被硬杀 / 断电才会留下**。
     留下的害处不是占地方（一份 JSON 几十 KB）：`GET /data` 的清单与设置页「数据与备份」会把它们
     列成来路不明的条目，而磁盘对账也会把多出来的名字当成一份没登记的产物。
     三条口径：
     ① **只认自己写出来的那一个形状**（`.tmp-<数字>-<2~8 位小写字母数字>` 结尾），
        用户放进这两个目录的文件名再奇怪都不碰 —— 这条路由删的是我们自己的垃圾，不是用户的东西；
     ② **认年龄**（写完不满 15 分钟的一律不动）：同一台机器上可能同时跑着另一个实例，
        它正在写的那个临时文件与残留形状一模一样，只看形状就会删掉别人在途的那一次。
        不用名字里的 pid 判活（Windows 会回收 pid，撞号的残留反而永远清不掉）；
     ③ 尽力而为：读不到目录 / 删不掉只记一行，**绝不影响启动**。 */
  const TMP_STALE_RE = /\.tmp-\d+-[a-z0-9]{2,8}$/;
  const TMP_STALE_MS = 15 * 60 * 1000;
  function sweepStaleTmp(dirs) {
    let n = 0;
    (dirs || [dataDirPath(), INDEX_DIR(), DIR()]).forEach(dir => {
      let names = [];
      try { names = fs.readdirSync(dir); } catch { return; }        // 目录还没建 = 没有残留可言
      names.forEach(name => {
        const f = path.join(dir, name);
        /* 类型子目录再进一层：产物本体现在落在 库根\图片\ 这一档里，
           半成品（`.tmp-` 那份）也跟着落在同一层，只扫库根就永远清不掉它。 */
        let isDir = false;
        try { isDir = fs.statSync(f).isDirectory(); } catch { /* 摸不到就当不是目录 */ }
        if (isDir) { if (dir === DIR() && !SKIP_DIR_NAMES.has(name)) sweepStaleTmp([f]); return; }
        if (!TMP_STALE_RE.test(name)) return;
        try {
          const st = fs.statSync(f);
          if (!st.isFile()) return;
          if (Date.now() - st.mtimeMs < TMP_STALE_MS) return;
          fs.unlinkSync(f);
          n++;
        } catch (e) { log('[清理] 临时文件没删掉（原样留着）：' + f + ' ' + (e.code || e.message)); }
      });
    });
    return n;
  }

  /* ---------- 本机资产库占了多少地方（GET /assets-usage 用，只读） ----------
     为什么必须有这一条：库根是这一台机器上唯一**只增不减**的那一堆 ——
     账封顶 `LOCAL_INDEX_MAX` 条，文件却永远不清（删条目时文件删不掉只报错、不裁账），
     而「同一份产物被存了几次」以前只在 `GET /local-assets` 末尾报一个 `duplicates` 数字，
     界面上没有任何地方把它摊开。于是盘涨到几十 GB 之后，人只知道「C 盘满了」，
     不知道是哪些片子、重复了几份、哪一份最占地方 —— 更没有一条安全的路把它降下来。
     三条口径，缺一条这一格就变成假控件：
     ① **只数、只说，一个字节都不写不删**。删本机产物只有资产库那一页那一条路
       （勾卡片 → 删除 → 二次确认 → `DELETE /local-assets/<id>`，删掉文件才裁账）。
       在这里放一颗「一键清理」等于让一次统计顺带删掉用户的作品 —— 而统计**永远分不出**
       「多余的重复」与「账挤出去了但还要留着的历史产物」（就是下面 `没进账` 那一段），
       所以这份读数只负责把话说清、把出路指对。
     ② 判重用的是这一层认身份的同一把尺：来源去重键 `localUpKey`（host + path，签名参数不参与）
       与采样内容签名 `localSigOf`（长度 + 头尾各 1MB）。与 `localAdopt` 并账、
       `GET /local-assets` 收敛列表是同一套判据 —— 在这一格另写一份「按文件名去重」，
       界面上就会出现「这里说没重复、列表里同一份卡三张」。
     ③ 内容级先按 size 分桶、只有**同字节数**才去算签名，并且一次扫描有**字节预算**：
       签名只读头尾两段（每条最多 2 MB），比整份读便宜两个数量级，但仍然要有界 ——
       同步读盘按住的是整个事件循环（期间轮询、`/asset` 取图、播放全部停摆）。
       超预算的那些**照实说**「还有 N 份同大小的没验」，而不是当它们不存在。
     类型那一档走 `productKindOfName`（只看扩展名表，不吃 `localMediaType` 那句音频兜底）——
     对着一堆文件名猜不出类型的就归「其它」，不替用户编一个类型。 */
  const USAGE_TOP = 6;                         // 「最占地方 / 最旧的」各列几条
  const USAGE_HASH_BUDGET = 96 * 1024 * 1024;  // 一次扫描最多验这么多字节的内容
  const USAGE_LOW_FREE = 1024 * 1024 * 1024;   // 这块盘剩不到这么多就把这一格标黄
  const usageSigCache = new Map();             // 相对路径 → { mtimeMs, size, sig }（没改过就免再读）
  const usageKindOf = name => { const k = productKindOfName(name); return k ? typeLabel(k) : '其它'; };
  /* 「这一份是什么时候有的」→ 毫秒：优先生成时间（localAssetWhen，见它的注释），
     账里那条没有 / 补建出来的那条才退到落盘 mtime。取不出时间就回 0（只用于排序，不参与上色）。 */
  function usageWhenMs(ent, mtimeMs) {
    const raw = localAssetWhen(ent);
    if (raw == null || raw === '') return mtimeMs || 0;
    let t = typeof raw === 'number' ? (raw < 1e12 ? raw * 1000 : raw) : Date.parse(String(raw));
    if (!Number.isFinite(t) || t <= 0) return mtimeMs || 0;
    return t;
  }
  /* 用量体检报告缓存：键 = 库根 + 账本版本 + 30 秒。设置页每开一次都强制全库重扫
     （dirScan(true) 绕过 30s TTL），账没动时那趟全走是白付的；账一变（写 / 删 / 重绑）
     indexStore 的 rev 就变，缓存自然失效。 */
  let usageScanMemo = null;   // { at, root, rev, report }
  const USAGE_SCAN_TTL = 30 * 1000;
  async function localUsageScan(fresh) {
    const dir = DIR();
    if (!fresh && usageScanMemo && usageScanMemo.root === dir && usageScanMemo.rev === indexStore.version()
      && Date.now() - usageScanMemo.at < USAGE_SCAN_TTL) return usageScanMemo.report;
    let 目录 = { 路径: dir, 状态: '可写' };
    try {
      const st = fs.statSync(dir);
      if (!st.isDirectory()) 目录 = { 路径: dir, 状态: '路径上有个同名的文件，不是目录 —— 资产库现在读不到任何产物' };
    } catch (e) {
      目录 = { 路径: dir, 状态: (e && e.code === 'ENOENT')
        ? '还没有这个目录（第一次存产物时代理自己会建）'
        : '读不了这个目录：' + ((e && e.code) || (e && e.message) || e) };
    }

    /* 账读不出来时 localIndexRead 已经把坏文件改名留档、返回空表 —— 那一条本函数不重复处理，
       也不写盘（这里只读）；顶到上限那一档据此照实说。 */
    const idxList = localIndexRead();
    const sc = await dirScan(true);
    /* 每一条账先在磁盘快照里找到自己的文件（路径 → fid → 签名，**不写账**），
       同一份文件只归给第一条账（索引顺序 = 新→旧），其余指向它的条目算「对不上」。 */
    const entByAbs = new Map();
    const 没了 = [];
    for (const x of idxList) {
      if (!x || !x.file) { if (x) 没了.push(x); continue; }
      const hit = await resolveInScan(sc, x);
      if (!hit) { 没了.push(x); continue; }
      const k = absKey(hit.abs);
      if (!entByAbs.has(k)) entByAbs.set(k, x);
    }
    const files = sc.files.map(f => {
      const ent = entByAbs.get(absKey(f.abs)) || null;
      return { name: f.rel, abs: f.abs, size: f.size, mtimeMs: f.mtimeMs, fid: f.fid,
        sig: f.sig || (ent && ent.sig) || '', ent };
    });
    for (const f of files) { f.when = usageWhenMs(f.ent, f.mtimeMs); f.类型 = usageKindOf(f.name); }
    const 总字节 = files.reduce((s, f) => s + f.size, 0);

    /* ---- 按类型 ---- */
    const kindMap = new Map();
    for (const f of files) {
      const g = kindMap.get(f.类型) || { 类型: f.类型, 条数: 0, 字节: 0 };
      g.条数++; g.字节 += f.size; kindMap.set(f.类型, g);
    }
    const 按类型 = [...kindMap.values()].sort((a, b) => b.字节 - a.字节);

    /* ---- 判重：先并成「同一份产物」的组，再按组算多占 ----
       两种身份并成一族（并查集），因为「同一来源的两次镜像」与「字节相同但来源不同」
       说的是同一件事的两半：只按来源认会漏掉换过中转地址重下的那批，只按内容认又说不清
       「是不是同一件作品」。合完之后每组只留最晚那一份，其余记成多占 —— 这样两个口径
       不会把同一份重复算两次。 */
    const nameIdx = new Map();
    files.forEach((f, i) => nameIdx.set(f.name, i));
    const parent = files.map((_, i) => i);
    const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    const join = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; };
    const upMap = new Map();
    for (const f of files) {
      const up = f.ent ? localUpKey(f.ent.upstream) : '';
      if (!up) continue;
      const a = upMap.get(up) || []; a.push(f); upMap.set(up, a);
    }
    let 同来源组 = 0;
    for (const a of upMap.values()) {
      if (a.length < 2) continue;
      同来源组++;
      for (let i = 1; i < a.length; i++) join(nameIdx.get(a[0].name), nameIdx.get(a[i].name));
    }
    /* 内容级：只有 size 在库里出现过 ≥2 次才可能同内容（不同内容的视频 size 几乎必然不同） */
    const sizeMap = new Map();
    for (const f of files) {
      if (f.size <= 0) continue;                       // 空文件不用读也认不出什么，跳过
      const a = sizeMap.get(f.size) || []; a.push(f); sizeMap.set(f.size, a);
    }
    let 读了字节 = 0, 验过文件 = 0, 没验的 = 0, 同内容组 = 0;
    for (const a of sizeMap.values()) {
      if (a.length < 2) continue;
      for (const f of a) {
        if (f.sig) continue;                            // 目录快照或账里已经带过，不用再读
        const hit = usageSigCache.get(f.name);
        if (hit && hit.mtimeMs === f.mtimeMs && hit.size === f.size) { f.sig = hit.sig; 验过文件++; continue; }
        const cost = Math.min(f.size, SIG_SAMPLE * 2);
        if (读了字节 + cost > USAGE_HASH_BUDGET) { f.unchecked = true; 没验的++; continue; }
        f.sig = await localSigOf(f.abs, f.size);
        if (!f.sig) { f.unchecked = true; 没验的++; continue; }
        读了字节 += cost; 验过文件++;
        usageSigCache.set(f.name, { mtimeMs: f.mtimeMs, size: f.size, sig: f.sig });
        if (usageSigCache.size > 8000) usageSigCache.clear();   // 缓存本身也要有界（这是长跑进程）
      }
      const sigMap = new Map();
      for (const f of a) {
        if (!f.sig) continue;
        const g = sigMap.get(f.sig) || []; g.push(f); sigMap.set(f.sig, g);
      }
      for (const g of sigMap.values()) {
        if (g.length < 2) continue;
        同内容组++;
        for (let i = 1; i < g.length; i++) join(nameIdx.get(g[0].name), nameIdx.get(g[i].name));
      }
    }
    const groups = new Map();
    files.forEach(f => { const r = find(nameIdx.get(f.name)); const g = groups.get(r) || []; g.push(f); groups.set(r, g); });
    let 重复组 = 0, 多出份 = 0, 多占字节 = 0;
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      重复组++;
      /* 留下的那一份 = 最晚生成的那份（不是最大的）：按「哪一份新」留符合直觉，
         而「留最大的」会让人发现留在列表里的那张卡是很久以前那一次。 */
      let keep = g[0];
      for (const f of g) if (f.when > keep.when) keep = f;
      多出份 += g.length - 1;
      for (const f of g) if (f !== keep) 多占字节 += f.size;
    }

    /* ---- 账与磁盘对不上的那两批 ---- */
    const 没进账 = files.filter(f => !f.ent);
    const 没进账字节 = 没进账.reduce((s, f) => s + f.size, 0);
    const 没了字节 = 没了.reduce((s, x) => s + (Number(x.byte_length) || 0), 0);

    const 顶到上限 = idxList.length >= LOCAL_INDEX_MAX;
    const 剩 = freeBytesOf(dir);

    const pick = f => ({ 名称: f.name, 字节: f.size, 类型: f.类型, 时候: f.when,
      哪家: (f.ent && f.ent.provider) || '', 有索引: !!f.ent });
    const 最大 = [...files].sort((a, b) => b.size - a.size).slice(0, USAGE_TOP).map(pick);
    const 最旧 = [...files].sort((a, b) => (a.when - b.when) || (a.mtimeMs - b.mtimeMs)).slice(0, USAGE_TOP).map(pick);

    /* ---- 上色：只在「说不清 / 会丢东西」的那几种情况标黄标红，重复本身不是故障 ----
       页面只读 `档` 上色，不许拿中文猜（与「成片渲染」那一行同一立场）。 */
    let cls = 'ok';
    const 因由 = [];
    if (目录.状态 !== '可写' && 目录.状态.indexOf('还没有这个目录') < 0) { cls = 'err'; 因由.push('目录读不了'); }
    if (顶到上限) { if (cls === 'ok') cls = 'warn'; 因由.push('索引条数已顶到上限'); }
    if (没了.length) { if (cls === 'ok') cls = 'warn'; 因由.push('有账上没文件的条目'); }
    if (剩 !== null && 剩 < USAGE_LOW_FREE) { if (cls === 'ok') cls = 'warn'; 因由.push('这块盘剩余空间不多'); }
    const chip = files.length
      ? 多出份 ? '压了 ' + 多出份 + ' 份重复' : '没有重复'
      : '还没有产物';

    const report = {
      at: Date.now(),
      目录, 档: cls, 芯片: chip, 因由,
      总: { 字节: 总字节, 文件数: files.length, 索引条数: idxList.length, 上限: LOCAL_INDEX_MAX, 顶到上限 },
      按类型,
      重复: { 组数: 重复组, 多出份数: 多出份, 多占字节, 同来源组, 同内容组,
        验过文件, 读了字节, 预算字节: USAGE_HASH_BUDGET, 没验份数: 没验的,
        判完: 没验的 === 0 },
      对不上: { 索引外文件数: 没进账.length, 索引外字节: 没进账字节,
        没文件条数: 没了.length, 没文件字节: 没了字节 },
      盘: { 剩余: 剩 },
      最大, 最旧,
      几条: USAGE_TOP,
    };
    usageScanMemo = { at: report.at, root: dir, rev: indexStore.version(), report };
    return report;
  }
  /* 本地文件读取：支持 Range（播放器可拖动进度），带长缓存（同一 id 内容恒定） */
  /* 文件流 → 响应：读流出错（文件被删、被别的进程占用、磁盘读失败）时 pipe 只会抛一个没人接的 error，
     响应停在「200 头已发、正文永远不来」，页面只能干等到超时。这里把连接掐掉，让客户端立刻拿到网络错误。 */
  function pipeFile(src, res) {
    src.on('error', () => { try { res.destroy(); } catch {} });
    if (res.once) res.once('close', () => { try { src.destroy(); } catch {} });
    src.pipe(res);
  }
  /* 带 Range 的本地文件响应（落盘目录出口 /asset 唯一的出口）。
     headers 由调用方给（Content-Type / 缓存 / 附件名）。 */
  function sendFileWithRange(req, res, file, headers) {
    let st;
    try { st = fs.statSync(file); } catch { res.writeHead(404, { 'Cache-Control': 'no-store' }); res.end(); return; }
    const etag = '"' + st.size + '-' + Math.round(st.mtimeMs) + '"';
    headers.ETag = etag;
    if (req.headers['if-none-match'] === etag && !req.headers.range) {
      res.writeHead(304, headers); res.end(); return;
    }
    if (res.once) res.once('close', () => {});
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      let start, end;
      if (!m[1]) {
        /* bytes=-N：最后 N 字节。以前把这种情况当成「从头开始」，播放器探测文件尾部（moov 在尾部的 mp4）
           会拿到开头几百字节、判断出错。 */
        const n = parseInt(m[2], 10);
        if (!Number.isFinite(n) || n <= 0) { res.writeHead(416, { 'Content-Range': 'bytes */' + st.size }); res.end(); return; }
        start = Math.max(0, st.size - n);
        end = st.size - 1;
      } else {
        start = parseInt(m[1], 10);
        end = m[2] ? parseInt(m[2], 10) : st.size - 1;
      }
      if (isNaN(start) || start < 0) start = 0;
      if (isNaN(end) || end >= st.size) end = st.size - 1;
      if (start > end) { res.writeHead(416, { 'Content-Range': 'bytes */' + st.size }); res.end(); return; }
      headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + st.size;
      headers['Content-Length'] = String(end - start + 1);
      res.writeHead(206, headers);
      pipeFile(fs.createReadStream(file, { start, end }), res);
      return;
    }
    headers['Content-Length'] = String(st.size);
    res.writeHead(200, headers);
    pipeFile(fs.createReadStream(file), res);
  }
  /* entry 由调用方给时就不再全量读一遍账：/asset/<id> 这条链手里已经握着 entry，
     以前却在这里又 localIndexRead() 一次 —— 页面上每一张缩略图、每一个 <video> 都打它，
     账攒大之后就是每个媒体请求 2 次全量读盘解析。
     自己找时按**解析后的绝对路径**比，不比 basename：本体现在住在 库根\图片\ 那一层里，
     不同子目录同名是常事（图片\a.png 与 视频\a.png 是两条账）。 */
  function serveLocalFile(req, res, file, q, entry) {
    /* 最后一道闸：发字节只发库根里的那一份。上面每一处路径都已经过 absInRoot，
       这里再夹一次 —— 以后新加一条取字节的路，忘了夹也不会把库根外面的文件发出去。 */
    const inside = realInRoot(absInRoot(file));
    if (!inside) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('本机资产库没有这一份（只读设置里选的那个目录）');
      return;
    }
    file = inside;
    const base = path.basename(file);
    if (!entry) {
      const want = absKey(file);
      entry = localIndexRead().find(x => {
        if (!x || !x.file) return false;
        const a = entryAbsOf(x);
        return a && absKey(a) === want;
      }) || {};
    }
    const mime = /^[a-z]+\/[a-z0-9.+-]+$/i.test(String(entry.mime || '')) && !/text\/html/i.test(String(entry.mime))
      ? entry.mime : 'application/octet-stream';
    const headers = {
      'Content-Type': mime,
      'X-Content-Type-Options': 'nosniff',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=31536000, immutable',
    };
    if (q && q.get('dl')) headers['Content-Disposition'] = "attachment; filename*=UTF-8''" + encodeURIComponent(q.get('name') || entry.name || base);
    sendFileWithRange(req, res, file, headers);
  }


  return { whyNoSpace, sweepStaleTmp, freeBytesOf, localUsageScan, serveLocalFile };
}

module.exports = { createLocalActions };
