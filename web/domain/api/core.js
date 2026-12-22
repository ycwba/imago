/* 接口层 · 注册表/环境/系统状态/错误文案/原始取数与缓存，门面装配见 ../api.js（经典脚本，排在门面之前加载）。 */
function createApiCore(S) {
  let _reg = null;
  let _regTs = 0;
  let _regErr = '';                 // 上一次取注册表失败的原因（空串 = 取到了）
  const REG_TTL = 60 * 1000;        // 注册表缓存 1 分钟：代理加了平台，刷新页面就能看到
  let _env = null;                  // /env-status 的缓存（只含「有没有」+ 尾号，60 秒一份）
  let _envTs = 0;
  let _envOk = false;               // 上一次 /env-status 真的取到了吗（`{}` 与「取失败」靠它区分，见 envKnown）

  /* 跑着的 proxy.js 比这份页面代码旧 → 一次说清，别让「某个选项没出现」变成猜谜。
     （旧代理的能力声明停在老样子：例如生图的输出格式还被 forceOptions 锁成 png，
       界面就整块不显示，看着像功能坏了，其实重启一次就好了。每个标签页只提醒一次。） */
  const PROXY_VERSION_MIN = 26;
  /* 文案单独做成纯函数：好单测（页面里那条提示本身没什么分支，值不值得测的是这句话写没写清楚）。
      newest 的那一条排在最前面 —— 用户撞上的永远是这一版新加的那些声明没生效，
     从最老的说起等于让他先去找一个和他无关的原因。 */
  function oldProxyNotice(version) {
    const v = Number(version || 0);
    if (!v || v >= PROXY_VERSION_MIN) return '';
    return '本地代理是旧版（v' + v + '，需 v' + PROXY_VERSION_MIN + '+）。重启 proxy.js 后刷新。';
  }
  function warnOldProxy(reg) {
    const msg = oldProxyNotice(reg && reg.version);
    if (!msg) return;
    let said = false;
    try { said = sessionStorage.getItem('sk_old_proxy_notice') === '1'; } catch (e) {}
    if (said) return;
    try { sessionStorage.setItem('sk_old_proxy_notice', '1'); } catch (e) {}
    if (window.Toast) Toast.warn(msg, 9000);
    else console.warn('[Api] ' + msg);
  }
  /* 本地代理**压根没连上**（注册表一条也没取到）—— 与 warnOldProxy 分开说：
     那一个是「连上了但版本太旧，要重启」，这一个要先「把它启动起来」，处理办法不一样。
     同样每个标签页只提醒一次（sessionStorage 当场记），提示走同一条路。
     这里只报一次**不够**：Toast 会消失，而这一页要靠它的地方（型号下拉、
     「这一家配没配密钥」、能力上限）会**一直**是错的 —— 所以页面还要靠
     regFailed() 自己画一条不会消失的提示。 */
  function warnProxyDown(reg) {
    if (reg && (reg.providers || []).length) return;
    let said = false;
    try { said = sessionStorage.getItem('sk_proxy_down_notice') === '1'; } catch (e) {}
    if (said) return;
    try { sessionStorage.setItem('sk_proxy_down_notice', '1'); } catch (e) {}
    const msg = '本地代理没连上：密钥、能出几张、型号支持都不准。'
      + '启动它（启动.bat → 1，或 node proxy.js）再刷新这一页。';
    if (window.Toast) Toast.warn(msg, 12000);
    else console.warn('[Api] ' + msg);
  }

  /* ---------- 本机环境（/sys-status）：一份取法、一份说法 ----------
     两个地方问的是同一件事：设置页「本机环境」那一栏、助手的 doctor。
     各写一遍就会出现「设置页说能用、助手说不能用」；**不许重试**（同一次体检打两遍会让代理等两次）。 */
  const SYS_WHY = {
    健康: '要重启在启动器点「重启」。',
  };
  /* ---------- 浏览器内导出的能力（WebCodecs）：一份探测、一份说法 ----------
     成片与素材都在页面里逐帧合成（MediaExport），
     所以「这台机器能不能出片」取决于**这个浏览器**有没有 WebCodecs 与 H.264 编码器 ——
     只有页面问得出来。设置页那一栏与助手的 doctor 都读这一份，不再各探一遍。 */
  let _capsP = null;
  function exportCaps(fresh) {
    if (fresh) _capsP = null;
    if (_capsP) return _capsP;
    _capsP = (async () => {
      try {
        if (!window.MediaBackend) {
          try { await window.__spaLoadScript('/web/media-backend.js', () => !!window.MediaBackend); } catch (e) { /* 加载不起来就按「没有后端」报，下一页再试 */ }
        }
        if (!window.MediaBackend) {
          return { ok: false, chip: '没加载', cls: 'err', why: '浏览器内媒体后端没取到', items: [] };
        }
        /* 不带 load：只问 WebCodecs 与编码器，不为了体检去下 700KB 的解码包 */
        const p = await window.MediaBackend.probe();
        /* 导出按探针选容器（MediaExport.pickCodec）：avc 出 mp4，只有 vp9 出 webm ——
           读数要跟这个行为一致，别在能导的浏览器上喊「不能用」。 */
        const ok = !!p.webcodecs && (p.avc === true || p.vp9 === true);
        return {
          ok: ok, chip: ok ? '能用' : '不能用', cls: ok ? 'ok' : 'err',
          why: ok
            ? (p.avc === true ? '' : '没有 H.264 编码器：成片会导成 .webm（VP9）')
            : (p.webcodecs ? 'H.264 / VP9 编码器都没有：换 Chrome / Edge（94 以上）再导出'
              : '没有 WebCodecs：换 Chrome / Edge（94 以上）再导出'),
          items: [
            { name: 'WebCodecs', ok: !!p.webcodecs, detail: '逐帧编解码靠它' },
            { name: 'H.264 编码', ok: p.avc === true, detail: p.avc == null ? '这个浏览器问不出支持情况' : '导出成片（mp4）用它' },
            { name: 'VP9 编码', ok: p.vp9 === true, detail: p.vp9 == null ? '这个浏览器问不出支持情况' : '没有 H.264 时的兜底：成片出 .webm' },
            { name: 'AAC 编码', ok: p.aac === true || !!p.aacVendor, detail: p.aac ? '浏览器自带' : '用随包带的软件编码器' },
          ],
          raw: p,
        };
      } catch (e) {
        return { ok: false, chip: '探测失败', cls: 'err', why: '探测浏览器编码能力时出错：' + errText(e), items: [] };
      }
    })();
    return _capsP;
  }
  function sysStatus(fresh) {
    return window.Net.json('/sys-status' + (fresh ? '?fresh=1' : ''), { timeout: 20000, retry: 0 });
  }
  /* 检查更新：GET /repo-update-check（只读，不拉代码）。git fetch 可能要等网络，超时给够。 */
  function repoUpdateCheck() {
    return window.Net.json('/repo-update-check', { timeout: 15000, retry: 0 });
  }
  /* 把检查更新的结果整成一句人话；chip/cls 跟 chipRow 那套三色徽标共用同一套命名。 */
  function repoUpdateText(r) {
    if (!r || !r.isGitRepo) return { chip: '不支持', cls: 'warn', line: (r && r.why) || '这份不是从 git 仓库运行的，查不了更新。' };
    if (!r.ok) return { chip: '查不到', cls: 'warn', line: r.why || '检查更新失败，原因不明。' };
    if (r.behind > 0) {
      return { chip: '有新版本', cls: 'warn',
        line: '落后远端 ' + r.behind + ' 个提交' + (r.ahead ? '（本地还有 ' + r.ahead + ' 个未推送的提交）' : '')
          + ' · ' + r.branch + ' 分支 · 本地 ' + r.localCommit + ' → 远端 ' + r.remoteCommit };
    }
    if (r.ahead > 0) {
      return { chip: '已是最新', cls: 'ok', line: '已是最新（本地还有 ' + r.ahead + ' 个未推送的提交） · ' + r.branch + ' 分支 · ' + r.localCommit };
    }
    return { chip: '已是最新', cls: 'ok', line: '已是最新 · ' + r.branch + ' 分支 · ' + r.localCommit };
  }
  /* 目录：芯片只留「可写 / 还没建 / 写不进去」，括号里的原因单独给 —— 同一件事不要连着说两遍 */
  function sysDir(d) {
    const s = String((d && d.状态) || '');
    /* 「没读到」与「写不进去」不是一回事：前者多半是旧代理没返回这一项，标红了人去找磁盘权限 */
    if (!s) return { chip: '没读到', why: '', cls: 'warn', path: (d && d.路径) || '' };
    const short = s.split('（')[0];
    const why = s.length > short.length ? s.slice(short.length).replace(/^（/, '').replace(/）$/, '') : '';
    return { chip: short || '没读到', why: why,
      cls: s.indexOf('可写') >= 0 ? 'ok' : (s.indexOf('还没建') >= 0 ? 'warn' : 'err'),
      path: (d && d.路径) || '' };
  }
  /* 代理进程自己那份账（/sys-status 顶层「健康」）：芯片与整句都来自代理，页面只挑颜色。
     旧代理没返回这一项一律黄字「没读到」，**不写「正常」** —— 替一个从没记账的进程作保，
     比标黄更糟：人会觉得「健康那一格绿着，那异常肯定在别处」。 */
  function sysHealth(h) {
    /* 「没读到」那句也只在这里说一次：复制文本、设置页、助手三边都要用它，各写一遍就会各自漂 */
    if (!h) return { chip: '没读到', why: '旧版代理没记账，重启后才有', cls: 'warn', 最近: [], 存活: '', 起于: '', 最后请求: '', 计数: null };
    return { chip: h.芯片 || '?', why: h.说明 || '', cls: h.档 || 'warn',
      最近: h.最近 || [], 存活: h.存活 || '?', 起于: h.起于 || '?', 最后请求: h.最后请求 || '?',
      计数: { 未捕获异常: h.未捕获异常 || 0, 'Promise失败': h.Promise失败 || 0, '请求出错': h.请求出错 || 0, 连接错误: h.连接错误 || 0, 页面报错: h.页面报错 || 0 } };
  }
  /* 「最近几条」那一行的拼法只在这里一份：复制文本与设置页那一行都读它，
     各写一遍就会出现「复制出去有位置、页面上没有」这种两边都对不上的小事。
     `limit` 不给或 0 = 全给（复制出去的份要完整），设置页只摆前几条并说清还有几条。 */
  function sysFaultLines(list, limit) {
    const all = list || [];
    const n = limit > 0 ? Math.min(limit, all.length) : all.length;
    const out = all.slice(0, n).map(f => '· ' + (f.时候 || '?') + ' ' + f.种类 + '：' + f.消息
      + (f.重复 > 1 ? '（同一处已重复 ' + f.重复 + ' 次）' : '') + (f.位置 ? ' @ ' + f.位置 : ''));
    if (all.length > n) out.push('· …另有 ' + (all.length - n) + ' 条（代理只留最近几条，重启后清零）');
    return out;
  }
  /* 「哪家现在挤、最近被限过几回」那几行的拼法只在这里一份（复制文本与设置页那一行的 title 都读它），
     各写一遍就会出现「复制出去有平台名、页面上没有」。`limit` 不给或 0 = 全给（复制的那份要完整），
     设置页只摆最挤的几台并说清还有几台。 */
  function relayLines(r, limit) {
    const det = (r && r.明细) || [], ev = (r && r.最近) || [], out = [];
    const n = limit > 0 ? Math.min(limit, det.length) : det.length;
    det.slice(0, n).forEach(g => out.push('· ' + g.平台 + '：在途 ' + g.在途 + ' · 排队 ' + g.排队
      + (g.退过 ? ' · 被限流后重问 ' + g.退过 + ' 次' : '') + (g.等过 ? ' · 等过名额 ' + g.等过 + ' 次' : '')
      + (g.拒过 ? ' · 排满拒了 ' + g.拒过 + ' 条' : '')));
    if (det.length > n) out.push('· …另有 ' + (det.length - n) + ' 家有账（只报最挤的几台）');
    const m = limit > 0 ? Math.min(limit, ev.length) : ev.length;
    ev.slice(0, m).forEach(x => out.push('· ' + (x.时候 || '?') + ' ' + x.平台 + ' ' + x.事
      + (x.重复 > 1 ? '（同一件已重复 ' + x.重复 + ' 次）' : '')));
    if (ev.length > m) out.push('· …另有 ' + (ev.length - m) + ' 件（只留最近几件，重启后清零）');
    return out;
  }
  /* 整份体检 → 给人看的几行（设置页复制出去、助手 doctor 念的都是这几行） */
  function sysStatusLines(s) {
    if (!s) return ['本机环境：没读到（代理没在运行，或是旧版）'];
    const p = s.代理 || {}, dirs = s.目录 || {}, out = [];
    out.push('本地代理：' + (p.产品版本 ? '成像 v' + p.产品版本 + ' · ' : '')
      + '注册表 v' + (p.版本 || '?') + ' · 端口 ' + (p.端口 || '?')
      + ' · Node ' + (p.进程 || '?') + ' · 目录 ' + (p.目录 || '?'));
    /* 健康紧跟「本地代理」：它说的就是这个进程自己。以前顶层异常只往日志打一行就继续跑，
       日志轮转 + 启动器一关就找不回来，界面上一切正常 —— 这一行是那份账唯一的出口。 */
    const hh = sysHealth(s.健康);
    if (!s.健康) out.push('代理健康：' + hh.chip + ' —— ' + hh.why + '；' + SYS_WHY.健康);
    else {
      out.push('代理健康：' + hh.chip + ' · 已运行 ' + hh.存活 + '（起于 ' + hh.起于 + '）· 最后一次干活 ' + hh.最后请求
        + (hh.cls === 'ok' ? '（' + hh.why + '）' : '：' + hh.why) + ' —— ' + SYS_WHY.健康);
      sysFaultLines(hh.最近).forEach(l => out.push('  ' + l));
    }
    /* 出站代理那一行紧跟着「本地代理」：在必须走代理才能出网的环境里，
       「平台请求有没有从代理出去」是排查「所有平台都连不上」的第一个问题。 */
    const op = s.出站代理;
    if (op) out.push('出站代理：' + (op.状态 || '?') + ' —— ' + (op.来源 || '?'));
    /* 平台转发闸那一行说的是「这一家现在挤不挤、刚才有没有被限过流」：429/503 透到页面上只是
       一句「请求失败」，看不出是被人限了、也看不出等一会儿就会好 —— 这一行是那句废话的背面。
       芯片、整句、四个数与来源都在代理那边拼好，这里只照念。
       旧代理没返回这一项就不写这一行：没有闸时代码照样跑得动，写一句「没读到」反而像坏了。 */
    const rl = s.转发;
    if (rl) {
      out.push('平台转发闸：' + (rl.芯片 || '?') + ' —— ' + (rl.说明 || '?') + ' —— ' + (rl.来源 || ''));
      relayLines(rl).forEach(l => out.push('  ' + l));
    }
    [['数据', '数据目录（.data）'], ['资产', '本机资产目录'], ['渲染', '成片目录']].forEach(pair => {
      const d = sysDir(dirs[pair[0]]);
      out.push(pair[1] + '：' + d.chip + (d.why ? '（' + d.why + '）' : '') + ' —— ' + (d.path || '?'));
    });
    return out;
  }

  /* ---------- 本机资产库占了多少地方（/assets-usage）：一份取法、一份说法 ----------
     与上面 /sys-status 那一族同一个立场：设置页那一栏要念，将来助手也要念，
     各写一遍就会出现「这里说压了 3 份、那里说没有重复」。
     代理那侧**只数不删**（口径全文在 proxy.js 的 `localUsageScan` 上面那段注释），
     所以这一族的「出路」只能指向资产库那一条有二次确认的删除路 —— 在这一格放一颗清理按钮，
     等于让一次统计顺带动用户的作品，而统计**永远分不出**「多余的重复」与
     「被挤出索引但还要留着的历史产物」（就是 `索引外` 那一句）。
     字节与时间**只在调用时**取 window 上的公共实现：`api.js` 在有的页面比 `ui.js` 先加载，
     求值期去抓就等于抓到 undefined（全站同一族的毛病，踩过）。 */
  const USAGE_WHY = {
    重复: '同一份存了多份；只报数，不动文件',
    索引外: '盘上有、索引里没有：按资产号还能补建出来，不是垃圾',
    没文件: '索引里有、盘上文件没了：这张卡在资产库点开会取不到字节',
    上限: '顶到上限之后新产物照样落盘，列表里不再出现',
    没验完: '判重一次有字节预算，用完就停：剩下同大小的没读',
    出路: '去资产库删；这一格只数不删',
  };
  function usageBytes(n) {
    const v = Number(n) || 0;
    const t = (typeof window.fmtBytes === 'function') ? window.fmtBytes(v) : '';
    return t || (v + ' B');
  }
  function usageWhen(t) {
    return (typeof window.fmtWhen === 'function' && t) ? window.fmtWhen(t) : '';
  }
  /* 旧代理没有这一条 → 404 当「没读到」（返回 null），**不许当 0 字节**：
     「数不到」与「盘上是空的」是两件事，说成后者会让人以为产物丢了。
     `retry: 0`：这是一次真扫盘（可能读到几百 MB），重一次就把用户的盘再翻一遍。 */
  async function assetsUsage(fresh) {
    try {
      return await rawFetch('/assets-usage' + (fresh ? '?fresh=1' : ''), { method: 'GET', cache: 'no-store', retry: 0, timeout: 60000 });
    } catch (e) {
      if (e && e.status === 404) return null;
      throw e;
    }
  }
  /* 整份读数 → 给人看的几行（设置页摆出来、复制出去的都是这几行）。
     `limit` 不给或 0 = 「最占地方 / 最旧的」全摆（代理本来也只回 USAGE_TOP 条），
     设置页只摆前几条；条数不由页面写死。 */
  function usageLines(u, limit) {
    if (!u) return ['本机资产库：没读到（代理没在运行，或者它是加 /assets-usage 之前启动的旧版）'];
    const d = u.目录 || {}, t = u.总 || {}, r = u.重复 || {}, gap = u.对不上 || {}, disk = u.盘 || {};
    const out = [];
    out.push('目录：' + (d.状态 || '?') + ' —— ' + (d.路径 || '?'));
    /* 两处磁盘别混：这一格只数**当前库根**下的产物（默认 下载\成像\图片|视频|音频，位置在设置页那一格改）。
       换过库根的话，旧根里那些字节仍躺在用户自己的目录里 —— 代理只扫当前根，
       这一格既不数它们，也不碰它们；要接着用得自己把旧根的文件搬进新根。 */
    out.push('范围：只数当前库根里的产物；旧根里留下的不在这里，也不归这一格删。');
    out.push('产物 ' + (t.文件数 || 0) + ' 个 · 共 ' + usageBytes(t.字节)
      + ' · 索引 ' + (t.索引条数 || 0) + ' 条'
      + (t.顶到上限 ? '（已顶到上限 ' + (t.上限 || '?') + ' 条 —— ' + USAGE_WHY.上限 + '）'
        : '（上限 ' + (t.上限 || '?') + ' 条）'));
    const ks = (u.按类型 || []).filter(k => k && k.条数);
    if (ks.length) out.push('按类型：' + ks.map(k => k.类型 + ' ' + usageBytes(k.字节) + '（' + k.条数 + ' 个）').join(' · '));
    const dup = (r.多出份数 || 0) > 0;
    out.push('重复：' + (dup ? '压了 ' + r.多出份数 + ' 份 · 多占 ' + usageBytes(r.多占字节)
        : (t.文件数 ? '没有' : '还没有产物')) + ' —— ' + USAGE_WHY.重复);
    if (r.组数) {
      out.push('  同来源 ' + (r.同来源组 || 0) + ' 组 · 字节相同 ' + (r.同内容组 || 0) + ' 组 · 读过 '
        + (r.验过文件 || 0) + ' 个文件（' + usageBytes(r.读了字节) + ' / 预算 ' + usageBytes(r.预算字节) + '）'
        + (r.没验份数 ? ' · 还有 ' + r.没验份数 + ' 份同大小的没验 —— ' + USAGE_WHY.没验完 : ''));
    }
    if (gap.索引外文件数) out.push('  索引外 ' + gap.索引外文件数 + ' 个（' + usageBytes(gap.索引外字节) + '）—— ' + USAGE_WHY.索引外);
    if (gap.没文件条数) out.push('  索引有、文件没了 ' + gap.没文件条数 + ' 条 —— ' + USAGE_WHY.没文件);
    if (disk.剩余 != null) out.push('这块盘剩余：' + usageBytes(disk.剩余));
    const top = n => (limit > 0 ? Math.min(limit, n.length) : n.length);
    [['最占地方', u.最大], ['最旧的', u.最旧]].forEach(pair => {
      const list = pair[1] || [], k = top(list);
      if (!list.length) return;
      list.slice(0, k).forEach(x => out.push('  · ' + x.名称 + '　' + usageBytes(x.字节) + ' · ' + x.类型
        + (x.时候 ? ' · ' + (usageWhen(x.时候) || x.时候) : '') + (x.哪家 ? ' · ' + x.哪家 : '')
        + (x.有索引 ? '' : ' · 没进索引')));
      if (list.length > k) out.push('  · …另有 ' + (list.length - k) + ' 条');
    });
    out.push(USAGE_WHY.出路);
    return out;
  }

  /* 错误详情：上游（SparkCine 等）把「哪个字段不对」放在 error.details.issues 里，
     但顶层 message 往往只是一句「部分内容需要检查。」——只显示它等于没说。这里把 issues 拼成人话。 */
  const ISSUE_ZH = { too_small: '太短/太小', too_big: '太长/太大', invalid_type: '类型不对',
    invalid_value: '取值不在允许范围内', invalid_enum_value: '取值不在允许范围内',
    invalid_format: '格式不对', invalid_string: '格式不对', above_maximum: '超过上限',
    below_minimum: '低于下限', unrecognized_keys: '包含多余字段', not_multiple_of: '不是允许的倍数' };
  function describeIssue(it) {
    if (!it) return '';
    if (typeof it === 'string') return it;
    const raw = String(it.message || '');
    const zh = ISSUE_ZH[it.code] || '';
    const num = /expected string to have >=(\d+)/.exec(raw) ? '至少 ' + RegExp.$1 + ' 个字符'
      : /at most (\d+)/.exec(raw) ? '最多 ' + RegExp.$1
      : /at least (\d+)/.exec(raw) ? '至少 ' + RegExp.$1
      : /Invalid UUID/i.test(raw) ? '不是合法的 asset id（UUID）' : '';
    const part = [zh, num].filter(Boolean).join('，') || raw || it.code || '';
    const path = it.path || it.key || '';
    return (path ? path + '：' : '') + part;
  }
  /* 上游有些错误只有一句泛化提示（没有字段级 details），这里补一句能落地的解释。
     顺序有意义：越具体的放前面。 */
  /* 哪一句算「余额 / 额度不够」：只有这一份正则。
     ERROR_HINT 用它补人话，Api.isBalanceErr 用它判「要不要给一个去充值/查余额的入口」——
     两处各写一份的话，一边认得的错误另一边不认得，界面上就会「有时有按钮、有时只有一句红字」。 */
  const BALANCE_RE = /余额不足|insufficient|quota|not enough/i;
  const ERROR_HINT = [
    [/PROMPT_COMPILER|PROMPT_OPTIMI|prompt compiler/i, '提示词编译服务出错，未扣费；稍后重试'],
    [/需要检查|需人工|under review/i, '提交被拦，过会儿再试'],
    [BALANCE_RE, '平台账户余额/额度不够，先到「用量与余额」页看看余额'],
    [/rate limit|too many|频繁|429/i, '请求太频繁，等几十秒再试'],
    [/unauthorized|invalid.*(api|token|key)|401/i, '密钥无效或过期：到「设置」重新填这把密钥'],
    [/forbidden|403|permission/i, '这把密钥没有该接口权限：账号可能未开通'],
    [/not found|unknown model|does not exist|404/i, '资源不存在；换型号或刷新'],
    [/too large|payload|413|文件过大/i, '素材太大：压到几十 MB 以内再传'],
    [/unsupported|not support|不支持/i, '不支持这组参数：换一个分辨率 / 时长 / 比例再试'],
    [/timeout|ETIMEDOUT|ECONNRESET|socket hang up/i, '与平台的连接中断：稍后重试；大素材上传先确认网络稳定'],
    [/getaddrinfo|ENOTFOUND|EAI_AGAIN/i, '域名解析失败，换 DNS 或改接口地址'],
  ];
  /* 上游「泛化校验失败」：只有一句 message、没有字段级 issues —— 实测是间歇性的（同一请求稍后就能过），
     界面会据此提示「隔一会儿再试」；但**不自动重试**（重试会连发请求、把平台限流顶得更死）。 */
  const isTransient = err => err && err.status === 400 && /VALIDATION_FAILED/i.test(err.code || '') && !(err.issues || []).length;
  /* 响应体不是 JSON 时，那一段正文就是唯一的信息：网关的错误页、以及本地代理转发失败时
     写回的那句 text/plain 真原因（「打到 openrouter.ai：getaddrinfo ENOENT …」）。
     以前只 JSON.parse 一次，解析失败就把整段扔掉，界面只剩一句 HTTP 502 —— 真实原因明明已经
     到了客户端，却被我们自己丢了，而且 502 这个数字既不说是哪一台、也不说是哪一步坏的。
     剥掉标签、压平空白、截到 200 字：够看清是哪一台哪一步，又不会把整页 HTML 糊进那一行。 */
  function textMsg(t) {
    const s = String(t == null ? '' : t).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    return s.length > 200 ? s.slice(0, 200) + '…' : s;
  }
  /* 给一句上游原话补上「下一步」：映射表只有 ERROR_HINT 一份，列表 / 卡片的兜底文案也从这里过。
     已经带着那句话的不再拼第二遍（上游原话有时就是这条映射补过的那一句）。 */
  function withHint(base) {
    const hint = (ERROR_HINT.find(([re]) => re.test(base)) || [])[1] || '';
    if (!hint || base.includes(hint)) return base;
    return base.replace(/[。.]+$/, '') + '：' + hint;
  }
  function errorMessage(d, status, rawText) {
    const e = (d && d.error) || {};
    const issues = (e.details && Array.isArray(e.details.issues)) ? e.details.issues
      : (Array.isArray(e.issues) ? e.issues : []);
    const base = e.message || e.code || (d && (d.message || d.code)) || textMsg(rawText) || ('HTTP ' + status);
    const detail = issues.map(describeIssue).filter(Boolean).join('；');
    // 有字段级明细就用明细；没有明细（上游只给了一句泛化提示）就补人能看懂的下一步
    if (detail) return withHint(base + '（' + detail + '）');
    return withHint(base);
  }
  /* 外链媒体（上游签名地址、对象存储地址）一律改走本地代理：
     页面里的 <img>/<video>/fetch 只碰本地地址，字节由代理取回（/getv 支持 Range，
     播放、抽帧、量体积、下载都能用）。这样「所有外部访问都经过本地路由」这条规则没有例外，
     也不会因为上游没给 CORS 头而抽不出帧。
     已经是本地路由的（取字节那三条 /asset/、/getv?、/fetch?，与只写账 / 列表 / 删的 /local-assets/）
     与 data:/blob: 原样返回。 */
  /* 请求：统一走 Net（带超时 + 退避重试 + 可读错误）。
     HTTP 状态先判、非 JSON 给可读提示；重试次数就是设置页「网络重试」那一格
     （Net 的 NUMS.retry，默认 1）—— 这里不再自设第二份默认值，设置页改 0 立刻生效。
     4xx 永远不重试；POST/PUT/PATCH 没有幂等键时 Net 自己也会把重试压成 0。 */
  async function rawFetch(url, opts = {}) {
    const method = String(opts.method || 'GET').toUpperCase();
    const x = await window.Net.read(url, opts);
    if (!x.ok) {
      const err = new Error(errorMessage(x.d, x.status, x.parseErr ? x.txt : ''));
      err.status = x.status;
      err.code = (x.d && x.d.error && x.d.error.code) || (x.d && x.d.code) || '';
      err.issues = (x.d && x.d.error && x.d.error.details && x.d.error.details.issues) || (x.d && x.d.issues) || [];
      err.transient = isTransient(err);
      /* 提交类请求 + 5xx/超时：**不知道平台收没收到**。页面据此提示「可能已受理、先核对列表」，
         而不是让用户以为失败直接重试（那会在平台上留下两条重复任务）。
         429 是限流、平台没建单，不属于这一类：标成「可能已受理」只会把用户引去核对列表。 */
      if (['POST', 'PUT', 'PATCH'].includes(method) && (x.status >= 500 || x.status === 408)) err.maybeSubmitted = true;
      throw err;
    }
    if (x.d === null && x.parseErr) {
      const t = textMsg(x.txt);
      const err = new Error('返回了非 JSON 内容（HTTP ' + x.status + '）' + (t ? '：' + t : ''));
      err.status = x.status;
      /* 200 但读不出 JSON 的 POST 同样是「不知道平台收没收到」：没有状态就没有 maybeSubmitted，
         用户会当成失败直接重发，第二次扣费。 */
      if (['POST', 'PUT', 'PATCH'].includes(method)) err.maybeSubmitted = true;
      throw err;
    }
    return x.d;
  }

  /* 平台的「提示词编译器」偶发失败（VGENV 的 PROMPT_COMPILER_UPSTREAM_ERROR）：
     这种错误说明任务**没有创建**，重试是安全的（不像超时/连接中断那样可能已受理）。
     页面据此自动重试一次，不要各自写正则。 */
  function isRetryableCreateError(e) {
    const t = String((e && (e.code || e.message)) || e);
    return /PROMPT_COMPILER|PROMPT_OPTIMI|prompt compiler/i.test(t);
  }

  /* 「这次提交**不知道平台收没收到**」—— 全站只此一份判据（就在它产生的地方旁边）。
     两个来源合起来：
       ① err.maybeSubmitted —— 上面那条对 5xx / 408 与「200 但读不出 JSON」的标记；
       ② 传输层就断了（Net 超时、断连）—— 那时连HTTP 状态码都没拿到，平台那边可能早已受理。
     **必须把它当成「未知的成功」而不是「失败」**：用户看到「失败」最自然的反应是再点一次，
     而视频平台建任务经常超过 30 秒 —— 那不是边缘情况，是常态，那一下就是第二次扣费。
     studio.html 的 trackSubmit、director.html 的提示、以及助手这一路都读它。 */
  function maybeSubmitted(e) {
    if (!e) return false;
    if (e.maybeSubmitted) return true;
    return /超时|timeout|中断|连接|Failed to fetch|fetch failed|上游响应超时|ECONNABORTED|ETIMEDOUT/i
      .test(String(e.message || e));
  }

  /* 列表快照的存活时间：轮询器一轮里会把每个在跑的任务各问一次（见 Api.pollMany），
     同一轮里的请求共用一份列表，所以这个窗口只要盖住「同一轮」就够（轮询间隔 3~4 秒）。 */
  const LIST_SNAP_TTL = 1500;
  const LIST_SNAP = new Map();       // 平台 → { at, promise }（只按平台分，不按任务号）
  /* retrieve 换回来的地址缓存：同一份 file_id 在 TTL 内只问平台一次。
     TTL 要短 —— 换回来的多半是带有效期的签名地址（SiliconFlow 视频 10 分钟、OSS 类 1 小时都有），
     攥着旧地址不如重问一次；而且这一刻的产物多半当场就被存到本机了（见 /local-assets）。 */
  const RETRIEVE_TTL = 60000;
  const RETRIEVED = new Map();       // '平台|file_id' → { at, url } 或 { at, promise }（在途）
  return { get _reg() { return _reg; }, set _reg(v) { _reg = v; }, get _regTs() { return _regTs; }, set _regTs(v) { _regTs = v; }, get _regErr() { return _regErr; }, set _regErr(v) { _regErr = v; }, REG_TTL, get _env() { return _env; }, set _env(v) { _env = v; }, get _envTs() { return _envTs; }, set _envTs(v) { _envTs = v; }, get _envOk() { return _envOk; }, set _envOk(v) { _envOk = v; }, PROXY_VERSION_MIN, oldProxyNotice, warnOldProxy, warnProxyDown, SYS_WHY, _capsP, exportCaps, sysStatus, repoUpdateCheck, repoUpdateText, sysDir, sysHealth, sysFaultLines, relayLines, sysStatusLines, USAGE_WHY, usageBytes, usageWhen, assetsUsage, usageLines, ISSUE_ZH, describeIssue, BALANCE_RE, ERROR_HINT, isTransient, textMsg, withHint, errorMessage, rawFetch, isRetryableCreateError, maybeSubmitted, LIST_SNAP_TTL, LIST_SNAP, RETRIEVE_TTL, RETRIEVED };
}
