/* 接口层 · Api 注册表与请求出口（registry/prov/key/request/verify），门面装配见 ../api.js（经典脚本，排在门面之前加载）。 */
function createApiRegistry(S) {
  const { LIST_SNAP, REG_TTL, SYS_WHY, assetsUsage, errorMessage, exportCaps, isRetryableCreateError, maybeSubmitted, oldProxyNotice, rawFetch, relayLines, repoUpdateCheck, repoUpdateText, sysDir, sysFaultLines, sysHealth, sysStatus, sysStatusLines, usageLines, warnOldProxy, warnProxyDown } = S;
  return {
    mediaSrc,                       // 外链媒体 → 本地 /getv 路由（过期签名会顺带换成会话内回源到的新鲜地址）
    assetSrc,                       // 本机资产 → /asset/<号>（全站唯一拼法，页面不要再自己拼 ?v=2）
    assetDl,                        // 本机资产号 → 下载地址（?dl=1 + 可选名字，编码只在这一处）
    assetDlSrc,                     // 已经是 /asset/ 地址 → 同一地址的下载写法（取字节那两条路用它）
    mediaKey,                       // 素材身份（host+path+稳定 query）：缓存键、去重、比对都用它
    innerMedia,                     // /getv?url=… 或 /fetch?url=…&dl=1 里取出内层外链
    mediaExpired,                   // 签名外链是否已过期（不发请求）
    healMedia,                      // 一批过期地址按平台回源换新（onFresh 里由调用方落盘）
    classifyStatus,                 // 上游状态串 → done / queued / running / failed（唯一判据，页面别自己认词）
    /* 型号清单响应 → 数组（字段表读注册表顶层 modelList.fields；服务端 modelRowsOf 同一份声明） */
    modelRows(d) {
      const f = (S._reg && S._reg.modelList && S._reg.modelList.fields) || ['data', 'models', 'result', 'items'];
      return Array.isArray(d) ? d : (f.map(k => d && d[k]).find(Array.isArray) || []);
    },
    /* 上游错误 → 人话（带 ERROR_HINT 的中文下一步）。TextAI 自己发请求、不走上面的 rawFetch，
       但错误文案必须一致 —— 所以这份格式化对外公开，而不是在 TextAI 里再抄一份。
       （踩过：以前 TextAI 直接调闭包内的 errorMessage，运行期 ReferenceError，界面显示
         「检索失败：errorMessage is not defined」。） */
    errorMessage,
    isRetryableCreateError,         // 平台提示词编译失败等「任务肯定没建」的错误 → 可安全重试
    maybeSubmitted,              // 「可能已受理，结果未知」—— 绝不能写成「失败」，判据全站只有这一份
    setRegistry(r) { if (r && r.providers) S._reg = r; },
    /* 清掉本机那些「自己会长回来」的接口缓存（设置页的清理按钮用它）：
       换密钥、代理接入新平台、上游改了能力声明却不想等 TTL 时，不必刷新整页。
       只清缓存，不动任何用户数据（历史、收藏、归档都在别处）。 */
    clearCaches() {
      S._reg = null; S._regTs = 0;
      S._env = null; S._envTs = 0; S._envOk = false;
      LIST_SNAP.clear();
      clearQuoteMarks();              // 内存 + 本机记录一起清（否则下次开机又被标「不可用」）
      if (typeof clearQuoteCache === 'function') clearQuoteCache();   // 报价结果缓存（assetlib.js）
      Object.keys(QUOTE_INFLIGHT).forEach(k => delete QUOTE_INFLIGHT[k]);
      if (window.Capabilities) { Capabilities.unavailable = false; Capabilities.sources = {}; }
    },
    /* 只失效**一家**平台的「型号清单」派生结果（手填 / 隐藏 / 取回列表都走它）。
       /registry 是整份答复，没有按平台分段取的口子，所以注册表快照仍要丢一次；
       但别的平台的能力来源、全站的列表快照与在飞报价都不该跟着重来 ——
       以前这些地方直接 clearCaches()，设置页点一次「获取型号列表」，
       别的页面上正在轮询的任务与在飞的报价全被清空、下一轮全部重打上游。 */
    invalidateModels(providerId) {
      S._reg = null; S._regTs = 0;
      const pid = String(providerId || '');
      if (pid && window.Capabilities && Capabilities.sources) delete Capabilities.sources[pid];
    },
    async registry() {
      // 带 TTL：代理改了注册表（接入新平台）后，页面刷新即可看到，不用清缓存
      const now = Date.now();
      if (!S._reg || now - S._regTs > REG_TTL) {
        /* 取数走统一层：裸 fetch 没有超时也没有重试，代理刚重启时会直接落到「空注册表」 */
        try {
          const r = window.Net ? await Net.fetch('/registry', { timeout: 15000, retry: 2 }) : await fetch('/registry');
          if (!r.ok) throw new Error('HTTP ' + r.status);
          S._reg = await r.json(); S._regTs = now; S._regErr = '';
        }
        catch (e) {
          /* 失败**留住原因**，不静悄悄塞一个空注册表。原来的 `catch { _reg = {providers:[]} }`
             后果是整页说谎：语音那栏说「还没配语音接口」（其实密钥在 .env 里是好的）、
             型号下拉全空、「一次出 4 张」退成「再画一张」，而界面上没有任何一处
             提到「本地代理没起来」—— 用户只会去设置页反复重填密钥。
             空数组还会被当成「注册路由里没有这一类平台」继续往下传，越传越看不出根因。 */
          S._regErr = errText(e);
          if (!S._reg) S._reg = { providers: [] };
          console.warn('[Api] 注册表读不到（' + S._regErr + '）—— 型号、能力与「配没配密钥」在它起来之前都不可信');
        }
      }
      warnOldProxy(S._reg);
      warnProxyDown(S._reg);
      /* 「这一家配没配密钥」顺带取一次：型号下拉要靠它把**没添加**的那几家筛掉
         （`pickable` → `provUsable`）。以前只有设置页调 `envStatus()`，于是导演台 / 工作台 /
         各页面各自的 `envKnown()` 恒为假 → 判据按「读不到就不筛」处理 → 没配密钥的厂商照样出现在
         下拉里。**不在这里补，就只能每个页面各写一行**，而漏一处就有一页不对。
         刻意不 await：它只影响下拉筛谁，不该让整页等它；失败也无所谓（envKnown 保持假 = 不筛）。 */
      if (!S._envOk) { try { await this.envStatus(); } catch (e) {} }
      return S._reg;
    },
    /* 注册表读没读到（页面据此画一条不会消失的提示 + 重新连接按钮；
       空数组本身分不清「没配」与「代理没起来」，所以原因要一起交出去）。 */
    regFailed() { return !!(!(S._reg && (S._reg.providers || []).length) && S._regErr); },
    regError() { return S._regErr || ''; },
    /* 服务端环境密钥的来源状态（`{kid: {hasEnv, tail}}`，**不含密钥本体**）。
       单独缓存一份：侧栏算「这一家在不在用」要用，设置页也要 —— 各拉一次是两次同样的请求。
       ⚠ 取失败时返回的 `{}` 与「真的一家环境密钥都没有」长得一模一样，调用方必须能分开 ——
       `provUsable` 拿到空对象会把**所有只靠 .env 的平台都判成没在用**，于是「只向本机在用的平台
       取能力/型号」这件事会把真正在用的那几家整批漏掉（型号下拉全空，且没有任何报错）。
       所以成败用 `envKnown()` 单独问一句，别靠「结果是不是空对象」去猜。 */
    async envStatus() {
      const now = Date.now();
      if (!S._env || now - S._envTs > REG_TTL) {
        try {
          const r = window.Net ? await Net.fetch('/env-status', { timeout: 8000, retry: 0 }) : await fetch('/env-status');
          if (r && r.ok) { S._env = await r.json(); S._envOk = true; }
          else { S._env = S._env || {}; S._envOk = false; }
          S._envTs = now;
        } catch { if (!S._env) S._env = {}; S._envOk = false; }
      }
      return S._env;
    },
    /* 上一次 envStatus **真的取到了**吗。false 有两种（曾经有缓存但这次失败 / 还没取过），
       对调用方是同一件事：**「某家不在结果里」不能推出「这一家没有环境密钥」**。 */
    envKnown() { return !!S._envOk; },
    /* 「这一家在本机算不算在用」——**只有这一份判据**。
       两处必须完全一致：设置页「供应商与密钥」那张卡列哪几家、侧栏「账户余额」列哪几家。
       各写一份就会出现「设置页里根本没有这一家、侧栏却挂着一张永远「获取失败」的卡」。
       三档算在用：自己添加进来的（`custom`）、设置里填了密钥的、服务端环境里有的。 */
    provUsable(prov, env) {
      if (!prov) return false;
      if (prov.custom) return true;
      const kid = prov.keyId || prov.id;
      /* 这里**必须**和设置页的 `keyFor` 一样直接读 localStorage，不能改走 Store.read ——
         两处读取口一旦不同分，就回到「设置页不列、侧栏列」那个毛病（这正是要修的那个 bug）。
         存的是明文字符串（Store 的信封只有代理那侧包着）。 */
      try { if (String(localStorage.getItem('sk_key_' + kid) || '').trim() !== '') return true; } catch (e) {}
      return !!(env && env[kid] && env[kid].hasEnv);
    },
    /* 跑着的代理是不是旧版由 warnOldProxy 在取注册表时顺手提醒，界面不需要单独读版本号 */
    oldProxyNotice,
    /* 本机环境（/sys-status）只有一份取法与一份说法：设置页那一栏、
       助手的 doctor 三边都要问，各写一遍就会出现「设置页说能用、助手说不能用」。 */
    sysStatus, sysDir, sysHealth, sysFaultLines, relayLines, sysStatusLines, SYS_WHY,
    repoUpdateCheck, repoUpdateText,
    /* 浏览器内导出的能力：设置页那一栏与助手 doctor 读这同一份（不为了体检去下解码包）。 */
    exportCaps,
    /* 本机资产库用量（/assets-usage）同一族：设置页那一栏与复制文本读这同一份。 */
    assetsUsage, usageLines,
    providers() { return (S._reg && S._reg.providers) || []; },
    /* 按 id / keyId / kind / relay 找平台 */
    prov(ref) {
      const list = this.providers();
      if (!ref) return list[0] || null;
      return list.find(p => p.id === ref || p.keyId === ref)
        || list.find(p => p.kind === ref)
        || list.find(p => p.relay === ref) || null;
    },
    /* 「这一条记录属于哪一家」：只按平台 id 查，查不到就是 null。
       与 prov() 的区别是**不兜底**——空号不能落到第一家去（那会把 A 的任务撤到 B 上）；
       页面以前各自包一层 try/catch 写同一段，收在这里。 */
    provOf(id) {
      if (!id) return null;
      try { return (this.providers() || []).find(p => p.id === id || p.keyId === id) || null; }
      catch (e) { return null; }
    },
    /* 本机账行的 provider 注记缺失 / 是 'local' / '本机' 时，按条目的 upstream 域名认平台：
       文件字节从哪个平台的地址取回来，就是谁家的产物。比对只看域名（hostname，忽略端口与路径）——
       拾帧的取产物地址带非默认端口（shizhenvideo.com:9443），按 host（含端口）比对永远对不上。
       同域多档（拾帧 / SparkCine 的 视频·图片·音频 三家共用一个 base）按 `wantKind`（媒体档 id）
       优先挑同档那一家，挑不出再落第一家；注册表还没就位（setRegistry 没跑过）就认不出——
       显示层落「本机」，与旧行为一致。 */
    providerByUpstream(url, wantKind) {
      if (!url || !S._reg) return '';
      let h = '';
      try { h = new URL(/^https?:\/\//i.test(String(url)) ? String(url) : 'https://' + String(url)).hostname.toLowerCase(); } catch (e) { return ''; }
      const hits = (S._reg.providers || []).filter(p => {
        try { return p.base && new URL(p.base).hostname.toLowerCase() === h; } catch (e) { return false; }
      });
      if (!hits.length) return '';
      const byKind = wantKind ? hits.find(p => p.kind === wantKind) : null;
      return ((byKind || hits[0]) && (byKind || hits[0]).id) || '';
    },
    keyId(prov) { return (prov && (prov.keyId || prov.id)) || ''; },
    /* 按 keyId 读的 localStorage 开关（sk_key_ / sk_base_ / sk_off_ 都是这一套键名口径）。 */
    _ls(prov, prefix) {
      const id = this.keyId(prov);
      return id ? (window.LS.get(prefix + id) || '') : '';
    },
    /* 密钥：只认这一家自己的 keyId（registry 里 sparkcine-video 的 keyId 就是 sparkcine，共用一把）。
       绝不跨平台兜底 —— 把 A 平台的密钥发给 B 平台会直接 401（B 原本靠代理注入环境密钥可用） */
    key(prov) { return this._ls(prov, 'sk_key_'); },
    /* 本机存过的自定义上游地址（不管这一家认不认，界面要能说出「填过但不生效」） */
    baseStored(prov) { return this._ls(prov, 'sk_base_'); },
    /* 真正会发出去的地址：只有 registry 声明了 baseEditable 的平台才认。
       代理那边按同一条声明决定换不换基址（proxy.js 的 relayHit.baseEditable），
       两边判据必须一致，否则界面显示「已用自定义地址」而请求仍打到官方地址。 */
    base(prov) { return (prov && prov.baseEditable) ? this.baseStored(prov) : ''; },
    /* 这一家在设置页被勾掉了「暂时不用」 */
    isOff(prov) { return this._ls(prov, 'sk_off_') === '1'; },
    /* 新任务能用哪几家：**停用的不出现，没添加（没配密钥）的也不出现**。
       以前这里只筛「停用」（sk_off_），于是注册表里声明了型号、但本机压根没配密钥的那几家
       （openai / moonshot / siliconflow / minimax-video …）照样出现在各页面型号下拉里 ——
       用户在工作台的视频下拉里看到的是 minimax/h3、T2V-01-Director 这类
       **本机根本调不通**的型号，而真正配了密钥的 vgenv 反而被挤到看不见。
       「能不能用」直接问 provUsable（**唯一一份判据**：设置页「供应商与密钥」、
       侧栏余额、这里三处共用），不再各写一份。
       **读不到 /env-status 时保持原样**：envKnown() 为假时一律放行 ——
       判据缺数据不等于「这一家没配」，把靠服务端 .env 配密钥的平台一起清掉是更坏的错。

       **只筛这一条路径**：Api.prov() 与 REG.providers 照样能查出被筛掉的那几家，
       否则关掉一家 / 没配密钥的那家，它名下的**历史任务**会被渲染成「未知平台」
       （收藏、资产库、导演台都在读旧任务 —— 那是另一个查询，不是「新任务能用谁」）。 */
    pickable(provs) {
      const list = provs || this.providers();
      return list.filter(p => {
        if (this.isOff(p)) return false;
        /* **必须把 _env 传进去**：provUsable 的环境密钥那一档读的是**参数** env，
           不传就只剩 localStorage 与 custom 两档 —— 于是**靠服务端 .env 配密钥的
           sparkcine / vgenv / mimo 会整批从下拉里消失**（比「多列出没配的」更坏：
           那是把本来能用的也弄没了）。 */
        return this.envKnown() ? this.provUsable(p, S._env) : true;
      });
    },
    /* ---- 设置页「添加自定义供应商」那一份清单（键 sk_custom，JSON 数组）----
       页面只存「照哪一家的接口形状 + 地址 + 型号 id + 显示名」，条目怎么拼成完整声明
       全在 proxy.js 的 buildCustom 里（endpoints / create / list 都取自模板）。
       两边各拼一套就会出现「设置页看着挺好、下拉里那条是残缺的」。
       DataSync 把这一份镜像成 .data/sk_custom.json，代理读那个文件 —— 于是换机器、
       云同步、整包备份都跟着数据文件走，不用另外登记。 */
    customList() {
      try {
        const a = window.LS.json('sk_custom', []);
        return Array.isArray(a) ? a : [];
      } catch { return []; }        // 写坏过一次就不再猜：界面按「没有自定义平台」渲染，代理那边会说明读失败
    },
    /* 返回 LS.set 的布尔值：清单写不进去（配额满 / 隐私模式）时调用方要能当场说「没加上」，
       不能卡片画出来、回执说「已添加」，下一次刷新这一家就没了。 */
    customSet(list) { return window.LS.set('sk_custom', JSON.stringify(list || [])); },
    customId() { return 'cus-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); },
    /* 删掉一家：清单里那条 + 它名下的密钥 / 停用勾选 / 万一存过的地址 / 型号偏好一起清。
       只删清单会留下 `sk_key_cus-xxx` 这种没人认领的死数据，而且它跟着云同步出网。
       自填型号那一格以前没清：删掉之后它那份型号还留在盘上，而 keyId(null) 会兜底成
       'deepseek'，于是这份死数据在别处被读出来时表现成「别家凭空多出几个我填过的型号」。
       清单删不掉就整个收工（返回 false）：卡片还在但密钥没了，比「删一半」更难查。
       `sk_text_prov` 指着它也一并清掉 —— 死 id 留在盘上，设置页与助手读到的
       「作用文字 AI」就成了一个不存在的家。 */
    customDrop(id) {
      if (!this.customSet(this.customList().filter(e => e && e.id !== id))) return false;
      /* 清干净这一家名下的每一把钥匙。
         `sk_model_` 是漏掉过的那一个：设置页按 `sk_model_<keyId>` 存
         型号，而设置导出又把 `sk_model_` 整段带出去 —— 删掉一家之后它的型号选择还留在盘上，
         跟着导出/云同步跑到另一台机器；那边注册表里没有这个 keyId，这份死数据就没人认领了。 */
      ['sk_key_', 'sk_off_', 'sk_base_', 'sk_model_'].forEach(p => window.LS.del(p + id));
      if (window.LS.get('sk_text_prov') === id) window.LS.del('sk_text_prov');
      /* 「自己填的型号」与「隐藏了哪几个」现在住在同一份 `sk_model_prefs` 里、按 keyId 分格，
         所以这里按格子摘，而不是再往 `sk_text_models_<id>` 上删一次 —— 那个键已经并进新键了，
         留着一条删除路径等于承认还有两处记录。 */
      if (window.ModelPrefs) window.ModelPrefs.drop(id);
      return true;
    },
    /* 端点 URL：端点名 → relay + 模板（{id} 用 sub 替换） */
    url(prov, name, sub) {
      const ep = prov && prov.endpoints && prov.endpoints[name];
      if (!ep) throw new Error(((prov && prov.name) || '该平台') + ' 没有声明「' + name + '」接口（这个型号没声明）');
      // 'local:/xxx' = 代理本地端点（如本地资产库），不加 relay 前缀
      const local = ep.startsWith('local:');
      const path = local ? ep.slice('local:'.length) : prov.relay + ep;
      return sub != null ? path.replace('{id}', encodeURIComponent(sub)) : path;
    },
    headers(prov, extra) {
      const h = { ...(extra || {}) };
      const k = this.key(prov);
      if (k) h['Authorization'] = 'Bearer ' + k;
      /* 自定义基址交给代理去换（它同样会校验只允许公网 https）。
         没声明 baseEditable 的平台这里是空串 → 不带这个头，请求照旧打到 registry 里的官方地址。 */
      const b = this.base(prov);
      if (b) h['x-up-base'] = b;
      return h;
    },
    /* 实际发出去的请求体 → 折叠面板能安全展示的一份。
       只做展示，不改请求：dataURL / base64 压成摘要（首帧图整段塞进 DOM 会把页面拖死），
       提示词过长按 20000 字截断（完整原文本来就在 PromptLog 归档里），数组 50 项、深度 6 层封顶。
       **绝不收 headers / cookie / Authorization / 幂等键** —— 这些不是「发给供应商的内容」，
       而是本机的凭据；展示请求体不需要它们。 */
    snapOf(body) {
      const LIMIT = 20000;
      const sizeText = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB'
        : n >= 1024 ? (n / 1024).toFixed(1) + ' KB' : n + ' B';
      const text = s => {
        if (/^data:/i.test(s)) {
          const comma = s.indexOf(',');
          const mime = /^data:([^;,]+)/i.exec(s);
          const bytes = Math.max(0, Math.round((s.length - comma - 1) * 0.75));
          return '<dataURL ' + ((mime && mime[1]) || '未知类型') + ' · ' + sizeText(bytes) + '>';
        }
        if (/^blob:/i.test(s)) return '<blob 地址（会话内有效，不展示）>';
        if (s.length > 2048 && /^[A-Za-z0-9+/=\r\n]+$/.test(s)) return '<base64 ' + sizeText(Math.round(s.length * 0.75)) + '>';
        return s.length > LIMIT ? s.slice(0, LIMIT) + '…（已截断，完整原文见提示词归档）' : s;
      };
      const walk = (v, depth) => {
        if (v == null) return v;
        if (typeof v === 'string') return text(v);
        if (typeof v === 'number' || typeof v === 'boolean') return v;
        if (depth >= 6) return '…（层级更深，已省略）';
        if (Array.isArray(v)) {
          const out = v.slice(0, 50).map(x => walk(x, depth + 1));
          if (v.length > 50) out.push('… 共 ' + v.length + ' 项');
          return out;
        }
        if (typeof v === 'object') {
          const out = {};
          Object.keys(v).forEach(k => {
            if (/^(?:headers?|cookies?|authorization|api[-_]?key|idempotency[-_]?key)$/i.test(k)) return;
            out[k] = walk(v[k], depth + 1);
          });
          return out;
        }
        return String(v);
      };
      try { return walk(body, 0); } catch (e) { return '<请求体无法展示：' + errText(e) + '>'; }
    },
    async request(prov, name, opts = {}) {
      const method = (opts.method || 'GET').toUpperCase();
      const q = opts.query ? ('?' + (opts.query instanceof URLSearchParams ? opts.query.toString() : String(opts.query))) : '';
      const headers = this.headers(prov, opts.headers);
      if (opts.body != null) headers['Content-Type'] = 'application/json';
      if (opts.noCache) headers['x-no-cache'] = '1';        // 强制回源，跳过代理的列表短缓存
      /* 幂等键由 registry 声明决定（create.idempotencyKey，默认支持）：
         · 支持（如 SparkCine）：带上。缺了它上游直接 400，只回一句「部分内容需要检查。」——
           所以统一在路由层兜底补上，页面封装漏传 headers 也不会再踩这个坑。
           带键的 POST 才允许 Net 层自动重试（服务端按键去重，重试不会建出第二条任务）。
         · 不支持（如 VGENV / MiMo）：不但补，还要把页面显式塞进来的删掉 ——
           没有去重保证时重试会重复建任务、重复扣费（见 ui.js 的 Net.fetch 重试策略）。 */
      const wantIdem = !((prov && prov.create && prov.create.idempotencyKey) === false);
      if (method === 'POST') {
        let idem = headers['Idempotency-Key'] || headers['idempotency-key'] || '';
        if (wantIdem && !idem) {
          idem = (window.crypto && crypto.randomUUID)
            ? crypto.randomUUID()
            : 'k-' + Date.now() + '-' + Math.random().toString(16).slice(2);
        }
        if (wantIdem) {
          if (!headers['Idempotency-Key'] && !headers['idempotency-key']) headers['Idempotency-Key'] = idem;
          /* 幂等键进请求体：拾帧把键放在 body 的 idempotency_key（不是请求头）。
             声明 create.idempotencyBody 点名这个字段时，把**同一个键**同时写进头与体 ——
             上游按体里的键去重，头只是给 Net 层「带键 POST 可重试」那个判据看的。
             预览走 buildBody、不经过 request，天生不带这个键（符合「预览剥掉幂等键」）。 */
          const idemField = (prov && prov.create && prov.create.idempotencyBody) || '';
          if (idemField && idem && opts.body && typeof opts.body === 'object' && !Array.isArray(opts.body)) {
            opts.body[idemField] = idem;
          }
        } else {
          delete headers['Idempotency-Key']; delete headers['idempotency-key'];
        }
      }
      /* 创建任务的响应可能很慢（平台要排队 / 校验，实测 VGENV 有超过 60 秒的）：
         给它更长的总超时。否则浏览器先掐断 → 页面以为失败、平台其实已受理 → 用户重试就重复建任务。
         其它请求保持默认（「设置 → 网络与刷新」可调）。代理侧对 create 也放宽到 120 秒（见 proxy.js）。 */
      const timeout = opts.timeout != null ? opts.timeout
        : (method === 'POST' && name === 'create' ? 150000 : undefined);
      let d;
      try {
        d = await rawFetch(this.url(prov, name, opts.id) + q, {
          method: opts.method || 'GET',
          headers,
          body: opts.body != null ? JSON.stringify(opts.body) : undefined,
          timeout,
        });
      } catch (e) {
        /* 余额类错误在这一层补「这一家的余额在哪儿看」：`errorMessage` 那一层不认识 provider，
           而「去用量与余额页看看」这句话对没有余额接口的家（MiMo）是**指错路**的。
           就地改 err.message 再抛同一个对象：status / code / issues / transient / maybeSubmitted
           那几个字段一个都不能丢（丢了页面上的「可能已受理」判据就失效）。 */
        if (this.isBalanceErr(e)) { try { e.message += this.balanceHint(prov); } catch (e2) {} }
        throw e;
      }
      /* 任何页面创建任务都归档一份提示词（存进归档文件夹，见 PromptLog）：
         平台不返回 prompt 时（如 VGENV），资产库要靠它把提示词补显示出来。
         归档只在这一处发生（Api.create 也走这里，它不再自己存第二份）。 */
      try {
        // log:false = 页面自己归档（如语音那种没有平台任务号的），别再存一份
        // log.prompt = 界面想归档**原文**时用（导演台提交的是平台语法的描述，归档要原始描述）
        const archPrompt = (opts.log && opts.log.prompt) || (opts.body && opts.body.prompt) || '';
        if (name === 'create' && archPrompt && opts.log !== false && window.PromptLog) {
          const p = this.parseItem(prov, d);
          const id = (p && p.genId) || (d && (d.id || d.task_id || d.job_id));
          /* 注册表用本模块自己的 _reg（不是页面的 REG）：
             以前这里裸写 REG，靠「页面恰好在全局声明了 let REG」才不抛 ReferenceError —
             没有那个绑定的页面（shell、以及任何只用 Api 的脚本）会被外层那个空 catch 静默吞掉，
             表现就是「任务建了、归档里却压根没有这条」。 */
          if (id) PromptLog.save(S._reg, { type: (opts.log && opts.log.type) || PromptLog.ctxType(prov),
            prompt: archPrompt, model: (opts.log && opts.log.model) || (opts.body && opts.body.model),
            provider: prov.id, task: id,
            title: opts.log && opts.log.title, meta: opts.log && opts.log.meta,
            promptLang: opts.log && opts.log.promptLang,
            promptAlt: opts.log && opts.log.promptAlt,
            promptAltLang: opts.log && opts.log.promptAltLang });
        }
      } catch (e) {}
      /* 建了一条真任务就说一声（判据与发送都在 workbench.js 的总线那一处）：
         此刻活着的那个页面如果手里没有这一条，它既不会去轮询、也不会自己重拉列表 ——
         表现就是「在导演台出了图，资产库不点重新加载就一直看不到」。
         包一层 try：这是通知，不能因为它把「任务其实已经建好了」这件事说成一次提交失败。 */
      if (name === 'create') {
        try { if (window.Wb && Wb.busEmit) Wb.busEmit('create', { provider: (prov && prov.id) || '' }); } catch (e) {}
      }
      return d;
    },
    /* 「这个 host 属于 registry 里哪一家」=「A 家密钥打到 B 家地址」与「第三方中转」两类告警的唯一判据。
       文字 AI 与生成平台的自定义地址都走它（TextAI.baseOwner 现在只是它的旧入口名）。
       比对只看 host，不看路径：同一个域名下的不同前缀仍是同一家。
       返回值里的 `custom` 说明撞上的那一家**自己也是用户加的**：同一个网关服务两类生成（一家管图、一家管视频）
       是完全正常的用法，所以那种撞车只能提示、不能拦；只有「内置平台的官方地址」才该拦。 */
    hostOwner(REG, base, prov) {
      const b = String(base || '').trim();
      if (!b) return null;
      const hostOf = v => { try { return new URL(/^https?:\/\//i.test(String(v)) ? String(v) : 'https://' + v).host; } catch (e) { return ''; } };
      const h = hostOf(b);
      if (!h) return null;
      if (prov && hostOf(prov.base) === h) return null;                 // 就是它自己的官方地址
      const others = ((REG && REG.providers) || []).filter(x => x !== prov && hostOf(x.base) === h);
      if (others.length) return { kind: 'other-provider', host: h, name: others[0].name || others[0].id,
        id: others[0].id, custom: !!others[0].custom, official: prov && prov.base };
      /* 官方地址之外的第三方中转：同样危险（官方密钥发到别处），但要分一种说法 */
      return { kind: 'other-host', host: h, name: h, id: '', custom: false, official: prov && prov.base };
    },
    /* 「验证密钥」：挑一个**只读、不建任务**的接口问一次，把结果说成人话。
       按平台声明排优先级：余额（credits，能顺带报出余额）→ 模型清单（models）→ 任务列表（list，取 1 条）。
       `local:` 开头的端点是本工作台自己的落盘接口，问它证明不了上游密钥，所以跳过。
       这一条只有一份实现：设置页与助手都用它，别再在页面里拼一套「先试 credits 再试 list」。 */
    verifyEp(prov) {
      const ep = (prov && prov.endpoints) || {};
      const up = k => ep[k] && !String(ep[k]).startsWith('local:');
      if (up('credits')) return 'credits';
      if (up('models')) return 'models';
      if (up('list')) return 'list';
      return '';
    },
    /* 验证会打到哪一个只读端点、它中文叫什么。界面那句「正在问一次余额…」用它，
       不要再自己排一遍优先级（那是第二份判据，两边说法会慢慢走岔）。 */
    verifyTarget(prov) {
      const via = this.verifyEp(prov);
      return { via, label: via === 'credits' ? '余额' : via === 'models' ? '型号清单' : via === 'list' ? '任务列表' : '' };
    },
    /* 验证用的请求头：opts 里传了 key/base 就用**表单里此刻的那一对**（设置页「验证」按钮要用它，
       否则要先等它落盘才能试，而这一页落盘的凭据是「改完」= change，正在敲的那一半还没进盘）；
       没传就用磁盘上保存过的那对。 */
    verifyHeaders(prov, opts = {}) {
      const h = {};
      const k = opts.key != null ? String(opts.key).trim() : this.key(prov);
      if (k) h['Authorization'] = 'Bearer ' + k;
      const b = opts.base != null ? (prov && prov.baseEditable ? String(opts.base).trim() : '') : this.base(prov);
      if (b) h['x-up-base'] = b;
      return h;
    },
    async verify(prov, opts = {}) {
      const t = this.verifyTarget(prov);
      if (!t.via) return { ok: false, why: '这一家没有声明任何只读的接口（余额 / 型号清单 / 列表），本机没法验证密钥' };
      const via = t.via, label = t.label;
      let d = null, err = null;
      try {
        d = await rawFetch(this.url(prov, via) + (via === 'list' ? '?limit=1' : ''),
          { headers: { ...this.verifyHeaders(prov, opts), 'x-no-cache': '1' }, timeout: 20000, retry: 0 });
      } catch (e) { err = e; }
      if (err) {
        const m = String(err.message || err);
        /* 401/403 才是密钥的问题；403 也可能是这个接口要更高权限（界面照实说，不编「密钥无效」） */
        if (err.status === 401) return { ok: false, via, label, why: '密钥被拒（HTTP 401）：' + m };
        if (err.status === 403) return { ok: false, via, label, why: '权限不足（HTTP 403）：' + m + ' —— 这把密钥能连但读不了' + label };
        if (/api.?key|密钥|auth|unauthor|invalid/i.test(m)) return { ok: false, via, label, why: '密钥或地址不对：' + m };
        return { ok: false, via, label, why: '问了一次「' + label + '」没成功：' + m };
      }
      /* 余额接口按 balance.style 解析成统一结构；另外两种只数得出条数 */
      if (via === 'credits') {
        const b = this.balance(prov, d);
        if (b && b.ok === false) return { ok: true, via, label, detail: '通了，但余额字段不在声明的位置（' + label + '读不出数）' };
        /* 积分账户原样报数，金额账户折成 ¥ 两位小数 —— 口径只在 Api.balText 一处 */
        return { ok: true, via, label, detail: '余额 ' + (this.balText(b) || '读不出数') };
      }
      const arr = this.modelRows(d);
      if (!Array.isArray(arr)) return { ok: true, via, label, detail: '通了，但返回的不是清单（界面按能力声明兜底）' };
      return { ok: true, via, label, detail: '通了，' + label + ' ' + arr.length + ' 条' };
    },
  };
}
