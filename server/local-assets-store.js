/* 本机落盘的存储层：磁盘余量口径 + 本机资产库那一份「账」与读文件。
   这里只有装配与对外接口，各域成件在 server/local-assets/：
   identity 身份与落点 / scan 磁盘扫描 / ledger 账 / adopt 对账认回 / actions 动作。
   请求解析与响应在 server/routes/local-assets.js、server/routes/usage.js。
   库根（localRoot）、dataDirPath、log、MIME、spawnSync、fileSafe 由 app 组合根注入 ——
   路径口径全站只有那一处（path.resolve，绝对路径要能直接用），这里不重复算。
   ---------------------------------------------------------------------------
   一句话说清这一层的立场：**盘上的文件是本体，索引只是它的一份账**。
   所以账可以丢、可以换地方、可以改名搬家，而产物不能因此看不见 ——
   每条记录带两个可移植的身份（fid 与采样内容签名，见 identity.js 的 localSigOf），
   启动与列表前做一次磁盘对账，账落后的那一条按身份认回新路径，
   盘上有而账里没有的那一条补一条账。 */
'use strict';
const path = require('path');
const { createLocalIdentity, isMediaExt, isDocExt, identityOf,
  portableIdOfName, canonicalStemOfName, sampleSigOfBuffer, portableFallbackName } =
  require('./local-assets/identity.js');
const { createLocalScan } = require('./local-assets/scan.js');
const { createLocalLedger } = require('./local-assets/ledger.js');
const { createLocalAdopt } = require('./local-assets/adopt.js');
const { createLocalActions } = require('./local-assets/actions.js');

function createLocalAssetsStore(deps) {
  const { MIME, dataDirPath, log, spawnSync, localRoot, fileSafe } = deps;
  /* 库根：每次现读（设置页改了不必重启）。 */
  const DIR = () => localRoot();
  /* 账本不在库根里：根是用户翻得到的 下载\成像，里面只放产物本体。
     账放 .data\local-assets\，于是「换根」只是换个本体堆，账一直跟着应用走。 */
  const INDEX_DIR = () => path.resolve(dataDirPath(), 'local-assets');

  /* 装配顺序：身份 → 账（索引句柄先建好，扫描认回要写账）→ 扫描 → 对账 → 动作。
     账里有两族前向引用（扫描的 dirScan / localFileFromEntry、对账的 adoptBodyByHint），
     经 ctx 在调用时取 —— 与拆分前同一闭包里互相引用是同一件事。 */
  const ctx = {};
  const identity = createLocalIdentity({ DIR });
  Object.assign(ctx, identity);
  const ledger = createLocalLedger({
    INDEX_DIR, log, ctx,
    MEDIA_KIND_ZH: identity.MEDIA_KIND_ZH, saveKindOf: identity.saveKindOf,
    absKey: identity.absKey, absInRoot: identity.absInRoot, realInRoot: identity.realInRoot,
    entryAbsOf: identity.entryAbsOf, fileFidOf: identity.fileFidOf,
    localSigOf: identity.localSigOf,
  });
  Object.assign(ctx, ledger);
  const scan = createLocalScan({
    DIR, log, indexStore: ledger.indexStore,
    absKey: identity.absKey, absInRoot: identity.absInRoot,
    entryAbsOf: identity.entryAbsOf, localSigOf: identity.localSigOf,
  });
  Object.assign(ctx, scan);
  const adopt = createLocalAdopt({
    MIME, fileSafe, DIR, INDEX_DIR, log, rebindMax: deps.rebindMax,
    SKIP_DIR_NAMES: identity.SKIP_DIR_NAMES,
    absKey: identity.absKey, absInRoot: identity.absInRoot,
    entryAbsOf: identity.entryAbsOf, localSigOf: identity.localSigOf,
    bodyDirOf: identity.bodyDirOf, bodyDirNameOf: identity.bodyDirNameOf,
    saveUniqueName: identity.saveUniqueName,
    dirScan: scan.dirScan, invalidateScan: scan.invalidateScan,
    resolveInScan: scan.resolveInScan, localFileFromEntry: scan.localFileFromEntry,
    indexStore: ledger.indexStore,
    localIndexRead: ledger.localIndexRead, localIndexEntry: ledger.localIndexEntry,
    upstreamIndex: ledger.upstreamIndex, platformIndex: ledger.platformIndex,
    aliasIndex: ledger.aliasIndex, aliasRowOf: ledger.aliasRowOf,
    localMediaType: ledger.localMediaType, localUpKey: ledger.localUpKey,
    rowUpKeyOf: ledger.rowUpKeyOf, localFillMissing: ledger.localFillMissing,
    localAssetEntry: ledger.localAssetEntry,
  });
  Object.assign(ctx, adopt);
  const actions = createLocalActions({
    DIR, INDEX_DIR, dataDirPath, log, MIME,
    SKIP_DIR_NAMES: identity.SKIP_DIR_NAMES,
    absKey: identity.absKey, absInRoot: identity.absInRoot,
    realInRoot: identity.realInRoot, entryAbsOf: identity.entryAbsOf,
    localSigOf: identity.localSigOf,
    dirScan: scan.dirScan, resolveInScan: scan.resolveInScan,
    indexStore: ledger.indexStore, localIndexRead: ledger.localIndexRead,
    localUpKey: ledger.localUpKey, productKindOfName: ledger.productKindOfName,
    typeLabel: identity.typeLabel, localAssetWhen: ledger.localAssetWhen,
    LOCAL_INDEX_MAX: ledger.LOCAL_INDEX_MAX,
  });
  Object.assign(ctx, actions);

  /* 交出去的是「组合根要用的那些」，一份不多：落点、认回、账、用量与读文件。
     只在层内用的那一些（类型表 MEDIA_KIND_ZH、目录对账快照 dirScan、账本句柄 indexStore、
     单条读账 localIndexEntry、一条账对应的绝对路径 entryAbsOf、文件名去重 saveUniqueName、
     用量那一档的 productKindOfName）
     不挂在这里 —— 挂出去就有人在外面再拼一份落点、再扫一遍盘。 */
  return {
    bodyDirOf: identity.bodyDirOf, bodyDirNameOf: identity.bodyDirNameOf,
    newBodyPlace: adopt.newBodyPlace, mintAssetId: adopt.mintAssetId,
    localAdopt: adopt.localAdopt, invalidateScan: scan.invalidateScan,
    localSigOf: identity.localSigOf, fileFidOf: identity.fileFidOf,
    whyNoSpace: actions.whyNoSpace, sweepStaleTmp: actions.sweepStaleTmp,
    rebuildBodiesOnce: adopt.rebuildBodiesOnce,
    /* 盘对账走过的趟数（worker 与兜底两路都计）：判据拿它量「一批落空的本体只翻一趟」。 */
    scanWalkCount: scan.scanWalkCount,
    localIndexRead: ledger.localIndexRead, localIndexUpsert: ledger.localIndexUpsert,
    localIndexUpdate: ledger.localIndexUpdate, localIndexPut: ledger.localIndexPut,
    localIndexDrop: ledger.localIndexDrop,
    localAssetEntry: ledger.localAssetEntry, localAssetRepair: ledger.localAssetRepair,
    localAssetPaths: ledger.localAssetPaths, localMediaType: ledger.localMediaType,
    localAssetWhen: ledger.localAssetWhen,
    localEntryByUpstream: ledger.localEntryByUpstream,
    localEntryByPlatformId: ledger.localEntryByPlatformId,
    localAliases: ledger.localAliases, localLocateBatch: ledger.localLocateBatch,
    localUpKey: ledger.localUpKey, rowUpKeyOf: ledger.rowUpKeyOf,
    localFillMissing: ledger.localFillMissing,
    localFileFromEntry: scan.localFileFromEntry, localAssetFile: ledger.localAssetFile,
    localAssetSiblings: ledger.localAssetSiblings,
    localUsageScan: actions.localUsageScan, serveLocalFile: actions.serveLocalFile,
    /* 盘上已有字节 → 只补索引：两个写入口与项目文件导入的重绑端点共用这一枚。 */
    adoptBodyByHint: adopt.adoptBodyByHint, rebindBodies: adopt.rebindBodies,
  };
}

module.exports = { createLocalAssetsStore, isMediaExt, isDocExt, identityOf,
  portableIdOfName, canonicalStemOfName, sampleSigOfBuffer, portableFallbackName };
