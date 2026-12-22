/* 组合根的 HTTP 小件：CORS、读请求体、出站地址统一护栏入口、上游响应透传、
   /s3put 流式上传、缓存淘汰、自动镜像单飞锁、mime 与扩展名互查。
   装配在 server/app.js，路由分发在 server/routes/dispatch.js。 */
'use strict';

function createHttpHelpers(deps) {
  const { log, guardOutboundUrl, failUpstream, upRequest, MIME } = deps;

  // 浏览器可能以任意来源访问本地代理，统一放行 CORS（含预检）
  function cors(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', '*');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return true; }
    return false;
  }

  /* ---------- 输入与出站调用的统一护栏 ---------- */
  const MAX_BODY = 64 * 1024 * 1024;       // 单请求体上限（语音 base64 音频可能较大，留足余量）
  const safeDecode = s => { try { return decodeURIComponent(s); } catch { return String(s == null ? '' : s); } };

  /* 读请求体：超过上限直接 413，并停止接收（避免无上限 chunks.push 把内存打爆） */
  function readBody(req, res, limit) {
    const max = limit || MAX_BODY;
    return new Promise(resolve => {
      const chunks = [];
      let size = 0, done = false;
      req.on('data', c => {
        if (done) return;
        size += c.length;
        if (size > max) {
          done = true;
          res.writeHead(413, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: `请求体超过上限 ${Math.round(max / 1048576)} MiB` } }));
          req.destroy();
          resolve(null);
          return;
        }
        chunks.push(c);
      });
      /* 只有一个分片时**直接返回它**，不做整份复制：`Buffer.concat([c])` 会把整个请求体
         再拷一遍，而 288 MiB 上限下这一段就是几百 MB 的峰值内存。
         （真正的大头是 base64 链路本身的 5× 放大 —— raw / utf8 串 / spec.data / 解码结果，
         那要改成流式解析 JSON 才动得了，风险与改动面都大得多，本轮只做这一步。） */
      req.on('end', () => { if (!done) { done = true; resolve(chunks.length === 1 ? chunks[0] : Buffer.concat(chunks)); } });
      /* 请求体读一半就断（客户端取消、连接被掐）以前只 resolve(null)，而所有调用方都写
         `if (body == null) return;` —— 于是响应停在「头都没发、也永远不会发」，
         页面等到超时后报的是「超时」而不是「这次提交没送到」。这里补一个如实的 400。 */
      let idle = setTimeout(() => {
        if (done) return;
        done = true;
        try { if (!res.headersSent) { res.writeHead(408, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: { message: '读取请求体超时（60 秒无数据）' } })); } } catch (e) {}
        try { req.destroy(); } catch (e) {}
        resolve(null);
      }, 60000);
      idle.unref();
      req.on('data', () => { clearTimeout(idle); idle = setTimeout(() => req.emit('error', new Error('读取请求体超时')), 60000); idle.unref(); });
      const onGone = () => {
        if (done) return;
        done = true; clearTimeout(idle);
        resolve(null);
      };
      req.on('aborted', onGone);
      req.on('close', () => { if (!req.complete) onGone(); });
      req.on('error', () => {
        clearTimeout(idle);
        if (done) return;
        done = true;
        try {
          if (!res.headersSent) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: { message: '读取请求体失败（连接中断），这次请求没有被执行' } }));
          }
        } catch (e) {}
        resolve(null);
      });
    });
  }
  /* 统一的出站请求：自动带超时（超时即 destroy 并回调 error），避免上游挂起时无人收场 */
  /* ⚠ 连接复用（keep-alive）**只给这两条通道**：
       · relay —— 转发平台接口（列表 / 详情 / 余额 / 建任务），
       · /capabilities —— 拉平台的能力声明。
     它们的**目标主机来自注册表声明**（prov.base / endpoints.models），不是浏览器递来的 URL，
     而 /getv /fetch /getfile /s3put 这四条取回 / 上传通道靠 `upRequest` 里默认带上的
     `lookup: guardedLookup`（见 server/outbound.js）做 **DNS rebinding 防护**：开了 keep-alive 之后，第二条请求可能复用
     第一条已经建好的 socket 而**跳过 lookup**，那道 SSRF 闸就会在复用路径上被绕过。
     所以这四条**保持每次新建**，绝不要「顺手统一」。shutdown() 里补了 agent.destroy()。 */
  /* 「把 ?url= 解出来 → 过完整护栏 → 过不去就 400 并写明原因」只这一份。
     /getfile、/s3put、/fetch、/getv 四条通道以前各抄一遍（连 400 的响应头都写成了两样），
     而这类样板漂移的方向是坏的：少抄一道护栏就等于「任意本机网页可以借代理打内网」。
     返回 null 表示已经替调用方把 400 回掉了，调用方直接 return。
     onReject：护栏把地址挡下来之前先给调用方一次「本机有没有这份产物」的机会
     （/getv、/fetch 用；云端域名已经解析不了的时候正走这一支）。返回 true = 已经回过响应。 */
  async function takeOutboundUrl(req, res, prefix, tag, onReject) {
    try {
      /* 四条通道的 rest = 「编码过的目标地址」+ 本地附加参数（&dl=1 …）。目标地址本身编码过
         （encodeURIComponent 把 & 变成 %26），所以裸 & 一定是本地参数的分隔符 —— 只取第一段，
         别把 dl=1 这类本地标记发给上游：对「整个查询串参与签名」的 CDN，多一个参数就是 403，
         而那句报错来自上游、极难定位（之前产物下载不下来 / 缩略图坏掉就有这一族）。 */
      let raw = req.url.slice(prefix.length);
      const amp = raw.indexOf('&');
      if (amp >= 0) raw = raw.slice(0, amp);
      return await guardOutboundUrl(safeDecode(raw));
    } catch (e) {
      log(`[${tag}] 拒绝出站：` + e.message);
      if (onReject && onReject()) return null;
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('bad url: ' + e.message);
      return null;
    }
  }

  /* 「上游那份响应原样流给浏览器」的响应头只算一次（/asset 与 /getv 各写了一遍同一件事）：
     状态码原样透传、失败响应绝不缓存、Range 与跨域那几个头。
     最要紧的是中间那一条 —— 签名过期回 403 时如果给它盖上 max-age 一天，
     浏览器就把这条 403 存一整天，页面表现为「这条视频的缩略图永远坏掉、怎么刷新都不恢复」，
     而换一个签名地址本来就能好。两处各写一份就意味着其中一处迟早漏掉这条守卫。
     o：{ status（上游状态码，小于 200 视为 502）、okType（成功时的 content-type，调用方算好）、
         cacheOk（成功时的 Cache-Control）、cors（要带 Access-Control-Allow-Origin）、disposition } */
  function passthroughHeaders(upH, o) {
    const st = (o.status >= 200 ? o.status : 502);
    const bad = st >= 400;
    const h = {
      'content-type': bad ? (upH['content-type'] || 'text/plain; charset=utf-8') : (o.okType || 'application/octet-stream'),
      'cache-control': bad ? 'no-store' : o.cacheOk,
      'accept-ranges': upH['accept-ranges'] || 'bytes',
    };
    if (o.cors) h['Access-Control-Allow-Origin'] = '*';
    if (upH['content-range']) h['Content-Range'] = upH['content-range'];
    if (upH['content-length'] && !bad) h['Content-Length'] = upH['content-length'];
    if (o.disposition) h['content-disposition'] = o.disposition;
    return { st, h };
  }

  /* 出站响应流 → 客户端：上游中途断开（RST / 空闲超时）时不能只让 pipe 抛错 ——
     以前几处 pipe 没有 error 监听：上游一断，代理这边刷未捕获异常，客户端拿到一个永远不结束的响应。
     统一入口：响应还没发头 → 502 + 可读原因；已经发过头 → 直接断开连接。
     响应头里没有「下到哪儿了」这类进度信息：`pipe` 的第一次 flush 就把响应头发出去了，
     之后再 `setHeader` 在 Node 里是**静默空操作**，浏览器侧 fetch 也要等头部到达才拿得到
     `r.headers`，中途的值两边都读不到。下载进度由客户端自己算（`AssetTransfer.readBlobWithProgress`
     数 chunk）：代理 → 上游、上游 → 代理、代理 → 浏览器三段是同一条 TCP 链，背压会让客户端
     看到的速率≈上游速率，不需要额外把头塞进流里。 */
  function pipeUpstream(ur, res, tag) {
    ur.on('error', e => failUpstream(res, e.message, tag || '上游中断'));
    ur.pipe(res);
  }

  /* ---------- 素材上传（浏览器 → 本机代理 → 对象存储），带真实进度 ----------
     /s3put?url=<预签名地址> 的请求体就是素材本体。以前是「整块读进内存 → 一次性 PUT」：
     传 200 MB 视频就占 200 MB 堆内存，页面上还只有一句「正在上传…」。
     现在改成流式转发 + NDJSON 进度帧（每行一个 JSON），页面据此画真实进度：
       {"t":"start","total":N}                        开始（total 取自 Content-Length，可能为 0）
       {"t":"progress","sent":N,"total":N,"pct":P}    已发出多少（每 200ms 或每跨过 1% 发一帧）
       {"t":"done","status":S,"body":"…"}             上游最终状态与响应体（错误原因在这里，最多 2 KB）
       {"t":"error","message":"…"}                    转发失败
     为什么进度要由代理回：页面的 XHR/fetch 只能观测「浏览器 → 本机」这一段（回环，通常一两秒就完了），
     真正慢的是「本机 → 对象存储」那一段，只有代理看得见。 */
  const S3PUT_MAX = 300 * 1024 * 1024;     // 硬上限（客户端另有 200 MiB 的业务上限）
  function s3putStream(req, res, target) {
    const total = Number(req.headers['content-length'] || 0) || 0;
    const fwd = { ...req.headers };
    ['cookie', 'connection', 'origin', 'referer', 'host', 'accept-encoding'].forEach(h => delete fwd[h]);
    /* S3 预签名 PUT 一般要求 Content-Length（分块传输会被 411 拒），所以长度已知时显式带上；
       未知就交给 Node 用分块编码（部分对象存储也接受）。 */
    if (total) fwd['content-length'] = String(total);
    else delete fwd['content-length'];
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
    let closed = false;
    const frame = o => { if (!closed) { try { res.write(JSON.stringify(o) + '\n'); } catch {} } };
    const finish = () => { if (!closed) { closed = true; try { res.end(); } catch {} } };
    frame({ t: 'start', total });
    const up = upRequest(target, { method: 'PUT', headers: fwd }, ur => {
      const bufs = [];
      let len = 0;
      ur.on('data', c => { len += c.length; if (len <= 8192) bufs.push(c); });   // 错误信息通常很小，只留前 8 KB
      ur.on('end', () => {
        frame({ t: 'done', status: ur.statusCode, body: Buffer.concat(bufs).toString('utf8').replace(/\s+/g, ' ').slice(0, 2000) });
        finish();
        log(`[s3put] ${ur.statusCode}${total ? ' ' + (total / 1048576).toFixed(1) + ' MB' : ''}`);
      });
      ur.on('error', e => { frame({ t: 'error', message: '读取上游响应失败：' + e.message }); finish(); });
    });
    /* 客户端提前断开（关页面 / 取消上传）：上游也要掐掉，否则那份素材会在后台继续传完，白占带宽 */
    res.on('close', () => {
      if (closed) return;
      closed = true;
      try { up.destroy(); } catch {}
      log('[s3put] 客户端断开，已中止上传');
    });
    up.on('error', e => { log('[s3put] 失败：' + e.message); frame({ t: 'error', message: e.message }); finish(); });
    req.on('error', e => { try { up.destroy(); } catch {} frame({ t: 'error', message: '读取请求体失败：' + e.message }); finish(); });
    let sent = 0, lastAt = 0, lastPct = -1;
    req.on('data', c => {
      sent += c.length;
      if (sent > S3PUT_MAX) {
        try { req.destroy(); up.destroy(); } catch {}
        frame({ t: 'error', message: '素材超过 ' + Math.round(S3PUT_MAX / 1048576) + ' MiB，已中止' });
        finish();
        return;
      }
      const now = Date.now();
      const pct = total ? Math.floor(sent * 100 / total) : -1;
      if (now - lastAt >= 200 || (pct >= 0 && pct > lastPct)) { lastAt = now; lastPct = pct; frame({ t: 'progress', sent, total, pct }); }
    });
    req.pipe(up);   // 背压由 pipe 传递：读到多少 ≈ 上游收下多少（最多领先一个 socket 缓冲）
  }

  /* 自动镜像的两个并发保护：同一份来源的请求只跑一趟，其余等同一个 Promise。
     这个 Map 必须在**模块作用域**（放进 handleRequest 就变成每个请求一份，等于没有锁）。 */
  const localSaveLocks = new Map();
  function withLocalSaveLock(key, fn) {
    if (!key) return fn();
    const prev = localSaveLocks.get(key);
    if (prev) return prev;
    const p = (async () => {
      try { return await fn(); }
      finally { localSaveLocks.delete(key); }
    })();
    localSaveLocks.set(key, p);
    return p;
  }
  const extOfMime = m => {
    const want = String(m || '').split(';')[0].trim().toLowerCase();
    return Object.keys(MIME).find(ext => String(MIME[ext]).split(';')[0].trim().toLowerCase() === want)?.slice(1) || '';
  };
  const extInUrl = u => {
    try { const p = new URL(String(u), 'http://x').pathname; return (/\.([a-z0-9]{1,6})$/i.exec(p) || [])[1] || ''; }
    catch { return ''; }
  };

  /* 缓存淘汰（列表 / 详情 / 资产签名地址共用）：先按 TTL 过期，再按条数封顶；给了 maxBytes 时再按字节封顶。
     以前长在渲染域里（F 删渲染管线后它仍要活）—— 泛型小工具，落回组合根这一份。 */
  function cacheSweep(cache, max, maxBytes) {
    const now = Date.now();
    for (const [k, v] of cache) {
      if (!v || !v.ttl || now - v.ts > v.ttl) cache.delete(k);
    }
    while (cache.size > max) cache.delete(cache.keys().next().value);
    if (!maxBytes) return;
    let bytes = 0;
    for (const v of cache.values()) bytes += (v && v.body ? v.body.length : 0);
    while (bytes > maxBytes && cache.size > 1) {
      const k = cache.keys().next().value;
      const v = cache.get(k);
      bytes -= (v && v.body ? v.body.length : 0);
      cache.delete(k);
    }
  }

  return {
    cors, MAX_BODY, safeDecode, readBody,
    takeOutboundUrl, passthroughHeaders, pipeUpstream, s3putStream,
    withLocalSaveLock, extOfMime, extInUrl, cacheSweep,
  };
}

module.exports = { createHttpHelpers };
