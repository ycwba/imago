/* 设置 —— 从 settings.html 迁到 Vue 3 的页面组件（无构建步骤，Vue 由本地 vendored 的
   vue.runtime.esm-browser.prod.js 提供）。行为一律照旧：
   · 改完一项就自动存本机（400ms 合并），顶栏那一格是唯一的回执出口；没有「保存全部」按钮；
   · 供应商 / 密钥 / 自定义供应商 / 文字 AI 型号与识图 / 导出目录 / 本机资产库位置 /
     数据与云同步 / 本机体检 / 磁盘用量 / 清理缓存 / 提示词归档 / 整份设置的导出导入与恢复默认；
   · 下拉、弹窗、提示、数据同步、注册表、素材库设置全部仍走公共层那一份实现
     （Dropdowns / UiDialog / Confirm / Toast / DataSync / Api / TextAI / ModelPrefs /
      AssetLocal / PromptLog / Chars.SET / Wb.History），页面不复制第二份判据。
   组件只负责「这一屏长什么样」；需要逐块重画的几处（供应商卡、型号清单、分页表、
   外观偏好、本机资产库、体检 / 用量行、云同步面板）沿用原来的 renderXxx 形状，
   容器由 Vue 的 ref 持有 —— 这样 Dropdowns 重包下拉、initFolds 绑折叠、
   Confirm.arm 的武装态都与原来完全一致。

   本文件只剩页面组件与装配：容器 ref + 页面状态 + 挂载，setup 里按域建工厂
   （web/pages/settings/ 下 custom / models / channels / accounts / save / prefs /
   transfer / data / system / skills / nav），跨域状态（注册表 / 环境密钥）在
   settings/state.js，跨域函数经装配表 g 转交（后建域的函数先给转发、调用时现取，
   与拆分前同一闭包里函数声明提升同义；账号卡流的草稿 Map 由 save 域在 accounts
   建好之后现取真身）。目录轨与卡片流接口、页面组件与 render 绑定不变。 */
import { ref, nextTick, onMounted, onBeforeUnmount } from '../../vue.runtime.esm-browser.prod.js';
import { render } from '../render/settings.js';
import { REG, envInfo, resetSettingsState } from './settings/state.js';
import { createSettingsCustom } from './settings/custom.js';
import { createSettingsModels } from './settings/models.js';
import { createSettingsChannels } from './settings/channels.js';
import { createAccountCards } from './settings/accounts.js';
import { createSettingsSave } from './settings/save.js';
import { createSettingsPrefs } from './settings/prefs.js';
import { createSettingsTransfer } from './settings/transfer.js';
import { createSettingsData } from './settings/data.js';
import { createSettingsSystem } from './settings/system.js';
import { createSettingsSkills } from './settings/skills.js';
import { createSettingsNav } from './settings/nav.js';

const SAVE_DEBOUNCE_MS = 400;

/* ---------- 声明式清单（分组 + 「一处声明」） ----------
   五组导航：id、顺序、显示名**只写在模板那一节 DOM 上**（`<section data-group>` 里的
   `<h2 class="set-group-h">`，折叠那一组在 `.fold-title` 里）—— 新增一组 = 模板里加一节，
   这里没有第二份名单要抄。
   普通设置行的声明在 ui.js 的 UI_PREFS.setRows（kind 只有 num / check / sel 三种）：
   渲染、自动保存写盘、设置导出、恢复默认、助手可改白名单都从那一份现取。
   **新增一项普通设置 = 在 UI_PREFS.setRows 里加一行**，模板里只留对应的容器
   `<div class="kcols" ref="…BoxEl">`。
   特殊控件（供应商卡 / ASR / 联网搜索 / Skill / 云同步 / 体检 / 用量 / 清理缓存）
   不是「一行一个键」的形状，仍由各自的 renderXxx 画，只在分组里占一个栏位。 */
const SET_ROWS = (window.UI_PREFS && window.UI_PREFS.setRows) || [];

const SettingsView = {
  name: 'SettingsView',
  setup() {
    /* ---------- 容器（全部走 ref；组件里不出现 document.getElementById） ---------- */
    const rootEl = ref(null);
    /* 账号卡片流每次重画 +1：那几个「自动挑哪一家」的读数（识别 / 搜索）靠它重算 ——
       卡流里那份「全部账号」是普通数组，Vue 不会替它做依赖追踪。 */
    const provEpoch = ref(0);
    const setRailEl = ref(null);   /* 左：目录轨的清单（JS 现画） */
    const setDocEl = ref(null);    /* 右：那条文档 —— 这一页的滚动容器 */
    const setQEl = ref(null);
    const acctToolsEl = ref(null);
    const provListEl = ref(null);
    const provErrEl = ref(null);
    const acctParkEl = ref(null);
    const asrFormEl = ref(null);
    const asrLocalFormEl = ref(null);
    const searchFormEl = ref(null);
    const cusCardEl = ref(null);
    const cusNameEl = ref(null);
    const cusBaseEl = ref(null);
    const cusKeyEl = ref(null);
    const cusCapEl = ref(null);
    const cusCapsBoxEl = ref(null);
    const pageBoxEl = ref(null);
    const uiPrefsBoxEl = ref(null);
    const storePrefsBoxEl = ref(null);
    const charsBoxEl = ref(null);
    const netBoxEl = ref(null);
    const storeRowsEl = ref(null);
    const assistantBoxEl = ref(null);
    const polishBoxEl = ref(null);
    const sysRowsEl = ref(null);
    const updRowsEl = ref(null);
    const usageRowsEl = ref(null);
    const usageGoSlotEl = ref(null);
    const histBoxEl = ref(null);
    const promptRecentEl = ref(null);
    const impAllFileEl = ref(null);
    const impSetFileEl = ref(null);
    const cloudConflictsEl = ref(null);
    const backupListEl = ref(null);

    /* ---------- 公共层（求值期不抓，用到时现取） ---------- */
    const ic = (n, s) => (window.icon ? window.icon(n, s) : '');
    const q = sel => (rootEl.value ? rootEl.value.querySelector(sel) : null);
    const qa = sel => (rootEl.value ? [...rootEl.value.querySelectorAll(sel)] : []);
    const mbOf = b => (window.fmtBytes ? window.fmtBytes(b) : '') || '0 KB';

    /* ---------- 页面状态 ---------- */
    const ready = ref(false);
    const failed = ref('');
    /* 保存回执（顶栏那一格） */
    const saveText = ref('');
    const saveKind = ref('');
    /* 栏目导航 */
    const setQ = ref('');
    const navHasFilter = ref(false);
    const navSum = ref('');
    const navSumErr = ref(false);
    const navSumShort = ref('');   /* 轨底那一行短摘要（5 组 · 15 栏） */
    const navPos = ref('');        /* 状态行左边：现在在第几项 */

    /* ---------- 逐域装配 ----------
       顺序只受「真身对象」约束：账号卡流的草稿 Map 要给 save 域、型号域的
       autofetchTried 要给账号卡流、两条通道的 asr / search 要给账号卡流；
       其余跨域函数一律 fwdSet 转发、调用时现取。各域工厂执行时，它的顶层接线
       （computed / 目录轨那组 watch）就在原来那一拍发生。 */
    resetSettingsState();
    const g = {};
    const fwdSet = name => (...args) => g[name](...args);
    Object.assign(g, createSettingsCustom({
      cusBaseEl, cusCapEl, cusCapsBoxEl, cusKeyEl, cusNameEl, provListEl,
      curTextId: fwdSet('curTextId'), keyFor: fwdSet('keyFor'), renderProv: fwdSet('renderProv'),
      httpsBaseOk: fwdSet('httpsBaseOk'), renderCharsSet: fwdSet('renderCharsSet'),
    }));
    Object.assign(g, createSettingsModels({
      ic, q, qa, rootEl, markChanged: fwdSet('markChanged'),
      curTextId: fwdSet('curTextId'), draftKey: fwdSet('draftKey'), provBySlot: fwdSet('provBySlot'),
      slotCap: fwdSet('slotCap'), slotKey: fwdSet('slotKey'), slotKid: fwdSet('slotKid'),
      slotOfProv: fwdSet('slotOfProv'),
      panelOpenOf: () => g.panelOpen, fetchNoteOf: () => g.fetchNote,
    }));
    Object.assign(g, createSettingsChannels({
      mbOf, provEpoch, acctAll: fwdSet('acctAll'), autoServiceKid: fwdSet('autoServiceKid'),
      hostKidOf: fwdSet('hostKidOf'), renderProv: fwdSet('renderProv'),
    }));
    /* ---------- 账号卡流（`settings/accounts.js`）----------
       一张账号卡 = 存密钥的那一格（keyId）。那一块的归并 / 状态牌 / 卡面 HTML / 事件委托 /
       手动档位声明 / 型号面板的槽名都在里面；这一页递进去的是**跨层共享的那几样**：
       DOM 容器（卡片流本体 + 三块表单的落点）、注册表与环境密钥的现读口、型号面板的读写口、
       自动保存的出口（markChanged）、两条通道的当前设置（asr / search）。
       草稿（密钥 / 清除 / 暂时不用 / 「作用文字 AI」那一家）住在这一层，落盘仍由 save 域统一做。 */
    Object.assign(g, createAccountCards({
      ic, q, qa,
      provEpoch, setDocEl, acctToolsEl, provListEl, provErrEl, acctParkEl,
      asrFormEl, asrLocalFormEl, searchFormEl, cusCardEl, cusShown: g.cusShown,
      regOf: () => REG, envOf: () => envInfo, textFormOf: g.textFormOf,
      markChanged: fwdSet('markChanged'), useFormCreds: g.useFormCreds,
      autofetchTried: g.autofetchTried, onPanelClick: g.onPanelClick,
      onPanelChange: g.onPanelChange, afterPanelOpen: g.afterPanelOpen,
      syncServiceProvs: g.syncServiceProvs, openCus: g.openCus, hideCus: g.hideCus,
      pickCusCap: g.pickCusCap, editCus: g.editCus, removeCus: g.removeCus,
      afterCustomChanged: g.afterCustomChanged,
      asr: g.asr, asrLocal: g.asrLocal, asrBrowser: g.asrBrowser, search: g.search,
    }));
    Object.assign(g, createSettingsSave({
      rootEl, saveText, saveKind, qa, SAVE_DEBOUNCE_MS,
      cusFamilies: g.cusFamilies, cusDefaultModels: g.cusDefaultModels, renderCus: g.renderCus,
      renderProv: g.renderProv, refreshProvNotes: g.refreshProvNotes,
      keyDraft: g.keyDraft, keyCleared: g.keyCleared, acctOffSet: g.acctOffSet,
      textPick: g.textPick, setTextPick: g.setTextPick,
      syncServiceProvs: g.syncServiceProvs, cleanKey: g.cleanKey, textFormOf: g.textFormOf,
      saveManifestRows: fwdSet('saveManifestRows'), savePageSettings: fwdSet('savePageSettings'),
      saveUiPrefs: fwdSet('saveUiPrefs'), saveCharsSet: fwdSet('saveCharsSet'),
      asrSig: g.asrSig, searchSig: g.searchSig, saveAsr: g.saveAsr, saveSearch: g.saveSearch,
      asrSavedSigOf: g.asrSavedSigOf, searchSavedSigOf: g.searchSavedSigOf,
    }));
    Object.assign(g, createSettingsPrefs({
      assistantBoxEl, charsBoxEl, netBoxEl, pageBoxEl, polishBoxEl,
      storePrefsBoxEl, storeRowsEl, uiPrefsBoxEl, q, qa, mbOf, SET_ROWS,
      markChanged: g.markChanged, refreshPrompt: fwdSet('refreshPrompt'), syncNav: fwdSet('syncNav'),
    }));
    Object.assign(g, createSettingsTransfer({
      impSetFileEl, flushPending: g.flushPending, stopPendingSave: g.stopPendingSave,
      saveStateOf: g.saveStateOf, setSkLeaving: g.setSkLeaving,
    }));
    Object.assign(g, createSettingsData({
      backupListEl, cloudConflictsEl, impAllFileEl, mbOf, setDocEl,
      stopPendingSave: g.stopPendingSave, reloadAfter: g.reloadAfter,
      snapshotBefore: g.snapshotBefore, undoNote: g.undoNote,
    }));
    Object.assign(g, createSettingsSystem({
      histBoxEl, mbOf, promptRecentEl, setDocEl, sysRowsEl, updRowsEl, usageRowsEl,
    }));
    Object.assign(g, createSettingsSkills({ q }));
    Object.assign(g, createSettingsNav({
      ic, qa, rootEl, setDocEl, setQ, setQEl, setRailEl,
      navHasFilter, navPos, navSum, navSumErr, navSumShort,
      dataMsg: g.dataMsg, backupMsg: g.backupMsg, cloudMsg: g.cloudMsg,
      cacheMsg: g.cacheMsg, promptMsg: g.promptMsg, skillMsg: g.skillMsg,
      asrMsg: g.asrMsg, searchMsg: g.searchMsg,
    }));
    const {
      initCusForm, editCus, removeCus, hideCus, cusShown, cusMineShown, cusMineGroups,
      cusEditing, cusNamePh, cusName, cusBase, cusKey, cusKeyShown, cusFetchBusy,
      addCus, cusAddText, cusCancelShown, cancelCus, cusCount,
      initTextForm, initNet, renderManifestRows, renderPageSettings, renderUiPrefs,
      renderCharsSet, syncThemePrefs, disposePrefs,
      flushPending, loadReg, onRootChange, paintSaveState, saveStateOf, disposeSave,
      exportSetup, pickImportSetup, onImportSetupFile, resetSetup,
      dataInfo, dataInfoTitle, persistInfo, persistGranted, dataBusy,
      copyDataDir, reloadDataInfo, askPersist, pushData, pullData, exportAll,
      pickImportAll, onImportAllFile,
      backupInfo, backupRows, backupBusy, refreshBackupCenter, createBackup, verifyBackup,
      cloudUrl, cloudUrlHint, cloudUser, cloudPass, cloudKeys, cloudPrompts,
      saveCloud, cloudState, cloudBusy, cloudCall, cloudAbort, cloudPush, cloudSync,
      cloudPull, initCloud, refreshCloudPanel, refreshDataInfo, refreshPersistInfo,
      sysInfo, sysCopyDisabled, sysBusy, recheckSys, copySys, refreshSys,
      updInfo, updBusy, checkUpdate, usageInfo, usageCopyDisabled, usageBusy,
      recountUsage, copyUsage, refreshUsage, cacheBusy, cacheUsage, paintCacheUsage,
      clearApiCache, clearMetaCache, clearThumbCache, clearMissedCache, renderHistRows,
      promptDir, promptInfo, promptRefresh, openPromptDir, promptOpenBusy, initPromptArchive,
      skillItems, skillBusy, skillFileEl, skillChipsEl, skillMode, skillTree, skillScene,
      skillSceneNow, skillSceneVars, skillSceneUnknown, skillSceneState, isSceneActive,
      isLastEnabled, pickSkillScene, openSkillAll, closeSkillAll, skillSceneNameOf,
      skillQ, skillAllQ, skillAllFiltered, skillSelId, skillFiles, skillFilePath,
      skillFileNote, skillCntText, skillPages, onSkillSearch, onSkillAllSearch,
      toggleSkillOpen, setSkillPreEl, openSkillFile, toggleSkillEnabled, pickSkillFile,
      onImportSkillFile, removeSkill, fmtSkillSize, skillForm, openSkillNew, openSkillEdit,
      saveSkillNew, cancelSkillNew, paintSkillChips, reloadSkills,
      asr, asrKey, asrLocalText, asrBrowserText, asrBusy, asrTestText, asrProvOpts, asrProvEl,
      asrModelPh, asrProviderText, asrOnlineReady, onAsrProvChange, onAsrRouteChange,
      loadAsr, saveAsr, clearAsrKey, testAsr,
      search, searchKey, searchBusy, searchTestQ, searchResults, searchTested, searchRead,
      searchChannelOpts, searchChannelEl, searchCredText, searchEngineName, searchNeedsModel,
      saveSearch, clearSearchKey, onSearchKeyInput, onSearchProvChange, testSearch, readFirstSearch,
      loadSearch, paintAccountBalances,
      initFolds, syncNav, clearNav, onNavKey, setupNav, disposeNav,
    } = g;

    /* ---------- 挂载 ---------- */
    onMounted(async () => {
      await nextTick();
      if (!rootEl.value) return;
      /* 模板里那些静态 `<span data-icon>`：ui.js 的 fillIcons 只在外壳 DOMContentLoaded 跑过一次，
         那时本页还没挂载 —— 不在这里补一遍，导出/导入那几颗按钮上的图标是空的。 */
      if (rootEl.value) window.fillIcons(rootEl.value);
      rootEl.value.addEventListener('change', onRootChange);
      /* 关标签那一道闸只在外壳 beforeunload 里问一次（读 __spaDirty）；
         这里再挂一个 beforeunload 会让 Chrome 弹两遍，而且两层读的是同一份状态。
         以前这里同时挂 `__skFlush` / `__skDirty` / `__skLeaving` 三份同义钩子（iframe 时代外壳读那三个，
         迁移后外壳只读 `__spaFlush` / `__spaDirty`）—— 那三个已经没有任何地方读，
         留着就是「改了一处、另一处还指着旧语义」的现场。 */
      window.__spaFlush = () => flushPending();
      window.__spaDirty = () => { const s = saveStateOf(); return (!s.leaving && (s.pending || s.failed || s.skipped))
        ? '刚才那一项改动还没落到本机：现在离开这一页，那几项可能还是旧的。' : ''; };
      try { if (window.__spaRegister) window.__spaRegister(window.__spaFlush, window.__spaDirty); } catch (e) {}
      paintSaveState();
      /* 「这里缺脚本」要说明白，而不是整页空白。 */
      try {
        /* 两份互不依赖，一起取 */
        await Promise.all([
          window.__spaLoadScript('web/ui/workbench.js', () => window.Wb),
          window.__spaLoadScript('web/domain/chars.js', () => window.Chars),
        ]);
      } catch (e) {
        console.warn('[settings] 公共模块没就绪：', e && e.message);
      }
      if (!window.Api || !window.AssetLib || !window.Store || !window.DataSync
        || !window.TextAI || !window.Net || !window.Toast || !window.Confirm) {
        failed.value = '公共模块没有就绪';
        if (window.PageReport) PageReport.pageFail('设置', failed.value);
        return;
      }
      if (window.Dropdowns) Dropdowns.build(rootEl.value);
      initCusForm();
      initNet();
      /* SET_ROWS 声明的那几行（网络 / 产物档位 / 左栏两块 / 助手四颗 / 润色反问）在这里现画，
         再把这一页已有的折叠绑上（本机维护那一组默认收着 —— 键没存过就是收起，见 initFolds）。 */
      renderManifestRows();
      initFolds(rootEl.value);
      initCloud();
      renderPageSettings();
      renderUiPrefs();
      /* 主题解析发生在 shell-boot / 侧栏按钮里；每次解析完成都把两排分段的高亮对回来。 */
      document.addEventListener('sb:theme-applied', syncThemePrefs);
      /* 外壳那一轮余额取回来 → 卡底那几枚余额就地换新（不整片重画卡片）。 */
      window.addEventListener('sb-balance-updated', paintAccountBalances);
      initPromptArchive();
      initTextForm();
      paintSkillChips();
      reloadSkills();
      if (usageGoSlotEl.value && window.GoPage) {
        usageGoSlotEl.value.innerHTML = GoPage.btn('assets.html', '去资产库删');
        GoPage.bind(usageGoSlotEl.value);
      }
      refreshDataInfo();
      refreshPersistInfo();
      refreshSys(false);
      refreshUsage();
      renderHistRows();
      paintCacheUsage();
      refreshCloudPanel();
      refreshBackupCenter();
      setupNav();
      /* P1.3：TextAI.warm 与 loadReg() 的注册表请求并发而不是串行——两者互不依赖，
         warm 不必阻塞首屏其余渲染；registry() 本身带缓存，并发时第二次是缓存命中。 */
      const warmReg = Api.registry().catch(() => null);
      if (window.TextAI) warmReg.then(reg => { if (reg) return TextAI.warm(reg); }).catch(() => {});
      await loadReg();
      /* 「素材库」那张卡里有两行**型号下拉**：型号清单来自注册表，
         所以这一张卡必须等 loadReg() 之后才画（早画就是一个空下拉）。 */
      renderCharsSet();
      loadAsr();
      loadSearch();
      ready.value = true;
      syncNav();
    });
    onBeforeUnmount(() => {
      if (rootEl.value) rootEl.value.removeEventListener('change', onRootChange);
      document.removeEventListener('sb:theme-applied', syncThemePrefs);
      window.removeEventListener('sb-balance-updated', paintAccountBalances);
      disposeNav();
      disposeSave();
      disposePrefs();
      /* 组件撤掉之后这些钩子不能再指向已经不在的页面。 */
      try { window.__spaFlush = null; window.__spaDirty = null; } catch (e) {}
    });


    return {
      retryLoad: () => { if (window.__spaReload) window.__spaReload(); },
      rootEl, failed,
      setRailEl, setDocEl, setQEl, setQ, syncNav, onNavKey, navHasFilter, clearNav, navSum, navSumErr,
      navSumShort, navPos,
      saveText, saveKind,
      acctToolsEl, provListEl, provErrEl, acctParkEl,
      asrFormEl, asrLocalFormEl, searchFormEl,
      cusCardEl, cusShown, cusMineShown, cusMineGroups, cusEditing, editCus, removeCus, hideCus,
      cusCapEl, cusCapsBoxEl, cusNamePh,
      cusNameEl, cusName, cusBaseEl, cusBase, cusKeyEl, cusKey, cusKeyShown,
      cusFetchBusy, addCus, cusAddText, cusCancelShown, cancelCus, cusCount,
      pageBoxEl, uiPrefsBoxEl, storePrefsBoxEl, charsBoxEl,
      netBoxEl, storeRowsEl, assistantBoxEl, polishBoxEl,
      dataInfo, dataInfoTitle, persistInfo, persistGranted, dataBusy,
      copyDataDir, reloadDataInfo, askPersist, pushData, pullData, exportAll, pickImportAll, onImportAllFile,
      backupInfo, backupRows, backupBusy, backupListEl, refreshBackupCenter, createBackup, verifyBackup,
      impAllFileEl,
      cloudUrl, cloudUrlHint, cloudUser, cloudPass, cloudKeys, cloudPrompts,
      saveCloud, cloudState,
      cloudBusy, cloudCall, cloudAbort, cloudPush, cloudSync, cloudPull, cloudConflictsEl,
      sysRowsEl, sysInfo, sysCopyDisabled, sysBusy, recheckSys, copySys,
      updRowsEl, updInfo, updBusy, checkUpdate,
      usageRowsEl, usageInfo, usageCopyDisabled, usageBusy, recountUsage, copyUsage, usageGoSlotEl,
      cacheBusy, clearApiCache, clearMetaCache, clearThumbCache, clearMissedCache, histBoxEl, cacheUsage,
      promptDir, promptInfo, promptRefresh,
      openPromptDir, promptOpenBusy, promptRecentEl,
      skillItems, skillBusy, skillFileEl, skillChipsEl,
      skillMode, skillTree, skillScene, skillSceneNow, skillSceneVars, skillSceneUnknown,
      skillSceneState, isSceneActive, isLastEnabled, pickSkillScene, openSkillAll, closeSkillAll, skillSceneNameOf,
      skillQ, skillAllQ, skillAllFiltered, skillSelId,
      skillFiles, skillFilePath, skillFileNote, skillCntText, skillPages,
      onSkillSearch, onSkillAllSearch, toggleSkillOpen, setSkillPreEl,
      openSkillFile, toggleSkillEnabled, pickSkillFile, onImportSkillFile, removeSkill, fmtSkillSize,
      skillForm, openSkillNew, openSkillEdit, saveSkillNew, cancelSkillNew,
      asr, asrKey, asrLocalText, asrBrowserText, asrBusy, asrTestText, asrProvOpts, asrProvEl,
      asrModelPh, asrProviderText, asrOnlineReady, onAsrProvChange, onAsrRouteChange,
      loadAsr, saveAsr, clearAsrKey, testAsr,
      search, searchKey, searchBusy, searchTestQ, searchResults, searchTested, searchRead,
      searchChannelOpts, searchChannelEl, searchCredText, searchEngineName, searchNeedsModel,
      saveSearch, clearSearchKey, onSearchKeyInput, onSearchProvChange, testSearch, readFirstSearch,
      exportSetup, pickImportSetup, onImportSetupFile, resetSetup, impSetFileEl,
      icGear: ic('gear', 18), icKey: ic('key', 15), icRefresh: ic('refresh', 15), icList: ic('list', 15),
      icSun: ic('sun', 15), icFolder: ic('folder', 15), icUsers: ic('users', 15), icBrain: ic('brain', 15),
      icPencil: ic('pencil', 15), icUpload: ic('upload', 15), icClock: ic('clock', 15), icLink: ic('link', 15),
      icLayers: ic('layers', 15), icTrash: ic('trash', 15), icFolderDoc: ic('folderDoc', 15),
      icEye: ic('eye', 13), icEyeOff: ic('eyeOff', 13),
    };
  },
  render,
};

export default SettingsView;
