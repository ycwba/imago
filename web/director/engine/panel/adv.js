/* 导演台右栏·高级配置与发送计划：请求预览、三排声明驱动参数、时长计划与提交输入条目。装配在 ../panel.js，跨域件经 S 取（renderEditor 在编辑器域，晚绑经 S 调）；document / window 是作用域岛递进来的代理。 */
import { createBoardPreview } from '../../board-preview.js';
import { shotRefPlanOf } from '../../ref-plan.js';

export function createPanelAdv(E, S, document, window) {
const {
  cfg, $, curShot, scheduleSave, assetStoreId, sameAssetSpace, refreshEst,
  updateBanner, promptTextOf, applyRefSyntax, refTokenize, toDataURL, uploadImageDataUrl,
  setStatus,
} = E;
const { resolvedModel, ROLE_ZH, shotUsedRoles, shotCombo, ensureShotCombo, shotInputCaps, chainPendingOf, shotKeyframes, provOf, needProv } = S;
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
      S.renderEditor(); updateBanner(); scheduleSave();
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
return { shotPreviewBody, refreshShotPreview, shotAdvState, shotShapeCaps, shotAdvCtx, paintShotAdv, bindShotAdv, shotAdvExtras, shotAdvBools, videoPlanOf, plannedTake, advSumText, shotPlatformUrl, shotInputEntries, conflictNote };
}
