/* 本机数据、备份与云同步的唯一落点。
   盘上只有两份文件：state.json（全部业务键）与 backup.json（轮转快照 + 覆盖范围）。
   /data/<key> 是 state 的逻辑视图：路径与语义不变，页面不必知道键住在同一份文件里。
   覆盖、删除、云端拉取、恢复之前统一向 backup.json 留一份快照，盘上不再有 <key>.bak.json。 */
'use strict';
const { sleepSync, fsyncPath, renameWithRetry, atomicWrite,
  BAK_KEEP_MS, bakFileOf, backupBeforeOverwrite, writeJsonWithBak } = require('./data-hub/fs-atomic.js');
const { createStateStore, DATA_KEY_RE, CLOUD_STATE_KEY, CLOUD_BASE_KEY } = require('./data-hub/state.js');
const { createBackupStore, MAX_SNAPSHOTS } = require('./data-hub/backup.js');
const { createAsrStore, localAsrState, toSrt, normSegments, srtTime } = require('./data-hub/asr.js');
const { createSearchStore } = require('./data-hub/search.js');
const { createSkillsStore, parseFrontmatter, CONTRACTS, ID_RE } = require('./data-hub/skills.js');
const { createPromptsStore } = require('./data-hub/prompts.js');
const { createCloudStore } = require('./data-hub/cloud.js');

/* ============================================================================
   组合根：一份 createDataHub 装出全部落点，app.js 只注入环境与跨层读法。
   ========================================================================== */
function createDataHub(opts) {
  const log = opts.log || (() => {});
  const stateStore = createStateStore(opts);
  const prompts = createPromptsStore(Object.assign({}, opts, {
    root: opts.root, localRoot: opts.localRoot, log, readBody: opts.readBody,
    localAssetEntry: opts.localAssetEntry, fileSafe: opts.fileSafe,
    dirStamp: opts.dirStamp, timeText: opts.timeText,
  }));
  let backup = null;
  const cloud = createCloudStore(Object.assign({}, opts, {
    log, anyRequest: opts.anyRequest, guardOutboundUrl: opts.guardOutboundUrl, readBody: opts.readBody,
    dataDirPath: stateStore.dataDirPath, dataFileOf: stateStore.dataFileOf,
    dataList: stateStore.dataList, dataWriteRaw: stateStore.dataWriteRaw,
    readKey: stateStore.readKey, writeKey: stateStore.writeKey,
    promptCloudDir: prompts.promptCloudDir, promptFileList: prompts.promptFileList,
    onPromptsPulled: dir => prompts.restorePromptFiles([]),
    getBackup: () => backup,
    cloudStateKey: stateStore.CLOUD_STATE_KEY, cloudBaseKey: stateStore.CLOUD_BASE_KEY,
  }));
  backup = createBackupStore(Object.assign({}, opts, {
    log, stateStore, prompts,
    applyAssetsIndex: opts.applyAssetsIndex,
  }));
  stateStore.setSnapshotHook((reason, extra) => backup.createSnapshot(reason, extra));
  const skillsStore = createSkillsStore({
    root: opts.root, dataDir: stateStore.dataDirPath(), userDir: process.env.SKILLS_DIR || '', log,
    readKey: stateStore.readKey, writeKey: stateStore.writeKey, subscribe: stateStore.subscribe,
  });
  const asrStore = createAsrStore({
    dataDir: stateStore.dataDirPath(), log,
    readKey: stateStore.readKey, writeKey: stateStore.writeKey, subscribe: stateStore.subscribe,
  });
  const searchStore = createSearchStore({
    dataDir: stateStore.dataDirPath(), log,
    readKey: stateStore.readKey, writeKey: stateStore.writeKey, subscribe: stateStore.subscribe,
  });
  /* 开机快照由组合根在第一个请求收尾后调用：构造期间 localRoot 还没法反查状态仓，
     而且收集归档正文是同步读盘，不能压在首屏前面。 */
  const migration = stateStore.migrationLegacy;
  function bootBackup() {
    if (migration) {
      try { backup.createSnapshot('migration', { force: true, legacyBaks: migration.baks }); }
      catch (e) { log('[backup] 迁移快照没留成：' + e.message); }
    } else backup.maybeAuto('boot');
  }
  cloudStateLoadSafe(cloud);
  return {
    dataDirPath: stateStore.dataDirPath, dataFileOf: stateStore.dataFileOf,
    dataList: stateStore.dataList, dataWriteRaw: stateStore.dataWriteRaw,
    readKey: stateStore.readKey, writeKey: stateStore.writeKey, writeKeys: stateStore.writeKeys,
    deleteKey: stateStore.deleteKey, restoreKeys: stateStore.restoreKeys,
    handleData: stateStore.handleData, handleCloud: cloud.handleCloud,
    handlePrompts: prompts.handlePrompts, handleBackup: backup.handleBackup,
    promptsStore: prompts, cloudStore: cloud, backupStore: backup,
    stateStore, skillsStore, asrStore, searchStore, bootBackup,
    cloudState: cloud.cloudState, cloudStateLoad: cloud.cloudStateLoad,
    promptCloudDir: prompts.promptCloudDir, promptFileList: prompts.promptFileList,
    promptsDefaultDir: prompts.promptsDefaultDir, promptsDir: prompts.promptsDir,
    promptRows: prompts.promptRows, parseFrontMatter: prompts.parseFrontMatter,
  };
}
function cloudStateLoadSafe(cloud) {
  try { if (cloud && cloud.cloudStateLoad) cloud.cloudStateLoad(); } catch (e) { /* 启动诊断读不出来不拦开机 */ }
}

module.exports = {
  createDataHub, createStateStore, createBackupStore,
  createCloudStore, createPromptsStore, createAsrStore, createSearchStore, createSkillsStore,
  atomicWrite, writeJsonWithBak, backupBeforeOverwrite, bakFileOf, BAK_KEEP_MS,
  fsyncPath, sleepSync, renameWithRetry, DATA_KEY_RE,
  parseFrontmatter, CONTRACTS, ID_RE, localAsrState, toSrt, normSegments, srtTime,
  CLOUD_STATE_KEY, CLOUD_BASE_KEY, MAX_SNAPSHOTS,
};
