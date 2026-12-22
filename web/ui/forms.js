/* ============================================================================
   表单族公共件 —— 就地润色 / 润色审阅 / 页内确认 / 通用弹窗 / 提示词表单
   ---------------------------------------------------------------------------
   从 ui.js 切出（一个文件里十几个 `window.<Name>` 面挤在一起）。
   这里只放「弹窗与表单」这一族（含日期选择弹层 DatePicker）；调用点仍是 window.InlinePolish / PromptReview /
   Confirm / UiDialog / PromptForm，一个都没改。每个面仍是自己的 IIFE，彼此只经
   window 面调用；共享的转义与图标仍读 ui.js 的 window.esc / window.icon。
   加载顺序：ui.js（经典）→ forms.js（module，见 shell.html），两者都排在页面模块之前。
   ========================================================================== */
/* 实现按面拆在 web/ui/forms/（base keepBodyScroll / inline-polish / cfg-strip /
   prompt-review / confirm / ui-dialog / prompt-form / date-picker / split-plan），
   每个面仍是自己的 IIFE、彼此只经 window 面调用，本文件只按原顺序装配：
   对外 window 接口与键序不变，调用方零改动。
   本文件是 ESM：shell.html 以 module 挂载，执行在常驻经典脚本之后、app.js 之前
   （表单面只在运行时被读，常驻经典脚本求值期不读它们；ui/ui-pure 仍先行）。 */
import { keepBodyScroll } from './forms/base.js';
import './forms/inline-polish.js';
import './forms/cfg-strip.js';
import './forms/prompt-review.js';
import './forms/confirm.js';
import './forms/ui-dialog.js';
import './forms/prompt-form.js';
import './forms/date-picker.js';
import './forms/split-plan.js';

window.keepBodyScroll = keepBodyScroll;
