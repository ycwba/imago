/* 助手工具目录 · 生成动作的校验与执行，门面装配见 ../chat-tools.js。 */
export function createChatToolsGen(S) {
  const { K_NOTICE, LOCAL_SRC, VAL_ZH, addWatch, cap, caps, ctxFiles, getREG, reg, usableMap } = S;

  /* ============================================================================
     写入动作表：check 只读、纯校验；卡片画出来之前必须校验完，
     所以不可能出现「点执行才撞错」。run 才是真发请求的那一步，只在用户点「执行」时调。
     ========================================================================== */
  /* 素材来源只有三种写法，都在本机解释成「要不要先取字节」：
     { file: 序号 } → 抽屉里的附件；{ url: '/asset/la_x' 或 '/getv?url=…' } → 本机读得到的地址；
     { asset: 'la_x' } 走本机文件，{ asset: '平台资产号' } 直接引用（那种号上游自己认得，
     拼成 /asset/<id> 反而 404 —— 那条路由只服务本工作台落盘的产物）。 */
  function inputSrc(en) {
    if (!en || typeof en !== 'object') return null;
    if (Number.isFinite(Number(en.file))) {
      const rec = ctxFiles()[Number(en.file)];
      if (!rec) return null;
      /* File 优先；blob: 是会话期内存那一份（附件不落本机资产库，这就是它的字节来源）；
         老会话记录里可能还有 /asset/ 的历史条目，照旧认。 */
      const v = rec.file || ((rec.src || '').startsWith('blob:') ? rec.src : '') || (LOCAL_SRC.test(rec.src || '') ? rec.src : '');
      return v ? { kind: 'bytes', val: v } : null;
    }
    if (en.asset) {
      const s = String(en.asset).trim();
      if (!s) return null;
      return s.startsWith('la_') ? { kind: 'bytes', val: '/asset/' + s } : { kind: 'assetId', val: s };
    }
    if (en.url) {
      const u = String(en.url).trim();
      /* 只接本机地址：外网直链要么先收藏进资产库，要么走 files，别让助手把素材寄到别处 */
      if (!/^(\/asset\/|\/getv\/|\/local-assets\/)/.test(u)) return null;
      return { kind: 'bytes', val: u };
    }
    return null;
  }
  /* 「输入项」那行只描述来源，具体形状由 registry 的 inputTemplates 决定 */
  function inputNote(en, idx) {
    if (Number.isFinite(Number(en.file))) {
      const rec = ctxFiles()[Number(en.file)];
      return rec ? '第 ' + Number(en.file) + ' 个附件「' + rec.name + '」（' + rec.kind + '，' + window.fmtBytes(rec.size) + '）'
        : '第 ' + Number(en.file) + ' 个附件（已经不在了）';
    }
    if (en.asset) return (/^la_/.test(String(en.asset)) ? '本机资产 ' : '平台资产 ') + cap(String(en.asset), 40);
    if (en.url) return '本机地址 ' + cap(String(en.url), 60);
    return '第 ' + idx + ' 项（没写来源）';
  }
  /* --------------------------------------------------------------------------
     工序的中文短名 —— 界面上给用户看的那一份。
     TOOLS 表里只有 id（模型看的是 id，`doc` 是长说明，短的没法直接用）；
     副驾台把一轮的工具调用收成一条「工序脊」，节点上要写人话。
     这一份是**展示层**的映射，与 TOOLS 一一对应；漏了不猜 —— 回落成 id。
     加新工具时记得在这里补一条（判据 tests/chat-tools.mjs 盯着一一对应）。
     -------------------------------------------------------------------------- */
  const TOOL_ZH = {
    skill: '读一份 Skill', overview: '看本机现状', tasks: '查这批任务', history: '查历史任务',
    models: '看有哪些型号', model: '查型号声明', chars: '查素材库', find: '找一找',
    fav: '查收藏', assets: '查本机资产', prompts: '查提示词归档', usage: '查用量',
    settings: '查设置', doctor: '体检这台机器', credits: '查余额', page_state: '看当前界面',
    go: '切到那一页', files: '查附件', read_file: '读文件', tool_result_read: '读长结果',
    web_search: '联网搜', web_read: '读那个网页', timeline_get: '读时间线', timeline_history: '时间线的历史',
    subtitle_list: '看字幕清单', subtitle_export_srt: '导出字幕', media_info: '看媒体信息',
    media_frames: '抽帧', media_transcription: '语音转写', export_status: '看导出状态',
    export_list: '看导出清单', asset_open: '取素材字节', task_detail: '查任务详情',
  };
  const toolZh = name => TOOL_ZH[String(name || '')] || String(name || '');

  /* 单个参数按型号声明校验：判据在 `web/domain/gen-rules.js` 的 `GenRules.checkParam`（全站一份），
     这里只把那条结构化的错翻成要对模型说的话。 */
  function paramErrZh(e) {
    const a = e || {};
    switch (a.why) {
      case 'not-standard': return '参数「' + a.key + '」不是通用字段，型号声明里能带什么参数请用 model 查询看 options';
      case 'no-value': return a.key + ' 没给值';
      case 'undeclared': return '型号「' + a.modelId + '」没声明 ' + a.field + '，不能发 ' + a.key;
      case 'count-min': return 'count 要 ≥1 的整数';
      case 'count-max': return 'count 最多 ' + a.max + '（型号声明的 max_outputs）';
      case 'duration-nan': return 'duration 要秒数';
      case 'duration-range': return 'duration 要在 ' + a.from + '–' + a.to + ' 秒之间（型号声明）';
      case 'duration-steps': return 'duration 只能取 ' + (a.steps || []).join(' / ') + '（型号声明的档位）';
      case 'not-in-list': return a.key + '「' + a.want + '」不在型号声明的取值里：' + (a.decl || []).join(' / ');
      default: return '参数取值不在这一型号的声明里：' + (a.key || '');
    }
  }
  /* 「为什么这一单提交不了」的那一句：结论码由 GenRules 给，措辞由助手给。
     工作台那侧把同一个 code 翻成另一套说法 —— 说法可以不同，拦不拦必须相同。
     `ctx` 只用于措辞（可提交的平台清单、用户写的那个平台名要说给他听），不参与判据。 */
  function genBlockText(v, ctx) {
    const A = (v && v.args) || {};
    const c = ctx || {};
    const a = c.a || {};
    const p = c.p || null;
    switch (v.code) {
      case 'no-provider': {
        const can = ((c.r || {}).providers || []).filter(x => x.kind !== 'text');
        return '没有平台 id「' + (a.provider || '') + '」。能提交的是：'
          + can.map(x => x.id + '（' + window.provKindZh(x.kind) + '）').join(' / ');
      }
      case 'kind-text': return '文字 AI 是助手自己对话用的，不是提交生成任务的地方';
      case 'kind-audio': return '语音是同步合成、上游没有任务号可跟，合成与落盘那套管子在工作台的音频那一栏里（含音色复刻的参考音频处理），助手不另写一份。要合成请去工作台（go {"page":"studio.html?t=audio"}）';
      case 'key-not-configured': return '「' + (A.name || '') + '」还没配密钥，提交一定失败（设置页配好再来）';
      /* 停用是**本机**的开关（sk_off_<kid>，各页下拉按它过滤），不在注册表里也不在白名单里：
         助手能替你提交、却不能替你把它重新启用 —— 那就照实拦下来并说清去哪开。 */
      case 'provider-off': return '「' + (A.name || '') + '」你在设置页里停用了（各页的下拉都没有它）。要去设置页「供应商与密钥」重新启用再提交，这个开关助手不替你动';
      case 'no-model': return '「' + (A.id || (p && p.id) || '') + '」没有型号「' + (a.model || '') + '」。这一家的型号：' + (A.ids || []).join(' / ');
      case 'empty-prompt': return 'generate 要写 prompt（提示词）';
      case 'param-value': return paramErrZh(A);
      case 'slot-shape': {
        if (A.why === 'over' && (A.over || []).length) {
          const x = A.over[0];
          return x.role + ' 最多 ' + x.max + ' 个（型号声明），这次给了 ' + x.got + ' 个';
        }
        if (A.why === 'missing' && (A.missing || []).length) {
          const x = A.missing[0];
          return '这个型号必须给 ' + x.role + '（至少 ' + x.min + ' 个），这次给了 ' + x.got + ' 个';
        }
        const bad = [...new Set((A.rejected || []).map(x => x.role))];
        return '型号「' + (A.modelId || '') + '」不接受输入槽位：' + bad.join(' / ')
          + '。它接受的是：' + (A.declared || []).join(' / ');
      }
      case 'slot-pairs': return '这些槽位不能同时用（不同组互斥）：' + (A.conflicts || []).map(x => x.join(' + ')).join('；');
      case 'slot-source': return 'inputs 第 ' + A.i + ' 项取不到来源（file 序号要指向 files 查询里存在的附件，或用本机 asset 号）';
      case 'slot-template': return '注册表没声明 ' + (A.role || '（没写 role）') + ' 的提交形状，这个槽位发不出去';
      case 'slot-bytes': return '「' + (A.name || '') + '」' + window.fmtBytes(A.bytes || 0) + ' 超过 ' + A.role
        + ' 的单文件上限 ' + window.fmtBytes(A.maxBytes || 0);
      case 'slot-accept': return '「' + (A.name || '') + '」是 ' + (A.mime || '') + '，' + A.role + ' 只收 ' + (A.accept || '');
      case 'shape-field': return '生成设置里的扩展字段不合格：' + (A.why || '');
      case 'tts-way': case 'char-limits': return A.why || '语音的判据没过（助手不提交语音，走到这一条说明判据接错了）';
      case 'attachment-drift': {
        const w = (A.list || []).map(x => '第 ' + x.idx + ' 个（卡片上原本是「' + cap(x.name, 40) + '」）').join('、');
        return '附件已经变了：' + w + ' —— 现在那个位置不是它了（被移走、被换掉，或者你新加了附件把顺序挪了）。'
          + '这份素材不能凭序号猜，请重新问一次，让卡片按现在这份附件重画';
      }
      default: return '这一组参数提交不了（' + v.code + '）：判据这一侧还没有对应的说法，请把 code 报出来';
    }
  }

  async function genCheck(a, pin) {
    if (!a || typeof a !== 'object') return { err: 'generate 的参数要是一个 JSON 对象' };
    /* 判据没装载完就**不提交**（与动作注册表那侧同一立场：拿不到判据不等于判据通过）。 */
    if (!window.GenRules || !GenRules.whyNot) return { err: '提交判据没装载完（web/domain/gen-rules.js 没加载），这一单不提交' };
    const r = await reg();
    await caps(r);
    const ref = String(a.provider || a.prov || '').trim();
    const p = Api.prov(ref);
    const prompt = String(a.prompt == null ? '' : a.prompt).trim();
    const ins = Array.isArray(a.inputs) ? a.inputs : [];
    const attachments = ctxFiles();
    /* 素材折成判据要的 plain 数据：来源取不取到、多大、什么类型。
       拿不到的递 null = 那两条不适用，而不是在这里自己再判一遍 ——
       工作台那侧只有「每个槽位几条」，本来就没有附件序号这回事。 */
    const mats = ins.map((en, i) => {
      const src = inputSrc(en);
      const idx = Number(en && en.file);
      const rec = Number.isFinite(idx) ? attachments[idx] : null;
      return { role: String((en && en.role) || '').trim(), source: !!src,
        bytes: rec && Number.isFinite(Number(rec.size)) ? Number(rec.size) : null,
        mime: String((rec && rec.mime) || ''), name: String((rec && rec.name) || '') };
    });
    const m = p ? ((p.models || []).find(x => x && (x.id === a.model || x.name === a.model)) || null) : null;
    /* 密钥这一条只能异步问（本地填的 + 服务端 .env 里有的），所以先算好再递给判据。 */
    let keyConfigured = null;
    if (p && p.kind !== 'text' && p.kind !== 'audio') keyConfigured = !!(await usableMap(r))[Api.keyId(p)];
    const v = GenRules.whyNot({ surface: 'assistant', provider: ref, prov: p, kind: p ? p.kind : '',
      model: m || a.model, prompt, params: a.params || a.options || {}, materials: mats,
      attachments, pin, keyConfigured });
    if (v) return { err: genBlockText(v, { r, a, p, m }) };

    const params = {};
    for (const [k, val0] of Object.entries(a.params || a.options || {})) {
      const c = GenRules.checkParam(m, k, val0);
      if (c.错) return { err: paramErrZh(c.错) };      // 判据已经过一次，这里只取归一化后的值；留一道兜底
      params[k] = c.值;
    }
    const 参数行 = Object.entries(params).map(([k, v]) => (VAL_ZH[k] || k) + '：' + v);
    /* 卡片上写的是「素材 ← 附件第 0 个（猫.png）」，靠的是**画卡片那一刻**的序号。
       卡片挂着的时候用户又加/删/换了一个附件，序号就会漂到别的文件上 ——
       复核（按序号 + 名字 + 本机地址）在 GenRules 那一份里，这份 钉 是给卡片与执行时用的。 */
    const 钉 = ins.map((en, i) => {
      const idx = Number(en && en.file);
      const rec = Number.isFinite(idx) ? ctxFiles()[idx] : null;
      return rec ? { slot: i, idx, name: String(rec.name || ''), src: String(rec.src || '') } : null;
    }).filter(Boolean);
    const 素材行 = ins.map((en, i) => en.role + ' ← ' + inputNote(en, i));
    const 页 = '工作台';
    return {
      说明: '提交到「' + (p.name || p.id) + '」（' + p.id + '）· 型号 ' + m.id + ' · ' + 参数行.length + ' 个参数 · ' + 素材行.length + ' 个素材',
      人话: ['平台：' + (p.name || p.id) + '（' + p.id + '，' + window.provKindZh(p.kind) + '）',
        '型号：' + m.id + (m.name && m.name !== m.id ? '（' + m.name + '）' : ''),
        '提示词：' + cap(prompt, 400),
        '参数：' + (参数行.length ? 参数行.join(' · ') : '（按型号默认）'),
        '素材：' + (素材行.length ? 素材行.join('；') : '（纯文字生成）'),
        '之后：会出现在「' + 页 + '」的任务列表里'],
      prov: p, model: m, params, prompt, inputs: ins, 钉,
    };
  }
  async function runGenerate(a, pin) {
    const chk = await genCheck(a, pin);
    if (chk.err) throw new Error(chk.err);
    const entries = [];
    for (let i = 0; i < (chk.inputs || []).length; i++) {
      const en = chk.inputs[i];
      const src = inputSrc(en);
      if (!src) throw new Error('素材少了（第 ' + i + ' 项）：附件在点执行之前被移出或页面刷新过，重新带一次');
      if (src.kind === 'assetId') { entries.push({ role: en.role, assetId: src.val }); continue; }
      const e = await AssetTransfer.entryFor(chk.prov, en.role, src.val, { reg: getREG(), name: 'AI助手-' + en.role });
      if (!e) throw new Error('注册表没声明 ' + en.role + ' 的提交形状，这个槽位发不出去');
      entries.push(e);
    }
    /* Api.createBody 认的是**顶层字段名**（count/duration/res/ar/quality/tier/format），
       不是 params —— params 会被嵌进平台的 parameters 对象，那种位置只有声明过的泛型参数才该去。 */
    const raw = await Api.create(chk.prov, Object.assign({ model: chk.model.id, prompt: chk.prompt }, chk.params,
      { inputEntries: entries, note: 'AI 助手提交' }));
    const p = Api.parseItem(chk.prov, raw) || {};
    const 页 = chk.prov.kind === 'video' ? '视频' : '图像';
    const t = chk.prov.kind === 'video' ? 'video' : 'image';
    const 状态 = p.status ? String(p.status) : (raw && raw.id ? '已受理' : '已提交');
    const lines = ['已提交到 ' + (chk.prov.name || chk.prov.id) + ' · ' + chk.model.id,
      '任务号：' + (p.genId || (raw && raw.id) || '（接口没回任务号）'),
      '状态：' + 状态 + '（后面由工作台的统一轮询接着刷）',
      '去看：工作台 · ' + 页 + '（go {"page":"studio.html?t=' + t + '"}）'];
    if (p.error) lines.push('接口同时报了：' + cap(String(p.error), 200));
    /* 有任务号才挂等待：接口没回号（或直接判失败）就没有可跟的东西，别挂一条永远问不出结果的等待 */
    const taskId = p.genId || (raw && raw.id) || '';
    if (taskId && !p.failed) {
      addWatch({ id: String(taskId), prov: chk.prov.id, kind: chk.prov.kind, model: chk.model.id, prompt: cap(chk.prompt, 80) });
      lines.push('提醒：出结果（或一等超时没结果）我会在这层说一声，抽屉关着时球上也会点个数字'
        + (window.LS.get(K_NOTICE) === '1' && window.Notification && Notification.permission === 'granted'
          ? '，并按你在设置页勾的那样弹一次系统通知' : ''));
    }
    return { ok: !!p.genId || !p.failed, text: lines.join('\n'), id: taskId };
  }

  return { inputSrc, inputNote, TOOL_ZH, toolZh, paramErrZh, genBlockText, genCheck, runGenerate };
}
