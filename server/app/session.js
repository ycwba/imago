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
  const SESSION_TOKEN = (() => {
    const file = path.resolve(ROOT, process.env.DATA_DIR || '.data', '.session');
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
  function ensureSession(req, res) {
    if (hasSession(req)) return;
    res.setHeader('Set-Cookie', SESSION_COOKIE + '=' + SESSION_TOKEN + '; Path=/; HttpOnly; SameSite=Strict');
  }

  return { SESSION_COOKIE, SESSION_TOKEN, hasSession, ensureSession, cookieValue };
}

module.exports = { createAppSession };
