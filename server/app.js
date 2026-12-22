// 本地代理：node proxy.js 后访问 http://localhost:5175
// 所有生成平台都走 REGISTRY 声明的 relay 前缀转发（见 server/registry-data.js 的 REGISTRY）：
// 页面只认 /registry 里的声明，不认具体厂商，所以接入新平台不用改页面。
/* 启动耗时埋点的起点：__bootT0 由 proxy.js 在 require 之前落下（直接 node server/app.js 时就地补一枚），
   这些数只为了回答「双击之后时间花在哪」，最后在启动收尾汇总成一行进 proxy.log。 */
const BOOT_T0 = typeof globalThis.__bootT0 === 'number' ? globalThis.__bootT0 : (globalThis.__bootT0 = performance.now());
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
/* 产品版本的唯一真相是 package.json：/sys-status 与 CHANGELOG 都从它派生，不另抄一份。
   `代理.版本` 是供应商注册表版本（REGISTRY.version），两码事，不要混用。 */
const APP_VERSION = require('../package.json').version;
/* 出站地址护栏（SSRF / DNS rebinding）已拆到 server/security.js；这里保持原有调用名。 */
const { safeOutboundUrl, baseKeyOf, guardOutboundUrl } = require('./security.js');
const { outboundProxy, upRequest, failUpstream, anyRequest, destroyAgents, startProxyWatcher } = require('./outbound.js');
const { createHealth } = require('./health.js');
const { acquire: acquireInstanceLock } = require('./lock.js');
/* 数据落盘、备份、云同步、提示词归档与两条通道的设置都在 server/data-hub.js（组合根）与 server/data-hub/ 各域：
   盘上只有 state.json 与 backup.json 两份，/data/<key> 是前者的逻辑视图。 */
const { createDataHub, atomicWrite } = require('./data-hub.js');
const { validateProviders, validateAssetStore, validateInterfaceShapes } = require('./providers/validate.js');
const { warmStatic } = require('./static.js');
/* 各域从组合根搬出去：注册表、本机存储层、转发闸、路由装配与分发（routes/dispatch.js），
   以及组合根自己的配置 / 日志 / HTTP 小件 / 会话 / 护栏 / 体检 / 服务器 / 启动收尾（app/）。
   这里只留组合根本该做的事：按顺序构造配置与依赖、接线。 */
const { REGISTRY, createRegistryConfig, resolveAssetStore } = require('./registry-config.js');
const { createLocalAssetsStore } = require('./local-assets-store.js');
const { createLocalRoot } = require('./local-root.js');
const { fileSafe } = require('./file-safe.js');
const { createMediaSrc } = require('./media-src.js');
const { createAppConfig } = require('./app/config.js');
const { createAppLog } = require('./app/log.js');
const { createHttpHelpers } = require('./app/http.js');
const { createAppSession } = require('./app/session.js');
const { createAppGuard } = require('./app/guard.js');
const { createSysStatus } = require('./app/sys-status.js');
const { createServerHost } = require('./app/server-host.js');
const { startAppBoot } = require('./app/boot.js');
const { createDispatch } = require('./routes/dispatch.js');
const BOOT_T_REQ = performance.now();   // require 链走完；「监听」一段从这行算到 server.listen 的回调

/* 配置先行：.env 首读排在日志件之前（那时 log 还不存在，首读那句提示照旧被吞掉，
   见 app/config.js）；日志件建好后把 log 递回去，热加载的提示照常打。 */
const logHolder = { log: null };
const config = createAppConfig({ root: ROOT, getLog: () => logHolder.log });
const {
  loadEnvFile, getEnvLoaded, PORT, PORT_FROM, PORT_CLASH, keyOf, MIME, DEFAULTS,
  envWarns, envInt, envFrom, FCPXML_MAX_ASSET_MB, FCPXML_MAX_BUNDLE_MB,
  BIND, BIND_LAN, isLoopbackAddr, bindAddrText,
} = config;
const { log } = createAppLog({ root: ROOT, atomicWrite });
logHolder.log = log;
const {
  cors, MAX_BODY, safeDecode, readBody, takeOutboundUrl, passthroughHeaders,
  pipeUpstream, s3putStream, cacheSweep, withLocalSaveLock, extOfMime, extInUrl,
} = createHttpHelpers({ log, guardOutboundUrl, failUpstream, upRequest, MIME });

/* ---------- API 注册路由 / 自定义接口 / 型号清单偏好 ----------
   这三族（REGISTRY 那份数据 + 两份本机覆盖）分别在 server/registry-data.js、
   registry-custom.js、registry-prefs.js，装配在 registry-config.js；
   字段含义与接入新平台那一段文档注释在 registry-data.js。REGISTRY 是纯数据，模块级直接 require；
   两份本机覆盖要读 .data 里的文件，所以依赖装配在下面的 dataHub 之后。 */


/* 故障账已拆到 server/health.js；timeText 在后面定义，这里用闭包延迟取。 */
const health = createHealth({ timeText: d => timeText(d) });
const { noteFault, noteWork, healthStatus } = health;

const { spawn, spawnSync } = require('child_process');
const { SESSION_COOKIE, SESSION_TOKEN, hasSession, ensureSession } =
  createAppSession({ root: ROOT, atomicWrite });

/* ---------- 本地生成资产库 ----------
   有些平台的产物是「同步返回」的二进制（例如语音合成直接给 base64 音频），上游没有资产 id。
   这里把这类产物落到本地目录，并对外提供与上游一致的形状：
     POST /local-assets      { name, mime, format, data(base64), meta:{prompt,model,voice,duration,provider,credits,priceText} }
                             → { id, url:'/asset/<id>', ... }
     GET  /local-assets      列表（资产库/任务列表直接用 registry 的 list 声明读它）
     GET  /asset/<id>        本地优先：命中本地文件就本地读取（支持 Range），否则回源上游
   这样「语音工作台」生成的音频能像其它资产一样出现在资产库、被资产选择器挑选与复用。 */
/* 落盘目录：默认就是用户翻得到的 下载\成像（产物本体按类型落 图片\ / 视频\ / 音频\，
   索引不在这里，在 .data\local-assets\ —— 那个点号开头的目录是应用自己的账，不是用户的作品）。
   根怎么算只有 server/local-root.js 一份（含 ASSETS_DIR 指到别处那一档：隔离验证实例必须指出去，
   否则 headless 探针生成的素材会直接写进用户那份，资产库里冒出一堆假条目）。 */
/* FCPXML 媒体包的落盘目录（routes/fcpxml.js 的 bundle / .trash-* 都写这里）。
   渲染任务域已删（浏览器内合成），但这个目录还要活 —— 名字沿用旧的 .renders。 */
const RENDER_DIR = path.resolve(ROOT, process.env.RENDER_DIR || '.renders');
/* 本体目录的动态读法在 server/local-root.js（ASSETS_DIR > state.json 里的 sk_local_dir > 下载\成像）：
   代理这边注入数据目录与状态仓的现读法。
   ⚠ 传的是两个闭包而不是值本身：这一格排在下面 dataHub 装配之前，
     直接把那个 const 递进去会在初始化前踩到它（TDZ 报错），包一层就只在被调用时才读。
   ⚠ 换根之后旧根里的文件不会自己跟过去：代理只扫**当前**根，旧根那些产物在库里读不到文件，
     回源外链与费用记录照样在 —— 要接着用得自己把旧根的文件搬进新根。 */
const localRoot = createLocalRoot({ ROOT, dataDirPath: () => dataDirPath(), readKey: k => dataHub.readKey(k) });
/* ---------- 本机落盘：磁盘余量口径与本机资产库 ----------
   搬到 server/local-assets-store.js：那一大段「写媒体之前先问一句这块盘还剩多少」
   的口径、/local-assets 的索引与读文件都在那里，实例化在下面的依赖装配处。 */



/* 列表接口短缓存（模块级：跨请求复用） */
const listCache = new Map();   // url → { ts, status, headers, body }
const detailCache = new Map(); // 单条任务详情（已完成的）短缓存：url → { ts, status, headers, body }
const DETAIL_TTL = 5 * 60 * 1000;
/* 两份缓存的「装多少」上限住在用它们的那一层（server/routes/relay.js）：
   拆路由时这里留了三行没人用的定义，而 relay 里那三处引用既没搬走也没注入 ctx，
   于是每次列表回源都在 `ur.on('end')` 里抛 ReferenceError（不在 Promise 链上，catch 接不住）。
   缓存表本体仍然在这里 —— 它是跨请求复用的模块级状态。 */
/* 在途请求合并表（single-flight）。四份缓存以前都只在「已完成时命中」，miss 就直接回源：
   多个页面同时打开、各自拉同一平台的列表端点时，N 个**完全相同**的请求全部 miss、全部打上游，
   而 SparkCine 的列表端点要 6~14 s。这里配一张「在途表」：同一 key 的第二个请求不再发出去，
   而是挂到第一个的回调上，一起拿同一份响应；settle 后**立即 delete** —— 它只活在这一次在途里，
   绝不做成第二份持久缓存（持久那份是 listCache / detailCache）。 */
const listInflight = new Map();     // cacheKey → [res, …]（正在回源的同一份列表）
const detailInflight = new Map();   // cacheKey → [res, …]（正在回源的同一份详情）

/* ============================================================================
   本地数据落盘（/data）
   浏览器存储（localStorage / IndexedDB）是「私有且随时可能被清掉」的：清一次浏览器数据、
   换个浏览器、开无痕，工作区和设置就没了。这里把业务数据同时写一份到项目目录的
   .data/ 下（普通 JSON 文件），于是它变成看得见、能备份、能被云盘同步的普通文件。
     GET    /data          清单 [{ key, size, mtime }]（客户端据此判断谁更新）
     GET    /data/<key>    该键的内容
     PUT    /data/<key>    原子写入（先写 .tmp 再 rename，写一半断电也不会留下半个文件）
     DELETE /data/<key>    删除
   键名只允许 [A-Za-z0-9_-]，杜绝路径穿越。内容原样保存（客户端写入的信封结构）。
   ========================================================================== */
/* 日期那半只拼一次：归档目录名与归档正文里的「时间：」共用这一份，
   改补零时不会让同一条记录在两个地方长成两个日期。
   （浏览器那一份在 ui.js 的 dayKey；代理是 Node 进程，够不着它，所以这一侧自己留一份。） */
const pad2 = n => String(n).padStart(2, '0');
const dayPart = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const dirStamp = d => dayPart(d) + '_' + pad2(d.getHours()) + '-' + pad2(d.getMinutes()) + '-' + pad2(d.getSeconds());
const timeText = d => dayPart(d) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
/* 数据、备份、云同步、归档与通道设置的唯一实现：盘上只有 state.json 与 backup.json。 */
const dataHub = createDataHub({
  root: ROOT, log, readBody, safeDecode, anyRequest, guardOutboundUrl,
  localRoot, fileSafe, dirStamp, timeText,
  localAssetEntry: id => localAssetEntry(id),
  applyAssetsIndex: text => {
    const parsed = JSON.parse(text);
    const rows = Array.isArray(parsed) ? parsed : (parsed.items || []);
    localIndexUpdate(list => { list.length = 0; for (const r of rows) list.push(r); });
  },
});
const {
  dataDirPath, dataFileOf, dataList, dataWriteRaw, readKey,
  handleData, handleCloud, handlePrompts, handleBackup,
  skillsStore, asrStore, searchStore, promptsStore, cloudStore, cloudState, cloudStateLoad,
} = dataHub;
/* 注册表的两份本机覆盖读状态仓里的键，所以在 dataHub 之后装配。 */
const registryConfig = createRegistryConfig({ readKey, safeOutboundUrl });
const {
  CUSTOM_RELAY, customNotice, MODEL_PREFS_KEY, modelPrefsNotice, allProviders,
} = registryConfig;
/* 本机存储层：目录与 log / MIME / dataDirPath / spawnSync / 库根读法都在这一行交给它。
   账本在 .data\local-assets\，本体在库根的类型子目录（下载\成像\图片\ 那一层）——
   换库根只动 `localRoot` 那一个读数，账不跟着作品走。 */
const localStore = createLocalAssetsStore({
  MIME, dataDirPath, log, spawnSync, localRoot, fileSafe,
});
const {
  bodyDirOf, bodyDirNameOf,
  newBodyPlace, mintAssetId, localAdopt, invalidateScan, localSigOf, fileFidOf,
  whyNoSpace, sweepStaleTmp, rebuildBodiesOnce,
  localIndexRead, localIndexUpsert, localIndexUpdate,
  localIndexPut, localAssetEntry, localAssetRepair, localAssetPaths, localMediaType,
  localAssetWhen, localUpKey, rowUpKeyOf, localFillMissing, localFileFromEntry, localAssetFile,
  localAssetSiblings, localIndexDrop, localEntryByUpstream, localEntryByPlatformId,
  localAliases, localLocateBatch, localUsageScan, serveLocalFile,
  adoptBodyByHint, rebindBodies,
} = localStore;
/* 资产下载地址从哪一家换：注册表顶层的 assetStore 声明（registry-data.js）。
   `/asset/<id>`、渲染素材解析、本机补存三处都只问这一份 —— 以前它们各自写死
   `https://hi.hi.run` + `SPARKCINE_API_KEY`，换一家平台就要在四个文件里各改一遍。
   没声明 / 点名的那家不存在 → null：调用方照实回「这家没有资产接口」，不猜一家兜底。 */
const assetStore = resolveAssetStore(REGISTRY);
/* 素材地址解析与下载的唯一实现（resolveSrc / downloadTo / assetInfoOf）——
   FCPXML 媒体包、/asset/<id>、ASR 与本机补存都走这一份。 */
const mediaSrc = createMediaSrc({
  assetStore, upRequest, cacheSweep: null, guardOutboundUrl, anyRequest, keyOf,
  localAssetFile: localStore.localAssetFile,
  localEntryByUpstream, localEntryByPlatformId,
  PORT, SESSION_COOKIE, SESSION_TOKEN, safeDecode, log,
});
const { resolveSrc, downloadTo, assetInfoOf, assetUrlCache } = mediaSrc;

/* 体检与护栏：转发闸在路由装配里建，体检调用时经 holder 现取 relayStatus。 */
const relayHolder = { relayStatus: null };
const { sysStatus, firstLine, cap120 } = createSysStatus({
  outboundProxy, healthStatus, getRelayStatus: () => relayHolder.relayStatus,
  REGISTRY, APP_VERSION, PORT, ROOT, dataDirPath, localRoot, RENDER_DIR,
});
const { hostOk, sameOriginOnly, isWorkbenchOnlyUrl, isPostOnlyUrl } = createAppGuard({
  envWarns, BIND, isLoopbackAddr, REGISTRY, CUSTOM_RELAY,
});

/* 路由装配与分发（server/routes/dispatch.js）：各路由模块按原顺序构造，
   分发表与安全闸顺序都在那一份里；这里只注入依赖、拿回句柄。 */
const dispatch = createDispatch({
  ROOT, MIME, REGISTRY, DEFAULTS, PORT, RENDER_DIR,
  FCPXML_MAX_ASSET_MB, FCPXML_MAX_BUNDLE_MB, DETAIL_TTL, MAX_BODY,
  log, readBody, safeDecode, cors, takeOutboundUrl, passthroughHeaders,
  pipeUpstream, s3putStream, cacheSweep, withLocalSaveLock, extOfMime, extInUrl,
  envInt, envFrom, timeText, spawn,
  guardOutboundUrl, safeOutboundUrl, baseKeyOf, upRequest, anyRequest, failUpstream,
  keyOf, dataDirPath, dataFileOf, readKey, fileSafe,
  asrStore, searchStore, skillsStore,
  handleData, handleCloud, handlePrompts, handleBackup,
  allProviders, customNotice, modelPrefsNotice, MODEL_PREFS_KEY,
  resolveSrc, downloadTo, assetInfoOf, assetStore, assetUrlCache,
  listCache, detailCache, listInflight, detailInflight,
  sysStatus, noteFault, noteWork, firstLine, cap120,
  loadEnvFile, hostOk, sameOriginOnly, isWorkbenchOnlyUrl, isPostOnlyUrl,
  hasSession, ensureSession, localRoot, localStore,
});
relayHolder.relayStatus = dispatch.relayStatus;
const { handleRequest, asrRoutes, cacheRoutes, relayStatus,
  RELAY_MAX_INFLIGHT, RELAY_QUEUE_MAX, RELAY_RETRY_MAX,
  RELAY_WAIT_MAX_MS, RELAY_QUEUE_TIMEOUT_MS } = dispatch;

const { SERVERS, makeServer, afterFirstResponse, runBootHeavy, server } =
  createServerHost({ log, noteFault, handleRequest, BOOT_T0 });

/* 启动收尾：云同步结果读回、声明校验、单实例锁、预热、监听、退出兜底。 */
startAppBoot({
  cloudStateLoad, cloudState, log, REGISTRY,
  validateProviders, validateAssetStore, validateInterfaceShapes,
  acquireInstanceLock, dataDirPath, PORT, cacheRoutes, startProxyWatcher,
  ROOT, server, BIND, BIND_LAN, bindAddrText, isLoopbackAddr, keyOf,
  PORT_FROM, PORT_CLASH, getEnvLoaded, envWarns, envFrom,
  RELAY_MAX_INFLIGHT, RELAY_QUEUE_MAX, RELAY_RETRY_MAX,
  RELAY_WAIT_MAX_MS, RELAY_QUEUE_TIMEOUT_MS,
  warmStatic, afterFirstResponse, dataHub, sweepStaleTmp, rebuildBodiesOnce,
  localAdopt, localRoot, BOOT_T0, BOOT_T_REQ, runBootHeavy, outboundProxy,
  SERVERS, destroyAgents, asrRoutes, noteFault, makeServer,
});
