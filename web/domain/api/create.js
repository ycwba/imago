/* 接口层 · Api 创建体拼装（createBody/buildBody/preview/create），门面装配见 ../api.js（经典脚本，排在门面之前加载）。 */
function createApiCreate(S) {
  return {
    /* 创建任务：标准字段 → registry 声明的请求体（nest 决定哪些要嵌进 parameters） */
    createBody(prov, f = {}) {
      const spec = (prov && prov.create) || null;
      if (!spec) throw new Error(((prov && prov.name) || '该平台') + ' 没有声明怎么提交（这个型号不完整）');
      /* ---------- 提交体第一道闸：`model` 必须是**型号 id 字符串** ----------
         上游对 model 的形状校验最严（`model must be a string` + 一条 `xxx/yyy` 的正则），
         而页面很容易把**模型对象**顺手传进来 —— 因为「选中的模型」在页面里就是对象
         （`currentModel()` 给 `{prov, model}`），只有 `.id` 才是那个字符串。
         studio.html 的视频那一路就这么错了很久：图片那一路写的是 `model.id`（对）、
         视频那一路写的是裸 `model`（错），两边不一致 → 上游收到一个对象，
         回的是「model must be a string / must match …」，
         而那句话与用户在界面上做的事**毫无关系**（他明明选了型号）。
         所以在这里当场拦下并**说清怎么修**（给的是哪一项、现在的值长什么样）——
         把「一个看不懂的上游报错」变成「一句话指出代码哪一处传错了」。
         只有声明里真的要用 model 的平台才校验：TTS 那一族有的不收这个字段，
         对它们传什么都不该因此报错。 */
      const usesModel = Object.values(spec.body || {}).includes('model')
        || Object.values(spec.nest || {}).some(pairs => (pairs || []).some(x => (Array.isArray(x) ? x[1] : x) === 'model'))
        || /\{\{\s*model\s*\}\}/.test(String(spec.template || ''));
      if (usesModel) {
        if (typeof f.model !== 'string' || !f.model.trim()) {
          const got = f.model === undefined ? 'undefined（压根没传）'
            : f.model === null ? 'null'
              : (typeof f.model === 'object' ? '一个对象' + (f.model.id ? '（里面那个 id 是「' + f.model.id + '」，看起来该传的是它）' : '（它身上连 id 都没有）') : typeof f.model + '：' + String(f.model));
          throw new Error('提交给「' + ((prov && (prov.displayName || prov.name)) || prov.id) + '」的 model 要是「型号 id 字符串」，'
            + '现在拿到的是 ' + got + '。这一项由页面点明 —— 页面里「选中的模型」是对象，'
            + '传之前要取它的 `.id`（型号 id 长这样：' + ((prov && prov.models && prov.models[0] && prov.models[0].id) || 'xxx/yyy') + '）');
        }
      }
      const std = { model: f.model, prompt: f.prompt, tier: f.tier, duration: f.duration, res: f.res,
        ar: f.ar, quality: f.quality, count: f.count, format: f.format,
        /* size = 「宽x高」那一类画幅参数（SiliconFlow 的 image_size、OpenAI 兼容的 size）。
           与 ar（比例写法）是两种东西：平台在 create.body 里把 size 映射到自己的字段名即可，
           页面不按平台 id 分支。 */
        size: f.size,
        /* creation_intent = 「这一次要的是什么形状的请求」（VGENV 的动作换人是 person_replacement）。
           它和 mode 一样是**请求形状**而不是开关，但它**是一个真的上游字段**（要进提交体），
           所以走 body 映射；mode 不是字段（平台按送上来的素材自己推断），它只当声明的上下文，
           写在 f.shape 里、不进提交体 —— 这一家「未知字段会被拒绝」，多塞一个 mode 就是 400。 */
        creation_intent: f.creation_intent };
      const shape = f.shape || {};
      /* `create.modelSendMap`（VGENV）：清单与界面用简形 id（base/cinematic/origin），
         但 create 端点只收「厂牌/型号」完整形 —— 提交这一刻按声明换形，其它一切（型号下拉、
         任务匹配、历史、估价请求）仍用简形。值不在表里就原样发（用户自己填的完整形、
         以及平台哪天把简形也收了的情形，都不需要改页面）。 */
      if (spec.modelSendMap && typeof std.model === 'string' && spec.modelSendMap[std.model]) {
        std.model = spec.modelSendMap[std.model];
      }
      /* `create.promptLimits`：提交前把 prompt 的长度问题拦在本地并说清原因。
         上游这一族校验会把多条失败原因拼成一句英文（"model must match … ,prompt must be a string
         of 5–30000 characters; person replacement accepts …"），用户既看不懂也不知道改哪里。
         形状按 creation_intent 分档：动作换人允许省略（空串本来就不进提交体）或 0–2000 字。
         上下限与措辞都走 `window.CharLimits` 那一份 —— 页面闸门与这里必须是同一句话（以前这里
         自己拼第四套，于是界面上没有的措辞会在提交那一刻冒出来）。 */
      if (spec.promptLimits) {
        const b = window.CharLimits.prompt(spec.promptLimits, std.creation_intent);
        const p = std.prompt == null ? '' : String(std.prompt);
        const who = (prov && (prov.displayName || prov.name)) || '该平台';
        const bad = (p || !b.omitted) ? window.CharLimits.why(p, b, { who, noun: '提示词' }) : '';
        if (bad) throw new Error(bad);
      }
      /* ---------- 提交体第二道闸：取值要落在型号能力声明的集合里 ----------
         能力清单过期（平台撤了一个分辨率 / 格式）或哪一处把越界值递进来时，
         以前请求照发、由平台回 400 —— 报错与用户做的事毫无关系，本地没有一句人话。
         清单不存在（没拉到能力 / 自填型号没写 options）就跳过：判据缺数据不等于越界。
         值都来自按同一份声明画出来的下拉，正常路径不会碰到这一段。 */
      const mdl = (prov && Array.isArray(prov.models) && f.model) ? prov.models.find(x => x && x.id === f.model) : null;
      const opts = (mdl && mdl.options) || null;
      if (opts) {
        const who = (prov && (prov.displayName || prov.name)) || '该平台';
        const hasVal = v => v != null && v !== '';         // 空值本来就不进提交体，不参与校验
        const inSet = (v, list) => list.map(String).includes(String(v));
        const notInList = (label, v, list) => {
          throw new Error('提交给「' + who + '」的' + label + '（' + v + '）不在型号「' + f.model + '」声明的取值里：'
            + '允许 ' + list.join(' / ') + '。能力清单可能过期 —— 到设置页这一家重新「获取型号列表」，或检查这一项的来源。');
        };
        if (hasVal(f.count) && opts.max_outputs > 0 && !(Number(f.count) >= 1 && Number(f.count) <= opts.max_outputs)) {
          throw new Error('提交给「' + who + '」的张数（' + f.count + '）超出型号「' + f.model + '」声明的范围：一次最多 ' + opts.max_outputs + ' 张。');
        }
        if (hasVal(f.format) && Array.isArray(opts.output_formats) && opts.output_formats.length && !inSet(f.format, opts.output_formats)) notInList('输出格式', f.format, opts.output_formats);
        if (hasVal(f.res) && Array.isArray(opts.resolutions) && opts.resolutions.length && !inSet(f.res, opts.resolutions)) notInList('分辨率', f.res, opts.resolutions);
        if (hasVal(f.size) && Array.isArray(opts.sizes) && opts.sizes.length && !inSet(f.size, opts.sizes)) notInList('尺寸', f.size, opts.sizes);
        if (hasVal(f.tier) && Array.isArray(opts.tiers) && opts.tiers.length && !inSet(f.tier, opts.tiers)) notInList('画质档', f.tier, opts.tiers);
        if (hasVal(f.quality) && Array.isArray(opts.qualities) && opts.qualities.length && !inSet(f.quality, opts.qualities)) notInList('画质', f.quality, opts.qualities);
        if (hasVal(f.ar) && Array.isArray(opts.aspect_ratios) && opts.aspect_ratios.length && !inSet(f.ar, opts.aspect_ratios)) notInList('画幅比例', f.ar, opts.aspect_ratios);
        if (hasVal(f.duration) && Array.isArray(opts.durations) && opts.durations.length) {
          const a = Number(opts.durations[0]), b2 = Number(opts.durations[opts.durations.length - 1]);
          const ok = (opts.durations.length === 2 && !isNaN(a) && !isNaN(b2))
            ? (Number(f.duration) >= Math.min(a, b2) && Number(f.duration) <= Math.max(a, b2))
            : opts.durations.some(d => Number(d) === Number(f.duration));
          if (!ok) notInList('时长', f.duration, opts.durations);
        }
      }
      const body = {};
      Object.entries(spec.body || {}).forEach(([k2, src]) => {
        const v = std[src];
        if (v !== undefined && v !== null && v !== '') body[k2] = v;
      });
      Object.assign(body, spec.constants || {});
      Object.entries(spec.nest || {}).forEach(([parent, pairs]) => {
        const o = {};
        (pairs || []).forEach(pair => {
          // 声明写法：[上游字段名, 标准字段名]；也兼容直接写 [字段名]（同名）
          const up = Array.isArray(pair) ? pair[0] : pair;
          const from = Array.isArray(pair) ? (pair[1] || pair[0]) : pair;
          const v = std[from];
          if (v !== undefined && v !== null && v !== '') o[up] = v;
        });
        if (Object.keys(o).length) body[parent] = { ...(body[parent] || {}), ...o };
      });
      /* 泛型参数：页面把「上游字段名 → 值」原样交过来（如能力接口声明的 generate_audio）。
         放进 registry 声明的那个嵌套对象里（SparkCine 是 parameters），没有嵌套就放顶层。
         这样平台声明了新的参数，页面不用改、registry 也不用加映射。
         registry 的 create.topBools 声明过的字段走**顶层**（如 optimize_prompt），
         没声明的照旧进嵌套对象 —— 两类字段不能混，混了平台会拒。 */
      if (f.params && typeof f.params === 'object') {
        const tops = (spec.topBools || {});
        const shps = (spec.shapeFields || {});
        /* 平台配音（拾帧 h3_ref2v）：开关与「声音原话」两个界面字段不按泛型落位发
           （发 true / 裸字符串平台都不认），在下面 inputEntries 之后按声明折算 ——
           这里先把它们从泛型那一批里摘掉。 */
        const vd = spec.voiceDub || null;
        /* 判「这一项存不存在」的上下文只有一份：形状（mode + creation_intent）+ **这一次的那一行能力**。
           `caps` 由页面按 Capabilities.shapeState 现算递进来 —— 不递的话
           声明了 `need:'caps.xxx'` 的开关会被判成「不提供」，界面已经把开关画出来了、
           提交体却把它漏掉（两边各判一半，比都不判更难查）。 */
        const sctx = { mode: shape.mode, intent: std.creation_intent, caps: shape.caps || null, model: std.model };
        /* `mode` 是**界面上的「输入模式」名**，不是任何一个平台的请求字段（VGENV 明确说
           「未知字段会被拒绝」，而它的请求字段表里没有 mode —— 它按送上来的素材自己推断）。
           它只当声明的上下文用（见上面 f.shape），所以在这里从「原样发给上游」那一批里摘掉。
           哪一家真的收 mode 字段，就在 create.body / nest 里点名映射，不靠这一条兜底。
           空串同样不发：`shapeFields` 里「不超分」「不设种子」交给界面的就是空值，
           而这一家「未知字段会被拒」——发 `upscale:""` 比不发更糟（与上面 body 映射同一口径）。 */
        const keys = Object.keys(f.params).filter(k => k !== 'mode'
          && !(vd && (k === vd.toggle || k === vd.text))
          && f.params[k] !== undefined && f.params[k] !== null && f.params[k] !== '');
        if (keys.length) {
          const rest = [], o = {};
          keys.forEach(k => {
            if (Object.prototype.hasOwnProperty.call(tops, k)) {
              /* 这一次请求的形状（页面从 Capabilities.combo 原样递到 f.shape）
                 可能让某个开关**根本不存在**：VGENV 的动作换人由平台自动分析素材，
                 显式发 {mode:'raw'} 会被拒（422 PERSON_REPLACEMENT_ANALYSIS_REQUIRED）。
                 所以隐藏的那一项一个字都不发，让它回到平台默认 —— 比发一个会被拒的值诚实。 */
              if (!window.Capabilities.fieldState(tops[k], sctx).hidden) body[k] = topBoolValue(tops[k], f.params[k]);
            } else if (Object.prototype.hasOwnProperty.call(shps, k)) {
              /* 顶层非布尔字段同样按声明过滤：`only.when` 不成立（动作起点发到普通生成 = 422）、
                 或 `from:'caps.xxx'` 那一行没给这个值，都一个字不发。
                 值本身不转换 —— 页面按 kind 交过来的就是数或字符串，这里再兜一份等于第二份口径。
                 `to`（拾帧 seed → params）：声明了落点的写进那个嵌套对象里，没声明才落 body 顶层。 */
              if (window.Capabilities.shapeFieldState(shps[k], sctx.caps, sctx).shown) {
                const dest = shps[k].to;
                if (dest) body[dest] = { ...(body[dest] || {}), [k]: f.params[k] };
                else body[k] = f.params[k];
              }
            } else rest.push(k);
          });
          if (rest.length) {
            const parent = Object.keys(spec.nest || {})[0];
            if (parent) { rest.forEach(k => o[k] = f.params[k]); body[parent] = { ...(body[parent] || {}), ...o }; }
            else rest.forEach(k => body[k] = f.params[k]);
          }
        }
      }
      /* 素材输入：完全按 registry 的 inputTemplates 拼成平台要的形状。
         entries = [{ role, url?, assetId? }]（url = DataURL/公网地址，assetId = 已上传的资产）。
         没声明模板的 role 不进提交体 —— 界面早就按同一份声明拦住了（Capabilities 的槽位/互斥判断），
         走到这里还拿不到模板只可能是注册表漏写，要补的是声明，不是在代码里猜一个形状。 */
      if (Array.isArray(f.inputEntries) && f.inputEntries.length) {
        const tpls = (spec.inputTemplates) || null;
        const groups = new Map();     // to → { many, tmpl, items:[] }
        /* `inputOrder`：平台按素材**种类**先后编号（拾帧 input_uris：图 → 视频 → 音频），
           而工作台槽位的自然次序是 图/视频/音频/首帧/尾帧 —— 首尾帧会排在音频之后。
           同一落点（input_uris）的 items 顺序就是这里的遍历顺序，所以按声明的种类序重排一遍；
           没声明就维持页面递来的原序（其它平台一字不变）。同类内部保持页面次序（稳定）。 */
        const inputOrder = Array.isArray(spec.inputOrder) ? spec.inputOrder : null;
        const entries = inputOrder ? f.inputEntries.slice().sort((a, b) => {
          const ia = inputOrder.indexOf(a.role), ib = inputOrder.indexOf(b.role);
          return (ia < 0 ? inputOrder.length : ia) - (ib < 0 ? inputOrder.length : ib);
        }) : f.inputEntries;
        entries.forEach(en => {
          const t = (tpls && (tpls[en.role] || tpls.__default)) || null;
          if (!t) return;
          /* **占位项**（`en.placeholder`）：发送前的预览用。
             真正发送时需要上传的槽位（`needsUpload`）在提交那一刻才把字节传到平台 ——
             预览绝不能触发那次上传（那会占平台配额、真花时间），所以预览里这一项
             交的是一句占位说明（`en.placeholder` 里的文字），形状与真发时完全一致。
             两处都必须走同一份 `fill` —— 预览与实发的请求体形状要一样，
             只有那一个值从资产号换成了占位说明。 */
          const ph = en.placeholder ? String(en.placeholder) : '';
          const fill = v => {
            if (typeof v === 'string') return v.replace(/\$url/g, en.url || '').replace(/\$assetId/g, en.assetId || ph).replace(/\$role/g, en.role || '');
            if (Array.isArray(v)) return v.map(fill);
            if (v && typeof v === 'object') { const o = {}; Object.entries(v).forEach(([k2, v2]) => o[k2] = fill(v2)); return o; }
            return v;
          };
          if (!groups.has(t.to)) groups.set(t.to, { many: !!t.many, tmpl: t.tmpl, items: [] });
          else if (t.many) groups.get(t.to).many = true;   // 同一个落点上多个模板：只要有一个是 many，落点就得是数组
          groups.get(t.to).items.push(fill(t.tmpl));
        });
        groups.forEach((g, to) => { if (g.items.length) body[to] = g.many ? g.items : g.items[0]; });
        /* 「文本项」：有些平台把提示词放在一个**多模态数组**里而不是平铺字段
           （MiniMax v2 的 content[] 第一项必须是 {type:'text', text:提示词}，
           v1 是平铺 prompt、v2 不是 —— 两种形状不能混）。
           声明 `create.textItem: { to:'content', key:'prompt', type:'text' }` 即启用；
           它排在最前面（上游要求 text 项在前），且提示词为空时整项省略。 */
        const ti = spec.textItem;
        if (ti && f.prompt != null && String(f.prompt).trim() !== '') {
          const arr = Array.isArray(body[ti.to]) ? body[ti.to] : (body[ti.to] ? [body[ti.to]] : []);
          const item = { type: ti.type || 'text' };
          item.text = String(f.prompt);
          body[ti.to] = [item].concat(arr);
        }
        /* 平台配音折算（create.voiceDub，拾帧 h3_ref2v 的 voice_audio / voice_texts）：
           开关开 → params.voice_audio = [1..N]（N = 这次传了几段参考音频，编号按种类各数各的）；
           填了「声音原话」→ params.voice_texts = {"1": 原话}。没传音频时两个字段都不发 ——
           平台对没有音频还带配音参数的单会直接拒。 */
        const dub = spec.voiceDub;
        if (dub) {
          const pv = (f.params && typeof f.params === 'object') ? f.params : {};
          const audios = (Array.isArray(f.inputEntries) ? f.inputEntries : [])
            .filter(en => en && en.role === dub.role);
          if (audios.length) {
            const dest = dub.to || 'params';
            const on = pv[dub.toggle] === true || pv[dub.toggle] === 1 || pv[dub.toggle] === '1';
            const txt = String(pv[dub.text] == null ? '' : pv[dub.text]).trim();
            if (on) body[dest] = { ...(body[dest] || {}), [dub.target]: audios.map((x, i) => i + 1) };
            if (txt && dub.textsTarget) body[dest] = { ...(body[dest] || {}), [dub.textsTarget]: { '1': txt } };
          }
        }
      }
      /* 页面显式指定 note 时才带（如导演台写镜头名），而且**只有声明了收这一项的平台才带**
         （registry 的 `create.acceptsNote`）：VGENV 那一族「未知字段会被拒绝」，
         不分声明就发等于给一个必然被拒的请求多塞一个字段 —— 报错还指着不相干的那一句。
         **不要**退回到 `spec.note` 的**值** —— 那是注册表里给界面看的说明文字（如「视频生成」），
         发给上游既没有意义，又把本项目的内部措辞漏给了平台。 */
      if (f.note && spec.acceptsNote) body.note = String(f.note).slice(0, 200);
      if (Array.isArray(f.inputs) && f.inputs.length) body.inputs = f.inputs;
      if (f.extra && typeof f.extra === 'object') Object.assign(body, f.extra);   // 平台特有的输入字段（参考图/首尾帧等）
      /* 尺寸预设落点（create.sizeFields + model.options.sizePresets，拾帧 h3image_* 那一族）：
         界面选的是「2K + 9:16」这样的档，平台收 width/height。查表换算只走 Api.sizePreset 一份
         （报价那一支也调它），这里把结果写进声明点名的 parent（默认 params）；
         没命中预设或没声明就不写 —— 自由宽高那族（zimage）用 sizes 原值，不进这一段。 */
      const sizeFields = spec.sizeFields;
      if (sizeFields && mdl) {
        const px = this.sizePreset(mdl, f[sizeFields.tierFrom || 'tier'], f[sizeFields.arFrom || 'ar']);
        if (px) {
          const parent = sizeFields.parent || '';
          const wf = sizeFields.widthField || 'width', hf = sizeFields.heightField || 'height';
          if (parent) body[parent] = { ...(body[parent] || {}), [wf]: px.width, [hf]: px.height };
          else { body[wf] = px.width; body[hf] = px.height; }
        }
      }
      return body;
    },
    /* 某个 role 的输入模板（registry 的 create.inputTemplates 声明）：
       返回 { to, many, tmpl, needsUpload }；没声明就退回 __default，再没有就返回 null（调用方按老写法处理）。 */
    inputTemplate(prov, role) {
      const t = (prov && prov.create && prov.create.inputTemplates) || null;
      if (!t) return null;
      return t[role] || t.__default || null;
    },
    /* 尺寸预设：档(tier) × 比例(ar) → 像素（拾帧 h3image_* 那一族）。
       表声明在 model.options.sizePresets（[{tier,ar,width,height}, …]），create.sizeFields 说落点。
       页面给用户的是「2K + 9:16」这种档位，平台收的是 width/height —— 换算只在这一处，
       提交体（createBody）与报价（AssetLib.estimateCost 的 quote 分支）共用同一份，
       两边各算一次迟早漂（报价按一套尺寸、下单按另一套）。找不到就返回 null，不猜像素。 */
    sizePreset(model, tier, ar) {
      const list = (model && model.options && model.options.sizePresets) || [];
      if (!Array.isArray(list) || !list.length) return null;
      const hit = list.find(x => x && String(x.tier) === String(tier) && String(x.ar) === String(ar))
        || list.find(x => x && !x.tier && String(x.ar) === String(ar));
      return hit && hit.width && hit.height ? { width: hit.width, height: hit.height } : null;
    },

    /* 请求体模板：把 {{字段}} 替换成实际值；值为空则整项省略（如没有风格描述就不发那条 message） */
    renderTemplate(tpl, vars) {
      const sub = s => String(s).replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] == null ? '' : String(vars[k])));
      const walk = v => {
        if (typeof v === 'string') return sub(v);
        if (Array.isArray(v)) {
          return v.map(walk).filter(x => {
            if (x === '') return false;
            if (x && x.__drop) return false;
            if (x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === 0) return false;
            return true;
          });
        }
        if (v && typeof v === 'object') {
          const o = {};
          let dropped = false;
          Object.entries(v).forEach(([k, v2]) => {
            const w = walk(v2);
            if (w === '') { dropped = true; return; }                                   // 空占位 → 省略该项
            if (w && typeof w === 'object' && !Array.isArray(w) && !Object.keys(w).length) { dropped = true; return; }
            o[k] = w;
          });
          // 消息类对象（带 content）内容被删空时，整条省略（例如没有风格描述就不发 user 消息）
          if (dropped && Object.prototype.hasOwnProperty.call(v, 'content') && o.content === undefined) return { __drop: true };
          return o;
        }
        return v;
      };
      return walk(tpl);
    },
    /* **提交体的唯一拼装处**：模板那一族走 `renderTemplate`，其余走 `createBody`，
       模板族的 `topBools` 补顶层也在这一段里。
       抽出来是为了让「发送前的预览」与「真的发出去」**走同一段代码** ——
       两边各拼一次的话，预览里显示的体与真发的体迟早会不一样，
       而那正是这个功能唯一的价值所在（用户靠它确认「实际发出的提示词和配置是怎样的」）。
       所以：**任何新增的拼体分支都写在这里，不要在 preview() 里另抄一份。 */
    buildBody(prov, fields) {
      const f = fields || {};
      const spec = (prov && prov.create) || {};
      const body = spec.template ? this.renderTemplate(spec.template, f) : this.createBody(prov, f);
      /* 模板那一族的提交体只认识模板里写过 `{{…}}` 的那些键，而 `create.topBools` 说的是
         「这一项在**顶层**」—— 声明了却没写进模板，界面照样按声明把开关画出来（导演台那一块与
         工作台那三排都读这一份声明），用户勾了、发出去却没有那一项，等于承诺了一件没做的事。
         所以调用方真的递了值就按声明摆到顶层；body/nest 那一族不经过这里（createBody 已经放对位置）。 */
      if (spec.template && body && typeof body === 'object' && !Array.isArray(body)) {
        const sctxB = { mode: (f.shape && f.shape.mode) || '', intent: f.creation_intent, caps: (f.shape && f.shape.caps) || null };
        Object.keys(spec.topBools || {}).forEach(k => {
          if (!(k in body) && f && Object.prototype.hasOwnProperty.call(f, k)) {
            /* 与 createBody 那一支同一道闸：声明了 hide.when 的开关在「这一次的形状」里被藏掉时
               一个字都不发 —— 显式发就被 422 的平台（VGENV 那一族）躲不开这一刀。
               capabilities 没就绪时照旧发（判据缺数据不等于该静默）。 */
            const st = (window.Capabilities && window.Capabilities.fieldState)
              ? window.Capabilities.fieldState(spec.topBools[k], sctxB) : null;
            if (!(st && st.hidden)) body[k] = !!f[k];
          }
        });
      }
      return body;
    },
    /* **发送前的 dry-run**：算出「这一次将要发出去的请求体」，**一个网络请求都不发**。
       这是「原始请求」从「发出去之后回看」改成「发送前就能看」的那一处实现。
       三条生成路径（导演台 `Api.request` + `Api.createBody`、工作台三型、画布 `Api.create`）
       本来就都走 `buildBody` 的同源逻辑，所以预览与实发不会走岔。

       素材槽位在预览里用**占位符**：`fields.inputEntries` 里带 `placeholder` 的项
       （`createBody` 那一段会把 `$assetId` 换成占位说明）——
       真正需要上传的槽位在提交那一刻才把字节传到平台，预览绝不能触发那次上传。

       返回 { method, path, body }：`body` 已经过 `snapOf` 压成可展示形状
       （dataURL → 摘要、不含 headers / 密钥）。算不出来时抛错（原因照实说，
       不返回一个空 JSON 让人以为「这次没有请求体」）。 */
    preview(prov, endpoint, fields) {
      const spec = (prov && prov.create) || {};
      const body = this.buildBody(prov, fields);
      const ep = endpoint || spec.endpoint || 'create';
      let path = '';
      try { path = String(this.url(prov, ep)).replace(/^https?:\/\/[^/]+/i, ''); }
      catch (e) { path = String((prov && prov.relay) || '') + (spec.endpoints && spec.endpoints[ep] || ''); }
      return { method: 'POST', path: path, body: this.snapOf(body), at: Date.now() };
    },
    async create(prov, fields) {
      const spec = (prov && prov.create) || {};
      const body = this.buildBody(prov, fields);
      /* 归档交给 request 那一处统一做（以前这里又存一份：同一条任务落两个归档文件、
         还各自起一次 AI 标题）。这里只负责把「界面上真正输入的文字」传下去：
         语音那种请求体里没有 prompt 字段的，靠 fields.text 也能归档到。 */
      const log = fields.log === false ? false : {
        ...(fields.log && typeof fields.log === 'object' ? fields.log : {}),
        prompt: (fields.log && fields.log.prompt) || fields.prompt || fields.text || body.prompt || '',
      };
      return await this.request(prov, spec.endpoint || 'create', { method: 'POST', body, log });
    },
  };
}
