/* 组合根的日志一族：proxy.log 轮转、重复收拢、stdout 断路封口、缓冲落盘。
   装配在 server/app.js。 */
'use strict';
const fs = require('fs');
const path = require('path');

function createAppLog(deps) {
  const { root: ROOT, atomicWrite } = deps;

  const LOG = path.join(ROOT, 'proxy.log');
  /* 日志轮转：超过 2 MiB 只保留尾部 256 KiB。启动时先转一次，运行中每写 200 行再检查一次
     （只查 statSync 的开销可以忽略），避免长时间运行把磁盘写满。 */
  const LOG_MAX = 2 * 1024 * 1024;
  function rotateLog() {
    try {
      const st = fs.statSync(LOG);
      if (st.size <= LOG_MAX) return;
      const tail = Buffer.alloc(256 * 1024);
      const fd = fs.openSync(LOG, 'r');
      try { fs.readSync(fd, tail, 0, tail.length, st.size - tail.length); }
      finally { fs.closeSync(fd); }
      atomicWrite(LOG, tail);
    } catch {}
  }
  try { rotateLog(); } catch {}

  let logLines = 0;
  /* 连续同一句话只记「重复了几次」。实测 proxy.log 17,239 行里，
     openrouter.ai 7322 + hi.hi.run 1262 + api.vgenv.com 1225 = 9,809 / **57%** 是三类同形
     DNS 失败的重复（根因在客户端重试 ui.js 的 Net.fetch，代理侧只放大了一半）。
     这里只是**收拢**，不是把日志静音：**计数必须留着**，它是用户排障的主要依据。
     判据：与上一条逐字相同的连续重复，只在第 2 / 10 / 100 / 1000 / 10000 次各写一行带计数的；
     换一句话、或超过 30 秒没有新的重复，就立刻照常写。单次发生的话一句都不会被吞。 */
  const logDedup = { msg: '', n: 0, at: 0 };
  /* stdout 断了就**别再往它写** —— 启动器窗口一关，管道就断；`console.log` 写进断掉的管道
     会抛异步 EPIPE，那条 EPIPE 又被「未捕获异常」那个出口接住 → 它调 log() → 再写一次 →
     再抛一次：**无限自旋**（实测一个实例在 1.6 小时里烧掉 800 多秒 CPU，端口在听但不回话，
     proxy.log 刷到 1.8 MB 全是同一句）。
     所以：stdout 只在还活着的时候写，断了就把这条路封掉；**日志文件照旧落盘**（那是排障的正经依据）。
     stderr 同理 —— 没人接它的错误事件也会走同一条自旋。 */
  let stdoutAlive = true;
  const outWrite = s => {
    if (!stdoutAlive) return;
    try { process.stdout.write(s + '\n'); } catch (e) { stdoutAlive = false; }
  };
  for (const st of [process.stdout, process.stderr]) {
    try { st.on('error', () => { if (st === process.stdout) stdoutAlive = false; }); } catch (e) { /* 这条流没有 on 也不影响写文件 */ }
  }
  /* 日志落盘走缓冲：每条 appendFileSync 都按住事件循环一次，relay 重试 / 上传失败密集时
     一秒能叠几十条。攒进缓冲，2 秒或满 64 行才刷一次；进程退出 / 收到终止信号前冲干净。 */
  let logBuf = [];
  let logTimer = null;
  function flushLog() {
    if (logTimer) { clearTimeout(logTimer); logTimer = null; }
    if (!logBuf.length) return;
    const lines = logBuf;
    logBuf = [];
    try {
      fs.appendFileSync(LOG, lines.join('\n') + '\n');
      logLines += lines.length;
      if (logLines % 200 < lines.length) rotateLog();   // 攒批后过线就查一次轮转
    } catch {}
  }
  function writeLog(s) {
    outWrite(s);
    logBuf.push(s);
    if (logBuf.length >= 64) { flushLog(); return; }
    if (!logTimer) {
      logTimer = setTimeout(flushLog, 2000);
      if (logTimer.unref) logTimer.unref();
    }
  }
  /* 退出前冲干净：shutdown 走 process.exit 会触发 exit，缓冲里的最后几行不丢。 */
  process.on('exit', flushLog);
  function log(line) {
    // 本机时间而不是 UTC：启动器窗口把「[启动器]」与 proxy.js 两路输出并排画在同一块里，
    // 两个时钟差 8 小时（实测 23:32 与 15:32 同屏），看着就像日志是昨天的。
    const t = new Date();
    const p2 = n => (n < 10 ? '0' : '') + n;
    const out = `[${p2(t.getHours())}:${p2(t.getMinutes())}:${p2(t.getSeconds())}] ` + String(line);
    const now = Date.now();
    const key = String(line);
    if (key === logDedup.msg && now - logDedup.at < 30000) {
      logDedup.n++; logDedup.at = now;
      const n = logDedup.n;
      if (!(n === 2 || n === 10 || n === 100 || n === 1000 || n === 10000)) return;
      writeLog(out + '  （与上一行相同，前面已重复 ' + (n - 1) + ' 次）');
      return;
    }
    logDedup.msg = key; logDedup.n = 1; logDedup.at = now;
    writeLog(out);
  }

  return { log, flushLog, rotateLog, writeLog };
}

module.exports = { createAppLog };
