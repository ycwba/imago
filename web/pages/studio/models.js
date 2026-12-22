/* 工作台注册表与型号：平台分组 / 当前型号 / 型号下拉 / 语音台现取型号。页面装配在 ../studio.js，跨域状态在 ./state.js。 */
import {
  REG, TYPE, TYPES, cur,
} from './state.js';

export function createStudioModels(d) {
  const {
    $, loadPicks, paintLeft, refreshCaps, savePick, syncDropdowns,
  } = d;
  /* ============================ ③ 注册表与型号 ============================ */
  const groups = () => Api.pickable((REG.providers || []).filter(p => p.kind === TYPES[TYPE].provKind));
  function provLabelOf(id) {
    /* 本机账行（盘对账补账 / 重绑 / 本地上传）没有平台注记：说「本机」，不亮裸 id */
    if (!id || id === 'local' || id === '本机') return '本机';
    const hit = (REG.providers || []).find(p => p.id === id);
    const name = (hit && hit.name) || id || '';
    return name.replace(/\s*(生图|视频|图片|音频|语音合成|音乐)$/, '') || name;
  }
  function provLabelFor(it) {
    const p = provById(it.provider);
    const known = it.mtype === '图片' || it.mtype === '视频' || window.isAudioType(it.mtype);
    const want = known ? window.mediaKindOf(it.mtype) : '';
    if (it.localAsset && p && want && p.kind !== want) return '本机';
    return provLabelOf(it.provider);
  }
  const provById = id => (REG.providers || []).find(p => p.id === id) || null;
  const provGroups = () => groups();
  function currentModel() {
    const val = $('model').value;
    const g = provGroups();
    /* modelDocs 也要查，而且查到的要和 p.models 里同 id 的那份合起来（声明兜底、能力优先）。 */
    for (const p of g) {
      const base = (p.models || []).concat((p.modelDocs) || []);
      for (const m of base) if (p.id + '::' + m.id === val) {
        const d = (p.models || []).find(x => x.id === m.id) || {};
        const out = Object.assign({}, m, d);
        out.options = Object.assign({}, m.options || {}, d.options || {});
        return { prov: p, model: out };
      }
    }
    const g0 = g[0];
    return g0 ? { prov: g0, model: (g0.models || [])[0] || {} } : { prov: null, model: {} };
  }
  function audioModels(prov) {
    const p = prov || null;
    const base = (p && p.models) || [];
    const declared = new Map((base.concat((p && p.modelDocs) || [])).map(m => [m.id, m]));
    const live = ((cur().liveModels || {})[p && p.id] || null);
    const off = m => !!(window.ModelPrefs && window.ModelPrefs.isOff(p, (m && m.id) || m));
    /* 能力接口给的是**这一家上游的原始清单**（MiMo 的 /v1/models 同时列 TTS 与对话模型）。
       语音台只列这一条声明收的型号：modelsFilter / modelsExclude 与设置页、代理同一套判据。
       modelsGrow:false 与 capabilities 同一口径：声明外型号不长进下拉 ——
       拾帧的 /v1/catalog 视频、图片、音频混在一份清单里，声明清一遍才不会把
       图片 / 视频型号漏进语音台。 */
    const allow = m => !(window.TextAI && TextAI.modelAllowed) || TextAI.modelAllowed(p, (m && m.id) || m);
    const locked = p && p.modelsGrow === false;
    const list = (live && live.length)
      ? live.filter(m => !off(m) && allow(m) && (!locked || declared.has(m.id)))
      : base;
    return list.map(m => {
      const d = declared.get(m.id) || {};
      const out = Object.assign({}, d, m);
      out.options = Object.assign({}, d.options || {}, m.options || {});
      return out;
    });
  }
  function renderModelOptions() {
    const sel = $('model');
    if (!sel) return;
    /* 每种类型各记一个型号（studio_pick）：本类型内存里那份优先，其次盘上记的那份，
       最后才是当前下拉值（换类型时它还是上一栏的型号，多半在新型号清单里根本不存在）。 */
    const prev = cur().model || loadPicks()[TYPE] || sel.value || '';
    const g = provGroups();
    let html;
    if (TYPE === 'audio') {
      const opts = g.map(p => ({ p, ms: audioModels(p) })).filter(x => x.ms.length);
      html = opts.length ? opts.map(({ p, ms }) =>
        '<optgroup label="' + window.esc(p.displayName || p.name) + '">'
        + ms.map(m => '<option value="' + window.esc(p.id + '::' + m.id) + '" title="' + window.esc(m.name || '') + '">' + window.esc(m.id) + '</option>').join('')
        + '</optgroup>').join('')
        : '<option value="">注册表里没有语音平台</option>';
    } else {
      html = g.map(p =>
        '<optgroup label="' + window.esc(p.displayName || p.name) + '">'
        + (p.models || []).map(m => '<option value="' + window.esc(p.id + '::' + m.id) + '" title="' + window.esc((m.name || '').replace(/"/g, '&quot;')) + '">' + window.esc(m.id) + '</option>').join('')
        + '</optgroup>').join('');
    }
    /* 选项没变就别碰 DOM：型号下拉是公共 Dropdowns 画的浮层，重画一次就换掉节点。 */
    const listChanged = sel.innerHTML !== html;
    if (listChanged) sel.innerHTML = html;
    const ok = prev && [...sel.options].some(o => o.value === prev);
    const next = ok ? prev : (sel.options[0] ? sel.options[0].value : '');
    const valChanged = sel.value !== next;
    if (valChanged) sel.value = next;
    if (sel.value) { cur().model = sel.value; savePick(TYPE, sel.value); }
    if (listChanged || valChanged || !sel._ddBuilt) syncDropdowns();
    if (TYPE === 'audio') loadLiveAudioModels();
  }
  const LIVE = { key: '', busy: null };
  async function loadLiveAudioModels() {
    if (TYPE !== 'audio') return;
    if (LIVE.busy) return;
    const run = (async () => {
      const st = cur();
      let env = {}, envKnown = false;
      try { env = await Api.envStatus(); envKnown = !!(Api.envKnown && Api.envKnown()); } catch (e) { env = {}; }
      const canJudge = !!(envKnown && Api.provUsable);
      const provs = provGroups().filter(p => p.endpoints && p.endpoints.models
        && (canJudge ? Api.provUsable(p, env) : true));
      const key = provs.map(p => p.id).join(',');
      if (key === LIVE.key) return;
      LIVE.key = key;
      if (!provs.length) return;
      st.liveModels = {};
      const got = await Promise.all(provs.map(async prov => {
        try {
          const d = await Api.request(prov, 'models');
          const list = Api.modelRows(d).map(m => (m && (m.id || m.name)) || '').filter(Boolean);
          const re = prov.modelsFilter ? new RegExp(prov.modelsFilter) : null;
          const found = list.filter(id => !re || re.test(id));
          if (!found.length) return null;
          const declared = new Map((prov.models || []).concat(prov.modelDocs || []).map(m => [m.id, m]));
          return [prov.id, found.map(id => declared.get(id) || Object.assign({ id, name: id }, prov.newModelDefaults || {}))];
        } catch (e) {
          console.warn('[studio] ' + (prov.name || prov.id) + ' 的型号列表接口不可用，用注册声明：', e.message);
          return null;
        }
      }));
      const okList = got.filter(Boolean);
      if (!okList.length) LIVE.key = '';
      okList.forEach(pair => { st.liveModels[pair[0]] = pair[1]; });
      if (TYPE !== 'audio' || cur() !== st) return;
      const keep = $('model').value;
      renderModelOptions();
      if (keep && [...$('model').options].some(o => o.value === keep)) $('model').value = keep;
    })();
    LIVE.busy = run;
    try { return await run; }
    finally { if (LIVE.busy === run) LIVE.busy = null; }
  }
  $('model').addEventListener('change', () => {
    cur().model = $('model').value;
    savePick(TYPE, cur().model);
    paintLeft();
    refreshCaps();
  });
  function paintSubNote() {
    const el = $('stSub');
    if (!el) return;
    const { prov } = currentModel();
    const lead = [];
    if (TYPE === 'audio') {
      const all = Api.pickable((REG.providers || []).filter(p => p.kind === 'audio'));
      if (all.length > 1 && prov) lead.push('当前这一家：' + (prov.displayName || prov.name) + '（共 ' + all.length + ' 家）');
    }
    let txt = lead.join(' · ');
    if (prov) {
      const src = (window.Capabilities && Capabilities.sourceOf) ? Capabilities.sourceOf(prov) : null;
      const bits = [];
      if (txt) bits.push(txt);
      if (src) bits.push(Capabilities.srcTextOf(src));
      if (TYPE !== 'audio') bits.push(prov.displayName || prov.name);
      txt = bits.join(' · ');
    }
    el.textContent = txt;
    el.classList.toggle('warn', false);
  }
  return {
    provLabelFor, provById, provGroups, currentModel, audioModels, renderModelOptions,
    paintSubNote,
  };
}
