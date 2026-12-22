/* 导演台Apply域：AI 拆分镜的统一链（输入是新剧情 / 续写 / 修改要求都走同一条）——
   一次文字 AI 调用回一份完整方案（带 ref 改现有镜、不带 ref 加新镜），审查弹窗确认后
   `applyBoardFull` 落盘；附自动命名（短片 / 首场 / 占位首镜覆盖）、新素材建档与挂图。
   engine.js 按域机械搬出（内部保持命令式、按域拆模块），区间内的代码逐字保留，
   只有点名的几处引擎可变状态改经访问器读，区间外的名字一律由 createApply(E) 递进来。
   document / window 用参数名遮蔽全局：页面作用域岛递进来的那两份代理继续生效，
   弹层、拖拽示意与键盘监听不会挂到别的常驻页面上。 */
import { parseJsonLoose, reEscape } from '../util.js';
import { splitLongShots } from '../chain.js';
import * as ShotCfg from '../shot-cfg.js';
import { isUntouchedShot, isDefaultSceneName, isDefaultProjName } from '../board.js';
import { splitScriptGate } from '../split-form.js';
import { defaultTakeOf } from '../takes.js';
import { createInFlight, fingerprintOf } from '../op-identity.js';

export function createApply(E, document, window) {
  const {
  cfg,
    WSOf,
    projOf,
    REGOf,
    Groups,
    PENDING_PREFIX,
    BoardAssets,
    BoardVars,
    fillSkillVars,
    TL_SYS_COMMON,
    splitSysOf,
    durWritable,
    boardDurNote,
    clampNote,
    chainModelList,
    ensureChainModel,
    shotModels,
    newShot,
    snapBoard,
    boardListText,
    boardFullItemsOf,
    applyBoardFull,
    removeShot,
    bindShotPics,
    fitRefsToModel,
    SplitAssets,
    scheduleSave,
    reportScenePics,
    boardEstimate,
    compressImg,
    renderAll,
    setStatus,
    toDataURL,
  } = E;

/* 「发给 AI 的备注」只有这一句拼法（拆分镜与批量润色共用同一句式，各自拼在自己的正文里）：
   它只进这一次请求的正文，不落到任何镜头的提示词上。 */
function userNoteLine(v) {
  return v.note ? '\n\n用户备注：' + v.note : '';
}
/* 这一次可选的视频型号与它们**声明里的全部配置**：目录与文本都归 `shot-cfg.js`。
   5 秒 TTL 记忆与 chainModelList 同一立场 —— 一趟拆分要问三次（反问 / 生成 / 再改），
   而能力清单逐家到货（wb:cap-ready）时必须立刻重算，否则新到货那一家写不进方案。
   这一段文本同时是助手 `shot_models` 的正文（桥那边取同一个函数），不另拼一份。 */
let textMemo = { cat: null, text: '' };
window.addEventListener('wb:cap-ready', () => { ShotCfg.bustCatalog(); textMemo = { cat: null, text: '' }; });
function shotCatalog() { return ShotCfg.catalogCached(shotModels(null)); }
function modelsTextOf() {
  const cat = shotCatalog();
  if (textMemo.cat !== cat) textMemo = { cat: cat, text: ShotCfg.modelsText(cat) + defaultModelNote(cat) };
  return textMemo.text;
}
/* 「不写 model 时程序用哪一型」：新镜头的默认候选按目录第一型落（resolvedModel 的回落同一条），
   把它和它的参考图上限明说给 AI —— 不然没写型号的那几镜只能按最小上限去猜，挂图偏保守。 */
function defaultModelNote(cat) {
  const list = (cat && cat.list) || [];
  if (!list.length) return '';
  let e = list[0];
  try {
    const t = defaultTakeOf(newShot());
    const c = t ? ShotCfg.cfgOfTake(t, cat) : null;
    const hit = c && c.modelKey ? cat.byKey.get(c.modelKey) : null;
    if (hit) e = hit;
  } catch (x) { /* 取不到就按目录第一型 */ }
  const accepts = (e.roles || []).indexOf('reference_image') >= 0;
  const n = Number((e.roleMax || {}).reference_image) || 1;
  return '\n（不写 model 时，程序默认用「' + e.providerName + ' · ' + e.name + '」（' + e.key + '）：'
    + (accepts ? '参考图最多 ' + n + ' 张' : '不收参考图')
    + '。现有镜头没写 model 时沿用它现在的型号，见现有分镜清单里那一镜的配置摘要；'
    + '写了 chain:"tail" 的镜头程序会自动换成可接首帧的型号，参考图名额按 0 算）';
}
/* 随附素材（图片 / 视频 / 音频）→ 喂给文字 AI 的多模态输入。
   能力闸按**逐件**放行（prepareMedia 逐条记原因进 note）：型号不识图 / 不收视频音频、
   或某一条读不出来，那一件事先说清（note），没带上的不进「可挂镜的随附图」表；
   可挂镜的只有**图片**，按 mediaLegend 的图 N 序号单列（视频 / 音频只是 AI 的上下文）。 */
async function prepareAttachments(list) {
  const items = (list || []).filter(p => p && p.src);
  if (!items.length) return { pics: [], media: [], note: '', n: 0 };
  const m = await TextAI.prepareMedia(REGOf(), items.map(p => ({ kind: p.kind || 'image', label: p.label || '素材', src: p.src })));
  const sent = new Set(m.media.filter(x => !x.isMask).map(x => x.kind + '|' + x.label));
  const pics = items.filter(p => (p.kind || 'image') === 'image' && sent.has('image|' + (p.label || '素材')));
  return { pics, media: m.media, note: m.note || '', n: items.length };
}
/* 审查弹窗 sub 里「这次随附素材是什么状态」那几句的总拼：
   挂镜账（图N 没对上 / 没挂 / 接续互斥）之外，prepareMedia 的 note 原样带上 ——
   「已附带：…；没带：视频「X」没带（型号不收）」这类逐件报数全在那一句里。 */
function mediaInfoOf(mediaPrep, unknown, unused, chainDrop) {
  const bits = [];
  if (mediaPrep.pics.length) {
    let s = '随附参考图 ' + mediaPrep.pics.length + ' 张';
    if (unused && unused.length) s += '；图' + unused.map(i => i + 1).join('、图') + ' 没挂到任何镜头';
    if (unknown) s += '；有 ' + unknown + ' 个图号没对上，没挂';
    if (chainDrop) s += '；' + chainDrop + ' 张图挂在接上一镜的镜头上没挂（首尾帧不收参考图）';
    bits.push(s);
  }
  if (mediaPrep.n && mediaPrep.note) bits.push(mediaPrep.note);
  return bits.join('；');
}
/* 这一次随附的图里，AI 一张都没挂到任何镜头的是哪几张（下标表）。
   lists 是各行认领的图号下标。 */
function unusedPicsOf(pics, lists) {
  const used = new Set();
  lists.forEach(l => (l || []).forEach(i => used.add(i)));
  return (pics || []).map((p, i) => used.has(i) ? null : i).filter(x => x != null);
}
/* 把「这一镜已有的参考图」并进审查弹窗的图片表：追加到随附图的**末尾**（AI 的图号照旧指向前段），
   按 src 去重，返回 {pics, baseOf}——baseOf 是 shotId → 已有图在 pics 里的下标。
   行的 `basePics` 记的就是这批下标：弹窗里与 AI 点的图一起显示 / 可摘；落盘时已有图不重挂、
   被摘掉的按 rawSrc 从 def.refImages/refMeta 真正删掉（applyBoardFull）。
   原表（mediaPrep.pics）一个字不动 —— 报数里的「随附参考图 N 张」不含这些已有图。 */
function withRefPics(snap, basePics) {
  const pics = (basePics || []).slice();
  const at = new Map();
  pics.forEach((p, i) => { if (p && p.src) at.set(p.src, i); });
  const baseOf = new Map();
  const A = window.Api || {};
  const refSrc = raw => {
    const s = String(raw == null ? '' : raw);
    if (!s) return '';
    if (/^data:/i.test(s) || /^\/(getv|fetch|asset)\?/i.test(s) || /^\/asset\//i.test(s)) return s;
    if (A.mediaSrc) return A.mediaSrc(s);
    return s;
  };
  (snap || []).forEach(S => (S.shots || []).forEach(t => {
    const idxs = [];
    (t.refPics || []).forEach(rp => {
      if (!rp || !rp.src) return;
      const key = rp.assetId ? ('id:' + rp.assetId) : ('src:' + rp.src);
      let i = at.get(key);
      if (i == null) {
        const src = rp.assetId && A.assetSrc ? A.assetSrc(rp.assetId) : refSrc(rp.src);
        i = pics.length;
        pics.push({ kind: 'image', src, rawSrc: rp.src, label: rp.label || '', assetId: rp.assetId || '', fromRef: true });
        at.set(key, i);
      }
      if (!idxs.includes(i)) idxs.push(i);
    });
    if (idxs.length) baseOf.set(t.sh.id, idxs);
  }));
  return { pics, baseOf };
}
/* 未改镜头进审查弹窗的那一行（首轮稀疏规格 / follow 漏抄的镜头两处共用一份）：
   原样展示、落盘跳过；用户在弹窗里动过 forms.js 会翻成 upd:true 再就地写。
   basePics 是它本来就挂着的参考图，弹窗里要画出来、也能摘。 */
/* 给一轮解析出来的「改镜行」补上这一镜本来挂着的参考图下标（首轮 / follow 两处共用）。 */
function attachBasePics(list, baseOf) {
  (list || []).forEach(it => {
    if (!it || !it.shotId) return;
    it.basePics = ((baseOf && baseOf.get(it.shotId)) || []).slice();
    if (it.basePics.length) it.pics = [...new Set((it.pics || []).concat(it.basePics))];
  });
}
function keptRowOf(ki, baseOf) {
  const base = ((baseOf && baseOf.get(ki.shotId)) || []).slice();
  return {
    key: ki.ref, ref: ki.ref, shotId: ki.shotId,
    scene: ki.scene, curScene: ki.scene,
    name: ki.orig.name || '', dur: ki.orig.dur || null, note: ki.orig.note || '',
    text: ki.orig.prompt || '', chain: ki.orig.chain || '', pics: base.slice(),
    model: ki.orig.model || '', params: {},
    upd: false, kept: true, orig: ki.orig, basePics: base,
    label: '未改 · ' + ki.scene + ' · ' + ki.ref,
  };
}

/* ---------- 拆分镜的「AI 反问」那一轮（与润色同一套两段式）----------
   过程状态存 splitUI；转圈 / 反问 / 流式都画在**一张居中弹窗**里（PromptReview.openProcess），
   拆完原地换成审阅（openList 传 shell，mount 只换标题接着用）—— 从头到尾只看见一张卡，
   屏幕中间不关不闪。弹窗不在任何整片重画的栏里，编辑器 3 秒一次的重画冲不到它；
   renderSplitPanel 仍跟着重画被叫，但只负责状态过渡（loading → ask）：
     · phase 'loading'：转圈占位（挑素材 / 判断要不要反问那些段）；
     · phase 'ask'：问答面板（每题候选 + 自由输入框，InlinePolish.ask）；
     · phase 'stream'：流式那段宿主直接交给 AiStream —— 它每次 push 前自己确认面板
       还在宿主里、不在就重画一块并把已收到的字补回去（见 gen-forms.js 的 panel()）。
   取消只有一处：弹窗 foot 那颗「取消」（Esc 同一路）→ onAbort 把这趟标死、收掉等着的
   问答 Promise、关弹窗；此后每个 await 回来都先问 splitAlive，死掉的这趟一个字都不再画。
   busy 只在「真在跑」的段为真：问答摆出来等人回答时不算忙 —— 用户这时再点一次「拆分镜」
   是正当操作（上一趟他可能已经不想管了），新一轮照常开，旧的那份等答 Promise 由
   splitUI 换人作废（闭包里多等一个引用，不占资源）。 */
let splitUI = null;
let splitDlg = null;        // 这一趟的过程弹窗：审阅接手时它作为 openList 的 shell 继续用
let splitDlgRun = null;     // 这张弹窗属于哪一趟（新一轮要开时旧弹窗先收掉）
let splitDlgReview = false; // 已经交给审阅：过程性的加载态不再往它的清单上盖
let splitRun = null;        // 最近一趟的身份（对象比较）：被顶掉或取消后，旧的这趟不再往下跑
function splitHost(run) {
  if (splitDlg && (!splitDlg.isConnected || splitDlgRun !== run)) {
    const old = splitDlg;
    splitDlg = null; splitDlgRun = null; splitDlgReview = false;
    PromptReview.closeProcess(old);
  }
  if (splitDlg) return splitDlg.querySelector('#prBody');
  splitDlgRun = run;
  /* 拆分常从空项目发起：弹窗挂在 body 上，谁重画都摘不掉它。 */
  splitDlg = PromptReview.openProcess({
    size: 'workflow',
    title: 'AI 正在拆分镜…',
    onAbort() {
      if (run) { run.dead = true; if (run.ctl) run.ctl.abort(); }
      splitDlg = null; splitDlgRun = null; splitDlgReview = false;
      const u = splitUI;
      splitUI = null;
      setStatus('已取消');
      if (u && typeof u.resolve === 'function') u.resolve('');
    },
  });
  return splitDlg.querySelector('#prBody');
}
function splitAlive(run) {
  if (!run || splitRun !== run || run.dead) return false;
  if (projOf() !== run.project) { splitEnd(run); return false; }
  return true;
}
function splitEnd(run) {
  if (run) { run.dead = true; if (run.ctl) run.ctl.abort(); }
  if (splitRun !== run) return;
  const ui = splitUI, d = splitDlg, review = splitDlgReview;
  splitUI = null;
  splitDlg = null; splitDlgRun = null; splitDlgReview = false;
  if (ui && typeof ui.resolve === 'function') ui.resolve('');
  if (d) {
    if (review) d.dispatchEvent(new Event('cancel', { cancelable: true }));
    PromptReview.closeProcess(d);
  }
}
function renderSplitPanel() {
  if (!splitAlive(splitRun) || !splitUI) return;
  if (splitUI.phase === 'stream') return;    // 面板本体归 AiStream 管（宿主已交给它），这里不插手
  if (splitDlgReview) return;                // 审阅已经接手这张弹窗：加载态不再盖它的清单
  const host = splitHost(splitRun);
  if (splitUI.phase === 'loading') { InlinePolish.loading(host, splitUI.note || '正在准备…'); return; }
  if (!splitUI.questions || !splitUI.questions.length) { splitEnd(splitRun); return; }
  /* 问答题已在屏上就不重画：这枚钩子跟着编辑器整列重画一起被叫（3 秒一次），
     重画会把用户正在输入的自由框清掉。 */
  if (splitUI.painted && host.firstElementChild) return;
  splitUI.painted = true;
  const mine = splitUI;
  InlinePolish.ask(host, {
    title: mine.title || '补充要求',
    questions: mine.questions,
    state: mine.state || [],
    onChange: st => { if (splitUI === mine) mine.state = st; },
    submitLabel: mine.submitLabel || '按这些回答开始',
    skipLabel: mine.skipLabel || '跳过，直接开始',
    onSubmit: t => { if (splitUI === mine) { splitUI = null; mine.resolve(t); } },
    onSkip: () => { if (splitUI === mine) { splitUI = null; mine.resolve(''); } },
  });
}
/* 反问那一轮：AI 自己判断这段料值不值得先问（need=false 直接往下走）；问了就把面板摆出来
   等人回答，返回回答正文（跳过 / 没问出来 / 设置选「从不问」都返回 ''）。
   sys / user 与生成那一轮同源（同一份 Skill 变量、同一份上下文）—— 问出来的问题才贴着
   这一次的料（时长区间、已有角色都看得见，不会问「每镜几秒」这种系统提示里已经写明的事）。
   一趟只调一次（调用方把返回值记住），审查弹窗里点「重新规划」按同一份回答重跑。 */
async function askRound(o) {
  const run = splitRun;
  if (!TextAI.shouldAsk()) { splitUI = null; return ''; }   // 设置选「从不问」：整轮不发
  const mine = { phase: 'loading', busy: true,
    note: '正在读这一次的正文，判断要不要先问你几个问题…' };
  splitUI = mine;
  renderSplitPanel();
  /* 反问这一小轮也逐字显示：面板宿主交给 InlinePolish.live（与拆主轮同一套），
     phase 改 'stream' 让 renderSplitPanel 不再往同一格里盖转圈占位。 */
  const askHost = splitHost(run);
  const live = window.InlinePolish && InlinePolish.live
    ? InlinePolish.live(askHost, { title: '正在判断要不要先问你几个问题…' }) : null;
  if (live) mine.phase = 'stream';
  let r = { need: false, questions: [] };
  try {
    r = await TextAI.askPolish(REGOf(), o.sys, o.user, {
      focus: o.focus, media: o.media, signal: run && run.ctl ? run.ctl.signal : undefined,
      onDelta: live ? ((p, k) => live.push(p, k)) : undefined,
    });
  } catch (e) { if (live) live.fail(errText(e)); /* 问不成不拦这一趟：照旧直接拆 */ }
  /* 这一趟被取消 / 被新一轮顶掉：这一格已经不是我们的了，一个字都不往上写 */
  if (!splitAlive(run) || splitUI !== mine) {
    if (splitUI === mine) splitUI = null;
    return '';
  }
  /* 反问面板收尾后再画问答：清掉这一格，让 phase 回到能画 ask 的状态。 */
  if (live && askHost) askHost.innerHTML = '';
  mine.phase = 'loading';
  const qs = (r && r.need && Array.isArray(r.questions)) ? r.questions : [];
  if (!qs.length) {
    splitUI = null;
    return '';
  }
  setStatus('AI 有几个问题想先问清楚（也可以跳过）');
  mine.phase = 'ask'; mine.busy = false;
  mine.questions = qs; mine.state = [];
  mine.title = '补充要求';
  mine.submitLabel = '开始拆分';
  mine.skipLabel = '跳过';
  renderSplitPanel();
  const t = await new Promise(resolve => { mine.resolve = resolve; });
  return t || '';
}
/* 这一类活儿最值得先问的缺口（TextAI.askPolish 的 focus）：整片的画风与节奏、镜头语言取向 ——
   已写明的（时长区间、已有角色）别再问。 */
const BOARD_ASK_FOCUS = '整片的题材与风格基调、叙事节奏（每镜几秒、快剪还是多留白）、'
  + '要不要旁白、景别与镜头运动的取向';

/* 「素材确认」那一张清单的行：AI 判定的新素材（带它的存 / 不存建议）+ 联网找参考里挑过图的那几项。
   · AI 回的条目可以带 `save:false`（这一条只在这一趟用、不值得建档）；没写当作建议存；
   · 程序判「只出现一次」的那几条不再静默丢掉，作为「AI 建议不存」摆出来让用户自己定；
   · 联网找参考的条目同名就并进去（带上那张图，图来源默认「用搜索图」），不同名的追加。 */
function confirmRowsOf(na, web) {
  const raw = Array.isArray(na && na.raw) ? na.raw : [];
  const rawOf = nm => raw.find(r => r && window.nameKey(String(r.name || '')) === window.nameKey(nm)) || {};
  const rows = ((na && na.plan) || []).map(a => {
    const r = rawOf(a.name);
    const aiSave = !(r.save === false || r.save === 'false');
    /* AI 对「图从哪来」的建议（draw / none）：素材确认里那一格的默认值。 */
    const picSrc = r.pic === 'none' ? 'none' : (r.pic === 'draw' ? 'draw' : undefined);
    return Object.assign({}, a, { aiSave, why: a.why || String(r.why || '') }, picSrc ? { picSrc } : {});
  });
  ((na && na.skipped) || []).forEach(sk => {
    if (!sk || !sk.name || !/只出现/.test(String(sk.why || ''))) return;
    const r = rawOf(sk.name);
    rows.push({ name: sk.name, kind: BoardAssets.castKind(r.kind), look: String(r.look || r.desc || ''),
      voice: String(r.voice || ''), aiSave: false, why: sk.why + (r.why ? '；' + r.why : '') });
  });
  const KIND = { char: 'actor', scene: 'scene', prop: 'prop' };
  (web || []).forEach(w => {
    if (!w || !w.name) return;
    const hit = rows.find(x => window.nameKey(x.name) === window.nameKey(w.name));
    if (hit) {
      hit.pic = w.pic; hit.fromWeb = true;
      /* 用户在联网页点过「存进素材库」标签 → 以用户的选择为准（连「不存」也算数）；
         没点过就照旧：联网只说「建议存」时盖 true，建议不存不拦别处判定的要存。 */
      if (w.saveTouched) hit.aiSave = !!w.aiSave;
      else if (w.aiSave) hit.aiSave = true;
      if (!hit.look && w.look) hit.look = w.look;
      return;
    }
    rows.push({ name: w.name, kind: KIND[w.kind] || 'prop', look: w.look || '', voice: '', pic: w.pic,
      fromWeb: true, aiSave: !!w.aiSave, why: (w.why || '') + '（联网找参考）' });
  });
  return rows;
}
/* 「顺便给新素材出图」（拆分镜确认后的可选第二步）：出图要花钱，**勾了才排队** ——
   确认框是唯一入口，不勾就维持「只建档不出图」。出图管道只有 `Chars.Pipe.drawPreview`
   一条（素材库「批量补预览图」走的同一条），出完由 `wb:char-pic` 事件回填占位符并补参考图。 */
async function maybeFillNewAssetPics(saved) {
  const D = window.Chars;
  if (!D || !D.Pipe || !D.Pipe.drawPreview || !saved || !saved.length) return;
  const n = saved.length;
  let ok = false;
  try {
    ok = await window.Confirm.ask({
      title: '顺便给 ' + n + ' 条新素材出预览图？',
      body: '每条发一次生图请求（共 ' + n + ' 张，按平台价计费、会花钱）。出完自动把占位符换成真名并补进参考图。'
        + '不发就先留在素材库里，随时在素材库页手点「生成素材图」。',
      okLabel: '出图（' + n + ' 张）',
      cancelLabel: '先不出',
    });
  } catch (e) { return; }
  if (!ok) return;
  const reg = REGOf();
  /* drawPreview 只读 drama.opts 的 imgModel / ratio 两个字段：型号留空 = 按注册表挑当前能用的。 */
  const drama = { opts: { imgModel: '', ratio: '9:16' }, characters: [], scenes: [], shots: [] };
  let done = 0;
  const failed = [];
  for (const item of saved) {
    try {
      const result = await D.Pipe.drawPreview(reg, drama, item, { count: 1 });
      const desc = D.descOf(item);
      if (result.prompt && !desc.includes(result.prompt)) {
        item.look = [desc, result.prompt].filter(Boolean).join('\n\n');
      }
      D.Lib.save(item, { exact: true });
      const err = D.Lib.writeError();
      if (err) throw new Error(err);
      done++;
    } catch (e) { failed.push((item && item.name) || '?'); }
  }
  Toast[(failed.length ? 'warn' : 'ok')](
    '新素材出图：' + done + ' 条已发（出完自动补进参考图）'
    + (failed.length ? '；没成：' + failed.join('、') : ''), 7000);
}

function landNewAssets(list, groupName) {
  const D = window.Chars;
  const out = { saved: [], failed: [], group: String(groupName || '').trim(), why: '' };
  if (!list || !list.length) return out;
  if (!D || !D.Lib || !D.Lib.save) { out.why = '素材库没有加载，新素材没有建档'; return out; }
  out.groups = new Set();
  out.toDraw = [];
  (list || []).forEach(a => {
    if (a && a.save === false) return;                    // 素材确认里没勾的：不建
    const name = String((a && a.name) || '').trim();
    if (!name) { out.failed.push({ name: '', why: '没有名字' }); return; }
    const g = a.group !== undefined ? String(a.group || '').trim() : out.group;
    const spec = BoardAssets.libSpec({ name, kind: a.kind, look: a.look, voice: a.voice, why: a.why }, g);
    let item = null;
    try {
      if (spec.kind === 'scene') item = D.newScene(spec);
      else if (spec.kind === 'prop') item = D.newProp(spec);
      else item = D.newChar(spec);
      /* 图来源选「用搜索图」：那张图直接当预览图（建档即有图，不用再出、也不留占位符）。 */
      if (a.pic && a.picSrc === 'search') { if (spec.kind === 'scene') item.img = a.pic; else item.face = a.pic; }
    } catch (e) {
      out.failed.push({ name, why: errText(e) });
      return;
    }
    try {
      const saved = D.Lib.save(item, { exact: true });
      const e = D.Lib.writeError && D.Lib.writeError();
      if (e) { out.failed.push({ name, why: e }); return; }
      out.saved.push(saved || item);
      out.groups.add(g || '未分组');
      if ((a.picSrc || 'draw') === 'draw' && !(a.pic && a.picSrc === 'search')) out.toDraw.push(saved || item);
    } catch (e) {
      out.failed.push({ name, why: errText(e) });
    }
  });
  return out;
}
/* 把提示词里「待建素材」的名字换成占位符 `@待建:名字`。
   判据只认**这一批真要建的** —— 别处出现的同名字（本来就有的素材）不动。 */
function markPendingTokens(shots, list) {
  const names = (list || []).map(a => String((a && a.name) || '').trim()).filter(Boolean);
  if (!names.length) return 0;
  /* 一次扫描、长名优先：以前逐名 replace，短名先把长名的前缀换掉
     （小雅 先跑，「小雅妈妈」就成了「@待建:小雅妈妈」—— 指向了另一条素材），
     而且换出来的占位符还会被下一条名字重新扫到。
     整 token 化的正则同时认「@待建:名字」「@名字」与裸名字三种：
     前两种原样留着（已经是引用 / 已经是占位符），只有裸名字补成占位符。
     ⚠ 裸名字那一个分支必须带边界：名字前后紧着的那个字不能还是「可成名字」的字
     （汉字 / 字母数字 —— CH 取反的那一组之外都是），否则「门」会把正文里的「门把手」
     改成「@待建:门把手」—— 占位符套进普通词里，bind 精确查库查不到，引用静默丢。
     边界的代价是句子中间的裸名字不再自动成占位符（中文没有词边界，分不出来）：
     只有挨着标点 / 空白 / @ / 句首句尾的才算一个完整的「提到」，这正是要的。 */
  const CH = '[^\\s@，,。.、；;：:！!？?()（）\\[\\]【】"\'“”《》]';
  const EDGE = '\\s@，,。.、；;：:！!？?()（）\\[\\]【】"\'“”《》';
  const alt = names.slice().sort((a, b) => b.length - a.length).map(reEscape).join('|');
  const re = new RegExp('@' + PENDING_PREFIX + ':' + CH + '+|@' + CH + '+'
    + '|(?<![^' + EDGE + '])(?:' + alt + ')(?![^' + EDGE + '])', 'g');
  let n = 0;
  (shots || []).forEach(sh => {
    /* 占位符落在**默认候选**身上（主描述的那一份）：cfg(sh) 会跟着「当前查看的候选」走，
       批量写入不能看用户此刻开着哪一格。 */
    const def = defaultTakeOf(sh);
    if (!def) return;
    const p = String(def.prompt || '');
    if (!p) return;
    def.prompt = p.replace(re, m => {
      if (m.charAt(0) === '@') return m;
      n++;
      return '@' + PENDING_PREFIX + ':' + m;
    });
  });
  return n;
}

/* 页头「拆分镜」那一颗的入口：一个输入格走全部（新剧情 / 续写 / 修改要求），
   AI 按输入与现有清单自己决定改哪几镜、加哪几镜（统一格式，见 split 契约）。
   写入是两段式：先给用户看一遍（可逐条改 / 删），确认才落盘。 */
/* ---------- 联网找参考（拆分镜可选的第 0 步，表单上那颗开关） ----------
   不只 logo：凡是 AI 读完剧本觉得「光靠文字描述画不准、要先看一眼真东西」「会反复出现、
   值得定下来存进素材库」「说法有歧义、要你先拍板是哪一个」的东西，都列出来 ——
   真实品牌 / 标志 / 产品、地标与特定建筑、具体年代的服饰器物、特定物种 / 食物 / 车型、
   画风参照、反复出现的道具与场景等（真实人物不搜：肖像不拿来当参考）。
   流程：文字 AI 列清单（每项带用途：参考 / 存档 / 待确认）→ 逐项搜图 → 用户挑图、
   回答待确认的问题、决定存不存进素材库 → 挑中的作为「随附素材」（label 以「搜索图·」开头）
   随这一趟拆分发出去；存档的那几项当场建进素材库（带这张图当预览图），拆分时就能 @ 它。 */
const WEB_PICS_KEY = 'dir.split.webPics';
const WEB_PIC_PREFIX = '搜索图·';
const webPicsLast = () => { try { return localStorage.getItem(WEB_PICS_KEY) === '1'; } catch (e) { return false; } };
const webPicsRemember = on => { try { localStorage.setItem(WEB_PICS_KEY, on ? '1' : '0'); } catch (e) { /* 存不了就下次再勾 */ } };
async function searchMod() {
  if (window.Search) return window.Search;
  if (typeof window.__spaLoadScript === 'function') {
    try { await window.__spaLoadScript('web/domain/search.js', () => window.Search); } catch (e) { /* 加载失败按没开处理 */ }
  }
  return window.Search || null;
}
async function webSearchOn() {
  const S = await searchMod();
  if (!S || typeof S.state !== 'function') return false;
  try { return !!(await S.state()).enabled; } catch (e) { return false; }
}
/* 外站图 → 定型的 dataURL：长边压到 1536，带透明的（png / svg / webp / gif）出 png，其余出 jpeg。 */
function normPicDataUrl(dataUrl, type) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w0 = img.naturalWidth || 512, h0 = img.naturalHeight || 512;
        const k = Math.min(1, 1536 / Math.max(w0, h0));
        const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const g = cv.getContext('2d');
        const alpha = /png|svg|webp|gif|icon/i.test(String(type || ''));
        const paper = window.getComputedStyle(document.documentElement).getPropertyValue('--panel').trim()
          || window.getComputedStyle(document.body).backgroundColor;
        if (!alpha) { g.fillStyle = paper; g.fillRect(0, 0, w, h); }
        g.drawImage(img, 0, 0, w, h);
        resolve(cv.toDataURL(alpha ? 'image/png' : 'image/jpeg', 0.9));
      } catch (e) { reject(e); }
    };
    img.onerror = () => reject(new Error('图片读不出来'));
    img.src = dataUrl;
  });
}
const WEB_KIND_ZH = { char: '角色', scene: '场景', prop: '物品', style: '风格' };
const WEB_USE_ZH = { ref: '参考', save: '存进素材库', confirm: '待确认' };
/* 让文字 AI 从剧本里列「需要参考 / 需要存档 / 需要确认」的东西（最多 8 项）。 */
async function webPicTargets(v, signal, host) {
  /* 只拿这一趟范围里的名字去重（「不新建 / 不导入」两档不读素材库）。 */
  const named = (SplitAssets && SplitAssets.resolve) ? (SplitAssets.resolve(v.assetSrc).entries || []) : [];
  const have = named.map(x => String((x && x.name) || '')).filter(Boolean).slice(0, 80);
  /* 指令正文在 Skill（web_refs.json，设置页可改）。 */
  const sys = TextAI.prompt('web_refs');
  const user = '剧本：\n' + String(v.script || '').slice(0, 12000)
    + (v.note ? '\n\n用户备注：' + v.note : '')
    + (have.length ? '\n\n素材库里已有（不要列）：' + have.join('、') : '');
  /* 列清单这一步可能想十几秒：过程面板里逐字吐出 AI 原文（含 JSON），与拆主轮一致。 */
  const txt = window.AiStream
    ? await AiStream.text(REGOf(), sys, user, { host, signal, noTools: true, title: '正在读剧本，找需要参考的东西…' })
    : await TextAI.chat(REGOf(), sys, user, { signal, noTools: true });
  const j = parseJsonLoose(txt);
  const list = (j && Array.isArray(j.items)) ? j.items : [];
  const seen = new Set();
  return list.map(x => {
    const kind = ['char', 'scene', 'prop', 'style'].includes(x && x.kind) ? x.kind : 'prop';
    const use = (Array.isArray(x && x.use) ? x.use : String((x && x.use) || '').split(/[,，\s]+/))
      .map(u => String(u).trim().toLowerCase()).filter(u => WEB_USE_ZH[u]);
    return {
      name: String((x && x.name) || '').trim().slice(0, 12),
      kind,
      use: use.length ? [...new Set(use)] : ['ref'],
      query: String((x && x.query) || '').trim().slice(0, 200),
      why: String((x && x.why) || '').trim().slice(0, 160),
      look: String((x && x.look) || '').trim().slice(0, 300),
      question: String((x && x.question) || '').trim().slice(0, 160),
    };
  }).filter(x => x.name && x.query && !seen.has(x.name) && seen.add(x.name)).slice(0, 8);
}
/* 一项的候选图：搜图 → 逐张经服务端取回 dataURL（缩略图也只能这样画，页面 CSP 不认外站图）。 */
async function webPicCandidates(S, it, signal, onProgress) {
  const d = await S.images({ query: it.query, limit: 10 });
  const rows = (d && d.images) || [];
  const out = [];
  let at = 0;
  const worker = async () => {
    while (at < rows.length && out.length < 6 && !(signal && signal.aborted)) {
      const r = rows[at++];
      try {
        const got = await S.image(r.url);
        if (got && got.dataUrl && !(signal && signal.aborted)) {
          out.push({ src: got.dataUrl, type: got.type, url: r.url, title: r.title || '', domain: r.domain || '' });
          if (onProgress) onProgress();
        }
      } catch (e) { /* 这一张取不回来就跳过 */ }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return out.slice(0, 6);
}
/* 搜图前的「先确认要找什么」：AI 列完清单先摆给用户勾选 / 改搜索词 / 回答待确认问题，
   确认过的才进真正的搜图。返回勾中的 items；null = 用户取消整趟拆分。
   这一层绝不调 S.images —— 「先看清楚要找什么再搜」是这一层的全部意义。 */
async function webPicPreview(items) {
  let root = null, sumEl = null;
  const live = () => items.filter(it => !it.skip);
  const tagHtml = it => '<span class="ui-tag is-line">' + window.esc(WEB_KIND_ZH[it.kind] || '物品') + '</span>'
    + it.use.map(u => '<span class="ui-tag ' + (u === 'confirm' ? 'is-warn' : 'is-line') + '">' + window.esc(WEB_USE_ZH[u]) + '</span>').join('');
  const paintWebPreviewSum = () => {
    if (!sumEl) return;
    const L = live();
    sumEl.textContent = '已勾 ' + L.length + ' / ' + items.length + ' 项 · 只有勾中的才会去搜图并随这一趟发给 AI';
  };
  const paint = () => {
    if (!root) return;
    root.innerHTML = items.map((it, k) => '<section class="ui-card wsp-item' + (it.skip ? ' off' : '') + '" data-k="' + k + '">'
      + '<div class="ui-card-head"><label class="wsp-pick"><input type="checkbox" data-pick="' + k + '"' + (it.skip ? '' : ' checked') + '><b>' + window.esc(it.name) + '</b></label>'
      + tagHtml(it) + '</div>'
      + (it.why ? '<div class="wsp-why">' + window.esc(it.why) + '</div>' : '')
      + (it.look ? '<div class="wsp-why">' + window.esc(it.look) + '</div>' : '')
      + (it.use.includes('confirm') && it.question
        ? '<label class="wsp-ask"><span>' + window.esc(it.question) + '</span><input class="ui-inp" data-ans="' + k + '" value="'
          + window.esc(it.answer) + '" placeholder="写下你的回答（会一起交给拆分 AI）；也可以改下面的搜索词"></label>' : '')
      + '<div class="ui-toolbar"><span class="ui-tag is-line">将按这句搜图</span>'
      + '<input class="ui-inp" data-q="' + k + '" value="' + window.esc(it.query) + '" spellcheck="false" aria-label="搜索词"></div>'
      + '</section>').join('');
    paintWebPreviewSum();
  };
  const r = await window.UiDialog.open({
    size: 'workflow',
    title: '联网找参考 · 先确认要找什么',
    sub: 'AI 读完剧本，先列出这些可能需要参考 / 存进素材库 / 要你确认的东西。勾上的才会去搜图；没勾的这一趟不找，也不发给拆分 AI。搜索词和回答都能改。',
    body(el) {
      el.innerHTML = '<div class="wsp"></div><div class="dlg-hint wsp-sum" role="status"></div>';
      root = el.querySelector('.wsp'); sumEl = el.querySelector('.wsp-sum');
      paint();
      root.addEventListener('change', e => {
        const c = e.target.closest && e.target.closest('[data-pick]');
        if (c) { items[+c.dataset.pick].skip = !c.checked; c.closest('.wsp-item').classList.toggle('off', !c.checked); paintWebPreviewSum(); }
      });
      root.addEventListener('input', e => {
        const a = e.target.closest && e.target.closest('[data-ans]');
        if (a) { items[+a.dataset.ans].answer = a.value; return; }
        const q = e.target.closest && e.target.closest('[data-q]');
        if (q) items[+q.dataset.q].query = q.value;
      });
    },
    onOpen(el) { sumEl = el.closest('dialog').querySelector('.wsp-sum'); paintWebPreviewSum(); },
    actions: [{ label: '取消拆分', value: null }, { label: '按选中的继续', value: 'go', primary: true }],
  });
  if (r !== 'go') return null;
  return live();
}
/* 整轮：返回 { media:[随附素材条目], notes:[发给拆分 AI 的说明] }；null = 用户取消整趟拆分。 */
async function webPicRound(v) {
  const S = await searchMod();
  if (!S || !(await webSearchOn())) {
    Toast.warn('联网搜索没有启用（设置 → 联网搜索），这一趟不找参考');
    return { media: [], notes: [], assets: [], names: [] };
  }
  const ab = new AbortController();
  let dead = false;
  const dlg = PromptReview.openProcess({ size: 'workflow', title: '联网找参考',
    onAbort: () => { dead = true; ab.abort(); } });
  const body = dlg.querySelector('#prBody');
  /* 清单这轮逐字吐在过程面板里（webPicTargets 内走 AiStream.text）—— 不再用固定转圈文案。 */
  let items = [];
  try { items = await webPicTargets(v, ab.signal, body); }
  catch (e) {
    if (dead) return null;
    PromptReview.closeProcess(dlg);
    Toast.warn('没列出要找参考的东西（' + errText(e) + '），这一趟直接拆分');
    return { media: [], notes: [], assets: [], names: [] };
  }
  if (dead) return null;
  if (!items.length) {
    PromptReview.closeProcess(dlg);
    setStatus('剧本里没有需要联网参考的东西，直接拆分');
    return { media: [], notes: [], assets: [], names: [] };
  }
  /* 先摆清单让用户勾：这一层只列 AI 的判断，一张图都不搜。用户取消 = 取消整趟拆分。 */
  PromptReview.closeProcess(dlg);
  const chosen = await webPicPreview(items);
  if (dead || !chosen) return null;
  items = chosen;
  if (!items.length) {
    setStatus('没有勾中要找参考的东西，直接拆分');
    return { media: [], notes: [], assets: [], names: [] };
  }
  /* 用户点头后才开过程面板搜图；改过的搜索词 / 回答已在预览里写回 item。 */
  const dl2 = PromptReview.openProcess({ size: 'workflow', title: '联网找参考',
    onAbort: () => { dead = true; ab.abort(); } });
  const body2 = dl2.querySelector('#prBody');
  const say2 = t => { if (!dead) InlinePolish.loading(body2, t); };
  let got = 0;
  say2('正在搜图：' + items.map(x => x.name).join('、'));
  for (const it of items) {
    if (dead) return null;
    try {
      it.cands = await webPicCandidates(S, it, ab.signal, () => { got++; say2('正在搜图：已取回 ' + got + ' 张'); });
    } catch (e) { it.cands = []; it.err = errText(e); }
  }
  if (dead) return null;
  PromptReview.closeProcess(dl2);
  return await webPicPick(S, items, v);
}
async function webPicPick(S, items, v) {
  /* 「不新建素材（不碰素材库）」那一档：这一趟不往库里写，「存进素材库」那一格不画。 */
  const noLib = !!(v && v.noNew);
  /* 默认：每项勾第一张；AI 建议存档的默认勾「存进素材库」；待确认的先把问题摆出来。 */
  items.forEach(it => {
    it.picked = new Set(it.cands && it.cands.length ? [0] : []);
    it.save = !noLib && it.use.includes('save');     // AI 的建议，用户可在这一页点标签改
    it.saveTouched = false;                          // 用户是否点过「存进素材库」标签（下游据此决定要不要盖掉同名条目的 AI 建议）
    /* 预览页里填过的回答要保住：只补空值，别整句抹掉。 */
    if (it.answer === undefined) it.answer = '';
    it.skip = false;
  });
  let root = null, sumEl = null, goBtn = null;
  const live = () => items.filter(it => !it.skip);
  const paintWebPickSum = () => {
    const L = live();
    const n = L.reduce((k, it) => k + it.picked.size, 0);
    const sv = noLib ? 0 : L.filter(it => it.save && it.picked.size).length;
    const ask = L.filter(it => it.use.includes('confirm') && !String(it.answer || '').trim()).length;
    if (sumEl) sumEl.textContent = '已选 ' + n + ' 张' + (sv ? ' · 标记为存进素材库 ' + sv + ' 项（点标签可改，拆完在「素材确认」里再核）' : '')
      + (ask ? ' · ' + ask + ' 个问题没回答（按 AI 的理解走）' : '')
      + ' · 选中的图作为参考图随这一趟发给 AI，挂到用得上它的镜头';
    if (goBtn) goBtn.textContent = n ? '使用选中的 ' + n + ' 张，继续拆分' : '不用参考图，继续拆分';
  };
  /* 「存进素材库」不再是静态建议标签：点一下切换这一项要不要建档（noLib 档不画）。 */
  const tags = (it, k) => '<span class="ui-tag is-line">' + window.esc(WEB_KIND_ZH[it.kind] || '物品') + '</span>'
    + it.use.map(u => {
      if (u === 'save' && !noLib) {
        return '<button type="button" class="ui-tag ui-tag-btn' + (it.save ? ' on' : '') + '" data-save="' + k + '"'
          + ' aria-pressed="' + !!it.save + '" title="点一下切换：这一项要不要存进素材库">' + window.esc(WEB_USE_ZH[u]) + '</button>';
      }
      return '<span class="ui-tag ' + (u === 'confirm' ? 'is-warn' : 'is-line') + '">' + window.esc(WEB_USE_ZH[u]) + '</span>';
    }).join('');
  const paint = () => {
    if (!root) return;
    root.innerHTML = items.map((it, k) => '<section class="ui-card wsp-item' + (it.skip ? ' off' : '') + '" data-k="' + k + '">'
      + '<div class="ui-card-head"><b>' + window.esc(it.name) + '</b>' + tags(it, k)
      + '<button type="button" class="ui-chipbtn ui-card-act" data-skip="' + k + '">' + (it.skip ? '恢复' : '不要这一项') + '</button></div>'
      + (it.why ? '<div class="wsp-why">' + window.esc(it.why) + '</div>' : '')
      + (it.skip ? '' : (
        (it.use.includes('confirm') && it.question
          ? '<label class="wsp-ask"><span>' + window.esc(it.question) + '</span><input class="ui-inp" data-ans="' + k + '" value="'
            + window.esc(it.answer) + '" placeholder="写下你的回答（会一起交给拆分 AI）；也可以改下面的搜索词重新搜"></label>' : '')
        + '<div class="ui-toolbar"><input class="ui-inp" data-q="' + k + '" value="' + window.esc(it.query) + '" spellcheck="false" aria-label="搜索词">'
        + '<button type="button" class="ghost mini" data-re="' + k + '">重新搜</button>'
        + '<button type="button" class="ghost mini" data-up="' + k + '">本地图片上传（替换 / 补图）</button>'
        + '<input type="file" accept="image/*" data-upf="' + k + '" hidden></div>'
        + (it.busy ? '<div class="empty sm">搜图中…</div>'
          : (it.cands && it.cands.length)
            ? '<div class="ui-tilegrid">' + it.cands.map((c, i) => '<button type="button" class="ui-tile'
              + (it.picked.has(i) ? ' on' : '') + '" data-k="' + k + '" data-i="' + i + '" title="'
              + window.esc((c.title ? c.title + ' · ' : '') + (c.domain || c.url)) + '" aria-pressed="' + it.picked.has(i) + '">'
              + '<img alt="" src="' + window.esc(c.src) + '"><span class="ui-tile-cap">' + window.esc(c.domain || '') + '</span></button>').join('') + '</div>'
            : '<div class="empty sm">' + window.esc(it.err ? '没搜到：' + it.err : '没搜到可用的图，换个词试试') + '</div>')
      )) + '</section>').join('');
    paintWebPickSum();
  };
  const picked = await window.UiDialog.open({
    size: 'workflow',
    title: '联网找参考',
    sub: 'AI 读完剧本，觉得下面这些要先看一眼真图、存下来或问你一声。挑图（搜得不对就本地上传替换、没搜到也能自己补）、回答问题、点「存进素材库」标签改建议；然后继续拆分。',
    body(el) {
      el.innerHTML = '<div class="wsp"></div><div class="dlg-hint wsp-sum" role="status"></div>';
      root = el.querySelector('.wsp'); sumEl = el.querySelector('.wsp-sum');
      paint();
      root.addEventListener('input', e => {
        const a = e.target.closest && e.target.closest('[data-ans]');
        if (a) { items[+a.dataset.ans].answer = a.value; paintWebPickSum(); }
      });
      /* 本地上传：压缩 → dataURL（CSP 不认 blob: / 外站图），作为新候选 push 且只勾它 ——
         这就是「替换 AI 搜到的那张」；原本没搜到（cands 空）时等同于用户自己补图。 */
      root.addEventListener('change', async e => {
        const f = e.target.closest && e.target.closest('[data-upf]');
        if (!f || !f.files || !f.files.length) return;
        const k = +f.dataset.upf, it = items[k], file = f.files[0];
        try {
          const src = await AssetTransfer.toDataURL(await compressImg(file));
          it.cands = (it.cands || []).concat([{ src, type: file.type, url: '', title: file.name, domain: '本地上传', local: true }]);
          it.picked = new Set([it.cands.length - 1]);
          it.err = '';
          paint();
          Toast.ok('已用本地图片替换「' + it.name + '」的参考图');
        } catch (err) { Toast.warn('这张图读不出来：' + errText(err)); }
      });
      root.addEventListener('click', async e => {
        const b = e.target.closest('.ui-tile');
        if (b) {
          const it = items[+b.dataset.k], i = +b.dataset.i, set = it.picked;
          if (set.has(i)) set.delete(i); else set.add(i);
          b.classList.toggle('on', set.has(i)); b.setAttribute('aria-pressed', String(set.has(i)));
          paintWebPickSum();
          return;
        }
        const sk = e.target.closest('[data-skip]');
        if (sk) { const it = items[+sk.dataset.skip]; it.skip = !it.skip; paint(); return; }
        const sv = e.target.closest('[data-save]');
        if (sv) {
          const it = items[+sv.dataset.save];
          it.save = !it.save; it.saveTouched = true;   // 用户定过：下游同名条目不许再拿 AI 建议盖回来
          paint(); return;
        }
        const up = e.target.closest('[data-up]');
        if (up) {
          const inp = root.querySelector('[data-upf="' + up.dataset.up + '"]');
          if (inp) inp.click();
          return;
        }
        const re = e.target.closest('[data-re]');
        if (re) {
          const k = +re.dataset.re, it = items[k];
          const inp = root.querySelector('[data-q="' + k + '"]');
          const q = String((inp && inp.value) || '').trim();
          if (!q) return;
          it.query = q; it.busy = true; it.err = ''; paint();
          try { it.cands = await webPicCandidates(S, it, null); } catch (err) { it.cands = []; it.err = errText(err); }
          it.busy = false;
          it.picked = new Set(it.cands.length ? [0] : []);
          paint();
        }
      });
      root.addEventListener('keydown', e => {
        const inp = e.target.closest && e.target.closest('[data-q]');
        if (inp && e.key === 'Enter') { e.preventDefault(); const b = root.querySelector('[data-re="' + inp.dataset.q + '"]'); if (b) b.click(); }
      });
    },
    onOpen(el) {
      goBtn = el.closest('dialog').querySelector('.pr-foot .pri');
      paintWebPickSum();
    },
    actions: [{ label: '取消拆分', value: null }, { label: '继续', value: 'go', primary: true }],
  });
  if (picked !== 'go') return null;
  const media = [], notes = [], assets = [], names = [];
  let fail = 0;
  for (const it of live()) {
    const ans = String(it.answer || '').trim();
    if (it.use.includes('confirm') && it.question) {
      notes.push('「' + it.name + '」：' + it.question + ' → ' + (ans || '用户没回答，按「' + it.query + '」这个理解'));
    }
    const idx = [...it.picked].sort((a, b) => a - b);
    const srcs = [];
    for (let n = 0; n < idx.length; n++) {
      const c = it.cands[idx[n]];
      try { srcs.push(await normPicDataUrl(c.src, c.type)); } catch (e) { fail++; }
    }
    if (!srcs.length) continue;
    const kz = WEB_KIND_ZH[it.kind] || '物品';
    srcs.forEach((src, n) => media.push({ kind: 'image', src, webPic: true,
      label: WEB_PIC_PREFIX + kz + '·' + it.name + (srcs.length > 1 ? '（' + (n + 1) + '）' : '') }));
    const atRef = it.kind !== 'style' && !noLib;
    if (atRef) names.push(it.name);
    notes.push('搜索图「' + it.name + '」（' + kz + '，用途：' + it.use.map(u => WEB_USE_ZH[u]).join(' / ') + '）：' + (it.why || '')
      + (atRef ? '；提示词里写 @' + it.name + ' 引用它' : ''));
    /* 素材确认的候选：风格类不进（它不是一条素材）；「不碰素材库」那一档整批不进。 */
    if (atRef) assets.push({ name: it.name, kind: it.kind, why: it.why, pic: srcs[0], aiSave: !!it.save,
      saveTouched: !!it.saveTouched, look: [it.look, ans].filter(Boolean).join('；') });
  }
  if (fail) Toast.warn(fail + ' 张参考图读不出来，没带上');
  return { media, notes, assets, names };
}
/* 「AI 先挑，我再增删」：范围里的条目全列出来，AI 挑中的先勾上；可搜、可勾、可放开看整个素材库。
   返回最终那一份（同时写回 st），null = 用户取消整趟拆分。 */
async function pickAssetsDialog(v, st) {
  const D = window.Chars;
  const scope = SplitAssets.resolve(v.assetSrc).entries;
  const aiSet = new Set((st.picked || []).map(x => x && x.id).filter(Boolean));
  const chosen = new Set(aiSet);
  let showAll = false, q = '';
  let listEl = null, sumEl = null;
  const pool = () => (showAll ? SplitAssets.named() : scope);
  const paint = () => {
    if (!listEl) return;
    const k = q.trim().toLowerCase();
    const rows = pool().filter(x => !k || String(x.name || '').toLowerCase().indexOf(k) >= 0
      || String((D && D.descOf && D.descOf(x)) || '').toLowerCase().indexOf(k) >= 0);
    listEl.innerHTML = rows.length ? rows.map(x => {
      const pic = (D && D.picOf && D.picOf(x)) || '';
      const desc = String((D && D.descOf && D.descOf(x)) || '').replace(/\s+/g, ' ').slice(0, 80);
      return '<label class="ui-pickrow' + (chosen.has(x.id) ? ' on' : '') + '"><input type="checkbox" data-id="' + window.esc(x.id) + '"'
        + (chosen.has(x.id) ? ' checked' : '') + '>'
        + (pic ? '<img class="ui-pickrow-thumb" alt="" src="' + window.esc(pic) + '">' : '<span class="ui-pickrow-thumb">无图</span>')
        + '<span class="ui-pickrow-txt"><b>' + window.esc(x.name) + '</b><span class="meta">' + window.esc(D.libKindZh(x))
        + (aiSet.has(x.id) ? ' · AI 选的' : '') + (scope.indexOf(x) < 0 ? ' · 范围外' : '') + '</span>'
        + '<span class="sub">' + window.esc(desc || '（没有描述）') + '</span></span></label>';
    }).join('') : '<div class="empty">没有匹配的素材</div>';
    const all = SplitAssets.named();
    const n = all.filter(x => chosen.has(x.id)).length;
    if (sumEl) sumEl.textContent = '已选 ' + n + ' 条（AI 选了 ' + aiSet.size + ' 条）· 选中的会交给拆分 AI，提示词里用 @名字 引用并自动挂图';
  };
  const r = await window.UiDialog.open({
    size: 'workflow',
    title: '这一次要用的素材',
    sub: '素材范围：' + SplitAssets.scopeText(v.assetSrc) + '。AI 按剧本先挑了一遍，你可以增删。',
    body(el) {
      el.innerHTML = '<div class="ui-toolbar" style="margin-bottom: var(--sp-12)"><input class="ui-inp aps-q" placeholder="搜名字或描述" spellcheck="false">'
        + (scope.length < SplitAssets.named().length ? '<label class="pf-check-l"><input type="checkbox" class="aps-all"><span>显示整个素材库</span></label>' : '')
        + '<button type="button" class="ghost mini" data-aps="ai">只用 AI 选的</button>'
        + '<button type="button" class="ghost mini" data-aps="none">全不选</button></div>'
        + '<div class="ui-pickgrid aps-list"></div><div class="dlg-hint aps-sum" role="status"></div>';
      listEl = el.querySelector('.aps-list'); sumEl = el.querySelector('.aps-sum');
      el.querySelector('.aps-q').oninput = e => { q = e.target.value; paint(); };
      const allBox = el.querySelector('.aps-all');
      if (allBox) allBox.onchange = () => { showAll = allBox.checked; paint(); };
      el.querySelector('[data-aps="ai"]').onclick = () => { chosen.clear(); aiSet.forEach(id => chosen.add(id)); paint(); };
      el.querySelector('[data-aps="none"]').onclick = () => { chosen.clear(); paint(); };
      listEl.addEventListener('change', e => {
        const c = e.target.closest && e.target.closest('input[data-id]');
        if (!c) return;
        if (c.checked) chosen.add(c.dataset.id); else chosen.delete(c.dataset.id);
        c.closest('.ui-pickrow').classList.toggle('on', c.checked);
        paint();
      });
      paint();
    },
    actions: [{ label: '取消拆分', value: null }, { label: '用选中的素材继续', value: 'go', primary: true }],
  });
  if (r !== 'go') return null;
  const all = SplitAssets.named();
  const fin = all.filter(x => chosen.has(x.id));
  const added = fin.filter(x => !aiSet.has(x.id)).length;
  const removed = [...aiSet].filter(id => !chosen.has(id)).length;
  SplitAssets.restage(st, fin, added, removed);
  return fin;
}
function bindWebPicsToLib(shots, saved) {
  const D = window.Chars;
  if (!D || !saved || !saved.length) return 0;
  const bySrc = new Map();
  saved.forEach(x => {
    const pic = (D.refPicOf ? D.refPicOf(x) : (x && (x.face || x.img))) || '';
    if (pic && x && x.id && x.name) bySrc.set(pic, x);
  });
  if (!bySrc.size) return 0;
  let n = 0;
  const fixHolder = c => {
    if (!c) return;
    const imgs = Array.isArray(c.refImages) ? c.refImages : [];
    const metas = Array.isArray(c.refMeta) ? c.refMeta : (c.refMeta = []);
    imgs.forEach((src, i) => {
      const x = bySrc.get(src);
      if (!x) return;
      const m = metas[i] || (metas[i] = { id: null, label: null });
      if (m.id === x.id) return;
      if (m.label && !/^@?搜索图·/.test(String(m.label))) return;   // 别的来源的同一张图：不抢
      m.id = x.id; m.label = String(x.name); n++;
    });
    (Array.isArray(c.refParked) ? c.refParked : []).forEach(p => {
      const x = p && bySrc.get(p.src);
      if (!x) return;
      p.meta = Object.assign({}, p.meta || {}, { id: x.id, label: String(x.name) }); n++;
    });
  };
  (shots || []).forEach(sh => (sh && sh.candidates || []).forEach(fixHolder));
  return n;
}
async function aiStoryboard() {
  /* 上一趟还在真跑（挑素材 / 反问判断 / 流式拆分）就不重开：两趟并发会抢同一个流式面板，
     写出来的字两趟叠在一起分不清是谁的。问答摆出来等人回答时不算忙 —— 那一趟用户可能已经
     不想要了，重开一趟由 splitUI 换人作废旧的（见 renderSplitPanel 那段说明）。 */
  if ((splitRun && !splitRun.dead) || (splitUI && splitUI.busy)) { Toast.warn('上一趟拆分还没结束，等它出结果再来'); return; }
  /* 「项目引用规则」：已启用的 Skill 声明了哪些素材组 / 引用写成什么样子（设置页可改）。
     读不到就当没有声明（默认写法、全部组都在下拉里）—— 读不到不是错，按默认走。 */
  const project = projOf();
  const refRule = (window.WbSkills && WbSkills.refRule) ? await WbSkills.refRule() : { assetGroups: [] };
  if (projOf() !== project) return;
  /* 「素材范围」那一排的名单这一刻现数（新加了素材不必重开页面）；
     这一行**永远画** —— 库还是空的也照样给「不新建素材 / 不导入素材」两项：
     「这台机器还没攒素材」不该让这一行整个消失。
     Skill 声明的组**排在前面**（不排除其它组）。 */
  const scopes = SplitAssets.scopes(refRule.assetGroups);
  /* 文件 → 随附素材条目（{label, src, kind}）：图片就地压缩定型，音视频原样转 dataURL
     （体积上限由 prepareMedia 的能力声明管，超了照实报「没带」）。 */
  const kindOfFile = f => /^video\//.test(f && f.type) ? 'video'
    : /^audio\//.test(f && f.type) ? 'audio' : 'image';
  const KIND_ZH = { image: '图片', video: '视频', audio: '音频' };
  const toMediaEntry = async (f, kind) => {
    const blob = kind === 'image' ? await compressImg(f) : f;
    return { kind, label: (f && f.name) || '素材', src: await AssetTransfer.toDataURL(blob) };
  };
  const fields = [
    { key: 'script', type: 'textarea', label: '剧本 / 修改要求', placeholder: '故事、旁白或分镜草稿' },
    /* 随附素材：图片 / 视频 / 音频一起收。挑图时就地定型 dataURL（blob: 地址必须当场定型，
       对齐 ref.js 那条 applyFrameEntry 的做法）；读不出来的照实报数，不带残条。
       缩略点开走公共灯箱（view 交给页面）；文字型号不支持的种类由能力闸逐件说清「没带」。 */
    { key: 'media', type: 'pics', label: '随附素材', value: [], pickLabel: '添加素材',
      kinds: ['image', 'video', 'audio'],
      view: (it, all) => { try { window.Wb.lightbox.open(it, all || [it]); } catch (e) { /* 灯箱没就绪就当没点 */ } },
      onFile: async f => toMediaEntry(f, kindOfFile(f)),
      pick: async api => {
        const got = await AssetPicker.open({ types: ['图片', '视频', '音频'], multiple: true, title: '挑随附素材' });
        if (!got || !got.length) return;
        const cur = (api.values().media || []).slice();
        let fail = 0;
        for (const e of got) {
          try {
            const zh = String(e.type || '图片');
            const kind = zh === '视频' ? 'video' : zh === '音频' ? 'audio' : 'image';
            let entry;
            if (e.file) entry = await toMediaEntry(e.file, kind);
            else {
              const src = await toDataURL(e.src);
              entry = { kind, label: e.name || '', src };
            }
            cur.push(entry);
          } catch (err) { fail++; }
        }
        if (fail) Toast.warn(fail + ' 份素材读不出来，没带上');
        if (cur.length) api.set('media', cur);
      } },
  ];
  const scopeVal = SplitAssets.last();
  fields.push({ key: 'assetSrc', type: 'select', label: '素材范围', value: scopeVal, options: scopes });
  /* 「不新建素材」勾选框：**默认不勾**（不勾 = 允许新建 = 旧行为）——
     「默认不新建」由档位 'no-new' 承担，这颗勾选框是选了别的档位之后的额外一道。
     档位就是 'no-new' 时整行藏起来（那一档本来就不建新档，不必再问一次）。 */
  fields.push({ key: 'assetNoNew', type: 'checkbox', label: '不新建素材', hint: '不往素材库建新档',
    value: SplitAssets.lastNoNew() === '1', hidden: scopeVal === SplitAssets.NO_NEW });
  /* 联网找参考（开关，记住上次的选择）：没启用联网搜索时照样画，说明里讲清要去哪开。 */
  const searchOn = await webSearchOn();
  if (projOf() !== project) return;
  fields.push({ key: 'webPics', type: 'checkbox', label: '联网找参考',
    value: searchOn && webPicsLast(),
    hint: searchOn
      ? '拆分前先让 AI 找出需要参考图、需要存进素材库或需要你确认的东西，联网搜图给你挑'
      : '需要先在「设置 → 联网搜索」里启用' });
  fields.push({ key: 'note', type: 'text', label: '备注（可选）',
    placeholder: '风格、节奏等要求', hint: '不写入提示词' });
  const v = await PromptForm.open({
    size: 'workflow',
    title: '拆分镜',
    okLabel: '开始',
    fields,
    /* 换档位时把「不新建素材」那一行藏 / 露（'no-new' 档本身就不建新档，不必再问一次）。 */
    onChange: (key, api) => {
      if (key !== 'assetSrc') return;
      const cur = String((api.values().assetSrc) || '');
      api.set('assetNoNew', { hidden: cur === SplitAssets.NO_NEW });
    },
    validate: o => splitScriptGate(o.script),
  });
  if (!v || projOf() !== project) return;
  if (v.assetSrc) SplitAssets.remember(v.assetSrc);
  /* 勾选框那一行藏着时不递值（forms.js 的规矩）—— 那时档位是 'no-new'，本来就不建新档。 */
  if (v.assetNoNew !== undefined) SplitAssets.rememberNoNew(v.assetNoNew);
  if (v.webPics !== undefined) webPicsRemember(!!v.webPics);
  /* 「素材范围优先」跟着这一趟走（Skill 声明了哪些组排在前面）。 */
  v.refRule = refRule;
  /* 这一趟建不建新素材：入表单那一刻定下来，一趟之内不改口
     （审查弹窗里的「重新规划」「按这句再改」沿用同一份）。 */
  v.noNew = SplitAssets.noNewOf(v.assetSrc, v.assetNoNew);
  await aiBoardRun(v);
}
/* 第 4 段喂给 AI 的那份清单：`items` 是**扁平**的镜头数组（场名在每一项上），
   而 `boardListText` 认的是 `snapBoard` 那一份按场分组的样子。
   这里把扁平的按场名并成组 —— 判据是「在几个镜头里反复出现」，
   AI 要看得见「第几镜、第几镜」才知道那是反复出现。ref 原样带上（follow 轮要照抄）。 */
function boardListOfItems(items) {
  const byScene = new Map();
  (items || []).forEach(it => {
    const k = String((it && it.scene) || '');
    if (!byScene.has(k)) byScene.set(k, []);
    byScene.get(k).push(it);
  });
  const scenes = [];
  byScene.forEach((list, name) => {
    scenes.push({ n: scenes.length + 1, sc: { id: name, name: name }, name: name,
      shots: list.map((t, i) => ({ n: i + 1, ref: String(t.ref || ''),
        sh: { id: t.key || (name + '·' + (i + 1)) },
        name: t.name || '', prompt: String(t.text || '').trim(),
        dur: Number(t.dur) > 0 ? Number(t.dur) : 0,
        chain: t.chain === 'tail' ? 'tail' : '',
        /* 型号与配置也带回去（与 snapBoard 的 `cfgText` 同一份拼法）：AI 改这一镜时
           要看得见它现在是什么型号、哪些配置，才不会把「换成横屏」当成改提示词。 */
        cfgText: (() => {
          const c = t.cfg || t.base;
          return c ? ShotCfg.summaryOf(c, shotCatalog(), { withDur: false }) : '';
        })(),
        /* 挂图跟着行走（「按这句再改」的快照把图号原样带回来）：AI 要看得见「这一镜挂了哪几张」
           才能在改这一镜时说清图是留是换（图N 对照消息末尾的【随附素材】清单）。 */
        pics: Array.isArray(t.pics) ? t.pics : [] })) });
  });
  return boardListText(scenes);
}

/* 把 AI 回的每一行「型号 + params」按**声明**归一（判据只在 `shot-cfg.js`，这里不认第二个型号表）。
   · 现有镜头（带 shotId）：底稿取这一镜的默认候选 —— AI 没点名配置时 `cfg = null`，落盘一个字都不动；
   · 新镜头：底稿取一条新镜头的默认候选（只为估价与展示，不落盘）；
   · `it.base` 挂在行上：`cfg` 为空时估价仍按「这一镜现在是什么」算，不拿 0 充数。
   非 strict：认不出 / 越界 / 不认识的键都会**回落并记一条**（`cfgNotes`），不拦这一趟拆分；
   这些说明进审查弹窗的报数，让用户知道哪几处被程序收正了。 */
function normalizeItems(items, scenes, cat) {
  const shotById = id => {
    for (const sc of scenes || []) {
      const hit = ((sc && sc.shots) || []).find(x => x && x.id === id);
      if (hit) return hit;
    }
    return null;
  };
  let fresh = null;
  return (items || []).map(it => {
    if (!it) return it;
    const sh = it.upd && it.shotId ? shotById(it.shotId) : null;
    if (!sh) { fresh = fresh || newShot(); }
    const base = defaultTakeOf(sh || fresh);
    let r = { cfg: null, notes: [] };
    try {
      r = ShotCfg.normalize({ model: it.model, duration: it.dur, params: it.params, chain: it.chain }, {
        catalog: cat, base: base, chain: it.chain === 'tail', canDur: durWritable(),
      });
    } catch (e) {
      /* 非 strict 不该抛；真抛了也不能让整趟拆分白跑 —— 这一行按「不动配置」处理并说一句。 */
      r = { cfg: null, notes: ['配置没认出来（' + errText(e) + '），这一镜按原样'] };
    }
    it.cfg = r.cfg;
    it.base = base ? ShotCfg.cfgOfTake(base, cat) : null;
    if (r.notes.length) it.cfgNotes = r.notes;
    /* 时长以归一后的为准（型号上限夹过）：长镜头拆分与落盘都读这一个数。 */
    if (r.cfg && r.cfg.dur != null) it.dur = r.cfg.dur;
    return it;
  });
}

/* 审查弹窗「型号与配置」那一条的适配器：公共弹窗（forms.js）不认识型号目录，也不认识任何
   配置键 —— 它只按 `fields()` 画控件、把改动交回来；认型号、按声明回落、写回 cfg 全在这里。
   `catalog` 也递过去：型号下拉按平台分组就靠它（弹窗不自己请求目录）。
   六个方法的分工与 plan 一致：fields / advDecls / setModel / setParam / readAdv，另加
   `start`（第一次改时把底稿落实成可写的 cfg）与 `toggleTopBool`（磁贴翻状态要问声明默认值）。 */
function cfgAdapter(cat) {
  const curOf = row => (row && (row.cfg || row.base)) || null;
  const baseCfgOf = row => {
    const c = curOf(row);
    if (!c) return null;
    const out = JSON.parse(JSON.stringify(c));
    if (!out.adv || typeof out.adv !== 'object') out.adv = { bools: {}, topBools: {}, shape: {} };
    if (!out.opts || typeof out.opts !== 'object') out.opts = {};
    if (out.modelChosen === undefined) out.modelChosen = !!(out.model && out.model !== 'auto');
    return out;
  };
  const optOf = row => ({
    catalog: cat, base: (row && row.base) || null,
    chain: !!(row && row.chain === 'tail'), canDur: durWritable(),
  });
  /* 适配器只负责把「这一行」递给 shot-cfg 的纯件：画什么 / 写哪儿全不在这里重写。 */
  return {
    catalog: cat,
    start: baseCfgOf,
    fields(row) {
      const c = curOf(row);
      return c ? ShotCfg.fieldsOf(c, cat, { combo: c.combo }) : [];
    },
    advDecls(row) {
      const c = curOf(row);
      return c ? ShotCfg.advDeclsOf(c, cat) : { bools: [], topBools: [], shape: [], count: 0 };
    },
    advHTML(row) {
      const c = curOf(row);
      return c ? ShotCfg.advHtmlOf(c, cat) : '';
    },
    setModel(row, key) {
      if (!row) return;
      if (!key) { row.cfg = null; return; }
      const c = row.cfg || baseCfgOf(row);
      if (!c) return;
      const r = ShotCfg.rebaseToModel(c, key, optOf(row));
      if (!r.cfg) return;
      r.cfg.base = row.base || null;
      row.cfg = r.cfg;
      if (r.cfg.dur != null) row.dur = r.cfg.dur;
      row.cfgNotes = r.notes;
    },
    setParam(row, key, value) {
      const c = row.cfg || baseCfgOf(row);
      if (!c) return;
      const r = ShotCfg.writeParam(c, cat, key, value, optOf(row));
      if (!r.cfg) return;
      row.cfg = r.cfg;
      if (r.cfg.dur != null) row.dur = r.cfg.dur;
    },
    readAdv(row, root) {
      const c = row && row.cfg;
      return c ? ShotCfg.readAdvOf(c, cat, root) : null;
    },
    toggleTopBool(row, key) {
      const c = row && (row.cfg || baseCfgOf(row));
      if (!c) return;
      ShotCfg.toggleTopBoolOf(c, cat, key);
      row.cfg = c;
    },
  };
}

/* 统一链：素材挑选 → 反问 → 一次 AI 调用（split 契约）→ 审查 → 落盘。 */
const splitInFlight = createInFlight();
function aiBoardRun(v) {
  if (splitInFlight.has('split')) { Toast.warn('上一趟拆分还没结束'); return splitInFlight.run('split', () => {}); }
  return splitInFlight.run('split', () => aiBoardRunOnce(v));
}
async function aiBoardRunOnce(v) {
  const run = { dead: false, project: projOf(), ctl: new AbortController() };
  run.boardPrint = fingerprintOf((run.project.scenes || []).map(sc => [sc.id, (sc.shots || []).map(sh => [sh.id, (sh.candidates || []).map(c => [c.vid, c.prompt])])]));
  splitRun = run;
  /* 第 0 步（开关开着才有）：联网找参考，挑中的图并进随附素材（排在用户自己附的后面）。 */
  if (v.webPics) {
    const extra = await webPicRound(v);
    if (!splitAlive(run)) return;
    if (extra === null) { splitRun = null; setStatus('已取消'); return; }
    if (extra.media.length) v.media = (v.media || []).concat(extra.media);
    /* 挑过图的条目进拆分结果的「素材确认」；拆分 AI 写成 @名字 的那几个，没存的落盘时改回文字。 */
    v.webAssets = extra.assets || [];
    v.webNames = extra.names || [];
    /* 待确认的回答与每张搜索图的用途：并进这一趟「发给 AI 的备注」（只进请求，不落进提示词）。 */
    if (extra.notes.length) {
      v.note = [String(v.note || '').trim(), '【联网找参考】' + extra.notes.join('；')].filter(Boolean).join('\n');
    }
  }
  /* 随附素材 → 多模态输入（挑的时候已定型 dataURL，这里只过能力闸）。 */
  const mediaPrep = await prepareAttachments(v.media);
  /* 审查弹窗的图片表：默认就是这趟随附图；AI 解析出镜头后会把「已有参考图」追加成副本表
     （见 withRefPics），弹窗渲染与落盘都读这一份。初始化成原表，让「重新规划」等未重解析的
     路径仍有表可用。 */
  let reviewPics = mediaPrep.pics;
  if (!splitAlive(run)) return;
  /* AI 写了但对不上的 ref / 图号（每轮重算）：弹窗 sub 照实报数。 */
  let draftPicUnknown = 0;
  /* AI 点给「接上一镜」镜头的图号：首尾帧与参考图互斥，这些图不会挂；弹窗 sub 与落盘报告照实报数。 */
  let draftPicChain = [];
  /* AI 回的 title（短片命名用；审查弹窗 sub 也报）。 */
  let lastParsed = null;
  /* AI 标成「已并入上一镜」的现有镜头（shotId → {ref, scene}）：跨「按这句再改」几轮累积，
     落盘时删掉。后来哪一轮又把它当「改」带回来了，就从这份里摘掉（以改为准）。 */
  const dropMap = new Map();
  const takeDrops = (parsed, reset) => {
    if (reset) dropMap.clear();
    ((parsed && parsed.drops) || []).forEach(d => dropMap.set(d.shotId, d));
    ((parsed && parsed.items) || []).forEach(it => { if (it && it.upd && it.shotId) dropMap.delete(it.shotId); });
  };
  /* 素材只问一次：审查弹窗里点「重新规划」重跑这一趟时复用同一份挑中名单，
     不然每次重试都多问一遍文字 AI（多扣一次 tokens，而挑出来的还是那几条）。 */
  let staged = null;
  /* 反问那一轮的回答（'' = 没问出来 / 用户跳过；非空 = 逐题答的正文）。一趟只问一次：
     生成轮与「重新规划」都按这一份跑 —— 答案在生成轮是硬约束，重新问一遍等于替用户改主意。 */
  let answers = null;
  /* 新素材（要建档的那些角色/场景/物品）也只问一次：同样在「重新规划」时复用。
     这一趟不建新档时（'no-new' 档或勾了「不新建素材」）：**不问** AI「哪些要新建」——
     省一次文字 AI 调用，审查弹窗也不画「待建素材」那一块。 */
  const noNew = !!v.noNew;
  let newAssets = noNew ? { raw: [], plan: [], skipped: [] } : null;
  /* ask() 最近一次拆出的镜头清单：审查弹窗里「重新规划（新素材）」只重问第 4 段。 */
  let lastOut = null;
  /* 用户在审查弹窗里**最终认下的**那几条（可逐条改 / 可删）—— 落盘按这一份建档。 */
  let chosenAssets = null;
  /* 长镜头拆分的报数（note / impossible）：弹窗 sub 与落盘报告都读这一份，重跑时跟着换。 */
  let splitInfo = null;
  /* 素材挑选也收进过程面板：范围内有条目时它是**真的一次文字 AI 调用**，
     干等没有下文看起来就像卡死了。同一趟只挑一次（staged 记住）。 */
  /* 「素材范围」管到底：AI 看得见的名单（`{cast}`）、落盘时按 @名字 去库里拿图，都只在这一批里。
     「不新建」「不导入」两档这一批是空的 —— 以前 `{cast}` 照旧塞进整个素材库，
     AI 照着名单写了 @名字，落盘又按全库挂图，等于「不碰素材库」没生效。 */
  const scopePool = SplitAssets.resolve(v.assetSrc).entries.slice();
  let castText = scopePool.length ? BoardVars.castOf(scopePool)
    : '（这一趟不使用素材库：不要用 @名字 引用素材库里的条目，人物、场景、物品都在提示词里用文字写清外貌；'
      + (v.noNew ? '也不要新建素材）' : '需要反复出现的主体可以按要求起新名）');
  const ensureStaged = async () => {
    if (staged) return staged;
    /* 范围里有条目时：AI 先挑一遍 → 摆出来让用户增删（「AI 先挑，我再增删」）。
       这一步在拆分的过程弹窗开出来**之前**做（自己开一张过程卡、挑完关掉），
       否则挑素材那张弹窗会把过程弹窗顶掉。范围是空的（不新建 / 不导入）就不问也不摆。 */
    const scopeN = SplitAssets.resolve(v.assetSrc).entries.length;
    let pdlg = null, stageHost = null;
    if (scopeN && !splitDlg) {
      pdlg = PromptReview.openProcess({ size: 'workflow', title: '挑这一次要用的素材',
        onAbort: () => { run.dead = true; } });
      stageHost = pdlg.querySelector('#prBody');
    } else {
      const mine = { phase: 'stream', busy: true, note: '正在按素材范围挑这一次要用的素材…' };
      splitUI = mine;
      stageHost = splitHost(run);
    }
    const st = await SplitAssets.stage(REGOf(), v.script, v.assetSrc, v.refRule, {
      host: stageHost, signal: run.ctl.signal, streamChat: window.AiStream ? ((...a) => AiStream.text(...a)) : null,
    });
    if (pdlg) PromptReview.closeProcess(pdlg);
    else if (splitUI && splitUI.phase === 'stream') { splitUI = null; if (stageHost) stageHost.innerHTML = ''; }
    if (!splitAlive(run)) { staged = st; return staged; }
    if (st.warn) Toast.warn(st.warn);
    if (scopeN && pdlg) {
      const fin = await pickAssetsDialog(v, st);
      if (fin === null) { run.dead = true; splitRun = null; setStatus('已取消'); staged = st; return staged; }
    }
    staged = st;
    /* 用户手加的、范围外的条目也进这一趟的名单与挂图池。 */
    (staged.picked || []).forEach(x => { if (scopePool.indexOf(x) < 0) scopePool.push(x); });
    castText = scopePool.length ? BoardVars.castOf(scopePool) : castText;
    return staged;
  };
  /* 现有清单是不是只有空占位：每一场都还是默认名、每一镜都还没动过 ——
     这时清单不喂给 AI（它会把空占位当「已有分镜」而缩手），正文改说「从零拆一份」。 */
  const boardFresh = (projOf().scenes || []).every(sc =>
    isDefaultSceneName(sc && sc.name) && ((sc && sc.shots) || []).every(isUntouchedShot));
  const boardText = boardFresh ? '' : boardListText(snapBoard(projOf().scenes));
  /* Skill 正文里的变量这一趟怎么填（反问轮 / 生成轮 / 新素材判定三处同一份，board 由各处给）：
     · `{what}`   —— 这一次的正文 / 修改要求
     · `{cast}`   —— 本项目素材库里的角色 / 场景 / 物品名单（含外貌与音色）
     · `{assets}` —— 这一次选中的那批素材（完整描述）
     · `{board}`  —— 现有分镜清单（带 ref 编号）
     · `{dur}`    —— 时长区间那句 */
  const varsOf = (boardText2, what) => BoardVars.vars({
    what: what === undefined ? (v.script || '') : String(what || ''),
    cast: castText,
    assets: (staged && staged.picked && staged.picked.length)
      ? BoardVars.assetsOf(staged.picked, x => (window.Chars && Chars.descOf) ? Chars.descOf(x) : '')
      : '（这一次没有选中的素材）',
    board: boardText2 == null ? boardText : boardText2,
    dur: boardDurNote(),
    models: modelsTextOf(),
  });
  /* 第 4 段：问「这份方案里有哪些主体要新建素材」。ask() 首趟与
     「重新规划（新素材）」那颗共用 —— 后者只调它，不重跑拆分那一段。 */
  const stageAssetsOf = async (out) => {
    const mine = { phase: 'stream', busy: true, note: '正在看这份方案里有哪些要新建的素材…' };
    splitUI = mine;
    try {
      setStatus('<span class="meta">正在看这份方案里有哪些要新建的素材…</span>');
      const av = varsOf(boardListOfItems(out));
      newAssets = await BoardAssets.stage({
        reg: REGOf(), shots: out, existing: SplitAssets.named(),
        sys: fillSkillVars(TextAI.prompt('board_assets'), av),
        text: boardListOfItems(out),
        TextAI: window.TextAI, parseJsonLoose,
        streamChat: window.AiStream ? ((...a) => AiStream.text(...a)) : null,
        signal: run.ctl.signal,
        host: splitHost(run),
      });
      newAssets.plan = confirmRowsOf(newAssets, v.webAssets || []);
    } catch (e) {
      newAssets = { raw: [], plan: [], skipped: [], warn: '没问成新素材（' + errText(e) + '），这一次不建新素材' };
      Toast.warn(newAssets.warn);
    }
    if (splitUI === mine) splitUI = null;
  };
  /* 系统提示词与正文这一趟只有一份拼法：反问轮与生成轮各取一次 —— 同源。 */
  const sysOfRun = () => `${TL_SYS_COMMON}
${fillSkillVars(splitSysOf(), varsOf())}
约束：由你决定拆几个镜头、每一镜多长。${boardDurNote()}${staged.rule}`;
  const userOfRun = () => `剧本/修改要求：\n${v.script}` + userNoteLine(v)
    + (boardText
      ? ('\n\n当前已有分镜（清单里的 ref 就是镜头编号）：只输出要改的镜头（overrides 里带 ref、只写改的字段）'
        + '和要新增的镜头（adds；场景名照抄已有场景名才能归并）；没提到的镜头原样保留，不要输出。'
        + '别重复已有的镜头）:\n' + boardText)
      : '\n\n当前还没有实际分镜（只有空占位）：全部镜头放进 adds，从零拆一份。');
  const ask = async () => {
    await ensureStaged();
    if (!splitAlive(run)) return null;
    const sys = sysOfRun();
    /* 反问那一轮用户答过的东西随正文一起交上去（TextAI.answersNote 是唯一一份拼法）：
       每条答案都是硬约束。 */
    const an = TextAI.answersNote(answers || '');
    /* 长剧本动辄十几二十秒：边收边显 —— 宿主就是那张过程弹窗的正文格。 */
    const mineUI = { phase: 'stream', busy: true };
    splitUI = mineUI;
    let txt;
    try {
      txt = await AiStream.text(REGOf(), sys, userOfRun() + (an ? '\n\n' + an : ''),
        { host: splitHost(run), title: 'AI 正在拆分镜…', media: mediaPrep.media, signal: run.ctl.signal });
    } finally {
      /* 流断了 / 用户停了也让 busy 归零：留着它下一次点「拆分镜」会被自己挡在门外 */
      if (splitUI === mineUI) splitUI = null;
    }
    if (!splitAlive(run)) return null;   // 取消：这一趟的结果不再用（弹窗已收，面板不在屏幕上）
    const j = parseJsonLoose(txt);
    const snap = snapBoard(projOf().scenes);
    const refTbl = withRefPics(snap, mediaPrep.pics);
    reviewPics = refTbl.pics;                  // 弹窗与落盘共用这张含已有图的副本表
    const parsed = boardFullItemsOf(j, snap, mediaPrep.pics);
    if (!parsed.items.length) throw new Error(j ? 'AI 输出里没有镜头' : 'AI 没有给出可用的分镜结构');
    takeDrops(parsed, true);
    draftPicUnknown = parsed.unknownRefs;
    draftPicChain = parsed.picChain;
    lastParsed = parsed;
    /* 先把每一行的「型号 + params」按声明归一（唯一判据在 shot-cfg.js），
       再交给长镜头拆分 —— 拆段要读**这一行选中型号**的时长上限，读的就是归一后的 cfg。
       长镜头在**打开审查弹窗之前**按接续型号拆成几段：整段没有任何型号吃得下时才拆，
       总秒数守恒、第 2 段起标 `chain:'tail'`，拆完的每一段都进同一个弹窗。
       带 ref 的现有镜头**原样放行**（keep）：它们的时长落盘时已按各自型号夹过，
       再拆等于把已经生成过内容的镜头换成空壳。 */
    const cat = shotCatalog();
    parsed.items = normalizeItems(parsed.items, projOf().scenes, cat);
    splitInfo = splitLongShots(parsed.items, {
      models: chainModelList(), canDur: durWritable(), maxName: 12, keep: it => !!it.upd,
    });
    const out = splitInfo.items;
    /* 改镜行补上「这一镜本来就有」的参考图下标：弹窗里与 AI 这趟点的图一起显示、可摘；
       没有的话 kept 行与改镜行都会把已有图漏掉（用户看着像图丢了）。basePics 落盘时用来
       识别「弹窗里摘掉的是一张已有图」——AI 这趟点的图不在这个集合里。 */
    attachBasePics(out.filter(it => it && it.upd), refTbl.baseOf);
    /* 稀疏规格里「没改的镜头」不进 AI 输出，但审查弹窗要列全供用户挑选 / 再改：
       拆段之后并入，标 kept（原样展示、落盘跳过；用户在弹窗里动过才翻 upd）。 */
    (parsed.keptItems || []).forEach(ki => out.push(keptRowOf(ki, refTbl.baseOf)));
    lastOut = out;
    /* ---- 第 4 段：这份方案里有没有「该新建一条素材」的主体 ----
       问失败**不拦**这一趟拆分：照实报一句，按「不建新素材」继续。 */
    if (!newAssets) await stageAssetsOf(out);
    if (!splitAlive(run)) return null;
    return out;
  };
  let items;
  try {
    setStatus('AI 正在拆分镜…（长剧本可能需要十几秒）');
    /* 反问那一轮（与「AI 润色」同一套两段式）：AI 自己判断这段正文值不值得先问；
       问答面板摆在过程弹窗上（splitUI 托管，整列重画冲不到它），回答当硬约束带进生成轮。
       问与拆共用同一份 sys（sysOfRun），所以素材挑选先做。 */
    await ensureStaged();
    if (!splitAlive(run)) return;
    answers = await askRound({ sys: sysOfRun(), user: userOfRun(), focus: BOARD_ASK_FOCUS,
      media: mediaPrep.media });
    if (!splitAlive(run)) return;
    items = await ask();
    if (!splitAlive(run)) return;
  }
  /* 按停止（面板上那颗「停止」）与真失败分开收尾：停止是主动收尾，不摆红条 */
  catch (e) {
    if (!splitAlive(run)) return;
    splitEnd(run);
    setStatus(e && e.name === 'AbortError' ? '<span class="meta">已停止</span>'
      : '<span class="err">' + e.message + '</span>');
    return;
  }
  const boardReviewSummary = rows => {
    const cfgN = rows.filter(it => it.cfg && it.cfg.modelChosen).length;
    const fixN = rows.filter(it => it.cfgNotes && it.cfgNotes.length).length;
    return [
      '改 ' + rows.filter(it => it.upd).length + ' 镜 · 新增 ' + rows.filter(it => !it.upd && !it.kept).length + ' 镜'
        + (rows.some(it => it.kept) ? ' · 未改 ' + rows.filter(it => it.kept).length + ' 镜（原样保留）' : ''),
      dropMap.size ? '合并后删除 ' + dropMap.size + ' 镜（' + [...dropMap.values()].map(d => d.ref).join('、') + '）' : '',
      lastParsed.unknownRefs ? lastParsed.unknownRefs + ' 个 ref 对不上，按新镜头写入' : '',
      splitInfo && splitInfo.split ? '长镜头拆分 ' + splitInfo.split + ' 镜' : '',
      /* 「谁指定了型号」与「哪几镜的配置被程序按声明收正过」各报一句：
         前者是用户要看的决定，后者是「AI 写的值与声明对不上」的实数。 */
      cfgN ? cfgN + ' 镜指定了型号' : '',
      (() => {
        const cat = shotCatalog();
        const refCapOf = it => {
          const key = (it.cfg && it.cfg.modelKey) || (it.base && it.base.modelKey) || '';
          const e = (key && cat.byKey.get(key)) || (cat.list || [])[0];
          if (!e) return Infinity;
          return (e.roles || []).indexOf('reference_image') >= 0 ? (Number((e.roleMax || {}).reference_image) || 1) : 0;
        };
        const over = rows.filter(it => it.chain !== 'tail' && (it.pics || []).length > refCapOf(it)).length;
        return over ? over + ' 镜点的参考图超过型号上限（写入时先挂重要的，其余暂存）' : '';
      })(),
      fixN ? fixN + ' 镜的配置按声明收正' : '',
      mediaInfoOf(mediaPrep, draftPicUnknown, unusedPicsOf(mediaPrep.pics, rows.map(it => it.pics)),
        draftPicChain.length + ((splitInfo && splitInfo.picDropped) || []).length),
      staged.sub].filter(Boolean).join(' · ');
  };
  /* 审阅就地接手这张弹窗（shell）：不关不重开，屏幕中间只换一层内容。 */
  splitDlgReview = true;
  const reviewed = await PromptReview.openList({
    size: 'workflow',
    title: '分镜方案',
    shell: splitDlg,
    sub: boardReviewSummary(items),
    describe: boardReviewSummary,
    validate: () => {
      if (!splitAlive(run)) return '项目已切换，请重新拆分';
      const now = fingerprintOf((run.project.scenes || []).map(sc => [sc.id, (sc.shots || []).map(sh => [sh.id, (sh.candidates || []).map(c => [c.vid, c.prompt])])]));
      return now === run.boardPrint ? '' : '拆分期间分镜已变，请重新拆分';
    },
    items, applyLabel: '写入这份分镜',
    /* 行上挂图缩略图要从这张表里取（src）—— AI 点的图 + 这一镜已有的参考图都按这一格渲染、可就地摘。 */
    pics: reviewPics,
    retry: ask,
    mode: 'board', durEditable: durWritable(), estimate: boardEstimate,
    /* 型号与配置那一行（只有导演台会递这一份适配器）：公共弹窗按它画控件、把改动交回来。 */
    cfg: cfgAdapter(shotCatalog()),
    /* 「待建素材」那块（可逐条改 / 可删）：确认后建档到项目组同名素材组 + 出图 + 绑音色描述。
       这一趟不建新档时整块不画（没有要建的东西）。 */
    assetEditable: !noNew,
    assets: (newAssets && newAssets.plan) || [],
    /* 分组：默认存进项目组；可从已有分组里挑，或直接写一个新组名。 */
    assetGroupDefault: (() => { try { return Groups.assetGroupName(WSOf(), projOf()) || ''; } catch (e) { return ''; } })(),
    assetGroups: (() => { try { return ((window.Chars && Chars.Lib && Chars.Lib.groups()) || []).map(g => g && g.name).filter(Boolean); } catch (e) { return []; } })(),
    onAssets: (list) => { chosenAssets = list || []; },
    /* 「按这句再改」（审查弹窗里那一行）：弹窗把**此刻这份**（含用户手改）递回来当底稿，
       AI 按 split_follow 契约在它上面改一轮（输出改后的**完整方案**），流式画在弹窗里。 */
    onFollow: async (askText, ctl, current) => {
      const sys = `${TL_SYS_COMMON}
${fillSkillVars(TextAI.prompt('split_follow'), varsOf(boardListOfItems(current), askText))}`;
      const msg = '当前这份分镜方案（就在屏幕上，你要在**这一份**上改）:\n' + boardListOfItems(current)
        + '\n\n调整要求：' + askText
        + userNoteLine(v)
        + (answers ? '\n\n' + TextAI.answersNote(answers) : '');
      const txt = await TextAI.chatStream(REGOf(), sys, msg,
        { signal: ctl.signal, media: mediaPrep.media }, ctl.push);
      if (!splitAlive(run)) throw new Error('项目已切换或拆分已取消');
      const j = parseJsonLoose(txt);
      const snap2 = snapBoard(run.project.scenes);
      const refTbl2 = withRefPics(snap2, mediaPrep.pics);
      reviewPics = refTbl2.pics;
      const parsed2 = boardFullItemsOf(j, snap2, mediaPrep.pics);
      if (!parsed2.items.length) throw new Error('AI 的调整结果里没有镜头');
      takeDrops(parsed2, false);
      draftPicUnknown = parsed2.unknownRefs;
      draftPicChain = parsed2.picChain;
      lastParsed = parsed2;
      /* 「按这句再改」回来的完整方案走**同一条**归一（不另写一份认领）。 */
      parsed2.items = normalizeItems(parsed2.items, run.project.scenes, shotCatalog());
      splitInfo = splitLongShots(parsed2.items, {
        models: chainModelList(), canDur: durWritable(), maxName: 12, keep: it => !!it.upd,
      });
      const next = splitInfo.items;
      /* 与首轮同一份底稿：这一镜已有的参考图也带进弹窗（AI 这轮重列镜头时会漏掉它们）。 */
      attachBasePics(next, refTbl2.baseOf);
      /* 与首轮一致：AI 这一轮漏抄的现有镜头原样并入，别让 follow 一次就把它们从屏上抹掉。 */
      (parsed2.keptItems || []).forEach(ki => next.push(keptRowOf(ki, refTbl2.baseOf)));
      lastOut = next;
      newAssets = noNew ? { raw: [], plan: [], skipped: [] } : null;
      if (!noNew) {
        if (typeof ctl.note === 'function') ctl.note('正在看这份方案里有哪些要新建的素材…');
        await stageAssetsOf(next);
      }
      if (!splitAlive(run)) throw new Error('项目已切换或拆分已取消');
      /* 这一轮 AI 又把图点给接续镜时，弹窗底行照实说一句（清单里那些图已经摘掉）。 */
      const chainDropN = draftPicChain.length + ((splitInfo && splitInfo.picDropped) || []).length;
      if (chainDropN && typeof ctl.note === 'function') {
        ctl.note(chainDropN + ' 张图挂在接上一镜的镜头上没挂（首尾帧不收参考图）');
      }
      return { items: next, assets: (newAssets && newAssets.plan) || [] };
    },
    followPlaceholder: '调整要求',
    retryAssets: async () => {
      /* 「重新规划」只重问**第 4 段**（新素材判定，stageAssetsOf）：
         以前整体重跑 ask()，把拆分镜那次文字 AI 也再花一遍钱。
         这一趟不建新档时没有这一段（弹窗那块也不画，压根不会调到这里）。 */
      if (noNew) return [];
      newAssets = null;
      await stageAssetsOf(lastOut || items);
      return (newAssets && newAssets.plan) || [];
    },
  });
  if (!splitAlive(run)) return;
  run.dead = true;
  /* 弹窗在确认 / 取消那一下已经自己关了：这一趟的句柄一起清掉（留着的只是过期节点） */
  splitDlg = null; splitDlgRun = null; splitDlgReview = false; splitUI = null;
  /* 空数组也要当「没采纳」接住：openList 的确认会把正文为空的条目滤掉。 */
  if (!reviewed || !reviewed.length) { setStatus('已取消'); return; }
  /* ---- 自动命名（三件，都只对「还是默认值」的对象动手）----
     · 短片名：还是「未命名短片」这一族 → 取 AI 回的 title；
     · 首场名：第一场还叫「场景 1」→ 取方案第一行的场名（随后按名归并，场景图与 sceneLibId 跟着走）；
     · 占位首镜：全局第一镜还是没动过的「新镜头」→ 摘掉（方案的第一镜顶上，等效覆盖）。 */
  const proj = projOf();
  const nameBits = [];
  if (lastParsed && lastParsed.title && isDefaultProjName(proj.name)) {
    proj.name = String(lastParsed.title);
    nameBits.push('短片已命名为「' + proj.name + '」');
  }
  const firstScene = (proj.scenes || [])[0];
  const firstRowScene = String((reviewed[0] && reviewed[0].scene) || '').trim();
  if (firstScene && isDefaultSceneName(firstScene.name) && firstRowScene && !isDefaultSceneName(firstRowScene)) {
    firstScene.name = firstRowScene;
    nameBits.push('首场已命名为「' + firstRowScene + '」');
  }
  let overwrote = false;
  const sc0 = (proj.scenes || [])[0];
  if (sc0 && (sc0.shots || []).length && isUntouchedShot(sc0.shots[0])) {
    sc0.shots.shift();
    if (!sc0.shots.length) proj.scenes.splice(proj.scenes.indexOf(sc0), 1);
    proj.curScene = Math.max(0, Math.min(proj.curScene, proj.scenes.length - 1));
    proj.curShot = 0;
    overwrote = true;
  }
  /* ---- 落盘（唯一写点 applyBoardFull）：ref 行就地改、新行按场景归并追加 ---- */
  const r0 = applyBoardFull(reviewed, proj.scenes, reviewPics);
  /* ---- 合并删除：AI 标「已并入上一镜」的现有镜头 ----
     硬拦两类，照实报数、留给用户在左栏自己删：
       · 正在生成（Wb.stLive）—— 提交出去收不回来，删了任务结果就没处落；
       · 已有生成结果或已被选用 —— 那是花过钱的内容，自动删不得。
     用户在审查弹窗里又把它当「改」认下的（reviewed 里有它的 shotId）也不删。 */
  const keptIds = new Set((reviewed || []).filter(it => it && it.upd && it.shotId).map(it => it.shotId));
  const dropRes = { n: 0, refs: [], live: [], made: [] };
  dropMap.forEach((d, id) => {
    if (keptIds.has(id)) return;
    let sc = null, sh = null;
    for (const s of (proj.scenes || [])) { const x = (s.shots || []).find(y => y && y.id === id); if (x) { sc = s; sh = x; break; } }
    if (!sh) return;
    const cands = sh.candidates || [];
    if (cands.some(c => c && window.Wb && Wb.stLive && Wb.stLive(c.status))) { dropRes.live.push(d.ref); return; }
    if (sh.selId || cands.some(c => c && c.status !== 'draft')) { dropRes.made.push(d.ref); return; }
    if (removeShot(sc, sh)) { dropRes.n++; dropRes.refs.push(d.ref); }
  });
  if (dropRes.n && r0.at) {
    /* 删了镜头之后下标会挪：按第一条写入的镜头重新找一次位置。 */
    const first = (r0.touched || [])[0];
    r0.at = null;
    if (first) for (let i = 0; i < proj.scenes.length; i++) {
      const k = (proj.scenes[i].shots || []).indexOf(first);
      if (k >= 0) { r0.at = { scene: i, shot: k }; break; }
    }
  }
  const dropNote = (dropRes.n ? '；合并后删除 ' + dropRes.n + ' 镜（' + dropRes.refs.join('、') + '）' : '')
    + (dropRes.live.length ? '；' + dropRes.live.join('、') + ' 正在生成，没删' : '')
    + (dropRes.made.length ? '；' + dropRes.made.join('、') + ' 已有生成结果，没删（可在左栏手动删）' : '');
  const keptN = Math.max(0, r0.kept - dropRes.n - dropRes.live.length - dropRes.made.length);
  /* 新挂接续的镜头落到支持首帧的型号上：长镜拆段那一路已带型号，AI 手写 chain 的由它现挑。 */
  r0.touched.forEach(sh => {
    const def = defaultTakeOf(sh);
    if (def && def.linkPrev === 'tail') ensureChainModel(sh, def);
  });
  if (r0.at) { proj.curScene = r0.at.scene; proj.curShot = r0.at.shot; }
  /* ---- 新素材（用户认下的那几条）：建档 + 占位符 ----
     建档落在**当前短片所在的项目组**同名素材组里（组名即素材组名）。
     出图**不在这里自动发**：出图要花钱，留给用户确认或去素材库点「生成素材图」。 */
  const assetGroup = Groups.assetGroupName(WSOf(), projOf());
  const landed = landNewAssets(chosenAssets || [], assetGroup);
  /* 场景 ↔ 库里那条场景素材互记 id：拆出来的新场景按名字对上就绑，改名不断引用。 */
  (landed.saved || []).filter(x => x && x.kind === 'scene' && x.id).forEach(e => {
    const nm = String(e.name || '').trim();
    (proj.scenes || []).forEach(sc => {
      if (!sc.sceneLibId && String(sc.name || '').trim() === nm) sc.sceneLibId = e.id;
    });
  });
  /* 占位符只给「还没有图」的那几条（建档时已经带搜索图的直接按 @名字 挂图）。 */
  markPendingTokens(r0.touched, landed.saved.filter(x => !(x && (x.face || x.img || x.anchor))));
  /* 用搜索图建档的素材：那张图在落盘时是按「搜索图·类别·名字」挂上的（没有素材 id）。
     建档之后把它**认领**成这条素材的引用 —— refMeta 记上 id、标签换成素材名：
     提示词里的 @名字 从此指向这张图；素材改名（renameShotRefs 按 id 刷标签）、
     素材库换图（refreshLibRefs 按 id 跟新图）都跟得上。按图片地址认（建档用的就是同一张）。 */
  bindWebPicsToLib(r0.touched, landed.saved || []);
  /* 联网找参考的条目：拆分 AI 一律写成 @名字；最后没存进素材库（也不是库里已有）的那几个改回普通文字，
     不留一个指不到任何东西的 @。 */
  (() => {
    const webNames = (v.webNames || []).filter(Boolean);
    if (!webNames.length) return;
    const lib = SplitAssets.named().concat(landed.saved || []);
    const left = webNames.filter(nm => !lib.some(x => window.nameKey(String(x.name || '')) === window.nameKey(nm)));
    if (!left.length) return;
    r0.touched.forEach(sh => {
      const d = defaultTakeOf(sh);
      if (!d || !d.prompt) return;
      let p = String(d.prompt);
      left.forEach(nm => { p = p.replace(new RegExp('@' + reEscape(nm) + '(?![\\u3400-\\u9fffA-Za-z0-9·])', 'g'), nm); });
      if (p !== d.prompt) d.prompt = p;
    });
  })();
  const assetNote = landed.saved.length
    ? '，新建素材 ' + landed.saved.length + ' 条（'
      + ([...(landed.groups || [])].map(g => g === '未分组' ? g : '组「' + g + '」').join('、') || '未分组')
      + (landed.toDraw.length ? '；' + landed.toDraw.length + ' 条出图后自动补进参考图' : '') + '）'
    : (landed.failed.length ? '，有 ' + landed.failed.length + ' 条素材没建出来' : '');
  if (landed.failed.length) {
    Toast.warn('有素材没建出来：' + landed.failed.map(f => f.name + '（' + f.why + '）').join('、'));
  }
  if (landed.why) Toast.warn(landed.why);
  const chainN = r0.touched.filter(sh => {
    const def = defaultTakeOf(sh);
    return def && def.linkPrev === 'tail';
  }).length;
  const chainNote = chainN ? '，其中 ' + chainN + ' 镜接上一镜尾帧（生成时自动取首帧）' : '';
  const chainRefusedNote = r0.chainRefused
    ? '；' + r0.chainRefused + ' 镜已有参考素材，没改成接上一镜' : '';
  const overwriteNote = overwrote ? '；占位首镜已由拆分结果覆盖' : '';
  reportScenePics(r0.pics,
    '已写入 ' + r0.upd + ' 镜改动、' + r0.add + ' 个新镜头'
    + (r0.newScenes ? '、新开 ' + r0.newScenes + ' 个场景' : '')
    + (keptN ? '；现有 ' + keptN + ' 镜未提及，原样保留' : '')
    + dropNote
    + (r0.unknownRefs ? '；' + r0.unknownRefs + ' 个 ref 对不上，按新镜头写入' : '')
    + chainNote + chainRefusedNote + overwriteNote
    + (nameBits.length ? '；' + nameBits.join('；') : '')
    + assetNote + clampNote(r0.clamped),
    /* 挂图池 = 这一趟范围里的条目 + 这一趟刚建档的新素材（它们还是占位符，bind 会跳过、出图后再补挂）。 */
    SplitAssets.bind(r0.touched.map(sh => ({ ...sh, candidates: [defaultTakeOf(sh)] })), staged.picked,
      scopePool.concat(landed.saved || [])),
    { n: r0.picN, shots: r0.picShots, dup: r0.picDup, why: r0.picWhy, unknown: r0.picUnknown });
  /* 风格类搜索图最后挂：上面那一步已经把随附图与 @素材的图挂好了，这里只吃剩下的空位；
     挂不下的不硬挤（风格句已经写在每一镜的提示词里），照实说一声。 */
  const styleRes = { n: 0, full: 0 };
  (r0.styleJobs || []).forEach(jb => {
    const x = bindShotPics(defaultTakeOf(jb.sh), jb.idxs, mediaPrep.pics);
    styleRes.n += x.n || 0;
    if (x.why) styleRes.full++;
  });
  /* AI 可能给现有镜头换了型号（上限变小）：按各镜现在的型号收一次，多的暂存不丢。 */
  let fitParked = 0;
  r0.touched.forEach(sh => {
    /* 拆分镜写的是默认候选（applyBoardFull 的口径），按它收；cfg(sh) 是「当前查看那条」，不一定是它。 */
    try { const t = defaultTakeOf(sh); if (t) fitParked += (fitRefsToModel(t).parked || 0); } catch (e) { /* 收不了就按提交时的截断走 */ }
  });
  if (fitParked) Toast.warn(fitParked + ' 张参考图超出所选型号的上限，已暂存（风格 / 场景参考先让位；换回收得多的型号会自动放回）', 7000);
  if (styleRes.full) {
    Toast.warn(styleRes.full + ' 个镜头的参考图已满，风格参考图没挂（画风已写在提示词里；需要的话在右栏换掉一张）', 7000);
  }
  renderAll(); scheduleSave();
  /* 新素材可以顺便出预览图（确认框勾了才排队 —— 花钱任务不自动发）。
     不等出图结果：拆分镜本身已经落盘，出图是后面几步，用户可以先去干别的。 */
  if (landed.toDraw && landed.toDraw.length) maybeFillNewAssetPics(landed.toDraw).catch(() => {});
}

  return {
    aiStoryboard,
    renderSplitPanel,
  };
}
