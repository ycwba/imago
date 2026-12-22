/* 素材库 · 配音型号与音色 / 参考音频，门面装配见 ../chars.js。 */
export function createCharsVoice(S) {
  const { Lib, SET, libBroken, pickProvModel, setting } = S;
  /* ---------- 6.3 配音：按用户选的那个语音型号逐句合成 ----------
     语音型号也和视频一样按用户选的那个取（`opts.ttsModel` = provId/modelId），
     并且**按声明认「这个型号怎么定音色」**（registry 的 models[].ttsMode）：
       preset 预设音色 → 发 char.voice 那个音色 id
       design 音色设计 → 发 char.voiceNote 那段描述
       clone  音色复刻 → 发 char.refAudio 那段参考音频（data:…;base64）
     不在页面里猜、也不编「声音 1/2/3」。 */
  /* 真正会发出去的那个 TTS 型号：配音与试听都必须用它 ——
     随手取 `(prov.models||[])[0]` 时，平台上第一个型号不是 TTS 就会拿到一个根本不认音色的型号。 */
  function pickTtsModel(prov) {
    const ms = (prov && prov.models) || [];
    return ms.find(m => (m.modes || []).includes('text_to_speech')) || ms[0] || null;
  }
  const ttsModeOf = model => {
    if (!model) return 'preset';
    /* registry 的 `ttsMode` 优先（那是本项目自己声明的）；
       认不到就**从平台自己声明的 `modes` 推**（`voice_design` / `voice_clone`）。
       以前只认 `ttsMode`：一家平台只在自己 `/models` 里声明了 voice_design、registry 没写那一行时，
       这一页会说「这个语音平台没有音色设计型号」而画不出描述框，
       而语音台（studio）读的是 live `modes`、同一个型号能正常用 —— 同一件事两个说法。 */
    if (model.ttsMode) return model.ttsMode;
    const md = model.modes || [];
    if (md.includes('voice_design')) return 'design';
    if (md.includes('voice_clone')) return 'clone';
    return 'preset';
  };
  /* 这个型号**能不能**按某种方式定音色 —— 有些平台的请求体模板里根本没有对应的字段位：
     声明了 design 而模板里没有 `{{style}}` 的话，那段音色描述会被**静默丢掉**（不报错），
     界面看着「按描述生成音色」，发出去的却还是默认嗓子。所以先确认模板有位置放。 */
  function ttsModeUsable(prov, model, mode) {
    if (!model) return false;
    if (mode === 'design') {
      /* 描述走 `{{style}}`（MiMo 那样放在 messages 里的一个 role），
         也可能走 `{{style}}` 直接当顶层字段 —— 有这个占位符就认。 */
      const t = (prov && prov.create && prov.create.template) || null;
      if (t && !/style/.test(JSON.stringify(t))) return false;
    }
    if (mode === 'clone') {
      /* inputRoles 声明在**型号**上 —— 本项目所有平台都是这么写的（sparkcine / vgenv 的
         reference_audio、mimo 的 voiceclone 都在 `models[i].inputRoles`），provider 那一层通常是空的。
         以前这里只读 `prov.inputRoles`，于是 mimo 的复刻型号明明声明了 reference_audio 槽
         （带 accept / maxBytes，参考音频就走 `voice` 字段发出去，模板里 `"voice":"{{voice}}"` 有位置），
         却被判成「请求体里没有位置放音频」—— 守卫把一个**能用**的能力挡掉了，
         界面上「拿这条去克隆」那颗按钮一颗都不出现，而哪里都没说明为什么。
         顺序：型号自己声明的优先，没有再看 provider 那一层（认错了就当没有，不猜）。 */
      const ir = (model && model.inputRoles) || (prov && prov.inputRoles) || {};
      if (!Object.keys(ir).some(r => /audio/.test(r))) return false;
    }
    return true;
  }
  /* 配音色时**优先用哪一个型号**（用户要求：自动调用生成音色的模型，而不是让人挑固定音色）。
     顺序是「生成音色 > 音色复刻 > 预设音色」：
       · 一家语音平台往往同时有预设 / 设计 / 复刻三个型号，registry 里 preset 排在第一个 ——
         于是默认命中的永远是预设，界面上就变成「从几个固定音色里挑一个」。
       · 复刻排第二是因为它需要参考音频，没有就退给设计；
       · 预设排最后：它是**兜底**，不是首选 —— 只有这一家只有预设型号时才轮到它。 */
  function preferTtsModel(prov) {
    const by = ttsModelsOf(prov);
    for (const k of ['design', 'clone', 'preset']) if (by[k]) return by[k];
    return pickTtsModel(prov);
  }
  /* 用户选的 ttsModel 只决定「用哪一家」；**默认落到哪一档由这一家有没有生成音色的型号决定**。
     角色显式要的方式（char.voiceMode）仍然最优先 —— 那是人点的，不能被默认值盖掉。 */
  function ttsOf(REG, opts, mode) {
    const v = pickProvModel(REG, 'audio', opts && opts.ttsModel, 'text_to_speech');
    if (!v) return v;
    /* 三层，后者盖前者：角色显式指定的那一位 > 这一集 opts 里的 > 设置项 `char_tts_mode`（默认 auto）。
       `setting` 取不到（没配这一项）时退回 SET 里的默认值，而不是 undefined → 那会让
       `want` 变成 'undefined'，既不匹配任何一档，最后落到 preset —— 正好是用户要改掉的那个默认。 */
    let def = SET.ttsMode.def;
    try { const s = setting('ttsMode'); if (s) def = String(s); } catch (e) { /* 没读到就用默认值 */ }
    const want = mode || (opts && opts.ttsMode) || def || 'auto';
    if (want === 'auto') {
      const m = preferTtsModel(v.prov);
      return m ? { prov: v.prov, model: m, key: (v.prov.id || v.prov.keyId) + '/' + (m.id || m.name) } : v;
    }
    if (want === ttsModeOf(v.model)) return v;
    /* 同一个平台上「定音色」的方式往往挂在**不同的型号**上（MiMo：预设 / 设计 / 复刻三个型号）。
       角色要的是哪一种，就去这个平台拿声明了那一种的型号 —— 一直用 opts.ttsModel 那一个的话，
       界面说「这位用音色复刻」而实际发的还是预设音色型号，参考音频根本没出网。 */
    const m = ttsModelsOf(v.prov)[want];
    if (!m) return v;
    return { prov: v.prov, model: m, key: (v.prov.id || v.prov.keyId) + '/' + (m.id || m.name) };
  }
  /* 一个语音平台上按「定音色的方式」分出来的型号（同一方式只留声明里的第一个）。
     认不出方式、或者那个方式在请求体里**没有位置放**的型号不进这张表 ——
     否则界面画出一个「写声音描述」的输入框，而发出去的那句描述被上游静默丢掉。 */
  function ttsModelsOf(prov) {
    const out = { preset: null, design: null, clone: null };
    for (const m of ((prov && prov.models) || [])) {
      if (!(m.modes || []).includes('text_to_speech')) continue;
      const k = ttsModeOf(m);
      if (out[k] == null && ttsModeUsable(prov, m, k)) out[k] = m;
    }
    return out;
  }
  /* 这一家到底能怎么定声音（AI 定音色与界面都读它，不许猜）：
     preset 给平台声明的音色清单，design / clone 给对应型号（没有就 null）。 */
  function ttsWays(REG, opts) {
    const v = pickProvModel(REG, 'audio', opts && opts.ttsModel, 'text_to_speech');
    if (!v) return { ok: false, why: '还没配语音接口：到设置页填一个语音平台的密钥', preset: [], design: null, clone: null, prov: null };
    const by = ttsModelsOf(v.prov);
    const preset = by.preset ? voices(REG, opts, 'preset') : [];
    return { ok: !!(by.design || by.clone || preset.length), why: '这个语音平台既没有可选的预设音色，也没有音色设计 / 复刻的型号',
      preset: preset, design: by.design || null, clone: by.clone || null, prov: v.prov, model: v.model };
  }
  /* 「下拉里选中的那一个型号，这一句就照它的方式定音色」—— 工作台语音栏一直是这么做的
     （`studio.html` 的 `curTtsMode()` 直接读选中型号的 `modes`），而导演台声音栏以前按
     「这一家有没有预设音色」排优先级（preset > design > clone）：三家挂在不同型号上的时候，
     用户在下拉里选了「音色设计」那个型号，界面画的却还是预设音色下拉 —— 描述框整块不出现；
     选「音色复刻」时连「选参考音频」那张卡都没有（用户报的「模仿音色没有卡片、生成音色没有描述框」）。
     这一份把两件事一起判完：方式由**选中的型号**决定，并且这一家的请求体**放得下它**才算 ok。
     放不下时不能画一个输入框再让那句话被上游静默丢掉（那是 `ttsModeUsable` 存在的原因），
     要当场写明原因、让调用方把合成按钮压暗。 */
  function ttsWayOfChosen(REG, opts) {
    const v = pickProvModel(REG, 'audio', opts && opts.ttsModel, 'text_to_speech');
    if (!v) return { ok: false, chosen: null, target: null, model: null, prov: null, mode: 'none',
      why: '还没有可用的语音平台：到设置页「语音」那一档填一家并勾上' };
    const mode = ttsModeOf(v.model);
    if (!ttsModeUsable(v.prov, v.model, mode)) {
      return { ok: false, chosen: v, target: v, model: v.model, prov: v.prov, mode: 'none',
        why: (mode === 'design'
          ? '这个型号在这家放不进声音描述'
          : '这个型号在这家放不进参考音频') + ' —— 换一个型号，或改用预设音色' };
    }
    return { ok: true, chosen: v, target: v, model: v.model, prov: v.prov, mode: mode, why: '' };
  }
  /* 当前语音型号用哪种方式定音色（界面据此决定「选预设音色 / 写一段声音描述 / 上传参考音频」）。
     传 mode 就是问「这个方式落在哪一个型号上」。
     没有语音平台时回 'none'，由页面写明原因，不要摆一排假控件。 */
  function voiceMode(REG, opts, mode) {
    const v = ttsOf(REG, opts, mode);
    return v ? ttsModeOf(v.model) : 'none';
  }
  /* 可选音色：顺序与语音台一致（当前型号的 options.voices → 平台级 tts.voices 兜底）。
     别自己编音色名 —— 编出来的 id 平台根本不认，提交时才报错。
     复刻 / 设计那两个型号**没有预设音色**（一个认参考音频、一个认描述），这时返回空数组。 */
  function voices(REG, opts, mode) {    const v = ttsOf(REG, opts, mode);
    if (!v) return [];
    if (ttsModeOf(v.model) !== 'preset') return [];
    const tts = v.prov.tts || {};
    const list = (v.model.options || {}).voices || tts.voices || [];
    return (Array.isArray(list) ? list : []).map(x => (typeof x === 'string' ? { id: x, name: x } : x))
      .filter(x => x && x.id).map(x => ({ id: String(x.id), name: String(x.name || x.id), lang: x.lang || '', gender: x.gender || '' }));
  }
  const blobToBase64 = b => window.AssetTransfer.toB64(b);
  /* 参考音频这一格**有两种存法，读法只有一份**（2026-10-17）：
     · 键   —— 从选择器或本机文件挂上来的那一段，字节在 IndexedDB，JSON 里只留一个短键（`saveRefAudio`）；
     · 地址 —— 「拿已经生成的那条语音去克隆」写进去的本机资产地址（`cloneFromCands`）。
     以前 `refAudioOf` 只认键：地址那一种在界面上显示得好好的（「参考音频：生成的那一条」），
     一配音却抛「要有参考音频」—— 挂上了却用不了；反过来把键当地址交给 `AssetTransfer.blobOf`，
     它认不出形状就当成相对路径去 fetch，取回来的是一个 404 页面。 */
  function refAudioForm(v) {
    const s = String(v == null ? '' : v).trim();
    if (!s) return '';
    return /^(https?:|data:|blob:|\/)/i.test(s) ? 'url' : 'key';
  }
  /* 取字节：键 → IndexedDB；地址 → 公共层那一条取字节通道（本机资产 / 外链都认它）。
     取不到一律返回 null，**由调用方说清为什么**，这里不抛也不静默换成别的素材。 */
  async function refAudioBlob(v) {
    const s = String(v == null ? '' : v).trim();
    if (!s) return null;
    if (refAudioForm(s) === 'key') return await Wb.Blobs.get(s);
    try { return await AssetTransfer.blobOf(s); } catch (e) { return null; }
  }
  /* 能播的那一份地址（试听问它，页面别自己判形状）：
     地址形态换成本机代理地址；键形态从 IndexedDB 现取字节封 blob: 地址，按那个键缓存一份。
     缓存的回收挂在 `saveRefAudio` / `clearRefAudio` 那两条换掉或撤掉参考音频的路上。 */
  const refAudioUrls = new Map();
  function dropRefUrl(v) {
    const u = refAudioUrls.get(String(v || '').trim());
    if (!u) return;
    refAudioUrls.delete(String(v || '').trim());
    try { URL.revokeObjectURL(u); } catch (e) { /* blob 忘了释放也会被浏览器回收，不影响功能 */ }
  }
  async function refAudioSrc(v) {
    const s = String(v == null ? '' : v).trim();
    if (!s) return '';
    if (refAudioForm(s) === 'url') return Api.mediaSrc(s);
    const hit = refAudioUrls.get(s);
    if (hit) { refAudioUrls.delete(s); refAudioUrls.set(s, hit); return hit; }
    const b = await Wb.Blobs.get(s);
    if (!b) return '';
    const u = URL.createObjectURL(b);
    refAudioUrls.set(s, u);
    /* 上限 24 份：试听过的参考音频一份几百 KB，Map 只增不减会把字节一直钉在内存里。
       正在播的那一份若被收掉，播放器会停——按最久没用的先收，刚取的这份排在最后。 */
    while (refAudioUrls.size > 24) {
      const k0 = refAudioUrls.keys().next().value;
      if (k0 === s) break;
      dropRefUrl(k0);
    }
    return u;
  }
  const refAudioCache = new Map();
  /* 把一段**音色描述**写回素材库那一位（导演台声音栏「存回素材库」那一颗）。
     为什么需要它：导演台声音栏的「声音描述」原本只活在这一次配音里 ——
     同一个角色下一集、下一条镜头又要再写一遍，而两遍写法迟早不一样。
     写回 `voiceNote` 之后，素材库那一位就有了这份描述，`voicePrefillOf` 那一族自然能取到它。
     判据只有一份：按**名字**找（`nameKey` 合并近名），找得到就写并存库。
     返回 { ok, name, why }：why 照实说（找不到那一位 / 库里读不出来 / 写失败）。 */
  function saveVoiceNote(name, note) {
    const nm = String(name || '').trim();
    const t = String(note || '').trim();
    if (!nm) return { ok: false, why: '这一句没有说话人' };
    if (!t) return { ok: false, why: '没有音色描述可写' };
    const lb = libBroken();
    if (lb) return { ok: false, why: '没写回去：' + lb + '。磁盘上原来的数据一个字没动。' };
    const k = window.nameKey ? window.nameKey(nm) : nm.toLowerCase();
    const hit = Lib.list().find(x => x && window.nameKey
      ? window.nameKey(String(x.name || '').trim()) === k
      : String(x.name || '').trim().toLowerCase() === k);
    if (!hit) return { ok: false, why: '素材库里没有叫「' + nm + '」的那一位（先到素材库建一位，或改这一句的说话人）' };
    /* 已经有描述且与新写的不同 → 不覆盖（用户自己写的那段更该留着）。 */
    const old = String(hit.voiceNote || '').trim();
    if (old && old !== t) {
      return { ok: false, why: '「' + hit.name + '」已经有一段音色描述了，没有覆盖（要改就到素材库页改那一位）' };
    }
    const next = Object.assign({}, hit, { voiceNote: t, voiceMode: hit.voiceMode || 'design' });
    const sv = Lib.save(next, { exact: true });
    if (!sv.ok) return { ok: false, why: '没写回去：' + sv.why };
    return { ok: true, name: hit.name };
  }
  async function saveRefAudio(char, blob, name) {
    const key = await Wb.Blobs.save(blob);
    if (char.refAudio && char.refAudio !== key) {
      try { await Wb.Blobs.del(char.refAudio); } catch { /* 旧的本机参考音频删不掉只多留一份字节，不拦这次替换 */ }
      refAudioCache.delete(char.refAudio); dropRefUrl(char.refAudio);
    }
    char.refAudio = key;
    char.refAudioName = name || char.refAudioName || '参考音频';
    refAudioCache.set(key, { base64: await blobToBase64(blob), mime: blob.type || 'audio/mpeg' });
    return key;
  }
  /* 去掉参考音频：本机那块字节也要删掉，不然这一集不用了它还占着 IndexedDB */
  async function clearRefAudio(char) {
    if (!char || !char.refAudio) return;
    try { await Wb.Blobs.del(char.refAudio); } catch { /* 旧的本机参考音频删不掉只多留一份字节，不拦这次替换 */ }
    refAudioCache.delete(char.refAudio); dropRefUrl(char.refAudio);
    char.refAudio = ''; char.refAudioName = '';
  }
  /* base64 那份缓存的键**就是 `char.refAudio` 那个原值**（键与地址同表）：
     地址形态取一次字节要走代理回源，同一位反复试听不该每次重来一遍。 */
  async function refAudioOf(char) {
    const raw = String((char && char.refAudio) || '').trim();
    if (!raw) return null;
    const hit = refAudioCache.get(raw);
    if (hit) return hit;
    const b = await refAudioBlob(raw);
    if (!b) return null;
    const val = { base64: await blobToBase64(b), mime: b.type || 'audio/mpeg' };
    refAudioCache.set(raw, val);
    return val;
  }
  /* 「那一段字节取不到」全站只这一句：素材库页试听、统一选择器试听与交出条目、导演台与工作台的
     落地回执都读它。三处各拼一遍迟早有一处在骗人（而这一句的出路只有一条：回素材库页重挂）。 */
  function refAudioMiss() {
    return '这一段字节在本机取不到：到素材库页给那位重新挂一段参考音频';
  }
  /* 素材库能给「定声音」当料的那几位，一次列全 —— 统一选择器（`AssetPicker`）第四个来源读它。
     字段名不出这一层：选择器与页面拿到的只有 name / text / getSrc / getBlob，
     它们不知道也不该知道库里那一列叫 `refAudio` 还是 `voiceNote`。
       · way='note'  → 写过音色描述的（音色设计取料处）
       · way='audio' → 身上挂了参考音频的（音色复刻取料处）
     字节**到试听/确定那一刻才现取**（一段人声几 MB，开弹窗时不该为每一条读一遍 IndexedDB）；
     取不到由选择器当场说清，这里不预先筛掉 ——「读不出来」不等于「本来就没有」。 */
  /* 「按说话人名字去素材库取这一句现成的音色料」整链只这一份：找同名素材、读音色描述（设计档）
     或取参考音频字节（复刻档），字段名不出这一层。返回 `{found, name, refName, note, blob, why}`：
     `why` 非空就是页面上该说的那句话；`note` / `blob` 才是填进那一格的东西。
     ⚠ 它**不是** `libVoiceEntries` 的第二份：那份是「选择器里列哪几位」，这份是「这一句找谁」。 */
  async function voicePrefillOf(name, mode) {
    const nm = String(name || '').trim();
    const m = String(mode || '');
    if (!nm) return { found: false, name: '', refName: '', note: '', blob: null,
      why: '台词里没写说话人：音色请在下拉里手挑' };
    const kOf = window.nameKey || (x => String(x || '').trim().toLowerCase());
    const key = kOf(nm);
    const ch = key ? Lib.list().find(x => x && kOf(x.name) === key) : null;
    if (!ch) return { found: false, name: nm, refName: '', note: '', blob: null,
      why: '说话人「' + nm + '」在素材库里没有同名素材：音色仍要手挑，或到素材库补一位同名的' };
    const who = String(ch.name || nm);
    if (m === 'design') {
      const note = String(ch.voiceNote || '').trim();
      if (!note) return { found: true, name: who, refName: '', note: '', blob: null,
        why: '素材库「' + who + '」还没写音色描述：补一段或换一位' };
      return { found: true, name: who, refName: '', note, blob: null, why: '' };
    }
    if (m === 'clone') {
      const raw = String(ch.refAudio || '').trim();
      if (!raw) return { found: true, name: who, refName: '', note: '', blob: null,
        why: '素材库「' + who + '」没挂参考音频：到素材库挂一段' };
      const label = String(ch.refAudioName || '参考音频').trim() || '参考音频';
      let blob = null;
      try { blob = await refAudioBlob(raw); } catch (e) { blob = null; }
      if (!blob) return { found: true, name: who, refName: '', note: '', blob: null, why: refAudioMiss() };
      return { found: true, name: who, refName: who + ' · ' + label, note: '', blob, why: '' };
    }
    return { found: true, name: who, refName: '', note: '', blob: null, why: '' };
  }

  /* 这一句台词该用哪种方式、哪个型号：按说话人同名素材身上已有的料 + 这一家能提供的型号选。
     优先级：角色显式 voiceMode（且料齐、这一家有那个型号）> 有参考音频就复刻 > 有音色描述就设计 > 预设。
     返回 { ok, char, mode, target, note, blob, voice, why }；导演台「生成语音」按钮直接用这一份，
     不再只按全项目选中的那个型号硬套。 */
  async function voicePlanOf(REG, opts, name) {
    const nm = String(name || '').trim();
    if (!nm) return { ok: false, why: '台词里没写说话人：先写说话人，或去「生成配音」手挑音色' };
    const kOf = window.nameKey || (x => String(x || '').trim().toLowerCase());
    const key = kOf(nm);
    const ch = key ? Lib.list().find(x => x && kOf(x.name) === key) : null;
    if (!ch) return { ok: false, why: '说话人「' + nm + '」在素材库里没有同名素材：先补一位同名素材，或去「生成配音」手挑音色' };
    const ways = ttsWays(REG, opts);
    if (!ways.ok) return { ok: false, why: ways.why };
    const note = String(ch.voiceNote || '').trim();
    const hasRef = !!String(ch.refAudio || '').trim();
    const want = String(ch.voiceMode || '');
    let mode = '';
    if (want === 'clone' && ways.clone && hasRef) mode = 'clone';
    else if (want === 'design' && ways.design && note) mode = 'design';
    else if (hasRef && ways.clone) mode = 'clone';
    else if (note && ways.design) mode = 'design';
    else if (ways.preset.length) mode = 'preset';
    else return { ok: false, why: '「' + ch.name + '」没有可用的音色料：挂一段参考音频、写一句音色描述，或让这一家给出预设音色' };
    const target = ttsOf(REG, opts, mode);
    if (!target || ttsModeOf(target.model) !== mode) {
      return { ok: false, why: '这一家没有「' + (mode === 'clone' ? '音色复刻' : mode === 'design' ? '声音描述' : '预设音色') + '」那一档型号：换一家语音平台，或换一种音色方式' };
    }
    let blob = null;
    if (mode === 'clone') {
      blob = await refAudioBlob(ch.refAudio);
      if (!blob) return { ok: false, why: refAudioMiss() };
    }
    return {
      ok: true, char: ch, mode: mode, target: target, note: mode === 'design' ? note : '',
      blob: blob, voice: mode === 'preset' ? S.voiceOf(REG, { opts: opts }, ch).id : '',
      fellback: !!(want && want !== mode), why: '',
    };
  }

  function libVoiceEntries(way) {
    const out = [];
    for (const c of Lib.list()) {
      if (!c) continue;
      const nm = String(c.name || '新角色').trim() || '新角色';
      const ts = Number(c.savedAt || 0) || 0;
      if (way === 'note') {
        const t = String(c.voiceNote || '').trim();
        if (!t) continue;
        out.push({ kind: 'asset', charId: c.id, provider: 'char', providerName: '素材库',
          name: nm, prompt: nm + ' · ' + t, text: t, type: '音色描述', noMedia: true,
          format: '', duration: null, src: '', dl: '', ts,
          _grp: 'char', _ckey: 'n:' + c.id });
        continue;
      }
      if (way !== 'audio') continue;
      const raw = String(c.refAudio || '').trim();
      if (!raw) continue;
      const label = String(c.refAudioName || '参考音频').trim() || '参考音频';
      out.push({ kind: 'asset', charId: c.id, provider: 'char', providerName: '素材库',
        name: nm + ' · ' + label, prompt: nm + ' · ' + label, type: '音频',
        format: '', duration: null, src: '', dl: '', ts,
        _grp: 'char', _ckey: 'a:' + c.id,
        getSrc: () => refAudioSrc(raw), getBlob: () => refAudioBlob(raw) });
    }
    return out;
  }

  /* 这一位角色的声音到底怎么来：角色身上记了 voiceMode（AI 定音色、或用户自己挑/上传时写的）
     就按它去那一家取声明了这种方式的型号；没记就按界面上选中的那个语音型号。
     返回里 fellback 为真 = 要的方式这一家没有型号，实际会退回原来那个 —— 界面必须说出来。 */
  function voiceWay(char, REG, opts) {
    const want = char && char.voiceMode;
    const v = ttsOf(REG, opts, want || undefined);
    if (!v) return { mode: 'none', model: null, prov: null, want: want || '', fellback: false };
    const real = ttsModeOf(v.model);
    return { mode: real, model: v.model, prov: v.prov, want: want || '', fellback: !!(want && want !== real) };
  }
  /* 把「这位用哪种方式」记在角色身上：这一家真有那种型号才记，没有就记实际会用的那种
     （悄悄记一个发不出去的方式，界面就会说「会自动复刻」而实际发的是预设型号）。 */
  function setVoiceWay(REG, opts, char, mode) {
    const w = voiceWay({ voiceMode: mode }, REG, opts);
    if (char) char.voiceMode = w.mode;
    return w;
  }
  return { pickTtsModel, ttsModeOf, ttsModeUsable, preferTtsModel, ttsOf, ttsModelsOf, ttsWays, ttsWayOfChosen, voiceMode, voices, blobToBase64, refAudioForm, refAudioBlob, refAudioUrls, dropRefUrl, refAudioSrc, refAudioCache, saveVoiceNote, saveRefAudio, clearRefAudio, refAudioOf, refAudioMiss, voicePrefillOf, voicePlanOf, libVoiceEntries, voiceWay, setVoiceWay };
}
