/* 导演台右栏·素材引用：@素材浮层、参考图增删与跟随型号上限、素材库对账、模式芯片。装配在 ../panel.js，跨域件经 S 取（renderEditor 在编辑器域，晚绑经 S 调）；document / window 是作用域岛递进来的代理。 */
import { setTakePrompt } from '../../takes.js';
import { shotRefPlanOf, shotRefPlan } from '../../ref-plan.js';
import { createAssetMention, libraryPicChoices as libPicChoices, libraryTokenOf as libTokenOf, libraryRefSrcOf } from '../../../ui/index.js';

export function createPanelRefs(E, S, document, window) {
const {
  $, cfg, BoardAssetsOf, SplitAssetsOf, allShots, curShot,
  scheduleSave, scheduleSaveQuiet, renderAll, updateBanner, setStatus, wsLoadedOf,
} = E;
const { comboChips, shotCombos, shotInputCaps, chainPendingOf } = S;
  /* 提示词里的 @素材浮层：浮层 DOM / 键盘 / 高亮 / 悬停都来自公共件，
     这一页只给「候选从哪来、选中之后做什么」。 */
  const mention = createAssetMention({
    doc: document, win: window, idPrefix: 'mention',
    ta: () => $('edPrompt'),
    back: () => $('edPromptBack'),
    names: () => { const s = curShot(); return s ? atNames(s) : new Set(); },
    cands: q => { const s = curShot(); return s ? mentionCands(s, q) : []; },
    metaOf: nm => { const s = curShot(); return s ? mentionMeta(s, nm) : null; },
    subChoices: entry => libPicChoices(entry),
    tokenOf: (c, pick) => (c.kind === 'lib' ? libTokenOf(c.name, pick && pick.note) : c.name),
    onPick: (c, pick, info) => mentionPicked(c, pick, info),
    emptyHTML: () => (window.Chars && Chars.Lib
      ? '素材库还是空的。到「素材库」页建几条角色 / 场景 / 道具。'
      : '读不到素材库模块，刷新一次；还不行就到「素材库」页看看能否打开。'),
  });
function setShotCombo(sh, id) {
  if (!sh || !id || cfg(sh).combo === id) return;
  if (!shotCombos(sh).some(c => c.id === id)) return;
  cfg(sh).combo = id;
  /* 不同模式收的参考图张数可以不一样（「智能参考」9 张、「视频换人」1 张）：
     与换型号同一套处理 —— 多的暂存、少的放回。 */
  const fitNote = fitRefsNote(fitRefsToModel(sh));
  if (fitNote) Toast[/暂存/.test(fitNote) ? 'warn' : 'ok'](fitNote.replace('新型号', '这个模式'), 7000);
  /* 换档要重画整块编辑器：槽位（哪些出现、各收几张）、高级设置那三排（Turbo / 超分在这一档给不给）、
     摘要与报价都跟着这一档的声明变，只重画那一排芯片会留下半旧的状态。 */
  S.renderEditor(); updateBanner(); scheduleSave();
}
/* ---------- 渲染：右栏编辑器 ---------- */
/* 素材图统一入口：图片与来源标签一一对应。
   `label` 是**这一张的显示名**，同时也是提示词里的那个 token —— 两处必须是同一个字符串：
     · 预览图        → `小雅`
     · 角色资产      → `小雅·三视图`
   提交前 `refTokenize` 就是拿它把 `@小雅·三视图` 换成 `@参考图N` 的。
   把「是哪一张」并进 label（而不是另存一个 note 字段）还有一个好处：
   同一位的两张资产拿到的是**两个不同的 token**，各指各的那一张，
   不会像以前那样「两张都叫 @小雅，只认第一张」。 */
function addRefImage(sh, src, label, refId) {
  cfg(sh).refImages.push(src);
  cfg(sh).refMeta = Array.isArray(cfg(sh).refMeta) ? cfg(sh).refMeta : [];
  /* refMeta 扩成 { id, label }：id 是库条目主键（改名不断引用），label 是芯片上显示的 token。
     老数据没有 id 的条目按 label → nameKey 反查库里补 id（14.1-6）。 */
  cfg(sh).refMeta.push({ id: refId || null, label: label || null });
}
/* 点开一张已放的素材图（首帧 / 尾帧 / 画面 / 参考图）：灯箱是全站那一份，
   本页的 cfg 在导出接线那一块登记（srcOf / kindOf 现取）。读不出地址就当没反应。 */
function viewShotMedia(sh, key) {
  const it = { src: '', label: '' };
  if (key === 'first') { it.src = cfg(sh).firstFrame ? Api.mediaSrc(cfg(sh).firstFrame) : ''; it.label = '开头画面'; }
  else if (key === 'last') { it.src = cfg(sh).lastFrame ? Api.mediaSrc(cfg(sh).lastFrame) : ''; it.label = '结尾画面'; }
  else if (key.startsWith('kf:')) {
    const kf = (cfg(sh).keyframes || [])[Number(key.slice(3))];
    if (!kf || !kf.assetId) return;
    it.src = Api.assetSrc(kf.assetId); it.label = '画面 · 第 ' + kf.t + ' 秒';
  } else if (key.startsWith('ref:')) {
    const i = Number(key.slice(4));
    const d2 = (cfg(sh).refImages || [])[i];
    if (!d2) return;
    it.src = Api.mediaSrc(d2);
    const lb = (Array.isArray(cfg(sh).refMeta) && cfg(sh).refMeta[i] && cfg(sh).refMeta[i].label) || '';
    it.label = '参考图 ' + (i + 1) + (lb ? ' · ' + lb : '');
  } else if (key === 'refvideo' || key === 'refaudio') {
    const rec = key === 'refvideo' ? cfg(sh).refVideo : cfg(sh).refAudio;
    if (!rec) return;
    it.src = rec.src ? Api.mediaSrc(rec.src) : '';
    it.label = key === 'refvideo' ? '参考视频' : '参考音频';
    it.kind = key === 'refvideo' ? 'video' : 'audio';
  } else return;
  if (!it.src) { if (window.Toast && Toast.err) Toast.err('这一份没有可查看的地址（本机直传的字节只在当次会话）'); return; }
  /* 条目自带 kind（video / audio / image）：灯箱的 kindOf 先读它，别的页留下的 cfg 也认 */
  try { window.Wb.lightbox.open(it); } catch (e) { /* 灯箱没就绪时点了就当没反应 */ }
}
/* 14.1-6：老工程 refMeta 没 id 的条目，按 label → nameKey 反查库里补 id。
   查不到的照实标「这条引用对不上库」，不静默丢。幂等：已有 id 的不动。 */
function backfillRefMetaIds(shots) {
  if (!window.Chars || !Chars.Lib) return 0;
  let n = 0;
  try {
    const lib = Chars.Lib.list() || [];
    (shots || []).forEach(sh => {
      (Array.isArray(cfg(sh).refMeta) ? cfg(sh).refMeta : []).forEach(rm => {
        if (!rm || rm.id) return;
        const lb = String(rm.label || '').replace(/^@/, '').split('·')[0].trim();
        if (!lb) return;
        const hit = lib.find(x => x && nameKey(x.name) === nameKey(lb));
        if (hit) { rm.id = hit.id; n++; }
      });
    });
  } catch (e) { /* 库读不到就跳过，下次再补 */ }
  return n;
}
/* ---- 素材库改图之后，把工程里绑着这条素材的参考图地址跟上 ----
   @素材 选中时存的是**当时的地址**（addLibPicToShot），库里换图 / 设锚点 / 换资产之后
   旧地址就成了旧图 —— 芯片缩略图、提交体、画面生成的参考图读的都是这一份。
   按 refMeta.id 对账（id 是库条目主键，改名不断引用），现值从 libraryRefSrcOf 现算：
   对不上（条目删了 / label 对不上 / 资产没了）与算出来相等的一律不动。
   场景条目整类跳过：场景图有「左栏自己挑的那张」（挂在 sc.img 上），引用行上分不出
   挑的还是跟的，挑的那张不该被库里的新图顶掉 —— 喂图链路（feedScenePics）自己会重挂。
   调用方必须先跑 backfillRefMetaIds：老数据没有 id，回填之后才有账可对。
   换过就重画 + 悄悄落盘（返回换了几处，0 = 没动）。幂等：连调几次没变化就是 0。 */
function refreshLibRefs() {
  const D = window.Chars;
  if (!D || !D.Lib || !D.isSceneItem) return 0;
  const lib = D.Lib.list() || [];
  if (!lib.length) return 0;
  let n = 0;
  const libEntryOf = id => lib.find(x => x && x.id === id) || null;
  const fixOne = holder => {
    const imgs = holder.refImages, metas = holder.refMeta;
    if (!Array.isArray(imgs) || !Array.isArray(metas)) return;
    for (let i = 0; i < imgs.length; i++) {
      const src = imgs[i], rm = metas[i];
      if (!src || !rm || !rm.id) continue;          // 手动传的 / 画面切片的（没绑库条目）不碰
      const hit = libEntryOf(rm.id);
      if (!hit || D.isSceneItem(hit)) continue;
      const now = libraryRefSrcOf(hit, rm.label);
      if (now && now !== src) { imgs[i] = now; n++; }
    }
  };
  allShots().forEach(sh => {
    fixOne(sh);                                     // 老工程的镜头级一份（sanitize 后一般已搬进候选，防御性）
    (sh.candidates || []).forEach(fixOne);
  });
  if (n && wsLoadedOf()) { renderAll(); scheduleSaveQuiet(); }
  return n;
}
/* 页面切回前台时对一次账：素材库改图时导演台在后台，wb:char-pic 那条监听被岛的
   active 闸收掉 —— 迁移岛在 onActivated 里直接调（与 __directorSlicePause 同一模式）。 */
window.__directorLibRefs = refreshLibRefs;
/* ---- 参考图跟着型号上限走（换型号 / 换模式 / 批量改型号 / 拆分镜改型号之后调一次）----
   新型号收得少：按优先级把多出来的几张**暂存**到 `refParked`（不删、不丢），
   换回收得多的型号时按优先级自动放回。优先级（越小越要留）：
     0 素材库条目的图（@角色 / @物品，refMeta 带 id）
     1 其余手动 / 随附图（含物品类、角色类搜索图）
     2 场景类搜索图
     3 风格类搜索图（画风已写在提示词里，最先让位）
   同一档里先挪后加的那几张。选了首尾帧（参考图被互斥挡住）时不动，留给那一组自己的判据。
   x 可以是镜头，也可以是一条候选（批量那一路按候选写配置）。返回 { parked, restored, max }。 */
function refRankOf(meta) {
  const lb = String((meta && meta.label) || '');
  if (/^@?搜索图·风格·/.test(lb)) return 3;
  if (/^@?搜索图·场景·/.test(lb)) return 2;
  if (meta && meta.id) return 0;
  return 1;
}
function fitRefsToModel(x) {
  const c = cfg(x);
  const out = { parked: 0, restored: 0, max: 0 };
  if (!c) return out;
  const imgs = Array.isArray(c.refImages) ? c.refImages : [];
  const metas = Array.isArray(c.refMeta) ? c.refMeta : [];
  const parkedList = Array.isArray(c.refParked) ? c.refParked.filter(p => p && p.src) : [];
  if (!imgs.length && !parkedList.length) return out;
  let ic;
  try { ic = shotInputCaps(x); } catch (e) { return out; }
  if (ic.blockedRoles && ic.blockedRoles.has('reference_image')) return out;
  const max = ic.ref ? Math.max(0, Number(ic.maxRef) || 0) : 0;
  out.max = max;
  /* 暂存会让后面几张的编号往前挪：提示词里只靠编号指着的那几张（`@参考图3`），
     先给它们起一个**不含数字**的固定名（`参考图·A`…）并把提示词里的编号换成这个名 ——
     之后挪到第几张都按名字认（tokenizeRefPrompt 认 label）；被暂存的那张名字留在提示词里，
     放回来时自动重新对上，不会错指到别的图上。 */
  if (imgs.length > max) out.pinned = pinNumberedRefs(c, imgs, metas);
  let keepI = imgs.slice(), keepM = imgs.map((s, i) => metas[i] || null);
  const park = parkedList.slice();
  if (keepI.length > max) {
    const order = keepI.map((s, i) => i).sort((a, b) => refRankOf(keepM[b]) - refRankOf(keepM[a]) || b - a);
    const drop = new Set(order.slice(0, keepI.length - max));
    const ni = [], nm = [];
    keepI.forEach((s, i) => {
      if (drop.has(i)) { park.push({ src: s, meta: keepM[i] }); out.parked++; }
      else { ni.push(s); nm.push(keepM[i]); }
    });
    keepI = ni; keepM = nm;
  } else if (keepI.length < max && park.length) {
    park.sort((a, b) => refRankOf(a.meta) - refRankOf(b.meta));
    while (keepI.length < max && park.length) {
      const p = park.shift();
      if (keepI.indexOf(p.src) >= 0) continue;
      keepI.push(p.src); keepM.push(p.meta || { id: null, label: null }); out.restored++;
    }
  }
  if (!out.parked && !out.restored) return out;
  c.refImages = keepI;
  c.refMeta = keepM.map(m => m || { id: null, label: null });
  if (park.length) c.refParked = park; else delete c.refParked;
  return out;
}
const PIN_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
function pinNumberedRefs(c, imgs, metas) {
  const prompt = String(c.prompt == null ? '' : c.prompt);
  if (!/@(?:参考图|图片|图)\s*\d/.test(prompt)) return 0;
  /* 编号按「这一刻」的发送顺序算（与芯片、提交同一份计划；上限放开，只为数编号）。 */
  const plan = shotRefPlan({ keyframes: c.keyframes, refs: imgs, refMeta: metas, maxRef: 999, refOn: true });
  const byNum = new Map();
  plan.pictures.forEach(p => { if (p.kind === 'ref') byNum.set(p.n, p.src); });
  const used = new Set(metas.map(m => m && m.label).filter(Boolean));
  let k = 0, n = 0;
  const next = prompt.replace(/@(?:参考图|图片|图)\s*(\d+)(?![\d·])/g, (m, d) => {
    const src = byNum.get(Number(d));
    if (!src) return m;                                   // 指的是切片 / 首帧这类：不动
    const i = imgs.indexOf(src);
    if (i < 0) return m;
    let meta = metas[i];
    if (!meta) meta = metas[i] = { id: null, label: null };
    if (!meta.label) {
      let lb;
      do { lb = '参考图·' + (PIN_LETTERS[k] || String(k + 1)); k++; } while (used.has(lb));
      meta.label = lb; used.add(lb);
    }
    n++;
    return '@' + meta.label;
  });
  if (next !== prompt) c.prompt = next;
  return n;
}
/* 换型号那一下的那句话（右栏与批量共用一种说法）。 */
function fitRefsNote(r) {
  if (!r) return '';
  if (r.parked) return '新型号参考图最多 ' + r.max + ' 张：' + r.parked + ' 张先暂存（风格 / 场景参考先让位），换回收得多的型号 / 模式会自动放回'
    + (r.pinned ? '；提示词里按编号指的图已改成按名字指（@参考图·A…），挪位置也不会指错' : '');
  if (r.restored) return '已把之前暂存的 ' + r.restored + ' 张参考图放回';
  return '';
}
function removeRefImage(sh, i) {
  cfg(sh).refImages.splice(i, 1);
  if (Array.isArray(cfg(sh).refMeta)) cfg(sh).refMeta.splice(i, 1);
}

/* ============================ 提示词里的 @ 引用（素材库 → 参考图） ============================
   在提示词里打一个 `@`，就能引用**素材库**里的角色 / 场景 / 道具：选中之后除了把 `@名字`
   写进提示词，还会把这一条的**预览图自动加进这一镜的参考图** —— 这就是「导演台引用素材库」。
   顺带把这一镜**已有的参考图**也列进候选：`@参考图N` 本来就是提交时会被转换的语法
   （见 applyRefSyntax），这样「第几张是哪条素材」在提示词里能写清楚。
   候选浮层、镜像高亮、悬停小卡与插入都在 `web/ui/asset-mention.js`（与工作台共用一份）；
   这一份只提供「候选从哪来、选中之后做什么」。
   -------------------------------------------------------------------------- */
const MENTION_MAX = 30;
/* 候选 = 这一镜已有的参考图（本镜素材）+ 素材库（角色 / 场景 / 道具）。按 `@` 后面那串过滤。
   每一行与挑选浮层一致：缩略图 · `@名字` · 右边一列「类型 · 来源」；
   没有预览图的素材压暗并写明原因（引用不了 —— 加不进参考图）。 */
function mentionCands(sh, q) {
  const D = window.Chars;
  const kw = String(q || '').toLowerCase();
  const out = [];
  /* 本镜素材按**真实发送顺序**列出来：首帧 / 尾帧 / 画面切片 / 参考图 / 参考视频 / 参考音频。
     名字优先用给人看的那一个（`小雅` / `首帧`），没有来源标签的才退回 `参考图N`。 */
  const plan = shotRefPlanOf(cfg(sh), shotInputCaps(sh), { chainPending: chainPendingOf(sh) }, id => Api.assetSrc(id));
  const addRow = (name, meta, pic, extra) => {
    if (kw && name.toLowerCase().indexOf(kw) < 0 && meta.toLowerCase().indexOf(kw) < 0) return;
    out.push(Object.assign({ kind: 'ref', name, pic, meta }, extra));
  };
  plan.pictures.forEach(p => {
    const tok = p.token.replace(/^@/, '');
    const nm = p.kind === 'ref' && p.label ? p.label
      : p.kind === 'first_frame' ? '首帧'
        : p.kind === 'last_frame' ? '尾帧'
          : p.kind === 'chain' ? '接上一镜尾帧'
            : tok;
    const pic = p.src || (p.assetId ? Api.assetSrc(p.assetId) : '');
    addRow(nm, '本镜素材 · ' + tok + (p.label ? ' · ' + p.label : ''), pic);
  });
  plan.videos.forEach(v => addRow(v.token.replace(/^@/, ''), '本镜素材 · 参考视频', (cfg(sh).refVideo && cfg(sh).refVideo.thumb) || '', { ic: 'film' }));
  plan.audios.forEach(a => addRow(a.token.replace(/^@/, ''), '本镜素材 · 参考音频', '', { ic: 'mic' }));
  const lib = (D && D.Lib) ? (D.Lib.list() || []) : [];
  lib.forEach(c => {
    const nm = String((c && c.name) || '');
    if (!nm) return;
    if (kw && nm.toLowerCase().indexOf(kw) < 0) return;
    const pic = (D.refPicOf ? D.refPicOf(c) : D.picOf(c)) || '';
    const kindZh = (D.LIB_KINDS && D.LIB_KINDS[D.libKindOf(c)]) || '素材';
    /* 有角色资产的那几条悬停时会滑出二级菜单（见 web/ui/asset-mention.js）。这里把「有几张可选」
       写进右边那一列，并在行尾加一个 › 作提示 —— 没有它，用户不会知道还能挑别的图。 */
    const na = Math.max(0, (D.Cast.assetsOf(c) || []).length);
    out.push({ kind: 'lib', name: nm, entry: c, pic: pic, sub: libPicChoices(c).length > 1,
      meta: [kindZh, String(c.group || '').trim()].filter(Boolean).join(' · ')
        + (pic ? '' : ' · 还没有预览图') + (na ? ' · ' + na + ' 张资产' : ''),
      off: !pic && !na });
  });
  return out.slice(0, MENTION_MAX);
}
/* 这一镜「提到」的素材：按真实发送顺序列出首帧 / 尾帧 / 画面切片 / 参考图 / 参考视频 / 参考音频。
   芯片上写的是提示词里能用的那个 token（`@小雅` / `@首帧` / `@参考图3` / `@视频1` / `@音频1`），
   与 refTokenize、提交体的编号同源；手动传的、切片生成的也在里面。 */
function mentionedMats(sh, ic, chainPending) {
  const plan = shotRefPlanOf(cfg(sh), ic, { chainPending: !!chainPending }, id => Api.assetSrc(id));
  const out = plan.pictures.map(p => {
    const tok = p.token.replace(/^@/, '');
    const display = p.kind === 'ref' && p.label ? p.label
      : p.kind === 'first_frame' ? '首帧'
        : p.kind === 'last_frame' ? '尾帧'
          : p.kind === 'chain' ? '接上一镜尾帧'
            : tok;
    return {
      kind: p.kind, n: p.n, token: tok, display,
      label: p.label, src: p.src || (p.assetId ? Api.assetSrc(p.assetId) : ''),
      media: 'image', pending: !!p.pending,
      note: '第 ' + p.n + ' 张图' + (p.label ? ' · ' + p.label : ''),
    };
  });
  plan.videos.forEach(v => out.push({
    kind: 'video', n: 1, token: v.token.replace(/^@/, ''), display: v.token.replace(/^@/, ''),
    /* 芯片画的是图片缩略图：只有选素材时顺手存下的那一帧小图能用；
       没有再退回图标，不能把视频地址塞进 <img>。 */
    label: '参考视频', src: (cfg(sh).refVideo && cfg(sh).refVideo.thumb) || '', media: 'video', note: '参考视频',
  }));
  plan.audios.forEach(a => out.push({
    kind: 'audio', n: 1, token: a.token.replace(/^@/, ''), display: a.token.replace(/^@/, ''),
    label: '参考音频', src: '', media: 'audio', note: '参考音频',
  }));
  return out;
}
/* ============================ 提示词里的 @素材：高亮 + 悬停信息 ============================
   textarea 自己没法给某几个字上色，所以下面铺一层**镜像层**（同字号同内边距的副本），
   只给 @片段 画一块底；镜像层的文字一律透明，看得见的还是 textarea 里那行字 ——
   这样中文输入法正在拼的那几个字照旧看得见，不会被镜像层盖住（把 textarea 的文字改成透明
   那种写法在中文环境下是致命的：拼字过程会整段看不见）。
   悬停命中用镜像层里那几个 span 的**实际位置**判（它们是真元素），不去算字符宽度。
   -------------------------------------------------------------------------- */
/* 提示词里 @ 到的那几条素材的名字集合：高亮与悬停都用它。
   与 mentionCands / refTokenize 读同一份数据，但**三种写法都要在里面**：
     · 素材名（`小雅`）—— 点整行 / 点预览图时插的就是它；
     · `素材名·资产名`（`小雅·三视图`）—— 二级菜单里挑角色资产时插的是它，
       库里每一条的每一张资产都要预先收进来：不预收的话，手打出来的 `@小雅·三视图`
       在「还没加进参考图」之前是不会有灰底的，而它明明就是一个合法的引用写法；
     · `参考图N` —— 手动传的、切片生成的参考图只有这个写法。
   另外把**已经加进这一镜的** refMeta.label 也收进来（老数据里可能有对不上库的名字）。 */
function atNames(sh) {
  const D = window.Chars;
  const s = new Set();
  const lib = (D && D.Lib) ? (D.Lib.list() || []) : [];
  lib.forEach(c => {
    const nm = String((c && c.name) || '').trim();
    if (!nm) return;
    s.add(nm);
    if (!D.Cast || !D.Cast.assetsOf) return;
    (D.Cast.assetsOf(c) || []).forEach(a => {
      if (!a || !a.src) return;
      const an = String((D.Cast.assetName && D.Cast.assetName(a)) || '').trim();
      if (an) s.add(nm + '·' + an);
    });
  });
  /* 这一镜真实会发出去的素材：编号、首帧 / 尾帧、视频 / 音频的写法都要认。
     超出上限的参考图不在计划里，也就不高亮 —— 它本来就不会发给平台。 */
  const plan = shotRefPlanOf(cfg(sh), shotInputCaps(sh), { chainPending: chainPendingOf(sh) }, id => Api.assetSrc(id));
  plan.pictures.forEach(p => {
    s.add(p.token.replace(/^@/, ''));
    s.add('图片' + p.n);
    if (p.label) s.add(p.label);
    if (p.kind === 'first_frame') { s.add('首帧'); s.add('开头画面'); }
    if (p.kind === 'last_frame') { s.add('尾帧'); s.add('结尾画面'); }
    if (p.kind === 'chain') s.add('接上一镜尾帧');
  });
  plan.videos.forEach(v => {
    s.add('视频' + v.n);
    s.add('参考视频');
    s.add('参考视频' + v.n);
  });
  plan.audios.forEach(a => {
    s.add('音频' + a.n);
    s.add('参考音频');
    s.add('参考音频' + a.n);
  });
  return s;
}
/* 鼠标滑过 @片段 时那张小卡的内容：先认这一镜真实会发出去的素材，再认库里的名字 / 角色资产。 */
function mentionMeta(sh, nm) {
  const D = window.Chars;
  const lib = ((D && D.Lib) ? (D.Lib.list() || []) : []);
  const kindZhOf = x => (D.LIB_KINDS && D.LIB_KINDS[D.libKindOf(x)]) || '素材';
  let pic = '', meta = '', ico = 'image';
  /* 先认这一镜真实会发出去的素材（编号与提交体同源）：
       ① `小雅` / `首帧` / `参考图3` / `视频1` / `音频1`；
       ② 库里的 `名字·资产名` 与素材名 —— 提示词里写了但还没加进参考图的引用。 */
  const mat = mentionedMats(sh, shotInputCaps(sh), chainPendingOf(sh))
    .find(x => x.token === nm || x.display === nm || x.label === nm
      || (x.kind !== 'video' && x.kind !== 'audio' && nm === '图片' + x.n)
      || (x.kind === 'first_frame' && nm === '开头画面')
      || (x.kind === 'last_frame' && nm === '结尾画面')
      || (x.kind === 'video' && nm === '参考视频' + x.n)
      || (x.kind === 'audio' && nm === '参考音频' + x.n));
  if (mat) {
    pic = mat.src || '';
    ico = mat.media === 'video' ? 'film' : mat.media === 'audio' ? 'mic' : 'image';
    meta = mat.pending ? '本镜素材 · 接上一镜尾帧（提交时取）' : '本镜素材 · ' + mat.note;
    return { pic, meta, ico };
  }
  const sepAt = nm.indexOf('·');
  const host = sepAt > 0 ? lib.find(x => x && x.name === nm.slice(0, sepAt)) : null;
  const assetHit = host ? (D.Cast.assetsOf(host) || []).find(a => a && a.src
    && ((String((D.Cast.assetName && D.Cast.assetName(a)) || '').trim()) === nm.slice(sepAt + 1))) : null;
  if (assetHit) {
    return { pic: assetHit.src, ico: 'image',
      meta: kindZhOf(host) + ' · ' + nm.slice(sepAt + 1) + '（' + (host.name || '') + ' 的角色资产）' };
  }
  const c = lib.find(x => x && x.name === nm);
  if (!c) return null;
  pic = (D.refPicOf ? D.refPicOf(c) : D.picOf(c)) || '';
  meta = kindZhOf(c);
  if (String(c.group || '').trim()) meta += ' · ' + String(c.group).trim();
  if (!pic) meta += ' · 还没有预览图';
  return { pic, meta, ico };
}

/* 素材库那一条的一张图 → 这一镜的参考图。
   `pick` 不给就用它的**预览图**（token 就是素材名）；给了 `{note}` 就用二级菜单里挑中的那一张
   （token 是 `素材名·资产名`，与输入栏里写出来的、芯片上显示的完全一致）。
   判据与「点参考图格子选一张」那条链**同一套**（能力声明 + 互斥 + 上限 + 去重），
   只是这里不弹选择器 —— 图片就是素材库里那一张。 */
function addLibPicToShot(sh, entry, pick) {
  const nm = (entry && entry.name) || '这一条';
  const note = String((pick && pick.note) || '').trim();
  const label = libTokenOf(nm, note);
  const pic = (pick && pick.src) || (window.Chars ? ((Chars.refPicOf ? Chars.refPicOf(entry) : Chars.picOf(entry))) : '');
  if (!pic) {
    return { ok: false, why: note
      ? '《' + nm + '》的' + note + '还没有图'
      : '《' + nm + '》还没有预览图，先到素材库给它出一张（或自己传一张）' };
  }
  const ic = shotInputCaps(sh);
  if (!ic.ref) return { ok: false, why: '当前型号没有「参考图」这个入口' };
  if (ic.blockedRoles.has('reference_image')) return { ok: false, why: '这一镜已经选了开头 / 结尾画面，不能再加参考图（清空后才能换）' };
  cfg(sh).refImages = Array.isArray(cfg(sh).refImages) ? cfg(sh).refImages : [];
  if (cfg(sh).refImages.indexOf(pic) >= 0) return { ok: true, dup: true, label: label };
  if (cfg(sh).refImages.length >= ic.maxRef) return { ok: false, why: '参考图最多 ' + ic.maxRef + ' 张，先删掉一张再加' };
  addRefImage(sh, pic, label, entry && entry.id);
  return { ok: true, label: label };
}

/* ---- 拆分镜的「AI 点的随附图」挂进参考图槽 ----
   闸与 addLibPicToShot 同一套（能力声明 + 互斥 + 去重 + 上限），差别只有两处：
   图不来自素材库、也不登记 refId —— 它们是这次拆分镜随附的原始图（挑图时就地定型的
   dataURL），与素材库条目没有身份关系。 */
function addRawPicToShot(sh, src, label) {
  if (!sh || !src) return '没有可挂的图';
  const ic = shotInputCaps(sh);
  if (!ic.ref) return '当前型号没有「参考图」这个入口';
  if (ic.blockedRoles.has('reference_image')) return '这一镜已经选了开头 / 结尾画面，不能再加参考图';
  cfg(sh).refImages = Array.isArray(cfg(sh).refImages) ? cfg(sh).refImages : [];
  if (cfg(sh).refImages.indexOf(src) >= 0) return 'dup';
  if (cfg(sh).refImages.length >= ic.maxRef) return '参考图最多 ' + ic.maxRef + ' 张，先删掉一张再加';
  addRefImage(sh, src, label || null, null);
  return '';
}
function bindShotPics(sh, idxs, pics) {
  const r = { n: 0, dup: 0, why: '', unknown: 0 };
  (idxs || []).forEach(i => {
    const p = (pics || [])[i];
    if (!p || !p.src) { r.unknown++; return; }
    const why = addRawPicToShot(sh, p.src, p.label);
    if (!why) { r.n++; return; }
    if (why === 'dup') r.dup++;
    else if (!r.why) r.why = why;
  });
  return r;
}

/* ---- 「素材出图了 → 自动补进引用它的镜头」 ----
   拆分镜建出来的新素材在出图前，提示词里写的是占位符 `@待建:小雅`（那时还没有图可挂）。
   素材库那边把图出出来（`Chars.setPic` 投 `wb:char-pic`）之后，这里做两件事：
     ① 占位符换成真名 `@小雅` —— 于是它与库里已有的那一条**写法一致**，
        芯片、归档、`refTokenize` 那一族都认得；
     ② 把那张图挂成引用它的镜头的参考图（判据全走 `addLibPicToShot`：
        能力声明 / 互斥 / 上限 / 去重 一处都不重写）。
   挂不上就**照实说**（型号没有参考图入口、这一镜已选首尾帧、超上限…），
   不静默丢 —— 占位符**留在提示词里**，下一次还能补上。 */
window.addEventListener('wb:char-pic', e => {
  const d = e && e.detail;
  const item = d && d.item;
  if (!item || !item.name) return;
  const name = String(item.name);
  /* 先对一次账：这条素材的图若是「换过」（重出 / 挑候选 / 设锚点），工程里绑着它的
     参考图地址先跟上 —— 下面的追加按地址去重，对完账才不会把同一张加成两条。 */
  const fixed = refreshLibRefs();
  let touched = 0, pics = 0, why = '';
  /* 找出引用了这条素材的镜头：占位符还在的那些（待建档、刚出图）+ 已经写成 `@名字` 的那些。
     第二类盖两种情况 —— 拆分镜挂图时那条还没有预览图（挂不上、提示词里的 @名字 留着），
     以及后来才手动传的图；出图 / 传图这一刻两边一起补挂（addLibPicToShot 去重，重复安全）。 */
  const SA = SplitAssetsOf();
  const pending = BoardAssetsOf().shotsPending(allShots(), name);
  const referencing = SA && SA.shotsReferencing ? SA.shotsReferencing(allShots(), name) : [];
  const shots = pending.concat(referencing.filter(sh => pending.indexOf(sh) < 0));
  shots.forEach(sh => {
    const resolved = BoardAssetsOf().resolve(String(cfg(sh).prompt || ''), name, name);
    cfg(sh).prompt = resolved;
    /* 候选自己的描述里带着占位符的也一起换（它同样会作为请求正文发出去）。
       只动**自有描述**：auto 候选不存句子，继承本来就跟着基准走，不用另写。
       换的是候选自己那句 —— 拿 resolved 写下去会把这一条的正文整段换掉。 */
    (sh.candidates || []).forEach(c => {
      if (!c || c.prompt == null || !BoardAssetsOf().isToken(c.prompt)) return;
      setTakePrompt(sh, c, BoardAssetsOf().resolve(String(c.prompt), name, name));
    });
    touched++;
    const one = addLibPicToShot(sh, item, null);
    if (one.ok) { if (!one.dup) pics++; }
    else if (!why) why = one.why || '';
  });
  if (!touched && !fixed) return;
  renderAll(); scheduleSave();
  setStatus('<span class="ok">✓ 素材「' + esc(name) + '」出图了：'
    + (pics ? '已补进 ' + pics + ' 个镜头的参考图' : '占位符已换成真名')
    + '（' + touched + ' 镜引用了它）</span>');
  if (why) Toast.warn('那张图没挂进参考图：' + why);
});
/* 选中一条素材之后：素材库那一条顺手把图加进参考图（token 由共用浮层写进提示词）。
   **token 就是 `refMeta.label`、也就是芯片上显示的那串**：挑角色资产时写 `@小雅·三视图`，
   不是光写 `@小雅` —— 光有角色名的话，输入栏里看不出引的是哪一张。 */
function mentionPicked(c, pick, info) {
  if (!c || c.kind !== 'lib') return;
  const sh = curShot();
  if (!sh) return;
  const token = (info && info.token) || ('@' + libTokenOf(c.name, pick && pick.note));
  const res = addLibPicToShot(sh, c.entry, pick);
  S.renderEditor(); scheduleSave();
  if (res.ok && !res.dup) setStatus('<span class="ok">✓ 已把《' + esc(token) + '》加进参考图</span>');
  else if (res.dup) setStatus('《' + esc(token) + '》已经在参考图里了');
  else setStatus('<span class="warn">提示词里的 ' + esc(token) + ' 已经写上；' + esc(res.why) + '</span>');
}

/* 画「输入模式」那一排（与工作台同一份判据、同一套画法，样式在 ui.css 的 .mode-row / .chip）：
   · 没有模式声明的家整块不出现 —— 与「这一排存在但一个芯片都没有」是两件事，后者让人以为功能坏了；
   · 只有一档时**不画芯片**（点下去什么都不变的按钮就是「看着能点、其实什么都不做」的死控件）。
   档位收哪些素材不再配说明行：素材槽磁贴自己写着「已有 N / max」——组件本身就是说明。 */
function modeChipsHTML(sh) {
  const list = shotCombos(sh);
  if (!list.length) return '';
  const chips = comboChips(list, cfg(sh).combo);
  return chips ? '<div class="mode-row" id="modeRow" style="margin-top: var(--sp-12)">' + chips + '</div>' : '';
}
/* 芯片的接线：整块编辑器每次重绘都重建这一段，所以每次重画后绑一次就够了。 */
function bindModeChips(sh) {
  const row = $('modeRow');
  if (!row) return;
  row.querySelectorAll('.chip').forEach(b => { b.onclick = () => setShotCombo(sh, b.dataset.cid); });
}
return { mention, setShotCombo, addRefImage, viewShotMedia, backfillRefMetaIds, refreshLibRefs, fitRefsToModel, fitRefsNote, removeRefImage, mentionCands, mentionedMats, atNames, mentionMeta, addLibPicToShot, addRawPicToShot, bindShotPics, mentionPicked, modeChipsHTML, bindModeChips };
}
