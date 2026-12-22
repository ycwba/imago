/* 生成表单族：型号偏好 / 生成参数 / 配音与字数闸 / 口播说明 / 流式面板。
   九个 window 面（ModelPrefs / AiGen / AdvParams / AdvExtras / TtsAdv / CharLimits /
   VoiceNote / AiStream / TplVars）从 assetlib.js 拆出（按已有的 window 面切文件）。
   加载顺序见 shell.html：api.js → assetlib.js → gen-forms.js；方法体只读
   Api / AssetLib / Capabilities / TextAI / InlinePolish 这些公开面与 api.js 的顶层函数。 */

/* ============================================================================
   TplVars —— **Skill 正文里的变量占位符**（`{cast}` `{what}` `{look}` …）的唯一一份填法
   ----------------------------------------------------------------------------
   一份 Skill 的正文里可以写占位符（例：`本集角色：{cast}`），程序在发请求前把**项目里的
   实际内容**填进去 —— 这就是「项目引用规则」：**Skill 写变量，程序按项目填料**。

   为什么是「声明」而不是「硬规则」：变量名由 Skill 作者定（`{cast}` 还是 `{roster}` 都行），
   程序只负责「填得上的填、填不上的原样留着」——
   填不上时那一段变量原样发给 AI，AI 看到 `{cast}` 三个字也知道那是要它自己补的地方，
   不会因为程序少给了一份名单就整条崩掉。

   替换只有这一份：素材库的音色/生图（`{cast}` `{ways}` `{preset}` `{what}` `{look}` …）、
   导演台的拆分镜 / 改分镜 / 新素材判定（`{what}` `{cast}` `{board}` `{assets}` `{dur}` …）
   全走它 —— 各写一份正则，规则迟早对不上（有一处认 `{x}` 另一处只认 `{{x}}`）。 */
window.TplVars = {
  /* 填变量：`{名字}` → 值。**填不上的原样留着**（不删、不留空）——
     「填不上」有两种：**没有这一项**（`undefined` / `null`）与**这一项这次是空的**（`''`）。
     两种都原样留着：留空会让 AI 以为「这一段没有内容」，
     而原样留着它至少知道那是个待补的位子（这一项这次没有料）。 */
  fill(tpl, vals) {
    const v = vals || {};
    return String(tpl == null ? '' : tpl).replace(/\{(\w+)\}/g, (m, k) => {
      const val = v[k];
      return (val == null || val === '') ? m : String(val);
    });
  },
  /* 这一份正文里写了哪些变量（设置页「项目引用规则」那一栏要列出来给用户看）。 */
  names(tpl) {
    const out = [];
    const seen = new Set();
    const re = /\{(\w+)\}/g;
    let m;
    const s = String(tpl == null ? '' : tpl);
    while ((m = re.exec(s)) !== null) {
      if (seen.has(m[1])) continue;
      seen.add(m[1]);
      out.push(m[1]);
    }
    return out;
  },
};

/* ============================================================================
   ModelPrefs —— 「这一家有哪些型号、哪一个被藏起来」的唯一一份本机记录
   ----------------------------------------------------------------------------
   一条 keyId 一份 `{ typed:[手填的 id], off:[被勾掉「隐藏」的 id] }`，整包存 `sk_model_prefs`
   （ui.js 的 DataSync 按 `sk_model_` 前缀镜像成 `.data/sk_model_prefs.json`，代理在 allProviders()
   里把它并进注册表 —— 所以「藏起来的型号在工作台消失」这件事不需要每个页面各判一遍）。

   为什么要有 typed：v13 起注册表不再写死型号清单。有型号接口的家（SparkCine / VGENV / MiMo）
   清单现取；没有的（MiniMax 视频与语音、硅基流动、智谱 —— 它们的 /models 只列**对话**模型，
   接上去只会把视频台变成聊天模型下拉）就只能由用户自己填 id。
   为什么要有 off：现取的清单动辄上百个型号（硅基流动 160+、vgenv 一整排档位），
   「这一家我只用两个」以前没有出口 —— 只能整个停用这一家（`sk_off_`），那是把密钥与历史一起停了。

   三条硬约定（都是本项目踩过的那一类）：
   ① **每个读写口都要先认出 keyId**（`of()` 里的判据），认不出就返回空 / 不写。
      以前 `keyId(null)` 会兜底成 'deepseek'，于是「填在 OpenRouter 的型号跑到另一家」；
   ② **旧键 `sk_text_models_<kid>` 一次性搬进来**（`migrate`），搬完就把旧键删掉 ——
      留着会变成「同一个概念两份记录」，谁新谁旧没人说得清。
      `migrate` 由 `ui.js` 在 **DataSync 对账之后**调一次，不在模块加载时跑（顺序反了会被对账拉回来）；
   ③ 界面要判「这个型号藏了没」只问 `isOff()` 一处，别在页面里再 `getItem('sk_model_prefs')` 数一遍。
   ========================================================================== */
window.ModelPrefs = {
  KEY: 'sk_model_prefs',
  LEGACY_PREFIX: 'sk_text_models_',
  _raw() {
    try {
      const v = JSON.parse(localStorage.getItem(this.KEY) || '{}');
      return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
    } catch { return {}; }             // 读坏了就当没勾过，绝不拿脏数据当写入底座
  },
  /* 认出这一家：与 TextAI.hasProv 同一条判据（认不出就不读写，宁可不加也不能写到别家去）。
     v24 起一格 = **账号 + 能力档**（`keyId:kind`）：同一个账号下文字与语音各有各的清单，
     否则 MiMo 那种共用一个 /v1/models 的家会把 TTS 型号混进文字下拉、反过来也一样。 */
  baseKid(prov) { const k = prov && (prov.keyId || prov.id); return k ? String(k) : ''; },
  kid(prov) {
    const k = this.baseKid(prov);
    if (!k) return '';
    /* `modelKind` 是「这一档的型号槽」：识别 / 搜索共用一条载体 provider 时，
       槽位仍按 asr / search 分开，不跟文字模型挤同一格。 */
    const kind = prov && (prov.modelKind || prov.kind) ? String(prov.modelKind || prov.kind) : '';
    return kind ? k + ':' + kind : k;
  },
  /* 这一条自己的型号过滤（与代理 withModelPrefs 同一套判据）：
     modelsFilter 是白名单，modelsExclude 是黑名单。旧数据按账号存、可能混着另一类的 id，
     读出来之前要按它筛一遍 —— 这正是「MiMo 的文字档列出 TTS 型号」那条的修法。 */
  _allow(prov, id) {
    const s = String(id || '');
    if (!s) return false;
    /* 过滤规则写歪了（非法正则）按「不过滤」处理：宁可按旧行为多列一个，也不要整份清单消失。 */
    try { if (prov && prov.modelsFilter && !new RegExp(prov.modelsFilter).test(s)) return false; } catch (e) { /* 见上：坏规则不拦 */ }
    try { if (prov && prov.modelsExclude && new RegExp(prov.modelsExclude).test(s)) return false; } catch (e) { /* 见上：坏规则不拦 */ }
    return true;
  },
  of(prov) {
    const k = this.kid(prov);
    if (!k) return { typed: [], off: [], got: [], media: {} };
    const raw = this._raw();
    let e = raw[k];
    let legacy = false;
    if (!e) {
      /* 旧格子按账号存（keyId 没有 :kind）：只作兜底，读出来的每一项都过 `_allow`。
         用户在新槽里改过一次之后 `raw[k]` 就在了，旧格子从此不再参与这一类。 */
      const lk = this.baseKid(prov);
      if (lk && raw[lk]) { e = raw[lk]; legacy = true; }
    }
    e = e || {};
    const list = a => (Array.isArray(a) ? a.map(x => String(x).trim()).filter(Boolean) : []);
    /* got = 「这一家的接口给过哪些型号」，落盘的一份。
       为什么必须落盘：以前它只活在设置页的内存 Map 里，于是
       ① 刷新一次那张清单就空了，界面上写着「这一家一个型号都还没有」；
       ② 别的页面（AI 助手的型号下拉）根本没有这份数据，只能看见自己填的那一两个。
       存 `{id, name}` 而不是光存 id：名字是接口给的，重新取一次不一定还带着，
       而清单上只有一串 id 时谁也认不出那是哪个型号。 */
    const got = (Array.isArray(e.got) ? e.got : [])
      .map(m => (m && typeof m === 'object'
        ? { id: String(m.id || '').trim(), name: String(m.name || '').trim() }
        : { id: String(m || '').trim(), name: '' }))
      .filter(m => m.id && this._allow(prov, m.id));
    /* media = 这个**型号**能收哪些输入（image / audio / video 三档，值 on / off）。
       与 provider 能提供哪类服务是两件事：同一个文字供应商里，有的型号只收文字、
       有的收图片 / 声音 / 视频。没写的档按接口字段 / 平台声明自动判。
       旧格子里的 media 只属于文字模型那一档 —— 非文字档不拿它兜底。 */
    const media = (!legacy || (prov && prov.kind === 'text' && !prov.serviceOnly))
      && e.media && typeof e.media === 'object' && !Array.isArray(e.media) ? e.media : {};
    return {
      typed: list(e.typed).filter(id => this._allow(prov, id)),
      off: list(e.off).filter(id => this._allow(prov, id)),
      got,
      media,
    };
  },
  typed(prov) { return this.of(prov).typed; },
  got(prov) { return this.of(prov).got; },
  /* 取回来的型号清单存下来（按 id 合并，**保留先到的那份名字**）。
     合并而不是整份替换：分页/多次取回、或用户手填的那几条不能被一次重取抹掉。
     不设条数上限 —— 滚动框就是为「很多条」准备的。 */
  setGot(prov, list) {
    if (!this.kid(prov)) return this.got(prov);
    const cur = this.of(prov).got;
    const map = new Map(cur.map(m => [m.id, m]));
    (Array.isArray(list) ? list : []).forEach(m => {
      const id = String((m && m.id) || m || '').trim();
      if (!id) return;
      const name = String((m && m.name) || '').trim();
      const old = map.get(id);
      map.set(id, { id, name: name || (old ? old.name : '') });
    });
    const all = [...map.values()];
    this._set(prov, { got: all });
    this._bust(prov);
    return all;
  },
  isOff(prov, id) {
    const s = String(id || '');
    return !!s && this.of(prov).off.includes(s);
  },
  /* 这个型号的输入能力覆盖（只记用户显式改过的档）：{ image:'on'|'off', ... }。 */
  mediaOf(prov, id) {
    const s = String(id || '');
    if (!s || !this.kid(prov)) return {};
    const m = this.of(prov).media[s];
    return (m && typeof m === 'object' && !Array.isArray(m)) ? Object.assign({}, m) : {};
  },
  /* 改这一档：'on' / 'off' 写覆盖，'auto' 删掉覆盖（回到接口 / 平台判断）。 */
  setMedia(prov, id, kind, mode) {
    const s = String(id || '');
    if (!s || !this.kid(prov) || ['image', 'audio', 'video'].indexOf(kind) < 0) return;
    const all = this.of(prov).media || {};
    const one = Object.assign({}, all[s] || {});
    if (mode === 'on' || mode === 'off') one[kind] = mode;
    else delete one[kind];
    if (Object.keys(one).length) all[s] = one; else delete all[s];
    this._set(prov, { media: all });
  },
  _set(prov, patch) {
    const k = this.kid(prov);
    if (!k) return false;                       // 认不出这一家就不写：见上面第 ① 条
    const all = this._raw();
    let cur = all[k];
    if (!cur) {
      /* 旧格槽（keyId 不带 :kind）只在 of() 的兜底里活着。建新槽时把 of() 现算的那份搬进来当
         底座 —— 否则第一次 setGot / setMedia 就把用户手填的型号（typed）与隐藏勾选（off）
         清没了，而 of() 的兜底从此不再参与（新槽已存在）。旧格子本体留在原地：与
         sk_text_models_ 同一套纪律 —— 搬完不删，老备份读回来还有兜底。 */
      const lk = this.baseKid(prov);
      if (lk && all[lk]) {
        try { console.warn('[ModelPrefs] 从旧格槽迁移型号偏好：' + k); } catch (e) { /* 控制台不可用就算了 */ }
        cur = this.of(prov);
      } else {
        cur = {};
      }
    }
    /* 四个字段**都要**先带出来再打 patch：早先这里只带 typed 与 off，
       于是 setOff(勾一下「展示」) 会把同一格里的 got 整份抹掉 ——
       表现为「我刚获取的型号列表，勾了一下就没了」，而勾选与获取看着毫无关系。 */
    all[k] = Object.assign({ typed: cur.typed || [], off: cur.off || [], got: cur.got || [], media: cur.media || {} }, patch);
    try { localStorage.setItem(this.KEY, JSON.stringify(all)); } catch (e) {
      if (window.Toast) Toast.err('型号偏好没存进本机：本机存储满，先清缓存。');
      return false;
    }
    return true;
  },
  addTyped(prov, id) {
    const s = String(id || '').trim();
    if (!s) return this.typed(prov);
    const t = this.typed(prov);
    if (!t.includes(s)) t.push(s);
    /* **不设条数上限**（以前是 `t.slice(-200)`，那行是「防 localStorage 写爆」想出来的，
       但它砍掉的是**最早的**那几条 —— 而那几条恰恰是用户最先手填、最可能还在用的。
       症状不像「存不下」，像「我填过的型号莫名少了几条」，而且没有任何提示。
       真要担心体积，滚轮条就是答案：设置页那块清单限高自滚，几百条也只占一屏。 */
    this._set(prov, { typed: t, off: this.of(prov).off.filter(x => x !== s) });
    /* 手填一次就把代理那份注册表缓存抵掉：不抵的话「填了型号，下拉里没有」要等到 60 秒缓存过期，
       而这一页的用户刚做完添加动作，那句话看起来就像填错了地方。 */
    this._bust(prov);
    return this.typed(prov);
  },
  removeTyped(prov, id) {
    const s = String(id || '');
    this._set(prov, { typed: this.typed(prov).filter(x => x !== s), off: this.of(prov).off.filter(x => x !== s) });
    this._bust(prov);
    return this.typed(prov);
  },
  setOff(prov, id, off) {
    const s = String(id || '');
    if (!s) return;
    /* 文字 AI 不记「藏起来」：那一档的型号清单是**单选**（选中的那个就是全站润色模型），
       界面上根本没有勾选框 —— 藏了就是藏了没人看得见、也勾不回来。
       而下拉仍然按 isOff 筛（同一个判据），于是一条被藏住的文字型号会：
       画在设置页那张清单里，点下去却报「不在下拉的选项里」。
       挡住写入口，这一类就再也不会产生「藏得住、看不见」的记录。 */
    if (off && prov && (prov.modelKind || prov.kind) === 'text' && !prov.serviceOnly) return;
    const list = this.of(prov).off.filter(x => x !== s);
    if (off) list.push(s);
    this._set(prov, { off: list });
    /* 与 addTyped 同一件事：藏/展示改的是「注册表里那一份 models」，而浏览器与代理都缓存着它。
       不抵掉的话「勾掉了，工作台下拉里它还挂着」要等到 60 秒，而这一页刚点完的人只会以为没生效。 */
    this._bust(prov);
  },
  /* 型号偏好改了 → 只让**这一家**的型号清单重取（见 Api.invalidateModels）。
     以前四处都调 Api.clearCaches()：全站的列表快照、在飞报价与 env 探测一起被清，
     设置页点一次「获取型号列表」就能让别的页面下一轮全部重打上游。 */
  _bust(prov) {
    /* 注册表缓存按 provider / keyId 认（不带 `:kind`）：这里传基础账号 id。 */
    const kid = this.baseKid(prov);
    if (!kid || !window.Api || !Api.invalidateModels) return;
    try { Api.invalidateModels(kid); } catch (e) { /* 缓存失效失败不阻止本次型号切换 */ }
  },
  /* 编辑供应商时撤掉某一类：只摘掉那一格的型号偏好（`<keyId>:<kind>`）。
     不摘的话下次加回同一类时，旧清单会从盘上原样冒出来。 */
  dropKind(keyId, kind) {
    const k = String(keyId || '');
    const slot = k && kind ? k + ':' + String(kind) : '';
    if (!slot) return false;
    const all = this._raw();
    if (!(slot in all)) return true;
    delete all[slot];
    try { localStorage.setItem(this.KEY, JSON.stringify(all)); return true; }
    catch { return false; }
  },
  /* 一家整个从本机消失时（设置页删掉自定义那一家）把它名下的记录摘掉，
     不然死数据跟着整包备份走，换台机器还多出一份没人认领的清单。
     v24 起还要摘掉这一家的每一个能力槽（`<keyId>:<kind>`）与旧格子（`<keyId>`）。 */
  drop(keyId) {
    const k = String(keyId || '');
    if (!k) return false;
    const all = this._raw();
    let hit = false;
    Object.keys(all).forEach(key => {
      if (key !== k && !key.startsWith(k + ':')) return;
      delete all[key];
      hit = true;
    });
    if (!hit) return true;
    try { localStorage.setItem(this.KEY, JSON.stringify(all)); return true; }
    catch { return false; }
  },
  /* 旧键 `sk_text_models_<kid>`（文字 AI 那份「自己填的型号」）搬进 `<kid>:text` 的 typed。
     只在模块装好时跑一次：搬完删旧键（localStorage 的 removeItem 会经 DataSync 变成
     DELETE /data/<键>，服务端那份也跟着没 —— 留着就是「两个键都说这一家自己填了什么」）。
     新槽里已经有这一家时**不搬**（以新槽为准）：万一旧键是另一台机器同步回来的陈旧值，
     拿它覆盖本机刚填的那一批就是倒退。 */
  migrate() {
    const moved = [];
    const legacyKeys = [];
    let all = null;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(this.LEGACY_PREFIX) && key.length > this.LEGACY_PREFIX.length) legacyKeys.push(key);
      }
      for (const key of legacyKeys) {
        const kid = key.slice(this.LEGACY_PREFIX.length);
        let old = [];
        try { const v = JSON.parse(localStorage.getItem(key) || '[]'); old = Array.isArray(v) ? v.map(String) : []; } catch {}
        all = all || this._raw();
        const slot = kid + ':text';
        const cur = (all[slot] || {}).typed || [];
        const merged = [...new Set(cur.concat(old.map(x => x.trim()).filter(Boolean)))];
        if (merged.length !== cur.length || JSON.stringify(merged) !== JSON.stringify(cur)) all[slot] = Object.assign({}, all[slot], { typed: merged });
        moved.push(kid);
      }
      /* 先写合并结果、成功后再删旧键：写失败（配额）时旧数据原样留着，下次再搬。 */
      if (moved.length) localStorage.setItem(this.KEY, JSON.stringify(all || {}));
    } catch { return []; }              // localStorage 不可用 / 写不进去：什么都不动
    for (const key of legacyKeys) { try { localStorage.removeItem(key); } catch (e) {} }
    return moved;
  },
};
/* `migrate()` **不在这里跑**：由 `ui.js` 的 DataSync 对账之后调一次（见那里 `afterSynced`）。
   在这里跑等于「先删旧键、再去对账」—— boot 看见服务器有本地没有会把它拉回来，
   每次开页面重复一遍拉回 / 删掉，还在 `.data/` 留一串 `.bak`。 */



/* ============================================================================
   Fav —— 我的收藏（跨页面共用）
     · 收藏资产库文件：{ key:'a:<provider>:<assetId>', kind:'asset', provider, providerName,
                        assetId, type, prompt, src, dl, format, duration, ts }
     · 收藏本地文件：{ key:'l:<fileKey>', kind:'local', fileKey, name, mime, type, size, ts }
       文件本体存在 IndexedDB（fav_db / files），显示时取 blob URL
     · 页面用 Fav.list() 画列表；收藏按钮用 Fav.toggle(...)；变化时派发 'fav-change' 事件
   ========================================================================== */
;

/* ============================================================================
   AiGen —— 「就地生成一张图」的最小实现（导演台的开头画面 / 时间切片用它；选择器不含生成入口）
     · 只走统一层：Api.create（幂等键 / 提示词归档 / 长超时都在里面）+ Api.pollTask
       （Api.pollTask 认 registry 的 pollVia:'list'，页面自己写轮询循环就会踩 VGENV 那个坑）
     · 产物统一包成 AssetLib 同构条目，调用方拿到就能直接当素材用
   ========================================================================== */
/* 同步合成（没有平台任务号那几家）的产物字节在本机落盘失败时先留在内存里，
   让用户「再存一次本机」而不是重花钱再合成一次。只留最近三条，换页就没了 ——
   留的是救命用的兜底，不是一条持久队列（本机镜像队列在 AssetLocal，别在这里再造一份）。 */
const TTS_KEEP = new Map();
function keepTtsBytes(pack) {
  const key = 'tk_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  TTS_KEEP.set(key, pack);
  while (TTS_KEEP.size > 3) TTS_KEEP.delete(TTS_KEEP.keys().next().value);
  return key;
}
window.AiGen = {
  /* 把留底的那一份再存一次本机；成功就删掉留底。 */
  async retrySaveTts(key) {
    const pack = TTS_KEEP.get(key);
    if (!pack) throw new Error('这一条的音频留底已经不在了（换过页或已被更新的顶掉），只能重新合成');
    const saved = await Api.saveLocalAsset(pack);
    TTS_KEEP.delete(key);
    return { assetId: saved.assetId || saved.id, url: saved.url || assetSrc(saved.assetId || saved.id),
      format: pack.format, bytes: saved.bytes || 0 };
  },
  hasTtsBytes(key) { return !!key && TTS_KEEP.has(key); },
  QUALITY_ZH: { draft: '草稿', standard: '标准', final: '精修' },
  /* 任务响应里的产物资产 id：既认 registry 列表映射声明的字段，也认几种常见写法 */
  outputIds(prov, raw) {
    if (!raw) return [];
    const m = ((prov && prov.list) || {}).map || {};
    const ids = [];
    const push = v => { const id = typeof v === 'string' ? v : (v && (v.asset_id || v.assetId || v.id)); if (id) ids.push(String(id)); };
    const flat = v => (Array.isArray(v) ? v : (v ? [v] : []));
    if (m.outputs) flat(Api.pick(raw, m.outputs)).forEach(push);
    flat(raw.output_asset_ids).forEach(push);
    flat(raw.outputs).forEach(push);
    flat(raw.output).forEach(push);
    return [...new Set(ids)];
  },
  /* 十六进制 → base64。MiniMax 的 t2a_v2 把音频放在 data.audio，官方文档写的是**十六进制**
     （官方 WebSocket 指南明确写「用十六进制解码，别当 base64」），而 /local-assets 收的是 base64。
     文档与第三方示例在这一点上不一致，所以认不出合法十六进制时**退回按 base64 试一次**，
     两种都解不出才报错 —— 宁可多试一次，也不要让人对着一个能用的接口发愣。 */
  hexToB64(hex) {
    const h = String(hex || '').trim();
    if (!h || h.length % 2 || !/^[0-9a-fA-F]+$/.test(h)) return '';
    const bytes = new Uint8Array(h.length / 2);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(h.substr(i * 2, 2), 16);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  },
  /* 语音合成这一整条链（提交 → 按 tts 声明解码 → pcm16 封 WAV → 存成能播能导的本机资产）。
     全站只有这一份：工作台的语音栏与导演台剪辑的声音轨都要「合成一句话、拿回一个地址」，
     各写一遍的结局是「声明 encoding=hex 却按 base64 处理」这类偏差只修好一边（「同一个功能只应有一份实现」）。
「这一家怎么定音色」（预设 / 描述 / 参考音频）是页面自己的事，所以 `voice` 由调用方算好递进来。
     o = { model, text, style, voice, format, bools, name, meta } → { assetId, url, format, bytes, usage } */
  /* 语音合成的**发送前预览**：算出「这一次将要发给平台的请求体」，**一个网络请求都不发**。
     字段组装与 `synthTts` 那一段**逐字同源**（同一个 o 的同一批键）——
     两边各写一份的话，预览里显示的体与真发出去的体迟早不一样，
     而那正是这个功能唯一的价值所在。
     预览里参考音频（音色复刻那一档）用占位说明：那段 base64 有几百 KB，
     整段塞进 DOM 会把页面拖死（`Api.snapOf` 也会把它压成摘要 —— 这里先压一次）。 */
  previewTts(prov, o) {
    const tts = (prov && prov.tts) || {};
    /* 异步音频（拾帧那一族）：预览必须走与 synthTtsAsync 同一批字段，
       否则「原始请求」显示的是同步模板那条、实发却是 create.body 拼的另一条 ——
       这个功能唯一的价值（所见即所发）就没了。素材槽用占位说明，不触发上传。 */
    if (tts.async === true) {
      return Api.preview(prov, (prov && prov.create && prov.create.endpoint) || 'create', {
        model: o.model,
        prompt: o.prompt != null ? o.prompt : (o.mode === 'design' ? (o.style || '') : (o.text || '')),
        text: o.text || '', style: o.style || '', lyrics: o.lyrics || '',
        duration: o.duration != null ? o.duration : (o.duration_seconds != null ? o.duration_seconds : ''),
        language: o.language || '', seed: o.seed != null ? o.seed : '',
        /* 页面给的占位（带序号与素材名）优先；没给的退回一句通用说明。 */
        inputEntries: (o.inputEntries || []).map(en => ({ ...en, placeholder: en.placeholder || '（发送时上传的素材）', assetId: '' })),
      });
    }
    const clone = o && o.refAudioB64 ? Object.assign({}, o, { refAudioB64: '<参考音频（发送时才上传）>' }) : o;
    const fields = {
      model: clone.model, text: clone.text, style: clone.style || '', voice: clone.voice || '',
      format: clone.format || ((tts.formats || [])[0] || ''),
      textRole: tts.textRole || 'assistant', styleRole: tts.styleRole || 'user',
      ...(clone.bools || {}),
    };
    return Api.preview(prov, (prov && prov.create && prov.create.endpoint) || 'create', fields);
  },
  async synthTts(prov, o) {
    const tts = (prov && prov.tts) || {};
    /* 异步音频（拾帧那一族，tts.async:true）：建单 → 轮询 → pickup_url → 下载 → 存本机。
       返回值与下面同步那条同形（assetId/url/format/bytes/usage），页面 synthAudio 不分叉。 */
    if (tts.async === true) return this.synthTtsAsync(prov, o);
    const res = await Api.create(prov, {
      model: o.model, text: o.text, style: o.style || '', voice: o.voice || '',
      format: o.format || ((tts.formats || [])[0] || ''),
      textRole: tts.textRole || 'assistant', styleRole: tts.styleRole || 'user',
      ...(o.bools || {}),
      log: false,                       // 同步合成没有平台任务号：归档由调用方按自己的本地号做
    });
    let b64 = Api.pickPath(res, tts.responsePath || 'choices.0.message.audio.data');
    if (b64 && tts.encoding === 'hex') {
      const hx = this.hexToB64(b64);
      if (hx) b64 = hx;
      else console.warn('[AiGen] 声明 tts.encoding=hex，但返回值不是合法十六进制，按 base64 处理');
    }
    if (!b64) throw new Error('接口没有返回音频数据（检查 registry 里 tts.responsePath 声明）');
    let fmt = o.format || ((tts.formats || [])[0] || '');
    if (fmt === 'pcm16') { b64 = this.b64FromBuf(this.pcm16ToWav(b64, tts.pcmSampleRate || 24000)); fmt = 'wav'; }
    const mime = (tts.mime || {})[fmt] || 'audio/wav';
    /* `o.name` 约定是**不带扩展名**的 base（导演台给场景镜头名、画布给节点标题）：
       这里补上唯一的扩展名；已经带了就不重复拼（旧调用方传过带 `.wav` 的名字）。 */
    const wantName = String(o.name == null ? '' : o.name).trim();
    const name = wantName
      ? (fmt && !/\.[A-Za-z0-9]{1,8}$/.test(wantName) ? wantName + '.' + fmt : wantName)
      : ('语音-' + String(o.text || '').replace(/\s+/g, ' ').trim().slice(0, 18) + '.' + fmt);
    const meta = Object.assign({ prompt: o.text, model: o.model, voice: o.voice, provider: prov.id,
      chars: String(o.text || '').length, usage: (res && res.usage) || null }, o.meta || {});
    let saved = null;
    try {
      saved = await Api.saveLocalAsset({ name, mime, format: fmt, data: b64, meta });
    } catch (e) {
      /* 到这一步平台那一份**已经合成、已经扣费**，失败的是本机落盘。绝不能把它报成「合成失败、可重试」
         —— 用户点重试就是第二次付费。字节先留在内存里（最近三条），页面给一颗「再存一次本机」。 */
      const key = keepTtsBytes({ name, mime, format: fmt, data: b64, meta });
      throw Object.assign(new Error('平台已经合成（这一条已经扣费），但产物没能存进本机资产库：'
        + errText(e)), { afterPaid: true, savedFailed: true, keepKey: key });
    }
    return { assetId: saved.assetId || saved.id, url: saved.url || assetSrc(saved.assetId || saved.id),
      format: fmt, bytes: saved.bytes || 0, usage: (res && res.usage) || null };
  },
  /* 异步音频（tts.async:true，拾帧那一族）：建单 → 轮询到 done → pickup_url 下载 → 存本机。
     与同步 synthTts 同入口、同返回形状，页面 synthAudio 不用分叉。
       o = { model, mode, prompt, text, style, lyrics, duration, language, format,
             inputEntries:[{role,assetId|url}], name, meta, bools }
     字段进提交体的位置全由 registry 的 create.body/nest 声明决定，这里只挑「这一档有什么」。 */
  async synthTtsAsync(prov, o) {
    const tts = (prov && prov.tts) || {};
    /* 按模式选字段：design 的 prompt 是声音描述（o.style 或 o.prompt）、text 是试音台词；
       bgm 的 prompt 是提示词、lyrics 歌词、duration 秒数；dialogue 的 prompt 是台词表、duration 秒数。
       没声明 modes 的异步平台退回把 o.prompt / o.text 都带上，让 create 声明自己挑。 */
    const fields = {
      model: o.model,
      prompt: o.prompt != null ? o.prompt : (o.mode === 'design' ? (o.style || '') : (o.text || '')),
      text: o.text || '',
      style: o.style || '',
      lyrics: o.lyrics || '',
      duration: o.duration != null ? o.duration : (o.duration_seconds != null ? o.duration_seconds : ''),
      duration_seconds: o.duration_seconds || o.duration || '',
      language: o.language || '',
      seed: o.seed != null ? o.seed : '',
      log: false,                       // 归档由页面按自己的任务号做（与同步那条同口径）
    };
    /* 参考素材（dialogue 的音色卡）：needsUpload 的槽位先上传字节换 assetId（与视频/图片那一路
       同一份 AssetTransfer），再交给 create.body 按 inputTemplates 拼进 input_uris。 */
    const entries = [];
    for (const en of (o.inputEntries || [])) {
      const tpl = Api.inputTemplate(prov, en.role);
      if (tpl && tpl.needsUpload) {
        const src = en.file || en.blob || en.src || en.url;
        if (!src) continue;
        const aid = await window.AssetTransfer.toAsset(prov.id, src, { reg: o.reg || window.REG || undefined, role: en.role,
          name: en.name, onStage: o.onStage });
        if (!aid) throw new Error('音色卡上传后没拿到资产号');
        entries.push({ role: en.role, assetId: aid });
      } else if (en.assetId || en.url) {
        entries.push({ role: en.role, assetId: en.assetId || '', url: en.url || '' });
      }
    }
    fields.inputEntries = entries;
    const res = await Api.create(prov, fields);
    if (res && res.error) throw new Error((res.error && res.error.message) || res.error);
    const created = Api.parseItem(prov, res) || {};
    const genId = created.genId || res.job_id || res.id || res.task_id || '';
    if (!genId) throw new Error('接口没有返回任务号（异步音频无法轮询）');
    /* 轮询：只走 Api.pollTask 统一入口（认 registry 的 pollVia / detail 兜底，页面不自己写循环）。
       拾帧的 retrieve 环节在 Api.pollTask 内部、只在 done 时换 pickup_url（见 api.js 的 pollTask）。 */
    const INTERVAL = 2000, MAX_MS = 10 * 60 * 1000;
    const deadline = Date.now() + MAX_MS;
    let p = null;
    for (;;) {
      const r = await Api.pollTask(prov, genId);
      p = (r && r.p) || null;
      if (p && p.done) break;
      if (p && p.failed) throw new Error(p.error || '平台报告这一条音频生成失败');
      if (Date.now() >= deadline) throw new Error('音频生成超时（超过 10 分钟仍未完成，任务号 ' + genId + '）');
      await new Promise(r2 => setTimeout(r2, INTERVAL));
    }
    /* 产物字节：pickup_url 在 p.url（retrieve 换回的 __url）。下载 → base64 → 存本机。 */
    const url = p.url || created.url || '';
    if (!url) throw new Error('任务完成了，但平台没给下载地址（检查 retrieve 声明）');
    let b64 = '';
    try {
      const blob = await window.AssetTransfer.blobOf(url);
      b64 = await window.AssetTransfer.toB64(blob);
    } catch (e) { throw new Error('产物下载失败：' + errText(e)); }
    if (!b64) throw new Error('产物下载下来是空的（地址可能已过期）');
    const fmt = o.format || ((tts.formats || [])[0] || 'wav');
    const mime = (tts.mime || {})[fmt] || 'audio/wav';
    const wantName = String(o.name == null ? '' : o.name).trim();
    const name = wantName
      ? (fmt && !/\.[A-Za-z0-9]{1,8}$/.test(wantName) ? wantName + '.' + fmt : wantName)
      : ('语音-' + String(o.prompt || o.text || '').replace(/\s+/g, ' ').trim().slice(0, 18) + '.' + fmt);
    const meta = Object.assign({ prompt: o.prompt || o.text || '', model: o.model, provider: prov.id,
      chars: String(o.prompt || o.text || '').length, genId }, o.meta || {});
    let saved = null;
    try {
      saved = await Api.saveLocalAsset({ name, mime, format: fmt, data: b64, meta });
    } catch (e) {
      const key = keepTtsBytes({ name, mime, format: fmt, data: b64, meta });
      throw Object.assign(new Error('平台已经合成（这一条已经扣费），但产物没能存进本机资产库：'
        + errText(e)), { afterPaid: true, savedFailed: true, keepKey: key });
    }
    return { assetId: saved.assetId || saved.id, url: saved.url || assetSrc(saved.assetId || saved.id),
      format: fmt, bytes: saved.bytes || 0, usage: p.credits != null ? { credits: p.credits } : null, genId };
  },
  /* PCM16 裸流封成 WAV（语音平台的同步产物要能直接播放/保存） */
  pcm16ToWav(b64, sampleRate) {
    const pcm = atob(b64);
    const n = pcm.length;
    const buf = new ArrayBuffer(44 + n);
    const v = new DataView(buf);
    const w = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sampleRate || 24000, true); v.setUint32(28, (sampleRate || 24000) * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n, true);
    for (let i = 0; i < n; i++) v.setUint8(44 + i, pcm.charCodeAt(i));
    return buf;
  },
  b64FromBuf(buf) { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); },
  _entry(prov, o) {
    const e = { kind: 'asset', id: o.assetId || o.id, assetId: o.assetId || '', genId: o.genId || '', status: 'done',
      type: o.type, provider: prov.id, providerName: 'AI 生成 · ' + (prov.displayName || prov.name || ''),
      prompt: o.prompt || '', format: o.format || '', duration: o.duration || null,
      ts: new Date().toISOString(), src: o.src || assetSrc(o.assetId),
      dl: o.dl || assetDl(o.assetId) };
    /* `o.mustSave` 由调用方给（导演台的关键帧走这一份）：生成完成那条事件带它，
       AssetLocal 就知道这是「刚生成的产物」，不受「产物自动存本机」开关管。
       缺省不挂这个字段 —— 工作台那些调用方的条目形状照旧。 */
    if (o.mustSave) e.mustSave = true;
    return e;
  },
  /* 图片一出结果就通知自动镜像（不再等某个列表页加载 AssetLib）：投事件这一件事不在这里，
     `_entry` 出来的条目直接交给 `AssetLocal.announce` 归一化并投（四个生产点都只调那一条，
     见 local.js 的 announce 说明）。 */
  /* 生成图：create → 轮询到 done → 取产物 id。
     `o.count` = 想要几张（候选一次出多张就靠它）。上限**不在这写死**：调用方按能力声明
     `max_outputs` 传进来，这里只兜底成 1；一张时返回的就是这一条条目（旧调用方照旧用 `.src`），
     多张时额外带 `entries[]`（`src` 仍是第一张，所以没有一处要改）。

     **拆成 create / wait 两段是为了「切页之后还能把任务认领回来」**：外壳换页会把这一页的 JS
     整个丢掉，可平台那边的任务还在跑。`o.onTask({prov, id})` 在拿到任务号的那一刻回调一次，
     调用方把它落盘；下次打开这一页用 `adopt(provId, id)` 接着等 —— **不重发、不重复花钱**。 */
  async create(o) {
    const prov = o.prov, m = o.model || {};
    /* 输出格式**不替平台猜**：型号没声明 `output_formats` 就是这一家不收这个字段 ——
       硬塞一个 'png' 会被整条拒收（SparkCine 的 img-2 只收 quality / aspect_ratio /
       output_count，回的是「output_format is not available for text_to_image」）。
       声明了才发，且只发清单里的值；清单为空时交空串，createBody 对空值整项省略。 */
    const fmts = (m.options && m.options.output_formats) || [];
    const fmt = (o.format && fmts.indexOf(o.format) >= 0) ? o.format : (fmts.includes('png') ? 'png' : (fmts[0] || ''));
    const want = Math.max(1, Number(o.count) || 1);
    const gen = await Api.create(prov, {
      model: m.id, prompt: o.prompt, quality: o.quality, ar: o.ar, count: want, format: fmt,
      /* 尺寸（WxH）：平台在 create.body / nest 里映射了才会进提交体，没映射的传过去是空转 ——
         所以这里不带「有没有声明」的判断，判断留给调用方（它按下拉的显隐决定传不传）。 */
      size: o.size,
      /* 参考图条目（素材库的「三视图按预览图生成」用它）：形状由 registry 的 inputTemplates 决定，
         调用方给的是 AssetTransfer.entryFor 出来的 { role, assetId|url }。没传就不带这个字段。 */
      inputEntries: o.inputEntries,
      /* 高级设置那三排「AdvParams 四档之外」的声明驱动项（型号布尔 / create.topBools / create.shapeFields）：
         与工作台图像栏同一份读法（AdvExtras.read 的产物），原样转给 Api.createBody，
         由它按 hide / need / from 声明决定哪些真的进提交体。不带 = 这一家声明的顶层开关一个都不发，
         于是同一个平台在工作台能勾「平台提示词优化」，在导演台的画面生成里连控件都没有。 */
      params: o.params, shape: o.shape,
      log: o.log || { type: '图片生成', meta: { 画质: o.quality || '', 画幅: o.ar || '' } },
    });
    const p0 = Api.parseItem(prov, gen);
    const id = (p0 && p0.genId) || (gen && (gen.id || gen.task_id || gen.job_id));
    if (!id) throw new Error((gen && (gen.message || gen.code)) || '接口没有返回任务号');
    if (typeof o.onTask === 'function') { try { o.onTask({ prov: prov, id: id }); } catch (e) {} }
    return { prov: prov, id: id, want: want, fmt: fmt, prompt: o.prompt || '' };
  },
  /* 等一个**已经存在**的任务出结果（自己刚建的，或切页之前建的那一个）。 */
  async wait(t, o) {
    o = o || {};
    const prov = t.prov, id = t.id;
    const want = Math.max(1, Number(t.want) || 1);
    const fmt = t.fmt || 'png';
    const prompt = t.prompt || o.prompt || '';
    /* 轮询只看得到什么就取什么：产物号 / 外链先出现就立刻收（状态字段常常比产物字段晚一两个心跳）。
       失败以 Api.parseItem 的判定为准 —— 它已经把「认不出的中间态」归到进行中，不会一次就误报失败。 */
    let lastPollErr = '', samePollErr = 0;
    for (let i = 0; i < 120; i++) {
      /* 先问一次再等：切页之前发出去的那一批多半早就在平台做完了，
         「睡 2.5 秒才问第一回」等于每条白等一轮 —— 而认领那一趟是逐条串着的，几条就是几轮。
         首问不多发请求：本来每一轮也要问一次。 */
      if (i) await new Promise(r => setTimeout(r, 2500));
      let raw = null;
      try {
        raw = (await Api.pollTask(prov, id)).raw;
        lastPollErr = ''; samePollErr = 0;
      } catch (e) {
        /* 以前这里一律 continue：鉴权掉了 / 任务被平台删了也照样每 2.5 秒问一次，
           问满 5 分钟才回一句「超时」—— 人只能看着转圈，错误本身一个字都看不到。
           4xx 是「再问也不会变」，连续同一类错误（断网 / 代理没起）同理。 */
        const st = Number(e && e.status) || 0;
        if (st >= 400 && st < 500) throw e;
        const sig = String((e && (e.code || e.message)) || e);
        if (sig === lastPollErr) samePollErr++; else { lastPollErr = sig; samePollErr = 1; }
        if (samePollErr >= 3) throw e;
        continue;
      }
      const p = raw ? Api.parseItem(prov, raw) : null;
      const ids = this.outputIds(prov, raw);
      /* 多张时要等到凑齐（或平台已经判完成）再收：只取 ids[0] 的话，
         「一次出 3 张候选」会变成「一次出 1 张、另外 2 张永远看不见」，
         而界面已经写了「正在出第 2、3 张」。 */
      if (ids.length && (ids.length >= want || (p && p.done))) {
        const list = ids.slice(0, want).map(a => this._entry(prov, { assetId: a, genId: id, type: '图片', prompt: prompt, format: fmt, mustSave: !!o.mustSave }));
        window.AssetLocal.announce(list);
        return Object.assign(list[0], { entries: list });
      }
      /* 产物是外链的不是资产 id（VGENV 这类）：一样换成 /getv 本地路由再回给调用方，
         否则拿到的是过期就 403 的签名地址。 */
      if (p && p.url) {
        const one = this._entry(prov, { id: id, genId: id, type: '图片', prompt: prompt, format: fmt,
          mustSave: !!o.mustSave,
          src: Api.mediaSrc(p.url), dl: '/fetch?url=' + encodeURIComponent(p.url) + '&dl=1' });
        window.AssetLocal.announce(one);
        return Object.assign(one, { entries: [one] });
      }
      const why = p && p.error && (p.error.message || p.error);
      if (why) throw new Error(why);
      if (p && p.failed) throw new Error('图片生成失败' + (p.status ? '（' + p.status + '）' : ''));
    }
    throw new Error('生成超时（可能还在排队），稍后可在资产库看到它');
  },
  async image(o) { return this.wait(await this.create(o), o); },
  /* 认领一个「切页之前发出去」的任务：只接着等，不重新提交。
     第一参可以给平台对象，也可以给平台 id（落盘时存的是 id，重启后只能按 id 找回来）。 */
  async adopt(provRef, id, o) {
    /* 平台清单从 Api 的统一取数口读（带 TTL / 超时 / 重试，不另发一份请求）。
       以前这里调的是不存在的 `this.providers()` —— 任何一次「认回在途任务」都直接抛
       TypeError，素材库与导演台那两条恢复路径因此从来没成功过。 */
    let list = [];
    try {
      const reg = (window.Api && Api.registry) ? await Api.registry() : null;
      list = (reg && reg.providers) || [];
    } catch (e) { list = []; }
    const prov = (provRef && typeof provRef === 'object') ? provRef
      : list.find(p => p && (p.id === provRef || p.keyId === provRef));
    if (!prov) throw new Error('这一家平台现在不在注册表里了（可能被删掉或改了 id）');
    if (!id) throw new Error('没有任务号');
    return this.wait({ prov: prov, id: id, want: (o && o.want) || 1, fmt: (o && o.fmt) || 'png', prompt: (o && o.prompt) || '' }, o);
  },
};

/* ============================================================================
   AdvParams —— 「高级设置里那几档参数」的取值口径，只有一份（工作台 + 导演台共用）
     为什么要有这一块：同一件事以前有四份实现 ——
       · 工作台图像栏 `renderImageParams` + `fillSel`（选项现读声明、回落看「用户点过没有」）
       · 工作台视频栏 `renderVideoParams`（同一套判据，另写一遍）
       · 导演台画面块 `kfOpt` / `kfImgParams`（又是同一套，多了「跟随这一镜」）
       · 导演台视频块（`tiers` / `ars` / `ress` 直接在模板串里 `=== 现值 ? 'selected' : ''`，
         连回落都没有：存的档位被平台下架之后，界面显示第一项、发出去的是另一项）
     四份各自漂开的结果本项目已经反复撞上：「界面写着 A、提交体里是 B」「摘要与下拉各格式化一次」
     （`png` vs `PNG`）、`TIER_ZH` 在两个页面各抄一份。所以这里收口成一份**纯判据**：
     算出每一档的「清单 / 当前值（含回落）/ 显示名 / 这一档出现吗 / 真正发出去的那个值」，
     再顺手拼出摘要与提交体要带的那一份。
     **页面各自的 DOM 画法不在这里**：工作台是「控件常驻 DOM、换类型不重建」（故意的，
     否则换一次档用户挑过的值全丢），导演台是「整块随编辑器重绘」——
     两种都从同一份 `plan()` 取值，就只剩「怎么把值摆进 select」这一层是各页的。
     折叠外壳（`fold`）也在这一层：三块面板各自写「点标题 → toggle closed → 落盘」迟早写成三种。
   ========================================================================== */
window.AdvParams = {
  /* 中文名表只在这里有一份。导演台与工作台以前各抄了一份 `TIER_ZH`（一字不差），
     平台新增一个档位时两边都会显示成英文原值，而界面看起来「已经支持了」。 */
  TIER_ZH: { fast: '快速', standard: '标准', enhanced: '增强', quality: '品质' },
  /* 档位清单**仍按平台声明动态取**（VGENV 是 /v3/models 的 configurations），
     这里只管**摆的顺序**：认得的四档按「快速 → 标准 → 增强 → 品质」排，
     平台新增 / 没登记的档位排在后面、保持它自己的原序（不丢、不改名）。 */
  TIER_ORDER: ['fast', 'standard', 'enhanced', 'quality'],
  RATIO_ZH: { '1:1': '方形 1:1', '16:9': '横屏 16:9', '9:16': '竖屏 9:16', '4:3': '横版 4:3', '3:4': '竖版 3:4',
    '3:2': '横版 3:2', '2:3': '竖版 2:3', '21:9': '超宽 21:9', '4:5': '竖版 4:5' },
  /* 每一档：清单从 `options` 的哪个字段来、默认值从 `defaults` 的哪个键来、
     提交体里叫什么（与 `Api.createBody` 的标准字段同名）、界面上叫什么、摘要里带什么单位。
     `label` 是**这一档在界面上的名字**，两个页面的控件标题与摘要里那句「按平台默认」都读它
     （以前工作台写「画面比例 / 质量」、导演台写「画幅 / 画质」，同一个档两套叫法）。
     `unit` 除了摘要里的单位，还决定按档计价那句「· N积分/张」的尾巴 —— 生图只有「张」这一种计量，
     所以写在这一档的声明里，而不是让页面各传一份（工作台传了「/张」、导演台没传，
     同一档在两个页面上就一个写「12积分」一个写「12积分/张」）。
     `keepEmpty` = 空串是这一档的**一个真取值**（「跟随画面自己的比例」），不是「还没选」；
     `many` = 只有一项时不必摆下拉（只有一个格式可选的下拉是假控件），但**声明了照发** ——
     「界面没这一档」与「提交体没这个字段」是两件事，前者看 `on`、后者看有没有声明。 */
  SPEC: {
    tier: { opt: 'tiers', def: 'tier', field: 'tier', label: '档位' },
    quality: { opt: 'qualities', def: 'quality', field: 'quality', label: '画质', unit: '张' },
    resolution: { opt: 'resolutions', def: 'resolution', field: 'res', label: '画质' },
    aspect_ratio: { opt: 'aspect_ratios', def: 'aspect_ratio', field: 'ar', label: '画面比例', keepEmpty: true },
    size: { opt: 'sizes', def: 'size', field: 'size', label: '尺寸' },
    output_format: { opt: 'output_formats', def: 'output_format', field: 'format', label: '格式', many: true },
    duration: { opt: 'durations', def: 'duration', field: 'duration', label: '时长', unit: '秒', numeric: true },
    count: { opt: 'max_outputs', def: 'output_count', field: 'count', label: '生成条数', unit: '条', many: true, numeric: true },
  },
  IMAGE_KINDS: ['quality', 'aspect_ratio', 'size', 'output_format', 'count'],
  VIDEO_KINDS: ['tier', 'resolution', 'aspect_ratio', 'size', 'duration', 'count'],
  /* 显示名只有一份：下拉里的文字、摘要里的那一项、归档日志里的写法，全部过它。
     （撞过的红：下拉写 `png`、摘要写 `PNG` —— 同一个值格式化两次，改一处就对不上。） */
  label(kind, v, model, unit) {
    if (v === undefined || v === null || v === '') return '';
    const s = String(v);
    let t = kind === 'quality' ? ((window.AiGen && AiGen.QUALITY_ZH[s]) || s)
      : kind === 'tier' ? (this.TIER_ZH[s] || s)
        : kind === 'aspect_ratio' ? (this.RATIO_ZH[s] || s)
          : kind === 'output_format' ? s.toUpperCase()
            : kind === 'duration' ? s + ' 秒'
              : kind === 'count' ? s + ' ' + (unit || '条')
                : s;
    /* 价格挂在型号上（`model.price[档位]`），只有按档计价的平台才有；单位跟着这一档的计量走
       （图片是「积分/张」、视频是「积分/条」），别在页面各拼一句。 */
    const p = model && model.price && model.price[s];
    if (p != null && (kind === 'quality' || kind === 'tier' || kind === 'resolution')) t += ' · ' + p + '积分' + (unit ? '/' + unit : '');
    return t;
  },
  /* 声明里的**通用配置**（`plan({ dynamic: true })` 才扫）：平台在型号声明里多写一格数组，
     下拉 / 摘要 / 提交体 / 报价体 / `{models}` 文本与助手目录就一起多出来，不改一行代码。
     `STRUCT_KEYS` 是**排除表**（只排声明结构本身，不是「允许的配置白名单」）：
     默认值表、开关表、输入规格、模式与逐行能力表、预设与定价表、以及已被 SPEC 消费的那几档。
     剩下的「数组型、元素是标量」的键一律算配置 —— 对象数组是表（预设 / 逐行能力 / 定价），不是可选值。 */
  STRUCT_KEYS: ['defaults', 'bools', 'inputSpecs', 'inputRoles', 'modes', 'combos', 'states',
    'sizePresets', 'perSecond', 'price', 'voices', 'formats', 'upscale'],
  /* 扫出一份通用配置：返回 { items, extra }。
     `skip` 由调用方点名（平台级开关 / 形状字段已经声明过的键，不重复画）。
     每一项的形状与 `kinds` 里那几档一致（key / label / list / value / sent / kind / min / max /
     default / unit / note），另带 `dynamic:true`；`extra` 是「键 → 真发出去的值」。 */
  dynamicOf(raw, cur, skip) {
    const items = [], extra = {};
    if (!raw || typeof raw !== 'object') return { items, extra };
    const fields = (raw.fields && typeof raw.fields === 'object' && !Array.isArray(raw.fields)) ? raw.fields : {};
    const defs = (raw.defaults && typeof raw.defaults === 'object') ? raw.defaults : {};
    const off = new Set(this.STRUCT_KEYS);
    Object.values(this.SPEC).forEach(s => off.add(s.opt));
    Object.keys(this.SPEC).forEach(k => off.add(k));
    (skip || []).forEach(k => off.add(String(k)));
    const scalar = x => x === null || ['string', 'number', 'boolean'].includes(typeof x);
    Object.keys(raw).forEach(key => {
      if (off.has(key)) return;
      const arr = raw[key];
      if (!Array.isArray(arr) || !arr.length || !arr.every(scalar)) return;
      const list = arr.filter(x => x !== null && x !== undefined).map(String);
      if (!list.length) return;
      const f = (fields[key] && typeof fields[key] === 'object' && !Array.isArray(fields[key])) ? fields[key] : {};
      const kind = f.kind === 'int' || f.kind === 'number' ? f.kind : 'select';
      const nums = list.map(Number).filter(Number.isFinite);
      const min = f.min !== undefined ? Number(f.min) : (nums.length ? Math.min.apply(null, nums) : undefined);
      const max = f.max !== undefined ? Number(f.max) : (nums.length ? Math.max.apply(null, nums) : undefined);
      /* 回落顺序：现值在清单里 → 声明默认值（`defaults[key]`，其次 `fields[key].default`）→ 第一项。
         不在清单里的值不硬留着：发一个平台不认的值比退回默认更糟。 */
      const inList = v => v !== undefined && v !== null && list.some(x => String(x) === String(v));
      const dflt = inList(defs[key]) ? String(defs[key])
        : (inList(f.default) ? String(f.default) : list[0]);
      let value = inList(cur[key]) ? String(cur[key]) : dflt;
      let sent = value;
      if (kind === 'int' || kind === 'number') {
        let n = Number(value);
        if (!Number.isFinite(n)) n = Number(dflt);
        if (!Number.isFinite(n)) n = Number(list[0]);
        if (Number.isFinite(n)) {
          if (min !== undefined && Number.isFinite(min)) n = Math.max(min, n);
          if (max !== undefined && Number.isFinite(max)) n = Math.min(max, n);
          if (kind === 'int') n = Math.round(n);
          value = String(n);
          sent = n;
        }
      }
      const unit = String(f.unit || '');
      items.push({
        key: key, label: String(f.label || key), list: list, value: value, sent: sent,
        kind: kind, default: dflt, min: min, max: max, unit: unit, note: String(f.note || ''),
        dynamic: true, on: true,
        text: v => String(v === undefined ? value : v) + (unit ? ' ' + unit : ''),
      });
      if (sent !== undefined && sent !== '') extra[key] = sent;
    });
    return { items: items, extra: extra };
  },
  /* 一族的参数全算一遍：`o.kinds` 要算哪几档、`o.ids` 页面控件名（回显给调用方接线用）、
     `o.cur` 页面现在存的值、`o.touched` 用户亲手点过哪几档（没有这份账就传 null）、
     `o.follow` 空值时借用谁（只在型号声明里收这个值时才借，借不上就照实说）、
     `o.combo` + `o.scoped` 按输入模式取档（Capabilities.scopedOptions）、
     `o.dynamic` 连声明里的通用配置一起扫（默认关：不传这一项时行为逐字不变）、
     `o.skip` 通用配置要跳过的键（平台级开关 / 形状字段已经声明过的那几项）。 */
  plan(model, o) {
    o = o || {};
    const m = model || {};
    const raw = (o.scoped && window.Capabilities && Capabilities.scopedOptions)
      ? (Capabilities.scopedOptions(m, o.combo) || {}) : (m.options || {});
    const defs = raw.defaults || {};
    const cur = o.cur || {}, touched = o.touched || null, follow = o.follow || {}, ids = o.ids || {}, units = o.units || {};
    const kinds = {};
    const payload = {};
    (o.kinds || Object.keys(this.SPEC)).forEach(k => {
      const s = this.SPEC[k];
      if (!s) return;
      let list = [];
      if (k === 'count') {
        const n = Number(raw.max_outputs) > 0 ? Math.max(1, Math.floor(Number(raw.max_outputs))) : 0;
        list = n > 0 ? Array.from({ length: n }, (_, i) => i + 1) : [];
      } else if (k === 'duration') {
        /* 时长只有「区间」声明（[4,15]）才展开成每一秒一档；写成两个数而后者更小会得到 NaN */
        const d = raw.durations;
        list = (Array.isArray(d) && d.length === 2 && Number(d[1]) >= Number(d[0]) && Number(d[0]) > 0)
          ? Array.from({ length: Number(d[1]) - Number(d[0]) + 1 }, (_, i) => Number(d[0]) + i) : [];
      } else list = (raw[s.opt] || []).map(String);
      /* 档位只排**顺序**、不增删：平台给什么就是什么，认得的四档按固定偏好排在前面，
         其余（新档位 / 别家的命名）殿后并保持平台原序 —— 排序稳定，清单不因排序而变。 */
      if (k === 'tier' && list.length > 1) {
        const ord = this.TIER_ORDER || [];
        list = list.map((v, i) => ({ v: v, i: i })).sort((a, b) => {
          const ia = ord.indexOf(a.v), ib = ord.indexOf(b.v);
          if (ia < 0 && ib < 0) return a.i - b.i;
          if (ia < 0) return 1;
          if (ib < 0) return -1;
          return ia - ib;
        }).map(x => x.v);
      }
      const has = v => v !== undefined && v !== null && v !== '' && list.some(x => String(x) === String(v));
      const dflt = s.def ? defs[s.def] : undefined;
      const prev = cur[k];
      const f = follow[k];
      /* 回落的顺序就是这五条（每一页以前都在这里各写一遍，写法还不一样）：
         ① 「跟随」是一个真取值 → 空串留着，不参与回落；
         ② 用户没点过这一档、而声明里有默认档 → 用默认档（能力刷新时自动跟上平台改口）；
         ③ 现值还在清单里 → 保住用户挑的那个；
         ④ 数字档（秒数 / 条数）且现值是个数 → **夹到最近的那一档**：导演台的时长是个滑块，
            12 秒的镜头换到 4–6 秒的型号上应该是 6 秒，跳回最短的那一档等于把人家排好的时间轴打乱
            （这是导演台原来的 clamp 语义，收进公共层一份，不再两处各写）；
         ⑤ 剩下的（档位被平台下架、换过型号）→ 默认档，再没有就第一项。 */
      let value;
      const near = () => {
        const n = Number(prev);
        let best = list[0], bd = Infinity;
        list.forEach(x => { const d = Math.abs(Number(x) - n); if (d < bd) { bd = d; best = x; } });
        return String(best);
      };
      if (s.keepEmpty && (prev === '' || prev === undefined || prev === null) && f) value = '';
      else if (touched && !touched[k] && has(dflt)) value = String(dflt);
      else if (has(prev)) value = String(prev);
      else if (s.numeric && Number.isFinite(Number(prev)) && prev !== '' && prev !== null && prev !== undefined) value = near();
      else if (has(dflt)) value = String(dflt);
      else value = list.length ? String(list[0]) : '';
      /* 真正进提交体的那一个：跟随档在「型号确实收这个值」时才借得到，否则一个字都不发
         （借一个平台不收的写法进去必被拒，这正是导演台画面块上一轮修掉的那件事）。 */
      let sent = value, note = '';
      if (!value && f) {
        if (has(f.value)) { sent = String(f.value); note = (f.note || '跟随画面') + '（' + sent + '）'; }
        else { sent = undefined; note = '按平台默认（不收 ' + (f.value || '这一档') + '）'; }
      }
      const unit = units[k] || s.unit || '';
      kinds[k] = {
        id: ids[k] || k, name: k, label: s.label, list: list, value: value, sent: sent, unit: unit,
        on: !!list.length && !(s.many && list.length < 2),
        min: k === 'duration' && list.length ? list[0] : 0,
        max: k === 'duration' && list.length ? list[list.length - 1] : 0,
        note: note,
        text: v => this.label(k, v === undefined ? value : v, m, unit),
      };
      /* 数字档（时长 / 条数）交给提交体的是**数**不是字符串：这一层的取值口径全是字符串
         （下拉要用），原样进 JSON 体会被严格校验的上游整段拒掉 —— VGENV 的报价接口
         对字符串时长连报「大于 15 / 小于 2 / 必须是整数」三条。 */
      if (list.length && sent !== undefined && sent !== '') payload[s.field] = s.numeric ? Number(sent) : sent;
    });
    /* 通用配置（声明里那几格数组）：**不传 `o.dynamic` 时这一整段不存在**，
       原有调用方的行为逐字不变。标准字段仍只走 `payload`，通用配置进 `extra`（两本账不混）。 */
    const dyn = o.dynamic ? this.dynamicOf(raw, cur, o.skip) : null;
    if (dyn) dyn.items.forEach(x => { kinds[x.key] = x; });
    /* 摘要：只列**这一族真会用到的**那几档 —— 画出来的、以及「声明了但只有一个取值、
       所以不摆下拉却照样发出去」的那几档（不列的话折叠状态下那句「发的是什么」就少一项，
       而少写一项与多写一项一样是编）。没声明的档一个字都不上账。
       顺序按 kinds 传的次序，单位与显示名与下拉同一份 `label`。 */
    const bits = [];
    if (o.prefix) bits.push(o.prefix);
    (o.kinds || Object.keys(this.SPEC)).forEach(k => {
      const x = kinds[k];
      if (!x) return;
      /* 有取值时只写取值（下拉里也是这样，两处同一句）；只有「借来的 / 发不出去」这种
         note 才带档名 —— 它没有值可指，不带名字就不知道在说哪一档。 */
      if (x.on) bits.push(x.note ? x.label + x.note : x.text());
      else if (x.note) bits.push(x.label + x.note);
      else if (x.sent !== undefined && x.list.length === 1) bits.push(x.text());
    });
    /* 通用配置也进摘要：折叠行只回答「这次发的是什么」，键与值并排写（控件本身已经说明了功能）。 */
    if (dyn) dyn.items.forEach(x => bits.push(x.label + ' ' + x.text()));
    return { model: m, options: raw, defaults: defs, kinds: kinds, payload: payload,
      extra: dyn ? dyn.extra : {}, dynamic: dyn ? dyn.items : [],
      summary: bits.filter(Boolean).join(' · ') };
  },
  /* 一档的 `<option>` 列表：`value` 属性是**声明里的原始值**（提交体用的那一个），
     看得见的文字过 `label()` —— 下拉与摘要因此永远不会一个写 `png` 一个写 `PNG`。
     `o.first` 是页面自己那一行「跟随 …」：它的值必须是空串，且只有 plan 真的把这一档
     判成空值时才带上 selected（借不到值时 plan 已经回落成实值，选它就得选实值那一项）。
     两种画法都吃这一份：导演台整块重绘拼字符串，工作台给常驻的 select 换 innerHTML。 */
  optionsHTML(k, o) {
    if (!k) return '';
    o = o || {};
    const one = (v, txt, on) => '<option value="' + window.esc(v) + '"' + (on ? ' selected' : '') + '>' + window.esc(txt) + '</option>';
    return (o.first ? one('', o.first, k.value === '') : '')
      + k.list.map(v => one(String(v), k.text(v), String(v) === k.value)).join('');
  },
  /* 折叠外壳：点标题收起/展开，并把状态按调用方给的键落盘（工作台一块、导演台两块，键各一个）。
     打开时写空串而不是 '0'：工作台那份存量数据就是空串，别为了统一去改用户已经存着的键。
     「这一档面板现在是收起的」只有 `closed()` 一份判据，模板据此写初始 class ——
     页面再存一份模块变量的话，点过折叠之后那份变量就是旧的，重绘时面板自己弹开/收起。 */
  closed(key) {
    try { return localStorage.getItem(key) === '1'; } catch (e) { return false; }
  },
  fold(head, box, key) {
    if (!head || !box) return () => { };
    box.classList.toggle('closed', this.closed(key));
    const fn = () => {
      box.classList.toggle('closed');
      try { localStorage.setItem(key, box.classList.contains('closed') ? '1' : ''); } catch (e) { }
    };
    head.addEventListener('click', fn);
    return () => head.removeEventListener('click', fn);
  },
};

/* ============================================================================
   AdvExtras —— 高级设置里「AdvParams 那几档之外」的三排声明驱动控件，判据与画法只有一份
     对象：· options.bools        型号能力里的布尔参数（进嵌套 parameters）
           · create.topBools      提交体**顶层**的布尔开关（SparkCine 的平台自动润色 / VGENV 的 Turbo）
           · create.shapeFields   提交体**顶层**的非布尔字段（成片超分档 / 随机种子 / 换人的动作起点）
     为什么要收成这一份：这三排的**判据**本来就在公共层（Capabilities.fieldState / shapeFieldState /
     shapeState），可**画法与取值**只有工作台写过一份 —— 于是导演台整块没有这三排：
     同一个平台在工作台上能勾「Turbo 加速档」，在导演台上一个字都不发（界面没画、提交体也没有，
     用户以为两处走的是同一套参数）。页面各自再抄一份 innerHTML 迟早和工作台漂开，所以这里连**标记**
     也一起给出（`html.*`），工作台与导演台都只把它塞进自己的容器，读回来走 `read()` 同一处。
     「这一次的那一行能力」（caps）由调用方算好递进来：它需要「当前输入模式 + 画质档 + 手上这批素材的种类」，
     那些是页面自己的状态，公共层不认识 DOM。
   ========================================================================== */
window.AdvExtras = {
  /* 中文名表只在这里有一份（画在「开/关」那一排的标签上）。平台没给中文名时原样显示字段名，
     而不是让页面自己编一个 —— 编出来的名字与平台文档对不上，用户去查接口时找不到这一项。 */
  BOOL_ZH: { generate_audio: '生成音频', sound: '生成音频', with_audio: '生成音频',
    mute_reference_video: '静音参考视频', platform_voice: '平台配音' },
  boolDecls(model) {
    return ((model && model.options && model.options.bools) || {});
  },
  topBoolDecls(prov) {
    const t = (prov && prov.create && prov.create.topBools) || null;
    return t && typeof t === 'object' ? Object.entries(t) : [];
  },
  shapeFieldDecls(prov) {
    const t = (prov && prov.create && prov.create.shapeFields) || null;
    return t && typeof t === 'object' ? Object.entries(t) : [];
  },
  /* 某个顶层开关在不在、默认开还是关 —— 判据 Capabilities.fieldState 一份（提交体问的是同一个）。 */
  topBoolStateOf(d, ctx) {
    if (window.Capabilities && Capabilities.fieldState) return Capabilities.fieldState(d, ctx);
    return { hidden: false, def: !!(d && d.def), note: '' };
  },
  shapeFieldStateOf(d, caps, ctx) {
    if (window.Capabilities && Capabilities.shapeFieldState) return Capabilities.shapeFieldState(d, caps, ctx);
    return { shown: true, values: [], min: d && d.min, max: d && d.max, none: (d && d.none) || null };
  },
  /* 「这三排在这一家 / 这一个形状上到底画得出几项」。
     给「高级设置整块要不要出现」用：被形状藏掉的那一项不占数（它们只在原位留一句说明），
     所以必须按 topBoolStateOf / shapeFieldStateOf 现判，不能只数声明的长度。
     页面不许自己数第二份 —— 数少了把真有开关的一家整块藏掉，数多了摆一个空盒子骗人。 */
  visibleCount(prov, model, ctx) {
    const Y = window.AdvExtras, c = ctx || {};
    const caps = c.caps || null;
    let n = Object.keys(Y.boolDecls(model || {})).length;
    Y.topBoolDecls(prov).forEach(pair => { if (!Y.topBoolStateOf(pair[1], c).hidden) n++; });
    Y.shapeFieldDecls(prov).forEach(pair => { if (Y.shapeFieldStateOf(pair[1], caps, c).shown) n++; });
    return n;
  },
  /* 换平台/型号后把声明里没有的旧值清掉：留着会被带进提交体，
     而那一族的判据是「没声明的字段进嵌套对象」= 往 parameters 里塞一个别家的键。 */
  prune(state, decls) {
    const names = decls.map(x => (Array.isArray(x) ? x[0] : x));
    Object.keys(state || {}).forEach(f => { if (!names.includes(f)) delete state[f]; });
  },
  html: {
    /* options.bools：开/关两个取值的小下拉，画在 .adv-grid 里与别的档并排。
       `o.av` 是页面那份「用户点过没有」的账（工作台存 autoVals，导演台直接存这一镜），
       没动过的项按声明默认、动过的项保住用户挑的那个；`o.forceDef` = 换了型号那一次，
       声明的默认值直接赢过账上那份（新型号的参数是另一套，拿旧型号的手动选择去压住它才是错的）。 */
    bools(model, o) {
      const opt = o || {};
      const bools = window.AdvExtras.boolDecls(model);
      const store = opt.av || {};
      const html = Object.keys(bools).map(k => {
        const d = bools[k] || {};
        const prev = store['bool_' + k];
        const on = (opt.forceDef || prev === undefined) ? (d.def !== false) : (prev === '1');
        return '<div class="ui-switch-row"><span>' + window.esc(window.AdvExtras.BOOL_ZH[k] || k)
          + (d.bills === false ? '<span class="sub">不影响计价</span>' : '')
          + '</span><button type="button" class="ui-switch" role="switch" data-bool="' + window.esc(k)
          + '" aria-checked="' + (on ? 'true' : 'false') + '" aria-label="'
          + window.esc(window.AdvExtras.BOOL_ZH[k] || k) + '"></button></div>';
      }).join('');
      return { html: html, count: Object.keys(bools).length };
    },
    /* create.topBools：一颗磁贴（`.tool.on` 公共类），声明几项画几颗；
       这一档没有的开关不画、也不写说明行。 */
    topBools(prov, model, ctx, st) {
      const Y = window.AdvExtras;
      const decl = Y.topBoolDecls(prov);
      const shown = [];
      decl.forEach(([f, d]) => {
        const s = Y.topBoolStateOf(d, ctx);
        if (s.hidden) return;
        const on = st[f] === undefined ? s.def : !!st[f];
        shown.push('<div class="ui-switch-row"><span>' + window.esc((d && d.label) || f) + '</span>'
          + '<button type="button" class="ui-switch" role="switch" data-tb="' + window.esc(f) + '"'
          + ' aria-checked="' + (on ? 'true' : 'false') + '" aria-label="' + window.esc((d && d.label) || f) + '"'
          + ((d && d.hint) ? ' title="' + window.esc(d.hint) + '"' : '') + '></button></div>');
      });
      return { html: shown.join(''), count: decl.length, model: model, decl: decl };
    },
    /* create.shapeFields：声明几项画几项，每一项再问一次「这一次的那一行能力给不给」。
       不给的项直接不画（平台没声明的不画、不发），不留说明行 —— 「为什么没有这一格」
       不用界面解释：型号换了格子自己会来会走。必要文案住在输入格里：
       占位先认声明的 placeholder，再认 hint（「留空 = 平台默认 8」这一类），没有的数值格兜底一句。 */
    shapeFields(prov, caps, ctx, st) {
      const Y = window.AdvExtras;
      const decl = Y.shapeFieldDecls(prov);
      const cells = [];
      decl.forEach(([f, d]) => {
        const s = Y.shapeFieldStateOf(d, caps, ctx);
        const name = (d && d.label) || f;
        if (!s.shown) return;
        const label = '<label' + (d.hint ? ' title="' + window.esc(d.hint) + '"' : '') + '>' + window.esc(name) + '</label>';
        const have = st[f] === undefined || st[f] === null ? '' : String(st[f]);
        const vals = s.values || [];
        if (vals.length) {
          /* 取值清单来自**这一行的能力**（from:'caps.xxx'），一项不写死；
             声明里的 `none` 是界面给的空值选项（「不超分」在上游不是档位，是「不发这个字段」）。 */
          const keep = vals.some(x => String(x) === have) ? have
            : (d.none && String(d.none.value) === have ? have : String(vals[0]));
          st[f] = keep;
          cells.push('<div>' + label + '<select data-sf="' + window.esc(f) + '">'
            + (d.none ? '<option value="' + window.esc(String(d.none.value)) + '"'
              + (String(d.none.value) === keep ? ' selected' : '') + '>' + window.esc(d.none.label || '不设') + '</option>' : '')
            + vals.map(x => '<option value="' + window.esc(String(x)) + '"' + (String(x) === keep ? ' selected' : '') + '>'
              + window.esc(String(x)) + '</option>').join('') + '</select></div>');
        } else {
          const num = d.kind === 'int' || d.kind === 'number';
          cells.push('<div>' + label + '<input class="ui-inp" type="' + (num ? 'number' : 'text') + '"'
            + (num && d.kind === 'int' ? ' step="1"' : '')
            + (d.min !== undefined ? ' min="' + d.min + '"' : '')
            + (d.max !== undefined ? ' max="' + d.max + '"' : '')
            + ' data-sf="' + window.esc(f) + '" value="' + window.esc(have) + '" placeholder="'
            + window.esc(d.placeholder || d.hint || (num ? '留空 = 平台默认' : '')) + '"></div>');
        }
      });
      return { html: cells.join(''), count: decl.length, shownCount: cells.length };
    },
  },
  /* 读回界面：顶层开关 + 顶层非布尔字段一次读完，返回
       { params, bools, topBools, shapeFields, summary, bad }。
     o = { root, prov, ctx, caps, topBoolState, shapeState, bools }
       · root          装 `data-sf` 控件的容器（没有容器就退回 shapeState 里那份状态）
       · ctx           「这一次的那一行能力」的上下文 { mode, intent, caps }
       · caps          同一个 caps（判「这一行给不给」用它，不重复算）
       · topBoolState  页面那份顶层**布尔**开关状态（工作台的 cur().topBools、导演台的 sh.topBools）
       · shapeState    页面那份顶层**非布尔**字段状态 —— 与上面是两个口径，合成一个对象迟早互相踩
                       （布尔按 `!!` 判、非布尔按取值与越界判，重名时更会直接盖）。
       · bools         页面自己读完的 `options.bools`（**故意不在这里读**：那一排是型号能力里的布尔，
         画不画由页面按类型决定 —— 工作台只在视频台画它，图像台没有这些控件；
         公共层去 DOM 里扫 `data-bool` 会把上一个类型留下的旧控件当成这一条任务的参数发出去。）
     · params  = 递进 Api.createBody 的 `params`（bools 与顶层开关/字段同名混在一起没关系：
       createBody 按声明决定哪一项走顶层、哪一项进嵌套）。
     · summary = 归档与折叠摘要里那句「这次真带了哪几项」，只报真发出去的（与提交体同一个判据）。
     · bad     = 填了却明显越界的值（边界只读声明里的 min/max），当场拦住比让平台回一句 400 好。 */
  read(o) {
    const opt = o || {};
    const Y = window.AdvExtras;
    const bst = opt.topBoolState || {};
    const sst = opt.shapeState || {};
    const bools = opt.bools || {};
    const topBools = Y.topBoolStateMap(opt.prov, opt.ctx, bst);
    const shapeFields = {}, summary = [], bad = [];
    /* 摘要要把「型号布尔 + 顶层开关 + 顶层非布尔字段」三排都写进去，而不是只写最后那一排：
       这三项都是**真的进提交体**的（params 里就是它们三份合并），摘要只报其中一类，
       折叠行就变成「勾了平台自动润色而那一行一个字不提」—— 与本项目反复拦的
       「摘要写着 A、请求里没有 A」是同一个毛病的反方向。开与关都写：关也是发出去的一项。 */
    Object.keys(bools).forEach(k => summary.push((Y.BOOL_ZH[k] || k) + (bools[k] ? ' 开' : ' 关')));
    Y.topBoolDecls(opt.prov).forEach(([f, d]) => {
      if (!(f in topBools)) return;   // 被形状藏掉的那一项根本没进 params，摘要也不提
      summary.push(((d && d.label) || f) + (topBools[f] ? ' 已开启' : ' 未开启'));
    });
    const root = opt.root;
    /* 找「这一档当前画出来的那个控件」：按属性值逐个比，不把字段名拼进选择器
       （`CSS.escape` 是 CSSOM 草案里的东西，浏览器基本没有实现；而字段名来自注册表，
       哪天带一个引号或点就会把选择器拆坏，并且静态语法检查一个字都不报）。 */
    const findSf = f => {
      if (!root || !root.querySelectorAll) return null;
      for (const el of root.querySelectorAll('[data-sf]')) {
        if (el.getAttribute('data-sf') === f) return el;
      }
      return null;
    };
    Y.shapeFieldDecls(opt.prov).forEach(([f, d]) => {
      if (!Y.shapeFieldStateOf(d, opt.caps, opt.ctx).shown) return;
      const el = findSf(f);
      const raw = el ? el.value : sst[f];
      if (raw === undefined || raw === null || String(raw) === '') return;
      if (d.kind === 'int' || d.kind === 'number') {
        const n = Number(raw);
        if (!Number.isFinite(n)) { bad.push(((d && d.label) || f) + '要填一个数'); return; }
        if (d.min !== undefined && n < Number(d.min)) { bad.push(((d && d.label) || f) + '不能小于 ' + d.min); return; }
        if (d.max !== undefined && n > Number(d.max)) { bad.push(((d && d.label) || f) + '不能大于 ' + d.max); return; }
        if (d.kind === 'int' && !Number.isInteger(n)) { bad.push(((d && d.label) || f) + '要填整数'); return; }
        shapeFields[f] = n;
      } else shapeFields[f] = String(raw);
      summary.push(((d && d.label) || f) + ' ' + shapeFields[f]);
    });
    return {
      params: Object.assign({}, bools, topBools, shapeFields),
      bools: bools, topBools: topBools, shapeFields: shapeFields,
      summary: summary.join(' · '), bad: bad,
    };
  },
  /* 界面上「现在开着哪些顶层开关」——摘要与估价都读这一份，别按 DOM 现找。 */
  topBoolStateMap(prov, ctx, st) {
    const Y = window.AdvExtras, out = {};
    Y.topBoolDecls(prov).forEach(([f, d]) => {
      const s = Y.topBoolStateOf(d, ctx);
      if (!s.hidden) out[f] = st[f] === undefined ? s.def : !!st[f];
    });
    return out;
  },
  /* 把画出来的 `options.bools` 那一排读回来，并顺手记进 `store`（`bool_<字段>` = 控件里的 '1'/'0'）。
     记这本账是为了「用户点过没有」：换型号重画时，点过的保住、没点过的跟新声明的默认值走
     （见 `html.bools` 的 forceDef）。两个页面各写一遍 querySelectorAll 迟早漂，所以画法与读法都在这里。 */
  boolsFromDom(root, store) {
    const out = {};
    if (!root || !root.querySelectorAll) return out;
    root.querySelectorAll('[data-bool]').forEach(sel => {
      const v = sel.getAttribute('aria-checked') === 'true' ? '1' : '0';
      out[sel.dataset.bool] = v === '1';
      if (store) store['bool_' + sel.dataset.bool] = v;
    });
    return out;
  },
};

/* ============================================================================
   TtsAdv —— 语音那一栏「合成设置」的取值口径与画法，只有一份
     工作台的语音栏与导演台「加一句配音」以前各画一套：
       · 输出格式：工作台读 `model.options.formats` 再回落到 `tts.formats`，导演台只读 `tts.formats`
         —— 于是「这一家某个型号多给一种格式」在工作台上能选、在导演台上一个字都不提。
       · 音色：工作台带 `lang` / `gender` 两个后缀，导演台只带 `lang`。
       · 顶层开关（create.topBools）：工作台画了**两遍**（`#topBools` 那一排公共磁贴 +
         语音格里一个私有的 `#boolBoxA`），提交时读的是后者，于是前一排「勾了不算数」；
         导演台又自己拼了第三套 `<select data-vbool>`。
     这里收成一份：清单 / 选项文案 / 顶层开关的画法与读回，两个页面都问它 ——
     声明一出现就在两处同时出现，不用再改两遍。
     「音色怎么给（预设 / 描述 / 复刻）」仍是页面自己的事：那要看这一家声明的型号与模式，
     两个页面拿到的型号清单来源本就不同（工作台用注册表，导演台会现拉 /models）。
   ========================================================================== */
/* 型号布尔开关（.ui-switch[data-bool]）点法只有一份：翻 aria-checked 后派发 change，
   各宿主原有的 change 监听（读值 / 摘要 / 估价）照常收到。 */
if (typeof document !== 'undefined' && !window.__boolSwitchBound) {
  window.__boolSwitchBound = true;
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('.ui-switch[data-bool]');
    if (!b || b.disabled) return;
    b.setAttribute('aria-checked', b.getAttribute('aria-checked') === 'true' ? 'false' : 'true');
    b.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
window.TtsAdv = {
  /* 输出格式：型号自己声明的优先（同一家不同型号能收的格式不一样），没有再看平台级声明。 */
  formats(prov, model) {
    const tts = (prov && prov.tts) || {};
    const list = (((model && model.options) || {}).formats) || tts.formats || [];
    return (Array.isArray(list) ? list : []).map(String);
  },
  voices(prov, model) {
    const tts = (prov && prov.tts) || {};
    const list = (((model && model.options) || {}).voices) || tts.voices || [];
    return Array.isArray(list) ? list : [];
  },
  /* pcm16 要写明会自动封装成 WAV：平台真的返回裸 PCM，不封就播不出来。
     这句话以前只写在工作台的选项里，导演台同一档只有干巴巴一个 “pcm16”。 */
  formatOptionsHTML(list, cur) {
    return list.map(f => '<option value="' + window.esc(f) + '"' + (String(f) === String(cur) ? ' selected' : '') + '>'
      + window.esc(String(f).toUpperCase() + (f === 'pcm16' ? '（会自动封装成 WAV）' : '')) + '</option>').join('');
  },
  voiceOptionsHTML(list, cur) {
    return list.map(v => '<option value="' + window.esc(v.id) + '"' + (String(v.id) === String(cur) ? ' selected' : '') + '>'
      + window.esc(v.name) + (v.lang ? ' · ' + window.esc(v.lang) : '') + (v.gender ? ' · ' + window.esc(v.gender) : '')
      + '</option>').join('');
  },
  /* 顶层开关那一排（create.topBools）：画法用公共层 AdvExtras 那一套磁贴 ——
     工作台高级设置里那一排、导演台「合成设置」里那一排，因此是**同一颗磁贴**。 */
  topBoolsHTML(prov, model, ctx, st) {
    const h = window.AdvExtras.html.topBools(prov, model, ctx, st || {});
    return { html: h.html, count: h.count };
  },
  /* 磁贴的点法也只有一份：点一下翻状态、换文案。
     两个页面各写一遍就会出现「一边点了有反应、另一边点了不动」—— 而它们看起来一模一样。 */
  bindTopBools(root, st, onChange) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('[data-tb]').forEach(b => {
      b.onclick = () => {
        const f = b.getAttribute('data-tb');
        st[f] = !st[f];
        b.setAttribute('aria-checked', st[f] ? 'true' : 'false');
        if (onChange) onChange(f, !!st[f]);
      };
    });
  },
  /* 读回这一次真正要发出去的顶层开关（+ 顶层非布尔字段）。
     `st` 是页面那一份状态（工作台 cur().topBools、导演台 voiceDraft.tb）——
     **不扫 DOM**：磁贴的状态就在那份对象里，扫 DOM 会把「声明里有、但这一档被藏掉」的项也读进来。 */
  read(prov, ctx, st) {
    const o = st || {};
    const ex = window.AdvExtras.read({
      root: null, prov: prov, ctx: ctx || {}, caps: (ctx && ctx.caps) || null,
      topBoolState: o, shapeState: {}, bools: {},
    });
    return { topBools: ex.topBools, summary: ex.summary, bad: ex.bad };
  },
  /* 「这一档定音色必填的那样东西缺了没有」那句 —— 两页一份措辞。
      工作台 submitBlockReason 的语音分支走同一套判断，措辞却不指名某一栏：
     导演台说「「音色设计」型号要先写一段声音描述（上面那个声音描述框）」，
     工作台说「「音色设计」型号必须填写风格 / 音色描述」—— 同一个缺陷两种说法，
     而括号里那句指的路径在两页也不同名，所以换成不指着某一栏的说法。
     `o.ref` 由调用方折算成「有没有一条真拿得到字节的参考音频」（两页的存法本来就不同：
     导演台是一句 `{src, file, assetId}`，工作台是槽位里的条目数组）。 */
  wayWhy(way, o) {
    const d = o || {};
    if (!way || way.mode === 'none') return (way && way.why) || '这一家没有能直接合成的型号';
    if (way.mode === 'design' && !String(d.design || '').trim()) return '「音色设计」型号要先写一段声音描述';
    if (way.mode === 'clone' && !d.ref) return '「音色复刻」型号要先选一条参考音频';
    /* 分句配音（拾帧 tts_dialogue）：平台要 1–9 段音色卡，没选就发不出台词表。 */
    if (way.mode === 'dialogue' && !d.ref) return '「分句配音」型号要先选一条音色卡（参考音频）';
    return '';
  },
};
/* ============================================================================
   CharLimits —— 「这段文本的字数在不在这一家声明的区间里」全站只有这一份
     上下限怎么读（tts / prompt）、区间怎么写（range / note）、现在几个字与差几个字
     （count / gap）、拦住那一句怎么说（why）全在这里。页面只递自己的上下文：
     这一栏旁边指的名字是谁（`who`，默认「这一家」）、说的是哪一种文本（`noun`，如「提示词」）。
   为什么要收成一份：同一个判据原来有四个落点、四套措辞 ——
     · 工作台就绪判定「文本至少 5 个字」/「文本超长（最多 5000 字）」，
     · 工作台提示行「平台要 5–5000 字」/「还差 3 字」，
     · 导演台配音栏「这一家要求至少 5 个字（现在 2 个字）」，
     · `Api.createBody` 提交前再拼第四套（「VGENV 的提示词最多 30000 个字…」）。
     于是同一句 2 个字的台词在三处是三种话，「差几个字」只有工作台说，
     「5000 字」与「5000 个字」两种写法各漂各的。
   字数一律按 trim 之后算（与真的发出去那一份一致）—— 导演台以前初值用不 trim 的长度、
   判据用 trim 的长度，「0 字」配一句「现在是空的」就是这么对不上的。
   提示词那一路（`create.promptLimits`）**目前没有任何一家声明**（VGENV 那条 2026-10 实测之后
   整块删了：它其实没有字数限制，见 proxy.js 的 vgenv.create）。机制留着是给哪天真声明的那一家 ——
   没有声明 = 不画区间、不拦，页面一个字都不编。
   ========================================================================== */
window.CharLimits = {
  bounds(min, max) {
    return { min: Math.max(0, Number(min) || 0), max: Math.max(0, Number(max) || 0) };
  },
  /* 语音：`tts.minChars` / `tts.maxChars`（MiMo 5–5000、MiniMax 1–10000）。 */
  tts(tts) {
    const t = tts || {};
    return window.CharLimits.bounds(t.minChars, t.maxChars);
  },
  /* 提示词：`create.promptLimits`，`byIntent` 那一档（动作换人允许省略、上限另算）只在这里合一次。
     `omitted` 只有提交那一路用得上：界面上「空」本来就走「先写提示词」那一句，不归长度闸管。 */
  prompt(pl, intent) {
    const P = pl || {}, iw = (P.byIntent || {})[intent || ''] || null;
    const b = window.CharLimits.bounds(
      iw && iw.min != null ? iw.min : P.min,
      iw && iw.max != null ? iw.max : P.max);
    b.omitted = !!(iw && iw.omitted);
    return b;
  },
  has(b) { return !!(b && (b.min || b.max)); },
  count(text) { return String(text == null ? '' : text).trim().length; },
  /* 区间的写法只有一种：`5–30000`、只给上限的是 `0–5000`、只给下限的是 `5–∞`。
     工作台以前用 `[min, max].filter(Boolean).join('–')`，只有下限时写成「（5 字）」——
     看着像「正好 5 个字」，而那一家的意思是最少 5 个。 */
  range(b) { return (b.min || 0) + '–' + (b.max || '∞'); },
  note(b, who) {
    return window.CharLimits.has(b)
      ? (who || '这一家') + ' ' + window.CharLimits.range(b) + ' 字' : '';
  },
  /* 计数那一行整句（`12 字 · 这一家 5–5000 字`）：初次渲染与就地刷新都写这一句。
     导演台以前就地那一下只写「12 字」，敲一个字声明的区间就从界面上消失了。 */
  cntLine(text, b, who) {
    const n = window.CharLimits.count(text) + ' 字';
    const nt = window.CharLimits.note(b, who);
    return nt ? n + ' · ' + nt : n;
  },
  over(text, b) { return !!(b && b.max && window.CharLimits.count(text) > b.max); },
  /* 差多少字（只在写得出来的时候说：没声明的什么都不说）。 */
  gap(text, b) {
    if (!window.CharLimits.has(b)) return '';
    const n = window.CharLimits.count(text);
    if (b.max && n > b.max) return '超了 ' + (n - b.max) + ' 字，提交会被平台拒收';
    if (b.min && n && n < b.min) return '还差 ' + (b.min - n) + ' 字';
    return '';
  },
  /* 拦住的那一句。`{ now }` 那半是判据的一部分（用户点名的：要说清现在几个字），
     出路那半按 `noun` 给 —— 只有提示词那一栏需要教人补什么，配音栏缺的是「念的话」本身。 */
  why(text, b, o) {
    const oo = o || {}, noun = oo.noun || '', who = oo.who || '这一家';
    if (!window.CharLimits.has(b)) return '';
    const req = noun ? who + ' 要求' + noun : who + '要求';
    const n = window.CharLimits.count(text), adv = noun === '提示词';
    if (b.min && n < b.min) {
      return req + '至少 ' + b.min + ' 个字（' + (n ? '现在 ' + n + ' 个字' : '现在是空的') + '）'
        + (adv ? (n ? ' —— 太短平台会拒，补一句画面/动作描述' : ' —— 写一句画面描述再提交，空提示词平台会直接拒') : '');
    }
    if (b.max && n > b.max) {
      return req + '最多 ' + b.max + ' 个字（现在 ' + n + ' 个字）' + (adv ? ' —— 先精简再提交' : '');
    }
    return '';
  },
};
/* ============================================================================
   AssetPicker —— 全站唯一的「选择参考素材」弹窗（导演台 / 生图台 / 视频台 / 语音台共用）
     const list = await AssetPicker.open({ types: ['图片'], multiple: true, limit: 9, title: '选择参考图' });
     返回 AssetLib 同构条目数组（含 assetId / src / dl / type / prompt / duration …）。
     三个入口在同一套界面里：资产库 / 我的收藏 / 本地上传。
       · aiSearch:true —— 显示「AI 搜索」入口（只在素材堆里挑，不生成）
       · chars:'audio' —— 再加**第四个来源「素材库」**：素材身上挂着的参考音频（音色复刻取料处）。
         名单与取字节都在 `chars.js` 的 `Pipe.libVoiceEntries`，这一层只认条目上的 `getSrc` / `getBlob`，
         不认识库里那一列叫什么名字。
       · chars:'note'  —— 同样加「素材库」那一档，但**只有这一档**：音色描述只可能写在素材条目身上，
         资产库 / 收藏 / 本机上传里根本没有这种东西，加载它们纯属白跑一趟。
       · upload:false  —— 关掉「本地上传」；upload:{ accept, multiple } 可覆盖按 types 推出的接受类型
       · note          —— 标题下的一行说明（例如「选视频则取它的最后一帧」）
       · onPick(entry) —— 单选时想拿到条目就走回调而不是等 Promise（弹窗会自己关掉）
     条目上可能带的来源标记：fromLocal（本机文件，src 是 blob 地址，带 file）
     这里不放生成入口：要出图 / 出视频 / 出语音都去对应的工作台，它们才是生成地方。
   ========================================================================== */


/* ============================================================================
   VoiceNote —— 「取一位素材的音色描述，填进面前这一格」整链（唯一一份）
     2026-10-17 从导演台 design 档与工作台「风格 / 音色描述」那两处逐字副本收成。
     两份副本漂开的第一处永远是**措辞**（弹窗标题、那句「那一位身上没有描述」的出路、
     覆盖前那一句问话），而第二处是**顺序**：先问空不空、再问覆盖，反过来就变成
     「用户点了覆盖、结果填进去一个空串」。所以链留在这里，页面只给三个口子：
       · value()      读此刻框里是什么（判断要不要问覆盖）
       · write(t)     写回去 —— 页面自己的记账与就地重画都挂在这一步
       · say(html)    说给用户听（页面自己的那一行读数，不是公共层的 Toast）
     名单与字节都不过这里：走的是统一选择器第四个来源（`chars:'note'`），
     「哪几位写过描述」的判据留在 `chars.js`。
     ========================================================================== */
window.VoiceNote = {
  TITLE: '取一位素材的音色描述',
  /* 「拿素材库里另一位的**参考音频**来克隆」—— 与上面那一条同族（都是「从素材库取料」），
     但取的是**字节**而不是文字，所以是另一条链：走 `chars:'audio'` 那一档（只列挂了参考音频的那些），
     落点仍是 `char.refAudio` + `voiceMode='clone'`（判据在 `Chars.Pipe.cloneFromLibEntry`）。
     页面只给两个口子：pick() 挑一位、apply() 把挑中的那一位接到当前这一位身上。 */
  async runClone(o) {
    const opt = o || {};
    const got = await window.AssetPicker.open({
      types: ['音频'], multiple: false, limit: 1, upload: false, chars: 'audio',
      title: '拿哪一位的声音来克隆',
      note: '挑一位，用他挂着的这段当这一位的嗓子。',
    });
    if (!got || !got.length) return null;
    const entry = (window.Chars && Chars.Lib && Chars.Lib.list() || [])
      .find(x => x && x.id === got[0].charId);
    if (!entry) { if (opt.say) opt.say('<span class="err">素材库里找不到那一位了</span>'); return null; }
    if (opt.apply) opt.apply(entry);
    return entry;
  },
  async run(o) {
    const say = (o && o.say) || (() => {});
    const got = await window.AssetPicker.open({
      types: ['音色描述'], multiple: false, limit: 1, upload: false, chars: 'note',
      title: window.VoiceNote.TITLE,
      note: '挑一位，把它身上那段话填进上面那一格。',
    });
    if (!got || !got.length) return;
    const t = String(got[0].text || '').trim();
    if (!t) { say('<span class="err">那一位身上没有可用的音色描述（到素材库页给它写一段）</span>'); return; }
    const now = String((o && o.value ? o.value() : '') || '').trim();
    if (now && now !== t) {
      const yes = await window.Confirm.ask({ title: '覆盖这一格的声音描述？',
        body: '现在框里是「' + now.slice(0, 40) + '」，要换成「' + t.slice(0, 40) + '」吗？',
        okLabel: '换成它', cancelLabel: '留着我现在这句' });
      if (!yes) { say('<span class="info">没有覆盖，框里还是原来那句</span>'); return; }
    }
    if (o && o.write) o.write(t);
    say('<span class="ok">✓ 已取用「' + window.esc(String(got[0].name || '那一位')) + '」的音色描述</span>');
  },
};

/* ============================================================================
   TextAI —— 文字 AI（OpenAI 兼容）统一入口
     · 供应商：REG 里 kind === 'text' 的那几条，用哪一家存 sk_text_prov（默认 OpenRouter）
     · 模型：**只有**接口 /models 拉到的 + **用户自己填的**（自己填的那一批与「藏了哪几个」
             一起存在 `sk_model_prefs` 里，按 keyId 分格 —— 见 window.ModelPrefs），
             当前选中存 sk_model_<keyId>。**不从 registry 写死的清单里兜底** ——
             没点过「获取型号列表」就是没有型号，请求前会点名让人去点它
     · 基址：可填自定义 OpenAI 兼容地址，存 sk_base_<keyId>（走 x-up-base 头临时换基址）
   用法：await TextAI.chat(REG, systemPrompt, userPrompt)  → 返回文本
        await TextAI.chat(REG, sys, user, { images })      → 带图（模型支持识图时按 OpenAI 多模态格式提交）
        await TextAI.models(REG)                          → 返回模型 id 数组（顺带缓存「能否识图」）
        await TextAI.askPolish(REG, sys, user, opts)  → 让它判断该不该反问（返回 {need, questions[]}）
        await TextAI.visionAsync(REG)                     → 先取接口能力再判定识图
        await TextAI.polishImages(REG, [{label, src}])    → 润色要附带的图片 + 给界面看的一句说明
   ========================================================================== */

/* ============================================================================
   AiFind —— 「写一句话，让文字 AI 在本机这一堆里挑几条」只有这一份
   ---------------------------------------------------------------------------
   收成之前素材库与收藏各写一份：同样两道闸、同一个按钮 busy 态、同一份 JSON 契约、
   同一套「集合 + 名次 + 理由」记账。两份漂开的第一处**不是文案，是说出去的那一格** ——
   素材库那两道闸走 `Toast.err`（一定弹），收藏走 `Toast.info`（默认被 `sk_quiet_ok` 静音）：
   「搜索框里没写字就点 AI 搜索」在一页会说一句，在另一页**按了什么都没发生**（按钮转完圈自己复位，
   列表也没动，而那句解释一个字都没显示）。这与「拿静音档当唯一出口等于一个字都没说出去」是同一条。
   公共层因此**不再让页面自选提示通道**：闸门那句由 `needMsg` 拼一次，交回 `o.say`（两页都写进按钮旁边那行读数，
   就地、不静音），并且排在 `o.done()` 之后 —— 那一趟重画会重写同一行，先写的被顶掉。
   各页真正不同的只有四件事，全由参数给：名单从哪来（`roster` / `payload`）、AI 那一轮该返回哪个字段（`field`）、
   怎么认一个本机还认识的号（`known`）、挑完之后那三个变量写回哪里（`apply`）。
   ========================================================================== */


/* ============================================================================
   AiStream —— 「让文字 AI 边写边显示」只有这一份
   ---------------------------------------------------------------------------
   以前各处的文字 AI 调用都是「转圈等十几秒 → 一次性蹦出结果」：规划分镜动辄十几秒，
   用户看不出它是在想、还是卡死了、还是早就断了（那三种在界面上长得一模一样）。
   这里把「流式 + 就地面板」收成一个口子：
     · `o.host` —— 把面板画在哪个容器里（公共 `InlinePolish.live`，与润色面板同一套样式）；
     · 返回**完整文本** —— 调用方拿它去 `parseFrames` / `parseJson`，与以前用
       `TextAI.chat()` 一模一样，所以「改成流式」对上层逻辑是零改动的替换；
     · 平台不支持流式时 `chatStream` 自己会退回整包 JSON，面板只在最后一个片段到达时才出现
       （`onDelta` 会带着完整正文回调一次），所以这一层不用再判一次平台；
     · `o.onChunk(text)` —— 想自己显示（比如往一个 textarea 里灌）就传它，不传就用面板。
   ========================================================================== */
window.AiStream = {
  /* 就地面板：把「边收边显」那一套收成一份 —— 宿主 + **被别处重画就重建并补回已收到的字**
     + 收尾收起 / 出错留着。
     为什么单独露出来：有些调用方手里是**自己发起的** chatStream（比如素材库定音色那条链，
     它要顺带处理 JSON），只要一个面板，不该为了它再抄一遍这套逻辑。 */
  panel(host, o) {
    const opt = o || {};
    if (!host || !window.InlinePolish) {
      return { push() {}, done() {}, fail() {}, text: () => '' };
    }
    let p = null, el = null, all = '', think = '';
    const ensure = () => {
      if (p && el && host.contains(el)) return p;
      p = window.InlinePolish.live(host, { title: opt.title || 'AI 正在写…', onStop: opt.onStop });
      el = host.firstElementChild;
      if (think) p.push(think, 'reasoning');  // 面板被重画掉了：把已经收到的补回去
      if (all) p.push(all, 'content');
      return p;
    };
    return {
      push(piece, kind) {
        if (!piece) return;
        const before = p;
        /* 思考片段与正文一样要**开出面板**：推理型号动辄先想几十秒才吐正文，
           等第一片正文才建面板的话，整个思考期用户只能盯着一行干等的小字 ——
           看起来就是「点了没反应 / 卡死了」。思考是模型草稿，不进 text()。 */
        if (kind === 'reasoning') {
          think += piece;
          const panel = ensure();
          if (p !== before) return;   // 重建时 ensure 已把攒下的思考整段补回
          panel.push(piece, 'reasoning');
          return;
        }
        all += piece;
        if (typeof opt.onChunk === 'function') opt.onChunk(piece, all);
        const panel = ensure();
        /* 重建时 `ensure` 补回去的那一份**已经含这一片**（`all` 在上面就加了），
           再推一次就是同一段字显示两遍。 */
        if (p !== before) return;
        panel.push(piece, kind);
      },
      done() { if (window.InlinePolish) window.InlinePolish.clear(host); },
      fail(msg) { if (p) { try { p.fail(msg); } catch (e) {} } },
      text: () => all,
    };
  },
  /* 一次性文字 AI 调用 + 边收边显示。REG 是注册表；`provIn` 可指定某一家（默认用当前选中那家）。 */
  async text(REG, sys, user, o) {
    const opt = o || {};
    if (!window.TextAI) throw new Error('文字 AI 模块没加载');
    const host = opt.host || null;
    const canStream = typeof window.TextAI.chatStream === 'function';
    /* 透传给传输层的选项：这一份是「所有调用点共用的收口」，各自的控制键一律从 opt 原样带过去，
       别在这里挑挑拣拣（少带一个 noTools 就会多跑一轮工具循环，白花钱）。 */
    const pass = {
      images: opt.images, media: opt.media, model: opt.model,
      noTools: opt.noTools, extraMessages: opt.extraMessages, stream: opt.stream,
    };
    /* 没有面板宿主也没人要 onChunk：仍然走流式（传输层全站统一），只是把逐片攒进 all、
       不往屏幕上摆东西 —— 后台起标题、看工具结果那几类调用不该弹一块面板打断用户。
       唯一的例外是测试桩：桩里只给了 chat、没有 chatStream，这时按老样子整包回，保证判据照跑。 */
    const ctl = new AbortController();
    if (opt.signal) {
      if (opt.signal.aborted) ctl.abort();
      else opt.signal.addEventListener('abort', () => ctl.abort(), { once: true });
    }
    const live = this.panel(host, {
      title: opt.title, onStop: () => ctl.abort(),
      /* 无宿主时 panel 的 push 是 noop（它只在有 host 时才画面板），但 onChunk 的调用方
         仍要逐片收到原文 —— 这里自己兜一层，别让「无宿主 + onChunk」静默丢字。 */
      onChunk: host ? opt.onChunk : undefined,
    });
    const onChunk = (piece, kind) => {
      if (!host && typeof opt.onChunk === 'function') opt.onChunk(piece, kind === 'reasoning' ? '' : piece);
      live.push(piece, kind);
    };
    if (!canStream) {
      try {
        const full = await window.TextAI.chat(REG, sys, user, Object.assign({}, pass, { signal: ctl.signal }), opt.prov);
        if (full) onChunk(full, 'content');
        live.done();
        return full;
      } catch (e) {
        if (e && e.name === 'AbortError') { try { live.note('已停止'); } catch (e2) {} throw e; }
        live.fail(errText(e));
        throw e;
      }
    }
    try {
      const txt = await window.TextAI.chatStream(REG, sys, user,
        Object.assign({}, pass, { signal: ctl.signal }), onChunk, opt.prov);
      live.done();
      /* 面板在最后会把「正在接收…」收掉；返回值优先用 chatStream 的正规返回，
         它为空（某家只吐片段不给收尾包）时用我们攒的那一份兜底。 */
      return (txt == null || txt === '') ? live.text() : txt;
    } catch (e) {
      /* 按「停止」：面板留着（已写出的字是用户唯一拿到的结果），底部换「已停止」—— 停止是主动收尾不是失败；
         AbortError 名字由 Net.fetch / chatStream 那层保留。 */
      if (e && e.name === 'AbortError') { try { live.note('已停止'); } catch (e2) { /* 面板已不在：不影响收尾 */ } throw e; }
      live.fail(errText(e));
      throw e;
    }
  },
  /* 双稿的一轮（主稿 + 【对照稿】）：切分器（TextAI.biStream）与面板落点的组装只有这一份。
     o.ctl 有就流式灌它的 push（结果面板里的重跑 / follow 那条路），没有就自摆一块流式面板
     （与 AiStream.text 同一套收尾）。是否真出对照稿由 Skill 正文决定：不出标记就整份回主稿。
     返回 { main, ref }，ref 为空就是单稿 —— 流式面板从头到尾只见过主稿，对照稿只进
     结果面板的参照块。`o.onZh` 在标记出现时叫一声（批量那一路拿它改行状态）；
     没给就用 ctl.note 提示一句「主稿已出，对照稿生成中…」。 */
  async bi(REG, sys, user, o) {
    const opt = o || {};
    const ctl = opt.ctl || null;
    if (ctl) {
      const bi = window.TextAI.biStream(ctl.push, () => {
        if (opt.onZh) opt.onZh();
        else if (ctl.note) ctl.note('主稿已出，对照稿生成中…');
      });
      const txt = await window.TextAI.chatStream(REG, sys, user,
        { images: opt.images, media: opt.media, signal: ctl.signal }, bi.feed, opt.prov);
      return bi.result(txt);
    }
    const ab = new AbortController();
    const live = this.panel(opt.host || null, { title: opt.title || 'AI 正在写…', onStop: () => ab.abort() });
    const bi = window.TextAI.biStream((piece, kind) => live.push(piece, kind),
      () => { try { live.note('主稿已出，对照稿生成中…'); } catch (e) { /* 面板已不在：不影响收稿 */ } });
    try {
      const txt = await window.TextAI.chatStream(REG, sys, user,
        { images: opt.images, media: opt.media, signal: ab.signal }, bi.feed, opt.prov);
      live.done();
      return bi.result(txt);
    } catch (e) {
      /* 按「停止」：面板留着（已写出的字是用户唯一拿到的结果），底部换「已停止」—— 停止是主动收尾不是失败；
         AbortError 名字由 Net.fetch / chatStream 那层保留。中断 / 报错同样面板留着，只把底部换成原因。 */
      if (e && e.name === 'AbortError') { try { live.note('已停止'); } catch (e2) { /* 面板已不在：不影响收尾 */ } throw e; }
      live.fail(errText(e));
      throw e;
    }
  },
};
