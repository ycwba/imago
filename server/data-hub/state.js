/* 状态仓：state.json 的唯一读写口（copy-on-write、checksum、降级与恢复）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { renameWithRetry, atomicWrite } = require('./fs-atomic.js');

/* ============================================================================
   状态仓：state.json
   ---------------------------------------------------------------------------
   keys 的 body 是客户端原样发来的文本（很多键存普通字符串，不是 JSON）。
   checksum 覆盖全部键的内容；读出来对不上就拒绝任何写入，等人工从快照恢复。
   每次写都是「改内存表 → 整包原子重写」：Node 单线程里这段没有 await，
   两个请求不会各拿一份旧表互相覆盖，因此不需要额外的异步写队列。
   ========================================================================== */
const DATA_KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;
const STATE_VERSION = 2;
const BACKUP_VERSION = 2;
const INTERNAL_PREFIX = '__';
/* 已删除功能的存量键：读到静默清理，不报错、不降级（旧 state / 旧包 / 旧文件都走这一份判据）。 */
const isLegacyCloudKey = k => String(k).startsWith('__cloud_') || String(k).startsWith('sk_cloud_');
const LEGACY_INTERNAL_FILES = new Set(['.cloud-state.json', '.cloud-baseline.json']);
/* 代理自己的运行态，不属于业务键，迁移时不收、不删。 */
const KEEP_FILES = new Set(['.cap-cache.json', '.session', '.proxy.lock']);
const ABSENT_CODES = new Set(['ENOENT', 'ENOTDIR']);
const absent = e => Boolean(e && ABSENT_CODES.has(e.code));
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
const emptyState = () => ({ version: STATE_VERSION, updatedAt: Date.now(), checksum: '', keys: {} });
/* ---------- 序列化碎片缓存 ----------
   state.json 是「改内存表 → 整包原子重写」：全包 stringify 把**每一个键的 body**都重新转义一遍，
   sha256 再全量算一遍 —— 键越多、体越大，每次写越贵（ASR 任务账、skills 都挂在这一条上）。
   body 绝大多数写一次读很多次：把「转义好的 body 片段」按键缓存，这次写过的那一枚才重新转义。
   两串输出必须与 JSON.stringify 逐字节一致（checksum 兼容旧 state.json / 快照恢复）；
   键的枚举序（整数样键在前、其余按插入序）由 Object.keys / entries 与 stringify 共用的那套规则保证。
   缓存有界：超了整表清空，下一次写回填 —— 只是退回老开销，不出错。 */
const fragCache = new Map();
const FRAG_CACHE_MAX = 256;
function bodyFragsOf(k, body) {
  let hit = fragCache.get(k);
  if (!hit || hit.body !== body) {
    hit = { body, keyFrag: JSON.stringify(k), bodyFrag: JSON.stringify(body) };
    if (fragCache.size >= FRAG_CACHE_MAX || body.length > 1024 * 1024) fragCache.clear();
    fragCache.set(k, hit);
  }
  return hit;
}
/* 校验和：逐片段喂给 sha256，不再先拼一整份 11MB 字符串再算 —— 那一份中间串每次写键
   都要构造一遍（join 几十个键的转义片段 + 顶层括号），是周期性卡顿的一笔固定开销。
   **输出必须与老公式逐字节一致**：老公式是
     sha256('[' + sortedKeys.map(k => '[' + keyFrag + ',' + bodyFrag + ']').join(',') + ']')
   下面按同一顺序 update 同一批字节，摘要必然相同（hash.update 分段与一次喂入等价），
   tests/data-hub.cjs 的 legacyChecksum 逐字节对照因此不受影响。 */
const checksumOf = keys => {
  const h = crypto.createHash('sha256');
  h.update('[');
  const sorted = Object.keys(keys).sort();
  for (let i = 0; i < sorted.length; i++) {
    if (i) h.update(',');
    const f = bodyFragsOf(sorted[i], String((keys[sorted[i]] && keys[sorted[i]].body) || ''));
    h.update('['); h.update(f.keyFrag); h.update(','); h.update(f.bodyFrag); h.update(']');
  }
  h.update(']');
  return h.digest('hex');
};
/* 整包文本的唯一拼装口（persist / restoreKeys / migrate 三处共用）：
   输出与 JSON.stringify({ version, updatedAt, checksum, keys }) 逐字节一致。 */
const serializeState = next => '{"version":' + JSON.stringify(next.version)
  + ',"updatedAt":' + JSON.stringify(next.updatedAt)
  + ',"checksum":' + JSON.stringify(next.checksum)
  + ',"keys":{' + Object.entries(next.keys).map(([k, v]) => {
    const f = bodyFragsOf(k, v.body);
    return f.keyFrag + ':{"body":' + f.bodyFrag
      + ',"size":' + JSON.stringify(v.size)
      + ',"mtime":' + JSON.stringify(v.mtime) + '}';
  }).join(',') + '}}';

function createStateStore(opts) {
  const root = opts.root;
  const log = opts.log || (() => {});
  const readBody = opts.readBody;
  const safeDecode = opts.safeDecode || (s => { try { return decodeURIComponent(s); } catch { return String(s == null ? '' : s); } });
  const dataDirPath = () => path.resolve(root, process.env.DATA_DIR || '.data');
  const statePath = () => path.join(dataDirPath(), 'state.json');
  let state = null;
  let degraded = '';
  let fsyncDegraded = '';
  let snapshotHook = null;
  let snapshotsPaused = false;
  let migrationLegacy = null;
  /* 状态表修订号：每次真改内存表 +1。快照的「内容没变」判断只看它，
     不必每次都把全库读一遍才知道有没有变。 */
  let rev = 0;
  const subscribers = new Set();
  const notifySubscribers = changed => { for (const fn of subscribers) { try { fn(changed); } catch (e) { log('[data] 变更订阅异常：' + e.message); } } };
  const validKeys = keys => !!keys && typeof keys === 'object' && !Array.isArray(keys)
    && Object.entries(keys).every(([k, v]) => DATA_KEY_RE.test(k) && v && typeof v === 'object'
      && typeof v.body === 'string' && Number.isFinite(Number(v.size)) && Number.isFinite(Number(v.mtime)));

  function load() {
    if (state) return state;
    let raw;
    try { raw = fs.readFileSync(statePath(), 'utf8'); }
    catch (e) {
      if (absent(e)) { migrate(); return state; }
      degraded = '读不出 state.json：' + e.message;
      state = emptyState();
      return state;
    }
    let v = null;
    try { v = JSON.parse(raw); } catch { v = null; }
    if (!v || v.version !== STATE_VERSION || !validKeys(v.keys)
      || typeof v.checksum !== 'string' || checksumOf(v.keys) !== v.checksum) {
      degraded = 'state.json 校验不通过（内容坏了或版本不对）：已拒绝写入，先到「数据与备份」从快照恢复';
      log('[data] ' + degraded);
      state = emptyState();
      return state;
    }
    state = v;
    /* 存量兼容：旧 state 里的已删功能键当场摘掉并落盘；落盘失败只留内存清理，
       下一次真写会带上，不为这件事把整仓判降级。 */
    const legacy = Object.keys(state.keys).filter(isLegacyCloudKey);
    if (legacy.length) {
      const nextKeys = { ...state.keys };
      for (const k of legacy) { delete nextKeys[k]; fragCache.delete(k); }
      try { persist(nextKeys, legacy); }
      catch (e) { state = { ...state, keys: nextKeys }; log('[data] 旧键清理落盘失败，下次写入再带：' + e.message); }
    }
    return state;
  }
  /* 落盘成功才提交内存：先按候选表拼整包写盘，写成才换 state 并通知订阅者。
     写失败时内存仍是旧表，下一次成功写不会把这次失败的修改偷偷带上。 */
  function persist(nextKeys, changed, allowDegraded) {
    if (degraded && !allowDegraded) throw new Error(degraded);
    const keys = nextKeys || state.keys;
    const next = { version: STATE_VERSION, updatedAt: Date.now(), checksum: checksumOf(keys), keys };
    const { fsyncWhy } = atomicWrite(statePath(), serializeState(next));
    state = next;
    if (allowDegraded) degraded = '';
    rev++;
    if (fsyncWhy) { fsyncDegraded = fsyncWhy; log('[data] state.json 落盘同步退化：' + fsyncWhy); }
    notifySubscribers(changed || Object.keys(keys));
    return next;
  }
  function readKey(key) {
    const s = load();
    const hit = s.keys[String(key)];
    return hit ? hit.body : null;
  }
  function dataList() {
    const s = load();
    return Object.entries(s.keys)
      .filter(([k]) => !k.startsWith(INTERNAL_PREFIX) && !k.endsWith('.bak'))
      .map(([k, v]) => ({ key: k, size: v.size, mtime: v.mtime }))
      .sort((a, b) => a.key.localeCompare(b.key));
  }
  /* 虚拟路径只用来给读盘口径报位置：state 里没有单个文件，调用方一律走 readKey。 */
  const dataFileOf = key => path.join(dataDirPath(), String(key) + '.json');
  const dataWriteRaw = (key, buf) => writeKey(key, buf);
  function noteSnapshot(reason, extra) {
    if (snapshotsPaused || !snapshotHook) return;
    try { snapshotHook(reason, extra || {}); }
    catch (e) { throw new Error('覆盖前留快照失败，已中止写入：' + e.message); }
  }
  function writeKey(key, buf) {
    const k = String(key);
    if (!DATA_KEY_RE.test(k)) throw new Error('非法的数据键名：' + k);
    const s = load();
    if (degraded) throw new Error(degraded);
    const text = Buffer.isBuffer(buf) ? buf.toString('utf8') : String(buf);
    if (!text.length) throw new Error('内容是空的');
    if (text.includes(String.fromCharCode(0))) throw new Error('内容含 NUL 字节，拒绝写入');
    const old = s.keys[k];
    if (old && old.body === text) {
      /* 同内容再写 = 什么都没发生：写前快照本来就不留底（body 没变），
         这里连整包落盘也一并跳过 —— 省一次白吃的原子写四步（tmp + fsync + rename + fsync）。
         mtime 也不顶新：这一条内容「什么时候有的」仍是上次真写那一刻，
         /data 清单（datasync 拿它判谁更新）不会收到一次假的新信号。 */
      return { key: k, size: old.size, mtime: old.mtime };
    }
    noteSnapshot('before-overwrite', { key: k });
    const entry = { body: text, size: Buffer.byteLength(text), mtime: Date.now() };
    persist({ ...s.keys, [k]: entry }, [k]);
    return { key: k, size: entry.size, mtime: entry.mtime };
  }
  /* 一次改多键、只落一次盘。DataSync 突发窗口里常有几把键同时到期（用量、余额、
     任务账、skills 各写各的），逐把走 writeKey 就是逐把 11MB 原子重写 + 逐把快照。
     这里把「改内存表 → 留快照 → persist」三步对整批只做一次；语义与逐把写一致：
       · 同内容键跳过（不改 mtime、不留快照）；
       · 非法的 / 空的 / 带 NUL 的键整批拒绝（不写半批）；
       · 快照 reason 按覆盖记一次（不带单键名，快照正文是整包，本来也与单键无关）。 */
  function writeKeys(entries) {
    const list = Array.isArray(entries) ? entries : [];
    if (!list.length) return { written: 0, results: [] };
    const s = load();
    if (degraded) throw new Error(degraded);
    const staged = [];
    for (const e of list) {
      const k = String((e && e.key) || '');
      if (!DATA_KEY_RE.test(k)) throw new Error('非法的数据键名：' + k);
      const text = Buffer.isBuffer(e.body) ? e.body.toString('utf8') : String(e.body == null ? '' : e.body);
      if (!text.length) throw new Error('内容是空的：' + k);
      if (text.includes(String.fromCharCode(0))) throw new Error('内容含 NUL 字节，拒绝写入：' + k);
      staged.push({ k, text });
    }
    const now = Date.now();
    const changed = staged.filter(({ k, text }) => {
      const old = s.keys[k];
      return !old || old.body !== text;
    });
    if (!changed.length) {
      return { written: 0, results: staged.map(({ k }) => {
        const o = s.keys[k];
        return { key: k, size: o.size, mtime: o.mtime };
      }) };
    }
    noteSnapshot('before-batch-overwrite', { keys: changed.map(x => x.k) });
    const nextKeys = { ...s.keys };
    for (const { k, text } of changed) nextKeys[k] = { body: text, size: Buffer.byteLength(text), mtime: now };
    persist(nextKeys, changed.map(x => x.k));
    return {
      written: changed.length,
      results: staged.map(({ k }) => ({ key: k, size: state.keys[k].size, mtime: state.keys[k].mtime })),
    };
  }
  function deleteKey(key, noBak) {
    const k = String(key);
    if (!DATA_KEY_RE.test(k)) throw new Error('非法的数据键名：' + k);
    const s = load();
    if (degraded) throw new Error(degraded);
    if (!s.keys[k]) return false;
    if (!noBak) noteSnapshot('before-delete', { key: k });
    const nextKeys = { ...s.keys };
    delete nextKeys[k];
    fragCache.delete(k);
    persist(nextKeys, [k]);
    return true;
  }
  /* 恢复是降级状态下唯一允许的写：候选表先在内存拼好并逐项校验，
     原子写成功才提交并解除降级；失败则旧状态与降级标记原样保留。 */
  function restoreKeys(next, only) {
    const s = load();
    const keys = degraded ? {} : { ...s.keys };
    let written = 0;
    const changed = [];
    for (const [k, v] of Object.entries(next || {})) {
      if (!DATA_KEY_RE.test(k) || isLegacyCloudKey(k)) continue;
      if (only && !only.includes(k)) continue;
      const body = v && typeof v === 'object' ? v.body : v;
      if (typeof body !== 'string' || body.includes(String.fromCharCode(0))) continue;
      keys[k] = { body, size: Buffer.byteLength(body), mtime: Date.now() };
      written++; changed.push(k);
    }
    if (degraded && !written) throw new Error(degraded + '；恢复包里没有可用的业务键');
    persist(keys, changed, true);
    return written;
  }
  /* ---------- 一次性搬迁：旧的一堆 <key>.json / .bak.json 合成 state.json ----------
     顺序不能变：先把新文件写齐并回读逐键校验，再把旧文件挪进暂存目录，
     最后才真删。任一步失败都把旧字节留在盘上，绝不留下「新文件半写、旧文件已删」。 */
  function migrate() {
    const dir = dataDirPath();
    let names;
    try { names = fs.readdirSync(dir); }
    catch (e) {
      if (absent(e)) { state = emptyState(); persist(); return; }
      throw new Error('读不出数据目录 ' + dir + '：' + e.message);
    }
    const keys = {};
    const legacyBaks = {};
    const toMove = [];
    for (const f of names) {
      if (!f.endsWith('.json') || KEEP_FILES.has(f) || f === 'state.json' || f === 'backup.json') continue;
      const full = path.join(dir, f);
      let body;
      try { body = fs.readFileSync(full, 'utf8'); }
      catch (e) { throw new Error('迁移读不出 ' + f + '：' + e.message); }
      let st = null;
      try { st = fs.statSync(full); } catch { /* 文件刚好被删：用当前时间兜底 */ }
      if (f.endsWith('.bak.json')) {
        if (!LEGACY_INTERNAL_FILES.has(f.replace(/\.bak\.json$/, '.json'))) legacyBaks[f] = body;
        toMove.push(f); continue;
      }
      /* 已删功能的旧文件：不收进状态仓，文件随迁移一并清掉。 */
      if (LEGACY_INTERNAL_FILES.has(f)) { toMove.push(f); continue; }
      const rawKey = f.slice(0, -5);
      if (!DATA_KEY_RE.test(rawKey) || isLegacyCloudKey(rawKey)) { if (isLegacyCloudKey(rawKey)) toMove.push(f); continue; }
      keys[rawKey] = { body, size: Buffer.byteLength(body), mtime: st ? st.mtimeMs : Date.now() };
      toMove.push(f);
    }
    const stagedState = { version: STATE_VERSION, updatedAt: Date.now(), checksum: checksumOf(keys), keys };
    atomicWrite(statePath(), serializeState(stagedState));
    let back;
    try { back = JSON.parse(fs.readFileSync(statePath(), 'utf8')); }
    catch (e) { throw new Error('迁移回读 state.json 失败：' + e.message); }
    if (back.checksum !== stagedState.checksum || Object.keys(back.keys || {}).length !== Object.keys(keys).length) {
      throw new Error('迁移回读校验不通过：键数或校验和对不上，旧文件一个都没动');
    }
    for (const k of Object.keys(keys)) {
      if (!back.keys[k] || back.keys[k].body !== keys[k].body) {
        throw new Error('迁移回读校验不通过：' + k + ' 内容不一致，旧文件一个都没动');
      }
    }
    state = stagedState;
    rev++;
    migrationLegacy = { keys: Object.keys(legacyBaks).length, baks: legacyBaks, migrated: Object.keys(keys).length };
    const staging = path.join(dir, '.migration-' + Date.now());
    fs.mkdirSync(staging, { recursive: true });
    for (const f of toMove) renameWithRetry(path.join(dir, f), path.join(staging, f));
    for (const f of toMove) {
      try { fs.unlinkSync(path.join(staging, f)); }
      catch (e) { throw new Error('迁移暂存目录里的 ' + f + ' 删不掉（' + e.message + '），请手动清理 ' + staging); }
    }
    try { fs.rmdirSync(staging); } catch { /* 空目录留着不影响数据 */ }
    log('[data] 已把 ' + Object.keys(keys).length + ' 份旧数据键与 ' + Object.keys(legacyBaks).length
      + ' 份旧备份合成 state.json，旧文件已删除');
  }

  function handleData(req, res, urlObj) {
    const dataPath = (urlObj && urlObj.pathname) || req.url.split('?')[0];
    if (dataPath === '/data' && req.method === 'GET') {
      let files;
      try { files = dataList(); }
      catch (e) {
        log('[data] ' + e.message);
        res.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ error: { message: e.message }, degraded: true, dir: dataDirPath(), files: [] }));
        return true;
      }
      if (degraded) {
        res.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ error: { message: degraded }, degraded: true, dir: dataDirPath(), files: [] }));
        return true;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ dir: dataDirPath(), files, degraded: false }));
      return true;
    }
    if (!req.url.startsWith('/data/')) return false;
    /* 批量写：突发窗口里到期的几把键一次落盘。键在 body 里，不在路径上。 */
    if (dataPath === '/data/batch' && req.method === 'POST') {
      readBody(req, res, 32 * 1024 * 1024).then(buf => {
        if (buf == null) return;
        try {
          const j = JSON.parse(buf.toString('utf8') || '{}');
          const items = Array.isArray(j && j.items) ? j.items : [];
          const owned = k => String(k || '').startsWith('__')
            || ['asr', 'asr-jobs', 'search', 'skills'].includes(String(k || ''));
          if (items.some(it => owned(it && it.key))) throw new Error('批量写入里有服务端管理的键，已整批拒绝');
          const r = writeKeys(items.map(it => ({ key: it && it.key, body: it && it.body })));
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, written: r.written, results: r.results }));
        } catch (e) {
          log('[data] 批量写入失败：' + e.message);
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: { message: '批量写入数据文件失败：' + e.message } }));
          } else try { res.end(); } catch {}
        }
      }).catch(e => {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: '读取批量请求失败：' + e.message } }));
        }
      });
      return true;
    }
    const key = safeDecode(req.url.slice('/data/'.length).split('?')[0]);
    /* 服务端自有键不经通用视图直读直写：密钥类与内部键各有自己的接口与不变量。 */
    const serverOwned = k => k.startsWith(INTERNAL_PREFIX)
      || ['asr', 'asr-jobs', 'search', 'skills'].includes(k);
    if (key !== 'batch' && serverOwned(key)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: '这份数据由服务端管理，请走它自己的设置接口' } }));
      return true;
    }
    if (!DATA_KEY_RE.test(key)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end('{"error":"非法的数据键名"}');
      return true;
    }
    if (req.method === 'GET') {
      const body = readKey(key);
      if (body == null) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end('{"error":"没有这份数据"}');
        return true;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(body);
      return true;
    }
    if (req.method === 'PUT') {
      readBody(req, res, 32 * 1024 * 1024).then(buf => {
        if (buf == null) return;
        try {
          const r = writeKey(key, buf);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, key, size: r.size, mtime: r.mtime }));
        } catch (e) {
          log('[data] 写入失败 ' + key + '：' + e.message);
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: { message: '写入数据文件失败：' + e.message } }));
          } else try { res.end(); } catch {}
        }
      }).catch(e => {
        log('[data] 读请求体失败 ' + key + '：' + e.message);
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: '读取数据文件失败：' + e.message } }));
        } else try { res.end(); } catch {}
      });
      return true;
    }
    if (req.method === 'DELETE') {
      const q = req.url.split('?')[1] || '';
      try {
        deleteKey(key, false);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      } catch (e) {
        log('[data] 删除失败：' + e.message);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: '删除数据文件失败：' + e.message } }));
      }
      return true;
    }
    return false;
  }

  load();
  return {
    dataDirPath, dataFileOf, dataList, dataWriteRaw, readKey, writeKey, writeKeys, deleteKey, restoreKeys,
    handleData, statePath,
    get state() { return load(); },
    get degraded() { return degraded; },
    get fsyncDegraded() { return fsyncDegraded; },
    /* 迁移回执要能被「健康提示」反复读到：以前读一次就清，status 永远看不见它。
       开机快照用不用它由 createDataHub 自己在装配时决定，不靠读取即清空来防重复。 */
    get migrationLegacy() { return migrationLegacy; },
    setSnapshotHook(fn) { snapshotHook = fn; },
    pauseSnapshots(fn) { snapshotsPaused = true; try { return fn(); } finally { snapshotsPaused = false; } },
    revision() { return rev; },
    subscribe(fn) { subscribers.add(fn); return () => subscribers.delete(fn); },
  };
}

module.exports = { createStateStore, DATA_KEY_RE, INTERNAL_PREFIX,
  isLegacyCloudKey, BACKUP_VERSION, absent, sha256 };
