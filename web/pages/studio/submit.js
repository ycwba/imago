/* 工作台提交：请求拼装与预览 / 三型创建 / 结果未知与重发护栏。页面装配在 ../studio.js，跨域状态在 ./state.js。 */
import {
  REG, TYPE, audioTasks, submitting, setSubmitting,
} from './state.js';
import { SLOT_DEF } from './slots.js';

export function createStudioSubmit(d) {
  const {
    $, MODE_ZH, ROLE_ZH, adoptTasks, advExtras, advPlan, audioTtsFields, comboLabel, comboNow,
    curAudioModel, curTtsMode, currentModel, dataURLToB64, disposers, draftAltNow, inputs,
    isActive, loadServer, modelLimits, on, readAudioBools, readBoolParams, renderAll,
    saveAudioTasks, setStatus, shapeCaps, slotItems, srcToDataURL, submitBlockReason, tally,
    topBoolCtx, updateGoState, val,
  } = d;
  /* ============================ ⑨ 提交 ============================ */
  const SUBMIT_UI_MS = 12000, RESUBMIT_ARM_MS = 10000;
  const pendingSubmits = [];
  let submitRun = 0, armedAt = 0;
  /* 「还有没有没落定的提交」只看 inflight / uncertain 两种状态：一次生成多条时每条都有自己的记录，
     第一条回来不等于其余的也回来了。 */
  const unresolvedSubmit = () => pendingSubmits.find(s => s.state === 'inflight' || s.state === 'uncertain') || null;
  const resubmitArmed = () => armedAt && Date.now() - armedAt < RESUBMIT_ARM_MS;
  const maybeSubmitErr = e => !!(window.Api && Api.maybeSubmitted ? Api.maybeSubmitted(e) : false);
  /* 落定的记录只留最近 8 条，未落定的一条都不许丢：以前的 `while (length > 8) shift()`
     会把仍在途的那一条挤出去，界面立刻不再拦截，用户接着点就是第二份付费任务。 */
  function prunePending() {
    const done = pendingSubmits.map((s, i) => (s.state === 'settled' ? i : -1)).filter(i => i >= 0);
    for (let i = 0; i + 8 < done.length; i++) pendingSubmits[done[i]] = null;
    for (let i = pendingSubmits.length - 1; i >= 0; i--) if (!pendingSubmits[i]) pendingSubmits.splice(i, 1);
  }
  function trackSubmit(meta, work) {
    /* 每次调用一份**独立**记录：调用方传进来的只是一个描述（哪一次运行、哪一类、什么提示词），
       状态由这里自己维护 —— 一次生成多条时循环里传的是同一个对象，共用就把别人也「落定」了。 */
    const rec = Object.assign({}, meta || {});
    const at = Date.now();
    rec.at = at; rec.state = 'inflight';
    pendingSubmits.push(rec);
    prunePending();
    renderPendingHint();
    const late = () => Date.now() - at > SUBMIT_UI_MS;
    const settled = Promise.resolve().then(work).then(r => {
      rec.state = 'settled';
      if (late()) Toast.receipt('平台刚受理（等了 ' + Math.round((Date.now() - at) / 1000) + ' 秒）');
      prunePending();
      renderPendingHint();
      return r;
    }, e => {
      rec.failed = true;
      if (e && e.afterPaid) {
        /* 平台明确已经出活（钱已经花），失败的是本机落盘那一侧：没有什么可「核对」的，
           也不许报「创建失败」—— 由调用方按 savedFailed 给出「再存一次本机」那条路。 */
        rec.state = 'settled';
        prunePending();
        renderPendingHint();
        throw e;
      }
      if (maybeSubmitErr(e)) {
        rec.state = 'uncertain'; rec.note = errText(e) || '请求中断';
        setStatus('<span class="warn">平台可能已受理（' + rec.note + '）</span>');
        loadServer(1, true).catch(() => {}).then(r => {
          /* loadServer 把单页失败咽进 serverErrs 里照样 resolve：核对真做成了才算落定，
             否则「已核对列表」这句话只是把「不知道」说成了「放心」。 */
          if (!r || !r.ok) {
            rec.note = '列表这次没取回来，还没核对上';
          } else {
            rec.state = 'settled';
            setStatus('<span class="warn">已核对，别重复生成</span>');
          }
          prunePending();
          renderPendingHint();
        });
      } else {
        rec.state = 'settled';
        setStatus('<span class="err">创建失败：' + window.esc(window.errText(e)) + '</span>');
        prunePending();
        renderPendingHint();
      }
      if (late()) Toast.err('创建失败：' + errText(e));
      throw e;
    });
    settled.catch(() => {});
    return settled;
  }
  function armResubmit() {
    armedAt = Date.now();
    setStatus('<span class="warn">上一次提交还在等平台响应：再点一次「生成」就会再提交一份</span>');
    renderPendingHint();
  }
  function renderPendingHint() {
    const box = $('pendingHint');
    if (!box) return;
    const un = unresolvedSubmit();
    if (!un) { box.style.display = 'none'; box.innerHTML = ''; stopPendingTick(); return; }
    startPendingTick();
    const secs = Math.max(1, Math.round((Date.now() - un.at) / 1000));
    box.style.display = '';
    box.innerHTML = '<span class="warn">还在等平台响应（' + secs + ' 秒）。'
      + '</span> 再点会重复扣费：<button type="button" class="ui-linkbtn" data-force>仍然提交</button>';
    const b = box.querySelector('[data-force]');
    if (b) b.onclick = () => { armedAt = Date.now(); $('go').click(); };
  }
  let pendingTick = null;
  function startPendingTick() { if (!pendingTick) pendingTick = setInterval(() => { if (document.hidden || !isActive()) return; renderPendingHint(); }, 1000); }
  function stopPendingTick() { if (pendingTick) { clearInterval(pendingTick); pendingTick = null; } }
  const onVis = () => { if (!document.hidden && isActive()) renderPendingHint(); };
  document.addEventListener('visibilitychange', onVis);
  disposers.push(() => document.removeEventListener('visibilitychange', onVis));

  const idemHeader = prov => ((prov && prov.create && prov.create.idempotencyKey === false) || !(window.crypto && crypto.randomUUID))
    ? {} : { 'Idempotency-Key': crypto.randomUUID() };
  async function withCreateRetry(doCreate, msg) {
    try { return await doCreate(); }
    catch (e) {
      if (window.Api && Api.isRetryableCreateError && Api.isRetryableCreateError(e)) {
        setStatus('<span class="warn">' + msg + '正在自动重试一次…</span>');
        await new Promise(r => setTimeout(r, 1200));
        return await doCreate();
      }
      throw e;
    }
  }
  async function uploadToPlatform(prov, blob, name, mime, onStage, role) {
    return await AssetTransfer.toAsset(prov.id, blob, { reg: REG, name, contentType: mime, onStage, role });
  }
  async function buildInputEntries(prov, model) {
    const entries = [];
    const m = inputs();
    for (const k of Object.keys(SLOT_DEF)) {
      if (k === 'audio' && TYPE === 'audio') continue;
      for (const x of (m[k] || [])) {
        if (x.pending) continue;                 // 拆分占位卡还在等图，不发
        const role = SLOT_DEF[k].role;
        const tpl = (window.Api && Api.inputTemplate) ? Api.inputTemplate(prov, role) : null;
        if (tpl && tpl.needsUpload) {
          const label = SLOT_DEF[k].label;
          const onStage = (st, info) => { const t = uploadStageText(st, info, label); if (t) setStatus(t); };
          const blob = await AssetTransfer.blobOf(x.file || x.dl || x.src || x.url, onStage);
          const mime = (x.file && x.file.type) || blob.type
            || (({ video: 'video/mp4', audio: 'audio/mpeg' })[window.mediaKindOf(x.type)] || 'image/png');
          const aid = await uploadToPlatform(prov, blob, x.name || (label + (mime.includes('video') ? '.mp4' : '')), mime, onStage, role);
          if (aid) entries.push({ role, assetId: aid });
        } else {
          const url = x.file ? await AssetTransfer.toDataURL(x.file) : await srcToDataURL(x.src || x.url);
          if (url) entries.push({ role, url });
        }
      }
    }
    return entries;
  }
  /* 素材槽位的**预览版**（不上传）：真发时 `buildInputEntries` 会把要上传的素材
     传到平台拿资产号，预览绝不能触发那次上传（占平台配额、真花时间）——
     所以这里用一句占位说明交出**同一个形状**。
     与真发那份的差别只有那一个值（资产号 → 占位说明），别的（role、落点、many 与否）完全一样。 */
  function buildInputEntriesPlan(prov, model) {
    const entries = [];
    const m = inputs();
    for (const k of Object.keys(SLOT_DEF)) {
      if (k === 'audio' && TYPE === 'audio') continue;
      /* 占位带上同类序号与素材名：一栏多份素材时占位长得一模一样就分不清哪份对应哪份
         （拾帧 H3 的提示词还按 <Picture 2> 这种序号引用素材）。 */
      const list = (m[k] || []).filter(x => !x.pending);
      let n = 0;
      for (const x of list) {
        const role = SLOT_DEF[k].role;
        const tpl = (window.Api && Api.inputTemplate) ? Api.inputTemplate(prov, role) : null;
        if (!tpl) continue;
        if (tpl.needsUpload) {
          n++;
          const nm = String(x.name || '').trim();
          entries.push({ role, placeholder: '<' + (SLOT_DEF[k].label || role)
            + (list.length > 1 ? n : '') + (nm ? '「' + nm + '」' : '') + '>' });
        } else {
          const src = String(x.src || x.url || '');
          if (!src) continue;
          entries.push({ role, url: src.indexOf('/asset/') === 0 ? ('<本机资产，发送时先转存：' + src + '>') : src });
        }
      }
    }
    return entries;
  }
  /* 这一栏**将要发出**的请求体（dry-run：一个网络请求都不发）。
     三型各拼各的，但每一型都复用**提交时那一份字段组装**（createVideoOnce / createImageOnce /
     合成那一路）—— 两边各拼一次的话，预览与实发迟早不一样。
     型号与平台都走 `currentModel()`（下拉里选中的那一个），与提交那条链同一份。 */
  function previewBody() {
    if (!window.Api || !TYPE) return null;
    const cm = currentModel();
    const prov = cm && cm.prov;
    if (!prov) return null;
    const model = cm.model || {};
    const prompt = ($('prompt') && $('prompt').value) || '';
    if (TYPE === 'video') {
      if (!model.id) return null;
      const cb = comboNow();
      const shape = { mode: (cb && cb.mode) || '', intent: (cb && cb.intent) || '', caps: shapeCaps() };
      const ap = advPlan(model, 'video').payload;
      const bools = readBoolParams();
      const ex = advExtras(bools);
      return Api.preview(prov, 'create', {
        model: model.id, prompt,
        tier: ap.tier || '', duration: Number(ap.duration) || 0, res: ap.res || '', ar: ap.ar || '',
        size: ap.size || '', creation_intent: shape.intent, shape,
        inputEntries: buildInputEntriesPlan(prov, model), params: ex.params,
      });
    }
    if (TYPE === 'image') {
      if (!model.id) return null;
      const ap = advPlan(model, 'image').payload;
      const std = { model: model.id, prompt };
      ['quality', 'ar', 'size', 'format'].forEach(k => { if (ap[k] !== undefined) std[k] = ap[k]; });
      const n = Math.max(1, Number(val('count')) || 1);
      if (ap.count !== undefined) std.count = n;
      /* 参考图与实发同一份拼装处：声明了模板的平台走 inputEntries（占位说明代替资产号），
         没声明的平台才是老的 `inputs` 直传 —— 预览里显示的体要就是真发会发的那一个。
         本地上传的条目只有 file / fileKey（刷新留存回来的连 file 都要等 IndexedDB 补），
         别按「有地址才算素材」把它滤掉。 */
      const refEntries = (inputs().image || []).filter(x => !x.pending
        && (x.assetId || x.src || x.url || x.file || x.fileKey));
      if (refEntries.length) {
        if (Api.inputTemplate && Api.inputTemplate(prov, 'reference_image')) {
          std.inputEntries = buildInputEntriesPlan(prov, model);
        } else {
          std.inputs = refEntries.map(x => ({ role: 'reference_image',
            asset_id: (x.assetId && (!window.AssetTransfer || AssetTransfer.isPlatformId(x.assetId))) ? x.assetId : (x.src || x.url) }));
        }
      }
      const ex = advExtras();
      std.params = ex.params;
      std.shape = topBoolCtx();
      return Api.preview(prov, 'create', std);
    }
    /* 语音：走公共层 `AiGen.previewTts`（与语音台同一份字段组装）。 */
    const m = curAudioModel();
    if (!m || !m.id) return null;
    const ex = advExtras();
    const audioFields = audioTtsFields(m, prompt);
    return window.AiGen && AiGen.previewTts ? AiGen.previewTts(prov, {
      ...audioFields, voice: (val('voice') || ''),
      format: val('formatA') || '', bools: ex.topBools || {},
    }) : null;
  }
  /* 刷新预览（去抖 + 防乱序在 RawRequest.schedule 里）。
     算不出来就保持上一份 —— **不显示空 JSON**（那会被读成「这次没有请求体」）。 */
  function refreshPreview() {
    if (!window.RawRequest || !RawRequest.schedule || !TYPE) return;
    const tag = 'studio:' + TYPE;
    RawRequest.schedule(tag, () => {
      const pv = previewBody();
      if (!pv) return null;
      const cm = currentModel();
      const prov = cm && cm.prov;
      return { label: '', provider: (prov && prov.id) || '', providerName: (prov && (prov.displayName || prov.name)) || '',
        endpoint: 'create', method: pv.method, path: pv.path, body: pv.body };
    });
  }
  async function createVideoOnce(prov, model, prompt, entries) {
    const modelId = (model && model.id) || String(model || '');
    if (!modelId) throw new Error('没选出要用的视频型号：在左栏「型号」里挑一个');
    const cb = comboNow();
    const shape = { mode: (cb && cb.mode) || '', intent: (cb && cb.intent) || '', caps: shapeCaps() };
    const ap = advPlan(model, 'video').payload;
    const t = { model: modelId, prompt, tier: ap.tier || '', res: ap.res || '', ar: ap.ar || '',
      dur: Number(ap.duration) || 0, size: ap.size || '', entries };
    const bools = readBoolParams();
    const ex = advExtras(bools);
    const d = await Api.request(prov, 'create', {
      method: 'POST', headers: idemHeader(prov),

      log: { type: '视频生成',
        /* 双稿：润色 / H3 优化采用过的对照稿随任务进归档（英中两稿都落本地） */
        promptLang: draftAltNow().lang, promptAlt: draftAltNow().alt, promptAltLang: draftAltNow().altLang,
        meta: { 模型档位: t.tier, 分辨率: t.res, 画幅: t.ar || t.size, 时长: t.dur ? t.dur + 's' : '',
        输入模式: cb ? comboLabel(cb) : '',
        顶层参数: ex.summary,
        参考素材: entries.length ? entries.length + ' 个' : '',
        生成音频: bools.generate_audio !== undefined ? (bools.generate_audio ? '是' : '否') : '',
        平台润色: (function () { const on = Object.keys(ex.topBools).filter(k => ex.topBools[k]); return on.length ? '是' : ''; })() } },
      body: Api.createBody(prov, { model: t.model, prompt: t.prompt, tier: t.tier, duration: t.dur, res: t.res, ar: t.ar,
        size: t.size, creation_intent: shape.intent, shape, inputEntries: t.entries,
        params: ex.params }),
    });
    if (d.error) throw new Error(d.error.message || '创建失败');
    const p = Api.parseItem(prov, d) || {};
    return { taskId: p.genId || d.id || d.task_id || d.requestId || d.job_id || p.assetId, priceText: Api.priceText(prov, p) };
  }
  /* refs：上传好的参考图（字符串资产号或 { assetId }）；plan：拆分批量那份设置快照
     （批次中途改界面不影响后面几条）。素材输入按 registry 的 inputTemplates 声明拼
     （与视频那一路同一份拼装处），没声明的平台退回老的 `inputs` 直传写法。 */
  async function createImageOnce(prov, model, prompt, refs, n, plan) {
    const refList = (refs || []).map(r => (typeof r === 'string' ? { assetId: r } : r))
      .filter(r => r && (r.assetId || r.url));
    const ap = plan ? (plan.payload || {}) : advPlan(model, 'image').payload;
    const inputs2 = [];
    ['quality', 'ar', 'size', 'format'].forEach(k => { if (ap[k] !== undefined) inputs2.push({ k: k, v: ap[k] }); });
    const std = { model: model.id, prompt };
    for (const x of inputs2) std[x.k] = x.v;
    if (ap.count !== undefined) std.count = n;
    if (refList.length) {
      if (Api.inputTemplate && Api.inputTemplate(prov, 'reference_image')) {
        std.inputEntries = refList.map(r => ({ role: 'reference_image', assetId: r.assetId || '', url: r.url || '' }));
      } else {
        std.inputs = refList.map(r => ({ role: 'reference_image', asset_id: r.assetId || r.url }));
      }
    }
    const ex = plan ? { params: plan.params || {}, topBools: {}, summary: plan.summary || '' } : advExtras();
    std.params = ex.params;
    std.shape = plan ? (plan.shape || {}) : topBoolCtx();
    const d = await Api.request(prov, 'create', {
      method: 'POST', headers: idemHeader(prov),

      log: { type: '图片生成',
        /* 双稿：润色采用过的对照稿随任务进归档 */
        promptLang: draftAltNow().lang, promptAlt: draftAltNow().alt, promptAltLang: draftAltNow().altLang,
        meta: { 画质: ap.quality || '', 画幅: ap.ar || '', 格式: ap.format || '',
        本批张数: n > 1 ? n + ' 张' : '', 参考图: refList.length ? refList.length + ' 张' : '',
        顶层参数: ex.summary } },
      body: Api.createBody(prov, std),
    });
    if (d.error) throw new Error(d.error.message || '创建失败');
    const sync = Api.syncMedia(prov, d);
    if (sync) return { sync, priceText: '' };
    const p = Api.parseItem(prov, d) || {};
    /* 任务号优先取 parseItem 按 list.map 解析出的 genId（拾帧回包把 id 嵌在 job_id 里，
       裸 d.id 拿不到；视频那一路 2070 早已这么写）—— 漏了它，拾帧图片会永远报
       「接口没有返回任务号」，明明已建单扣费。 */
    return { taskId: p.genId || d.id || d.task_id || d.job_id || p.assetId, priceText: Api.priceText(prov, p) };
  }
  async function saveSyncImages(prov, model, prompt, items, fmtChoice) {
    const out = [];
    const notes = [];
    const list2 = items || [];
    for (let i = 0; i < list2.length; i++) {
      const it = list2[i];
      let b64 = it.b64 || '';
      if (!b64 && it.url) {
        const onStage = (st, info) => { const t = uploadStageText(st, info, '产物'); if (t) setStatus(t); };
        let blob = null;
        try { blob = await AssetTransfer.blobOf(it.url, onStage); }
        catch (e) { notes.push('第 ' + (i + 1) + ' 张取不回字节：' + errText(e)); continue; }
        if (!blob) { notes.push('第 ' + (i + 1) + ' 张取不回字节（平台没给内容）'); continue; }
        b64 = dataURLToB64(await AssetTransfer.toDataURL(blob));
      }
      if (!b64) { notes.push('第 ' + (i + 1) + ' 张没有可保存的字节'); continue; }
      const url = it.url || '';
      const urlExt = (url.match(/\.(png|jpe?g|webp)(?:\?|$)/i) || [])[1];
      const raw = String(it.format || urlExt || fmtChoice
        || (model.options && model.options.defaults && model.options.defaults.output_format) || '').toLowerCase();
      const fmt = /^(png|jpe?g|webp)$/.test(raw) ? raw.replace('jpg', 'jpeg') : 'png';
      const ext = window.fileExtOf ? window.fileExtOf({ type: '图片', format: fmt }) : (fmt === 'jpeg' ? 'jpg' : fmt);
      let saved = null;
      try {
        saved = await Api.saveLocalAsset({
          name: '生图-' + (prompt || '').replace(/\s+/g, ' ').trim().slice(0, 16) + '.' + ext,
          mime: fmt === 'jpeg' ? 'image/jpeg' : (fmt === 'webp' ? 'image/webp' : 'image/png'),
          format: fmt === 'jpeg' ? 'jpeg' : fmt, data: b64,
          meta: { prompt, model: model.id, provider: prov.id },
        });
      } catch (e) { notes.push('第 ' + (i + 1) + ' 张存不进资产库：' + errText(e)); continue; }
      out.push({ id: saved.assetId || saved.id, url: saved.url || Api.assetSrc(saved.assetId || saved.id) });
    }
    out.notes = notes;
    return out;
  }
  async function audioRefBase64() {
    const it = slotItems('audio')[0];
    if (!it) return '';
    let blob = it.file || null;
    if (!blob && it.src) blob = await AssetTransfer.blobOf(it.src || it.url);
    if (!blob) return '';
    return await AssetTransfer.toDataURL(blob);
  }
  async function synthAudio(t) {
    const prov = currentModel().prov;
    /* 异步音频（拾帧三型）：字段组装走 audioTtsFields（与预览同一份），
       t 里带着提交那一刻快照的 mode / lyrics / duration / script / entries，不回头读 DOM。 */
    if (prov && prov.tts && prov.tts.async === true) {
      const r = await AiGen.synthTts(prov, {
        model: t.model, mode: t.voiceMode, prompt: t.prompt, text: t.text,
        style: t.style || '', lyrics: t.lyrics || '', duration: t.duration,
        inputEntries: t.audioEntries || [], format: t.format, reg: REG,
        name: (t.text || t.prompt || '语音').slice(0, 16),
        onStage: t.onStage, bools: t.bools || {}, meta: { 音频方式: MODE_ZH[t.voiceMode] || t.voiceMode },
      });
      return { assetId: r.assetId, url: r.url, format: r.format, bytes: r.bytes,
        usageText: r.genId ? ('任务 ' + r.genId) : '', priceText: '', transcript: '' };
    }
    const mode = t.voiceMode || 'preset';
    const useRef = mode === 'clone';
    const voiceValue = useRef ? (await audioRefBase64()) : (mode === 'design' ? '' : t.voice);
    const r = await AiGen.synthTts(prov, { model: t.model, text: t.text, style: t.style || '',

      voice: voiceValue, format: t.format, bools: t.bools || {},
      meta: { voice: useRef ? '参考音频复刻' : t.voice } });
    return { assetId: r.assetId, url: r.url, format: r.format, bytes: r.bytes,
      usageText: '', priceText: '', transcript: '' };
  }
  $('go').onclick = async () => {
    /* 同步守卫放在第一行：以前这里只靠 disabled，而 Wb.ready 在用户动一下提示词之后就按
       「输入合不合法」重写 disabled —— 提交还在路上，按钮却被重新点亮，再点一份就是第二次扣费。 */
    if (submitting) { setStatus('<span class="warn">还在提交中，已拦住</span>'); return; }
    const why = submitBlockReason();
    if (why) { setStatus('<span class="err">' + why + '</span>'); updateGoState(); return; }
    if (unresolvedSubmit() && !resubmitArmed()) { armResubmit(); return; }
    const { prov, model } = currentModel();
    const runId = ++submitRun;
    const uiDeadline = Date.now() + SUBMIT_UI_MS;
    setSubmitting(submitting + 1);
    $('go').disabled = true;
    updateGoState();
    try {
      const rec = { run: runId, kind: TYPE, prompt: $('prompt').value, model: model.id };
      if (TYPE === 'audio') await submitAudio(rec);
      else if (TYPE === 'image') await submitImage(rec, prov, model);
      else await submitVideo(rec, prov, model, uiDeadline);
    } catch (e) {
      /* 记账层已经写过状态行了；这里只保证按钮状态回来 */
    } finally {
      setSubmitting(Math.max(0, submitting - 1));
      updateGoState();
      renderPendingHint();
    }
  };
  async function submitVideo(rec, prov, model, uiDeadline) {
    const prompt = $('prompt').value.trim();
    const draw = Math.max(1, Number(val('draw')) || 1);
    const allIn = Object.keys(SLOT_DEF).flatMap(k => (inputs()[k] || []).map(x => ({ k, x })));
    let entries = [];
    if (allIn.length) {
      if (window.Capabilities) {
        const keep = Capabilities.submitRoles(model, allIn.map(({ k }) => SLOT_DEF[k].role));
        if (keep && keep.drop && keep.drop.length) {
          setStatus('<span class="warn">这个型号不收：' + keep.drop.map(r => ROLE_ZH[r] || r).join('、') + '，已不带去</span>');
        }
      }
      setStatus('处理输入素材…');
      /* 上传失败必须写回状态行：以前这里直接往外抛，外层 `submit()` 的 catch 只负责
         把按钮恢复，底栏就永远停在「正在申请参考视频上传地址…」那一句上 ——
         看起来像卡死，其实请求早失败了。 */
      try { entries = await buildInputEntries(prov, model); }
      catch (e) {
        setStatus('<span class="err">参考素材没能上传：' + window.esc(errText(e)) + '</span>');
        throw e;
      }
    }
    const created = [];
    let failed = 0;
    for (let i = 0; i < draw; i++) {
      const left = uiDeadline - Date.now();
      const p = trackSubmit(rec, async () => {
        const r = await withCreateRetry(() => createVideoOnce(prov, model, prompt, entries), '平台的提示词编译服务这次出错（任务未创建、未扣费），');
        const dur0 = Number(val('dur')) || 0;
        if (r && r.taskId) {
          const da = draftAltNow();
          created.push({ id: r.taskId, provider: prov.id, prompt,
            extra: { tier: val('tier'), res: val('res'), ar: val('ar'), dur: dur0, model: (model && model.id) || '',
              promptAlt: da.alt, promptLang: da.lang, promptAltLang: da.altLang } });
        }
        tally().run(true);
        return r;
      });
      if (left > 0) { try { await Promise.race([p, new Promise(r => setTimeout(r, left))]); } catch (e) { /* 下面记账 */ } }
      try { await p; } catch (e) { failed++; }
    }
    if (created.length) {
      setStatus('<span class="ok">✓ 已提交 ' + created.length + ' 条任务</span>'
        + (failed ? '<span class="warn">（另有 ' + failed + ' 条没提交出去）</span>' : ''));
      adoptTasks(created).catch(() => {});
    } else setStatus('<span class="err">创建失败</span>' + (failed ? '（' + failed + ' 条都提交失败）' : ''));
  }
  async function uploadImageRefs(prov) {
    const assetIds = [];
    for (const p of (inputs().image || [])) {
      if (p.assetId && (!window.AssetTransfer || AssetTransfer.isPlatformId(p.assetId))) { assetIds.push(p.assetId); continue; }
      const onStage = (st, info) => { const t = uploadStageText(st, info, '参考图'); if (t) setStatus(t); };
      let file = p.file;
      if (!file) {
        const blob = await AssetTransfer.blobOf(p.url || p.src, onStage);
        file = new File([blob], 'ref.png', { type: blob.type || 'image/png' });
      }
      assetIds.push(await AssetTransfer.toAsset(prov.id, file, { reg: REG, name: file.name, onStage }));
    }
    return assetIds;
  }
  async function submitImage(rec, prov, model) {
    const prompt = $('prompt').value.trim();
    const lim = modelLimits(model);
    const total = Math.max(1, Number(val('count')) || 1);
    let assetIds = [];
    try { assetIds = await uploadImageRefs(prov); }
    catch (e) {
      setStatus('<span class="err">参考图没能上传：' + window.esc(errText(e)) + '</span>');
      throw e;
    }
    const perReq = Math.max(1, lim.maxOut);
    const created = [];
    const synced = [];
    let failed = 0;
    for (let left = total; left > 0; left -= perReq) {
      const n = Math.min(perReq, left);
      const p = trackSubmit(rec, async () => {
        const r = await withCreateRetry(() => createImageOnce(prov, model, prompt, assetIds, n), '平台的提示词编译服务这次出错（任务未创建、未扣费），');
        if (r && r.taskId) {
          const da = draftAltNow();
          created.push({ id: r.taskId, provider: prov.id, prompt,
            extra: { tier: val('tier'), res: val('res'), ar: val('ar'), quality: val('quality'), size: val('size'), model: (model && model.id) || '',
              promptAlt: da.alt, promptLang: da.lang, promptAltLang: da.altLang } });
        }
        else if (r && r.sync) synced.push(...r.sync);
        tally().run(true);
        return r;
      });
      try { await p; } catch (e) { failed++; }
    }
    if (synced.length) {
      setStatus('<span class="ok">✓ 已返回，正在把产物存进资产库…</span>');
      let saved = [], saveErr = '';
      try { saved = await saveSyncImages(prov, model, prompt, synced, val('format')); }
      catch (e) { saveErr = errText(e); }
      const notes = saved.notes || [];
      if (saved.length) {
        setStatus('<span class="ok">✓ 已生成 ' + saved.length + ' 张，已存入资产库</span>'
          + (notes.length ? '<span class="warn">（另有 ' + notes.length + ' 张没存进去：' + notes.slice(0, 2).join('；') + '）</span>' : ''));
      } else if (saveErr) {
        setStatus('<span class="err">产物没能存进资产库：' + saveErr + '</span>');
      } else {
        setStatus('<span class="err">产物没有存进资产库：' + (notes.slice(0, 2).join('；') || '一张都没取到') + '</span>');
      }
      loadServer(1); tally().run(true);
    }
    if (created.length) {
      setStatus('<span class="ok">✓ 已提交 ' + created.length + ' 条任务</span>');
      adoptTasks(created).catch(() => {});
    } else if (!synced.length) setStatus('<span class="err">创建失败</span>');
  }
  async function submitAudio(rec) {
    const text = $('prompt').value.trim();
    const mode = curTtsMode();
    const t = { localId: 'at_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      text, style: mode === 'design' ? $('style').value.trim() : '', model: $('model').value.split('::').pop(),
      format: val('formatA'), voice: mode === 'preset' ? val('voice') : (mode === 'clone' ? '参考音频复刻' : '音色设计'),
      voiceMode: mode, bools: readAudioBools(), status: 'creating', ts: Date.now(),
      mtype: '音频', provider: (currentModel().prov || {}).id || '', local: true };
    /* 异步音频：提交那一刻把这一档的字段（含台词表 / 歌词 / 时长 / 音色卡）快照进 t，
       synthAudio 只读 t、不回头读 DOM —— 换型号或改输入不影响已经发出去的这一条。 */
    if ((currentModel().prov || {}).tts && currentModel().prov.tts.async === true) {
      const af = audioTtsFields(curAudioModel(), text);
      t.prompt = af.prompt; t.lyrics = af.lyrics || ''; t.duration = af.duration;
      t.audioEntries = af.inputEntries || [];
      if (mode === 'design') t.style = af.prompt;
    }
    if (mode === 'clone') {
      const it = slotItems('audio')[0];
      const blob = it && (it.file || null);
      if (blob) { try { t.voiceRefKey = await Wb.Blobs.save(blob); t.voiceRefName = it.name || ''; } catch (e) { Toast.warn('参考音频没能存到本机库：重试时需要重新选择'); } }
    }
    if (window.PromptLog) {
      const da = draftAltNow();
      if (da.alt) { t.promptAlt = da.alt; t.promptLang = da.lang; t.promptAltLang = da.altLang; }
      PromptLog.save(REG, { type: '语音合成', prompt: t.text, model: t.model, task: t.localId, provider: t.provider,
        promptLang: da.lang, promptAlt: da.alt, promptAltLang: da.altLang,
        meta: { 音色方式: MODE_ZH[mode] || mode, 音色: mode === 'design' ? '' : t.voice, 风格描述: t.style,
          格式: t.format, 字数: t.text.length + ' 字' } });
    }
    audioTasks.unshift(t);
    saveAudioTasks();
    renderAll();
    const p = trackSubmit(rec, () => synthAudio(t).then(r => {
      if (t.provider && window.Api) Api.balOut.clear(t.provider);
      if ($('balTip')) { $('balTip').hidden = true; $('balTip').innerHTML = ''; }
      Object.assign(t, { status: 'done', assetId: r.assetId, url: r.url, dl: Api.assetDl(r.assetId, (t.text || 'voice').slice(0, 16) + '.' + r.format),
        format: r.format, bytes: r.bytes, localAsset: true, usageText: r.usageText || '', priceText: r.priceText || '', transcript: r.transcript || '' });
      setStatus('<span class="ok">✓ 合成完成，已存入资产库</span>');
      loadServer(1); tally().run(true);
      return r;
    }));
    try { await p; }
    catch (e) {
      /* 三条路分开走，写错的那条就是「用户点重试 = 第二次付费」：
         · savedFailed —— 平台已经合成、钱已经花，失败的是本机落盘：给「再存一次本机」，不给重发；
         · maybeSubmitted —— 不知道平台收没收到：写「结果未知」，重发要先过确认；
         · 其余才是真的没建任务，可以当普通失败重试。 */
      t.error = errText(e);
      if (e && e.savedFailed) {
        t.status = 'uncertain'; t.keepKey = e.keepKey || ''; t.noResend = true;
        setStatus('<span class="warn">' + window.esc(t.error) + ' —— 用卡片上的「再存一次本机」补存，别重发（重发会再扣一次费）</span>');
      } else if (maybeSubmitErr(e)) {
        t.status = 'uncertain';
        setStatus('<span class="warn">合成结果未知：' + window.esc(t.error) + '（平台可能已经合成并扣费，先刷新核对，别急着重发）</span>');
      } else {
        t.status = 'failed';
        setStatus('<span class="err">合成失败：' + window.esc(t.error) + '</span>');
      }
      showBalTip(e, t.provider);
    }
    finally { saveAudioTasks(); renderAll(); }
  }
  function showBalTip(e, provId) {
    const box = $('balTip');
    if (!box) return;
    if (!window.Api || !Api.isBalanceErr(e)) { box.hidden = true; box.innerHTML = ''; return; }
    if (provId) Api.balOut.mark(provId);
    box.hidden = false;
    box.innerHTML = '<div class="ui-note err" style="margin-top: var(--sp-8)">余额不足，先充值。'
      + '<button type="button" class="tool mini" data-balgo style="margin-left: var(--sp-8)">去「用量与余额」</button></div>';
    const b = box.querySelector('[data-balgo]');
    if (b) b.onclick = () => (window.GoPage ? GoPage.go('usage.html') : (location.hash = 'usage.html'));
  }
  return {
    maybeSubmitErr, stopPendingTick, withCreateRetry, refreshPreview, createImageOnce,
    saveSyncImages, uploadImageRefs,
  };
}
