/* 原子写原语：tmp → fsync → rename（占用时退避重试）→ 再 fsync 目标。
   状态仓、快照仓、索引与资产库共用这一份。 */
'use strict';
const fs = require('fs');
const path = require('path');

/* ============================================================================
   原子写原语
   ---------------------------------------------------------------------------
   tmp → fsync → rename（占用时退避重试）→ 再 fsync 目标。index-store 与资产库、
   FCPXML 媒体包、状态仓、快照仓共用这一份，别再各写一遍 .tmp + rename。
   ========================================================================== */
const RETRYABLE = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RENAME_RETRY_MAX = 3;
const RENAME_WAIT_MS = 20;
const FSYNC_UNSUPPORTED = new Set(['ENOSYS', 'EINVAL', 'EBADF', 'EPERM', 'ENOTSUP', 'EOPNOTSUPP']);

function sleepSync(ms) {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* 拿不到就立刻返回 */ }
}
function fsyncPath(file) {
  let fd = null;
  try {
    fd = fs.openSync(file, 'r+');
    fs.fsyncSync(fd);
    return { ok: true, why: '' };
  } catch (e) {
    const code = (e && e.code) || '';
    if (code && !FSYNC_UNSUPPORTED.has(code)) return { ok: false, why: code };
    return { ok: false, why: code || ((e && e.message) || String(e)) };
  } finally {
    if (fd != null) { try { fs.closeSync(fd); } catch { /* 关不上不影响已经落盘的内容 */ } }
  }
}
const tmpSuffix = () => '.tmp-' + process.pid + '-' + Math.random().toString(36).slice(2, 8);
function renameWithRetry(from, to) {
  let wait = RENAME_WAIT_MS;
  for (let i = 0; ; i++) {
    try { return fs.renameSync(from, to); }
    catch (e) {
      if (!e || !RETRYABLE.has(e.code) || i >= RENAME_RETRY_MAX) throw e;
      sleepSync(wait);
      wait *= 3;
    }
  }
}
function atomicWrite(file, data, opts) {
  const o = opts || {};
  const dir = o.dir || path.dirname(file);
  if (o.mkdir !== false) fs.mkdirSync(dir, { recursive: true });
  const tmp = file + tmpSuffix();
  let fsyncWhy = '';
  try {
    fs.writeFileSync(tmp, data, { mode: 0o600 });
    try { fs.chmodSync(tmp, 0o600); } catch {}
    const f1 = fsyncPath(tmp);
    if (!f1.ok) fsyncWhy = 'tmp: ' + f1.why;
    renameWithRetry(tmp, file);
    try { const dfd = fs.openSync(dir, 'r'); try { fs.fsyncSync(dfd); } finally { fs.closeSync(dfd); } } catch {}
    const f2 = fsyncPath(file);
    if (!f2.ok) fsyncWhy = (fsyncWhy ? fsyncWhy + ' / ' : '') + '目标: ' + f2.why;
    return { fsyncWhy };
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* 临时文件本来就没了 */ }
    throw e;
  }
}
/* 一份备份至少留 10 分钟：连着几次误写不会把唯一那份好数据顶掉。 */
const BAK_KEEP_MS = 10 * 60 * 1000;
const bakFileOf = file => String(file).replace(/\.json$/, '.bak.json');
const absentErr = e => !!e && (e.code === 'ENOENT' || e.code === 'ENOTDIR');
function backupBeforeOverwrite(file, bakFile, nextBuf) {
  if (bakFile === file || /\.bak\.json$/i.test(file)) return true;
  let old;
  try { old = fs.readFileSync(file); }
  catch (e) {
    if (absentErr(e)) return true;
    throw new Error('覆盖前读不出旧内容 ' + file + '：' + ((e && e.code) || (e && e.message) || e));
  }
  const next = nextBuf == null ? null : (Buffer.isBuffer(nextBuf) ? nextBuf : Buffer.from(String(nextBuf)));
  if (next && next.equals(old)) return true;
  try {
    if (fs.existsSync(bakFile)) {
      if (Date.now() - fs.statSync(bakFile).mtimeMs < BAK_KEEP_MS) return true;
      if (fs.readFileSync(bakFile).equals(old)) return true;
    }
    atomicWrite(bakFile, old);
    return true;
  } catch (e) {
    throw new Error('备份没成，已中止覆盖（磁盘满 / 文件被占用）：' + file
      + '（' + ((e && e.code) || (e && e.message) || e) + '）');
  }
}
function writeJsonWithBak(file, obj, opts) {
  const body = JSON.stringify(obj, null, 2);
  backupBeforeOverwrite(file, bakFileOf(file), body);
  return atomicWrite(file, body, opts);
}

module.exports = { sleepSync, fsyncPath, renameWithRetry, atomicWrite,
  BAK_KEEP_MS, bakFileOf, backupBeforeOverwrite, writeJsonWithBak };
