/* 路由装配与分发：各路由模块在这里按原顺序构造，分发表与 handleRequest 也在这里。
   安全闸（Host / 同源 / 会话 / POST-only）在进表之前跑完，闸的顺序由代码位置保证。
   组合根 server/app.js 只注入依赖并拿回 handleRequest 与启动收尾要用的几枚句柄。 */
'use strict';
const { handleSkills } = require('./skills.js');
const { createAsrRoutes } = require('./asr.js');
const { createModelsRoutes } = require('./models.js');
const { createSearchRoutes } = require('./search.js');
const { handleFcpxml } = require('./fcpxml.js');
const { createCapabilities } = require('./capabilities.js');
const { createSystemRoutes } = require('./system.js');
const { createLocalAssets } = require('./local-assets.js');
const { createRelayRoutes } = require('./relay.js');
const { createOutboundRoutes } = require('./outbound.js');
const { createRegistryRoutes } = require('./registry.js');
const { createPickDirRoute } = require('./pick-dir.js');
const { createCacheRoutes } = require('./cache.js');
const { createUsageRoutes } = require('./usage.js');
const { handleStatic } = require('./static.js');
const { createRelayGate } = require('../relay-gate.js');

function createDispatch(deps) {
  const { ROOT, MIME, REGISTRY, DEFAULTS, PORT, RENDER_DIR,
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
    hasSession, ensureSession, localRoot, localStore } = deps;
  const {
    bodyDirOf, bodyDirNameOf, newBodyPlace, mintAssetId, localAdopt, invalidateScan,
    localSigOf, fileFidOf, whyNoSpace, localIndexRead, localIndexUpsert, localIndexUpdate,
    localIndexPut, localAssetEntry, localAssetRepair, localAssetPaths, localMediaType,
    localAssetWhen, localUpKey, rowUpKeyOf, localFillMissing, localFileFromEntry,
    localAssetFile, localAssetSiblings, localIndexDrop, localEntryByUpstream,
    localEntryByPlatformId, localAliases, localLocateBatch, localUsageScan,
    serveLocalFile, adoptBodyByHint, rebindBodies,
  } = localStore;

  /* ASR 与联网搜索的设置/任务账本都在状态仓里；密钥只留在盘上，读接口只回 hasKey。
     `/search/read` 是唯一主动出站取网页的读路由，仍然逐跳过 guardOutboundUrl。 */
  const asrRoutes = createAsrRoutes({
    store: asrStore, root: ROOT, log, readBody,
    providers: () => REGISTRY.providers, keyOf, readKey,
    resolveSrc, localAssetFile, downloadTo, guardOutboundUrl, anyRequest,
  });
  /* 浏览器内 ASR 的模型代下载：transformers.js 的取数全走 /models/*，本机没有就代理去镜像拉
     （ModelScope + HuggingFace 双镜像），落 .data/models/ 一份。进 LOCAL_ONLY，见 routes/models.js 文件头。 */
  const modelsRoutes = createModelsRoutes({ log, dataDirPath, guardOutboundUrl, anyRequest });
  const searchRoutes = createSearchRoutes({
    store: searchStore, log, readBody,
    providers: () => REGISTRY.providers, keyOf, dataFileOf,
    guardOutboundUrl, upRequest, anyRequest,
  });

  /* 时间格式化与文件名片段清洗在组合根定一次（前者给归档，后者给资产落点），
     上面的 createDataHub 已经拿走它们；这里不再复制第二份。 */
  const capabilities = createCapabilities({ dataDirPath, allProviders, keyOf, DEFAULTS, upRequest, log });
  const { capCache } = capabilities;
  const systemRoutes = createSystemRoutes({
    sysStatus, registryVersion: REGISTRY.version, port: PORT, providers: REGISTRY.providers, defaults: DEFAULTS,
    caches: { listCache, detailCache, assetUrlCache, capCache }, readBody, noteFault, repoRoot: ROOT,
  });

  /* 会话令牌（SESSION_COOKIE / SESSION_TOKEN 与那两道 Cookie 闸）整块上移到上面的配置区：
     渲染层取本机素材要带着它拼内部请求头，而装配在下面的依赖层里 —— 令牌本身还是「进程启动时生成一次」。 */

  /* 转发闸要 envInt（配置）与 timeText（时钟），所以在这两者都定好之后装配。 */
  const relayGate = createRelayGate({ envInt, envFrom, log, timeText });
  const {
    RELAY_MAX_INFLIGHT, RELAY_QUEUE_MAX, RELAY_RETRY_MAX, RELAY_WAIT_MAX_MS, RELAY_QUEUE_TIMEOUT_MS,
    relayGateOf, noteRelayEvent, relayTake, relayRetryWait, relayStatus, relayRefused,
  } = relayGate;
  const usageRoutes = createUsageRoutes({ localUsageScan });


  const pickDirRoutes = createPickDirRoute({ spawn, log, cap120, firstLine, readBody, root: ROOT });

  const registryRoutes = createRegistryRoutes({
    REGISTRY, allProviders, customNotice, modelPrefsNotice, MODEL_PREFS_KEY, readBody, guardOutboundUrl, upRequest,
  });

  const outboundRoutes = createOutboundRoutes({
    takeOutboundUrl, log, upRequest, failUpstream, pipeUpstream, passthroughHeaders,
    guardOutboundUrl, safeOutboundUrl, keyOf, assetInfoOf, assetStore,
    localAssetEntry, localAssetRepair, localFileFromEntry, serveLocalFile, s3putStream,
    localEntryByUpstream, localEntryByPlatformId,
  });

  const relayRoutes = createRelayRoutes({
    allProviders, safeOutboundUrl, baseKeyOf, keyOf, log, readBody,
    detailCache, detailInflight, listCache, listInflight, DETAIL_TTL,
    relayGateOf, relayTake, relayRefused, relayRetryWait, noteRelayEvent,
    cacheSweep, upRequest, failUpstream, pipeUpstream, DEFAULTS,
    maxBody: MAX_BODY,
  });

  const localAssets = createLocalAssets({
    readBody, log, resolveSrc, downloadTo, keyOf, assetStore, safeOutboundUrl, safeDecode,
    localUpKey, rowUpKeyOf, extInUrl, extOfMime, withLocalSaveLock,
    localIndexRead, localIndexUpsert, localIndexUpdate, localIndexPut, localFillMissing,
    localAssetSiblings, localIndexDrop,
    localAliases, localLocateBatch,
    whyNoSpace, localAssetFile, localAssetPaths, localMediaType, localAssetWhen, localFileFromEntry,
    /* 落点与身份的唯一口径都在存储层：路由只递名字，不自己拼路径、不自己算哈希。 */
    localSigOf, fileFidOf, newBodyPlace, bodyDirOf, bodyDirNameOf, mintAssetId,
    localAdopt, invalidateScan, localRootDir: localRoot, MIME,
    adoptBodyByHint, rebindBodies,
  });

  /* 缩略图 / 切片帧的代理端持久层（与浏览器 origin 无关；见 routes/cache.js 文件头）。
     进 LOCAL_ONLY（同源 + wb_session 双闸）—— 清掉就是清缓存，读写都只服务本工作台。 */
  const cacheRoutes = createCacheRoutes({ readBody, log, dataDirPath });

  /* ============================================================================
     云同步（/cloud）—— 把 .data/ 里的数据同步到你自己的云存储
     ---------------------------------------------------------------------------
     当前支持 WebDAV（坚果云 / Nextcloud / 群晖 都提供），它是个人云盘里最通用的一种；
     要接别的协议（S3 兼容等）只需再加一个 adapter，路由与冲突策略不用动。
     认证信息优先用请求头传（页面「设置 → 数据与同步」里填，存浏览器、只发给本地代理），
     其次读 .env 的 CLOUD_WEBDAV_URL / CLOUD_WEBDAV_USER / CLOUD_WEBDAV_PASS，
     地址这一格两处都没填时再由 data-hub 用内置默认 CLOUD_DEFAULT_URL（账号密码没有默认值）。
       POST /cloud/test    测连接（PROPFIND 根目录，顺带自动建目录）
       POST /cloud/push    本地 → 云端（只上传「比远端新」的文件）
       POST /cloud/pull    云端 → 本地（只下载「比本地新」的文件）
       GET  /cloud/status  配置来源与上次同步结果
     四条都吃请求体 { prompts:1, promptDir }：勾了「连提示词归档一起」才带上 prompt_dir 这个
     本机归档目录（代理自己不知道，目录仍要过 promptsDir 的校验），归档会跟着走云端的 prompts/ 子集合。
     冲突策略：个人单机多端场景，按修改时间取新的一份；两边都改过时以更新的为准，
     被覆盖的那份在本地留一份 .bak（在 /data 清单里能看到）。
     ========================================================================== */

  /* ============================================================================
     分发表（`handleRequest` 的 if 链 → `[match, handler]` 表）
     ----------------------------------------------------------------------------
     一行一条路由。`match(a)` 只判地址与方法，`run(a)` 只管交给那个路由模块，
     `stop` 说清「这一条回了没有」：
       always    —— 这条地址归它，跑完就结束（原来那些无条件 return 的分支）
       ifNotFalse —— 处理器返回 false 表示「我看过了但不归我」，要继续往下找（原来 `!== false` 那些）
       ifTrue    —— 处理器自己回真假（原来 `if (xxx.handle(...)) return;` 那一族）
     为什么值得换成表：if 链里「顺序」是隐性的 —— 谁插错一位，一条地址就会被更早的那一行先接走
     （`stop: 'always'` 的行不认也照样结束），或者某一条忘了 return 就往后多跑一段，两种都不会报错。
     表里顺序就是数组下标，新增一条只能显式插在某一格之间。
     安全闸（Host / 同源 / 会话 / POST-only）不在表里，它们在**进表之前**跑完 ——
     闸的顺序由代码位置保证，不靠表里的某一行，也不许有人往表头插一条路由把闸绕过去。 */
  /* 「这一条不判地址，交给处理器自己认」：处理器回 false 就是不归它，接着往下问。 */
  const ANY = () => true;
  const ROUTE_TABLE = [
    /* FCPXML：媒体包 / 持久工程目录 / 打开目录，三条都在 routes/fcpxml.js 里分派；
       只走本机路由：媒体包的内部临时目录在 RENDER_DIR，工程目录在本机资产库下的 FCPXML工程/
       （跟着设置页的库根现读），取不到的素材写 missing.txt。代理不启动任何剪辑软件。 */
    {
      name: 'fcpxml',
      match: a => a.method === 'POST' && (a.path === '/fcpxml' || a.path.startsWith('/fcpxml/')),
      stop: 'always', run: a => handleFcpxml(a.req, a.res, {
        renderDir: RENDER_DIR,
        localRoot,
        maxAssetBytes: FCPXML_MAX_ASSET_MB * 1024 * 1024,
        maxBundleBytes: FCPXML_MAX_BUNDLE_MB * 1024 * 1024,
        resolveSrc,
        downloadTo,
        localAssetFile,
        fileSafe,
        log,
        readJson: async (rq, limit) => {
          const b = await readBody(rq, a.res, limit);
          if (b == null) throw new Error('请求体读取失败');
          return JSON.parse(b.toString('utf8'));
        },
      }),
    },
    { name: 'capabilities', match: a => a.req.url.startsWith('/capabilities'), stop: 'always', run: a => capabilities.handleCapabilities(a.req, a.res, a.urlObj) },
    /* Skill：清单 / 全文 / references / 安装 / 启停 / 导出；解析与写盘只在 skills-store 一处 */
    {
      name: 'skills',
      match: a => a.path === '/skills' || a.path.startsWith('/skills/'),
      stop: 'always', run: a => handleSkills(a.req, a.res, {
        store: skillsStore,
        readJson: async (rq, limit) => {
          const b = await readBody(rq, a.res, limit);
          if (b == null) throw new Error('请求体读取失败');
          return JSON.parse(b.toString('utf8'));
        },
      }),
    },
    /* 提示词归档：写文件 / 查提示词 / 打开目录 */
    { name: 'prompts', match: a => a.path === '/prompts' || a.path.startsWith('/prompts/'), stop: 'always', run: a => handlePrompts(a.req, a.res, a.urlObj) },
    /* 备份中心：快照清单 / 创建 / 预览 / 恢复 / 校验 / 整包导出 */
    { name: 'backup', match: a => a.path === '/backup' || a.path.startsWith('/backup/'), stop: 'always', run: a => handleBackup(a.req, a.res, a.urlObj) },
    /* ASR：设置 / 提交 / 查任务 / 取消（本地 whisper 或在线 OpenAI 兼容） */
    { name: 'asr', match: a => a.path === '/asr' || a.path.startsWith('/asr/'), stop: 'always', run: a => asrRoutes.handleAsr(a.req, a.res) },
    { name: 'models', match: a => a.path === '/models' || a.path.startsWith('/models/'), stop: 'always', run: a => modelsRoutes.handleModels(a.req, a.res) },
    /* 联网搜索：设置 / 查询 / 读网页；结果只在内存缓存，失败不自动重试 */
    { name: 'search', match: a => a.path === '/search' || a.path.startsWith('/search/'), stop: 'always', run: a => searchRoutes.handleSearch(a.req, a.res) },
    /* —— 下面这几条**不在这里判地址**：判据在各自的路由模块里（回 false 就是「不归我」）。
       为什么不在表里重抄一份前缀：relay 那一条要问 `allProviders()`（设置页新加的自定义平台
       relay 是 `/custom/<id>`，是运行时才长出来的），`/asset/<id>` 归 outbound 而不是 local-assets
       —— 在这儿再写一份匹配就是第二套实现，两份漂开就变成
       「某条路由时好时坏」那种最难查的 bug。表在这里管的是**顺序**：谁先问、谁兜底。 */
    { name: 'data', match: ANY, stop: 'ifTrue', run: a => handleData(a.req, a.res, a.urlObj) },
    { name: 'cloud', match: ANY, stop: 'ifTrue', run: a => handleCloud(a.req, a.res, a.urlObj) },
    { name: 'system', match: ANY, stop: 'ifTrue', run: a => systemRoutes.handleSystem(a.req, a.res, a.urlObj) },
    { name: 'registry', match: ANY, stop: 'ifNotFalse', run: a => registryRoutes.handleRegistry(a.req, a.res, a.urlObj) },
    { name: 'pick-dir', match: ANY, stop: 'ifNotFalse', run: a => pickDirRoutes.handlePickDir(a.req, a.res, a.path) },
    { name: 'usage', match: ANY, stop: 'ifNotFalse', run: a => usageRoutes.handleUsage(a.req, a.res, a.path) },
    /* ---------- 让代理直接按 URL 把字节拉回本机（自动镜像的新通道）----------
       浏览器不再下载整段 Blob → base64 → POST：那条链在 200MB 视频上会有 5 倍内存放大，
       并且受 288MB 请求体上限约束。这里由代理流式落盘，浏览器只拿到资产号。 */
    { name: 'local-assets', match: ANY, stop: 'ifNotFalse', run: a => localAssets.handleLocalAssets(a.req, a.res, a.urlObj) },
    { name: 'cache', match: ANY, stop: 'ifNotFalse', run: a => cacheRoutes.handleCache(a.req, a.res, a.urlObj) },
    { name: 'relay', match: ANY, stop: 'ifNotFalse', run: a => relayRoutes.handleRelay(a.req, a.res) },
    { name: 'outbound', match: ANY, stop: 'ifNotFalse', run: a => outboundRoutes.handleOutbound(a.req, a.res) },
    /* 兜底：静态文件。三个工作台合并成 studio.html 之后，旧路径（/video.html、老书签、
       探针脚本）仍然能打开，统一落到 studio.html，类型由 studio_type / ?t= 决定。 */
    { name: 'static', match: () => true, stop: 'always', run: a => handleStatic(a.req, a.res, { root: ROOT, mime: MIME }) },
  ];

  async function handleRequest(req, res) {
    loadEnvFile(false);   // 热加载 .env：改完密钥不用重启
    /* 路由比较统一用去掉查询串的路径：用原始 req.url 的话 /registry?v=1、/env-status?t=1
       这类带查询串的写法会匹配不上、掉到静态服务回 404。 */
    const dataPath = req.url.split('?')[0];
    noteWork(dataPath);   // 「这个端口上的进程还在不被用」—— 健康那一格要说的是干活，不是体检
    /* Host 闸放在**最前面，连静态页面也算**：Host 不认时把 SPA 发过去，
       等于把整台机器交到那个域名手里（页面里每一条相对路由都是本机能力）。 */
    if (!hostOk(req)) {
      log('[拒绝] Host 不在白名单：' + (req.headers.host || '(缺失)') + ' —— ' + req.method + ' ' + dataPath);
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: '这个地址不是本工作台认的主机名（Host: '
        + (req.headers.host || '缺失') + '）。本机请用 http://localhost:' + PORT
        + ' 打开；确实要用别的名字，在 .env 里写 ALLOW_HOSTS 并重启（DNS 重绑定攻击就是这么挡的）' } }));
      return;
    }
    /* 同源判定必须在 cors() 之前：跨站请求连预检都拿不到放行，也读不到任何响应内容。
       （CORS 是全站放开的，先放行再拒绝的话，跨站页面虽然拿不到数据，但连 403 都能读到；
         而且 /fcpxml、/local-assets 这类会写出用户目录的路由也不该让外部页面碰到。） */
    if (isWorkbenchOnlyUrl(req.url) && !sameOriginOnly(req)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: '只允许本工作台页面访问（跨站请求已拒绝）' } }));
      return;
    }
    /* 同源之后还有一道会话：没有加载过本工作台页面的进程拿不到 Cookie。
       `/asset`、`/getv` 这些取字节的路由也在 isWorkbenchOnlyUrl 里 —— 浏览器的 <video>/<img>
       会带同源 Cookie，所以只挡住「根本没打开过页面」的调用方。 */
    if (isWorkbenchOnlyUrl(req.url) && !hasSession(req)) {
      /* 被拒的响应**不带 Set-Cookie**：以前种令牌排在检查之前，等于「先给你令牌再告诉你没权限」，
         而闸外的调用方只要重试一次就带着刚拿到的 Cookie 过 hasSession。
         令牌只在过了闸、确实要发东西时才种。 */
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: '缺少本机会话：先打开工作台页面再调用这条路由' } }));
      return;
    }
    if (isPostOnlyUrl(req.url) && req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'application/json', 'Allow': 'POST' });
      res.end(JSON.stringify({ error: { message: '这条命令会改本机/云端状态，必须用 POST 调用：' + req.url.split('?')[0] } }));
      return;
    }
    if (dataPath !== '/whoami') ensureSession(req, res);
    if (cors(req, res)) return;
    /* 每请求一份的分发上下文。`urlObj` 惰性建：绝大多数请求（静态、relay）根本不读它，
       而畸形地址（`/%zz` 那一类）在惰性建之前仍要走完整条链才报错，与改表之前的行为一致。 */
    const a = { req, res, path: dataPath, method: req.method, _u: null,
      get urlObj() { return this._u || (this._u = new URL(req.url, 'http://127.0.0.1')); } };
    for (const r of ROUTE_TABLE) {
      if (!r.match(a)) continue;
      const v = await r.run(a);
      if (r.stop === 'always') return;
      if (r.stop === 'ifNotFalse' ? v !== false : !!v) return;
      /* 处理器说「不归我」：接着往下找，最后由 static 那条兜底 —— 与原来那条链一致。 */
    }
  }

  return {
    handleRequest, asrRoutes, cacheRoutes, relayStatus,
    RELAY_MAX_INFLIGHT, RELAY_QUEUE_MAX, RELAY_RETRY_MAX,
    RELAY_WAIT_MAX_MS, RELAY_QUEUE_TIMEOUT_MS,
  };
}

module.exports = { createDispatch };
