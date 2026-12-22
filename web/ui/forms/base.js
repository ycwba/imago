/* 表单族 · 重画弹窗正文时把视口放回去（keepBodyScroll），门面装配见 ../forms.js。 */
/* ---------- 重画弹窗正文时把视口放回去 ----------
   弹窗正文（.pr-body）自己会滚；整片重画它（重新规划 / 正在润色… / 换一版）会让那一栏的
   滚动位被浏览器夹回上限（=0）—— 用户看着就是「点一颗按钮，视角跳回最上面」。
   公共件 Wb.viewport.keep 是唯一实现（在 web/ui/workbench.js，按锚点还视口）；
   这一份文件比 workbench.js 先加载，所以取的时候要判它有没有到位 ——
   没到位就照原样做，**不在这里自己写第二份**。 */
export function keepBodyScroll(el, fn) {
  /* InlinePolish.clear 收场时会把宿主藏掉（它自己的面板要收起来）。过程弹窗的正文格
     在流式结束后接着要给审阅画清单，所以每次落笔前先把宿主亮回来。 */
  if (el) el.hidden = false;
  if (window.Wb && Wb.viewport && Wb.viewport.keep) return Wb.viewport.keep(el, fn);
  return fn();
}
