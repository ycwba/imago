/* 助手工具目录 · 导演台时间线 / 字幕 / 转写导出动作，门面装配见 ../chat-tools.js。 */
export function createChatToolsActsDirector(S) {
  const { EF, cap } = S;
  /* ---------- 导演台时间线（唯一写入桥 `WBBridge.director`）----------
     助手不靠点轨道上的按钮来剪辑：那需要「先找按钮 → 再点」两步，而按钮指向的是
     用户此刻指着的那一块。桥把编辑器自己的三条写出口（Edit.patch / Edit.toolAction /
     Caption.*）包成 check（纯读）与 run（写入 + 撤销快照），动作表只转发。
     `check` 在卡片画出来之前跑完并记下这一次的**身份**；run 前按同样的参数重算，
     身份对不上就拒 —— 中间用户动过轨道时不拿旧计划盖新编辑。 */
  function directorBridge() {
    const A = window.WBBridge && window.WBBridge.get ? window.WBBridge.get('director') : null;
    return (A && typeof A.check === 'function' && typeof A.run === 'function') ? A : null;
  }
  /* 只读面：桥上的方法失败形状各家不同（导演台 `{err}` / `{ok:false, err}`，查不到时直接回 null），
     统一翻成 `错误`，其余原样交给模型 —— 判据在页面那一份，这里只换外壳形状，不补任何校验。
     `页` 只用来把「不在那一页」说清。 */
  async function bridgeRead(页, page, method, a) {
    const A = window.WBBridge && window.WBBridge.get ? window.WBBridge.get(page) : null;
    if (!A || typeof A[method] !== 'function') {
      return { 错误: 页 + '这一层还没有这一项（或桥没挂上）：先切到' + 页 + '、确认页面加载完再问' };
    }
    if (typeof A.ready === 'function' && !A.ready()) {
      return { 错误: '现在不在' + 页 + '或它还没画完：这一项只在' + 页 + '读得到（不会替用户切页）' };
    }
    let r;
    try { r = A[method](a || {}); } catch (e) { return { 错误: cap(errText(e), 300) }; }
    if (r && typeof r.then === 'function') {
      try { r = await r; } catch (e) { return { 错误: cap(errText(e), 300) }; }
    }
    /* 回 null = 「这一号在我这儿查不到」：原样交给模型只剩一个裸 null，它会当成查询成功然后接着编。 */
    if (r == null) return { 错误: 页 + '里没有这一项（回的是空）：先读快照确认那个 id 真的存在' };
    if (r && r.ok === false && (r.err || r.reason)) return { 错误: cap(String(r.err || r.reason), 400), code: r.code || '' };
    if (r && r.err && r.ok === undefined) return { 错误: cap(String(r.err), 400) };
    return r;
  }
  const dirRead = (method, a) => bridgeRead('导演台', 'director', method, a);

  /* 写动作的 operationId 由助手生成（注册表按它做 24 小时去重，同一意图不会跑两遍）。
     check 与 run 之间还有一道**身份对账**（桥按块 id 现对）：用户在「执行 / 取消」之间自己动过轨道，
     run 那一次就会因身份对不上当场拒掉，绝不拿旧计划盖新编辑 ——
     所以每一次 run 之前必须紧跟一次同参 check（directorCheck 画卡片、directorRun 执行，各自都这么走）。 */
  const DIR_WRITE = ['select_take', 'configure_shot', 'configure_shots', 'cut_timeline', 'set_clip', 'undo_edit', 'timeline_apply',
    'subtitle_update', 'subtitle_resegment', 'subtitle_import_srt'];
  function stampWrite(name, arg, opId) {
    if (!arg || typeof arg !== 'object') return arg;
    if (!DIR_WRITE.includes(name)) return arg;
    if (arg.operationId == null && opId) arg.operationId = String(opId);
    return arg;
  }
  function dirErr(r, dflt) {
    return (r && (r.err || r.text)) || dflt;
  }
  function directorCheck(op, a) {
    const A = directorBridge();
    if (!A) return { err: '导演台这一层还没加载（或者你不在导演台）：先切到导演台再让我动时间线' };
    let r = null;
    try { r = A.check(op, a); } catch (e) { r = { ok: false, err: errText(e) }; }
    if (!r || r.ok === false) return { err: dirErr(r, '导演台拒绝了这次操作') };
    const lines = r.lines || [r.text || ''];
    return { 说明: r.text || '时间线操作', 人话: lines, 钉: null };
  }
  function directorRun(op, a) {
    const A = directorBridge();
    if (!A) throw new Error('导演台这一层还没加载：先切到导演台');
    const r = A.run(op, a);
    if (!r || r.ok === false) {
      const e = new Error(dirErr(r, '导演台拒绝了这次操作'));
      if (r && r.code) e.code = r.code;
      throw e;
    }
    const out = { ok: true, text: r.text || '做完了' };
    if (Array.isArray(r.changedIds)) out.changedIds = r.changedIds;
    return out;
  }

  /* ---------- 批量剪辑：ActionRegistry 层的编排，**不是新的桥 op** ----------
     先把 ops 全部走一遍 `A.check`（任一条不合法就整批当场拒绝），再按顺序「check → run」。
     桥的每次 run 都自带自己的撤销窗（一次 run = 一个撤销条目），所以中途某一条真的失败了
     （校验过了、运行时撞坏）时，助手对**已完成的每一条**补一次 undo，就能逐条退回 ——
     不留「前三条改了、第四条没改」的半截工程。
     桥上的 op 仍然只有 select / cut / set / undo 四个。 */
  const APPLY_OPS = ['select', 'cut', 'set'];
  const APPLY_MAX = 20;
  function applyOps(a) {
    const ops = Array.isArray(a && a.ops) ? a.ops : [];
    if (!ops.length) return { err: 'ops 是空的：至少要有一条要做的剪辑' };
    if (ops.length > APPLY_MAX) return { err: '一次最多 ' + APPLY_MAX + ' 条（现在 ' + ops.length + ' 条：失败了整批退回太粗，请分批）' };
    const norm = [];
    for (let i = 0; i < ops.length; i++) {
      const o = ops[i] || {};
      const op = String(o.op || '');
      if (!APPLY_OPS.includes(op)) {
        return { err: '第 ' + (i + 1) + ' 条的 op 只能是 select / cut / set（现在写的是「' + (op || '空') + '」）' };
      }
      if (op === 'set' && o.kind === 'subtitle') {
        return { err: '第 ' + (i + 1) + ' 条是字幕改动：字幕走 subtitle_update / subtitle_resegment / subtitle_import_srt，不混进批量剪辑' };
      }
      const src = (o.arg && typeof o.arg === 'object') ? o.arg : o;
      const arg = Object.assign({}, src);
      delete arg.op; delete arg.arg;
      if (op === 'cut' && !String(arg.way || '')) return { err: '第 ' + (i + 1) + ' 条 cut 没写 way（split / left / right / remove / duplicate / merge）' };
      if (op === 'set' && !Object.keys(arg).some(k => ['kind', 'id', 'at', 'index', 'speed', 'volume', 'muted', 'lane',
        'start', 'end', 'srcStart', 'srcEnd', 'slip', 'roll', 'slide', 'moveTo', 'transition', 'fadeIn', 'fadeOut'].includes(k))) {
        return { err: '第 ' + (i + 1) + ' 条 set 什么都没要改：至少给 kind + 一个要改的字段' };
      }
      norm.push({ op, arg });
    }
    return { ops: norm };
  }
  function timelineApplyCheck(a) {
    const A = directorBridge();
    if (!A) return { err: '导演台这一层还没加载（或者你不在导演台）：先切到导演台再让我动时间线' };
    const n = applyOps(a); if (n.err) return n;
    const lines = [];
    for (let i = 0; i < n.ops.length; i++) {
      const o = n.ops[i];
      let r = null;
      try { r = A.check(o.op, o.arg); } catch (e) { r = { ok: false, err: errText(e) }; }
      if (!r || r.ok === false) return { err: '第 ' + (i + 1) + ' 条没过校验：' + dirErr(r, '导演台拒绝了这一条') };
      lines.push((i + 1) + '. ' + (r.text || '时间线操作'));
      (r.lines || []).forEach(L => lines.push('　' + L));
    }
    return { 说明: '批量剪辑 ' + n.ops.length + ' 条（每条一个撤销条目，失败了逐条退回）', 人话: lines, 钉: null };
  }
  async function timelineApplyRun(a) {
    const A = directorBridge();
    if (!A) throw new Error('导演台这一层还没加载：先切到导演台');
    const n = applyOps(a);
    if (n.err) throw new Error(n.err);
    const done = [], ids = [];
    const rollback = why => {
      /* 逐条退回：一条 run = 一个撤销条目，所以退 done.length 次。
         桥的 run 只认「同一次 check」跟在后面，退回那条 undo 也要先 check 一次。 */
      for (let k = 0; k < done.length; k++) {
        try { A.check('undo', { mode: 'undo', steps: 1 }); A.run('undo', { mode: 'undo', steps: 1 }); }
        catch (e) { /* 退不动就照实说 */ }
      }
      throw new Error(why + '（前面 ' + done.length + ' 条已经逐条退回，工程没有留在半截状态）');
    };
    for (let i = 0; i < n.ops.length; i++) {
      const o = n.ops[i];
      /* check 紧挨着 run：桥靠「check 记身份 → run 对身份」拦掉中途被改过的写入。 */
      let c = null;
      try { c = A.check(o.op, o.arg); } catch (e) { c = { ok: false, err: errText(e) }; }
      if (!c || c.ok === false) rollback('第 ' + (i + 1) + ' 条动手前身份对不上了：' + dirErr(c, '导演台拒绝了这一条'));
      let r = null;
      try { r = A.run(o.op, o.arg); } catch (e) { r = { ok: false, err: errText(e) }; }
      if (!r || r.ok === false) rollback('第 ' + (i + 1) + ' 条失败：' + dirErr(r, '导演台拒绝了这一条'));
      done.push(r.text || '做了');
      if (Array.isArray(r.changedIds)) r.changedIds.forEach(x => ids.push(x));
    }
    const uniq = [...new Set(ids)];
    return { ok: true, changedIds: uniq,
      text: '批量剪辑完成 ' + n.ops.length + ' 条：' + cap(done.join('；'), 500)
        + '；这一下改的是成片内容，要重新导出才是新的那一份。要退回就说「撤销最近一步」（退几步就是几条）。' };
  }
  /* ---------- 字幕三条写动作：都走桥的 `set` + `kind:'subtitle'` 那一条分支 ----------
     字幕挂在整份成片上（film.captions 的 start/end 就是成片秒），没有「按镜头」的第二份账：
     单条改动按 id 点名（引擎的 subPlan 是唯一一份校验），整轨内容改动一次只做一样。 */
  function subArgs(a, fix) { return Object.assign({}, a || {}, fix, { kind: 'subtitle' }); }
  const subCheckWith = (fix, a) => directorCheck('set', subArgs(a, fix));
  const subRunWith = (fix, a) => directorRun('set', subArgs(a, fix));
  function subtitleUpdateCheck(a) {
    const q = a || {};
    if (q.maxChars !== undefined) return { err: '按字数重切段用的是 subtitle_resegment' };
    if (typeof q.text === 'string' && q.text.trim() && q.id == null) return { err: '贴 SRT 正文导入用的是 subtitle_import_srt；改单条的字给 id + text' };
    if (q.id != null && q.id !== '') return subCheckWith({}, q);
    if (!['entries', 'regenerate'].some(k => q[k] !== undefined)) {
      return { err: '要改字幕的什么没说：单条给 id + text/start/end/position（top·middle·bottom）/highlight/remove；'
        + '整轨给 entries（成片秒条目）/ regenerate:true（按配音补齐还没挂字幕的块）其中一样' };
    }
    return subCheckWith({}, q);
  }
  function subtitleResegCheck(a) {
    const q = a || {};
    const lim = Number(q.maxChars);
    if (!Number.isInteger(lim) || lim < 1 || lim > 500) return { err: 'maxChars 是每行最多几个字（1–500 的整数），现在给的是「' + q.maxChars + '」' };
    /* `operationId` 是管线现读现补的幂等键（见 stampWrite），模型不会写它 —— 别把它算成「多带了字段」。 */
    const extra = Object.keys(q).filter(k => k !== 'maxChars' && k !== 'operationId');
    if (extra.length) return { err: '重切段这一次只动段：除 maxChars 之外别的一概不带（多了的是 ' + extra.join(' / ') + '）' };
    return subCheckWith({}, q);
  }
  /* SRT 从哪来：模型贴的 text，或本机资产库/收藏里那一份 .srt（assetId）。
     读资产只走 /asset/<id> 这一条同源通道，正文上限与引擎那道 2MB / 5000 条一致。 */
  async function srtTextOf(a) {
    const q = a || {};
    const t = typeof q.text === 'string' ? q.text.trim() : '';
    if (t) return { text: t };
    const id = String(q.assetId || '').trim();
    if (!id) return { err: '要给 SRT 正文：直接贴 text，或给本机资产号 assetId' };
    const r = await Net.fetch('/asset/' + encodeURIComponent(id), { timeout: 20000, retry: 0 });
    if (!r.ok) return { err: '读不到那份资产（HTTP ' + r.status + '）：' + id };
    const txt = await r.text();
    if (txt.length > 2 * 1024 * 1024) return { err: '这份 SRT 有 ' + window.fmtBytes(txt.length) + '，超过 2MB 上限' };
    return { text: txt };
  }
  async function subtitleImportCheck(a) {
    const q = a || {};
    const got = await srtTextOf(q);
    if (got.err) return { err: got.err };
    if (q.entries !== undefined || q.maxChars !== undefined) return { err: '导入 SRT 这一次只替整份条目：不要再同时带 entries / maxChars' };
    return subCheckWith({ text: got.text }, Object.assign({}, q, { text: got.text }));
  }
  async function subtitleImportRun(a) {
    const q = a || {};
    const got = await srtTextOf(q);
    if (got.err) throw new Error(got.err);
    return subRunWith({ text: got.text }, Object.assign({}, q, { text: got.text }));
  }
  /* ---------- 转写与导出：长任务只回任务号，状态由只读工具查 ---------- */
  async function mediaTranscribeCheck(a) {
    const r = await dirRead('asrStart', Object.assign({}, a || {}, { dryRun: true }));
    if (r && r.错误) return { err: r.错误 };
    return { 说明: '提交一次语音转写', 人话: [
      '源：' + cap(String(r.源 || ''), 140),
      (r.说明 || ('路线：' + (r.routeZh || '还没读到转写设置'))),
    ], 钉: null };
  }
  async function mediaTranscribeRun(a) {
    const r = await dirRead('asrStart', a || {});
    if (r && r.错误) throw new Error(r.错误);
    /* 浏览器内路线是「跑完才回」，回执已是 done —— 这时候说「已提交」是假话。 */
    return { ok: true, text: (r.state === 'done' ? '识别已完成' : '转写已提交')
      + '（任务号 ' + (r.jobId || '') + '，' + (r.routeZh || '路线未回写') + '）：'
      + '用 media_transcription 查状态与结果；结果不会自动改写台词或字幕', jobId: r.jobId || '' };
  }
  function exportStartCheck(a) {
    const fmt = String((a && a.format) || EF.ids()[0]);
    const f = EF.of(fmt);
    if (!f) return { err: 'format 只能是 ' + EF.hint() + '，现在写的是「' + fmt + '」' };
    return { 说明: '导出：' + f.assistant,
      /* 四行格式各说各的落点：成片是浏览器内合成、工程目录落资产库、另两档交给浏览器下载。
         以前这里只用「有没有 project」二分，成片那一行会被说成 .fcpxml。 */
      人话: [f.assistant, f.kind === 'film'
        ? '在这个浏览器里逐帧合成，写进「设置 → 导出目录」选的文件夹（没选就进系统下载）'
        : f.project
          ? '在本机资产库下的 FCPXML工程/ 写一份摊开的工程（含 media/ 与 subtitles.srt）'
          : f.bundle ? '导出成带素材的 zip 交给浏览器下载'
            : '导出单个 .fcpxml 交给浏览器下载'],
      钉: null };
  }
  async function exportStartRun(a) {
    const r = await dirRead('exportNow', a || {});
    if (r && r.错误) throw new Error(r.错误);
    return { ok: true, text: '已开始导出（记录号 ' + (r.jobId || '') + '）：' + (r.说明 || ''), jobId: r.jobId || '' };
  }
  function exportSaveCheck(a) {
    const name = String((a && a.name) || '').trim();
    if (!name) return { err: '没说要存哪一份：给 name（export_list 里的文件名）' };
    return { 说明: '把导出的那份复制进本机资产库', 人话: ['文件：' + cap(name, 120), '保存为新资产，不可撤销'], 钉: null };
  }
  async function exportSaveRun(a) {
    const r = await dirRead('saveToAssets', a || {});
    if (r && r.错误) throw new Error(r.错误);
    return { ok: true, text: r.text || '已存进本机资产库', assetId: r.id || '' };
  }

  return { directorBridge, bridgeRead, dirRead, DIR_WRITE, stampWrite, dirErr, directorCheck, directorRun, APPLY_OPS, APPLY_MAX, applyOps, timelineApplyCheck, timelineApplyRun, subArgs, subCheckWith, subRunWith, subtitleUpdateCheck, subtitleResegCheck, srtTextOf, subtitleImportCheck, subtitleImportRun, mediaTranscribeCheck, mediaTranscribeRun, exportStartCheck, exportStartRun, exportSaveCheck, exportSaveRun };
}
