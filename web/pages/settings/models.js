/* 设置页域：型号面板的读写 —— 由 settings.js 按卡片域机械拆出（纯搬移，不改逻辑与文案）。
   跨域依赖只走 createSettingsModels(deps) 递入；后建域的函数由装配层给转发、调用时现取，
   与拆分前同一闭包里函数声明提升同义。注册表与环境密钥住 state.js。 */
import { REG } from './state.js';

export function createSettingsModels(deps) {
  const {
    ic, q, qa, rootEl, markChanged,
    curTextId, draftKey, provBySlot, slotCap, slotKey, slotKid, slotOfProv,
    panelOpenOf, fetchNoteOf,
  } = deps;

  /* ---------- 型号面板的读写（供应方 / 密钥都在账号卡里） ----------
     一格面板 = 一个槽（keyId:档）：同一把密钥下图片档与文字档各有自己的型号接口，
     取回的清单按槽存才不会串档。⚠ 落盘仍是按账号那一份：文字档的型号 = sk_model_<keyId>，
     「自己填的 id」与「藏起来的那几个」= sk_model_prefs（也按 keyId）—— 界面不装作按档各存一份。
     这一段整体在 textForm 里，而 saveAllNow 在外面 —— 跨这一层只走 textForm 的公开口。 */
  const fetched = new Map();      // slot → [{id,name}]（本轮内存副本，不落盘）
  const fetchedOf = p => (p ? fetched.get(slotOfProv(p)) : null) || [];
  const modelDraft = new Map();   // keyId → 还没落盘的型号
  let textForm = null;

  const textProvList = () => (window.TextAI ? TextAI.all(REG) : []);
  function curTextProv() {
    const list = textProvList();
    if (!list.length) return null;
    const picked = list.find(x => x.id === curTextId());
    return picked || TextAI.prov(REG) || list[0];
  }
  /* 识图那一格是「文字档」的属性：按 keyId 找回它自己那一条文字声明。 */
  const textProvOf = kid => provBySlot(slotKey(kid, 'text'));
  /* 面板里的控件都带槽名（keyId:档）：有的直接写在身上（tkid / panel / ttest / tfetch / tadd / tmnew），
     有的只住在面板那一格里（由 [data-mblk] 供）。外面这一层只认槽，不认 keyId。 */
  const SLOT_ATTRS = ['tkid', 'panel', 'ttest', 'tfetch', 'tadd', 'tmnew'];
  const slotOfEl = el => {
    if (!el || !el.dataset) return '';
    for (const a of SLOT_ATTRS) { if (el.dataset[a]) return el.dataset[a]; }
    const blk = el.closest && el.closest('[data-mblk]');
    return blk ? blk.dataset.mblk : '';
  };
  const selOf = kid => q('[data-tmodel="' + kid + '"]');
  const countOf = slot => q('[data-mcount="' + window.esc(slot) + '"]');
  const noteOf = slot => q('[data-mnote="' + window.esc(slot) + '"]');
  const fetchOf = slot => q('[data-mfetch="' + window.esc(slot) + '"]');
  function panelMsg(text, kind) { Toast.status(window.esc(text), kind); }
  /* 面板顶部那一枚状态牌 + 计数（四态：还没取过 / 正在取 / 取回 n 个·耗时 / 取失败：原因）。 */
  function paintFetchNote(slot) {
    const el = fetchOf(slot);
    if (!el) return;
    const f = fetchNoteOf().get(slot) || { state: '' };
    const p = provBySlot(slot);
    if (f.state === 'busy') { el.className = 'st warn'; el.textContent = '正在取…'; }
    else if (f.state === 'done') { el.className = 'st ok'; el.textContent = '已取回 ' + f.n + ' 个 · ' + f.ms + 'ms'; }
    else if (f.state === 'err') { el.className = 'st err'; el.textContent = '取失败：' + f.why; }
    else if (p && !p.serviceOnly && p.endpoints && p.endpoints.models && slotCap(slot) !== 'asr' && slotCap(slot) !== 'search') { el.className = 'st alt'; el.textContent = '还没取过'; }
    else { el.className = 'st off'; el.textContent = '这一档没有型号接口'; }
    const btn = q('[data-tfetch="' + window.esc(slot) + '"]');
    if (btn) btn.textContent = f.state === 'busy' ? '取回中…' : '取一次型号清单';
    const note = noteOf(slot);
    if (note) {
      const p2 = provBySlot(slot);
      const n = p2 ? allModelsOf(p2).length : 0;
      const vis = p2 ? allModelsOf(p2).filter(x => !(window.ModelPrefs && ModelPrefs.isOff(p2, x.id))).length : 0;
      const text = slotCap(slot) === 'text' && !!(p2 && p2.kind === 'text' && !p2.serviceOnly);
      note.textContent = '共 ' + n + ' 个 · ' + (text ? '全站润色在用那一个'
        : '工作台列 ' + vis + ' 个') + (p2 && ((p2.models || []).length) ? ' · 注册表里写了 ' + p2.models.length + ' 个' : '');
    }
    const cb = q('[data-panel="' + window.esc(slot) + '"]');
    if (cb) cb.innerHTML = (panelOpenOf().has(slot) ? '收起型号 ' : '型号 ') + '<b data-mcount="' + window.esc(slot) + '"></b>';
    setCount(slot);
  }
  /* 这一家「都有哪些型号」= 三路并起来，包含被藏起来的那一些。 */
  function allModelsOf(p) {
    const map = new Map();
    const skip = id => !!(p && window.Capabilities && Capabilities.skipMedia && Capabilities.skipMedia(p, id));
    /* 型号清单还要过这一条自己的 modelsFilter / modelsExclude（与代理、TextAI 同一套判据）：
       MiMo 的文字档排掉 -tts、语音档只留 -tts；旧数据里混进来的另一类型号也在这里被挡住。 */
    const modelAllowed = id => (window.TextAI && TextAI.modelAllowed) ? TextAI.modelAllowed(p, id) : true;
    const put = (id, name, api) => {
      const s = String(id || '').trim();
      if (!s || skip(s) || !modelAllowed(s)) return;
      const cur = map.get(s);
      if (cur) { if (!cur.name && name) cur.name = String(name).trim(); cur.api = cur.api || api; }
      else map.set(s, { id: s, name: String(name || '').trim(), api, typed: false });
    };
    const prefs = (window.ModelPrefs && p) ? ModelPrefs.of(p) : { typed: [], off: [], got: [] };
    const svc = !!(p && (p.modelKind === 'asr' || p.modelKind === 'search'));
    const ownModels = svc && !p.serviceOnly
      ? ((p.serviceModels && p.serviceModels[p.modelKind]) || [])
      : ((p && p.models) || []);
    (prefs.got || []).forEach(m => put(m && (m.id || m), (m && m.name) || '', true));
    fetchedOf(p).forEach(m => put(m && (m.id || m), (m && m.name) || '', true));
    ownModels.forEach(m => put(m && (m.id || m), (m && m.name) || '', true));
    prefs.off.forEach(id => put(id, '', false));
    prefs.typed.forEach(id => put(id, '', false));
    /* 下拉里有一档「当前选中」兜底（接口还没取过列表、或这个型号只有 sk_model_<keyId>
       一格记着）：清单行也要画它。少了这一行，正在用的那个型号没有 图 / 音 / 视 可点。 */
    if (p && (p.modelKind || p.kind) === 'text' && !p.serviceOnly && window.TextAI && TextAI.model) {
      put(TextAI.model(p), '', false);
    }
    const tset = new Set(prefs.typed);
    map.forEach(x => { x.typed = tset.has(x.id); });
    const arr = [...map.values()];
    return arr.sort((a, b) => a.id.localeCompare(b.id));
  }
  /* 「型号 n/m」那一个按钮上的数：m = 这一档现在知道的总数，n = 会出现在工作台上的那几个。
     计数挂在按钮里那一枚 <b> 上，取回 / 勾选 / 自己填之后由这里刷新（不整片重画卡片）。 */
  function setCount(slot) {
    const el = countOf(slot);
    if (!el) return;
    const p = provBySlot(slot);
    if (!p) { el.textContent = '—'; el.title = '没认出这一家，刷新一次页面'; return; }
    const list = allModelsOf(p);
    const shown = list.filter(x => !(window.ModelPrefs && ModelPrefs.isOff(p, x.id))).length;
    el.textContent = shown + '/' + list.length;
    el.title = '下拉里列 ' + shown + ' 个 · 一共知道 ' + list.length + ' 个';
  }
  /* 型号下拉：只显示这一家的型号，按来源分组。keep：明确要选中的那个。
     这个下拉只属于「文字对话」那一档（多选档没有下拉，只有面板里的清单行）。 */
  function fillModelOptions(slot, keep) {
    if (slotCap(slot) !== 'text') return;
    const kid = slotKid(slot);
    const sel = selOf(kid);
    if (!sel) return;
    const p = provBySlot(slot);
    if (!p) {
      sel.innerHTML = '<option value="">（没认出这一家，刷新一下页面再试）</option>';
      sel.value = '';
      return;
    }
    const prev = keep || (modelDraft.has(kid) ? modelDraft.get(kid) : (window.LS.get('sk_model_' + kid) || ''));
    const g = TextAI.modelGroups(p, fetchedOf(p));
    const groups = g.groups, ids = g.ids;
    sel.innerHTML = groups.length
      ? groups.map(gr => '<optgroup label="' + window.esc(gr.label) + '">' + gr.ids.map(id2 => '<option value="' + window.esc(id2) + '">' + window.esc(id2) + '</option>').join('') + '</optgroup>').join('')
      : '<option value="">（还没有这家接口的型号）</option>';
    const list = ids.length ? ids : [];
    sel.value = list.includes(prev) ? prev : (list[0] || '');
    const row = sel.closest('.crow') || sel.closest('.krow');
    if (window.Dropdowns && row) { Dropdowns.build(row); Dropdowns.sync(row); }
  }
  /* 每一行 = 一个型号 + 一个「在工作台上展示」的勾选 +（自己填的那几条）一颗「移除」。
     文字档是单选（点一行 = 全站润色用它，写的还是 sk_model_<keyId> 那一个值）；
     生成三类是多选（勾选 = 出现在工作台下拉里）。 */
  function renderModelRows(slot) {
    const box = q('[data-tchips="' + window.esc(slot) + '"]');
    if (!box) return;
    /* 那一格清单自己滚（`.mlist` 有 max-height）：整排行是 innerHTML 换掉的，滚动位会被夹回 0 ——
       勾一条「展示 / 隐藏」、点一行选文字型号、移除一条自己填的，清单就弹回第一条。
       容器没被换掉（换的是它的子节点），所以点名 box 自己就够，公共件按行的下标还位。 */
    window.Wb.viewport.keep(box, () => fillModelRows(box, slot));
  }
  /* 清单滚到「正在用」那一行。文字供应商动辄几百个型号（OpenRouter 495），选中的那个
     按 id 排往往在几百行之后 —— 面板刚打开时它在视野外，看着就像「清单里没有它」，
     连带它的 图 / 音 / 视 也点不到。只在开面板 / 重新取回清单之后滚，重画时不动，
     否则用户自己滑到的位置会被拽走。 */
  function scrollPickIntoView(slot) {
    const box = q('[data-tchips="' + window.esc(slot) + '"]');
    const row = box && box.querySelector('.mlist-row.picked');
    if (!row) return;
    const br = box.getBoundingClientRect(), rr = row.getBoundingClientRect();
    if (rr.top >= br.top - 1 && rr.bottom <= br.bottom + 1) return;
    box.scrollTop += (rr.top - br.top) - 4;
  }
  /* 账号卡流那边开面板是它自己的事件（accounts.js），滚清单留在这一层：跨这一层只走这一个口。 */
  const afterPanelOpen = slot => scrollPickIntoView(slot);
  function fillModelRows(box, slot) {
    const kid = slotKid(slot);
    const p = provBySlot(slot);
    if (!p) { box.innerHTML = ''; return; }
    const list = allModelsOf(p);
    const cur = ((selOf(kid) || {}).value) || '';
    if (!list.length) {
      box.innerHTML = '<div class="mlist-empty">还没有型号。</div>';
      return;
    }
    const text = slotCap(slot) === 'text' && p.kind === 'text' && !p.serviceOnly;
    const es = window.esc(slot);
    box.innerHTML = list.map(x => {
      const id2 = window.esc(x.id);
      const src = x.typed ? '自己填的' : (x.api ? '接口给的' : '本机记的');
      const del = x.typed
        ? '<button type="button" class="ghost mini" title="移除这个型号（只清本机记录）"'
          + ' data-tdel="' + id2 + '" data-tkid="' + es + '">' + ic('close', 10) + '</button>' : '';
      if (text) {
        const on = x.id === cur;
        const mm = window.ModelPrefs ? ModelPrefs.mediaOf(p, x.id) : {};
        const mediaTag = (kind, zh) => {
          const mode = mm[kind] || '';
          const cls = mode === 'on' ? ' on' : mode === 'off' ? ' off' : '';
          const tip = mode === 'on' ? '这个型号支持' + zh + '输入（点一下改为不支持）'
            : mode === 'off' ? '这个型号不支持' + zh + '输入（点一下改回自动）'
              : '自动判断' + zh + '输入（点一下改为支持）';
          return '<button class="chip sm med-tag' + cls + '" type="button" data-tmedit="' + kind + '"'
            + ' data-tkid="' + es + '" title="' + window.esc(tip) + '">' + zh + '</button>';
        };
        /* 选中态用 .picked 而不是 .pick：资产卡那颗多选勾选框才是 .pick，
           全局 `.task .pick, .card .pick` 会把这一行压成 18×18 的绝对定位方块
           （设置页每组卡片的外层正是 .card）—— 表现就是「选中的型号在清单里不见了」。 */
        return '<div class="mlist-row text-model' + (on ? ' picked' : '') + '" role="button" tabindex="0"'
          + ' data-tpick-model="' + id2 + '" data-tkid="' + es + '"'
          + ' aria-pressed="' + (on ? 'true' : 'false') + '"'
          + ' title="' + (on ? '全站润色在用这一个'
            : '设为全站润色用的型号') + '">'
          + '<span class="mrow-line">'
          + '<span>' + ((x.name && x.name !== x.id) ? '<b>' + window.esc(x.name) + '</b> ' : '') + '<code>' + id2 + '</code></span>'
          + '<span class="mlist-src">' + (on ? '正在用' : src) + '</span>' + del + '</span>'
          + '<span class="med-tags" title="模型能收的输入（点一下切换）">'
          + '<span class="chip sm med-tag fixed" title="文字输入始终支持">字</span>'
          + mediaTag('image', '图') + mediaTag('audio', '音') + mediaTag('video', '视')
          + '</span></div>';
      }
      const off = window.ModelPrefs ? ModelPrefs.isOff(p, x.id) : false;
      return '<div class="mlist-row' + (off ? ' off' : '') + '">'
        + '<label title="' + (off ? '勾上 = 出现在型号下拉里'
          : '勾掉 = 从型号下拉里藏掉') + '">'
        + '<input type="checkbox" data-mshow="' + id2 + '" data-tkid="' + es + '"' + (off ? '' : ' checked') + '>'
        + '<span>' + ((x.name && x.name !== x.id) ? '<b>' + window.esc(x.name) + '</b> ' : '') + '<code>' + id2 + '</code></span>'
        + '</label>'
        + '<span class="mlist-src">' + src + '</span>' + del
        + '</div>';
    }).join('');
  }
  /* 点文字档清单上一行 = 选中这一个（与上面那个下拉写同一个键 sk_model_<keyId>，两处必须同时动）。 */
  function pickTextModel(slot, id) {
    const kid = slotKid(slot);
    const p = provBySlot(slot);
    const sel = selOf(kid);
    const m = String(id || '');
    if (!p || !sel || !m) return;
    if (![...sel.options].some(o => o.value === m)) {
      panelMsg('这一行不在下拉的选项里，点「取一次型号清单」重新取一次。', 'msg err');
      return;
    }
    if (sel.value === m && modelDraft.get(kid) === m) return;
    sel.value = m;
    /* 下拉是公共件包出来的，程序化改值之后要让它把显示文字与选项列表跟上。 */
    if (window.Dropdowns) Dropdowns.sync(sel);
    modelDraft.set(kid, m);
    renderModelRows(slot);
    paintFetchNote(slot);
    panelMsg('已选型号：' + m + '（全站润色都用它）', 'msg');
    markChanged();
  }
  /* 文字档改单选之后，「藏起来」在这一档不再有界面 —— 旧版本留下的 off 记录要摘掉。
     顺序要紧：必须在下拉填选项**之前**清，清完那一次下拉才拿得到。 */
  function forgetTextOff(p) {
    if (!window.ModelPrefs || !p || p.kind !== 'text') return;
    const off = ModelPrefs.of(p).off;
    off.forEach(id => ModelPrefs.setOff(p, id, false));
  }
  function paintTextCards() {
    /* 「型号 n/m」那枚计数每一档行上都有（不只是展开着面板的那几档）：按槽现算一遍。 */
    qa('[data-mcount]').forEach(el => setCount(el.dataset.mcount));
    /* 文字档那一个下拉**常驻**在每一行上（不随面板开合），所以先按它把选项填上；
       型号面板只在展开时才在 DOM 里，里面的清单行按槽重画。 */
    qa('[data-tmodel]').forEach(sel => {
      const slot = slotKey(sel.dataset.tmodel, 'text');
      forgetTextOff(provBySlot(slot));
      fillModelOptions(slot);
    });
    qa('[data-mblk]').forEach(blk => {
      const slot = blk.dataset.mblk;
      renderModelRows(slot);
      paintFetchNote(slot);
    });
  }
  const cleanKey = s => String(s == null ? '' : s).replace(/^\s*Bearer\s+/i, '').replace(/\s+/g, '').trim();
  /* 接口地址的判据：代理的出站护栏只放行公网 https，http / 内网地址每一笔请求都会被代理当场拒 ——
     添加与编辑自定义那一家时不拦的话，错误发生在很久以后。 */
  const httpsBaseOk = v => /^https:\/\//i.test(String(v == null ? '' : v).trim());
  const draftOf = kid => draftKey(kid);
  /* 地址没有草稿：卡上不再改它，取型号 / 验证用的就是盘上那一份（自定义那几家由添加与编辑那一格写盘）。 */
  function useFormCreds(p) {
    if (!p) return '';
    const kid = p.keyId || p.id;
    const raw = cleanKey(draftOf(kid));
    TextAI.setFormOverride(p, { key: raw, base: null });
    return raw;
  }
  const fetchTextModels = async p => {
    useFormCreds(p);
    return TextAI.models(await Api.registry(), p);
  };
  const fetchMediaModels = async p => {
    const d = await Api.request(p, 'models');
    const raw = Api.modelRows(d);
    const seen = new Set(), out = [];
    (raw || []).forEach(m => {
      const id = String((m && (m.id || m.name)) || m || '').trim();
      if (!id || seen.has(id)) return;
      if (window.TextAI && TextAI.modelAllowed && !TextAI.modelAllowed(p, id)) return;
      seen.add(id);
      out.push({ id, name: String((m && m.name) || '') });
    });
    return out;
  };
  async function runFetchModels(p, slot, btn) {
    if (btn) {
      fetchNoteOf().set(slot, { state: 'busy' });
      paintFetchNote(slot);
    }
    const t0 = Date.now();
    try {
      const list = p.kind === 'text' ? await fetchTextModels(p) : await fetchMediaModels(p);
      if (!list.length) throw new Error('接口没有返回型号');
      fetched.set(slot, list);
      if (window.ModelPrefs) ModelPrefs.setGot(p, list);
      fetchNoteOf().set(slot, { state: 'done', n: list.length, ms: Date.now() - t0 });
      renderModelRows(slot);
      fillModelOptions(slot);
      paintFetchNote(slot);
      scrollPickIntoView(slot);
      return list;
    } catch (e) {
      fetchNoteOf().set(slot, { state: 'err', why: errText(e), ms: Date.now() - t0 });
      paintFetchNote(slot);
      throw e;
    }
  }
  const autofetchTried = new Set();
  let autofetchRunning = false;
  async function autofetchModels() {
    if (autofetchRunning) return;
    autofetchRunning = true;
    try {
      for (const blk of qa('[data-mblk]')) {
        const slot = blk.dataset.mblk;
        if (autofetchTried.has(slot)) continue;
        const p = provBySlot(slot);
        if (!p || p.kind === 'text') continue;
        if (!(p.endpoints && p.endpoints.models)) continue;
        autofetchTried.add(slot);
        if (allModelsOf(p).length) continue;
        try { await runFetchModels(p, slot); } catch (e) { /* 取不到就照旧显示那句提示 */ }
      }
    } finally { autofetchRunning = false; }
  }
  function scheduleAutofetch() {
    if (scheduleAutofetch._busy) return;
    scheduleAutofetch._busy = true;
    setTimeout(() => { scheduleAutofetch._busy = false; autofetchModels(); }, 400);
  }
  /* 型号面板里那一格的操作：取清单 / 测试 / 自己填 / 移除 / 点一行选中。
     与卡上那一族开关（账号卡流那份 onAcctClick）各认各的 data-*，挂在同一颗网格上互不抢。 */
  async function onPanelClick(ev) {
    /* 型号行上的 图 / 音 / 视：点一下在自动 → 支持 → 不支持之间切换，按型号存。 */
    const mt = ev.target.closest && ev.target.closest('[data-tmedit]');
    if (mt && ev.target.closest('[data-tpick-model]')) {
      ev.preventDefault(); ev.stopPropagation();
      const slot = slotOfEl(mt), p = provBySlot(slot);
      const id2 = ev.target.closest('[data-tpick-model]').dataset.tpickModel;
      const kind = mt.dataset.tmedit;
      if (p && id2 && ['image', 'audio', 'video'].indexOf(kind) >= 0 && window.ModelPrefs) {
        const cur2 = ModelPrefs.mediaOf(p, id2)[kind] || '';
        ModelPrefs.setMedia(p, id2, kind, cur2 === '' ? 'on' : cur2 === 'on' ? 'off' : '');
        renderModelRows(slot);
        markChanged();
      }
      return;
    }
    const row = ev.target.closest('[data-tpick-model]');
    if (row && !ev.target.closest('[data-tdel]')) {
      ev.preventDefault();
      pickTextModel(slotOfEl(row), row.dataset.tpickModel);
      return;
    }
    const b = ev.target.closest('[data-tfetch],[data-ttest],[data-tadd],[data-tdel]');
    if (!b) return;
    ev.preventDefault();
    const slot = slotOfEl(b);
    const kid = slotKid(slot);
    const prov = provBySlot(slot);
    if (!prov) {
      panelMsg('没认出这一档，先刷新一下页面再填。', 'msg err');
      return;
    }
    if (b.dataset.tdel != null) {
      const id2 = b.dataset.tdel, sel2 = selOf(kid);
      const was = sel2 && sel2.value === id2;
      TextAI.removeCustom(prov, id2);
      markChanged();
      renderModelRows(slot);
      fillModelOptions(slot);
      setCount(slot);
      if (was) fillModelOptions(slot);
      panelMsg('已移除型号「' + id2 + '」（只清本机记录）', 'msg ok');
      return;
    }
    if (b.dataset.tadd != null) {
      const inp = (b.closest('.mpanel') || document).querySelector('[data-tmnew]');
      const raw = ((inp || {}).value || '').trim();
      if (!raw) { if (inp) window.focusQuiet(inp); return; }
      /* 逗号分隔一次填多个：一行的输入框，多次落盘 —— 与「自己填」那一格的说法一致。 */
      const ids = raw.split(/[,，\s]+/).map(s => s.trim()).filter(Boolean);
      ids.forEach(id2 => TextAI.addCustom(prov, id2));
      markChanged();
      if (inp) inp.value = '';
      renderModelRows(slot);
      fillModelOptions(slot, ids[ids.length - 1]);
      setCount(slot);
      panelMsg('已添加 ' + ids.join('、') + '（只属于「' + (prov.name || '这一家') + '」这一家）', 'msg ok');
      return;
    }
    if (b.dataset.tfetch != null) {
      const p = prov;
      b.disabled = true;
      try {
        const list = await runFetchModels(p, slot, b);
        const from = (p.kind === 'text' ? (TextAI.base(p) || p.base) : (p.base || '')) || '这一家的默认地址';
        panelMsg('从「' + from + '」取回 ' + list.length + ' 个型号，当前选中 '
          + (((selOf(kid) || {}).value) || '—'), 'msg ok');
        markChanged();
        if (p.kind === 'text') {
          try {
            const v = await TextAI.verifyKey(await Api.registry(), p);
            const el = q('[data-pmsg="' + window.esc(slot) + '"]');
            if (el) el.textContent += '　|　' + v.text;
          } catch (e) { /* 验证失败不拖累取列表 */ }
        }
      } catch (e) {
        const hint = p.kind === 'text' ? ''
          : '（刚贴的密钥要等状态行变成「刚刚存过」再取）';
        panelMsg('取型号清单失败：' + errText(e) + hint, 'msg err');
      }
      finally { b.disabled = false; }
      return;
    }
    if (b.dataset.ttest != null) {
      const p = prov;
      b.disabled = true; const label0 = b.textContent; b.textContent = '测试中…';
      try {
        useFormCreds(p);
        const model = ((selOf(kid) || {}).value) || '';
        if (!model) throw new Error('先在上面选一个型号，或在下面自己填一个');
        if (TextAI.ownsModel && !TextAI.ownsModel(p, model, fetchedOf(p))) {
          throw new Error('「' + model + '」不属于「' + (p.name || '这一家') + '」的型号列表，重新选一个或点「取一次型号清单」');
        }
        /* 测试也走流式收口攒全文（传输层与全站一致）；第 5 参供应商改走 o.prov，别让型号测试发错家。 */
        const out = await window.AiStream.text(await Api.registry(), '你是助手，回答要极简。', '只回复：ok',
          { model, noTools: true, prov: p });
        panelMsg('✓ 测试成功（' + (p.name || '') + ' · ' + model + '）：' + out.slice(0, 60), 'msg ok');
      } catch (e) { panelMsg('✗ 测试失败：' + errText(e), 'msg err'); }
      finally { b.disabled = false; b.textContent = label0; }
    }
  }
  function onPanelChange(ev) {
    const cb = ev.target.closest && ev.target.closest('[data-mshow]');
    if (cb) {
      const slot = slotOfEl(cb), id2 = cb.dataset.mshow;
      const kid = slotKid(slot);
      const p = provBySlot(slot);
      if (!p || !window.ModelPrefs) {
        cb.checked = !cb.checked;
        panelMsg('没认出这一档，刷新再试。', 'msg err');
        return;
      }
      const hide = !cb.checked;
      ModelPrefs.setOff(p, id2, hide);
      markChanged();
      const wasCur = ((selOf(kid) || {}).value) === id2;
      renderModelRows(slot);
      fillModelOptions(slot);
      setCount(slot);
      const sel2 = selOf(kid);
      if (sel2) modelDraft.set(kid, sel2.value);
      panelMsg((hide ? '已隐藏 ' : '已展示 ') + id2 + '（按账号存）'
        + (hide && wasCur ? '　|　它原本是选中的型号，下拉已换到清单里的第一个' : ''),
        'msg ok');
      return;
    }
    const s = ev.target.closest('[data-tmodel]');
    if (!s) return;
    const kid = s.dataset.tmodel;
    modelDraft.set(kid, s.value);
    const slot = slotKey(kid, 'text');
    renderModelRows(slot);
    setCount(slot);
    panelMsg('已选型号：' + (s.value || '（空）') + '（全站润色都用它）', 'msg');
  }
  function initTextForm() {
    textForm = {
      prov: curTextProv, list: textProvList, provBySlot, textProvOf, fetchedOf, paint: paintTextCards,
      dropDraft(kid) { modelDraft.delete(kid); },
      flushDrafts(W, Wdel, skipped, domKeys) {
        /* 草稿只清真落盘的：写失败/被跳过的留着，下次保存重试。 */
        for (const [kid, m] of [...modelDraft]) {
          if (domKeys && domKeys.has(kid)) continue;
          if (!m) { modelDraft.delete(kid); continue; }
          const p = textProvOf(kid);
          if (p && TextAI.ownsModel && !TextAI.ownsModel(p, m, fetchedOf(p))) { skipped.push('型号「' + m + '」（不属于' + (p.name || '这一家') + '）'); continue; }
          if (W('sk_model_' + kid, m)) modelDraft.delete(kid);
        }
      },
    };
    /* textForm 只给这一页自己用（以前还挂过 window.__textForm，全站没有读它的地方）。
       面板与卡片上的接线都挂在网格那一个节点上，由账号卡流的 wireAcct 一次绑齐（重画只换 innerHTML，
       监听器留着 —— 以前每次重画重新绑一遍，重画与点击交错时就会留下死按钮）。 */
    if (window.Dropdowns && rootEl.value) Dropdowns.build(rootEl.value);
  }

  return {
    autofetchTried, useFormCreds, onPanelClick, onPanelChange, afterPanelOpen,
    initTextForm, cleanKey, httpsBaseOk, textFormOf: () => textForm,
  };
}
