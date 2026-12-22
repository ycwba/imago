/* 导演台引擎：原 fragment.html 的内联脚本整体搬进模块，document / window 是页面作用域岛的两份代理。
   这样它可以被 node --check 静态检查；模板在开发期预编译（tools/precompile-vue.cjs），
   运行时没有 new Function，严格 CSP 不需要 unsafe-eval。 */
import { createExport } from './engine/export.js';
import { createGen } from './engine/gen.js';
import { createApply} from './engine/apply.js';
import { createMid} from './engine/mid.js';
import { createFrames} from './engine/frames.js';
import { createStrip } from './engine/strip.js';
import { createTimeline } from './engine/timeline.js';
import { createPlay, playSafe } from './engine/play.js';
import { createEdit } from './engine/edit.js';
import { tlClampZoom } from './tl-scale.js';
import { createMarker } from './tl-markers.js';
import { createVoice} from './engine/voice.js';
import { createBridge} from './engine/bridge.js';
import { createCaptionDomain } from './engine/caption.js';
import { createPanel} from './engine/panel.js';
import { createScript } from './engine/script.js';
import { createSplit } from './engine/split.js';
import { createRender } from './engine/render.js';
import { createApi } from './engine/api.js';
import { createImport } from './engine/import.js';
import { createRef } from './engine/ref.js';
import { createEstimate } from './engine/estimate.js';
import { createShell } from './engine/shell.js';
import { createProjectFile } from './engine/projectfile.js';
import { createSanitize } from './engine/sanitize.js';
import { createMedia } from './engine/media.js';
import { createToolbar } from './engine/toolbar.js';
import { createExportWire } from './engine/exportwire.js';
import { createBoot } from './engine/boot.js';
import { createShots } from './engine/shots.js';
import { parseJsonLoose, round1, pct, num, BOARD_CTX_PROMPT, BOARD_CTX_SHORT } from './util.js';
import { utf8Bytes } from './op-identity.js';

import { scriptTextOf, parseScript, applyScript } from './script.js';
import { cfgOf } from './takes.js';

import { createBoardTools } from './board.js';

import { chainDeps, splitLongShots, chainModelRepick, hasTailFrame, isRunning } from './chain.js';

import { createSplitAssets } from './split-assets.js';

import { createGroups } from './groups.js';

import { createBoardAssets } from './board-assets.js';

import { createBoardVars } from './board-vars.js';
import { shotRefPlanOf, tokenizeRefPrompt, applyProviderRefSyntax } from './ref-plan.js';

import { normalizeFilm, promoteCandidate, demoteShot, normalizeTransition, transitionNameOf, chosenCandOf, deriveTimeline, createClip, clipDurationOf, pos, IMAGE_SEGMENT_SECONDS, MAX_FILM_SECONDS } from './film.js';

export function mount(document, window) {

'use strict';
/* ================================================================
   导演台 · vgenv API（minimax/h3）
   经本地代理 /vgenv/* 转发；密钥由代理注入，页面不接触明文。
================================================================ */
const $ = id => document.getElementById(id);
/* 导出格式表（web/domain/export-formats.js）：页头按钮、export_start 的校验 / 分派 / 文案、
   助手那边 export_start 的枚举都只读这一份。没加载就当场炸 —— 悄悄少画一排导出入口更坏。 */
const ExportFormats = window.ExportFormats;
if (!ExportFormats) throw new Error('导出格式表没加载：web/domain/export-formats.js');

/* ---------- 常量 ---------- */
/* 档位 / 比例 / 格式的中文名表不在这里抄第二份：在 `gen-forms.js` 的 `AdvParams`（工作台与导演台同一份）。 */
const ST_ZH = Wb.ST;   // 状态文案只有 workbench.js 那一份（含各家平台的同义词）
/* 这一页自己的候选状态词只有 draft / creating / queued / running / succeeded / failed / cancelled，
   而轮询拿回来的是平台原话（success / completed / done / processing…）。写回之前先归一化：
   否则「已完成」在这一页会被当成还在跑 —— shotReady、候选排序、缩略图、「选用」按钮全按
   'succeeded' 比，表现就是任务明明做完了，界面还写着生成中（要刷新重拉才对上）。
   判据只有 Api.classifyStatus 一份（它认 registry 的 statusMap）。 */
const canStatus = s => {
  const c = (window.Api && Api.classifyStatus) ? Api.classifyStatus(null, s) : '';
  if (c === 'done') return 'succeeded';
  if (c === 'failed') return /cancel/i.test(String(s || '')) ? 'cancelled' : 'failed';
  if (c === 'queued') return 'queued';
  if (c === 'running') return 'running';
  return String(s || '');      // 判据不在（assetlib 没加载）时原样留着，别把状态改没
};

/* ---------- 工作区（多个短片 + 项目组）---------- */
/* `groups` 是项目组：[{ id, name }]。组名**就是素材组名**（用户已定）——
   同一个组名下的短片，拆分镜建出来的新素材自动落进素材库的那个同名组里。
   老工程读回来时 `groups` 缺失 → 补 `[]`、项目没有 `groupId` → 未分组，
   **零迁移**：现有工程全部落在未分组，行为与今天完全一样。 */
let WS = { projects: [], curId: null, groups: [] };
let proj = null;        // 当前短片
/* 工作区装配完成旗标：boot() 里 `await wsKv.get` → `await DataSync.workspaceFromServer` 之间
   有一整个网络往返的窗口，此时 WS 还是上面那份**空默认值**。关标签/刷新的 flush 与任何顺手
   排上的 scheduleSave 都可能在窗口里跑，写下去的就是「一个工程都没有」——把用户真工作区从
   IndexedDB 与 .data/workspace.json 一起盖掉（「读不出来绝不等于本来就没有」的同一类）。
   所以两份落盘都必须先问这一枚：没装配完就一个字节都不写。 */
let wsLoaded = false;
/* 工作区修订号：任何一处声称改了数据（普通/静默保存请求）就递增；保存成功只清掉
   自己那一版。当前项目快照没变不等于整个工作区没变（非当前工程的改名/删除/回填
   只走静默保存），脏判定认修订号，不认当前项目快照相等。 */
let wsRevision = 0;
let savedRevision = 0;
let saveSeq = 0;
let saveRetryCount = 0;
let saveRetryTimer = null;
const markWsDirty = () => { wsRevision++; return wsRevision; };
let REG = null;         // /registry：API 注册路由（提供商/模型/能力）
let saveTimer = null;
const uid = () => crypto.randomUUID().slice(0, 8);
/* 配置持有者：**候选本身**。「画面」层退役后，一镜下面是一排候选镜头，每条自带描述与配置；
   给到镜头时按当前查看的那条候选算（批量那条路直接递候选，cfgOf 原样返回）。
   读配置一律经它 —— 读镜头身份（id / 名字 / 台词 / 候选表）才问镜头本身。
   ⚠ 老工程 / 半路失败的「再生成一条」可能留下 `candidates: []`：cfgOf 这时给 null，
   右栏 `cfg(sh).model`、型号筛选里的 `cfg(sh).firstFrame` 就会当场抛 TypeError。
   在这里补回一条草稿占位（配置持有者不能没有），一处兜住全站的配置读取。 */
const cfg = x => {
  const c = cfgOf(x, (proj && proj.curCand) || 0);
  if (c) return c;
  if (x && Array.isArray(x.candidates)) {
    const draft = Shots.mkDraftCandidate(x);
    x.candidates.push(draft);
    return draft;
  }
  return null;
};

/* 项目组（分组 / 改名 / 删组 / 归组 / 树）—— 判据全在 web/director/groups.js，
   engine 只调用。组名即素材组名（见那个模块开头的说明）。 */
const Groups = createGroups({ nameKey: window.nameKey, uid });

/* 拆分镜的「新素材」落盘：建档 + 占位符 —— 判据全在 web/director/board-assets.js，engine 只调用。
   ① 建档：写进素材库，组名 = 当前短片所在的项目组名（组名即素材组名，见 groups.js）。
      判据复用 `Chars.Lib.save`（同类型 + 同名 = 同一条），不另写一份写库。
   ② 占位符：素材刚建档时**还没有图**，所以提示词里先写 `@待建:小雅`（占位），
      出图之后再换成 `@小雅`（真名）并把图挂成参考图。
      这样「这一镜该引用谁」在出图前就是看得见的，出图后自动补上。
   返回 { saved, failed, group, why }：saved 是建成的那些（带库里的那条），
   failed 是没建成的与原因（照实报，不静默丢）。 */
const PENDING_PREFIX = '待建';
const BoardAssets = createBoardAssets({
  nameKey: window.nameKey, MIN_REPEAT: 2, PREFIX: PENDING_PREFIX,
});

/* 「项目引用规则」：**Skill 正文里的变量占位符**该填什么（`{what}` `{cast}` `{board}` …）。
   判据全在 web/director/board-vars.js；engine 只调用。
   变量填料用公共层 `window.TplVars.fill`（那一份填法只有一处）。 */
const BoardVars = createBoardVars({
  nameKey: window.nameKey,
  kindZhOf: x => (window.Chars && Chars.LIB_KINDS) ? (Chars.LIB_KINDS[Chars.libKindOf(x)] || '') : '',
});
/* 把一份 Skill 正文里的变量按这一次的料填上。
   **填不上的原样留着**（`TplVars.fill` 的规矩）—— AI 看到 `{cast}` 三个字也知道那是要它自己补的位子，
   比留一段空强。 */
function fillSkillVars(tpl, vals) {
  return (window.TplVars && TplVars.fill) ? TplVars.fill(tpl, vals) : String(tpl || '');
}

/* 镜头与候选工厂域（engine/shots.js）：候选占位字段 / 新镜头 / 本镜时长 / 选用入口
   搬进模块，这里只留接线。proj 走访问器；resolvedModel 是 Panel 的解构结果，
   建包时还没值，包成箭头避开 TDZ。 */
const Shots = createShots({
  projOf: () => proj, uid,
}, document, window);
const {
  allShots, curScene, curShot, ensureFilm, filmClipName, fmtDur, forgetCurCandOf, mkCandidateBase,
  mkDraftCandidate, mkImportedCandidate, newShot, restoreCurCandOf, setSelectedCandidate,
  shotDur, shotDurText, shotReady, trackCurCandOf,
} = Shots;

/* ---------- 持久化（IndexedDB）----------
   开库、缺仓库补建、连接复用全在 web/ui/ui.js 的 Kv 里（本页以前自己写过一份最完整的，
   现在设置页 / 资产库页 / 保存落点用的是同一份）。库/表名也不在这里抄：
   Kv.at('ws') = 导演台工作区与本地视频。 */
const wsKv = Kv.at('ws');
/* ---------- 撤销 / 重做（**只追加的操作日志 + 当前状态指针**）----------
   历史是一条**只追加**的日志：每做一次编辑就往末尾记一条（带那一刻的完整快照）。
   「现在是哪一版」由一个**指针**说 —— 回退**不删任何记录**，只在日志末尾追一条
   「回退到「xxx」」并把指针指回那条记录的状态。于是：
     · 所有记录**始终可见**（干过什么全在日志里，审计可查，不会因为回退而消失）；
     · 回退几次就多几条「回退到 …」的记录 —— 日志就是一本流水账，不是一条被剪短的线；
     · 从旧状态再改一版也不抹掉后面的记录（新记录追加在末尾，指针跟到末尾）。
   上限仍是 30 条 / 24 MB：超了从**最旧**的一头丢（丢的是最老的那几条编辑记录）。 */
let historySeq = 1;
let historyBytes = 0;
/* 起点：还没编辑过之前的那一版状态（指针 = -1 时生效）。 */
let historyBase = '';
/* 日志本体：`{ id, at, label, json, kind: 'edit'|'rollback'|'redo', target }` —— 只 push，不 splice 中间。 */
const historyLog = [];
/* 当前生效状态在日志里的下标；-1 = 起点（historyBase）。 */
let historyCursor = -1;
/* 这一次编辑叫什么：beginEdit 先记下名字，落盘时再定稿（见 historyCommit）。 */
let pendingEdit = null;
/* 给桥与面板读的**视图**：undoStack = 指针之前那几条记录的状态，redoStack = 指针之后那几条。
   「这一步叫什么」不从这里读 —— 日志条目自己带 label，面板与桥直接看 historyLog。 */
const undoStack = [], redoStack = [];
let lastSavedJson = '';
/* 快照是整份工作区 JSON（含内联图片），必须限总量：以前无上限保留 50 份，大工程会吃掉上百 MB 内存。
   **两档上限都不在界面上**（README 与项目介绍曾写「最多 50 步」，实际是 30 步 / 24 MB），
   所以撤销时突然「没有可撤销的操作」时用户不会知道是触了步数还是触了内存 ——
   那一瞬看起来就像坏了。工具条上常驻一句「撤销 N/30」，耗尽时说清是哪一档顶到了。 */
const UNDO_MAX_BYTES = 24 * 1024 * 1024, UNDO_MAX_COUNT = 30;
/* 「为什么存不下」—— 记一步的两处早退各有一个原因，耗尽时照实报出去。
   判据与 historyCommit 同一处，不在这里重算。 */
let undoSkipWhy = '';
/* 历史条目按稳定 id + parentId 寻址：撤销沿父链走，撤销后新编辑挂在当前条目下，
   旧分支留在日志里可见、但撤销不会再穿越它。回退/重做是流水记录，不带状态、
   不占状态配额；指针永远按 id 找回，不按下标猜（淘汰前移后下标会错位）。 */
const redoIds = [];
const historyById = id => historyLog.find(e => e.id === id) || null;
const historyCur = () => (historyCursor >= 0 ? historyLog[historyCursor] : null);
function historyStateOf(entry) {
  if (!entry) return historyBase;
  if (entry.kind === 'edit') return entry.json;
  const t = entry.target != null ? historyById(entry.target) : null;
  return t ? t.json : historyBase;
}
function historyStateAt(i) {
  if (i == null || i < 0) return historyBase;
  return historyStateOf(historyLog[i]);
}
/* 字节账现算：只数编辑条目的唯一状态串 + 起点，流水不计、共享串不重复计。 */
function historyRecount() {
  const seen = new Set();
  let n = 0;
  if (historyBase) { seen.add(historyBase); n += utf8Bytes(historyBase); }
  for (const e of historyLog) {
    if (e.kind !== 'edit' || !e.json || seen.has(e.json)) continue;
    seen.add(e.json);
    n += utf8Bytes(e.json);
  }
  historyBytes = n;
  return n;
}
const historyEditCount = () => historyLog.reduce((n, e) => n + (e.kind === 'edit' ? 1 : 0), 0);
/* 当前条目的祖先链（不含自己、含起点标记 null），撤销步数与视图都从它派生。 */
function historyAncestors() {
  const out = [];
  let e = historyCur();
  const guard = new Set();
  while (e && e.parentId != null && !guard.has(e.id)) {
    guard.add(e.id);
    const parent = historyById(e.parentId);
    if (!parent) break;
    out.push(parent);
    e = parent;
  }
  if (historyCur()) out.push(null);   // 起点那一版也是一步
  return out;
}
function historySync() {
  undoStack.length = 0; redoStack.length = 0;
  for (const a of historyAncestors().reverse()) undoStack.push(a ? a.json : historyBase);
  for (const id of redoIds) {
    const e = historyById(id);
    if (e) redoStack.push(e.json);
  }
  try {
    const box = document.getElementById('editLeft');
    if (box && !box.hidden) renderEditLeft(box);
  } catch (e) { /* 面板画不出来不挡历史本身 */ }
  try { Timeline.paintTimelineTools(); } catch (e) { /* 同上，不挡历史本身 */ }
}
/* 追一条记录。编辑条目挂到当前条目之下（parentId），指针跟到它；
   流水条目只留痕，指针不动。 */
function historyAppend(label, json, kind, target) {
  const cur = historyCur();
  const e = { id: historySeq++, at: Date.now(), label: label || '编辑',
    json: kind && kind !== 'edit' ? '' : (json || ''),
    kind: kind || 'edit', target: target == null ? null : target,
    parentId: kind && kind !== 'edit' ? null : (cur ? cur.id : null) };
  historyLog.push(e);
  if (e.kind === 'edit') {
    redoIds.length = 0;              // 新编辑之后旧重做分支作废
    historyCursor = historyLog.length - 1;
  }
  historyEvict();
  return e;
}
function historyTooBig(json) {
  if (utf8Bytes(json) <= UNDO_MAX_BYTES / 2) return false;
  undoSkipWhy = '这一份工作区太大（' + window.fmtBytes(utf8Bytes(json)) + '，超过单份上限 '
    + window.fmtBytes(UNDO_MAX_BYTES / 2) + '）';
  return true;
}
/* 记一步编辑：把「刚开始那一步」定稿；走的是纯保存那一路就追加一条新的。
   无净变化（定稿状态与父状态相同）不入历史，不留空撤销步。 */
function historyCommit(label, at, known) {
  const json = known || snapOf();
  if (!json) return false;
  if (historyTooBig(json)) {
    const cur0 = historyCur();
    if (cur0 && cur0.pending) {   // 压不进去就把占位条目摘掉，不留半条
      historyLog.splice(historyCursor, 1);
      historyCursor = cur0.parentId != null ? historyLog.findIndex(e => e.id === cur0.parentId) : -1;
      pendingEdit = null;
      historyRecount(); historySync();
    }
    return false;
  }
  const cur = historyCur();
  if (cur && cur.pending) {
    const parent = cur.parentId != null ? historyById(cur.parentId) : null;
    const parentJson = parent ? parent.json : historyBase;
    if (json === parentJson) {
      historyLog.splice(historyCursor, 1);
      historyCursor = parent ? historyLog.indexOf(parent) : -1;
      historyRecount(); historySync();
      return true;
    }
    cur.json = json;
    cur.pending = false;
    if (at) cur.at = at;
    if (label) cur.label = label;
    historyEvict();
    historySync();
    return true;
  }
  if (cur && cur.json === json) { historySync(); return true; }
  if (!cur && json === historyBase) { historySync(); return true; }
  historyAppend(label || '编辑', json, 'edit', null);
  historySync();
  return true;
}
/* 上限两档：超了丢最旧的编辑条目（流水不占配额、只留最近 60 条）。
   丢祖先时把它的状态交给起点、子条目改挂起点，撤销链不断；
   当前条目永不丢，指针按 id 找回。 */
function historyEvict() {
  const curId = historyCur() ? historyCur().id : null;
  let evictWhy = '';
  historyRecount();
  while (historyEditCount() > UNDO_MAX_COUNT || historyBytes > UNDO_MAX_BYTES) {
    const idx = historyLog.findIndex(e => e.kind === 'edit' && e.id !== curId && !e.pending);
    if (idx < 0) break;
    if (historyEditCount() <= 1) break;
    evictWhy = historyEditCount() > UNDO_MAX_COUNT
      ? '撤销已用满上限（' + UNDO_MAX_COUNT + ' 步）'
      : '撤销内存已用满（' + window.fmtBytes(UNDO_MAX_BYTES) + '）';
    const old = historyLog[idx];
    historyBase = old.json || historyBase;
    for (const e of historyLog) if (e.parentId === old.id) e.parentId = null;
    const ri = redoIds.indexOf(old.id);
    if (ri >= 0) redoIds.splice(ri, 1);
    historyLog.splice(idx, 1);
    historyRecount();
  }
  /* 流水封顶：只留最近 60 条，免得回退记录无限长。 */
  let flow = historyLog.filter(e => e.kind !== 'edit').length;
  for (let i = 0; flow > 60 && i < historyLog.length; i++) {
    if (historyLog[i].kind !== 'edit') { historyLog.splice(i, 1); i--; flow--; }
  }
  historyCursor = curId != null ? historyLog.findIndex(e => e.id === curId) : -1;
  historyRecount();
  if (evictWhy) undoSkipWhy = evictWhy;
}
/* 把「还没定稿」的那一步按此刻的状态定下来；与定稿路径共用同一道大小闸。 */
function historyFinalizePending() {
  const cur = historyCur();
  if (!cur || !cur.pending) return '';
  const json = snapOf();
  if (!json) return '';
  if (historyTooBig(json)) return '';
  const parent = cur.parentId != null ? historyById(cur.parentId) : null;
  if (json === (parent ? parent.json : historyBase)) {
    historyLog.splice(historyCursor, 1);
    historyCursor = parent ? historyLog.indexOf(parent) : -1;
    pendingEdit = null;
    historyRecount();
    return json;
  }
  cur.json = json;
  cur.pending = false;
  historyEvict();
  return json;
}
function historyNewestLabel() {
  for (let i = historyLog.length - 1; i >= 0; i--) {
    if (historyLog[i].kind === 'edit') return historyLog[i].label;
  }
  const e = historyLog[historyLog.length - 1];
  return e ? e.label : '';
}
function beginEdit(label) {
  const finalized = historyFinalizePending();
  const before = finalized || snapOf();
  if (!before) { pendingEdit = null; return; }
  if (historyTooBig(before)) { pendingEdit = null; return; }
  if (!historyBase) historyBase = before;
  pendingEdit = { label: label || '编辑', at: Date.now(), before: before };
  const e = historyAppend(label || '编辑', before, 'edit', null);
  e.pending = true;
  historySync();
}
/* 指针挪到目标条目（下标只作入口，内部按 id 定位），并追加一条流水留痕。
   opts.redoId：撤销时把被退掉的条目压进重做链；重做时从链上摘掉。 */
function historyGoTo(i, kind, verb, opts) {
  settlePendingEdit(historyFinalizePending());
  const o = opts || {};
  let target = null;
  if (i >= 0) {
    const raw = historyLog[Math.min(historyLog.length - 1, i)];
    if (!raw) return false;
    target = raw.kind === 'edit' ? raw : (raw.target != null ? historyById(raw.target) : null);
    if (raw.kind !== 'edit' && raw.target != null && !target) return false;
  }
  const want = target ? target.json : historyBase;
  if (!want || !restoreSnap(want)) return false;
  const label = (verb || '回退到') + '「' + (target ? target.label : '起点')
    + '」' + (target ? '（' + window.fmtHM(target.at) + '）' : '');
  historyAppend(label, '', kind || 'rollback', target ? target.id : null);
  historyCursor = target ? historyLog.findIndex(e => e.id === target.id) : -1;
  if (o.pushRedo != null) redoIds.push(o.pushRedo);
  if (o.popRedo) redoIds.pop();
  if (o.clearRedo) redoIds.length = 0;
  historySync();
  return true;
}
// 快照剔除轮询的瞬态字段（进度/排队位置），避免自动轮询污染撤销栈
function snapOf() {
  /* 游标不进快照。`curScene` / `curShot` / `curCand` 是「我现在在看哪一个」，
     不是「作品是什么」—— 以前它们被一起序列化，于是点6 次候选缩略图比较效果，
     再撤销，第一下退回去的是「我刚才在看第 2 条候选」，真正的编辑还排在后面。
     而撤销上限只有 30 步，翻看几次就能把真正的改动挤出栈。
     剔掉它们之后，「翻看」不再消耗撤销次数；撤销回去时视口停在当前这一镜
     （restoreSnap 进门先把三个游标按**身份**记一份、恢复完再放回去 —— 快照里没有
     这三个键，靠 sanitize 兜底会把视口甩回第一场第一镜）。
     **只序列化当前项目**：多项目工程里整个工作区可能有几十 MB，
     每 500ms / 每一刀都 stringify 全部项目是主线程卡顿的主要来源；
     撤销只需要恢复正在改的那一个项目（切项目会换 curId，恢复时跟着切回去）。 */
  /* 编辑视图状态（剪辑针、播放头）不进快照：剪辑态自己的视图状态由 Timeline 持有，
     撤销恢复的是作品内容，不恢复「你刚才看到哪一秒」。 */
  if (!proj) return '';
  /* `groups` 一起进快照：项目组是一次编辑（建组 / 归组 / 删组），
     不进快照的话撤销撤不回去 —— 那条组关系就再也回不来了。 */
  return JSON.stringify({ curId: WS.curId, project: proj, roles: WS.roles, groups: WS.groups },
    (k, v) => (k === 'progress' || k === 'queue_position'
      /* `_mirrorAnnounced` 是「这一条已经投过自动镜像」的纯内存标记（现在改放 WeakSet，
         这里再挡一次旧工程里残留的那一枚）：它进了快照就会随撤销恢复来回翻转，
         而且多一份与作品无关的字段。 */
      || k === '_mirrorAnnounced'
      || k === 'curScene' || k === 'curShot' || k === 'curCand') ? undefined : v);
}
function restoreSnap(json) {
  const backup = { projects: WS.projects, curId: WS.curId, roles: WS.roles, groups: WS.groups, proj };
  try {
    /* 视口先按**身份**记一份（场景 id / 镜头 id / 候选 vid，不是下标）：快照剔掉了
       curScene / curShot / curCand 三个游标，sanitize 只能把缺失的游标兜到 0 ——
       那会把撤销 / 重做变成「整页跳回第一场第一镜」。恢复完按身份找回当前看着的那一镜；
       快照里已经没有它（撤销的正是「新建镜头」这一步）就退到合法范围的第一格。 */
    const vp = (() => {
      try {
        const sc0 = (proj.scenes || [])[proj.curScene] || null;
        const sh0 = sc0 ? (sc0.shots || [])[proj.curShot] || null : null;
        const c0 = sh0 ? (sh0.candidates || [])[proj.curCand] || null : null;
        return { sc: sc0 ? sc0.id : null, sh: sh0 ? sh0.id : null, cd: c0 ? c0.vid : null };
      } catch (e) { return { sc: null, sh: null, cd: null }; }
    })();
    const ws = JSON.parse(json);
    if (!ws || (!(ws.project && ws.project.id) && !Array.isArray(ws.projects))) throw new Error('快照形状不对');
    /* 先在副本上装配：projects 数组换新引用，原数组留作回滚。 */
    WS.projects = WS.projects.slice();
    if (ws && ws.project && ws.project.id) {
      const at = WS.projects.findIndex(p => p && p.id === ws.project.id);
      if (at >= 0) WS.projects[at] = ws.project; else WS.projects.unshift(ws.project);
      WS.curId = ws.curId || ws.project.id;
      if (Array.isArray(ws.roles)) WS.roles = ws.roles;
      if (Array.isArray(ws.groups)) WS.groups = ws.groups;
    } else if (ws && Array.isArray(ws.projects)) {
      /* 老快照（只在内存里，不会持久化；保留这条兼容分支不至于让升级瞬间的 undo 抛错） */
      WS.projects = ws.projects; WS.curId = ws.curId;
    }
    proj = WS.projects.find(p => p.id === WS.curId) || WS.projects[0];
    sanitize();
    /* 视口放回用户刚才看着的那一镜（见函数开头 vp 那一段）；必须在 renderAll 之前，
       不然 sanitize 兜到 0 的那一份先画出来，页面闪一下第一镜。 */
    proj.curScene = Math.max(0, (proj.scenes || []).findIndex(s => s && s.id === vp.sc));
    const scNow = (proj.scenes || [])[proj.curScene];
    if (scNow) proj.curShot = Math.max(0, (scNow.shots || []).findIndex(x => x && x.id === vp.sh));
    const shNow = scNow ? (scNow.shots || [])[proj.curShot] : null;
    if (shNow && Array.isArray(shNow.candidates) && shNow.candidates.length) {
      proj.curCand = Math.max(0, shNow.candidates.findIndex(x => x && x.vid === vp.cd));
      trackCurCandOf(shNow);                  // 游标跟 vid 记一份（见 shots.js 的 curVidByShot）
    }
    renderAll();
    /* renderMid 末尾会 scheduleSave；撤销/重做本身就是「回到已存状态」，
       不能让这次重画顺手把 redoStack 清掉（那会让「撤销一步再重做」直接没有反应）。 */
    clearTimeout(saveTimer); saveTimer = null;
    /* 恢复就是一个**结算点**：手里那一步（名字 + 「改动前」的那一份）到这儿已经没有意义了 ——
       留着的话，恢复之后飘出来的那一次保存会把**上一步**的名字盖在一个新状态上
       （日志末尾冒出一条念着旧名字的记录，指针还跟着它跑了）。 */
    pendingEdit = null; saveLabelNext = ''; saveQuietRound = true;
    const snap = snapOf();
    const wsRec = { projects: WS.projects, curId: WS.curId, roles: WS.roles, groups: WS.groups, ts: Date.now() };
    const rev = markWsDirty();
    const seq = ++saveSeq;
    try { $('saveState').textContent = '保存中…'; } catch (e) { /* 节点不在只丢提示 */ }
    Promise.resolve(wsKv.put('workspace', wsRec)).then(() => {
      if (seq !== saveSeq) return;   // 已有更新的一趟保存，旧结果不许盖状态
      lastSavedJson = snap;
      if (rev >= savedRevision) savedRevision = rev;
      saveRetryCount = 0;
      try { $('saveState').textContent = wsRevision === savedRevision ? '已保存到本地' : '保存中…'; } catch (e) { /* 同上 */ }
    }).catch(e => {
      if (seq !== saveSeq) return;
      try { $('saveState').textContent = '保存失败'; } catch (e2) { /* 同上 */ }
      setStatus('<span class="err">本地保存失败：' + errText(e) + '（撤销已生效，但还没落盘）</span>');
      armSaveRetry();
    });
    /* 撤销 / 重做也是一次落盘：数据文件要跟上同一份状态。以前这里只写 IndexedDB，
       `.data/workspace.json` 还停在退之前那一版 —— 本地看着退干净了，刷新或从数据文件
       恢复时旧配置又回来（助手「一句话退回整批」退了个寂寞）。和普通保存同一条镜像出口。 */
    if (window.DataSync) {
      try { window.DataSync.mirrorWs(JSON.stringify({ v: 1, data: wsRec, ts: wsRec.ts })); } catch { /* 镜像尽力而为，本机 IndexedDB 那一份才算数 */ }
    }
    return true;
  } catch (e) {
    /* 恢复失败原样回滚：内存回到恢复前那一份，不留半恢复状态。 */
    WS.projects = backup.projects; WS.curId = backup.curId;
    WS.roles = backup.roles; WS.groups = backup.groups; proj = backup.proj;
    try { renderAll(); } catch (e2) { /* 回滚重画失败也不掩盖恢复失败本身 */ }
    return false;
  }
}
/* 手里这一步「叫什么」：beginEdit 记过名的用它的名，只走 scheduleSave('<名字>') 的那一句算。
   空串 = 没有任何人报过「这一步做了什么」—— 那多半是重画顺手补的字段（画幅组合、
   时长按型号收正、参数默认值、镜像旗标），不是用户的一次编辑。
   日志里每一条都要说清做了什么，所以没名字的那一份**不进日志**（字节照旧落盘）。 */
function editLabelInFlight() { return pendingEdit ? pendingEdit.label : (saveLabelNext || ''); }
/* 500ms 合并窗口还没到期的那份改动，先结算成一步可撤销的编辑。
   scheduleSave 的定时器到期才把「改动前」压进撤销栈 —— 窗口没到就撤销，
   栈顶要么是空的（回一句「可撤销的已经用完了」的假话），要么是**更早那一步**
   （一次撤销把刚输入的内容整段丢掉、还额外退掉一步更早的编辑）。
   轮询那一轮的静默保存（saveQuietRound）不算用户编辑，不结算。 */
/* `known`：定稿那一步刚 snapOf 过的同状态快照，直接接住，不再重串一次。 */
function settlePendingEdit(known) {
  try {
    if (!lastSavedJson || saveQuietRound) return;
    const curSnap = known || snapOf();
    if (curSnap === lastSavedJson) { pendingEdit = null; saveLabelNext = ''; return; }
    const label = editLabelInFlight();
    /* 叫不出名字的变化不进日志（见 editLabelInFlight）：但也不能就当没发生 ——
       重新排一次静默保存，把这几行字节落下去。 */
    if (!label) { scheduleSaveQuiet(); return; }
    if (historyCommit(label, pendingEdit ? pendingEdit.at : Date.now(), curSnap)) { pendingEdit = null; saveLabelNext = ''; }
  } catch (e) { /* 结算失败不拦撤销本身，按普通路径走 */ }
}
/* 撤销一步 = **指针往前挪一条**，并在日志末尾追一条「回退到 xxx」。
   不删任何记录：回退本身也是一次「发生过的事」，日志里留痕（用户点名）。
   指针前面什么都没了（指针 = -1，生效的是起点那版）就是「没有可撤销的操作」。 */
function undo() {
  settlePendingEdit(historyFinalizePending());
  const cur = historyCur();
  if (!cur) {
    setStatus('没有可撤销的操作' + (undoSkipWhy ? '（' + undoSkipWhy + '）' : ''));
    return;
  }
  undoSkipWhy = '';
  const parentIdx = cur.parentId != null ? historyLog.findIndex(e => e.id === cur.parentId) : -1;
  if (!historyGoTo(parentIdx, 'rollback', '回退到', { pushRedo: cur.id })) {
    setStatus('<span class="err">撤销失败：这份快照没能恢复，工作区保持原样</span>');
    return;
  }
  setStatus('<span class="ok">✓ 已撤销（Ctrl/⌘+Shift+Z 重做）</span>');
}
function redo() {
  settlePendingEdit(historyFinalizePending());
  const nextId = redoIds[redoIds.length - 1];
  const next = nextId != null ? historyById(nextId) : null;
  const cur = historyCur();
  if (!next || (next.parentId || null) !== (cur ? cur.id : null)) {
    redoIds.length = 0;
    setStatus('没有可重做的操作');
    return;
  }
  if (!historyGoTo(historyLog.indexOf(next), 'redo', '重做到', { popRedo: true })) {
    setStatus('<span class="err">重做失败：这份快照没能恢复，工作区保持原样</span>');
    return;
  }
  setStatus('<span class="ok">✓ 已重做</span>');
}
/* 必要快捷键（「必要快捷键清单」唯一口径）：导演台在前台时
   Ctrl/⌘+Z 撤销、Ctrl/⌘+Shift+Z 与 Ctrl/⌘+Y 重做。输入框 / 文本域 / 下拉 /
   contentEditable 聚焦时不劫持，撤销归输入框自身。 */
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const act = window.__spaActivity;
  if (act && act.visible && !act.visible('director.html')) return;
  const t = e.target;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''))) return;
  const k = String(e.key || '').toLowerCase();
  if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
  else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
});

/* 候选时长（镜头行 / 总时长 / 各域共用的退路）：候选自带时长优先，退镜头声明，再退 5 秒。 */
const candDur = (c, sh) => Math.max(0.1, Number(c && c.duration) || Number(c && c.dur)
  || Number(sh && cfg(sh).dur) || 5);
/* 按镜头 + 候选 id 找候选（切片流水线解地址用）：先按 vid，退回选用那条。 */
const tlCandidateOf = (sh, candId) =>
  ((sh && sh.candidates) || []).find(c => c.vid === candId) || ((sh && sh.candidates) || []).find(c => c.vid === sh.selId) || null;

/* Frames域（engine/frames.js）：这一段（501-1109）搬进模块，这里只留访问器包与一条解构。
   接线放回区间原位，是让这一层其余代码读到的名字顺序不变；E 里每一位都包成箭头，
   因为建包时后面的 const 还没初始化，直接引用会撞 TDZ（临时死区）。 */
const Frames = createFrames({
  REGOf: () => REG,
  allShots: (...a) => allShots(...a),
  tlCandidateOf: (...a) => tlCandidateOf(...a),
  scheduleSave: (...a) => scheduleSave(...a),
  assetStoreId: (...a) => assetStoreId(...a),
  sameAssetSpace: (...a) => sameAssetSpace(...a),
  freshUrl: (...a) => freshUrl(...a),
  healStaleUrls: (...a) => healStaleUrls(...a),
  mediaSrc: (...a) => Api.mediaSrc(...a),
  /* 退避到点那一次只把胶片格重新问一遍帧（不重画整板）：箭头递进，建包时 Timeline 还没初始化。 */
  stripRepaint: () => Timeline.stripRefresh(),
}, document, window);
const {
  sliceForgetFail,
  tlClipSrc,
} = Frames;

/* 成片那一轨的缩放：一个标量（tl-scale.js 的 0.25–16 倍），落本机 —— 换镜头、剪一刀都不重置。
   `tl-scale.js` 是唯一换算口，这里只存「现在是几倍」。 */
let tlZoom = (() => {
  const v = Number(window.LS && window.LS.get('dir_tl_zoom'));
  return Number.isFinite(v) && v > 0 ? v : 1;
})();

/* Strip域（engine/strip.js）：块里面画什么 —— 画面段的胶片格、配音段的波形与文字。
   帧解码不在这边：`Frames` 那条流水线出图，这里只算采样点再把回来的图贴进格子。 */
const Strip = createStrip({
  getZoom: () => tlZoom,
  ensureFrames: (...a) => Frames.ensureFrames(...a),
  framePeek: (...a) => Frames.framePeek(...a),
  mediaSrc: (...a) => Api.mediaSrc(...a),
  icon: (n, s) => window.icon(n, s),
  esc: s => window.esc(s),
}, document, window);

/* Timeline域（engine/timeline.js）：时间线板整块 —— 工具栏 / 刻度尺 / 标记条 / 轨道与块 /
   连接点与转场浮层 / 播放头与吸附线 / 缩放与滚动。它只管画与视口操作；
   块上的手势在 engine/edit.js，播放推进在 engine/play.js，帧与波形在 engine/strip.js。 */
const Timeline = createTimeline({
  filmOf: () => ensureFilm(),
  icon: (n, s) => window.icon(n, s),
  esc: s => window.esc(s),
  fmtClock: (...a) => Wb.fmtClock(...a),
  getZoom: () => tlZoom,
  setZoom: v => { tlZoom = tlClampZoom(Number(v) || 1); if (window.LS) window.LS.set('dir_tl_zoom', String(tlZoom)); },
  setStatus: (...a) => setStatus(...a),
  beginEdit: (...a) => beginEdit(...a),
  filmEdited: (...a) => filmEdited(...a),
  scheduleSaveQuiet: () => scheduleSaveQuiet(),
  transitionSet: (...a) => transitionSet(...a),
  patchFilm: (...a) => Edit.patch(...a),
  toolAction: (...a) => toolAction(...a),
  strip: Strip,
  /* 工具条播放/暂停那颗的换面真值（Play 在这之后才建，必须是箭头） */
  playStateOf: () => Play.playing,
  seekRequest: (...a) => Play.seek(...a),
  /* 板上的手势在 Edit 域：重画之后把选中态与浮层接回去；工具条那排的状态也从 Edit 现读。 */
  onBoardRender: () => Edit.onBoardRender(),
  toolState: () => Edit.toolState(),
  /* 工具条那枚撤销读数的真值：可撤销几步 / 上限几步 / 为什么存不下（单份太大或顶到上限）。 */
  undoStateOf: () => ({ n: undoStack.length, max: UNDO_MAX_COUNT, why: undoSkipWhy }),
  dblClickEmpty: t => Edit.addSegmentAt(t),
  /* 缩放落定 = 用户明确的重试信号：取帧退避放行一次（frames.js 的表）。 */
  sliceForgetFail: () => Frames.sliceForgetFail(),
  /* 插针落位 → 右栏「落在哪」那一行跟着换。Voice 在 Timeline 之后才建，
     这一位必须是箭头（建包时直接引用会撞 TDZ）。 */
  onPlayhead: () => Voice.paintVoicePos(),
}, document, window);

/* Play域（engine/play.js）：单调主时钟 + 单一预览面 + 配音对齐 + 转场层。
   它只读 film；播放头位置经 `Timeline.playbackStart / playbackSync / playbackStop`
   三条出口回到板上（那些名字在这里还只是箭头，第一次真正调用时早已初始化）。 */
const Play = createPlay({
  filmNow: () => ensureFilm(),
  icon: (n, s) => window.icon(n, s),
  esc: s => window.esc(s),
  fmtClock: (...a) => Wb.fmtClock(...a),
  mediaSrc: (...a) => Api.mediaSrc(...a),
  Timeline,
  bindPbFull: (...a) => bindPbFull(...a),
  pbBarHTML: (...a) => pbBarHTML(...a),
  updateArBadge: (...a) => updateArBadge(...a),
  setStatus: (...a) => setStatus(...a),
}, document, window);
/* Edit域（engine/edit.js）：块上的手势与工具条动作 —— 只改 `proj.film`，几何一律问 Timeline。
   它在 Play 之后建：`Play` 与 `Timeline` 都要按对象引用递进去（拖完一下要不要暂停、
   切开之后针落在哪一秒），而它自己只提供函数，不在初始化时读那两份的状态。 */
const Edit = createEdit({
  filmOf: () => ensureFilm(),
  icon: (n, s) => window.icon(n, s),
  esc: s => window.esc(s),
  setStatus: (...a) => setStatus(...a),
  beginEdit: (...a) => beginEdit(...a),
  filmEdited: (...a) => filmEdited(...a),
  scheduleSaveQuiet: () => scheduleSaveQuiet(),
  Timeline,
  Play,
  addMarkerAt: (...a) => addMarkerAt(...a),
  shotLines: () => allShots().map(sh => ({ id: sh.id, name: sh.name, line: sh.line, who: sh.lineWho })),
  /* 焦点变了 → 右栏那张卡（哪一档亮、卡上那几个数）跟着换。Voice 在 Edit 之后才建，
     所以这一位必须是箭头：建包时直接引用会撞 TDZ。 */
  onFocus: () => Voice.paintVcCard(),
  sliceForgetFail: () => Frames.sliceForgetFail(),
}, document, window);
/* 「手上正拖着一块」的判据只有一处该问：拖的那一层自己（Edit 域的手势）。
   中栏每 3 秒那一次重建要问的是「现在能不能重画」。 */
const dragBusy = () => Edit.dragBusy();

/* ============================================================================
   LLM 辅助：「一键分镜」那一路要的两个助手（宽松 JSON 解析 + 共用约束）。
   约定不变：LLM 只输出 JSON → 本地校验夹取 → 人确认（PromptReview）→ 应用。
   ========================================================================== */

/* 两条共用约束：只回 JSON、别解释 —— 混在多条提示词里最容易丢，所以抽出来放在最前面 */
const TL_SYS_COMMON = '你是专业视频剪辑师。只返回 JSON，不要任何解释或代码块标记。时间单位为秒，数值保留一位小数。';
/* 「贴剧本，一键拆分镜」的指令：取法只有一份（TextAI.prompt('split') = 用户改过的，没有就用 TextAI.DEF.split）。
   以前这里写的是 `localStorage.getItem('sk_polish_split') || TextAI.DEF.split` —— 绕过了 prompt()，
   于是「这条指令不许反问」（NO_ASK 里有 split）这一条保护对它不生效。 */
const splitSysOf = () => TextAI.prompt('split');


/* Script域（engine/script.js）：AI 分镜的时长口径（型号声明区间 / 给 AI 的约束 / 逐镜夹回）
   搬进模块，这里只留接线。E 里两位都包成箭头：shotModels / videoPlanOf 是 Panel 的解构结果，
   建包时还没初始化，直接引用会撞 TDZ。 */
const Script = createScript({
  shotModels: (...a) => shotModels(...a),
  videoPlanOf: (...a) => videoPlanOf(...a),
}, document, window);
const {
  boardDurNote,
  clampNote,
  clampShotDurations,
  durWritable,
  setShotDur,
} = Script;
/* Split域（engine/split.js）：接续生成（尾帧当首帧）与拆分镜前「这次带哪些素材进来」那一整段
   搬进模块，这里只留接线。E 里那四位是 Panel 的解构结果（右栏建包之后才有值），包成箭头避开 TDZ；
   其余几位在建包这一刻都已就绪，直接递。 */
const Split = createSplit({
  cfg,
  PENDING_PREFIX, allShots, assetToDataURL: (...a) => assetToDataURL(...a), clampShotDurations, durWritable,
  feedScenePics: (...a) => feedScenePics(...a), freshUrl: (...a) => freshUrl(...a),
  newShot, removeShot: (...a) => removeShot(...a), setShotDur, uid,
  addLibPicToShot: (...a) => addLibPicToShot(...a), libPicChoices: (...a) => libPicChoices(...a),
  /* Panel 的解构结果，包成箭头避 TDZ：拆分镜 / 改稿落盘挂图（有闸的那套）走它。 */
  bindShotPics: (...a) => bindShotPics(...a),
  resolvedModel: (...a) => resolvedModel(...a), shotModels: (...a) => shotModels(...a),
}, document, window);
const {
  SplitAssets, applyBoardFull, boardListText, boardFullItemsOf,
  chainModelList, chainModelWhy, chainWaitWhy, ensureChainModel, resolveChainFrame, snapBoard,
  setModelPool,
} = Split;

/* Apply域（engine/apply.js）：AI 拆分镜与改稿的落盘（新素材建档 + `@待建:` 占位符 + 分镜写入）
   搬进模块，这里只留访问器包与一条解构。
   接线放回区间原位，是让这一层其余代码读到的名字顺序不变；E 里每一位都包成箭头，
   因为建包时后面的 const 还没初始化，直接引用会撞 TDZ（临时死区）。 */
const Apply = createApply({
  cfg,
  $: $,
  WSOf: () => WS,
  projOf: () => proj,
  REGOf: () => REG,
  uid: uid,
  Groups: Groups,
  PENDING_PREFIX: PENDING_PREFIX,
  BoardAssets: BoardAssets,
  BoardVars: BoardVars,
  fillSkillVars: fillSkillVars,
  newShot: newShot,
  allShots: allShots,
  TL_SYS_COMMON: TL_SYS_COMMON,
  splitSysOf: splitSysOf,
  durWritable: durWritable,
  setShotDur: setShotDur,
  boardDurNote: boardDurNote,
  clampShotDurations: clampShotDurations,
  clampNote: clampNote,
  chainModelList: chainModelList,
  ensureChainModel: ensureChainModel,
  /* 型号目录（拆分镜写型号与配置那一层）：`shotModels(null)` 是右栏那一份视频平台分组，
     每次现取（能力逐家到货时要跟着变），不在这里缓存第二份。 */
  shotModels: (...a) => shotModels(...a),
  snapBoard: snapBoard,
  boardListText: boardListText,
  boardFullItemsOf: boardFullItemsOf,
  applyBoardFull: applyBoardFull,
  removeShot: (...a) => removeShot(...a),
  /* 风格类搜索图在落盘之后补挂（只吃剩下的参考图空位），挂图判据与 Split 域同一份。 */
  bindShotPics: (...a) => bindShotPics(...a),
  /* 落盘后参考图按各镜（可能被 AI 换过的）型号上限收一次：多的暂存、不丢。 */
  fitRefsToModel: (...a) => fitRefsToModel(...a),
  SplitAssets: SplitAssets,
  scheduleSave: (...a) => scheduleSave(...a),
  feedScenePics: (...a) => feedScenePics(...a),
  placeScenesInto: (...a) => placeScenesInto(...a),
  reportScenePics: (...a) => reportScenePics(...a),
  boardEstimate: (...a) => boardEstimate(...a),
  compressImg: (...a) => compressImg(...a),
  renderAll: (...a) => renderAll(...a),
  switchProject: (...a) => switchProject(...a),
  setStatus: (...a) => setStatus(...a),
  toDataURL: (...a) => toDataURL(...a),
}, document, window);
const {
  aiStoryboard,
  renderSplitPanel,
} = Apply;


/* 一次会改动成片内容的编辑做完后调它：重画 + 存档。
   **这里不再自动合成**（2026-10 用户要求：合成只该发生在「导出成片」那一下）。
   以前这里是 `renderAll(); scheduleSave(); maybeAutoMerge();` —— 只要用户**曾经**合并过一次，
   之后每改一个入点、每切一刀，都会在 1.2 秒后自动整片合成一遍（几十秒、占满 CPU），
   而剪辑本来就是连续微调的动作（改一处看一眼再改），于是整段时间都在重复合成。
   现在：编辑只改数据与画面，成片要等你点「导出成片」时才重做
   （那时快捷闸 `filmIsCurrent` 自己判旧的那份已过期，照常真跑一遍合成）。 */
function filmEdited() {
  /* 切段 / 改倍速之后那几格的采样点已经换了，原来记的「这块取不到帧」不再作数：
     放行一次，让下一次重画真的去取。 */
  sliceForgetFail();
  /* 右栏正在**打字**（textarea / 文本输入框）时不重建那一栏 —— renderSoft 同一条规矩：
     重建会把输入框换掉，输入法正在拼的字被丢掉。这一下常由助手动作 / 后台事件触发，
     撞在用户打字的当口；滑块 / 下拉那些离散控件不在此列，照旧立刻重画。 */
  setRenderPending(false); renderScenes(); renderMid();
  if (typingIn('#edCol')) setRenderPending(true); else renderEditor();
  updateBanner(); updateProjUI();
  scheduleSave();
}

/* 关标签/刷新前的同步兜底：IndexedDB 的写入是异步的，beforeunload 里不能等它。
   这里把同一份工作区写进 localStorage 的**一次性**键（只有出现未落盘改动时才写），
   下次启动读完就删；它不是第二份工作区，只是「最后 500ms」的救生包。 */
const K_WS_UNLOAD = 'dir_ws_unload';
let wsFlushOk = false;
window.__spaFlush = () => {
  wsFlushOk = false;
  /* 还没装配完（见 wsLoaded）：这一趟要写的会是「空的」工作区，一个字节都不许落。
     直接当「没有未落盘改动」交出去 —— 装配完成后首屏那一次 renderAll 会自己排上一次真保存。 */
  if (!wsLoaded) { wsFlushOk = true; return; }
  let dirty = false;
  try { dirty = !!saveTimer || wsRevision !== savedRevision || !lastSavedJson || snapOf() !== lastSavedJson; } catch (e) { dirty = true; }
  if (!dirty) { wsFlushOk = true; return; }
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    if (!WS || !Array.isArray(WS.projects)) return;
    const rec = { projects: WS.projects, curId: WS.curId, roles: WS.roles, groups: WS.groups, ts: Date.now() };
    /* 救生包：同步写 localStorage（beforeunload 等不到 IndexedDB）。隐私 / 禁存模式写不进去，
       那份就只剩 IndexedDB —— 写成的这一份才算「都落了」，所以直接拿 LS 的返回值当旗标。 */
    wsFlushOk = window.LS.setJson(K_WS_UNLOAD, { ts: rec.ts, data: rec });
    /* 正常路径：IndexedDB + 代理那份镜像也推一次（浏览器不一定会等它，所以上面那份才是兜底）。 */
    try { wsKv.put('workspace', rec).catch(() => {}); } catch (e) { /* IndexedDB 不可用（无痕 / 被禁）：上面那份救生包已经写了 */ }
    try { if (window.DataSync) DataSync.mirrorWs(JSON.stringify({ v: 1, data: rec, ts: rec.ts })); } catch (e) { /* 镜像推不动不影响本机那一份已经落下去 */ }
  } catch (e) { /* 兜底这一段任何一步抛错都不能拦住关标签 */ }
};
window.__spaDirty = () => {
  if (wsFlushOk) return false;
  try { return !!saveTimer || wsRevision !== savedRevision || !!(lastSavedJson && snapOf() !== lastSavedJson); } catch (e) { return true; }
};
try { if (window.__spaRegister) window.__spaRegister(window.__spaFlush, window.__spaDirty); } catch (e) { /* 不在 SPA 外壳里（裸页面 / 探针）就没有这两个钩子 */ }
/* 快照正文（不含开头的 curId）：切短片只动 curId、不动任何内容，
   不该当成一次可撤销的编辑。snapOf 的键序固定（curId 在最前），
   切在第一个 ,'project" 上即可，不用再序列化一遍。 */
function snapBodyOf(s) { const i = s.indexOf(',"project"'); return i < 0 ? s : s.slice(i); }
let saveQuietRound = true, saveLabelNext = '';
function scheduleSave(label) {
  /* 装配窗口里的重排/重画（换页、resize、下拉重建）也会叫到这里：那时 WS 还是空的默认值，
     排下去的就是「把工作区存成没有工程」——和 __spaFlush 同一道闸，没装配完直接不排。 */
  if (!wsLoaded) return;
  markWsDirty();
  if (label) saveLabelNext = label;
  saveQuietRound = false;          // 这一轮里有过「用户编辑」的保存请求 → 到期照旧压撤销
  wsFlushOk = false;
  $('saveState').textContent = '保存中…';
  armSaveTimer();
}
/* 轮询回填那一族的保存：候选状态 / 顺序 / 过期地址变了也要落盘，但**不压撤销** ——
   它们不是用户的编辑，30 步的栈不该被轮询一趟一趟吃光。
   同一轮里只要混进过一次普通 scheduleSave（用户真的改了东西），到期还是照旧压。 */
function scheduleSaveQuiet() {
  if (!wsLoaded) return;
  markWsDirty();
  wsFlushOk = false;
  $('saveState').textContent = '保存中…';
  armSaveTimer();
}
function armSaveRetry() {
  if (saveRetryTimer || saveRetryCount >= 6) return;
  saveRetryCount++;
  const wait = Math.min(30000, 2000 * saveRetryCount);
  saveRetryTimer = setTimeout(() => { saveRetryTimer = null; armSaveTimer(); }, wait);
}
function armSaveTimer() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout
  (async () => {
    saveTimer = null;
    const snap = snapOf();
    const rev = wsRevision;
    const seq = ++saveSeq;
    const quiet = saveQuietRound;
    const label = editLabelInFlight();
    saveQuietRound = true; saveLabelNext = '';
    /* 当前项目没变且修订号已落盘：真没变化，不写。修订号没落盘时哪怕当前项目
       快照相同也要写整份工作区——变化可能在非当前工程里。 */
    if (lastSavedJson && snap === lastSavedJson && rev === savedRevision) {
      $('saveState').textContent = '已保存到本地';
      return;
    }
    if (lastSavedJson && !quiet && snapBodyOf(snap) !== snapBodyOf(lastSavedJson)) {
      if (label && historyCommit(label, pendingEdit ? pendingEdit.at : Date.now(), snap)) pendingEdit = null;
    }
    try {
      const wsRec = { projects: WS.projects, curId: WS.curId, roles: WS.roles, groups: WS.groups, ts: Date.now() };
      await wsKv.put('workspace', wsRec);
      if (seq !== saveSeq) return;   // 更新的一趟已开始：旧结果不更新状态、不镜像
      lastSavedJson = snap;
      if (rev > savedRevision) savedRevision = rev;
      saveRetryCount = 0;
      $('saveState').textContent = wsRevision === savedRevision ? '已保存到本地' : '保存中…';
      /* 镜像只发最新一版：期间又有新编辑时等那一趟发，避免旧镜像后到回滚。 */
      if (window.DataSync && rev === wsRevision) {
        try { window.DataSync.mirrorWs(JSON.stringify({ v: 1, data: wsRec, ts: wsRec.ts })); } catch { /* 镜像尽力而为 */ }
      }
    } catch (e) {
      if (seq !== saveSeq) return;
      $('saveState').textContent = '保存失败';
      setStatus('<span class="err">本地保存失败：' + errText(e) + '（工作区可能过大，可先导出项目备份）</span>');
      armSaveRetry();   // 脏标记保留，退避重试
    }
  }, 500);
}

/* Api域（engine/api.js）：平台调用的小件搬进模块，这里只留接线。
   E 里 resolvedModel 是 Panel 的解构结果，建包时还没值，包成箭头避开 TDZ；
   REG / proj 走访问器，engine 继续持有这两枚可变状态。 */
const ApiDomain = createApi({
  cfg,
  ST_ZH, setStatus,
  regOf: () => REG, projOf: () => proj,
  resolvedModel: (...a) => resolvedModel(...a),
}, document, window);
const {
  assetProvFor, assetStoreId, compressImg, dlStage, loadCredits,
  playerTaskDetails, sameAssetSpace, thumbKey,
} = ApiDomain;
/* Render域（engine/render.js）：候选卡片、渲染左栏与中栏搬进模块，这里只留接线。
   E 里带箭头的每一位都是建包之后才有值的（Panel / Mid / Voice 的解构结果），直接引用会撞 TDZ；
   proj / REG / WS / voiceDraft / vcTab 那几枚可变状态走访问器，engine 继续持有它们。 */
const Render = createRender({
  cfg,
  $, NO_PROMPT_WHY: (...a) => NO_PROMPT_WHY(...a), ST_ZH,
  addLibPicToShot: (...a) => addLibPicToShot(...a), addShotToScene,
  beginEdit, candDur, compressImg, curShot, ensureFilm, filmClipName, filmEdited, fmtDur,
  forgetCurCandOf, trackCurCandOf,
  historyCursorOf: () => historyCursor, historyGoTo, historyLog,
  mkDraftCandidate, newShot,
  paintPromptBox: (...a) => paintPromptBox(...a), playerEmptyText: (...a) => playerEmptyText(...a),
  playerTaskDetails, redo,
  releaseCandUrl: (...a) => releaseCandUrl(...a),
  releaseSceneUrls: (...a) => releaseSceneUrls(...a),
  releaseShotUrls: (...a) => releaseShotUrls(...a),
  renderAll: (...a) => renderAll(...a), renderEditor: (...a) => renderEditor(...a), renderMid: (...a) => renderMid(...a),
  scheduleSave, scheduleSaveQuiet, setSelectedCandidate, setStatus,
  shotDur, shotReady, thumbKey, toDataURL: (...a) => toDataURL(...a), uid, undo,
  updateArBadge: (...a) => updateArBadge(...a), updateProjUI: (...a) => updateProjUI(...a),
  voiceReg: (...a) => voiceReg(...a), voiceWayOf: (...a) => voiceWayOf(...a),
  projOf: () => proj, regOf: () => REG, wsOf: () => WS, MidOf: () => Mid, GenOf: () => Gen,
  voiceDraftOf: () => voiceDraft, vcTabOf: () => vcTab, setVcTab: v => { vcTab = v; },
  Edit, Play, Timeline,
}, document, window);
const {
  addMarkerAt, bindCandActs, bindCandidateStrip, bindPbFull, candActsHTML, candAddTile,
  candPlaceholder,
  candThumbInner, curDraftCand, debounce, feedScenePics, fullscreenHold, generateCandidate,
  healStaleUrls, hydrateThumbFrames, lineVoicedOf, lineVoicesOf, midCandExpandOf, midEditTrimOf,
  openLineVoice, pbBarHTML, placeScenesInto, playerAreaHTML, playerMediaOf, provById, removeShot,
  renderEditLeft, renderScenes, renderScenesLive, renderScenesSoon, reportScenePics,
  saveScheduleSlow, saveScheduleSoft,
  scrollCurThumbIntoView, selectCandidate, setTrimMode, shotStatusOf, sortCandidates, toolAction,
  transitionSet, updateMidLive,
} = Render;
/* Mid 建包早于 Gen（等待文案的判定归 Gen）：先占一枚可变的转发口，建完 Gen 再接上。
   包成箭头是为了建包这一刻不求值，避开 TDZ（临时死区）。 */
let genAllWaitOf = () => '';
/* Mid域（engine/mid.js）：中间栏整列（预览甲板 + 候选条 + 动作行 + 总长）与剪辑 / 生成两态的切换
   接线放回区间原位，是让这一层其余代码读到的名字顺序不变；E 里每一位都包成箭头，
   因为建包时后面的 const 还没初始化，直接引用会撞 TDZ（临时死区）。 */
const Mid = createMid({
  cfg,
  $: (...a) => $(...a),
  playSafe: (...a) => playSafe(...a),
  Play: Play,
  restoreCurCandOf: (...a) => restoreCurCandOf(...a),
  projOf: () => proj,
  allShots: (...a) => allShots(...a),
  curScene: (...a) => curScene(...a),
  curShot: (...a) => curShot(...a),
  fmtDur: (...a) => fmtDur(...a),
  shotDurText: (...a) => shotDurText(...a),
  shotReady: (...a) => shotReady(...a),
  undoStack: undoStack,
  redoStack: redoStack,
  UNDO_MAX_BYTES: UNDO_MAX_BYTES,
  UNDO_MAX_COUNT: UNDO_MAX_COUNT,
  undo: (...a) => undo(...a),  redo: (...a) => redo(...a),
  dragBusy: (...a) => dragBusy(...a),
  filmEdited: (...a) => filmEdited(...a),
  scheduleSave: (...a) => scheduleSave(...a),
  scheduleSaveQuiet: (...a) => scheduleSaveQuiet(...a),
  thumbKey: (...a) => thumbKey(...a),
  shotStatusOf: (...a) => shotStatusOf(...a),
  candThumbInner: (...a) => candThumbInner(...a),
  candPlaceholder: (...a) => candPlaceholder(...a),
  candAddTile: (...a) => candAddTile(...a),
  midCandExpandOf,
  bindPbFull: (...a) => bindPbFull(...a),
  fullscreenHold: (...a) => fullscreenHold(...a),
  playerMediaOf: (...a) => playerMediaOf(...a),
  playerAreaHTML: (...a) => playerAreaHTML(...a),
  candActsHTML: (...a) => candActsHTML(...a),
  bindCandActs: (...a) => bindCandActs(...a),
  selectCandidate: (...a) => selectCandidate(...a),
  scrollCurThumbIntoView: (...a) => scrollCurThumbIntoView(...a),
  bindCandidateStrip: (...a) => bindCandidateStrip(...a),
  sortCandidates: (...a) => sortCandidates(...a),
  renderScenesSoon: renderScenesSoon,
  midEditTrimOf,
  setTrimMode: (...a) => setTrimMode(...a),
  importMedia: () => openLibDlg(curShot()),
  importMediaFile: (...a) => importMediaFile(...a),
  curDraftCand: (...a) => curDraftCand(...a),
  Timeline: Timeline,
  Edit: Edit,
  syncGenGate: (...a) => syncGenGate(...a),
  syncAtBack: (...a) => syncAtBack(...a),
  renderEditor: (...a) => renderEditor(...a),
  renderAll: (...a) => renderAll(...a),
  setStatus: (...a) => setStatus(...a),
  genAllWaitOf: sh => genAllWaitOf(sh),
}, document, window);
const {
  promptTextOf,
  paintPromptBox,
  playerEmptyText,
  updateArBadge,
  renderMid,
} = Mid;
/* Caption域（engine/caption.js）：全片字幕的数据动作（补字幕 / 重切 / SRT 出 / 入 / 语音识别 /
   单条编辑）与右栏「字幕」那一格。字幕只有一份 —— `proj.film.captions`，时间就是成片秒，
   所以这一域没有秒制折算；写入走 Edit.patch、点名走 Edit.describeItem，都不留第二出口。
   E 里每一位都包成箭头：建包时 `renderEditor` 那一类还没初始化，直接引用会撞 TDZ。 */
const Caption = createCaptionDomain({
  filmOf: () => ensureFilm(),
  projOf: () => proj,
  Edit,
  Timeline,
  Play,
  setStatus: (...a) => setStatus(...a),
  esc: s => window.esc(s),
  icon: (n, s) => window.icon(n, s),
  mediaSrc: (...a) => Api.mediaSrc(...a),
  saveBlob: (...a) => saveBlob(...a),
  renderEditor: (...a) => renderEditor(...a),
}, document, window);

/* 这几枚是 engine 的状态，只是声明恰好落在被搬走的那一段里：
   整条提到接线之前（模块只读访问器），engine.js 继续持有它们 —— 状态不外迁。 */
let voiceDraft = { shotId: '', text: '', voice: '', format: '', design: '', ref: null, bools: {}, tb: {}, who: '' };
let vcTab = 'voice';
/* Voice域（engine/voice.js）：这一段（5297-6269）搬进模块，这里只留访问器包与一条解构。
   接线放回区间原位，是让这一层其余代码读到的名字顺序不变；E 里每一位都包成箭头，
   因为建包时后面的 const 还没初始化，直接引用会撞 TDZ（临时死区）。 */
const Voice = createVoice({
  cfg,
  projOf: () => proj,
  REGOf: () => REG,
  /* 成片那一本账与「改一步」的唯一出口：配音的增删改读写 `proj.film.voices`，
     提交走 Edit 的 commit（beginEdit + 规整 + 清选择 + 标脏），针的位置读 Timeline。 */
  filmOf: () => ensureFilm(),
  Edit: Edit,
  Timeline: Timeline,
  allShots: (...a) => allShots(...a),
  curShot: (...a) => curShot(...a),
  fmtDur: (...a) => fmtDur(...a),
  candDur: (...a) => candDur(...a),
  capPanelHTML: (...a) => Caption.capPanelHTML(...a),
  bindCapPanel: (...a) => Caption.bindCapPanel(...a),
  scheduleSave: (...a) => scheduleSave(...a),
  filmEdited: (...a) => filmEdited(...a),
  lineVoicesOf: (...a) => lineVoicesOf(...a),
  midEditTrimOf,
  voiceDraftOf: () => voiceDraft,
  vcTabOf: () => vcTab,
  linePanelRows: (...a) => linePanelRows(...a),
  lineWhoDatalistHTML: (...a) => lineWhoDatalistHTML(...a),
  lineRowsHTML: (...a) => lineRowsHTML(...a),
  bindLineEditors: (...a) => bindLineEditors(...a),
  lineCntTexts: (...a) => lineCntTexts(...a),
  renderEditor: (...a) => renderEditor(...a),
  needsLocal: (...a) => needsLocal(...a),
  autoLocalize: (...a) => autoLocalize(...a),
  setStatus: (...a) => setStatus(...a),
  GenOf: () => Gen,
  setVcTab: v => { vcTab = v; },
}, document, window);
const {
  audioDurOf,
  voiceWayOf,
  paintVoicePos,
  voiceReg,
  renderVoiceCol,
} = Voice;

/* 润色「要念的话」：走公共 InlinePolish 面板 + 全站同一套朗读稿提示词（TextAI.prompt('audio')）。
   与工作台语音栏那颗「AI 润色」是同一个面板、同一句系统提示词 ——
   这里只多交代一句「这是配画面的一句配音」（要口语、要短、不要解释），
   因为工作台润的是一整段文本，而这一处润的是一句台词。
   润色只改字：不合成、不计费，所以不需要二次确认。 */
/* 「上一镜 / 下一镜」两颗按钮已删（2026-10 用户点名）：切镜走左栏的分镜列表。 */

/* 成片媒体域（engine/media.js）：签名地址刷新 / 成片尺寸 / 素材编号计划 / 下载转发
   搬进模块，这里只留接线。proj 走访问器；面板与拆分镜装配时拿到的是一枚枚箭头。 */
const Media = createMedia({
  cfg,
  allShots, projOf: () => proj, saveScheduleSoft, shotReady,
}, document, window);
const { applyRefSyntax, chainSlotOf, compositionOf, filmSize, freshUrl, refTokenize, saveBlob } = Media;

/* Panel域（engine/panel.js 门面，实现按域在 engine/panel/）：这一段（7206-9191）搬进模块，这里只留访问器包与一条解构。
   接线放回区间原位，是让这一层其余代码读到的名字顺序不变；E 里每一位都包成箭头，
   因为建包时后面的 const 还没初始化，直接引用会撞 TDZ（临时死区）。 */
const Panel = createPanel({
  cfg,
  $: (...a) => $(...a),
  projOf: () => proj,
  REGOf: () => REG,
  BoardAssetsOf: () => BoardAssets,
  SplitAssetsOf: () => SplitAssets,
  allShots: (...a) => allShots(...a),
  curShot: (...a) => curShot(...a),
  beginEdit: (...a) => beginEdit(...a),
  renderSoft: (...a) => renderSoft(...a),
  filmOf: () => ensureFilm(),
  chainModelList: (...a) => chainModelList(...a),
  ensureChainModel: (...a) => ensureChainModel(...a),
  chainModelWhy: (...a) => chainModelWhy(...a),
  chainWaitWhy: (...a) => chainWaitWhy(...a),
  resolveChainFrame: (...a) => resolveChainFrame(...a),
  filmEdited: (...a) => filmEdited(...a),
  scheduleSave: (...a) => scheduleSave(...a),
  scheduleSaveQuiet: (...a) => scheduleSaveQuiet(...a),
  assetStoreId: (...a) => assetStoreId(...a),
  sameAssetSpace: (...a) => sameAssetSpace(...a),
  loadCredits: (...a) => loadCredits(...a),
  generateCandidate: (...a) => generateCandidate(...a),
  debounce: (...a) => debounce(...a),
  renderScenes: (...a) => renderScenes(...a),
  midEditTrimOf,
  curDraftCand: (...a) => curDraftCand(...a),
  promptTextOf: (...a) => promptTextOf(...a),
  renderMid: (...a) => renderMid(...a),
  lineVoicedOf: (...a) => lineVoicedOf(...a),
  lineVoicesOf: (...a) => lineVoicesOf(...a),
  openLineVoice: (...a) => openLineVoice(...a),
  renderVoiceCol: (...a) => renderVoiceCol(...a),
  applyRefSyntax: (...a) => applyRefSyntax(...a),
  refTokenize: (...a) => refTokenize(...a),
  pickRefMedia: (...a) => pickRefMedia(...a),
  dropSlotItem: (...a) => dropSlotItem(...a),
  setPolishUI: v => setPolishUI(v),
  renderPolishPanel: (...a) => renderPolishPanel(...a),
  /* 拆分镜 / 改分镜的问答与过程面板（apply 域的状态）：编辑器整列重画后也要按 splitUI 拼回来，
     与上面那颗润色面板同一个重画钩子位（panel/editor.js 的 renderEditor 尾部先后各调一次）。 */
  renderSplitPanel: (...a) => renderSplitPanel(...a),
  polishPrompt: (...a) => polishPrompt(...a),
  toDataURL: (...a) => toDataURL(...a),
  uploadImageDataUrl: (...a) => uploadImageDataUrl(...a),
  openPickDlg: (...a) => openPickDlg(...a),
  setKfQ: v => setKfQ(v),
  kfArOf: () => kfArOf(),
  setKfAr: v => setKfAr(v),
  kfSizeOf: () => kfSizeOf(),
  setKfSize: v => setKfSize(v),
  kfFormatOf: () => kfFormatOf(),
  setKfFormat: v => setKfFormat(v),
  kfParamsSave: (...a) => kfParamsSave(...a),
  kfModelIdOf: () => kfModelIdOf(),
  setKfModelId: v => setKfModelId(v),
  kfRunOf: () => kfRunOf(),
  /* 「拆成几张 / 按什么维度拆」：值与展开态都在这一层（右栏每 3 秒整片重画，DOM 存不住） */
  kfSplitSel: (...a) => kfSplitSel(...a),
  kfSplitSet: (...a) => kfSplitSet(...a),
  kfSplitOpenOf: () => kfSplitOpenOf(),
  setKfSplitOpen: v => setKfSplitOpen(v),
  kfModelOf: (...a) => kfModelOf(...a),
  paintKfAdv: (...a) => paintKfAdv(...a),
  kfExtrasVisible: (...a) => kfExtrasVisible(...a),
  kfAdvSumText: (...a) => kfAdvSumText(...a),
  refreshEst: (...a) => refreshEst(...a),
  kfImgParams: (...a) => kfImgParams(...a),
  kfRefMax: (...a) => kfRefMax(...a),
  kfGenOpts: (...a) => kfGenOpts(...a),
  kfModelOptions: (...a) => kfModelOptions(...a),
  refreshKfEst: (...a) => refreshKfEst(...a),
  genOneImage: (...a) => genOneImage(...a),
  kfRefEntries: (...a) => kfRefEntries(...a),
  generateKeyframes: (...a) => generateKeyframes(...a),
  renderAll: (...a) => renderAll(...a),
  updateBanner: (...a) => updateBanner(...a),
  setStatus: (...a) => setStatus(...a),
  GenOf: () => Gen,
  wsLoadedOf: () => wsLoaded,
}, document, window);
const {
  shotModels,
  resolvedModel,
  SLOT_ROLE,
  ROLE_ZH,
  comboLabel,
  shotUsedRoles,
  shotCombo,
  shotInputCaps,
  shotAdvCtx,
  shotAdvExtras,
  videoPlanOf,
  shotKeyframes,
  shotInputEntries,
  NO_PROMPT_WHY,
  shotBlockReason,
  syncGenGate,
  canAddSlot,
  provOf,
  needProv,
  addRefImage,
  syncAtBack,
  libPicChoices,
  addLibPicToShot,
  bindShotPics,
  fitRefsToModel,
  fitRefsNote,
  linePanelRows,
  lineWhoDatalistHTML,
  lineRowsHTML,
  bindLineEditors,
  lineCntTexts,
  renderEditor,
} = Panel;

/* Import域（engine/import.js）：素材进来的四条路（本机视频 → 本镜候选、第三方素材存本机、
   资产库 / 收藏导入、参考视频 / 参考音频槽位）搬进模块，这里只留接线。
   REG / proj 走访问器；其余几位在建包这一刻都已就绪，直接递。 */
const Import = createImport({
  cfg,
  assetProvFor, assetStoreId, curShot, dlStage, filmEdited, mkImportedCandidate, provOf,
  renderAll: (...a) => renderAll(...a), renderEditor, resolvedModel, sameAssetSpace, scheduleSave, setSelectedCandidate,
  setStatus, shotInputCaps, trackCurCandOf, uid,
  regOf: () => REG, projOf: () => proj,
}, document, window);
const {
  autoLocalize, candTrackSrc, importMediaFile, mediaInfo, needsLocal, openLibDlg, pickRefMedia,
} = Import;

/* Ref域（engine/ref.js）：提示词的 AI 润色、候选 blob 回收 / 重启恢复、选画面 / 参考图槽位
   搬进模块，这里只留接线。REG / WS 走访问器；polishUI 归模块，对外只给 setPolishUI。
   其余几位在建包这一刻都已就绪，直接递。 */
const Ref = createRef({
  cfg,
  $, ROLE_ZH, SLOT_ROLE, addRefImage, allShots, assetStoreId, canAddSlot, chainSlotOf, comboLabel,
  compressImg, curShot, renderEditor, renderScenes, resolveChainFrame, resolvedModel,
  scheduleSave, setStatus, shotCombo, shotInputCaps, shotRefPlanOf, shotUsedRoles, wsKv,
  pickRefMedia,
  regOf: () => REG, wsOf: () => WS, projOf: () => proj,
}, document, window);
const {
  openPickDlg, dropSlotItem, polishPrompt, releaseCandUrl, releaseSceneUrls, releaseShotUrls,
  renderPolishPanel, restoreLocalBlobs, setPolishUI, shotPolishOf, toDataURL, uploadImageDataUrl,
} = Ref;

/* Estimate域（engine/estimate.js）：费用预估与画面生成（时间切片）那一整段搬进模块，
   这里只留接线。REG 走访问器；kf* 那批选择值归模块，Panel 经下面那几对读写。
   其余几位在建包这一刻都已就绪，直接递。 */
const Estimate = createEstimate({
  cfg,
  $, allShots, curShot, ensureChainModel, loadCredits, newShot, provOf,
  renderEditor, renderSoft: (...a) => renderSoft(...a), resolvedModel, scheduleSave, setShotDur, setStatus,
  shotAdvCtx, shotAdvExtras, shotInputCaps, shotKeyframes,
  /* 报价走 `shot-cfg.js` 的 `quoteArgsOf`：型号目录要从这一份视频平台分组里摊（Panel 的解构结果，
     包成箭头避开 TDZ）。 */
  shotModels: (...a) => shotModels(...a),
  regOf: () => REG,
}, document, window);
const {
  assetToDataURL, boardEstimate, genOneImage, generateKeyframes,
  kfAdvSumText, kfArOf, setKfAr, kfExtrasVisible, kfFormatOf, setKfFormat, kfGenOpts,
  kfImgParams, kfModelIdOf, setKfModelId, kfModelOf, kfModelOptions, kfParamsSave,
  kfRefEntries, kfRefMax, kfRunOf, kfSizeOf, setKfSize, kfSplitOpenOf, kfSplitSel,
  kfSplitSet, setKfSplitOpen, paintKfAdv, refreshEst, refreshKfEst, setKfQ, shotQuote,
} = Estimate;

/* Shell域（engine/shell.js）：整屏重画与页头项目菜单搬进模块，这里只留接线。
   proj / WS / Gen 走访问器；renderPending / forceMid 归模块，engine 只经 setter 改。 */
const Shell = createShell({
  $, Groups, exportProjectPack: (...a) => exportProjectPack(...a), newShot,
  pickProjectPack: (...a) => pickProjectPack(...a), refreshEst, releaseCandUrl,
  renderEditor, renderMid, renderScenes, scheduleSave, setStatus, uid, updateBanner, wsKv,
  GenOf: () => Gen, projOf: () => proj, setProj: v => { proj = v; }, wsOf: () => WS,
}, document, window);
const {
  clearProjMenuStates, renderAll, renderProjMenu, renderSoft, setForceMid, setRenderPending,
  switchProject, typingIn, updateProjUI,
} = Shell;
/* 项目文件域（engine/projectfile.js）：导出 / 导入完整工程搬进模块，这里只留接线。
   proj / WS / Gen / wsLoaded 走访问器。 */
const ProjectFile = createProjectFile({
  $, Groups, sanitize: (...a) => sanitize(...a), scheduleSave, setStatus, uid,
  clearProjMenuStates, renderProjMenu, switchProject,
  GenOf: () => Gen, projOf: () => proj, wsOf: () => WS, wsLoadedOf: () => wsLoaded,
}, document, window);
const { exportProjectPack, pickProjectPack } = ProjectFile;
/* 左栏「生成全部分镜」下面那条进度条：填充 = 已完成 / 全部。
   状态区唯一的读数就是它，不配文字 —— 不能生成的原因写在按钮的 title 上。 */
function updateBanner() {
  const all = allShots();
  const ready = all.filter(shotReady).length;
  const progBox = $('genAllProg');
  if (!progBox) return;
  progBox.hidden = !all.length;
  const fill = progBox.querySelector('b');
  if (fill) fill.style.width = (all.length ? Math.round(ready / all.length * 100) : 0) + '%';
}
/* 「就地二次确认」全站**只有 web/ui/ui.js 的 Confirm.arm 一份**。
   这一页以前自建了一个 armConfirm：没有后果说明、Esc 不取消、点别处不取消、窗口只有 2.5 秒，
   而且没有「整页同时只有一个确认中」—— 可以同时点亮两颗删除按钮，
   用户点下第一颗之后才点第二颗，**两颗一起执行**。
   四个调用点已全部改调 Confirm.arm，这个函数不再需要。 */

/* 在指定场景末尾新建镜头并立刻进入编辑状态 */
function addShotToScene(sc, idx) {
  const sh = newShot();
  setTimeout(() => { const ta = $('edPrompt'); if (ta) { ta.scrollIntoView({ block: 'nearest' }); window.focusQuiet(ta); ta.select(); } }, 120);
  const at = idx == null ? sc.shots.length : idx;
  sc.shots.splice(at, 0, sh);
  proj.curScene = proj.scenes.indexOf(sc);
  proj.curShot = at;
  /* 场景图在 renderAll 之前就带上：右栏那排参考图格子画的就是「已经带上了」的那一份。
     带不上（型号不收参考图 / 已选首尾帧 / 超上限）也要说 —— 界面写着「新镜头自带场景图」而提交是干净的，
     是本项目反复拦的那一类。 */
  reportScenePics(feedScenePics(sc, [sh]));
  renderAll(); scheduleSave();
  const ta = $('edPrompt');
  if (ta) { ta.scrollIntoView({ block: 'nearest' }); window.focusQuiet(ta); }
}
let opStateTimer = null, opStateEl = null;
function setStatus(t) {
  const html = window.sanitizeHTML(String(t == null ? '' : t)).trim();
  if (!html) return;                       // 空调用不再顺手收起错误横幅（错误要留在屏幕上）
  const errRe = /class="err"|失败|错误|异常|无法|超时|中断|出错/;
  if (errRe.test(html) || /class="warn"/.test(html)) {
    /* 横幅本身（元素、.msg/.bx 结构、关闭按钮、样式）归 web/ui/ui.js 的 ErrBanner + ui.css 那一份，
       本页只留「什么算错误」这条页面私有的路由判据。 */
    ErrBanner.show(html, errRe.test(html) ? 'err' : 'warn');
    return;
  }
  const el = opStateEl || (opStateEl = $('opState'));
  if (!el) return;
  const content = document.createElement('div');
  content.innerHTML = html;
  el.textContent = content.textContent.trim();
  el.className = 'toast ' + (/^[✓✔]/.test(el.textContent) || /class="ok"/.test(html) ? 'ok' : 'info');
  el.setAttribute('role', 'status');
  el.hidden = false;
  window.UiFeedback.mount(el);
  clearTimeout(opStateTimer);
  opStateTimer = setTimeout(() => { el.hidden = true; }, 4000);
}

/* 工具栏事件域（engine/toolbar.js）：加场景 / 剧本查看与粘贴 / 拆分入口搬进模块，
   这里只留接线（这一域不交名字回来）。proj / REG 走访问器。 */
createToolbar({
  $, REGOf: () => REG, aiStoryboard, allShots, beginEdit, cfg, feedScenePics, filmEdited, newShot,
  placeScenesInto, projOf: () => proj, renderAll, reportScenePics, scheduleSave, setStatus, uid, undo,
}, document, window);
/* 批量生成：所有「还没真正生成过」的镜头一起提交（并发，不再一镜一镜排队等）
   注意筛选条件是「没有非草稿候选」而不是「没有候选」——新建镜头默认带一条 draft 占位，
   按后者判断的话每个新镜头都算「已有候选」，这个按钮就永远点不动了。 */
const hasRealCandidate = sh => (sh.candidates || []).some(c => c && c.status !== 'draft');
/* 生成域（engine/gen.js 门面，实现按域在 engine/gen/）：分镜提交、平台轮询、自动镜像与「生成全部分镜」的批量调度。
   这里只把引擎的读写口递进去；轮询器、壳缓存、批次与等待表都由那一份自己持有。
   放在这一段（而不是原来 4359 那个位置）是因为访问器要读的 const 到这里才全部初始化完，
   早一步建包就撞上 TDZ（临时死区）—— 建包时读到的 const 还没值。 */
const Gen = createGen({
  cfg, durWritable: durWritable,
  videoPlanOf: (...a) => videoPlanOf(...a),
  $, canStatus, uid, mkCandidateBase, allShots, curScene, ensureChainModel, chainWaitWhy,
  resolveChainFrame, scheduleSave, dlStage, assetStoreId, sameAssetSpace, loadCredits,
  updateMidLive, sortCandidates, provById, saveScheduleSoft, saveScheduleSlow, renderScenesLive,
  trackCurCandOf,
  applyRefSyntax, refTokenize, resolvedModel, ROLE_ZH, comboLabel, shotUsedRoles, shotCombo,
  setModelPool: (...a) => setModelPool(...a),
  shotInputCaps, shotAdvCtx, shotAdvExtras, shotKeyframes, shotInputEntries, NO_PROMPT_WHY,
  shotBlockReason, provOf, needProv, shotQuote, renderAll, updateProjUI,
  /* 润色全部文案：按镜构造与单镜润色同一份（Ref 域在它之前建包，直接递名字） */
  shotPolishOf,
  updateBanner, setStatus, hasRealCandidate, projOf: () => proj, wsOf: () => WS, regOf: () => REG,
  setForceMid: v => setForceMid(v), setSelectedCandidate,
  renderSoft, kfModelOf, Panel, BoardAssetsOf: () => BoardAssets,
});
/* Gen 建好了：把 Mid 用的等待文案转发口接到它上面。 */
genAllWaitOf = Gen.genAllWaitOf;

let genAllBusy = false;
$('genAll').onclick = async () => {
  if (genAllBusy) return;
  const runProj = proj;
  const plan = Gen.genAllPlan();
  if (!plan.todo.length) { setStatus('没有待生成镜头'); return; }
  genAllBusy = true;
  $('genAll').disabled = true;
  $('genAll').setAttribute('aria-busy', 'true');
  try {
    const plan2 = await Gen.genAllScopeDialog(plan);
    if (!plan2) return;
    if (proj !== runProj || WS.curId !== runProj.id) { Toast.warn('短片切走了，这一批没有开始'); return; }
    await Gen.runGenAll(plan2);
  } catch (e) {
    setStatus('<span class="err">批量生成没能开始：' + esc(errText(e)) + '</span>');
  } finally {
    genAllBusy = false;
    $('genAll').setAttribute('aria-busy', 'false');
    $('genAll').disabled = false;
    Gen.refreshGenAllBtn();
  }
};
/* 「润色全部文案」的批量入口（gen/polish.js 的 runPolishAll）。
   运行中再点 = 停止（那一行的换面归 refreshPolishAllBtn 管，这里只转一手）。 */
$('polishAll').onclick = () => { Gen.runPolishAll(); };
/* 导出域（engine/export.js）：成片指纹与导出 / FCPXML / 工程目录。
   这里只把引擎的读写口递进去；导出状态（渲染中 / 取消）由那一份自己持有。
   时间线不再从这里递：`filmOf` 给出唯一的那份成片模型，段表由导出域自己按 `deriveTimeline` 现算，
   FCPXML 读同一份 `buildRenderPlan()` —— 递一堆折算口进去迟早和成片各说各话。 */
const Export = createExport({
  $, setStatus, projOf: () => proj, allShots, filmOf: () => ensureFilm(), clipNameOf: filmClipName,
  fmtDur, filmSize, saveBlob, scheduleSave, healStaleUrls, BoardAssetsOf: () => BoardAssets,
});
/* 导出接线域（engine/exportwire.js）：导出拆分按钮 / 导入选择器 / 轨道坞把手 / 灯箱声明
   搬进模块，这里只留接线（这一域不交名字回来）。 */
createExportWire({ $, Export, ExportFormats, importMediaFile }, document, window);

/* 数据消毒域（engine/sanitize.js）：整份工作区进内存前的修复搬进模块，这里只留接线。
   WS / proj 走访问器；上面 ProjectFile 装配时拿到的 sanitize 是一枚箭头，运行到这里才求值。 */
const Sanitize = createSanitize({
  mkDraftCandidate, newShot, projOf: () => proj, setProj: v => { proj = v; }, uid, wsOf: () => WS,
}, document, window);
const { sanitize } = Sanitize;

/* 启动域（engine/boot.js）：注册表 / 工作区读回与首屏后的后台补齐搬进模块，这里只留接线。
   REG / WS / proj / lastSavedJson / wsLoaded 走 getter / setter；启动那一趟的
   setTimeout 经箭头迟取。 */
createBoot({
  Gen, K_WS_UNLOAD, Panel, allShots,
  healStaleUrls, hydrateThumbFrames, loadCredits, newShot, projOf: () => proj, regOf: () => REG,
  renderAll, restoreLocalBlobs, sanitize, setLastSavedJson: v => { lastSavedJson = v; savedRevision = wsRevision; },
  setProj: v => { proj = v; }, setReg: v => { REG = v; }, setStatus,
  setWs: v => { WS = v; }, setWsLoaded: v => { wsLoaded = v; }, snapOf, uid, wsKv,
  wsOf: () => WS,
}, document, window);

/* Bridge域（engine/bridge.js）：这一段搬进模块，这里只留一个访问器包（这一域不交名字回来）。
   接线放回区间原位，是让这一层其余代码读到的名字顺序不变；E 里每一位都包成箭头，
   因为建包时后面的 const 还没初始化，直接引用会撞 TDZ（临时死区）。 */
createBridge({
  ExportFormats,
  Timeline,
  Edit,
  Caption,
  projOf: () => proj,
  filmOf: () => ensureFilm(),
  allShots: (...a) => allShots(...a),
  trackCurCandOf: (...a) => trackCurCandOf(...a),
  /* 改名回填要扫的是**全部短片**的镜头（loadRefUse 数引用也数全片），不是当前这一部。 */
  allProjects: () => (WS && WS.projects) || [],
  scheduleSaveQuiet: () => scheduleSaveQuiet(),
  curScene: (...a) => curScene(...a),
  curShot: (...a) => curShot(...a),
  undoStack: undoStack,
  redoStack: redoStack,
  UNDO_MAX_BYTES: UNDO_MAX_BYTES,
  UNDO_MAX_COUNT: UNDO_MAX_COUNT,
  undoBytesOf: () => historyBytes,
  undoSkipWhyOf: () => undoSkipWhy,
  newestHistoryLabelOf: () => historyNewestLabel(),
  undo: (...a) => undo(...a),
  redo: (...a) => redo(...a),
  candDur: (...a) => candDur(...a),
  setSelectedCandidate,
  candTrackSrc: (...a) => candTrackSrc(...a),
  mediaInfo: (...a) => mediaInfo(...a),
  renderAll: (...a) => renderAll(...a),
  setStatus: (...a) => setStatus(...a),
  scheduleSave: (...a) => scheduleSave(...a),
  /* 「改某一镜的型号与配置」要读型号目录（助手 shot_models 同一份）。 */
  shotModels: (...a) => shotModels(...a),
  wsRevisionOf: () => wsRevision,
  Export: Export,
}, document, window);

}
