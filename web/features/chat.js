/* ============================================================================
   AiChat —— 外壳层（shell.html）的 AI 助手：可拖动悬浮球 + 右侧抽屉
   ---------------------------------------------------------------------------
   一份实例挂在外壳（boot-assistant.js 空闲时补载），切页面只换常驻页面池的
   前台页，抽屉、对话记录、正在流式写出的那条回答都不重建。助手与页面同在
   一份文档里：这一页自己的状态从 window.__acPageCtx 快照与 DOM 现取。
   写：两个动作，都要用户在卡片上点「执行」才真做（见 ACTS）——一次生成任务或一次改设置。
       校验在卡片画出来之前做完；卡片上写明「哪一家、哪个型号、什么参数、素材从哪来」。
   附件：抽屉里拖入/选择的文件，身份（名字 / 类型 / 本机资产地址 / 文本快照）存 ai_chat_files，
       换页和刷新都还在；字节要么在本机资产（/asset/la_xxx）里，要么是加入时存的文本快照，
       两边都没有时 read_file 照实说「不在了」，让人重新拖。

   用法：AiChat.open() / .toggle() / .ask('问题') / .attach([File])。

   实现按域拆在 web/features/chat/（state 跨域状态与常量 / page 页面盘点 /
   prompt 系统提示词 / session 会话 / files 附件 / refs 素材引用 / render 渲染 /
   watch 任务看护 / cards 历史卡片 / send 发送 / shell 球与浮窗 / mount 装配），
   本文件只剩装配门面：闸门、工具目录组装、逐域建工厂、Esc 与 AiChat 出口。
   对外接口与加载契约（脚本 load 完 AiChat 即完整）不变，调用方零改动。
   iframe 时代的残留口（frameWin/hostDoc/navDoc/AS_SHELL 分支）已随拆分删除：
   助手只由 boot-assistant.js 在外壳里补载，与页面同文档。
   本文件是 ESM：静态 import 域文件，routes.js 的补载器按 module 挂载，
   域文件字节由 boot-assistant.js 空闲时 modulepreload 预取（只取字节不执行）。
   ========================================================================== */
import {
  EF, K_NOTICE, autoRun, TOOL_OUT, READ_DEF, READ_MAX, RESULT_MAX,
  CACHES, SCOPE_TYPE, STUDIO_T, VAL_ZH, STD, LOCAL_SRC,
  ctxFiles, ctxRefs, cap, num, when, $, REG, setMsgs, setActs, el,
} from './chat/state.js';
import { createChatPage } from './chat/page.js';
import { createChatPrompt } from './chat/prompt.js';
import { createChatSession } from './chat/session.js';
import { createChatFiles } from './chat/files.js';
import { createChatRefs } from './chat/refs.js';
import { createChatRender } from './chat/render.js';
import { createChatWatch } from './chat/watch.js';
import { createChatCards } from './chat/cards.js';
import { createChatSend } from './chat/send.js';
import { createChatShell } from './chat/shell.js';
import { createChatMount } from './chat/mount.js';

/* 公共层没齐不装（宁可没球，也别留一个点了什么都查不到的半个球） */
if (window.Api && window.TextAI && window.Store && window.Toast && window.esc && window.Confirm
  && window.ExportFormats && window.AiChatTools
  /* 设置页把 AI 助手关掉了就不装：球不画、抽屉不挂，对话记录一条都不碰。
     和「执行前不用我点确认」同一套「默认开 = 不存键」的写法 —— 只有明确存了 '1' 才算关，
     所以老用户升级后不用做任何事，助手照旧在。
     这一项是本机窗口的事，不进 .data 镜像（`UI_PREFS` 的同步名单判它 false）：
     在一台机器上关掉它，不该顺手把另一台也关了。boot-assistant.js 在下载前判同一条键。 */
  && window.LS.get('ai_chat_off') !== '1') {
  /* 装配表 g：先给每个跨域名字一枚转发（调用时现取），逐域建好后换成真身。
     与拆分前同一闭包里函数声明提升同义；常量（如 BALL）等所属域建好后
     后建域拿到的是真值。 */
  const g = {};
  const fwdChat = name => (...args) => g[name](...args);
  for (const name of [
  'page', 'hostCtx', 'navItems', 'reg', 'caps', 'usableMap', 'provFlags', 'DRA', 'needDRA', 'charRows', 
  'usageStat', 'domPicks', 'ensureSearchMod', 'noteSource', 'searchFail', 'labelOf', 'notForAi', 'findUI', 
  'uiInventory', 'zoneOf', 'RISKY', 'riskyOf', 'compactCtx', 'pageZh', 'SYS_HEAD', 'SYS_MID', 'sysNow', 'sid', 
  'sess', 'titleOf', 'bind', 'newSession', 'canLeave', 'gotoSession', 'delSession', 'load', 'PERSIST_TEXT_MAX', 
  'slimText', 'slimMsg', 'slimSession', 'save', 'saveTimer', 'saveSoon', 'saveFlush', 'push', 'pendingRun', 
  'kindOf', 'addFiles', 'FILES_MAX', 'filesSaveWarned', 'saveFiles', 'loadFiles', 'fileBytes', 'shotFiles', 
  'clearFiles', 'restoreFiles', 'dropFile', 'fileBlock', 'attachMedia', 'openFileView', 'paintFiles', 'REFS_MAX', 
  'REF_FROM_PAGE', 'refLabel', 'refShort', 'normRef', 'refsSaveWarned', 'saveRefs', 'loadRefs', 'addRef', 
  'addRefText', 'shotRefs', 'clearRefs', 'refBlock', 'REF_MARK', 'markerRanges', 'refRects', 'paintRefMarks', 
  'refRaf', 'refTextChangedSoon', 'paintRefMarksSoon', 'refTextChanged', 'refTip', 'hideRefTip', 'refAtPoint', 
  'showRefTip', 'openRefDialog', 'meHtml', 'QUICK', 'QUICK_BY_PAGE', 'quickFor', 'runNode', 'turnActionPatch', 
  'changedOrigin', 'originZh', 'locateChanged', 'flashChanged', 'execRun', 'ASK_Q_MAX', 'askOf', 'askNode', 
  'SKILL_LIVE_TTL', 'skillLiveAt', 'skillLiveMap', 'liveSkill', 'skillState', 'openSkill', 'skillStrip', 
  'turnParts', 'toolZhOf', 'actTitleOf', 'durOfTool', 'spineNodes', 'collectSkills', 'spineEl', 'srcBox', 
  'jobCard', 'node', 'turnCache', 'turnSigOf', 'cachedTurnEl', 'turnsEl', 'turnEl', 'jobState', 'paint', 
  'addStream', 'WATCH_EVERY', 'WATCH_TTL', 'WATCH_CAP', 'watchTimer', 'wread', 'wwrite', 'addWatch', 'stopWatch', 
  'WATCH_HIDDEN_EVERY', 'watchCadence', 'startWatch', 'tickBadge', 'finishTask', 'probeWatch', 'watchFails', 
  'watchTick', 'sysNotify', 'STUDIO_TAB', 'HIST_NOTE', 'histWhen', 'histMatch', 'histOut', 'localHistory', 
  'remoteHistory', 'showCards', 'cardsNode', 'cardEl', 'provNow', 'modelNow', 'hintSeq', 'paintHint', 'compose', 
  'addCtx', 'INSTRUCTION', 'parseInstr', 'stripInstr', 'safetyBlockText', 'uid', 'turnScope', 'turnOf', 
  'toolResultStore', 'toolResultRead', 'pushTurnCard', 'runTool', 'sendGate', 'send', 'sendNow', 'stopTurn', 
  'pushReceipt', 'busyTimer', 'busy', 'DOCK_MIN', 'dockOn', 'floatNow', 'applyDock', 'paintDockBtn', 'setOpen', 
  'isOpen', 'openPanel', 'closePanel', 'BALL', 'xyGet', 'sbW', 'clampXY', 'snapOn', 'snapXY', 'placeBall', 
  'FLOAT_GAP', 'floatX', 'panelSize', 'clampPanelXY', 'paintFloatPos', 'placeFloat', 'clampFloat', 'followBall', 
  'bindBallDrag', 'noteT', 'undoBtn', 'clearUndo', 'offerUndo', 'note', 'mount', 'closeHist', 'paintHist', 'syncHere', 
  ]) g[name] = fwdChat(name);

  /* 工具循环与动作目录住在 chat-tools.js：这一层只留外壳、会话、渲染与发送。
     共享的那一份从这里递过去（域函数先给转发，build 只组装目录、不调用它们；
     写动作注册表仍由那一份自己持有，这里只读它的状态）。 */
  const CHAT_TOOLS = window.AiChatTools.build({
    K_NOTICE, autoRun, TOOL_OUT, READ_DEF, READ_MAX, RESULT_MAX,
    CACHES, SCOPE_TYPE, pageZh: fwdChat('pageZh'), STUDIO_T, VAL_ZH, STD,
    EF, ctxFiles, ctxRefs, cap, num, when, $,
    page: fwdChat('page'), hostCtx: fwdChat('hostCtx'), navItems: fwdChat('navItems'), reg: fwdChat('reg'),
    caps: fwdChat('caps'), usableMap: fwdChat('usableMap'), provFlags: fwdChat('provFlags'),
    DRA: fwdChat('DRA'), needDRA: fwdChat('needDRA'), charRows: fwdChat('charRows'),
    usageStat: fwdChat('usageStat'), domPicks: fwdChat('domPicks'),
    ensureSearchMod: fwdChat('ensureSearchMod'), noteSource: fwdChat('noteSource'),
    searchFail: fwdChat('searchFail'), uiInventory: fwdChat('uiInventory'),
    labelOf: fwdChat('labelOf'), notForAi: fwdChat('notForAi'), findUI: fwdChat('findUI'),
    zoneOf: fwdChat('zoneOf'), riskyOf: fwdChat('riskyOf'), save: fwdChat('save'),
    LOCAL_SRC, fileBytes: fwdChat('fileBytes'), wread: fwdChat('wread'),
    addWatch: fwdChat('addWatch'), probeWatch: fwdChat('probeWatch'),
    localHistory: fwdChat('localHistory'), remoteHistory: fwdChat('remoteHistory'),
    showCards: fwdChat('showCards'), provNow: fwdChat('provNow'), modelNow: fwdChat('modelNow'),
    toolResultRead: fwdChat('toolResultRead'),
    snapOn: fwdChat('snapOn'), note: fwdChat('note'),
    getREG: () => REG,
  });
  Object.assign(g, CHAT_TOOLS, { CHAT_TOOLS });

  /* 逐域建工厂，顺序与拆分前文件里的节序一致（顶层接线在原来那一拍执行）。 */
  Object.assign(g, createChatPage(g));
  Object.assign(g, createChatPrompt(g));
  Object.assign(g, createChatSession(g));
  Object.assign(g, createChatFiles(g));
  Object.assign(g, createChatRefs(g));
  Object.assign(g, createChatRender(g));
  Object.assign(g, createChatWatch(g));
  Object.assign(g, createChatCards(g));
  Object.assign(g, createChatSend(g));
  Object.assign(g, createChatShell(g));
  Object.assign(g, createChatMount(g));

  const { mount, openPanel, closePanel, closeHist, isOpen, send, addFiles,
    canLeave, save, paint, paintHist } = g;

  /* ---------- Esc 收抽屉 ---------- */
  document.addEventListener('keydown', e => {
    /* Esc 关抽屉：与全站 dialog 的关闭判据一致。
       焦点归还交给 setOpen(false) —— 那条路里已经把焦点还给悬浮球（键盘用户不丢）。
       弹窗开着时让位：Confirm / UiDialog 用的是原生 <dialog>，Esc 归它自己 cancel，
       一条 Esc 同时关弹窗 + 关抽屉会让人看不出这一步按到了哪儿。 */
    if (e.key === 'Escape') {
      if (!isOpen()) return;
      if (document.querySelector('dialog[open]')) return;
      /* 一层一层退：历史浮层开着时，第一条 Esc 只收它（与点遮罩同一效果），面板留着。 */
      if (el.histBox && !el.histBox.hidden) { closeHist(); return; }
      closePanel();
    }
  });

  function boot() { if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount, { once: true }); }
  boot();

  window.AiChat = {
    open() { mount(); openPanel(); },
    close() { closePanel(); },
    toggle() { mount(); if (isOpen()) closePanel(); else openPanel(); },
    ask(q) { mount(); openPanel(); return send(q); },
    /* 把已经拿到的文件递给助手（页面里选完素材想让它照图说话时用） */
    attach(list) { mount(); return addFiles(list); },
    /* 清空这一段。**守卫与界面上那颗按钮同一条**（canLeave：正在写 / 有没确认的卡片就不清）——
       页面调这个口时如果不过守卫，就会把正在流式写出的那条回答连字带节点一起抹掉，
       而请求还在跑、还在扣 tokens。守卫写在数据这一头而不是按钮上，两个入口才分不开。 */
    clear() {
      if (!canLeave()) return false;
      setMsgs([]); setActs([]); save(); paint(true); paintHist();
      return true;
    },
    /* 助手能力目录的只读出口：`tests/e2e/actions.cjs` 与 `tests/e2e/editing-assistant.cjs`
       按名字数这两张表（策略表 ACT_META 与「这一页可用哪几条」visibleActs 也一起给），
       页面与探针都从这里读，不许再抄一份动作清单。
       这里只给目录与查询，不单独挂 run：写动作的唯一入口仍然是「用户在卡片上点执行」那道闸。 */
    TOOLS: CHAT_TOOLS.TOOLS, ACTS: CHAT_TOOLS.ACTS,
    ACT_META: CHAT_TOOLS.ACTION_META, visibleActs: CHAT_TOOLS.visibleActs,
  };
}
