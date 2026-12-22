/* 导演台生成域·批量弹窗：「生成全部分镜」确认弹窗（统一配置 / 逐镜覆盖 / 报价）与批量价钱文案。装配在 ../gen.js，跨域件经 S 取。 */
import * as ShotCfg from '../../shot-cfg.js';
import { askConfigSpec, applySpecToChoices, boardTextOf } from '../../shot-config-ai.js';
import { defaultTakeOf } from '../../takes.js';

export function createGenDialog(E, S) {
const {
  cfg, allShots, resolvedModel, comboLabel, shotCombo, renderAll,
  scheduleSave, projOf, wsOf, regOf, Panel,
} = E;
const { catOf, emptyUni, mergeChoiceOf, batchFingerprintOf, genAllPlan, genAllQuote } = S;
function takePromptHTML(text, key, views) {
  const prompt = String(text || '').trim();
  if (!prompt) return '<div class="pl-prompt-empty">暂无描述</div>';
  return '<details class="pl-prompt" data-prompt="' + esc(key) + '"' + (views.get(key)?.open ? ' open' : '') + '>'
    + '<summary><span class="pl-prompt-preview">' + esc(prompt.slice(0, 120)) + (prompt.length > 120 ? '…' : '')
    + '</span><span class="pl-prompt-expand">展开</span><span class="pl-prompt-collapse">收起</span></summary>'
    + '<div class="pl-prompt-body" tabindex="0" aria-label="完整提示词">' + esc(prompt) + '</div></details>';
}
function keepPromptViews(root, views) {
  root.querySelectorAll('[data-prompt]').forEach(el => views.set(el.dataset.prompt,
    { open: el.open, top: el.querySelector('.pl-prompt-body').scrollTop }));
}
function restorePromptViews(root, views) {
  root.querySelectorAll('[data-prompt]').forEach(el => {
    el.querySelector('.pl-prompt-body').scrollTop = views.get(el.dataset.prompt)?.top || 0;
  });
}
/* 批量写回只走 shot-cfg 的唯一写入口：标准字段 / opts / adv / 时长一份不漏，
   换型号后多出来的标准键也由它剪掉。 */
function applyBatchConfig(target, draft) {
  const r = ShotCfg.copyCfgTo(target, draft, catOf());
  /* 换了型号之后参考图按新上限收一次：多出来的先暂存（风格 / 场景参考先让位），不在提交时被静默截掉。 */
  try { if (Panel && Panel.fitRefsToModel) batchFitN += Panel.fitRefsToModel(target).parked || 0; } catch (e) { /* 收不了就按提交时的截断走 */ }
  return r;
}
let batchFitN = 0;
async function genAllScopeDialog(plan) {
  const runProj = projOf(), choices = new Map(), views = new Map();
  const checked = new Map(), freshChecked = new Map();
  /* 顶部一套「统一配置」：一直可见，没选统一型号时按第一镜的生效型号列声明，
     逐镜再按各自型号认领（不支持的键跳过并报数）。 */
  const uni = emptyUni();
  ShotCfg.bustCatalog();
  const cat = catOf();
  const openCfgs = new Set(), openAdv = new Set();
  let root, go, save, quotedPlan = null, quoteSeq = 0, filter = 'all', result = null;
  const sameProject = () => projOf() === runProj && wsOf().curId === runProj.id;
  const selectionOf = () => {
    const sel = new Map();
    plan.todo.forEach(sh => {
      const takes = (plan.takes.get(sh) || []).filter(c => checked.get(c));
      const fresh = freshChecked.get(sh) ? plan.fresh.get(sh) || 0 : 0;
      if (takes.length + fresh) sel.set(sh, { takes, fresh });
    });
    return sel;
  };
  const unitsOf = (p, sh) => [...new Set([...(p.takes.get(sh) || []),
    ...(p.fresh.get(sh) ? [defaultTakeOf(sh)] : [])])];
  const refreshChecks = () => {
    plan.todo.forEach(sh => {
      (plan.takes.get(sh) || []).forEach(c => { if (!checked.has(c)) checked.set(c, true); });
      if (!freshChecked.has(sh)) freshChecked.set(sh, true);
    });
  };
  /* 型号下拉一律用**目录键**（平台/型号）：两家同名型号分得开，落盘也认得准。 */
  const modelOptions = (value, emptyText) => {
    const groups = new Map();
    cat.list.forEach(e => {
      const g = groups.get(e.providerName) || [];
      g.push(e); groups.set(e.providerName, g);
    });
    let out = '<option value="">' + esc(emptyText || '沿用候选型号') + '</option>';
    groups.forEach((list, name) => {
      out += '<optgroup label="' + esc(name) + '">' + list.map(e =>
        '<option value="' + esc(e.key) + '"' + (e.key === value ? ' selected' : '') + '>'
        + esc(e.name) + '</option>').join('') + '</optgroup>';
    });
    return out;
  };
  const modeOptions = (model, value) => '<option value="">按素材匹配</option>' + Capabilities.combos(model).map(c =>
    '<option value="' + esc(c.id) + '"' + (c.id === value ? ' selected' : '') + '>'
    + esc(Capabilities.comboLabel(c)) + '</option>').join('');
  /* 配置改动只更新数据与页脚：镜头清单 DOM 不动，正在敲的那一格不会被换掉。 */
  const softRefresh = () => {
    if (!root) return;
    recompute();
    refreshFooter(genAllPlan(choices, selectionOf(), uni));
    paintCfgSummary();
  };
  /* 某一套规格 → 可写的 cfg：声明 / 取值 / 默认值仍全问 shot-cfg。 */
  const cfgOfSpec = (modelKey, combo, params, fallback) => {
    const e = ShotCfg.entryOfModel(modelKey, cat);
    if (!e) return null;
    /* 逐镜配置区要有「这一镜原来的配置」做底：空着不代表程序默认。
       顶部统一配置是稀疏的，故意不递底稿（空值 = 不统一）。 */
    const merged = Object.assign({}, fallback ? ShotCfg.paramsOfCfg(fallback) : {}, params || {});
    Object.keys(params || {}).forEach(k => {
      if (params[k] === '' || params[k] === undefined || params[k] === null) delete merged[k];
    });
    const r = ShotCfg.normalize({ model: e.key, params: merged }, { catalog: cat, combo: combo || '' });
    return r.cfg || null;
  };
  const firstModelKey = () => {
    const sh = plan.todo[0];
    const d = sh && plan.drafts.get(defaultTakeOf(sh));
    const e = d && ShotCfg.modelOf(d, cat);
    return e ? e.key : (cat.list[0] ? cat.list[0].key : '');
  };
  const choiceOf = sh => {
    let c = choices.get(sh);
    if (!c) { c = { params: {} }; choices.set(sh, c); }
    if (!c.params) c.params = {};
    return c;
  };
  /* AdvExtras.read 的产物摊回「扁平 params」：标准字段与三排本来就在同一层，
     换型号时一起喂回 normalize 才不会漏清旧键。 */
  const flattenAdv = (got, params, cfg) => {
    const drop = new Set();
    const decl = cfg && ShotCfg.advDeclsOf(cfg, cat);
    if (decl) [decl.bools, decl.topBools, decl.shape].forEach(list => list.forEach(f => drop.add(f.key)));
    Object.keys(got.bools || {}).forEach(k => drop.add(k.replace(/^bool_/, '')));
    Object.keys(got.topBools || {}).forEach(k => drop.add(k));
    Object.keys(got.shape || {}).forEach(k => drop.add(k));
    drop.forEach(k => { delete params[k]; });
    Object.keys(got.bools || {}).forEach(k => { params[k.replace(/^bool_/, '')] = got.bools[k] === '1'; });
    Object.assign(params, got.topBools || {}, got.shape || {});
  };
  /* 顶部与逐镜共用同一套适配器形状（CfgStrip 不认识批量，也不认识配置键）。 */
  const adapterOf = (specOfRow, writeKey, writeAdv, fallbackOf, over) => ({
    catalog: cat,
    start() { const sp = specOfRow(); return sp && cfgOfSpec(sp.key, sp.combo, sp.params, fallbackOf && fallbackOf()); },
    fields() {
      const sp = specOfRow(), c = sp && cfgOfSpec(sp.key, sp.combo, sp.params, fallbackOf && fallbackOf());
      /* 取值直接读归一后的 cfg：配置在候选上有旧值时，逐镜那一格显示的是旧值，不是默认值。 */
      return c ? ShotCfg.fieldsOf(c, cat, { combo: c.combo }) : [];
    },
    advDecls() {
      const sp = specOfRow(), c = sp && cfgOfSpec(sp.key, sp.combo, sp.params, fallbackOf && fallbackOf());
      return c ? ShotCfg.advDeclsOf(c, cat) : { bools: [], topBools: [], shape: [], count: 0 };
    },
    advHTML() {
      const sp = specOfRow(), c = sp && cfgOfSpec(sp.key, sp.combo, sp.params, fallbackOf && fallbackOf());
      return c ? ShotCfg.advHtmlOf(c, cat) : '';
    },
    setModel(row, key) { writeAdv('model', key); },
    setParam(row, key, value) { writeKey(key, value); },
    readAdv(row, root) {
      const sp = specOfRow(), c = sp && cfgOfSpec(sp.key, sp.combo, sp.params, fallbackOf && fallbackOf());
      const got = c && ShotCfg.readAdvOf(c, cat, root);
      if (got) { writeAdv('adv', got, c); softRefresh(); }
      return got;
    },
    toggleTopBool(row, key) {
      const sp = specOfRow(), c = sp && cfgOfSpec(sp.key, sp.combo, sp.params, fallbackOf && fallbackOf());
      if (!c) return;
      ShotCfg.toggleTopBoolOf(c, cat, key);
      writeAdv('top', c.adv.topBools);
      softRefresh();
    },
    ...(over || {}),
  });
  /* 池子里的头一型：统一条的高级三排按它画（各型号的高级项各自声明，
     并到一块画会出现两个「加速」开关 —— 高级项逐镜可改，这里只给头一型）。 */
  const primaryModelKey = () => (uni.models && uni.models[0]) || firstModelKey();
  /* 统一模式那一档在头一型上叫什么：各平台 combo id 不通用，认不出就当没选（按素材匹配）。 */
  const primaryComboId = () => {
    const e = ShotCfg.entryOfModel(primaryModelKey(), cat);
    if (!e || !uni.combo) return '';
    const hit = Capabilities.comboOf(e.model, uni.combo.id);
    return hit ? hit.id : '';
  };
  const topAdapter = adapterOf(
    () => ({ key: primaryModelKey(), combo: primaryComboId(), params: uni.params }),
    (key, value) => {
      if (value === '' || value === undefined || value === null) delete uni.params[key];
      else uni.params[key] = value;
      softRefresh();
    },
    (kind, value) => {
      if (kind === 'adv') flattenAdv(value, uni.params, cfgOfSpec(primaryModelKey(), primaryComboId(), uni.params));
      else Object.assign(uni.params, value);
      softRefresh();
    },
    null,
    {
      /* 统一条显示**池子的并集**：同一格在池子里哪几型上有都算一格；
         显示值只认用户真填过的（空 = 不统一），不拿声明默认冒充已统一。 */
      fields() {
        /* 池子空着时按第一镜的生效型号列（用户还没选型号，先让他看得见有什么可配）；
           选了池子就列池子的并集。显示值一律只认用户真填过的。 */
        const keys = uni.models.length ? uni.models : [primaryModelKey()];
        const flds = ShotCfg.poolFieldsOf(cat, keys, { combo: primaryComboId() });
        return ShotCfg.sparseFieldsOf(flds, uni.params);
      },
    },
  );
  const draftOfSh = sh => {
    const units = unitsOf(plan, sh);
    return units.length ? plan.drafts.get(units[0]) : null;
  };
  const shotAdapter = sh => adapterOf(
    () => {
      const m = mergeChoiceOf(sh, uni, choices.get(sh) || {});
      const d = draftOfSh(sh);
      const e = (d && ShotCfg.modelOf(d, cat)) || ShotCfg.entryOfModel(m.model, cat);
      return { key: e ? e.key : firstModelKey(), combo: m.combo, params: m.params };
    },
    (key, value) => {
      const c = choiceOf(sh);
      c.params[key] = (value === '' || value === undefined || value === null) ? '' : value;
      softRefresh();
    },
    (kind, value) => {
      const c = choiceOf(sh);
      if (kind === 'model') { c.model = value; c.combo = ''; replan(); return; }
      if (kind === 'adv') {
        const sp = mergeChoiceOf(sh, uni, c);
        flattenAdv(value, c.params, cfgOfSpec(sp.key, sp.combo, sp.params, draftOfSh(sh)));
      } else Object.assign(c.params, value);
      softRefresh();
    },
    () => draftOfSh(sh),
  );
  const configHTML = sh => {
    const choice = choices.get(sh) || {};
    const ownKey = choice.model ? ((ShotCfg.entryOfModel(choice.model, cat) || {}).key || '') : '';
    const m = mergeChoiceOf(sh, uni, choice);
    const entry = m.model ? ShotCfg.entryOfModel(m.model, cat) : null;
    const prefix = 'batch-' + sh.id, u = 'cfg-' + sh.id;
    const units = unitsOf(plan, sh), draft = units.length ? plan.drafts.get(units[0]) : null;
    const dur = choice.dur === undefined || choice.dur === null
      ? ((units[0] && units[0].dur != null) ? units[0].dur
        : (draft && draft.dur != null ? draft.dur : '')) : choice.dur;
    /* 这一镜有没有单独设置：型号 / 模式 / 时长 / 参数，任意一项有就是。 */
    const own = !!(ownKey || choice.combo || choice.dur != null || Object.keys(choice.params || {}).length);
    const cmb = entry ? entry.model : null;
    const head = '<div class="batch-settings pl-shot-settings">'
      + '<div class="pf-field"><label for="' + esc(prefix + '-model') + '">视频型号</label>'
      + '<select id="' + esc(prefix + '-model') + '" data-role="model" data-sh="' + esc(sh.id) + '">'
      + modelOptions(ownKey, uni.models.length ? '沿用统一配置' : '沿用候选型号') + '</select></div>'
      + (Capabilities.combos(cmb).length ? '<div class="pf-field"><label for="' + esc(prefix + '-mode') + '">生成模式</label>'
        + '<select id="' + esc(prefix + '-mode') + '" data-role="mode" data-sh="' + esc(sh.id) + '">'
        + modeOptions(cmb, choice.combo || '') + '</select></div>' : '')
      + '<div class="pf-field"><label for="' + esc(prefix + '-dur') + '">时长（秒）</label>'
      + '<input class="ui-inp" id="' + esc(prefix + '-dur') + '" type="number" min="1" step="1"'
      + ' data-role="cfg-dur" data-key="dur" data-sh="' + esc(sh.id) + '" value="' + esc(String(dur)) + '"></div>'
      + '</div>';
    return '<details class="pl-shot-cfg" data-sh="' + esc(sh.id) + '"' + (own ? ' data-own="1"' : '')
      + (openCfgs.has(sh.id) ? ' open' : '') + '>'
      + '<summary><span class="cfg-label">'
      + (own ? '已单独设置 · ' + (draft ? esc(ShotCfg.summaryOf(draft, cat)) : '程序默认') : '跟随统一配置')
      + '</span><span class="cfg-expand"></span></summary>'
      + '<div class="pl-shot-cfg-body">' + head
      + '<div class="bcfg" data-u="' + esc(u) + '" data-sh="' + esc(sh.id) + '">'
      + CfgStrip.html({ u: u }, shotAdapter(sh), { u: u, model: false })
      + '</div>'
      + '<button type="button" class="chip sm bcfg-clear" data-role="cfg-clear" data-sh="' + esc(sh.id) + '">清除单独设置</button>'
      + '</div></details>';
  };
  /* 这一镜最后会用哪一型 / 哪一档 / 几秒：镜头行上直接写出来，不展开也能看见。 */
  const effOf = sh => {
    const units = unitsOf(plan, sh);
    const d = units.length ? plan.drafts.get(units[0]) : null;
    if (!d) return '';
    const rm = resolvedModel(d);
    const cb = shotCombo(d);
    const bits = [];
    if (rm) bits.push(rm.name || rm.id);
    if (cb) bits.push(comboLabel(cb));
    if (d.dur) bits.push(d.dur + ' 秒');
    return bits.join(' · ');
  };
  const stale = p => p.todo.some(sh => unitsOf(p, sh).some(c => !allShots().includes(sh)
    || !(sh.candidates || []).includes(c) || (p.takes.get(sh).includes(c) && c.status !== 'draft')
    || p.sources.get(c) !== batchFingerprintOf(sh, c)));
  const recompute = () => { plan = genAllPlan(choices, null, uni); refreshChecks(); };
  const replan = () => { recompute(); paint(); };
  /* 改一格配置不整表重画：只改数据 + 底部读数 + 各镜摘要，保住焦点与展开态。 */
  /* 型号池那两块：已选的做成芯片（能一颗颗摘掉），没选的在清单里（按平台分组）。 */
  const poolItems = () => cat.list.map(e => ({
    key: e.key, name: e.name, provider: e.providerName, roles: e.roles || [], roleMax: e.roleMax || {},
  }));
  /* 这一型收得下什么：role 名走公共层（Capabilities.roleZh），条数走声明。 */
  const rolesTextOf = it => (it.roles || []).map(r => {
    const cap = window.Capabilities;
    const name = (cap && cap.roleZh) ? cap.roleZh(r) : String(r);
    const max = Number(it.roleMax && it.roleMax[r]) || 0;
    return max > 1 ? name + ' ×' + max : name;
  }).join(' · ');
  const paintPool = () => {
    if (!root) return;
    const chips = root.querySelector('.batch-msel-chips'), list = root.querySelector('.batch-msel-list');
    if (!chips || !list) return;
    const all = poolItems(), picked = new Set(uni.models);
    chips.innerHTML = all.filter(e => picked.has(e.key)).map(e =>
      '<span class="chip on">' + esc(e.provider + ' · ' + e.name)
      + '<button type="button" class="x" data-mdel="' + esc(e.key) + '" aria-label="移除">×</button></span>').join('');
    const groups = new Map();
    all.forEach(e => { const g = groups.get(e.provider) || []; g.push(e); groups.set(e.provider, g); });
    list.innerHTML = [...groups].map(([name, items]) =>
      '<div class="batch-msel-group"><span class="batch-msel-gname">' + esc(name) + '</span>'
      + items.map(e => '<label class="batch-msel-item"><input type="checkbox" data-mkey="' + esc(e.key) + '"'
        + (picked.has(e.key) ? ' checked' : '') + '>'
        + '<span class="batch-msel-name">' + esc(e.name) + '</span>'
        + '<span class="batch-msel-roles">' + esc(rolesTextOf(e)) + '</span></label>').join('')
      + '</div>').join('');
  };
  /* 统一模式：池子里各型的这一档并成一项（跨型号认的是「这一档收哪些 role」）。 */
  const paintUniMode = () => {
    if (!root) return;
    const sel = root.querySelector('#batchMode'), wrap = root.querySelector('[data-batch-mode]');
    if (!sel || !wrap) return;
    const combos = ShotCfg.poolCombosOf(cat, uni.models);
    if (!combos.length) { wrap.hidden = true; sel.innerHTML = ''; return; }
    const cur = uni.combo ? uni.combo.sig : '';
    sel.innerHTML = '<option value="">按素材匹配</option>' + combos.map(c =>
      '<option value="' + esc(c.sig) + '"' + (c.sig === cur ? ' selected' : '') + '>'
      + esc(c.label) + '</option>').join('');
    wrap.hidden = false;
    Dropdowns.sync(sel);
  };
  function paintCfgSummary() {
    if (!root) return;
    root.querySelectorAll('.pl-shot-cfg').forEach(el => {
      const sh = plan.todo.find(s => s.id === el.dataset.sh);
      if (!sh) return;
      const units = unitsOf(plan, sh), d = units.length ? plan.drafts.get(units[0]) : null;
      const sum = d ? ShotCfg.summaryOf(d, cat) : '';
      const n = (units.reduce((m, c) => m.concat(plan.cfgNotes.get(c) || []), []) || []).length;
      const label = el.querySelector('summary .cfg-label');
      if (label) label.textContent = '配置 · ' + (sum || '程序默认') + (n ? ' · ' + n + ' 项按声明回落' : '');
    });
    const note = root.querySelector('.batch-cfg-note');
    if (note) {
      const rows = plan.todo.flatMap(sh => unitsOf(plan, sh).map(c => plan.cfgNotes.get(c) || []));
      const M = rows.reduce((n, list) => n + list.filter(x => /没有这一项|不在取值里|没采用/.test(x)).length, 0);
      /* N = 顶部那几项里「这一镜的型号真认下了」的镜数，不是 notes 的条数 ——
         没跳过的键同样生效，不能因为一切顺利就报 0 镜。 */
      const N = plan.todo.filter(sh => {
        const m = mergeChoiceOf(sh, uni, choices.get(sh) || {});
        const keys = [];
        if (uni.models.length && m.model && uni.models.indexOf(m.model) >= 0) keys.push('model');
        if (uni.combo && m.combo) keys.push('combo');
        Object.keys(uni.params || {}).forEach(k => { if (Object.prototype.hasOwnProperty.call(m.params, k)) keys.push(k); });
        if (!keys.length) return false;
        const units = unitsOf(plan, sh), d = units.length ? plan.drafts.get(units[0]) : null;
        const e = d && ShotCfg.modelOf(d, cat);
        if (!e) return false;
        const acc = new Set(['model', 'combo', 'duration']);
        ShotCfg.fieldsOf(d, cat, { combo: d.combo }).forEach(f => acc.add(f.key));
        const ex = ShotCfg.extraDeclsOf(e, { combo: d.combo, tier: d.tier });
        ['bools', 'topBools', 'shape'].forEach(g => ex[g].forEach(f => acc.add(f.key)));
        return keys.some(k => acc.has(k));
      }).length;
      /* 型号分布：这一批每一镜最后落到哪一型（池子里的那些）。 */
      const dist = new Map();
      let noMatch = 0;
      plan.todo.forEach(sh => {
        const m = mergeChoiceOf(sh, uni, choices.get(sh) || {});
        if (m.modelWhy) { noMatch++; return; }
        if (!uni.models.length || !m.model || uni.models.indexOf(m.model) < 0) return;
        const e = ShotCfg.entryOfModel(m.model, cat);
        const cur = dist.get(m.model) || { n: 0, name: e ? (e.providerName + ' · ' + e.name) : m.model };
        cur.n++; dist.set(m.model, cur);
      });
      const parts = [...dist.values()].map(d => d.name + ' ' + d.n);
      const filled = !!(uni.models.length || uni.combo || Object.keys(uni.params).length);
      if (!filled) { note.textContent = '统一配置：未填'; note.removeAttribute('title'); return; }
      note.textContent = '统一配置：' + N + ' 镜生效'
        + (parts.length ? ' · ' + parts.join(' / ') : '')
        + (noMatch ? ' · ' + noMatch + ' 镜没配上型号' : '')
        + (M ? ' · ' + M + ' 项按型号回落' : '');
      note.title = rows.flat().join('；');
    }
  }
  const paint = () => {
    const selection = selectionOf(), selectedPlan = genAllPlan(choices, selection, uni);
    const list = root.querySelector('.pl-scope-list');
    const focus = document.activeElement;
    const focusInput = focus?.matches('.dd-btn') ? focus.closest('.dd').querySelector('select') : focus;
    const inCfg = focusInput && focusInput.closest('.pl-shot-cfg, .batch-cfg');
    const cfgElKeyOf = el => el.dataset.cfg || el.dataset.key || el.dataset.model || el.dataset.role || '';
    const focusKey = focusInput && list.contains(focusInput)
      ? [inCfg ? (focusInput.dataset.sh || inCfg.dataset.sh || 'top') : (focusInput.dataset.sh || ''),
        inCfg ? 'cfg' : (focusInput.dataset.role || ''),
        inCfg ? cfgElKeyOf(focusInput) : (focusInput.dataset.i || '')] : null;
    /* 逐镜「配置」与高级区展开状态跟着整表重画走，不能一重画就全收起。 */
    list.querySelectorAll('.pl-shot-cfg[open]').forEach(el => openCfgs.add(el.dataset.sh));
    list.querySelectorAll('.bcfg-advbox:not([hidden])').forEach(el => openAdv.add(el.getAttribute('data-adv')));
    keepPromptViews(list, views);
    Wb.viewport.keep(list, () => {
      list.innerHTML = plan.todo.map(sh => {
        const takes = plan.takes.get(sh) || [], freshN = plan.fresh.get(sh) || 0;
        const showTake = c => filter === 'all' || filter === 'draft' || (filter === 'can' ? !plan.takeWhy.get(c) : !!plan.takeWhy.get(c));
        const shown = takes.filter(showTake);
        const showFresh = freshN && filter !== 'draft' && showTake(defaultTakeOf(sh));
        if (!shown.length && !showFresh) return '';
        const sel = selection.get(sh), n = sel ? sel.takes.length + sel.fresh : 0;
        const total = takes.length + freshN;
        const checkbox = (role, i, on, label) => '<input type="checkbox" data-sh="' + esc(sh.id)
          + '" data-role="' + role + '" data-i="' + i + '" aria-label="' + esc(label) + '"' + (on ? ' checked' : '') + '>';
        const name = sh.name || '未命名镜头';
        const takeRows = shown.map(c => {
          const i = takes.indexOf(c), why = plan.takeWhy.get(c) || '', draft = plan.drafts.get(c);
          const model = resolvedModel(draft);
          const meta = [model?.name || draft.model, comboLabel(shotCombo(draft)), draft.dur ? draft.dur + ' 秒' : ''].filter(Boolean).join(' · ');
          const label = '候选 ' + ((sh.candidates || []).indexOf(c) + 1) + ' · 草稿';
          return '<div class="pl-take"' + (why ? ' data-blocked="1"' : '') + '><label class="pl-take-check">'
            + checkbox('take', i, checked.get(c), name + ' · ' + label) + '<span>' + esc(label) + '</span></label>'
            + takePromptHTML(c.prompt, sh.id + ':' + c.vid, views)
            + '<span class="meta">' + esc([meta, why].filter(Boolean).join(' · ')) + '</span></div>';
        }).join('');
        return '<section class="pl-shot" data-shot="' + esc(sh.id) + '" data-any="' + (n > 0 ? '1' : '')
          + '" data-all="' + (n === total && n ? '1' : '') + '"><label class="pl-shot-head">'
          + checkbox('shot', '', n === total && n > 0, name + ' · 全部候选') + '<b>' + esc(name)
          + '</b><span class="meta">' + [effOf(sh), total + ' 条候选',
            selectedPlan.wait.includes(sh) ? '等待上一镜' : ''].filter(Boolean).join(' · ')
          + '</span><span class="pl-shot-price" data-price-sh="' + esc(sh.id) + '"></span></label>' + configHTML(sh) + '<div class="pl-takes">' + takeRows
          + (showFresh ? '<div class="pl-take"><label class="pl-take-check">'
            + checkbox('fresh', '', freshChecked.get(sh), name + ' · 补建候选') + '<span>补建 ' + freshN + ' 条</span></label>'
            + takePromptHTML(defaultTakeOf(sh)?.prompt, sh.id + ':fresh', views)
            + '<span class="meta">' + esc(plan.takeWhy.get(defaultTakeOf(sh)) || '') + '</span></div>' : '') + '</div></section>';
      }).join('') || '<div class="empty">没有匹配的候选</div>';
      list.querySelectorAll('.pl-shot').forEach(el => {
        el.querySelector('[data-role="shot"]').indeterminate = el.dataset.any === '1' && el.dataset.all !== '1';
      });
      Dropdowns.build(list);
      list.querySelectorAll('.bcfg[data-sh]').forEach(box => {
        const sh = plan.todo.find(s => s.id === box.dataset.sh);
        if (!sh) return;
        const a = shotAdapter(sh), row = { u: box.dataset.u }, opt = { u: box.dataset.u, model: false };
        const hooks = {
          touch() {}, changed() {}, note(text, bad) { if (bad) Toast.warn(text); },
          repaint() { CfgStrip.paint(box, row, a, hooks, opt); genAllDd(box); },
        };
        CfgStrip.bind(box, row, a, hooks);
        genAllDd(box);
      });
      list.querySelectorAll('.pl-shot-cfg').forEach(el => { if (openCfgs.has(el.dataset.sh)) el.open = true; });
      list.querySelectorAll('.bcfg-advbox').forEach(el => {
        if (openAdv.has(el.getAttribute('data-adv'))) {
          el.hidden = false;
          const btn = el.parentNode.querySelector('.bcfg-adv');
          if (btn) btn.classList.add('on');
        }
      });
      restorePromptViews(list, views);
    });
    if (focusKey) {
      const next = [...list.querySelectorAll('input, select')].find(el => {
        if (focusKey[1] === 'cfg') {
          return (el.dataset.sh || el.closest('[data-sh]')?.dataset.sh || '') === focusKey[0]
            && (el.dataset.cfg || el.dataset.key || el.dataset.model || el.dataset.role || '') === focusKey[2];
        }
        return el.dataset.sh === focusKey[0] && el.dataset.role === focusKey[1] && (el.dataset.i || '') === focusKey[2];
      });
      if (next) window.focusQuiet(next.closest('.dd')?.querySelector('.dd-btn') || next);
    }
    refreshFooter(selectedPlan);
    paintCfgSummary();
  };
  /* 页脚与报价单独一份：改一格配置只重算它，不重建镜头清单。 */
  function refreshFooter(selectedPlan) {
    if (!root) return;
    const count = [...selectedPlan.counts.values()].reduce((n, v) => n + v, 0);
    const selectedUnits = selectedPlan.todo.flatMap(sh => unitsOf(selectedPlan, sh).map(c => ({ sh, c })));
    const configBad = selectedUnits.some(({ sh, c }) => Panel.shotConfigReason(sh, selectedPlan.drafts.get(c)));
    const configChanged = selectedUnits.some(({ c }) => ShotCfg.cfgStampOf(c, cat) !== ShotCfg.cfgStampOf(selectedPlan.drafts.get(c), cat));
    if (save) save.disabled = !count || configBad || !configChanged;
    const shotsSel = selectedPlan.todo.filter(sh => (selectedPlan.counts.get(sh) || 0) > 0);
    (root.closest('dialog') || root).querySelector('.pl-scope-sum').textContent = [
      '已选 ' + shotsSel.length + ' / ' + plan.todo.length + ' 镜',
      count + ' 条候选',
      selectedPlan.ok.length ? selectedPlan.ok.length + ' 镜可生成' : '',
      selectedPlan.wait.length ? selectedPlan.wait.length + ' 镜等上一镜' : '',
      selectedPlan.bad.length ? selectedPlan.bad.length + ' 镜未就绪' : '',
    ].filter(Boolean).join(' · ');
    const shotPrices = root.querySelectorAll('.pl-shot-price');
    const paintShotPrices = (perShot, text) => shotPrices.forEach(el => {
      const sh = selectedPlan.todo.find(x => x.id === el.dataset.priceSh);
      const n = sh ? selectedPlan.counts.get(sh) || 0 : 0;
      if (!n) { el.textContent = ''; return; }
      if (perShot) el.innerHTML = genAllShotPriceHTML(perShot.get(sh)) || '';
      else el.textContent = text || '';
    });
    quotedPlan = null;
    if (go) go.disabled = true;
    const seq = ++quoteSeq, price = (root.closest('dialog') || root).querySelector('.batch-price');
    price.setAttribute('aria-busy', 'true');
    if (!count || selectedPlan.bad.length) {
      price.textContent = selectedPlan.bad.length ? '有候选尚未就绪' : '未选择候选';
      price.setAttribute('aria-busy', 'false');
      paintShotPrices(null, '');
      return;
    }
    price.textContent = '报价中…';
    paintShotPrices(null, '报价中…');
    genAllQuote(selectedPlan).then(q => {
      if (seq !== quoteSeq || !root.isConnected || !sameProject()) return;
      price.innerHTML = genAllPriceHTML(q);
      price.setAttribute('aria-busy', 'false');
      paintShotPrices(q.perShot || new Map());
      quotedPlan = selectedPlan;
      if (go) go.disabled = false;
    }).catch(e => {
      if (seq !== quoteSeq || !root.isConnected) return;
      price.textContent = errText(e, '报价失败，请重新选择');
      paintShotPrices(null, '');
      price.setAttribute('aria-busy', 'false');
    });
  }
  const aiReady = () => {
    const T = window.TextAI;
    const pv = (T && typeof T.prov === 'function') ? T.prov(regOf()) : null;
    return !!(pv && (T.key(pv) || (T._envIds && T._envIds[T.keyId(pv)])));
  };
  const value = await UiDialog.open({
    size: 'workflow',
    title: '生成全部分镜',
    body(el) {
      root = el;
      el.innerHTML = '<section class="batch-uni">'
        + '<div class="batch-uni-head"><span class="batch-uni-title">统一配置</span>'
        + '<span class="batch-cfg-note"></span></div>'
        + '<div class="batch-uni-line">'
        + '<div class="batch-uni-models"><span class="batch-uni-lb">型号</span>'
        + '<div class="batch-msel"><div class="batch-msel-chips"></div>'
        + '<button type="button" class="ghost batch-msel-add">＋ 选型号</button></div>'
        + '<div class="batch-msel-list" hidden></div></div>'
        + '<div class="pf-field batch-uni-mode" data-batch-mode hidden><label for="batchMode">模式</label><select id="batchMode"></select></div>'
        + '<div class="bcfg batch-cfg" id="batchCfg" data-u="top">'
        + CfgStrip.html({ u: 'top' }, topAdapter, { u: 'top', model: false, sparse: true }) + '</div>'
        + '</div>'
        + '</section>'
        + '<div class="pl-scope"><div class="pl-scope-chips"><div class="ui-seg" role="group" aria-label="候选状态">'
        + [['all', '全部'], ['draft', '草稿'], ['can', '可生成'], ['bad', '未就绪']].map(([f, name]) => '<button type="button" class="'
          + (f === 'all' ? 'on' : '') + '" data-f="' + f + '" aria-pressed="' + (f === 'all') + '">' + name + '</button>').join('')
        + '</div></div><div class="pl-scope-list"></div></div>'
        + '<div class="batch-summary"><span class="pl-scope-sum"></span><div class="batch-price" aria-live="polite"></div></div>'
        + '<div class="batch-ai"><input class="ui-inp batch-ai-in" type="text" spellcheck="false"'
        + ' placeholder="按这句改配置：全部换成 pro 画质 / 只把第三镜改成 4 秒…">'
        + '<button type="button" class="ghost batch-ai-btn">按这句改配置</button>'
        + '<span class="batch-ai-note"></span></div>';
      Dropdowns.build(el);
      const topBox = el.querySelector('#batchCfg'), topRow = { u: 'top' }, topOpt = { u: 'top', model: false, sparse: true };
      const topHooks = {
        touch() {}, changed() {}, note(text, bad) { if (bad) Toast.warn(text); },
        repaint() { CfgStrip.paint(topBox, topRow, topAdapter, topHooks, topOpt); genAllDd(topBox); },
      };
      CfgStrip.bind(topBox, topRow, topAdapter, topHooks);
      genAllDd(topBox);
      const aiIn = el.querySelector('.batch-ai-in'), aiBtn = el.querySelector('.batch-ai-btn');
      const aiNote = el.querySelector('.batch-ai-note');
      if (!aiReady()) {
        aiBtn.disabled = true;
        aiBtn.title = '请在设置中选择文字 AI 并填好密钥';
      }
      const askAI = async () => {
        const text = String(aiIn.value || '').trim();
        if (!text) { aiNote.textContent = '先写一句要改什么'; window.focusQuiet(aiIn); return; }
        aiBtn.disabled = true; aiNote.textContent = '正在按这句话改配置…';
        try {
          const spec = await askConfigSpec(text, {
            reg: regOf(),
            sysCommon: '你是专业视频剪辑师。只返回配置 JSON，不要解释或代码块。',
            vars: {
              board: boardTextOf(plan.todo, cat, sh => {
                const u = unitsOf(plan, sh)[0];
                return u && plan.drafts.get(u);
              }),
              models: ShotCfg.modelsText(cat),
              what: text,
            },
            /* 这一格本来就只有一行提示：逐字把 AI 原文写进去（与全站流式一致），完事再换成结果句。 */
            onDelta: (piece) => { aiNote.textContent = '正在按这句话改配置… ' + String(piece).slice(-120); },
          });
          const n = applySpecToChoices(spec, plan.todo, choices);
          replan();
          aiNote.textContent = n ? ('已按这句话改了 ' + n + ' 镜的配置（逐镜覆盖，可展开单独再调）')
            : '这句话没有点名这一批里的镜头';
          aiIn.value = '';
        } catch (e) { aiNote.textContent = '没改成：' + errText(e); }
        finally { aiBtn.disabled = !aiReady(); }
      };
      aiBtn.onclick = askAI;
      aiIn.onkeydown = e => {
        if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
        e.preventDefault(); askAI();
      };
      /* 型号池变了：统一模式那一档可能不再存在 → 落回「按素材匹配」；
         配置条与报数一起重画（型号变了，各型号认领的配置项也变了）。 */
      const poolChanged = () => {
        const combos = ShotCfg.poolCombosOf(cat, uni.models);
        if (uni.combo && !combos.some(c => c.sig === uni.combo.sig)) uni.combo = null;
        paintPool(); paintUniMode();
        CfgStrip.paint(topBox, topRow, topAdapter, topHooks, topOpt); genAllDd(topBox);
        replan();
      };
      el.querySelector('.batch-msel-add').onclick = () => {
        const list = el.querySelector('.batch-msel-list');
        const open = list.hidden;
        list.hidden = !open;
        if (open) Wb.viewport.reveal(list, { pin: el.querySelector('.batch-msel') });
      };
      el.querySelector('.batch-msel-chips').onclick = e => {
        const b = e.target.closest('[data-mdel]');
        if (!b) return;
        uni.models = uni.models.filter(k => k !== b.dataset.mdel);
        poolChanged();
      };
      el.querySelector('.batch-msel-list').onchange = e => {
        const inp = e.target.closest('input[data-mkey]');
        if (!inp) return;
        const key = inp.dataset.mkey;
        if (inp.checked) { if (uni.models.indexOf(key) < 0) uni.models.push(key); }
        else uni.models = uni.models.filter(k => k !== key);
        poolChanged();
      };
      el.querySelector('#batchMode').onchange = e => {
        const hit = ShotCfg.poolCombosOf(cat, uni.models).find(c => c.sig === e.target.value);
        uni.combo = hit ? { id: hit.id, sig: hit.sig, roles: hit.roles, intent: hit.intent, label: hit.label } : null;
        replan();
      };
      el.querySelector('.pl-scope-list').onclick = e => {
        const btn = e.target.closest('[data-role="cfg-clear"]');
        if (btn) {
          const sh = plan.todo.find(s => s.id === btn.dataset.sh);
          if (sh) { choices.delete(sh); replan(); }
          return;
        }
        const det = e.target.closest && e.target.closest('.pl-shot-cfg > summary');
        if (det) {
          const box = det.parentNode;
          if (box.open) openCfgs.delete(box.dataset.sh); else openCfgs.add(box.dataset.sh);
        }
      };
      el.querySelector('.pl-scope-chips').onclick = e => {
        const b = e.target.closest('[data-f]'); if (!b) return;
        filter = b.dataset.f;
        el.querySelectorAll('[data-f]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
        paint();
      };
      el.querySelector('.pl-scope-list').onchange = e => {
        const input = e.target, sh = plan.todo.find(s => s.id === input.dataset.sh);
        if (!sh || input.disabled) return;
        const takes = plan.takes.get(sh) || [], role = input.dataset.role;
        if (role === 'model') {
          /* 空 = 回到统一配置 / 候选型号（这一镜的覆盖整个清掉）。 */
          if (input.value) { const c = choiceOf(sh); c.model = input.value; c.combo = ''; }
          else choices.delete(sh);
          replan(); return;
        }
        if (role === 'mode') { choiceOf(sh).combo = input.value; replan(); return; }
        if (role === 'cfg-dur') {
          choiceOf(sh).dur = input.value === '' ? '' : Number(input.value);
          softRefresh(); return;
        }
        if (role === 'shot') {
          takes.forEach(c => checked.set(c, input.checked)); freshChecked.set(sh, input.checked);
        } else if (role === 'take') checked.set(takes[Number(input.dataset.i)], input.checked);
        else freshChecked.set(sh, input.checked);
        paint();
      };
      paintPool(); paintUniMode();
      refreshChecks();
    },
    onOpen(el) {
      const footer = el.closest('dialog').querySelector('.pr-foot');
      go = footer.querySelector('.pri'); save = footer.querySelectorAll('button')[1];
      /* 「按这句改配置」挪进页脚：它挨着按钮排（列表滚到哪儿都在手边）。
         先认好两颗按钮再挪 —— 挪完页脚里多了一颗按钮，位置就变了。 */
      const ai = el.querySelector('.batch-ai');
      if (ai && footer) footer.insertBefore(ai, footer.firstChild);
      /* 数量与总报价也挪进页脚，挨着「取消 / 仅保存配置 / 开始生成」。 */
      const summary = el.querySelector('.batch-summary');
      if (summary && footer) {
        /* 按钮可能包在一层容器里：找到页脚里装着第一颗按钮的那个直接子节点再插。 */
        let anchor = footer.querySelector('button');
        while (anchor && anchor.parentNode !== footer) anchor = anchor.parentNode;
        if (anchor) footer.insertBefore(summary, anchor); else footer.appendChild(summary);
      }
      /* 「统一配置」收进页脚：页脚一颗按钮 + 一行摘要，点开在页脚上方浮出编辑。
         节点仍留在正文 root 里（root.querySelector 那几处照旧找得到），只是改成
         相对弹窗绝对定位的浮层，不再占列表上方的空间。 */
      const dlg = el.closest('dialog'), uniSec = el.querySelector('.batch-uni');
      if (uniSec && footer && dlg) {
        uniSec.classList.add('batch-uni-pop');
        uniSec.hidden = true;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ghost batch-uni-btn';
        btn.setAttribute('aria-expanded', 'false');
        btn.innerHTML = '<span class="batch-uni-btn-lb">统一配置</span><span class="batch-uni-sum"></span><span class="batch-uni-caret">▾</span>';
        const sumEl2 = btn.querySelector('.batch-uni-sum');
        if (summary && summary.parentNode === footer) footer.insertBefore(btn, summary);
        else {
          let anchor = footer.querySelector('button');
          while (anchor && anchor.parentNode !== footer) anchor = anchor.parentNode;
          if (anchor) footer.insertBefore(btn, anchor); else footer.appendChild(btn);
        }
        /* 浮层贴着「统一配置」按钮展开：左边对齐按钮、底边落在按钮上沿，向上长；
           用 fixed 按按钮的视口位置摆（与 .dd-list 同一套），不受正文滚动影响。 */
        const placeUni = () => {
          const b = btn.getBoundingClientRect(), d = dlg.getBoundingClientRect();
          const w = Math.min(560, d.width - 32);
          const left = Math.min(Math.max(d.left + 16, b.left), d.right - 16 - w);
          uniSec.style.left = left + 'px';
          uniSec.style.width = w + 'px';
          uniSec.style.top = 'auto';
          uniSec.style.bottom = Math.max(8, window.innerHeight - b.top + 6) + 'px';
          uniSec.style.maxHeight = Math.max(160, b.top - d.top - 16) + 'px';
        };
        const setOpen = on => {
          uniSec.hidden = !on;
          btn.setAttribute('aria-expanded', String(on));
          btn.classList.toggle('on', on);
          if (on) placeUni();
        };
        btn.onclick = () => setOpen(uniSec.hidden);
        const outside = ev => {
          if (!dlg.isConnected) { document.removeEventListener('mousedown', outside, true); window.removeEventListener('resize', onResize); return; }
          if (uniSec.hidden) return;
          const t = ev.target;
          if (uniSec.contains(t) || btn.contains(t) || (t.closest && t.closest('.dd-list'))) return;
          setOpen(false);
        };
        const onResize = () => { if (!uniSec.hidden) placeUni(); };
        new ResizeObserver(onResize).observe(footer);
        document.addEventListener('mousedown', outside, true);
        window.addEventListener('resize', onResize);
        uniSec.addEventListener('keydown', ev => {
          if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); setOpen(false); btn.focus(); }
        });
        /* 摘要：读浮层里当前的型号芯片 / 模式 / 非空配置项，一行写完。 */
        let sumRaf = 0;
        const paintUniSum = () => {
          sumRaf = 0;
          const parts = [];
          const chips = [...uniSec.querySelectorAll('.batch-msel-chips .chip')]
            .map(c => { const x = c.cloneNode(true); x.querySelectorAll('.x, button').forEach(n => n.remove()); return x.textContent.trim(); })
            .filter(Boolean);
          if (chips.length) parts.push(chips.length > 2 ? chips.slice(0, 2).join(' / ') + ' 等 ' + chips.length + ' 型' : chips.join(' / '));
          const modeBox = uniSec.querySelector('[data-batch-mode]'), modeSel = uniSec.querySelector('#batchMode');
          if (modeBox && !modeBox.hidden && modeSel && modeSel.value && modeSel.selectedOptions[0]) parts.push(modeSel.selectedOptions[0].textContent.trim());
          uniSec.querySelectorAll('#batchCfg .bcfg-row .bcfg-i').forEach(cell => {
            const lb = cell.querySelector('i'), ctl = cell.querySelector('select, input');
            if (!ctl || !ctl.value || (ctl.classList && ctl.classList.contains('bcfg-model'))) return;
            const v = ctl.tagName === 'SELECT' && ctl.selectedOptions[0] ? ctl.selectedOptions[0].textContent.trim() : ctl.value;
            parts.push((lb ? lb.textContent.trim() + ' ' : '') + v);
          });
          sumEl2.textContent = parts.length ? parts.join(' · ') : '未统一（各镜按自己的配置）';
          btn.title = sumEl2.textContent;
        };
        const queueSum = () => { if (!sumRaf) sumRaf = requestAnimationFrame(paintUniSum); };
        new MutationObserver(queueSum).observe(uniSec, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
        uniSec.addEventListener('change', queueSum);
        queueSum();
      }
      paint();
    },
    actions: [{ label: '取消', value: null }, { label: '仅保存配置', value: 'save',
      onClick() {
        if (!sameProject() || save.disabled) return false;
        const selected = selectionOf();
        if (stale({ ...plan, takes: new Map([...selected].map(([sh, s]) => [sh, s.takes])),
          fresh: new Map([...selected].map(([sh, s]) => [sh, s.fresh])) })) {
          replan(); Toast.warn('候选已变化，请重新确认'); return false;
        }
        /* 顶部统一配置与逐镜覆盖走同一份规划：少了 uni 这里就会把改过的规格丢掉。 */
        const p = genAllPlan(choices, selected, uni);
        const units = p.todo.flatMap(sh => unitsOf(p, sh).map(c => ({ sh, c })));
        if (units.some(({ sh, c }) => Panel.shotConfigReason(sh, p.drafts.get(c)))) {
          replan(); return false;
        }
        batchFitN = 0;
        units.forEach(({ c }) => applyBatchConfig(c, p.drafts.get(c)));
        renderAll(); scheduleSave();
        Toast.show('已保存配置' + (batchFitN ? '；' + batchFitN + ' 张参考图超出新型号上限，已暂存（换回收得多的型号会放回）' : ''));
        return true;
      } }, { label: '开始生成', value: 'go', primary: true,
      onClick() {
        if (!sameProject()) { Toast.warn('当前短片已切换，请重新打开批量生成'); return false; }
        if (!quotedPlan) { Toast.warn('报价还没算好，请稍候再试'); return false; }
        if (stale(quotedPlan)) {
          replan(); Toast.warn('候选已变化，请确认新报价'); return false;
        }
        result = quotedPlan; return true;
      } }],
  });
  quoteSeq++;
  return value === 'go' ? result : null;
}
/* 点「生成全部分镜」：先按**眼下**的镜头重算计划、现问一次价，再让用户确认。
   取消时一个占位都不建、一个请求都不发。 */
function fmtAmt(v) { return typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v); }
/* 批量弹窗里的配置条：去掉 data-native，交给公共 Dropdowns 包成 .dd（与站内其它下拉同一套样式）。
   CfgStrip 每次 paint 都会重写 innerHTML，所以每次画完都要再包一遍。 */
function genAllDd(box) {
  if (!box || !window.Dropdowns) return;
  box.querySelectorAll('select[data-native]').forEach(sel => sel.removeAttribute('data-native'));
  window.Dropdowns.build(box);
}
function genAllShotPriceHTML(e) {
  if (!e) return '';
  const s = e.sum;
  const price = s.mixed ? s.byCurrency.map(x => esc((x.currency || '') + ' ' + fmtAmt(x.amount))).join(' / ')
    : s.priced ? '<b>' + esc(fmtAmt(s.total)) + '</b> ' + esc(s.currencies[0] || '') : '';
  return (price ? '<span>' + (e.unpriced ? '部分 ' : '') + price + '</span>' : '')
    + (e.unpriced ? '<span class="dlg-warn" title="' + esc(e.why || '') + '">' + e.unpriced + ' 条按平台结算</span>' : '');
}
function genAllPriceHTML(q) {
  const price = q.sum.mixed
    ? q.sum.byCurrency.map(x => esc((x.currency || '') + ' ' + x.amount)).join(' / ')
    : q.sum.priced ? '<b>' + esc(q.sum.total) + '</b> ' + esc(q.sum.currencies[0] || '') : '';
  return (price ? '<span>' + (q.unpriced ? '已报价部分 ' : '预计 ') + price + '</span>' : '')
    + (q.unpriced ? '<span class="dlg-warn" title="' + esc(q.firstWhy || '') + '">'
      + q.unpriced + ' 条报价不可用 · 按平台结算</span>' : '');
}
return { takePromptHTML, keepPromptViews, restorePromptViews, applyBatchConfig, genAllScopeDialog };
}
