/* 助手域：供应方 / 组装 / 发送循环 —— 由 chat.js 按域机械拆出（纯搬移，不改逻辑与文案）。
   跨域状态住 state.js（活绑定读、setter 写），跨域函数经 deps 递入
   （后建域先给转发、调用时现取，与拆分前同一闭包里函数声明提升同义）。 */
import { autoRun, TOOL_OUT, CTX_ROOM, STALE_MAX, HIST, HIST_EACH, TURNS_CAP, RESULT_MAX, RESULT_PAGE, RESULT_KEEP, msgs, live, setChatLive, sending, setSending, aborter, setAborter, files, roundFiles, refs, SESS, acts, turns, setTurns, el, cap, $, contractTexts, contractsReady, tokenOf, redactOf, textUtilReady } from './state.js';

export function createChatSend(deps) {
  const {
    page, hostCtx, reg, compactCtx, sysNow, canLeave, save, saveSoon, saveFlush, push, shotFiles, clearFiles, fileBlock, attachMedia, shotRefs, clearRefs, refBlock, execRun, askOf, addStream, openPanel, note, TOOLS, ACTS, visibleActs, visibleTools, TOOL_ROUTE, actMeta, actRoute, actUndo, stampWrite, toolCap, CHAT_TOOLS,
  } = deps;

  /* ---------- 供应方 / 型号：只由设置页决定，抽屉不再放这两枚下拉 ----------
     唯一真相是设置页存的 sk_text_prov 与 sk_model_<keyId>（TextAI.prov / TextAI.model）；
     助手这里不存第二份选择，用户改设置后下一轮自动用新的。 */
  async function provNow() {
    const r = await reg();
    return TextAI.prov(r);
  }
  function modelNow(prov) {
    return prov ? (TextAI.model(prov) || '') : '';
  }
  let hintSeq = 0;
  async function paintHint() {
    const seq = ++hintSeq;
    let r;
    try { r = await reg(); } catch (e) { if (seq === hintSeq) el.hint.textContent = '读不到注册表：' + errText(e); return; }
    const cur = TextAI.prov(r);
    const model = modelNow(cur);
    /* 「这家能不能问」= 本机填了密钥 或 服务端 .env 配了。用 envHas 而不是 TextAI.usable：
       usable 读的那份 _envIds 在 /env-status 命中缓存时不会重建，会把「服务端配了」说成「没配」。 */
    const can = !!cur && (!!TextAI.key(cur) || await TextAI.envHas(cur));
    /* 装配那一轮与开面板那一轮并发时，装配那轮（带着更旧的设置）可能后回来 —— 只许最新一轮写，
       否则刚选好的型号会被抹回旧话。 */
    if (seq !== hintSeq) return;
    el.hint.textContent = !cur ? '缺文字 AI 供应商：去设置页「供应商与密钥 → 文字」'
      : (!model ? '还没选型号：去设置页「供应商与密钥 → 文字」'
        : (can ? '' : '还没配密钥，问了会报错'));
  }

  /* ---------- 一次回答：可能要查几次，每查一次在本机跑一条查询再问回去 ---------- */
  function compose(text, ctx, mayCall) {
    const hist = msgs.slice(0, -1).slice(-HIST).filter(m => m.r === 'me' || m.r === 'ai');
    let out = hist.length ? '【之前的对话】\n' + hist.map(m => (m.r === 'me' ? '用户：' : '助手：') + cap(m.t, HIST_EACH)).join('\n') + '\n\n' : '';
    /* 「任务出了什么结果」也要进上下文：note 那几条就是这件事的正文，
       以前只留在气泡里、下一轮模型完全看不到 —— 用户追问「刚才那个任务怎么样了」，
       助手只能说不记得。会话落盘后这里连刷新都还在（acts 也随会话存）。 */
    const notes = msgs.slice(0, -1).filter(m => m.r === 'note').slice(-3);
    if (notes.length) out += '【已经出了结果的任务（照这几条说，别猜）】\n'
      + notes.map(m => cap(m.t, 700)).join('\n---\n') + '\n\n';
    const fb = acts.slice(-6);
    if (fb.length) out += '【这台机器上刚发生过的动作】\n' + fb.map(x => x.动作 + '：' + x.结果 + ' · ' + x.说明).join('\n') + '\n\n';
    /* 画出来的那几张卡片也要说一句：用户看到的正是它们，
       下一句「第二张挺好」里的「第二张」指的就是这个顺序。不写这一句，
       模型只能看到自己复述过的那份文字，用户眼前的东西就变成了不存在的东西。 */
    const cards = msgs.slice(0, -1).filter(m => m.r === 'cards').slice(-2);
    if (cards.length) out += '【对话里画出来的卡片（用户眼前就是这些）】\n'
      + cards.map(m => m.t).join('\n') + '\n\n';
    const f = fileBlock();
    if (f) out += f + '\n';
    const rf = refBlock();
    if (rf) out += rf;
    if (ctx && ctx.list.length) out += '【已完成的查询】\n' + ctx.list.map(e => e.t).join('\n') + '\n';
    /* 当前界面：每次提问都带，不要求模型先 CALL overview。
       页面在 DOM 上的只读快照（web/core/page-context.js）；它变了的下一轮自动跟着变。 */
    const pc = (() => { try { return hostCtx(); } catch (e) { return null; } })();
    if (pc && typeof pc === 'object') out += '【当前界面（只读快照）】\n' + compactCtx(pc) + '\n\n';
    else if (typeof pc === 'string') out += '【当前界面】\n' + cap(pc, 300) + '\n\n';
    /* Skill：命中的那几份直接把正文带进来；没命中的只列清单，模型需要时用 skill 工具按需加载。
       「机器契约」排在 Skill 正文之后 —— Skill 只补充怎么写，输出格式不许被它改掉。 */
    const sk = (ctx && ctx.skills) || [];
    if (sk.length) out += '【这一轮加载的 Skill（照它写；下面的机器契约与输出格式优先）】\n'
      + sk.map(s => '## ' + s.name + '（' + s.id + '）\n' + (s.body || '')
        + (s.truncated ? '\n（正文过长，本轮只带了前 ' + s.truncatedChars + ' 字，共 ' + s.chars + ' 字）' : '')
        + (s.contract ? '\n机器契约（' + s.contract + '）：' + (contractTexts[s.contract] || '') : '')).join('\n\n') + '\n\n';
    const si = (ctx && ctx.skillIndex) || [];
    if (si.length) out += '【可用 Skill（本轮没加载；需要时你自己判断要不要 CALL: skill {"id":"…"} —— 回合内最多再按需读 2 份、总额度约 1000 token，超了会回「预算用完了」）】\n'
      + si.map(s => s.id + ' — ' + s.description + (s.triggers && s.triggers.length ? '（触发：' + s.triggers.join(' / ') + '）' : '')).join('\n') + '\n\n';
    out += '【这次的问题】\n' + text;
    if (!mayCall) out += '\n\n（这一轮先不要再查了：要么查询结果已经把上下文占满，再查只会挤掉更早的结果；要么同一个查询已经问了两遍还没换内容。'
      + '就按上面已有的结果回答，缺什么明说没查到。）';
    return redactOf(out);
  }
  /* 查询结果往上下文里加，并记账。**次数不设上限**（要查够为止）——
     真正兜住「一直查下去」的是上下文本身：超预算就从最早的开始挤掉，
     并且明写一句「那几条已经不在上下文里」。不写这一句，模型会拿记忆里的旧数字当现查到的报出来，
     而「数字只能来自查询结果」是这套东西最不能破的一条。
     被挤掉的那条连同它的去重键 k 一起没了，所以之后再 CALL 同一件事是允许的（也确实该允许）。 */
  function addCtx(ctx, s, k) {
    ctx.list.push({ k: k || '', t: s });
    ctx.keep += tokenOf(s);
    let n = 0;
    while (ctx.keep > CTX_ROOM && ctx.list.length > 1) { ctx.keep -= tokenOf(ctx.list.shift().t); n++; }
    if (n) ctx.list.unshift({ k: '', t: '（最早 ' + n + ' 条查询结果已经放不进上下文，被挤掉了；那部分的数据不要再凭记忆回答，缺什么就重新 CALL 一次。）' });
  }
  /* CALL / RUN 后面是「工具名 + JSON」，ASK 后面**直接跟一个 JSON 数组**（没有工具名）——
     所以工具名这一段做成可选的，三种前缀共用一条正则，靠「有没有名字」区分。
     名字那一组不会误吃 ASK 的载荷：载荷必是 [ 或 { 开头的 JSON，两个都不在 [a-zA-Z] 里。 */
  const INSTRUCTION = /^\s*(CALL|RUN|ASK)\s*[：:]\s*([a-zA-Z][\w-]*)?\s*([\s\S]*)$/;
  /* CALL / RUN 都不要求在第一行：模型常常先写两句人话再补一行。只认第一行的话，
     那种回答会被当成「它没打算查」，用户看到的就是一个没查数据的空泛答案。 */
  function parseInstr(out) {
    const lines = String(out || '').split('\n');
    const at = lines.findIndex(L => /^\s*(CALL|RUN|ASK)\s*[：:]/.test(L));
    if (at < 0) return null;
    const m = INSTRUCTION.exec(lines[at]);
    if (!m) return null;
    const tag = m[1].toUpperCase();
    const name = String(m[2] || '').toLowerCase();
    const raw = (m[3] || '').trim();
    const rest = lines.filter((L, i) => i !== at).join('\n').trim();
    if (!raw) return { tag, name, arg: {}, rest };
    try {
      const arg = JSON.parse(raw);
      return { tag, name, arg: (arg && typeof arg === 'object') ? arg : {}, rest };
    } catch (e) { return { tag, name, bad: true, raw: cap(raw, 300), rest }; }
  }
  /* 本轮不让再查时它还可能惯性写一行 CALL/RUN —— 那是给本机的指令，不是给用户看的正文 */
  const stripInstr = s => String(s || '').split('\n').filter(L => !/^\s*(CALL|RUN|ASK)\s*[：:]/.test(L)).join('\n').trim();

  /* 上游的安全过滤**不一定报错**：它 200 正常回来，把
     「User Safety: unsafe / Safety Categories: Harassment, Fraud/Deception」这样一整段
     直接写进 message.content（实测 OpenRouter 免费档就是这样）。
     照旧当成助手的回答显示出去，等于**把「这一次没答成」说成「它就是这么答的」** ——
     用户只会以为助手答完了，而模型没机会解释、也没机会换个说法重试。
     认出这种「整段正文其实就是一条拦截通知」就照实说，别替它包装成答案。 */
  function safetyBlockText(body) {
    const b = String(body == null ? '' : body).trim();
    if (!b || b.length > 400) return '';                       // 真的长回答里提到「安全」不算被拦
    /* 「一条通知」的样子：整行是 `键: 值` / `键=值`，不像句子。键限 ASCII 词字符与空格 ——
       所以「我查了一下：content_filter 那条设置没勾」这种**正常中文回答不会**被当成通知，
       而 `User Safety: unsafe` / `finish_reason=content_filter` 会。 */
    const lines = b.split('\n').map(x => x.trim()).filter(Boolean);
    const MARK = /user\s*safety|content[_ ]policy|safety\s*categor|content_filter|finish_reason|finishreason|prohibited[_ ]content|blocked\s+by/i;
    const NOTICE = /^[A-Za-z][A-Za-z0-9 ._-]{1,38}\s*[:=]\s*[^。！？]{1,160}$/;
    if (!lines.length || lines.length > 6) return '';
    if (!lines.some(L => MARK.test(L))) return '';              // 一个安全关键词都没有
    if (!lines.every(L => NOTICE.test(L))) return '';           // 只要有一行不是「通知」，就当它是正文
    const cats = (/safety\s*categor(?:y|ies)\s*[:=]\s*([^\n]+)/i.exec(b) || [])[1] || '';
    /* 这一句会走 push('err', …) —— 错误气泡是**纯 textContent**，不渲染 markdown，
       正文里写 ** 会把两个星号原样露在界面上 —— 别往里加标记。 */
    return '上游的安全过滤挡住了这一轮，没有作答'
      + (cats ? '（类别：' + cap(cats.trim(), 80) + '）' : '')
      + '。换个说法、撤掉那张图再试，或到设置页换一个型号。';
  }

  /* ---------- 回合（turn）：发送时冻结作用域，工具/动作/来源都记在这一轮上 ----------
     turns 只存结构化索引（不复制正文），正文仍在 msgs 的气泡里；刷新后工具活动与
     长结果入口都还在。v2 会话的 turns 是空数组，旧消息照旧渲染。 */
  const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  function turnScope() {
    const route = page();
    let pc = null;
    try { pc = hostCtx(); } catch (e) { pc = null; }
    return {
      route, readOnly: !!(pc && typeof pc === 'object' && pc.只读), skills: [],
    };
  }
  function turnOf(id) {
    for (const s of SESS.list) {
      const t = (s.turns || []).find(x => x && x.id === id);
      if (t) return t;
    }
    return null;
  }
  /* 长结果正文落 IndexedDB（Kv.at('chatResults') 已在 ui/kv.js 登记），
     turn 只留 resultId/大小/预览；清理按会话保留最近 RESULT_KEEP 份 + 7 天 TTL。 */
  async function toolResultStore(turn, name, text) {
    const K = window.Kv && window.Kv.at ? window.Kv.at('chatResults') : null;
    if (!K) return null;
    const id = uid('r_');
    try {
      await K.put(id, { id, sessionId: SESS.cur, turnId: turn && turn.id, tool: name, at: Date.now(), size: text.length, text });
    } catch (e) { return null; }
    try {
      const list = await K.entries();
      const cutoff = Date.now() - 7 * 864e5;
      const mine = list.filter(([, v]) => v && v.sessionId === SESS.cur).sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
      const drop = new Set(mine.slice(RESULT_KEEP).map(([k]) => k));
      list.forEach(([k, v]) => { if (v && v.at < cutoff) drop.add(k); });
      drop.forEach(k => K.del(k).catch(() => {}));
    } catch (e) {}
    return id;
  }
  async function toolResultRead(id, a) {
    const K = window.Kv && window.Kv.at ? window.Kv.at('chatResults') : null;
    if (!K) return { 错误: '这一层没有 IndexedDB，读不了长结果' };
    let rec = null;
    try { rec = await K.get(id); } catch (e) { rec = null; }
    if (!rec || typeof rec.text !== 'string') return { 错误: '没有这份长结果（可能已被清理）', resultId: id };
    const text = rec.text;
    const search = String((a && a.search) || '').trim();
    if (search) {
      const hits = [];
      let at = text.indexOf(search);
      while (at >= 0 && hits.length < 8) {
        hits.push({ offset: at, text: text.slice(Math.max(0, at - 200), Math.min(text.length, at + search.length + 400)) });
        at = text.indexOf(search, at + search.length);
      }
      return { resultId: id, 工具: rec.tool, 总字数: text.length, 关键词: search, 命中: hits, 说明: hits.length ? '只回了命中的片段；要更多就换 offset 翻页' : '没有命中' };
    }
    const offset = Math.max(0, Math.min(text.length, Number(a && a.offset) || 0));
    const limit = Math.max(200, Math.min(RESULT_PAGE * 2, Number(a && a.limit) || RESULT_PAGE));
    const next = offset + limit < text.length ? offset + limit : null;
    return { resultId: id, 工具: rec.tool, 总字数: text.length, offset, next, 内容: text.slice(offset, offset + limit) };
  }
  function pushTurnCard(turn) {
    if (!turn) return;
    if (!(turn.tools || []).length && !(turn.actions || []).length && !(turn.skills || []).length) return;
    push('turn', '', { turnId: turn.id });
  }

  async function runTool(name, arg, meta) {
    const t = TOOLS[name];
    if (!t) return { 错误: '没有这个查询：' + name, 可用: visibleTools(meta && meta.route) };
    const route = TOOL_ROUTE[name] || '*';
    if (route !== '*' && meta && meta.route && route !== meta.route) {
      return { 错误: '「' + name + '」只属于「' + route + '」，先切到那一页再问（不会替用户切页）' };
    }
    try { return await t.run(arg || {}, meta || {}); }
    catch (e) { return { 错误: cap(errText(e), 300) }; }
  }

  /* 发一次就得排他一次：sendNow() 从入口到 `sending++` 之间有好几个 await（取注册表 / 选型号 /
     补动作目录），那段时间 `live` 与 `sending` 都还是空的 —— 快速按两下 Enter 会两次越过
     里面那句「上一条还在写」，于是同一句话发出去两份、白花一轮 tokens。
     这一层只管「同一刻只允许一次 send 往里走」，不改 sendNow 内部的任何流程。 */
  let sendGate = false;
  function send(text) {
    if (sendGate) return Promise.resolve(false);
    sendGate = true;
    return sendNow(text).finally(() => { sendGate = false; });
  }
  async function sendNow(text) {
    const q = String(text == null ? '' : text).trim();
    /* 只带文件、一个字没打也是一次完整的发送（「把这张图看看」根本不用打字）。
       以前这里直接 return，于是「拖了图 → 按 Enter」毫无反应，
       看起来就是「文件发不出去」。占位文字要写明是用户没打字，
       别让助手以为用户真的只说了这一句。 */
    const onlyFiles = !q && (files.length > 0 || refs.length > 0);
    if (!q && !onlyFiles) return;
    if (live || sending) { note('上一条还在写，先按「停止」', 'warn'); return; }
    let r;
    try { r = await reg(); } catch (e) { push('err', errText(e)); return; }
    const prov = await provNow();
    const model = modelNow(prov);
    if (!prov) { push('err', '注册表里没有文字 AI 供应商，先去设置页配一家'); return; }
    if (!model) { push('err', '这一家还没有可选型号：到设置页「文字 AI」那一档里填一个调用名'); return; }
    openPanel();
    if (CHAT_TOOLS.ready()) { try { await CHAT_TOOLS.ready(); } catch (e) {} }
    if (contractsReady) { try { await contractsReady; } catch (e) {} }
    if (textUtilReady) { try { await textUtilReady; } catch (e) {} }
    /* 引用快照要在**清空输入框之前**算：正文是真相（改字即作废），
       快照靠正文里还对得上的标记来筛 —— 清空了就没得筛了。 */
    const refShot = shotRefs(el.ta.value);
    el.ta.value = '';
    const shot = shotFiles();
    /* 气泡上挂上这一条带了什么，**然后立刻把输入框上那排芯片清掉**：
       「发出去的东西还挂在输入框里」会被当成没发出去，于是再发一次（等于白花一轮 tokens）。
       摘要跟着消息落盘，刷新后也还在。 */
    const carry = {};
    if (shot.length) carry.fs = shot;
    if (refShot.length) carry.refs = refShot;
    push('me', q || (files.length ? '（只带了文件，没打字）' : '（只带了引用，没打字）'), Object.keys(carry).length ? carry : null);
    clearFiles();
    clearRefs();
    setAborter(new AbortController());
    busy(true);
    /* 这一轮的账：查了什么、提了什么动作（判据在这一处记一次，收据只读它）。
       以前全是散在气泡之间的灰色小条与确认卡片，用户要自己拼「这一轮我到底让它干了什么」——
       而「它查了 5 次」与「它提交了 1 个生成任务」的性质完全不同，
       前者不动数据、后者花钱了，两件事混在一条时间线里就看不出后者。 */
    const scope = turnScope();
    const turn = {
      id: uid('t_'), at: Date.now(), scope,
      user: { text: q, attachments: shot.map(f => ({ name: f.name || '', kind: f.kind || '' })),
        refs: refShot.map(r => ({ name: r.name || '', type: r.type || '', assetId: r.assetId || '', taskId: r.taskId || '' })), skillIds: [] },
      skills: [], assistant: { text: '' }, tools: [], actions: [],
      changed: { nodes: [], edges: [], clips: [], subtitles: [] },
      sources: [], status: 'ok', error: '',
    };
    turns.push(turn);
    if (turns.length > TURNS_CAP) setTurns(turns.slice(-TURNS_CAP));
    save();
    const ctx = { list: [], keep: 0, 查过: [], 做过: [], turn, scope };
    /* Skill 在开跑前一次取好：命中的两份连正文带进来，其余只列索引（模型要时再用工具加载）。
       取不到就当这一轮没有 Skill —— 它只是补充写法，不该把问答拖死。 */
    try {
      if (window.WbSkills) {
        const items = await window.WbSkills.list();
        ctx.skillIndex = items.filter(x => x.enabled).slice(0, 24)
          .map(x => ({ id: x.id, description: x.description || '', triggers: x.triggers || [] }));
        /* 用户点名（问题里写着 id / 名字）= 钉死指定优先（opts.pinned）；
           没点名的走触发词自动补位 —— 钉了就不再自动换，给「我不喜欢它自己选」留一档。 */
        const pins = items.filter(x => x.enabled && (q.includes(x.id) || (x.name && q.includes(x.name))))
          .map(x => x.id).slice(0, 2);
        ctx.skills = await window.WbSkills.activeFor(page(), [q].concat(shot.map(f => f.name || '')).join(' '), { pinned: pins });
        turn.skills = (ctx.skills || []).map(s => ({
          id: s.id, name: s.name || s.id, version: s.version || 1,
          contentHash: String(s.contentHash || ''),
          chars: Number(s.chars) || String(s.body || '').length,
          truncated: !!s.truncated, truncatedChars: Number(s.truncatedChars) || 0,
          tokens: Number(s.tokens) || 0,
        }));
        turn.user.skillIds = turn.skills.map(s => s.id);
        turn.scope.skills = turn.skills.map(s => ({ id: s.id, name: s.name, version: s.version, contentHash: s.contentHash }));
        save();
      }
    } catch (e) {}
    let stale = 0;                         // 连续几轮只查了重复的东西
    let rejKey = '', rejHit = 0;           // 同一条 RUN 被连着拒了几次（见 stopRun）
    try {
      /* 从这一刻起这段会话归本轮独占（finally 里释放）：切会话 / 新建 / 清空 / 删这段都走
         canLeave()，那一条判据现在看的是整个 send 区间，不再只看正在流式写字的那一段。 */
      setSending(sending + 1);
      /* 查询次数不设上限：模型要查几次就查几次。退出只看三件事 —— 它自己交出了正文（不再写 CALL/RUN）、
         查询结果把上下文占满了、或者同一个查询连着问 STALE_MAX 遍还没换内容（唯一的兜底）。 */
      for (let round = 0; ; round++) {
        /* 按了停止就不再起新的一轮：工具轮之间停止时请求已经断掉，这里只负责收尾 */
        if (aborter && aborter.signal.aborted) { stopTurn(turn, ''); return; }
        const mayCall = ctx.keep < CTX_ROOM && stale < STALE_MAX;
        const st = addStream();
        setChatLive(st);
        let out = '';
        /* 随附素材只在第一轮带（查询轮不需要看图 / 听音，省 tokens 也省一次编码） */
        const att = round === 0 ? await attachMedia(prov, model) : { media: [], note: '' };
        try {
          out = await TextAI.chatStream(r, sysNow(ctx.scope), compose(q, ctx, mayCall),
            { signal: aborter.signal, model, media: att.media, noTools: true }, (p, k) => st.push(p, k), prov);
        } catch (e) {
          const got = st.text();
          setChatLive(null); st.drop();
          /* 用户按了「停止」：按**主动停止**收尾 —— 已写出来的字照常显示，不弹错误卡、
             不给「重发」胶囊、也不把原话回填进输入框（那是「失败要重来」的路径，
             停止是「我不要了」，两件事混在一起，界面上就成了停止完还催着重发）。 */
          if (e && (e.name === 'AbortError' || (aborter && aborter.signal.aborted))) { stopTurn(turn, got); return; }
          const m = errText(e);
          /* 断在半路的这一轮：把原话**留在输入框里**并给一颗「重发」。
             以前 `el.ta.value=''` 是在发请求**之前**清的，失败后只剩一行原因文字，
             想再问一遍得把原话重新打一遍 —— 而同一个 App 里的「AI 润色」面板是有「重新润色」的。 */
          const tip = got ? got + '\n\n（这次写到这儿断了：' + m + '）' : m;
          turn.status = 'error'; turn.error = cap(m, 400); saveSoon();
          push(got ? 'ai' : 'err', tip, null, { again: q, files: shot });
          try { el.ta.value = q; } catch (e2) {}
          return;
        }
        setChatLive(null); st.drop();
        const ins = mayCall ? parseInstr(out) : null;
        if (!ins) {
          const body = stripInstr(out);
          /* 整段正文只是上游的一条拦截通知时，**别当助手的回答显示**（见 safetyBlockText）。 */
          const blocked = safetyBlockText(body);
          if (blocked) { turn.status = 'error'; turn.error = blocked; saveSoon(); push('err', blocked); return; }
          /* 空正文要分开说：一句「只写了查询」是给错的原因 —— 它可能一个字都没回（型号不对 / 上游抽风），
             也可能被指令行占满。原因不一样，用户下一步该做的事也不一样。 */
          if (body) { turn.assistant.text = body; saveSoon(); push('ai', body + (att.note ? '\n\n（' + att.note + '）' : '')); }
          else {
            turn.status = 'error'; turn.error = '没有正文'; saveSoon();
            push('err', /^\s*(CALL|RUN|ASK)/i.test(out)
              ? '它这次只写了' + (/^\s*RUN/i.test(out) ? '提交' : /^\s*ASK/i.test(out) ? '反问' : '查询') + '、没给正文。把要求说具体一点，或换个型号再问。'
              : '这一家一个字也没回，换个型号再问一次。');
          }
          return;
        }
        /* ASK：模型拿不准的时候（该用哪一家、要不要先清掉旧任务）把选项摆出来让用户点。
           它是**问**，不是动作 —— 所以不走确认卡片、也不动任何本机数据；
           画完就结束这一轮（`return`），因为下面每一步都该由用户的回答来决定。 */
        if (ins.tag === 'ASK') {
          const qs = askOf(ins.arg);
          if (!qs.length) {
            addCtx(ctx, '> ASK 没解析出题目。写成 [{"q":"问题","options":["候选1","候选2"]}]：q 是问题，options 是可点选的候选（每题至少两个；用户也可以在每题的自由输入框里自己写）。\n');
            push('step', '选择框没画出来（题目格式不对），退回去重写');
            continue;
          }
          push('ask', '', { qs: qs, turnId: turn.id });
          turn.assistant.text = ins.rest || '';
          saveSoon();
          return;
        }
        const isAct = ins.tag === 'RUN';
        const table = isAct ? ACTS : TOOLS;
        const what = isAct ? '动作' : '查询';
        /* 同一条 RUN 连着被本机拒两次就收这一轮。拒因是写回上下文的，但模型下一轮多半照抄同一句再问一遍，
           而每一次「再问一遍」都是一次真请求 —— 查询那一路有 stale 计数兜着，这一路以前没有：
           实测一个没登记的动作能转 502 轮。 */
        const rkey = isAct ? ins.name + ' ' + (ins.raw || JSON.stringify(ins.arg || {})) : '';
        const stopRun = () => {
          if (!isAct) return false;
          rejHit = rkey === rejKey ? rejHit + 1 : 1; rejKey = rkey;
          if (rejHit < 2) return false;
          turn.status = 'error'; turn.error = '同一条指令连着被拒两次'; saveSoon();
          push('err', '这一条「' + ins.name + '」本机连着拒了两次，这一轮就到这里：'
            + '把缺的那一项照实告诉用户。');
          return true;
        };
        if (!table[ins.name]) {
          addCtx(ctx, '> ' + what + ' ' + ins.name + ' 不存在。可用：' + (isAct ? visibleActs(ctx.scope.route) : visibleTools(ctx.scope.route)).join(' / ') + '。\n');
          push('step', '它想' + (isAct ? '做' : '查') + '「' + ins.name + '」，没有这一项');
          if (stopRun()) return;
          continue;
        }
        /* 跨页硬调：清单里已经按 route 过滤，但模型可能凭记忆写一个别的域的工具。
           这里明确拒绝并让它告诉用户先切页 —— 不替用户切页、也不静默当成没这个工具。 */
        const needRoute = isAct ? actRoute(ins.name) : (TOOL_ROUTE[ins.name] || '*');
        if (needRoute !== '*' && needRoute !== ctx.scope.route) {
          addCtx(ctx, '> ' + what + ' ' + ins.name + ' 只属于「' + needRoute + '」，现在在「' + ctx.scope.route + '」：没有执行。让用户先切到那一页，或改用这一页可用的工具。\n');
          push('step', '「' + ins.name + '」只属于「' + needRoute + '」，没执行（先切页）');
          if (stopRun()) return;
          continue;
        }
        if (ins.bad) {
          /* 不吞掉、也不自己动手补全：把原话退回让它重写（猜参数=查错东西 / 提交错东西，比查不到更坏） */
          addCtx(ctx, '> ' + what + ' ' + ins.name + ' 的参数不是合法 JSON：' + ins.raw + '。重写这一行，JSON 放在一行里。\n');
          push('step', '「' + ins.name + '」的参数没写对，退回去重写');
          if (stopRun()) return;
          continue;
        }
        if (isAct) {
          /* fail-closed：目录没装成时这一条不执行，也不退回直接调 ACTS（见 regClosed）。
             宁可让用户看见「这一步没做」，也不能让一条花钱的写在没有 planToken、
             没有幂等键、没有串行锁的情况下跑出去。 */
          if (!CHAT_TOOLS.registry()) {
            const why = CHAT_TOOLS.regClosed();
            addCtx(ctx, '> 动作 ' + ins.name + ' 被拒绝：' + why + '\n');
            push('step', '「' + ins.name + '」这一步没做：动作目录没装成，刷新页面重试');
            if (stopRun()) return;
            continue;
          }
          let chk = null, planId = '', opId = uid('op_');
          /* 导演台写动作的 CAS 凭据在这一处现读现补（模型不填、也填不对）。 */
          const arg = stampWrite(ins.name, ins.arg || {}, opId);
          ins.arg = arg;
          try {
            const p = await CHAT_TOOLS.registry().plan(ins.name, arg, { route: page(), operationId: opId });
            if (!p.ok) chk = { err: p.reason || '动作被拒绝' };
            else { planId = p.planId; chk = p.plan || {}; }
          } catch (e) { chk = { err: cap(errText(e), 300) }; }
          if (chk && chk.err) {
            addCtx(ctx, '> 动作 ' + ins.name + ' 没过校验：' + chk.err + '。改对再提，或者直接告诉用户缺什么。\n');
            push('step', '「' + ins.name + '」没过校验：' + cap(chk.err, 160) + ' —— 退回去改');
            if (stopRun()) return;
            continue;
          }
          const m = push('run', chk.说明, { act: ins.name, arg: ins.arg, 人话: chk.人话, st: '', 钉: chk.钉, planId: planId, turnId: turn.id, opId: opId });
          /* 回合里的动作条目：提案时是 awaiting，执行后由 execRun 回填 state/changedIds。
             operationId 让同一意图在 24 小时内重复执行时直接返回上次结果（注册表去重）。 */
          const aIdx = turn.actions.length;
          turn.actions.push({
            id: uid('a_'), planId, operationId: opId,
            /* 取不到登记时按「写了东西」记账，不按只读：这一行是给收据与轮次账本用的，
               念错方向的代价是「明明改了数据却说没改」，宁可说重。 */
            effect: actMeta(ins.name).effect || 'write',
            state: 'awaiting',
            resultText: '', changedIds: [], undo: actUndo(ins.name),
          });
          m.aid = turn.actions[aIdx].id;
          turn.assistant.text = chk.说明 || '';
          save();
          /* 记进这一轮的账（收据要念它）：动作**被采纳**就算「做过」——
             即使用户还没点执行，卡片已经摆在他面前了，说「没有改动任何数据」会不准确。
             那张卡片自己会写明「等你确认」。 */
          ctx.做过.push({ 名: ACTS[ins.name] && ACTS[ins.name].title || ins.name, 等确认: true });
          if (ins.rest) push('step', cap(ins.rest, 120));
          /* 设置里勾了「执行前不用我点确认」时，卡片照画（写了什么、成没成都要看得见），
             只是不等人那一下点击。校验在上面已经全做完了，所以这里没有任何东西被跳过。 */
          if (autoRun()) {
            m.auto = true;
            push('step', '按设置里「执行前不用确认」直接提交');
            execRun(m);
          }
          return;                       // 本轮到此为止（等点击，或上面那一句已经提交）
        }
        /* 同一轮里完全相同的一次查询不重复跑：结果已经在这条上下文里，重跑只是白花 tokens。
           去重键跟着结果一起被挤掉，所以它真的不在上下文里时，重新 CALL 是对的。
           （这一支也必须往上下文里写一句 —— 什么都不写的话，模型问一遍、我们不答、它再问，
             没有次数上限就永远转下去。） */
        const k = ins.name + ' ' + JSON.stringify(ins.arg || {});
        if (ctx.list.some(e => e.k === k)) {
          stale++;
          addCtx(ctx, '> 查询 ' + ins.name + '：这一轮里已经查过同一份，没有重查 —— 结果就在上面那几条里，别再问同一件事。\n');
          push('step', ins.name + ' 刚才查过同一份，没重查');
          /* 兜底要把「问不通」这件事告诉模型本身：只闷在代码里的话，它下一轮还会照原样重问，
             用户看到的就是「这个问题没人回答」。 */
          if (stale >= STALE_MAX) {
            addCtx(ctx, '> 兜底：' + ins.name + ' 连着 ' + stale + ' 次没有拿到新结果，可能问不通了 —— '
              + '换一个问法，或用更具体的查询（例如 task_detail 查那一条）。不要原样重问。\n');
            push('step', ins.name + ' 连续 ' + stale + ' 次没新结果：让它换个问法');
          }
          continue;
        }
        const ti = {
          id: uid('tu_'), name: ins.name, effect: 'read', state: 'running',
          argsDigest: cap(JSON.stringify(ins.arg || {}), 200), startedAt: Date.now(), endedAt: 0,
          resultId: '', size: 0, error: '',
        };
        turn.tools.push(ti);
        const res = await runTool(ins.name, ins.arg, { route: ctx.scope.route, turn, ctx });
        let raw = '';
        try { raw = typeof res === 'string' ? res : JSON.stringify(res, null, 1); }
        catch (e) { raw = String(res); }
        let txt = '', resultId = '';
        /* 裁剪档位按工具声明来（chat-tools 的 TOOL_CAP）：大列表短、单文件 / 逐行明细长。
           落盘存全文的阈值也跟着抬到这一档，否则「20000 字」的档位会被 8KB 的存储线先截掉。 */
        const maxOut = toolCap(ins.name) || TOOL_OUT;
        const storeMax = Math.max(RESULT_MAX, maxOut);
        if (raw.length > storeMax) {
          resultId = (await toolResultStore(turn, ins.name, raw)) || '';
          txt = resultId
            ? raw.slice(0, 1500) + '\n…（全文 ' + raw.length + ' 字，已存成 ' + resultId
              + '；要更多就 CALL: tool_result_read {"resultId":"' + resultId + '","offset":0}）'
            : cap(raw, maxOut);
        } else txt = cap(raw, maxOut);
        ti.state = res && res.错误 ? 'error' : 'ok';
        ti.endedAt = Date.now();
        ti.resultId = resultId;
        ti.size = raw.length;
        ti.error = res && res.错误 ? cap(String(res.错误), 200) : '';
        saveSoon();
        /* 一行说清「查了什么 + 拿到多大一份」：查询名与结果大小是同一条事实的两半，不分成两条 */
        push('step', '查了 ' + ins.name + '(' + cap(JSON.stringify(ins.arg || {}), 120) + ') → ' + raw.length + ' 字'
          + (resultId ? ' · 长结果 ' + resultId : '')
          + (ins.rest ? ' · ' + cap(ins.rest, 90) : ''));
        stale = 0;
        ctx.查过.push({ 名: ins.name, 字: txt.length });
        addCtx(ctx, '> 查询 ' + ins.name + '(' + cap(JSON.stringify(ins.arg || {}), 200) + ') 的结果：\n' + txt + '\n', k);
      }
    } finally {
      setSending(Math.max(0, sending - 1));
      busy(false);
      setAborter(null);
      setChatLive(null);
      /* roundFiles **故意不清**：它就是「助手这一头现在能看到的附件」。
         清了的话下一轮追问「第二张里是什么」就没得答、生成卡片上的附件序号也会指空。
         下一轮 send() 会用新的快照顶掉它。 */
      saveFlush();                    // 一轮收尾：把攒着的几次 save 冲成一次，落盘停在回合边界
      pushReceipt(ctx);
      pushTurnCard(turn);
    }
  }

  /* 用户按「停止」后的收尾（catch 的 abort 分支与工具轮顶的早退共用这一份）：
     已写出来的字照常留着，气泡后注一句「已停止」；不弹错误卡、不给「重发」胶囊、
     也不把原话回填输入框 —— 停止是「我不要了」，不是「失败要重来」，两条路必须分开。
     turn.status 用 'stopped'（消费方只认 'error' 判失败，'stopped' 不算）。 */
  function stopTurn(turn, got) {
    turn.status = 'stopped';
    turn.assistant.text = got || '';
    save();
    push(got ? 'ai' : 'step', got ? got + '\n\n（已按停止结束）' : '已停止');
  }
  /* 一轮结束的**收据**：一句话说清「这一轮查了什么、改了什么」。
     为什么要有：那一串灰色小条是按时间排的查询流水，用户得自己数、自己拼；
     而「查了 5 次」与「提交了 1 个生成任务（任务号 xxx）」是完全不同的两件事 ——
     前者不动任何数据，后者花了钱。没有收据时用户在意的永远是后者，却只能从一堆灰条里翻。
     写清「没有改动任何数据」也重要：那正是用户最想知道的一句（这一轮我只查了，什么都没动）。
     只读ctx 上那两份账，不自己另记一份。 */
  function pushReceipt(ctx) {
    const q = (ctx && ctx.查过) || [], d = (ctx && ctx.做过) || [];
    if (!q.length && !d.length) return;
    const uniq = [];
    for (const x of q) if (uniq.indexOf(x.名) < 0) uniq.push(x.名);
    const parts = [];
    if (uniq.length) parts.push('查了 ' + uniq.length + ' 项（' + uniq.slice(0, 5).join(' / ') + (uniq.length > 5 ? ' 等' : '') + '）');
    if (d.length) parts.push('动了 ' + d.length + ' 处本机数据（' + d.map(x => x.名).join('、') + '）');
    else parts.push('没有改动任何数据');
    push('step', '这一轮：' + parts.join('；') + '。');
  }
  /* 「正在写…」的进度提示。
     以前只把「停止」那颗放出来，而上游**连上不吐字也不断开**时界面上永远停在这一句：
     用户既不知道等了多久，也判断不了是卡住了还是在慢慢想。带等待时长之后，
     「已等 40 秒」与「已等 3 分钟」给人的判断完全不同 —— 后者该停了。
     阈值取三档：30 秒开始报时长，90 秒起劝一句「还等着，也可以按停止」，180 秒起建议重试。
     判据只有这一个计时器；停/完成/出错都要清它（不清就会在下一轮继续倒数）。 */
  let busyTimer = 0, busySince = 0;
  function busy(on) {
    el.send.disabled = !!on;
    el.stop.hidden = !on;
    if (el.attach) el.attach.disabled = !!on;
    clearInterval(busyTimer); busyTimer = 0;
    if (!on) { busySince = 0; return; }
    busySince = Date.now();
    let last = '';
    busyTimer = setInterval(() => {
      if (!live) return;
      const sec = Math.round((Date.now() - busySince) / 1000);
      const box = el.body && el.body.querySelector('.ac-live');
      if (!box) return;
      let tip = '正在写…（已等 ' + sec + ' 秒）';
      if (sec >= 180) tip += ' · 可以按「停止」后重试一次';
      else if (sec >= 90) tip += ' · 不想要了就按「停止」';
      /* 只在真的变了的时候改 DOM：每 200ms 覆一次会把正在流出来的字打断/重排 */
      if (tip === last) return;
      last = tip;
      let h = box.querySelector('.ac-live-tip');
      if (!h) { h = document.createElement('div'); h.className = 'ac-live-tip'; box.appendChild(h); }
      h.textContent = tip;
    }, 1000);
  }


  return {
    provNow, modelNow, hintSeq, paintHint, compose, addCtx, INSTRUCTION, parseInstr, stripInstr, safetyBlockText, uid, turnScope, turnOf, toolResultStore, toolResultRead, pushTurnCard, runTool, sendGate, send, sendNow, stopTurn, pushReceipt, busyTimer, busy,
  };
}
