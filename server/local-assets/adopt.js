/* 本机资产的对账与认回动作：盘上有账里没有的补账、按提示认盘只补索引、
   项目文件导入的批量重绑、一次性重建、落点与规范名。
   身份在 identity.js、扫描在 scan.js、账在 ledger.js，装配在 server/local-assets-store.js。 */
'use strict';
const fs = require('fs');
const path = require('path');
const { LOCAL_KIND_BY_EXT, PORTABLE_TAG_RE, canonicalStemOfName, portableFallbackName,
  portableIdOfName, identityOf } = require('./identity.js');

function createLocalAdopt(deps) {
  const { MIME, fileSafe, DIR, INDEX_DIR, log,
    SKIP_DIR_NAMES, absKey, absInRoot, entryAbsOf, localSigOf,
    bodyDirOf, bodyDirNameOf, saveUniqueName,
    dirScan, invalidateScan, resolveInScan, localFileFromEntry,
    indexStore, localIndexRead, localIndexEntry,
    upstreamIndex, platformIndex, aliasIndex, aliasRowOf,
    localMediaType, localUpKey, rowUpKeyOf, localFillMissing, localAssetEntry } = deps;

  /* ---------- 盘上有、账里没有的那一份：补一条账 ----------
     手动下载后自己拖进 图片\ 的、从别的机器拷过来的一堆、被上限挤出去的那一批，都靠这一步重新看得见。
     三条规矩：
     ① **只补扩展名认得出类别的那些**（.md / .txt / 用户自己的笔记一律不动 —— 替它们编一条「产物」是假话）；
     ② 能通过 fid 或采样签名对上已有那一条的，**不新开**，把新路径挂到它名下（`altPaths`）——
        这是「同一份产物重复下载只出现一张卡」的另一半：文件都在盘上，列表里是一条，
        而两个路径都取得到东西，收藏与工作区里存过的 `/asset/<老号>` 不许断；
     ③ 只写账、**不碰盘上的字节**（不重命名、不移动、不删 —— 那是用户的东西，要搬得用户点头）。
     返回补了几条、跳了几条；调用点是启动一次与列表前一次（都带 dirScan 的 30 秒缓存）。 */
  function mintAssetId() {
    return 'la_' + Date.now().toString(36) + require('crypto').randomBytes(6).toString('hex');
  }
  async function localAdoptOnce(force) {
    const sc = await dirScan(force);
    const list = localIndexRead();
    const knownAbs = new Set(), knownFid = new Set(), knownSig = new Map();
    for (const x of list) {
      if (!x || !x.file) continue;
      const hit = await resolveInScan(sc, x);
      if (hit) knownAbs.add(absKey(hit.abs));
      knownAbs.add(absKey(entryAbsOf(x)));
      if (x.fid) knownFid.add(String(x.fid));
      if (x.sig && x.byte_length) {
        const a = knownSig.get(x.sig);
        if (a) a.push(x); else knownSig.set(x.sig, [x]);
      }
    }
    const added = [];
    let skipped = 0;
    for (const f of sc.files) {
      if (knownAbs.has(absKey(f.abs))) continue;
      const fmt = (path.extname(f.abs).slice(1) || '').toLowerCase();
      const zh = LOCAL_KIND_BY_EXT[fmt];
      if (!zh) { skipped++; continue; }                 // 认不出类别的文件不补账（.md 与笔记在这一档被挡掉）
      if (knownFid.has(f.fid)) { skipped++; continue; }
      /* 名字里带着本机号（`<规范名>__la_xxx.mp4`）：换机 / 索引丢了之后按名复原**原来那一枚号**。
         放在内容签名并账之前 —— 两枚不同的号是两件作品，先按 sig 并掉就会丢一枚号，
         旧机器项目文件里指向它的 `/asset/la_xxx` 又变成查无此号。 */
      const pid = portableIdOfName(f.abs);
      if (pid) {
        const rel = path.relative(sc.root, f.abs);
        const owner = list.find(x => x && (x.id === pid
          || (Array.isArray(x.aliasIds) && x.aliasIds.indexOf(pid) >= 0)));
        if (owner) {
          /* 已经有这一枚号的账：只把落点补齐（换机后路径变了），或把同号的第二份挂成 altPaths。
             不新开号、不新开卡。 */
          const ownerHit = await resolveInScan(sc, owner);
          if (!ownerHit) {
            owner.file = rel; owner.fid = f.fid;
            owner.sig = f.sig || await localSigOf(f.abs, f.size);
            try { indexStore.upsert(owner); } catch (e) { log('[local-assets] 可移植号认回没写进账：' + e.message); }
          } else if (absKey(ownerHit.abs) !== absKey(f.abs)) {
            const alts = Array.isArray(owner.altPaths) ? owner.altPaths : [];
            if (alts.indexOf(rel) < 0) {
              owner.altPaths = alts.concat([rel]);
              try { indexStore.upsert(owner); } catch (e) { log('[local-assets] 可移植号并账没写成：' + e.message); }
            }
          }
          knownAbs.add(absKey(f.abs));
          if (f.fid) knownFid.add(String(f.fid));
          skipped++;
          continue;
        }
        const pidSig = await localSigOf(f.abs, f.size);
        const item = {
          id: pid, file: rel, name: path.basename(rel), mime: MIME['.' + fmt] || 'application/octet-stream',
          format: fmt, byte_length: f.size, created_at: new Date(f.mtimeMs).toISOString(),
          media_type: zh, provider: 'local',
          prompt: '', model: '', voice: '', duration: null, credits: null, priceText: '', chars: null, usage: null,
          upstream: '', fid: f.fid, sig: pidSig, adopted: true, portable: true,
        };
        /* `localIndexRead()` 交回的就是账本那张表，upsert 会把它插进去 ——
           再 `list.push(item)` 等于同一枚号在同一张表里放两份。 */
        try { indexStore.upsert(item); added.push(item); }
        catch (e) { log('[local-assets] 可移植号补账没写成（文件仍在盘上）：' + e.message); continue; }
        knownAbs.add(absKey(f.abs));
        if (f.fid) knownFid.add(String(f.fid));
        if (pidSig) { const a = knownSig.get(pidSig); if (a) a.push(item); else knownSig.set(pidSig, [item]); }
        continue;
      }
      /* 只有真需要分辨「同字节数的还不止这一个」时才现算签名：
         一个目录里 size 独一份的文件，一个字节都不用读。 */
      const same = sc.bySize.get(f.size) || [];
      const sig = same.length > 1 || !f.size ? await localSigOf(f.abs, f.size) : '';
      const peers = sig ? knownSig.get(sig) : null;
      if (peers && peers.length) {
        let ent = null;
        for (const x of peers) { if (await resolveInScan(sc, x)) { ent = x; break; } }
        if (!ent) ent = peers[0];
        const rel = path.relative(sc.root, f.abs);
        ent.altPaths = (Array.isArray(ent.altPaths) ? ent.altPaths : []).concat([rel]);
        try { indexStore.upsert(ent); } catch (e) { log('[local-assets] 同内容并账没写成：' + e.message); }
        skipped++;
        continue;
      }
      const itemSig = sig || await localSigOf(f.abs, f.size);
      const item = {
        id: mintAssetId(), file: f.rel, name: path.basename(f.rel), mime: MIME['.' + fmt] || 'application/octet-stream',        format: fmt, byte_length: f.size, created_at: new Date(f.mtimeMs).toISOString(),
        media_type: zh, provider: 'local',
        prompt: '', model: '', voice: '', duration: null, credits: null, priceText: '', chars: null, usage: null,
        upstream: '', fid: f.fid, sig: itemSig, adopted: true,
      };
      try { indexStore.upsert(item); added.push(item); }
      catch (e) { log('[local-assets] 补账没写成（文件仍在盘上）：' + e.message); continue; }
      /* 刚补的那一条要立刻算「已经认过了」：同一趟里后面那份同内容的文件才会走②的并账，
         而不是又开一张新卡（一次拷进来几百份重复，列表就几百张卡）。 */
      knownAbs.add(absKey(f.abs));
      if (f.fid) knownFid.add(String(f.fid));
      if (item.sig) { const a = knownSig.get(item.sig); if (a) a.push(item); else knownSig.set(item.sig, [item]); }
    }
    if (added.length || skipped) log('[local-assets] 磁盘对账：补 ' + added.length + ' 条账，' + skipped + ' 份并到已有条目或跳过');
    return { added: added.length, skipped };
  }

  let adoptInflight = null;
  function localAdopt(force) {
    if (adoptInflight) return adoptInflight;
    adoptInflight = localAdoptOnce(force).finally(() => { adoptInflight = null; });
    return adoptInflight;
  }
  /* ---------- 「盘上已经躺着这一份」：只补账，一个字节都不写 ----------
     两条路共用这一枚 `adoptBodyByHint`：
       · 项目文件导入（`POST /local-assets/rebind`）：线索里有旧机器的 la_ 号 / 落点 / 文件名 / 字节数；
       · 资产库 / 工作台点「存回本机」或自动镜像（`from-url` 下载之前）：按规范名认盘。
     两者都是「索引丢了但字节还在」，答案不是再下一遍、再存一份，而是把身份写回账里。
     三条口径：
       ① 只写账：不下载、不复制、不重命名、不删（写不成就返回 null，让调用方照旧走下载那一趟）；
       ② 认不准就返回 null —— 把别的产物认成这一份比不认更糟；
       ③ 身份只补空字段（localFillMissing），已有非空值不覆盖；旧号挂 `aliasIds`，
          `/asset/<旧号>` 由 localAssetEntry 认回同一行，不会为一份字节多开一张卡。 */
  function hintPatchOf(h) {
    return {
      prompt: String(h.prompt || ''), model: String(h.model || ''), voice: String(h.voice || ''),
      priceText: String(h.priceText || ''), duration: h.duration ?? null, credits: h.credits ?? null,
      chars: h.chars != null ? Number(h.chars) : null, usage: h.usage || null,
      upstream: String(h.upstream || ''), assetId: String(h.assetId || ''), taskId: String(h.taskId || ''),
      detail: (h.detail && typeof h.detail === 'object') ? h.detail : null,
    };
  }
  /* 账里哪一行盖着这个绝对路径（含同内容并进来的 altPaths）。
     单条认盘直接扫表就够；批量趟（rebindBodies）传 `cover` 活地图进来，
     行的落点变了跟着改（见 adoptBodyByHint），不再每条线索都全表 find。 */
  function rowCoveringAbs(list, abs, cover) {
    const k = absKey(abs);
    if (cover) return cover.get(k) || null;
    return (Array.isArray(list) ? list : []).find(x => x && (
      (x.file && absKey(entryAbsOf(x)) === k)
      || (Array.isArray(x.altPaths) && x.altPaths.some(p =>
        absKey(absInRoot(String(p))) === k))
    )) || null;
  }
  /* cover 地图的两枚维护件：值取先登记者（与 list.find 的表序优先同向）。 */
  const coverAdd = (m, x) => {
    if (!m || !x) return;
    if (x.file) { const k = absKey(entryAbsOf(x)); if (k && !m.has(k)) m.set(k, x); }
    for (const p of (Array.isArray(x.altPaths) ? x.altPaths : [])) {
      const k = absKey(absInRoot(String(p || '')));
      if (k && !m.has(k)) m.set(k, x);
    }
  };
  const coverDrop = (m, x) => {
    if (!m || !x) return;
    if (x.file) { const k = absKey(entryAbsOf(x)); if (m.get(k) === x) m.delete(k); }
    for (const p of (Array.isArray(x.altPaths) ? x.altPaths : [])) {
      const k = absKey(absInRoot(String(p || '')));
      if (m.get(k) === x) m.delete(k);
    }
  };
  /* 按线索在磁盘快照里找那一份：号（文件名尾标）→ 落点（相对库根）→ 规范名（+ 字节数）。
     三种线索找到**同一份**才算认准；找到两份不同的东西一律当认不准。 */
  async function bodyByHint(h, sc) {
    const snap = sc || await dirScan();
    const id = String((h && h.id) || '');
    const rel = String((h && h.file) || '').replace(/[\\/]+/g, path.sep);
    const rawName = String((h && h.name) || '');
    const stem = rawName ? fileSafe(canonicalStemOfName(rawName), 80) : '';
    const bytes = Number(h && h.bytes) || 0;
    const hits = new Map();
    let idHit = null;
    const takeHit = f => {
      if (!f || !fs.existsSync(f.abs)) return null;
      const fmt = (path.extname(f.abs).slice(1) || '').toLowerCase();
      if (!LOCAL_KIND_BY_EXT[fmt]) return null;            // 只认媒体，笔记 / 字幕不是产物
      if (bytes && f.size !== bytes) return null;          // 给了体积就必须对得上
      /* `from-url` 那一路只认「我们自己存过、名字里带可移植号」的那一份：
         没有下载字节就没有内容签名，凭一个规范名把用户自己放进来的一张同名图认成这条产物，
         比多下一次更糟。项目文件导入那一趟带齐旧号 / 落点 / 体积，不受这一条限制。 */
      if (h && h.requirePortable && !portableIdOfName(f.abs)) return null;
      hits.set(absKey(f.abs), f);
      return f;
    };
    if (id) idHit = takeHit(snap.files.find(f => portableIdOfName(f.abs) === id));
    if (rel) {
      const abs = path.isAbsolute(rel) ? rel : path.join(snap.root, rel);
      takeHit(snap.files.find(f => absKey(f.abs) === absKey(abs)));
    }
    if (stem && !(h && h.requirePortable && !bytes)) {
      /* 只给名字、不给字节数时**不许**认：同一个镜头重做一次候选，规范名完全一样而内容不同，
         凭名字认就会把上一版当成这一版（界面显示旧片、新的那份永远不下）。 */
      const matches = snap.files.filter(f => {
        const b = path.basename(f.abs);
        return b === rawName || fileSafe(canonicalStemOfName(b), 80) === stem;
      });
      if (matches.length === 1) takeHit(matches[0]);
    }
    /* 内容线索：字节还在内存里那一路（base64 直传）算好了采样签名再来 —— 名字对不上也能
       按「同一份字节」认出盘上那一份。同字节数的候选才读头尾，与磁盘对账同一档开销。 */
    const sig = String((h && h.sig) || '');
    if (sig) {
      const same = snap.bySize.get(Number(h.bytes) || -1) || [];
      for (const f of same) {
        if (!f.sig) f.sig = await localSigOf(f.abs, f.size);
        if (f.sig === sig) { takeHit(f); break; }
      }
    }
    /* 号是唯一身份：同一枚号的两份是用户的副本（拷了两次 / 换过类型目录），
       随便哪一份都能交差，不该因为「找到两份」就判成认不准。 */
    if (idHit) return idHit;
    return hits.size === 1 ? [...hits.values()][0] : null;
  }
  /* 一条线索 → 一条别名行。`id` 是「旧机器项目文件里写的那个 la_ 号」：账里那一行叫别的号时
     挂成别名，回给浏览器的行仍用旧号 —— 页面当场的地址不用改一个字。 */
  async function adoptBodyByHint(h, opt) {
    const hint = h || {};
    const o = opt || {};
    /* 批量那一趟（rebindBodies）把表与磁盘快照一起递进来：整批只读一次表、只扫一次盘，
       最后由调用方一次落盘。逐条自己读表 / 自己扫盘的话，2000 条重绑就是 2000 次
       全表序列化 + 2000 次目录遍历，导入会明显卡住。 */
    const id = String(hint.id || '');
    const patch = hintPatchOf(hint);
    const list = o.list || localIndexRead();
    /* ① 账里本来就有这一枚号 / 这个来源 / 这个平台产物号，且文件还在 → 只补身份。
       三条都走反查索引（账没写盘就不重拼）：导入两千条旧号逐条全表 find 是上亿次迭代。
       批内新落的行索引里还没有（rev 没动、缓存有效）——那些线索会落到 ②，由 cover
       活地图认出「这份字节刚被批内别的线索收编了」，殊途同归。 */
    let row = id ? (localIndexEntry(id) || aliasIndex().get(id) || null) : null;
    const upKey = localUpKey(patch.upstream);
    if (!row && upKey) {
      for (const x of (upstreamIndex().get(upKey) || [])) {
        if (await localFileFromEntry(x)) { row = x; break; }
      }
    }
    if (!row && patch.assetId) {
      for (const x of (platformIndex().byAsset.get(patch.assetId) || [])) {
        if (await localFileFromEntry(x)) { row = x; break; }
      }
    }
    if (row && await localFileFromEntry(row)) {
      let changed = localFillMissing(row, patch);
      if (id && row.id !== id && !(Array.isArray(row.aliasIds) && row.aliasIds.indexOf(id) >= 0)) {
        row.aliasIds = (Array.isArray(row.aliasIds) ? row.aliasIds : []).concat([id]);
        changed = true;
      }
      /* 就地改过的行必须过一次 putInto：索引落盘按「原语动过的行」记改动点，
         批量趟整批最后只落一次盘（write），不标记的话就地补的字段 / 别名就丢了。 */
      if (changed && o.batch) indexStore.putInto(list, row);
      else if (changed) { try { indexStore.upsert(row); } catch (e) { log('[local-assets] 只补索引没写成：' + e.message); } }
      return { row: aliasRowOf(Object.assign({}, row, id && row.id !== id ? { id } : {})),
        reused: true, reason: 'index' };
    }
    /* ② 账里没有 → 按线索在盘上找那一份字节。用 30 秒那一档缓存：这一条挂在落盘入口上，
       每次写之前都整库重扫一遍太贵；写盘 / 重绑批次都会 invalidateScan，认不准就照旧下载。 */
    const sc = o.sc || await dirScan();
    const f = await bodyByHint(hint, sc);
    if (!f) return null;
    /* 身份冲突：这一份已经归给别的产物号 / 别的来源了，别把新身份盖上去。 */
    const owner = rowCoveringAbs(list, f.abs, o.cover);
    const want = identityOf(patch);
    if (owner) {
      const oi = identityOf(owner), ou = rowUpKeyOf(owner);
      if (oi.assetId && want.assetId && oi.assetId !== want.assetId) return null;
      if (oi.taskId && want.taskId && oi.taskId !== want.taskId) return null;
      if (ou && upKey && ou !== upKey) return null;
    }
    const rel = path.relative(sc.root, f.abs);
    const fmt = (path.extname(f.abs).slice(1) || '').toLowerCase();
    /* 盘上这一份的硬事实：落点 / 体积 / 指纹。身份与展示字段留给 localFillMissing ——
       空字段才补，已有的一份都不覆盖。 */
    const freshSig = f.sig || await localSigOf(f.abs, f.size);
    const fresh = {
      file: rel, name: path.basename(rel), mime: MIME['.' + fmt] || 'application/octet-stream',
      format: fmt, byte_length: f.size, fid: f.fid,
      sig: freshSig,
      adopted: true, rebound: true,
    };
    /* 同号旧行还在（文件被删过 / 挪过、账还留着）：**在它上面改**，不新建一条覆盖。
       以前这里拿新对象按同 id upsert，旧行的 upstream / detail / 费用全被抹掉 ——
       本机文件再丢一次就再也没有回源那条路了。 */
    let out = owner || ((row && row.id === (id || '')) ? row : null);
    if (out) {
      /* 落点要换：先把旧行在 cover 里的登记摘掉，改完再登回去（活地图跟着行走）。 */
      coverDrop(o.cover, out);
      Object.assign(out, fresh);
    } else {
      out = Object.assign({
        id: id || portableIdOfName(f.abs) || mintAssetId(),
        created_at: new Date(f.mtimeMs).toISOString(),
        media_type: localMediaType({ format: fmt }), provider: 'local',
      }, fresh);
    }
    localFillMissing(out, patch);
    if (id && out.id !== id && !(Array.isArray(out.aliasIds) && out.aliasIds.indexOf(id) >= 0)) {
      out.aliasIds = (Array.isArray(out.aliasIds) ? out.aliasIds : []).concat([id]);
    }
    if (o.batch) {
      coverAdd(o.cover, out);
      indexStore.putInto(list, out);   // 整批最后只 write 一次（见 rebindBodies）
    } else {
      try { indexStore.upsert(out); }
      catch (e) {
        /* 文件是真在盘上的，只是账没写成（盘满 / 索引只读）：把这一行交回去让读路径照旧能取字节，
           但打上 `writeFailed` —— 落盘入口看到它会改走「照常下载 / 落一份」那条路，不吃这个回执。 */
        log('[local-assets] 盘上认回没写进账（本次按读到的算）：' + e.message);
        return { row: aliasRowOf(Object.assign({}, out, id && out.id !== id ? { id } : {})),
          reused: true, reason: 'disk', writeFailed: true };
      }
      /* 这里**不作废**目录快照：认回只写账、不动盘上任何文件，快照里的文件集合仍然有效。
         每次补建都作废的话，打开一个刚拷进来的项目会变成「200 个 /asset 请求 × 200 次目录遍历」。 */
      log('[local-assets] 盘上已有 ' + rel + '，只补索引（' + out.id + '，不重下字节）');
    }
    return { row: aliasRowOf(Object.assign({}, out, id && out.id !== id ? { id } : {})),
      reused: true, reason: 'disk' };
  }
  /* 批量重绑（项目文件导入）：一条一条走同一枚判据，坏线索不影响其余。
     整批共用一份表与一份磁盘快照，最后**一次落盘**（journal 只追加一趟）：
     以前每条都 upsert + invalidateScan，2000 条就是 2000 次全表 stringify 与目录重扫。
     超过上限的不再静默丢掉：`total` 是请求里的条数，`omitted` 是这次没处理的尾巴，
     客户端据此说清「还有 N 条没重绑」。 */
  const REBIND_MAX = Math.max(1, Number(deps.rebindMax) || 5000);
  async function rebindBodies(hints) {
    const all = (Array.isArray(hints) ? hints : []).filter(h => h && typeof h === 'object');
    const list = all.slice(0, REBIND_MAX);
    const rows = [];
    let bound = 0;
    if (!list.length) return { rows, bound, total: all.length, omitted: 0 };
    /* 用户多半是「刚把一堆视频拷进库根」就导入项目文件：那份磁盘快照可能还是拷之前的，
       整批开头作废一次，后面每一条共用这一趟新快照。 */
    invalidateScan();
    const sc = await dirScan();
    const table = localIndexRead();
    /* 「abs → 账行」活地图：批内一次拼成（几千次 Map 赋值），每条线索的认领查询 O(1)。
       行的落点在批内变了（adoptBodyByHint 里 coverDrop / coverAdd）跟着走；
       不建图的话 5000 条线索 × 全表 find 是上亿次路径规整。 */
    const cover = new Map();
    for (const x of table) if (x) coverAdd(cover, x);
    for (const h of list) {
      let out = null;
      try { out = await adoptBodyByHint(h, { batch: true, list: table, sc, cover }); }
      catch (e) { log('[local-assets] 重绑一条失败：' + e.message); }
      rows.push(out ? out.row : null);
      if (out) bound++;
    }
    let error = '';
    if (bound) {
      try { indexStore.write(table); }
      catch (e) { error = e.message || String(e); log('[local-assets] 重绑写账失败：' + error); }
    }
    return { rows, bound, total: all.length, omitted: all.length - list.length,
      ...(error ? { error } : {}) };
  }

  /* ---------- 一次性重建：旧账与旧本体整体搬进库根的回收站 ----------
     为什么要有这一步：旧账里的身份是靠浏览器镜像逐条「学」回来的，镜像一丢（换端口、清站点数据、
     换机器）那些行就只剩路径与字节，按平台产物号 / 来源地址都查不到 —— 云端签名一过期，
     界面就说「已丢失」，而文件明明还在。修法不是继续修补旧账，而是把旧账与旧本体一起收走，
     之后由平台列表重新生成一份**每条都带产物号**的新账。
     三条口径：
     ① **搬，不删**：整批移动到 `库根\.trash\rebuild-<时刻>\`，保留原来的相对路径；
        用户后悔时整目录搬回来即可。只搬媒体扩展名认得出的文件，笔记 / 字幕 / 其它文档不动；
        提示词归档与 `.trash` 自身不扫。
     ② 账清空之后才写标记（`<数据目录>\local-assets\rebuild.json`）：标记是「这次重建已经做完」
        的唯一凭据，写早了会让没清掉的账再也等不到下一次机会。
     ③ 只在启动时跑一次；失败不拦启动（启动日志照实报搬了几份、几份没搬动）。 */
  const REBUILD_MARK = 'rebuild.json';
  function rebuildBodiesOnce() {
    const markPath = path.join(INDEX_DIR(), REBUILD_MARK);
    if (fs.existsSync(markPath)) return { skipped: true, moved: 0, failed: 0, cleared: 0, trash: '' };
    /* 账本来就是空的 = 没有要重建的东西（新机器 / 刚清过数据）：这时候把一份存在多年的库根
       搬进回收站只会让用户的作品凭空消失一趟。标记照写，这一趟到此为止。 */
    const existingRows = localIndexRead();
    if (existingRows.length && existingRows.some(x => x && (x.fid || x.sig))) {
      /* 账已是新格式（带 fid/sig）：标记丢了不等于没重建过，整库搬走是误伤。补标记即可。 */
      try {
        fs.mkdirSync(INDEX_DIR(), { recursive: true });
        fs.writeFileSync(markPath, JSON.stringify({ v: 2, at: new Date().toISOString(), trash: '', moved: 0, failed: 0, cleared: 0, inferred: true }));
      } catch (e) { log('[local-assets] 重建标记没写成：' + e.message); }
      return { skipped: true, moved: 0, failed: 0, cleared: 0, trash: '' };
    }
    if (!existingRows.length) {
      try {
        fs.mkdirSync(INDEX_DIR(), { recursive: true });
        fs.writeFileSync(markPath, JSON.stringify({ v: 2, at: new Date().toISOString(), trash: '', moved: 0, failed: 0, cleared: 0 }));
      } catch (e) { log('[local-assets] 重建标记没写成：' + e.message); }
      return { skipped: true, moved: 0, failed: 0, cleared: 0, trash: '' };
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '-').slice(0, 19);
    const trashRoot = path.join(DIR(), '.trash', 'rebuild-' + stamp);
    let moved = 0;
    const failed = [];
    const moveTree = (dir, rel) => {
      let names = [];
      try { names = fs.readdirSync(dir); } catch { return; }
      for (const name of names) {
        if (rel === '' && SKIP_DIR_NAMES.has(name)) continue;
        const abs = path.join(dir, name);
        const relPath = rel ? rel + path.sep + name : name;
        let st;
        try { st = fs.lstatSync(abs); } catch { continue; }
        if (st.isSymbolicLink()) continue;
        if (st.isDirectory()) { moveTree(abs, relPath); continue; }
        if (!st.isFile()) continue;
        const fmt = (path.extname(name).slice(1) || '').toLowerCase();
        if (!LOCAL_KIND_BY_EXT[fmt]) continue;      // 只搬产物本体；用户自己的文档原样留着
        try {
          const to = path.join(trashRoot, relPath);
          fs.mkdirSync(path.dirname(to), { recursive: true });
          fs.renameSync(abs, to);
          moved++;
        } catch (e) {
          failed.push(relPath + '（' + (e.code || e.message) + '）');
        }
      }
    };
    moveTree(DIR(), '');
    const cleared = localIndexRead().length;
    indexStore.write([]);                            // 写不成会抛 indexWrite，标记因此不写，下次开机重试
    invalidateScan();
    try {
      fs.mkdirSync(INDEX_DIR(), { recursive: true });
      fs.writeFileSync(markPath, JSON.stringify({
        v: 2, at: new Date().toISOString(), trash: trashRoot, moved, failed: failed.length, cleared,
      }));
    } catch (e) {
      log('[local-assets] 重建标记没写成（下次开机会再跑一遍，库根已空时不会重复搬）：' + e.message);
    }
    if (failed.length) log('[local-assets] 重建时这几份没搬进回收站（原样留在库根）：' + failed.join('、'));
    return { skipped: false, moved, failed: failed.length, cleared, trash: trashRoot };
  }
  /* ---------- 一条产物该落在哪、叫什么：唯一出处 ----------
     规范名 = 人类可读名（调用方给的 `name`，导演台是「场景+镜头+候选」，别的页是提示词前缀）
     洗过之后的那一段 + 恰好一个扩展名；同名不覆盖，加 -2 / -3。
     没有名字才退回资产号当文件名（仍然可读：la_xxx.mp4，只是不好看）。 */
  function bodyBaseNameOf({ name, id, format }) {
    const fmt = String(format || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const raw = String(name || '').trim();
    const stem = fileSafe(raw.replace(/\.[A-Za-z0-9]{1,6}$/, ''), 80) || fileSafe(id, 40);
    /* 尾标只在 id 是本机号时挂：补回来那一路传的是已存在的号，别给它套两层。
       名字里本来就有同一枚号（旧条目重存）也不重复挂。 */
    const tag = /^la_[a-z0-9]+$/i.test(String(id || '')) && stem !== String(id)
      && !PORTABLE_TAG_RE.test(stem) ? '__' + String(id) : '';
    return (stem || id || '素材') + tag + (fmt ? '.' + fmt : '');
  }
  /* 落点一次算全：目录（会 mkdir）、相对库根的路径、绝对路径、最终文件名。
     库里已经有的那份**字节**由磁盘对账那一级认回（dirScan → localAdopt），不在这里比：
     同名而内容不同的两份是两个作品，各自一个文件、各一张卡才对。 */
  function newBodyPlace(spec) {
    const fmt = String(spec.format || '').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
    const zh = bodyDirNameOf({ format: fmt, mime: spec.mime });
    const dir = bodyDirOf(zh);
    fs.mkdirSync(dir, { recursive: true });
    const base = bodyBaseNameOf({ name: spec.name, id: spec.id, format: fmt });
    /* 999 个同名之后退回「时间戳」：戳必须插在可移植尾标**前面**，
       否则 PORTABLE_TAG_RE 认不出尾标（见 portableFallbackName）。 */
    const file = saveUniqueName(dir, base, () => portableFallbackName(base));
    return { dir, file: zh + path.sep + file, abs: path.join(dir, file), name: file, 类型: zh };
  }

  return { mintAssetId, localAdopt, adoptBodyByHint, rebindBodies,
    rebuildBodiesOnce, bodyBaseNameOf, newBodyPlace };
}

module.exports = { createLocalAdopt };
