#!/usr/bin/env node
/* 一键测试 —— 跑法：`node tests/all.cjs`（浏览器档：加 `--e2e` 全量 / `--e2e:fast` 冒烟档 / ALL_E2E=1 同 --e2e）
   顺序：常驻测试（并发池，含语法）→（按需）浏览器 e2e（全量分道 / 冒烟档 4 路并发）。
   作为重构与回归的固定入口。日常不必整包跑这一份：`npm run check`（<3 秒）与 `npm run test:fast`
   （按改动挑判据）才是提交前的常手，这一份是合并前的全量（三档流程的第三档）。
   语法判据不在这里重写：与 `npm run check` 共用 `tests/syntax.cjs` 那一份。它进池跑
   （子进程里 syntax.cjs 会自带给 --experimental-vm-modules 的快路）；旧写法在 all.cjs 进程内
   require 直跑，父进程没有模块 API，退成 248 次 `node --check`（约 10.4s，比整个池还慢）。

   2026-10-21 本轮落地：
     常驻判据并发执行：run() 从串行 spawnSync 改为「排队 + 并发池」，默认并发 min(8, CPU 核数)。
        每条判据的输出**整块缓冲、按完成顺序一次性打**（不交错、看得出谁红的）；池里任一条红，
        退出码就非 0；子进程挂住有 per-task 超时（ALL_TIMEOUT_MS / ALL_E2E_TIMEOUT_MS 可改）直接杀掉。
        **写入型判据只跑隔离实例**：凡写共享 .data/.assets/.renders/.skills 的
        在登记表里标 serial、不进并发池（data-snapshot 本就不在这里跑，属手工档；
        常驻判据实测全部只写 os.tmpdir 的 mkdtemp 探针目录）。
     判据子进程与当前进程用同一枚 node（execPath）：换一枚系统 node 只会让版本差异类
        问题被掩盖或误报，快的那点启动开销不值得。
     e2e 分档：--e2e:fast 只跑冒烟档 6 个（登记表 fast 标记），--e2e 全量；
        --director 只跑剪辑核档（登记表 director 标记，含一条浏览器装配冒烟）。
        两条档都靠**隔离实例**并发（每条自起隔离 proxy + 独立 Chrome：harness 用 freePort 与
        带 pid 的独立探针目录，并发互不踩 —— 写入隔离天然满足）。
        冒烟档限 4 路并发；全量档先跑读数型那 4 条（截图指纹 / 帧预算 / 实时播放对齐 / 冷启动，
        并发负载会让读数失真），其余（含 7 条不起 Chrome 的服务端链路）再走 4 路并发。共享 batch 入口这轮没动。
   判据进程内打包与 harness 共享 batch 入口这两件没做，待主线导演台 e2e 拆分收口后再接，
   这里不留半截实现。
   登记表只有 tests/registry.cjs 一份：本文件按它排队，map.cjs 直接读它，
   新增判据只改那一张表；漏登记由常驻判据 registry-check 当场报红。 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const { ENTRIES } = require('./registry.cjs');

const root = path.resolve(__dirname, '..');

/* 并发度：min(8, CPU 核数)；ALL_CONCURRENCY 可临时压小（调试 / 低配机）。 */
const CONCURRENCY = Math.max(1, Math.min(8, Number(process.env.ALL_CONCURRENCY) || os.cpus().length));
/* 超时：常驻 120s、e2e 600s（冒烟档里 smoke 单条约 35s）。挂住的子进程直接 SIGKILL，名额照还。 */
const TIMEOUT_MS = Number(process.env.ALL_TIMEOUT_MS || 120000);
const E2E_TIMEOUT_MS = Number(process.env.ALL_E2E_TIMEOUT_MS || 600000);
/* 写入型判据在登记表里标 serial（写共享目录的不进并发池）；目前常驻判据没有一条写共享目录。 */

const residentQueue = [];
const browserQueue = [];
let bad = 0;

/* 按登记表排队：常驻恒跑；浏览器档按 --e2e / --e2e:fast / --director 挑。 */
const FULL_E2E = process.argv.includes('--e2e') || process.env.ALL_E2E === '1';
const FAST_ONLY = process.argv.includes('--e2e:fast') && !FULL_E2E;
const DIRECTOR_ONLY = process.argv.includes('--director');
for (const e of ENTRIES) {
  if (DIRECTOR_ONLY && !e.director) continue;
  if (e.tier === 'browser' && !FULL_E2E && !DIRECTOR_ONLY && !(FAST_ONLY && e.fast)) continue;
  const task = { name: e.file, cmd: process.execPath, args: [e.file, ...(e.args || [])],
    opts: { tier: e.tier, serial: !!e.serial, solo: !!e.solo } };
  (e.tier === 'browser' ? browserQueue : residentQueue).push(task);
}

function spawnBuffered(task) {
  return new Promise(resolve => {
    const cmd = task.cmd;
    const t0 = Date.now();
    let out = '';
    let killed = '';
    const child = cp.spawn(cmd, task.args, {
      cwd: root,
      env: { ...process.env, ...(task.opts.env || {}) },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const chunks = [];
    const errs = [];
    child.stdout.on('data', b => chunks.push(b));
    child.stderr.on('data', b => errs.push(b));
    const limit = task.opts.timeout || (task.opts.tier === 'browser' || /e2e/.test(task.name) ? E2E_TIMEOUT_MS : TIMEOUT_MS);
    const timer = setTimeout(() => {
      killed = '超时 ' + limit + 'ms，已杀掉子进程（pid ' + child.pid + '）';
      /* Windows：SIGKILL 只杀直接子进程，e2e 自己拉起的 proxy/Chrome 孙进程会成孤儿（清理闸）。
         有 taskkill 就整树端掉；没有（*nix / 端不掉）回落 SIGKILL，名额照样归还。 */
      let treeKilled = false;
      if (process.platform === 'win32' && child.pid) {
        const r = cp.spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
        treeKilled = r.status === 0;
      }
      if (!treeKilled) { try { child.kill('SIGKILL'); } catch (e) {} }
    }, limit);
    let settled = false;
    const done = (status, spawnErr) => {
      if (settled) return;                 // 名额恰好归还一次：kill 之后 exit 与 error 可能都来
      settled = true;
      clearTimeout(timer);
      if (spawnErr) killed = '起不来：' + spawnErr.message;
      resolve({ task, ms: Date.now() - t0, status, out: Buffer.concat(chunks).toString('utf8'),
        err: Buffer.concat(errs).toString('utf8'), killed });
    };
    child.on('error', e => done(-1, e));
    child.on('close', code => done(code == null ? -1 : code, null));
  });
}

function report(r) {
  console.log('\n=== ' + r.task.name + '（' + r.ms + ' ms）' + (r.status === 0 && !r.killed ? ' ✓' : ' ✗') + ' ===');
  if (r.out) process.stdout.write(r.out.endsWith('\n') ? r.out : r.out + '\n');
  if (r.err) process.stderr.write(r.err);
  if (r.killed) { console.log('✗ ' + r.task.name + ' —— ' + r.killed); bad++; return; }
  if (r.status !== 0) { console.log('✗ ' + r.task.name + '（退出码 ' + r.status + '）'); bad++; }
}

/* 并发池：并发档先进池（min(8, cores)），串行白名单等池排空后一条条跑；
   输出按**完成顺序**整块打印（含各判据耗时），不会交错。 */
async function flushResident() {
  const par = residentQueue.filter(t => !t.opts.serial);
  const ser = residentQueue.filter(t => t.opts.serial);
  const t0 = Date.now();
  let next = 0;
  const workers = [];
  const worker = async () => {
    while (next < par.length) {
      const task = par[next++];
      report(await spawnBuffered(task));
    }
  };
  for (let i = 0; i < Math.min(CONCURRENCY, par.length); i++) workers.push(worker());
  await Promise.all(workers);
  for (const task of ser) report(await spawnBuffered(task));
  console.log('\n常驻池：' + residentQueue.length + ' 项（并发 ' + CONCURRENCY + '，串行白名单 ' + ser.length
    + ' 条），墙钟 ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
}

/* 全量 e2e 分两道跑：
   ① 读数型判据（画面指纹 / 帧预算 / 冷启动 / 实时播放的媒体对齐 / 启动让路的计时窗口）先单独串行 ——
      并发负载会让截图、耗时读数与媒体元素的归位速度失真（播放对齐读到的会是「正在归位途中」的瞬时值）；
   ② 其余（含 7 条不起 Chrome 的服务端链路）走 4 路并发。每条判据自起隔离 proxy + 独立探针目录，
      并发互不写脏；输出与常驻池一样按完成顺序整块打印、带每条耗时。 */
const e2eRowOf = r => r.task.name.replace(/^tests\/(e2e\/)?/, '') + ' ' + Math.round(r.ms / 1000) + 's'
  + (r.status === 0 && !r.killed ? '' : ' ✗');

async function flushBrowser() {
  const t0 = Date.now();
  const solo = browserQueue.filter(t => t.opts.solo);
  const pool = browserQueue.filter(t => !t.opts.solo);
  const rows = [];
  console.log('\n全量 e2e：独跑 ' + solo.length + ' 项 → 并发 ' + pool.length + ' 项（4 路）');
  for (const task of solo) {
    console.log('\n=== ' + task.name + '（独跑）===');
    const r = await spawnBuffered(task);
    report(r);
    rows.push(e2eRowOf(r));
  }
  const lanes = Math.min(4, CONCURRENCY, pool.length);
  let next = 0;
  const workers = [];
  const worker = async () => {
    while (next < pool.length) {
      const r = await spawnBuffered(pool[next++]);
      report(r);
      rows.push(e2eRowOf(r));
    }
  };
  for (let i = 0; i < lanes; i++) workers.push(worker());
  await Promise.all(workers);
  console.log('\ne2e（全量）：' + browserQueue.length + ' 项（独跑 ' + solo.length + '，并发 ' + lanes + ' 路），墙钟 '
    + ((Date.now() - t0) / 1000).toFixed(1) + 's');
  if (rows.length) console.log('  逐条耗时：' + rows.join(' ｜ '));
}

/* 冒烟档：限 4 路并发（6 条各起一套 Chrome，8 路同开内存吃不住；4 路是耗时与噪音的折中）。
   输出与常驻池一样按完成顺序整块打印、带每条耗时；每条自起隔离 proxy + 独立探针目录，互不写脏。 */
async function flushBrowserFast() {
  const lanes = Math.min(4, CONCURRENCY, browserQueue.length);
  const t0 = Date.now();
  let next = 0;
  const workers = [];
  const worker = async () => {
    while (next < browserQueue.length) report(await spawnBuffered(browserQueue[next++]));
  };
  for (let i = 0; i < lanes; i++) workers.push(worker());
  await Promise.all(workers);
  console.log('\ne2e（冒烟档，并发 ' + lanes + '）：' + browserQueue.length + ' 项，墙钟 '
    + ((Date.now() - t0) / 1000).toFixed(1) + 's');
}

(async () => {
  console.log('判据子进程 node：' + process.execPath + '（与当前进程同一枚）');
  console.log('常驻并发池：min(8, ' + os.cpus().length + ' 核) = ' + CONCURRENCY + ' ｜ 常驻 ' + residentQueue.length
    + ' 项（串行 ' + residentQueue.filter(t => t.opts.serial).length + ' 项不进池）'
    + (DIRECTOR_ONLY ? ' ｜ 剪辑核档 ' + browserQueue.length + ' 项浏览器判据'
      : FAST_ONLY ? ' ｜ e2e 冒烟档 ' + browserQueue.length + ' 项'
      : FULL_E2E ? ' ｜ e2e 全量 ' + browserQueue.length + ' 项' : ' ｜ e2e 跳过'));
  if (!FULL_E2E && FAST_ONLY) {
    console.log('  --e2e:fast 选中：' + browserQueue.map(t => t.name.replace(/^tests\/e2e\//, '')).join(', ')
      + '（登记表 fast 标记）');
  }
  if (!browserQueue.length && !DIRECTOR_ONLY) {
    console.log('\n=== 浏览器 e2e ===\n  - 跳过（加 --e2e 全量 / --e2e:fast 冒烟档 6 个 / ALL_E2E=1）');
  }
  await flushResident();
  if (browserQueue.length) {
    if (FAST_ONLY || DIRECTOR_ONLY) await flushBrowserFast();
    else await flushBrowser();
  }
  console.log('\n' + (bad ? '✗ ' + bad + ' 项失败' : '✓ 全部通过'));
  process.exitCode = bad ? 1 : 0;
})().catch(e => {
  console.error('✗ 跑测入口自己坏了：' + (e && e.stack || e));
  process.exitCode = 1;
});
