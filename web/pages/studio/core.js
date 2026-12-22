/* 工作台左栏底座：清空撤销 / 类型切换 / 小工具 / 批注与参考素材留存。页面装配在 ../studio.js，跨域状态在 ./state.js。 */
import {
  ST, TYPE, TYPES, TYPE_LIST, clearedShot, clearedTimer, cur, setTypeValue, setClearedShot,
  setClearedTimer,
} from './state.js';
import { SLOT_DEF } from './slots.js';

export function createStudioCore(d) {
  const {
    $, pageEl, pageQuery, paintLeft, refreshEst, refreshPreview, releaseItemUrl,
    renderInputArea, renderParams, syncPromptBack, updateGoState, updateMode,
  } = d;
  /* 「一键清空」的那份内存快照。清掉的是提示词 / 音色描述 / 参考素材 / 顶层开关，
     一次点错就全没了，所以清前先压一份、按钮翻转成「撤销清空」留 8 秒窗口。
     为什么撤销挂在按钮上而不是 toast 上：Toast 没有按钮位（receipt 只有一句话），
     再为这一件事造一个浮层就是第二套确认机制。
     快照只活在页面里，不落盘：参考素材的 blob: 地址已经释放，但每条浅拷贝仍带着 `file`，
     还原时重新 createObjectURL 就能把缩略图与提交用的字节一起找回来。
     声明放在最前面（而不是清空按钮那一处）：切类型时要能把窗口关掉，而 setType 在启动序列里就被调用。 */
  const CLEAR_UNDO_MS = 8000;
  function clearButtonPaint(undo) {
    const b = $('clearAll');
    if (!b) return;
    iconSet(b, undo ? 'undo' : 'trash', 14);
    btnText(b, undo ? '撤销清空' : '一键清空');
    b.title = undo ? ('把清掉的提示词、素材与参数放回来（' + (CLEAR_UNDO_MS / 1000) + ' 秒内有效）')
      : '清空提示词、素材与参数';
  }
  /* 过期 / 切类型 / 真的撤销了，都走这一条收摊。 */
  function dropClearShot() {
    clearTimeout(clearedTimer); setClearedTimer(0);
    if (!clearedShot) return;
    const m = clearedShot.inputs || {};
    Object.keys(m).forEach(k => (m[k] || []).forEach(releaseItemUrl));
    setClearedShot(null);
    clearButtonPaint(false);
  }
  function restoreClearShot() {
    const shot = clearedShot;
    if (!shot) return;
    dropClearShot();
    const back = { image: [], video: [], audio: [], frame_first: [], frame_last: [] };
    Object.keys(back).forEach(k => {
      back[k] = (shot.inputs[k] || []).map(it => {
        const c = Object.assign({}, it);
        if (!c.url && c.file) { try { c.url = URL.createObjectURL(c.file); } catch (e) {} }
        /* 清空那一步把本地字节清掉了：撤销时从内存里那份原键放回去，fileKey 才还有效。 */
        if (c.fileKey && c.file) Wb.Blobs.put(c.fileKey, c.file);
        return c;
      });
    });
    const s = cur();
    s.inputs = back;
    /* 撤销清空：素材回来了，把「已移除」标位一起摘掉，不然刷新后又按批注记录少一批。 */
    Object.keys(back).forEach(k => back[k].forEach(annotsKeep));
    persistInputsSoon();
    s.prompt = shot.prompt; s.style = shot.style;
    s.topBools = Object.assign({}, shot.topBools);
    if ($('prompt')) $('prompt').value = shot.prompt || '';
    syncPromptBack();
    if ($('style')) $('style').value = shot.style || '';
    renderInputArea(); renderParams(); updateMode(); refreshEst(); updateGoState();
    setStatus('<span class="ok">✓ 已撤销清空</span>');
  }

  /* ============================ ① 类型 ============================ */
  function readTypeFromURL() {
    const m = /[?&]t=(video|image|audio)/.exec(pageQuery() || '');
    return m ? m[1] : '';
  }
  /* 原始请求折叠块：跟着当前类型换标签。面板里只有**将要发出的那一份请求**，
     随表单实时变（预览与提交同一份拼装逻辑；素材槽位在预览里是占位说明）。
     发出去的那一份不回看：完整提示词有 PromptLog 归档。 */
  function paintRawHost() {
    const host = pageEl.value && pageEl.value.querySelector('[data-raw-host]');
    if (!host || !window.RawRequest || !TYPE) return;
    host.innerHTML = RawRequest.liveHTML('studio:' + TYPE);
    RawRequest.bind(host);
    refreshPreview();
  }
  function setType(t, fromUser) {
    if (!TYPES[t]) t = 'video';
    /* 清空快照是「一栏一份」的：切了类型，那一栏的东西与按钮上「撤销清空」指的就不是同一样东西。 */
    if (TYPE && TYPE !== t) dropClearShot();
    setTypeValue(t);
    writeLS('studio_type', t);
    /* 常驻页面池里切页不 reload：类型变了要让外壳把 hash / 上次页一起改掉，
       否则刷新后会回到进来时那一档，而不是刚才在用的这一档。 */
    try {
      if (typeof window.__spaStudioType === 'function') window.__spaStudioType(t);
      else {
        const u = new URL(location.href);
        if (u.searchParams.get('t') !== t) { u.searchParams.set('t', t); history.replaceState(null, '', u.pathname + u.search + u.hash); }
      }
    } catch (e) {}
    const seg = $('typeSeg'), adv = $('advBody');
    if (seg) seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
    if (adv) adv.querySelectorAll('.adv-type').forEach(b => { b.hidden = b.dataset.t !== t; });
    $('go').textContent = '生成' + TYPES[t].zh;
    $('advTitle').textContent = TYPES[t].adv;
    paintRawHost();
    /* 每种类型各记一份提示词与音色描述：切回来接着写（旧页面只存不读，与它自己那句
       「切类型再切回来，写到一半的东西不该丢」对不上）。三份都在启动时从盘上读一次，
       之后只在输入时写盘 —— 切换时不再回读，免得「清空过又切回来」把旧稿捞出来。 */
    const s = cur();
    if ($('prompt')) $('prompt').value = s.prompt || '';
    syncPromptBack();
    if ($('style')) $('style').value = s.style || '';
    if (fromUser) paintLeft(true);
  }
  $('typeSeg').innerHTML = TYPE_LIST.map(k => '<button type="button" data-t="' + k + '"'
    + (k === (TYPE || 'video') ? ' class="on"' : '') + '>' + TYPES[k].zh + '</button>').join('');
  $('typeSeg').addEventListener('click', e => {
    const b = e.target.closest('button[data-t]');
    if (!b || b.dataset.t === TYPE) return;
    InlinePolish.clear($('polishInline'));
    setType(b.dataset.t, true);
    setStatus('');
  });

  /* ============================ ② 小工具 ============================ */
  const mediaOf = it => ((window.Api && Api.mediaSrc) ? Api.mediaSrc((it && (it.src || it.url)) || '') : ((it && (it.src || it.url)) || ''));
  const srcToDataURL = async src => {
    const r = await fetch((window.Api && Api.mediaSrc) ? Api.mediaSrc(src) : src);
    if (!r.ok) throw new Error('素材读取失败 HTTP ' + r.status);
    return await AssetTransfer.toDataURL(await r.blob());
  };
  const dataURLToB64 = durl => String(durl || '').replace(/^data:[^;]*;base64,/, '');
  /* 左栏状态行（`.wb-dock` 的 stStatus）：上传 / 压缩 / 取帧 / 加入素材 / 提交进度这些
     提示的归属就是这一页，写回面板里就地呈现，不再一律弹到右上角。错误留在行上直到下一次
     状态换掉它；普通回执 5 秒后自己收。极早期壳还没挂上时才退回全局 Toast。 */
  let stStatusT = 0;
  function setStatus(html) {
    const box = $('stStatus');
    clearTimeout(stStatusT);
    if (!box) { Toast.status(html); return; }
    if (!html) { box.hidden = true; box.innerHTML = ''; return; }
    box.innerHTML = window.sanitizeHTML ? window.sanitizeHTML(String(html)) : String(html);
    box.hidden = false;
    const txt = box.textContent.trim();
    if (!txt) { box.hidden = true; return; }
    const bad = !!box.querySelector('.err') || /失败|错误|异常|无法|超过|收不下|不支持|已满|互斥|中断|超时|没能/.test(txt);
    if (!bad) stStatusT = setTimeout(() => { box.hidden = true; box.innerHTML = ''; }, 5000);
  }
  function syncDropdowns() {
    if (window.Dropdowns && pageEl.value) { Dropdowns.build(pageEl.value); Dropdowns.sync(pageEl.value); }
  }
  /* 本地存储只走 `Store` 那一份（信封 / 上限 / 配额提示）。以前这里是裸 localStorage +
     `catch {}`：浏览器存储写满了界面一句话都不说，用户以为「这一档记住了」，刷新又回到默认。
     旧值存的是裸字符串（还没转换成信封），所以读的时候先按信封取、取不到再摸一次原始值；
     下一次写入就落进信封，两种格式不会并存太久。 */
  function readLS(k, d) {
    const v = Store.read(k, null);
    if (typeof v === 'string') return v;
    try { const raw = localStorage.getItem(k); return raw == null ? d : raw; } catch (e) { return d; }
  }
  function writeLS(k, v) { Store.write(k, v, { label: '工作台记住的内容' }); }
  const PICK_KEY = 'studio_pick';
  /* 型号按类型各记一份，整包是一个对象：交给 Store 存信封（旧值是裸 JSON，同样先摸一次） */
  function loadPicks() {
    const v = Store.read(PICK_KEY, null);
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    let raw = null;
    raw = window.LS.json(PICK_KEY, null); if (raw == null) return {};
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  }
  function savePick(type, val) {
    const all = loadPicks();
    all[type] = val;
    Store.write(PICK_KEY, all, { label: '工作台记住的型号' });
  }

  /* 图上批注跟着条目走：素材本体（File / blob:）不能序列化，所以只存结构化文档与导出的编号图，
     按条目的稳定身份索引。刷新后先按身份回填，再让用户点开接着画。
     存储写不进去时 Store 自己会提示；这里不额外吞错。 */
  const ANN_KEY = 'studio_annots';
  function annKeyOf(it) {
    if (!it) return '';
    return String(it.la || it.assetId || (it.src ? String(it.src).split('?')[0] : '')
      || (String(it.name || '') + ':' + String(it.size || '')));
  }
  function annotsAll() {
    const v = Store.read(ANN_KEY, null);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  }
  function saveAnnots(it, doc, png) {
    const k = annKeyOf(it);
    if (!k || !doc) return;
    const all = annotsAll();
    all[k] = { doc, png: png || '', name: String(it.name || ''), at: Date.now(),
      /* 工作台的参考素材本身不落盘，所以连条目身份一起记一份：刷新后把有稳定来源
         （本机资产 / 平台 assetId / 普通 http 地址）的那几条放回图片槽，批注才能接着画。
         blob: 地址活不过刷新，就不放回去。 */
      entry: { name: String(it.name || ''), type: String(it.type || '图片'),
        src: String(it.src || ''), url: String(it.url || ''),
        assetId: String(it.assetId || ''), la: String(it.la || ''),
        size: Number(it.size) || 0, fromLib: !!it.fromLib } };
    Store.write(ANN_KEY, all, { label: '工作台记住的批注' });
  }
  function restoreAnnots(it) {
    const k = annKeyOf(it);
    if (!k) return;
    const rec = annotsAll()[k];
    if (!rec) return;
    const doc = window.TextAI && TextAI.readAnnots ? TextAI.readAnnots(rec.doc) : rec.doc;
    it.annots = doc || null;
    it.mask = rec.png || it.mask || '';
  }
  /* 批注条目只在启动时按记录复活（见 restoreAnnotatedSlots）：用户删掉参考素材
     就得在记录上留一枚「已移除」标位，不然刷新后它又按批注记录长回素材槽。
     重新画批注（saveAnnots 整条重写）或撤销清空时把标位摘掉。 */
  function annotsForget(it) {
    const k = annKeyOf(it);
    if (!k) return;
    const all = annotsAll();
    if (!all[k]) return;
    all[k].removed = true;
    Store.write(ANN_KEY, all, { label: '工作台记住的批注' });
  }
  function annotsKeep(it) {
    const k = annKeyOf(it);
    if (!k) return;
    const all = annotsAll();
    if (!all[k] || !all[k].removed) return;
    all[k].removed = false;
    Store.write(ANN_KEY, all, { label: '工作台记住的批注' });
  }
  /* ============================ 参考素材的刷新留存 ============================
     素材槽清单按类型落 localStorage（studio_inputs_<type>）：添加过的刷新后还在，
     删掉的刷新后不回来。纯本地上传的字节（File）序列化不了，进 IndexedDB
     （Wb.Blobs，与音色复刻同一间库），清单里只存 fileKey 引用；删除时连字节一起清。
     有稳定来源的条目（/asset/ 地址、平台资产号、http 地址）只存来源，字节等提交现取。 */
  const INPUTS_KEY = type => 'studio_inputs_' + type;
  let inputsSaveTimer = 0;
  const stableSrcOf = x => {
    const s = String(x.src || ''), u = String(x.url || '');
    if (s && !/^blob:/i.test(s)) return s;
    if (u && !/^blob:/i.test(u)) return u;
    return '';
  };
  /* 删改后统一走这一份（200 ms 防抖，连删几张只写一次）。占位卡（拆分批量）不持久。
     类型在排程那一刻定死：防抖途中切了类型，存的还是原来那一栏的清单。 */
  function persistInputsSoon(t) {
    const type = t || TYPE;
    clearTimeout(inputsSaveTimer);
    inputsSaveTimer = setTimeout(() => { persistInputsNow(type); }, 200);
  }
  async function persistInputsNow(type) {
    type = type || TYPE;
    if (!type || !TYPES[type]) return;
    const st = ST[type];
    const list = [];
    for (const k of Object.keys(SLOT_DEF)) {
      for (const x of (st.inputs[k] || [])) {
        if (x.pending) continue;
        const src = stableSrcOf(x);
        let fileKey = String(x.fileKey || '');
        if (!fileKey && x.file && !src) {
          fileKey = x.fileKey = await window.Wb.Blobs.save(x.file);   // 本地上传：字节入库
        }
        list.push({ name: String(x.name || ''), type: String(x.type || ''), kind: k,
          src: x.src || '', url: /^blob:/i.test(String(x.url || '')) ? '' : String(x.url || ''),
          assetId: String(x.assetId || ''), dl: String(x.dl || ''), la: String(x.la || ''),
          fromLib: !!x.fromLib, fromVideo: String(x.fromVideo || ''), fileKey });
      }
    }
    Store.write(INPUTS_KEY(type), list, { label: '工作台记住的参考素材' });
  }
  /* 删除的本地条目把字节一起清掉（撤销清空会从内存里的 file 原键放回去）。 */
  function dropInputBytes(x) { const k = x && x.fileKey; if (k && window.Wb) Wb.Blobs.del(k); }
  /* 刷新后按清单放回素材槽；本地条目等 IndexedDB 字节就位再补画。 */
  function restoreInputs() {
    if (!TYPE || !TYPES[TYPE]) return;
    const list = Store.read(INPUTS_KEY(TYPE), null);
    if (!Array.isArray(list)) return;
    const box = cur().inputs;
    const needBytes = [];
    list.forEach(d => {
      if (!d || !d.kind || !SLOT_DEF[d.kind]) return;
      const it = { name: String(d.name || ''), type: String(d.type || '图片'), kind: d.kind,
        src: String(d.src || ''), url: String(d.url || ''), assetId: String(d.assetId || ''),
        dl: String(d.dl || ''), la: String(d.la || ''),
        fromLib: !!d.fromLib, fromVideo: String(d.fromVideo || '') };
      if (d.fileKey) { it.fileKey = String(d.fileKey); needBytes.push(it); }
      else if (!stableSrcOf(it) && !it.assetId && !it.dl) return;    // 什么都推导不出来，不放回
      (box[d.kind] = box[d.kind] || []).push(it);
      restoreAnnots(it);                                             // 批注按身份接回来
    });
    if (!needBytes.length) return;
    Promise.all(needBytes.map(async it => {
      const blob = await Wb.Blobs.get(it.fileKey);
      if (!blob) return;
      it.file = blob;
      if (it.url && it.url.startsWith('blob:')) { try { URL.revokeObjectURL(it.url); } catch (e) {} }
      it.url = URL.createObjectURL(blob);
    })).then(() => { renderInputArea(); updateMode(); refreshPreview(); }).catch(() => {});
  }
  /* 刷新后先把「有稳定来源」的批注条目放回图片槽（老会话没有留存清单，批注记录就是
     它们唯一的账）；没有本机身份的（blob:）放回也没图可看。
     这里必须在 boot() 定下 TYPE 之后才调：cur() = ST[TYPE]，TYPE 还是 '' 时 ST[''] 是 undefined，
     读 .inputs 会抛错并把整段启动打断（后面 const syncPromptBack / window.setType 全没定义，
     用户一点击类型按钮就在 setType 里撞暂时性死区）。调用点已挪进 boot()，这里再多挡一层。 */
  function restoreAnnotatedSlots() {
    if (!TYPE || !TYPES[TYPE]) return;
    const box = cur().inputs.image || (cur().inputs.image = []);
    Object.keys(annotsAll()).forEach(k => {
      const rec = annotsAll()[k];
      if (!rec || rec.removed || !rec.entry || box.some(x => annKeyOf(x) === k)) return;
      const e = rec.entry;
      if (!e.assetId && !e.la && /^blob:/.test(e.src)) return;
      const doc = window.TextAI && TextAI.readAnnots ? TextAI.readAnnots(rec.doc) : rec.doc;
      if (!doc) return;
      box.push({ name: e.name || '批注图片', type: e.type || '图片', src: e.src || '',
        url: e.url || '', assetId: e.assetId || '', la: e.la || '',
        size: Number(e.size) || 0, fromLib: !!e.fromLib, annots: doc, mask: rec.png || '' });
    });
  }
  /* 批注回填不在顶层调用：此处 TYPE 还是 ''，cur() 取不到 ST，调用会打断启动。
     真正的调用点在 boot() 里、TYPE 定下之后（见下）。 */
  return {
    CLEAR_UNDO_MS, clearButtonPaint, dropClearShot, restoreClearShot, readTypeFromURL, setType,
    mediaOf, srcToDataURL, dataURLToB64, setStatus, syncDropdowns, readLS, writeLS, loadPicks,
    savePick, saveAnnots, restoreAnnots, annotsForget, persistInputsSoon, persistInputsNow,
    dropInputBytes, restoreInputs, restoreAnnotatedSlots,
  };
}
