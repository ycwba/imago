/* /assets-usage：本机资产库磁盘用量（只读，不写不删）。 */
'use strict';
const { sendJson, fail } = require('./http.js');
function createUsageRoutes(ctx) {
  const localUsageScan = ctx.localUsageScan;
  async function handleUsage(req, res, dataPath) {
    if (dataPath === '/assets-usage' && req.method === 'GET') {
      try {
        /* 「重新数一遍」按钮带 ?fresh=1 绕过 30s 缓存：用户点名重算就得真的重算；
           页面挂载时的自动装载不带参数，账没动就走缓存。 */
        const fresh = /[?&]fresh=1/.test(req.url || '');
        const u = await localUsageScan(fresh);
        sendJson(res, 200, u);
      } catch (e) {
        fail(res, 500, '数不出本机资产库：' + ((e && e.message) || e));
      }
      return;
    }
    return false;
  }
  return { handleUsage };
}
module.exports = { createUsageRoutes };
