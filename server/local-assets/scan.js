/* 本机资产的磁盘扫描：库根对账快照（worker 走树 + 主线程兜底同一枚算法）、
   快照内三级认回与读路径认回入口。身份口径在 identity.js，账在 ledger.js，
   装配在 server/local-assets-store.js。 */
'use strict';
const fs = require('fs');
const path = require('path');
/* 走树算法的唯一实现住在 scan-worker.js：worker 线程跑常态那一趟，
   worker 起不来 / 崩了主线程用同一枚函数兜底（同一条算法，不是第二套）。 */
const { walkTree: walkTreeSync } = require('../scan-worker.js');

function createLocalScan(deps) {
  const { DIR, log, absKey, absInRoot, entryAbsOf, localSigOf, indexStore } = deps;

  /* 库根的一次磁盘对账快照：readdir + stat，**不读内容**（签名只在真要认回/补建时才算，
     而且先按字节数分桶，同字节数只有一个的候选什么都不用读）。
     跳开提示词那一档与回收站；30 秒内的同一份根直接复用（列表、认回、用量三处共用这一份）。
     走树在 **worker 线程**里跑（server/scan-worker.js）：大库几百毫秒的 stat 风暴
     不再按住主线程 —— 这一条本来是「600 行账 = 260ms 同步 stat，别的请求全排着」。
     三张索引表（byAbs / byFid / bySize）在主线程现拼：几百次 Map 赋值是毫秒级 CPU，
     换来的是行对象只有一份（byAbs.get(k) === files[i]），resolveInScan 现算签名回填
     f.sig 时两张表看到的是同一个对象。 */
  let scanCache = null;
  const SCAN_TTL = 30 * 1000;
  /* 快照「新到不用再翻一遍」的那一档：只有超过它的陈旧快照才值得为一条认不回的账补一趟强制重扫。
     为什么要有这一档 —— 强制重扫挂在「这一条没命中」之后，一次批量读里凡是落空的账都翻得起一趟整库，
     几百条本体被删掉的库就是几百趟 readdir + stat（挪进 worker 之后不挡主线程了，盘上的活还是要省）。 */
  const SCAN_FRESH_MS = 2000;
  /* 扫描在飞的那一份 { epoch, promise }：同一周期里已经在扫就直接等它（单飞）——
     一批落空的账合起来只翻一趟，不是每条各发一趟。 */
  let scanInflight = null;
  let scanEpoch = 0;
  /* 完整走过的趟数：给判据量「一批落空只翻一趟」（worker 与兜底两条路都计）。 */
  let walkCount = 0;
  /* worker 起不来 / 崩了就退回主线程的同一条算法（scan-worker.js 的 walkTree）：
     行为不变，只是那一趟回到主线程上 —— 比丢功能强。崩掉的 worker 已在 error/exit
     里置空，下一次 dirScan 自然重生。 */
  let worker = null;
  let workerMsgId = 0;
  const workerWaiting = new Map();
  function ensureWorker() {
    if (worker) return worker;
    const { Worker } = require('worker_threads');
    worker = new Worker(path.join(__dirname, '..', 'scan-worker.js'));
    worker.on('message', m => {
      const w = workerWaiting.get(m && m.id);
      if (!w) return;
      workerWaiting.delete(m.id);
      if (m.error) w.reject(new Error(m.error)); else w.resolve(m.files);
    });
    const dropWaiting = err => {
      worker = null;
      for (const w of workerWaiting.values()) w.reject(err);
      workerWaiting.clear();
    };
    worker.on('error', e => dropWaiting(e || new Error('scan worker error')));
    worker.on('exit', code => { if (worker) dropWaiting(new Error('scan worker 退出了（code ' + code + '）')); });
    return worker;
  }
  async function walkOnce(root) {
    try {
      const w = ensureWorker();
      const id = ++workerMsgId;
      return await new Promise((resolve, reject) => {
        workerWaiting.set(id, { resolve, reject });
        try { w.postMessage({ id, root }); }
        catch (e) { workerWaiting.delete(id); reject(e); }
      });
    } catch (e) {
      return walkTreeSync(root);
    }
  }
  async function dirScan(force) {
    const root = DIR();
    if (!force && scanCache && scanCache.root === root && Date.now() - scanCache.at < SCAN_TTL) return scanCache;
    if (scanInflight && scanInflight.epoch === scanEpoch) return scanInflight.promise;
    const epoch = scanEpoch;
    const promise = (async () => {
      walkCount++;
      const files = await walkOnce(root);
      const byAbs = new Map(), byFid = new Map(), bySize = new Map();
      for (const f of files) {
        const k = absKey(f.abs);
        if (!byAbs.has(k)) byAbs.set(k, f);
        if (!byFid.has(f.fid)) byFid.set(f.fid, f);
        const a = bySize.get(f.size); if (a) a.push(f); else bySize.set(f.size, [f]);
      }
      const snap = { at: Date.now(), root, files, byAbs, byFid, bySize };
      /* 扫的期间账被改过（invalidateScan 抬了 epoch）/ 根被换掉：这一份照样交给本次调用方
         （它仍是一次合法的磁盘快照），只是不进缓存 —— 下一次 dirScan 再翻一趟新的。 */
      if (epoch === scanEpoch) scanCache = snap;
      return snap;
    })();
    scanInflight = { epoch, promise };
    return promise;
  }
  /* 作废快照：epoch 抬一格。在飞的那一趟结果因此不会进缓存（它的文件集合不含这次改动），
     但仍会交还给已经挂上去的调用方 —— 与旧同步实现「并发请求各拿各的快照」同一口径。 */
  const invalidateScan = () => { scanEpoch++; scanCache = null; };
  /* 在某一次磁盘快照里给一条账找文件：相对路径 → fid → 采样签名。**只认不写**，
     用量体检与补账都要靠它判「这一条到底还在不在」，那两处不该顺手改账。
     `altPaths` 是同内容并进来的那几份（见 localAdopt），它们同样是这一条的自己。 */
  async function resolveInScan(sc, ent) {
    if (!ent) return null;
    const direct = entryAbsOf(ent);
    let hit = direct ? sc.byAbs.get(absKey(direct)) : null;
    if (!hit) {
      for (const p of (Array.isArray(ent.altPaths) ? ent.altPaths : [])) {
        const s = String(p || '');
        if (!s) continue;
        const a = absInRoot(s); hit = a ? sc.byAbs.get(absKey(a)) : null;
        if (hit) break;
      }
    }
    if (!hit && ent.fid) hit = sc.byFid.get(String(ent.fid)) || null;
    if (!hit && ent.sig) {
      const same = sc.bySize.get(Number(ent.byte_length) || -1) || [];
      for (const f of same) {
        if (!f.sig) f.sig = await localSigOf(f.abs, f.size);
        if (f.sig && f.sig === ent.sig) { hit = f; break; }
      }
    }
    return hit || null;
  }
  /* 三级认回的唯一入口（读路径）：返回绝对路径，'' = 真找不到 —— 调用方照实说「文件不在了」。
     走到②③那两级时把新路径与 fid / sig 一起写回账：认一次落一次，下一次又是①那条常态路。
     ⚠ 早先这里认回来之后调的是 `indexStore.upsert(ent.id, ent)`，而 upsert 的签名是 `upsert(item)`：
       第一个参数被当条目用，`.id` 取在一个字符串上，putInto 当场抛「索引条目缺少 id」，又被 catch 咽掉。
       结果是「跟住改名」只在当次请求里成立，账永远没改，每读一次就重扫一遍目录。现在写的是整条。 */
  async function localFileFromEntry(ent) {
    if (!ent || !ent.file) return '';
    const direct = entryAbsOf(ent);
    /* 常态是第一句 existsSync 就返回，不花钱也不进 await；走到这里都是「账对不上盘」的那几次。 */
    if (direct && fs.existsSync(direct)) return direct;
    /* 那一份磁盘快照可能是几十秒前的：用户在文件管理器里又挪了一刀，快照里就还留着**上一个位置**。 */
    let sc = await dirScan();
    let hit = await resolveInScan(sc, ent);
    /* 快照里没有 = 可能刚被挪了一刀（账还指着老位置），也可能是真删了。前者要靠强制重扫认回来，
       后者重扫多少趟都还是不在 —— 所以查不到时只有快照已经过旧（超过 SCAN_FRESH_MS）才补这一趟：
       一批落空的账合起来翻一趟，翻完那一份新快照交给同批剩下的每一条（走 TTL）。
       改名 / 换目录那一级不吃这一档：ino 没变，旧快照里按 fid 照样查得着。 */
    if (!hit) {
      if (Date.now() - sc.at > SCAN_FRESH_MS) { sc = await dirScan(true); hit = await resolveInScan(sc, ent); }
    } else if (!fs.existsSync(hit.abs)) {
      /* 查着了但那个路径当场不在：这份快照连「还在不在」都在说假话，重扫一次。 */
      sc = await dirScan(true);
      hit = await resolveInScan(sc, ent);
    }
    if (!hit || !fs.existsSync(hit.abs)) return '';
    ent.file = path.relative(sc.root, hit.abs) || hit.rel;
    ent.fid = hit.fid;
    if (!ent.sig) ent.sig = hit.sig || await localSigOf(hit.abs, hit.size);
    try { indexStore.upsert(ent); }
    catch (e) { log('[local-assets] 认回后的路径没写进账（本次按读到的算）：' + e.message); }
    return hit.abs;
  }

  return { dirScan, invalidateScan, resolveInScan, localFileFromEntry,
    scanWalkCount: () => walkCount };
}

module.exports = { createLocalScan };
