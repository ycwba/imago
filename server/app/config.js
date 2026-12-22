/* 组合根的配置一族：.env 加载与热加载、端口与来源、密钥现读、MIME 表、
   envInt 一族数字、FCPXML 体量闸、监听地址。启动时定一次的都在这里算好交回，
   装配顺序与对外口径在 server/app.js。 */
'use strict';
const fs = require('fs');
const path = require('path');
const net = require('net');   // 只用来验 .env 里那个 BIND_HOST 是不是一个真的 IP 字面量

function createAppConfig(deps) {
  const { root: ROOT, getLog } = deps;
  /* .env 首读排在日志件建好之前（与拆分前同一时点）：那时 log 还不存在，
     loadEnvFile 里那句 try/catch 照旧吞掉；热加载时 getLog 已经有值。 */
  const log = (...a) => getLog()(...a);

  /* 端口默认 5175。PORT 也能写在项目目录的 .env 里 —— 所以这一行必须排在 loadEnvFile(true)
     **后面**：以前它排在前面（在 require 之后立刻读），.env 里写的 PORT 根本不生效，
     只有真的在命令行 set 过才管用。Windows 的 Hyper-V / winnat 会在开机时把一段连续端口
     保留走（实测这台机器把 5174~6173 整段都占了），撞上报的是 `listen EACCES` 而不是
     常见的 EADDRINUSE —— 换端口是唯一不用管理员权限的出路，所以这条路必须真的走得通。
     另外 PORT 环境变量可以另起一个实例（配合 DATA_DIR 用一份独立的数据目录），
     自动化验证时就不必在真实用户数据上跑。 */

  /* ---------- 密钥注入（优先级：页面设置里填的 > 系统环境变量 > 同目录 .env） ----------
     1) 页面「设置」里填写的密钥存在浏览器 localStorage，请求时带 Authorization 头传过来；
     2) 没带就用环境变量（set SPARKCINE_API_KEY=xxx / setx 永久 / 系统变量）；
     3) 也可以用同目录 .env 文件（KEY=VALUE，一行一个，# 为注释），无需配置系统环境变量。
     注意：源码里不再内置任何真实密钥 —— 内置密钥会随源码外泄（本文件进版本库，
     任何拿到源码的人都能直接花你的额度）。没配密钥时启动会打印提示，去「设置」页填即可。 */
  const ENV_FILE = path.join(ROOT, '.env');
  let envLoaded = false;
  let envMtime = '';
  let envKeys = [];            // 上次由 .env 写入的键，用于清理「从 .env 里删掉」的变量
  /* .env 每一行**原本写的值**（不管最后有没有真的生效）。
     优先级是「同名环境变量 > .env」，于是会出现这种完全看不出来的事：
     窗口里还残留一个 set PORT=5175，.env 明明写着 6200，报出来的却是 5175 绑不上 ——
     把文件里写的那个值留着，启动信息才答得出「这个端口到底从哪来、谁压掉了谁」。 */
  let envFileVals = {};
  /* 读取 .env 到 process.env（系统环境变量优先，不覆盖）；
     带 mtime 缓存，请求时调用 → 改完 .env 无需重启即可生效 */
  function loadEnvFile(force) {
    try {
      /* 一次 statSync 顶掉以前的 existsSync + statSync：loadEnvFile 在每个请求开头都会调，
         两次 syscall 合成一次（实测 existsSync 47 µs + statSync 22 µs / 次）。文件不存在时
         statSync 直接抛 ENOENT，语义与以前「existsSync 为假」完全一致。 */
      let st;
      try { st = fs.statSync(ENV_FILE); }
      catch {
        envKeys.forEach(k => {
          if (process.env['__fromEnvFile_' + k]) { delete process.env[k]; delete process.env['__fromEnvFile_' + k]; }
        });
        envKeys = []; envFileVals = {}; envMtime = ''; envLoaded = false;
        return false;
      }
      const stamp = st.mtimeMs + ':' + st.size + ':' + st.ino;
      if (!force && stamp === envMtime) return envLoaded;
      envMtime = stamp;
      const nowKeys = [];
      const fileVals = {};
      let n = 0;
      const skipped = [];        // 被同名环境变量压掉的键（只记名字，值不进日志）
      fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/).forEach(raw => {
        const line = raw.trim();
        if (!line || line.startsWith('#')) return;
        const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
        if (!m) return;
        const k = m[1];
        let v = m[2].trim();
        // 未加引号时，# 之后视为行内注释（引号里的 # 是值的一部分）
        if (!/^["']/.test(v)) v = v.replace(/\s+#.*$/, '').trim();
        v = v.replace(/^(["'])([\s\S]*)\1$/, '$2');   // 只剥成对的引号，不平衡的保留原样
        nowKeys.push(k);                              // 空值也记下：允许用 KEY= 主动清空
        fileVals[k] = v;
        // 系统环境变量优先；但 .env 内部改动时允许覆盖上次由 .env 写入的值
        if (!process.env[k] || process.env['__fromEnvFile_' + k]) {
          process.env[k] = v;
          process.env['__fromEnvFile_' + k] = '1';
          if (v) n++;
        } else skipped.push(k);                         // 被同名环境变量压掉了（不是文件写错了）
      });
      // 从 .env 里删掉的键：清掉上次写入的值，否则旧密钥一直生效
      envKeys.filter(k => !nowKeys.includes(k)).forEach(k => {
        if (process.env['__fromEnvFile_' + k]) { delete process.env[k]; delete process.env['__fromEnvFile_' + k]; }
      });
      envKeys = nowKeys;
      envFileVals = fileVals;
      envLoaded = true;
      // 启动阶段 LOG 可能还没初始化（TDZ），这里吞掉即可；热加载时会正常打印
      if (force && (n || skipped.length)) {
        try {
          log(`.env 已加载 / 更新（${n} 个变量）`);
          // 只报键名：值可能是密钥，一个字都不进日志。不报出来的话，「另有 N 个被压掉」这种数字
          // 反而像丢了东西（其实那几项本来就是环境变量在给，文件里写的是空）。
          if (skipped.length) log(`       另有 ${skipped.length} 项由同名环境变量提供，.env 里的写法没生效：${skipped.join('、')}`);
        } catch {}
      }
      return true;
    } catch (e) { console.error('[警告] .env 读取失败：' + e.message); return false; }
  }
  loadEnvFile(true);
  const PORT_ENV = Number(process.env.PORT);
  const PORT = PORT_ENV || 5175;
  /* 端口来源要说得出口：绑不上时报的是哪一个号、这一个号是谁给的、.env 里那个有没有生效。
     （PORT 这一行排在 loadEnvFile(true) 后面才有意义 —— 排在前面的话 .env 永远读不到。） */
  const PORT_BY_FILE = !!process.env['__fromEnvFile_PORT'];
  const PORT_FROM = PORT_BY_FILE ? `.env 里的 PORT=${PORT}`
    : (PORT_ENV ? `环境变量 PORT=${process.env.PORT}（同名环境变量比 .env 优先）`
      : (process.env.PORT ? `环境变量 PORT="${process.env.PORT}" 不是数字，退回默认 5175`
        : (envFileVals.PORT ? `默认 5175（.env 里写的 PORT="${envFileVals.PORT}" 不是数字）` : '默认 5175（.env 里没写 PORT）')));
  const PORT_CLASH = (!PORT_BY_FILE && Number(envFileVals.PORT) && Number(envFileVals.PORT) !== PORT)
    ? [`  顺带一句：.env 里写的是 PORT=${envFileVals.PORT}，但当前环境里已有一个 PORT=${process.env.PORT}，`,
       '       同名环境变量优先级更高，把它压掉了（所以这一份用的才是 ' + PORT + '）。',
       '       想按 .env 走就在同一个窗口先执行 set PORT= （清掉残留的那个），或直接走「启动.bat」。']
    : [];

  /* 密钥统一从环境变量（含 .env 热加载）读，每次现取 → 改完 .env 立即生效，不受启动时快照影响 */
  const keyOf = name => (name && process.env[name]) || '';
  /* 静态文件的 Content-Type。音频与字幕要一并列上：少了音频类型，本地 mp3 / wav 经静态路由
     取回来是 404（表现是「配乐选了却下载失败」，而且报错在代理下载那一步，看着像素材坏了），
     少了 .srt 则下载到的字幕没有类型、浏览器当纯文本乱码。 */
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.cjs': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json', '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff2': 'font/woff2',
    '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.flac': 'audio/flac',
    '.srt': 'text/plain; charset=utf-8', '.vtt': 'text/vtt; charset=utf-8', '.ass': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
    '.wasm': 'application/wasm' };

  // 各平台的内置密钥（保留这个钩子：接入需要出厂密钥的平台时在这里填，默认不填任何密钥）
  const DEFAULTS = {};

  /* 按 PORT 那一套优先级读的几个数：同名环境变量 > .env > 这里的默认值（启动时定一次，改了要重启）。
     ⚠ **非法值退回默认、并把原因留在启动日志里**，不抛错也不静默：
     「填了没生效」最容易被当成代理坏了（PORT 那一档当年就是这个口径，见上面 `PORT_FROM`）。 */
  const envWarns = [];
  function envInt(name, def, min, max) {
    const raw = String(process.env[name] === undefined ? '' : process.env[name]).trim();
    if (!raw) return def;
    if (!/^\d+$/.test(raw) || Number(raw) < min || Number(raw) > max) {
      envWarns.push(`${name}="${raw}" 不是 ${min}–${max} 之间的整数，已退回默认 ${def}`);
      return def;
    }
    return Number(raw);
  }
  const envFrom = name => process.env['__fromEnvFile_' + name] ? '.env' : (/^\d+$/.test(String(process.env[name] || '').trim()) ? '环境变量' : '默认');
  /* FCPXML 媒体包的体量闸：zip 写入器不支持 ZIP64（条目长度与偏移都是 32 位），
     而打包把所有素材一次性读进内存再 concat —— 不限量时「500 条 4K 片段」这一单先撑爆代理进程。
     单条与整包各一道，超出的素材进 missing.txt 并写明是哪一条（routes/fcpxml.js 消费这两个数）。
     整包上限刻意只到 3 GiB：留出 zip 结构本身的余量，配到 4 GiB 以上必然撞 ZIP64。 */
  const FCPXML_MAX_ASSET_MB = envInt('FCPXML_MAX_ASSET_MB', 512, 1, 2048);
  const FCPXML_MAX_BUNDLE_MB = envInt('FCPXML_MAX_BUNDLE_MB', 2048, 16, 3072);

  /* 监听地址：默认**只绑回环**（那份「后端可完善清单」里与安全有关的两条之一，难度低、影响面全网）。
     以前是 `server.listen(PORT)` —— 不写 host 时 Node 绑 `::`，等于这台机器**每一块网卡**都在听；
     而 `sameOriginOnly` 为了「用手机在房间里打开工作台」把本机各网卡的 IP 一律算「自己人」
     （它只认回环名与 `os.networkInterfaces()` 里那些地址，不认任何域名）。
     两条叠在一起的实际后果不是「多一个人能看页面」：同一 WiFi 下任意设备直接打
     `http://192.168.x.x:5175/data`、`/local-assets`、`/<relay>/*` 都算同源 —— 读业务数据、
     用服务端 `.env` 里那把密钥建任务扣费，连「骗过浏览器」这一步都不需要。
     现在默认绑两只回环 socket：`127.0.0.1` 与 `::1` 各一只。**为什么两只都要** ——
     Windows 上 `localhost` 常先解析到 `::1`，只绑 v4 那一侧时第一次连接吃一次 ECONNREFUSED
     （浏览器与 .NET 会退到 v4 重试，但那正是「启动器等监听」那一档里看不懂的半秒）。
     `.env` 里写 `BIND_HOST=all` 恢复旧的「所有网卡 + 双栈」，或写具体网卡 IP 只放行那几块
     （回环那两只永远在听，见下面 resolveBind 里那一段）—— 两种都是主动放行，
     启动日志会把它写成「局域网可达」而不是悄悄绑上。
     与 PORT / FCPXML 那几族同一档：启动时定一次，**改完要重启**。 */
  const BIND_ALIAS = { loopback: ['127.0.0.1', '::1'], all: ['::'] };
  const isLoopbackAddr = h => h === '::1' || h === 'localhost' || /^127\./.test(h);
  const isAnyAddr = h => h === '::' || h === '0.0.0.0';
  const bindAddrText = h => (isAnyAddr(h) ? h + '（所有网卡）' : h);
  function resolveBind() {
    const raw = String(process.env.BIND_HOST === undefined ? '' : process.env.BIND_HOST).trim().toLowerCase();
    const hosts = [];
    const add = h => { if (h && hosts.indexOf(h) < 0) hosts.push(h); };
    /* 逗号分开能列好几块（`BIND_HOST=127.0.0.1,::1` 与 `all` 等价但只收指定的那两张），
       所以这里按一段一段解析，而不是「整串只能是一个名字」。 */
    const toks = raw ? raw.split(/[,;]+/).map(s => s.trim()).filter(Boolean) : [];
    toks.forEach(t => {
      /* 按名字数**必须问那份表真的是数组**：`BIND_HOST=constructor` 会撞上原型键、读回来是个函数，
         下一句 `.forEach` 当场 TypeError —— 与 selfcheck 的 `namedSites` 同一类「尺子自己坏」。 */
      if (Array.isArray(BIND_ALIAS[t])) { BIND_ALIAS[t].forEach(add); return; }
      const h = t.replace(/^\[|\]$/g, '');     // IPv6 字面量常带方括号写（[::1]）
      if (net.isIP(h)) { add(h); return; }
      envWarns.push(`BIND_HOST 里的「${t}」既不是 loopback / all，也不是一个 IP 字面量，这一段已忽略`);
    });
    let why = 'BIND_HOST=' + raw;
    if (!hosts.length) {
      BIND_ALIAS.loopback.forEach(add);
      why = toks.length ? '默认 只绑回环（BIND_HOST 填的都不认）' : '默认 只绑回环';
    }
    /* 通配那一只把本机所有地址（连回环一起）全收了，再列具体 IP 会让第二只监听撞 EADDRINUSE，
       所以先归并成一只并当场说明那几段是多余的 —— 而不是让警告变成「代理起不来」。 */
    if (hosts.some(isAnyAddr)) {
      const extra = hosts.filter(h => !isAnyAddr(h));
      hosts.length = 0;
      add('::');
      if (extra.length) envWarns.push(`BIND_HOST 里列了「所有网卡」，${extra.join(' / ')} 它本来就包含，`
        + '一起填还会让第二只监听撞 EADDRINUSE（已归并成 :: 一只）');
    } else {
      /* 回环那两只**永远在清单里**（通配那一档本来就包含它们）：启动器的 `/whoami` 探活
         与页面默认开的 http://localhost 都走回环，少听这一只就变成「页面打不开、
         启动器以为代理没起来」。回环不属于「局域网暴露」，带上它不放松任何东西 ——
         所以「只列了一块网卡 IP」的那一档也补上，并在日志里写明补过。 */
      if (!hosts.some(isLoopbackAddr)) why += ' + 回环';
      BIND_ALIAS.loopback.forEach(add);
    }
    return { hosts, why };
  }
  const BIND = resolveBind();
  const BIND_LAN = BIND.hosts.some(h => !isLoopbackAddr(h));

  return {
    loadEnvFile, getEnvLoaded: () => envLoaded,
    PORT, PORT_FROM, PORT_CLASH, keyOf, MIME, DEFAULTS,
    envWarns, envInt, envFrom,
    FCPXML_MAX_ASSET_MB, FCPXML_MAX_BUNDLE_MB,
    BIND, BIND_LAN, isLoopbackAddr, isAnyAddr, bindAddrText,
  };
}

module.exports = { createAppConfig };
