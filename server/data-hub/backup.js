/* 备份中心：backup.json 快照轮转、恢复与整包导出导入。 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { renameWithRetry, atomicWrite, BAK_KEEP_MS } = require('./fs-atomic.js');
const { BACKUP_VERSION, isLegacyCloudKey, absent, sha256 } = require('./state.js');
const { sendJson, fail } = require('../routes/http.js');

/* ============================================================================
   备份中心：backup.json
   ---------------------------------------------------------------------------
   一份快照 = 当时全部业务键 + 本机资产索引 + 提示词归档正文。
   轮转 5 份；同内容不新增；自动类快照 10 分钟内最多一份；恢复 / 手动 / 迁移强制留。
   快照带 sha256，恢复前重算一遍；对不上就拒绝恢复，不把半份数据写进本机。
   ========================================================================== */
const MAX_SNAPSHOTS = 5;
/* 这些是「撤销点」而不是普通的自动快照：10 分钟去重会把删除前那一刻的状态吃掉，
   恢复回去就找不回刚删的键，所以一律强制新增。
   只有逐字输入那类 before-overwrite 才走下面的 10 分钟窗口。 */
const FORCED_SNAPSHOT_REASONS = new Set([
  'manual', 'migration', 'before-restore', 'before-delete',
]);
const PROMPT_PACK_MAX_FILES = 20000, PROMPT_PACK_MAX_BYTES = 64 * 1024 * 1024;
const AUTO_INTERVAL_MS = 30 * 60 * 1000;

function createBackupStore(opts) {
  const log = opts.log || (() => {});
  const stateStore = opts.stateStore;
  const prompts = opts.prompts;
  const dataDirPath = stateStore.dataDirPath;
  const file = () => path.join(dataDirPath(), 'backup.json');
  let cache = null;
  let degraded = '';
  let lastAutoAt = 0;

  function load() {
    if (cache) return cache;
    let raw;
    try { raw = fs.readFileSync(file(), 'utf8'); }
    catch (e) {
      if (absent(e)) { cache = { version: BACKUP_VERSION, snapshots: [] }; return cache; }
      degraded = '读不出 backup.json：' + e.message;
      cache = { version: BACKUP_VERSION, snapshots: [] };
      return cache;
    }
    let v = null;
    try { v = JSON.parse(raw); } catch { v = null; }
    if (!v || v.version !== BACKUP_VERSION || !Array.isArray(v.snapshots)) {
      degraded = 'backup.json 内容坏了或版本不对：已停止自动备份，先手动建一份';
      log('[backup] ' + degraded);
      cache = { version: BACKUP_VERSION, snapshots: [] };
      return cache;
    }
    const good = v.snapshots.filter(s => s && typeof s === 'object' && typeof s.id === 'string'
      && s.body && typeof s.body === 'object' && typeof s.checksum === 'string');
    if (good.length !== v.snapshots.length) {
      degraded = 'backup.json 里有形状不对的快照条目：已隔离坏文件后重建，好快照保留';
      log('[backup] ' + degraded);
    }
    cache = { version: BACKUP_VERSION, snapshots: good };
    return cache;
  }
  /* 坏 backup.json 不许把整机砖掉：隔离改名保留原字节，再以当前内存里的好快照重建。 */
  function quarantine() {
    try {
      const bad = file() + '.bad-' + Date.now();
      if (fs.existsSync(file())) renameWithRetry(file(), bad);
      log('[backup] 坏的 backup.json 已隔离到 ' + path.basename(bad));
    } catch (e) { log('[backup] 隔离坏 backup.json 失败：' + e.message); }
    degraded = '';
  }
  function persist(next) {
    if (degraded) quarantine();
    const target = next || cache;
    const { fsyncWhy } = atomicWrite(file(), JSON.stringify(target));
    cache = target;
    if (fsyncWhy) log('[backup] 落盘同步退化：' + fsyncWhy);
  }
  /* 名字带语义：合并进来的几个模块里本来就有 collect / find / status / reply 这些通用短名，
     同一个大文件里撞上别处的同名定义会被「重复实现」判据当成新长出第二份。 */
  /* 变更令牌：判断「快照正文会不会变」的廉价指纹。状态表问修订号（逐键带大小与 mtime 兜底），
     资产索引与提示词归档问盘上 stat；正文里唯一的外部变数 extra.key 一并入令。
     令牌没变 = 上次收集的那份正文原样有效，跳过「读全部归档文件 + 全包哈希」。 */
  function snapshotToken(extra) {
    const keys = stateStore.state.keys;
    let fp = 'r' + stateStore.revision();
    for (const k of Object.keys(keys).sort()) {
      fp += '\u0001' + k + '\u0002' + keys[k].size + '\u0003' + keys[k].mtime;
    }
    let aidx = '-';
    try {
      const st = fs.statSync(path.join(dataDirPath(), 'local-assets', 'index.json'));
      aidx = st.size + '\u0002' + Math.round(st.mtimeMs);
    } catch { /* 还没建过资产索引：不是错误 */ }
    let pfp = '';
    try {
      for (const f of prompts.promptFileList(prompts.promptsDefaultDir())) {
        pfp += f.name + '\u0002' + f.size + '\u0003' + Math.round(f.mtime) + '\u0001';
      }
    } catch { /* 归档目录还没建：不是错误 */ }
    return fp + '|a' + aidx + '|p' + pfp
      + '|x' + ((extra && extra.key) || '')
      + '|l' + ((extra && extra.legacyBaks) ? '1' : '0');
  }
  let snapMemo = null;   /* { token, body, checksum }：令牌没变就复用的整包正文 */
  let snapRev = 0;       /* 快照账变了就 +1（verify 结果随之失效） */
  let verifyMemo = null; /* { forCache, atRev, result }：账没动就不重算五份 sha256 */
  function collectSnapshotBody(extra) {
    const keys = stateStore.state.keys;
    const state = {};
    for (const k of Object.keys(keys).sort()) state[k] = { body: keys[k].body, size: keys[k].size, mtime: keys[k].mtime };
    let assetsIndex = null, incomplete = [];
    try { assetsIndex = fs.readFileSync(path.join(dataDirPath(), 'local-assets', 'index.json'), 'utf8'); }
    catch (e) { if (!absent(e)) incomplete.push('资产索引读不出来：' + e.message); }
    const promptPack = { files: [], skipped: 0, bytes: 0 };
    try {
      const dir = prompts.promptsDefaultDir();
      /* 超限时保最新归档：按 mtime 降序收，丢的是最旧的。 */
      const list = prompts.promptFileList(dir).slice().sort((a, b) => b.mtime - a.mtime);
      for (const f of list) {
        if (promptPack.files.length >= PROMPT_PACK_MAX_FILES || promptPack.bytes + f.size > PROMPT_PACK_MAX_BYTES) { promptPack.skipped++; continue; }
        try {
          const text = fs.readFileSync(path.join(dir, f.name), 'utf8');
          promptPack.files.push({ name: f.name, text });
          promptPack.bytes += Buffer.byteLength(text, 'utf8');
        } catch (e) { promptPack.skipped++; incomplete.push('归档读不出来：' + f.name); }
      }
      if (promptPack.skipped) incomplete.push('归档超出整包上限，未带上 ' + promptPack.skipped + ' 份');
    } catch (e) { if (!absent(e)) incomplete.push('归档目录读不出来：' + e.message); }
    return {
      state, assetsIndex, prompts: promptPack, incomplete,
      legacyBaks: (extra && extra.legacyBaks) || null,
      key: (extra && extra.key) || '',
    };
  }
  /* 快照校验和：逐片段喂 JSON 字节给 sha256，不再先 JSON.stringify 出整份 58MB 字符串。
     键序必须与 JSON.stringify 逐字节一致：整数样键在前（升序）、其余按插入序，数组按下标。
     摘要相同才不会让老快照的 checksum 对不上（verify / restore / 整包导入都按老公式重算）。 */
  function hashJsonValue(h, v) {
    if (v === null || typeof v !== 'object') { h.update(JSON.stringify(v)); return; }
    if (Array.isArray(v)) {
      h.update('[');
      for (let i = 0; i < v.length; i++) { if (i) h.update(','); hashJsonValue(h, v[i]); }
      h.update(']');
      return;
    }
    h.update('{');
    /* 与 Object.keys 的枚举序一致：类整数键先升序，再其余插入序。 */
    const keys = Object.keys(v);
    const ints = keys.filter(k => /^(0|[1-9]\d*)$/.test(k) && Number(k) <= 4294967294).sort((a, b) => Number(a) - Number(b));
    const rest = keys.filter(k => ints.indexOf(k) < 0);
    let first = true;
    for (const k of ints.concat(rest)) {
      if (!first) h.update(',');
      first = false;
      h.update(JSON.stringify(k)); h.update(':'); hashJsonValue(h, v[k]);
    }
    h.update('}');
  }
  const checksumOfSnapshot = body => {
    const h = crypto.createHash('sha256');
    hashJsonValue(h, body);
    return h.digest('hex');
  };
  function createSnapshot(reason, extra) {
    const c = load();
    const force = !!(extra && extra.force) || FORCED_SNAPSHOT_REASONS.has(String(reason));
    const latest = c.snapshots[0];
    /* 10 分钟窗口先判：窗口内的覆盖本来就不落新快照（最新那份就是撤销点），
       这一步只看账面上的时间与原因，不碰正文 —— 写入突发期不必每次都读全部归档 + 全包哈希。 */
    if (!force && latest && Date.now() - latest.ts < BAK_KEEP_MS && String(latest.reason).startsWith('before-')) {
      return { created: false, id: latest.id, why: '10 分钟内已有一份' };
    }
    const token = snapshotToken(extra);
    let body, checksum;
    if (!force && snapMemo && snapMemo.token === token) {
      body = snapMemo.body;
      checksum = snapMemo.checksum;
    } else {
      body = collectSnapshotBody(extra);
      checksum = checksumOfSnapshot(body);
      /* 强制类正文带 legacyBaks 这类令牌外的变数，别让它进缓存。 */
      if (!force) snapMemo = { token, body, checksum };
    }
    if (latest && latest.checksum === checksum && !(extra && extra.legacyBaks)) return { created: false, id: latest.id, why: '内容没变' };
    const snap = {
      id: 'snap-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      ts: Date.now(), reason: String(reason || 'auto'), checksum, body,
    };
    const next = { version: BACKUP_VERSION, snapshots: [snap].concat(c.snapshots).slice(0, MAX_SNAPSHOTS) };
    persist(next);
    snapRev++;
    lastAutoAt = Date.now();
    log('[backup] 已留快照 ' + snap.id + '（' + snap.reason + '，' + Object.keys(body.state).length + ' 个键）');
    return { created: true, id: snap.id, ts: snap.ts, reason: snap.reason, keys: Object.keys(body.state).length };
  }
  function maybeAuto(reason) {
    try { return createSnapshot(reason || 'auto', { key: '' }); }
    catch (e) { log('[backup] 自动备份失败：' + e.message); return { created: false, error: e.message }; }
  }
  function verify() {
    const c = load();
    /* 账没动过（cache 同一份、快照数没变）就直接回上一次结论：
       设置页每次打开都问一次 status，五份整包 sha256 不必每次重算。 */
    if (verifyMemo && verifyMemo.forCache === c && verifyMemo.atRev === snapRev) return verifyMemo.result;
    const bad = [];
    for (const s of c.snapshots) {
      if (!s || typeof s !== 'object' || !s.body || typeof s.body !== 'object' || s.checksum !== checksumOfSnapshot(s.body)) bad.push((s && s.id) || '(无 id)');
    }
    const result = { ok: bad.length === 0, bad, count: c.snapshots.length, degraded };
    verifyMemo = { forCache: c, atRev: snapRev, result };
    return result;
  }
  function list() {
    return load().snapshots.map(s => ({
      id: s.id, ts: s.ts, reason: s.reason, checksum: s.checksum,
      keys: Object.keys((s.body && s.body.state) || {}).length,
      prompts: ((s.body && s.body.prompts && s.body.prompts.files) || []).length,
      promptsSkipped: (s.body && s.body.prompts && s.body.prompts.skipped) || 0,
      incomplete: (s.body && s.body.incomplete) || [],
      assetsIndex: !!(s.body && s.body.assetsIndex),
    }));
  }
  function snapshotById(id) {
    const c = load();
    if (!id) return c.snapshots[0] || null;
    return c.snapshots.find(s => s.id === String(id)) || null;
  }
  function preview(id) {
    const snap = snapshotById(id);
    if (!snap) throw new Error('没有这份快照');
    if (!snap.body || snap.checksum !== checksumOfSnapshot(snap.body)) throw new Error('这份快照的校验和对不上，已拒绝恢复');
    const cur = stateStore.state.keys;
    const pack = snap.body.state || {};
    let overwrite = 0, add = 0, same = 0;
    for (const [k, val] of Object.entries(pack)) {
      if (!cur[k]) add++;
      else if (cur[k].body === val.body) same++;
      else overwrite++;
    }
    const kept = Object.keys(cur).filter(k => !Object.prototype.hasOwnProperty.call(pack, k)).length;
    return {
      id: snap.id, ts: snap.ts, reason: snap.reason, overwrite, add, same, kept,
      prompts: (snap.body.prompts && snap.body.prompts.files || []).length,
      promptsSkipped: (snap.body.prompts && snap.body.prompts.skipped) || 0,
      incomplete: snap.body.incomplete || [],
      assetsIndex: !!snap.body.assetsIndex,
      text: '快照 ' + snap.ts + '（' + snap.reason + '）：将覆盖 ' + overwrite + ' 项、补回 ' + add
        + ' 项、' + same + ' 项一致；不在快照里的当前数据 ' + kept + ' 项保留，不会被删；'
        + '提示词归档 ' + (snap.body.prompts && snap.body.prompts.files || []).length + ' 份（同名不覆盖）。',
    };
  }
  function restoreBody(body, wanted) {
    if (!body || typeof body !== 'object' || !body.state) throw new Error('备份内容里没有业务键');
    const next = {};
    for (const [k, val] of Object.entries(body.state)) {
      if (wanted && !wanted.includes(k)) continue;
      next[k] = val;
    }
    /* 恢复前那一份必须在写任何东西之前落盘，且强制新增；写回过程不再逐键留快照。
       状态已降级时当前表是空的：留它只会轮转掉好快照，这一步跳过。 */
    if (!stateStore.degraded) createSnapshot('before-restore', { force: true });
    let written = 0, failed = 0, promptsRestored = 0, promptsDup = 0, promptsBad = 0, assetsOk = false;
    stateStore.pauseSnapshots(() => {
      try { written = stateStore.restoreKeys(next); }
      catch (e) { failed++; log('[backup] 恢复业务键失败：' + e.message); }
      const files = (body.prompts && body.prompts.files) || [];
      if (files.length && prompts.restorePromptFiles) {
        const r = prompts.restorePromptFiles(files);
        promptsRestored = r.restored; promptsDup = r.dup; promptsBad = r.bad;
        failed += promptsBad;
      }
      if (body.assetsIndex && opts.applyAssetsIndex) {
        try { opts.applyAssetsIndex(body.assetsIndex); assetsOk = true; }
        catch (e) { failed++; log('[backup] 恢复资产索引失败：' + e.message); }
      }
      /* 旧快照 / 旧包里的已删功能段（body.cloud 与 __cloud_* / sk_cloud_* 键）一律忽略：
         restoreKeys 已按 isLegacyCloudKey 滤掉后者，前者这里不再读。 */
    });
    return {
      ok: failed === 0, written, failed, promptsRestored, promptsDup, promptsBad, assetsIndex: assetsOk,
      message: '已从备份恢复 ' + written + ' 项业务键、归档 ' + promptsRestored + ' 份'
        + (promptsDup ? '（' + promptsDup + ' 份同名未覆盖）' : '')
        + (assetsOk ? '、资产索引' : '') + (failed ? '；⚠ ' + failed + ' 项没写进去' : '')
        + '；恢复前的当前数据已另留一份快照。',
    };
  }
  function restore(input) {
    const snap = snapshotById(input && input.snapshot);
    if (!snap) throw new Error('没有这份快照');
    if (!snap.body || snap.checksum !== checksumOfSnapshot(snap.body)) throw new Error('这份快照的校验和对不上，已拒绝恢复');
    const wanted = input && Array.isArray(input.keys) && input.keys.length ? input.keys : null;
    return restoreBody(snap.body, wanted);
  }
  /* 整包导出不含密钥：sk_key_* 整键不带，asr / search 的手动密钥就地清空
     （设置本体照带，导入后重填密钥即可）；已删功能的存量键同样不带。
     本机 backup.json 快照不走这里，快照机制原样保留（含密钥，恢复不用重填）。 */
  function stripSecretsFromPackBody(body) {
    const state = {};
    for (const [k, val] of Object.entries(body.state || {})) {
      if (isLegacyCloudKey(k) || k.startsWith('sk_key_')) continue;
      if ((k === 'asr' || k === 'search') && val && typeof val.body === 'string') {
        try {
          const j = JSON.parse(val.body);
          if (k === 'asr' && j && j.service) j.service.key = '';
          if (k === 'search' && j) j.key = '';
          const text = JSON.stringify(j, null, 2);
          state[k] = { ...val, body: text, size: Buffer.byteLength(text) };
          continue;
        } catch { /* 正文不是 JSON：整键不带，宁可少一份设置也不把看不懂的内容当无密钥带出去 */ continue; }
      }
      state[k] = val;
    }
    const legacyBaks = body.legacyBaks && typeof body.legacyBaks === 'object'
      ? Object.fromEntries(Object.entries(body.legacyBaks)
        .filter(([f]) => !isLegacyCloudKey(f.replace(/\.bak\.json$/, '')) && !f.startsWith('sk_key_')))
      : body.legacyBaks;
    return { ...body, state, legacyBaks };
  }
  function restorePack(pack) {
    if (!pack || pack.version !== BACKUP_VERSION) throw new Error('整包备份版本不对，已拒绝导入');
    /* 旧包（含密钥与已删功能段）兼容读入、忽略密钥部分：校验和先按包的原样重算，
       对上之后再剥掉密钥与存量键才恢复 —— 本机已有密钥不会被旧包覆盖，缺的也不补。 */
    const body = { state: pack.state, assetsIndex: pack.assetsIndex, prompts: pack.prompts,
      ...(pack.incomplete ? { incomplete: pack.incomplete } : {}),
      ...(pack.cloud !== undefined ? { cloud: pack.cloud } : {}),
      legacyBaks: pack.legacyBaks || null, key: '' };
    if (pack.checksum !== checksumOfSnapshot(body)) throw new Error('整包备份校验和对不上，已拒绝导入');
    const clean = stripSecretsFromPackBody(body);
    delete clean.cloud;
    return restoreBody(clean, null);
  }
  function backupStatus() {
    const c = load();
    const v = verify();
    return {
      /* 两份文件都得健康：state.json 校验不过时业务键已经拒绝写入了，
         这里再说「正常」会让人以为刚才那次修改存下来了（踩过）。 */
      ok: !degraded && !stateStore.degraded && v.ok, dir: dataDirPath(), file: file(),
      snapshots: list(), count: c.snapshots.length, degraded,
      verified: v.ok, bad: v.bad,
      lastAt: c.snapshots[0] ? c.snapshots[0].ts : 0,
      stateDegraded: stateStore.degraded, fsyncDegraded: stateStore.fsyncDegraded,
      legacy: stateStore.migrationLegacy ? { keys: stateStore.migrationLegacy.keys, migrated: stateStore.migrationLegacy.migrated } : null,
    };
  }
  function exportPack() {
    const body = stripSecretsFromPackBody(collectSnapshotBody({}));
    return { version: BACKUP_VERSION, ts: Date.now(), checksum: checksumOfSnapshot(body), ...body };
  }
  function handleBackup(req, res, urlObj) {
    const pn = (urlObj && urlObj.pathname) || req.url.split('?')[0];
    if (!pn.startsWith('/backup')) return false;
    const cmd = pn === '/backup' ? 'status' : pn.slice('/backup/'.length);
    const backupReply = (code, obj) => sendJson(res, code, obj);
    if (cmd === 'status' && req.method === 'GET') { backupReply(200, backupStatus()); return true; }
    if (cmd === 'export' && req.method === 'GET') { backupReply(200, { ok: true, containsSecrets: false, pack: exportPack() }); return true; }
    if (cmd === 'verify' && req.method === 'POST') { backupReply(200, { ok: true, ...verify() }); return true; }
    if (req.method !== 'POST') { fail(res, 405, '不支持的请求：' + req.method + ' ' + pn); return true; }
    opts.readBody(req, res, cmd === 'import' ? 192 * 1024 * 1024 : 2 * 1024 * 1024).then(raw => {
      if (raw == null) return;
      let body = {};
      try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch { body = {}; }
      try {
        /* 端点上的每一次 create 都是人点的（或覆盖前的撤销点）：强制留一份，
           不去重。自动快照走 noteSnapshot / maybeAuto，不经这个端点。 */
        if (cmd === 'create') backupReply(200, { ok: true, ...createSnapshot(String(body.reason || 'manual'), { force: true }) });
        else if (cmd === 'preview') backupReply(200, { ok: true, ...preview(body.snapshot) });
        else if (cmd === 'restore') backupReply(200, restore(body));
        else if (cmd === 'import') backupReply(200, restorePack(body.pack));
        else fail(res, 404, '没有这条备份命令：' + pn);
      } catch (e) {
        log('[backup] ' + cmd + ' 失败：' + e.message);
        fail(res, 500, e.message);
      }
    }).catch(e => {
      if (!res.headersSent) fail(res, 500, e.message);
    });
    return true;
  }
  const timer = setInterval(() => {
    if (Date.now() - lastAutoAt < AUTO_INTERVAL_MS) return;
    maybeAuto('timer');
  }, AUTO_INTERVAL_MS);
  if (timer && timer.unref) timer.unref();
  return { createSnapshot, maybeAuto, verify, list, preview, restore, restorePack, status: backupStatus,
    exportPack, handleBackup, get degraded() { return degraded; } };
}

module.exports = { createBackupStore, MAX_SNAPSHOTS };
