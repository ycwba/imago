/* 工作台（Vue 3，无构建）—— 由 studio.html 整页迁来。
   视频 / 图像 / 语音三合一：左栏一套表单按类型换内容，右栏是三类型合并的「这一台的生成历史」
   （它不是侧栏那个「资产库」—— 那一页读的是本机存下来的字节，这一栏读的是平台任务记录）。

   本文件只剩页面组件与装配：静态模板 + 根 ref，挂载后 runPage() 按原顺序逐域建工厂
   （web/pages/studio/ 下 core / models / slots / params / polish / submit /
   history-data / history-cards / history-tools / boot，另有 cross-col / split / videofill
   三件既有域），跨域可变状态在 studio/state.js，跨域函数经装配表 g 转交
   （后建域的函数先给转发、调用时现取，与拆分前函数声明提升同义）。
   数据与副作用全部走公共层（Api / Capabilities / AssetLib / AssetLocal /
   Wb / TextAI / InlinePolish / Dropdowns / Toast …），这里不出现第二份实现。

   与旧页面的差异只在「宿主」这一层（都写在对应位置）：
     · `$()` 不再是 document.getElementById，而是本组件根节点下的登记表（data-r / 动态块里的 id）；
     · 类型入口 `?t=` 现在在 hash 上，且要通知外壳（`window.__spaStudioType`）——
       `window.setType(t, fromUser)` 的语义与地址同步照旧；
     · 按类型各存的提示词在切回来时真的恢复（旧页面只存不读，与它自己那句「切回来不该丢」对不上）；
     · 分页那几颗按钮的 id 加 `st` 前缀（同一份文档里还有收藏 / 资产库两套 pgInfo）。 */
import { ref, inject, watch, nextTick, onMounted, onBeforeUnmount } from '../../vue.runtime.esm-browser.prod.js';
import { render } from '../render/studio.js';
import { resetStudioState } from './studio/state.js';
import { createStudioCore } from './studio/core.js';
import { createStudioModels } from './studio/models.js';
import { createStudioSlots } from './studio/slots.js';
import { createStudioParams } from './studio/params.js';
import { createStudioPolish } from './studio/polish.js';
import { createStudioSubmit } from './studio/submit.js';
import { createStudioHistoryData } from './studio/history-data.js';
import { createStudioHistoryCards } from './studio/history-cards.js';
import { createStudioHistoryTools } from './studio/history-tools.js';
import { createStudioBoot } from './studio/boot.js';

const StudioView = {
  name: 'StudioView',
  setup() {
    const pageEl = ref(null);
    const activeFile = inject('spaActiveFile', null);
    const spaRoute = inject('spaRoute', null);
    /* 前台判据只有公共层那一份：core/activity.js（外壳挂在 window.__spaActivity）。
       这里原来自己读 `spaActiveFile`：那只说明「路由选中的是这一页」，标签页整页切到后台时
       它照样为真，于是看不见的工作台还在按秒重画「还有几条没落定」那一行。 */
    const isActive = window.__spaActivity.forPage('studio.html');
    let cleanup = null;
    let disposed = false;

    /* 本页自己的节点登记表：模板上 data-r="名字" 的节点，以及被 innerHTML 灌进来的
       `#advBody` 里那批控件（键就是它们原来的 id）。原脚本里的 `$('tier')` 全部照旧能用，
       但一个 document.getElementById 都没有。 */
    const R = {};
    function collectMain() {
      if (!pageEl.value) return;
      pageEl.value.querySelectorAll('[data-r]').forEach(n => { R[n.dataset.r] = n; });
    }
    function collectAdv() {
      const box = R.advBody;
      if (!box) return;
      box.querySelectorAll('[id]').forEach(n => { R[n.id] = n; });
    }
    /* 两颗 AI 按钮由公共层画（外观、那一行字、忙时那句话都只有一份），模板里只留宿主。
       灌完按 id 登记进 R，下面的接线照旧用 `$('polishBtn')` / `$('splitBtn')`。 */
    function paintAiBtns() {
      const ph = R.polishHost;
      if (ph) {
        ph.innerHTML = InlinePolish.btnHTML({ id: 'polishBtn' });
        R.polishBtn = ph.firstElementChild;
      }
      const sh = R.splitHost;
      if (sh) {
        sh.innerHTML = window.aiBtnHTML({ id: 'splitBtn', label: '拆分片段生成', title: '拆成多张图的提示词' });
        R.splitBtn = sh.firstElementChild;
      }
      const hh = R.h3Host;
      if (hh) {
        hh.innerHTML = window.aiBtnHTML({ id: 'h3PolishBtn', label: 'H3 规范优化', busy: '优化中…',
          title: '按 H3 官方提示词规范改写成正式稿（成功后计费，失败不扣）' });
        R.h3PolishBtn = hh.firstElementChild;
      }
    }
    /* 「拆分片段生成」那一排选项（张数 / 拆分维度 / 自定义 + 两颗按钮）由公共层 SplitPlan 画 ——
       导演台右栏的「画面切片规划」用的是同一一份（同一副形状、同一句「张数：…／拆分维度：…」）。
       灌完按 id 登记进 R，下面的接线照旧用 `$('splitCount')`。 */
    function paintSplitOpts() {
      const host = R.splitOpts;
      if (!host) return;
      host.innerHTML = window.SplitPlan.html('wb');
      host.querySelectorAll('[id]').forEach(n => { R[n.id] = n; });
    }

    /* `?t=` 在 SPA 里挂在 hash 上（#studio.html?t=image）；直接打开旧地址时退回 search。 */
    function pageQuery() {
      const h = location.hash || '';
      const i = h.indexOf('?');
      if (i >= 0) return h.slice(i);
      return location.search || '';
    }

    function runPage() {
      const $ = id => R[id] || null;
      const disposers = [];
      const on = (target, ev, fn, opts) => {
        if (!target) return;
        target.addEventListener(ev, fn, opts);
        disposers.push(() => target.removeEventListener(ev, fn, opts));
      };
      /* 跨域状态回初值（与拆分前每次挂载新建闭包变量同义），再按原顺序逐域装配：
         每域工厂执行时，它的顶层接线就在原来那一拍发生。 */
      resetStudioState();
      const g = {};
      const fwd = name => (...args) => g[name](...args);
      Object.assign(g, createStudioCore({
        $, pageEl, pageQuery, paintLeft: fwd('paintLeft'), refreshEst: fwd('refreshEst'),
        refreshPreview: fwd('refreshPreview'), releaseItemUrl: fwd('releaseItemUrl'),
        renderInputArea: fwd('renderInputArea'), renderParams: fwd('renderParams'),
        syncPromptBack: fwd('syncPromptBack'), updateGoState: fwd('updateGoState'),
        updateMode: fwd('updateMode'),
      }));
      Object.assign(g, createStudioModels({
        $, loadPicks: g.loadPicks, paintLeft: fwd('paintLeft'), refreshCaps: fwd('refreshCaps'),
        savePick: g.savePick, syncDropdowns: g.syncDropdowns,
      }));
      Object.assign(g, createStudioSlots({
        $, annotsForget: g.annotsForget, clearSlotOver: fwd('clearSlotOver'),
        curTtsMode: fwd('curTtsMode'), currentModel: g.currentModel,
        dropInputBytes: g.dropInputBytes, mediaOf: g.mediaOf, paintLeft: fwd('paintLeft'),
        persistInputsSoon: g.persistInputsSoon, refreshEst: fwd('refreshEst'),
        refreshPreview: fwd('refreshPreview'), renderShapeFields: fwd('renderShapeFields'),
        renderTopBools: fwd('renderTopBools'), restoreAnnots: g.restoreAnnots,
        saveAnnots: g.saveAnnots, setStatus: g.setStatus, updateGoState: fwd('updateGoState'),
      }));
      Object.assign(g, createStudioParams({
        $, CLEAR_UNDO_MS: g.CLEAR_UNDO_MS, audioModels: g.audioModels,
        clearButtonPaint: g.clearButtonPaint, collectAdv, comboNow: g.comboNow,
        currentModel: g.currentModel, disposers, dropClearShot: g.dropClearShot,
        ensureCombo: g.ensureCombo, heldRoles: g.heldRoles, inputs: g.inputs, on,
        paintPromptHint: g.paintPromptHint, paintSubNote: g.paintSubNote, provGroups: g.provGroups,
        refreshPreview: fwd('refreshPreview'), releaseItemUrl: g.releaseItemUrl,
        renderInputArea: g.renderInputArea, restoreClearShot: g.restoreClearShot,
        setStatus: g.setStatus, slotCounts: g.slotCounts, slotItems: g.slotItems,
        syncDropdowns: g.syncDropdowns, syncPromptBack: fwd('syncPromptBack'),
        updateMode: g.updateMode,
      }));
      Object.assign(g, createStudioPolish({
        $, adoptTasks: fwd('adoptTasks'), advExtras: g.advExtras, advPlan: g.advPlan,
        blockedSlotKinds: g.blockedSlotKinds, comboLabel: g.comboLabel, comboNow: g.comboNow,
        createImageOnce: fwd('createImageOnce'), currentModel: g.currentModel, inputs: g.inputs,
        loadServer: fwd('loadServer'), maybeSubmitErr: fwd('maybeSubmitErr'), mediaOf: g.mediaOf,
        modelLimits: g.modelLimits, on, persistInputsSoon: g.persistInputsSoon, readLS: g.readLS,
        renderInputArea: g.renderInputArea, saveSyncImages: fwd('saveSyncImages'),
        setDraftAlt: fwd('setDraftAlt'), setStatus: g.setStatus, setType: g.setType,
        slotItems: g.slotItems, slotRoom: g.slotRoom, submitBlockReason: g.submitBlockReason,
        tally: () => g.tally, topBoolCtx: g.topBoolCtx, updateGoState: g.updateGoState,
        updateMode: g.updateMode, uploadImageRefs: fwd('uploadImageRefs'), val: g.val,
        withCreateRetry: fwd('withCreateRetry'), writeLS: g.writeLS,
      }));
      Object.assign(g, createStudioSubmit({
        $, MODE_ZH: g.MODE_ZH, ROLE_ZH: g.ROLE_ZH, adoptTasks: fwd('adoptTasks'),
        advExtras: g.advExtras, advPlan: g.advPlan, audioTtsFields: g.audioTtsFields,
        comboLabel: g.comboLabel, comboNow: g.comboNow, curAudioModel: g.curAudioModel,
        curTtsMode: g.curTtsMode, currentModel: g.currentModel, dataURLToB64: g.dataURLToB64,
        disposers, draftAltNow: fwd('draftAltNow'), inputs: g.inputs, isActive,
        loadServer: fwd('loadServer'), modelLimits: g.modelLimits, on,
        readAudioBools: g.readAudioBools, readBoolParams: g.readBoolParams,
        renderAll: fwd('renderAll'), saveAudioTasks: fwd('saveAudioTasks'), setStatus: g.setStatus,
        shapeCaps: g.shapeCaps, slotItems: g.slotItems, srcToDataURL: g.srcToDataURL,
        submitBlockReason: g.submitBlockReason, tally: () => g.tally, topBoolCtx: g.topBoolCtx,
        updateGoState: g.updateGoState, val: g.val,
      }));
      Object.assign(g, createStudioHistoryData({
        $, disposers, mediaOf: g.mediaOf, pager: () => g.pager, provById: g.provById,
        renderAll: fwd('renderAll'), setStatus: g.setStatus, tally: () => g.tally,
        videoFill: g.videoFill,
      }));
      Object.assign(g, createStudioHistoryCards({
        $, PAGE_MODE: g.PAGE_MODE, PAGE_SIZE: g.PAGE_SIZE, addSlotFiles: g.addSlotFiles,
        blockedSlotKinds: g.blockedSlotKinds, bulkEls: () => g.bulkEls, clearSlot: g.clearSlot,
        filteredItems: g.filteredItems, fitComboFor: g.fitComboFor, heldRoles: g.heldRoles,
        inputs: g.inputs, itemKey: g.itemKey, loadServer: g.loadServer, mergedItems: g.mergedItems,
        on, paintAi: fwd('paintAi'), paintCounts: g.paintCounts, paintPullBtn: fwd('paintPullBtn'),
        persistInputsSoon: g.persistInputsSoon, provById: g.provById, provGroups: g.provGroups,
        provLabelFor: g.provLabelFor, reloadHist: g.reloadHist, renderInputArea: g.renderInputArea,
        running: g.running, saveAudioTasks: g.saveAudioTasks, setCombo: g.setCombo,
        setStatus: g.setStatus, setType: g.setType, slotItems: g.slotItems, slotRoom: g.slotRoom,
        slotTakesType: g.slotTakesType, syncPromptBack: g.syncPromptBack,
        taskMulti: fwd('taskMulti'), updateGoState: g.updateGoState, updateMode: g.updateMode,
        writeLS: g.writeLS,
      }));
      Object.assign(g, createStudioHistoryTools({
        $, PAGE_MODE: g.PAGE_MODE, PAGE_SIZE: g.PAGE_SIZE, addSlotFiles: g.addSlotFiles,
        cardList: g.cardList, disposers, fileNameOf: g.fileNameOf, fillPages: g.fillPages,
        filteredItems: g.filteredItems, flashSlotHint: g.flashSlotHint, isActive,
        itemKey: g.itemKey, mergedItems: g.mergedItems, on, pageEl, pager: g.pager,
        refIntoSlot: g.refIntoSlot, reloadHist: g.reloadHist, renderAll: g.renderAll,
        selected: g.selected, setStatus: g.setStatus, slotTakesType: g.slotTakesType,
        tally: g.tally, taskKeyOf: g.taskKeyOf,
      }));
      const boot = createStudioBoot({
        $, LIST_CACHE: g.LIST_CACHE, PAGE_MODE: g.PAGE_MODE, autoLoadMore: g.autoLoadMore,
        currentModel: g.currentModel, disposers, dropClearShot: g.dropClearShot,
        loadAudioTasks: g.loadAudioTasks, loadPicks: g.loadPicks, loadServer: g.loadServer,
        mention: g.mention, modelSlots: g.modelSlots, pager: g.pager, paintSubNote: g.paintSubNote,
        persistInputsNow: g.persistInputsNow, poller: g.poller, readLS: g.readLS,
        readTypeFromURL: g.readTypeFromURL, refreshCaps: g.refreshCaps, refreshEst: g.refreshEst,
        refreshPreview: g.refreshPreview, renderAll: g.renderAll,
        renderInputArea: g.renderInputArea, renderModelOptions: g.renderModelOptions,
        renderParams: g.renderParams, restoreAnnotatedSlots: g.restoreAnnotatedSlots,
        restoreInputs: g.restoreInputs, saveAudioTasks: g.saveAudioTasks, searchFb: g.searchFb,
        setStatus: g.setStatus, setType: g.setType, stopPendingTick: g.stopPendingTick,
        syncPromptBack: g.syncPromptBack, syncStyleRow: g.syncStyleRow, tally: g.tally,
        updateGoState: g.updateGoState, updateMode: g.updateMode, writeLS: g.writeLS,
      });
      Object.assign(g, boot);
      return boot.cleanup;
    }

    onMounted(async () => {
      if (!pageEl.value) return;
      collectMain();
      paintAiBtns();
      paintSplitOpts();
      try {
        /* 三份互不依赖（都是往 window 上挂自己的那一面），一起取：
           以前逐份 await，谁也没等谁，白串三条往返。 */
        await Promise.all([
          window.__spaLoadScript('web/ui/workbench.js', () => window.Wb),
          window.__spaLoadScript('web/domain/chars.js', () => window.Chars),
          /* 原始请求面板（不常驻在 shell.html）。 */
          window.__spaLoadScript('web/ui/raw-request.js', () => window.RawRequest),
        ]);
      } catch (e) {
        Toast.err('公共模块没有加载起来：' + window.errText(e));
        return;
      }
      if (!window.Wb || !window.Api || !window.AssetLocal || !window.AssetLib) {
        Toast.err('工作台依赖的公共模块没有就绪');
        return;
      }
      if (disposed) return;
      await nextTick();
      if (disposed) return;
      /* 模板里那些静态 <span data-icon>：ui.js 的 fillIcons 只在外壳 DOMContentLoaded 跑过一次，
         那时本组件还没挂载 —— 不在这里补一遍，四颗按钮上的图标全是空的。 */
      if (pageEl.value) window.fillIcons(pageEl.value);
      cleanup = runPage();
      /* 外壳从地址栏 / 别的页面切到另一档（?t=）时要真的换过去。 */
      if (activeFile) {
        watch(activeFile, f => { if (f === 'studio.html') { try { if (window.__studioRepaint) window.__studioRepaint(); } catch (e) {} } });
      }
      if (spaRoute) {
        watch(() => spaRoute.route && spaRoute.route.src, src => {
          if (disposed || !src || !/^studio\.html/.test(src)) return;
          const q = src.slice(src.indexOf('?') >= 0 ? src.indexOf('?') : src.length);
          const m = /[?&]t=(video|image|audio)/.exec(q);
          if (m && window.setType) { window.setType(m[1], false); if (window.__studioRepaint) window.__studioRepaint(); }
        });
      }
    });

    onBeforeUnmount(() => {
      disposed = true;
      if (cleanup) { try { cleanup(); } catch (e) {} cleanup = null; }
    });

    return { pageEl };
  },
  /* 静态模板：一份标记，不参与重绘（动态区域由脚本自己灌 innerHTML，Vue 不接管它们的子节点）。
     所有 `data-r` 名字就是旧页面里的 id —— 迁过来的脚本仍然写 `$('prompt')`，只是查的是本页登记表。 */
  render,
};

export default StudioView;
