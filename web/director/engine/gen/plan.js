/* 导演台生成域·批量计划与报价：「生成全部分镜」的依赖计划、统一配置合并与整批报价。装配在 ../gen.js，跨域件经 S 取。 */
import { sumQuotes } from '../../chain.js';
import * as ShotCfg from '../../shot-cfg.js';
import { defaultTakeOf, takeBatchOf, takePromptOf } from '../../takes.js';

export function createGenPlan(E, S) {
const {
  durWritable, allShots, ensureChainModel, resolvedModel, shotUsedRoles, shotBlockReason,
  chainWaitWhy, shotQuote, hasRealCandidate, Panel,
} = E;
const { shotAllFailed, chainStateOf } = S;
/* 目录现取（5 秒记忆），与拆分镜审查弹窗同一份；bustCatalog 在弹窗打开时调一次。 */
const catOf = () => ShotCfg.catalogCached(Panel.shotModels(null) || []);
/* 顶部「统一配置」：型号是一个**池子**（可多选），其余项稀疏（空 = 不统一）。 */
const emptyUni = () => ({ models: [], combo: null, params: {} });
/* 这一镜有没有接续镜（统一时长跳过它：打乱长镜头分段，得不偿失）。 */
const isChainedShot = sh => ((sh && sh.candidates) || []).some(c => c && c.linkPrev === 'tail' && !c.firstFrame);
/* 这一镜手上用到的输入 role（首帧 / 尾帧 / 参考图 / 接续上一镜）：型号池按它筛，
   收不下这些素材的型号直接出局。取默认候选那份 —— 它是这一镜的画面基准，
   补建的克隆也克隆自它。 */
const shotPoolRoles = sh => shotUsedRoles(defaultTakeOf(sh) || sh);
/* 这一镜现在的型号（目录键）：它在池子里时优先用回它 —— 用户挑过的不因为统一配置被换掉。 */
const currentModelKeyOf = (sh, cat) => {
  const e = ShotCfg.modelOf(defaultTakeOf(sh) || {}, cat);
  return e ? e.key : '';
};
/* 顶部那一套 + 这一镜的稀疏覆盖：型号 / 模式 / 时长逐镜优先，params 逐键合并，
   逐镜写空值 = 清掉顶部的那一项（「这一镜不要统一种子」）。 */
function mergeChoiceOf(sh, uni, own) {
  const u = uni || emptyUni(), o = own || {};
  const out = {
    model: '', combo: '',
    params: Object.assign({}, u.params || {}),
    dur: null,
    modelWhy: '', comboFellBack: false,
  };
  const cat = catOf();
  const roles = shotPoolRoles(sh);
  /* 型号：逐镜点名 > 型号池自动匹配（收得下这一镜素材的那一型）> 空（沿用候选原型号）。 */
  if (o.model !== undefined) out.model = String(o.model == null ? '' : o.model);
  else if (u.models && u.models.length) {
    const m = ShotCfg.matchModelOf(cat, u.models, roles, currentModelKeyOf(sh, cat));
    out.model = m.key;
    out.modelWhy = m.why;
  }
  /* 模式：逐镜点名 > 统一模式解析到这一镜的型号 > 该型号按自己的素材回落。 */
  if (o.combo !== undefined) out.combo = String(o.combo == null ? '' : o.combo);
  else {
    const entry = out.model ? ShotCfg.entryOfModel(out.model, cat) : null;
    const r = ShotCfg.comboForShotOf(u.combo, entry, roles);
    out.combo = r.id;
    out.comboFellBack = !!r.fellBack;
  }
  if (o.dur !== undefined) out.dur = o.dur;
  Object.keys(o.params || {}).forEach(k => {
    const v = o.params[k];
    if (v === '' || v === undefined || v === null) delete out.params[k];
    else out.params[k] = v;
  });
  return out;
}
/* 一条候选 → 这一批真正要提交的 draft。没点任何配置时逐字走旧路
   （ensureChainModel → plannedTake）；点了才经 shot-cfg 的 applyChoice 认领。 */
function batchDraftOf(sh, c, choice) {
  let draft = JSON.parse(JSON.stringify(c));
  const cat = catOf();
  /* 型号是目录键（平台/型号）：写进候选的是裸 id，键另外落一份（认人不靠裸 id）。 */
  const entry = choice.model ? ShotCfg.entryOfModel(choice.model, cat) : null;
  if (!choice.model) ensureChainModel(sh, draft);
  const savedDur = c && c.dur;
  if (entry) draft.modelKey = entry.key;
  draft = Panel.plannedTake(sh, draft, entry ? Object.assign({}, choice, { model: entry.id }) : choice);
  /* 离散秒数清单（2/4/6 这种）不进 videoPlanOf 的「区间」判据，plannedTake 会把
     已保存的秒数删掉；批量这一路把用户点过的时长当配置，没重选就照旧带着。
     但只带回这一型号真收的秒数：5 秒在只收 2/4 的型号上会到提交那一刻才被拒。 */
  const durAllowed = take => {
    const n = Number(savedDur), rm = resolvedModel(take), cap = window.Capabilities;
    const raw = rm && cap && cap.scopedOptions ? cap.scopedOptions(rm, take.combo) : (rm && rm.options);
    const d = raw && raw.durations;
    if (!Array.isArray(d) || !d.length || !Number.isFinite(n)) return true;
    if (d.length === 2 && Number(d[1]) >= Number(d[0])) {
      return n >= Number(d[0]) && n <= Number(d[1]);
    }
    return d.some(x => Number(x) === n);
  };
  if ((choice.dur === undefined || choice.dur === null) && savedDur != null
    && draft.dur == null && durAllowed(draft)) {
    draft.dur = savedDur;
  }
  const hasCfg = !!(choice.model || choice.combo || Object.keys(choice.params || {}).length || choice.dur != null);
  if (!hasCfg) return { draft, notes: [] };
  const rm = resolvedModel(draft);
  const r = ShotCfg.applyChoice(draft, {
    model: choice.model, combo: choice.combo, params: choice.params, dur: choice.dur,
  }, {
    catalog: cat, chain: draft.linkPrev === 'tail' ? 'tail' : '',
    canDur: durWritable, model: rm && rm.id,
  });
  return { draft: r.cfg ? r.take : draft, notes: r.notes || [] };
}
/* 执行前对账只认这一份指纹：配置（含 opts/adv/时长）+ 文案 / 首尾帧 / 接续 / 参考素材 / 关键帧。 */
function batchFingerprintOf(sh, draft) {
  const t = draft || {};
  return JSON.stringify([ShotCfg.cfgStampOf(t, catOf()), t.prompt, t.firstFrame, t.lastFrame,
    t.linkPrev, t.refImages, t.refVideo, t.refAudio, t.keyframes]);
}
function generationBatchOf(sh) {
  const batch = takeBatchOf(sh);
  return { pending: batch.pending, need: !hasRealCandidate(sh) || shotAllFailed(sh) ? batch.need : 0 };
}
function genAllPlan(choices = new Map(), selection = null, uni = null) {
  const all = allShots();
  const todo = all.filter(sh => { const b = generationBatchOf(sh); return b.pending.length || b.need; });
  const inBatch = new Set(selection ? todo.filter(sh => selection.has(sh)) : todo);
  const ok = [], wait = [], bad = [];
  const deps = new Map(), badWhy = new Map(), prevMap = new Map();
  const takes = new Map(), fresh = new Map(), counts = new Map();
  const drafts = new Map(), sources = new Map(), takeWhy = new Map(), cfgNotes = new Map();
  todo.forEach(sh => {
    const i = all.indexOf(sh), prev = i > 0 ? all[i - 1] : null;
    prevMap.set(sh, prev);
    const choice = mergeChoiceOf(sh, uni, choices.get(sh) || {});
    const batch = generationBatchOf(sh);
    const selected = selection ? selection.get(sh) : { takes: batch.pending, fresh: batch.need };
    const list = selected ? selected.takes.filter(c => batch.pending.includes(c)) : [];
    const freshN = selected ? Math.min(selected.fresh || 0, batch.need) : 0;
    takes.set(sh, list); fresh.set(sh, freshN); counts.set(sh, list.length + freshN);
    let why = '', waiting = false;
    const units = [...new Set([...batch.pending, defaultTakeOf(sh)].filter(Boolean))];
    for (const c of units) {
      const made = batchDraftOf(sh, c, choice), draft = made.draft;
      drafts.set(c, draft);
      cfgNotes.set(c, made.notes);
      /* 型号池里配不上的那一镜：候选自己没问题（它原来的型号还收得下这些素材），
         拦它的是「用户只挑了收不下的型号」—— 这一句要跟着候选一起显示，别只写在报数里。 */
      const reason = shotBlockReason(sh, null, takePromptOf(sh, draft), draft) || choice.modelWhy;
      const cw = draft.linkPrev === 'tail' && !draft.firstFrame ? chainWaitWhy(sh, draft) : '';
      /* 指纹要在所有读回之后取：`shotBlockReason` → `ensureShotCombo` 会把空模式
         回落到这一镜实际能用的那一档（改的就是 draft.combo），早取一秒就成了两份规格。 */
      sources.set(c, batchFingerprintOf(sh, c));
      const canWait = !!(cw && reason === cw && prev
        && (inBatch.has(prev) || chainStateOf(prev) === 'running'));
      takeWhy.set(c, canWait ? '' : reason);
      if (!list.includes(c) && !(freshN && c === defaultTakeOf(sh))) continue;
      if (canWait) waiting = true;
      else if (reason && !why) why = reason;
    }
    if (!list.length && !freshN) return;
    if (why) { bad.push(sh); badWhy.set(sh, why); }
    else if (waiting) { wait.push(sh); deps.set(sh, prev); }
    else ok.push(sh);
  });
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = wait.length - 1; i >= 0; i--) {
      const sh = wait[i], prev = deps.get(sh);
      if (!bad.includes(prev)) continue;
      wait.splice(i, 1); deps.delete(sh); bad.push(sh);
      badWhy.set(sh, '上一镜不能生成：' + (prev.name || '未命名镜头'));
      changed = true;
    }
  }
  return { todo, ok, wait, bad, badWhy, deps, prevMap, takes, fresh, counts,
    drafts, sources, takeWhy, cfgNotes, uni: uni || emptyUni(),
    choices: new Map([...choices].map(([sh, choice]) => [sh, { ...choice }])) };
}

/* 整批报价：同一份「影响价钱的输入」合并成一次询价（`quoteKeyOf` 不含 count，
   条数当 `count` 递进去）。缺金额 / 只报最低消费 / 询价失败 → 计入 unpriced，**绝不当 0**；
   币种不同不合计（`sumQuotes` 那一份判据）。 */
const gaQuoteCache = new Map();
const GA_QUOTE_TTL = 60 * 1000;
/* 键里有型号 / 参数 / 条数，导演台每改一次时长就是一项新键 —— 只增不删的 Map 会一直长。
   写之前清掉过期项，再按插入序把最老的清到上限内（与 `web/domain/assetlib.js` 的 sweepQuoteCache 同一口径）。 */
const GA_QUOTE_MAX = 200;
function sweepGaQuoteCache() {
  const now = Date.now();
  for (const [k, v] of gaQuoteCache) if (now - v.at >= GA_QUOTE_TTL) gaQuoteCache.delete(k);
  while (gaQuoteCache.size > GA_QUOTE_MAX) gaQuoteCache.delete(gaQuoteCache.keys().next().value);
}
async function genAllQuote(plan, opts) {
  const fresh = !!(opts && opts.fresh);
  const groups = new Map();
  plan.ok.concat(plan.wait).forEach(sh => {
    /* 报价按**候选**算：这一镜的几条候选各有各的型号 / 时长 / 形状，
       键一样的那几条并成一次询价（条数递 count）。 */
    const units = (plan.takes.get(sh) || []).slice();
    /* 补建的克隆还没建出来：它们克隆自默认候选，配置一模一样 —— 用默认候选那份键。 */
    const def = defaultTakeOf(sh);
    const freshN = (plan.fresh && plan.fresh.get(sh)) || 0;
    if (freshN && def) for (let k = 0; k < freshN; k++) units.push(def);
    units.forEach(source => {
      const u = plan.drafts.get(source);
      const rm = resolvedModel(u) || {};
      /* 报价键与提交配置同源：opts / adv / 标准字段 / 时长都从这一份 draft 取。 */
      const key = ShotCfg.quoteKeyOfTake(u, catOf(), rm);
      let g = groups.get(key);
      if (!g) { g = { sh, u, n: 0, key, per: new Map() }; groups.set(key, g); }
      g.n += 1;
      g.per.set(sh, (g.per.get(sh) || 0) + 1);
    });
  });
  const rows = await Promise.all([...groups.values()].map(async g => {
    const hit = gaQuoteCache.get(g.key);
    if (!fresh && hit && Date.now() - hit.at < GA_QUOTE_TTL) {
      return { n: g.n, per: g.per, ok: true, amount: hit.per * g.n, currency: hit.currency };
    }
    let r;
    try {
      const q = await shotQuote(g.u || g.sh, { count: g.n });
      const raw = q.r || {};
      r = { ok: !!(raw.ok && typeof raw.amount === 'number'),
        reason: String(raw.reason || (raw.ok ? '平台没有给出可相加的金额' : '平台没有报出这一档的价')),
        amount: raw.amount,
        currency: (q.prov && q.prov.pricing && q.prov.pricing.currency) || '' };
    } catch (e) { r = { ok: false, reason: errText(e, '询价失败') }; }
    if (r.ok && g.n > 0) {
      sweepGaQuoteCache();
      gaQuoteCache.set(g.key, { at: Date.now(), per: r.amount / g.n, currency: r.currency });
    }
    return Object.assign({ n: g.n, per: g.per }, r);
  }));
  /* 逐镜报价：一组询价按条数均摊回各镜（同键同规格，单价一样）。 */
  const perShot = new Map();
  rows.forEach(row => g2shot(row));
  function g2shot(row) {
    (row.per || new Map()).forEach((k, sh) => {
      const e = perShot.get(sh) || { n: 0, unpriced: 0, items: [] };
      e.n += k;
      if (row.ok) e.items.push({ ok: true, amount: row.amount * k / row.n, currency: row.currency });
      else { e.unpriced += k; e.why = e.why || row.reason; }
      perShot.set(sh, e);
    });
  }
  perShot.forEach(e => { e.sum = sumQuotes(e.items); });
  const sum = sumQuotes(rows.map(r => ({ ok: r.ok, amount: r.amount, currency: r.currency })));
  return {
    sum,
    unpriced: rows.filter(r => !r.ok).reduce((n, r) => n + r.n, 0),
    firstWhy: (rows.find(r => !r.ok) || {}).reason || '',
    groups: groups.size,
    perShot,
  };
}
return { catOf, emptyUni, mergeChoiceOf, batchDraftOf, batchFingerprintOf, genAllPlan, genAllQuote };
}
