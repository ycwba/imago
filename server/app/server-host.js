/* 服务器对象与启动收尾队列：一只 server 只绑一个地址，两个钩子在造的那一刻挂；
   清扫 / 重建 / 对账三段重活等首个请求收尾再抽干。装配在 server/app.js。 */
'use strict';
const http = require('http');

function createServerHost(deps) {
  const { log, noteFault, handleRequest, BOOT_T0 } = deps;

  /* 一只服务器对象只绑一个地址（默认 `127.0.0.1` 与 `::1` 两只，见上面的 BIND），
     所以两个钩子必须挂在**造**的那一刻，不能像以前那样只往 `server` 上挂一次 ——
     那样第二只回环 socket 既没有 clientError 兜底（畸形 HTTP 帧会变成 uncaughtException），
     连接错误也不进「健康」那本账。 */
  const SERVERS = [];
  /* ---------- 启动收尾：清扫 / 重建 / 磁盘对账这三段同步重活不排在 listen 回调里 ----------
     启动器认「服务已起」的判据是 /whoami 真回话，浏览器又要等它点头才打开；
     同步对账要扫整个库根（大库上几百毫秒到几秒），排在监听回调里就是把它顶在
     /whoami 和 shell.html 的首字节后面。所以这三段排进队列，等**第一个请求收尾**之后
     再一口气跑完 —— setImmediate 不行：check 相位先于下一次 I/O 轮询，排进去等于
     还压着首个请求。一直没人来请求（headless 工具、防火墙拦了）就由监听回调里
     的 5 秒兜底放行。对账语义不变：仍然开机跑一次，只是挪了时点。
     抽干是**一个事件循环轮次只跑一项**，且只要还有请求在途就让出一轮：那三段各自是一段
     同步大段（对账是全库 readdir+stat），跑起来的那一圈里浏览器正在抓外壳与上百份静态文件、
     SPA 正发第一个 GET —— 一口气跑完就是「首屏正下载时被冻住几百毫秒到几秒」。
     让路有上限（BOOT_HEAVY_DEADLINE_MS）：页面持续在要东西时不能让重活永远排不上，到点就照跑。 */
  const bootHeavyQ = [];
  let bootHeavyFlushed = false;
  let bootHeavyRunning = false;
  let bootHeavyDeadlineAt = 0;
  let reqInflight = 0;                    // 正在处理的请求数：重活让路只看这一个数
  const BOOT_HEAVY_DEADLINE_MS = 3000;
  let firstReqAt = 0;
  function noteFirstRequest(url) {
    if (firstReqAt) return;
    firstReqAt = performance.now();
    log('[启动] 首个请求 ' + Math.round(firstReqAt - BOOT_T0) + ' ms：' + String(url || '').split('?')[0]);
  }
  function runBootHeavy() {
    if (bootHeavyFlushed || bootHeavyRunning) return;
    bootHeavyRunning = true;
    bootHeavyDeadlineAt = performance.now() + BOOT_HEAVY_DEADLINE_MS;
    const drainNext = () => {
      if (!bootHeavyQ.length) {
        /* 置位在抽干**之后**：队列还压着任务就说「已经抽过了」，那之后任何注册者都会
           被 afterFirstResponse 当场执行 —— 排到它本该让路的那些清扫/重建前面去。 */
        bootHeavyFlushed = true;
        bootHeavyRunning = false;
        return;
      }
      if (reqInflight > 0 && performance.now() < bootHeavyDeadlineAt) return setImmediate(drainNext);
      const fn = bootHeavyQ.shift();
      try { fn(); } catch (e) { try { log('[警告] 启动收尾任务失败：' + (e.code || e.message)); } catch {} }
      setImmediate(drainNext);
    };
    setImmediate(drainNext);
  }
  function afterFirstResponse(fn) { if (bootHeavyFlushed) fn(); else bootHeavyQ.push(fn); }
  function makeServer() {
    const s = http.createServer((req, res) => {
      noteFirstRequest(req.url);
      reqInflight++;
      /* close 在响应完成与连接中途断开两种情况下都会发 —— 重活让路只认「此刻还有没有人在等」 */
      res.on('close', () => { if (reqInflight > 0) reqInflight--; runBootHeavy(); });
      // handleRequest 是 async（出站地址护栏要解析域名），所以这里用 Promise 链兜异常：
      // 同步抛与异步拒绝都走同一个 500 分支，单个请求出错不拖垮整个代理进程。
      Promise.resolve().then(() => handleRequest(req, res)).catch(e => {
        noteFault('请求出错', e, req && req.url);
        try { log('[error] 请求处理异常 ' + String(req.url || '').split('?')[0] + '：' + (e && e.message)); } catch {}
        try { if (!res.headersSent) { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: { message: e.message } })); } } catch {}
      });
    });
    /* 畸形请求（错误的 HTTP 帧）： destroy 掉，不让它变成 uncaughtException */
    s.on('clientError', (err, socket) => { try { socket.destroy(); } catch {} });
    /* 兜底：顶层 try/catch 没接住的 http 层错误（如上游 socket 异常）不再刷屏，但要计数 ——
       浏览器提前断开是常态，所以它只进「连接错误」那一格，不把健康标红。 */
    s.on('connection', c => { c.on('error', e => { try { noteFault('连接错误', e); } catch {} }); });
    SERVERS.push(s);
    return s;
  }
  const server = makeServer();

  return { SERVERS, makeServer, afterFirstResponse, runBootHeavy, server };
}

module.exports = { createServerHost };
