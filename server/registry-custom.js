/* 自定义接口一族：设置页登记的「自定义供应商」清单 → provider 声明。
   声明数据在 server/registry-data.js，装配与对外接口在 server/registry-config.js；
   这一份只做清单的读、校验与建声明，状态仓的 readKey 与出站护栏由装配层注入。 */
'use strict';
const { REGISTRY } = require('./registry-data.js');

function createCustomProviders(deps) {
  const { readKey, safeOutboundUrl } = deps;

  /* ============================================================================
     用户在设置页「添加自定义供应商」时登记的接口（六档能力：图片 / 视频 / 语音 / 文字 / 识别 / 搜索）
     ----------------------------------------------------------------------------
     为什么大多不需要改代码：市面上大量的中转站 / 企业网关跑的就是这里已经支持的那套接口，
     只是**换一个地址、换一把密钥、型号清单不一样**。所以「添加一家」= 拿一条内置声明当
     **接口形状模板**，只替换 id / 名称 / 地址 / 型号；endpoints、create、list、balance、
     uploadFields 全照模板走，页面完全不知道「这一家是新加的」。
     接口形状真不一样（另一套任务与字段命名）的平台仍然要改上面的 REGISTRY —— 这里不猜、不编字段。

     文字 AI 走的是同一条路，不是另一套机制：`TextAI.all()` 现读**合并后**注册表里 `kind:'text'`
     的那几条，所以加一家自定义文字供应方之后，设置页那个下拉、润色、识图、用量都自动多一项。

     清单从哪来：设置页把表单写进 localStorage 的 `sk_custom`（一份 JSON 数组），
     ui.js 的 DataSync 顺手镜像成 `.data/sk_custom.json` —— 这一节读的就是那个文件。
     于是自定义平台自动跟着数据文件走（换机器、云同步、整包备份都不用另外登记一次）。
     条目形状：`{ id, name, base, caps:[{ kind, shape:<内置 provider id>, shapeId, models:[{id,name}] }] }`
      （旧版 `kind + shape + models` 与 `keyId + extras[]` 仍按只读兼容搬成 caps）。

     安全三条（动这里之前先读）：
     1. **地址只收公网 https**：过 safeOutboundUrl，回环 / 内网 / 明文 http / 解析到内网的域名
        一律丢掉整条并说明原因 —— 这一条路由会把浏览器递来的密钥转发出去。
     2. **绝不回退到 .env 里的内置密钥**：这一家的 base 是用户自己填的陌生主机，
        代理要是把 SPARKCINE_API_KEY 投过去，等于把内置密钥送到别人的服务器。
        所以建出来的 provider 摘掉 keyEnv / defaultKey，转发时也不查 DEFAULTS（见 relayHit 那段）。
     3. relay 前缀固定 `/custom/<id>`，和内置平台一样只接受同源请求（见 RELAY_PREFIXES）。
     ========================================================================== */
  const CUSTOM_RELAY = '/custom';
  /* **不设家数上限**（v11 起）。以前是 12 家，理由是「加十几家足够了，顺便封掉刷爆注册表的写法」——
     但它把两件正经事也堵死了：① 内置平台现在也要先「添加」一次才进设置页的供应商清单，
     常用平台都接一遍就撞上限；② 用户要接十几个中转站是真的会发生的（一个网关一套协议）。
     清单是**本机**文件、每条都要过一次下面的 customProblem（公网 https / 型号齐全 / 不撞别家），
     刷不爆什么，所以这一层闸撤掉，只留下面那些真判据。 */
  const CUSTOM_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{1,40}$/;
  /* 一个自定义供应商 = 一张账号卡 + 一到六档能力。同一档只允许一条（一档一套接口形状），
     每档建一条 provider，共用 `keyId = 条目 id` —— 设置页按 keyId 归并成一张卡，
     与内置那几家（MiMo 的文字 + 语音）同一副形状。 */
  const CUSTOM_KIND_ZH = {
    image: '图片生成', video: '视频生成', audio: '语音合成', text: '文字 AI',
    asr: '语音识别', search: '联网搜索',
  };
  const CUSTOM_KINDS = Object.keys(CUSTOM_KIND_ZH);
  const SERVICE_KINDS = ['asr', 'search'];
  const isServiceKind = kind => SERVICE_KINDS.indexOf(String(kind || '')) >= 0;
  /* 一条自定义条目 = 一张账号卡 + 一组能力。六档同一形状：`caps[]` 里每一项是
     `{ kind, shape, shapeId, models, ... }`；语音识别 / 联网搜索不再挂在文字那一类下面。
     旧条目仍照读：`kind + shape` 抬成一项；`keyId + extras[]` 抬成 asr/search 两项
     （型号取模板声明里的默认型号）。写入口只写新形状。 */
  function customCapsOf(e) {
    if (!e || typeof e !== 'object') return [];
    const expand = list => {
      const out = [];
      (Array.isArray(list) ? list : []).forEach(c => {
        if (!c || typeof c !== 'object') return;
        const kind = String(c.kind || '');
        if (kind === 'text' && (c.asr || c.search)) {
          const textCap = { ...c };
          delete textCap.asr; delete textCap.search;
          out.push(textCap);
          ['asr', 'search'].forEach(field => {
            const decl = c[field];
            if (!decl) return;
            const from = String((decl && decl.from) || '');
            const tpl = REGISTRY.providers.find(p => p.id === from);
            out.push({ kind: field, shape: from, shapeId: '', models: defaultServiceModels(tpl, field) });
          });
          return;
        }
        out.push(c);
      });
      return out;
    };
    if (Array.isArray(e.caps) && e.caps.length) return expand(e.caps);
    if (e.kind && e.shape) {
      return expand([{ kind: e.kind, shape: e.shape, shapeId: e.shapeId, models: e.models,
        asr: e.asr, search: e.search }]);
    }
    /* 旧版「给已有账号补的识别 / 搜索」只存 `extras[]`：没有 models，
       这里按模板声明补默认型号，读侧照常能用；下一次在设置页保存时写成新形状。 */
    if (Array.isArray(e.extras)) {
      return e.extras.map(x => {
        const kind = String((x && x.kind) || '');
        if (!isServiceKind(kind)) return null;
        const tpl = REGISTRY.providers.find(p => p.id === String((x && x.from) || ''));
        return { kind, shape: (x && x.from) || '', models: defaultServiceModels(tpl, kind) };
      }).filter(Boolean);
    }
    return [];
  }
  function defaultServiceModels(tpl, kind) {
    if (!tpl || !tpl[kind]) return [];
    const decl = tpl[kind];
    const ids = Array.isArray(decl.models)
      ? decl.models.map(m => (m && m.id) || m) : [];
    if (!ids.length && decl.model) ids.push(decl.model);
    return ids.filter(Boolean).map(id => ({ id: String(id) }));
  }
  function ownerOfKey(builtins, kid) {
    const key = String(kid || '');
    if (!key) return null;
    return builtins.find(p => String(p.keyId || p.id) === key) || null;
  }
  /* provider id 只在主类上用条目 id；其余类加 `-<kind>` 后缀。后缀不参与界面显示，
     只用于 relay 分段与「按 id 找这一条」。 */
  const customProvId = (id, kind, index) => index > 0 ? String(id) + '-' + String(kind) : String(id);
  /* 额外能力（语音识别 / 联网搜索）的接口声明从点名的那一家内置平台克隆：
     `shape` 就是那一家（openai 的 /audio/transcriptions、deepseek 的 /v1/tools/search…）。
     不在这里编字段 —— 克隆的是已经过校验的真实声明。 */
  function serviceDecl(builtins, kind, shape) {
    const t = builtins.find(p => p.id === String(shape || ''));
    if (!t || !t[kind] || (t.extraCaps || []).indexOf(kind) < 0) return null;
    return JSON.parse(JSON.stringify(t[kind]));
  }
  /* 内置声明里不能跟着用户走的那几项：身份、地址、密钥来源，以及「同一上游按媒体类型落到
     另一条内置 provider」的路由（mediaProviders 里写的是内置 id，自定义条目套上去会指错家）。
     pricing 也摘：单价是各家自己的事，照抄内置那一份会报出假价格（用量与预估都不该骗人）。 */
  const CUSTOM_STRIP = ['id', 'keyId', 'relay', 'base', 'keyEnv', 'defaultKey', 'site',
    'name', 'displayName', 'kind', 'models', 'mediaProviders', 'pricing', 'custom', 'customShape',
    /* `extraCaps` / `asr` / `search` 一律摘掉：那一族声明的是**内置那一家**的端点
       （/v1/tools/search、/paas/v4/web_search…），照模板克隆一份会把这些地址安到用户自己的网关上。
       自定义账号要识别 / 搜索，由 caps[] 里显式勾选、再按点名的那一家声明重新挂上
       （buildCustom 最后那一段）；不勾就一条都不带。 */
    /* default：内置「没显式选过时首选哪家」的旗标不能跟着复制 —— 照 OpenRouter 克隆一家，
       表现就成了「凭空多了一家默认」，润色打到用户的网关上。
       baseEditable：这一家的地址本来就是用户自己填的（就在 sk_custom 里），
       没有「官方地址 + 临时覆盖」这回事。摘掉它，代理也就**不接受**这条 relay 上的 x-up-base 头
       —— 否则浏览器递一个头就能把密钥改道送到别的主机。 */
    'default', 'baseEditable', 'extraCaps', 'asr', 'search'];

  const customNotice = { reason: '', dropped: [] };    // 最近一次读清单时丢掉的问题条目，/registry 带回去说明
  /* 缓存要连着 notice 一起存：以前只缓存了 provs，而 customNotice 是在**进函数时就清空**的，
     于是命中缓存的那一次（/registry 被连着问两次就是它）报回去的是「没有坏条目」——
     页面那句「有 N 条自定义平台没被本地代理认」会莫名消失，而坏条目其实还在清单里。
     缓存键就是状态仓里那份正文：键已经不在单独的文件里，按内容比才不会漏掉一次改写。 */
  let _customCache = { raw: null, provs: [], reason: '', dropped: [] };
  function customProviders() {
    let text = null;
    try { text = readKey('sk_custom'); }
    catch (e) {
      customNotice.reason = '读取 sk_custom 失败：' + e.message;
      _customCache = { raw: null, provs: [], reason: customNotice.reason, dropped: [] };
      return [];
    }
    if (_customCache.raw === text) {
      customNotice.reason = _customCache.reason;
      customNotice.dropped = _customCache.dropped;
      return _customCache.provs;
    }
    customNotice.reason = ''; customNotice.dropped = [];
    if (!text) { _customCache = { raw: text, provs: [], reason: '', dropped: [] }; return []; }
    let raw = null;
    try { raw = JSON.parse(text); } catch (e) {
      customNotice.reason = '读取 sk_custom 失败：' + e.message;
      _customCache = { raw: text, provs: [], reason: customNotice.reason, dropped: [] };
      return [];
    }
    const list = Array.isArray(raw) ? raw : (Array.isArray(raw && raw.data) ? raw.data : []);
    const out = [];
    /* 六档都是模板（文字 AI 也算一类）。旧的清单里如果有拿文字平台当形状的条目，
       以前是「找不到模板」被丢掉并说明；现在它合法了，不必再让页面重新添加一次。 */
    const builtins = REGISTRY.providers;
    /* **不数家数上限**（v11 起，见上面「不设家数上限」那段）。坏条目照旧一条条说明为什么被丢掉，
       但前面有坏条目不再占位置，也不再有「第 N+1 家」这种与真问题无关的拒绝原因。 */
    list.forEach(e => {
      const id = String((e && e.id) || '').slice(0, 44);
      const bad = customProblem(e, builtins, out);
      if (bad) { customNotice.dropped.push({ id, why: bad }); return; }
      const owner = e.keyId ? ownerOfKey(builtins, e.keyId) : null;
      const caps = customCapsOf(e);
      caps.forEach((cap, i) => {
        if (isServiceKind(cap.kind)) return;
        out.push(buildCustom(e, builtins.find(p => p.id === cap.shape), cap, i, owner));
      });
      /* 识别 / 搜索各自一条只承载这一档的 provider：接口声明从这里克隆，型号也各存各的。
         一条条目里同时有文字档时不并进去 —— 并进去会让两档共用一份型号清单。 */
      caps.filter(cap => isServiceKind(cap.kind)).forEach(cap => {
        const carrier = buildServiceCarrier(e, cap, owner);
        attachServiceCaps(carrier, cap);
        out.push(carrier);
      });
    });
    _customCache = { raw: text, provs: out, reason: customNotice.reason, dropped: customNotice.dropped };
    return out;
  }
  /* 一条自定义条目能不能用；能用返回 ''，不能用返回「为什么不能用」（界面与日志同一句话）。
     v24 起一条条目是一组 caps[]：每一类各自校验形状 / 型号，额外能力（语音识别 / 联网搜索）
     再校验「点名的那一家内置声明真的存在」。 */
  function customProblem(e, builtins, already) {
    if (!e || typeof e !== 'object') return '不是对象';
    if (!CUSTOM_ID_RE.test(String(e.id || ''))) return 'id 只能是字母数字与 -_（1~41 位）';
    if (already.some(x => x.id === e.id)) return 'id 重复';
    if (builtins.some(p => p.id === e.id)) return 'id 和内置平台撞名';
    /* 密钥按 keyId 存：条目 id 撞上内置 keyId 就等于借那家的密钥发往自己的地址。
       给已有账号补能力走的是显式 keyId + 同主机校验，不靠条目 id 撞名。 */
    if (builtins.some(p => String(p.keyId || '') === String(e.id))) return 'id 和内置平台的账号撞名';
    if (already.some(x => String(x.keyId || '') === String(e.id) && !e.keyId)) return 'id 和已有账号撞名';
    if (!/^https:\/\//i.test(String(e.base || ''))) return '地址必须以 https:// 开头';
    if (!safeOutboundUrl(String(e.base || ''))) return '地址不是公网 https（回环 / 内网 / 域名解析到内网都拒绝）';
    try { const u = new URL(String(e.base)); if (u.username || u.password || u.search || u.hash) return '地址不能带账号、查询串或片段'; } catch { return '地址不合法'; }
    if (String(e.name || '').length > 80) return '名称太长';
    const caps = customCapsOf(e);
    if (!caps.length) return '没有声明任何能力';
    if (caps.length > 6) return '能力声明太多';
    if (e.keyId && !ownerOfKey(builtins, e.keyId)) return '要补能力的账号不存在（keyId：' + e.keyId + '）';
    const owner = e.keyId ? ownerOfKey(builtins, e.keyId) : null;
    if (owner && !sameHost(e.base, owner.base)) {
      return '补能力的地址必须与「' + (owner.name || owner.id) + '」的地址相同（' + owner.base + '）';
    }
    const seen = new Set();
    let firstTpl = null;
    for (let i = 0; i < caps.length; i++) {
      const cap = caps[i] || {};
      const kind = String(cap.kind || '');
      if (CUSTOM_KINDS.indexOf(kind) < 0) return '不认识的能力「' + kind + '」';
      if (seen.has(kind)) return '「' + (CUSTOM_KIND_ZH[kind] || kind) + '」声明了两次';
      seen.add(kind);
      const tpl = builtins.find(p => p.id === cap.shape);
      if (!tpl) return '找不到当模板的内置平台（' + (CUSTOM_KIND_ZH[kind] || kind) + ' 的 shape：' + (cap.shape || '(空)') + '）';
      /* 识别 / 搜索的「形状」必须点名一家真的声明过这一档的内置平台；
         其余五档要求模板类型与能力一致。 */
      if (isServiceKind(kind)) {
        if (!tpl[kind] || (tpl.extraCaps || []).indexOf(kind) < 0) {
          return (kind === 'asr' ? '语音识别' : '联网搜索') + '的接口形状「' + cap.shape + '」没有声明这一档';
        }
      } else if (tpl.kind !== kind) {
        return '「' + (CUSTOM_KIND_ZH[kind] || kind) + '」的接口形状「' + cap.shape + '」是 '
          + (CUSTOM_KIND_ZH[tpl.kind] || tpl.kind) + ' 那一类';
      }
      const models = Array.isArray(cap.models) ? cap.models : [];
      if (models.length > 200) return '「' + (CUSTOM_KIND_ZH[kind] || kind) + '」型号太多（超过 200 个）';
      if (models.some(m => String((m && m.id) || '').length > 160)) return '型号 id 太长';
      if (!isServiceKind(kind) && !models.length) return '「' + (CUSTOM_KIND_ZH[kind] || kind) + '」一个型号都没加';
      if (models.some(m => !String((m && m.id) || (typeof m === 'string' ? m : '') || '').trim())) {
        return '「' + (CUSTOM_KIND_ZH[kind] || kind) + '」里有空型号';
      }
      const pid = customProvId(e.id, kind, i);
      if (already.some(x => x.id === pid) || builtins.some(p => p.id === pid || String(p.keyId || '') === pid)) return 'id 重复（' + pid + '）';
      firstTpl = firstTpl || tpl;
    }
    for (const c of caps.filter(x => isServiceKind(x.kind))) {
      const pid = String(e.id) + '-service-' + c.kind;
      if (already.some(x => x.id === pid) || builtins.some(p => p.id === pid)) return 'id 重复（' + pid + '）';
    }
    /* 地址撞**别的**内置平台官方地址 = 拿 A 家的地址配 B 家的协议（设置页表单也拦这一种）。
       注意**不再**把「撞模板自己的官方地址」当错：v11 起内置平台也要先添加一次才进设置页清单，
       那个官方地址正是设置页自动填进去的默认值，照它添加就是「我要用这一家」。
       模板自己那个 host 要排除掉 —— 同一个上游往往有好几条内置 id（按媒体类型分的），
       它们彼此不算「撞」。手动补在已有账号上的条目不跑这一段：它们本来就该用那家的地址。 */
    if (!owner) {
      for (const cap of caps) {
        const tpl = builtins.find(p => p.id === cap.shape) || firstTpl || {};
        const other = builtins.find(p => p.base && !sameHost(p.base, tpl.base) && sameHost(e.base, p.base));
        if (other) {
          return '这个地址是「' + (other.name || other.id) + '」的官方地址，却配着「'
            + (tpl.name || tpl.id) + '」的接口形状 —— 选它自己、填密钥就能用，不用添加一遍';
        }
      }
    }
    return '';
  }
  /* 只比 host：路径不同（/v1 与 /api/v1）仍然是同一个上游，两个名字两把密钥照样说不清。 */
  function sameHost(a, b) {
    const h = v => { try { return new URL(/^https?:\/\//i.test(String(v || '')) ? String(v) : 'https://' + v).host.toLowerCase(); } catch { return ''; } };
    const x = h(a), y = h(b);
    return !!x && !!y && x === y;
  }
  function buildCustom(e, tpl, cap, index, owner) {
    const p = {};
    Object.entries(tpl).forEach(([k, v]) => { if (!CUSTOM_STRIP.includes(k)) p[k] = (v && typeof v === 'object') ? JSON.parse(JSON.stringify(v)) : v; });
    const baseName = String(e.name || e.id).slice(0, 40);
    p.id = customProvId(e.id, cap.kind, index);
    /* 密钥按**这一张账号卡**存：一个供应商几类模型共用 sk_key_<keyId>。
       给已有账号补能力时 keyId 是那家账号；否则就是这条条目自己。
       relay 仍按 provider id 各占一段（转发闸 / 转发前缀都按 relay 认家）。 */
    p.keyId = String(e.keyId || e.id);
    p.accountName = baseName;
    p.relay = CUSTOM_RELAY + '/' + p.id;
    p.base = safeOutboundUrl(String(e.base)).replace(/\/+$/, '');
    p.name = index > 0 ? (baseName + ' · ' + CUSTOM_KIND_ZH[cap.kind]) : baseName;
    p.displayName = baseName + ' · ' + (CUSTOM_KIND_ZH[cap.kind] || cap.kind);
    p.kind = tpl.kind;
    p.custom = !owner;
    p.manual = !!owner;
    p.manualId = owner ? String(e.id) : '';
    /* 补在已有账号上的 provider 用那一家自己的 keyEnv：base 已经在 customProblem 里
       校验过与 owner 同主机，回退到内置环境密钥才是安全的。 */
    if (owner) {
      p.keyEnv = owner.keyEnv || '';
      p.defaultKey = owner.defaultKey || '';
    }
    p.customShape = tpl.id;
    p.customShapeName = tpl.displayName || tpl.name;
    /* 模板的型号过滤是**那一家的上游怪癖**（MiMo 的 -tts 只适用于 MiMo 的型号命名）：
       照搬到用户网关上会把用户自己勾的 `tts-1` 这类 id 一起挡掉。自定义这一家的型号
       就是用户在表里明确勾选的那几个，过滤交给设置页的「隐藏」按需处理。 */
    delete p.modelsFilter;
    delete p.modelsExclude;
    /* 余额接口也是那一家的：模板里的 /user/balance、/wallet 在用户的网关上未必存在。
       照抄会让卡上永远挂一枚「读取失败」的余额；要查余额得由用户自己的网关声明（以后再加）。 */
    if (p.endpoints && p.endpoints.credits) {
      p.endpoints = { ...p.endpoints };
      delete p.endpoints.credits;
    }
    delete p.balance;
    /* 型号：id 在模板里出现过 → 用模板那份完整声明（只换显示名）；
       没出现过（这一家自己多出来的型号）→ 能力先照模板第一个型号起步，等它自己的 /models 覆盖。
       为什么给个起步：档位全空的型号在工作台里既选不了比例也选不了画质，看着像坏了。
       文字型号的输入能力（图 / 音 / 视）由条目里的 `vision` / `audio` / `video` 声明，
       那是用户在「添加 / 编辑供应商」那张表里点出来的，与内置家的 modelDocs 同一套字段。 */
    const tmodels = (tpl.models || []).concat(tpl.modelDocs || []);
    p.models = (cap.models || []).map(x => {
      const id = String((x && x.id) || (typeof x === 'string' ? x : '') || '').trim();
      const hit = tmodels.find(m => m.id === id);
      const base = hit || tmodels[0] || { modes: [] };
      const m = { ...base, id, name: String((x && x.name) || (hit && hit.name) || id).slice(0, 60) };
      ['vision', 'audio', 'video'].forEach(k => {
        if (x && x[k] !== undefined) m[k] = !!x[k];
      });
      if (!hit) m.optionsFrom = (tmodels[0] && tmodels[0].id) || '';
      return m;
    }).filter(m => m.id);
    return p;
  }
  /* 只承载语音识别 / 联网搜索的账号位：本身不是一类生成平台，kind 仍是 text（服务端按
     kind:'text' 找转写 / 搜索渠道），`serviceOnly` 让账号卡不去画「文字 AI」那一行。
     型号来自用户给这一档加的清单；搜索 chat 那一族要用型号，也从这一份里挑。 */
  function buildServiceCarrier(e, service, owner) {
    const tpl = REGISTRY.providers.find(p => p.id === service.shape) || {};
    const p = {};
    Object.entries(tpl).forEach(([k, v]) => { if (!CUSTOM_STRIP.includes(k)) p[k] = (v && typeof v === 'object') ? JSON.parse(JSON.stringify(v)) : v; });
    const baseName = String(e.name || e.id).slice(0, 40);
    p.id = String(e.id) + '-service-' + service.kind;
    p.keyId = String(e.keyId || e.id);
    p.accountName = baseName;
    p.relay = CUSTOM_RELAY + '/' + p.id;
    p.base = safeOutboundUrl(String(e.base)).replace(/\/+$/, '');
    p.name = baseName + ' · ' + (CUSTOM_KIND_ZH[service.kind] || service.kind);
    p.displayName = p.name;
    p.kind = 'text';
    p.modelKind = service.kind;
    p.serviceOnly = true;
    p.custom = !owner;
    p.manual = !!owner;
    p.manualId = owner ? String(e.id) : '';
    if (owner) {
      p.keyEnv = owner.keyEnv || '';
      p.defaultKey = owner.defaultKey || '';
    }
    p.customShape = tpl.id;
    p.customShapeName = tpl.displayName || tpl.name;
    delete p.modelsFilter;
    delete p.modelsExclude;
    if (p.endpoints && p.endpoints.credits) {
      p.endpoints = { ...p.endpoints };
      delete p.endpoints.credits;
    }
    delete p.balance;
    /* 这一条只给转写 / 搜索用：型号由用户自己加，不向上游取文字模型清单。 */
    if (p.endpoints) {
      p.endpoints = { ...p.endpoints };
      delete p.endpoints.models;
    }
    p.models = serviceModelsOf([service], tpl);
    return p;
  }
  function serviceModelsOf(services, tpl) {
    const map = new Map();
    services.forEach(cap => {
      (cap.models || []).forEach(x => {
        const id = String((x && x.id) || (typeof x === 'string' ? x : '') || '').trim();
        if (!id) return;
        const hit = ((tpl && tpl.models) || []).find(m => m && m.id === id);
        map.set(id, { ...(hit || { modes: [] }), id, name: String((x && x.name) || (hit && hit.name) || id).slice(0, 60) });
      });
    });
    return [...map.values()];
  }
  function attachServiceCaps(p, service) {
    if (!p) return p;
    const kind = String(service.kind || '');
    const decl = serviceDecl(REGISTRY.providers, kind, service.shape);
    if (!decl) return p;
    p[kind] = decl;
    p.extraCaps = [...new Set([...(p.extraCaps || []), kind])];
    p.capabilityKinds = [...new Set([...(p.capabilityKinds || []), kind])];
    return p;
  }

  return { CUSTOM_RELAY, customNotice, customProviders, buildCustom };
}

module.exports = { createCustomProviders };
