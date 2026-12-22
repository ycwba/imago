/* 文字 AI · 反问与润色拼装/双稿转发，门面装配见 ../text-ai.js。 */
export function createTextAiPolish() {
  return {
  /* ---- 反问（两段式润色的第一段）----
     润色之前先问几个最影响成片的要点，让用户点选或自己写；拿到回答再润色第二段。
     约定只回 JSON {"questions":[{"q":"…","options":["…"]}]}；模型不听话就按纯文本兜底解析，
     再不行返回 [] —— 调用方据此跳过问答直接润色，绝不因为「模型没按格式回」把功能卡死。 */
  QA_O_MAX: 6,
  /* 「一道问答」长什么样只在这一处归一：问题认 q / question / title 三个别名，候选认
     options / choices 两键、每项再认 label / text，剥掉空串并按 oMax 夹；
     cut 告诉调用方「这里夹掉了」，要不要说由它决定（AI 助手那一屏要写明裁掉多少，润色这一头不吭声）。
     以前 ai-chat 的 askOf 自己抄了一遍这四个别名，抄出两份不同的上限（一份 6 个候选不限题数、
     另一份 8 题 ×10 候选）—— 同一个模型回同一段 JSON，两处解析出的题数与候选数可以不一样。 */
  qaOf(arg, oMax) {
    const max = Math.max(1, Number(oMax) || this.QA_O_MAX);
    const arr = Array.isArray(arg) ? arg : (arg && Array.isArray(arg.questions) ? arg.questions : []);
    const out = [];
    arr.forEach(x => {
      const q = String((x && (x.q || x.question || x.title)) || '').trim();
      if (!q) return;
      const os = (Array.isArray(x.options) ? x.options : (Array.isArray(x.choices) ? x.choices : []))
        .map(o => String((o && (o.label || o.text)) || o || '').trim()).filter(Boolean);
      out.push({ q, options: os.slice(0, max), cut: os.length > max });
    });
    return out;
  },
  parseQuestions(txt) {
    const out = this.qaOf(this.parseJson(txt), this.QA_O_MAX);
    if (out.length) return out;
    /* 兜底：回的是「1. 问题」+「- 选项」这种纯文本 */
    let cur = null;
    String(txt || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean).forEach(l => {
      const m = /^(?:\d+[.、)]|[-*•])\s*(.+)$/.exec(l);
      if (!m) return;
      const body = m[1].trim();
      if (!body) return;
      if (/[?？]$/.test(body)) { cur = { q: body, options: [] }; out.push(cur); return; }
      if (cur && cur.options.length < this.QA_O_MAX) cur.options.push(body);
    });
    return out.filter(x => x.q);
  },
  /* 两段式润色的第一段：**让 AI 自己决定要不要问**，并把问题一次问完。
     判据不按字数（字数说明不了「够不够写」），由模型读完内容判断：缺了会明显影响成片的信息就问，
     已经够具体就 need=false，直接进润色。
     契约（写进提示词里，模型才知道自己有两段可选、答案会被怎么用）：
       {"need": true|false, "questions":[{"q":"问题","options":["候选1","候选2"]}]}
     返回 { need, questions }：调用方（InlinePolish.interactive / 导演台）据此决定要不要出问答面板。 */
  async askPolish(REG, sys, user, opts) {
    const o = opts || {};
    const sysAsk = String(sys || '')
      + '\n\n【这一轮你的任务：判断这段内容值不值得先问问题】\n'
      + '判断标准：如果补上缺失信息能明显改变成片效果，就问；如果内容已经足够具体（主体、动作、场景/氛围、'
      + '风格取向都说了），就直接说 need=false，别为了显得认真而提问。\n'
      /* o.focus = 这一类活儿最值得先问的缺口（调用方按自己的任务给一句；润色那几处不传，
         就按上面的通用判据问）。放在「提问要求」前面：先看清这一处该问什么，再守提问的格式。 */
      + (o.focus ? '这一类活儿最值得先问清楚的缺口：' + o.focus + '；不在这些缺口里的、剧本里已经写明的，都不要再问。\n'
      : '')
      + '提问要求：\n'
      + '1. 只问「缺的那部分」，缺几项问几项；不要复述用户已经写明的内容，也不要为了显得认真而把已经说清的再问一遍。\n'
      + '2. 每个问题都要具体到**能点选**（例：「光线与时间？黄金时刻 / 冷调夜景 / 阴天柔光」），'
      + '不要问「你还有什么要求」这种空问题。\n'
      + '3. options 给 3–4 个互斥的中文候选，覆盖常见选择；不要加解释、不要加「其它」。\n'
      + '4. 用户会在这些候选之外自己写字（每题都有一个自由输入框），所以候选不必穷尽。\n'
      + '5. 只输出 JSON，不要任何解释、不要 markdown 代码块：'
      + '{"need":true,"questions":[{"q":"问题","options":["候选1","候选2","候选3"]}]}\n'
      + '   不问就写 {"need":false,"questions":[]}。';
    let raw = '';
    /* 反问这一步只出 JSON 问题，不该联网；noTools 让它退出工具循环。
       与全站一致走流式：调用方递 onDelta（或 host 由 AiStream 包好的 push）就逐字上屏，
       没有也仍走 chatStream 攒全文（传输层统一）；只有桩里没给 chatStream 才回退 chat。 */
    const pass = Object.assign({}, opts, { noTools: true });
    try {
      if (typeof this.chatStream === 'function') {
        raw = await this.chatStream(REG, sysAsk, user, pass,
          typeof o.onDelta === 'function' ? o.onDelta : undefined);
      } else {
        raw = await this.chat(REG, sysAsk, user, pass);
      }
    }
    catch (e) { return { need: false, questions: [], error: e.message }; }
    const j = this.parseJson(raw) || {};
    const questions = this.parseQuestions(raw);
    /* need 明确为 false 就别问；字段缺失时按「有问题就问」处理（保守：多问一次不至于毁掉结果） */
    const need = j && j.need === false ? false : questions.length > 0;
    return { need, questions };
  },
  /* ---- 润色那几处「同一句话」收成一份（2026-10）----
     以前这几句在三个地方逐字抄过：`请润色以下X，直接返回润色结果：`、
     `用户已经回答了你先前的追问，请严格按这些回答来写…`、`消息末尾的「随附图片」列出了…`。
     抄三遍的后果不是难看，是**同一句回答在不同页面对模型的意思不一样** ——
     改契约的人只会改自己刚碰的那一处。数量、措辞都是数据，数据只应有一份。 */
  /* 第二段（真的去润色）发给模型的那句话 */
  polishUser(what, text) {
    return '请润色以下' + String(what || '内容') + '，直接返回润色结果：\n' + String(text || '');
  },
  /* 第一段（反问要点）发给模型的那句话：`o.count` 说清问几个（配音那处一句台词，问 2–3 个就够），
     `o.tail` 是给括号里那句补的说明（有没有附素材图、素材清单在哪）。 */
  askUser(what, text, o) {
    const opt = o || {};
    return '这是一段' + String(what || '内容') + '：\n' + String(text || '')
      + '\n\n请针对它提出 ' + (opt.count || '2–4') + ' 个最影响成片的追问'
      + (opt.tail ? '（' + opt.tail + '）。' : '（素材清单见系统提示）。');
  },
  /* 用户对先前那几题的回答怎么交代：空回答就不说（不说比「按空回答写」好）。 */
  answersNote(answers) {
    const t = String(answers || '').trim();
    return t ? '用户已经回答了你先前的追问，请严格按这些回答来写，不要再自行改动用户已定的选择：\n' + t : '';
  },
  /* 一次润色（或一次反问）要额外交代的那几句（随附素材 / 素材标记 / 素材清单 / 用户的回答）
     ——**顺序也只有一份**：清单在回答之前，模型先看清手上有什么素材，再看用户定了什么。
     `o.media` 是 prepareMedia 交回来的那几条（图片 / 声音 / 视频），老的 `o.images` 仍然认；
     `o.stage === 'ask'` 时那一句改成「结合素材提问」（反问那一轮还没有结果可润）；
     `o.text` 里有 `@参考图1` / `@角色名` 这类素材引用标记才追加「原样保留」那一句。 */
  polishExtra(o) {
    const opt = o || {};
    const out = [];
    const media = (Array.isArray(opt.media) ? opt.media : []).filter(x => x && x.kind);
    const kinds = new Set(media.map(x => x.kind));
    if (!media.length) (opt.images || []).forEach(() => kinds.add('image'));
    if (kinds.size) {
      const names = this.MEDIA_KINDS.filter(k => kinds.has(k)).map(k => this.MEDIA_ZH[k]);
      const joined = names.join(' / ');
      out.push(opt.stage === 'ask'
        ? '消息末尾附了' + joined + '素材，请结合素材内容提问。'
        : '消息末尾的「随附素材」列出了每条素材的编号与它对应哪一项，请结合' + joined + '内容润色。');
    }
    if (opt.text && /@(?:参考图|图片|图|参考视频|视频|参考音频|音频|首帧|尾帧)\s*\d*|@[^\s，。；、]+/.test(String(opt.text))) {
      out.push('提示词里的 @参考图1、@视频1、@音频1、@首帧、@角色名 这类标记是素材引用，必须原样保留，不要改写或删除。');
    }
    const mn = this.materialNote(opt.materials || []);
    if (mn) out.push(mn);
    /* 批量润色的「发给 AI 的备注」：整批共用一句，只进这一次请求的正文，不落进任何提示词。 */
    const nt = String(opt.note || '').trim();
    if (nt) out.push('用户备注：' + nt + '（遵照执行，但它不是提示词正文）');
    const an = this.answersNote(opt.answers);
    if (an) out.push(an);
    return out;
  },
  /* 把上面那几句拼到这一族的系统提示词后面（`prompt('video'|'img'|'audio')` 那份）。 */
  polishSys(sysBase, extras) {
    const list = (extras || []).filter(Boolean);
    return String(sysBase || '') + (list.length ? ' ' + list.join('') : '');
  },
  /* 「按用户这一句话，在当前这一版上再改」：返回 { sys, user }，页面只管发。
     `what` 同时写进系统提示词的 `{what}` 与正文那一行 —— 用户在设置里把占位符删掉也不至于没说清。
     `o.refLang`（'中文' / '英文'…）：屏幕上那一版配没配对照稿、对照稿是哪种语言 ——
     follow 轮照它决定要不要照两段式把对照稿也重写一份；没配就明说不要写标记行（纯朗读稿那一路）。 */
  followPrompt(o) {
    const opt = o || {};
    const what = String(opt.what || '这一稿');
    const sys = this.polishSys(this.prompt('follow').replace(/\{what\}/g, what), opt.extra);
    const bi = opt.refLang
      ? '屏幕上这一版配有对照稿（' + String(opt.refLang) + '）：改完后照系统提示的两段式输出，对照稿按改后的主稿重写一份。\n\n'
      : '屏幕上这一版没有对照稿：只输出改完后的整稿一份，不要写【对照稿】标记行。\n\n';
    const user = '这一版是' + what + '。\n\n'
      + bi
      + '用户这一轮的要求：\n' + String(opt.ask || '') + '\n\n'
      + '当前这一版：\n' + String(opt.current || '');
    return { sys, user };
  },
  /* ---- 双稿切分（主稿 + 【对照稿】，唯一实现在 web/domain/polish-bi.cjs，这里只转发）----
     润色 Skill 正文按「主稿 → 单独一行【对照稿】 → 对照稿」输出两段时，页面用这两个把
     流式回包切开：主稿上屏、对照稿进参照块。单稿 Skill（纯朗读稿）与旧正文不出标记，
     切分器天然回退一份 —— 面板与存盘都按单稿走，行为与旧版一致。 */
  splitBi(full) { return window.PolishBi.splitAtMark(full); },
  biStream(push, onRef) { return window.PolishBi.stream(push, onRef); },
  };
}
