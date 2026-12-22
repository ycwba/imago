/* 本机环境体检（GET /sys-status 的数据）：进程、目录、出站代理、健康、转发闸。
   转发闸在路由装配（server/routes/dispatch.js）里建，体检调用时经 getRelayStatus 现取。
   装配在 server/app.js。 */
'use strict';
const fs = require('fs');

function createSysStatus(deps) {
  const { outboundProxy, healthStatus, getRelayStatus,
    REGISTRY, APP_VERSION, PORT, ROOT, dataDirPath, localRoot, RENDER_DIR } = deps;

  /* ---------- 本机环境体检（GET /sys-status，只同源） ----------
     代理这一侧只报它自己知道的事：进程版本 / 端口、三个落盘目录、出站代理、健康账、转发闸。
     成片由页面逐帧合成，浏览器编不编得动 H.264 只有页面问得出来（MediaBackend.probe → Api.exportCaps），
     这里不再探任何外部工具、也不起子进程。整份按进程缓存，?fresh=1 强制重算。 */
  let _sysStatus = null;
  function firstLine(s) { return String(s || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean)[0] || ''; }
  const cap120 = s => (s.length > 120 ? s.slice(0, 120) + '…' : s);
  function dirState(dir) {
    let st = null;
    try { st = fs.statSync(dir); } catch (e) { return { 路径: dir, 状态: '还没建（第一次用到时代理自己会建）' }; }
    if (!st.isDirectory()) return { 路径: dir, 状态: '路径上有个同名的文件，不是目录 —— 要移走它' };
    try { fs.accessSync(dir, fs.constants.W_OK); } catch (e) { return { 路径: dir, 状态: '存在但写不进去（只读、权限，或被别的进程占着）' }; }
    return { 路径: dir, 状态: '可写' };
  }
  function sysStatus(fresh) {
    /* 出站代理那一段每次现算（它 30 秒一份缓存、跟着代理软件开关变），不跟着整份体检结果一起缓存 */
    const px = outboundProxy();
    const proxyField = {
      状态: px.cfg ? ('走 ' + px.cfg.label) : '直连',
      来源: px.src || '没检测到（环境变量 HTTPS_PROXY / HTTP_PROXY / ALL_PROXY 与 Windows 系统代理都没有）',
      绕过: '回环 / 内网 / 链路本地地址与 NO_PROXY 里列的一律直连；.env 里写 PROXY_OFF=1 可整体关掉',
    };
    /* 健康那一份也每次现算：它说的就是「现在这一刻」—— 存活多久、最后一次干活是什么时候、
       异常有没有新长出来。跟着整份体检缓存走的话，缓存期间出的异常会在界面上「晚 5 秒～下一次重探」才露出来，
       而这一格存在的意义正是「刚坏的那一下也要看得见」。 */
    const healthField = healthStatus();
    /* 转发闸那一份也每次现算：它报的就是「这一家有几条正在打、排了几条」，
       跟着整份体检缓存走的话，刚被限流那一下界面上看不见（与「健康」同一立场）。 */
    const relayField = getRelayStatus()();
    const live = { 出站代理: proxyField, 健康: healthField, 转发: relayField };
    if (_sysStatus && !fresh) { Object.assign(_sysStatus, live); return Promise.resolve(_sysStatus); }
    /* 目录段保留：FCPXML 的 file:/// 路径靠它。浏览器侧导出能力不在这里 ——
       那只有页面问得出来（MediaBackend.probe → Api.exportCaps）。 */
    _sysStatus = {
      ...live,
      at: Date.now(),
      代理: { 版本: REGISTRY.version, 产品版本: APP_VERSION, 端口: PORT, 目录: ROOT, 进程: process.version },
      目录: { 数据: dirState(dataDirPath()), 资产: dirState(localRoot()), 渲染: dirState(RENDER_DIR) },
    };
    return Promise.resolve(_sysStatus);
  }

  return { sysStatus, firstLine, cap120, dirState };
}

module.exports = { createSysStatus };
