/* 设置页跨域状态：注册表与环境密钥只有这一份，各域读导出的活绑定（裸名与拆分前一致），
   写走 setter（导入绑定不能直接赋值）。
   页面每次挂载 setup 先 resetSettingsState() 回到初值，与拆分前「闭包里新建一份」同义；
   域内自有状态仍住各域工厂里，不进这一份。 */

/* 注册表只有**一份真相**：本组件里所有函数都读同一个 REG（TextAI 那几处也吃它）。
   以前这里还往 `window.__REG` 挂一份「给别人读」的引用 —— 全站没有第二个文件读它，
   留着只会让人以为换 REG 要同时换两处（少换一处就是「页面看着更新了、别处还拿旧的」）。 */
export let REG = { providers: [] };
export let envInfo = {};
/* 注册表整份换掉只有这一个出口（账号卡流那边通过 regOf() 现读同一份）。 */
export function setREG(d) {
  REG = d && d.providers ? d : { providers: [] };
  return REG;
}
export function setEnvInfo(d) {
  envInfo = d || {};
  return envInfo;
}
export function resetSettingsState() {
  REG = { providers: [] };
  envInfo = {};
}
