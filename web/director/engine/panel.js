/* 导演台 Panel 域门面：只装配。实现按域在 engine/panel/（model 型号与模式 /
   adv 高级配置与发送计划 / gate 生成闸门 / refs 素材引用 / lines 台词行 /
   editor 右栏编辑器），engine.js 只留状态与接线。
   区间外的名字一律由 createPanel(E) 递进来 —— 这一份里不留第二套工程数据。
   document / window 用参数名遮蔽全局：页面作用域岛递进来的那两份代理继续生效，
   弹层、拖拽示意与键盘监听不会挂到别的常驻页面上。
   跨域件经 S 传递：装配顺序即依赖顺序（后建域在顶部从 S 解构先建域的出口）；
   renderEditor 在最后的 editor 域，先建域的调用点晚绑经 S 调。 */
import { libraryPicChoices as libPicChoices } from '../../ui/index.js';
import { createPanelModel } from './panel/model.js';
import { createPanelAdv } from './panel/adv.js';
import { createPanelGate } from './panel/gate.js';
import { createPanelRefs } from './panel/refs.js';
import { createPanelLines } from './panel/lines.js';
import { createPanelEditor } from './panel/editor.js';

export function createPanel(E, document, window) {
  const S = {};
  /* 逐域 assign：后建域在顶部从 S 解构先建域的出口，合并成一次多参 assign 时
     全部工厂先于 assign 求值，S 还是空的，解构全是 undefined（批次 11 截图时实测抓到）。 */
  Object.assign(S, createPanelModel(E, S, document, window));
  Object.assign(S, createPanelAdv(E, S, document, window));
  Object.assign(S, createPanelGate(E, S, document, window));
  Object.assign(S, createPanelRefs(E, S, document, window));
  Object.assign(S, createPanelLines(E, S, document, window));
  Object.assign(S, createPanelEditor(E, S, document, window));
  const {
    installCapRepaint, shotModels, resolvedModel, SLOT_ROLE, ROLE_ZH, comboLabel,
    shotUsedRoles, shotRoleCounts, plannedTake, shotCombo, shotInputCaps,
    shotAdvCtx, shotAdvExtras, videoPlanOf, shotKeyframes, shotInputEntries,
    NO_PROMPT_WHY, shotBlockReason, shotConfigReason, syncGenGate, canAddSlot,
    provOf, needProv, addRefImage, backfillRefMetaIds, refreshLibRefs, mention,
    addLibPicToShot, bindShotPics, fitRefsToModel, fitRefsNote, linePanelRows,
    lineWhoDatalistHTML, lineRowsHTML, bindLineEditors, lineCntTexts, renderEditor,
  } = S;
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
