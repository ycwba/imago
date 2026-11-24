/* 「按这句改配置」的共用纯件：AI 回的一句话 → 逐镜稀疏覆盖。
   弹窗与侧栏助手都只递「这一批镜头」和一份 choices Map，认键 / 夹取 / 写入仍走 shot-cfg。 */
import { parseJsonLoose } from './util.js';
import * as ShotCfg from './shot-cfg.js';
import { specTargetsOf, applyPart } from './change-spec.js';

/* 给 AI 看的镜头清单：id 是唯一锚点，摘要用同一份 summaryOf（不另写配置名清单）。 */
export function boardTextOf(shots, catalog, draftOf) {
  return (shots || []).map(sh => {
    const d = draftOf ? draftOf(sh) : null;
    const sum = d ? ShotCfg.summaryOf(d, catalog) : '';
    /* 两条型号硬约束的依据：接上一镜（只能换可接首帧的型号）与已挂几张参考图（新型号上限要够）。 */
    const flags = [];
    if (d && d.linkPrev === 'tail') flags.push('接上一镜');
    const nRef = d && Array.isArray(d.refImages) ? d.refImages.filter(Boolean).length : 0;
    if (nRef) flags.push('参考图 ' + nRef + ' 张');
    return '- ' + String(sh.name || '未命名镜头') + '（id: ' + String(sh.id) + '）：' + (sum || '程序默认')
      + (flags.length ? ' · ' + flags.join(' · ') : '');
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
  /* 镜头清单两边都放：vars 里那份进系统提示词，这里再进一次正文 —— 调用方只递 vars.board
     时也不会让正文的「这一批镜头」空着。 */
  const board = String(opt.board || ((opt.vars && opt.vars.board) || ''));
  const pass = Object.assign({ noTools: true }, opt.chatOpts || {});
  /* 与全站一致走流式：递了 onDelta 就逐字回调（调用方写进那一行提示），没有也仍走 chatStream
     攒全文；只有桩里没给 chatStream 才回退 chat。解析与规格归一完全不变。 */
  const raw = typeof T.chatStream === 'function'
    ? await T.chatStream(opt.reg, sys,
        '这一批镜头：\n' + board + '\n\n用户要求：' + String(text || ''), pass,
        typeof opt.onDelta === 'function' ? opt.onDelta : undefined)
    : await T.chat(opt.reg, sys,
        '这一批镜头：\n' + board + '\n\n用户要求：' + String(text || ''), pass);
  const j = parseJsonLoose(raw);
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('AI 没有给出可用的配置');
  return ShotCfg.changeSpecOf(j);
}

/* 把归一后的规格摊进 choices（逐镜稀疏覆盖）——命中 / 空值 / 合并全走 change-spec 公共内核，
   这里只剩「这一域的字段表」：配置域认 model / duration / params，其余镜头结构一个字都不碰。 */
const CHOICE_FIELDS = { model: 'model', duration: 'dur', params: { slot: 'params', merge: true } };
export function applySpecToChoices(spec, shots, choices) {
  const targets = specTargetsOf(spec, shots, sh => sh.id);
  targets.forEach(({ shot, parts }) => {
    const c = choices.get(shot) || { params: {} };
    if (!c.params || typeof c.params !== 'object') c.params = {};
    parts.forEach(part => applyPart(c, part, CHOICE_FIELDS));
    choices.set(shot, c);
  });
  return targets.length;
}
