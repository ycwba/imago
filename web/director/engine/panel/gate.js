/* 导演台右栏·生成闸门：提示词长度闸、能不能生成的判定、素材槽守卫与型号下拉选项。装配在 ../panel.js，跨域件经 S 取；document / window 是作用域岛递进来的代理。 */
import { takeHasVideo } from '../../takes.js';

export function createPanelGate(E, S, document, window) {
const {
  cfg, chainModelWhy, chainWaitWhy, promptTextOf,
} = E;
const { shotModels, resolvedModel, SLOT_ROLE, shotGaps, shotInputCaps, shotAdvExtras, conflictNote, provOf } = S;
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
return { NO_PROMPT_WHY, promptLimitOf, promptLimitWhy, promptLimitNote, editorLockedOf, applyEditorLock, shotBlockReason, shotConfigReason, canAddSlot, flashConflict, modelOptionsFor };
}
