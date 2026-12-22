/* 设置页域：添加 / 编辑供应商（自定义账号表单） —— 由 settings.js 按卡片域机械拆出（纯搬移，不改逻辑与文案）。
   跨域依赖只走 createSettingsCustom(deps) 递入；后建域的函数由装配层给转发、调用时现取，
   与拆分前同一闭包里函数声明提升同义。注册表与环境密钥住 state.js。 */
import { ref, nextTick } from '../../../vue.runtime.esm-browser.prod.js';
import { REG, setREG } from './state.js';
import { capZh, capGlyph } from './accounts.js';

export function createSettingsCustom(deps) {
  const {
    cusBaseEl, cusCapEl, cusCapsBoxEl, cusKeyEl, cusNameEl, provListEl,
    curTextId, keyFor, renderProv, httpsBaseOk, renderCharsSet,
  } = deps;

  /* ---------- 添加 / 编辑供应商（一个条目 = 一张账号卡 + 多档能力） ----------
     六档能力同一层级：图片生成 / 视频生成 / 语音合成 / 文字 AI / 语音识别 / 联网搜索。
     每一档各自选接口形状与型号 —— 清单写成 sk_custom 的 caps[]，代理按档各建声明、
     共用同一个 keyId，设置页仍是一张账号卡。 */
  const CUS_KIND_ZH = {
    image: '图片生成', video: '视频生成', audio: '语音合成', text: '文字 AI',
    asr: '语音识别', search: '联网搜索',
  };
  const cusKindZh = id => CUS_KIND_ZH[id] || capZh(id);
  const cusKinds = () => window.provKinds().concat(['asr', 'search']);
  const cusShown = ref(false);
  const cusEditing = ref('');
  const cusName = ref('');
  const cusBase = ref('');
  const cusKey = ref('');
  const cusKeyShown = ref(false);
  const cusCount = ref('');
  const cusAddText = ref('添加这一家');
  const cusCancelShown = ref(false);
  const cusFetchBusy = ref('');
  const cusMineGroups = ref([]);
  const cusMineShown = ref(false);
  const cusCaps = ref(['image']);          /* 选中的能力（顺序 = 卡片里那一排的顺序） */
  const cusNamePh = ref('例如「我的中转站」');
  /* kind → { shapeId, models:[{id,name,on,vision,audio,video}] } */
  const cusCfg = new Map();
  let cusAutoName = '';
  let cusAutoBase = '';

  function cusFamilies(kind) { return ((REG && REG.interfaceShapes) || {})[kind] || []; }
  const cusProvById = id => (((REG && REG.providers) || []).find(p => p.id === id) || null);
  function cusTplOf(kind) {
    const cfg = cusCfg.get(kind);
    const fam = cusFamilies(kind).find(f => f.id === (cfg && cfg.shapeId)) || cusFamilies(kind)[0];
    return fam ? cusProvById(fam.template) : null;
  }
  function cusDefaultModels(kind, shapeId) {
    const fams = cusFamilies(kind);
    const fam = fams.find(f => f.id === shapeId) || fams[0];
    const tpl = fam ? cusProvById(fam.template) : null;
    if (!tpl) return [];
    if (kind === 'asr' || kind === 'search') {
      const decl = tpl[kind] || {};
      const ids = Array.isArray(decl.models) ? decl.models.map(m => (m && m.id) || m) : [];
      if (!ids.length && decl.model) ids.push(decl.model);
      return [...new Set(ids.map(String).filter(Boolean))].map(id => ({ id, name: '', on: true }));
    }
    return [...new Set(((tpl.models || []).map(m => m && m.id).filter(Boolean)).map(String))]
      .map(id => ({ id, name: '', on: true }));
  }
  function cusCfgOf(kind) {
    let c = cusCfg.get(kind);
    if (!c) {
      const shapeId = (cusFamilies(kind)[0] || {}).id || '';
      c = { shapeId, models: cusDefaultModels(kind, shapeId) };
      cusCfg.set(kind, c);
    }
    return c;
  }
  function cusSetMsg(text, kind) { Toast.status(window.esc(text || ''), kind); }

  /* 只认新形状：启动时 `migrateProviderStorage` 已把旧条目抬成 caps[]。 */
  function cusCapsOfEntry(e) {
    return (e && Array.isArray(e.caps)) ? e.caps : [];
  }
  function loadCusEntry(e) {
    cusCaps.value = [];
    cusCfg.clear();
    cusCapsOfEntry(e).forEach(cap => {
      const kind = String((cap && cap.kind) || '');
      if (cusKinds().indexOf(kind) < 0 || cusCaps.value.indexOf(kind) >= 0) return;
      cusCaps.value.push(kind);
      const fams = cusFamilies(kind);
      const shapeId = (cap.shapeId && fams.some(f => f.id === cap.shapeId)) ? cap.shapeId
        : ((fams.find(f => f.template === cap.shape) || {}).id || (fams[0] || {}).id || '');
      const cfg = { shapeId, models: [] };
      const defaults = cusDefaultModels(kind, shapeId);
      const byId = new Map(defaults.map(m => [m.id, m]));
      (cap.models || []).forEach(m => {
        const id = String((m && m.id) || (typeof m === 'string' ? m : '') || '').trim();
        if (!id) return;
        cfg.models.push({ id, name: String((m && m.name) || ''), on: true,
          vision: m && m.vision, audio: m && m.audio, video: m && m.video,
          _default: byId.has(id) });
      });
      cusCfg.set(kind, cfg);
    });
    if (!cusCaps.value.length) { cusCaps.value = ['image']; cusCfgOf('image'); }
  }
  /* 显示名预填：按第一类自动编号（「图片生成 1 / 视频生成 2」这种），换类型跟着换，用户改过就不再动。 */
  function cusDefaultName() {
    const kind = cusCaps.value[0] || 'image';
    const zh = cusKindZh(kind);
    const taken = new Set(Api.customList().filter(e => {
      const caps = cusCapsOfEntry(e);
      return caps.length && caps[0].kind === kind;
    }).map(e => (e.name || '').trim()));
    for (let i = 1; i < 200; i++) { const n = i === 1 ? zh : zh + ' ' + i; if (!taken.has(n)) return n; }
    return zh;
  }
  function cusFillName() { cusAutoName = cusDefaultName(); cusName.value = cusAutoName; }
  function cusSyncName() {
    if (cusEditing.value) return;
    const cur = String(cusName.value || '').trim();
    if (!cur || cur === cusAutoName) cusFillName();
  }
  function cusFillBase() {
    const t = cusTplOf(cusCaps.value[0] || 'image');
    cusAutoBase = (t && t.base) || '';
    cusBase.value = cusAutoBase;
  }
  function cusSyncBase() {
    const cur = String(cusBase.value || '').trim();
    if (!cur || cur === cusAutoBase) cusFillBase();
  }
  function paintCusCount() {
    if (!cusCount) return;
    const chosen = cusCaps.value.map(cusKindZh).join(' + ') || '还没选类型';
    cusCount.value = chosen + ' · 合计已接 ' + Api.customList().filter(e => cusCapsOfEntry(e).length).length + ' 家';
  }
  /* 「已添加的几家」：按第一类分组、全部列出来；一行里把它会做的几类都念出来。 */
  function paintCusMine() {
    /* 搬迁之后这里只剩真正的供应商条目（keyId-only 的补能力条目不在这一列里）。 */
    const list = Api.customList().filter(e => e && !e.keyId && e.id && cusCapsOfEntry(e).length);
    cusMineShown.value = !!list.length;
    const cusGroupOf = e => { const caps = cusCapsOfEntry(e); return (caps[0] && caps[0].kind) || 'image'; };
    const kinds = cusKinds();
    const extra = [...new Set(list.map(cusGroupOf))].filter(k => kinds.indexOf(k) < 0);
    cusMineGroups.value = kinds.concat(extra).map(k => {
      const mine = list.filter(e => cusGroupOf(e) === k);
      return {
        kind: k, zh: k === 'text' ? '文字 AI' : cusKindZh(k),
        items: mine.map(e => ({
          id: e.id,
          name: e.name || e.id,
          capsZh: cusCapsOfEntry(e).map(c => cusKindZh(c && c.kind)).join(' / '),
          modelsN: cusCapsOfEntry(e).reduce((n, c) => n + ((c && c.models) || []).length, 0),
        })),
      };
    }).filter(g => g.items.length);
  }
  function openCus() {
    cusShown.value = true;
    if (cusEditing.value) cusReset();
    renderCus();
    nextTick(() => {
      /* 表单是固定浮层，不需要把文档滚过来；把光标放在该填的那一格。 */
      const focus = String(cusName.value || '').trim() ? cusBaseEl.value : cusNameEl.value;
      if (focus) window.focusQuiet(focus);
    });
  }
  /* 收起来 = 这一张卡不再占位；正在编辑的那一条原样留着（没点「保存这一家」就没动过它）。 */
  function hideCus() {
    cusShown.value = false;
    if (cusEditing.value) cusReset();
    renderProv();
  }
  function renderCus() {
    paintCusCaps();
    paintCusNamePh();
    paintCusCount();
    paintCusMine();
    cusSyncBase();
    cusSyncName();
    paintCusCapBlocks();
  }
  /* 能力那一排：**可多选**，六档平级（图片 / 视频 / 语音 / 文字 / 识别 / 搜索）。
     选中一档就在下面画那一档的接口形状与型号；不再把识别 / 搜索当文字档的开关。 */
  function paintCusCaps() {
    const el = cusCapEl.value;
    if (!el) return;
    el.innerHTML = cusKinds().map(c => {
      const on = cusCaps.value.indexOf(c) >= 0;
      return '<button class="capcell' + (on ? ' on main' : '') + '" type="button"'
        + ' data-cuscap="' + window.esc(c) + '" title="' + window.esc(cusKindZh(c) + (on ? ' · 已选' : ' · 点一下选上')) + '">'
        + capGlyph(c) + '</button>';
    }).join('') + '<span class="hint">可多选 · 六档能力平级</span>';
  }
  function pickCusCap(cap) {
    if (cusKinds().indexOf(cap) < 0) return;
    if (cusCaps.value.indexOf(cap) >= 0) {
      if (cusCaps.value.length === 1) { cusSetMsg('至少要留一档能力。', 'err'); return; }
      cusCaps.value = cusCaps.value.filter(k => k !== cap);
      cusCfg.delete(cap);
    } else {
      cusCaps.value = cusCaps.value.concat([cap]);
      cusCfgOf(cap);
    }
    renderCus();
  }
  function paintCusNamePh() { cusNamePh.value = '例如「我的中转站」'; }
  /* 每一档的配置块：接口形状 · 型号清单 ·（文字档）每行能收的输入。 */
  function capBlockHTML(kind) {
    const cfg = cusCfgOf(kind);
    const es = window.esc(kind);
    const fams = cusFamilies(kind);
    const shapeOpts = fams.length
      ? fams.map(f => '<option value="' + window.esc(f.id) + '"' + (f.id === cfg.shapeId ? ' selected' : '') + '>'
        + window.esc(f.name) + '</option>').join('')
      : '<option value="">这一档还没有登记接口形状</option>';
    const rows = cfg.models.map(m => {
      const id = window.esc(m.id);
      if (kind !== 'text') {
        return '<label class="cfg-model"><input type="checkbox" data-cfg-model="' + id + '" data-cfg-kind="' + es + '"'
          + (m.on ? ' checked' : '') + '><span><code>' + id + '</code>'
          + (m.name && m.name !== m.id ? ' <i>' + window.esc(m.name) + '</i>' : '') + '</span></label>';
      }
      const mediaTagOf = (field, zh) => {
        const v = m[field];
        const cls = v === true ? ' on' : v === false ? ' off' : '';
        const tip = v === true ? '已声明支持' + zh + '输入（点一下改为不支持）'
          : v === false ? '已声明不支持' + zh + '输入（点一下改回自动）'
            : '自动判断' + zh + '输入（点一下声明支持）';
        return '<button class="chip sm med-tag' + cls + '" type="button" data-cfg-med="' + field + '"'
          + ' data-cfg-kind="' + es + '" data-cfg-id="' + id + '" title="' + window.esc(tip) + '">' + zh + '</button>';
      };
      return '<label class="cfg-model cfg-model-text"><input type="checkbox" data-cfg-model="' + id + '" data-cfg-kind="' + es + '"'
        + (m.on ? ' checked' : '') + '><span><code>' + id + '</code>'
        + (m.name && m.name !== m.id ? ' <i>' + window.esc(m.name) + '</i>' : '') + '</span>'
        + '<span class="med-tags"><span class="chip sm med-tag fixed" title="文字输入始终支持">字</span>'
        + mediaTagOf('vision', '图') + mediaTagOf('audio', '音') + mediaTagOf('video', '视') + '</span></label>';
    }).join('');
    return '<section class="capcfg" data-capcfg="' + es + '">'
      + '<header class="capcfg-h"><span class="cg">' + capGlyph(kind) + '</span>'
        + '<b>' + window.esc(cusKindZh(kind)) + '</b><span class="sp"></span>'
        + '<button class="ghost mini" type="button" data-cfg-del="' + es + '" title="移除这一档">移除</button></header>'
      + '<div class="krow thin"><span class="kn">接口形状</span>'
        + '<select data-cfg-shape="' + es + '">' + shapeOpts + '</select></div>'
      + '<div class="krow thin align-start"><span class="kn">型号</span>'
        + '<div class="cfg-models">' + (rows || '<span class="hint sm">还没有型号：填 id 或点「取一次」。</span>') + '</div></div>'
      + '<div class="krow thin"><span class="kn">添加型号</span>'
        + '<input data-cfg-new="' + es + '" placeholder="型号 id，逗号分隔多个">'
        + '<button class="ghost mini" type="button" data-cfg-add="' + es + '">添加</button>'
        + ((kind === 'asr' || kind === 'search') ? ''
          : '<button class="ghost mini" type="button" data-cfg-fetch="' + es + '"'
            + (cusFetchBusy.value === kind ? ' disabled' : '') + '>' + (cusFetchBusy.value === kind ? '获取中…' : '取一次') + '</button>')
        + '</div>'
      + '</section>';
  }
  function paintCusCapBlocks() {
    const el = cusCapsBoxEl.value;
    if (!el) return;
    el.innerHTML = cusCaps.value.map(capBlockHTML).join('');
  }
  function cusAddIds(kind, raw) {
    const cfg = cusCfgOf(kind);
    const ids = String(raw || '').split(/[,，\s]+/).map(s => s.trim()).filter(Boolean);
    if (!ids.length) return 0;
    ids.forEach(id => {
      if (!cfg.models.some(m => m.id === id)) cfg.models.push({ id, name: '', on: true });
    });
    paintCusCapBlocks();
    return ids.length;
  }
  async function fetchCusModelsFor(kind, btn) {
    if (kind === 'asr' || kind === 'search') {
      cusSetMsg('这一档没有型号清单接口：直接在下面添加型号。', '');
      return;
    }
    const t = cusTplOf(kind);
    if (!t) { cusSetMsg('先选一个「接口形状」。', 'err'); return; }
    const base = String(cusBase.value || '').trim().replace(/\/+$/, '');
    if (!httpsBaseOk(base)) { cusSetMsg('先填接口地址（要 https:// 开头）。', 'err'); return; }
    const key = String(cusKey.value || '').replace(/^\s*Bearer\s+/i, '').replace(/\s+/g, '').trim();
    if (!key) { cusSetMsg('先填密钥。', 'err'); if (cusKeyEl.value) window.focusQuiet(cusKeyEl.value); return; }
    cusFetchBusy.value = kind;
    if (btn) { btn.disabled = true; btn.textContent = '获取中…'; }
    try {
      const r = await Net.fetch('/custom/models', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shape: t.id, base, key }), timeout: 25000, retry: 0,
      });
      let d = {};
      try { d = (await r.json()) || {}; } catch (e) { throw new Error('代理没有返回 JSON（HTTP ' + r.status + '）'); }
      const list = Array.isArray(d.models) ? d.models : [];
      if (!list.length) throw new Error(d.error || ('它没有返回型号列表（HTTP ' + r.status + '）'));
      const cfg = cusCfgOf(kind);
      list.forEach(m => {
        const id = String((m && (m.id || m.name)) || '').trim();
        if (!id) return;
        const hit = cfg.models.find(x => x.id === id);
        if (hit) { if (!hit.name) hit.name = String((m && m.name) || ''); }
        else cfg.models.push({ id, name: String((m && m.name) || ''), on: true });
      });
      paintCusCapBlocks();
      cusSetMsg('从「' + (d.from || base) + '」拿到 ' + list.length + ' 个型号，已全部勾上。', 'ok');
    } catch (e) { cusSetMsg('获取失败：' + errText(e), 'err'); }
    finally {
      cusFetchBusy.value = '';
      if (btn) { btn.disabled = false; btn.textContent = '取一次'; }
    }
  }
  function cusCycleMedia(kind, id, field) {
    const cfg = cusCfgOf(kind);
    const m = cfg.models.find(x => x.id === id);
    if (!m) return;
    const cur = m[field];
    m[field] = cur === undefined ? true : cur === true ? false : undefined;
    paintCusCapBlocks();
  }
  let cusWired = false;
  function initCusForm() {
    if (cusWired) return;
    cusWired = true;
    /* 类型那一排的点击由账号卡流的委托（provListEl 上的 [data-cuscap]）接住 ——
       表单被搬进那张卡里，不要再绑第二份：两个 handler 各 toggle 一次等于没点。 */
    if (!cusCapsBoxEl.value) return;
    cusCapsBoxEl.value.addEventListener('click', ev => {
      const t = ev.target;
      const rm = t.closest && t.closest('[data-cfg-del]');
      if (rm) { ev.preventDefault(); pickCusCap(rm.dataset.cfgDel); return; }
      const add = t.closest && t.closest('[data-cfg-add]');
      if (add) {
        ev.preventDefault();
        const kind = add.dataset.cfgAdd;
        const inp = cusCapsBoxEl.value.querySelector('[data-cfg-new="' + window.esc(kind) + '"]');
        const n = cusAddIds(kind, (inp || {}).value || '');
        if (n && inp) inp.value = '';
        return;
      }
      const ft = t.closest && t.closest('[data-cfg-fetch]');
      if (ft) { ev.preventDefault(); fetchCusModelsFor(ft.dataset.cfgFetch, ft); return; }
      const med = t.closest && t.closest('[data-cfg-med]');
      if (med) { ev.preventDefault(); cusCycleMedia(med.dataset.cfgKind, med.dataset.cfgId, med.dataset.cfgMed); return; }
    });
    cusCapsBoxEl.value.addEventListener('change', ev => {
      const t = ev.target;
      const sh = t.closest && t.closest('[data-cfg-shape]');
      if (sh) {
        const cfg = cusCfgOf(sh.dataset.cfgShape);
        cfg.shapeId = sh.value;
        cfg.models = cusDefaultModels(sh.dataset.cfgShape, cfg.shapeId);
        paintCusCapBlocks();
        return;
      }
      const m = t.closest && t.closest('[data-cfg-model]');
      if (m) { const cfg = cusCfgOf(m.dataset.cfgKind); const hit = cfg.models.find(x => x.id === m.dataset.cfgModel); if (hit) hit.on = !!m.checked; paintCusCount(); return; }
    });
    cusCapsBoxEl.value.addEventListener('keydown', ev => {
      if (ev.key !== 'Enter') return;
      const inp = ev.target.closest && ev.target.closest('[data-cfg-new]');
      if (!inp) return;
      ev.preventDefault();
      const kind = inp.dataset.cfgNew;
      const n = cusAddIds(kind, inp.value);
      if (n) inp.value = '';
    });
  }
  async function afterCustomChanged(droppedKid) {
    try { await DataSync.flush(); } catch (e) {}
    Api.clearCaches();
    setREG(await Api.registry().catch(() => null));
    Api.setRegistry(REG);
    renderProv();
    /* 注册表变了 → 「素材库」那张卡里的两个型号下拉要重画（型号清单换了）。 */
    renderCharsSet();
    paintCusCount();
    paintCusMine();
    try {
      if (window.SbBal) {
        const live = new Set((REG.providers || []).map(p => p.keyId || p.id).map(String));
        SbBal.setList(SbBal.off().map(String).filter(k => live.has(k)));
      }
      const top = window.top || window;
      if (droppedKid && top && typeof top.__sbBalanceDrop === 'function') top.__sbBalanceDrop(droppedKid);
    } catch (e) {}
  }
  function cusReset() {
    cusEditing.value = '';
    cusAddText.value = '添加这一家';
    cusCancelShown.value = false;
    cusName.value = ''; cusBase.value = ''; cusKey.value = '';
    cusAutoName = '';
    cusAutoBase = '';
    cusCaps.value = ['image'];
    cusCfg.clear();
    cusCfgOf('image');
    renderCus();
  }
  async function editCus(kid) {
    const e = Api.customList().find(x => x && x.id === kid);
    if (!e) { cusSetMsg('清单里找不到这一条，刷新一次页面。', 'err'); return; }
    loadCusEntry(e);
    cusShown.value = true;
    /* 「哪一张卡里有这一格」要重画网格才知道：添加卡里那个落点是 cusShown 变了才画出来的。 */
    renderProv();
    cusEditing.value = kid;
    cusAutoName = '';
    cusAutoBase = '';
    cusName.value = e.name || '';
    cusBase.value = e.base || '';
    cusKey.value = keyFor(kid);
    cusAddText.value = '保存这一家';
    cusCancelShown.value = true;
    renderCus();
    cusSetMsg('正在改「' + (e.name || kid) + '」。', '');
    nextTick(() => { if (cusNameEl.value) window.focusQuiet(cusNameEl.value); });
  }
  async function removeCus(kid) {
    const e = Api.customList().find(x => x && x.id === kid);
    const wasText = (() => { try { return curTextId() === kid; } catch (err) { return false; } })();
    const go = await Confirm.ask({
      title: '删掉这一家？', danger: true, okLabel: '删除',
      sub: '删掉「' + ((e && e.name) || kid) + '」，连它名下的密钥、型号选择与「暂时不用」勾选一起清。',
      body: '重新添加同一家网关要重填密钥。'
        + (wasText ? '\n\n注意：这一家是当前文字 AI，删掉后会改用别家。' : ''),
    });
    if (!go) return;
    if (!Api.customDrop(kid)) {
      cusSetMsg('没删掉：本机存储满，先清缓存。', 'err');
      return;
    }
    if (cusEditing.value === kid) cusReset();
    await afterCustomChanged(kid);
    cusSetMsg('已删掉「' + ((e && e.name) || kid) + '」。', 'ok');
  }
  async function addCus() {
    const name = String(cusName.value || '').trim();
    if (!name) { cusSetMsg('写个显示名', 'err'); return; }
    const base = String(cusBase.value || '').trim().replace(/\/+$/, '');
    if (!httpsBaseOk(base)) {
      cusSetMsg('地址要以 https:// 开头。', 'err');
      return;
    }
    const caps = [];
    for (const kind of cusCaps.value) {
      const cfg = cusCfgOf(kind);
      const fams = cusFamilies(kind);
      const fam = fams.find(f => f.id === cfg.shapeId) || fams[0];
      if (!fam) { cusSetMsg('「' + cusKindZh(kind) + '」没有可用的接口形状。', 'err'); return; }
      const tpl = cusProvById(fam.template);
      if (!tpl) { cusSetMsg('找不到「' + fam.name + '」对应的模板声明。', 'err'); return; }
      if (kind === 'asr' || kind === 'search') {
        if (!tpl[kind] || (tpl.extraCaps || []).indexOf(kind) < 0) {
          cusSetMsg('「' + fam.name + '」没有声明' + cusKindZh(kind) + '，换一个接口形状。', 'err');
          return;
        }
      } else if (tpl.kind !== kind) {
        cusSetMsg('「' + fam.name + '」不是' + cusKindZh(kind) + '那一类。', 'err');
        return;
      }
      const models = cfg.models.filter(m => m.on && m.id).map(m => {
        const one = { id: m.id };
        if (m.name && m.name !== m.id) one.name = m.name;
        ['vision', 'audio', 'video'].forEach(k => { if (m[k] !== undefined) one[k] = !!m[k]; });
        return one;
      });
      if (!models.length && kind !== 'asr' && kind !== 'search') { cusSetMsg('「' + cusKindZh(kind) + '」至少加一个型号。', 'err'); return; }
      const clash = Api.hostOwner(REG, base, tpl);
      if (clash && clash.kind === 'other-provider' && !clash.custom) {
        cusSetMsg('这个地址是「' + clash.name + '」的官方地址，接口形状要换成它自己那一档。', 'err');
        return;
      }
      caps.push({ kind, shape: tpl.id, shapeId: fam.id, models });
    }
    if (!caps.length) { cusSetMsg('至少选一档能力。', 'err'); return; }
    const id = cusEditing.value || Api.customId();
    const beforeCaps = cusEditing.value
      ? cusCapsOfEntry(Api.customList().find(e => e && e.id === id) || {}) : [];
    const list = Api.customList().filter(e => e && e.id !== id);
    list.push({ id, name, base, caps });
    const key = String(cusKey.value || '').replace(/^\s*Bearer\s+/i, '').replace(/\s+/g, '').trim();
    /* 先落密钥、再落那份清单：密钥这一格写不进去（配额满 / 隐私模式）时当场收工，
       不会出现「卡片说已添加、下一次调用才发现根本没有密钥」。写盘走 `window.LS`
       （本机存储的唯一包装），它把「写不进去」变成 false 而不是一条控制台红字。 */
    let keySaved = true;
    if (key) keySaved = window.LS.set('sk_key_' + id, key);
    else if (cusEditing.value) keySaved = window.LS.del('sk_key_' + id);
    if (!keySaved) {
      cusSetMsg('「' + name + '」没有保存：本机存储写不进密钥这一格，先清一次缓存再重填。', 'err');
      return;
    }
    /* 清单这一格写不进去（配额满 / 隐私模式）时当场收工，顺手把刚写进去的密钥摘掉
       —— 留下一把没人认领的 sk_key_<id>，它会跟着导出 / 云同步跑到别的机器上。 */
    if (!Api.customSet(list)) {
      window.LS.del('sk_key_' + id);
      cusSetMsg('「' + name + '」没有保存：本机存储写不进清单这一格，先清一次缓存再重试。', 'err');
      return;
    }
    /* 编辑时删掉的那几类：把它们的型号偏好槽一起摘掉，免得下次加回同一类时旧清单又冒出来。 */
    if (window.ModelPrefs && window.ModelPrefs.dropKind) {
      beforeCaps.forEach(c => {
        if (caps.every(x => x.kind !== c.kind)) window.ModelPrefs.dropKind(id, c.kind);
      });
    }
    await afterCustomChanged();
    const wasEditing = cusEditing.value;
    cusReset();
    /* 加完 / 存完就收起来（回到「预设」形态）：这张卡平时是清单，展开只是临时填一填。
       回执走 Toast —— 收起之后表单里那一行字没人看得见。 */
    cusShown.value = false;
    renderProv();
    Toast.receipt('已' + (wasEditing ? '保存' : '添加') + '「' + name + '」（'
      + caps.map(c => cusKindZh(c.kind)).join(' / ') + '）。', 'ok');
  }
  function cancelCus() {
    const n = cusEditing.value;
    cusReset();
    cusSetMsg(n ? '已取消编辑。' : '', '');
  }

  return {
    cusShown, cusEditing, cusName, cusBase, cusKey, cusKeyShown, cusCount, cusAddText,
    cusCancelShown, cusFetchBusy, cusMineGroups, cusMineShown, cusNamePh,
    openCus, hideCus, renderCus, pickCusCap, initCusForm, afterCustomChanged,
    editCus, removeCus, addCus, cancelCus, cusFamilies, cusDefaultModels,
  };
}
