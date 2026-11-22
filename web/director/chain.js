/* 接续拆分镜与依赖式批量生成的纯算法。
   engine 只调用；这里不碰 DOM、不读 window，定时 / 轮询 / 取帧由调用方注入，便于单测。
   分工：
     shotPlacement  全片顺序 + 每一镜的上一镜 / 下一镜（「上一镜是谁」只在这一处算）
     chainDeps      哪些镜头在等上一镜的尾帧、等的是谁、为什么还没得接
     splitLongShots 长镜头按接续型号拆成几段（总秒数守恒，第二段起 chain:'tail'）
     pickChainModel 从可用型号里挑能接首帧、且能覆盖该段时长的型号
     takeQuoteKeyOf 一次报价的稳定键（时间线成交条那一份）（不含 count，方便把同一规格的多镜合并成一次询价）
     sumQuotes      把多次询价结果收成一份账（缺金额绝不当 0、多币种不合并）
     runWithDeps    依赖式调度器：只把真正在提交的那一下算进并发名额 */

import { byCreated } from './takes.js';

const CODE_WHY = {
  'no-prev': '这是第一个镜头，没有上一镜可接',
  waiting: '等上一镜出画面后才能接它的尾帧',
  'no-frame': '上一镜还没有可用画面，先单独生成它',
};

/* 全片顺序（跨场景连续）：每一镜带上它在哪一场、第几镜、上一镜与下一镜。
   接续只看「片子里排在它前面的那一镜」，与场景边界无关 —— 一场的最后一句后面接下一场的第一句，
   这在成片里就是相邻的两个镜头。 */
export function shotPlacement(scenes) {
  const out = [];
  (scenes || []).forEach((sc, sceneIndex) => {
    ((sc && sc.shots) || []).forEach((shot, shotIndex) => {
      out.push({ shot, scene: sc, sceneIndex, shotIndex, prev: null, next: null });
    });
  });
  out.forEach((p, i) => {
    p.prev = i > 0 ? out[i - 1].shot : null;
    p.next = i + 1 < out.length ? out[i + 1].shot : null;
  });
  return out;
}

/* 上一镜是否已经有一张能当首帧的画面（静态尾帧 / 画面切片 / 已成功的候选）。
   只回答「有没有」，取哪一张由 engine 的 resolveChainFrame 决定。
   ⚠ 画面切片要**跳过删除中的那几张**（`k.deleted`：生成循环结束才从数组移除，
   panel.js 的 shotKeyframes 同一口径）—— 判定不滤，接续镜就会拿一张用户已经删掉的
   切片当首帧提交，或在该等上一镜的时候被判成「能接」。 */
export function hasTailFrame(sh) {
  if (!sh) return false;
  const list = (sh.candidates || []).filter(c => c && typeof c === 'object');
  /* 尾帧与画面切片现在住在**候选**身上：这一镜哪一条候选有，就算这一镜有。 */
  if (list.some(c => c.lastFrame)) return true;
  if (list.some(c => (c.keyframes || []).some(k => k && k.assetId && !k.deleted))) return true;
  return list.some(c => c.status === 'succeeded' && c.url);
}

/* 上一镜的「参考候选」：选中的那条 → 最早创建的成功候选 → 最早创建的那条。
   确定规则：候选数组的排序会随生成结果重排（出片的往前排），按顺序取会跟着漂 ——
   接续取的是「上一镜的那一版画面」，它必须稳定。 */
export function tailCandOf(sh) {
  const list = ((sh && sh.candidates) || []).filter(c => c && typeof c === 'object');
  if (!list.length) return null;
  const sel = list.find(c => c.vid === sh.selId);
  if (sel) return sel;
  const ok = list.filter(c => c.status === 'succeeded' && c.url).sort(byCreated);
  return ok[0] || list.slice().sort(byCreated)[0] || null;
}

/* 这一镜有没有候选挂着接续（接上一镜的尾帧）：接续标记在候选身上。 */
export function chainMarkOf(sh) {
  return ((sh && sh.candidates) || []).some(c => c && c.linkPrev === 'tail' && !c.firstFrame);
}

export function isRunning(sh) {
  return ((sh && sh.candidates) || []).some(c => c && ['creating', 'queued', 'running'].includes(c.status));
}

/* 这一批镜头里谁在等上一镜。`opts.pending` 是「已经排进本批、马上会提交」的镜头集合：
   上一镜自己还没出画面、但它在同一批里等着跑，那这一镜就是「等」，不是「永远不能生成」。
   返回项：{ shot, prev, ok, code, why }；ok=false 时 code / why 说明卡在哪。 */
export function chainDeps(shots, opts) {
  const list = shots || [];
  const pending = (opts && opts.pending) || null;
  return list.map((sh, i) => {
    if (!sh || !chainMarkOf(sh)) return { shot: sh, prev: null, ok: true, code: '', why: '' };
    const prev = i > 0 ? list[i - 1] : null;
    if (!prev) return { shot: sh, prev: null, ok: false, code: 'no-prev', why: CODE_WHY['no-prev'] };
    if (hasTailFrame(prev)) return { shot: sh, prev, ok: true, code: 'ready', why: '' };
    if (isRunning(prev) || (pending && pending.has(prev))) return { shot: sh, prev, ok: false, code: 'waiting', why: CODE_WHY.waiting };
    return { shot: sh, prev, ok: false, code: 'no-frame', why: CODE_WHY['no-frame'] };
  });
}

/* 挑接续型号：优先当前型号（它已经能接首帧时不必换），其次同时支持首尾帧的型号，
   再次只支持首帧的；同一档里取时长上限最大的（少拆一段就少一道缝）。
   `duration` / `supportsDuration` 给了才按时长筛；不给时只按能力排序。 */
export function pickChainModel(models, currentModel, duration, supportsDuration) {
  const list = (models || []).filter(m => m && m.first);
  if (!list.length) return null;
  const fits = m => (!duration || typeof supportsDuration !== 'function' ? true : !!supportsDuration(m, duration));
  const cur = list.find(m => m.id === currentModel);
  if (cur && fits(cur)) return cur;
  const byMax = (a, b) => (Number(b.max) || 0) - (Number(a.max) || 0);
  const both = list.filter(m => m.last && fits(m)).sort(byMax);
  if (both.length) return both[0];
  const only = list.filter(fits).sort(byMax);
  return only[0] || null;
}

/* 接续挂着、又没显式首帧时，这一镜该不该换型号、换成谁（null = 保持现状）。
   与 pickChainModel 的分工：这里管「动不动」，pickChainModel 管「换成谁」。
   · 存过的型号在清单里且能接首帧 → 不动（用户挑过的那一型不因为接续被换掉）；
   · 存过的型号明确不支持首帧、又不是程序挑的 → 不动（由界面 chainModelWhy 把那句话说出来）；
   · 清单里找不到存过的型号 = 下架 / 换平台，按接续能力重挑 —— 但只在 `settled`
     （能力清单整体落定）之后才许下这个结论：清单是逐家到货的，没落定时「找不到」
     多半只是那一家还没回来，这时重挑会把一份合法存档型号悄悄换掉、再记一次
     「接续型号按能力收正」（判据 tests/e2e/director-boot-quiet.cjs）。
   型号槽是空的 / 「auto」时没有存档要保护，到货几家就先挑几家。 */
export function chainModelRepick(c, list, settled) {
  if (!c) return null;
  const stored = c.model && c.model !== 'auto' ? (list || []).find(m => m.id === c.model) : null;
  if (stored) {
    if (stored.first) return null;
    if (c.modelAuto !== 'chain') return null;
  } else if (c.model && c.model !== 'auto' && (c.modelAuto !== 'chain' || !settled)) {
    return null;
  }
  return pickChainModel(list || [], '', 0, null);
}

/* 按句号 / 问号 / 分号 / 换行切句；句子不够分段时按字符数切。
   每段只拿自己那一截，**不把整段提示词重复发给每一段**。 */
function splitText(text, n, durs) {
  const s = String(text == null ? '' : text).trim();
  if (!s) return new Array(n).fill('');
  const parts = (s.match(/[^。！？；!?;\n]+[。！？；!?;\n]?/g) || [s]).map(x => x.trim()).filter(Boolean);
  const total = durs.reduce((a, b) => a + b, 0) || 1;
  if (parts.length >= n) {
    const out = [];
    let at = 0;
    for (let i = 0; i < n; i++) {
      const want = i === n - 1 ? parts.length - at
        : Math.max(1, Math.min(parts.length - at - (n - i - 1), Math.round(parts.length * durs[i] / total)));
      out.push(parts.slice(at, at + want).join('').trim());
      at += want;
    }
    if (at < parts.length) out[n - 1] += parts.slice(at).join('');
    return out;
  }
  const chars = Array.from(s);
  const out = [];
  let at = 0;
  for (let i = 0; i < n; i++) {
    const left = chars.length - at;
    const slots = n - i;
    if (i === n - 1) { out.push(chars.slice(at).join('').trim()); at = chars.length; break; }
    let take = Math.round(chars.length * durs[i] / total);
    take = Math.max(1, Math.min(left - (slots - 1), take));
    out.push(chars.slice(at, at + take).join('').trim());
    at += take;
  }
  return out;
}

/* 按总秒数均分：总和严格等于原时长、每段都是整数，并落在 [min,max] 内。
   返回 null = 拆不成合法片段（太短 / 型号没声明区间 / 均分后越界）。 */
function distribute(total, n, min, max) {
  if (!(n >= 2) || !(max >= 1)) return null;
  const base = Math.floor(total / n), rem = total - base * n;
  const out = Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0));
  if (out.some(d => d < Math.max(1, min) || d > max)) return null;
  return out;
}

const NAME_MAX = 12;
function segName(base, suffix) {
  const s = String(base == null ? '' : base).trim() || '镜头';
  const room = Math.max(1, NAME_MAX - suffix.length);
  return s.slice(0, room) + suffix;
}

/* 长镜头拆分。只在**没有任何可用视频型号能覆盖整段时长**时拆：
   有一家能吃下就整段交给它，多拆一段就多一道缝、多花一次钱。
   items 是审查弹窗那一层的条目（{ key, scene, name, dur, text, note, label, … }）。
   opts: { models, canDur, currentModel, maxName, keep }
     models = [{ id, name, min, max, first, last }]
     keep(it) = 真时该条原样放行不拆（统一格式里带 ref 的现有镜头）
   canDur=false（本机没有声明时长区间的型号）时整段不动 —— 没有秒数依据，不替平台编。
   返回 { items, split, added, impossible, note, picDropped }：
     split      有几个原镜头被拆开
     added      多出来几条（总条数 - 原条数）
     impossible [{ item, why }]：太长但拆不成合法片段，原样保留，交给落盘后的逐镜 clamp
     note       给审查弹窗的一句报数（没有拆分时为空串）
     picDropped 因接上一镜而不能挂的随附图号（下标；首尾帧与参考图互斥） */
export function splitLongShots(items, opts) {
  const o = opts || {};
  const list = items || [];
  const allModels = (o.models || []).filter(m => m && Number(m.max) > 0);
  const allMax = allModels.reduce((m, x) => Math.max(m, Number(x.max) || 0), 0);
  const out = [];
  const impossible = [];
  const picDropped = [];
  /* 接上一镜 = 首尾帧模式，同一次请求不能再带参考图。整条接续的镜头在这里把图摘掉并记下，
     由审查弹窗与落盘报告照实说；不接续的镜头不动（拆分后的第 1 段仍归它）。 */
  const dropChainPics = src => {
    if (!src || src.chain !== 'tail') return src;
    const pics = Array.isArray(src.pics) ? src.pics : [];
    if (!pics.length) return src;
    pics.forEach(i => picDropped.push(i));
    return Object.assign({}, src, { pics: [] });
  };
  let split = 0, added = 0;
  if (o.canDur === false || !allMax) {
    return { items: list.map(dropChainPics), split: 0, added: 0, impossible, note: '', picDropped };
  }
  list.forEach(src => {
    if (!src) { out.push(src); return; }
    /* `keep` 命中的条目**原样放行**（统一格式里带 ref 的现有镜头）：它们的时长是落盘时
       按各自型号夹过的，再按接续型号拆段等于把已经生成过内容的镜头换成空壳。 */
    if (o.keep && o.keep(src)) { out.push(src); return; }
    const total = Math.round(Number(src.dur));
    /* 行上带显式型号时，上限按**那个型号**声明的区间；没有才退回「全型号最大」。 */
    const rowEntry = (src.cfg && src.cfg.model)
      ? (o.models || []).find(m => m && m.id === src.cfg.model) || null : null;
    const rowMax = rowEntry && Number(rowEntry.max) > 0 ? Number(rowEntry.max) : 0;
    if (!Number.isFinite(total) || total <= 0 || total <= (rowMax || allMax)) {
      out.push(dropChainPics(src));
      return;
    }
    const chainPick = pickChainModel(o.models, o.currentModel || '', 0, null);
    /* 分段用的型号与「第 1 段能保留的显式型号」是两件事：
       · 显式型号能接首帧 → 每一段都用它；
       · 显式型号不收首帧：
           - 这一行本身是接续镜（chain:'tail'）→ 整条改用接续型号（记一条说明）；
           - 只是长镜头要拆 → 第 1 段保留显式型号，第 2 段起换接续型号（也记一条说明）。
       没有显式型号的老路径一个字都不变：整行按程序挑的接续型号拆。 */
    /* 显式型号能接首帧 → 每一段都用它；不能接、而这一行本来不接续 → 只有第 1 段能用它。 */
    const explicitAll = !!(rowEntry && rowEntry.first);
    const explicitFirst = !!(rowEntry && !rowEntry.first && src.chain !== 'tail');
    /* 分段的区间按谁算：显式型号自己声明了区间就用它（每段都得落进去），
       没声明（或只能用于第 1 段）就按接续型号的区间算 —— 后续段必须能接首帧。 */
    let model = chainPick;
    if (explicitAll && Number(rowEntry.max) > 0) model = rowEntry;
    const min = Math.max(1, Number(model && model.min) || 0,
      explicitFirst ? (Number(rowEntry.min) || 0) : 0);
    const max = Math.min(Number(model && model.max) || 0,
      explicitFirst && Number(rowEntry.max) > 0 ? Number(rowEntry.max) : Infinity);
    if (!model || !(max > 0)) {
      const kept = dropChainPics(src);
      out.push(kept);
      impossible.push({ item: kept, why: explicitFirst
        ? '「' + (rowEntry.name || rowEntry.id) + '」不收首帧，而这一镜也找不到能接首帧的接续型号'
        : '没有支持首帧、又声明了时长区间的接续型号' });
      return;
    }
    const n = Math.ceil(total / max);
    const durs = distribute(total, n, min, max);
    if (!durs) {
      const kept = dropChainPics(src);
      out.push(kept);
      impossible.push({ item: kept, why: '总时长 ' + total + ' 秒，按 ' + (model.name || model.id)
        + ' 每段 ' + min + '–' + max + ' 秒拆不成至少两段合法的接续片段' });
      return;
    }
    const texts = splitText(src.text, n, durs);
    const maxNameLen = Number(o.maxName) > 0 ? Number(o.maxName) : NAME_MAX;
    const base = dropChainPics(src);
    for (let i = 0; i < n; i++) {
      const suffix = n > 1 ? '（' + (i + 1) + '/' + n + '）' : '';
      /* 第 1 段保留显式型号（它不接续、用不着首帧）；其余段都是程序代选的接续型号。
         显式型号自己能接首帧时，每一段都留着它 —— 那不是「程序代选」。 */
      const keepExplicit = explicitAll || (i === 0 && explicitFirst);
      const segModel = keepExplicit ? rowEntry : model;
      const programPicked = !keepExplicit;
      const next = Object.assign({}, base, {
        key: String(src.key == null ? '' : src.key) + suffix,
        name: segName(src.name, suffix).slice(0, maxNameLen),
        dur: durs[i],
        text: i === 0 ? texts[0] : (texts[i] + '（第 ' + (i + 1) + ' 段，延续上一段结尾）'),
        chain: i === 0 ? (src.chain === 'tail' ? 'tail' : '') : 'tail',
        line: i === 0 ? src.line : '',
        who: i === 0 ? src.who : '',
        note: i === 0 ? src.note : '',
        label: String(src.label || '') + (n > 1 ? ' · 第 ' + (i + 1) + '/' + n + ' 段' : ''),
        /* `chainModel` 只给**程序代选**的型号（落盘时写 model + modelAuto:'chain'）；
           显式型号走 cfg.model，这里留空 —— 两个来源不混。 */
        chainModel: programPicked ? model.id : '',
        splitOf: src.key,
      });
      /* 拆出来的每一段继承整份配置（型号 / 标准字段 / opts / adv）：第 1 段沿用，
         后续段只把型号换成接续型号（深拷贝一份，改一段不牵动另一段）。 */
      if (src.cfg && typeof src.cfg === 'object') {
        const segCfg = JSON.parse(JSON.stringify(src.cfg));
        segCfg.model = segModel.id;
        /* 时长也跟着分段走：落盘时 `applyToTake` 会按 cfg.dur 再写一次候选，
           不跟着改就会把整段 30 秒写回一条 10 秒的接续片段上。 */
        segCfg.dur = durs[i];
        if (keepExplicit) { segCfg.modelChosen = true; segCfg.modelAuto = ''; }
        else if (programPicked) { segCfg.modelChosen = false; segCfg.modelAuto = 'chain'; }
        next.cfg = segCfg;
      }
      /* 第 2 段起一定是接续段：原镜头的随附图只留在第 1 段，不能复制给后续段。 */
      if (i > 0) next.pics = [];
      out.push(next);
    }
    split++;
    added += n - 1;
  });
  const note = split
    ? '已把 ' + split + ' 个超过所有型号上限的镜头拆成接续片段（共多出 ' + added
      + ' 条，第二段起接上一镜尾帧）'
    : '';
  return { items: out, split, added, impossible, note, picDropped };
}

/* 报价稳定键：同一条键的镜头规格完全一样，可以合并成一次询价（count = 条数）。
   不含 count —— 那正是要被合并掉的那一项。键里只放影响价钱的输入。 */
function stable(v) {
  if (v == null) return '';
  if (typeof v !== 'object') return String(v);
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => k + ':' + stable(v[k])).join(',') + '}';
}
export function takeQuoteKeyOf(take, ctx) {
  const t = take || {};
  const c = ctx || {};
  return [
    c.provider || '', c.model || '',
    t.dur == null ? '' : t.dur,
    t.res || '', t.tier || '', t.ar || '', t.size || '',
    c.intent || '', c.mode || '',
    stable(c.topBools), stable(c.shapeFields), stable(c.caps),
    t.combo || '', c.combo || '',
  ].join('|');
}

/* 报价合计：只加 `ok && typeof amount === 'number'` 的那几笔。
   缺金额 / 只报最低消费 / 询价失败 → 计入 unpriced，绝不当 0；
   币种不同不合并成一个总数（返回 mixed=true 与按币种分开的账）。 */
export function sumQuotes(list) {
  let total = 0, priced = 0, unpriced = 0;
  const byCurrency = new Map();
  (list || []).forEach(r => {
    if (!r || !r.ok || typeof r.amount !== 'number' || !Number.isFinite(r.amount)) { unpriced++; return; }
    priced++;
    total += r.amount;
    const cur = String(r.currency || '');
    byCurrency.set(cur, (byCurrency.get(cur) || 0) + r.amount);
  });
  const currencies = [...byCurrency.keys()];
  const mixed = currencies.length > 1;
  return {
    total: mixed ? null : total,
    priced,
    unpriced,
    currencies,
    byCurrency: [...byCurrency.entries()].map(([currency, amount]) => ({ currency, amount })),
    mixed,
  };
}

/* 依赖式调度器：每个 item 在提交前先等它的依赖（上一镜）跑完。
   · limit 只包住 run(item) 这一段（提交窗口），等待依赖的时间不占名额；
   · 依赖失败 → onBlocked(item, dep) 并级联（它后面的依赖它的 item 也会被 block）；
   · stateOf(item) 返回 'done' | 'failed' | 'running' | 'todo'（缺省 'todo'）；
   · wait(dep) 由调用方注入（轮询 / deferred），返回后重新问 stateOf。
   run 抛错按失败处理，不终止其它分支。返回与 items 等长的数组：
   [{ item, ok, blocked, error }]。 */
export async function runWithDeps(spec) {
  const s = spec || {};
  const items = s.items || [];
  const limit = Math.max(1, Number(s.limit) || 1);
  const stateOf = s.stateOf || (() => 'todo');
  const wait = s.wait || (() => Promise.resolve());
  const onBlocked = s.onBlocked || (() => {});
  const depOf = typeof s.deps === 'function' ? s.deps
    : it => (s.deps instanceof Map ? s.deps.get(it) : ((s.deps || {})[it] || null));
  let slots = limit;
  const queue = [];
  const acquire = () => (slots > 0 ? (slots--, Promise.resolve()) : new Promise(res => queue.push(res)));
  const release = () => {
    slots++;
    const next = queue.shift();
    if (next) { slots--; next(); }
  };
  const outs = new Array(items.length);
  const failed = new Set();
  await Promise.all(items.map(async (it, i) => {
    const dep = depOf(it);
    if (dep) {
      if (failed.has(dep)) {
        outs[i] = { item: it, ok: false, blocked: true, error: null };
        failed.add(it);
        onBlocked(it, dep);
        return;
      }
      if (stateOf(dep) !== 'done') {
        await wait(dep);
        if (stateOf(dep) !== 'done') {
          outs[i] = { item: it, ok: false, blocked: true, error: null };
          failed.add(it);
          onBlocked(it, dep);
          return;
        }
      }
    }
    await acquire();
    try {
      outs[i] = { item: it, ok: true, blocked: false, error: null, value: await s.run(it) };
    } catch (e) {
      outs[i] = { item: it, ok: false, blocked: false, error: e };
      failed.add(it);
    } finally {
      release();
    }
  }));
  return outs;
}
