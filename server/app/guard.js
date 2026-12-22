/* 同源与主机护栏：Host 白名单、Sec-Fetch/Origin 同源判定、本机路由清单、
   relay 前缀清单、只收 POST 的命令清单。分发进表之前先跑这几道闸
   （server/routes/dispatch.js 的 handleRequest）。装配在 server/app.js。 */
'use strict';
const os = require('os');
const net = require('net');

function createAppGuard(deps) {
  const { envWarns, BIND, isLoopbackAddr, REGISTRY, CUSTOM_RELAY } = deps;

  /* ---------- 同源保护 ----------
     /data 里存着设置（含 API 密钥）与工作区，/env-status 暴露密钥尾号，
     /local-assets 是本机生成的素材清单，/cloud 会带着账号密码出网，/fcpxml 会写盘到渲染目录与本机资产库。
     代理的 CORS 是全站放开的（Access-Control-Allow-Origin: *），不加这一层的话
     任何网页都能跨域把这些读走 —— 和之前 .env 能直接下载是同一类问题。
     判定规则（比"固定 localhost"更准，也不牺牲局域网访问）：
       · 没有 Origin 头（curl、<img>/<video> 这类不带 Origin 的请求）→ 视为本机调用，放行；
       · 有 Origin → 只认「本机回环名（localhost / 127.x / ::1）」与本机各网卡的 IP，
         且端口必须与本次请求的 Host 一致。
     这样用 http://192.168.x.x:5175 打开工作台照样能用（Origin 是本机网卡 IP）；
     而跨站页面（evil.com）与 DNS rebinding（页面来源是域名）都会被拒 —— 这里不认任何域名。 */
  let localIps = new Set(), localIpsTs = 0;
  function refreshLocalIps() {
    const out = new Set();
    try {
      Object.values(os.networkInterfaces()).forEach(list => (list || []).forEach(ni => {
        if (ni && ni.address && !ni.internal) out.add(ni.address.toLowerCase());
      }));
    } catch {}
    localIps = out; localIpsTs = Date.now();
  }
  function hostPortOf(h) {
    const s = String(h || '');
    const m = /^\[(.+)\](?::(\d+))?$/.exec(s);
    if (m) return { host: m[1].toLowerCase(), port: m[2] || '80' };
    const i = s.lastIndexOf(':');
    if (i > 0 && /^\d+$/.test(s.slice(i + 1))) return { host: s.slice(0, i).toLowerCase(), port: s.slice(i + 1) };
    return { host: s.toLowerCase(), port: '80' };
  }
  /* Host 白名单 —— DNS rebinding 那一道的**唯一**有效判据。
     `Sec-Fetch-Site: same-origin` 与 Origin 都改不了，但它们说的是「页面与目标同源」：
     evil.com 把 A 记录改成 127.0.0.1 之后，那个页面打 http://evil.com:5175/data 在浏览器眼里
     **就是真同源**，两道闸一起变成开门。还站得住的只剩 Host 本身：
     只认回环别名与数字 IP 字面量，而那个 IP 还得是本机自己的地址（网卡上的 / 明确绑上去的）；
     **任何域名一律不认** —— rebinding 用的必然是一个域名。
     要用自定义主机名（`mybox.local`、反代后的域名）时在 .env 写 `ALLOW_HOSTS=a,b` 再重启，
     这一句会打进启动日志，不是悄悄放行。 */
  const ALLOW_HOSTS = new Set(String(process.env.ALLOW_HOSTS === undefined ? '' : process.env.ALLOW_HOSTS)
    .split(/[,; ]+/).map(s => s.trim().toLowerCase().replace(/^\[|\]$/g, '')).filter(Boolean));
  if (ALLOW_HOSTS.size) envWarns.push('ALLOW_HOSTS 已放行域名/主机名：' + [...ALLOW_HOSTS].join(' / ')
    + '（这些名字也就能访问本机服务，改了要重启）');
  function hostOk(req) {
    const raw = String(req.headers.host || '');
    if (!raw) return false;                       // HTTP/1.1 必有 Host；缺了就是手搓的请求
    const host = hostPortOf(raw).host;
    if (!host) return false;
    if (isLoopbackAddr(host)) return true;        // localhost / 127.x / ::1
    if (ALLOW_HOSTS.has(host)) return true;
    if (!net.isIP(host)) return false;            // 域名：不认，DNS 把它指回 127.0.0.1 也不算
    if (Date.now() - localIpsTs > 60000) refreshLocalIps();
    if (localIps.has(host)) return true;          // 本机网卡上的地址（手机在同一 WiFi 打开工作台走这一条）
    return BIND.hosts.indexOf(host) >= 0;         // 明确绑上去的那几只
  }
  /* 浏览器发来的每个请求都带 Sec-Fetch-Site（脚本无法设置），比 Origin 可靠：
     · same-origin → 我们自己的页面，放行
     · none        → 用户自己在地址栏输入/书签跳转（网页做不到），只放行 GET
     · cross-site / same-site → 拦。以前只看 Origin，而「无 Origin 的 GET」一律放行 ——
       于是 <img src="http://localhost:5175/cloud/sync"> 这种不带 Origin 的跨站请求
       能直接触发状态变更（云同步、杀渲染进程、删成片）。
     · 没有这个头 = curl / node / 启动脚本，退回按 Origin 判（Origin 也没有就当本机工具）。
     localhost:3000 和 localhost:5175 是「同站不同源」，所以 same-site 也要拦：
    本机别的网页同样不该能用你的密钥建任务、读 .data/。 */
  function sameOriginOnly(req) {
    const sfs = String(req.headers['sec-fetch-site'] || '').toLowerCase();
    if (sfs) {
      if (sfs === 'same-origin') return true;
      if (sfs === 'none') return req.method === 'GET' || req.method === 'HEAD';
      return false;
    }
    const o = req.headers.origin;
    if (!o) return true;                                      // 非浏览器调用
    let u = null;
    try { u = new URL(o); } catch { return false; }
    const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    const port = u.port || (u.protocol === 'https:' ? '443' : '80');
    const self = hostPortOf(req.headers.host);
    if (String(port) !== self.port) return false;
    if (host === 'localhost' || host === '::1' || /^127\./.test(host)) return true;
    if (Date.now() - localIpsTs > 60000) refreshLocalIps();   // 网卡 IP 会变（换网络 / 休眠恢复），一分钟重读一次
    return localIps.has(host);
  }
  /* 只服务本工作台页面的路由（同源检查在 CORS 之前执行，见 handleRequest）。
     取回/转发类（/getv /fetch /getfile /s3put）也在里面：
     它们会把浏览器递来的 URL 取回甚至写穿，不限制来源就等于对外提供了一个匿名代理（读公网 + 写公网），
     而页面本来就只会同源调用它们。
     注意结尾的分隔符要同时认 `/`、`?` 和串尾 —— 这几条路由都带查询串（/getv?url=…），
     只写 `(\/|$)` 会让它们漏掉拦截（踩过一次）。
     `/pick-dir` 在里面是另一类理由：它把**本机磁盘上一个真实路径**回给调用方。
     不拦的话，任意网页都能在用户机器上弹一次文件夹选择框、再把用户选中的目录读走。
     `/client-error` 在里面是「写得进本机那本账」那一类：不要同源 + 会话 Cookie 的话，
     任意网页都能往「设置 → 代理健康」里塞自己编的报错，把那八条名额刷满、把真故障挤掉。
     `/repo-update-check` 会去远端 git fetch：不拦的话，任意网页都能替你发网络请求。 */
  const LOCAL_ONLY = /^\/(?:data|cloud|backup|capabilities|skills|asr|models|search|prompts|local-assets|assets-usage|pick-dir|env-status|sys-status|clear-cache|client-error|repo-update-check|fcpxml|cache|s3put|getv|getfile|fetch|custom|registry)(?:[/?]|$)/;
  /* relay 转发前缀（/sparkcine、/vgenv、/textai…）与 /asset/ 同样只服务本工作台页面。
     以前它们不在同源检查里：代理在客户端没带 Authorization 时会**自动注入 .env 里的密钥**，
     于是任意恶意网页只要 fetch('http://localhost:5175/sparkcine/...') 就能用你的密钥建任务、扣费、读余额
     —— 和之前 .env 能被直接下载是同一类问题。新接入平台时不用改这里：前缀从 registry 现取。 */
  const RELAY_PREFIXES = REGISTRY.providers
    .map(p => String(p.relay || ''))
    .filter(r => r.startsWith('/') && r !== '/')
    // 设置页新添加的自定义平台走 /custom/<id>：前缀固定，加一家不用改这里
    .concat([CUSTOM_RELAY]);
  function isWorkbenchOnlyUrl(raw) {
    if (LOCAL_ONLY.test(raw)) return true;
    const pathname = String(raw || '').split('?')[0];
    if (pathname === '/asset' || pathname.startsWith('/asset/')) return true;
    return RELAY_PREFIXES.some(r => pathname === r || pathname.startsWith(r + '/'));
  }
  /* ---------- 按平台的在途闸 + 只读请求的退避重试 ----------
     搬到 server/relay-gate.js：那四条立场的注释、闸的账本与 429 的说法都在那里，
     五个 RELAY_* 数字仍由这里的 envInt 现读，实例化在下面（要等 timeText 定好）。 */
  /* 会改状态的路由只接受 POST（GET 一律 405）。
     以前 /cloud/sync、/clear-cache 连 GET 都执行：
     浏览器里 <img src="http://localhost:5175/cloud/sync"> 这种「不带 Origin 的 GET」
     既能躲过旧的 Origin 检查，又能真的触发同步 / 杀进程。
     同源检查是第一道，方法检查是第二道 —— 网页要发 POST 就必然带 Origin 与 Sec-Fetch-*，躲不掉。
     页面侧（设置页）本来就是用 POST 调这些命令的，所以这里只是补上约束。 */
  const POST_ONLY = /^\/(?:cloud\/(?:sync|push|pull|test|resolve|restore)|prompts\/open|clear-cache|custom\/models)$/;
  function isPostOnlyUrl(raw) {
    return POST_ONLY.test(String(raw || '').split('?')[0]);
  }

  return { hostOk, sameOriginOnly, isWorkbenchOnlyUrl, isPostOnlyUrl,
    LOCAL_ONLY, RELAY_PREFIXES, hostPortOf };
}

module.exports = { createAppGuard };
