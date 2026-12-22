/* 拆分镜的「型号与配置」编排层 —— 能力声明 ↔ AI 文本 ↔ 页面值 的**唯一**翻译与归一。
   ----------------------------------------------------------------------------
   这一层**不维护配置名清单**：型号有哪些配置、各能取什么值、默认是什么，全部现问
   `Capabilities` / `AdvParams` / `AdvExtras`（与工作台、右栏高级设置同一份判据）。
   它只做四件事：
     · 把「这一次可选的视频型号」摊成一份目录（catalogOf），并拼成给 AI 的一段文本（modelsText）；
     · 把 AI 回的那一行（或助手递来的参数）按**声明**归一成一份合法配置（normalize）；
     · 把配置写成候选上的字段（applyToTake，唯一写入口）；
     · 把配置翻成报价参数 / 报价分组键（quoteArgsOf / quoteKeyOf）。
   为什么要有这一层：拆分镜的 AI 以前只知道「时长」，型号在落盘后才由程序挑；
   而平台声明里的其余配置（画质档 / 分辨率 / 比例 / 尺寸 / 平台自定义的那几格）根本没人读。
   收成一份纯编排之后，声明里多写一格数组，`{models}` 文本、审查弹窗、助手目录、提交体与
   报价体就一起多出来 —— 页面与注册表都不用改。

   数据结构（与候选上的存法一一对应）：
     cfg = { model, modelAuto, modelChosen, provider, modelKey, dur,
             tier / res / ar / size / format（标准字段，落点由 AdvParams.SPEC 决定）,
             opts: { 声明里的原键: 声明里的原值 },
             adv:  { bools: { 'bool_<键>': '1'|'0' }, topBools: {...}, shape: {...} },
             entry, base }
   `entry` 是目录里那一条（带型号对象与提供方声明），`base` 是这一行没指定时可供展示 / 估价的底稿。 */

import { pickChainModel } from './chain.js';

const A = () => (typeof window !== 'undefined' ? window.AdvParams : null);
const X = () => (typeof window !== 'undefined' ? window.AdvExtras : null);
const C = () => (typeof window !== 'undefined' ? window.Capabilities : null);

const EMPTY = { list: [], byKey: new Map(), byId: new Map() };
const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const asText = v => (v === undefined || v === null ? '' : String(v));

/* 目录：`shotModels(null)` 那一组视频平台 → 一条一条型号。
   每一项带 key（`平台/型号`，全片唯一）、id（型号 id，只在全局唯一时才进 byId）、
   时长区间、能不能收首帧 / 尾帧 —— 后两项决定「接上一镜」能不能选它。 */
export function catalogOf(groups) {
  const out = { list: [], byKey: new Map(), byId: new Map() };
  (groups || []).forEach(g => {
    if (!g || !g.id) return;
    ((g && g.models) || []).forEach(m => {
      if (!m || !m.id) return;
      const key = String(g.id) + '/' + String(m.id);
      const options = m.options || g.options || {};
      const d = options.durations;
      const span = (Array.isArray(d) && d.length === 2 && Number(d[0]) > 0 && Number(d[1]) >= Number(d[0]))
        ? [Number(d[0]), Number(d[1])] : null;
      const cap = C();
      const specs = (cap && cap.specs) ? cap.specs(m) : (options.inputSpecs || []);
      const roles = new Set((specs || []).map(x => x && x.role));
      /* 每个 role 收几条（声明里的 max）：型号表上写「参考图 ×9」用。 */
      const roleMax = {};
      (specs || []).forEach(x => {
        if (!x || !x.role) return;
        roleMax[x.role] = Math.max(Number(x.max) || 0, Number(roleMax[x.role]) || 0);
      });
      const e = {
        key: key, id: String(m.id), provider: String(g.id),
        providerName: g.displayName || g.name || String(g.id),
        name: m.name || String(m.id), model: m, group: g,
        min: span ? span[0] : 0, max: span ? span[1] : 0,
        first: roles.has('first_frame'), last: roles.has('last_frame'),
        /* 这个型号声明里收得下的全部输入 role：型号池按它筛（哪一型收得下这镜的素材）。 */
        roles: [...roles], roleMax: roleMax,
      };
      out.list.push(e);
      out.byKey.set(key, e);
    });
  });
  /* 裸 id 只在全站唯一时才收：两家的型号同名是常事，按裸 id 认人就会认到别家去。 */
  const seen = new Map();
  out.list.forEach(e => seen.set(e.id, (seen.get(e.id) || 0) + 1));
  out.list.forEach(e => { if (seen.get(e.id) === 1) out.byId.set(e.id, e); });
  return out;
}

/* 目录现取 + 5 秒记忆：一趟拆分里 apply / split / 审查弹窗都要问一遍，
   而能力清单是逐家到货的 —— 调用方在 `wb:cap-ready` 上 `bustCatalog()` 立刻作废，
   不让旧清单压住刚回来的那一家。 */
let _catMemo = { at: 0, cat: null, key: '' };
export function catalogCached(groups) {
  const now = Date.now();
  const key = JSON.stringify((groups || []).map(g => [g && (g.id || g.provider || g.name), ((g && g.models) || []).length]));
  if (_catMemo.cat && _catMemo.key === key && now - _catMemo.at < 5000) return _catMemo.cat;
  _catMemo = { at: now, cat: catalogOf(groups), key };
  return _catMemo.cat;
}
export function bustCatalog() { _catMemo = { at: 0, cat: null, key: '' }; }

/* 认出型号：先认 `平台/型号` 全名，其次全局唯一的裸 id。认不出返回 null（不猜）。 */
export function entryOfModel(model, catalog) {
  const s = asText(model).trim();
  if (!s) return null;
  const cat = catalog || EMPTY;
  if (cat.byKey && cat.byKey.has(s)) return cat.byKey.get(s);
  if (cat.byId && cat.byId.has(s)) return cat.byId.get(s);
  return null;
}
/* cfg / 候选身上的「认出型号」：先认全名（modelKey），再按候选上的平台 id 拼，
   最后才按裸 id（只在全局唯一时成立）。两家同名的型号不会认到别家去。 */
function entryOfThing(v, catalog) {
  if (!v || typeof v !== 'object') return null;
  if (v.modelKey) {
    const hit = entryOfModel(v.modelKey, catalog);
    if (hit) return hit;
  }
  const mid = asText(v.model).trim();
  if (!mid || mid === 'auto') return null;
  if (v.provider) {
    const hit = entryOfModel(String(v.provider) + '/' + mid, catalog);
    if (hit) return hit;
  }
  return entryOfModel(mid, catalog);
}

/* 这一条配置项是不是「标准字段」：标准字段的落点由 AdvParams.SPEC 决定，其余进 opts。 */
function specOf() {
  const a = A();
  return (a && plain(a.SPEC)) ? a.SPEC : {};
}
/* 标准档的次序（只排**顺序**，不增删）：duration 与 count 不在这里 ——
   时长由镜头那一格管，条数由用户控制。 */
function stdKinds() {
  return Object.keys(specOf()).filter(k => k !== 'duration' && k !== 'count');
}

/* 某型号在某个输入模式下声明的**全部配置项**：标准字段（有清单的才画）在前，通用配置在后。
   每一项：{ key, label, list, value, sent, kind, unit, min, max, standard, draw, dynamic? }。
   `take` 只用来**取值**，不写回；没给值时按声明默认。 */
export function fieldsOf(take, catalog, opts) {
  const o = opts || {};
  const t = take || {};
  const cat = catalog || EMPTY;
  const entry = o.entry || entryOfThing(t, cat);
  if (!entry) return [];
  const a = A(), x = X();
  if (!a || !a.plan) return [];
  const prov = entry.group || {};
  const skip = [];
  ((x && x.topBoolDecls) ? x.topBoolDecls(prov) : []).forEach(pair => skip.push(pair[0]));
  ((x && x.shapeFieldDecls) ? x.shapeFieldDecls(prov) : []).forEach(pair => skip.push(pair[0]));
  const plan = a.plan(entry.model, {
    kinds: stdKinds(),
    cur: { tier: t.tier, quality: t.quality, resolution: t.res, aspect_ratio: t.ar,
      size: t.size, output_format: t.format },
    dynCur: plain(t.opts) ? t.opts : {},
    scoped: true, combo: o.combo,
    dynamic: true, skip: skip,
  });
  const out = [];
  stdKinds().forEach(k => {
    const it = plan.kinds[k];
    if (!it || !it.list || !it.list.length) return;
    out.push({
      key: k, label: it.label, list: it.list.slice(), value: it.value, sent: it.sent,
      kind: 'select', unit: it.unit || '', note: it.note || '', min: it.min || 0, max: it.max || 0,
      /* `field` = 这一档落在候选上的字段名（tier / res / ar / size / format …）：
         审查弹窗改一格时按它写回 cfg，不在这里另列一张对照表。 */
      field: (specOf()[k] || {}).field || k,
      standard: true, draw: !!it.on,
    });
  });
  (plan.dynamic || []).forEach(it => out.push(Object.assign({}, it, { standard: false,
    draw: it.kind === 'int' || it.kind === 'number' || it.list.length > 1 })));
  return out;
}

/* 平台的「这一次那一行能力」：报价与形状字段都问它（与右栏同一份判据）。 */
function shapeCapsOf(entry, combo, tier) {
  const cap = C();
  if (!entry || !cap || !cap.shapeState) return null;
  /* 拆分镜此刻手上没有素材：按「空载那一行」问 —— VGENV 的 base / origin 有空载行，
     查得到就说明这一档给什么；查不到（known:false）就照实当作「这一行没列过」。 */
  return cap.shapeState(entry.model, combo, [], tier);
}

/* 这一行能写的**高级三排**：型号布尔 / 平台顶层开关 / 平台顶层非布尔字段。
   为什么要有这一份：`fieldsOf` 只管 AdvParams 那几档（标准字段 + 型号级数组配置），
   这三排住的是另外两处声明（`model.options.bools` 与 `provider.create.topBools / shapeFields`），
   以前只有右栏的 `AdvExtras` 读它们 —— 拆分镜的 `{models}`、摘要与审查弹窗都看不到，
   于是 seed / steps / turbo / upscale 在拆分镜这条路上等于不存在。
   这里只做「按声明摊平 + 按同一份可见性判据过滤」，不列配置名清单：
   `only` / `need` / `from:'caps.*'` 的判定仍只走 `AdvExtras.topBoolStateOf / shapeFieldStateOf`。 */
export function extraDeclsOf(entry, o) {
  const opt = o || {};
  const x = X(), cap = C();
  const prov = (entry && entry.group) || {};
  const combo = opt.combo !== undefined ? asText(opt.combo) : '';
  const cb = (cap && cap.comboOf) ? cap.comboOf(entry.model, combo) : null;
  const ctx = {
    mode: (cb && cb.mode) || '', intent: (cb && cb.intent) || '',
    caps: opt.caps !== undefined ? opt.caps : shapeCapsOf(entry, combo, opt.tier),
    model: entry.id,
  };
  const bools = [];
  const boolDecls = (x && x.boolDecls) ? x.boolDecls(entry.model) : {};
  Object.keys(boolDecls).forEach(k => {
    const d = boolDecls[k] || {};
    bools.push({
      key: k, label: ((x && x.BOOL_ZH && x.BOOL_ZH[k]) || k),
      def: d.def !== false, bills: d.bills !== false,
    });
  });
  const topBools = [];
  ((x && x.topBoolDecls) ? x.topBoolDecls(prov) : []).forEach(pair => {
    const f = pair[0], d = pair[1] || {};
    const st = (x && x.topBoolStateOf) ? x.topBoolStateOf(d, ctx) : { hidden: false, def: false };
    if (st.hidden) return;
    topBools.push({ key: f, label: d.label || f, hint: d.hint || '', def: !!st.def });
  });
  const shape = [];
  ((x && x.shapeFieldDecls) ? x.shapeFieldDecls(prov) : []).forEach(pair => {
    const f = pair[0], d = pair[1] || {};
    const st = (x && x.shapeFieldStateOf) ? x.shapeFieldStateOf(d, ctx.caps, ctx) : { shown: true, values: [] };
    if (!st.shown) return;
    shape.push({
      key: f, label: d.label || f, hint: d.hint || '', kind: d.kind || 'select',
      values: (st.values || []).map(asText), none: d.none || null,
      min: d.min, max: d.max, placeholder: d.placeholder || '', to: d.to || '',
    });
  });
  return { ctx: ctx, caps: ctx.caps, bools: bools, topBools: topBools, shape: shape };
}

/* 高级字段在 `{models}` 里的取值写法：全部从声明现拼（有取值列取值、数值列区间、其余写类型）。
   空值选项（「不超分 / 不设种子」）不写进取值里 —— 它不是一个可填的值，想让平台用默认就不写这个键。 */
function extraValueTextOf(f) {
  if (f.values && f.values.length) return f.values.join('/');
  if (f.kind === 'int' || f.kind === 'number') {
    const lo = f.min === undefined || f.min === null ? '' : asText(f.min);
    const hi = f.max === undefined || f.max === null ? '' : asText(f.max);
    if (lo && hi) return lo + '–' + hi;
    if (lo) return '≥' + lo;
    if (hi) return '≤' + hi;
    return f.kind === 'int' ? '整数' : '数值';
  }
  return '文本';
}

/* 型号目录 → Skill 的 `{models}` 段（与助手 `shot_models` 共用同一份文本）。
   一个型号一行，**按实际声明拼**：声明里有什么字段就写什么，没有的一个字不提。
   总长超过约 4000 字时先留「有时长区间 + 能接首帧」的那些（拆分镜最需要的两类），末尾注明。 */
export function modelsText(catalog) {
  const list = (catalog && catalog.list) || [];
  if (!list.length) return '（这一次没有可用的视频型号：到设置页确认平台与型号已就绪）';
  const lineOf = e => {
    const bits = [];
    const flds = fieldsOf({ model: e.key }, catalog, { entry: e });
    flds.forEach(f => {
      if (f.list.length === 1 && f.standard) {
        bits.push(f.key + ' ' + f.list[0] + (f.unit ? ' ' + f.unit : ''));
        return;
      }
      bits.push(f.key + ' ' + f.list.join('/') + (f.unit ? ' ' + f.unit : ''));
    });
    /* 高级三排也写进这一行：否则 AI 只知道标准字段与型号级数组配置，
       seed / steps / turbo / upscale 这类平台级声明它连名字都看不到。
       取值 / 范围 / 开关全部现读声明；被 `only` / `need` / `from:'caps.*'` 藏掉的项不写。 */
    const ex = extraDeclsOf(e, { combo: '' });
    ex.bools.forEach(b => bits.push(b.key + ' 开/关'));
    ex.topBools.forEach(b => bits.push(b.key + ' 开/关'));
    ex.shape.forEach(f => bits.push(f.key + ' ' + extraValueTextOf(f)));
    if (e.min > 0 && e.max > 0) bits.push('duration ' + e.min + '–' + e.max + ' 秒');
    if (e.first) bits.push('可接首帧');
    /* 参考图数量上限：拆分镜给每一镜挂图（随附图 + @素材的图 + 场景图）要按它算预算，
       不写的话 AI 会把风格图这类「锦上添花」的图挂满，把真正要认的人和物挤掉。 */
    const refMax = Number((e.roleMax || {}).reference_image) || 0;
    if ((e.roles || []).indexOf('reference_image') >= 0) bits.push('参考图最多 ' + (refMax || 1) + ' 张');
    else bits.push('不收参考图');
    /* 括号里是**型号键**（`平台/型号`）：AI 写 `model` 时照它抄 —— 只写平台与显示名
       在很多家是同一句话（型号 id 与 name 不一样），程序认不回来。 */
    return '- ' + e.providerName + ' · ' + e.name + '（' + e.key + '）：'
      + (bits.length ? bits.join(' · ') : '（没有额外声明）');
  };
  const lines = list.map(lineOf);
  const CAP = 4000;
  let text = lines.join('\n');
  if (text.length <= CAP) return text;
  /* 超长：按「有时长 + 能接首帧」优先挑，顺序仍按原目录（不重排，读起来还是那一家一家的）。 */
  const prioOf = e => (e.max > 0 ? 2 : 0) + (e.first ? 1 : 0);
  const keep = list.map((e, i) => ({ e: e, i: i })).sort((a, b) => prioOf(b.e) - prioOf(a.e) || a.i - b.i);
  const picked = new Set();
  let size = 0;
  for (const x of keep) {
    const n = lines[x.i].length + 1;
    if (size + n > CAP - 40) continue;
    picked.add(x.i);
    size += n;
  }
  return list.filter((e, i) => picked.has(i)).map(lineOf).join('\n') + '\n（型号较多，只列出常用的这些；更多型号见工作台）';
}

/* take → cfg（**不校验、不回落**）：把候选上现有的字段原样摊成 cfg。
   报价、摘要、审查弹窗「这一行现在是什么」都读它 —— 只有 normalize 才做认领与回落。 */
export function cfgOfTake(t, catalog) {
  if (!t || typeof t !== 'object') return null;
  const cat = catalog || EMPTY;
  const entry = entryOfThing(t, cat);
  const cfg = {
    model: asText(t.model), modelAuto: asText(t.modelAuto),
    modelChosen: !!(t.model && t.model !== 'auto'),
    provider: entry ? entry.provider : asText(t.provider), modelKey: entry ? entry.key : '',
    /* 输入模式也是「这一镜的配置」：报价的 mode / intent 与高级三排的上下文都读它
       （丢掉它就等于把「视频换人」档当成普通生成去问价）。 */
    combo: asText(t.combo),
    dur: Number(t.dur) > 0 ? Number(t.dur) : null,
    opts: plain(t.opts) ? Object.assign({}, t.opts) : {},
    adv: {
      bools: plain(t.adv && t.adv.bools) ? Object.assign({}, t.adv.bools) : {},
      topBools: plain(t.adv && t.adv.topBools) ? Object.assign({}, t.adv.topBools) : {},
      shape: plain(t.adv && t.adv.shape) ? Object.assign({}, t.adv.shape) : {},
    },
  };
  const spec = specOf();
  Object.keys(spec).forEach(k => {
    if (k === 'duration' || k === 'count') return;
    const f = spec[k].field;
    if (t[f] !== undefined) cfg[f] = t[f];
  });
  return cfg;
}

/* 这一行是不是已经归一过的 cfg（报价 / 摘要两处都靠它分岔，不另设标记字段）。 */
export function isCfg(v) {
  return !!v && typeof v === 'object' && v.modelChosen !== undefined && !!v.adv && !!v.opts;
}

/* cfg → 「能再喂回 normalize 的那一份 params」：标准字段按 SPEC 的键名、通用配置用声明原键、
   三处高级开关按声明原键。审查弹窗换了型号要按新声明重新回落一遍，用的就是这一份。 */
export function paramsOfCfg(cfg) {
  const c = isCfg(cfg) ? cfg : cfgOfTake(cfg);
  const out = {};
  if (!c) return out;
  const spec = specOf();
  Object.keys(spec).forEach(k => {
    if (k === 'duration' || k === 'count') return;
    const f = spec[k].field;
    if (c[f] !== undefined && c[f] !== null && c[f] !== '') out[k] = c[f];
  });
  Object.assign(out, c.opts || {});
  const adv = c.adv || {};
  Object.assign(out, adv.topBools || {});
  Object.assign(out, adv.shape || {});
  Object.keys(adv.bools || {}).forEach(k => { out[k.replace(/^bool_/, '')] = adv.bools[k] === '1'; });
  return out;
}

/* 认领一行「型号 + 参数」→ 合法配置。返回 { cfg, notes }；既没型号也没参数时 cfg = null
   （= 不动这一镜现有配置）。
   opts: { catalog, base, strict, chain, combo, canDur }
     · base    这一行未指定时可供展示 / 估价的底稿（现有镜头取当前候选，新镜头取默认候选）
     · strict  助手那条路：认不出 / 越界 / 不认识都当场拒，并列出实际可用的键与值
     · chain   这一行是不是接续镜（长镜头拆出的第 2 段起也算）
   ⚠ 认领顺序是硬约束：型号 → 接续能力 → 标准字段 → 通用配置 → 高级开关 → 时长。
     前三步会换型号（接续回落），换完再校验，才不会拿旧型号的清单去认新型号的值。 */
export function normalize(input, opts) {
  const o = opts || {};
  const cat = o.catalog || EMPTY;
  const notes = [];
  const src = plain(input) ? input : {};
  const p = plain(src.params) ? src.params : {};
  const mIn = asText(src.model).trim();
  const hasParams = Object.keys(p).length > 0;
  const hasDur = src.duration !== undefined && src.duration !== null && src.duration !== '';
  /* 既没型号也没参数：只有「助手单独改时长」那一路（`allowDurOnly`）还能继续，
     其余一律返回 null（= 不动这一镜）。 */
  if (!mIn && !hasParams && !(o.allowDurOnly && hasDur)) return { cfg: null, notes };
  const strict = !!o.strict;
  const known = cat.list.length > 0;
  const base = o.base || null;
  const baseCfg = base ? (isCfg(base) ? base : cfgOfTake(base, cat)) : null;
  /* 输入模式：调用方点名就用它的，没点就沿用底稿的（换人档的价与开关都跟着它）。 */
  const comboIn = o.combo !== undefined ? asText(o.combo) : asText(baseCfg && baseCfg.combo);
  const deny = msg => { throw new Error(msg); };

  /* ---------- 1. 型号 ---------- */
  let entry = mIn ? entryOfModel(mIn, cat) : null;
  if (mIn && !entry && known) {
    const avail = cat.list.map(e => e.key).join(' / ');
    if (strict) deny('没有「' + mIn + '」这个型号。可用的是：' + avail);
    notes.push('型号「' + mIn + '」不在这一次的型号里，按' + (baseCfg && baseCfg.model ? '原型号「' + baseCfg.model + '」' : '程序默认') + '处理');
    /* 回落：这一镜原本用的型号（没有就留空，交给后面的「认不出型号」那一支）。 */
    entry = baseCfg ? entryOfThing(baseCfg, cat) : null;
  }
  if (!mIn) {
    entry = baseCfg ? entryOfThing(baseCfg, cat) : null;
    if (!entry && known && hasParams) {
      if (strict) deny('没有说型号：先看 shot_models 里要用的那一行，再给 model');
      notes.push('没有指定型号：这一行的参数没有采用');
    }
  }
  let modelChosen = !!mIn && !!entry;
  let modelAuto = modelChosen ? '' : asText((baseCfg && baseCfg.modelAuto) || '');
  /* 目录还没到（能力清单加载期）：不硬拒，原样接住型号与参数，值不做校验 ——
     这一趟的文案与提交都还会再判一次，此处拒掉等于「能力没回来之前不许拆分」。 */
  if (!known) {
    return {
      cfg: {
        model: entry ? entry.id : mIn, modelAuto: modelAuto, modelChosen: modelChosen,
        provider: entry ? entry.provider : '', modelKey: entry ? entry.key : '', combo: comboIn,
        dur: durOf(src.duration, null, o, notes, deny),
        opts: Object.assign({}, p), adv: { bools: {}, topBools: {}, shape: {} },
        base: null,
      },
      notes: notes,
    };
  }
  if (!entry) {
    /* 既认不出型号又没有底稿：只剩「参数无从认领」这一条路，照实说、不动这一镜。 */
    if (strict) deny('认不出型号，没法认领参数');
    return { cfg: null, notes: notes.concat(['认不出型号，这一行的参数没有采用']) };
  }
  const chainNeed = src.chain === 'tail' || o.chain === 'tail';
  /* ---------- 2. 接续能力 ---------- */
  if (chainNeed && !entry.first) {
    const alt = pickChainModel(cat.list, entry.id, 0, null);
    if (strict) {
      deny('「' + entry.providerName + ' · ' + entry.name + '」不收首帧，接不了上一镜的尾帧'
        + (alt ? '。能接首帧的型号：' + alt.providerName + ' · ' + alt.name + '（' + alt.key + '）' : '')
        + '；或者取消这一镜的「接上一镜」');
    }
    if (alt && alt.id !== entry.id) {
      notes.push('接上一镜的镜头要收首帧：「' + entry.name + '」不收，改用「' + alt.providerName + ' · ' + alt.name + '」');
      entry = alt;
      modelChosen = false;
      modelAuto = 'chain';
    } else {
      notes.push('「' + entry.name + '」不收首帧，这一镜的接续会在生成时被拦住');
    }
  }

  /* ---------- 2b. 只改时长（助手「把这一镜改成 8 秒」）----------
     其余配置**按底稿原样带着**（估价与摘要看到的还是这一镜现在的规格），
     写的时候由 `applyToTake` 的 `onlyDur` 只落秒数 —— 不会顺手把档位抹成默认值。 */
  const durOnlyOf = () => {
    const b = baseCfg || {};
    const dur = durOf(src.duration, null, o, notes, deny, entry);
    if (dur == null) return null;
    return {
      model: b.model || entry.id, modelAuto: asText(b.modelAuto), modelChosen: false,
      provider: entry.provider, modelKey: entry.key, combo: comboIn,
      dur: dur, opts: Object.assign({}, b.opts || {}),
      adv: {
        bools: Object.assign({}, (b.adv && b.adv.bools) || {}),
        topBools: Object.assign({}, (b.adv && b.adv.topBools) || {}),
        shape: Object.assign({}, (b.adv && b.adv.shape) || {}),
      },
      onlyDur: true, base: null,
    };
  };
  if (!mIn && !hasParams) {
    const c = durOnlyOf();
    return c ? { cfg: c, notes: notes } : { cfg: null, notes: notes };
  }
  /* 只把型号照抄回来、没给参数 = 「没打算动配置」（AI 照清单抄常见）：一个字都不写 ——
     否则会把这镜手挑的档位 / 通用配置抹成声明默认值。换了型号的才算真改动；
     若同时给了时长，就只落时长（底稿其余字段原样带着）。 */
  const sameAsBase = !!baseCfg && !!baseCfg.model
    && (baseCfg.modelKey ? baseCfg.modelKey === entry.key : baseCfg.model === entry.id);
  if (!hasParams && sameAsBase) {
    if (!hasDur) {
      return { cfg: null, notes: notes.concat(['型号没变、也没给参数：这一镜的配置原样保留']) };
    }
    const c = durOnlyOf();
    return c ? { cfg: c, notes: notes } : { cfg: null, notes: notes };
  }

  /* ---------- 3. 标准字段 + 4. 通用配置 ----------
     `fieldsOf` 给出「这个型号声明了什么、默认是什么」，与页面画出来的控件是同一份。 */
  const flds = fieldsOf({ model: entry.key }, cat, { entry: entry, combo: comboIn });
  const cfg = {
    model: entry.id, modelAuto: modelAuto, modelChosen: modelChosen,
    provider: entry.provider, modelKey: entry.key,
    opts: {}, adv: { bools: {}, topBools: {}, shape: {} },
    /* `base` = 这一行没指定时可供展示 / 估价的底稿（现有镜头取当前候选，新镜头取默认候选）。 */
    base: baseCfg ? Object.assign({}, baseCfg) : null, combo: comboIn,
  };
  /* 三处高级声明先摊开：strict 的「可用键」要一次列全（标准 / 通用 / 型号布尔 /
     平台顶层开关 / 平台顶层形状字段）。可见性仍按同一份判据过滤 —— 这一档没有的项
     不写进「可用」，免得助手照着一份用不上的键重试。 */
  const x = X(), cap = C();
  const prov = entry.group || {};
  const boolDecls = (x && x.boolDecls) ? x.boolDecls(entry.model) : {};
  const topDecls = (x && x.topBoolDecls) ? x.topBoolDecls(prov) : [];
  const shapeDecls = (x && x.shapeFieldDecls) ? x.shapeFieldDecls(prov) : [];
  let ctx = null;
  const usableOf = () => {
    const out = flds.map(f => f.key);
    Object.keys(boolDecls).forEach(k => out.push(k));
    topDecls.forEach(pair => {
      const st = (x && x.topBoolStateOf) ? x.topBoolStateOf(pair[1], ctx) : { hidden: false };
      if (!ctx || !st.hidden) out.push(pair[0]);
    });
    shapeDecls.forEach(pair => {
      const st = (x && x.shapeFieldStateOf) ? x.shapeFieldStateOf(pair[1], ctx && ctx.caps, ctx) : { shown: true };
      if (!ctx || st.shown) out.push(pair[0]);
    });
    return out;
  };
  const reject = (key, why) => {
    if (strict) deny('「' + entry.name + '」不接受 ' + key + '：' + why + '。这个型号可用的键：' + (usableOf().join(' / ') || '（没有额外配置）'));
    notes.push(key + '：' + why + '，没采用');
  };
  const spec = specOf();
  flds.forEach(f => {
    if (!f.standard) return;
    const s = spec[f.key];
    const field = s ? s.field : f.key;
    const given = Object.prototype.hasOwnProperty.call(p, f.key);
    if (!given) { cfg[field] = f.value; return; }
    const v = p[f.key];
    const ok = f.key === 'aspect_ratio' && v === '' && s && s.keepEmpty
      ? true : f.list.some(x => asText(x) === asText(v));
    if (!ok) {
      const why = '「' + asText(v) + '」不在取值里（' + f.list.join(' / ') + '）';
      if (strict) deny('「' + entry.name + '」的 ' + f.key + ' ' + why);
      notes.push(f.key + ' ' + why + '，按 ' + f.value + ' 处理');
      cfg[field] = f.value;
      return;
    }
    cfg[field] = asText(v);
  });
  /* 时长与条数有各自的规矩：`params.duration` 不接受（两个秒数迟早对不上），条数由用户控制。 */
  if (Object.prototype.hasOwnProperty.call(p, 'duration')) {
    if (strict) deny('时长写顶层 duration，不要放在 params 里（免得两个秒数）');
    notes.push('params.duration 没采用：时长只认顶层 duration');
  }
  if (Object.prototype.hasOwnProperty.call(p, 'count')) {
    if (strict) deny('生成条数由用户控制，params 里不接受 count');
    notes.push('count 没采用：生成条数由用户控制');
  }
  /* 通用配置：声明的数组型键。给了就认，没给就留空（按声明默认，界面会显示它）。 */
  const dyn = flds.filter(f => !f.standard);
  dyn.forEach(f => {
    if (!Object.prototype.hasOwnProperty.call(p, f.key)) return;
    const v = p[f.key];
    if (f.kind === 'int' || f.kind === 'number') {
      let n = Number(v);
      if (!Number.isFinite(n)) {
        if (strict) deny('「' + f.key + '」要填一个' + (f.kind === 'int' ? '整数' : '数') + '，拿到的是「' + asText(v) + '」');
        notes.push(f.key + ' 「' + asText(v) + '」不是数，按 ' + f.value + ' 处理');
        return;
      }
      if (f.kind === 'int') n = Math.round(n);
      const lo = Number(f.min), hi = Number(f.max);
      let clamped = n;
      if (Number.isFinite(lo) && clamped < lo) clamped = lo;
      if (Number.isFinite(hi) && clamped > hi) clamped = hi;
      if (clamped !== n) {
        if (strict) deny('「' + f.key + '」要在 ' + (Number.isFinite(lo) ? lo : '-∞') + '–' + (Number.isFinite(hi) ? hi : '+∞') + ' 之间，拿到的是 ' + n);
        notes.push(f.key + ' ' + n + ' 越界，按 ' + clamped + ' 处理');
      }
      cfg.opts[f.key] = clamped;
      return;
    }
    if (!f.list.some(x => asText(x) === asText(v))) {
      if (strict) deny('「' + f.key + '」取「' + asText(v) + '」不在这个型号的取值里：' + f.list.join(' / '));
      notes.push(f.key + ' 「' + asText(v) + '」不在取值里，按 ' + f.value + ' 处理');
      return;
    }
    cfg.opts[f.key] = asText(v);
  });

  /* ---------- 5. 高级开关（三处声明） ----------
     只收声明里真有的键；型号级布尔、平台级顶层开关、平台级形状字段各归各的账。
     不认识的键在最后统一判（先标准、再通用、再开关）。 */
  const cb = (cap && cap.comboOf) ? cap.comboOf(entry.model, comboIn) : null;
  ctx = { mode: (cb && cb.mode) || '', intent: (cb && cb.intent) || '',
    caps: shapeCapsOf(entry, comboIn, cfg.tier), model: entry.id };
  Object.keys(boolDecls).forEach(k => {
    if (!Object.prototype.hasOwnProperty.call(p, k)) return;
    const d = boolDecls[k] || {};
    cfg.adv.bools['bool_' + k] = truthy(p[k], d.def !== false) ? '1' : '0';
  });
  topDecls.forEach(pair => {
    const f = pair[0], d = pair[1];
    if (!Object.prototype.hasOwnProperty.call(p, f)) return;
    const st = (x && x.topBoolStateOf) ? x.topBoolStateOf(d, ctx) : { hidden: false, def: false };
    if (st.hidden) {
      reject(f, '这一档 / 这一次的请求形状里没有这个开关');
      return;
    }
    cfg.adv.topBools[f] = truthy(p[f], !!st.def);
  });
  shapeDecls.forEach(pair => {
    const f = pair[0], d = pair[1] || {};
    if (!Object.prototype.hasOwnProperty.call(p, f)) return;
    const st = (x && x.shapeFieldStateOf) ? x.shapeFieldStateOf(d, ctx.caps, ctx) : { shown: true, values: [] };
    if (!st.shown) {
      reject(f, '这一次的请求形状 / 这一行能力不提供这一项');
      return;
    }
    const v = p[f];
    if (d.kind === 'int' || d.kind === 'number') {
      let n = Number(v);
      if (!Number.isFinite(n)) {
        if (strict) deny('「' + f + '」要填一个数，拿到的是「' + asText(v) + '」');
        notes.push(f + ' 「' + asText(v) + '」不是数，没采用');
        return;
      }
      if (d.kind === 'int') n = Math.round(n);
      if (d.min !== undefined && n < Number(d.min)) {
        if (strict) deny('「' + f + '」不能小于 ' + d.min);
        notes.push(f + ' ' + n + ' 小于下限 ' + d.min + '，没采用');
        return;
      }
      if (d.max !== undefined && n > Number(d.max)) {
        if (strict) deny('「' + f + '」不能大于 ' + d.max);
        notes.push(f + ' ' + n + ' 大于上限 ' + d.max + '，没采用');
        return;
      }
      cfg.adv.shape[f] = n;
      return;
    }
    const vals = st.values || [];
    if (vals.length && d.none && asText(d.none.value) === asText(v)) { cfg.adv.shape[f] = asText(v); return; }
    if (vals.length && !vals.some(x2 => asText(x2) === asText(v))) {
      if (strict) deny('「' + f + '」取「' + asText(v) + '」不在这一行的取值里：' + vals.map(asText).join(' / '));
      notes.push(f + ' 「' + asText(v) + '」不在这一行的取值里，没采用');
      return;
    }
    cfg.adv.shape[f] = asText(v);
  });

  /* ---------- 6. 不认识的键 ----------
     先标准、再通用、再开关 —— 三处都没有的，就是「这个型号没有这一项」。
     strict 当场拒并列出实际可用的键（助手据此重试），非 strict 记一条照实说。 */
  const accepted = new Set();
  flds.forEach(f => accepted.add(f.key));
  Object.keys(boolDecls).forEach(k => accepted.add(k));
  topDecls.forEach(pair => accepted.add(pair[0]));
  shapeDecls.forEach(pair => accepted.add(pair[0]));
  const junk = Object.keys(p).filter(k => !accepted.has(k));
  junk.forEach(k => reject(k, '这个型号没有这一项'));

  /* ---------- 7. 时长 ---------- */
  cfg.dur = durOf(src.duration, null, o, notes, deny, entry);

  return { cfg: cfg, notes: notes };
}

function truthy(v, dflt) {
  if (v === undefined || v === null || v === '') return !!dflt;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  const s = String(v).trim().toLowerCase();
  if (['0', 'false', 'off', 'no', '关'].includes(s)) return false;
  if (['1', 'true', 'on', 'yes', '开'].includes(s)) return true;
  return !!dflt;
}

/* 时长：只认顶层 duration；按选中型号声明的区间夹取。
   型号没声明区间时**原样保留**（`canDur === false` = 本机没有声明时长的型号，这一版不写秒数）。 */
function durOf(raw, field, o, notes, deny, entry) {
  const v = raw !== undefined ? raw : field;
  if (v === undefined || v === null || v === '') return null;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n <= 0) {
    if (o.strict) deny('时长要给一个正整数秒数，拿到的是「' + asText(v) + '」');
    notes.push('时长「' + asText(v) + '」不是正整数，没采用');
    return null;
  }
  if (o.canDur === false) return null;
  if (!entry) return n;
  if (entry.min > 0 && n < entry.min) {
    notes.push('时长按「' + entry.name + '」的下限夹到 ' + entry.min + ' 秒');
    return entry.min;
  }
  if (entry.max > 0 && n > entry.max) {
    notes.push('时长按「' + entry.name + '」的上限夹到 ' + entry.max + ' 秒');
    return entry.max;
  }
  return n;
}

/* 摘要：一行人说清「哪个型号 + 哪些配置」。只用这一份（清单正文、弹窗摘要、助手回执）。 */
export function summaryOf(cfg, catalog, opts) {
  const o = opts || {};
  const c = isCfg(cfg) ? cfg : cfgOfTake(cfg, catalog);
  if (!c) return '';
  const entry = entryOfThing(c, catalog);
  const bits = [];
  if (entry) bits.push(entry.providerName + ' · ' + entry.name);
  else if (c.model) bits.push(c.model);
  if (c.dur && o.withDur !== false) bits.push(c.dur + ' 秒');
  if (entry) {
    fieldsOf(c, catalog, { entry: entry }).forEach(f => {
      /* 标准字段的落点现问 SPEC（`f.field` 由 fieldsOf 给出），不在这里再列一张对照表。 */
      const v = f.standard ? c[f.field] : (c.opts || {})[f.key];
      if (v === undefined || v === null || v === '') return;
      bits.push(f.label + ' ' + v + (f.unit ? ' ' + f.unit : ''));
    });
    const ex = extraDeclsOf(entry, { combo: c.combo, tier: c.tier });
    const adv = c.adv || {};
    ex.bools.forEach(b => {
      const v = (adv.bools || {})['bool_' + b.key];
      if (v === undefined) return;
      bits.push(b.label + (v === '1' ? ' 开' : ' 关'));
    });
    ex.topBools.forEach(b => {
      const v = (adv.topBools || {})[b.key];
      if (v === undefined) return;
      bits.push(b.label + (v ? ' 已开启' : ' 未开启'));
    });
    ex.shape.forEach(f => {
      const v = (adv.shape || {})[f.key];
      if (v === '' || v === null || v === undefined) return;
      bits.push(f.label + ' ' + v);
    });
  }
  return bits.join(' · ');
}

/* 唯一写入口：把一份归一过的配置写到**默认候选**上（不碰其他候选）。
   · 标准字段按 SPEC 的落点写（tier / res / ar / size / format …）；
   · `opts` 整份替换（normalize 已按目标型号的声明剪过，换了型号旧键自然清掉）；
   · `adv` 整份替换（同上）；
   · 型号是用户 / AI 明确点名的 → `modelAuto` 清空；程序代选的 → 写 'chain'。 */
const CFG_META = new Set(['model', 'modelAuto', 'modelChosen', 'provider', 'modelKey',
  'dur', 'opts', 'adv', 'entry', 'base', 'onlyDur']);
export function applyToTake(def, cfg) {
  if (!def || !isCfg(cfg)) return def;
  /* 只改时长那一份：其余字段一个字都不落（见 normalize 的 `onlyDur`）。 */
  if (cfg.onlyDur) {
    if (cfg.dur != null) def.dur = cfg.dur;
    return def;
  }
  if (cfg.model) {
    def.model = cfg.model;
    def.modelAuto = cfg.modelChosen ? '' : (cfg.modelAuto || '');
    /* 型号键（平台/型号）一起落：只落裸 id 时两家同名型号会认到别家去。
       换型号时旧键要跟着换 —— 不换，下一次读会把这一条认成上一家的型号。 */
    if (cfg.modelKey) def.modelKey = cfg.modelKey; else delete def.modelKey;
  }
  /* 标准字段按**候选上的落点名**原样抄（tier / res / ar / size / format …）——
     不在这里另列一张「标准字段有哪些」的表：normalize 写进 cfg 的就是要落的那些键，
     其余几项是 cfg 自己的账（型号 / opts / adv / 底稿），不算字段。 */
  Object.keys(cfg).forEach(k => {
    if (CFG_META.has(k)) return;
    if (cfg[k] === undefined || cfg[k] === null) return;
    def[k] = cfg[k];
  });
  /* 换到不声明某一档的型号时，旧值不能赖在候选上：`normalize` 认过的那一份就是全集。
     只在声明真的被处理过时剪（cfg 里有任意标准字段）—— 目录没到货的那一支不剪。 */
  const spec = specOf();
  const stdFields = Object.keys(spec).filter(k => k !== 'duration' && k !== 'count')
    .map(k => spec[k].field);
  if (stdFields.some(f => cfg[f] !== undefined)) {
    stdFields.forEach(f => { if (cfg[f] === undefined) delete def[f]; });
  }
  def.opts = Object.assign({}, cfg.opts || {});
  def.adv = {
    bools: Object.assign({}, (cfg.adv && cfg.adv.bools) || {}),
    topBools: Object.assign({}, (cfg.adv && cfg.adv.topBools) || {}),
    shape: Object.assign({}, (cfg.adv && cfg.adv.shape) || {}),
  };
  if (cfg.dur != null) def.dur = cfg.dur;
  return def;
}

/* 报价参数：与提交体同一立场 —— 标准字段 + 平台级开关 + 形状字段走 `body`，
   型号级布尔 + `opts` 走 `params`（`AssetLib.estimateCost` 的泛型通道）。
   `over` 只给整批估价用（count = 这一组几镜）。 */
export function quoteArgsOf(cfg, catalog, over) {
  const c = isCfg(cfg) ? cfg : cfgOfTake(cfg, catalog);
  if (!c) return null;
  const entry = entryOfThing(c, catalog);
  if (!entry) return null;
  const cap = C();
  const cb = (cap && cap.comboOf) ? cap.comboOf(entry.model, c.combo) : null;
  const caps = shapeCapsOf(entry, c.combo, c.tier);
  const bools = {};
  Object.keys(c.adv && c.adv.bools || {}).forEach(k => {
    bools[k.replace(/^bool_/, '')] = c.adv.bools[k] === '1' || c.adv.bools[k] === true;
  });
  const shape = Object.assign({}, (c.adv && c.adv.shape) || {});
  /* 右栏写回时 DOM 值是字符串；报价体按声明把它折回数（提交体在 createBody 里也是同一判据），
     否则「界面填 37、询价问的是 '37'」，同一规格问出两种价。 */
  extraDeclsOf(entry, { combo: c.combo, tier: c.tier, caps: caps }).shape.forEach(f => {
    if (!Object.prototype.hasOwnProperty.call(shape, f.key)) return;
    if (f.kind === 'int' || f.kind === 'number') {
      const n = Number(shape[f.key]);
      if (Number.isFinite(n)) shape[f.key] = f.kind === 'int' ? Math.round(n) : n;
    }
  });
  /* 标准字段：按 SPEC 的落点逐个带（不在这里写一份「res / ar / tier / size」的名字），
     报价体只认 `pricing.body` 里映射过的本地参数名，多带的键不会发出去。 */
  const std = {};
  const spec = specOf();
  Object.keys(spec).forEach(k => {
    if (k === 'duration' || k === 'count') return;
    const f = spec[k].field;
    if (c[f] === undefined || c[f] === null || c[f] === '') return;
    std[f] = c[f];
  });
  const body = Object.assign(std, {
    count: (over && over.count) || 1,
    duration: c.dur,
    creation_intent: (cb && cb.intent) || '', mode: (cb && cb.mode) || '',
    topBools: Object.assign({}, (c.adv && c.adv.topBools) || {}), caps: caps,
    params: Object.assign({}, bools, c.opts || {}),
  }, shape);
  return { rm: entry.model, prov: entry.group, entry: entry, body: body };
}

/* 报价分组键：同一键的镜头规格完全一样，可以一次询价（count = 条数）。
   键里只放影响价钱的输入 —— 不含 count，那正是要被合并掉的那一项。 */
export function quoteKeyOf(cfg, catalog) {
  const c = isCfg(cfg) ? cfg : cfgOfTake(cfg, catalog);
  if (!c) return '';
  const entry = entryOfThing(c, catalog);
  return keyTextOf([entry ? entry.key : (c.modelKey || c.model),
    c.dur, cfgKeyStdOf(c), c.opts || {}, c.adv || {}, c.combo || '']);
}

/* 报价键里参与计价的**标准字段**：落点只从 SPEC 取（quality 也能进来），不写死清单。 */
function cfgKeyStdOf(c) {
  const spec = specOf();
  const out = [];
  Object.keys(spec).forEach(k => {
    if (k === 'duration' || k === 'count') return;
    out.push(c[spec[k].field]);
  });
  return out;
}

function keyTextOf(v) {
  if (v == null) return '';
  if (typeof v !== 'object') return String(v);
  if (Array.isArray(v)) return '[' + v.map(keyTextOf).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => k + ':' + keyTextOf(v[k])).join(',') + '}';
}

/* 「这一条配置现在的那一行能力」：型号 / 提供方声明 / 判据上下文 / 三处高级声明的那本账。
   审查弹窗画高级控件、读回它们、翻顶层开关都问这一份 —— 页面不自己拼 mode / intent / caps。 */
export function advCtxOf(cfg, catalog) {
  const c = isCfg(cfg) ? cfg : cfgOfTake(cfg, catalog);
  const entry = entryOfThing(c, catalog);
  if (!entry) return null;
  const cap = C();
  const cb = (cap && cap.comboOf) ? cap.comboOf(entry.model, c && c.combo) : null;
  const caps = shapeCapsOf(entry, c && c.combo, c && c.tier);
  return {
    entry: entry, prov: entry.group, model: entry.model, caps: caps,
    ctx: { mode: (cb && cb.mode) || '', intent: (cb && cb.intent) || '', caps: caps, model: entry.id },
    st: (c && c.adv) || { bools: {}, topBools: {}, shape: {} },
  };
}

/* 高级声明：审查弹窗「高级 (N)」要画的那三排（型号布尔 / 平台级顶层开关 / 平台级形状字段）。
   画法与读回仍走 `AdvExtras`（不在这里抄第二套 HTML），这里只把「这一行有哪些项」摊平。 */
export function advDeclsOf(take, catalog, opts) {
  const o = opts || {};
  const c = isCfg(take) ? take : cfgOfTake(take, catalog);
  const entry = (c && entryOfThing(c, catalog)) || o.entry || null;
  const out = { bools: [], topBools: [], shape: [], count: 0, entry: entry };
  if (!entry) return out;
  /* 三排的可见声明只算一份（`extraDeclsOf`）：审查弹窗画什么、`{models}` 写什么、
     摘要印什么，三处问的是同一次过滤（`only` / `need` / `from:'caps.*'`）。 */
  const ex = extraDeclsOf(entry, {
    combo: o.combo !== undefined ? o.combo : (c && c.combo),
    tier: c && c.tier,
  });
  const store = (c && c.adv) || {};
  out.bools = ex.bools.map(b => {
    const prev = (store.bools || {})['bool_' + b.key];
    return Object.assign({}, b, { on: prev === undefined ? b.def : prev === '1' });
  });
  out.topBools = ex.topBools.map(b => {
    const saved = (store.topBools || {})[b.key];
    return Object.assign({}, b, { on: saved === undefined ? b.def : !!saved });
  });
  out.shape = ex.shape.map(f => {
    const saved = (store.shape || {})[f.key];
    return Object.assign({}, f, { value: saved === undefined ? '' : asText(saved) });
  });
  out.count = out.bools.length + out.topBools.length + out.shape.length;
  return out;
}

/* 型号目录里那一条的「时长上限」等判据（chain.js 拆长镜头时读它，不另算一份）。 */
export function modelOf(cfg, catalog) {
  const c = isCfg(cfg) ? cfg : cfgOfTake(cfg, catalog);
  if (!c) return null;
  return entryOfThing(c, catalog);
}

/* ============================================================================
   型号池（统一配置多选型号）：这一批允许用的型号集合。
   每镜按自己的素材 role 集合在池子里挑一型 —— 挑选顺序只有一份，就在这里。
   ========================================================================== */

/* role 的中文名只问公共层（Capabilities.roleZh），页面不自己拼角色名。 */
function roleNameOf(r) {
  const cap = C();
  return (cap && cap.roleZh) ? cap.roleZh(r) : String(r || '');
}

/* 这一镜用到的输入 role → 池子里收得下它的那一型。
   顺序：这一镜现在的型号优先（它已经在池子里、且收得下这些素材）→ 用户勾选的先后。
   一个都收不下 → why 写明缺哪个 role（role 名走公共层），这一镜单独被拦，不整批中止。 */
export function matchModelOf(catalog, keys, roles, preferKey) {
  const cat = catalog || EMPTY;
  const need = (roles || []).filter(Boolean);
  const list = (keys || []).map(k => entryOfModel(k, cat)).filter(Boolean);
  if (!list.length) return { key: '', entry: null, why: '' };
  const hasRole = (e, r) => (e.roles || []).indexOf(r) >= 0;
  const ok = list.filter(e => need.every(r => hasRole(e, r)));
  if (!ok.length) {
    const miss = need.filter(r => !list.some(e => hasRole(e, r)));
    return { key: '', entry: null, why: '所选型号都不收' + (miss.map(roleNameOf).join(' / ') || '这组素材') };
  }
  const prefer = preferKey ? (ok.find(e => e.key === preferKey) || ok.find(e => e.id === preferKey)) : null;
  const hit = prefer || ok[0];
  return { key: hit.key, entry: hit, why: '' };
}

/* 池子里的配置项并集：同一格在几个型号上都有就并成一项，记下「哪几型认领它」。
   取值清单取并集 —— 某一格在 A 型上只有 480p、B 型上有 1080p 时两档都得能选；
   选到某型不收的值，那一镜按该型回落（normalize 的 notes），报数里单独算。 */
export function poolFieldsOf(catalog, keys, opts) {
  const o = opts || {};
  const cat = catalog || EMPTY;
  const list = (keys || []).map(k => entryOfModel(k, cat)).filter(Boolean);
  const out = [], byKey = new Map();
  list.forEach(e => {
    fieldsOf({ model: e.key }, cat, { entry: e, combo: o.combo || '' }).forEach(f => {
      if (!f) return;
      const hit = byKey.get(f.key);
      if (!hit) {
        const item = Object.assign({}, f, { owners: [e.key] });
        byKey.set(f.key, item); out.push(item);
        return;
      }
      hit.owners.push(e.key);
      if (Array.isArray(f.list) && f.list.length) {
        const merged = hit.list.slice();
        f.list.forEach(v => { if (merged.indexOf(v) < 0) merged.push(v); });
        hit.list = merged;
      }
    });
  });
  return out;
}

/* 池子里的「输入模式」并集：各平台的 combo id 不通用，跨型号认的是**这一档收哪些 role**
   （再加 intent）—— 同一个签名在几家都算同一档，就并成一项。 */
export function poolCombosOf(catalog, keys) {
  const cat = catalog || EMPTY;
  const cap = C();
  const list = (keys || []).map(k => entryOfModel(k, cat)).filter(Boolean);
  const out = [], bySig = new Map();
  list.forEach(e => {
    const combos = (cap && cap.combos) ? (cap.combos(e.model) || []) : [];
    combos.forEach(cb => {
      const roles = (cb.roles || []).map(r => r.role).slice().sort();
      const sig = String(cb.intent || '') + '|' + roles.join(',');
      const hit = bySig.get(sig);
      if (hit) { hit.owners.push(e.key); return; }
      const item = { id: cb.id || '', sig: sig, roles: roles, intent: cb.intent || '',
        label: (cap && cap.comboLabel) ? cap.comboLabel(cb) : String(cb.id || ''),
        owners: [e.key] };
      bySig.set(sig, item); out.push(item);
    });
  });
  return out;
}

/* 把「统一模式」解析到某一型的 combo 上：先按 id 命中 → 再按 role 签名命中 →
   都没有就按这一镜的素材让该型号自己回落（记 fellBack，界面上说「按型号回落」）。 */
export function comboForShotOf(spec, entry, roles) {
  const cap = C();
  const model = entry && entry.model;
  const want = plain(spec) ? spec : null;
  if (!cap || !model) return { id: '', fellBack: false };
  if (want && want.id) {
    const byId = cap.comboOf(model, want.id);
    if (byId) return { id: byId.id, fellBack: false };
    if (Array.isArray(want.roles) && want.roles.length && cap.comboCovering) {
      const cover = cap.comboCovering(model, want.roles);
      if (cover) return { id: cover.id, fellBack: false };
    }
  }
  const fb = cap.fallbackCombo ? cap.fallbackCombo(model, '', roles || []) : '';
  return { id: fb || '', fellBack: !!(want && want.id) };
}

/* 稀疏取值：统一配置条上只显示用户真填过的值（空 = 不统一）。
   声明默认值不算「填过」—— 把它显示成已选，用户会以为统一了它。 */
export function sparseFieldsOf(fields, params) {
  const p = plain(params) ? params : {};
  return (fields || []).map(f => {
    if (!f) return f;
    const has = Object.prototype.hasOwnProperty.call(p, f.key);
    const v = has ? p[f.key] : '';
    if (v === '' || v === undefined || v === null) return Object.assign({}, f, { value: '' });
    return Object.assign({}, f, { value: v });
  });
}

/* ==========================================================================
   批量生成与审查弹窗共用的纯件。
   两条 page 链（拆分镜审阅 / 批量范围弹窗）和助手都把「用户选了什么」递成
   { model?, combo?, params?, dur? }，这里统一摊平 → normalize → applyToTake。
   写死的配置名清单在这里一个都没有：选项 / 范围 / 默认值仍是三处声明的事。
   ========================================================================== */

/* 一次「统一 + 逐镜」的选择 → 新候选。只改用户点过的键：先把当前配置整份摊平成
   params 再叠 choice.params，喂回 normalize（它按当前型号声明重新回落并清掉旧键）。
   opts.model 只在底稿没有型号时兜底（此时不能凭空把自动代选说成用户点名）。 */
export function applyChoice(take, choice, opts) {
  const o = opts || {};
  const cat = o.catalog || EMPTY;
  const src = take || {};
  const ch = plain(choice) ? choice : {};
  const keys = ['model', 'combo', 'params', 'dur'].filter(k => ch[k] !== undefined && ch[k] !== '');
  if (!keys.length) return { take: src, cfg: null, notes: [] };
  const baseCfg = cfgOfTake(src, cat);
  const cur = paramsOfCfg(baseCfg);
  const given = plain(ch.params) ? ch.params : {};
  const givenKeys = Object.keys(given);
  const merged = Object.assign({}, cur, given);
  (o.clear || []).forEach(k => { delete merged[k]; });
  const baseEntry = entryOfThing(baseCfg, cat);
  const modelIn = asText(ch.model).trim() || (!baseEntry ? asText(o.model).trim() : '');
  const entry = modelIn ? entryOfModel(modelIn, cat) : baseEntry;
  const modelChanged = !!ch.model && !!entry && !!baseEntry && entry.key !== baseEntry.key;
  const hasDur = ch.dur !== undefined && ch.dur !== null && ch.dur !== '';
  const onlyDur = !ch.model && !ch.combo && !givenKeys.length && hasDur;
  /* 没点名时长就不传：调用方（批量 plannedTake / 审查弹窗 setModel）已经按新型号
     重算过秒数；这里再拿底稿的秒数喂 normalize，会用「区间」放过离散取值清单里
     根本不存在的值（如声明 2/4/6 秒时把 5 秒当成合法）。 */
  const input = onlyDur
    ? { duration: ch.dur }
    : { model: modelIn, params: merged, duration: hasDur ? ch.dur : undefined };
  const r = normalize(input, {
    catalog: cat, base: src, canDur: o.canDur, allowDurOnly: true,
    combo: ch.combo !== undefined ? ch.combo : (baseCfg && baseCfg.combo),
    chain: o.chain !== undefined ? o.chain : (src.linkPrev === 'tail' ? 'tail' : ''),
  });
  if (!r.cfg) return { take: src, cfg: null, notes: r.notes };
  const out = Object.assign({}, src);
  applyToTake(out, r.cfg);
  /* 换型号时报表里全是「新型号不收旧键」——那是真的，全留；没换型号时只报用户点过的键，
     免得这一镜历史上遗留的旧键每次改一格都刷屏。 */
  const notes = (modelChanged || onlyDur) ? r.notes : r.notes.filter(n =>
    givenKeys.some(k => n.indexOf(k) === 0) || /^(时长|接上一镜|型号)/.test(n));
  return { take: out, cfg: r.cfg, notes: notes };
}

/* 换型号：整份配置喂回同一条 normalize，旧键按新声明清掉（审查弹窗与批量共用）。 */
export function rebaseToModel(cfg, model, opts) {
  const r = applyChoice(cfg, { model: model }, opts);
  return { cfg: r.cfg, notes: r.notes };
}

/* 改一个配置格：走同一条认领链（数值夹取、越界回落、三排落位都不在页面里写）。
   '' / null = 清掉这一格（顶部「不统一」也是这个意思）。 */
export function writeParam(cfg, catalog, key, value, opts) {
  const base = isCfg(cfg) ? cfg : cfgOfTake(cfg, catalog);
  const p = paramsOfCfg(base);
  const clearing = value === '' || value === undefined || value === null;
  if (!clearing) p[key] = value;
  const r = applyChoice(base, { params: p }, Object.assign({ clear: clearing ? [key] : [] }, opts));
  return { cfg: r.cfg, notes: r.notes };
}

/* 高级三排的 HTML / 读回 / 磁贴翻转：只有这一处转发 AdvExtras，页面不再各写一份。 */
export function advHtmlOf(cfg, catalog) {
  const a = advCtxOf(cfg, catalog);
  const x = X();
  if (!a || !x || !x.html) return '';
  const st = a.st || {};
  return x.html.bools(a.model, { av: st.bools || {} }).html
    + x.html.topBools(a.prov, a.model, a.ctx, st.topBools || {}).html
    + x.html.shapeFields(a.prov, a.caps, a.ctx, st.shape || {}).html;
}
export function readAdvOf(cfg, catalog, root) {
  const a = advCtxOf(cfg, catalog);
  const x = X();
  if (!a || !x || !x.read || !root) return null;
  const c = isCfg(cfg) ? cfg : cfgOfTake(cfg, catalog);
  const adv = (c && c.adv) || {};
  const ex = x.read({
    root: root, prov: a.prov, ctx: a.ctx, caps: a.caps,
    topBoolState: adv.topBools || {}, shapeState: adv.shape || {},
    bools: x.boolsFromDom(root, adv.bools || {}),
  });
  return { bools: adv.bools || {}, topBools: ex.topBools || {}, shape: ex.shapeFields || {}, bad: ex.bad || [] };
}
export function toggleTopBoolOf(cfg, catalog, key) {
  const a = advCtxOf(cfg, catalog);
  const x = X();
  if (!a || !x || !cfg) return;
  if (!cfg.adv || typeof cfg.adv !== 'object') cfg.adv = { bools: {}, topBools: {}, shape: {} };
  const decl = (x.topBoolDecls(a.prov) || []).find(pair => pair[0] === key);
  const st = x.topBoolStateOf(decl && decl[1], a.ctx);
  cfg.adv.topBools[key] = cfg.adv.topBools[key] === undefined ? !st.def : !cfg.adv.topBools[key];
}

/* 整份配置搬到另一条候选（批量保存 / 补建占位）：写过去之前把目标上多出来的标准键删掉。 */
export function copyCfgTo(target, source, catalog) {
  if (!target || !source) return target;
  const c = isCfg(source) ? source : cfgOfTake(source, catalog);
  if (!c) return target;
  /* 整份搬运 = 连「没有这一项」也搬过去：源没有秒数就把目标上旧的秒数删掉，
     否则 probe-v2 只收 2/4/6 秒时，旧型号留下的 5 秒会赖到提交那一刻才报错。 */
  if (c.dur != null) target.dur = c.dur; else delete target.dur;
  const spec = specOf();
  Object.keys(spec).forEach(k => {
    if (k === 'duration' || k === 'count') return;
    const f = spec[k].field;
    if (c[f] === undefined) delete target[f];
  });
  return applyToTake(target, c);
}

/* 配置指纹：报价分组 / 执行前对账 / 弹窗「仅保存配置」都问这一份，不再各列几个字段。 */
export function cfgStampOf(take, catalog) {
  const c = isCfg(take) ? take : cfgOfTake(take, catalog);
  if (!c) return '';
  return keyTextOf([c.model, c.modelAuto, c.modelKey, c.combo, c.dur,
    cfgKeyStdOf(c), c.opts || {}, c.adv || {}]);
}

/* 报价键：型号空 / 自动代选时按调用方的 resolvedModel 补一型，
   否则「同一条候选改了配置」与「报价时认不出型号」会对不上。 */
export function quoteKeyOfTake(take, catalog, fallback) {
  const cat = catalog || EMPTY;
  const c = isCfg(take) ? take : cfgOfTake(take, cat);
  if (!c) return '';
  const entry = entryOfThing(c, cat);
  let key = entry ? entry.key : (c.modelKey || c.model);
  if (!key && fallback && fallback.id) {
    const hit = entryOfModel(asText(fallback.provider) + '/' + asText(fallback.id), cat)
      || entryOfModel(fallback.id, cat);
    key = hit ? hit.key : asText(fallback.provider) + '/' + asText(fallback.id);
  }
  return keyTextOf([key, c.dur, cfgKeyStdOf(c), c.opts || {}, c.adv || {}, c.combo || '']);
}

/* AI / 助手递来的「改配置」：类型归一，不在这里认键（认键只走 normalize）。 */
export function changeSpecOf(raw) {
  const s = plain(raw) ? raw : {};
  const oneChangeOf = v => {
    const o = plain(v) ? v : {};
    const p = plain(o.params) ? o.params : {};
    const out = { model: asText(o.model).trim(), duration: null, params: {} };
    if (o.duration !== undefined && o.duration !== null && o.duration !== '') {
      const n = Number(o.duration);
      if (Number.isFinite(n) && n > 0) out.duration = Math.round(n);
    }
    Object.keys(p).forEach(k => {
      const x = p[k];
      if (x === undefined || x === null) return;
      out.params[k] = (typeof x === 'object') ? asText(x) : x;
    });
    if (o.shotId !== undefined) out.shotId = asText(o.shotId);
    return out;
  };
  return {
    scope: s.scope === 'listed' ? 'listed' : 'all',
    shotIds: Array.isArray(s.shotIds) ? s.shotIds.map(asText) : [],
    spec: oneChangeOf(s),
    overrides: Array.isArray(s.overrides) ? s.overrides.map(oneChangeOf) : [],
  };
}
