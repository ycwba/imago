/* 启动收尾与退出：云同步结果读回、注册表声明校验、单实例锁、系统代理后台读、
   静态预热、监听与启动信息、退出与顶层兜底。装配在 server/app.js，
   这一份只在组合根装配全部完成后调用一次。 */
'use strict';
const fs = require('fs');
const path = require('path');

function startAppBoot(deps) {
  const { cloudStateLoad, cloudState, log, REGISTRY,
    validateProviders, validateAssetStore, validateInterfaceShapes,
    acquireInstanceLock, dataDirPath, PORT, cacheRoutes, startProxyWatcher,
    ROOT, server, BIND, BIND_LAN, bindAddrText, isLoopbackAddr, keyOf,
    PORT_FROM, PORT_CLASH, getEnvLoaded, envWarns, envFrom,
    RELAY_MAX_INFLIGHT, RELAY_QUEUE_MAX, RELAY_RETRY_MAX,
    RELAY_WAIT_MAX_MS, RELAY_QUEUE_TIMEOUT_MS,
    warmStatic, afterFirstResponse, dataHub, sweepStaleTmp, rebuildBodiesOnce,
    localAdopt, localRoot, BOOT_T0, BOOT_T_REQ, runBootHeavy, outboundProxy,
    SERVERS, destroyAgents, asrRoutes, noteFault, makeServer } = deps;

  /* 把上一次的云同步结果读回来。
     以前这块只在进程内存里，重启代理就归零 —— 设置页从「3 份冲突待选择」变回「还没同步过」，
     用户以为冲突没了，按一下又跑出同样的冲突，整个过程在界面上无法解释。
     结果状态单独一份文件（.data/.cloud-state.json），同步基线另存一份（.cloud-baseline.json），
     谁写谁的，不用再 read-modify-write 把对方那一半读回来。 */
  cloudStateLoad();
  if (cloudState.lastAt) {
    log('[cloud] 上次同步结果（从盘上读回）：' + (cloudState.lastResult || '（无记录）')
      + (cloudState.conflicts.length ? '，其中 ' + cloudState.conflicts.length + ' 份冲突待选择' : ''));
  }

  /* 同一个 DATA_DIR 只允许一个代理写 journal / index / .data；第二个实例直接拒绝启动。 */
  const registryCheck = validateProviders(REGISTRY.providers);
  if (!registryCheck.ok) log('[registry] 声明校验未通过：' + registryCheck.errors.join('；'));
  else if (registryCheck.sharedRelays.length) log('[registry] 声明校验通过（等价共用 relay：' + registryCheck.sharedRelays.join(' / ') + '）');
  /* assetStore 声明坏掉不会让任何一条路由抛错，只会表现成「资产永远取不回」 —— 启动时点名报出来。 */
  const assetStoreCheck = validateAssetStore(REGISTRY);
  if (!assetStoreCheck.ok) log('[registry] assetStore 声明未通过：' + assetStoreCheck.errors.join('；'));
  /* 接口形状（自定义供应商的族清单）同样只报不打断：template 指空 / 承诺的 retrieve 环节模板没有，
     表现是「按那一族添加的供应商建不出来或换不到产物地址」。 */
  const shapesCheck = validateInterfaceShapes(REGISTRY);
  if (!shapesCheck.ok) shapesCheck.errors.forEach(e => log('[registry] ' + e));
  let instanceLock = null;
  try {
    instanceLock = acquireInstanceLock({ dir: dataDirPath(), port: PORT, log });
  } catch (e) {
    log('[致命] ' + ((e && e.message) || e));
    process.exit(1);
  }
  process.on('exit', () => {
    /* 缩略图 / 切片索引是写后合并的（见 routes/cache.js 的 markDirty）：退出前把 pending 的那几趟补上，
       否则刚批量生成的一屏缩略图只有字节、没有账，下次开机整屏重新生成一遍。 */
    try { cacheRoutes.flushPendingSync(); } catch (e) {}
    try { if (instanceLock) instanceLock.release(); } catch (e) {}
  });

  /* 系统代理在后台读（`reg query` 走异步 + 每 30 秒一次）：请求路径上 synchronous spawn 会把
     事件循环按住最长 3 秒，渲染进度、媒体流、健康检查一起停。 */
  startProxyWatcher();

  /* ---------- 静态文本的开机预热 ----------
     首屏要 40 多份文本资源，冷启动时每一份都在请求路径上现压 brotli（每份 25–100ms，
     12 份实测 740ms；第二次请求走缓存只要 151ms）。浏览器连上来之前先把它们算好塞进缓存，
     第一次请求就只剩读缓存 + 发字节。名单从 shell.html 现读（它引了哪几份就是首屏那几份），
     再补 web/ 子树里其余的 .js/.css/.html（切页才用到的页面组件、render 函数、样式）。
     web/vendor 不热：媒体解码器与 21MB 的 ORT wasm 是几 MB 的二进制，按需取。 */
  function frontendWarmList() {
    const list = [], seen = new Set();
    const add = rel => {
      const full = path.resolve(ROOT, String(rel || '').replace(/^\.?\//, ''));
      if (!full.startsWith(ROOT + path.sep) || seen.has(full)) return;
      seen.add(full); list.push(full);
    };
    add('shell.html');
    add('vue.runtime.esm-browser.prod.js');     // web/app.js 静态 import 的那一份，首屏最大的一笔
    try {
      const html = fs.readFileSync(path.join(ROOT, 'shell.html'), 'utf8');
      const re = /\b(?:src|href)\s*=\s*["']([^"']+)["']/g;
      let m;
      while ((m = re.exec(html))) {
        const ref = m[1];
        if (/^(?:[a-z]+:|\/\/|#)/i.test(ref)) continue;      // data: / http(s): / 页内锚点
        add(ref.split('#')[0].split('?')[0]);
      }
    } catch (e) { /* 读不到 shell.html：只剩下面 web/ 那一批，照常热 */ }
    const walk = dir => {
      let ents;
      try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
      for (const d of ents) {
        const full = path.join(dir, d.name);
        if (d.isDirectory()) { if (d.name !== 'vendor') walk(full); }
        else if (/\.(?:js|css|html)$/i.test(d.name)) add(path.relative(ROOT, full));
      }
    };
    walk(path.join(ROOT, 'web'));
    return list;
  }

  /* 第二个参数（地址）才是「只绑回环」这一档的实质落点：`listen(PORT)` 不写 host 时
     Node 绑的是 `::`，等于所有网卡都在听，上面那份默认就整条失效。 */
  server.listen(PORT, BIND.hosts[0], () => {
    const BOOT_T_LISTEN = performance.now();
    const kids = REGISTRY.providers.map(p => p.keyEnv).filter((v, i, a) => v && a.indexOf(v) === i);
    const missing = kids.filter(k => !keyOf(k));
    log(`proxy 已启动: http://localhost:${PORT}（端口来自 ${PORT_FROM}${getEnvLoaded() ? '；已加载 .env，改完自动热加载' : '；未找到 .env，可用环境变量'}）`);
    /* 转发闸那五个数与上面两族同一档（启动时定一次、改了要重启），所以同样要把「生效值 + 从哪来」打出来：
       .env 里写了 4 而排队还是按 8 走，只有这一行说得出是哪一项没生效（填法不对的由下面 envWarns 点名）。 */
    log(`转发闸：同一家同时在途 ${RELAY_MAX_INFLIGHT} 条（${envFrom('RELAY_MAX_INFLIGHT')}）· 排队上限 ${RELAY_QUEUE_MAX} 条`
      + `（${envFrom('RELAY_QUEUE_MAX')}）· 被限流后读请求最多重问 ${RELAY_RETRY_MAX} 次（${envFrom('RELAY_RETRY_MAX')}）`
      + `· 一次最多等 ${Math.round(RELAY_WAIT_MAX_MS / 1000)} 秒（${envFrom('RELAY_WAIT_MAX_MS')}）`
      + `· 排队最多等 ${Math.round(RELAY_QUEUE_TIMEOUT_MS / 1000)} 秒（${envFrom('RELAY_QUEUE_TIMEOUT_MS')}）· 都写在 .env 里，改完要重启`);
    /* 监听地址与上面几族同一档（启动定一次、改了要重启），所以也要把「绑在哪、从哪来、别人连不连得到」打出来。
       这一行不是装饰：默认只绑回环之后，「手机打不开工作台」与「局域网里谁能用这台机器的密钥」
       是同一件事的两面，只有这一行说得出此刻是哪一面。 */
    log(`监听：${BIND.hosts.map(bindAddrText).join(' + ')}（${BIND.why}）· `
      + (BIND_LAN
        ? '⚠ 局域网可达 —— 同一网络里的任何设备都能读这台机器的业务数据、并用服务端 .env 里的密钥建任务，只有确实要从别的设备用才这么配'
        : '只有本机连得上（别的设备要访问就在 .env 写 BIND_HOST=all，然后重启）'));
    /* 其余的绑定地址（默认那一档就是 `::1`）等第一只绑成之后再起：先绑成功的那一只已经证明
       这个端口能用，后面那些绑不上时（机器关了 IPv6、或那一张网卡被临时拿走）只警告、不退出 ——
       少了这一段，一台关了 IPv6 的机器会整个应用起不来，而它只是少一个回环别名。 */
    BIND.hosts.slice(1).forEach(h => {
      makeServer().listen(PORT, h).on('error', e => {
        log(`[警告] ${bindAddrText(h)} 没绑上（${e.code || e.message}）—— 上面那些地址照常在听，`
          + (isLoopbackAddr(h) ? '本机用这个别名（localhost 解析到它时）会连不上' : '这一张网卡上的设备连不上'));
      });
    });
    envWarns.forEach(w => log('[警告] ' + w));
    /* 预热在监听这一刻就开跑：走线程池压字节，不占事件循环 —— 用户打开页面时
       那批静态文本已经在算了。只热 br（浏览器实际都发它）、只热文本，预算 4 秒，
       超了剩下的按需压 —— 它是抢在用户前面做的，不是把 CPU 占住不放。 */
    warmStatic(frontendWarmList(), { budgetMs: 4000, concurrency: 5 })
      .then(r => { if (r && r.warmed) log(`[静态] 预热 ${r.warmed} 份文本资源（brotli ${r.ms} ms）`); })
      .catch(() => {});
    /* 清扫 / 重建 / 对账三段同步重活排在 afterFirstResponse：首个请求（通常是启动器的
       /whoami）收尾之后再跑，别把它们压在「服务已起」的判据后面 —— 见 makeServer 上方。
       三段**各占一个队列条目**：抽干是一个轮次跑一项、有请求在途就让路（见 BOOT_HEAVY_DEADLINE_MS），
       写成一条就是三段首尾相接的同步大段，让路那条判据只在它们之间才起作用。 */
    const tHeavy = performance.now();
    let msSweep = 0;
    let msRebuild = 0;
    let msAdopt = 0;
    let adoptAdded = 0;
    afterFirstResponse(() => {
      /* 开机或首次迁移的那一份快照：状态仓已经装配完，库根也能反查到，
         放在启动收尾才不会把收集归档正文的同步读盘压在首屏前面。 */
      try { dataHub.bootBackup(); } catch (e) { log('[备份] 开机快照跳过：' + (e.code || e.message)); }
    });
    afterFirstResponse(() => {
      const t = performance.now();
      /* 崩溃残留不必等到下一次 5 分钟定时器：上一次被硬杀 / 断电留下的临时写入文件，
         在开机这一刻就是纯垃圾（年龄闸只保护**别的实例正在写**的那一个）。 */
      try {
        const swept = sweepStaleTmp();
        if (swept) log(`[清理] 删掉 ${swept} 个崩溃残留的临时写入文件（.data / 资产库里那种 .tmp-<pid>-<串>）`);
      } catch (e) { log('[清理] 启动清扫跳过：' + (e.code || e.message)); }
      msSweep = performance.now() - t;
    });
    afterFirstResponse(() => {
      const t = performance.now();
      /* 一次性重建（只跑一次，标记落盘后永不重复）：旧的账是靠浏览器镜像逐条「学」出来的，
         镜像一丢那些行就只剩路径与字节 —— 按产物号 / 来源地址都查不到，云端签名一过期就显示「已丢失」。
         旧账与旧本体整批搬进 库根\.trash\rebuild-<时刻>\（搬，不删；提示词归档与用户文档不动），
         之后由平台列表重新生成一份每条都带产物号的新账。 */
      try {
        const rb = rebuildBodiesOnce();
        if (!rb.skipped) {
          log(`[资产库] 重建：旧账 ${rb.cleared} 条已清空，${rb.moved} 份本体搬到 ${rb.trash}`
            + (rb.failed ? `（${rb.failed} 份没搬动，原样留着）` : '') + '，接下来从平台列表重新取回');
        }
      } catch (e) { log('[资产库] 重建跳过（账与本体都原样留着）：' + (e.code || e.message)); }
      msRebuild = performance.now() - t;
    });
    afterFirstResponse(() => {
      const t = performance.now();
      /* 开机做一次磁盘对账（只 readdir + stat，不读内容；要分辨同字节数的那几个才现算采样签名）。
         为什么放在启动收尾而不是只放在列表前：用户在文件管理器里改了名、把整堆作品挪到另一块盘、
         或者代理崩在半路留下了一份没记账的成品 —— 账本只是文件的一份账，不是文件的出处。
         对账**只写账不碰字节**：不重命名、不移动、不删。
         对账挪进了 worker 线程（server/scan-worker.js），这一句不再挡住收尾的其余部分；
         启动日志等它回来再打，计的才是对账真正花掉的时间。 */
      localAdopt(true).then(ad => {
        adoptAdded = ad.added;
        if (ad.added || ad.skipped) log(`[资产库] 磁盘对账：补 ${ad.added} 条账，${ad.skipped} 份并到已有条目或跳过（库根 ${localRoot()}）`);
      }).catch(e => { log('[资产库] 启动对账跳过：' + (e.code || e.message)); }).then(() => {
        msAdopt = performance.now() - t;
        log('[启动] 模块加载 ' + Math.round(BOOT_T_REQ - BOOT_T0) + ' ms · 监听 +' + Math.round(BOOT_T_LISTEN - BOOT_T_REQ)
          + ' ms · 收尾（清扫 ' + Math.round(msSweep) + ' · 重建 ' + Math.round(msRebuild) + ' · 对账 ' + Math.round(msAdopt)
          + '，补 ' + adoptAdded + ' 条）共 ' + Math.round(performance.now() - tHeavy) + ' ms');
      });
    });
    /* 一直没人发请求（headless 工具只打一两个接口就断、防火墙拦了）重活也要能跑：5 秒兜底 */
    setTimeout(runBootHeavy, 5000).unref();
    /* 出站代理那一句放在启动信息里：在必须走代理才能出网的环境里，
       「有没有走代理」是第一个要确认的事，而页面上只看得到「转发失败（打到 xxx）」。 */
    const px0 = outboundProxy();
    if (px0.cfg) {
      log(`出站代理：${px0.src} —— 平台请求与媒体取回都从它出去（本机 / 内网地址与 NO_PROXY 里的仍直连）。`);
      log('       想关掉：在 .env 里写一行 PROXY_OFF=1，或把代理软件的系统代理关掉（30 秒内自动跟上）。');
    } else if (px0.src) {
      log(`出站代理：${px0.src}`);
    } else {
      log('出站代理：没检测到（直连）。本机开着代理软件却连不上平台时，在 .env 里写 HTTPS_PROXY=http://127.0.0.1:端口。');
    }
    if (missing.length) {
      log(`[提示] 以下平台还没配密钥，对应工作台会报「未配置密钥」：${missing.join('、')}。`);
      log('       填法：项目目录的 .env（KEY=VALUE 一行一个，改完自动生效），或页面「设置」里填写。');
    }
  }).on('error', e => {
    if (e.code === 'EADDRINUSE') console.error(`[错误] ${BIND.hosts[0]}:${PORT} 已被占用：项目可能已在运行（直接访问 http://localhost:${PORT}），或先用「启动.bat」里的停止功能关闭旧进程`);
    else if (e.code === 'EACCES') {
      /* EACCES 在 Windows 上几乎总是「这个端口被系统保留段占了」，不是权限不够：
         Hyper-V / WSL2 的 winnat 开机时按 100 端口一段地划走，报出来既不是 EADDRINUSE
         也看不出原因，只有一行 permission denied。把查法与三条出路一次说清。
         还要先说清这个号是谁给的（环境变量 / .env / 默认）—— 不然窗口里残留一个
         set PORT=5175 时，人只会对着「.env 明明写了 6200 为什么还报 5175」干瞪眼。 */
      console.error([
        `[错误] ${BIND.hosts[0]} 上的 ${PORT} 号端口绑不上（EACCES）。Windows 上这通常不是权限问题，而是这个端口落在系统保留段里`,
        `       （Hyper-V / WSL2 的 winnat 开机时按段划走，一整个连续段几百个号，netstat 上看不见它们）。`,
        `  这一次用的端口来自：${PORT_FROM}；绑的地址是：${BIND.hosts.map(bindAddrText).join(' + ')}（${BIND.why}）`,
        ...PORT_CLASH,
        `  查一下是不是这一类：netsh interface ipv4 show excludedportrange protocol=tcp   （看 ${PORT} 落在哪个区间里）`,
        `  出路 1（不动系统、不用管理员，最快）：换一个真能 bind 的号 —— 直接跑「启动.bat」选 1，它会现测一个并说清换成了哪个；`,
        `       或者在项目目录的 .env 里写一行 PORT=那个号 固定下来（改这里要重启代理才生效）。`,
        `       页面全部走同源相对路径，换端口不影响任何功能。`,
        `  出路 2：重启电脑。保留段每次开机重新划分，多半就挪走了。`,
        `  出路 3（管理员，想把 ${PORT} 永久留给自己）：`,
        `       net stop winnat`,
        `       netsh int ipv4 add excludedportrange protocol=tcp startport=${PORT} numberofports=1 store=persistent`,
        `       net start winnat`,
        `       代价：中间这几秒 WSL / Hyper-V 的共享网络会断。`,
      ].join('\n'));
    }
    else console.error('[错误] 启动失败：' + (e && e.message ? e.message : e));
    process.exit(1);
  });

  /* ---------- 退出与兜底：Ctrl+C / 崩溃时收掉在跑的子进程（whisper-cli / pick-dir），不留孤儿 ---------- */
  let shuttingDown = false;
  function shutdown(code) {
    if (shuttingDown) return;
    shuttingDown = true;
    /* 回环那两只（可能还有网卡那一只）一起关；第二只没绑上时它还挂在 SERVERS 里，
       对一只从没 listening 的 server 调 close() 会回 ERR_SERVER_NOT_RUNNING，所以先问 listening。 */
    SERVERS.forEach(s => { try { if (s.listening) s.close(); } catch {} });
    destroyAgents();                     // keep-alive 池 + 代理隧道
    try { asrRoutes.stopAll(); } catch (e) { /* 退出路上收子进程，失败也继续 */ }   // 在跑的 whisper-cli
    try { if (instanceLock) instanceLock.release(); } catch {}
    setTimeout(() => process.exit(code), 120);
  }
  process.on('SIGINT', () => { log('[退出] 收到 Ctrl+C'); shutdown(0); });
  process.on('SIGTERM', () => shutdown(0));
  process.on('SIGHUP', () => shutdown(0));
  /* 顶层这四个出口全都「记一笔 + 继续活」：本地工具里，一次异常打断使用比带病跑更糟。
     但「继续活」不等于「什么都不说」—— 每一笔都进 `noteFault` 那份有界的账，
     随 /sys-status 的「健康」递到设置页与助手那里（见上面的故障账一节）。 */
  process.on('uncaughtException', e => { try { noteFault('未捕获异常', e); log('[致命] 未捕获异常：' + (e && e.stack || e) + '（已记进「设置 → 本机环境 → 代理健康」；进程按设计继续跑，要清掉这份账请在启动器点「重启」）'); } catch {} });
  process.on('unhandledRejection', e => { try { noteFault('Promise失败', e); log('[警告] 未处理的 Promise 失败：' + (e && e.message || e)); } catch {} });
  /* 「客户端连接错误记一笔」那个钩子挂在 `makeServer` 里（见上面）：一只 server 只绑一个地址，
     挂在这儿的旧写法只盖得住第一只，第二只回环 socket 就漏了 —— 别再加回来。 */
}

module.exports = { startAppBoot };
