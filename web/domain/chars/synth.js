/* 素材库 · 定声音 / 合成 / 声音候选与克隆，门面装配见 ../chars.js。 */
export function createCharsSynth(S) {
  const { VOICE_CAND_CAP, fillTpl, mergeCands, refAudioOf, round2, setVoiceWay, ttsModeOf, ttsOf, ttsWays, voiceKey, voiceN, voiceWay, voices } = S;
  /* ---------- 让文字 AI 给整集定声音 ----------
     每位角色**分开定**：出镜的按人设与外貌写一段音色描述（design 型号），或从平台声明的预设清单里挑一个（preset）；
     库里带进来的、身上已经有她本人参考音频的那位改走复刻（clone）—— 这正是「同一个平台、不同角色不同嗓子」的来处。
     两条硬规矩：
       · 音色 id **只从 voices() 那份真清单里选**（编一个 id 平台不认，要到提交时才报错）；
       · 记在角色身上的方式要这一家真有对应型号（setVoiceWay 现校验），否则记成实际会发出去的那种。 */
  /* 把文字 AI 给**一位**角色的那一条方案落到这位身上（整集 `assignVoices` 与
     「画完脸自动定音色」`autoVoice` 走的是同一份判据）。
     降级全部在这一处发生，且**每一步降级都带原因** —— AI 说「复刻」而这位没有参考音频时，
     照发下去只会得到一句平台的参数错误；静默改成预设又会让用户以为复刻成功了。
     返回 `{ ok, label, why, mode }`：不 ok 时 why 就是界面上该写的那句话。 */
  function applyVoiceRow(REG, drama, c, r, ways) {
    const want = String((r || {}).way || '').toLowerCase();
    let mode = want === 'clone' || want === 'design' || want === 'preset' ? want : '';
    let why = '';
    /* 每一次降级都**记下来并一路带到最后**。以前中途 return 的那几句只报「后来那一步」的原因，
       用户看到的是「AI 没写这段音色描述」—— 完全看不出本来要的是复刻、
       是因为没挂参考音频才退到描述这一步的。链子一长就查不出是哪一环出的问题。 */
    const bail = msg => ({ ok: false, why: (why ? why + '；' : '') + msg });
    /* 同一句原因只记一次：`bail` 会把累积的 why 再接上一句，写死赋值就会出现
       「没有本人参考音频；没有本人参考音频」这种输出 —— 看起来像程序出了鬼。 */
    const said = t => { if (!why) why = t; };
    if (!mode) return { ok: false, why: 'AI 没给这一位的方式' };
    if (mode === 'clone' && !c.refAudio) { mode = ways.design ? 'design' : (ways.preset.length ? 'preset' : ''); said('没有本人参考音频'); }
    if (mode === 'design' && !ways.design) { mode = ways.preset.length ? 'preset' : ''; said('这一家没有音色描述型号'); }
    if (mode === 'preset' && !ways.preset.length) { mode = ways.design ? 'design' : ''; said('这一家没有可选的预设音色'); }
    if (!mode) return bail(why || '这个平台没有能用的定音色方式');
    const w = setVoiceWay(REG, drama.opts, c, mode);
    if (w.mode === 'preset') {
      const hit = ways.preset.find(v => v.id === String(r.voice || '').trim()) || voiceOf(REG, drama, c).list[0];
      if (!hit) return bail('预设清单里没对上任何音色');
      c.voice = hit.id; c.voiceName = hit.name;
    }
    if (w.mode === 'design') {
      const note = String(r.note || '').trim().slice(0, 200);
      if (!note && !String(c.voiceNote || '').trim()) return bail('AI 没写这段音色描述');
      if (note) c.voiceNote = note;
    }
    if (w.mode === 'clone' && !c.refAudio) return bail('还是缺参考音频');
    c.voiceBy = 'ai';
    return { ok: true, mode: w.mode, fellback: w.fellback || !!why, why: why,
      label: w.mode === 'clone' ? '参考音频复刻'
        : w.mode === 'design' ? '声音描述：' + String(c.voiceNote || '').slice(0, 24)
        : (c.voiceName || c.voice) };
  }
  async function assignVoices(REG, drama, o) {
    o = o || {};
    const ways = ttsWays(REG, drama.opts);
    if (!ways.ok) throw new Error(ways.why);
    const chars = (drama.characters || []).filter(c => c && c.name);
    /* `only`：**只给这几位定声音**（素材库页新建一位时只想定这一位，
       不必为了它临时凑一整集角色出来 —— 那样一次要花的钱是它的好几倍）。
       判据还是「名字非空 + 在 o.only 里」，与上面那道同一份，不另立一套。 */
    const pick = o.only && o.only.length ? chars.filter(c => o.only.indexOf(c.name) >= 0) : chars;
    if (!chars.length) return { changed: [], skipped: [], why: '这一集还没有角色：先拆完剧本或自己加两位' };
    if (!pick.length) return { changed: [], skipped: [], why: '挑中的那几位在库里找不到' };
    const can = [];
    /* 顺序即优先级（2026-10 用户要求：「自动调用生成音色的模型，而不是让我选择音色」）。
       以前三行平铺，文字 AI 经常挑 preset —— 从一份固定清单里选一个 id，于是每个角色的嗓子
       都来自那十来把预置嗓子，界面上还摆一排「声音 1/2/3」让人选。
       现在把生成音色排在最前并写明「首选」，preset 明确降级为「这家没有生成音色型号时再用」。 */
    if (ways.design) can.push('design（**首选**）：写一段音色描述，这个型号照描述现造一把嗓子');
    if (ways.clone) can.push('clone：只给**已经有本人参考音频**的角色用');
    if (ways.preset.length) can.push('preset（**这家没有生成音色型号时**才用）：从下面那份预设清单里挑一个 id');
    const cast = pick.map(c => '- ' + c.name + '（' + (c.kind === 'narrator' ? '只出声的旁白' : '出镜角色') + '）：'
      + (c.bio || '') + (c.look ? '；外貌：' + c.look : '')
      + (c.refAudio ? '；已经有本人的参考音频' : '')
      + (String(c.voiceNote || '').trim() ? '；已有的声音描述：' + String(c.voiceNote).trim() : '')).join('\n');
    const sys = fillTpl(TextAI.prompt('char_voice'), {
      ways: can.join('\n') || '（这个平台没有可用的定音色方式）',
      preset: ways.preset.length ? ways.preset.map(v => '- ' + v.id + '｜' + [v.name, v.lang, v.gender].filter(Boolean).join(' ')).join('\n') : '（没有预设音色清单）',
      cast: cast,
    });
    const chatOpts = Object.assign({}, o);
    const voicePrompt = () => '请给上面每一位角色定声音，只输出 JSON。';
    const txt = typeof TextAI.chatStream === 'function'
      ? await TextAI.chatStream(REG, sys, voicePrompt(), chatOpts, o.onDelta)
      : await TextAI.chat(REG, sys, voicePrompt(), chatOpts);
    const j = TextAI.parseJson(txt);
    const rows = (j && (j.roles || j.characters)) || [];
    if (!Array.isArray(rows) || !rows.length) throw new Error('文字 AI 没给出可用的音色方案（换个说法重试）');
    const changed = [], skipped = [];
    for (const c of pick) {
      const r = rows.find(x => x && String(x.name || '').trim() === c.name) || {};
      const got = applyVoiceRow(REG, drama, c, r, ways);
      if (!got.ok) { skipped.push({ name: c.name, why: got.why }); continue; }
      changed.push({ name: c.name, mode: got.mode, fellback: got.fellback, label: got.label, why: got.why });
    }
    /* ⚠ 2026-10：拍短剧页删除前，这里最后一句是 `if (changed.length) put(drama);` ——
       把改完的音色写回那一集。素材库页传进来的是**现搭的壳**（fakeDrama），没有可落盘的宿主，
       真正的落盘在页面拿到返回的 changed 之后自己 `Lib.save` —— 所以这一句连同 put 一起去掉了。 */
    return { changed: changed, skipped: skipped, model: (((ttsOf(REG, drama.opts) || {}).model) || {}).name || '' };
  }
  /* 「画完这位就给他定声音，并当场合成几条试听」—— 2026-10 用户要求：
     以前定音色是「认角色」之外单独一颗按钮，于是「认完角色、配音还是空的」是常态。
     这一条把顺序接上：脸与三视图画完 → 按人设定音色 → 合成 N 条试听供挑。
     **已经配好声音的一位不动**（用户自己挑过的音色 / 写过的描述不该被顺手改掉）。
     `o.onStage` 报进度，`o.cands` 传 true 时顺带合成候选（`voiceCands` 一处实现）。 */
  async function autoVoice(REG, drama, c, o) {
    o = o || {};
    const ways = ttsWays(REG, drama.opts);
    if (!ways.ok) return { ok: false, why: ways.why };
    if (S.voiceReady(REG, drama.opts, c).ok) return { ok: false, why: '这一位已经配好声音了，没动' };
    const stage = o.onStage || function () {};
    const can = [];
    /* 同 `assignVoices`：生成音色排最前、preset 降级为兜底。理由与措辞见那里。 */
    if (ways.design) can.push('design（**首选**）：写一段音色描述，这个型号照描述现造一把嗓子');
    if (ways.clone) can.push('clone：只给**已经有本人参考音频**的角色用');
    if (ways.preset.length) can.push('preset（**这家没有生成音色型号时**才用）：从下面那份预设清单里挑一个 id');
    const who = c.bio || c.look || c.name;
    const sys = fillTpl(TextAI.prompt('char_voice'), {
      ways: can.join('\n') || '（这个平台没有可用的定音色方式）',
      preset: ways.preset.length ? ways.preset.map(v => '- ' + v.id + '｜' + [v.name, v.lang, v.gender].filter(Boolean).join(' ')).join('\n') : '（没有预设音色清单）',
      cast: '- ' + c.name + '（' + (c.kind === 'narrator' ? '只出声的旁白' : '出镜角色') + '）：' + who,
    });
    stage('正在按人设定「' + c.name + '」的声音…');
    let txt = '';
    /* 与 `assignVoices` 同一份写法：调用方给了 `onDelta` 就边收边显（那里是页面上的流式面板），
       没给就还是普通一次性调用 —— 判据不在这里拍，看调用方要不要过程。 */
    try {
      const chatOpts = Object.assign({}, o);
      const voicePrompt = () => '请只给上面这一个人定声音，只输出 JSON。';
      txt = typeof TextAI.chatStream === 'function'
        ? await TextAI.chatStream(REG, sys, voicePrompt(), chatOpts, o.onDelta)
        : await TextAI.chat(REG, sys, voicePrompt(), chatOpts);
    }
    catch (e) { return { ok: false, why: '定音色没成：' + errText(e) }; }
    const j = TextAI.parseJson(txt);
    const rows = (j && (j.roles || j.characters)) || [];
    const row = Array.isArray(rows) && rows.length ? (rows.find(x => x && String(x.name || '').trim() === c.name) || rows[0]) : {};
    const got = applyVoiceRow(REG, drama, c, row, ways);
    if (!got.ok) return { ok: false, why: got.why };
    let vc = null;
    if (o.cands) {
      stage('正在给「' + c.name + '」合成 ' + voiceN() + ' 条试听…');
      try { vc = await voiceCands(REG, drama.opts, c, { onStep: o.onCands }); }
      catch (e) { vc = { made: 0, failed: 0, err: errText(e)}; }
    }
    return { ok: true, mode: got.mode, label: got.label, fellback: got.fellback, why: got.why, cands: vc };
  }
  /* 合成一次语音（不落盘）：试听与正式配音共用这一条，参数完全一样，
     免得「试听听着是 A、拍出来是 B」 */
  /* 语音这一步的失败要说清是**哪一家、哪个型号**：上游 502/503 时代理只回一个 `HTTP 502`，
     而 `dubShot` 把这句话原样存进 `take.error` 摆在拍片记录上 —— 用户看到的是「配音按了没动静，
     原因是一句没有主语的 HTTP 502」，完全不知道该去设置页换一家语音平台。
     这一页不做任何与钱有关的文案，所以只报「哪一家不通」，不报单价。 */
  function ttsErrText(prov, model, msg) {
    return '配音没出来：' + ((prov && (prov.displayName || prov.name)) || '语音平台')
      + ' · ' + ((model && (model.name || model.id)) || '未知型号') + ' —— ' + msg
      + '。到设置页换一家语音平台';
  }
  async function ttsOnce(REG, o) {
    const mode = o.mode || (o.char && o.char.voiceMode) || '';
    const v = ttsOf(REG, o.opts, mode || undefined);
    if (!v) throw new Error('没有可用的语音平台，先在设置页配好语音接口');
    const prov = v.prov, model = v.model, tts = prov.tts || {};
    /* 输出格式也按声明取（优先 wav，方便抽时长与试听）；pcm16 裸流在本地封成 WAV。
       判据统一问 `TtsAdv.formats`（型号 options.formats 优先、平台 tts.formats 回退）：
       这里以前只读型号那一层，平台只在 tts.formats 里声明格式时整份清单是空的，
       于是永远按 wav 发 —— 而那一家的 wav 可能根本没人认。 */
    const fmts = window.TtsAdv ? window.TtsAdv.formats(prov, model)
      : ((model.options || {}).formats || tts.formats || []);
    const fmt = fmts.length ? (fmts.includes('wav') ? 'wav' : fmts[0]) : 'wav';
    const real = ttsModeOf(model);
    let voice = o.voice || '';
    if (real === 'clone') {
      const ref = o.refAudio || await refAudioOf(o.char);
      if (!ref || !ref.base64) {
        throw new Error('「' + model.name + '」这型要参考音频：到「认角色」那一步给'
          + ((o.char && o.char.name) || '这个角色') + '上传一段声音，或换一个预设音色型号');
      }
      voice = 'data:' + (ref.mime || 'audio/mpeg') + ';base64,' + ref.base64;
    }
    const body = { model: model.id, text: o.text, style: o.style || '', voice: voice, format: fmt,
      textRole: tts.textRole || 'assistant', styleRole: tts.styleRole || 'user', log: false,
      }
    let res;
    try {
      res = await Api.create(prov, body);
    } catch (e) {
      const m = errText(e);
      /* 已经点名是哪一家的（例如上面那两句）就别再套一层 */
      throw new Error(/^配音没出来/.test(m) ? m : ttsErrText(prov, model, m));
    }
    let b64 = Api.pickPath(res, tts.responsePath || 'choices.0.message.audio.data');
    if (!b64) throw new Error(ttsErrText(prov, model, '接口回包里找不到音频'));
    let outFmt = fmt;
    if (fmt === 'pcm16') { b64 = AiGen.b64FromBuf(AiGen.pcm16ToWav(b64, tts.pcmSampleRate || 24000)); outFmt = 'wav'; }
    return { b64: b64, format: outFmt, model: model.id, mode: real, asked: mode, provider: prov.id, usage: res.usage || null };
  }
  const AUDIO_MIME = { wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', flac: 'audio/flac' };
  /* Blob 的 type 得按真实格式给 —— 和下面正式配音那两条走的是同一张 AUDIO_MIME 表。
     这一条以前写死 audio/wav：模型出 mp3 / m4a 时，试听拿到的 Blob 头上贴着一个假类型。 */
  const b64ToAudioBlobUrl = (b64, fmt) => {
    const buf = window.b64Bytes(b64);
    return URL.createObjectURL(new Blob([buf], { type: AUDIO_MIME[fmt] || 'audio/wav' }));
  };
  /* 音色试听：合成两句就够听出性格了（会真的花一点点钱，所以先问一句）。
     和正式配音走同一个 ttsOnce，所以复刻型号在这里也会用同一段参考音频。 */
  async function previewVoice(REG, char, voiceId, opts) {
    const who = (char && char.name) || '这个角色';
    /* 试听与正式配音共用 ttsOnce，音色也要走同一个 voiceOf 校验：
       否则「试听听着是 A、拍出来是 B」（角色身上是别家的旧音色 id 时最容易撞上）。 */
    const r = await ttsOnce(REG, { opts: opts, char: char,
      text: '深夜了，' + who + '还没睡。' + (char && char.voiceNote ? '（' + String(char.voiceNote).slice(0, 20) + '）' : ''),
      voice: voiceId || voiceOf(REG, { opts: opts }, char).id, style: (char && char.voiceNote) || '' });
    return b64ToAudioBlobUrl(r.b64, r.format);
  }
  /* 音频时长：没有现成探测，用 <audio> 读 metadata（10 秒兜底） */
  function audioDuration(url) {
    return new Promise(res => {
      const a = new Audio();
      let done = false;
      const fin = v => { if (done) return; done = true; try { a.removeAttribute('src'); a.load(); } catch { /* 临时 audio 收尾：释放失败也不影响已经算出来的时长 */ } res(Number(v) || 0); };
      a.preload = 'metadata';
      a.onloadedmetadata = () => fin(a.duration);
      a.ondurationchange = () => { if (a.duration && isFinite(a.duration)) fin(a.duration); };
      a.onerror = () => fin(0);
      setTimeout(() => fin(0), 10000);
      a.src = url;
    });
  }
  /* 角色身上存的音色 id 可能是**别的平台的**（换了语音型号、或从素材库拉进来的那位带着旧 id）：
     照原样发过去，平台要么报错、要么静默换成默认嗓子 —— 界面写着「小雅的声音」，听到的却是另一个。
     所以按**这一位自己那个方式对应的型号**声明的清单校一眼：清单里没有就退回该型号的第一个音色，
     并让界面能说清这事。（复刻 / 设计那两个型号没有预设音色清单，清单为空时不做替换。） */
  function voiceOf(REG, drama, char) {
    const saved = (char && char.voice) || '';
    const vs = voices(REG, (drama && drama.opts) || {}, char && char.voiceMode);
    if (!vs.length) return { id: saved, stale: false, list: vs };
    if (!saved) return { id: vs[0].id, stale: false, list: vs };
    if (vs.some(v => v.id === saved)) return { id: saved, stale: false, list: vs };
    return { id: vs[0].id, stale: true, saved: saved, list: vs };
  }
  /* ---------- 声音候选：一次合成几条让你试听、挑一条 ----------
     两种情况必须分开说，因为「挑一条」改变的东西完全不同（界面按返回的 pickable 写文案）：
       · preset：候选 = 这个型号声明的音色清单里前 N 把嗓子（清单只有 2 把就只出 2 条，不摆空格），
         挑一条**真的写进 char.voice**，以后这一位的配音就按它念。
       · design / clone：这一家没有音色清单，多条只是「同一句多试几遍」。挑一条**不会**改变以后
         拍出来的声音（那声音是照描述 / 参考音频现造的）—— 所以 pickable=false，界面只给试听、
         不给一个看着能选其实什么都不换的「用这一条」（和「别编假检查」同一条规矩）。
     一次能出几条不写死：跟着设置里的「默认一次出几条语音」走（默认 3），preset 再夹到清单长度；**这一处可以单独给一个数**
     （`opts.candN`）—— 素材详情页「声音」那一格自带条数，不该被全页的设置牵着走。 */
  function voiceCap(REG, opts, char) {
    const want = Math.max(1, Number((opts || {}).candN) || voiceN());
    const w = voiceWay(char, REG, opts);
    if (w.mode === 'none') {
      const ways = ttsWays(REG, opts);
      return { n: 0, pickable: false, mode: 'none', list: [], why: ways.why || '还没配语音接口' };
    }
    const list = voices(REG, opts, w.mode);
    /* 描述 / 复刻：没有清单，一次能出几条就照设置的「候选张数」（默认 3）。 */
    if (w.mode !== 'preset') {
      /* **描述/复刻这两种方式，请求本体就是这一位身上的东西**：
         按描述出声时那段描述是 `ttsOnce` 的 style 字段，复刻时要挂上参考音频。
         缺了还照发，平台只会回一句 Param Incorrect —— 用户看到的是「参数不对」，
         而他能改的那件事（写一句描述 / 点「AI 定音色」/ 挂一段参考音频）一个字都没提。
         判据用 `voiceReady`（与第 2/3 步那份前置条件清单**同一份**，不另写条件）；
         n=0 → `voiceCandsHTML` 不摆那颗按钮，并把 why 当原因写出来。 */
      const r = S.voiceReady(REG, opts, char);
      if (!r.ok) {
        return { n: 0, pickable: false, mode: w.mode, list: [],
          why: r.why || '这一位还没定声音' };
      }
      return { n: want, pickable: false, mode: w.mode, list: [], why: '' };
    }
    if (!list.length) return { n: 0, pickable: true, mode: 'preset', list: [], why: '这个型号没声明可选音色，出不了候选' };
    return { n: Math.min(want, list.length), pickable: true, mode: 'preset', list: list, why: '' };
  }
  /* 出候选的顺序：这位**现在用的那把**排第一 —— 一排里没有对照，就听不出新挑的那把到底换没换。 */
  function voiceCandPicks(REG, opts, char, cap) {
    if (!cap.pickable) return [];
    const cur = voiceOf(REG, { opts: opts }, char).id;
    const list = cap.list.slice();
    const i = list.findIndex(x => x && x.id === cur);
    if (i > 0) list.unshift(list.splice(i, 1)[0]);
    return list.slice(0, cap.n);
  }
  async function voiceCands(REG, opts, char, o) {
    o = o || {};
    const cap = voiceCap(REG, opts, char);
    if (!cap.n) throw new Error(cap.why || '这个平台出不了声音候选');
    const text = String(o.text || '').trim() || ('深夜了，' + ((char && char.name) || '这个角色') + '还没睡。');
    const picks = voiceCandPicks(REG, opts, char, cap);
    const n = cap.pickable ? picks.length : cap.n;
    const made = [];
    for (let i = 0; i < n; i++) {
      const v = cap.pickable ? picks[i] : null;
      const voice = v ? v.id : voiceOf(REG, { opts: opts }, char).id;
      if (o.onStep) o.onStep(i + 1, n, v ? v.name : '');
      const rec = { voice: voice, name: v ? v.name : S.voiceName(REG, opts, voice, cap.mode), mode: cap.mode };
      /* 描述 / 复刻这两种方式**没有音色名**（`voiceName` 对它们回空），于是一次出的那几条
         在界面上全都显示成同一个「声音描述」—— 一排一模一样的格子。
         而「拿这条去克隆」点下去是「以后都按这一条的声音念」，用户根本分不清点的是哪一条。
         所以按序号给个能分辨的名字（预设音色有真名，不动它）。 */
      if (!v && !rec.name) rec.name = S.wayLabel(cap.mode) + ' 第 ' + (i + 1) + ' 条';
      /* 一条挂了不毁整批：这一条留一句原因摆在格子里，其余的照样出（和候选图那一排同一套做法）。 */
      try {
        const r = await ttsOnce(REG, { opts: opts, char: char, text: text, voice: voice, style: (char && char.voiceNote) || '' });
        const fmt = r.format || 'wav';
        const saved = await Api.saveLocalAsset({ name: ((char && char.name) || '角色') + '-候选' + (i + 1) + '-' + Math.random().toString(36).slice(2, 6) + '.' + fmt,
          mime: AUDIO_MIME[fmt] || 'audio/wav', format: fmt, data: r.b64,
          meta: { prompt: text, model: r.model, voice: cap.mode === 'clone' ? '参考音频复刻' : (rec.name || voice),
            provider: r.provider, chars: text.length, usage: r.usage } });
        rec.src = saved.url; rec.assetId = saved.id; rec.dur = round2(await audioDuration(saved.url));
        /* 字节数记下来：「拿这条去克隆」要按 `refAudioRule` 判体积（这一家收不收得下），
           事后再去量一次既慢又可能量不到（那是本机资产地址）。 */
        rec.bytes = saved.bytes || Math.ceil((r.b64 || '').length * 3 / 4);
      } catch (e) { rec.err = errText(e); }
      made.push(rec);
    }
    /* 新出的这一批排在前面（同一位同一方式下的旧候选留着，攒满上限才裁；换过一次定音色方式的旧候选不再并列）。
       只落**成了的那几条**：挂了的那几条没有地址，留在库里就是一片能点、点不开的格子。 */
    const fresh = made.filter(x => x.src);
    char.voiceCands = mergeCands(fresh, (char.voiceCands || []).filter(x => x && x.mode === cap.mode), VOICE_CAND_CAP, voiceKey);
    const errs = made.filter(x => x.err);
    return { cands: char.voiceCands, made: fresh.length, failed: errs.length,
      err: errs.length ? errs.map(x => x.err).join('；') : '',
      pickable: cap.pickable, mode: cap.mode, n: n };
  }
  /* 拿**已经生成的那条音频**去克隆（用户要求：「以后生成同一个角色可以使用之前的音色
     提示词或者使用生成的语音进行克隆」）。
     做法：把那条本机资产地址挂成 `refAudio`、方式切到 `clone`。
     之后这一位（含**下一集** —— `refAudio` / `voiceMode` 在 Lib.save / pullInto / toEpisodeChar
     三份拷贝清单里都带着）就一直按这段声音念，不会每次重新生成、每次换个样。
     为什么放在数据层：调用方各写一份的话迟早对不上（素材库页切了方式、别处还按描述生成）。
     判据只有两处：`ttsWays` 说这一家有没有复刻型号、`refAudioRule` 说它收不收得下这一段。 */
  function cloneFromCands(REG, opts, char, src, name) {
    const w = ttsWays(REG, opts);
    if (!w.ok) return { ok: false, why: w.why };
    if (!w.clone) return { ok: false, why: '这个平台没有「音色复刻」型号' };
    const cand = ((char && char.voiceCands) || []).find(x => x && x.src === src);
    if (!cand) return { ok: false, why: '这一条试听已经不在了' };
    /* 体积判据走 `refAudioRule(REG, opts).rule` —— **与界面上传参考音频读的是同一份**。
       这里自己 `Capabilities.rule(型号, 'reference_audio')` 抄一遍的话，
       平台改了上限就会出现「上传不让传、拿已生成的那条却传得进去」这种前后不一；
       而传上去的是一个必失败的请求，报错还来自上游。 */
    const rule = (S.refAudioRule(REG, opts) || {}).rule || {};
    if (rule.maxBytes) {
      const bytes = Number(cand.bytes || 0);
      if (bytes && bytes > rule.maxBytes) {
        return { ok: false, why: '这一段 ' + window.fmtBytes(bytes) + '，超过这一家参考音频的上限 '
          + window.fmtBytes(rule.maxBytes) };
      }
    }
    char.refAudio = src;
    /* 稳定身份：这里源是「自己合成过的那条」的本机资产地址 ——
       从地址里认出 la 资产号记进 refAudioId；地址将来变了（换端口 / 文件搬迁）按它找得回来。 */
    char.refAudioId = ((/^\/asset\/([A-Za-z0-9_-]+)/.exec(src) || [])[1]) || '';
    char.refAudioName = String(name || cand.name || '生成的那一条').slice(0, 40);
    char.voiceMode = 'clone';
    /* 预设音色 id 要清掉：留着的话「方式那一排」切到预设时仍会命中它，
       而这一位现在是复刻 —— 两份配置同时成立，下一次配音取哪份就成了看运气。 */
    char.voice = '';
    char.voiceName = '';
    char.voiceBy = '';
    return { ok: true, refAudio: char.refAudio, name: char.refAudioName };
  }
  /* 拿**素材库里另一位**的参考音频来克隆（用户要求：「使用素材进行描述或克隆」——
     即用另一个素材的声音当这一位的嗓子）。
     与 `cloneFromCands` 的差别只在于**源**：那一条取的是「这一位自己合成过的候选」，
     这一条取的是「库里另一位挂着的参考音频」。
     走的是同一条落点（`char.refAudio` + `voiceMode='clone'` + 清掉预设音色 id），
     所以之后的配音、下一集、保存都按同一份口径 —— 不另写一条克隆路径。
     体积判据仍走 `refAudioRule`（与界面上传参考音频同一把尺子）。 */
  function cloneFromLibEntry(REG, opts, char, entry) {
    const w = ttsWays(REG, opts);
    if (!w.ok) return { ok: false, why: w.why };
    if (!w.clone) return { ok: false, why: '这个平台没有「音色复刻」型号' };
    const src = String((entry && entry.refAudio) || '').trim();
    if (!src) return { ok: false, why: '素材库里的「' + String((entry && entry.name) || '那一位') + '」没挂参考音频：先给它传一段' };
    if (char && entry && char.id && entry.id && char.id === entry.id) {
      return { ok: false, why: '这一位就是它自己' };
    }
    const rule = (S.refAudioRule(REG, opts) || {}).rule || {};
    const bytes = Number((entry && entry.refAudioBytes) || 0);
    if (rule.maxBytes && bytes && bytes > rule.maxBytes) {
      return { ok: false, why: '那一位的参考音频 ' + window.fmtBytes(bytes) + '，超过这一家参考音频的上限 '
        + window.fmtBytes(rule.maxBytes) };
    }
    char.refAudio = src;
    /* 稳定身份：源是素材库里另一位 —— 记它的**素材 id**，地址只作兜底。
       素材改名 / 音频文件搬迁都不断这层绑定（谁引用谁 = id，与 refMeta / sceneId 同口径）。 */
    char.refAudioId = String((entry && entry.id) || '');
    char.refAudioName = String((entry && entry.name) || '参考音频').slice(0, 40) + ' 的声音';
    char.voiceMode = 'clone';
    char.voice = '';
    char.voiceName = '';
    char.voiceBy = '';
    return { ok: true, refAudio: char.refAudio, name: char.refAudioName };
  }
  /* 简易并发池：给一批任务 + 一个上限，池子按上限开工，谁先完谁腾位。
     以前长在拍短剧页里（补画角色 / 场景两条池子共用），素材库页「一次出齐这一档」要的是
     同一件事 —— 抄第二份就会出现「一边串行 6 张、一边并发 6 张」两种手感。
     任何一条抛错都吞掉（调用方的记账自己落 err），池子继续跑；
     整批不因为某一位画砸就停 —— 那是「一张都没出来」的成因。 */
  async function runPool(list, cap, worker) {
    if (!list || !list.length) return;
    const q = list.slice();
    const n = Math.max(1, Math.min(cap | 0, q.length));
    const runners = [];
    for (let i = 0; i < n; i++) {
      runners.push((async () => {
        while (q.length) {
          const item = q.shift();
          try { await worker(item); } catch (e) { /* 调用方已经记过账，这里不再吞第二次 */ }
        }
      })());
    }
    await Promise.all(runners);
  }

  /* ============================================================================
     角色卡片上「声音 / 资产」那几块（Cast）—— 素材库页与导演台的参考图选择共用一份
     ----------------------------------------------------------------------------
     以前只长在拍短剧页里：声音那一块要按**当前语音型号怎么定音色**渲染
     （preset 一排胶囊 / design 一个描述输入框 / clone 上传参考音频 / none 明说没配），
     素材库页要复用就只能整段抄走 —— 抄一份就会慢慢走样（「发现重复实现就收敛」）。
     这一层**只产字符串**：点击动作仍由各页自己绑（data-act 的名字两边一致），
     因为「画完之后要不要重拍、要不要写进某一集」是页面自己的事。
     ========================================================================== */
  /* 这张表是**出图模板**的名字，不是资产的「类别」。
     2026-10-05 起角色资产不再按类别分栏 —— 用户要的是「角色资产」**一个**功能：
     可以加任意种类、不限数量、每一张自己起名字。所以三视图 / 表情表 / 服装
     退化成**出图时选的一个模板**，出完存下来的只是一张名叫「三视图」的角色资产。
     界面因此不再有「表情图」「服装」这些单独的格子（那是第二份实现，
     用户加一张「雨天造型」或「侧脸特写」时无处安放）。 */
  return { applyVoiceRow, assignVoices, autoVoice, ttsErrText, ttsOnce, AUDIO_MIME, b64ToAudioBlobUrl, previewVoice, audioDuration, voiceOf, voiceCap, voiceCandPicks, voiceCands, cloneFromCands, cloneFromLibEntry, runPool };
}
