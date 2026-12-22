/* 导演台右栏·型号与模式：型号目录、生效型号、输入 role / 缺口 / 能力与平台认领。装配在 ../panel.js，跨域件经 S 取；document / window 是作用域岛递进来的代理。 */
export function createPanelModel(E, S, document, window) {
const {
  cfg, REGOf, allShots, assetStoreId, sameAssetSpace,
} = E;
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
/* 这一镜能交出去的画面切片：只数「有资产号（= 出图真的成了）而且没被删掉」的那几张。
   判据在这里只有一份，提交体与归档文案都读它 —— 否则界面写「已带上 3 张关键帧」而请求里只有 1 张。 */
function shotKeyframes(sh) {
  return (cfg(sh).keyframes || []).filter(k => k && k.assetId && !k.deleted);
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
return { shotModels, resolvedModel, SLOT_ROLE, dropKindOf, ROLE_ZH, comboLabel, comboChips, refVideoThumbSrc, shotUsedRoles, shotCombos, shotCombo, ensureShotCombo, shotRoleCounts, shotGaps, shotInputCaps, chainPendingOf, shotKeyframes, refreshCapsForModel, provOf, needProv };
}
