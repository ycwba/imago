/* 「按这句改配置」的共用纯件：AI 回的一句话 → 逐镜稀疏覆盖。
   弹窗与侧栏助手都只递「这一批镜头」和一份 choices Map，认键 / 夹取 / 写入仍走 shot-cfg。 */
import { parseJsonLoose } from './util.js';
import * as ShotCfg from './shot-cfg.js';

/* 给 AI 看的镜头清单：id 是唯一锚点，摘要用同一份 summaryOf（不另写配置名清单）。 */
export function boardTextOf(shots, catalog, draftOf) {
  return (shots || []).map(sh => {
    const d = draftOf ? draftOf(sh) : null;
    const sum = d ? ShotCfg.summaryOf(d, catalog) : '';
    return '- ' + String(sh.name || '未命名镜头') + '（id: ' + String(sh.id) + '）：' + (sum || '程序默认');
  }).join('\n');
}

/* 一次问句 → changeSpecOf 归一后的规格。提示词 / 变量 / 型号目录全部由调用方递，
   这里不维护第二份 Skill 文案；非流式，工具循环在 TextAI.chat 外面那一层。 */
export async function askConfigSpec(text, o) {
  const T = (typeof window !== 'undefined') ? window.TextAI : null;
  if (!T || typeof T.chat !== 'function') throw new Error('文字 AI 还没有就绪');
  const opt = o || {};
  const fillSys = (tpl, vals) => (window.TplVars && window.TplVars.fill)
    ? TplVars.fill(tpl, vals) : String(tpl == null ? '' : tpl);
  const sys = (opt.sysCommon ? opt.sysCommon + '\n' : '')
    + fillSys(T.prompt('shot_config'), opt.vars || {});
  const raw = await T.chat(opt.reg, sys,
    '这一批镜头：\n' + (opt.board || '') + '\n\n用户要求：' + String(text || ''),
    Object.assign({ noTools: true }, opt.chatOpts || {}));
  const j = parseJsonLoose(raw);
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('AI 没有给出可用的配置');
  return ShotCfg.changeSpecOf(j);
}

/* 把归一后的规格摊进 choices（逐镜稀疏覆盖，不写顶部 uni）。
   scope=all 的顶层字段给这一批所有镜头，overrides 里点名的那一镜覆盖它；
   空值表示清掉顶部 / 这一镜的那一项。 */
export function applySpecToChoices(spec, shots, choices) {
  const s = spec || {}, all = s.scope === 'all';
  const ids = new Set((s.shotIds || []).map(String));
  const named = new Map((s.overrides || []).filter(x => x && x.shotId).map(x => [String(x.shotId), x]));
  const putSpec = (c, part, key, slot) => {
    const v = part ? part[key] : undefined;
    if (v === undefined || v === null || v === '') return;
    c[slot] = v;
  };
  const merge = (c, part) => {
    Object.keys((part && part.params) || {}).forEach(k => { c.params[k] = part.params[k]; });
  };
  const top = (s.spec) || {};
  const hasTop = !!(top.model || top.duration || Object.keys(top.params || {}).length);
  if (!hasTop && !named.size) return 0;
  let n = 0;
  (shots || []).forEach(sh => {
    const id = String(sh.id), ov = named.get(id);
    const hit = all || ids.has(id);
    if (!hit && !ov) return;
    const c = choices.get(sh) || { params: {} };
    if (!c.params) c.params = {};
    if (hit && (all || hasTop)) { putSpec(c, top, 'model', 'model'); putSpec(c, top, 'duration', 'dur'); merge(c, top); }
    if (ov) { putSpec(c, ov, 'model', 'model'); putSpec(c, ov, 'duration', 'dur'); merge(c, ov); }
    choices.set(sh, c);
    n++;
  });
  return n;
}
