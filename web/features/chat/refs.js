/* 助手域：素材引用队列与输入框标记 —— 由 chat.js 按域机械拆出（纯搬移，不改逻辑与文案）。
   跨域状态住 state.js（活绑定读、setter 写），跨域函数经 deps 递入
   （后建域先给转发、调用时现取，与拆分前同一闭包里函数声明提升同义）。 */
import { K_REFS, refSend, live, refs, setRefs, roundRefs, setRoundRefs, el, esc, cap } from './state.js';

export function createChatRefs(deps) {
  const {
    kindOf, shotFiles, clearFiles, note,
  } = deps;

  /* ---------- 素材引用（拖到球/抽屉上，与附件同族的队列） ---------- */
  const REFS_MAX = 20;                   // 存与取共用这一个数：只在读侧截会让序号整体漂移
  const REF_FROM_PAGE = { chars: '素材库', favorites: '收藏', assets: '资产库', studio: '工作台' };
  const refLabel = r => {
    try { if (window.AssetRef && r) return window.AssetRef.label(r); } catch (e) { /* 读不出标签就落到下面那行通用兜底，不该让引用行画不出来 */ }
    return cap(String((r && (r.prompt || r.name || r.assetId || r.id)) || '未命名素材'), 48);
  };
  /* 引用在正文里用的**短名**（不带号、不带类型）：标记是正文里的一行字，
     拖着「（资产 la_xxx）」既长又难看 —— 用户要认的是「哪一条」，不是它的内部号。
     号留给两处：悬停浮层（.ac-ref-tip）与发给模型的那份清单（refBlock）。 */
  const refShort = r => {
    try { if (window.AssetRef && typeof window.AssetRef.shortLabel === 'function') return window.AssetRef.shortLabel(r); } catch (e) {}
    return cap(String((r && (r.prompt || r.name || r.assetId || r.id)) || '未命名素材'), 48);
  };
  /* 队列里只留能定位一条素材的字段（别的 UI 状态过不了刷新，也不该进提示词） */
  function normRef(r) {
    if (!r || typeof r !== 'object') return null;
    const o = {
      kind: String(r.kind || ''), id: String(r.id || ''), name: String(r.name || ''),
      type: String(r.type || r.mtype || ''), assetId: String(r.assetId || ''),
      src: String(r.src || ''), dl: String(r.dl || ''), fileKey: String(r.fileKey || ''),
      prompt: String(r.prompt || ''), from: String(r.from || ''),
      taskId: String(r.taskId || r.genId || ''), provider: String(r.provider || ''),
      ts: Number(r.ts) || 0,
    };
    if (!o.assetId && !o.src && !o.dl && !o.fileKey && !o.id && !o.taskId) return null;
    return o;
  }
  let refsSaveWarned = false;
  function saveRefs() {
    try {
      const r = Store.write(K_REFS, refs, { label: 'AI 助手的素材引用清单' });
      if (r && r.ok === false && !refsSaveWarned) {
        refsSaveWarned = true;
        note('素材引用清单没能存下来：' + (r.error || '存储写不进去') + '，刷新后会丢', 'warn');
      } else if (r && r.ok !== false) refsSaveWarned = false;
    } catch (e) {
      if (!refsSaveWarned) { refsSaveWarned = true; note('素材引用清单没能存下来：' + cap(errText(e), 120), 'warn'); }
    }
  }
  function loadRefs() {
    let arr = [];
    try {
      const v = (window.Store && Store.read) ? Store.read(K_REFS, []) : JSON.parse(localStorage.getItem(K_REFS) || '[]');
      arr = v || [];
    } catch (e) { arr = []; }
    if (!Array.isArray(arr)) arr = [];
    setRefs(arr.map(normRef).filter(Boolean).slice(-REFS_MAX));
  }
  /* 入队（含上限）。返回 { rec, dropped }：挤掉了谁要说清，不然用户不知道最早的引用已经不在清单里。 */
  function addRef(r) {
    const rec = normRef(r);
    if (!rec) return { rec: null, dropped: [] };
    refs.push(rec);
    const dropped = [];
    while (refs.length > REFS_MAX) { const x = refs.shift(); if (x) dropped.push(refLabel(x)); }
    saveRefs();
    return { rec, dropped };
  }
  /* 追加那一行引用标记。用 setRangeText（保留 textarea 的原生撤销栈），不要 el.ta.value = …：
     后者会让输入框的原生撤销退不回刚打的字。 */
  function addRefText(r) {
    const { rec, dropped } = addRef(r);
    if (!rec) { note('这条素材没带可用的号或地址，没能引用', 'warn'); return null; }
    const mark = '[引用素材：' + refShort(rec) + ']';
    if (el.ta) {
      const v = el.ta.value || '';
      const a = el.ta.selectionStart == null ? v.length : el.ta.selectionStart;
      const b = el.ta.selectionEnd == null ? v.length : el.ta.selectionEnd;
      const pre = a > 0 && v.charAt(a - 1) !== '\n' ? '\n' : '';
      el.ta.setRangeText(pre + mark, a, b, 'end');
      if (window.focusQuiet) window.focusQuiet(el.ta); else el.ta.focus();
    }
    paintRefMarks();
    if (dropped.length) note('引用上限 ' + REFS_MAX + ' 条，挤掉了最早的：' + dropped.join('、') + '；要留就先发一轮', 'warn');
    return rec;
  }
  /* 发出去那一刻拍快照（与 shotFiles 同理）：清掉草稿之后，这一轮的 refBlock 与工具里的「第几条」都读它。
     **只取正文里还对得上的那些** —— 正文是真相（改字即作废，见 refTextChanged）：
     以前是整个 refs 队列都发，用户把标记删了，模型这一轮照样拿到。 */
  function shotRefs(text) {
    const src = text == null ? (el.ta ? el.ta.value || '' : '') : String(text);
    const live = new Set(markerRanges(src).filter(x => x.idx >= 0).map(x => x.idx));
    const list = refs.filter((r, i) => live.has(i));
    setRoundRefs(list.map(r => Object.assign({}, r)));
    return roundRefs.map(r => ({
      kind: r.kind || '素材', name: refLabel(r), short: refShort(r), type: r.type || '',
      assetId: r.assetId || '', taskId: r.taskId || '',
      ok: !!(r.assetId || r.src || r.dl || r.fileKey || r.taskId || r.id),
    }));
  }
  /* 只清队列，不删资产库/收藏里的任何东西（与 clearFiles 同一条纪律） */
  function clearRefs() {
    if (!refs.length) return;
    setRefs([]);
    saveRefs();
    paintRefMarks();
  }
  /* 这一轮的引用清单。序号必须与 shotRefs() 拍下的那一份同一个下标 ——
     模型说的「第 1 条」与 asset_open 取的得是同一条。
     清单里**带哪些字段**由设置页那一档说了算（默认全带，见 refSend）。 */
  function refBlock() {
    const list = roundRefs || [];
    if (!list.length) return '';
    const mode = refSend();
    return '【这次引用的素材】\n' + list.map((r, i) => {
      const type = r.type || r.kind || '素材';
      const bits = [refLabel(r)];
      if (mode === 'all') {
        bits.push(type);
        if (r.assetId) bits.push('资产 ' + r.assetId);
        if (r.src) bits.push('地址 ' + r.src);
        else if (r.dl) bits.push('下载地址 ' + r.dl);
        if (r.taskId) bits.push('任务号 ' + r.taskId);
        if (r.fileKey) bits.push('本机文件（收藏）' + r.fileKey);
        if (!r.assetId && !r.src && !r.dl && !r.fileKey) bits.push('只有号 ' + (r.id || r.taskId || ''));
      } else if (mode === 'image') {
        bits.push(type);
        if (r.src) bits.push('地址 ' + r.src);
        else if (r.dl) bits.push('下载地址 ' + r.dl);
        else if (r.assetId) bits.push('资产 ' + r.assetId);
        else if (r.taskId) bits.push('任务号 ' + r.taskId);
      } else if (mode === 'task') {
        bits.push(type);
        if (r.taskId) bits.push('任务号 ' + r.taskId);
        else if (r.assetId) bits.push('资产 ' + r.assetId);
      } else if (mode === 'asset') {
        bits.push(type);
        if (r.assetId) bits.push('资产 ' + r.assetId);
        else if (r.taskId) bits.push('任务号 ' + r.taskId);
      } else {
        bits.push(type);
      }
      return i + ' = ' + bits.join(' · ');
    }).join('\n')
      + '\n（这些是用户拖进来的引用。要真的看其中某一条，用 asset_open 按序号取；不要凭这段文字猜图里有什么。）\n\n';
  }
  /* 标记 ↔ 队列的对应：同一段标签按出现顺序依次吃掉队列里同标签的那几条（重复拖动也各归各的）。
     文本里被改过/删掉的标记在队列里仍然算数（真相是队列），但不画高亮。 */
  const REF_MARK = /\[引用素材：([^\]\n]*)\]/g;
  function markerRanges(text) {
    const out = [];
    const byLabel = new Map();
    refs.forEach((r, i) => {
      const l = refShort(r);
      if (!byLabel.has(l)) byLabel.set(l, []);
      byLabel.get(l).push(i);
    });
    REF_MARK.lastIndex = 0;
    let m;
    while ((m = REF_MARK.exec(text))) {
      const q = byLabel.get(m[1]);
      out.push({ start: m.index, end: m.index + m[0].length, label: m[1], idx: q && q.length ? q.shift() : -1 });
    }
    return out;
  }
  let refRects = [];                     // 每个标记矩形的层内坐标（现算，不缓存）
  function paintRefMarks(ranges) {
    const layer = el.refLayer, ta = el.ta, mirror = el.refMirror;
    if (!layer || !ta || !mirror) return;
    const text = ta.value || '';
    if (!ranges) ranges = markerRanges(text);
    mirror.textContent = text;
    mirror.style.left = ta.offsetLeft + 'px';
    mirror.style.top = ta.offsetTop + 'px';
    mirror.style.width = ta.clientWidth + 'px';
    layer.innerHTML = '';
    refRects = [];
    if (text && layer.clientWidth) {
      const node = mirror.firstChild;
      const lr = layer.getBoundingClientRect();
      ranges.forEach(rg => {
        if (!node) return;
        /* 对不上队列的标记（idx < 0）**不画高亮**：
           它既不是一条有效的引用，也不该让人以为它是。
           正文是真相 —— 标记对不上 = 这条引用不作数（见 refTextChanged）。 */
        if (rg.idx < 0) return;
        let rects = [];
        try {
          const range = document.createRange();
          range.setStart(node, rg.start);
          range.setEnd(node, rg.end);
          rects = Array.from(range.getClientRects());
        } catch (e) { rects = []; }
        rects.forEach((rc, k) => {
          if (!rc.width || !rc.height) return;
          const box = {
            left: rc.left - lr.left - ta.scrollLeft, top: rc.top - lr.top - ta.scrollTop,
            width: rc.width, height: rc.height, idx: rg.idx, start: rg.start, end: rg.end,
          };
          refRects.push(box);
          const hl = document.createElement('span');
          hl.className = 'ac-ref-hl';
          hl.style.left = box.left + 'px';
          hl.style.top = box.top + 'px';
          hl.style.width = box.width + 'px';
          hl.style.height = box.height + 'px';
          layer.appendChild(hl);
          /* 以前这里还画一个 ×（.ac-ref-x）当删除入口，现在**没有**了：
             标记本来就是正文里的文字，键盘选中那段删掉就行；
             删掉 = 这条引用作废（正文是真相，见 refTextChanged）。
             少一个按钮，也少一处「高亮没了但引用还在」的暗坑。 */
        });
      });
    }
  }
  /* 输入框里的文字变了：**正文是真相** ——
     那段引用文字被改过或删掉了，这条引用就作废（队列里那条一起删掉，这一轮不再发给模型）。
     以前是「只说一句、引用还留着、模型这一轮照样拿到」：用户看着高亮没了，以为没带它，
     其实模型这一轮还是拿到了（还白花一轮 tokens 看图）。 */
  /* input / scroll / resize / 字体就绪都会触发重画。一次击键过去要算两遍 markerRanges
     （refTextChanged 一遍、paintRefMarks 又一遍）外加全层重建 —— rAF 合帧，
     文本没算完的下一帧只算一次，算完的结果直接传给重画。 */
  let refRaf = 0;
  function refTextChangedSoon() {
    if (refRaf) return;
    refRaf = window.requestAnimationFrame(() => {
      refRaf = 0;
      refTextChanged();
    });
  }
  function paintRefMarksSoon() {
    if (refRaf) return;
    refRaf = window.requestAnimationFrame(() => {
      refRaf = 0;
      paintRefMarks();
    });
  }
  function refTextChanged() {
    const ranges = markerRanges(el.ta ? el.ta.value || '' : '');
    const now = new Set(ranges.filter(x => x.idx >= 0).map(x => x.idx));
    const lost = [];
    const keep = [];
    refs.forEach((r, i) => { if (now.has(i)) keep.push(r); else lost.push(refLabel(r)); });
    if (lost.length) {
      setRefs(keep);
      saveRefs();
    }
    paintRefMarks(ranges);
    if (lost.length) {
      note('引用文字被改过，这条引用已去掉：'
        + lost.join('、'), 'warn');
    }
  }
  let refTip = null;
  function hideRefTip() { if (refTip) refTip.hidden = true; }
  function refAtPoint(clientX, clientY) {
    if (!refRects.length || !el.refLayer) return null;
    const lr = el.refLayer.getBoundingClientRect();
    const x = clientX - lr.left, y = clientY - lr.top;
    return refRects.find(b => x >= b.left && x <= b.left + b.width && y >= b.top && y <= b.top + b.height) || null;
  }
  function showRefTip(idx, x, y) {
    const r = refs[idx];
    if (!r) return;
    if (!refTip) {
      refTip = document.createElement('div');
      refTip.className = 'ac-ref-tip';
      refTip.hidden = true;
      document.body.appendChild(refTip);
    }
    const meta = [r.type || r.kind, r.assetId ? '资产 ' + r.assetId : '', r.taskId ? '任务 ' + r.taskId : '',
      r.fileKey ? '本机文件' : ''].filter(Boolean).join(' · ');
    refTip.innerHTML = (r.src ? '<img draggable="false" loading="lazy" alt="">' : '')
      + '<div class="ac-ref-tip-b"><b>' + esc(cap(refShort(r), 60)) + '</b><span>' + esc(meta || '没有更多信息') + '</span></div>';
    const img = refTip.querySelector('img');
    if (img) {
      img.src = r.src;
      img.addEventListener('error', () => { try { img.remove(); } catch (e) { /* 缩略图坏了悄悄摘掉，坏图不值得一条报错 */ } });
    }
    refTip.hidden = false;
    const vw = window.innerWidth, vh = window.innerHeight;
    refTip.style.left = Math.max(8, Math.min(vw - refTip.offsetWidth - 8, x + 12)) + 'px';
    refTip.style.top = Math.max(8, Math.min(vh - refTip.offsetHeight - 8, y + 14)) + 'px';
  }
  /* 点击一条引用 → 走全站那一份灯箱查看出口（图片可就地画掩码）。
     只有号没有地址的（发出去后让助手 asset_open 取）退回一句说明。 */
  function openRefDialog(idx) {
    const r = refs[idx];
    if (!r) return;
    hideRefTip();
    const meta = [r.type || r.kind, r.assetId ? '资产 ' + r.assetId : '', r.taskId ? '任务 ' + r.taskId : '',
      r.fileKey ? '本机文件 ' + r.fileKey : '', r.from ? '来自 ' + (REF_FROM_PAGE[r.from] || r.from) : '']
      .filter(Boolean).join(' · ');
    if (!r.src || !window.Wb) { note('引用的是：' + refLabel(r) + (r.src ? '' : '（这一条没有可直接显示的地址，发出去后让助手用 asset_open 按序号取）')); return; }
    const kind = r.type === '视频' ? 'video' : r.type === '音频' ? 'audio' : 'image';
    Wb.lightbox.init({
      keyOf: it => (it && it.src) || '', srcOf: it => (it && it.src) || '',
      kindOf: it => (it && it.kind) || 'image', list: () => [],
      nameOf: it => (it && it.label) || 'ref', info: it => [it.label || ''],
    });
    Wb.lightbox.open({ src: r.src, label: refShort(r), kind }, [{ src: r.src, label: refShort(r), kind }]);
  }


  return {
    REFS_MAX, REF_FROM_PAGE, refLabel, refShort, normRef, refsSaveWarned, saveRefs, loadRefs, addRef, addRefText, shotRefs, clearRefs, refBlock, REF_MARK, markerRanges, refRects, paintRefMarks, refRaf, refTextChangedSoon, paintRefMarksSoon, refTextChanged, refTip, hideRefTip, refAtPoint, showRefTip, openRefDialog,
  };
}
