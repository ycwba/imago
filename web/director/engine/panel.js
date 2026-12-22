/* 导演台Panel域：由 engine.js 按域机械搬出（内部保持命令式、按域拆模块，
   engine.js 只留状态与接线）。区间内的代码逐字保留，只有点名的几处引擎可变状态改经访问器读，
   区间外的名字一律由 createPanel(E) 递进来 —— 这一份里不留第二套工程数据。
   document / window 用参数名遮蔽全局：页面作用域岛递进来的那两份代理继续生效，
   弹层、拖拽示意与键盘监听不会挂到别的常驻页面上。 */
import { speakerOf, lineTimeOf, lineRowHTML, deriveTimeline, estimateSpeechSeconds } from '../film.js';
import { setTakePrompt, takeHasVideo } from '../takes.js';
import { num } from '../util.js';
import { createBoardPreview } from '../board-preview.js';
import { shotRefPlanOf, shotRefPlan } from '../ref-plan.js';
import { createAssetMention, insertToken, libraryPicChoices as libPicChoices, libraryTokenOf as libTokenOf, libraryRefSrcOf } from '../../ui/index.js';

export function createPanel(E, document, window) {
  const {
  cfg,
    $,
    projOf,
    REGOf,
    BoardAssetsOf,
    SplitAssetsOf,
    allShots,
    curShot,
    beginEdit,
    filmOf,
    chainModelList,
    ensureChainModel,
    chainModelWhy,
    chainWaitWhy,
    resolveChainFrame,
    filmEdited,
    renderSoft,
    scheduleSave,
    scheduleSaveQuiet,
    assetStoreId,
    sameAssetSpace,
    loadCredits,
    generateCandidate,
    debounce,
    renderScenes,
    midEditTrimOf,
    curDraftCand,
    promptTextOf,
    renderMid,
    lineVoicedOf,
    openLineVoice,
    renderVoiceCol,
    applyRefSyntax,
    refTokenize,
    pickRefMedia,
    setPolishUI,
    renderPolishPanel,
    renderSplitPanel,
    polishPrompt,
    toDataURL,
    uploadImageDataUrl,
    openPickDlg,
    dropSlotItem,
    setKfQ,
    kfArOf,
    setKfAr,
    kfSizeOf,
    setKfSize,
    kfFormatOf,
    setKfFormat,
    kfParamsSave,
    kfModelIdOf,
    setKfModelId,
    kfRunOf,
    kfSplitSel,
    kfSplitSet,
    kfSplitOpenOf,
    setKfSplitOpen,
    kfModelOf,
    paintKfAdv,
    kfExtrasVisible,
    kfAdvSumText,
    refreshEst,
    kfImgParams,
    kfRefMax,
    kfGenOpts,
    kfModelOptions,
    refreshKfEst,
    genOneImage,
    kfRefEntries,
    generateKeyframes,
    renderAll,
    updateBanner,
    setStatus,
    GenOf,
    wsLoadedOf,
  } = E;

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

function shotModels(sh) {
  /* 按这一镜**已经用上的输入 role** 筛模型（不再按 mode 名匹配）：
     上游 /models 的 mode 名字各平台不一样（SparkCine 是 image_to_video / multimodal_reference，
     页面自己用的是 first_last_frame / reference_images），按名字过滤会让加了首尾帧之后
     支持它的模型反而从下拉里消失。role 是提交模板的通用语言，按它筛才是对的。 */
  const need = shotUsedRoles(sh);
  /* Api.pickable：设置页勾掉「暂时不用」的那一家不出现在这一段可选的视频平台里 */
  const provs = Api.pickable((REGOf()?.providers || []).filter(p => p.kind === 'video'));
  const groups = (window.Capabilities && Capabilities.modelsFor)
    ? Capabilities.modelsFor(provs, need)
    : provs.map(p => ({ p, models: (p.models || []).filter(m => (m.modes || []).length) }));
  /* 整份平台声明原样带着（`create` / `pricing` / `inputTemplates` …）：
     拆分镜的 `shot-cfg.js` 把这一组当平台声明读（`entry.group`），
     只带 6 个键会把 `create.shapeFields` / `create.topBools` 丢掉 ——
     于是 seed / steps / turbo / upscale 在拆分镜这条路上全被判成「这个型号没有这一项」。
     `models` 换成这一镜筛过的那一份（其余键仍是平台级声明，不随筛型号变）。 */
  return groups.map(g => ({
    ...g.p,
    id: g.p.id, name: g.p.name, displayName: g.p.displayName || g.p.name, keyId: g.p.keyId || g.p.id,
    models: g.models, options: g.models[0]?.options || g.p.options || {},
  }));
}

function resolvedModel(sh) {
  const groups = shotModels(sh);
  if (!sh) return groups[0] ? { ...groups[0].models[0], provider: groups[0].id, keyId: groups[0].keyId, options: groups[0].models[0].options || groups[0].options } : null;
  const c = cfg(sh) || {};
  /* 型号键（平台/型号）优先：只按裸 id 认人的话，两家同名的型号会认到别家去。
     键认不到（下架 / 换平台 / 这一镜的 role 变了把那一型筛掉了）→ 退回裸 id，行为与从前一致。 */
  const key = String(c.modelKey || '');
  if (key) {
    for (const g of groups) {
      const m = g.models.find(m => String(g.id) + '/' + String(m.id) === key);
      if (m) return { ...m, provider: g.id, keyId: g.keyId, options: m.options || g.options };
    }
  }
  if (c.model && c.model !== 'auto') {
    for (const g of groups) { const m = g.models.find(m => m.id === c.model); if (m) return { ...m, provider: g.id, keyId: g.keyId, options: m.options || g.options }; }
    return null;
  }
  const g0 = groups[0]; if (!g0) return null;
  const m0 = g0.models[0];
  return { ...m0, provider: g0.id, keyId: g0.keyId, options: m0.options || g0.options };
}

/* 编辑器槽位名 → 模型声明的输入 role（互斥 / 提交都按 role 判断） */
const SLOT_ROLE = { first: 'first_frame', last: 'last_frame', ref: 'reference_image', refVideo: 'reference_video', refAudio: 'reference_audio' };
/* 拖放落点：空槽带 data-slot；已填素材的槽带 data-view（first / last / ref:N / refvideo / refaudio）。
   关键帧与接续占位不是「换素材」的落点，返回空串。 */
const dropKindOf = slot => {
  const k = slot.dataset.slot;
  if (k) return k;
  const v = slot.dataset.view || '';
  if (v === 'first' || v === 'last' || v === 'refvideo' || v === 'refaudio') return v;
  return /^ref:/.test(v) ? 'ref' : '';
};
/* 输入素材的中文名只在公共层点一次名（`Capabilities.ROLE_ZH`），与工作台同一份：
   这一页原来抄的是一份短名表（首帧 / 尾帧），而模式名那句现拼读的是长名（首帧图 / 尾帧图），
   同一个 role 在两个页面上叫两个名字；清单和数值都是数据，抄一遍就会各自漂。
   这个模块是求值期挂到引擎里的，不能在顶层把 `Capabilities.ROLE_ZH` 的值抄死 ——
   needs 与页面模块并行补载后，capabilities 可能还没到；迟取（用时现查），
   表在哪儿落在哪儿。消费点全是属性读取，没有展开或迭代，Proxy 够用。 */
const ROLE_ZH = new Proxy({}, {
  get(t, k) { return (window.Capabilities && Capabilities.ROLE_ZH) ? Capabilities.ROLE_ZH[k] : undefined; },
  has(t, k) { return !!(window.Capabilities && Capabilities.ROLE_ZH && k in Capabilities.ROLE_ZH); },
});
/* 模式名（「智能参考」「视频换人」）也只有一份（`Capabilities.comboLabel`）：
   归一化那边给的是整档语义名，页面按 role 现拼根本读不到它。 */
const comboLabel = cb => (window.Capabilities && Capabilities.comboLabel) ? Capabilities.comboLabel(cb) : '';
/* 那一排芯片的画法同样只有一份（`comboChipsHTML`）：这一页与工作台画的是同一排。
   档位收哪些素材的说明行已删 —— 素材槽磁贴自己写着「已有 N / max」，组件本身就是说明。 */
const comboChips = (list, id) => (window.Capabilities && Capabilities.comboChipsHTML) ? Capabilities.comboChipsHTML(list, id) : '';
/* 参考视频槽的缩略图地址：
   · 资产在 SparkCine 资产库里 → 走 /asset/<id>?v=2（代理每次都重新解析签名地址，长期有效）
   · 否则用条目里存的 src（资产库 / 收藏导入时留下的地址）—— 签名过期的地址取不回来时占位层会一直盖着，
     但名称仍然显示，不影响识别这道素材；本地直传（没有 src）就没缩略图，只显示文件名。 */
function refVideoThumbSrc(ref) {
  if (!ref) return '';
  /* 本地上传的视频传进别家平台之后，本机再也没有可用地址：
     那种条目在选完时就顺手存了一帧小图（ref.thumb，见 pickRefMedia 的视频分支），优先用它。 */
  if (ref.thumb) return ref.thumb;
  const id = ref.asset_id || (String(ref.src || '').match(/\/asset\/([A-Za-z0-9_-]+)/) || [])[1];
  if (id && sameAssetSpace(ref.provider, assetStoreId())) return Api.assetSrc(id);
  return ref.src ? Api.mediaSrc(ref.src) : '';
}
/* 这一镜已经用到的输入 role（keyframes 与参考图同属 reference_image：提交时二选一）。
   接上一镜尾帧（`linkPrev === 'tail'`）且用户没显式放首帧时，提交一定会带一张隐式首帧 ——
   这里要算进去：型号筛选按同一份 role 走，漏了就会挑出「不收首帧」的型号，
   提交时才在 `shotInputEntries` 里报错，而界面上从头到尾看不出为什么。 */
function shotUsedRoles(sh) {
  if (!sh) return [];
  const used = [];
  if (cfg(sh).firstFrame || cfg(sh).linkPrev === 'tail') used.push('first_frame');
  if (cfg(sh).lastFrame) used.push('last_frame');
  /* 删除中的切片不占槽（k.deleted：生成循环结束才移除，shotKeyframes 同一口径）——
     占了它就会把型号档筛成「参考图已用」，删完切片的镜头却提交不出该有的形状 */
  if ((cfg(sh).refImages || []).length || (cfg(sh).keyframes || []).some(k => k.assetId && !k.deleted)) used.push('reference_image');
  if (cfg(sh).refVideo) used.push('reference_video');
  if (cfg(sh).refAudio) used.push('reference_audio');
  return used;
}

/* ---- 「输入模式」= 这一镜这一次请求的形状 ----
   判据全在公共层（`Capabilities.combos` / `comboRoles` / `comboGaps` / `fallbackCombo`），
   与工作台同一套 —— 导演台原来整套模式判据都没接：同一个平台在工作台能选「视频换人」，
   在这一镜上连入口都没有，而手上放了 9 张参考图去提交换人档时页面一片绿灯、平台回一句 422。
   没有这种声明的家 `combos()` 是空数组：那一排芯片一个都不画，槽位回到原来的「互斥就置灰」，
   行为与加它之前逐字相同。 */
function shotCombos(sh) {
  const rm = resolvedModel(sh) || {};
  return (window.Capabilities && Capabilities.combos) ? Capabilities.combos(rm) : [];
}
function shotCombo(sh) {
  if (!sh) return null;
  return shotCombos(sh).find(c => c.id === cfg(sh).combo) || null;
}
/* 选中的那一档还成立吗（换型号、能力刷新之后 id 会变）：回落判据只在公共层那一份。
   先退到**收得下当前这批素材**的那一档，再退到排在最前的那一档；退档不删素材。 */
function ensureShotCombo(sh) {
  if (!sh) return '';
  if (!window.Capabilities || !Capabilities.fallbackCombo) { if (!shotCombos(sh).length) cfg(sh).combo = ''; return cfg(sh).combo; }
  const want = Capabilities.fallbackCombo(resolvedModel(sh) || {}, cfg(sh).combo, shotUsedRoles(sh));
  if (cfg(sh).combo !== want) cfg(sh).combo = want;
  return cfg(sh).combo;
}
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
  renderEditor(); updateBanner(); scheduleSave();
}
/* 这一镜手上各 role 有几条 —— 双向判据 `comboGaps` 的输入。
   ⚠ 画面切片（keyframes）与手动参考图同属 `reference_image`：提交时两者合并成一批，
   计数也必须合起来数，只数 `refImages` 会让「切片 3 张 + 参考图 3 张」在限 1 张的那一档全绿。 */
function shotRoleCounts(sh) {
  if (!sh) return {};
  return {
    /* 隐式首帧（接上一镜尾帧）计 1：模式判据与提交体必须读同一份数，
       否则「视频换人」这类要求首帧的档会被判成缺料，按钮怎么点都不亮。 */
    first_frame: (cfg(sh).firstFrame || cfg(sh).linkPrev === 'tail') ? 1 : 0,
    last_frame: cfg(sh).lastFrame ? 1 : 0,
    /* 老工程里画面切片可能同时留在 refImages；同一张只算一次，
       否则「切片 3 张 + 参考图 3 张」在限 1 张的那一档会被虚报成 6。 */
    reference_image: (() => {
      const refs = (cfg(sh).refImages || []).filter(Boolean);
      const kfSrc = new Set(shotKeyframes(sh).map(k => Api.assetSrc(k.assetId)));
      return shotKeyframes(sh).length + refs.filter(src => !kfSrc.has(src)).length;
    })(),
    reference_video: cfg(sh).refVideo ? 1 : 0,
    reference_audio: cfg(sh).refAudio ? 1 : 0,
  };
}
/* 「手上的这批素材，在当前这一档下哪里说不通」：缺料 / 超料 / 这一档不收 / 互斥两组同时用上，
   四种一次判全，判据与那句人话都在公共层那一份（两个页面读同一个 `lines`）。
   没有模式声明时 `missing`/`over` 一律空、`rejected` 退回型号总表 —— 与加这一档之前逐字相同。 */
function shotGaps(sh) {
  const rm = resolvedModel(sh) || {};
  const empty = { missing: [], over: [], rejected: [], conflicts: [], lines: [], ok: true };
  if (!sh || !rm.id || !window.Capabilities || !Capabilities.comboGaps) return empty;
  return Capabilities.comboGaps(rm, cfg(sh).combo, shotRoleCounts(sh));
}

/* 这一镜所选模型支持哪些输入 role 与上限。
   唯一依据是 Capabilities.specs（registry 的 inputRoles 为准，能力接口补上限），
   所以 registry 写全了 role，就不存在「上游 /models 少写一个 role 于是槽位消失」的问题。
   选了「输入模式」时再按那一档收窄一次（`Capabilities.comboRoles`），数量也读那一档的
   （`Capabilities.rule(..., combo)`：同一张人物图在「智能参考」里能到 9 张，在「视频换人」里必须恰好 1 张）。 */
function shotInputCaps(sh) {
  const rm = resolvedModel(sh) || {};
  ensureShotCombo(sh);                      // 选中的档还可能来自上一个型号：先回落到这一型号成立的档
  const inCombo = (window.Capabilities && Capabilities.comboRoles) ? Capabilities.comboRoles(rm, cfg(sh).combo) : null;
  const specs = (window.Capabilities && Capabilities.specs) ? Capabilities.specs(rm)
    : (rm.options && rm.options.inputSpecs) || [];
  const roles = new Map(specs.map(sp => [sp.role, sp]));
  const has = r => roles.has(r) && (!inCombo || inCombo.has(r));
  const caps = { image: false, ref: false, first: false, last: false, refVideo: false, refAudio: false, none: false };
  caps.ref = has('reference_image');
  caps.image = caps.ref || has('first_frame') || has('last_frame');
  caps.first = has('first_frame');
  caps.last = has('last_frame');
  caps.refVideo = has('reference_video');
  caps.refAudio = has('reference_audio');
  /* 上限按**当前这一档**的声明现取（没有模式声明时 `rule` 自己退回型号总表）。 */
  caps.maxRef = caps.ref && window.Capabilities && Capabilities.rule
    ? (Capabilities.rule(rm, 'reference_image', cfg(sh).combo).max || 0)
    : (caps.ref ? Math.max(1, (roles.get('reference_image') || {}).max) : 0);
  /* 「这个槽位收什么样的文件」这句话也现算（inputRoles 的 accept / maxBytes + 提交模板的 requiresAudio），
     以前是写在模板里的死文案「MP4 ≤ 200MB 含音频」——平台改了限制它不会跟着变。 */
  caps.slotNote = role => {
    const rm2 = resolvedModel(sh) || {};
    const bits = [];
    if (window.Capabilities && Capabilities.ruleText) { const t = Capabilities.ruleText(rm2, role); if (t) bits.push(t); }
    const tpl = (window.Api && Api.inputTemplate) ? Api.inputTemplate(provOf(rm2.provider), role) : null;
    if (tpl && tpl.requiresAudio) bits.push('需含音频轨');
    return bits.join(' · ');
  };
  /* 槽位的**数量上限**也现读声明：磁贴上的「已有 N / max」与提交前的拦截同一把尺子。 */
  caps.roleMax = role => {
    const rm2 = resolvedModel(sh) || {};
    if (window.Capabilities && Capabilities.rule) {
      const r = Capabilities.rule(rm2, role, cfg(sh).combo);
      if (r && r.max > 0) return r.max;
    }
    return Math.max(1, (roles.get(role) || {}).max || 1);
  };
  caps.none = !(caps.ref || caps.first || caps.last || caps.refVideo || caps.refAudio);
  /* 素材互斥（能力声明里的 group 驱动）：首尾帧一组、参考素材（图/视频/音频）一组，
     两组不能同时用 —— 界面据此把另一组槽位置灰，提交前再兜一次（见 submitCandidate）。 */
  caps.usedRoles = shotUsedRoles(sh);
  caps.specs = specs;
  if (window.Capabilities) {
    caps.blockedRoles = Capabilities.blockedRoles(rm, caps.usedRoles);
    /* 「已经同时用上互斥的两组」与「这一档 / 这个型号不收已选的素材」不在这里各算一遍 ——
       那两条连同缺料、超料都在下面 `gaps` 那一份双向判据里（`Capabilities.comboGaps`），
       页面再算一次就是第二份实现，两句措辞迟早各说各的。 */
  } else {
    caps.blockedRoles = new Set();
  }
  /* 双向形状判据（缺料 / 超料 / 这一档不收 / 互斥）也挂在这份 caps 上：
     界面那句说明、按钮禁用、提交前的拦截读的都是同一个对象，不会出现三处各算一遍。 */
  caps.gaps = shotGaps(sh);
  return caps;
}

/* 接上一镜尾帧：只有真的有上一镜、而且没有显式首帧时才占第 1 张图的位置。 */
function chainPendingOf(sh) {
  return !!(sh && cfg(sh).linkPrev === 'tail' && !cfg(sh).firstFrame && allShots().indexOf(sh) > 0);
}

/* ==================== 发送前的请求预览（dry-run） ====================
   「这一镜按生成会发出什么」—— 用户要的是**发送前**就能看到实际发出的提示词与配置。
   拼体完全交给 `Api.preview`（与 `Api.create` 同一段 `buildBody`，不会走岔）；
   素材槽位用**占位符**（真发时才把图传到平台，预览不能触发那次上传），
   那一段判据在 `board-preview.js`。
   刷新时机：右栏重画（改了提示词 / 型号 / 参数 / 素材）与输入框改动都走这里。 */
const BoardPreview = createBoardPreview({
  nameKey: window.nameKey, shotKeyframes, Api, ROLE_ZH,
});
/* 这一镜将要发出的请求体（压成可展示形状）。算不出来就抛 —— 原因照实说，
   不返回空 JSON（空 JSON 会被读成「这次没有请求体」）。 */
function shotPreviewBody(sh) {
  const rm = resolvedModel(sh);
  if (!rm) throw new Error('这一镜还没有能用的型号');
  const prov = needProv(rm.provider, (rm.name || rm.id));
  const p = promptTextOf(sh).trim();
  const ctxAdv = shotAdvCtx(sh);
  const ex = shotAdvExtras(sh);
  const ic = shotInputCaps(sh);
  /* 参考语法转换（`@小雅` → `@参考图N` → 平台认的写法）与真发那条链**同一份**：
     预览里显示的必须是转换之后的样子，否则用户看到的是一份平台压根不认的正文。 */
  const pApi = applyRefSyntax(refTokenize(sh, p, ic), prov);
  return BoardPreview.shotPreview(cfg(sh), prov, {
    model: rm.id, prompt: pApi, tier: cfg(sh).tier, duration: cfg(sh).dur || undefined,
    res: cfg(sh).res, ar: cfg(sh).ar, size: cfg(sh).size,
    note: sh.name || '',
    creation_intent: ctxAdv.intent,
    shape: { mode: ctxAdv.mode, intent: ctxAdv.intent, caps: ctxAdv.caps }, params: ex.params,
  }, ic, { chainPending: chainPendingOf(sh) });
}
/* 刷新这一镜的预览（去抖 + 防乱序由 RawRequest.schedule 管）。
   `catch` 里什么都不做：预览算不出来时**保持上一份**，
   面板上那句「算不出来」由 RawRequest 那边显示（空 JSON 会骗人）。 */
function refreshShotPreview(sh) {
  if (!sh || !window.RawRequest || !RawRequest.schedule) return;
  const tag = 'dir:shot:' + sh.id;
  RawRequest.schedule(tag, () => {
    const rm = resolvedModel(sh);
    if (!rm) return null;
    const prov = needProv(rm.provider, (rm.name || rm.id));
    const body = shotPreviewBody(sh);
    return { label: sh.name || '', provider: rm.provider || '', providerName: rm.name || '',
      endpoint: 'create', method: 'POST',
      path: (prov.relay || '') + ((prov.endpoints && prov.endpoints.create) || '/create'),
      body };
  });
}

/* ==================== 三排「AdvParams 那几档之外」的声明驱动参数 ====================
   判据与画法都在 `gen-forms.js` 的 `AdvExtras`，与工作台共用同一份：
     · 型号能力里的布尔参数（`options.bools`，进嵌套 parameters）
     · 提交体**顶层**的布尔开关（`create.topBools`，如 SparkCine 的「平台自动润色」、VGENV 的「Turbo 加速档」）
     · 提交体**顶层**的非布尔字段（`create.shapeFields`，如成片超分档、随机种子）
   导演台以前整块没有这三排 —— 同一个平台在工作台上能勾的那些开关，在这一镜上连控件都不画、
   提交体里一个字都不发，用户以为两个页面走的是同一套参数。
   状态挂在**这一条候选**上（`cfg(sh).adv`）而不是模块变量：导演台一次编辑的是镜头，切镜头就要跟着换。 */
function shotAdvState(sh) {
  if (!cfg(sh).adv) cfg(sh).adv = { bools: {}, topBools: {}, shape: {} };
  return cfg(sh).adv;
}
/* 「这一次的那一行能力」：按这一镜选中的**输入模式 + 已放的素材 + 档位**问公共层那一份逐行判据
   （如 Turbo 给不给、超分有哪些档）。以前这里 combo 传 null、mode / intent 是空串 ——
   于是换人档明明没有 2x 超分、带参考视频那一行明明不给 Turbo，界面照样把开关画出来、提交照样发出去。 */
function shotShapeCaps(sh) {
  const rm = resolvedModel(sh) || {};
  if (!rm.id || !window.Capabilities || !Capabilities.shapeState) return null;
  return Capabilities.shapeState(rm, cfg(sh).combo, shotUsedRoles(sh), cfg(sh).tier);
}
function shotAdvCtx(sh) {
  const cb = shotCombo(sh);
  /* `mode` 不是提交字段（平台按素材自己推断），它只用来判声明里的 when / hide；
     `intent`（creation_intent）才是真字段。两个都只当上下文递进去，页面不许自己比字符串。
     `model` 给 `only.when.model` 判（拾帧的「声音原话」只挂在 h3_ref2v 上）。 */
  const rm = resolvedModel(sh) || null;
  return { mode: (cb && cb.mode) || '', intent: (cb && cb.intent) || '', caps: shotShapeCaps(sh),
    model: (rm && rm.id) || '' };
}
/* 画那三排（整块随编辑器重绘，所以不需要工作台那套指纹守卫）。
   `forceDef` = 换型号的那一次：型号布尔那一排按**新声明**的默认值重画，用户点过的照样保住。 */
function paintShotAdv(sh, forceDef) {
  const rm = resolvedModel(sh) || {};
  const prov = provOf(rm.provider);
  const st = shotAdvState(sh);
  const ctx = shotAdvCtx(sh);
  const boolBox = $('edBoolRows');
  if (boolBox) {
    const b = window.AdvExtras.html.bools(rm, { av: st.bools, forceDef: !!forceDef });
    boolBox.innerHTML = b.html;
    boolBox.hidden = !b.count;
  }
  const tbBox = $('edTopBools');
  if (tbBox) {
    const decl = window.AdvExtras.topBoolDecls(prov);
    /* 换型号/换平台后把声明里没有的旧值清掉：留着会被带进提交体（公共层那份清理与工作台同一处）。 */
    window.AdvExtras.prune(st.topBools, decl);
    const h = window.AdvExtras.html.topBools(prov, rm, ctx, st.topBools);
    tbBox.innerHTML = h.html;
    tbBox.hidden = !decl.length;
    if (window.fillIcons) fillIcons(tbBox);
  }
  const sfBox = $('edShapeFields');
  if (sfBox) {
    const decl = window.AdvExtras.shapeFieldDecls(prov);
    window.AdvExtras.prune(st.shape, decl);
    const h = window.AdvExtras.html.shapeFields(prov, ctx.caps, ctx, st.shape);
    sfBox.innerHTML = h.html;
    sfBox.hidden = !decl.length;
    /* build 而不是 sync：这一格的 select 是刚 innerHTML 出来的，还没被公共下拉包过。 */
    if (window.Dropdowns && sfBox.querySelector('select[data-sf]')) Dropdowns.build(sfBox);
  }
  bindShotAdv(sh);
  return true;
}
/* 接线：每一块重绘后绑一次（编辑器整块重建，旧节点上的监听跟着没了，不会越攒越多）。
   磁贴那一路要 `renderEditor(true)` 之外的最小重画 —— 这里直接重画整块编辑器：
   值落在 `cfg(sh).adv` 上，摘要与估价都跟着它，重画整块才是最不容易漏更新的画法。 */
function bindShotAdv(sh) {
  const tbBox = $('edTopBools');
  if (tbBox) {
    tbBox.addEventListener('click', e => {
      const btn = e.target.closest && e.target.closest('[data-tb]');
      if (!btn) return;
      const f = btn.dataset.tb;
      const st = shotAdvState(sh);
      const decl = window.AdvExtras.topBoolDecls(provOf((resolvedModel(sh) || {}).provider)).find(x => x[0] === f);
      /* 「还没被点过」时的起点是**这一档的默认值**（声明里 def 可以是 {when,then,else} 这种随形状变的东西），
         不是「非真即为开」—— 遇到对象默认值时 `!decl[1].def` 会永远翻成 true。 */
      const s = window.AdvExtras.topBoolStateOf(decl && decl[1], shotAdvCtx(sh));
      st.topBools[f] = st.topBools[f] === undefined ? !s.def : !st.topBools[f];
      renderEditor(); updateBanner(); scheduleSave();
    });
  }
  ['edBoolRows', 'edShapeFields'].forEach(id => {
    const box = $(id);
    if (!box) return;
    box.addEventListener('change', e => {
      const sf = e.target && e.target.dataset ? e.target.dataset.sf : '';
      if (sf) shotAdvState(sh).shape[sf] = e.target.value;   // 布尔那一排由 shotAdvExtras 现读 DOM，不必另存
      const sum = $('advSum');
      if (sum) sum.textContent = advSumText(sh);   // 摘要跟着这一排走，否则折叠行看不出勾了什么
      refreshEst(); updateBanner(); scheduleSave();
    });
    box.addEventListener('input', e => {
      const sf = e.target && e.target.dataset ? e.target.dataset.sf : '';
      if (!sf) return;
      shotAdvState(sh).shape[sf] = e.target.value;
      scheduleSave();          // 逐字只落值，不重算报价（随机种子那种长数字，打一半就发一次询价没意义）
    });
  });
}
/* 读回提交体与报价体要用的那一批（与 Api.createBody 里那道 hide / need 过滤同一个判据）。 */
function shotAdvExtras(sh) {
  const rm = resolvedModel(sh) || {};
  const ctx = shotAdvCtx(sh);
  const st = shotAdvState(sh);
  /* ⚠ 只有「正在编辑的这一镜」才从 DOM 读：批量生成时 `submitCandidate` 会在屏幕上还是另一镜的情况下提交
     （连拍、按段排队都是这样），那时 #edAdvBody 里挂着的是**别人那一镜**的控件 ——
     读 DOM 就等于把 A 的参数发到 B 的任务上。非当前镜头一律 root:null，退回 `cfg(sh).adv` 那份状态。 */
  const live = sh === curShot() && !!$('edAdvBody');
  return window.AdvExtras.read({
    root: live ? $('edAdvBody') : null, prov: provOf(rm.provider), ctx: ctx, caps: ctx.caps,
    topBoolState: st.topBools, shapeState: st.shape, bools: shotAdvBools(sh),
  });
}
/* 型号布尔那一排：正在编辑的这一条候选读控件，别的候选读 `cfg(sh).adv.bools` 那本账（没记过的按声明默认）。 */
function shotAdvBools(sh) {
  const st = shotAdvState(sh);
  if (sh === curShot() && $('edBoolRows')) return window.AdvExtras.boolsFromDom($('edBoolRows'), st.bools);
  const decls = window.AdvExtras.boolDecls(resolvedModel(sh) || {});
  const out = {};
  Object.keys(decls).forEach(k => {
    const prev = st.bools['bool_' + k];
    out[k] = prev === undefined ? (decls[k].def !== false) : prev === '1';
  });
  return out;
}
/* 时长范围 / 一次生成的条数上限 / 分辨率 / 档位 / 比例：**判据在 `gen-forms.js` 的 `AdvParams.plan`**
   （与工作台视频栏同一份），这里只写导演台自己的 DOM 与「把回落后的值记回这一镜」。
   以前模板串里是 `t === sh.tier ? 'selected' : ''`，**完全没有回落** —— 存的档位被平台下架之后
   浏览器默默显示第一项，而发出去的还是那个下架的值（界面写着 A、提交体是 B）。
   取值范围与上限仍然**只**来自模型声明（durations / max_outputs），以前各留了一个兜底数
   （[4, 15] 和 4）：平台没声明时界面照样能滑到 15 秒、照样列 4 条，提交才发现平台不吃。
   没有声明就当作「这一项不给选」：时长控件不渲染，条数按平台默认一次一条、下拉也不摆
   （只有一个可选项的下拉是假控件，这条与工作台同判据）。
   ⚠ 现取 `resolvedModel(sh)`：改完 edModel 之后摘要要跟着新型号，不能拿渲染时那一份。 */
function videoPlanOf(sh, c) {
  const cc = c || cfg(sh);
  const mm = resolvedModel(cc) || {};
  ensureShotCombo(cc);             // 档位清单要按**当前这一档**收窄，先保证 combo 是这一型号成立的 id
  return AdvParams.plan(mm, {
    kinds: ['tier', 'resolution', 'aspect_ratio', 'size', 'duration', 'count'],
    ids: { tier: 'edTier', resolution: 'edRes', aspect_ratio: 'edAr', size: 'edSize', duration: 'durRange', count: 'edDraw' },
    /* 时长 / 档位 / 画幅都是**这条候选**自己的；条数（张数）仍是镜头级的设置。 */
    cur: { tier: cc.tier, resolution: cc.res, aspect_ratio: cc.ar, size: cc.size, duration: cc.dur, count: sh.draw },
    /* 取值范围与默认值跟着选中的输入模式（平台在「视频换人」那一档只给到 768p、没有 2x）：
       不递 combo 就等于在页面里替平台编一份「换了模式少哪几个档」，那是第二份判据。 */
    scoped: true, combo: cc.combo,
    prefix: mm.name || '',
    units: { count: '条' },
  });
}
function plannedTake(sh, c, choice = {}) {
  const take = structuredClone(c);
  if (choice.model) { take.model = choice.model; take.modelAuto = ''; }
  if (choice.model || Object.hasOwn(choice, 'combo')) take.combo = choice.combo || '';
  if (!resolvedModel(take)) return take;
  const plan = videoPlanOf(sh, take);
  const fields = { tier: 'tier', resolution: 'res', aspect_ratio: 'ar', size: 'size', duration: 'dur' };
  for (const [kind, key] of Object.entries(fields)) {
    const spec = plan.kinds[kind];
    if (!spec || !spec.list.length) delete take[key];
    else take[key] = kind === 'duration' ? Number(spec.value) : spec.value;
  }
  return take;
}
/* 折叠行那一句摘要 = AdvParams 四档的摘要 + 三排里**真进提交体**的那几项（同一个 `AdvExtras.read` 的产物）。
   两句必须同源：以前摘要只写四档，于是勾了「平台自动润色」之后折叠行一个字不提，
   而提交体里带着它 —— 用户只能猜自己勾的东西到底发没发。
   ⚠ 只在三排**画完之后**调（`shotAdvExtras` 读的是活控件，DOM 还没重建时读到的是上一镜的）。 */
function advSumText(sh) {
  return [videoPlanOf(sh).summary, shotAdvExtras(sh).summary].filter(Boolean).join(' · ');
}
/* 这一镜能交出去的画面切片：只数「有资产号（= 出图真的成了）而且没被删掉」的那几张。
   判据在这里只有一份，提交体与归档文案都读它 —— 否则界面写「已带上 3 张关键帧」而请求里只有 1 张。 */
function shotKeyframes(sh) {
  return (cfg(sh).keyframes || []).filter(k => k && k.assetId && !k.deleted);
}
/* 素材 → 能交给平台的地址。签名外链本来就是公网 https，原样给它；
   而 `data:`、`/asset/xx`、`/getv?url=` 是本机回环或浏览器内地址，平台根本访问不到
   （表现为「素材被静默丢掉」），要先读成字节转成 DataURL。
   只服务 `needsUpload` 没声明的那一族 —— 声明了要上传的平台走资产编号，不经过这里。 */
async function shotPlatformUrl(src) {
  const s = String(src || '');
  if (!s) return '';
  if (/^https?:\/\//i.test(s) && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(s)) return s;
  return await toDataURL(s);
}
/* 这一镜的素材 → `Api.createBody` 的 inputEntries（每项 { role, url? | assetId? }）。
   每一项交 url 还是交资产号，完全按 registry 的 `create.inputTemplates[role].needsUpload` 决定，
   与工作台 `buildInputEntries` 是同一个口径。以前这里在页面里把两家的**请求体形状**各抄了一遍
   （inputs 数组 vs reference_images / frame_images 顶层字段，字段名、嵌套、数组与否全写死），
   于是接第三家（MiniMax 的 content[]）时拼出去的是上游不认的字段名，
   而且「界面按能力把素材画出来了、提交体却把它发错地方」这种问题只在扣费之后才暴露。
   形状交给声明，这一页只负责回答「这个槽位手上有什么」：
     · 首尾帧 = `cfg(sh).firstFrame` / `cfg(sh).lastFrame`（选素材时就已经是 DataURL）
     · 参考图 = 画面切片 + 手动参考图**合并**后按型号声明的 maxRef 截断
     · 参考视频 / 参考音频 = 槽位上的那份素材（上面那段 `requiresAudio` 的重传逻辑已经把资产号备好）
   以前切片与手动参考图是 `else if` 二选一：有切片时用户手动加的参考图被整体丢弃、一个字都不说。
   首尾帧与参考素材互斥由 `illegalPairs` 在提交前拦住，所以这里不再用「有帧就不发参考图」代替它。 */
async function shotInputEntries(sh, prov, ic, chainFrame) {
  const out = [];
  const tplOf = r => (window.Api && Api.inputTemplate) ? Api.inputTemplate(prov, r) : null;
  /* 「这一家收不收这个槽位」的判据只有注册表那一份。界面早就按能力声明把素材画出来了，
     走到这里却没有模板 = 注册表漏写，要说清补哪里，而不是发一个猜出来的形状。 */
  const needSlot = (role, name, n) => {
    if (n && !tplOf(role)) throw new Error('「' + name + '」这一家在注册表里没有声明怎么接收'
      + '（registry 的 create.inputTemplates.' + role + '），补上声明才能提交');
  };
  /* `asset` = { id, fromPlatform? }：这份素材手上的资产编号，以及它**本来就是目标平台那一族的编号**吗。
     `fromPlatform` 为假（或压根没给）时不能直接引用 —— 导演台的画面切片、本机上传、素材库里的东西
     存的都是本项目自己的 `/asset/<id>` 编号，上游看见它会当成一个不存在的资产。 */
  const add = async (role, src, name, asset) => {
    const t = tplOf(role);
    const id = asset && asset.id ? asset.id : '';
    const localSrc = id && !asset.fromPlatform ? Api.assetSrc(id) : src;
    if (t.needsUpload) {
      const got = (asset && asset.fromPlatform) ? id : (localSrc ? await uploadImageDataUrl(localSrc, name, prov.id) : '');
      if (!got) throw new Error('这份「' + name + '」转不成 ' + ((prov.displayName || prov.name) || '目标平台') + ' 的资产，请重新选一次素材');
      out.push({ role, assetId: got });
    } else {
      const url = await shotPlatformUrl(localSrc);
      if (!url) throw new Error('这份「' + name + '」取不到能交给平台的地址，请重新选一次素材');
      out.push({ role, url });
    }
  };
  /* 素材顺序与编号只有一份：与提示词里的 @参考图N、界面芯片、预览完全同源。 */
  const plan = shotRefPlanOf(sh, ic, {
    firstFrame: cfg(sh).firstFrame || (chainFrame && chainFrame.src) || '',
    lastFrame: cfg(sh).lastFrame || '',
    chainPending: false,
  }, id => Api.assetSrc(id));
  needSlot('first_frame', '首帧', plan.pictures.some(p => p.role === 'first_frame') ? 1 : 0);
  needSlot('last_frame', '尾帧', plan.pictures.some(p => p.role === 'last_frame') ? 1 : 0);
  /* 手上有没有参考素材与「计划里有没有」是两件事：能力把这一档的参考图收窄掉时，
     计划会为空，但请求里明明带着用户放进去的素材 —— 仍然要走 needSlot 把「这一家没声明怎么收」说出来。 */
  needSlot('reference_image', '参考图',
    (shotKeyframes(sh).length || (cfg(sh).refImages || []).some(Boolean)) ? 1 : 0);
  /* 读不出字节 / 超上限的那几张不能闷着不发：提交前状态条会被「已提交」覆盖，所以要用 Toast 说。 */
  let failed = 0;
  for (const p of plan.pictures) {
    if (p.role === 'first_frame' || p.role === 'last_frame') {
      await add(p.role, p.src, p.label, null);
      continue;
    }
    try {
      /* 画面切片 = 导演台自己的生图产物，存的是 `/asset/<id>` 那一份本机资产 */
      if (p.kind === 'keyframe') await add('reference_image', '', '画面切片', { id: p.assetId });
      else await add('reference_image', p.src, p.label || '参考图', null);
    } catch (e) {
      failed++;
      console.warn('[director] ' + (p.label || '参考图') + '没交出去：', e);
    }
  }
  if (failed || plan.refOver) {
    const why = [failed ? failed + ' 个读不出来（可能已过期）' : '',
      plan.refOver ? plan.refOver + ' 个超出这个型号的上限 ' + plan.maxRef : '']
      .filter(Boolean).join('，');
    setStatus('<span class="warn">有参考素材本次没带上：' + why + '</span>');
    Toast.warn('少了参考素材：' + why);
  }
  const medias = [];
  if (ic.refVideo && cfg(sh).refVideo) medias.push(['reference_video', cfg(sh).refVideo, '参考视频']);
  if (ic.refAudio && cfg(sh).refAudio) medias.push(['reference_audio', cfg(sh).refAudio, '参考音频']);
  for (const [role, ref, name] of medias) {
    needSlot(role, name, 1);
    /* 以前这一条写的是「没有 asset_id 就整个跳过」—— 素材明明选了，提交体里一个字没有，
       界面上却写着「已带上参考视频」。现在交不出能用的地址就直接报错，让用户看得见。
       资产号属于哪一家由 `ref.provider` 现问（与上面 `requiresAudio` 那段重传同一份判据）：
       本机资产对任何平台都要先转存，别把本机的编号当平台编号发给上游。 */
    const local = sameAssetSpace(ref.provider, assetStoreId());
    const src = ref.src || (local && ref.asset_id ? Api.assetSrc(ref.asset_id) : '');
    try {
      await add(role, src, name, ref.asset_id ? { id: ref.asset_id, fromPlatform: !local } : null);
    }
    catch (e) { throw new Error('这份「' + name + '」没能交给平台：' + errText(e)); }
  }
  return out;
}

/* 素材与模式说不通的那一句：人话由公共层拼好（`comboGaps().lines`，缺料 / 超料 / 这一档不收 / 互斥
   四种一次列全），这一页与工作台读的是同一份 —— 两页各写一遍措辞就会各说各的。
   这里只补「另一组还空着、但被已选的那一组挡住」那一句：它讲的是「这一格现在点不动」，
   与「已经放好的素材有错」是两件事，合成一句反而把出路说没了。 */
function conflictNote(ic) {
  const zh = r => ROLE_ZH[r] || r;
  const lines = ((ic && ic.gaps && ic.gaps.lines) || []).slice();
  const used = [...new Set((ic && ic.usedRoles) || [])].map(zh);
  const blocked = [...new Set((ic && ic.blockedRoles) || [])];
  if (used.length && blocked.length) lines.push(`「${used.join(' / ')}」已选 →「${blocked.map(zh).join(' / ')}」不可同时使用（型号声明互斥），清空已选即可切换`);
  return lines.join('；');
}
/* 这一镜能不能生成：返回原因文案（空字符串 = 可以）。按钮禁用、批量生成筛选、提交校验共用一份判定。
   提示词只要求「非空」+ **这一家声明了的长度区间**（registry 的 `create.promptLimits`）。
   现在注册表里一家都没声明（VGENV 那条约曾被按实测删掉）—— 没声明就一个字不显示、也不拦，
   页面不替平台编「至少 5 个字」这种数字。机制留着：谁家哪天声明了，区间照样画在提示词框旁边，
   不够长时按钮当场禁用并写明原因，而不是等点完生成才拿到一句平台的 422。 */
const NO_PROMPT_WHY = '先写这一镜的提示词';
/* 「这一家的提示词长度闸」—— 声明只有一处（registry 的 create.promptLimits），
   上下限的读法与那句措辞也只有一处（`gen-forms.js` 的 `CharLimits`，与 `Api.createBody`
   提交前那一问同一个来源 —— 两边各写一个数才会对不上，各写一句则界面上没有的话会在提交时冒出来）。
   `byIntent` 那一档（动作换人允许省略 / 上限另算）只有提交那一路判：这一栏上没有「换人」这一格，
   界面按总档判就够了。 */
function promptLimitOf(sh) {
  const rm = resolvedModel(sh);
  const prov = rm && rm.provider ? provOf(rm.provider) : null;
  const PL = prov && prov.create && prov.create.promptLimits;
  if (!PL) return null;
  const b = window.CharLimits.prompt(PL, '');
  return { min: b.min, max: b.max, who: (prov && (prov.displayName || prov.name)) || '这一家' };
}
/* 长度闸按**将要发出的那一句**判：每条候选按自己那一句算，
   空串就是空串（不回落到谁），这里只收现成的文字。 */
function promptLimitWhy(sh, text) {
  const PL = promptLimitOf(sh);
  if (!PL) return '';
  const t = text != null ? String(text) : promptTextOf(sh);
  return window.CharLimits.why(t, PL, { who: PL.who, noun: '提示词' });
}
/* 提示词框旁边那截小字：只有声明了长度的一家才画（写出它的区间），没声明的家整块不出现 */
function promptLimitNote(sh) {
  const PL = promptLimitOf(sh);
  if (!PL) return '';
  return `<span class="cnt" title="${esc(PL.who)} 声明的范围">${esc(window.CharLimits.range(PL))} 字</span>`;
}
let edPromptTouched = false;      // 用户在这个镜的提示词框里动过手没有（决定底部那行要不要刷屏）
/* 换型号那一次要「按新声明的默认值」重画型号布尔那一排（用户点过的保住，没点过的跟声明走）。
   与工作台那个 `modelChanged` 参数同一语义，只是导演台的重绘入口在这里。 */
let edModelChanged = false;
/* 画面生成（生图型号）那一路的同一个旗标：换生图型号那一次，型号布尔按新声明的默认值重画。 */
let kfModelChanged = false;
/* 「生成」提交窗口期（上传素材可能要好几秒）：按钮的禁用**按它现算**（模板与 syncGenGate 两处都读）。
   光在 onclick 里 disable 那颗旧元素没用 —— pushPlaceholders 里那次 renderAll 会把按钮换掉，
   新元素又是可点的；上传中再点一次就是第二条提交、第二笔钱（双击即重复扣费）。 */
let genOneBusy = false;
/* 已生成的候选 = 那一次提交的配置快照：右栏只读，提示词 / 型号 / 素材 / 高级设置一律不改。
   判据与生成按钮、底部状态行完全同源（takeHasVideo），不另写一张状态表。 */
const editorLockedOf = sh => takeHasVideo(cfg(sh));
function applyEditorLock(col, locked) {
  col.classList.toggle('locked', locked);
  if (!locked) return;
  /* 折叠头、缩略图灯箱不是表单控件：折叠仍可用，看图仍可用，只有「改」的入口关掉。 */
  col.querySelectorAll('input, textarea, select, button').forEach(el => {
    el.disabled = true;
    el.setAttribute('aria-disabled', 'true');
  });
  col.querySelectorAll('[data-slot]').forEach(el => {
    el.classList.add('locked');
    el.title = '这条候选已生成：配置保持生成时的取值，不可再改';
  });
}
function shotBlockReason(sh, ic, promptText, c) {
  /* 第三档 = 这一次将要提交/预览的那句话：批量按候选提交时由调用方点名，
     单镜这里默认读当前查看的候选（promptTextOf）。
     第四档 = 这一次的**候选**（配置都在候选身上）：批量那条路要按**被提交的那一条**判，
     不能拿「当前查看那条」顶上。 */
  const cc = c || cfg(sh);
  /* 单镜右栏：当前查看的这条候选已经出过视频（包括还在创建 / 生成中）就不再给「生成视频」按钮。
     批量那条路会点名被提交的那条候选（第四档），不走这一句 —— 批量筛镜头有自己的 todo 判据。
     要用候选自己的状态判，不能拿「这一镜有没有视频」：同一镜里新增的空候选还该能生成。 */
  if (!c && takeHasVideo(cc)) return '已有视频';
  const text = promptText != null ? String(promptText) : promptTextOf(sh);
  const p = text.trim();
  if (!p) return NO_PROMPT_WHY;
  /* 长度闸在这一句之后：空提示词是初始态（标题栏那句就够），写过字才按这一家的区间判 */
  const limWhy = promptLimitWhy(cc, text);
  if (limWhy) return limWhy;
  const configWhy = shotConfigReason(sh, cc, ic);
  if (configWhy) return configWhy;
  return chainWaitWhy(sh, cc) || '';
}
function shotConfigReason(sh, cc, ic) {
  const chainModel = chainModelWhy(sh, cc);
  if (chainModel) return chainModel;
  const caps = ic || shotInputCaps(cc);
  /* 「这一档要求带却没带够 / 带超了 / 这一档不收 / 互斥两组都用了」四种说不通一次判全，
     判据与文案都在公共层那一份（与工作台同一个读数）。
     以前这里只查互斥与「型号不支持」两头，于是选了「视频换人」而手上只有 9 张参考图、
     一条参考视频都没放，按钮是亮的，点下去才拿到平台那句 422。 */
  const g = caps.gaps || shotGaps(cc);
  if (g.lines && g.lines.length) return g.lines.join('；');
  if (!resolvedModel(cc)) return '没有支持这组素材的型号';
  /* 高级设置里越界或非数的那一项（种子、超分档那种）：与工作台同一个判据、同一处拦。
     不拦的话按钮是亮的、点下去才在提交时报错，而那句报错来自上游，看着像「平台坏了」。 */
  const bad = shotAdvExtras(cc).bad;
  if (bad.length) return bad.join('、');
  return '';
}
/* 底部那行「为什么还不能生成」跟三个工作台同一套规矩（见 workbench.js 的 Wb.ready）：
   空提示词是初始态、不是用户做错了，没动过手之前不拿它刷屏（按钮照样禁用，title 里写着原因）；
   一旦在提示词框里敲过字，卡住的原因就实时显示，改对了自行消失。 */
function footerCanText(canGen, why) {
  if (canGen) return '✓ 可以生成';
  if (why === NO_PROMPT_WHY && !edPromptTouched) return '';
  return esc(why);
}
/* 「这一镜能不能生成」在界面上有三个落点：整栏重画那一次（模板里的 `${canGen}`）、
   切换候选刷提示词框那一次、逐字敲描述那一次。三处必须问同一个 `shotBlockReason`：
   后两处以前自己写成 `!!ta.value.trim()`，于是在「视频换人」这一档只写了描述、
   参考视频一张没放，按钮就亮了、底部还打勾 —— 点下去才拿到平台那句 422，
   而这一档的要求明明就写在同一页刚画出来的那行说明里。 */
function syncGenGate(sh) {
  const why = shotBlockReason(sh);
  /* busy 也要算进去：提交窗口期里敲字触发这一处时，不许把按钮重新点亮（同一判据见 genOneBusy）。 */
  const g1 = $('genOne');
  if (g1) { g1.disabled = !!why || genOneBusy; if (why) g1.title = why; else g1.removeAttribute('title'); }
  const fc = $('edFooterCan');
  if (fc) {
    fc.className = 'can ' + (why ? 'no' : '');
    fc.innerHTML = footerCanText(!why, why);
    fc.title = why;
  }
  return why;
}

/* 新增素材前的守卫：互斥的槽位直接拦下并提示（就地闪烁说明，不用顶部横幅） */
function canAddSlot(sh, slotKey) {
  const ic = shotInputCaps(sh);
  const role = SLOT_ROLE[slotKey];
  if (role && ic.blockedRoles.has(role)) {
    flashConflict(conflictNote(ic) || '该素材与已选素材互斥，不能同时使用');
    return false;
  }
  return true;
}
function flashConflict(msg) { if (msg) Toast.warn(msg); }

function modelOptionsFor(sh) {
  // 必须选具体模型（不再提供「自动」），未选时默认第一个可用模型
  const groups = shotModels(sh);
  let opts = '';
  groups.forEach(g => {
    opts += `<optgroup label="${g.displayName || g.name}">`;
    // 选项文字用平台的原始调用名（model id），友好名放 title；分组标签就是 API 来源
    g.models.forEach(m => opts += `<option value="${esc(m.id)}" title="${esc(m.name || '')}" ${cfg(sh).model === m.id ? 'selected' : ''}>${esc(m.id)}</option>`);
    opts += '</optgroup>';
  });
  return opts;
}



/* 选了模型就问一次本地能力接口（/capabilities），按上游返回的能力重画参数与素材槽位。
   和图片台 / 视频台同一套：端点、密钥、兜底都在代理里，页面只管「问一句、照着画」。
   返回代理的答复（含 source/note），失败返回 null —— 界面继续用 registry 的兜底声明。 */
async function refreshCapsForModel(provId) {
  const prov = provOf(provId);
  if (!prov || !window.Capabilities || !(prov.models || []).length) return null;
  try { return await Capabilities.refreshProvider(REGOf(), prov, {}); }
  catch (e) { console.warn('[导演台] 能力接口读取失败（按平台声明展示）：', e.message); return null; }
}

/* 平台对象一律来自注册路由（/registry），别写死某个平台 —— 接新供应方时页面不用改 */
/* 「这个模型属于哪一家平台」。
   ⚠ 以前这里有一个**兜底**：找不到就默默取第一家视频平台。那是错的，而且错法极其隐蔽：
     项目里两家视频平台的型号 id 形状不同（SparkCine 是 `h3-video`，VGENV 是 `minimax/h3`），
     而上游校验是 `model must match /^[a-z0-9][a-z0-9._-]*\/...$/` ——
     于是「模型属于 A、请求发给了 B」表现为**一个看不懂的 model 格式错误**，
     而界面上「型号」那一栏明明选的是 A（用户什么都没做错）。
   常见触发：换了端口 / 清过缓存 / 恢复过设置，REGOf() 里的 id 与工作区里存着的 providerId 对不上。
   所以现在**绝不兜底到另一家**：认不出就返回 null，由调用方报一句说清原因的话
   （「这个型号属于「xxx」，但当前注册表里没有这一家 —— 到设置页重新勾一下」）。 */
function provOf(providerId) {
  const list = (REGOf()?.providers || []);
  return list.find(p => p.id === providerId || (p.keyId || p.id) === providerId) || null;
}
/** 同上，但**认不出时给一句能照做的话**，而不是把请求发给别家。 */
function needProv(providerId, where) {
  const p = provOf(providerId);
  if (p) return p;
  throw new Error('「' + (where || '这个型号') + '」属于「' + (providerId || '?') + '」，'
    + '但当前的平台清单里没有这一家 —— 到「设置 → 供应商与密钥」重新勾一下它，再回来重试');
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
  renderEditor(); scheduleSave();
  if (res.ok && !res.dup) setStatus('<span class="ok">✓ 已把《' + esc(token) + '》加进参考图</span>');
  else if (res.dup) setStatus('《' + esc(token) + '》已经在参考图里了');
  else setStatus('<span class="warn">提示词里的 ' + esc(token) + ' 已经写上；' + esc(res.why) + '</span>');
}

/* 画「输入模式」那一排（与工作台同一份判据、同一套画法，样式在 ui.css 的 .mode-row / .ui-pill）：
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
  row.querySelectorAll('.ui-pill').forEach(b => { b.onclick = () => setShotCombo(sh, b.dataset.cid); });
}
/* 每一镜的台词块窗口（成片秒）现算一次就留在这张表里：台词行本身不改变几何 ——
   打字时只照着它把那个读数补一遍（`paintLineWhen`），不必为一次击键把整片账重算。
   清单每次重画都重建这张表。 */
let lineGeoCache = new Map();
function lineTimeFor(geo) {
  /* geo = 这一句在成片上的那一块（已有配音，或这一镜画面段的起点）的 [start, duration]；
     这一镜还没进成片就传 null，读数照实写「成片 —」。 */
  return lineTimeOf(geo || null);
}
/* 台词那一档的每一行：一行 = 一镜的一句台词，读的是 sh.line / sh.lineWho 这一份数据。
   时间读数优先用这一句已有的配音块，没有配音时用这一镜画面段的起点 + 一句的估算时长 ——
   用户写台词时就能看见它将落在成片哪一秒。
   `includeEmptyMine`：当前这一镜即使还没台词也留一行，否则「给这一镜写第一句台词」指向一片空气。 */
function linePanelRows(curSh, opts) {
  const includeEmptyMine = !!(opts && opts.includeEmptyMine);
  const lib = (window.Chars && window.Chars.Lib && window.Chars.Lib.list()) || [];
  const film = filmOf();
  /* 一镜一句台词：读数跟着这一镜已有的配音块走；还没配音时只显示「未生成」。 */
  const blockOf = new Map();
  (film.voices || []).forEach(v => {
    if (v && v.shotId && !blockOf.has(v.shotId)) blockOf.set(v.shotId, { start: num(v.start), duration: num(v.duration) });
  });
  const clipStart = new Map();
  deriveTimeline(film.clips || []).rows.forEach(r => {
    const sid = r && r.clip && r.clip.shotId;
    if (sid && !clipStart.has(sid)) clipStart.set(sid, num(r.start));
  });
  lineGeoCache = new Map();
  const rows = allShots().map((x, i) => ({ x: x, no: i + 1 }))
    .filter(o => (includeEmptyMine && o.x === curSh) || String((o.x && o.x.line) || '').trim())
    .map(o => {
      const text = String(o.x.line || '');
      const geo = blockOf.get(o.x.id)
        || (clipStart.has(o.x.id) ? { start: clipStart.get(o.x.id), duration: estimateSpeechSeconds(text) } : null);
      lineGeoCache.set(o.x.id, geo);
      return {
        id: o.x.id, sh: o.x, no: o.no,
        text,
        who: String(o.x.lineWho || ''),
        speaker: speakerOf(o.x.lineWho, lib),
        time: lineTimeFor(geo),
        voiced: !!lineVoicedOf(o.x),
        empty: !text.trim(),
        mine: o.x === curSh,
      };
    });
  return rows.filter(r => r.mine).concat(rows.filter(r => !r.mine));
}
/* 说话人选项只有一份：这一档里两段可编辑的台词清单共用同一份 datalist。 */
function lineWhoDatalistHTML() {
  return '<datalist id="lineWhoList">' + ((window.Chars && Chars.Lib && Chars.Lib.list()) || [])
    .map(x => String((x && x.name) || '').trim()).filter((v, i, a) => v && a.indexOf(v) === i)
    .map(n => '<option value="' + esc(n) + '"></option>').join('') + '</datalist>';
}
/* 两段共用的行渲染：一行 = 一镜一句台词（说话人缩略图 / 名字 + 镜号 + 这一句在轨道上的时间读数）。 */
function lineRowsHTML(rows) {
  return rows.map(r => lineRowHTML(r, {
    esc: esc, icon: icon, mediaSrc: Api.mediaSrc,
    clickHint: '名字与台词直接改；点缩略图或标题切到这一镜，并把这一句填进「生成配音」',
  })).join('');
}
/* 只换一行的说话人头像：名字对上素材库就换成那一位，对不上画占位图。
   名字输入框本身就在用户手里，不重建、不回写 value（会打断输入法）。 */
function paintLineWho(row, x) {
  if (!row) return;
  const lib = (window.Chars && window.Chars.Lib && window.Chars.Lib.list()) || [];
  const sp = speakerOf(x.lineWho, lib);
  const tw = row.querySelector('.lr-thumb');
  if (tw) {
    tw.classList.toggle('ph', !sp.img);
    tw.title = sp.empty ? '未写说话人' : (sp.name + (sp.inLib ? '' : ' · 不在素材库'));
    tw.innerHTML = sp.img
      ? `<img src="${esc(Api.mediaSrc(sp.img))}" alt="" loading="lazy">`
      : `<span class="lr-ph">${icon('user', 14)}</span>`;
  }
  const inp = row.querySelector('.lr-name');
  if (inp) inp.title = '填素材库里同名的素材，音色会自动取过来' + (sp.empty ? '' : (sp.inLib ? '' : '（素材库里没有「' + sp.name + '」）'));
}
/* 只补一行右边那个时间：字数变了，估算时长要等下一次重画才按新字数重算，
   这里照着清单上次渲染时那份块窗口（`lineGeoCache`）就地换读数 —— 台词自己不动时间线。 */
function paintLineWhen(row, x) {
  const geo = row && lineGeoCache.get(x.id);
  if (!geo) return;
  const t = lineTimeFor(geo);
  const sp = row.querySelectorAll('.lr-when span');
  if (sp.length < 2) return;
  sp[1].textContent = t.whenText;
}
/* 台词就地编辑（这一档两段共用这一份 binder）。
   **不重画整栏**：重画会把正在敲的那一格换掉、光标跳走 —— 所以 `input` 只改数据 + 这一行的状态徽章
   与右边那个时间 + 两段表头读数，`change`（松手 / 失焦）才 `filmEdited()`：台词改了，
   （占位由 renderAll 现算），而字幕按台词派生、会烧进成片，所以这一改必须标脏成片并推进修订号。
   撤销快照在第一个字落下之前压（`beginEdit` 拍的是改**之前**那一份）。
   改台词一个字节都不动 `cfg(sh).prompt`：提示词改了台词不动，台词改了提示词也不动。 */
function bindLineEditors(root, curSh) {
  if (!root) return;
  /* 「生成语音」能不能点 / 说明句在打字时就要跟着走：只靠整栏重画的话，刚写完说话人它还是灰的。
     三句提示挂在按钮的 data-tip-* 上（渲染那一份），这里只挑一条，不另抄文案。 */
  const syncGenBtn = () => {
    const btn = root.querySelector('#lineGenVoice');
    if (!btn || !curSh) return;
    const hasLine = !!String(curSh.line || '').trim();
    const hasWho = !!String(curSh.lineWho || '').trim();
    btn.disabled = !(hasLine && hasWho);
    const tip = hasLine ? (hasWho ? btn.dataset.tipOk : btn.dataset.tipNoWho) : btn.dataset.tipNoLine;
    if (tip) btn.title = tip;
  };
  syncGenBtn();
  /* 一行两件控件（台词在 textarea 的 data-line-text，说话人在 input 的 data-line-who），
     认镜头靠的是行上的 data-lineid（film.js 的 lineRowHTML 写的那一枚）——
     只读一件的 dataset 会让另一件写不进数据。 */
  const of = el => {
    const row = el.closest('.line-row');
    const id = (row && row.dataset.lineid) || el.dataset.lineText || el.dataset.lineWho || '';
    return allShots().find(s2 => s2.id === id);
  };
  root.querySelectorAll('[data-line-text]').forEach(ta => {
    const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(96, ta.scrollHeight) + 'px'; };
    grow();
    let armed = false;
    ta.oninput = () => {
      const x = of(ta);
      if (!x) return;
      if (!armed) { armed = true; beginEdit('改台词'); }
      x.line = ta.value;
      grow();
      const lrow = ta.closest('.line-row');
      if (lrow) {
        const em = lrow.querySelector('.lr-top em');
        if (em) {
          const empty = !String(x.line || '').trim();
          const voiced = !empty && !!lineVoicedOf(x);
          em.className = empty ? 'none' : (voiced ? 'done' : 'none');
          em.textContent = empty ? '未写' : (voiced ? '已生成' : '未生成');
        }
        paintLineWhen(lrow, x);
      }
      paintLineCnts(curSh);
      if (x === curSh) syncGenBtn();
      scheduleSave();
    };
    ta.onchange = () => { armed = false; if (of(ta)) filmEdited(); };
  });
  /* 说话人就地写：与台词同一份理由（重画整栏会把正在敲的那一格换掉），只写数据。
     名字对上素材库时这一行的缩略图跟着换成那一位（对不上画占位图，名字照留）。
     它是工程数据（下一次合成按它选嗓子），所以与台词一样在第一个字落下之前压一份撤销快照；
     它不改「要念的话」，所以不上成片账。 */
  root.querySelectorAll('[data-line-who]').forEach(inEl => {
    let armed = false;
    inEl.oninput = () => {
      const x = of(inEl);
      if (!x) return;
      if (!armed) { armed = true; beginEdit('改说话人'); }
      x.lineWho = inEl.value;
      paintLineWho(inEl.closest('.line-row'), x);
      if (x === curSh) syncGenBtn();
      scheduleSave();
    };
    inEl.onchange = () => { armed = false; };
  });
  /* 点缩略图 / 标题 = 切到那一镜并把这一句填进合成框（与点轨道上那句配音同一个出口，
     一个计费请求都不发：合成只在「合成并加到这一轨」那一下）。 */
  root.querySelectorAll('.line-row.edit').forEach(row => {
    const jump = e => {
      if (e.target.closest('textarea, input, button, a, .lr-ta')) return;
      const x = allShots().find(s2 => s2.id === row.dataset.lineid);
      if (x) openLineVoice(x);
    };
    const head = row.querySelector('.lr-top');
    const th = row.querySelector('.lr-thumb');
    if (head) head.onclick = jump;
    if (th) th.onclick = jump;
  });
}
/* 两段表头读数现算（不重画清单）：只数**有字**的行，配音判据仍只有 `lineVoicedOf` 一份。
   本镜那一句还没写时直说「还没写」：拿「0 句」读数去报一个写作入口，读起来像控件坏了。 */
function lineCntTexts(sh) {
  const rows = allShots().filter(x => String((x && x.line) || '').trim());
  const mine = String((sh && sh.line) || '').trim();
  return {
    mine: mine ? mine.length + ' 字 · ' + (lineVoicedOf(sh) ? '已生成' : '未生成') : '还没写',
    all: rows.length + ' 句 · 未生成 ' + rows.filter(x => !lineVoicedOf(x)).length,
  };
}
function paintLineCnts(sh) {
  const t = lineCntTexts(sh);
  const a = $('lineCntMine'); if (a) a.textContent = t.mine;
  const b = $('lineCntAll'); if (b) b.textContent = t.all;
}

function renderEditor() {
  const col = $('edCol');
  mention.hide();                                 // 这一块要整片重画，@ 浮层先收掉（它挂在 body 上，不跟着换）
  mention.hidePeek();                             // 悬停小卡同理
  const sh = curShot();
  if (!sh) {
    /* 空项目（还没有任何镜头）时这一栏整个是空的：拆分镜恰恰常从这里发起。
       过程面板与审阅是同一张居中弹窗（apply 域自己管，不在这一栏里），这一笔照旧喊一声。 */
    Wb.viewport.keep(col, () => { col.innerHTML = ''; renderSplitPanel(); });
    return;                                         // 没有镜头先退出，别去解析模型
  }
  const takeLocked = editorLockedOf(sh);
  /* 接续镜头先确保型号能收首帧：能力槽位、素材判据与报价都读 `resolvedModel`，
     晚一步换型号就会画出「没有首帧槽、按钮却要带首帧」的一屏。
     ⚠ 已生成的候选跳过：那次提交用过什么型号就是什么，能力后来变了也不许回头改它。 */
  if (!takeLocked) {
    const modelBefore = cfg(sh).model;
    ensureChainModel(sh, cfg(sh));
    /* 与下面的参数回写同一把尺子：原来没存过型号 = 程序第一次挑一个能收首帧的填上，静默落盘；
       原来是用户选的那一型号被换掉 = 真的动了他的数据，进撤销栈、推进修订号，标签写明为什么换。
       以前两种都走无标签的普通 scheduleSave：接续镜一打开就先欠一枚「编辑」，Ctrl+Z 退回去
       只是把型号变回从来没选过。 */
    if (modelBefore !== cfg(sh).model) {
      if (modelBefore === undefined || modelBefore === null || modelBefore === '') scheduleSaveQuiet();
      else scheduleSave('接续型号按能力收正');
    }
  }
  const idx = allShots().indexOf(sh) + 1;
  const chainOn = cfg(sh).linkPrev === 'tail';
  const chainSlot = chainOn && !cfg(sh).firstFrame;
  const hasPrevShot = allShots().indexOf(sh) > 0;
  const ic = shotInputCaps(sh);                      // 该模型支持的输入（决定素材/参考入口显不显示）
  const mats = mentionedMats(sh, ic, chainPendingOf(sh));   // 「提到素材」那排芯片（按真实发送顺序编号）
  const vp = videoPlanOf(sh);
  const vk = vp.kinds;
  /* 只回写**这一家声明了**的那些档（没声明时 value 是空串，写回去等于把用户存的值抹掉）。
     duration 写成数字：`cfg(sh).dur` 进提交体、进关键帧秒点、进时间线，字符串会到处要比数。
     「存的值不在声明里、被 plan 的回落收正」与「这一档从来没存过值」是两件事，分开结算：
     · 收正（原来有值）——真的动了用户存过的数据：照旧落盘、进撤销栈、推进修订号，并报清收正了什么；
     · 补齐（原来是空）——程序第一次把型号声明的默认填进来，用户一个字节都没改过：
       静默落盘（scheduleSaveQuiet），不占撤销步数、不推进助手的修订号。
       以前它走普通 scheduleSave：打开一页谁都没碰，撤销栈里就多了一枚「编辑」，
       Ctrl+Z 退回去只是把字段变回空白，助手的 CAS 也凭空看见一次「工程又改过」。 */
  const drift = [];
  const fill = [];
  const empty = v => v === undefined || v === null || v === '';
  /* 参数回写落在**这一条候选的配置**上（`cfg(sh)`）；条数是镜头级的设置，仍写镜头本身。 */
  const ccPut = cfg(sh);
  const put = (holder, key, next, name, asNumber) => {
    if (!holder) return;
    const cur = holder[key];
    if (cur === (asNumber ? Number(next) : next)) return;
    (empty(cur) ? fill : drift).push(name + ' ' + (cur === undefined ? '（没存过）' : cur) + ' → ' + next);
    holder[key] = asNumber ? Number(next) : next;
  };
  /* 已生成的候选不跟着今天的型号声明「收正」：渲染只读，不动那次提交留下的任何取值。 */
  if (!takeLocked) {
    if (vk.tier.list.length) put(ccPut, 'tier', vk.tier.value, '档位');
    if (vk.resolution.list.length) put(ccPut, 'res', vk.resolution.value, '分辨率');
    if (vk.aspect_ratio.list.length) put(ccPut, 'ar', vk.aspect_ratio.value, '画幅');
    /* size 是「宽x高」那一族平台用的画幅写法（SiliconFlow 的 image_size / OpenAI 兼容的 size），
       与 ar（比例）是两种字段 —— 声明了才回写、才发，没声明的这一档一个字都不带。 */
    if (vk.size.list.length) put(ccPut, 'size', vk.size.value, '尺寸');
    if (vk.duration.list.length) put(ccPut, 'dur', vk.duration.value, '时长', true);
    put(sh, 'draw', vk.count.list.length ? vk.count.value : 1, '条数', true);
    if (drift.length) {
      scheduleSave('参数按型号声明收正');
      setStatus('「' + (sh.name || '这一镜') + '」的部分参数不在当前型号的声明里，已收正：' + drift.join('；') + '（可 Ctrl+Z 退回）');
    } else if (fill.length) scheduleSaveQuiet();
  }
  /* 剪辑模式打开时右栏整片换成「声音栏」（用户点名的形状：像工作台那样合成一句配音，
     加的是剪辑那一轨）。镜头编辑器不画：两套控件同屏只会互相抢同一颗按钮。
     放在**参数回写之后**：那一串回写读的是中栏参数条的活控件，跳过它会让「改时长」在剪辑模式下静默失效。 */
  if (midEditTrimOf()) { renderVoiceCol(col, sh); return; }
  const hasDur = vk.duration.list.length > 0;
  const durMin = vk.duration.min, durMax = vk.duration.max;
  /* 能不能生成：提示词够长 + 有支持这些素材的模型 + 素材没有同时用互斥的两组 + 没有当前模型不支持的素材。
     以前只看提示词长度，非法状态也能点，点了才在后台报错。 */
  const blockWhy = shotBlockReason(sh, ic);
  const canGen = !blockWhy;
  // 素材互斥（模型声明驱动）：被挡住的槽位不能再加；两组都放了就是非法状态，生成前必须清一组
  const cNote = conflictNote(ic);
  const bFirst = ic.first && ic.blockedRoles.has('first_frame');
  const bLast = ic.last && ic.blockedRoles.has('last_frame');
  const bRef = ic.ref && ic.blockedRoles.has('reference_image');
  const bRefVideo = ic.refVideo && ic.blockedRoles.has('reference_video');
  const bRefAudio = ic.refAudio && ic.blockedRoles.has('reference_audio');
  /* 「按描述生成画面」那一档的高参：选项与上限现读**图片模型**的声明（不是这一镜视频模型的）。
     放在模板外面算，是因为摘要那一行与下面的说明句要用同一份数（抄两遍就会各说各的）。 */
  const kp = kfImgParams(sh);
  const kfRefN = (cfg(sh).refImages || []).filter(Boolean).length;
  const kfRefCap = kfRefMax(kp.model);
  const kfRefLine = kfRefCap
    ? (kfRefN
      ? '生成画面会带上这 ' + Math.min(kfRefN, kfRefCap) + ' 张参考图'
      + (kfRefN > kfRefCap ? ' · 一次最多收 ' + kfRefCap + ' 张，多出的 ' + (kfRefN - kfRefCap) + ' 张不带' : '')
      : '一次最多收 ' + kfRefCap + ' 张参考图（现在还没有）')
    : (kfRefN ? '这个生图型号没有「参考图」槽位 · 那 ' + kfRefN + ' 张参考图不会带上，画面只按文字生成'
      : '这个生图型号没有「参考图」槽位，画面只按文字生成');
  /* 「四档之外」那三排在这一路上到底画得出几颗（决定整块出不出现）：
     计数判据在公共层（AdvExtras.visibleCount：被形状藏掉的那一项不占数），页面不再自己数一遍。 */
  const kfExtras = kfExtrasVisible(sh);
  /* 「拆成几张 / 按什么维度拆」那一排：形状、话术与读法都在公共层 SplitPlan（与工作台图像栏
     「拆分片段生成」同一一份）。值与展开态都从引擎那一层现读再画回去 —— 这一栏每 3 秒整片重画，
     DOM 里存不住一次选择；`busy` 递进「开始规划」那颗按钮的画法，重画也认得出它在跑。 */
  const kfSplitHTML = kfSplitOpenOf()
    ? window.SplitPlan.html('dir', Object.assign(kfSplitSel(), { busy: kfRunOf() }))
    : '';
  /* 把 plan 算好的一档画进下拉：清单、当前值、显示名、这一档出不出现，全部读 AdvParams 那一份，
     这里只写导演台自己的 DOM（整块随编辑器重绘，与工作台「控件常驻 DOM」是两种画法、同一份数）。 */
  const advSel = (k, o) => (!k || !k.on) ? ''
    : `<div><label>${esc(k.label)}</label><select id="${esc(k.id)}">${AdvParams.optionsHTML(k, o)}</select></div>`;
  /* 素材磁贴的两件属性：能不能「点击添素材」（data-slot）与那句 title。
     `ok=false` 而手上**有**素材 = 这一档不收这一类（选了「视频换人」而这一镜留着首帧图那种）：
     格子照样画出来（`.stray` 那圈警示色），只是不给添素材的入口 ——
     藏掉它等于黄条指着一条看不见、也删不掉的素材，唯一的出路变成重开工作区。 */
  const strayNote = zh => zh + '：当前这一档不收这一类素材，点 × 删掉，或换回收它的档';
  const slotAttrs = (key, ok, blocked, stray, zh) =>
    (ok ? ` data-slot="${key}"` : '')
    + (stray ? ` title="${esc(strayNote(zh))}"` : blocked ? ' title="与已选素材互斥，不能同时使用"' : '');
  /* 这一栏是整片重画的：里面 .ed-body 是一只滚动容器，重画会把它连同位置一起换掉
     （以前靠外壳那份全局猴补兜着，现已撤掉）→ 走公共件 Wb.viewport.keep，按锚点还视口。 */
  const edHtml = `
    <div class="ed-head"><b>编辑这一镜</b><span class="no">第 ${idx} 镜</span></div>
    <div class="ed-body">
      <div class="ed-label"><span>提示词</span><span><button class="at-btn" id="atBtn" type="button" data-at-btn title="也可以直接在框里打 @">@ 素材</button><span class="cnt" id="pCnt">${promptTextOf(sh).trim().length} 字</span>${promptLimitNote(sh)}<button type="button" class="ghost mini" id="pClear">清空</button></span></div>
      <div class="ta-wrap">
        <!-- 镜像层：textarea 没法给某几个字上色，所以在它下面铺一层同字号同内边距的副本，
             只给 @片段 画底（文字本身透明，看得见的还是 textarea 里那行字 ——
             中文输入法正在拼的那几个字照旧看得见）。见 web/ui/asset-mention.js。 -->
        <div class="ta-back" id="edPromptBack" aria-hidden="true"></div>
        <textarea id="edPrompt" placeholder="描述这一镜的画面、镜头运动、氛围…">${esc(promptTextOf(sh))}</textarea>
      </div>
      ${/* 「提到素材」：这一镜真实会发出去的每一张图 / 一段视频 / 一段音频各一枚芯片，
           编号与提交前的 refTokenize、真正发出去的 content[] 同一份。
           点一下写进提示词；鼠标移上去弹预览（素材名 + 官方编号）。⚠ 这段注释在模板串里，一个反引号都不能有。 */
        mats.length ? `
        <div class="ed-label" style="margin-top: var(--sp-8)"><span>提到素材</span><span class="cnt">点一下写进提示词</span></div>
        <div class="mchips">${mats.map(m => {
          /* 有来源标签的写 `@小雅`（提交前会换成 @参考图N）；没有标签的写规范编号。
             首帧 / 尾帧 / 视频 / 音频各有自己的写法，点一下插入的就是芯片上这同一个 token。 */
          const tok = m.display || m.token;
          const full = '@' + m.token + (m.display && m.display !== m.token ? '（' + m.display + '）' : '') + ' · ' + m.note;
          const thumb = m.src
            ? `<img src="${esc(Api.mediaSrc(m.src))}" alt="" loading="lazy">`
            : `<span class="ic">${icon(m.media === 'video' ? 'film' : m.media === 'audio' ? 'mic' : m.pending ? 'link' : 'image', 14)}</span>`;
          const peek = m.src
            ? `<span class="peek"><img src="${esc(Api.mediaSrc(m.src))}" alt=""><b>${esc(m.display || m.label || tok)}</b><i>@${esc(m.token)} · ${esc(m.note)}</i></span>`
            : `<span class="peek"><b>${esc(m.display || m.label || tok)}</b><i>@${esc(m.token)} · ${esc(m.note)}</i></span>`;
          return `<button class="mchip" type="button" data-mat="${esc(tok)}" title="${esc(full)}">${thumb}<span class="mn">@${esc(tok)}</span>${peek}</button>`;
        }).join('')}</div>` : ''}
      <!-- 用法提示已经并进「@ 素材」那颗按钮的 title 与输入框 placeholder，这里不再重复一句 -->
      <!-- 润色按钮固定在提示词输入框左下方；结果就地展开在这行下面（不弹窗） -->
      <div class="btn-row">
        <!-- 与三个工作台同一颗按钮：名字、外观与忙时那一句话都取自公共层 InlinePolish.btnHTML，
             这里只说清「改的是这一镜的提示词」。 -->
        ${InlinePolish.btnHTML({ id: 'polishBtn', scope: '这一镜的提示词' })}
      </div>
      <div id="polishInline" hidden></div>
      ${/* 「输入模式」：平台把「一次请求能同时用哪些素材」写在能力声明里（Capabilities.combos），
           这一排就按那份声明出现或消失。只有把素材分成互斥几档的平台才画它；没有这种声明的家
           整块不出现，槽位沿用原来的互斥置灰（与工作台同一套判据、同一份画法）。
           排在「画面素材」那一格标签**之前**：它管的是下面这些槽位一次收哪几类，
           放在标签后面就读成了「画面素材的一种设置」（工作台也是这个顺序）。 */
        modeChipsHTML(sh)}
      <div class="ed-label" style="margin-top: var(--sp-16)"><span>画面素材</span><span class="cnt">顺序即参考顺序</span></div>
      ${(cfg(sh).keyframes || []).some(k => k.status === 'failed') ? `<button type="button" class="ghost mini" id="kfClearFailed" style="margin: 0 0 var(--sp-8)">清除失败的画面（${cfg(sh).keyframes.filter(k => k.status === 'failed').length}）</button>` : ''}
      <div class="btn-row">
        ${window.aiBtnHTML({ id: 'kfGenBtn', label: '按描述生成这一镜的画面', busy: '生成中…', busyOn: kfRunOf() })}
      </div>
      ${/* 点上面那颗先摊开这一排（张数 / 拆分维度 / 自定义），「开始规划」才真的问文字 AI。
             工作台图像栏的「拆分片段生成」是同一副形状。 */ kfSplitHTML}
      <!-- 规划那一轮的流式面板（公共 InlinePolish.live）。它必须留在 DOM 里：
           整列每 3 秒重画一次，面板会被重新拼出来的这一块带走 —— AiStream 每次 push 前
           会确认面板还在宿主里、不在就重画一块并补回已收到的字（见那一块说明）。
           注意：这一段在模板串里，注释里不许出现星号或反引号。 -->
      <div id="kfPlanInline" hidden></div>
      <div style="display:flex;align-items:center;gap: var(--sp-8);margin: calc(-1 * var(--sp-4)) 0 var(--sp-4)">
        <select id="kfModel" style="flex:1;min-width:120px;padding: var(--sp-4) var(--sp-8);background:var(--input);border: var(--hair) solid var(--line);border-radius: var(--radius-4);color:var(--txt);font-size: var(--fs-12)">${kfModelOptions()}</select>
        <span class="hint" id="kfEst" style="margin-top:0"></span>
      </div>
      ${/* 画面生成的高级设置：与图片工作台同一套形状（折叠 + 摘要 + 按声明显隐的档位）。
           四档一个都没声明、这个型号压根不收参考图、而且「四档之外」那三排也画不出任何一项时，
           整块不出现 —— 摆一个空盒子写着「高级设置」比没有更让人以为有东西可调。
           反过来只声明了顶层开关（如 VGENV 的「平台提示词优化」）的四档全空型号，这块**必须**出现，
           否则同一个平台在视频那一面能勾、在画面生成里连入口都没有。 */
        (['quality', 'aspect_ratio', 'size', 'output_format'].some(x => kp.kinds[x].on) || kfRefCap || kfExtras)
          ? `<div class="adv${AdvParams.closed('sk_kf_adv_closed') ? ' closed' : ''}" id="kfAdvBox" style="margin: 0 0 var(--sp-8)">
        <div class="adv-head" id="kfAdvHead">
          <h2>${icon('gear', 14)} 画面高级设置</h2>
          <span class="sum"><span id="kfAdvSum">${esc(kp.summary)}</span><span class="chev">▼</span></span>
        </div>
        <div class="adv-body" id="kfAdvBody">
          <div class="adv-grid">
            ${advSel(kp.kinds.quality)}
            ${advSel(kp.kinds.aspect_ratio, { first: cfg(sh).ar ? '跟随这一镜（' + cfg(sh).ar + '）' : '' })}
            ${advSel(kp.kinds.size)}
            ${advSel(kp.kinds.output_format)}
          </div>
          ${/* 三排「AdvParams 四档之外」的声明驱动控件：画法与判据都在 gen-forms.js 的 AdvExtras，
               与上面视频那一面、与工作台图像栏都是同一一份。容器常驻，内容由 paintKfAdv 现画。 */ ''}
          <div class="adv-grid" id="kfBoolRows" style="margin-top: var(--sp-8)" hidden></div>
          <div class="adv-grid" id="kfTopBools" style="margin-top: var(--sp-8)" hidden></div>
          <div class="adv-grid" id="kfShapeFields" style="margin-top: var(--sp-8)" hidden></div>
          <div class="hint" style="margin-top: var(--sp-8)">${esc(kfRefLine)}</div>
        </div>
      </div>` : ''}
      ${/* 接上一镜：开着且没有显式首帧时，提交那一刻自动取上一镜的结尾当首帧。
           这颗勾不但是入口，也是「为什么这一镜在等上一镜」的唯一解释。 */ ''}
      <label class="chain-row${chainOn ? ' on' : ''}"${hasPrevShot ? '' : ' title="这是第一个镜头，没有上一镜可接"'}>
        <input type="checkbox" id="chainPrev" ${chainOn ? 'checked' : ''} ${hasPrevShot ? '' : 'disabled'}>
        <span>接上一镜尾帧当首帧</span>
        <em>${chainOn ? (cfg(sh).firstFrame ? '已手动放了首帧，显式首帧优先' : (hasPrevShot ? '生成时自动截取上一镜结尾' : '没有上一镜可接')) : '让相邻两镜的画面连起来'}</em>
      </label>
      <div class="assets-grid">
        ${(ic.first || cfg(sh).firstFrame || chainSlot) ? `<div class="asset-slot${ic.first ? '' : ' stray'}${chainSlot ? ' chain' : ''}${bFirst ? (cfg(sh).firstFrame ? ' conflict' : ' blocked') : ''}"${chainSlot ? '' : slotAttrs('first', ic.first, bFirst, !ic.first && !!cfg(sh).firstFrame, ROLE_ZH.first_frame)}${cfg(sh).firstFrame && !chainSlot ? ' data-view="first"' : ''}>${cfg(sh).firstFrame ? `${Wb.thumbs.mediaHTML(Api.mediaSrc(cfg(sh).firstFrame), { type: 'image' })}<button type="button" class="x iconbtn on-dark" data-k="firstFrame">${icon('close', 11)}</button>` : chainSlot ? `<span class="ic">${icon('link', 16)}</span>接上一镜尾帧<span class="sub">生成时自动截取上一镜结尾</span><span class="chain-ops"><button class="ghost mini" type="button" data-chain="now">现在取帧</button><button class="ghost mini" type="button" data-chain="off">取消接续</button></span>` : `<span class="ic">${icon('image', 16)}</span>开头画面<span class="sub">已有 0 / ${ic.roleMax('first_frame')} 张${ic.slotNote('first_frame') ? ' · ' + esc(ic.slotNote('first_frame')) : ''}</span>`}</div>` : ''}
        ${(ic.last || cfg(sh).lastFrame) ? `<div class="asset-slot${ic.last ? '' : ' stray'}${bLast ? (cfg(sh).lastFrame ? ' conflict' : ' blocked') : ''}"${slotAttrs('last', ic.last, bLast, !ic.last && !!cfg(sh).lastFrame, ROLE_ZH.last_frame)}${cfg(sh).lastFrame ? ' data-view="last"' : ''}>${cfg(sh).lastFrame ? `${Wb.thumbs.mediaHTML(Api.mediaSrc(cfg(sh).lastFrame), { type: 'image' })}<button type="button" class="x iconbtn on-dark" data-k="lastFrame">${icon('close', 11)}</button>` : `<span class="ic">${icon('image', 16)}</span>结尾画面<span class="sub">已有 0 / ${ic.roleMax('last_frame')} 张${ic.slotNote('last_frame') ? ' · ' + esc(ic.slotNote('last_frame')) : ''}</span>`}</div>` : ''}
        ${(cfg(sh).keyframes || []).map((kf, i) => `
          <div class="asset-slot kf"${kf.status === 'done' && kf.assetId ? ` data-view="kf:${i}"` : ''}>
            ${kf.status === 'done' ? `${Wb.thumbs.mediaHTML(Api.assetSrc(kf.assetId), { type: 'image' })}<button type="button" class="x iconbtn on-dark" data-k="keyframes" data-i="${i}">${icon('close', 11)}</button>`
              : kf.status === 'generating' ? `<span class="spin-dot"></span><span class="sub">生成中</span><button type="button" class="x iconbtn on-dark" data-k="keyframes" data-i="${i}" title="停止并删掉这一张">${icon('close', 11)}</button>`
              : kf.status === 'polishing' ? `<span class="spin-dot"></span><span class="sub">润色中</span><button type="button" class="x iconbtn on-dark" data-k="keyframes" data-i="${i}" title="删掉这一张">${icon('close', 11)}</button>`
              : kf.status === 'queued' ? `<span class="spin-dot" style="opacity:.45"></span><span class="sub">排队中</span><button type="button" class="x iconbtn on-dark" data-k="keyframes" data-i="${i}" title="删掉这一张">${icon('close', 11)}</button>`
              : kf.status === 'failed' ? `<span class="sub err" title="${esc(kf.err || '')}">失败</span>`
                + `<button type="button" class="x iconbtn on-dark" data-retry="${i}" title="重试这一张" style="right: var(--sp-24)">${icon('refresh', 12)}</button>`
                + `<button type="button" class="x iconbtn on-dark" data-k="keyframes" data-i="${i}" title="删掉这一张">${icon('close', 11)}</button>`
              : `<span class="ic">${icon('image', 16)}</span><button type="button" class="x iconbtn on-dark" data-k="keyframes" data-i="${i}" title="删掉这一张">${icon('close', 11)}</button>`}
            <span class="cap">画面 ${i + 1} · 第 ${kf.t} 秒</span>
          </div>`).join('')}
        ${(ic.ref || cfg(sh).refImages.length) ? cfg(sh).refImages.map((d2, i) => {
          /* 标签带上「这条参考图是哪来的」：用 @ 从素材库引来的会写 token（refMeta.label，
             挑角色资产时是 `小雅·三视图`），与提示词里那串一一对上；没有来源的（自己传的、
             切片生成的）只写序号。 */
          const lb = (Array.isArray(cfg(sh).refMeta) && cfg(sh).refMeta[i] && cfg(sh).refMeta[i].label) || '';
          const cap = '参考图 ' + (i + 1) + (lb ? ' · ' + lb : '');
          return `<div class="asset-slot" data-view="ref:${i}" title="${esc(cap)}（点开查看）">${Wb.thumbs.mediaHTML(Api.mediaSrc(d2), { type: 'image' })}<button type="button" class="x iconbtn on-dark" data-k="refImages" data-i="${i}">${icon('close', 11)}</button><span class="cap">${esc(cap)}</span></div>`;
        }).join('') : ''}
        ${ic.ref && cfg(sh).refImages.length < ic.maxRef ? `<div class="asset-slot${bRef ? (cfg(sh).refImages.length ? ' conflict' : ' blocked') : ''}" data-slot="ref"${bRef ? ' title="与已选素材互斥，不能同时使用"' : ''}><span class="ic">${icon('image', 16)}</span>参考图<span class="sub">已有 ${cfg(sh).refImages.length} / ${ic.maxRef} 张${(cfg(sh).refParked || []).length ? ' · 暂存 ' + cfg(sh).refParked.length + ' 张（换回收得多的型号会放回）' : ''}${ic.slotNote('reference_image') ? ' · ' + esc(ic.slotNote('reference_image')) : ''}</span></div>` : ''}
      </div>
      ${/* 「没有素材槽」有两种原因，得说清是哪一个：这个型号压根不收参考素材，
           还是这一镜选的这一档本来就不用素材（选了「视频换人」以外不带素材的那一档）。
           把后者说成「模型不支持」是替型号编了一句它没说过的话。 */
        ic.none ? (shotCombo(sh)
          ? `<div class="hint">输入模式「${esc(comboLabel(shotCombo(sh)))}」不用参考素材</div>`
          : '<div class="hint">当前型号不支持参考素材</div>') : ''}
      ${(ic.refVideo || cfg(sh).refVideo) ? `<div class="slot-wide asset-slot${cfg(sh).refVideo ? ' has-media' : ''}${ic.refVideo ? '' : ' stray'}${bRefVideo ? (cfg(sh).refVideo ? ' conflict' : ' blocked') : ''}"${slotAttrs('refvideo', ic.refVideo, bRefVideo, !ic.refVideo && !!cfg(sh).refVideo, ROLE_ZH.reference_video)}${cfg(sh).refVideo ? ` data-view="refvideo" title="${esc(cfg(sh).refVideo.name || '参考视频')}（点开查看 · × 移除；更换先 × 再选）"` : ''}>
        ${cfg(sh).refVideo ? `${refVideoThumbSrc(cfg(sh).refVideo) ? `<span class="rvthumb">${Wb.thumbs.mediaHTML(refVideoThumbSrc(cfg(sh).refVideo))}</span>` : `<span class="ic">${icon('film', 16)}</span>`}<span class="rvmeta"><b>${esc(cfg(sh).refVideo.name || '参考视频')}</b><span>参考视频 · 已上传${cfg(sh).refVideo.duration ? ' · ' + cfg(sh).refVideo.duration + 's' : ''}</span></span><button type="button" class="x iconbtn on-dark" data-k="refVideo">${icon('close', 11)}</button>` : `<span class="ic">${icon('film', 16)}</span>参考视频<span class="sub">已有 0 / ${ic.roleMax('reference_video')} 段${ic.slotNote('reference_video') ? ' · ' + esc(ic.slotNote('reference_video')) : ''}</span>`}
      </div>` : ''}
      ${(ic.refAudio || cfg(sh).refAudio) ? `<div class="slot-wide asset-slot${ic.refAudio ? '' : ' stray'}${bRefAudio ? (cfg(sh).refAudio ? ' conflict' : ' blocked') : ''}"${slotAttrs('refaudio', ic.refAudio, bRefAudio, !ic.refAudio && !!cfg(sh).refAudio, ROLE_ZH.reference_audio)}${cfg(sh).refAudio ? ` data-view="refaudio" title="${esc(cfg(sh).refAudio.name || '参考音频')}（点开查看 · × 移除；更换先 × 再选）"` : ''}>
        ${cfg(sh).refAudio ? `<span>${esc(cfg(sh).refAudio.name)}（已上传）</span><button type="button" class="x iconbtn on-dark" data-k="refAudio">${icon('close', 11)}</button>` : `<span class="ic">${icon('mic', 16)}</span>参考音频<span class="sub">已有 0 / ${ic.roleMax('reference_audio')} 段${ic.slotNote('reference_audio') ? ' · ' + esc(ic.slotNote('reference_audio')) : ''}</span>`}
      </div>` : ''}
      <div class="adv${AdvParams.closed('sk_dir_adv_closed') ? ' closed' : ''}" id="advBox" style="margin-top: var(--sp-16)">
        <div class="adv-head" id="advHead">
          <h2>${icon('gear', 14)} 高级设置</h2>
          <span class="sum"><span id="advSum">${esc(vp.summary)}</span><span class="chev">▼</span></span>
        </div>
        <div class="adv-body" id="edAdvBody">
          <div class="adv-grid">
            <div><label>型号</label><select id="edModel">${modelOptionsFor(sh)}</select></div>
            ${advSel(vk.tier)}
            ${advSel(vk.aspect_ratio)}
            ${advSel(vk.resolution)}
            ${advSel(vk.size)}
            ${advSel(vk.count)}
          </div>
          ${/* 程序为接续换的那一型要写明「不是用户挑的」：不写的话，换镜头回来看到型号变了会以为是页面乱跳。 */ ''}
          ${cfg(sh).modelAuto === 'chain' && !chainModelWhy(sh) ? `<div class="hint">已自动切到 ${esc((resolvedModel(sh) || {}).name || cfg(sh).model)}（${cfg(sh).linkPrev === 'tail' ? '接上一镜尾帧' : '按接续型号拆分长镜头'}）</div>` : ''}
          ${hasDur ? `<label>${esc(vk.duration.label)}（${durMin}–${durMax} 秒，按型号支持范围限制）</label>
          <div class="row">
            <input type="range" class="dur-range" id="durRange" min="${durMin}" max="${durMax}" step="1" value="${cfg(sh).dur}">
            <div class="dur-num">
              <input type="number" id="durNum" min="${durMin}" max="${durMax}" step="1" value="${cfg(sh).dur}">
              <span>秒</span>
            </div>
          </div>` : ''}
          ${/* 三排「AdvParams 那几档之外」的声明驱动控件（型号布尔参数 / 提交体顶层开关 / 提交体顶层非布尔字段）。
               画法与判据都在 gen-forms.js 的 AdvExtras，与工作台是同一一份 ——
               导演台以前整块没有它们，于是同一个平台在工作台能勾「Turbo 加速档」「平台自动润色」，
               在这一镜上连控件都不画、提交体里一个字都不发。容器常驻，内容由 paintShotAdv 现画。 */ ''}
          <div class="adv-grid" id="edBoolRows" style="margin-top: var(--sp-8)" hidden></div>
          <div class="adv-grid" id="edTopBools" style="margin-top: var(--sp-8)" hidden></div>
          <div class="adv-grid" id="edShapeFields" style="margin-top: var(--sp-8)" hidden></div>
        </div>
      </div>
      ${window.RawRequest ? RawRequest.liveHTML('dir:shot:' + sh.id) : ''}
    </div>
    <!-- 动作行在 .ed-body 之外（#edCol 钉底的那一块）：表单再长，「生成这一镜」也悬在右栏底部 -->
    <div class="ed-footer">
      <span class="can ${canGen ? '' : 'no'}" id="edFooterCan"${blockWhy ? ` title="${esc(blockWhy)}"` : ''}>${footerCanText(canGen, blockWhy)}</span>
      <span class="est" id="estTxt">估价中…</span>
      <button type="button" class="pri" id="genOne" ${canGen && !genOneBusy ? '' : 'disabled'}${blockWhy ? ` title="${esc(blockWhy)}"` : ''}>${genOneBusy ? '创建中…' : GenOf().genBtnLabel(sh)}</button>
    </div>`;
  /* keep 要罩住**所有改这一块高度的画法**，不只是 innerHTML：模板里那三排声明驱动的容器
     与关键帧高级设置那一块都是空壳（hidden），拼串时还没有内容；公共件还完视口之后才补画的话，
     补画之前内容比进来时矮一截，靠底部的那一档读数被浏览器夹到新上限 —— 夹掉的那一截
     事后补不回来（scrollTop 已经不在那儿了），用户看见「点一下高级设置里的开关，视角跳到顶上」。 */
  Wb.viewport.keep(col, () => {
    col.innerHTML = edHtml;
    /* 三排声明驱动的额外参数（型号布尔 / 顶层开关 / 顶层非布尔字段）：整块编辑器每次重绘都重建 DOM，
       所以不需要工作台那套指纹守卫，但**画法与判据与工作台是同一份**（AdvExtras）。 */
    paintShotAdv(sh, edModelChanged);
    edModelChanged = false;
    /* 摘要里那句「顶层参数」必须在三排**画完之后**再读：模板串拼的时候 #edAdvBody 还是上一镜的那一份，
       在拼串时读 DOM 等于把 A 镜的开关状态写成 B 镜的摘要。 */
    const advSumEl = $('advSum');
    if (advSumEl) advSumEl.textContent = advSumText(sh);
    paintKfAdv(sh, kfModelChanged);
    kfModelChanged = false;
    const kfSumEl = $('kfAdvSum');
    if (kfSumEl) kfSumEl.textContent = kfAdvSumText(sh);
    /* 润色面板与拆分镜问答面板也在这一次重画里拼回来（两边都没在跑时它们把宿主清空）：
       宿主是 `.ed-body` 的直接子块，留着公共件还完视口之后再画，就等于还位时内容比还完之后矮一整个面板。
       先后次序照旧：润色面板先画（它一看自己没有状态就 clear 宿主），拆分镜面板再按 splitUI 抢回宿主。 */
    renderPolishPanel(sh);
    renderSplitPanel();
    /* 高参那一排下拉交给公共件包装（与图片工作台同一套外观）。包装本身把 28px 的原生 select
       换成 32px 的 `.dd-btn`，是**改高度**的画法，所以必须一起圈在 keep 里：
       放在重画之后，公共件还视口时内容比还完之后的矮一截，靠底部的读数照样被夹掉。 */
    if (window.Dropdowns) { Dropdowns.build(col); Dropdowns.sync(col); }
    /* 放在所有子面板、下拉包装画完之后：晚画出来的控件也必须一起置灰。 */
    applyEditorLock(col, takeLocked);
  });
  /* 面板里的素材缩略图（首帧 / 尾帧 / 关键帧 / 参考图）也接公共缓存：图片按原图渐进显示，
     加载完顺手缩一份进缓存，之后任何页面渲染同一份素材都直接命中（见 workbench.js 的 Wb.thumbs） */
  Wb.thumbs.bindAll(col);
  if (window.RawRequest) RawRequest.bind(col);
  /* 右栏画完立刻算一次「将要发出的请求体」：用户还没点生成就能看到实际会发什么。
     算不出来时 RawRequest 那边保持上一份（不显示空 JSON）。 */
  refreshShotPreview(sh);
  /* 「输入模式」那一排芯片接线（整块编辑器每次重绘都重建这一段，所以每次绑一次，不会越攒越多）。 */
  bindModeChips(sh);
  /* 右栏原来这里有一个「从资产库导入」按钮（把素材一次性塞进参考图 / 参考视频），已按要求去掉：
     素材入口在上面的参考图 / 首帧 / 尾帧 / 参考视频 / 参考音频各槽位上（点开就是同一个选择器），
     不再有一个「全塞进去」的第二入口。 */
  refreshEst();   // 每次重渲染刷新费用预估
  // 事件
  const edArEl = $('edAr'); if (edArEl) edArEl.onchange = e => { cfg(sh).ar = e.target.value; renderMid(); scheduleSave('改画幅'); refreshShotPreview(sh); };
  const edResEl = $('edRes'); if (edResEl) edResEl.onchange = e => { cfg(sh).res = e.target.value; scheduleSave('改分辨率'); refreshShotPreview(sh); };
  /* 尺寸档只有这一家声明了才画出来（advSel 判 `k.on`），所以这里同样是「有节点才接线」。 */
  const edSizeEl = $('edSize'); if (edSizeEl) edSizeEl.onchange = e => { cfg(sh).size = e.target.value; scheduleSave('改尺寸'); refreshShotPreview(sh); };
  /* 条数下拉在「这个型号一次只能出一条」时根本不画（与工作台同一判据，见 AdvParams.plan 的 many），
     所以这里不能像以前那样裸用 `$('edDraw').onchange` —— 那是 TypeError。 */
  const edDrawEl = $('edDraw'); if (edDrawEl) edDrawEl.onchange = e => {
    sh.draw = Math.max(1, parseInt(e.target.value, 10) || 1);
    scheduleSave('改条数');
    refreshShotPreview(sh);   // 「将要发出的请求」跟着条数走（面板的意义就是核对）
    renderEditor();      // 让右下角「生成这一镜（N 条）」按钮同步条数
    updateBanner();      // 横幅提示同步
  };
  const edTierEl = $('edTier'); if (edTierEl) edTierEl.onchange = e => { cfg(sh).tier = e.target.value; scheduleSave('改档位'); refreshShotPreview(sh); };
  /* 分辨率 / 比例 / 尺寸改动后要重算报价（edTier、edDraw 上面各自已有 onchange，这里只管这几个） */
  ['edRes', 'edAr', 'edSize'].forEach(id2 => {
    const el2 = col.querySelector('#' + id2);
    if (el2) el2.addEventListener('change', () => { refreshEst(); updateBanner(); });
  });
  // 生成参数卡片：折叠 / 展开 + 摘要跟随参数（外壳在公共层，摘要文本见上面的 advSumText —— 四档 + 三排同源）
  const updateAdvSum = () => {
    const sum = $('advSum');
    if (sum) sum.textContent = advSumText(sh);
  };
  const advHeadEl = $('advHead'), advBoxEl = $('advBox');
  if (advHeadEl && advBoxEl) {
    AdvParams.fold(advHeadEl, advBoxEl, 'sk_dir_adv_closed');
    ['edAr', 'edRes', 'edSize', 'edDraw', 'edTier', 'edModel'].forEach(id2 => {
      const el2 = $('' + id2);
      if (el2) el2.addEventListener('change', updateAdvSum);
    });
    const dr = $('durRange'), dn = $('durNum');
    if (dr) dr.addEventListener('change', updateAdvSum);
    if (dn) dn.addEventListener('change', updateAdvSum);
  }
  $('edModel').onchange = async e => {
    cfg(sh).model = e.target.value;
    /* 用户手选 = 这一型从今往后由用户负责：接续的自动切换不再覆盖它；
       它不支持首帧时由 `chainModelWhy` 明确拦住，不偷偷换回去。 */
    cfg(sh).modelAuto = '';
    edModelChanged = true;                // 换型号那一次，型号布尔那一排按**新声明**的默认值重画
    /* 每次换模型都回源一次能力接口，再按拿到的最新能力纠正参数 —— 上层把模型
       的分辨率 / 时长 / 张数改了、或加了新的输入槽位，界面跟着变，不用改代码。 */
    setStatus('正在读取型号能力…');
    const caps = await refreshCapsForModel((resolvedModel(sh) || {}).provider);
    if (caps) setStatus(caps.source === 'api' ? '✓ 已按上游接口更新型号能力' : '按平台声明展示型号能力');
    /* 参考图跟着新型号的上限走：多的暂存、少的放回（见 fitRefsToModel）。 */
    const fitNote = fitRefsNote(fitRefsToModel(sh));
    if (fitNote) Toast[/暂存/.test(fitNote) ? 'warn' : 'ok'](fitNote, 7000);
    /* 换模型后「这一档在新模型上不存在」的纠正不在这里做：renderEditor 里的 AdvParams.plan
       就是那份回落（这里以前自己写了一遍 resolutions/tiers/aspect_ratios/durations/max_outputs
       的逐项纠正，写法与下拉画出来那一份、发出去那一份是三套 —— 现在同一判据只走 plan 一次）。 */
    renderEditor(); renderMid(); scheduleSave('换型号'); refreshShotPreview(sh);
  };
  const ta = $('edPrompt');
  ta.oninput = () => {
    const d0 = curDraftCand();
    const hadText = !!promptTextOf(sh).trim();
    /* 只写**当前查看那条候选**的目标（takes.js 的 setTakePrompt）：
       每条候选只管自己那份描述（取消画面层之后没有「改基准」这一说）。
       以前这里把 ta.value 同时盖到好几条候选上 —— 改第二条候选的句子
       会连带改掉第一条与整镜基准。界面（字数 / 按钮 / 左栏卡片）见下面那几行。 */
    const c0 = (sh.candidates || [])[projOf().curCand];
    setTakePrompt(sh, c0, ta.value);
    $('pCnt').textContent = ta.value.trim().length + ' 字';
    edPromptTouched = true;                     // 用户开始动手，之后卡住的原因才实时显示在底部
    /* 按钮与底部那一行走公共判据（`syncGenGate` → `shotBlockReason`），不在这里只问「描述非空」：
       以前这里写成 `!!ta.value.trim()`，于是「视频换人」那一档只要敲完描述，
       「生成这一镜」就自己点亮、底部打勾，点下去才拿到平台那句 422。 */
    syncGenGate(sh);
    // 左栏卡片只在「有/无描述」翻转时才需要重画，不必每敲一个字重建整列
    if (!d0 && hadText !== !!ta.value.trim()) renderScenes();
    scheduleSave('改描述');
    mention.sync();                             // @ 引用素材库的候选浮层
    mention.syncBack();                         // @片段 的高亮镜像层
    /* 「将要发出的请求」跟着改：提示词是请求体里最重要的一项，
       用户改一个字就该看见要发出去的正文也变了（去抖在 RawRequest.schedule 里）。 */
    refreshShotPreview(sh);
  };
  /* @ 候选浮层：方向键 / 回车 / Esc、左右移动光标、悬停小卡与镜像层滚动都在公共件里。 */
  mention.bind(ta);
  $('pClear').onclick = () => {
    /* 只清当前查看那条候选的目标（与打字同一条写入口）：
       清的是当前这条候选自己的描述 —— 另一条不会跟着空掉。 */
    const c = (sh.candidates || [])[projOf().curCand];
    setTakePrompt(sh, c, '');
    setPolishUI(null);                                   // 清空提示词同时也收起润色面板
    renderEditor(); renderScenes(); scheduleSave();
  };
  /* 输入框右上角的 `@ 素材`：打开同一份候选浮层（不打字也能挑）；再点一次收起来 */
  const atBtn = $('atBtn');
  if (atBtn) atBtn.onclick = () => {
    if (mention.state && mention.state.anchor === atBtn) mention.hide();
    else mention.open(atBtn);
  };
  /* 「提到素材」那排芯片：点一下把 @名字 写进提示词（插在光标处），走与手打同一条 input 链 */
  col.querySelectorAll('[data-mat]').forEach(b => b.onclick = e => {
    e.preventDefault();
    const ta0 = $('edPrompt');
    if (!ta0) return;
    const caret = insertToken(ta0, '@' + b.dataset.mat, null);
    window.focusQuiet(ta0);
    try { ta0.setSelectionRange(caret, caret); } catch (e2) { /* 光标位置恢复不了（不是可选文本域）不影响这次输入 */ }
    ta0.dispatchEvent(new Event('input'));
  });
  const clampDur = v => Math.max(durMin, Math.min(durMax, Math.round(parseFloat(v) || durMin)));
  /* 拖时长滑块：每变一个档位就发一次报价请求（注册表里有 4 家声明 pricing.type==='quote'，
     请求超时 15 秒），而 `estimateCost` 的 quote 分支只用 QUOTE_INFLIGHT 做**并发**去重、
     finally 里就 delete —— **没有结果缓存**，同一个取值再拖回来照样重新发包。
     型号典型区间 4~12 秒 → 一次完整拖拽最多 9 个不同取值 = 最多 9 次报价。
     这里只把「报价 + 关键帧估价」加防抖；`scheduleSave()` 自己的 500ms 防抖**有语义**
     （撤销栈基线在里面比），绝不能一起防抖掉，所以它照旧逐档调用。 */
  const estSlide = debounce(() => { refreshEst(); refreshKfEst(); }, 200);
  const durRangeEl = $('durRange'), durNumEl = $('durNum');
  if (durRangeEl) durRangeEl.oninput = e => {
    cfg(sh).dur = clampDur(e.target.value);
    if (durNumEl) durNumEl.value = cfg(sh).dur;
    scheduleSave('改时长'); refreshShotPreview(sh); estSlide(); updateBanner();
  };
  if (durRangeEl) durRangeEl.onchange = () => { renderMid(); };   // 松手后同步时间线（重建播放器）
  /* 模型没声明时长范围（hasDur=false）时这两行控件根本不在 DOM 里：
     以前这里裸用 $('durNum').oninput，$('durNum') 是 null → TypeError →
     renderEditor() 从这里中断，后面的「生成这一镜」、素材槽位、润色按钮全都没绑定，右栏瘫痪。 */
  if (durNumEl) durNumEl.oninput = e => {
    cfg(sh).dur = clampDur(e.target.value);
    if (durRangeEl) durRangeEl.value = cfg(sh).dur;
    scheduleSave('改时长'); refreshShotPreview(sh); estSlide(); updateBanner();
  };
  if (durNumEl) durNumEl.onchange = () => { durNumEl.value = cfg(sh).dur; renderMid(); };
  $('polishBtn').onclick = polishPrompt;
  /* 那颗「按描述生成这一镜的画面」是开关：点开这一排选项，选完由「开始规划」发请求。
     跑着的时候它整颗是禁的（busyOn 画进 disabled），所以这里不必再判一次 kfRun。 */
  $('kfGenBtn').onclick = () => { setKfSplitOpen(!kfSplitOpenOf()); renderEditor(); };
  const ksId = window.SplitPlan.ids('dir');
  const ksGet = id => $(id);
  const ksSel = () => window.SplitPlan.read('dir', ksGet);
  const ksCount = $(ksId.count), ksDim = $(ksId.dim), ksCustom = $(ksId.custom), ksGo = $(ksId.go);
  /* 三个控件都不在 DOM 里时（面板收着）一颗都绑不上：以前这里直接 `$('…').onchange =`，
     面板一收就是 null 赋值抛错，renderEditor 从那一行中断、后面的接线全丢。 */
  if (ksCount) ksCount.onchange = () => { kfSplitSet(ksSel()); refreshKfEst(); };
  if (ksDim) ksDim.onchange = () => {
    window.SplitPlan.syncCustom('dir', ksGet, { focus: window.focusQuiet });
    kfSplitSet(ksSel()); refreshKfEst();
  };
  /* 「自定义…」那格打字只落状态、不刷估价：那一句改的是拆法，张数没动，报价还是同一个数。
     重画会把光标甩掉，所以这里连 renderEditor 都不走（面板不折叠、值就在 DOM 里）。 */
  if (ksCustom) ksCustom.oninput = () => { kfSplitSet(ksSel()); };
  if (ksGo) ksGo.onclick = () => generateKeyframes(sh);
  const clrFailed = $('kfClearFailed');
  if (clrFailed) clrFailed.onclick = () => {
    const keep = [];
    (cfg(sh).keyframes || []).forEach(kf => {
      if (kf.status !== 'failed') { keep.push(kf); return; }
      if (kf.assetId) {
        const src = Api.assetSrc(kf.assetId);
        const ri = (cfg(sh).refImages || []).indexOf(src);
        if (ri >= 0) removeRefImage(sh, ri);
      }
    });
    cfg(sh).keyframes = keep;
    renderEditor(); scheduleSave();
    setStatus('<span class="ok">✓ 已清除失败的画面</span>');
  };
  /* 画面高参的四档：控件按型号声明渲染，**可能整块不在 DOM 里**（这个型号什么都没声明）。
     以前这里裸用 `$('kfQuality').onchange` —— 与上面 durNum 踩过的那个坑同一个：
     控件不在就是 null，TypeError 让 renderEditor 从这一行中断，
     「生成这一镜」、素材槽位、润色按钮一个都绑不上。 */
  [['kfQuality', 'q'], ['kfArOf()', 'ar'], ['kfSizeOf()', 'size'], ['kfFormatOf()', 'fmt']].forEach(pair => {
    const el = $(pair[0]);
    if (!el) return;
    el.onchange = () => {
      if (pair[1] === 'q') setKfQ(el.value);
      else if (pair[1] === 'ar') setKfAr(el.value);
      else if (pair[1] === 'size') setKfSize(el.value);
      else setKfFormat(el.value);
      kfParamsSave();
      refreshKfEst();
      const sum = $('kfAdvSum'); if (sum) sum.textContent = kfAdvSumText(sh);
    };
  });
  /* 折叠状态记住（外壳与键的读写都在公共层，与图片台 `studio_adv_closed` 同一份实现）：
     右栏每次切镜头都重建这一块，不记住的话每次都得重新点开一遍才能看到摘要以外的那几档。 */
  const kfAdvHeadEl = $('kfAdvHead'), kfAdvBoxEl = $('kfAdvBox');
  if (kfAdvHeadEl && kfAdvBoxEl) AdvParams.fold(kfAdvHeadEl, kfAdvBoxEl, 'sk_kf_adv_closed');
  $('kfModel').onchange = async () => {
    setKfModelId($('kfModel').value);
    kfModelChanged = true;                              // 型号布尔那一排按**新声明**的默认值重画
    window.LS.set('sk_kf_model', kfModelIdOf());          // 记住选择，换镜头也保持
    setStatus('正在读取型号能力…');
    await refreshCapsForModel((kfModelOf().prov || {}).id);   // 画面模型同样回源一次能力接口
    /* 四档的取值与默认值不在这里再判一次：renderEditor 重建这些下拉时 kfImgParams 会按新模型的
       声明把每个值校正到有效档位（以前这里又抄了一份兜底表，两处各写 'standard'，改一处漏一处）。 */
    renderEditor();                                   // 重建高参（跟随新模型能力）
    setStatus('画面型号已切换：' + (kfModelOf().model?.name || kfModelIdOf()));
  };
  refreshKfEst();

  $('genOne').onclick = async () => {
    if (genOneBusy) return;                              // 提交窗口期再点直接忽略（见 genOneBusy 的注释）
    /* 按钮已由 shotBlockReason 置灰；这里再拦一次，避免旧 DOM / 脚本触发时
       又偷偷开一条空候选的「新候选镜头」（那正是 cfg(sh) 读到 null 的来源）。
       拦下要说一句 —— 以前静默 return，旧节点上的这一下点起来「点了没反应」。 */
    if (takeHasVideo(cfg(sh))) {
      setStatus('当前这条候选已经出过视频（配置已按生成时的取值冻结）。要再生成一版：点候选条上的「＋」新建一条候选');
      return;
    }
    genOneBusy = true;
    const target = cfg(sh);
    try {
      $('genOne').disabled = true; $('genOne').textContent = '创建中…';
      /* 当前这条没出过视频，就在原候选上重试；失败 / 取消也不另开一条。要比对请点「＋ 候选」。 */
      await generateCandidate(target);
      renderAll(); loadCredits();
    } catch (e) {
      setStatus('<span class="err">创建失败：' + e.message + '</span>');
    } finally {
      genOneBusy = false;
      renderEditor();
    }
  };
  /* 接上一镜：勾上时若当前型号接不了首帧，这一下就替用户换成能接的（用户要的就是「自动切过去」）；
     关掉时只清接续，不动型号与已放的显式首帧。 */
  const chainEl = $('chainPrev');
  if (chainEl) chainEl.onchange = () => {
    cfg(sh).linkPrev = chainEl.checked ? 'tail' : '';
    if (cfg(sh).linkPrev) {
      const cur = chainModelList().find(m => m.id === cfg(sh).model);
      if (cur && !cur.first) cfg(sh).model = '';      // 明确接不了 → 允许 ensureChainModel 重挑
      ensureChainModel(sh, cfg(sh));
    } else {
      cfg(sh).modelAuto = '';
    }
    renderEditor(); scheduleSave(); updateBanner();
  };
  // 只给「当前模型支持且已渲染」的槽位绑事件
  col.querySelectorAll('.asset-slot').forEach(slot => {
    /* 接续占位上的两颗按钮（只有 chainSlot 时才会画出来）：
       「现在取帧」把上一镜结尾当场取成显式首帧；「取消接续」只关接续，不碰别的。 */
    slot.querySelectorAll('[data-chain]').forEach(btn => btn.onclick = async e => {
      e.stopPropagation();
      if (btn.dataset.chain === 'off') {
        cfg(sh).linkPrev = '';
        cfg(sh).modelAuto = '';
        renderEditor(); scheduleSave(); updateBanner();
        return;
      }
      btn.disabled = true;
      try {
        setStatus('正在截取上一镜尾帧…');
        const f = await resolveChainFrame(sh);
        cfg(sh).firstFrame = f.src;
        renderEditor(); scheduleSave();
        setStatus('<span class="ok">✓ 已把' + f.from + '作为开头画面</span>');
      } catch (err) {
        btn.disabled = false;
        setStatus('<span class="err">' + err.message + '</span>');
      }
    });
    const k = slot.dataset.slot;
    // 单张画面重试（失败的画面直接再生成一次）
    slot.querySelectorAll('[data-retry]').forEach(btn => btn.onclick = async e => {
      e.stopPropagation();
      const i = +btn.dataset.retry;
      const kf = (cfg(sh).keyframes || [])[i];
      if (!kf) return;
      const pick = kfModelOf();
      if (!pick.prov || !pick.model) { setStatus('<span class="err">没有可用的图片型号</span>'); return; }
      btn.textContent = '…'; btn.disabled = true;
      kf.status = 'generating'; kf.err = null; renderEditor();
      try {
        const prompt = (kf.imgPrompt || (cfg(sh).prompt + '，第 ' + kf.t + ' 秒的关键画面'));
        const notes = [];
        const refs = await kfRefEntries(sh, t => notes.push(t));
        if (notes.length) setStatus('<span class="err">' + esc(notes.join('；')) + '</span>');
        if (kf.deleted || !(cfg(sh).keyframes || []).includes(kf)) return;
        const aid = await genOneImage(pick.prov, pick.model, prompt, kfGenOpts(sh, { inputEntries: refs, at: kf.t, kf }));
        if (kf.deleted || !(cfg(sh).keyframes || []).includes(kf)) return;
        kf.assetId = aid; kf.status = aid ? 'done' : 'failed';
        setStatus('<span class="ok">✓ 画面 ' + (i + 1) + ' 重新生成成功' + (notes.length ? '（' + esc(notes.join('；')) + '）' : '') + '</span>');
      } catch (e2) { kf.status = 'failed'; kf.err = e2.message; setStatus('<span class="err">重试失败：' + e2.message + '</span>'); }
      renderEditor(); scheduleSave();
    });
    slot.querySelectorAll('.x').forEach(x => {
      if (x.hasAttribute('data-retry')) return;   // 重试按钮不参与删除
      x.onclick = e => {
        e.stopPropagation();
        const kk = x.dataset.k, i = x.dataset.i;
        if (kk === 'refImages') removeRefImage(sh, +i);
        else if (kk === 'refVideo') cfg(sh).refVideo = null;
        else if (kk === 'refAudio') cfg(sh).refAudio = null;
        else if (kk === 'firstFrame') cfg(sh).firstFrame = null;
        else if (kk === 'lastFrame') cfg(sh).lastFrame = null;
        else if (kk === 'keyframes') {
          const kf = (cfg(sh).keyframes || [])[+i];
          if (!kf) return;
          if (kf.assetId) {
            const src = Api.assetSrc(kf.assetId);
            const ri = (cfg(sh).refImages || []).indexOf(src);
            if (ri >= 0) removeRefImage(sh, ri);
          }
          kf.deleted = true;
          const list = cfg(sh).keyframes || [];
          const at = list.indexOf(kf);
          if (at >= 0) list.splice(at, 1);
          if (kfRunOf() && (kf.status === 'generating' || kf.status === 'queued')) {
            setStatus('这一张已删除，后面的不再为它生成');
          }
          renderEditor(); scheduleSave();
        }
        renderEditor(); scheduleSave();
      };
    });
    /* 拖文件 / 站内素材进槽：外部文件走 `isExternalFileDrag`，站内卡片走 AssetRef；
       收下之后由 Ref 域按槽位类型走 applyFrameEntry / pickRefMedia（与点击同一条出口）。
       已填素材的格子也收：首帧 / 尾帧 / 参考视频 / 音频是覆盖，参考图是继续加。 */
    const dk = dropKindOf(slot);
    if (dk) {
      const role = SLOT_ROLE[{ refvideo: 'refVideo', refaudio: 'refAudio' }[dk] || dk];
      const takesDrop = e => {
        const dt = e.dataTransfer;
        return !!dt && ((window.AssetRef && window.AssetRef.isRef(dt)) || window.isExternalFileDrag(e));
      };
      const overSlot = e => {
        if (!takesDrop(e)) return;
        e.preventDefault(); e.stopPropagation();
        try { e.dataTransfer.dropEffect = 'copy'; } catch (err) { /* 设不上就按引擎默认效果走 */ }
        if (!takeLocked && !ic.blockedRoles.has(role)) slot.classList.add('drop-on');
      };
      slot.addEventListener('dragenter', overSlot);
      slot.addEventListener('dragover', overSlot);
      slot.addEventListener('dragleave', e => {
        if (!e.relatedTarget || !slot.contains(e.relatedTarget)) slot.classList.remove('drop-on');
      });
      slot.addEventListener('drop', async e => {
        slot.classList.remove('drop-on');
        if (!takesDrop(e)) return;
        e.preventDefault(); e.stopPropagation();
        if (takeLocked) { setStatus('当前这条候选已经出过视频，配置已冻结；要改先新建一条候选'); return; }
        if (ic.blockedRoles.has(role)) { flashConflict(cNote || '该素材与已选素材互斥，不能同时使用'); return; }
        const dt = e.dataTransfer;
        const ref = window.AssetRef ? window.AssetRef.read(dt) : null;
        if (ref) {
          if (!ref.src && ref.assetId) {
            ref.src = Api.assetSrc(ref.assetId);
            ref.dl = ref.dl || Api.assetDl(ref.assetId);
          }
          await dropSlotItem(sh, dk, ref);
          return;
        }
        const files = [...((dt && dt.files) || [])];
        if (!files.length) return;
        for (const f of (dk === 'ref' ? files : files.slice(0, 1))) {
          await dropSlotItem(sh, dk, { file: f, name: f.name });
        }
      });
    }
    if (!k) {
      /* 已填素材的瓦片没有 data-slot（首帧 / 尾帧 / 画面 / 参考图）：本体点击 = 灯箱看图，删除走 ×。 */
      const v = slot.dataset.view;
      if (v) slot.onclick = e => { if (e.target.closest('.x')) return; viewShotMedia(sh, v); };
      return;
    }
    /* 空格子是 div，不是表单控件：disabled 拦不住它，手动挡住「加素材」这一条路。
       已填素材的看图入口在上面 return 之前绑好，锁住后仍能点开看。 */
    if (takeLocked) { slot.onclick = () => {}; return; }
    // 与已选素材互斥的槽位：点不开选择器（先清空另一组才能加），小 × 仍可删除已放的素材
    // data-slot 是 HTML 属性（全小写），SLOT_ROLE 的键跟 canAddSlot 调用方一致（驼峰）；
    // 以前这里直接拿 dataset 的原值查表，参考视频/参考音频永远查不到 role → 互斥根本拦不住。
    const slotKey = { refvideo: 'refVideo', refaudio: 'refAudio' }[k] || k;
    if (ic.blockedRoles.has(SLOT_ROLE[slotKey])) {
      slot.onclick = () => flashConflict(cNote || '该素材与已选素材互斥，不能同时使用');
      return;
    }
    // 所有槽位都只走同一份选择器（本地文件在它顶部的「本地上传」档位里）；
    // 已放好首帧 / 尾帧的那格本体留给「看灯箱」，换一张先 × 再选。
    if (k === 'first' || k === 'last' || k === 'ref') {
      const filled = (k === 'first' && cfg(sh).firstFrame) || (k === 'last' && cfg(sh).lastFrame);
      slot.onclick = e => {
        if (filled && !e.target.closest('.x')) { viewShotMedia(sh, k); return; }
        openPickDlg(sh, k);
      };
    }
    else slot.onclick = () => pickRefMedia(sh, k);
  });
}

/* 一家能力落定就补画一次右栏（300ms 去抖，把同时落定的几家合成一遍）：
   「将要发出」那一栏不再等所有在用的平台都回来 —— 上游慢的那一家只拖自己那栏。
   兜底的 `.then` 照留：能力全落定后再补最后一遍。
   挂在作用域岛的 winProxy 上（经 index.js 的 add() 转发到真 window）：
   切走后 active 闸不响，离屏的导演台不为后台事件重画。 */
function installCapRepaint() {
  let capReadyT = 0;
  window.addEventListener('wb:cap-ready', () => {
    if (!wsLoadedOf()) return;
    clearTimeout(capReadyT);
    /* 走 renderSoft（['edit']）：正在右栏打字时先不重建（重建会把输入框换掉、
       焦点与光标全丢 —— renderSoft 那道闸就是为这一条立的），失焦再补。
       以前直接调 renderEditor，绕过了那道闸。 */
    capReadyT = setTimeout(() => { try { renderSoft(['edit']); } catch { /* 补画抛错不打断别的 */ } }, 300);
  });
  Capabilities.load(REGOf()).then(() => { try { renderSoft(['edit']); } catch { /* 首屏重画抛错不打断后面的恢复流程 */ } }).catch(() => {});
}

  return {
    installCapRepaint,
    shotModels,
    resolvedModel,
    SLOT_ROLE,
    ROLE_ZH,
    comboLabel,
    shotUsedRoles,
    shotRoleCounts,
    plannedTake,
    shotCombo,
    shotInputCaps,
    shotAdvCtx,
    shotAdvExtras,
    videoPlanOf,
    shotKeyframes,
    shotInputEntries,
    NO_PROMPT_WHY,
    shotBlockReason,
    shotConfigReason,
    syncGenGate,
    canAddSlot,
    provOf,
    needProv,
    addRefImage,
    backfillRefMetaIds,
    refreshLibRefs,
    syncAtBack: () => mention.syncBack(),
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
  };
}
