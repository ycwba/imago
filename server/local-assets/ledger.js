/* 本机资产的账：索引句柄与读写入口、按号 / 来源 / 平台号 / 别名查账、
   类型与来源键口径、修复与取文件、删卡的路径与同卡账单。
   扫描（scan.js）与对账认回（adopt.js）在装配时还没建好，这两族经 ctx 前向取，
   函数体与拆分前逐字一致；装配在 server/local-assets-store.js。 */
'use strict';
const fs = require('fs');
const path = require('path');
const MediaId = require('../../web/domain/ident.cjs');
const { createIndexStore } = require('../index-store.js');
const { LOCAL_KIND_BY_EXT, identityOf } = require('./identity.js');

function createLocalLedger(deps) {
  const { INDEX_DIR, log, ctx, MEDIA_KIND_ZH, saveKindOf,
    absKey, absInRoot, realInRoot, entryAbsOf, fileFidOf, localSigOf } = deps;
  const dirScan = (...a) => ctx.dirScan(...a);
  const localFileFromEntry = (...a) => ctx.localFileFromEntry(...a);
  const adoptBodyByHint = (...a) => ctx.adoptBodyByHint(...a);

  const LOCAL_INDEX_MAX = 20000;
  /* 账本落在 .data\local-assets\，与本体分开：本体是用户翻得到、可以自己整理的作品，
     账是应用的私有记录 —— 换库根时账跟着应用走，不必把一堆 json 塞进用户的作品文件夹。 */
  const indexStore = createIndexStore({ dir: INDEX_DIR(), log, max: LOCAL_INDEX_MAX });
  const localIndexRead = () => indexStore.read();
  const localIndexEntry = id => indexStore.entry(id);
  const localIndexUpsert = item => indexStore.upsert(item);

  /* 读路径只查账，**不在这里补建**：`/asset/<id>` 每张缩略图都要走它，
     一个不存在的 id 被轮询时（页面 3 秒一问）每次都会扫一遍库根。
     要补建的入口单独一个 localAssetRepair（见下），由真正要拿文件的操作显式调用。 */
  function localAssetEntry(id) {
    const own = localIndexEntry(id);
    if (own) return own;
    /* 项目文件导入时把旧号挂成别名（见 adoptBodyByHint）：号不是这一行的 id，
       但 `/asset/<旧号>` 必须照样取得到同一份字节。只认 la_ 号，别把平台产物号当别名翻一遍。 */
    const s = String(id || '');
    if (!/^la_/.test(s)) return null;
    return localIndexRead().find(x => x && Array.isArray(x.aliasIds) && x.aliasIds.indexOf(s) >= 0) || null;
  }
  /* ---------- 「这条地址取回来的字节是不是就在库根里」 ----------
     浏览器那一份别名表只活在当前会话、按源（端口）分家：换端口、清浏览器数据、无痕窗口都会清空。
     它是缓存 —— 账与字节都在代理这边，
     所以「云端签名失效 / 平台上被清理之后本机那份还看不看得见」必须在这里能判。
     两句判据：来源地址剥掉签名参数后的身份（localUpKey，与并卡、去重同一把尺子）、
     平台产物号（落盘时写下的 detail.asset；任务号只在整条任务只出一份时用，多图任务按它合会认错文件）。 */
  let byUp = null, byUpRev = -1;
  function upstreamIndex() {
    const rev = indexStore.version();
    if (byUp && byUpRev === rev) return byUp;
    const m = new Map();
    for (const x of localIndexRead()) {
      const k = rowUpKeyOf(x);
      if (!k) continue;
      const a = m.get(k);
      if (a) a.push(x); else m.set(k, [x]);
    }
    byUp = m; byUpRev = rev;
    return m;
  }
  async function localEntryByUpstream(url) {
    const key = localUpKey(url);
    if (!key) return null;
    for (const ent of (upstreamIndex().get(key) || [])) {
      const file = await localFileFromEntry(ent);
      if (file) return { ent, file };
    }
    return null;
  }
  let byPlat = null, byPlatRev = -1;
  function platformIndex() {
    const rev = indexStore.version();
    if (byPlat && byPlatRev === rev) return byPlat;
    const byAsset = new Map(), byTask = new Map();
    for (const x of localIndexRead()) {
      const { assetId, taskId } = identityOf(x);
      if (assetId) { const a = byAsset.get(assetId); if (a) a.push(x); else byAsset.set(assetId, [x]); }
      if (taskId) { const a = byTask.get(taskId); if (a) a.push(x); else byTask.set(taskId, [x]); }
    }
    byPlat = { byAsset, byTask }; byPlatRev = rev;
    return byPlat;
  }
  /* 别名反查（la_ 旧号 → 账行）。与 upstreamIndex 同一份缓存纪律：账没写盘就不重拼。
     项目导入两千条旧号时，逐条全表 find（每行再扫一遍 aliasIds）是上亿次迭代 —— 查表是 O(1)。 */
  let byAlias = null, byAliasRev = -1;
  function aliasIndex() {
    const rev = indexStore.version();
    if (byAlias && byAliasRev === rev) return byAlias;
    const m = new Map();
    for (const x of localIndexRead()) {
      const ids = Array.isArray(x && x.aliasIds) ? x.aliasIds : [];
      for (const s of ids) {
        const k = String(s || '');
        if (k && !m.has(k)) m.set(k, x);
      }
    }
    byAlias = m; byAliasRev = rev;
    return m;
  }
  async function localEntryByPlatformId(id) {
    const s = String(id || '');
    if (!s || /^la_/.test(s)) return null;
    const idx = platformIndex();
    const one = idx.byTask.get(s);
    const rows = idx.byAsset.get(s) || (one && one.length === 1 ? one : []);
    for (const ent of rows) {
      const file = await localFileFromEntry(ent);
      if (file) return { ent, file };
    }
    return null;
  }
  /* ---------- 浏览器那份别名字典的唯一来源 ----------
     浏览器这一侧不存索引：按源分家的一份缓存（换端口、清浏览器数据、无痕窗口都会空掉）只会让
     同一份产物被重新下载、界面显示「已丢失」而库根里文件一份没少。
     字节与身份都只住在代理这边，浏览器每次开机问一次「哪个平台产物 → 本机哪个号」，
     问到的只是指针（不下载字节），丢了再问一次即可 —— 它不再是一份需要备份、迁移、修复的持久状态。
     `rev` 是账本版本，浏览器拿它判「这份快照是不是比本地刚补的那几条旧」。 */
  function aliasRowOf(x) {
    if (!x || !x.id) return null;
    const { assetId, taskId } = identityOf(x);
    const up = rowUpKeyOf(x);
    /* 没有身份的账行也要交出去：浏览器拿这份快照当「本机有哪些文件」的全集
       （条数 / 字节 / 落点 / 格式）。少掉裸行，资产库统计会比盘上少一截，
       而裸行本身仍要能被 /local-assets/<id> 取到 —— 只是按身份查不到它。 */
    return {
      id: String(x.id), assetId, taskId, up,
      upstream: String(x.upstream || ''),
      format: String(x.format || ''), name: String(x.name || ''),
      byte_length: Number(x.byte_length) || 0,
      media_type: String(x.media_type || ''), created_at: String(x.created_at || ''),
      file: String(x.file || ''),
    };
  }
  /* 「这一条账的本体还在不在」——批量那一族（别名快照 / 批量定位）的唯一走法。
     为什么不能逐条 `localFileFromEntry`：那一条的常态是 `fs.existsSync(直接路径)`，
     一次一问就是几百次同步 stat（实测 600 行 = 260ms，线性涨），而这两族都站在开机与
     列表的关键路径上、又都跑在代理的主线程 —— 那 260ms 里别的请求一个也进不来。
     磁盘对账那一趟 readdir+stat 已经把库根每个文件摸过一遍，账里的相对路径还在不在，
     查那张表就够了；查不到才退回逐条认回（改名 / 挪目录 / 换盘那三级判据与「认一次落一次」
     都只活在那里，快照里没有的也可能是刚落盘的新本体 —— 30 秒内的那一份是旧的）。 */
  function bodyInScan(sc, x) {
    const direct = entryAbsOf(x);
    if (!direct) return '';
    const hit = sc.byAbs.get(absKey(direct));
    return hit ? hit.abs : '';
  }
  async function localAliases() {
    const sc = await dirScan();
    const rows = [];
    for (const x of localIndexRead()) {
      const row = aliasRowOf(x);
      if (!row) continue;
      /* 文件不在了就不许替它报「本机有」：否则界面会一直画着「本机+云端」，
         点开却是一条断链。认回（改名 / 挪目录 / 换盘）会在这里顺手把新落点写回账。 */
      if (!bodyInScan(sc, x) && !(await localFileFromEntry(x))) continue;
      row.file = String(x.file || '');
      rows.push(row);
    }
    return { rev: indexStore.version(), rows };
  }
  /* 批量问「这几件平台产物在本机是哪一份」。判据与 localEntryByPlatformId / localEntryByUpstream
     同一把尺：产物号 → 任务号（只在整条任务只出一份时）→ 来源地址（剥签名）。
     调用方（资产列表）先拿到结果再决定卡片上的地址，所以这里**只读、不补建、不下载**；
     文件仍在才算命中，同一个号的几份重复副本取第一条还在地的。 */
  async function localLocateBatch(queries) {
    const plat = platformIndex();
    const ups = upstreamIndex();
    const list = Array.isArray(queries) ? queries : [];
    /* 一次批量最多 2000 条问话，每条都可能顺着身份翻到几行账 —— 同一份磁盘快照查表，
       别把每一问都变成一次单独的 stat（判据与走法见上面 bodyInScan）。
       快照按第一次真要判存在时才取：一批问话全落在平台号之外时不该扫一遍盘。 */
    let snap = null;
    const diskShot = async () => (snap || (snap = await dirScan()));
    const present = async x => !!(bodyInScan(await diskShot(), x) || await localFileFromEntry(x));
    const out = [];
    for (const q of list) {
      const aid = String((q && q.assetId) || '');
      const task = String((q && q.taskId) || '');
      const url = String((q && (q.url || q.upstream)) || '');
      const allowGen = !!(q && q.allowGen);
      let ent = null;
      if (aid && !/^la_/.test(aid)) {
        for (const x of (plat.byAsset.get(aid) || [])) { if (await present(x)) { ent = x; break; } }
      }
      /* 任务号只在**这一条任务恰好只有一份产物**时才算数：多图任务按任务号认，
         四张卡会一起指向同一个本机文件（比不合更糟）。 */
      if (!ent && allowGen && task) {
        const one = plat.byTask.get(task) || [];
        if (one.length === 1 && await present(one[0])) ent = one[0];
      }
      if (!ent && url) {
        const key = localUpKey(url);
        if (key) for (const x of (ups.get(key) || [])) { if (await present(x)) { ent = x; break; } }
      }
      out.push(ent ? aliasRowOf(ent) : null);
    }
    return out;
  }
  /* 本机资产的大类型（图片 / 视频 / 音频）：先看扩展名（表在模块层的 LOCAL_KIND_BY_EXT，
     落盘文件名就是 <id>.<格式>，最可靠），再按 mime，最后按调用方给的 media_type
     （英文写法认成中文）。缺省过去写死 audio，「短剧末帧」这种没传类型的 PNG 就被记成音频，
     资产库按图片筛永远挑不到它。末尾那句「认不出兜底成音频」只服务**老数据的读路径**
     （列表 / 认回要能读旧账，不能崩）；新条目进不来这一步 —— 两个写入口在落字节之前
     先过 isMediaExt 那道闸（server/routes/local-assets.js）。 */
  function localMediaType(x) {
    if (!x) return '音频';
    const fmt = String(x.format || path.extname(x.file || '')).toLowerCase().replace(/^\./, '');
    if (LOCAL_KIND_BY_EXT[fmt]) return LOCAL_KIND_BY_EXT[fmt];
    const m = String((x && x.mime) || '').toLowerCase();
    if (m.startsWith('image/')) return '图片';
    if (m.startsWith('video/')) return '视频';
    if (m.startsWith('audio/')) return '音频';
    const given = String((x && x.media_type) || '').trim();
    return given ? (MEDIA_KIND_ZH[given.toLowerCase()] || given) : '音频';
  }
  /* 「磁盘上这一个文件名属不属于某一类产物」——**只看扩展名表，不吃 localMediaType 那句音频兜底**。
     索引里那条记录有 mime、有调用方给的 media_type，兜底成音频顶多让资产库筛错档；
     而对着一个目录里的文件名，能证明类型的只有扩展名，兜底就是**替用户编一个类型**：
     用户自己丢在产物目录里的一张便签 `notes.txt` 会被数成「音频」，跟着「按类型清点」被搬走、删掉。
     清点与动手必须共用这一份严格判据：**数得到的才是动得了的**。 */
  function productKindOfName(name) {
    const fmt = String(path.extname(String(name || ''))).toLowerCase().replace(/^\./, '');
    return saveKindOf(LOCAL_KIND_BY_EXT[fmt] || '');
  }
  /* 这一条产物「是什么时候有的」——**必须是生成时间，不是落盘时间**。
     镜像只是把平台上的产物搬到本机这一步：一次回源能把几百条老产物在同一天写进来，
     索引里的 created_at 于是全成了「今天」，按它倒序排就把资产库里唯一那张图片挤出
     选择器「全部」那一档的前 200 条（表现是「导演台开头画面切到『全部』，图片一张都不出现」）。
     落盘时留在索引里的 detail.created 才是那一件事真正发生的时间；本机自己生成的
     （逐句配音、同步产物）没有 detail，才退到 created_at。
     取不出一个能用时间就退回落盘时间，绝不返回空/0 —— 排在最底等于对界面说「没有这回事」。 */
  function localAssetWhen(x) {
    const d = (x && typeof x.detail === 'object' && x.detail) || null;
    const raw = d && (d.created || d.completed);
    let v = raw;
    if (typeof v === 'string' && /^\d+$/.test(v)) v = Number(v);           // 纯数字的时间串按数字判
    const ok = (typeof v === 'number' && v > 0)
      || (typeof v === 'string' && !isNaN(Date.parse(v)));
    return ok ? raw : ((x && x.created_at) || '');
  }
  /* 一份产物在本机资产库里的**身份**：来源外链的 host + path（+ 非易变的 query），签名参数一律不参与。
     为什么判据要放在代理这一层：浏览器那一份别名表只在当前会话、按源（端口）分家，挡重复下载
     只能挡住同一个源；换端口、清浏览器数据、开无痕都会让它整份重建 ——
     于是每一次开页面都把**同一份产物**重新下载、重新落盘一份新文件。
     实测这台机器的索引里 290 行只对应 83 份产物（最多的一份重复 15 次，落盘时刻散在七个不同的
     会话里），磁盘 0.45 GB 中真正在用的只有 0.08 GB；而资产库 / 素材选择器看到的就是
     「同一个视频重复出现 N 张卡」。
     「剥掉哪些签名参数」这条判据在 ident.cjs 里只有一份（浏览器当脚本引、Node 侧 require 同一份）——
     以前这里是本文件自己抄的正则，注释写着「两边必须一致」却没有任何东西保证它一致，
     漂一次就是上面那个数字重新涨一遍。 */
  function localUpKey(u) {
    const s = String(u || '');
    if (!/^https?:\/\//i.test(s)) return '';       // 这里只吃上游原始外链（meta.upstream），不会是 /getv 包装
    let x = null;
    try { x = new URL(s); } catch { return ''; }
    return MediaId.upKeyOf(x);
  }
  /* 行级 upKey：同一行的 upstream 不必每次请求都 new URL 一遍。缓存挂在行对象的
     symbol 位上——JSON.stringify 不带 symbol 位，索引落盘不受污染；raw 对不上
     （upstream 被补写过）就重算。 */
  const UPKEY_SYM = Symbol('upKey');
  function rowUpKeyOf(x) {
    if (!x || typeof x !== 'object') return '';
    const raw = String(x.upstream || '');
    const hit = x[UPKEY_SYM];
    if (hit && hit.raw === raw) return hit.key;
    const key = localUpKey(raw);
    try { Object.defineProperty(x, UPKEY_SYM, { value: { raw, key }, configurable: true }); } catch { /* 冻结的行就现算 */ }
    return key;
  }
  /* 索引里没有的字段才用新到的那份补上 —— 外链每次镜像的签名参数不同，但提示词 / 任务详情
     是同一件事；把已有非空值覆盖成空值等于「后到的那份把先到的信息弄丢了」。 */
  const LOCAL_FILL_FIELDS = ['prompt', 'model', 'voice', 'priceText', 'upstream', 'assetId', 'taskId'];
  function localFillMissing(old, inc) {
    let changed = false;
    for (const f of LOCAL_FILL_FIELDS) {
      if (!old[f] && inc[f]) { old[f] = inc[f]; changed = true; }
    }
    for (const f of ['duration', 'credits', 'chars']) {
      if (old[f] == null && inc[f] != null) { old[f] = inc[f]; changed = true; }
    }
    if (!old.usage && inc.usage) { old.usage = inc.usage; changed = true; }
    if (!old.detail && inc.detail) { old.detail = inc.detail; changed = true; }   // 生成时间在这里，缺了就只能回落盘时间
    return changed;
  }
  /* 账里根本没有这一个号：文件名带着可移植尾标的那一批（`<规范名>__la_xxx.mp4`）与
     「文件名就是资产号」的老形状（`la_xxx.mp4`）都认得回来 —— `portableIdOfName` 一枚纯函数管两种。
     这一步让「只把视频文件拷到新机器、不搬索引」在**磁盘对账还没跑之前**就能播：
     `/asset/la_xxx` 一问就当场补回同一枚号，不用等启动收尾，也不用重新导入素材。
     **明确补建入口**：只有真正要拿文件、而账里没有时才调（localAssetFile / `/asset/<id>`）。
     盘上确实没有的号记 60 秒负缓存 —— 轮询同一个不存在的 id 时不再每次扫一遍库根。 */
  const repairMiss = new Map();
  const REPAIR_MISS_TTL = 60 * 1000;
  async function localAssetRepair(id) {
    const clean = String(id || '').replace(/[^A-Za-z0-9_-]/g, '');
    if (!clean) return null;
    const missAt = repairMiss.get(clean);
    if (missAt && Date.now() - missAt < REPAIR_MISS_TTL) return null;
    /* 过期项顺手扫掉：负缓存只进不出的话长跑只增不减（键都是被轮询过的号）。 */
    if (repairMiss.size) {
      const now = Date.now();
      for (const [k, at] of repairMiss) { if (now - at >= REPAIR_MISS_TTL) repairMiss.delete(k); }
    }
    /* 判据只有 `adoptBodyByHint` 一份：按名里的可移植尾标找文件、同号旧行在原行上改
       （保住 upstream / detail）、文件已归给别的账时只挂别名不重开账 —— 全在那一枚里。
       这里只多两件事：负缓存（不存在的号 60 秒内不再扫库根）与「把真账行交回去」。
       以前这里另写了一遍，宽严与那边不一致（还少了冲突检查，会补出两条账指向同一份文件）。 */
    let got = null;
    try { got = await adoptBodyByHint({ id: clean }); }
    catch (e) { log('[local-assets] 按号补建失败（文件仍在，本次按读到的算）：' + e.message); }
    /* 不管补成没补成，都以账上的真行为准：别名那一路返回的是被挂靠的那一行；
       账没写成（`writeFailed`）时用刚拼出来的那一行，读路径照样交得出字节。 */
    const row = got ? (localAssetEntry(clean) || got.row || null) : null;
    if (!row) { repairMiss.set(clean, Date.now()); return null; }
    repairMiss.delete(clean);
    return row;
  }
  async function localAssetFile(id) {
    const p = await localFileFromEntry(localAssetEntry(id));
    if (p) return p;
    const repaired = await localAssetRepair(id);
    return repaired ? await localFileFromEntry(repaired) : '';
  }

  /* 索引唯一的写入口：串行队列包住读-改-写（见 server/index-store.js 的 update(fn)）。
     `localIndexPut` 只是「怎么动这一条」的规则本身，交给 update 的回调同步调用，
     与同步的 upsert/remove 共用 index-store 里那一份，不在调用点再拼一遍。 */
  const localIndexUpdate = fn => indexStore.update(fn);
  const localIndexPut = (list, item) => indexStore.putInto(list, item);
  const localIndexDrop = (list, id) => indexStore.dropFrom(list, id);

  /* 一条账名下**所有的**文件：本体那一条 + 同内容并进来的那几份（localAdopt 挂的 altPaths）。
     删除要走这一份：界面上是一张卡，卡背后可能是两份字节，只删 `file` 那一份的话
     另一份下一轮对账又被补成一条新账 —— 用户看见「删了又回来」。
     每条路径都过一遍存在性检查：altPaths 是磁盘快照那一刻的记录，用户随时可能自己删掉。 */
  async function localAssetPaths(ent) {
    if (!ent) return [];
    const out = [];
    const addPath = p => { const r = realInRoot(p); if (r && !out.includes(r)) out.push(r); };
    /* 删前验身份：fid 对不上且采样签名也对不上的文件不是账里那一份，不许顺手删掉。
       账里没有 fid/sig 的老行只能按路径认（无从验），照旧。 */
    const verified = async abs => {
      if (!abs || !fs.existsSync(abs)) return false;
      if (!ent.fid && !ent.sig) return true;
      if (ent.fid && fileFidOf(abs) === String(ent.fid)) return true;
      if (ent.sig) {
        let size = -1;
        try { size = fs.statSync(abs).size; } catch { return false; }
        if (Number(ent.byte_length) && size !== Number(ent.byte_length)) return false;
        return (await localSigOf(abs, size)) === String(ent.sig);
      }
      return false;
    };
    const direct = entryAbsOf(ent);
    if (direct && await verified(direct)) addPath(direct);
    else {
      const found = await localFileFromEntry(ent);
      if (found && await verified(found)) addPath(found);
    }
    for (const p of (Array.isArray(ent.altPaths) ? ent.altPaths : [])) {
      const abs = absInRoot(String(p || ''));
      if (abs && await verified(abs)) addPath(abs);
    }
    return out;
  }

  /* 一张卡背后**全部的**账：列表把「同一个上游产物号」或「同一个内容签名」的那几条并成一张卡，
     所以删这一张卡也得按同一把尺子删干净。
     为什么必须连着删：同一份产物从另一个中转地址重下一次（换了域名的 CDN、手工拷进来又存回去的那份）
     认不出同一个来源键，落的是新 id、新文件 —— 盘上两份字节、账上两条、界面上还是一张卡。
     只删手里这一条的话，另一条下一轮又单独成为一张卡，或变成「文件已不在」的空条，
     用户看见的就是「删了又回来」。判据与列表那一处同一份（localUpKey 与 sig），不另起一套。 */
  function localAssetSiblings(all, ent) {
    if (!ent || !ent.id) return [];
    const up = rowUpKeyOf(ent);
    const sig = String(ent.sig || '');
    return (Array.isArray(all) ? all : []).filter(x => {
      if (!x || !x.id || x.id === ent.id) return false;
      if (up && rowUpKeyOf(x) === up) return true;
      return !!sig && Number(ent.byte_length) > 0 && Number(x.byte_length) === Number(ent.byte_length)
        && String(x.sig || '') === sig;
    });
  }

  /* 交出去的是「组合根要用的那些」，一份不多：落点、认回、账、用量与读文件。
     只在层内用的那一些（类型表 MEDIA_KIND_ZH、目录对账快照 dirScan、账本句柄 indexStore、
     单条读账 localIndexEntry、一条账对应的绝对路径 entryAbsOf、文件名去重 saveUniqueName、
     用量那一档的 productKindOfName）
     不挂在这里 —— 挂出去就有人在外面再拼一份落点、再扫一遍盘。 */

  return {
    indexStore, LOCAL_INDEX_MAX,
    localIndexRead, localIndexEntry, localIndexUpsert,
    localIndexUpdate, localIndexPut, localIndexDrop,
    localAssetEntry, upstreamIndex, platformIndex, aliasIndex,
    localEntryByUpstream, localEntryByPlatformId, aliasRowOf,
    localAliases, localLocateBatch,
    localMediaType, productKindOfName, localAssetWhen,
    localUpKey, rowUpKeyOf, localFillMissing,
    localAssetRepair, localAssetFile, localAssetPaths, localAssetSiblings,
  };
}

module.exports = { createLocalLedger };
