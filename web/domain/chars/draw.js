/* 素材库 · 出图流水线（预览图 / 角色资产图），门面装配见 ../chars.js。 */
export function createCharsDraw(S) {
  const { FACE_CAP, candN, clamp, episodeKindOf, esc, isPropItem, libKindOf, mergeCands } = S;
  const round2 = n => Math.round(n * 100) / 100;
  /* 占位符填充：{xxx} → 值。用户在设置页里把某条挪走或删掉都不会炸（对不上就不替换）。
     **实现在公共层 `window.TplVars.fill`**（Skill 正文里的变量占位符只有那一份填法）——
     这里只留一个薄壳，免得这一处与公共层各写一份正则、规则迟早对不上。 */
  function fillTpl(tpl, vals) {
    return (window.TplVars && TplVars.fill) ? TplVars.fill(tpl, vals)
      : String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => (vals[k] == null ? m : String(vals[k])));
  }

  /* ---------- 6.2 画脸 / 画角色资产 / 画场景图 ----------
     生图与语音的型号也和视频一样：**跨平台列全、按 provId/modelId 认用户选的那一个**。
     以前只取 `(providers||[]).filter(kind)[0]`，等于「谁在注册表里排前面就用谁」，
     界面上那两个下拉选了也不生效。 */
  function provModels(REG, kind) {
    /* Api.pickable：设置页勾掉「暂时不用」的那一家不出现在型号下拉里
       （拍短剧的生图 / 语音 / 视频三个入口都走这一句） */
    return Api.pickable(((REG && REG.providers) || [])
      .filter(p => p.kind === kind && (p.models || []).length))
      .flatMap(p => (p.models || []).map(m => ({
        prov: p, model: m, key: (p.id || p.keyId) + '/' + (m.id || m.name),
      })));
  }
  /* 型号按平台分组（界面上是二级菜单：组头 = 平台显示名，选项文字 = 平台那边真正的调用名，
     友好名放 title）。以前选项文字是「MiMo 语音合成 · MiMo TTS（音色设计）」一整串 ——
     把「怎么定音色」写进了名字里，看着像型号自己带的说明，也和视频台/导演台不一致。 */
  function modelGroups(REG, kind, mode) {
    const out = [];
    for (const x of provModels(REG, kind)) {
      if (mode && !(x.model.modes || []).includes(mode)) continue;
      const pk = String(x.prov.id || x.prov.keyId || '');
      let g = out.find(v => v.pk === pk);
      if (!g) { g = { pk: pk, label: String(x.prov.displayName || x.prov.name || x.prov.id || ''), items: [] }; out.push(g); }
      g.items.push({ key: x.key, id: String(x.model.id || x.model.name || ''), name: String(x.model.name || x.model.id || '') });
    }
    return out;
  }
  /* 一个完整的 <select>（含分组），值仍是 provId/modelId —— 跨平台选型号靠这个键，
     只写型号名会在两家都有同名型号时打到别家去。 */
  function modelSelectHTML(REG, o) {
    o = o || {};
    const groups = modelGroups(REG, o.kind, o.mode);
    if (!groups.length) return '<span class="hint">' + esc(o.emptyText || '注册表里没有这一类平台') + '</span>';
    const cur = String(o.value || '');
    return '<select id="' + esc(o.id || '') + '">' + groups.map(g =>
      '<optgroup label="' + esc(g.label) + '">' + g.items.map(it =>
        '<option value="' + esc(it.key) + '"' + (it.key === cur ? ' selected' : '')
        + ' title="' + esc(it.name) + '">' + esc(it.id) + '</option>').join('') + '</optgroup>').join('') + '</select>';
  }
  /* 取用户选中的那一个（key = provId/modelId）；没选、或选的那个已经不在了 → 退回**声明了这个 mode** 的第一个 */
  function pickProvModel(REG, kind, key, mode) {
    const all = provModels(REG, kind);
    if (!all.length) return null;
    const hit = key ? all.find(x => x.key === key) : null;
    if (hit && (!mode || (hit.model.modes || []).includes(mode))) return hit;
    const byMode = mode ? all.filter(x => (x.model.modes || []).includes(mode)) : all;
    return byMode[0] || hit || all[0];
  }
  /* ---------- 文字 AI 熔断：润色这条路问不通时，别再每次都白等一次超时 ----------
     提示词润色（`imagePrompt` / `videoPrompt`）天生带一份 `plain` 兜底 —— 文字 AI 挂了只是
     「少润色一次」，图照样出得来。但兜底发生在**问不通之后**：从前的顺序是每出一张图、每拍一段都
     先等满一次超时。一部 7 段的剧（1 角色 + 1 场景 + 7 段开头画面）就是 9 次 × 60 秒 ≈ 9 分钟
     纯等待 —— 而图片 / 视频 / 语音三家的密钥是好的，卡住的不是生成，是润色。
     所以连续问不通 `AI_BAD_MAX` 次就断开一段时间，期间**直接**走兜底不再问；成功一次立刻复位。
     判据只有 `aiOk()` 这一份，两个提示词函数都问它（页面不许自己数失败次数）。
     刻意不做进 `TextAI`：它只影响这一份画预览图的流程。另外各页的 AI 动作（定音色 / 拆镜头）**没有**
     兜底 —— 它们问不通就该当场报错，不该被这一处的熔断顺手关掉。 */
  const AI_BAD_MAX = 2;                 // 连续问不通几次就断开
  const AI_OFF_MS = 5 * 60 * 1000;      // 断开多久（页面照实告诉用户还要等多久）
  let aiBad = 0, aiOffUntil = 0;
  function aiOk() { return Date.now() >= aiOffUntil; }
  function aiMarkOk() { aiBad = 0; aiOffUntil = 0; }
  function aiMarkBad() { if (++aiBad >= AI_BAD_MAX) aiOffUntil = Date.now() + AI_OFF_MS; }

  /* 图片 AI 的提示词：设定（外貌 / 环境）→ 文字 AI 按设置页那条指令写成高质量提示词 → 图片 AI 出图。
     指令默认文本在 text-ai.js 的 TextAI.DEF.char_image，设置页能改；这里只填当次的占位符。
     文字 AI 没配或失败就退回用设定原文 —— 那是「少润色一次」，不是「什么都做不了」。 */
  async function imagePrompt(REG, vals) {
    const tpl = TextAI.prompt('char_image');
    const plain = vals.look + '。' + vals.what + '。画幅 ' + vals.ar + '，无文字、无水印。';
    if (!tpl || !TextAI.prov(REG)) return plain;
    /* 熔断中就不问了：再问一次的结果和上一次一样，只是又让用户等满一个超时。 */
    if (!aiOk()) return plain;
    try {
      /* 无界面宿主的后台润色：走流式收口攒全文（传输层与全站一致），失败照旧熔断回落。 */
      const one = await (window.AiStream
        ? AiStream.text(REG, fillTpl(tpl, vals), '请写出这张图的提示词。', {})
        : TextAI.chat(REG, fillTpl(tpl, vals), '请写出这张图的提示词。', {}));
      aiMarkOk();
      const t = String(one || '').trim().replace(/^["'「]|["'」]$/g, '');
      return t.length >= 8 ? t : plain;
    } catch (e) { aiMarkBad(); return plain; }
  }
  /* 整集画风取向：入口页不再让人选（`opts.style` 留空），所以取文字 AI 为第一段定的那一句话。
     画脸/画场景时需要一个贯穿全片的调子，否则「认角色」画出来的是写实、拍出来是动漫。 */
  function episodeStyle(drama) {
    return (drama && drama.opts && drama.opts.style) || ((drama && drama.shots && drama.shots[0]) || {}).style || '';
  }
  /* ---------- 预览图 → 三视图：两种素材类型共用一条生成顺序 ----------
     「预览图」是这一位/这一个场景的**样子凭据**：卡片缩略图，也是生图与生视频认脸、认景的锚点。
     以前三视图只吃文字描述，于是「三视图里的人」和「预览图里的人」是两张脸 ——
     现在预览图先出，三视图把预览图当 reference_image 一起发；型号没这个槽位时照实说明（不假装一致）。 */
  /* 「预览图」这一个概念在三种对象上的字段名不同（库条目与剧侧角色用 face，剧侧场景用 img），只在这里判一次 */
  function picOf(x) { return (x && (x.face || x.img)) || ''; }
  /* 「认人最准的那一张」：身份锚点优先，否则退回预览图。
     出图、出角色资产、导演台取参考图**只许**读这一处 —— 与显示用的 `picOf` 分开：
     卡片上可以摆一张更好看的，而送去当参考的必须是用户指定的那张正脸。 */
  function refPicOf(x) { return (x && (x.anchor || x.face || x.img)) || ''; }
  /* 写预览图。**只有一个入口**（素材库页与导演台都走它），所以这里顺手投一个事件：
「这条素材现在有图了」—— 导演台靠它把拆分镜写下的 `@待建:名字` 占位符换成真名，
     并把那张图补进引用它的镜头（=「生成完自动显示图片」那一条）。
     用普通事件而不是 `window.__*` 钩子：后者是跨脚本层的私有通道，
     G8 判据数着它们，新增一枚要登记理由 —— 这里不需要那种特权。 */
  function setPic(x, src) {
    if (x && 'face' in x) x.face = src; else x.img = src;
    try {
      window.dispatchEvent(new CustomEvent('wb:char-pic', { detail: { item: x, src: src } }));
    } catch (e) { /* 投不出去不影响写图 */ }
    return src;
  }
  function descOf(x) { return (x && (x.look || x.desc || x.bio)) || ''; }
  function isSceneItem(x) { return libKindOf(x) === 'scene' || episodeKindOf(x) === 'scene'; }
  /* 这个型号有没有「参考图」槽位、能收几张 —— 只问能力声明，不按平台名猜 */
  function refImageRule(model) {
    try {
      const r = window.Capabilities && Capabilities.rule(model, 'reference_image');
      return r && Number(r.max) > 0 ? r : null;
    } catch (e) { return null; }
  }
  /* 本机那张预览图 → 这个平台这个槽位认的输入条目（要不要先上传由 registry 的 inputTemplates 决定）。
     拿不到就返回 null：这一张退回「只按文字重画」，并把原因写进 notes 让人看得见。 */
  async function refEntryFor(v, src, name) {
    if (!src) return null;
    try { return await AssetTransfer.entryFor(v.prov, 'reference_image', src, { name: name || '预览图' }); }
    catch (e) { return { err: errText(e)}; }
  }
  /* ---------- 候选之间要有差异：一次出 N 张 = N 条**不同的**提示词 ----------
     以前是「一条提示词 + count:N」：同一条提示词下出的 N 张，长相与构图高度相似，
     于是「出 3 张让你挑」挑出来的是同一张的三个抖动 —— 钱按 3 张付，挑的却不是三个方向。
     现在改成 **N 次单张请求、每次换一条差异轴**。钱不变（还是 N 张），变的是「彼此像不像」。 */
  /* 差异轴按对象分三种。角色的基准是**正面白底证件照**（见下面 baseWhat），
     所以差异只在合规范围内动：背景远近、表情、留白。
     **刻意不放「换角度/换发型/换服装」这类轴** —— 脸就是后面认脸与三视图的锚点，
     轴一动就等于把人选好的那一张预览图作废（挑中了谁，另一几张却是另一个人）。 */
  const CAND_VAR = {
    char: [
      '胸部以上构图，表情平静自然，肩线端正',
      '胸像构图，面带轻微自然微笑，嘴角微微上扬',
      '略近的胸像构图，五官在画面中占比更大，细节更清晰',
      '肩部以上构图，头部居中，四周留白均衡',
      '胸部以上构图，表情沉稳严肃，双唇自然闭合',
      '胸像构图，双眼平视镜头，头部略微前倾，颈肩线条清晰',
    ],
    scene: [
      '清晨侧光，光线低角度斜射，空气清冷，影子较长',
      '正午顶光，影子短而硬，色彩明亮通透',
      '黄昏暖光，光线压得很低，空间层次被拉长',
      '阴天散射光，明暗对比柔和，色调偏冷灰',
      '夜晚，以人工光源为主，局部暖色点缀，远景压暗',
      '雨后，地面有积水反光，天空云层较厚',
    ],
    prop: [
      '正侧 45 度视角，柔和均匀布光，形制与材质都看得清',
      '正对镜头的平视视角，背景纯净，轮廓完整',
      '略俯视视角，突出顶部轮廓与表面质感',
      '正面视角，偏向表现材质纹理与做工细节',
      '正侧视角，用轮廓光把边缘勾出来，形状从背景里分开',
      '略仰视视角，物品显得更挺立，底座与支撑看得清',
    ],
  };
  /* 第 n 张该配哪条差异轴。按 `item.candTurn` 轮转：连点两次「出 N 张」拿到的是**下一批**轴，
     而不是把同一批重画一遍（那等于让用户花两次钱挑同一组图）。 */
  function candVarOf(item, n) {
    const bank = CAND_VAR[isPropItem(item) ? 'prop' : isSceneItem(item) ? 'scene' : 'char'];
    if (!bank || !bank.length) return '';
    const turn = Number(item.candTurn || 0), i = Number(n) || 0;
    return bank[(((turn + i) % bank.length) + bank.length) % bank.length];
  }
  /* 出预览图：角色 = 正面白底证件照，场景 = 无人物的空镜，道具 = 单件物品陈列。
     三种类型以前只有前两种各写一份；现在这一份里按类型取 `what` 与画幅，改画风只改一处。
     `o.count` = 一次出几张候选 —— **上限看这个生图型号声明的 `max_outputs`**（不在这里写死）。
     2026-10 起两页都只传 `count: 1`（多张候选那一排已下掉），但 `count` 这个口仍然留着：
     `o.replace` 与候选合并是数据层的事，页面只是不再摆那一排。
     返回实际出好的张数（型号只支持 1 张时就回 1，界面据此说「这一家一次只能出一张」）。 */
  async function drawPreview(REG, drama, item, o) {
    const v = pickProvModel(REG, 'image', drama.opts.imgModel, 'text_to_image');
    if (!v) throw new Error('没有可用的生图平台，先在设置页配好生图接口');
    /* 出几张：调用方给了 `o.count` 就照它（单张替换那颗按钮要的就是 1），
       没给就按设置里的「候选张数」再夹到这个型号声明的上限（`candCount` 那一处判据）。 */
    const total = Math.max(1, Math.min(previewCap(v.model), Number(o && o.count) || candN()));
    const scene = isSceneItem(item);
    const prop = isPropItem(item);
    const ratio = drama.opts.ratio || '9:16';
    /* 画幅：道具是单件物品，给竖幅反而浪费像素（1:1 最贴近「陈列一张图」）；
       场景跟整集画幅走（它就是这一集的取景框）；角色远景跟画幅走、近景给 1:1 定妆照。 */
    const ar = prop ? '1:1' : scene ? ratio : (ratio === '9:16' ? '9:16' : '1:1');
    /* 基准提示词。角色的那句从「正面半身，纯净浅色背景」改成**正面白底证件照**：
       预览图是后面认脸、三视图、生图与生视频的锚点，锚点越中性、背景越干净，
       视频 AI 越不容易把背景、发型、构图一起搬进每一段；「浅色背景」还会被理解成米色/灰蓝，
       白底才没有可被发挥的余地。 */
    const baseWhat = prop
      /* 道具**没有脸可照**：它的图就靠这句描述，所以「只按文字画、别加人物」这两句必须写死 ——
         生图模型很容易给一件雨伞配上一个拿着它的人，而道具是拿去当参考图的，
         参考图里带个人会让视频 AI 在每一段都凭空多出一个人。 */
      ? '这件道具的单件陈列图：只有这一件物品本身，完整入镜、居中、纯净浅色背景，不要人物、不要手、不要环境，不要加别的配件'
      : scene ? '空场景图：无人物，构图留出人物站位，' + (item.time || '') + '的光线'
        : (item.kind === 'narrator' || item.voiceOnly
          ? '这位角色的正面白底证件照（只出声也要有个形象）：纯白背景、正面平视、胸像构图、五官清晰无遮挡、表情自然'
          : '角色正面白底证件照：纯白背景、正面平视看向镜头、胸像构图、五官清晰无遮挡、头发不遮脸、均匀柔和的正面光、无多余饰品');
    const notes = [];
    const list = [];
    /* 两段式：先把 N 条提示词**一次写完**（每条换一条差异轴），再把这 N 次生图**一起发出去**。
       串着跑的话 3 张要等 3 倍时间 —— 而它们互不依赖，谁也不需要等谁。
       （第 1 步的「写提示词」是文字 AI 调用，第 2 步才是花钱的生图；两段都并行。） */
    const whatOf = i => {
      const dif = total > 1 ? candVarOf(item, i) : '';
      return dif ? (baseWhat + '；' + dif) : baseWhat;
    };
    const whats = Array.from({ length: total }, (_, i) => whatOf(i));
    /* 润色失败退回**设定原文**而不是不出图：imagePrompt 本身已有这层回退，
       这里再兜一次是因为现在 N 条并行，文字 AI 限流时挂掉的是其中几条。 */
    const prompts = await Promise.all(whats.map(w =>
      imagePrompt(REG, { what: w, name: item.name, look: descOf(item) || item.name, style: episodeStyle(drama), ar: ar })
        .catch(() => w)));
    /* 身份锚点：用户指定了「认人最准的那一张」时，重出预览图也拿它当参考 ——
       只按文字重画，同一个角色每换一次就换一张脸，而锚点存在的意义正是防止这件事。
       型号没有参考图槽位就照实说一句（不能假装用了）。 */
    let inputEntries = null;
    const anchor = String(item.anchor || '');
    if (anchor) {
      if (refImageRule(v.model)) {
        const en = await refEntryFor(v, anchor, item.name + '-身份锚点');
        if (en && en.err) notes.push('身份锚点没能发给生图 AI（' + en.err + '），这一批是按文字重画的');
        else if (en) inputEntries = [en];
      } else {
        notes.push('这个生图型号没有「参考图」槽位：这一批按文字重画');
      }
    }
    const usePrompts = inputEntries
      ? prompts.map(p => p + '。严格沿用参考图里的同一个人：脸型、五官、发型都不要变')
      : prompts;
    const type = prop ? '素材-道具' : scene ? '素材-场景' : '素材-角色定妆';
    const meta0 = prop ? { 道具: item.name, 画幅: ar } : scene ? { 场景: item.name } : { 角色: item.name, 画幅: ar };
    const settled = await Promise.allSettled(usePrompts.map((prompt, i) =>
      AiGen.image({ prov: v.prov, model: v.model, prompt: prompt, ar: ar, count: 1,
        inputEntries: inputEntries,
        /* 任务号回传给调用方落盘：切页之后这一轮 JS 就没了，但任务还在平台上跑 ——
           存下号来，下次打开这一页能把它认领回来（见 assetlib 的 AiGen.adopt）。 */
        onTask: o && o.onTask,
        log: { type: type, meta: total > 1 ? Object.assign({ 候选: (i + 1) + '/' + total }, meta0) : meta0 } })
        .then(e => (e.entries || [e]).filter(x => x && x.src))));
    /* 一张没成不打断整批，但一定要照实说「出了几张、哪几次没成」——
       默默少给一张，用户还以为是自己挑走了。全部没成才抛出去（那通常是系统性的：
       没配生图接口、没余额、全部被限流），把每一条原因都带上。 */
    settled.forEach((r, i) => {
      if (r.status === 'fulfilled') list.push(...r.value);
      else notes.push('第 ' + (i + 1) + '/' + total + ' 张没出成：' + ((r.reason && r.reason.message) || String(r.reason)));
    });
    if (total > 1) item.candTurn = Number(item.candTurn || 0) + total;
    if (!list.length) throw new Error(notes.join('；') || '一张都没出成');
    /* 候选一律攒进 faces（旧的排在后面，多的按上限裁掉）；已经选中的那张不动 ——
       重画几张不该把人选好的预览图顶掉。`o.replace` 是「AI 重出预览图」那颗按钮：
       单张替换，没有候选可挑时不换就是点了没反应。 */
    const old = (item.faces || []).slice();
    /* 每张候选连同**身份**一起存（provider + 任务号 / 资产号）：只存地址的话，
       上游签名过期之后（/getv?url=… 只管一天）库里就只剩一张「已丢失」的破图，
       页面连回源都做不到。收藏页一直在用同一份 `Api.healMedia`，这里补上同一份凭据。 */
    const merged = list.map((x, i) => ({
      src: x.src, name: '第 ' + (old.length + i + 1) + ' 张',
      provider: x.provider || '', genId: x.genId || '', assetId: x.assetId || '',
    })).concat(old);
    /* 攒到上限之后最早的几张会被裁掉 —— 那几张是真金白银出的，不能不吭声。
       裁法与读数在这里算一次，页面卡上的红字由 `genRun` 统一把 notes 画出来。 */
    const dropped = Math.max(0, merged.length - FACE_CAP);
    item.faces = merged.slice(0, FACE_CAP);
    if (dropped) notes.push('候选最多留 ' + FACE_CAP + ' 张：这次换掉了最早的 ' + dropped + ' 张');
    if (!picOf(item) || (o && o.replace)) setPic(item, list[0].src);
    const prompt = usePrompts[settled.findIndex(r => r.status === 'fulfilled' && r.value.length)];
    return { src: list[0].src, prompt, n: list.length, cap: previewCap(v.model), notes: notes, want: total, dropped: dropped };
  }
  /* 一次能出几张候选：只问能力声明（max_outputs），没声明就当 1 张。
     界面上那颗「一次出 N 张」的按钮文字也用这一条，不要页面自己写个 3。 */
  function previewCap(model) {
    const n = Number(((model && model.options) || {}).max_outputs) || 1;
    return clamp(Math.floor(n), 1, FACE_CAP);
  }
  /* 角色资产的**出图模板**（一张表 = 一个模板）。
     模板 ≠ 资产的类别：存下来的资产是扁平的、名字自己起（见下面那段），
     这里只管「点『AI 出』时用哪段提示词」。
     2026-10 之前这里只有 `three`，表情表 / 服装被从两页下掉了，理由是「只给人看、
     拍摄时不发给视频 AI，画一次的钱不产生任何拍摄效果」。
     **这个理由现在不成立了** —— 拍摄时这些图会作为参考图发出去（见 planMaterials）：
     表情图锁住表情（不拍出木头脸），服装图锁住这一段穿什么（一个角色有多套衣服时
     不再每段都长成同一件），手持道具图让拿在手上的东西长对。所以三类都重新开放。 */
  const ASSET_PROMPTS = {
    /* 三视图是「设定图」：一张里同时给出**正脸特写**与**三视图**，且位置固定 ——
       左边正面肖像（认脸 / 认五官），右边正面 · 侧面 · 背面全身并排（认身形与服装）。
       分区与白底写死在模板里（而不是交给文字 AI 自由发挥）：这三样是后面生图 / 生视频
       拿它当参考图时的判据，排得越固定，参考越稳。画幅固定 16:9（见 drawCharAsset 的 ar）。 */
    three: '角色设定图：纯白背景，画面左右分区——'
      + '左半幅是这一位角色的正面肖像（头肩半身、正面平视镜头、表情中性、五官清晰、头发不遮脸）；'
      + '右半幅是同一人物的三视图全身像：正面、侧面、背面从左到右等距并排，三个角度同一个站姿、'
      + '同一套服装与发型、身高比例一致；整张图里只有这一个人物，不要文字、不要水印、不要背景道具',
    expr: '角色表情表：同一张脸的六种情绪并排（平静、微笑、大笑、愤怒、悲伤、惊讶），'
      + '五官与发型完全一致，只有表情变化，纯白背景',
    costume: '角色服装图：这一位角色的全套服装正面平铺展示（完整上身与下身、鞋、随身小物），'
      + '与参考图里是同一个人、同一身形，纯白背景',
    prop: '角色手持道具图：这一位角色手里拿着的那件东西单独陈列（与参考图里是同一个人拿着它），'
      + '纯白背景，突出物件本身的形制与材质',
    /* `custom` 没有固定提示词 —— 用户自己写「画什么」。见下面 `what` 的取法。 */
    custom: '',
  };
  /* 场景与道具**没有任何资产子项**（2026-10 起）：场景只有它自己那一张图，
     多角度 / 不同时段 / 陈设细节 / 物件那一套不再出图。老场景对象上可能还挂着
     `assets.three`（那时它叫「多角度」），界面照旧给它名字、能看能删，
     但不再有出图入口 —— 所以这里没有它们的提示词表，调用会走下面那句明确的错。 */
  const SCENE_ASSET_PROMPTS = {};
  /* `tpl` = 出图模板；`o.name` = 这一张叫什么（用户可改，存进资产）；`o.what` = 自定义描述
     （`tpl` 是 custom、或模板表里没有这一档时用它当提示词主体）。
     ⚠ 出完**一律追加**，不顶掉已经选中的那张：角色资产会作为参考图进生图与生视频，
       悄悄换掉人选好的那张 = 换一个人。`o.replaceId` 才是「换掉这一张」，指明是哪一张。 */
  async function drawCharAsset(REG, drama, item, tpl, o) {
    const table = isSceneItem(item) ? SCENE_ASSET_PROMPTS : ASSET_PROMPTS;
    const what = String((o && o.what) || '').trim();
    /* 没有模板、也没写描述 → 说清这一类**为什么**出不了，而不是甩一个空提示词出去
       （那会变成「按描述画一个」，出来的东西与用户点的那一栏毫无关系）。 */
    if (!table[tpl] && !what) {
      throw new Error(isSceneItem(item)
        ? '场景不再出' + (S.assetLabel(item, tpl) || tpl) + '了：场景只有它自己那一张图'
        : (isPropItem(item) ? '道具不再出「' + tpl + '」：道具的图就是它自己那一张预览图'
          : '得先写清楚要画什么：现在能选的模板是 ' + (S.assetTplsOf(item) || []).map(k => S.assetLabel(item, k)).join('、')
            + '，也可以选「自定义」自己写一句'));
    }
    const v = pickProvModel(REG, 'image', drama.opts.imgModel, 'text_to_image');
    if (!v) throw new Error('没有可用的生图平台');
    const want = Math.max(1, Math.min(previewCap(v.model), Number(o && o.count) || 1));
    const name = String((o && o.name) || '').trim() || S.assetLabel(item, tpl) || tpl || '资产';
    const label = name;
    const base = refPicOf(item);
    if (!base) throw new Error('先出预览图，再出' + label);
    const notes = [];
    let inputEntries = null;
    if (refImageRule(v.model)) {
      const en = await refEntryFor(v, base, item.name + '-预览图');
      if (en && en.err) notes.push('预览图没能发给生图 AI（' + en.err + '），这一张是按文字重画的');
      else if (en) inputEntries = [en];
    } else {
      notes.push('这个生图型号没有「参考图」槽位，' + label + '只能按文字描述重画，样子可能对不上预览图');
    }
    /* 用户在这一行填的名字**要进提示词**，不能只当标签：填「雨天造型」却按通用「角色服装图」
       去画，出来的东西跟他要的不是一回事（名字以前只写进了 `assetName`，图是按模板那句画的）。
       名字放在最前面当主语，模板那句照旧跟在后面。 */
    const typed = String((o && o.name) || '').trim();
    const prompt = await imagePrompt(REG, {
      what: (typed ? typed + '。' : '') + (table[tpl] || what)
        + (inputEntries ? '。严格沿用参考图里的同一个人与同一套服装，不要换脸、不要改发型' : ''),
      name: item.name, look: descOf(item), style: episodeStyle(drama), ar: '16:9',
    });
    const e = await AiGen.image({ prov: v.prov, model: v.model, prompt: prompt, ar: '16:9', count: want,
      inputEntries: inputEntries,
      onTask: o && o.onTask,        // 同上：任务号回传给页面落盘，切页回来能认领
      log: { type: '素材-角色资产', meta: { 角色: item.name, 资产: name, 模板: tpl } } });
    const list = (e.entries || [e]).filter(x => x && x.src);
    /* 候选一律攒进 assetCands[tpl]，**已经存着的那张不因此被顶掉**（与预览图同一套做法）。
       写回走 `assetsSave`（落盘是列表）。资产没有「某一类只能一张」这回事了，
       所以默认**追加**；`replaceId` 指明了要换掉哪一张时才替换那一张。 */
    let mine = S.assetsOf(item);
    const first = list[0];
    if (o && o.replaceId) {
      mine = mine.filter(x => x.id !== o.replaceId);
      mine.push(S.normAsset({ id: o.replaceId, name: name, tpl: tpl, src: first.src }));
    } else {
      mine.push(S.normAsset({ name: name, tpl: tpl, src: first.src }));
    }
    S.assetsSave(item, mine);
    item.assetCands = item.assetCands || {};
    item.assetCands[tpl] = mergeCands(list.map(x => ({ src: x.src })), item.assetCands[tpl], FACE_CAP);
    return { src: first.src, n: list.length, notes: notes, name: name };
  }

  return { round2, fillTpl, provModels, modelGroups, modelSelectHTML, pickProvModel, AI_BAD_MAX, AI_OFF_MS, aiBad, aiOffUntil, aiOk, aiMarkOk, aiMarkBad, imagePrompt, episodeStyle, picOf, refPicOf, setPic, descOf, isSceneItem, refImageRule, refEntryFor, CAND_VAR, candVarOf, drawPreview, previewCap, ASSET_PROMPTS, SCENE_ASSET_PROMPTS, drawCharAsset };
}
