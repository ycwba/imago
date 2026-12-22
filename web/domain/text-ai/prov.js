/* 文字 AI · 供应商与型号（选择/密钥/基址/型号清单），门面装配见 ../text-ai.js。 */
export function createTextAiProv() {
  return {
  skillBody(kind) {
    const c = this.SKILL_CONTRACT[kind];
    const all = (typeof window !== 'undefined' && window.__skillBodies) || null;
    if (!c || !all || !all[c]) return '';
    /* SKILL.md 的第一行标题是给人和清单看的，不是提示词正文；末尾空白也去掉，
       这样「同一份 DEF 生成的 Skill」与 DEF 逐字节相同，历史默认副本仍能被 prune 认出来。
       行尾一并归一到 LF：代理回的是盘上那份正文，而 autocrlf 检出会把 SKILL.md 落成 CRLF
       —— DEF 是 LF 那一份，不归一的话同源判据（tests/e2e/smoke.cjs）在换行符上永远漂开。 */
    return String(all[c]).replace(/\r\n/g, '\n')
      .replace(/^\s*#\s+[^\n]*\r?\n+/, '').replace(/^\n+/, '').replace(/\s+$/, '');
  },
  defaultPrompt(kind, askNote, vars) {
    const raw0 = this.skillBody(kind) || this.DEF[kind] || '';
    /* Skill 正文里的 `{duration}` `{assets}` … 由调用方按当前页面把值递进来；
       `TplVars.fill` 的规矩是填不上就原样留着（AI 看到占位符也会自己补）。
       导演台那几份共用的 `{glossary}` 由这里统一补（一份定义，9 份 Skill 引用）。 */
    const vals = Object.assign({ glossary: this.GLOSSARY || '' }, vars || {});
    const raw = window.TplVars && window.TplVars.fill ? window.TplVars.fill(raw0, vals) : raw0;
    if (this.NO_ASK.indexOf(kind) >= 0) return this.stripAskNote(raw);
    const note = (askNote === false || !this.DEF.ASK_NOTE) ? '' : this.DEF.ASK_NOTE;
    if (!note || raw.indexOf('补充信息') >= 0) return raw;      // 默认自己已经写了就不重复追加
    return raw + '\n\n' + note;
  },
  prompt(kind, askNote, vars) {
    /* 两级优先：Skill 正文 → 内置默认。旧版设置页手改的 `sk_polish_*` 残留**不再读** ——
       设置页早就不能改提示词正文了（正文在 Skill 里），留着那条读法只会让「改了 Skill 不生效」
       变成常态。NO_ASK 那几条仍要摘掉尾部追问说明（Skill 正文里可能也被污染过）。 */
    return this.defaultPrompt(kind, askNote, vars);
  },
  /* 只摘**结尾**那一段（我们自动拼的位置）；用户在中间自己写的同样文字不动。 */
  stripAskNote(v) {
    const s = String(v || ''), note = String(this.DEF.ASK_NOTE || '');
    if (!note || !s.endsWith(note)) return s;
    return s.slice(0, -note.length).replace(/\s+$/, '');
  },
  /* 供应方（多家并存，默认 OpenRouter）：
     文字 AI 以前只有 DeepSeek 一条，基址还写死在客户端（sk_base_deepseek）。现在每家都是
     registry 里一条正常的 provider（relay / base / keyEnv / models 各自独立），
     用哪一家由设置页选（sk_text_prov 存 provider id），密钥/基址/型号都按 keyId 各自存。
     没显式选过的：优先「默认供应方」，但它得真的能用（本机有密钥，或服务端 .env 配了），
     否则退到下一家有密钥的 —— 光换默认就把原来能用的润色弄坏，是不能接受的。 */
  all(REG) {
    return ((REG && REG.providers) || []).filter(p => p.kind === 'text' && !p.serviceOnly);
  },
  provKey() { return 'sk_text_prov'; },
  savedProv(REG) {
    const want = window.LS.get(this.provKey());
    if (!want) return null;
    const list = this.all(REG);
    return list.find(p => p.id === want) || list.find(p => (p.keyId || p.id) === want) || null;
  },
  /* 「能用」= 本机填了密钥，或服务端 .env 配了（_envIds 由 warm() 从 /env-status 读，60 秒缓存）。
     读 /env-status 而不是让代理往 /registry 里塞标记：registry 是同源可读但也允许跨站读的，
     往里加「这台机器有没有某平台的密钥」等于往外报配置。 */
  usable(prov) {
    if (!prov) return false;
    if (this.key(prov)) return true;
    return !!(this._envIds && this._envIds[this.keyId(prov)]);
  },
  prov(REG) {
    const list = this.all(REG);
    if (!list.length) return null;
    const saved = this.savedProv(REG);
    if (saved) return saved;
    const def = list.find(p => p.default && this.usable(p));
    if (def) return def;
    return list.find(p => this.usable(p)) || list[0];
  },
  async warm(REG) {
    /* 先看缓存：60 秒内的结果直接用，不要每次都发一次 /env-status。
       以前是先取、再判缓存 —— 判到缓存就把刚取回的结果丢掉，等于白跑一个请求，
       而且 _envIds 只在未命中那条路上重建（缓存命中时环境密钥变了也不会被发现）。 */
    const now = Date.now();
    if (this._envCache && now - this._envCache.ts < 60000) return this._envCache.data;
    try {
      const d = await netFetch('/env-status', { timeout: 8000 }).then(r => r.json());
      this._envCache = { ts: now, data: d || {} };
      this._envIds = {};
      Object.keys(d || {}).forEach(k => { if (d[k] && d[k].hasEnv) this._envIds[k] = true; });
      return d || {};
    } catch { return this._envCache ? this._envCache.data : {}; }
  },
  keyId(prov) { return (prov && (prov.keyId || prov.id)) || 'deepseek'; },
  /* 内存覆盖表（按 keyId）：设置页「获取型号列表 / 验证密钥 / 测试」这三个按钮要用**刚填还没落盘**
     的密钥与地址发一次请求。以前它们为了这件事直接写 localStorage（`sk_key_*` / `sk_base_*`），
     等于把用户填到一半的一把钥匙当成一次有效配置存进盘里 —— 用户填一半切走，盘上留下的是半成品。
     现在只把值放进这份表里，发完请求（或离开设置页）就清掉，磁盘上始终是改完（change）之后自动存的那份。 */
  formOverride: {},
  setFormOverride(prov, vals) {
    const k = this.keyId(prov);
    if (vals) this.formOverride[k] = vals; else delete this.formOverride[k];
    return this.formOverride[k] || null;
  },
  key(prov) {
    const o = this.formOverride[this.keyId(prov)];
    if (o && o.key) return o.key;
    return window.LS.get('sk_key_' + this.keyId(prov)) || '';
  },
  /* 自定义基址：按供应方各存各的（sk_base_<keyId>）；没填就用 registry 里的地址。
     有值时以 x-up-base 头临时换基址，所以「常用接口预设」对任何一家都照样能用。
     **自定义供应商不走这一条**：那一家的地址本来就是用户自己在 sk_custom 里填的，
     没有「官方地址 + 临时覆盖」这回事；代理那边也把它建条目的 baseEditable 摘了（不认这个头）。
     所以这里必须跟着返回空 —— 否则界面上填了地址、请求里带了头、代理却照原样转发，
     成了「界面说改了，其实没改」。 */
  base(prov) {
    if (prov && prov.custom) return '';
    const o = this.formOverride[this.keyId(prov)];
    if (o && o.base) return o.base;
    return window.LS.get('sk_base_' + this.keyId(prov)) || '';
  },
  /* 这个自定义地址是不是**另一家**的？
     地址是按供应方各存各的（`sk_base_<keyId>`），但用户很容易在「供应方 = DeepSeek」时
     把 OpenRouter 的地址填进去 —— 于是请求带着 **DeepSeek 的密钥**打到 OpenRouter，
     上游回一句「Your api key ****xxxx is invalid」，而界面上看着像「我明明选了 OpenRouter 啊」。
     查法：这个地址的 host 是不是 registry 里**别的**供应方的 base host。 */
  /* 判据只有一份（Api.hostOwner，比对的是**全平台**的地址）：这里留旧入口名给设置页与测试用。
     以前只比文字 AI 那几家，生成平台也能填自定义地址后就变成两份判据 —— 同一串地址在文字 AI 里报警、
     在生图平台里不报，那种「到底哪家会被串密钥」的差别没人能解释。 */
  baseOwner(REG, base, prov) { return Api.hostOwner(REG, base, prov); },
  /* ---- 模型：接口列表 / **用户自己填的型号** 两者合并 ----
     「自己添加型号」是硬要求：OpenRouter 这类聚合平台有几百个型号，/models 一次全拉回来
     未必顺滑，而用户手上往往就认准一两个写法。所以自己填的型号永远出现在下拉里，
     不依赖 /models 有没有列它。
     **存法在 v13 起换了地方**：不再是每家一个 `sk_text_models_<keyId>`，而是并进
     `ModelPrefs` 那一份 `sk_model_prefs`（同一个概念的两件事 —— 「自己填了什么」与
     「哪一个被隐藏」—— 拆成两个键迟早对不上）。下面这三颗只是旧的调用名，判据与落盘都在 ModelPrefs 里。 */
  /* 「认出这一家了吗」——**单独一处判据**。
     为什么必须单独判：keyId(null) 会兜底成 'deepseek'（早期只有一家文字 AI 时留下的行为），
     于是只要 prov 一旦是 null（注册表还没就绪、代理热重载、刚加的那家还没并进 REG），
     用户在这张卡上自己填的型号就会被写进 **DeepSeek** 的那一份，
     接着 renderCustomModels 又把 DeepSeek 的自填型号原样画到这张卡的芯片区 ——
     表现正是「我填的型号跑到了另一家供应商里」，而且没有任何报错。
     兜底键在「读」上无害（读不到就当没填），在「写」上是有害的，所以写的地方一律先问这一句。
     ModelPrefs.kid 用的是同一条判据（认不出就返回空、什么都不写）。 */
  hasProv(prov) { return !!(prov && (prov.keyId || prov.id)); },
  /* 「这一条自己的清单收不收这个 id」：与代理 withModelPrefs / ModelPrefs._allow 同一套
     modelsFilter（白名单）与 modelsExclude（黑名单）。MiMo 的 /v1/models 同时列 TTS 与对话模型，
     文字这一条用 modelsExclude 把 -tts 排掉；语音那一条用 modelsFilter 只留 -tts。
     所有型号来源（接口取回的、自己填的、注册表声明的、当前选中的）都要过这一道，
     否则旧数据里的 TTS 型号还会从「当前选中」那一组漏进文字下拉。 */
  modelAllowed(prov, id) {
    const s = String(id || '');
    if (!s) return false;
    /* 过滤规则写歪了（非法正则）按「不过滤」处理：宁可按旧行为多列一个，也不要整份清单消失。 */
    try { if (prov && prov.modelsFilter && !new RegExp(prov.modelsFilter).test(s)) return false; } catch (e) { /* 见上：坏规则不拦 */ }
    try { if (prov && prov.modelsExclude && new RegExp(prov.modelsExclude).test(s)) return false; } catch (e) { /* 见上：坏规则不拦 */ }
    return true;
  },
  custom(prov) { return window.ModelPrefs ? window.ModelPrefs.typed(prov) : []; },
  addCustom(prov, id) { return window.ModelPrefs ? window.ModelPrefs.addTyped(prov, id) : []; },
  removeCustom(prov, id) { return window.ModelPrefs ? window.ModelPrefs.removeTyped(prov, id) : []; },
  /* ---- 型号：**完全动态** ----
     下拉里放两类：① 这一家接口返回的（点「获取型号列表」拿到的）② 用户自己填的。
     registry 里声明的那几个「平台内置」**既不展示、也不当内部兜底**（那是一份写死的清单，
     用户看到会以为型号是固定的，切供应方时那几行特别像串台；拿来兜底等于我们替接口猜一个型号发出去）。
     一个型号都没取到时 `model()` 返回空，由请求侧点名让人去点「获取型号列表」。
     **例外：用户自己添加的供应方**（`prov.custom`）—— 它那串型号是他在「添加自定义供应商」里一个个勾出来的，
     属于「他自己声明的这家有什么」，不是我们写死的平台表，所以照实列出来（否则刚加完一家网关、型号下拉是空的，
     还得再点一次「获取型号列表」才能用；`ownsModel` 也认这一份，免得「添加了却不让你保存」）。
     fetchList 必须是**这一家**的接口列表（以前页面里是全局一份，切了供应方还串着上一家的型号）。
     返回 { groups: [{label, ids:[]}], ids: [] }，调用方直接渲染成 <optgroup>（Dropdowns 支持）。 */
  modelGroups(prov, fetchList) {
    const seen = new Set();
    /* 隐藏判据只问 ModelPrefs.isOff 一处。这里必须自己筛一遍：文字 AI 的清单是
       「接口拉回来的 + 自己填的」在页面现拼的，不经过代理那份注册表筛选。 */
    const off = id => !!(window.ModelPrefs && window.ModelPrefs.isOff(prov, id));
    const uniq = ids => ids.map(String).filter(id => {
      if (!id || seen.has(id) || off(id) || !this.modelAllowed(prov, id)) return false;
      seen.add(id);
      return true;
    });
    const prefs = window.ModelPrefs ? ModelPrefs.of(prov) : { typed: [], off: [], got: [] };
    /* 四路并成**同一份**清单。以前这个函数与设置页那张清单各拼各的，各漏一半，于是两头对着干：
         · 下拉只收 fetchList（**页面内存里**的，刷新即空）＋自己填的；
           设置页那张清单却有注册表声明的那几条 → 点它就报「不在下拉的选项里」。
         · 反过来「获取型号列表」取回来的东西只在设置页活着 ——
           AI 助手那张型号下拉（modelGroups(cur)，压根没有 fetchList 这一路）永远看不见。
       现在统一收口到 ModelPrefs：接口给过什么存在 got 里，落盘、跨页面、刷新都在。 */
    const fromApi = uniq(prefs.got.map(m => m.id)
      .concat((fetchList || []).map(m => (m && m.id ? m.id : m))));
    const custom = uniq(this.custom(prov));
    /* 注册表里声明的那一份**只给自定义供应方**列（它那串型号是用户在「添加自定义供应商」里
       一个个勾出来的，属于「他自己声明的这家有什么」）。
       内置的文字供应方一条都不列 —— v16 起代理已经不下发任何文字型号清单（那份写死的
       `models` 全改名 `modelDocs` 了）。所以这一档的清单只有一个来源：它自己的 /models。 */
    const declared = (prov && prov.custom) ? uniq((prov.models || []).map(m => (m && m.id) || m)) : [];
    const groups = [];
    if (fromApi.length) groups.push({ label: '接口返回（' + ((prov && prov.name) || '当前接口') + '）', ids: fromApi });
    if (custom.length) groups.push({ label: '自己添加', ids: custom });
    if (declared.length) groups.push({ label: '添加这一家时勾的型号', ids: declared });
    /* 一个都没取到时，别让已保存的型号凭空消失 —— 单独一组标出来（它可能已下架，也可能是还没点获取）。
       两种原因要分开说：「被自己藏了」和「接口还没取过」是两件事，混成一句会让人去点获取。 */
    const saved = this.model(prov);
    if (saved && !seen.has(saved) && this.modelAllowed(prov, saved)) {
      groups.push({ label: off(saved) ? '当前选中（这一型号在设置页被藏起来了）' : '当前选中（这家接口还没取过列表）', ids: [saved] });
    }
    return { groups, ids: groups.reduce((a, x) => a.concat(x.ids), []) };
  },
  /* 这个型号是不是属于这一家？（设置页守门用：切了供应方却把上一家的型号存/发出去，就是错配） */
  ownsModel(prov, id, fetchList) {
    const s = String(id || '').trim();
    if (!s) return false;
    return this.modelGroups(prov, fetchList).ids.indexOf(s) >= 0;
  },
  /* 选中的模型：**只认从这一家接口动态取到的那一批，或用户自己填的**（当前选中存 sk_model_<keyId>）。
     **不再拿 registry 写死的型号顶上去** —— 以前兜底是 prov.models[0] 再兜到 'deepseek-chat'，
     于是从没点过「获取型号列表」的那一家也能被塞一个型号出去：发出去的是我们猜的，
     界面看着一切正常，能不能用要等上游报错才知道。型号完全由接口动态获取，
     没取到就是没有，由 _body() 抛一句「去点获取型号列表」。
     **认不出供应方时同样返回空**：modelGroups 会拿它填「当前选中」那一组，
     而 keyId(null) 兜底成 'deepseek' —— 于是别家保存的型号会出现在这张卡的下拉里
     （同一个坑，第二个入口）。 */
  model(prov) {
    if (!this.hasProv(prov)) return '';
    const saved = window.LS.get('sk_model_' + this.keyId(prov));
    if (saved && this.modelAllowed(prov, saved)) return saved;
    return this.custom(prov).find(id => this.modelAllowed(prov, id)) || '';
  },
  };
}
