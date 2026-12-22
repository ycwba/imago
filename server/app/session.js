/* 本机会话令牌：跨重启不变、落盘在数据目录，LOCAL_ONLY 路由的第二道闸。
   装配在 server/app.js。 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function createAppSession(deps) {
  const { root: ROOT, atomicWrite } = deps;

  /* 会话令牌：代理启动时生成一次，随首个页面响应种进 HttpOnly Cookie。
     LOCAL_ONLY 路由除同源检查外还要求这枚 Cookie —— 同源检查认「没有 Origin 的非浏览器调用」，
     于是任意本机进程（curl / 别的脚本）都能直接读 /data、/env-status。Cookie 只有真正加载过
     本工作台页面的浏览器才有，同源之外的页面也拿不到（SameSite=Strict + 跨站已在同源检查里拒）。 */
  const SESSION_COOKIE = 'wb_session';
  /* 令牌跟着数据目录走、**跨重启不变**：页面是常驻的（切页不刷新），以前每次启动随机一串，
     代理重启一次，没刷新过的页面在刷新之前所有本机路由都 401 —— 图片与视频被界面判成
     「已丢失」、列表读不出来，而库根里的文件一份没少。落盘在 <数据目录>/.session，
     读坏了（或写不进去）就退回「每次启动生成一份」，与以前的行为一致。 */
  const sessionFile = path.resolve(ROOT, process.env.DATA_DIR || '.data', '.session');
  let SESSION_TOKEN = (() => {
    const file = sessionFile;
    try {
      const v = fs.readFileSync(file, 'utf8').trim();
      if (/^[0-9a-f]{48}$/.test(v)) return v;
    } catch (e) { /* 第一次跑 / 还没有这个文件：往下生成 */ }
    const v = require('crypto').randomBytes(24).toString('hex');
    try { atomicWrite(file, v); }
    catch (e) { /* 写不进去就退化成每次启动一份，不影响本机可用性 */ }
    return v;
  })();
  function cookieValue(req, name) {
    for (const part of String(req.headers.cookie || '').split(';')) {
      const i = part.indexOf('=');
      if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
    }
    return '';
  }
  /* 会话比对走恒时比较：回环环路上主要是纵深防御，一行级的成本。
     长度对不上时 timingSafeEqual 会抛 —— 先比长度（token 是 48 个 hex，长度不是机密）再比内容。 */
  const hasSession = req => {
    const got = cookieValue(req, SESSION_COOKIE);
    return typeof got === 'string' && got.length === SESSION_TOKEN.length
      && crypto.timingSafeEqual(Buffer.from(got, 'utf8'), Buffer.from(SESSION_TOKEN, 'utf8'));
  };
  const cookieHeader = () => SESSION_COOKIE + '=' + SESSION_TOKEN + '; Path=/; HttpOnly; SameSite=Strict';
  function ensureSession(req, res) {
    if (hasSession(req)) return;
    res.setHeader('Set-Cookie', cookieHeader());
  }
  /* 令牌轮换（设置页「轮换会话令牌」）：先落盘、成功才换内存里的现行值 ——
     落盘失败就不轮换，免得重启后旧令牌复活、新令牌反而失效。
     语义：旧令牌立即失效（抄走的副本、别的浏览器配置里存的那份都 401）；
     发起轮换的响应带新 Set-Cookie，当前标签无感续上；同一浏览器其它标签共用
     同一份 Cookie 罐，下一次请求自动带新值，不用刷新。别的浏览器/配置要重新
     打开工作台页面才会领到新令牌。 */
  function rotateSession() {
    const v = crypto.randomBytes(24).toString('hex');
    try { atomicWrite(sessionFile, v); }
    catch (e) { return { ok: false, why: '令牌文件写不进去（' + ((e && e.code) || (e && e.message) || e) + '），没有轮换' }; }
    SESSION_TOKEN = v;
    return { ok: true, cookie: cookieHeader() };
  }
  const tokenOf = () => SESSION_TOKEN;

  return { SESSION_COOKIE, get SESSION_TOKEN() { return SESSION_TOKEN; },
    hasSession, ensureSession, cookieValue, rotateSession, tokenOf };
}

module.exports = { createAppSession };
