/* 工作台参数面板：高级设置三型 / 费用预估 / 就绪判定 / 清空接线。页面装配在 ../studio.js，跨域状态在 ./state.js。 */
import {
  REG, TYPE, TYPES, clearedShot, clearedTimer, cur, submitting, setClearedShot,
  setClearedTimer,
} from './state.js';

/* 高级设置里三块类型面板的骨架（控件常驻 DOM、换类型只翻 hidden：用户挑过的值原地不动）。 */
const ADV_BODY_HTML =
  /* 每一排都要有 `<id>Wrap` 的包裹层：`paintAdv` 只按这个 id 决定「平台声明了才画」。
     以前这些格子直接挂在 .adv-grid 下、没有包裹 id —— 隐藏那一步永远找不到节点：
     没声明的平台留下一只**空下拉**（VGENV 视频的「生成条数」、SparkCine 视频的「档位」），
     而图像栏写死 hidden 的那几排反过来永远出不来（质量 / 比例 / 数量 / 格式连改都不能改）。
     初始都带 hidden，由第一趟 paintAdv 按声明打开，避免先闪一下空下拉。 */
  '<div class="adv-type" data-t="video">'
  + '<div class="adv-grid">'
  + '<div id="tierWrap" hidden><label>档位</label><select id="tier"></select></div>'
  + '<div id="resWrap" hidden><label>画质</label><select id="res"></select></div>'
  + '<div id="durWrap" hidden><label>时长（秒）</label><select id="dur"></select></div>'
  + '<div id="arWrap" hidden><label>画面比例</label><select id="ar"></select></div>'
  + '</div><div class="adv-grid"><div id="drawWrap" hidden><label>生成条数</label><select id="draw"></select><div class="sel-hint" id="drawHint"></div></div></div>'
  + '<div class="adv-grid" id="boolRows" style="margin-top: var(--sp-8)"></div>'
  + '</div>'
  + '<div class="adv-type" data-t="image" hidden>'
  + '<div class="adv-grid">'
  + '<div id="qualityWrap" hidden><label>质量</label><select id="quality"></select></div>'
  + '<div id="ratioWrap" hidden><label>画面比例</label><select id="ratio"></select><div class="sel-hint" id="ratioHint"></div></div>'
  + '<div id="sizeWrap" hidden><label>尺寸</label><select id="size"></select></div>'
  + '<div id="countWrap" hidden><label>数量</label><select id="count"></select><div class="sel-hint" id="countHint"></div></div>'
  + '<div id="formatWrap" hidden><label>格式</label><select id="format"></select><div class="sel-hint" id="formatHint"></div></div>'
  + '</div></div>'
  + '<div class="adv-type" data-t="audio" hidden>'
  + '<div class="adv-grid">'
  + '<div id="voiceCol"><label>音色</label><select id="voice"></select></div>'
  + '<div><label>输出格式</label><select id="formatA"></select></div>'
  + '</div></div>'
  + '<div class="adv-grid" id="topBools" style="margin-top: var(--sp-8)" hidden></div>'
  + '<div class="adv-grid" id="shapeFields" style="margin-top: var(--sp-8)" hidden></div>';

export function createStudioParams(d) {
  const {
    $, CLEAR_UNDO_MS, audioModels, clearButtonPaint, collectAdv, comboNow, currentModel,
    disposers, dropClearShot, ensureCombo, heldRoles, inputs, on, paintPromptHint,
    paintSubNote, provGroups, refreshPreview, releaseItemUrl, renderInputArea,
    restoreClearShot, setStatus, slotCounts, slotItems, syncDropdowns, syncPromptBack,
    updateMode,
  } = d;
  /* ============================ ⑤ 参数面板 ============================ */
  /* 这一块整片重画：它在左栏（一只滚动容器）里，重画后上面那段的高度变了，
     视口可能被夹回顶 → 走公共件 Wb.viewport.keep（左栏按锚点还位）。 */
  Wb.viewport.keep($('leftCol'), () => { $('advBody').innerHTML = ADV_BODY_HTML; });
  collectAdv();
  const RATIO_HINT = {
    '1:1': ['方形，适合头像与商品图', ''], '16:9': ['横屏，适合风景与视频感画面', 'land'], '9:16': ['竖屏，适合手机全屏与人物', 'port'],
    '4:3': ['横版，构图更稳', 'land'], '3:4': ['竖版，人物更显高', 'port'], '3:2': ['横版，接近相机比例', 'land'],
    '2:3': ['竖版海报比例', 'port'], '21:9': ['超宽，电影宽银幕', 'land'], '4:5': ['竖版，社交平台常用', 'port'],
  };
  function sizePxText(s) {
    const v = String(s == null ? '' : s).trim();
    if (!v) return '';
    return /^\d+\s*[x×*]\s*\d+$/.test(v) ? v.replace(/\s*[x*]\s*/g, '×') : v;
  }
  const MODE_ZH = { preset: '预设音色', design: '音色设计', clone: '音色复刻',
    bgm: '背景音乐', dialogue: '分句配音' };
  function fillSel(sel, values, fmt, defKey, id, opts) {
    if (!sel || !values || !values.length) return;
    const o = opts || {};
    const av = cur().autoVals;
    const prev = sel.value;
    const untouched = !(cur().touched || {})[id];
    const defs = o.defaults || {};
    sel.innerHTML = values.map(v => '<option value="' + window.esc(String(v)) + '">' + window.esc(fmt ? fmt(v) : String(v)) + '</option>').join('');
    const has = v => v !== undefined && v !== null && values.some(x => String(x) === String(v));
    const dflt = defKey ? defs[defKey] : undefined;
    let next;
    if (untouched && has(dflt)) next = String(dflt);
    else if (has(prev)) next = prev;
    else if (has(dflt)) next = String(dflt);
    else next = String(values[0]);
    sel.value = next;
    av[id] = next;
    if (window.Dropdowns) window.Dropdowns.sync(sel);
  }
  const show = (id, on) => { const el = $(id); if (el) el.hidden = !on; };
  const val = id => { const el = $(id); return el ? el.value : ''; };
  function noteModel(m) {
    const s = cur();
    if (s.lastModelId !== (m && m.id)) { s.lastModelId = m && m.id; s.touched = {}; }
  }
  function modelLimits(m) {
    const o = (window.Capabilities && Capabilities.scopedOptions)
      ? Capabilities.scopedOptions(m, cur().combo) : ((m && m.options) || {});
    const maxOut = Number(o.max_outputs) > 0 ? Math.max(1, Math.floor(Number(o.max_outputs))) : 1;
    const maxRef = (window.Capabilities && m && m.id) ? Math.max(0, Capabilities.rule(m, 'reference_image', cur().combo).max) : 0;
    return { maxOut, maxRef, defs: o.defaults || {} };
  }
  const ADV = {
    video: { kinds: AdvParams.VIDEO_KINDS, units: { count: '条' }, prefix: true,
      ids: { tier: 'tier', resolution: 'res', aspect_ratio: 'ar', size: 'size', duration: 'dur', count: 'draw' } },
    image: { kinds: AdvParams.IMAGE_KINDS, units: { count: '张' },
      ids: { quality: 'quality', aspect_ratio: 'ratio', size: 'size', output_format: 'format', count: 'count' } },
  };
  function advPlan(model, family) {
    const a = ADV[family], ids = a.ids || {}, t = cur().touched || {};
    const now = {}, vals = {};
    a.kinds.forEach(k => {
      const id = ids[k];
      vals[k] = val(id);
      if (t[id]) now[k] = 1;
    });
    return AdvParams.plan(model, {
      kinds: a.kinds, ids: ids, cur: vals, touched: now, units: a.units,
      scoped: true, combo: cur().combo,
      prefix: a.prefix ? ((model && model.name) || '') : '',
    });
  }
  function paintSel(k) {
    const sel = $(k.id);
    if (!sel) return;
    sel.innerHTML = AdvParams.optionsHTML(k);
    sel.value = k.value;
    cur().autoVals[k.id] = k.value;
    if (window.Dropdowns) window.Dropdowns.sync(sel);
  }
  function paintAdv(plan) {
    Object.keys(plan.kinds).forEach(x => { const k = plan.kinds[x]; paintSel(k); show(k.id + 'Wrap', k.on); });
    paintRatioPills('ar'); paintRatioPills('ratio');
  }
  /* 画面比例（demo pill-opt 行）：选项与值仍住在原 select 里，胶囊只是它的脸——
     点胶囊回写 select 并派发 change，高级设置的读值/估价/预览全走原路。 */
  function paintRatioPills(id) {
    const sel = $(id), wrap = $(id + 'Wrap');
    if (!sel || !wrap) return;
    let row = wrap.querySelector('.pill-row');
    if (!row) {
      row = document.createElement('div');
      row.className = 'pill-row';
      wrap.appendChild(row);
      row.addEventListener('click', e => {
        const b = e.target.closest && e.target.closest('[data-v]');
        if (!b) return;
        sel.value = b.dataset.v;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        paintRatioPills(id);
      });
    }
    row.innerHTML = [...sel.options].map(o =>
      '<button type="button" class="pill-opt' + (o.value === sel.value ? ' on' : '')
      + '" data-v="' + window.esc(o.value) + '">' + window.esc(o.textContent) + '</button>').join('');
    sel.hidden = true;
    const dd = wrap.querySelector('.dd');
    if (dd) dd.hidden = true;
  }
  function renderVideoParams() {
    const { model } = currentModel();
    const changed = cur().lastModelId !== model.id;
    noteModel(model);
    const plan = advPlan(model, 'video');
    paintAdv(plan);
    const dc = plan.kinds.count;
    $('drawHint').textContent = dc.list.length > 1
      ? '单次最多 ' + dc.list.length + ' 条 · 视频一条一个任务提交' : '';
    renderBoolRows(model, changed);
    paintVideoHints(model);
  }
  function paintVideoHints(m) {
    $('advSum').textContent = advPlan(m || currentModel().model, 'video').summary;
  }
  function renderBoolRows(model, modelChanged) {
    const box = $('boolRows');
    if (!box) return;
    const b = window.AdvExtras.html.bools(model, { av: cur().autoVals, forceDef: !!modelChanged });
    box.innerHTML = b.html;
    box.hidden = !b.count;
    cur().autoVals._boolCount = b.count;
  }
  function readBoolParams() {
    return window.AdvExtras.boolsFromDom($('boolRows'), cur().autoVals);
  }
  function platTopBools() {
    return window.AdvExtras.topBoolDecls(currentModel().prov);
  }
  function shapeCaps() {
    const { model } = currentModel();
    if (TYPE === 'audio' || !model || !model.id) return null;
    if (!window.Capabilities || !Capabilities.shapeState) return null;
    return Capabilities.shapeState(model, cur().combo, heldRoles(), val('tier'));
  }
  function capRowKey() {
    const cs = shapeCaps();
    return [val('model'), cur().combo || '', val('tier'), heldRoles().join(','),
      cs ? (cs.known ? 'ok' : 'unknown') : 'nocaps'].join('|');
  }
  function topBoolCtx() {
    const cb = comboNow();
    /* `model` 给 `only.when.model` 判（拾帧的「声音原话」只挂在 h3_ref2v 上）——
       画与读同一份上下文，提交体（createBody 的 sctx）也带同一个值。 */
    return { mode: (cb && cb.mode) || '', intent: (cb && cb.intent) || '', caps: shapeCaps(),
      model: (currentModel().model && currentModel().model.id) || '' };
  }
  function topBoolNow(d) {
    return window.AdvExtras.topBoolStateOf(d, topBoolCtx());
  }
  const BOOLS_FP = { v: '' };
  function renderTopBools(force) {
    const box = $('topBools');
    if (!box) return false;
    const prov = currentModel().prov;
    const st = cur().topBools || (cur().topBools = {});
    const decl = platTopBools();
    window.AdvExtras.prune(st, decl);
    const fp = capRowKey() + '|' + decl.map(([f, d]) => {
      const s = topBoolNow(d);
      return f + ':' + (s.hidden ? '!' + s.note : (s.def ? 'd' : 'o'));
    }).join(';');
    if (!force && fp === BOOLS_FP.v) return false;
    BOOLS_FP.v = fp;
    const h = window.AdvExtras.html.topBools(prov, currentModel().model, topBoolCtx(), st);
    box.innerHTML = h.html;
    box.hidden = !decl.length;
    if (window.fillIcons) fillIcons(box);
    return true;
  }
  function platShapeFields() {
    return window.AdvExtras.shapeFieldDecls(currentModel().prov);
  }
  function shapeFieldNow(d) {
    return window.AdvExtras.shapeFieldStateOf(d, shapeCaps(), topBoolCtx());
  }
  function shapeFingerprint() {
    return capRowKey() + '|' + platShapeFields().map(([f, d]) => {
      const s = shapeFieldNow(d);
      return f + ':' + (s.shown ? ((s.values || []).join('|') || 'free') : '!' + (s.why || ''));
    }).join(';');
  }
  let SHAPE_FP = '';
  function renderShapeFields(force) {
    const box = $('shapeFields');
    if (!box) return false;
    const fp = shapeFingerprint();
    if (!force && fp === SHAPE_FP) return false;
    SHAPE_FP = fp;
    const decl = platShapeFields();
    const st = cur().shape || (cur().shape = {});
    window.AdvExtras.prune(st, decl);
    if (!decl.length) { box.hidden = true; box.innerHTML = ''; return true; }
    const h = window.AdvExtras.html.shapeFields(currentModel().prov, shapeCaps(), topBoolCtx(), st);
    box.innerHTML = h.html;
    box.hidden = !h.shownCount;
    if (window.Dropdowns && box.querySelector('select[data-sf]')) Dropdowns.build(box);
    return true;
  }
  function advExtras(bools) {
    const { prov } = currentModel();
    const ctx = topBoolCtx();
    return window.AdvExtras.read({
      root: $('advBody'), prov: prov, ctx: ctx, caps: ctx.caps,
      topBoolState: cur().topBools || {}, shapeState: cur().shape || {}, bools: bools || {},
    });
  }
  function curImageModel() {
    const g = provGroups();
    for (const p of g) { const m = (p.models || []).find(x => p.id + '::' + x.id === $('model').value); if (m) return m; }
    const f = g[0] ? (g[0].models || [])[0] : null;
    return f || {};
  }
  function renderImageParams() {
    const m = curImageModel();
    noteModel(m);
    const plan = advPlan(m, 'image');
    paintAdv(plan);
    const cnt = plan.kinds.count, fmt = plan.kinds.output_format;
    $('countHint').textContent = cnt.list.length > 1
      ? '单次最多 ' + cnt.list.length + ' 张' : '该型号单次只能 1 张';
    const src = (window.Capabilities && Capabilities.sourceOf) ? Capabilities.sourceOf(currentModel().prov) : null;
    const where = src ? Capabilities.srcTextOf(src) : '';
    $('formatHint').textContent = fmt.list.length > 1
      ? fmt.list.length + ' 种（' + (plan.defaults.output_format ? '平台默认 ' + String(plan.defaults.output_format).toUpperCase() : '未声明默认值') + '）· ' + where : '';
    paintImageHints();
  }
  function paintImageHints() {
    const r = val('ratio');
    const hint = RATIO_HINT[r];
    const px = sizePxText(val('size'));
    $('ratioHint').innerHTML = hint ? '<span class="' + hint[1] + '">' + hint[0]
      + (px ? ' · ' + px : '') + '</span>' : '';
    $('advSum').textContent = advPlan(curImageModel(), 'image').summary;
  }
  function curAudioModel() {
    const list = audioModels(currentModel().prov);
    return list.find(m => $('model').value.split('::').pop() === m.id) || list[0] || {};
  }
  function curTtsMode() {
    const m = curAudioModel();
    const prov = currentModel().prov;
    const tts = (prov && prov.tts) || {};
    /* tts.modes 声明驱动（拾帧那种）：型号自己的 ttsMode 若在声明的模式表里，直接用它
       （bgm / design / dialogue 三档各发不同字段）。没声明 modes 的平台（MiMo/MiniMax）
       一字不改，仍按 modes 标志或 ttsMode 走老三档。 */
    const declared = Array.isArray(tts.modes) ? tts.modes.map(x => x && x.id) : [];
    if (m.ttsMode && declared.includes(m.ttsMode)) return m.ttsMode;
    const modes = (m.options && m.options.modes) || m.modes || [];
    if (modes.includes('voice_clone')) return 'clone';
    if (modes.includes('voice_design')) return 'design';
    if (modes.includes('text_to_speech')) return 'preset';
    return m.ttsMode || 'preset';
  }
  /* 当前模式在 tts.modes 声明里的那一项（没有声明就 null）—— 控件显隐与字段清单都读它。 */
  function curTtsModeDecl() {
    const prov = currentModel().prov;
    const tts = (prov && prov.tts) || {};
    return (Array.isArray(tts.modes) ? tts.modes : []).find(x => x && x.id === curTtsMode()) || null;
  }
  /* 语音「这一次要发什么」——预览与实发共用这一份字段组装（与三型生成同一口径）。
     design: 声音描述=style、试音台词=text；bgm: 提示词=prompt、歌词=lyrics、时长；
     dialogue: 正文按行拆成台词表 JSON、时长、音色卡（音频槽 → inputEntries）。 */
  function audioTtsFields(model, prompt) {
    const mode = curTtsMode();
    const base = { model: (model && model.id) || '', mode,
      format: val('formatA') || '', reg: REG };
    if (mode === 'design') {
      return { ...base, prompt: (val('style') || ''), text: prompt };
    }
    if (mode === 'bgm') {
      return { ...base, prompt, lyrics: (val('lyrics') || ''),
        duration: Number(val('audioDur')) || 0 };
    }
    if (mode === 'dialogue') {
      /* 正文按行拆句：speakers[].ref_text 留空（音色卡的声音由参考音频给），
         lines[].at 按时长均分（平台按这一段戏的秒数排每句的起点）。 */
      const lines = String(prompt || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      const dur = Number(val('audioDur')) || 0;
      const step = lines.length ? (dur / lines.length) : 0;
      const script = { speakers: lines.map((_, i) => ({ id: 's' + (i + 1), ref_text: '' })),
        lines: lines.map((s, i) => ({ speaker: 's' + (i + 1), text: s, at: Math.round(step * i * 100) / 100 })) };
      const entries = slotItems('audio').map((x, i) => {
        const nm = String(x.name || '').trim();
        return { role: 'reference_audio', file: x.file || x.blob || null,
          src: String(x.src || x.url || ''), name: nm || ('音色卡' + (i + 1)),
          /* 预览占位带上序号与素材名：几张音色卡长得一模一样就分不清哪张对应哪段声音。 */
          placeholder: '<音色卡' + (i + 1) + (nm ? '「' + nm + '」' : '') + '>' };
      });
      return { ...base, prompt: JSON.stringify(script), duration: dur,
        inputEntries: entries };
    }
    /* 老三档（preset / clone）：沿用原来的 text + style，公共层 synthTts 同步那条要用。 */
    return { ...base, text: prompt, style: (val('style') || '') };
  }
  function renderAudioParams() {
    const prov = currentModel().prov;
    const models = audioModels(prov);
    const m = models.find(x => $('model').value.split('::').pop() === x.id) || models[0] || {};
    const fmts = window.TtsAdv.formats(prov, m);
    fillSel($('formatA'), fmts, f => f.toUpperCase() + (f === 'pcm16' ? '（会自动封装成 WAV）' : ''), null, 'formatA');
    const voices = window.TtsAdv.voices(prov, m);
    const vs = $('voice');
    const prevVoice = vs.value;
    vs.innerHTML = window.TtsAdv.voiceOptionsHTML(voices, prevVoice);
    if (prevVoice && [...vs.options].some(o => o.value === prevVoice)) vs.value = prevVoice;
    if (window.Dropdowns) window.Dropdowns.sync(vs);
    applyAudioCaps();
  }
  function syncStyleRow() {
    const on = TYPE === 'audio';
    const decl = curTtsModeDecl();
    /* 有 tts.modes 声明的平台按 fields 表显隐；没声明的老平台沿用 mode id 判断（一字不变）。 */
    const fields = decl ? (decl.fields || []) : null;
    const has = f => fields ? fields.includes(f) : false;
    const mode = curTtsMode();
    const showStyle = on && (fields ? has('style') : mode === 'design');
    const showLyrics = on && (fields ? has('lyrics') : mode === 'bgm');
    const showDur = on && (fields ? has('duration') : (mode === 'bgm' || mode === 'dialogue'));
    const showScript = on && (fields ? has('script') : mode === 'dialogue');
    const row = $('styleRow'); if (row) row.hidden = !showStyle;
    const lyr = $('lyricsRow'); if (lyr) lyr.hidden = !showLyrics;
    const dur = $('audioDurRow'); if (dur) dur.hidden = !showDur;
    const sc = $('scriptHint'); if (sc) sc.hidden = !showScript;
  }
  function applyAudioCaps() {
    const mode = curTtsMode();
    show('voiceCol', mode === 'preset');
    syncStyleRow();
    paintPromptHint();
    $('advSum').textContent = [($('model').value.split('::').pop()), mode === 'preset' ? val('voice') : (MODE_ZH[mode] || mode), val('formatA')].filter(Boolean).join(' · ');
  }
  function readAudioBools() {
    return window.TtsAdv.read(currentModel().prov, topBoolCtx(), cur().topBools || {}).topBools;
  }
  function renderParams() {
    if (TYPE === 'video') renderVideoParams();
    else if (TYPE === 'image') renderImageParams();
    else { renderAudioParams(); paintSubNote(); renderTopBools(); renderShapeFields(); updateGoState(); refreshEst(); return; }
    paintSubNote();
    renderShapeFields();
    syncDropdowns();
    renderTopBools();
    updateGoState();
    refreshEst();
  }
  $('advBody').addEventListener('click', e => {
    const tb = e.target.closest && e.target.closest('[data-tb]');
    if (!tb) return;
    const f = tb.dataset.tb;
    const st = cur().topBools || (cur().topBools = {});
    const decl = platTopBools().find(x => x[0] === f);
    st[f] = st[f] === undefined ? !topBoolNow(decl && decl[1]).def : !st[f];
    renderTopBools(true); refreshEst(); updateGoState();
    /* 顶层开关也进提交体（AdvExtras.read 把它并进 params）——预览跟着翻。 */
    refreshPreview();
  });
  $('advBody').addEventListener('change', e => {
    const tid = e.target && e.target.id;
    if (tid && cur().touched) cur().touched[tid] = 1;
    const sf = e.target && e.target.dataset ? e.target.dataset.sf : '';
    if (sf) (cur().shape || (cur().shape = {}))[sf] = e.target.value;
    if (e.target.id === 'model') { paintSubNote(); refreshEst(); updateGoState(); refreshPreview(); return; }
    if (TYPE === 'audio') applyAudioCaps();
    else if (TYPE === 'image') paintImageHints();
    else { readBoolParams(); paintVideoHints(); }
    renderShapeFields(); renderTopBools();
    refreshEst(); updateGoState();
    /* 「将要发出的请求」跟着变：型号、档位、画幅、顶层开关都在请求体里。 */
    refreshPreview();
  });
  $('advBody').addEventListener('input', e => {
    if (e.target.id === 'style') { updateGoState(); refreshPreview(); return; }
    const sf = e.target && e.target.dataset ? e.target.dataset.sf : '';
    if (sf) (cur().shape || (cur().shape = {}))[sf] = e.target.value;
    refreshPreview();
  });
  const unfold = AdvParams.fold($('advHead'), $('adv'), 'studio_adv_closed');
  disposers.push(unfold);

  async function refreshCaps() {
    const { prov } = currentModel();
    if (!prov || !window.Capabilities) return;
    const hint = $('capHint');
    try {
      const d = await Capabilities.refreshProvider(REG, prov, {});
      if (!d) { hint.textContent = ''; paintSubNote(); return; }
      ensureCombo();
      renderParams(); renderInputArea();
      /* P2.2：video / image 分支 renderParams() 内部已经调过 syncDropdowns()，
         这里只给它不调的 audio 分支补一次，省掉另外两种类型的下拉重复重建。 */
      if (TYPE === 'audio') syncDropdowns();
      hint.textContent = Capabilities.srcTextOf(Capabilities.sourceOf(prov));
    } catch (e) {
      hint.textContent = '能力接口读取失败：' + e.message;
    }
    paintSubNote();
  }

  /* ============================ ⑥ 费用预估 ============================ */
  let estGen = 0;
  let estShown = '';
  async function refreshEst() {
    const box = $('costTxt');
    const { prov, model } = currentModel();
    const gen = ++estGen;
    const alive = () => gen === estGen;
    if (!prov) { box.textContent = '注册表未加载'; return; }
    if (!estShown || box.textContent !== estShown) box.textContent = '估价中…';
    const put = html => { if (!alive()) return; estShown = html; if (box.innerHTML !== html) box.innerHTML = html; };
    if (TYPE === 'audio') {
      const pr = prov.pricing || {};
      const m = curAudioModel();
      const chars = ($('prompt').value || '').trim().length;
      if (pr.type === 'per_1k_chars' && m.price && m.price.per1kChars != null && chars) {
        const c = chars / 1000 * m.price.per1kChars;
        put('约 <b>' + window.esc(pr.currency || '¥') + c.toFixed(4) + '</b> <span class="note">' + chars + ' 字 × ' + window.esc(pr.currency || '¥') + window.esc(m.price.per1kChars) + '/千字</span>');
      } else if (pr.type === 'quote' && pr.endpoint) put('以平台实时报价为准');
      else put('<span class="note">平台未提供价格' + (chars ? '（本次 ' + chars + ' 字）' : '') + '</span>');
      return;
    }
    const cb = comboNow();
    if (!model || !model.id) { put(window.esc(prov.name) + ' · <span class="note">型号还没取到</span>'); return; }
    const bools = readBoolParams();
    const ex = advExtras(bools);
    const ap = advPlan(model, TYPE === 'image' ? 'image' : 'video').payload;
    const params = Object.assign({}, ap, {
      prompt: $('prompt').value,
      count: TYPE === 'image' ? Math.max(1, Number(val('count')) || 1) : Math.max(1, Number(val('draw')) || 1),
      topBools: ex.topBools,
    });
    if (TYPE === 'video') Object.assign(params, {
      creation_intent: (cb && cb.intent) || '', mode: (cb && cb.mode) || '', caps: shapeCaps(),
    });
    Object.assign(params, ex.shapeFields);
    try {
      const r = await AssetLib.estimateCost(prov, model, params, {});
      put(r && r.ok
        ? window.esc(prov.name) + ' · <b>' + window.esc(r.text) + '</b> <span class="note">' + window.esc(r.detail || '') + '</span>'
        : (r && r.skip
          ? window.esc(prov.name) + ' · <span class="note">' + window.esc((r && r.reason) || '这一档平台不提供询价') + '，以平台结算为准</span>'
          : window.esc(prov.name) + ' · <span class="note">报价不可用（' + window.esc((r && r.reason) || '平台未返回价格') + '），仍可生成</span>'));
    } catch (e) {
      put('<span class="note">估价失败：' + window.esc(window.errText(e)) + '</span>');
    }
  }

  /* ============================ ⑦ 就绪判定 ============================
     判据整份在 web/domain/gen-rules.js：这里只做两件事 ——
       ① 把界面上的状态折算成 plain 数据（型号、提示词、槽位计数、语音方式、扩展字段的不合格项），
       ② 把结论码翻成**本栏的说法**。
     以前这里自己排一遍规则、助手那边再排一遍，同一组参数一边拦一边放；
     现在两侧只剩说法不同，「拦不拦、因为什么」是同一个 code。
     翻不出来的 code = 有人往 GenRules.CODES 里加了判据却没在这一侧给说法 —— 宁可说得泛，
     也绝不能返回空串（空串在 `Wb.ready` 那里等于「可以提交」，等于把新判据静默放行）。 */
  const BLOCK_ZH = {
    'no-provider': () => '注册表里没有可用的' + TYPES[TYPE].zh + '型号',
    'no-model': () => '注册表里没有可用的' + TYPES[TYPE].zh + '型号',
    'key-not-configured': v => '「' + ((v.args || {}).name || '') + '」还没配密钥：到设置页配好再来',
    'provider-off': v => '「' + ((v.args || {}).name || '') + '」你在设置页里停用了：到设置页重新启用',
    'kind-text': () => '这一栏不提交文字任务',
    'kind-audio': () => '这一栏不提交语音合成',
    'empty-prompt': v => (v.args || {}).kind === 'audio' ? '请输入要合成的文本' : '请输入提示词',
    'param-value': v => '参数取值不在这一型号的声明里：' + (((v.args || {}).key) || ''),
    /* 这三条的措辞本来就由公共层给（谁声明的规矩谁说话），这里只把它接出来。 */
    'tts-way': v => ((v.args || {}).why || ''),
    'char-limits': v => ((v.args || {}).why || ''),
    'shape-field': v => ((v.args || {}).why || ''),
    'slot-shape': v => (((v.args || {}).lines) || []).join('；'),
    'slot-pairs': v => (((v.args || {}).lines) || []).join('；'),
    'slot-source': v => '第 ' + (((v.args || {}).i) + 1) + ' 项素材取不到字节，重新选一次',
    'slot-template': v => '注册表没声明 ' + (((v.args || {}).role || '（没写槽位）')) + ' 的提交形状，这个槽位发不出去',
    'slot-bytes': v => '「' + (((v.args || {}).name) || '这份素材') + '」' + window.fmtBytes((v.args || {}).bytes || 0)
      + ' 超过 ' + ((v.args || {}).role) + ' 的单文件上限 ' + window.fmtBytes((v.args || {}).maxBytes || 0),
    'slot-accept': v => '「' + (((v.args || {}).name) || '这份素材') + '」是 ' + ((v.args || {}).mime || '未知类型')
      + '，' + ((v.args || {}).role) + ' 只收 ' + ((v.args || {}).accept || ''),
    'attachment-drift': () => '素材的来源变了，请重新选一次',
  };
  function blockText(v) {
    const f = BLOCK_ZH[v.code];
    const s = f ? String(f(v) || '') : '';
    return s || ('这一组参数还提交不了（' + v.code + '）');
  }
  function genFacts() {
    const { prov, model } = currentModel();
    const audio = TYPE === 'audio';
    return {
      surface: 'page', kind: TYPE, prov, model, prompt: $('prompt').value || '',
      combo: audio ? '' : cur().combo,
      slots: audio ? {} : slotCounts(),
      tts: audio ? { mode: curTtsMode(), design: $('style').value || '', ref: slotItems('audio').length } : null,
      /* 扩展字段（平台自己声明的那些）合格不合格由 AdvExtras 判 —— 它读的是画出来的那一排控件，
         这一条事实只有界面拿得到，所以由这里递进去，模块只决定「有不合格项就不许提交」。 */
      extrasBad: audio ? [] : advExtras().bad,
    };
  }
  function submitBlockReason() {
    /* 判据没装载完就**不许提交**（与动作注册表那侧同一立场：拿不到判据不等于判据通过）。
       正常路径下 shell.html 先把 web/domain/gen-rules.js 挂上，这里只是兜住加载顺序坏掉的情况。 */
    if (!window.GenRules || !GenRules.whyNot) return '提交判据没装载完，先刷新页面再试';
    const v = GenRules.whyNot(genFacts());
    return v ? blockText(v) : '';
  }
  /* 声明在 updateGoState 之前：这一带的 boot 序列里有人先调它，`let` 的暂时性死区会当场抛。 */
  function updateGoState() {
    if (!window.Wb) return;
    /* 「提交中」也算不就绪：Wb.ready 只看这条函数给的原因，动一下输入框就不会把在提交中的按钮重新点亮。 */
    Wb.ready({ btn: $('go'), tip: $('goWhy'), scope: $('leftCol'),
      reason: () => (submitting ? '正在提交，先等这一轮落定' : submitBlockReason()) });
  }
  $('prompt').addEventListener('input', () => { updateGoState(); paintPromptHint(); if (TYPE === 'audio') refreshEst(); refreshPreview(); });
  $('prompt').addEventListener('change', updateGoState);
  $('clearAll').onclick = async () => {
    /* 按钮此刻是「撤销清空」→ 这一击就是撤销，不再问第二遍。 */
    if (clearedShot) { restoreClearShot(); return; }
    const m = inputs();
    const nSlots = Object.keys(m).reduce((n, k) => n + (m[k] || []).length, 0);
    const hasText = !!((($('prompt').value || '') + ' ' + ($('style').value || '')).trim());
    /* 本来就是空的：这不是「做完了」而是「你点了但什么都没发生」，必须出声（warn 一定弹）。 */
    if (!nSlots && !hasText) { setStatus('<span class="warn">这一栏本来就是空的</span>'); return; }
    const parts = [];
    if (hasText) parts.push(TYPE === 'audio' ? '要合成的文本与音色描述' : '提示词');
    if (nSlots) parts.push(nSlots + ' 个参考素材');
    parts.push('参数');
    const ok = await Confirm.ask({
      title: '清空这一栏？',
      body: '将清掉' + parts.join('、') + '（只清' + TYPES[TYPE].zh + '这一栏）。'
        + '清掉后 ' + (CLEAR_UNDO_MS / 1000) + ' 秒内再点这个按钮可以撤销，过期或切走类型就找不回。',
      okLabel: '清空', cancelLabel: '先不清', danger: true,
    });
    if (!ok) return;
    setClearedShot({
      type: TYPE,
      prompt: $('prompt') ? $('prompt').value : (cur().prompt || ''),
      style: $('style') ? $('style').value : (cur().style || ''),
      topBools: Object.assign({}, cur().topBools),
      inputs: Object.keys(m).reduce((o, k) => { o[k] = (m[k] || []).map(it => Object.assign({}, it)); return o; }, {}),
    });
    Object.keys(m).forEach(k => (m[k] || []).forEach(releaseItemUrl));
    cur().inputs = { image: [], video: [], audio: [], frame_first: [], frame_last: [] };
    cur().prompt = ''; cur().style = ''; cur().topBools = {};
    $('prompt').value = ''; $('style').value = '';
    syncPromptBack();
    InlinePolish.clear($('polishInline'));
    renderInputArea(); renderParams(); updateMode(); refreshEst(); refreshPreview(); setStatus('');
    paintPromptHint(); updateGoState();
    clearButtonPaint(true);
    clearTimeout(clearedTimer);
    setClearedTimer(setTimeout(dropClearShot, CLEAR_UNDO_MS));
    setStatus('<span class="ok">✓ 已清空这一栏 · ' + (CLEAR_UNDO_MS / 1000) + ' 秒内再点「撤销清空」可以放回来</span>');
  };
  return {
    MODE_ZH, val, modelLimits, advPlan, readBoolParams, shapeCaps, topBoolCtx, renderTopBools,
    renderShapeFields, advExtras, curAudioModel, curTtsMode, audioTtsFields, syncStyleRow,
    readAudioBools, renderParams, refreshCaps, refreshEst, submitBlockReason, updateGoState,
  };
}
