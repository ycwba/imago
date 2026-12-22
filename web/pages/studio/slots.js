/* 工作台素材槽：输入模式 / 槽位增删与拖放接线 / 参考素材区重画。页面装配在 ../studio.js，跨域状态在 ./state.js。 */
import {
  TYPE, cur, slotLastErr, slots, setSlots, setSlotLastErr,
} from './state.js';

export const SLOT_DEF = {
  image: { label: '参考图', ic: 'image', accept: 'image/*', role: 'reference_image' },
  video: { label: '参考视频', ic: 'film', accept: 'video/*', role: 'reference_video' },
  audio: { label: '参考音频', ic: 'mic', accept: 'audio/*', role: 'reference_audio' },
  frame_first: { label: '开头画面', ic: 'image', accept: 'image/*,video/*', role: 'first_frame', videoFrame: 'last',
    hint: '图片；选视频则取其最后一帧' },
  frame_last: { label: '结尾画面', ic: 'image', accept: 'image/*', role: 'last_frame' },
};
const ROLE_KIND = { reference_image: 'image', reference_video: 'video', reference_audio: 'audio',
  first_frame: 'frame_first', last_frame: 'frame_last' };

export function createStudioSlots(d) {
  const {
    $, annotsForget, clearSlotOver, curTtsMode, currentModel, dropInputBytes, mediaOf,
    paintLeft, persistInputsSoon, refreshEst, refreshPreview, renderShapeFields,
    renderTopBools, restoreAnnots, saveAnnots, setStatus, updateGoState,
  } = d;
  /* ============================ ④ 素材槽（三种类型共用一套） ============================ */
  const ROLE_ZH = (window.Capabilities && Capabilities.ROLE_ZH) || {};
  const inputs = () => cur().inputs;
  function slotItems(kind) { const m = inputs(); if (!m[kind]) m[kind] = []; return m[kind]; }
  function slotTakesType(kind, mtype) {
    const def = SLOT_DEF[kind] || {};
    const acc = String(def.accept || '');
    if (mtype === '视频') return !!def.videoFrame || acc.includes('video');
    if (window.isAudioType(mtype)) return acc.includes('audio');
    return acc.includes('image');
  }
  const comboLabel = cb => (window.Capabilities && Capabilities.comboLabel) ? Capabilities.comboLabel(cb) : '';
  function comboList() {
    const { model } = currentModel();
    return (window.Capabilities && Capabilities.combos) ? Capabilities.combos(model) : [];
  }
  function comboNow() { return comboList().find(c => c.id === cur().combo) || null; }
  function heldRoles() { return Object.keys(SLOT_DEF).filter(k => slotItems(k).length).map(k => SLOT_DEF[k].role); }
  function fitComboFor(roles) {
    return (window.Capabilities && Capabilities.comboCovering)
      ? Capabilities.comboCovering(currentModel().model, roles) : null;
  }
  const comboChips = (list, id) => (window.Capabilities && Capabilities.comboChipsHTML) ? Capabilities.comboChipsHTML(list, id) : '';
  function ensureCombo() {
    const s = cur();
    if (!window.Capabilities || !Capabilities.fallbackCombo) { if (!comboList().length) s.combo = ''; return; }
    const want = Capabilities.fallbackCombo(currentModel().model, s.combo, heldRoles());
    if (s.combo !== want) s.combo = want;
  }
  function setCombo(id) {
    const s = cur();
    if (!id || s.combo === id || !comboList().some(c => c.id === id)) return;
    s.combo = id;
    paintLeft();
  }
  function renderModeChips() {
    /* 档位收哪些素材的说明行已删：素材槽磁贴自己写着「已有 N / max」，
       组件本身就是说明（判据 tests/copy-guard.mjs 守着它不回来）。 */
    const row = $('modeRow');
    const list = comboList();
    if (!list.length) {
      if (row) { row.hidden = true; row.innerHTML = ''; }
      return;
    }
    if (!row) return;
    const chips = comboChips(list, cur().combo);
    if (!chips) { row.hidden = true; row.innerHTML = ''; return; }
    row.hidden = false;
    row.innerHTML = chips;
    row.querySelectorAll('.chip').forEach(b => { b.onclick = () => setCombo(b.dataset.cid); });
  }
  function modelSlots() {
    ensureCombo();
    const { model } = currentModel();
    const specs = (window.Capabilities && model) ? Capabilities.specs(model)
      : ((model && model.options && model.options.inputSpecs) || []);
    const cb = comboNow();
    const inCombo = cb ? new Set((cb.roles || []).map(r => r.role)) : null;
    const merged = [];
    specs.forEach(sp => {
      const kind = ROLE_KIND[sp.role];
      if (!kind) return;
      if (inCombo && !inCombo.has(sp.role)) return;
      let max = sp.max || 1;
      if (inCombo && window.Capabilities && Capabilities.rule) {
        max = Capabilities.rule(model, sp.role, cur().combo).max || 0;
      }
      max = TYPE === 'audio' ? 1 : Math.max(1, max);
      const hit = merged.find(y => y.kind === kind);
      if (hit) hit.max = Math.max(hit.max, max);
      else merged.push({ kind, max, role: sp.role, group: sp.group, accept: sp.accept || '', maxBytes: sp.maxBytes || 0 });
    });
    const ORDER = ['frame_first', 'frame_last', 'image', 'video', 'audio'];
    const rank = k => { const i = ORDER.indexOf(k); return i < 0 ? ORDER.length : i; };
    merged.sort((a, b) => rank(a.kind) - rank(b.kind));
    return merged;
  }
  function slotCounts() {
    const counts = {};
    Object.keys(SLOT_DEF).forEach(k => { const r = SLOT_DEF[k].role; if (r) counts[r] = slotItems(k).length; });
    return counts;
  }
  /* 差集与那句人话都取自 GenRules 那一份（它内部才是 Capabilities.comboGaps）：
     黄条与提交前那一句读同一份，页面不再自己算一遍数量与名字。 */
  function shapeGaps() {
    if (window.GenRules && GenRules.gaps) {
      const g = GenRules.gaps(currentModel().model, cur().combo, slotCounts());
      return Object.assign({ ok: !(g.missing.length || g.over.length || g.rejected.length || g.conflicts.length) }, g);
    }
    if (!window.Capabilities || !Capabilities.comboGaps) return { missing: [], over: [], rejected: [], conflicts: [], lines: [], ok: true };
    return Capabilities.comboGaps(currentModel().model, cur().combo, slotCounts());
  }
  function releaseItemUrl(it) {
    const u = it && it.url;
    if (u && String(u).startsWith('blob:')) { try { URL.revokeObjectURL(u); } catch (e) {} it.url = ''; }
  }
  function removeSlotItem(kind, i) { const arr = slotItems(kind); const hit = arr[i]; if (!hit) return; arr.splice(i, 1); releaseItemUrl(hit); annotsForget(hit); dropInputBytes(hit); persistInputsSoon(); }
  function clearSlot(kind) { slotItems(kind).forEach(x => { releaseItemUrl(x); annotsForget(x); dropInputBytes(x); }); inputs()[kind] = []; persistInputsSoon(); }
  function usedRoles() { return slots.filter(s => slotItems(s.kind).length).map(s => s.role).filter(Boolean); }
  function blockedSlotKinds() {
    if (!window.Capabilities || !Capabilities.blockedRoles) return new Set();
    const blocked = Capabilities.blockedRoles(currentModel().model, usedRoles());
    return new Set(slots.filter(s => s.role && blocked.has(s.role)).map(s => s.kind));
  }
  function conflictHint(blockedKinds) {
    const label = k => SLOT_DEF[k].label;
    const blockers = slots.filter(s => slotItems(s.kind).length).map(s => label(s.kind));
    const blocked = slots.filter(s => blockedKinds.has(s.kind)).map(s => label(s.kind));
    return blocked.length
      ? '「' + blockers.join(' / ') + '」与「' + blocked.join(' / ') + '」不能同时使用，清空后可切换'
      : '';
  }
  function flashSlotHint(msg) { setStatus('<span class="warn">' + window.esc(msg || conflictHint(blockedSlotKinds())) + '</span>'); }
  function slotRoom(sl) { return Math.max(0, sl.max - slotItems(sl.kind).length); }
  const unitOf = kind => (kind === 'video' || kind === 'audio') ? '段' : '张';
  function slotNote(sl) {
    const { prov, model } = currentModel();
    const bits = [];
    if (window.Capabilities && Capabilities.ruleText) { const t = Capabilities.ruleText(model, sl.role); if (t) bits.push(t); }
    const tpl = (window.Api && Api.inputTemplate) ? Api.inputTemplate(prov, sl.role) : null;
    if (tpl && tpl.requiresAudio) bits.push('需含音频轨');
    const def = SLOT_DEF[sl.kind];
    if (def.hint) bits.push(def.hint);
    return bits.filter(Boolean).join(' · ');
  }
  function slotTypes(sl) {
    const accept = sl.accept || SLOT_DEF[sl.kind].accept || '';
    const out = [];
    if (accept.includes('image')) out.push('图片');
    if (accept.includes('video') || SLOT_DEF[sl.kind].videoFrame) out.push('视频');
    if (accept.includes('audio')) out.push('音频');
    return out.length ? out : ['图片'];
  }
  async function addSlotFiles(kind, fileList, fitNote) {
    const files = [...fileList];
    const def = SLOT_DEF[kind] || SLOT_DEF.image;
    setSlotLastErr('');
    const sl = slots.find(x => x.kind === kind);
    if (!sl) { setStatus('<span class="err">当前型号不支持「' + def.label + '」这类素材</span>'); return 0; }
    const max = sl.max;
    if (blockedSlotKinds().has(kind)) { flashSlotHint(def.label + '与已选素材互斥，请先清空已选素材'); return 0; }
    let added = 0;
    const shrunk = [];
    for (const raw of files) {
      let f = raw;
      const arr = slotItems(kind);
      if (arr.length >= max) { setStatus('<span class="err">' + def.label + '最多 ' + max + ' 个</span>'); break; }
      const isAud = f.type.startsWith('audio/'), isVid = f.type.startsWith('video/');
      if (isAud && !def.accept.includes('audio')) { setStatus('<span class="err">' + def.label + '不支持音频文件</span>'); continue; }
      /* 这一格声明的体积上限：图片在本机先压到装得下（尽量无损），视频 / 音频压不动，
         就地说明（这一格要交的就是原始字节，静默转有损更糟）。取首尾帧那一档不交原视频，不受限。 */
      if (sl.maxBytes && f.size > sl.maxBytes && !(isVid && def.videoFrame)) {
        setStatus('《' + (f.name || '文件') + '》超过上限，正在本机压缩…');
        const fit = await AssetTransfer.fitSlot(f, { accept: sl.accept || def.accept, maxBytes: sl.maxBytes });
        if (!fit.ok) {
          setSlotLastErr(def.label + '收不下：' + fit.note);
          setStatus('<span class="err">' + window.esc(slotLastErr) + '</span>');
          continue;
        }
        if (fit.compressed) {
          const ext = window.blobExtOf(fit.blob);
          f = new File([fit.blob], f.name.replace(/\.[^.]+$/, '') + '.' + ext,
            { type: fit.blob.type || f.type, lastModified: f.lastModified || Date.now() });
          fitNote = fit.note;
          shrunk.push(fit.note);
        }
      }
      if (isVid) {
        if (def.videoFrame) {
          const which = def.videoFrame === 'last' ? '尾' : '首';
          setStatus('正在从视频《' + (f.name || '') + '》取' + which + '帧…');
          try {
            arr.push(await Wb.vframe.fromFile(f, def.videoFrame));
            arr[arr.length - 1].kind = kind; added++;
            setStatus('<span class="ok">✓ 已取' + which + '帧作为' + def.label + '</span>');
          } catch (err) {
            setSlotLastErr('取帧失败：' + err.message);
            setStatus('<span class="err">' + slotLastErr + '</span>');
          }
          continue;
        }
        if (!def.accept.includes('video')) { setStatus('<span class="err">' + def.label + '不支持视频文件</span>'); continue; }
        arr.push({ file: f, url: URL.createObjectURL(f), name: f.name, type: '视频', kind, fromLib: false, fitNote });
        added++;
        continue;
      }
      if (isAud) {
        arr.push({ file: f, url: URL.createObjectURL(f), name: f.name, type: '音频', kind, fromLib: false, fitNote });
        added++; continue;
      }
      if (!def.accept.includes('image')) { setStatus('<span class="err">' + def.label + '不支持图片文件</span>'); continue; }
      arr.push({ file: f, url: URL.createObjectURL(f), name: f.name, type: '图片', kind, fromLib: false, fitNote });
      added++;
    }
    if (shrunk.length) setStatus('<span class="ok">✓ ' + shrunk.join('；') + '</span>');
    renderInputArea(); updateMode();
    persistInputsSoon();
    return added;
  }
  async function openSlotPicker(sl) {
    const def = SLOT_DEF[sl.kind];
    const room = slotRoom(sl);
    if (room <= 0) { setStatus('<span class="err">' + def.label + '已满（最多 ' + sl.max + ' 个）</span>'); return; }
    const { model } = currentModel();
    const rule = (window.Capabilities && Capabilities.rule) ? Capabilities.rule(model, sl.role, cur().combo) : null;
    const vidBytes = def.videoFrame && window.Capabilities && Capabilities.rule
      ? (Capabilities.rule(model, 'reference_video', cur().combo).maxBytes || 0) : 0;
    if (rule && vidBytes > (rule.maxBytes || 0)) rule.maxBytes = vidBytes;
    const upAccept = [sl.accept, def.videoFrame ? 'video/*' : ''].filter(Boolean).join(',');
    const list = await AssetPicker.open({
      types: slotTypes(sl), multiple: room > 1, limit: room,
      rule: rule || null,
      chars: String(sl.accept || def.accept || '').includes('audio') ? 'audio' : undefined,
      title: '选择' + def.label + (room > 1 ? '（还能加 ' + room + ' 个）' : ''),
      upload: upAccept ? { accept: upAccept } : undefined,
    });
    if (!list || !list.length) return;
    let added = 0, missed = 0;
    const skipped = [];
    for (let i = 0; i < list.length; i++) {
      const en = list[i];
      const arr = slotItems(sl.kind);
      if (arr.length >= sl.max) {
        skipped.push('槽位已满，剩下 ' + (list.length - i) + ' 个没加');
        break;
      }
      if (en.dead) { missed++; continue; }
      if (en.file) {
        const n = await addSlotFiles(sl.kind, [en.file], en.fitNote);
        if (n) added += n; else skipped.push('本地文件没加进去');
        continue;
      }
      if (en.type === '视频' && !def.accept.includes('video') && !def.videoFrame) { skipped.push('这一格不收视频'); continue; }
      if (en.type === '图片' && !def.accept.includes('image')) { skipped.push('这一格不收图片'); continue; }
      if (en.assetId && arr.some(x => x.assetId === en.assetId)) { skipped.push('已经在槽里了'); continue; }
      if (en.type === '视频' && def.videoFrame) {
        const which = def.videoFrame === 'last' ? '尾' : '首';
        setStatus('正在从资产库视频里取' + which + '帧…');
        try {
          /* 直接按地址取帧：不把整段视频下载成本地文件（大视频那一趟要几分钟）。 */
          const src = window.Api && Api.mediaSrc ? Api.mediaSrc(en.src || en.dl) : (en.src || en.dl);
          const it = await Wb.vframe.fromSrc(src, def.videoFrame, en.prompt || 'video');
          it.kind = sl.kind;
          arr.push(it); added++;
          setStatus('<span class="ok">✓ 已取' + which + '帧作为' + def.label + '</span>');
        } catch (err) { skipped.push('取帧失败：' + err.message); }
        continue;
      }
      const item = { assetId: en.assetId, url: Api.mediaSrc(en.src), name: (en.prompt || '').slice(0, 14) || '资产',
        type: en.type, kind: sl.kind, fromLib: true, src: en.src, dl: en.dl || '' };
      const usableId = window.AssetTransfer && AssetTransfer.isPlatformId(en.assetId);
      if (en.type === '图片' && (!usableId || !/^\/asset\//.test(String(en.src || '')))) {
        try {
          const blob = await AssetTransfer.blobOf(en.dl || en.src);
          const f = new File([blob], (item.name || 'ref') + '.png', { type: blob.type || 'image/png' });
          if (item.url && item.url.startsWith('blob:')) { try { URL.revokeObjectURL(item.url); } catch (e) {} }
          item.file = f; item.url = URL.createObjectURL(f); item.src = item.url; delete item.assetId;
        } catch (e) {}
      }
      arr.push(item); added++;
    }
    renderInputArea(); updateMode();
    const skipTxt = skipped.length ? '；另有 ' + skipped.length + ' 个没加：'
      + skipped.slice(0, 3).join('、') + (skipped.length > 3 ? ' 等' : '') : '';
    if (missed) setStatus('<span class="err">' + window.esc(window.Chars.Pipe.refAudioMiss())
      + '（没加入 ' + missed + ' 个）</span>' + (added ? '　·　其余 ' + added + ' 个已加入' : '') + skipTxt);
    else if (added) setStatus('<span class="ok">✓ 已加入 ' + added + ' 个素材</span>' + skipTxt);
    else if (skipped.length) setStatus('<span class="err">一个都没加进去：' + skipped.join('；') + '</span>');
  }
  function slotTileHTML(sl, it, i, blocked) {
    const def = SLOT_DEF[sl.kind];
    const items = slotItems(sl.kind);
    const cap = def.label + (items.length > 1 ? ' ' + (i + 1) : '');
    if (it.pending) {
      return '<div class="asset-slot is-pending" data-slot="' + sl.kind + '" data-i="' + i + '"'
        + ' title="' + window.esc(it.label || '拆分片段') + '">'
        + '<span class="ic">' + icon(def.ic, 18) + '</span>'
        + '<span class="sub">生成中' + (it.label ? ' · ' + window.esc(it.label) : '') + '…</span>'
        + '<button type="button" class="x iconbtn on-dark" title="移除这个占位">' + icon('close', 11) + '</button>'
        + '<span class="cap">' + window.esc(cap + '占位') + '</span></div>';
    }
    const name = it.name || (it.fromLib ? '资产库素材' : '本地文件');
    const fromVid = it.fromVideo ? '（取自视频《' + it.fromVideo + '》的' + (def.videoFrame === 'first' ? '第一帧' : '最后一帧') + '）' : '';
    const fitTxt = it.fitNote ? '（' + it.fitNote + '）' : '';
    const body = window.isAudioType(it.type)
      ? '<span class="ic">' + icon('mic', 18) + '</span><span class="sub">' + window.esc(name) + '</span>'
      : Wb.thumbs.mediaHTML(mediaOf(it), { type: window.mediaKindOf(it.type) === 'video' ? undefined : 'image' });
    return '<div class="asset-slot' + (blocked ? ' conflict' : '') + '" data-slot="' + sl.kind + '" data-i="' + i + '"'
      + ' title="' + window.esc(cap + '：' + name + fitTxt + fromVid + '（点开查看 / × 移除）') + '">'
      + body + Wb.thumbs.maskHTML(it.mask) + ((it.mask || it.annots) ? '<span class="maskbadge">已批注</span>' : '')
      + '<button type="button" class="x iconbtn on-dark" title="移除这个素材">' + icon('close', 11) + '</button><span class="cap">' + window.esc(cap) + '</span></div>';
  }
  function wideSlotHTML(sl, it, i, blocked) {
    const def = SLOT_DEF[sl.kind];
    const note = slotNote(sl);
    if (it) {
      const name = it.name || (it.fromLib ? '资产库素材' : '本地文件');
      const thumb = it.type === '视频'
        ? '<span class="rvthumb">' + Wb.thumbs.mediaHTML(mediaOf(it)) + '</span>'
        : '<span class="ic">' + icon(def.ic, 18) + '</span>';
      const fitTxt = it.fitNote ? '（' + it.fitNote + '）' : '';
      return '<div class="slot-wide asset-slot has-media' + (blocked ? ' conflict' : '') + '" data-slot="' + sl.kind + '" data-i="' + i + '"'
        + ' title="' + window.esc(def.label + '：' + name + fitTxt) + '">'
        + thumb + '<span class="rvmeta"><b>' + window.esc(name) + '</b><span>' + def.label + (note ? ' · ' + window.esc(note) : '') + '</span></span>'
        + '<button type="button" class="x iconbtn on-dark" title="移除这个素材">' + icon('close', 11) + '</button></div>';
    }
    const items = slotItems(sl.kind);
    const sub = [];
    sub.push('已有 ' + items.length + ' / ' + sl.max + unitOf(sl.kind));
    if (note) sub.push(note);
    return '<div class="slot-wide asset-slot' + (blocked ? ' blocked' : '') + '" data-slot="' + sl.kind + '"'
      + ' title="' + window.esc(blocked ? def.label + '：与已选素材互斥，清空已选后可添加'
        : def.label + '：从资产库 / 我的收藏 / 本地上传挑') + '">'
      + '<span class="ic">' + icon(def.ic, 18) + '</span><span>' + (items.length ? '再加一个' : def.label) + '</span>'
      + (sub.length ? '<span class="sub">' + window.esc(sub.join(' · ')) + '</span>' : '') + '</div>';
  }
  const GRID_KINDS = ['image', 'frame_first', 'frame_last'];
  /* 已填的槽：本体点击 = 打开查看（图片可就地画掩码）；加 / 换走空槽那颗加号与 ×。
     以前本体点击也开选择器 —— 槽没满时是「再加一个」，满了只会弹「已满」，
     现在那些手势都在空槽加号上，本体留给「看」。 */
  async function viewSlotItem(it) {
    if (!it || !(it.file || it.src || it.url)) return;
    const kind = window.isAudioType(it.type) ? 'audio'
      : window.mediaKindOf(it.type) === 'video' ? 'video' : 'image';
    if (kind === 'image') restoreAnnots(it);
    /* 查看不新造 blob 地址：槽位上那一份就是同一份字节，每点一次造一个只漏不收。 */
    const src = (it.url && it.url.startsWith('blob:')) ? it.url
      : it.file ? (it.url = URL.createObjectURL(it.file)) : mediaOf(it);
    if (!window.Wb) { Toast.err('灯箱没加载起来'); return; }
    /* 总是设 ref 友好的 cfg：别的页留下的 cfg 的 srcOf / kindOf 不认 {src,kind} 形状的条目 */
    Wb.lightbox.init({
      keyOf: it => (it && it.src) || '', srcOf: it => (it && it.src) || '',
      kindOf: it => (it && it.kind) || 'image', list: () => [],
      nameOf: it => (it && it.label) || 'ref', info: it => [it.label || ''],
    });
    Wb.lightbox.open({ src, label: it.name || it.label || '', kind }, [{ src, label: it.name || '', kind }]);
    if (kind !== 'image') return;
    const ok = window.__spaLoadScript
      ? await window.__spaLoadScript('web/ui/lb-mask.js', () => window.LbMask)
        .then(() => !!window.LbMask).catch(() => false)
      : false;
    if (ok) LbMask.enter((url, doc) => {
      it.mask = url || '';
      it.annots = doc || null;
      saveAnnots(it, doc, it.mask);
      renderInputArea();
    }, { existing: it.annots || it.mask });
  }
  function bindSlotTile(t, sl, it, i, blocked) {
    const def = SLOT_DEF[sl.kind];
    const x = t.querySelector('.x');
    if (x) x.onclick = e => { e.stopPropagation(); removeSlotItem(sl.kind, i); renderInputArea(); updateMode(); };
    t.onclick = e => {
      if (e.target.closest('.x')) return;
      e.stopPropagation();
      if (blocked) { flashSlotHint(def.label + '与已选素材互斥，请先清空已选素材'); return; }
      if (it && !it.pending) { viewSlotItem(it); return; }
      openSlotPicker(sl);
    };
    if (it) {
      const med = t.querySelector('video, img');
      /* 参考视频槽里的缩略图包着 `.rvthumb`：ready 必须加在**它**身上 ——
         ui.css 的 `.rvthumb:not(.ready) .tph`（特异性更高）否则会让占位层一直盖着首帧，
         表现就是「参考视频放好了，缩略图却是一片灰」。其它槽位照旧绑在外层格子上。 */
      const wrap = t.querySelector('.rvthumb') || t;
      if (med) Wb.thumbs.bind(wrap, med, mediaOf(it));
    }
    return t;
  }
  function paintPromptHint() {
    const ta = $('prompt'), hint = $('promptHint');
    if (!ta) return;
    const b = window.CharLimits.tts(((currentModel().prov || {}).tts) || {});
    ta.placeholder = TYPE === 'audio'
      ? '要合成的文本' + (window.CharLimits.has(b) ? '（' + window.CharLimits.range(b) + ' 字）' : '')
        + '（数字、英文缩写建议写成读法）'
      : TYPE === 'image' ? '描述人物、动作、场景或感觉…（打 @ 可引用素材库）'
        : '描述这一段视频的画面、镜头运动与氛围…（打 @ 可引用素材库）';
    if (!hint) return;
    if (TYPE !== 'audio' || !window.CharLimits.has(b)) { hint.hidden = true; hint.textContent = ''; return; }
    const bits = [window.CharLimits.cntLine(ta.value, b)];
    const g = window.CharLimits.gap(ta.value, b);
    if (g) bits.push(g);
    const bad = window.CharLimits.over(ta.value, b);
    hint.hidden = false;
    hint.className = 'prompt-hint' + (bad ? ' bad' : '');
    hint.textContent = bits.join(' · ');
    $('promptBox').classList.toggle('over', bad);
  }
  function renderInputArea() {
    const area = $('inputArea');
    if (!area) return;
    setSlots(modelSlots());
    const ta = $('prompt');
    if (ta) {
      paintPromptHint();
      ta.title = slots.length ? '可上传素材，或拖素材卡进来'
        : (comboNow() ? '当前模式不带素材' : '当前型号只支持纯文字');
    }
    /* 重建这一段罩在公共件里。要稳住的容器不是 `#inputArea` 自己：宽窗里滚的是左栏正文那一段
       （`.wb-body`，见 wb.css —— 生成区钉在栏底，栏自己不再滚），
       ≤1100px 那一档 CSS 把正文放开成 `overflow:visible`、改由 `.wb .layout` 整块滚（滚动容器搬家了，
       调用点不判窗宽，现问 `Wb.viewport.host`）。`area.innerHTML = ''` 之后逐格 appendChild，
       上面这一段矮下去时浏览器会把滚动位夹回上限 —— 表现是「点一颗槽位上的 × 移除素材，左栏弹回顶」。
       移除 / 清空那两路都走这一份，所以只在重建处罩一次。
       keep 还要罩住 `modeRow` / `topBools` / `shapeFields` 这三块：它们也在同一只滚动容器里、
       换型号时按声明增删行（空壳与有内容差出一整排）。画在 keep 之前的话，滚动位在抓到之前
       就已经被浏览器夹过一次，夹掉的那一截事后补不回来。 */
    Wb.viewport.keep(Wb.viewport.host(area) || area, () => {
      renderModeChips();
      {
        const a = renderTopBools(), b = renderShapeFields();
        if (a || b) refreshEst();
      }
      area.innerHTML = '';
      clearSlotOver();
      const head = $('slotHead'), headNote = $('slotHeadNote');
      if (head) {
        head.hidden = false;
        if (headNote) headNote.textContent = slots.length ? '同类内顺序即提交顺序'
          : (comboNow() ? '这一档不带参考素材（换上面一档就能加）' : '当前型号只支持纯文字生成，换个型号能加参考素材');
      }
      if (!slots.length) return;              // 没有槽位：建完空的一栏就收，收尾那句在下面照旧跑
      const blockedKinds = blockedSlotKinds();
      const gridSlots = slots.filter(s => GRID_KINDS.indexOf(s.kind) >= 0);
      const wideSlots = slots.filter(s => GRID_KINDS.indexOf(s.kind) < 0);
      if (gridSlots.length) {
        const box = document.createElement('div');
        box.className = 'assets-grid';
        area.appendChild(box);
        gridSlots.forEach(sl => {
          const items = slotItems(sl.kind);
          const blocked = blockedKinds.has(sl.kind);
          items.forEach((it, i) => {
            const d = document.createElement('div');
            d.innerHTML = slotTileHTML(sl, it, i, blocked);
            box.appendChild(bindSlotTile(d.firstElementChild, sl, it, i, blocked));
          });
          if (slotRoom(sl) > 0) {
            const def = SLOT_DEF[sl.kind];
            const note = slotNote(sl);
            const a = document.createElement('div');
            a.className = 'asset-slot' + (blocked ? ' blocked' : '');
            a.dataset.slot = sl.kind;
            const sub = [];
            sub.push('已有 ' + items.length + ' / ' + sl.max + unitOf(sl.kind));
            if (note) sub.push(note);
            a.innerHTML = '<span class="ic">' + icon(def.ic, 18) + '</span>'
              + (items.length ? '<span>再加一个</span>' : '<span>' + window.esc(def.label) + '</span>')
              + (sub.length ? '<span class="sub">' + window.esc(sub.join(' · ')) + '</span>' : '');
            a.title = blocked ? def.label + '：与已选素材互斥，清空已选后可添加'
              : def.label + '：从资产库 / 我的收藏 / 本地上传挑';
            a.onclick = e => {
              e.stopPropagation();
              if (blocked) { flashSlotHint(conflictHint(blockedKinds) || (def.label + '与已选素材互斥，不能同时使用')); return; }
              openSlotPicker(sl);
            };
            box.appendChild(a);
          }
        });
      }
      wideSlots.forEach(sl => {
        const items = slotItems(sl.kind);
        const blocked = blockedKinds.has(sl.kind);
        items.forEach((it, i) => {
          const d = document.createElement('div');
          d.innerHTML = wideSlotHTML(sl, it, i, blocked);
          area.appendChild(bindSlotTile(d.firstElementChild, sl, it, i, blocked));
        });
        if (slotRoom(sl) > 0) {
          const d = document.createElement('div');
          d.innerHTML = wideSlotHTML(sl, null, 0, blocked);
          const t = d.firstElementChild;
          t.onclick = e => {
            e.stopPropagation();
            if (blocked) { flashSlotHint(conflictHint(blockedKinds) || (SLOT_DEF[sl.kind].label + '与已选素材互斥，不能同时使用')); return; }
            openSlotPicker(sl);
          };
          area.appendChild(t);
        }
      });
      const gaps = shapeGaps();
      const gLines = gaps.lines;
      if (gLines.length) {
        const badKinds = [...new Set(gaps.rejected.concat(gaps.over).map(x => ROLE_KIND[x.role]))].filter(Boolean);
        const fit = fitComboFor(heldRoles());
        const canSwitch = !!(fit && fit.id !== cur().combo);
        const box2 = document.createElement('div');
        box2.className = 'conflict-hint';
        box2.style.color = 'var(--warn)';
        box2.innerHTML = gLines.map(x => '<div>' + window.esc(x) + '</div>').join('')
          + (canSwitch ? '<button type="button" class="ui-linkbtn">切到「' + window.esc(comboLabel(fit)) + '」</button>' : '')
          + (badKinds.length ? (canSwitch ? ' 或 ' : '') + '<button type="button" class="ui-linkbtn">清空这些素材</button>' : '')
          + (!canSwitch && !badKinds.length ? (gaps.missing.length ? '：补上缺的那一类素材，或换一档 / 换型号'
            : '：换一档或换回支持的型号') : '');
        const go = box2.querySelector('.ui-linkbtn');
        if (go) go.onclick = () => setCombo(fit.id);
        const cl = box2.querySelectorAll('.ui-linkbtn')[1];
        if (cl) cl.onclick = () => { badKinds.forEach(k => clearSlot(k)); renderInputArea(); updateMode(); };
        area.appendChild(box2);
      }
    });
    updateGoState();
    /* 素材槽的每一次增删都从这一份重建走：原始请求跟着重算，上传完参考文件
       预览里当场出现对应占位（不加的话面板停在投素材前那份旧体上）。 */
    refreshPreview();
  }
  function updateMode() {
    const m = inputs();
    const used = Object.keys(SLOT_DEF).filter(k => (m[k] || []).length);
    if (TYPE === 'audio') {
      const mode = curTtsMode();
      $('mode').textContent = mode === 'clone' ? '音色复刻' : (mode === 'design' ? '音色设计' : '文生语音');
      return;
    }
    $('mode').textContent = used.length
      ? used.map(k => SLOT_DEF[k].label + ' ×' + m[k].length).join(' · ')
      : (TYPE === 'image' ? '文生图' : '文生视频');
  }
  return {
    ROLE_ZH, inputs, slotItems, slotTakesType, comboLabel, comboNow, heldRoles, fitComboFor,
    ensureCombo, setCombo, modelSlots, slotCounts, releaseItemUrl, clearSlot, blockedSlotKinds,
    flashSlotHint, slotRoom, addSlotFiles, paintPromptHint, renderInputArea, updateMode,
  };
}
