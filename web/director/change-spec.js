/* 「AI 只回改动」的共用内核：稀疏变更规格 → 命中判定 + 稀疏叠加。
   配置域（按这句改配置）与拆分镜域（按这句再改镜头）都用这一份 —— 两边只各自递
   「字段表 / 身份锚点」，命中、空值跳过、对象字段合并这三件事全站只有这里一份。

   规格形状（与 shot_config 同形）：
     { scope:'all'|'listed', shotIds:[锚点...], spec:{...顶层共同改动},
       overrides:[{ shotId:锚点, ...这一镜的覆盖 }] }
   语义：顶层 spec 对整批（scope=all）或点名的 shotIds 生效；overrides 点名的那一镜覆盖顶层；
   **没点名的键保持原值，空字符串表示清掉**（这一条由调用方的字段表与 applyPart 保证）。 */

/* 规格里真有改动吗：至少有一个非空、可写的键（身份键 shotId / ref 不算改动）。 */
export function hasAny(part) {
  if (!part || typeof part !== 'object' || Array.isArray(part)) return false;
  return Object.keys(part).some(k => {
    if (k === 'shotId' || k === 'ref') return false;
    const v = part[k];
    if (v === undefined || v === null || v === '') return false;
    return !(Array.isArray(v) && !v.length) && !(typeof v === 'object' && !Object.keys(v).length);
  });
}

/* 稀疏叠加：把 part 里点名的键按 fieldMap 写进 target —— 没点名的一概不碰。
   fieldMap: { 规格键: 目标槽位 | { slot:'目标槽位', merge:true } }
   · 字符串 = 整体赋值（model / duration / prompt / name ...）
   · {merge:true} = 对象字段合并（params：只盖点名的键，不清掉别的）
   返回写了几个键，供调用方报数 / 判空。 */
export function applyPart(target, part, fieldMap) {
  if (!target || !part || typeof part !== 'object') return 0;
  let n = 0;
  Object.keys(fieldMap || {}).forEach(key => {
    const to = fieldMap[key], v = part[key];
    if (v === undefined || v === null || v === '') return;
    const slot = (to && typeof to === 'object') ? to.slot : to;
    if (!slot) return;
    if (to && to.merge) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return;
      const box = target[slot] && typeof target[slot] === 'object' ? target[slot] : (target[slot] = {});
      Object.keys(v).forEach(k => { box[k] = v[k]; n++; });
    } else {
      target[slot] = v;
      n++;
    }
  });
  return n;
}

/* 命中判定：规格 → [{ shot, parts:[顶层规格, 这一镜 overrides] }]。
   anchorOf(shot) 由调用方给身份（配置域 sh.id，拆分镜域 snap 行的 ref）；
   override 的身份键默认读 shotId，拆分镜可以传 anchorKey:'ref'。
   未被命中、又没有 override 的镜头不出现在结果里 —— 它们保持原样。 */
export function specTargetsOf(spec, shots, anchorOf, anchorKey) {
  const s = spec || {}, all = s.scope === 'all';
  const key = anchorKey || 'shotId';
  const ids = new Set((s.shotIds || []).map(String));
  const named = new Map();
  (s.overrides || []).forEach(p => {
    if (!p || typeof p !== 'object') return;
    const a = p[key];
    if (a !== undefined && a !== null && String(a).trim()) named.set(String(a), p);
  });
  const top = (s.spec && typeof s.spec === 'object') ? s.spec : null;
  const hasTop = hasAny(top);
  if (!hasTop && !named.size) return [];
  const out = [];
  (shots || []).forEach(sh => {
    const id = String(anchorOf(sh));
    const ov = named.get(id);
    const hit = all || ids.has(id);
    if (!hit && !ov) return;
    const parts = [];
    if (hit && (all || hasTop) && top) parts.push(top);
    if (ov) parts.push(ov);
    out.push({ shot: sh, parts });
  });
  return out;
}
