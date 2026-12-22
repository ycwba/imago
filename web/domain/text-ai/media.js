/* 文字 AI · 多模态输入能力判定与素材准备，门面装配见 ../text-ai.js。 */
export function createTextAiMedia() {
  return {
  /* ---- 多模态输入能力判定（图片 / 声音 / 视频）----
     与识图同一套三级判据，**不按模型名猜**：
       ⓪ 这个**型号**自己的输入能力覆盖（ModelPrefs 的 media 表；设置页型号行上的 图 / 音 / 视）
       ① 账号级的旧开关（`sk_text_vision` / `sk_text_audio` / `sk_text_video` = on / off，
          现在的界面不再写它们，只作为旧数据的兜底）
       ② **接口返回的字段**：拉 /models 时看模型条目里的输入模态声明
          （input_modalities、architecture.input_modalities、capabilities、supports_audio/video…）
       ③ registry 里该模型声明的 `vision` / `audio` / `video`（接入新平台时写死）
     三个来源都没说 → 按不支持处理，并在界面上说清「要用就手动开启」。 */
  META_TTL: 12 * 60 * 60 * 1000,      // 模型能力缓存 12 小时（能力很少变，不必每次都拉）
  _meta: null,                        // 最近一家：{ [modelId]: { image, audio, video, fields } }
  _metaByProv: {},                    // 按供应商分格：旧响应迟到不许盖掉另一家的判定
  MEDIA_KINDS: ['image', 'audio', 'video'],
  MEDIA_ZH: { image: '图片', audio: '声音', video: '视频' },
  MEDIA_MODE_KEYS: { image: 'sk_text_vision', audio: 'sk_text_audio', video: 'sk_text_video' },
  MEDIA_TOKENS: {
    image: /^(image|images|vision|visual|multimodal|vl)$/i,
    audio: /^(audio|audios|speech|voice|sound|input_audio)$/i,
    video: /^(video|videos)$/i,
  },
  mediaMode(kind) { return window.LS.get(this.MEDIA_MODE_KEYS[kind] || '') || 'auto'; },   // auto | on | off
  /* 从一条模型条目里找「能吃哪几类输入」的证据。null = 这个接口没给可用信号（交给下一级判定）。 */
  detectModalities(m) {
    const out = { image: null, audio: null, video: null, fields: {} };
    if (!m || typeof m !== 'object') return out;
    const named = [
      ['input_modalities', m.input_modalities],
      ['input_modalities', m.architecture && m.architecture.input_modalities],
      ['input_modalities', m.capabilities && m.capabilities.input_modalities],
      ['input_modalities', m.modalities && m.modalities.input],
      ['input_modalities', m.model_spec && m.model_spec.input_modalities],
    ];
    for (const [field, v] of named) {
      if (!Array.isArray(v)) continue;
      const toks = v.map(x => String(x).trim());
      for (const kind of this.MEDIA_KINDS) {
        out[kind] = toks.some(x => this.MEDIA_TOKENS[kind].test(x));
        out.fields[kind] = field;
      }
      return out;
    }
    /* 布尔开关：vision / supports_audio / video … */
    const bools = {
      image: [m.vision, m.supports_vision, m.supportsVision, m.vision_enabled,
        m.capabilities && m.capabilities.vision, m.capabilities && m.capabilities.image,
        m.architecture && m.architecture.vision],
      audio: [m.audio, m.supports_audio, m.supportsAudio, m.input_audio, m.capabilities && m.capabilities.audio],
      video: [m.video, m.supports_video, m.supportsVideo, m.input_video, m.capabilities && m.capabilities.video],
    };
    for (const kind of this.MEDIA_KINDS) {
      for (const b of bools[kind]) {
        if (typeof b === 'boolean') { out[kind] = b; out.fields[kind] = kind === 'image' ? 'vision' : kind; break; }
      }
    }
    /* 泛化的能力/标签数组（features / tags / capabilities 本身是数组） */
    const loose = [['features', m.features], ['tags', m.tags], ['capabilities', m.capabilities]];
    for (const [field, v] of loose) {
      if (!Array.isArray(v)) continue;
      for (const kind of this.MEDIA_KINDS) {
        if (out[kind] === null && v.some(x => this.MEDIA_TOKENS[kind].test(String(x).trim()))) {
          out[kind] = true;
          out.fields[kind] = field;
        }
      }
    }
    return out;
  },
  /* 旧名字留给调用点：识图只是三类里的一种。 */
  detectVision(m) {
    const c = this.detectModalities(m);
    return { vision: c.image, field: c.fields.image || '' };
  },
  /* 润色前要不要先反问（sk_polish_ask）：
       ai（默认）= **交给 AI 判断** —— 把「描述够不够写」交给模型：它读完内容自己决定
                    是先问几个问题，还是直接进润色。程序不按字数拍板（一句 30 字可能很清楚，
                    一段 200 字也可能全是废话，字数说明不了「够不够」）。
       on  = 强制先问；off = 从不问。
     「为什么可以问」这件事也写进了 AI 提示词（askPolish 的契约段与 TextAI.DEF 的「补充信息」段），
     模型才知道自己有两段可选、问到的东西会怎么被用。 */
  askMode() { return window.LS.get('sk_polish_ask') || 'ai'; },
  shouldAsk() {
    const m = this.askMode();
    return m !== 'off';                       // ai / on 都要先问模型，由它决定问不问
  },
  metaKey(prov) { return 'sk_model_meta_' + this.keyId(prov); },
  /* 清掉「这个模型能不能吃图片」的 12 小时判定缓存（换供应商 / 换模型后判定看着不变时用）。
     设置页的清理按钮调用；返回清了几条。 */
  clearMeta() {
    this._meta = null;
    this._metaFor = '';
    this._metaByProv = {};
    return window.Store.sweep(k => k.startsWith('sk_model_meta_'));
  },
  /* 结构化批注的读取与文案。批注文档挂在条目上（annots），PNG 仍挂在 mask 上给 prepareMedia：
     readAnnots 兼容旧数据 —— 老条目只有一张黑底彩笔 PNG，包成 legacyMask 只读参考层，不伪装成
     结构化数据；新文档按 v1 形状逐字段归一化，坏值一律当没有，绝不让一条脏数据把润色整条路绊倒。 */
  readAnnots(raw) {
    if (!raw) return null;
    if (typeof raw === 'string') {
      return /^data:image\//.test(raw)
        ? { v: 1, seq: 1, items: [], legacyMask: raw }
        : null;
    }
    if (typeof raw !== 'object' || Array.isArray(raw) || raw.v !== 1 || !Array.isArray(raw.items)) return null;
    const TYPES = ['point', 'box', 'brush', 'arrow'];
    const items = [];
    let maxN = 0;
    for (const x of raw.items) {
      if (!x || typeof x !== 'object' || TYPES.indexOf(x.type) < 0) continue;
      const n = Number(x.n) || 0;
      if (!n) continue;
      const pts = (Array.isArray(x.points) ? x.points : [])
        .map(p => Array.isArray(p) && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1]))
          ? [Number(p[0]), Number(p[1])] : null).filter(Boolean);
      if (!pts.length) continue;
      items.push({ id: String(x.id || 'k' + n), n, type: x.type, points: pts,
        text: String(x.text || ''), w: Math.max(1, Number(x.w) || 3) });
      if (n > maxN) maxN = n;
    }
    return { v: 1, seq: Math.max(Number(raw.seq) || 0, maxN + 1),
      items, legacyMask: String(raw.legacyMask || '') };
  },
  annotText(doc) {
    const d = this.readAnnots(doc);
    if (!d) return '';
    const parts = d.items.map(a => a.n + '=' + (a.text || '未填'));
    if (!parts.length) return '';
    return '编号批注：' + parts.join('；');
  },
  /* 素材清单 → 一段写给 AI 的话。
     问题：参考图能随消息附上（识图模型），**视频 / 音频附不了**。以前只在提示词里塞一句
     「这次还挂了参考视频（沿用它的运镜与节奏）」—— 模型既不知道有几个、也不知道发的是什么，
     只能靠猜。这里把每一条的**引用标记 + 角色 + 用途**一次说清，并明确「没附上的别凭空编造」。
     items: [{ label:'首帧', token:'@参考图1', role:'first_frame', kind:'图片', sent:true },
             { label:'参考视频', token:'@视频1', role:'reference_video', kind:'视频', sent:false, hint:'沿用它的运镜和节奏' }]
     返回可直接接在系统提示词后面的一段话。 */
  materialNote(items) {
    const list = (items || []).filter(x => x && x.label);
    if (!list.length) return '';
    const ROLE = { first_frame: '首帧', last_frame: '尾帧', reference_image: '参考图',
      reference_video: '参考视频', reference_audio: '参考音频' };
    /* 每一条都带上它自己的引用标记：文字 AI 在正文里写的 @参考图N 必须与真正发出去的
       第 N 项是同一份东西，只报「图片 ×3」它就只能靠猜。 */
    const itemText = x => {
      const token = String(x.token || '').trim();
      const label = String(x.label || ROLE[x.role] || x.kind || '素材');
      const ann = this.annotText(x.annot);
      const tail = ann ? '（' + ann + '）' : '';
      if (!token) return label + tail;
      const name = token.replace(/^@/, '');
      if (label.indexOf(name) === 0) {
        const rest = label.slice(name.length).replace(/^[\s·（(]+|[\s）)]+$/g, '');
        return token + (rest ? '（' + rest + '）' : '') + tail;
      }
      return token + ' ' + label + tail;
    };
    const parts = [];
    const sent = list.filter(x => x.sent);
    const notSent = list.filter(x => !x.sent);
    if (sent.length) {
      parts.push('用户已随这条消息附上：' + sent.map(itemText).join('、')
        + '。编号就是素材清单里的 @参考图N / @视频N / @音频N；随附图片的「图N」与每条后面的标签对应');
    }
    if (notSent.length) {
      const hints = notSent.map(x => itemText(x) + (x.hint ? '（' + x.hint + '）' : ''));
      parts.push('用户还有**无法随消息附上**的素材：' + hints.join('、')
        + '。你看不到它们的内容，只能按这里的说明理解，**不要凭空编造画面或声音细节**');
    }
    return '【用户随这段内容附带的素材】' + parts.join('；') + '。';
  },
  /* 报错时带上一句「用的是哪家、哪把钥匙」：密钥类报错最常见的坑是「以为换了这家，其实请求还发给了上一家」
     （以前基址与密钥都写死一家，切不开）。 */
  who(prov) {
    const p = prov || null;
    const name = (p && p.name) || '文字 AI';
    const kid = this.keyId(p);
    const local = this.key(p);
    return name + '（密钥：' + (local ? '本机保存，尾号 ' + local.slice(-4)
      : ((this._envIds && this._envIds[kid]) ? '服务端 .env' : '没配')) + '）';
  },
  /* 鉴权类错误补一句「谁在拒你」。OpenRouter 这类上游的原文是 "Authentication Fails, Your api key: ****b27a is invalid"，
     不指出用的是哪一把，用户根本不知道该去改哪一格。 */
  authHint(prov, status, msg) {
    const s = String(msg || '');
    if (!/^40[13]$/.test(String(status == null ? '' : status)) && !/auth|api key|密钥|unauthorized|invalid key/i.test(s)) return '';
    return '　用的是：' + this.who(prov);
  },
  /* 余额 / 额度不够时补一句「这一家的余额在哪儿看」。
     为什么必须按家分说法：`ERROR_HINT` 那句提示是「先到「用量与余额」页看看余额」——
     可**有的家压根没有余额查询接口**（MiMo 的 /v1/user/balance、/v1/dashboard/billing/* 全是 404，
     注册表里 `balance` 只能是 null），那一页上根本不会出现它。用户去看了，看到的是别家的余额，
     于是得出「我明明有余额」——然后同一个错再报一遍，来回好几轮。
     所以：声明了 balance 的家照旧指去那一页；没声明的**照实说看不见**，并给出它自己的控制台地址。
     判据是 registry 的 `balance` 声明，不在这里写死任何一家的名字。 */
  balanceHint(prov) {
    const who = this.who(prov);
    if (!prov) return '';
    return prov.balance
      ? '　（用的是 ' + who + '：这一家的余额就在「用量与余额」页上，去核一下）'
      : '　（用的是 ' + who + '：这一家没有余额查询接口，本地看不到它的余额 —— 到 '
        + (prov.site || prov.base || '它的控制台') + ' 的账户页确认这一把密钥所属账号的额度）';
  },

  /* prov 可以显式指定：设置页按下拉里**选中的那家**取型号，而不是已保存的那家
     （以前只有 prov(REG) 一条路，下拉选了没保存时会打到别家去）。 */
  async rawModels(REG, provIn) {
    const prov = provIn || this.prov(REG);
    if (!prov) throw new Error('注册表里没有可用的文字 AI 供应商');
    const r = await netFetch(prov.relay + ((prov.endpoints && prov.endpoints.models) || '/models'), { headers: this._headers(prov), timeout: 20000 });
    /* 文字 AI 的失败也要过 ERROR_HINT：上游只回一句「Insufficient Balance」时，
       界面得说清是余额/额度不够、去哪儿处理，而不是把英文原样甩在计数条上。
       错误体不一定是 JSON（网关的 HTML 错误页、代理那句 text/plain），所以原文一起带给 errorMessage。 */
    const { d, plain } = await respBody(r);
    if (!r.ok) {
      const m = window.Api.errorMessage(d, r.status, plain);
      throw new Error(m + this.authHint(prov, r.status, m));
    }
    const rows = window.Api.modelRows(d);
    /* 有些平台的 /models 把语音 / 识别型号也列在一起（MiMo 就是）：文字这一档
       按 provider 声明的 modelsExclude / modelsFilter 排掉，不把 TTS 型号塞进润色下拉。 */
    return rows.filter(x => this.modelAllowed(prov, (x && (x.id || x.name)) || ''));
  },
  /* 载入并缓存「模型能吃哪几类输入」：优先读缓存，过期或 force 时回源。
     回源失败**不写缓存**（否则一次网络抖动会把判定固化 12 小时），并保留上一次的结果。 */
  async loadModelMeta(REG, provIn, opts = {}) {
    const prov = provIn || this.prov(REG);
    if (!prov) return {};
    const ck = this.metaKey(prov);
    if (!opts.force) {
      try {
        const c = JSON.parse(localStorage.getItem(ck) || 'null');
        if (c && c.ts && Date.now() - c.ts < this.META_TTL && c.byId) {
          this._metaByProv[prov.id] = c.byId; this._meta = c.byId; this._metaFor = prov.id; return c.byId;
        }
      } catch {}
    }
    try {
      const raw = await this.rawModels(REG, prov);
      const byId = {};
      raw.forEach(m => {
        const id = m && (m.id || m.name);
        if (id) byId[id] = this.detectModalities(m);
      });
      this._metaByProv[prov.id] = byId;
      this._meta = byId;
      this._metaFor = prov.id;
      try { localStorage.setItem(ck, JSON.stringify({ ts: Date.now(), byId })); } catch {}
      return byId;
    } catch (e) {
      console.warn('[TextAI] 读模型能力失败（沿用这一家上次判定）：', e.message);
      return this._metaByProv[prov.id] || {};
    }
  },
  /* 一类输入能不能用：设置页手动指定 → 接口字段 → 注册表声明 → 按不支持。
     `why` 是给界面看的一句人话（设置页能力提示与润色提示共用）。 */
  media(REG, provIn, modelIn) {
    const prov = provIn || this.prov(REG);
    const model = modelIn || this.model(prov);
    const byId = (prov && this._metaByProv[prov.id]) || (this._metaFor === (prov && prov.id) ? this._meta : null) || {};
    const hit = model ? byId[model] : null;
    /* 两处都查：`models` 是用户自己勾的，`modelDocs` 是文档里写过这个 id 支持什么。 */
    const decl = (((prov && prov.models) || []).concat((prov && prov.modelDocs) || []))
      .find(m => m && m.id === model);
    const out = { model };
    /* 型号自己的输入能力覆盖（ModelPrefs 的 media 表）优先于账号级旧开关：
       同一个文字供应商里，有的型号只收文字、有的收图片 / 声音 / 视频。 */
    const MP = window.ModelPrefs;
    const own = (MP && MP.mediaOf && model) ? MP.mediaOf(prov, model) : {};
    for (const kind of this.MEDIA_KINDS) {
      const zh = this.MEDIA_ZH[kind];
      if (own[kind] === 'on') { out[kind] = { ok: true, model, why: '这个型号手动指定支持' + zh + '输入' }; continue; }
      if (own[kind] === 'off') { out[kind] = { ok: false, model, why: '这个型号手动指定不支持' + zh + '输入' }; continue; }
      const mode = this.mediaMode(kind);
      if (mode === 'on') { out[kind] = { ok: true, model, why: '设置里已开启' + zh + '输入' }; continue; }
      if (mode === 'off') { out[kind] = { ok: false, model, why: '设置里已关闭' + zh + '输入' }; continue; }
      const val = hit ? (hit[kind] !== undefined ? hit[kind] : (kind === 'image' ? hit.vision : null)) : null;
      if (val !== null && val !== undefined) {
        const field = (hit.fields && hit.fields[kind]) || (kind === 'image' ? hit.field : '') || 'capabilities';
        out[kind] = { ok: !!val, model, why: '接口字段 ' + field + (val ? ' 声明支持' + zh : ' 未包含 ' + kind) };
        continue;
      }
      const d = decl ? (kind === 'image'
        ? (decl.vision !== undefined ? decl.vision : decl.image)
        : (decl[kind] !== undefined ? decl[kind] : (decl.media && decl.media[kind]))) : undefined;
      if (d !== undefined) { out[kind] = { ok: !!d, model, why: '平台声明' }; continue; }
      out[kind] = { ok: false, model, why: '接口与平台声明都没说这个型号能不能吃' + zh };
    }
    return out;
  },
  /* 只判识图的旧口（设置页 / 润色 / 助手都还在用）：就是 media().image。 */
  vision(REG, provIn, modelIn) {
    const m = this.media(REG, provIn, modelIn);
    return { ok: m.image.ok, model: m.model, why: m.image.why };
  },
  /* 异步版：确保拿到接口能力后再判定（润色 / 对话前调用） */
  async mediaAsync(REG, provIn, modelIn) {
    const prov = provIn || this.prov(REG);
    const model = modelIn || this.model(prov);
    /* 换了供应方就重拉那家的能力（缓存按 keyId 分开存，内存这份得对上号才用） */
    if (!prov || !this._metaByProv[prov.id]) { try { await this.loadModelMeta(REG, prov); } catch {} }
    return this.media(REG, prov, model);
  },
  async visionAsync(REG, provIn, modelIn) {
    const m = await this.mediaAsync(REG, provIn, modelIn);
    return { ok: m.image.ok, model: m.model, why: m.image.why };
  },
  /* 图片编号说明：让模型知道「图N 是哪张素材」（图片按同一顺序附在后面） */
  imageLegend(images) {
    if (!images || !images.length) return '';
    return this.mediaLegend(images.map(x => ({ kind: 'image', label: x.label, url: x.url })));
  },
  /* 随附素材的编号说明：图N / 视频N / 音频N 各按自己的顺序数，
     与素材清单里的 @参考图N / @视频N / @音频N 同号。 */
  mediaLegend(items) {
    const list = (items || []).filter(x => x && x.label);
    if (!list.length) return '';
    const n = { image: 0, audio: 0, video: 0 };
    const tag = x => {
      n[x.kind] = (n[x.kind] || 0) + 1;
      return (x.kind === 'image' ? '图' : x.kind === 'audio' ? '音频' : '视频') + n[x.kind];
    };
    return '【随附素材（按顺序）】' + list.map(it => tag(it) + ' = ' + it.label).join('；')
      + '。图N / 视频N / 音频N 与素材清单里的 @参考图N / @视频N / @音频N 同号；'
      + '请结合素材内容润色，并在提示词里按同一编号指代素材。';
  },
  /* dataURL → { base64, mime, format }（音频 / 视频那一族请求体要纯 base64）。
     format 按 OpenAI 多模态那套**规范名**归一：`audio/mpeg` 要发 `mp3` 而不是 `mpeg`
     （只认 wav / mp3 的家会把 mpeg 当未知格式直接丢掉，界面看着就是「AI 没收到语音」）。 */
  dataUrlParts(url) {
    const m = /^data:([^;,]*)(?:;base64)?,([\s\S]*)$/i.exec(String(url || ''));
    if (!m) return null;
    const mime = m[1] || '';
    const sub = (/\/([a-z0-9.+-]+)/i.exec(mime) || [])[1] || '';
    const fmt = ({ mpeg: 'mp3', 'x-mp3': 'mp3', 'x-wav': 'wav', wave: 'wav', 'x-m4a': 'm4a', m4a: 'm4a', quicktime: 'mov' })[sub] || sub;
    return { base64: m[2], mime, format: fmt };
  },
  /* 一类素材 → OpenAI 兼容 content part。平台可声明 `mediaInput` 换形状
     （audio: input_audio / audio_url；video: video_url / input_video）。 */
  _mediaParts(it, prov) {
    const decl = (prov && prov.mediaInput) || {};
    if (it.kind === 'image') return [{ type: 'image_url', image_url: { url: it.url } }];
    if (it.kind === 'audio') {
      if (decl.audio === 'audio_url') return [{ type: 'audio_url', audio_url: { url: it.url } }];
      const d = this.dataUrlParts(it.url);
      return d ? [{ type: 'input_audio', input_audio: { data: d.base64, format: d.format || 'wav' } }] : [];
    }
    if (it.kind === 'video') {
      if (decl.video === 'input_video') {
        const d = this.dataUrlParts(it.url);
        return d ? [{ type: 'input_video', input_video: { data: d.base64, format: d.format || 'mp4' } }] : [];
      }
      return [{ type: 'video_url', video_url: { url: it.url } }];
    }
    return [];
  },
  /* 取字节：File / Blob 直接用，`data:` 就地解码，其余链接走同源 fetch（跨域经本地代理 /fetch）。
     `data:` 这一路**必须自己解**：页面的 CSP 只放行同源连接，`fetch('data:…')` 会被浏览器当场
     判成「连不上」—— 而拆分镜挑图时正是把每张图定型成 dataURL（blob: 地址活不过这一次请求），
     于是每一张都「读不出来」，界面上却怪到型号头上（「当前文字型号不识图」）。
     解码失败不抛：落回下面那条路，让调用方照旧按「读不出来」报数。 */
  async _blob(src) {
    // 不用 instanceof：跨 iframe / 沙箱来的 File 过不了构造器判断，按能力（arrayBuffer）识别更稳
    if (src && typeof src === 'object' && typeof src.arrayBuffer === 'function') return src;
    const s = String(src || '');
    const d = /^data:([^;,]*);base64,([\s\S]*)$/i.exec(s);
    if (d) {
      try {
        const bin = atob(d[2]);
        const buf = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
        return new Blob([buf], { type: d[1] || 'application/octet-stream' });
      } catch (e) { /* 坏 base64：交给下面那条路报「读不出来」 */ }
    }
    const u = /^https?:/i.test(s) && s.indexOf(location.origin) !== 0 ? '/fetch?url=' + encodeURIComponent(s) : s;
    const r = await netFetch(u, { timeout: 60000, retry: 1 });
    if (!r.ok) throw new Error('素材读取失败 HTTP ' + r.status);
    return await r.blob();
  },
  /* 缩到最长边 edge 再转 dataURL：识图只做参考，不需要原图分辨率，省流量和 tokens。
     mime 可指定导出格式 —— 掩码走 image/png（黑白硬边经 JPEG 会出灰色过渡带，
     「哪种颜色 = 哪个区域」的二值语义会被糊掉）。 */
  async shrink(src, edge, quality, mime) {
    const blob = await this._blob(src);
    if (/^(video|audio)\//.test(blob.type || '')) return null;
    const bmp = await createImageBitmap(blob).catch(() => null);
    if (!bmp) return null;
    const max = edge || 1024;
    const scale = Math.min(1, max / Math.max(bmp.width || 1, bmp.height || 1));
    const w = Math.max(1, Math.round((bmp.width || 1) * scale)), h = Math.max(1, Math.round((bmp.height || 1) * scale));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    cv.getContext('2d').drawImage(bmp, 0, 0, w, h);
    try { bmp.close && bmp.close(); } catch {}
    return cv.toDataURL(mime || 'image/jpeg', quality || 0.85);
  },
  /* 批量压缩（读不出来的素材直接跳过，不影响润色）。不按张数截断：
     少带一张参考图，文字 AI 就可能把那一张上的角色 / 场景写成另一个样子。 */
  async prepImages(list, opts) {
    const edge = (opts && opts.edge) || 1024;
    const out = [];
    for (const it of (list || [])) {
      try { const url = await this.shrink(it.src, edge); if (url) out.push({ kind: 'image', label: it.label, url }); } catch {}
    }
    return out;
  },
  /* 音频 / 视频：原样读成 dataURL（不缩、不转码）。上限按传输现实给：
     超过这一档的视频一次请求几十 MB，上游多半直接 413，不如当场说清「没带」。
     文件字节（File/Blob）直接读；链接走同源 fetch。 */
  MEDIA_MAX_BYTES: { audio: 12 * 1024 * 1024, video: 32 * 1024 * 1024 },
  async _mediaDataUrl(src, kind) {
    const s = String(src || '');
    const max = this.MEDIA_MAX_BYTES[kind] || 0;
    if (/^data:/i.test(s)) {
      const size = Math.floor(s.length * 0.75);
      return max && size > max ? '' : s;
    }
    let blob = null;
    try {
      if (src && typeof src === 'object' && typeof src.arrayBuffer === 'function') blob = src;
      else blob = await this._blob(s);
    } catch (e) { return ''; }
    if (!blob) return '';
    if (max && blob.size > max) return '';
    return await new Promise(res => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result || ''));
      fr.onerror = () => res('');
      fr.readAsDataURL(blob);
    });
  },
  /* 润色的多模态统一入口：list = [{ kind:'image'|'audio'|'video', label, src, mask? }]。
     返回 { media, note, caps }：
       · media 只含**当前型号真能收**且读得出来的那几条（顺序按 list）；
       · note 是一句给界面看的话（带了什么 / 没带什么、为什么）；
       · caps 是三类能力判定（页面拿它决定「视频要不要退成抽帧」这类事）。
     图片仍走 shrink（整图缩小、省 tokens）；音频 / 视频原样读字节。
     图片条目可带 `mask`（图上批注导出的编号图 dataURL）：原图发出去之后**紧跟一张图**
     （`isMask` 标记，走 PNG 不丢硬边与编号），并在原图上打 `hasMask` —— 编号各口（提示词的 图N /
     附件清单）跳过这一张，只在原图上注明「附编号批注图」。图意：白底红字圆点 = 批注编号，
     框 / 线 / 箭头 = 区域，黑 = 其余部分不动；每条编号的文案由页面经 annotText 拼进提示词。 */
  async prepareMedia(REG, list, opts) {
    const items = (list || []).filter(x => x && x.src).map(x => {
      const kind = this.MEDIA_KINDS.indexOf(x.kind) >= 0 ? x.kind : 'image';
      return {
        kind,
        label: x.label || '素材',
        src: x.src,
        mask: kind === 'image' ? String(x.mask || '') : '',
      };
    });
    if (!items.length) return { media: [], note: '', caps: null };
    const caps = await this.mediaAsync(REG, opts && opts.prov, opts && opts.model);
    const media = [];
    const notes = [];
    for (const it of items) {
      const cap = caps[it.kind] || { ok: false, why: '没有能力声明' };
      if (!cap.ok) { notes.push(this.MEDIA_ZH[it.kind] + '「' + it.label + '」没带（' + cap.why + '）'); continue; }
      if (it.kind === 'image') {
        const one = await this.prepImages([it], opts);
        if (one.length) {
          media.push(one[0]);
          if (it.mask) {
            let murl = '';
            try { murl = await this.shrink(it.mask, (opts && opts.edge) || 1024, 0.9, 'image/png') || ''; } catch (e) { murl = ''; }
            if (murl) {
              one[0].hasMask = true;
              media.push({ kind: 'image', label: one[0].label + ' · 编号批注图', url: murl, isMask: true });
            } else {
              notes.push('图片「' + it.label + '」的批注图没带（读不出来）');
            }
          }
        } else notes.push('图片「' + it.label + '」读不出来');
        continue;
      }
      const url = await this._mediaDataUrl(it.src, it.kind);
      if (!url) {
        notes.push(this.MEDIA_ZH[it.kind] + '「' + it.label + '」没带（读不出来或超过 '
          + Math.round((this.MEDIA_MAX_BYTES[it.kind] || 0) / 1024 / 1024) + ' MB）');
        continue;
      }
      media.push({ kind: it.kind, label: it.label, url });
    }
    let note = '';
    if (media.length) {
      note = '已附带：' + media.map(x => this.MEDIA_ZH[x.kind] + '「' + x.label + '」').join('、');
    }
    if (notes.length) note = (note ? note + '；' : '') + '没带：' + notes.join('；');
    return { media, note, caps };
  },
  /* 只带图片的旧入口（工作台 / 导演台 / 助手原来的调用点）：
     返回 { images, note }。声音 / 视频走 prepareMedia。
     编号只数素材图本身：掩码跟着它的图走（图N 的下一张就是它的掩码），不占 图N。 */
  async polishImages(REG, list, opts) {
    const r = await this.prepareMedia(REG, (list || []).map(x => ({ ...x, kind: 'image' })), opts);
    const images = r.media.filter(x => x.kind === 'image');
    if (!images.length && (list || []).length) {
      const cap = r.caps && r.caps.image;
      return {
        images: [],
        note: cap
          ? `当前文字型号（${cap.model}）未启用识图（${cap.why}），本次只按文字润色；可在设置页把「图片」设为支持`
          : '素材图没能读出来（可能已过期或不是图片），本次只按文字润色',
      };
    }
    const named = images.filter(x => !x.isMask);
    return {
      images,
      note: named.length
        ? '已附带 ' + named.length + ' 张素材图供文字 AI 识别：'
          + named.map((x, i) => '图' + (i + 1) + ' = ' + x.label
            + (x.hasMask ? '（它的下一张图是编号批注图：每个编号对应一条批注，白底红字圆点标位置，黑 = 不动）' : '')).join('、')
        : '',
    };
  },
  };
}
