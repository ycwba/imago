/* 工作台右栏卡片：卡片画法与动作 / 分页 / 详情灯箱 / 复用与两栏联动。页面装配在 ../studio.js，跨域状态在 ./state.js。 */
import {
  REG, ST, TYPE, aiPick, audioTasks, cur, hiddenCloud, mergedBatch, multiMode, searchQ,
  serverEntries, serverErrs, serverHasMore, slotLastErr, slots, submitting, setServerEntries,
  setAudioTasks, setMergedBatch,
} from './state.js';
import { SLOT_DEF } from './slots.js';
import { createBand } from '../../ui/index.js';
import { createCrossCol } from './cross-col.js';

export function createStudioHistoryCards(d) {
  const {
    $, PAGE_MODE, PAGE_SIZE, addSlotFiles, blockedSlotKinds, bulkEls, clearSlot, filteredItems,
    fitComboFor, heldRoles, inputs, itemKey, loadServer, mergedItems, on, paintAi, paintCounts,
    paintPullBtn, persistInputsSoon, provById, provGroups, provLabelFor, reloadHist,
    renderInputArea, running, saveAudioTasks, setCombo, setStatus, setType, slotItems,
    slotRoom, slotTakesType, syncPromptBack, taskMulti, updateGoState, updateMode, writeLS,
  } = d;
  /* ---------- 卡片 ---------- */
  const KIND_TAG = { 图片: 'image', 视频: 'video', 音频: 'mic' };
  /* 多选状态放在这里（卡片签名的读者）：卡片重画与否靠签名，
     签名里没有「多选中 / 已勾选」这一项 → 进多选时卡片不会被重画，勾选框就不会出现。 */
  const selected = new Set();
  const taskKeyOf = it => itemKey(it);
  const cardSig = it => [it.status, it.media, it.priceText, it.error, it.mtype, it.prompt, it.promptAlt || '', it.model,
    it.tier, it.res, it.ar, it.dur, it.voice, it.format, it.ts, it.progress || 0,
    (window.AssetLocal && AssetLocal.showBadge && AssetLocal.showBadge()) ? 'B' : '-',
    (window.AssetLocal && AssetLocal.stateOf) ? AssetLocal.stateOf(it).state : '-',
    /* 收藏位：另一页收 / 拿之后回到这一页，卡片要靠它重画出「已收藏」那颗星。
       没有产物号的任务收不进收藏，这一位固定 '-'（别让 'a:平台:' 这种空身份进判断）。 */
    it.assetId ? (window.Fav && window.Fav.isEntry(Wb.favEntryOf(it)) ? 'F' : '-') : '-',
    multiMode ? 'M' : '-', (multiMode && selected.has(taskKeyOf(it))) ? 'S' : '-'].join('|');
  function mediaBox(it) {
    /* 任务态的占位牌与资产库同一份（Wb.plateHTML）：进行中 / 排队 / 失败 / 结果未知
       的底色、结构与进度条长一个样，两页不再各画一套。 */
    const plate = Wb.plateHTML({ kind: 'task', status: it.status, failMsg: it.error, progress: it.progress });
    if (plate) return plate;
    /* 卡里的图 / 视频 / 音频一律 draggable="false"：卡本身才是拖动源（拖到左栏槽位 /
       助手球 = 引用这一条）。不关掉原生媒体拖动的话，从缩略图起手会被浏览器当成
       「拖一份媒体文件」——图片还能靠自带的地址兜底，视频 / 音频则整次拖动没有
       我们的载荷，落点是空的（与资产库卡片同一条口径）。 */
    if (it.mtype === '视频' && it.media) {
      return window.Wb.playableMediaHTML(it.media, { mediaAttrs: 'draggable="false"' });
    }
    if (window.isAudioType(it.mtype) && it.media) {
      /* 与资产库同一副（Wb.audioPlateHTML）：格式名 + 时长徽标。时长优先探针缓存里的
         真实值，条目记过的（分句配音 / 背景音乐的设定时长）先垫上，探到再修正；
         都没有就先空着，bindCard 里的探针探到自动填。 */
      return Wb.audioPlateHTML({ ext: window.fileExtOf(it),
        duration: Wb.audioDur.secondsOf(it.media) || Number(it.durationSec) || Number(it.dur) || 0 });
    }
    if (it.media) return '<div class="timg">' + Wb.thumbs.mediaHTML(it.media, { type: 'image', mediaAttrs: 'loading="lazy" draggable="false" title="点一下看大图"' }) + '</div>';
    if (it.mtype) return '<div class="timg">' + icon(KIND_TAG[it.mtype] || 'image', 24) + '</div>';
    return '<div class="timg">…</div>';
  }
  /* 本机 / 云端标识：与资产库 / 收藏同一个开关（sk_media_badge），不参与筛选。
     哪边有只问 AssetLocal.stateOf（与「存回本机」范围同一份判据），
     徽标本身（文案 / class / title）只有 ui/badge-state.js 那一份。 */
  function srcBadgeOf(it) {
    const AL = window.AssetLocal;
    if (!AL || !AL.showBadge || !AL.showBadge() || !AL.stateOf) return '';
    return window.badgeHTML(AL.stateOf(it));
  }
  /* 图片产物 → 导演台画面轨这一条链路不走（2026-10 用户点名）：要把图放进导演台走资产库
     （那一页才是本机字节的真相所在），任务卡上这几颗按钮都不许接回它。 */
  function cardHTML(it) {
    const bad = Wb.isFailed(it), unc = Wb.isUncertain(it);
    const run = running(it), cxProv = run ? provById(it.provider) : null;
    const canCx = run && window.Api.canCancel(cxProv);
    const meta = [provLabelFor(it), it.model, it.tier, it.res, it.ar,
      (it.dur != null && it.dur !== '' ? it.dur + 's'
        : (window.isAudioType(it.mtype) && it.durationSec ? it.durationSec + 's' : '')),
      it.voice ? '音色 ' + it.voice : '',
      it.format ? String(it.format).toUpperCase() : '',
      it.size ? Wb.fmtSize(it.size) : '',
      it.priceText ? '费用 ' + it.priceText : '', it.usageText || ''].filter(Boolean).join(' · ');
    return Wb.taskHTML({
      mediaHTML: mediaBox(it), type: it.mtype, status: Wb.stText(it.status),
      tone: run ? 'run' : unc ? 'warn' : bad ? 'err' : 'ok',
      badgeHTML: srcBadgeOf(it), date: window.fmtWhen(it.ts), prompt: it.prompt,
      promptAlt: it.promptAlt || '', promptLang: it.promptLang || '', promptAltLang: it.promptAltLang || '',
      error: (bad || unc) && it.error ? String(it.error) : '', meta,
      actionsHTML: Wb.actsHTML(it, {
        hasMedia: !!it.media, cancel: canCx,
        cancelWhy: (run && cxProv && !canCx) ? Wb.cancelWhyNot(cxProv) : '',
        retry: (bad || unc) && !it.noResend && !!(it.prompt || it.local),
        saveLocal: !!it.keepKey,
        remove: !!(it.local && !it.localAsset), removeFile: !!(it.local && it.localAsset && it.assetId),
        /* 卡面那颗星：与资产库同一颗（公共件 Wb.favBtnHTML），插在「展开详情」之后。
           还没有产物号的任务收不进收藏（收藏项存的是产物地址），这一档不画。 */
        afterDetailHTML: it.assetId
          ? Wb.favBtnHTML(!!(window.Fav && window.Fav.isEntry(Wb.favEntryOf(it)))) : '',
      }),
      detailHTML: '',
    });
  }
  function fileNameOf(it) {
    return window.fileStamp(it.ts) + ' ' + window.fileSafe(it.prompt || it.mtype || '素材') + '.' + window.fileExtOf(it);
  }
  function bindCard(d, it) {
    const dtBtn = d.querySelector('.dt');
    /* 开 / 收走公共件 createBand（与资产库紧凑档同一份）：详情接在那一行的下面，
       一次只开一条，按钮字样与 aria-expanded 归 Wb.expand。 */
    const flip = () => band.toggle(d, it);
    d.dataset.tkey = itemKey(it);
    d._item = it;
    if (dtBtn) dtBtn.onclick = e => { e.stopPropagation(); flip(); };
    const tp = d.querySelector('.tprompt');
    if (tp) tp.onclick = e => { e.stopPropagation(); flip(); };
    /* 重画回来的卡带着 is-band 类：新画的按钮默认是「展开详情」，照类名对齐一次。 */
    window.Wb.expand.sync(d);
    const imgWrap = d.querySelector('.timg');
    /* 点画面本体进灯箱（视频 / 音频同一份公共灯箱，音频条目渲染成全屏播放器）：
       先停掉卡里那份，别跟灯箱双声道；左下角那颗才是就地播放。 */
    if (imgWrap) {
      imgWrap.onclick = () => {
        const v = imgWrap.querySelector('video');
        if (v && !v.paused) v.pause();
        openLb(it);
      };
    }
    window.Wb.bindCardPlay(imgWrap);
    const wrap = imgWrap;
    const media = wrap ? wrap.querySelector('video[data-src], video[src], img') : null;
    if (wrap && media) Wb.thumbs.bind(wrap, media, it.media || '');
    /* 音频牌时长：条目没记（设计音色 / 同步 TTS 那几路都没有）就从元数据现探一次，
       探到由公共件自动填进牌（缓存按素材身份，换页回来不用重探）。 */
    if (wrap && window.isAudioType(it.mtype) && it.media) Wb.audioDur.probe(it.media, wrap);
    d.draggable = true;
    d.addEventListener('dragstart', e => {
      /* 按钮 / 输入框上起手不算引用（与资产库同一道闸）：卡里还有「播放 / 展开 / 收藏」这些
         可点件，从它们身上拖出去只该是一次误触，不该把这一条塞进参考素材。 */
      if (e.target.closest && e.target.closest('button, a, input, textarea, select, [contenteditable]')) { e.preventDefault(); return; }
      /* 载荷的唯一出口在 web/domain/asset-ref.cjs：工作台槽位与助手认的是同一份字段。
         提示词带完整的（以前只塞了前 40 字在 name 里），任务号 / 状态 / 平台 / 时间/
         在不在本机这些条目上现成就有 —— 助手要凭它们回答「这条后来怎么样了」。 */
      const p = window.AssetRef.set(e.dataTransfer, {
        kind: 'studio', id: it.assetId || it.taskId || '',
        name: (it.prompt || it.mtype || '').slice(0, 40),
        mtype: it.mtype, type: it.mtype, assetId: it.assetId, src: it.raw || it.media, dl: it.dl,
        prompt: it.prompt, from: 'studio',
        taskId: it.taskId, genId: it.taskId, status: it.status, model: it.model,
        provider: it.provider, providerName: it.providerName, ts: it.ts, localAsset: it.localAsset,
        size: it.size, error: it.error, credits: it.credits,
        tier: it.tier, res: it.res, ar: it.ar, dur: it.dur, quality: it.quality,
      });
      if (!p) { e.preventDefault(); return; }
      d.classList.add('dragging');
    });
    d.addEventListener('dragend', () => d.classList.remove('dragging'));
    Wb.bindActs(d, it, {
      fileName: fileNameOf(it),
      dlUrl: it.dl || it.media || '',
      onDetail: flip,
      onCancel: async () => { await Wb.cancelTask(provById(it.provider), it.taskId); it.status = 'cancelled'; renderAll(); Toast.receipt('已取消'); },
      onRetry: () => retryItem(it),
      onSaveLocal: async () => {
        const t = it.srcRef;
        if (!t || !t.keepKey) { Toast.err('这一条的音频留底已经不在了，只能重新合成'); return; }
        const r = await AiGen.retrySaveTts(t.keepKey);
        Object.assign(t, { status: 'done', assetId: r.assetId, url: r.url, keepKey: '', noResend: false, error: '',
          dl: Api.assetDl(r.assetId, (t.text || 'voice').slice(0, 16) + '.' + r.format),
          format: r.format, bytes: r.bytes, localAsset: true });
        saveAudioTasks(); loadServer(1); tally.run(true); renderAll();
        Toast.receipt('已补存进本机资产库（没有再花一次平台的钱）');
      },
      onRemove: () => { setAudioTasks(audioTasks.filter(x => x !== it.srcRef)); saveAudioTasks(); renderAll(); tally.run(true); },
      onRemoveFile: () => deleteLocalAsset(it),
    });
    /* 收藏那颗星（★/☆）的接线在公共层：收 / 拿在 domain/fav.js 一份（与资产库同一个键）。 */
    Wb.bindFavBtn(d, {
      isOn: () => !!(window.Fav && window.Fav.isEntry(Wb.favEntryOf(it))),
      toggle: () => window.Fav.toggleEntry(Wb.favEntryOf(it)),
    });
    /* 多选态：点卡片就是勾选（不是打开大图）—— 与资产库同一套手感。
       勾选块是绝对定位的，卡片自己得是定位祖先（spa-studio.css 里给 .task 补了 position）。 */
    if (multiMode) {
      const on = selected.has(taskKeyOf(it));
      d.classList.toggle('picked', on);
      const pick = document.createElement('div');
      pick.className = 'pick' + (on ? ' on' : '');
      pick.textContent = on ? '✓' : '';
      pick.title = '勾选后批量下载';
      pick.tabIndex = 0;
      pick.setAttribute('role', 'checkbox');
      pick.setAttribute('aria-checked', on ? 'true' : 'false');
      pick.setAttribute('aria-label', '勾选这条（批量下载）');
      pick.onclick = e => { e.stopPropagation(); taskMulti().toggle(it); };
      pick.onkeydown = e => {
        if (e.key !== ' ' && e.key !== 'Enter') return;
        e.preventDefault(); e.stopPropagation();
        taskMulti().toggle(it);
      };
      d.appendChild(pick);
      /* 多选时点画面/点标题都是勾选，别再打开大图 */
      if (imgWrap) imgWrap.onclick = () => taskMulti().toggle(it);
      if (tp) tp.onclick = e => { e.stopPropagation(); taskMulti().toggle(it); };
    }
    return d;
  }
  function paintCard(d, it) {
    const old = d.querySelector('.timg video, .timg img');
    const oldKey = old ? (old.getAttribute('data-thumb-key') || '') : '';
    const oldCls = old ? old.className : '';
    if (old) old.remove();
    d.innerHTML = cardHTML(it);
    const now = d.querySelector('.timg video, .timg img');
    if (old && now && oldKey && now.getAttribute('data-thumb-key') === oldKey && now.className === oldCls) now.replaceWith(old);
    bindCard(d, it);
    return d;
  }
  /* 左栏已经有用户自己写的东西时，「重试」不许直接把它盖掉 —— 覆盖之前先确认。
     填回之后也不自动点生成：付费任务由用户自己那一下发起。 */
  async function confirmOverwriteDraft() {
    const hasDraft = ($('prompt').value || '').trim()
      || Object.keys(SLOT_DEF).some(k => (inputs()[k] || []).length);
    if (!hasDraft) return true;
    return !!(await window.Confirm.ask({
      title: '用这一条覆盖左栏？', danger: true, okLabel: '覆盖', cancelLabel: '先不覆盖',
      body: '会替换左栏的提示词与参数。',
    }));
  }
  async function retryItem(it) {
    if (submitting) { Toast.warn('还在提交中'); return; }
    if (!await confirmOverwriteDraft()) return;
    if (it.local) {
      const rec = it.srcRef || audioTasks.find(x => (x.localId || x.id) === it.localId);
      if (!rec) { Toast.err('这条本地记录已经不在了'); return; }
      if (rec.voiceMode === 'clone' && rec.voiceRefKey && !slotItems('audio').length) {
        const blob = await Wb.Blobs.get(rec.voiceRefKey);
        if (blob) { slotItems('audio').push({ file: blob, url: URL.createObjectURL(blob), name: rec.voiceRefName || '参考音频', type: '音频', kind: 'audio', fromLib: false }); renderInputArea(); persistInputsSoon(); }
      }
      setType('audio', true);
      $('prompt').value = rec.text || ''; $('style').value = rec.style || '';
      /* 双稿跟着回填：这条本地记录的对照稿（若有）也进草稿，重发时同样随任务归档。 */
      cur().promptAlt = rec.promptAlt || ''; cur().promptLang = rec.promptLang || ''; cur().promptAltLang = rec.promptAltLang || '';
      syncPromptBack();
      $('prompt').dispatchEvent(new Event('input', { bubbles: true }));   // 原始请求预览跟着刷新
      rec.status = 'creating'; rec.error = ''; rec.noResend = false; saveAudioTasks(); renderAll();
      setStatus('<span class="warn">已填回左栏，确认后点「生成」</span>');
      updateGoState();
      return;
    }
    const prov = provById(it.provider);
    if (!prov) { Toast.err('这家已经不在注册表里了'); return; }
    const type = it.mtype === '视频' ? 'video' : 'image';
    setType(type, true);
    const hit = ((provGroups().find(p => p.id === it.provider) || {}).models || [])
      .find(m => String(m && m.id) === String(it.model));
    if (!hit) {
      Toast.warn('型号已不在清单里，重新选一个。');
      return;
    }
    $('model').value = prov.id + '::' + hit.id;
    $('model').dispatchEvent(new Event('change'));
    $('prompt').value = it.prompt || '';
    /* 双稿跟着回填：这条任务的对照稿（若有）也进草稿，提交时同样随任务归档。 */
    cur().promptAlt = it.promptAlt || ''; cur().promptLang = it.promptLang || ''; cur().promptAltLang = it.promptAltLang || '';
    syncPromptBack();
    $('prompt').dispatchEvent(new Event('input', { bubbles: true }));   // 原始请求预览跟着刷新
    setStatus('<span class="warn">已填回左栏，确认后点「生成」</span>');
    updateGoState();
  }
  async function deleteLocalAsset(it) {
    try {
      const res = await AssetLib.remove(it);
      if (res && res.alreadyGone) Toast.warn('平台上这条已经不在了，列表已清掉');
      else Toast.receipt('已删除这条' + (it.mtype || '文件'));
    } catch (e) { Toast.err('删除失败：' + errText(e)); return; }
    setAudioTasks(audioTasks.filter(t => t.assetId !== it.assetId));
    saveAudioTasks();
    /* 先把这一条从界面上摘掉（当场看得见「删掉了」），再整栏重取一份换上；
       取砸了不动列表 —— 以前是清空再请求，网络一坏右栏就空着说「还没有历史素材」。 */
    const gone = itemKey(it);
    setServerEntries(serverEntries.filter(x => itemKey(x) !== gone));
    renderAll();
    const r = await reloadHist();
    if (r.lost) Toast.warn('重取列表没成功：上面还是删掉这一条之后的那一份');
    tally.run(true); renderAll();
  }
  const cardList = Wb.cards.create({
    box: $('result'),
    keyOf: it => itemKey(it),
    sigOf: it => cardSig(it),
    paint: (d, it) => paintCard(d, it),
    emptyHTML: () => (aiPick
      ? Wb.emptyHTML('AI 没挑到合适的历史素材')
      : hiddenCloud
        ? Wb.emptyHTML(hiddenCloud + ' 条已按设置隐藏')
        : Wb.emptyHTML('还没有历史素材')),
    /* 悬浮提示卡由 Wb.loadNote 自管（挂 body、可关闭）；这里每轮把当前 errs 递进去当驱动 */
    notesHTML: () => Wb.loadNote(serverErrs, 'histRetry', () => loadServer(1, true)),
    /* 新卡片入场：走公共的 .card-enter（时长与位移在 ui.css 里，都取令牌），
       不在 JS 里另抄一份 6px / 280ms。 */
    onNew: el => { try { el.classList.add('card-enter'); } catch (e) {} },
  });
  /* 任务卡的详情接在那一行下面（与资产库紧凑档同一份公共件）。 */
  const band = createBand({
    keyOf: it => itemKey(it),
    cardOf: k => cardList.el(k),
    hostOf: () => $('result'),
    renderDetail: (it, host) => renderDetail(it, host),
    labelOf: it => Wb.stText(it.status),
  });
  const browseList = () => filteredItems().filter(x => x.media);
  function renderAll() {
    setMergedBatch(mergedItems());
    try {
      const all = filteredItems();
      const items = pager.slice(all);
      pager.update();
      paintCounts();
      paintAi();
      cardList.paint(items);
      band.afterPaint();
      paintPullBtn();
      paintToVideoBtn();
      taskMulti().paintBar(bulkEls());
      /* 批量条上那句提示：选中的这些里有多少还没收 / 已经收着（公共件算，三页同一句）。 */
      const ftip = taskMulti().favTip();
      const tipEl = $('bulkTip');
      if (tipEl) tipEl.textContent = ftip ? ('点卡片即可勾选 · ' + ftip) : '点卡片即可勾选';
      /* 自动补存：开关开着时把这一屏「本机还没有」的条目排进镜像队列。 */
      try { window.AssetLocal && AssetLocal.offerAll(items); } catch (e) { /* 补存失败不影响列表 */ }
    } finally { setMergedBatch(null); }
  }
  const tally = Wb.tally(() => AssetLib.countAll({ reg: REG, accept: e => !!e.type, maxPages: 3 }));
  tally.onDone.push(() => { try { renderAll(); } catch (e) {} });
  const pgRow = $('stPgRow');
  if (pgRow) pgRow.innerHTML = Wb.pager.rowHTML('st', { info: '第 1 页' });
  /* 动态加载档没有翻页按钮（资产库那一档也是把整行藏起来），
     跳页那一格按「每页多少条」把第 N 页取回来并落到那一页的头一条。 */
  if (PAGE_MODE !== 'page') {
    if (pgRow) pgRow.hidden = true;
    const goto = $('gotoBtn');
    if (goto) {
      goto.textContent = '跳页';
      goto.title = '按每页 ' + PAGE_SIZE + ' 条跳页';
    }
  }
  /* 取到第 N 页：把该页之前的内容都取回来（动态加载档的「跳页」就是这一句）。
     资产库那一页用同一份语义（gotoPageInput 里算 want 再续拉）。 */
  async function fillPages(need) {
    if (!need) {
      if (!serverHasMore) return;
      await loadServer(1);
      return;
    }
    let guard = 0;
    const floor = Math.max(1, need) * PAGE_SIZE;
    while (serverHasMore && guard++ < 20 && filteredItems().length < floor) await loadServer(1);
  }
  /* 翻页 = 换一屏：翻完要回到这一屏的顶上（用户点名的那一条）。
     页码真的变没变由公共件递进来；续拉（more 档）与筛选重画都不动视口。
     宽窗里滚的是 `#result` 自己，直接归零；≤960px 那一档 CSS 把它放开成 overflow:visible、
     改由整块布局滚 —— 往一只不滚的盒子写 scrollTop 是空转（不报错，只是没人滚），
     那一档要把**结果区的顶**落到可视顶，而不是把整块布局滚回表单那一头。 */
  function scrollResultTop() {
    const box = $('result');
    if (!box) return;
    const c = Wb.viewport.host(box) || box;
    if (c === box) box.scrollTop = 0;
    else Wb.pageHead.scrollToList(c, box);
  }
  const pager = Wb.pager.create({
    mode: PAGE_MODE, pageSize: PAGE_SIZE,
    pgPrevId: 'stPgPrev', pgNextId: 'stPgNext', pgInfoId: 'stPgInfo', gotoPage: 'stGotoPage',
    items: () => filteredItems(),
    hasMore: () => serverHasMore,
    total: () => tally.value(),
    searchQ: () => searchQ,
    render: changed => {
      if (changed) scrollResultTop();
      renderAll();
    },
    fill: fillPages,
  });
  $('result').addEventListener('click', e => {
    const card = e.target.closest('.task');
    if (!card || !card._item) return;
    if (e.target.closest('.dt') || e.target.closest('.tprompt') || e.target.closest('button')) return;
    if (e.target.closest('.acts')) return;
    if (e.target.closest('video') || e.target.closest('audio')) return;
    /* 缩略图不是「展开详情」的入口：图片点开是灯箱、视频有播放 / 全屏两颗按钮 ——
       以前这里漏了 .timg，点一下预览图会同时开灯箱与展开详情。 */
    if (e.target.closest('.timg')) return;
    /* 多选时点卡片是**勾选**，不是展开详情（与资产库同一套手感） */
    if (multiMode) { taskMulti().toggle(card._item); return; }
    band.toggle(card, card._item);
  });

  /* ---------- 详情 / 灯箱 ----------
     这两个是**全局单例**（外壳里收藏 / 资产库也各 init 过一次）：哪个页面最后 init，
     配置就归谁。所以这里把配置留成一份常量，每次打开前再挂回去 —— 否则从收藏页切过来，
     详情里「平台」那一行会按收藏那份读（Studio 的条目没有 note、名字也不一样）。
     灯箱只在没初始化过时 init（它每 init 一次就往 document 上再挂一条 keydown）。 */
  const DETAIL_CFG = {
    prompt: it => it.prompt,
    status: it => it.status,
    provider: it => provById(it.provider),
    /* 已完成产物没有 taskId（那是给轮询用的），但生成任务号仍在 genId 上：
       详情的「完整提示词」要按它回源取全文，上游参数也要按它问一次。 */
    taskId: it => it.taskId || it.genId || '',
    rows: it => [
      ['平台', it.provider ? provLabelFor(it) : ''],
      ['型号', it.model],
      ['档位', it.tier], ['质量', it.quality ? AdvParams.label('quality', it.quality) : ''],
      ['分辨率', it.res], ['比例', it.ar],
      ['时长', it.dur != null && it.dur !== '' ? it.dur + ' 秒' : ''],
      ['数量', it.credits != null && it.credits !== '' ? it.credits : ''],
      ['音色', it.voice], ['格式', it.format ? String(it.format).toUpperCase() : ''],
      ['接口用量', it.usageText || ''], ['转写', it.transcript || ''],
      ['大小', it.size ? Wb.fmtSize(it.size) : ''],
      ['费用', it.priceText],
      ['错误', it.error],
      ['任务ID', it.taskId || (it.assetId ? it.assetId : '（本机记录，无任务号）')],
    ],
  };
  const LB_CFG = {
    list: browseList,
    keyOf: it => itemKey(it),
    srcOf: it => it.media || '',
    nameOf: it => fileNameOf(it),
    kindOf: it => window.mediaKindOf(it.mtype),
    info: (it, el) => [
      provLabelFor(it), it.model,
      /* 音频条目没有 dur 字段：真实时长等元数据到点（show() 里 loadedmetadata 会重算一次） */
      (it.dur != null && it.dur !== '' ? it.dur + 's'
        : (el && el.tagName === 'AUDIO' && Number.isFinite(el.duration) && el.duration > 0
          ? (Math.round(el.duration * 10) / 10) + 's' : '')),
      it.ar, it.voice ? '音色 ' + it.voice : '',
      (el && el.videoWidth) ? el.videoWidth + '×' + el.videoHeight + 'px' : '',
      Wb.mediaSize(it.media).then(n => (n ? Wb.fmtSize(n) : '')),
    ],
  };
  /* 与收藏 / 资产库 / 素材库共用同一份登记：谁在前台就用谁那一份取数规则，
     由 spa:page 在切页时装回去。以前这里是「点开一次就硬塞自己那一份」，
     切去别的页既不归还也不重装，灯箱翻的是工作台那一份 list。 */
  function openLb(it) { Wb.lightbox.open(it, browseList()); }
  function renderDetail(it, host) { Wb.detail.render(it, host); }
  if (!Wb.lightbox.cfg) Wb.lightbox.init(LB_CFG);
  Wb.lightbox.use('studio.html', { lb: LB_CFG, detail: DETAIL_CFG });

  /* ---------- 复用：把一条历史素材的提示词 + 素材填进左栏 ---------- */
  const SLOT_CANDS = { 视频: ['video', 'frame_first'], 音频: ['audio'], 图片: ['image', 'frame_first', 'frame_last'] };
  const slotCands = mtype => SLOT_CANDS[mtype === '视频' ? '视频' : (window.isAudioType(mtype) ? '音频' : '图片')] || SLOT_CANDS['图片'];
  function slotKindFor(mtype) { return slotCands(mtype).find(k => slots.some(x => x.kind === k)) || null; }
  function findModelWithSlot(kinds) {
    const arr = (Array.isArray(kinds) ? kinds : [kinds]).map(k => (SLOT_DEF[k] || {}).role).filter(Boolean);
    if (!arr.length) return null;
    for (const p of provGroups()) for (const m of (p.models || [])) if (Capabilities.specs(m).some(sp => arr.includes(sp.role))) return { p, m };
    return null;
  }
  /* 「哪一家收参考图、一次收几张」只问声明：容量从大到小，被当前已选素材互斥挡掉的那几家不算。
     换型号那一档要说得出换成哪家、能收几张，不能盲选。 */
  function bestRefModel() {
    if (!window.Capabilities || !Capabilities.rule) return null;
    const role = SLOT_DEF.image.role, held = heldRoles();
    let best = null;
    for (const p of provGroups()) for (const m of (p.models || [])) {
      if (!Capabilities.specs(m).some(sp => sp.role === role)) continue;
      if (Capabilities.blockedRoles && Capabilities.blockedRoles(m, held).has(role)) continue;
      const cb = Capabilities.comboCovering ? Capabilities.comboCovering(m, [role]) : null;
      const max = (Capabilities.rule(m, role, cb && cb.id).max) || 0;
      if (max > 0 && (!best || max > best.max)) best = { p, m, max };
    }
    return best;
  }
  async function refIntoSlot(mtype, p, o) {
    const auto = !!(o && o.autoSwitch);
    let kind = (o && o.forceKind) || slotKindFor(mtype);
    if (!kind && auto) {
      const hit = findModelWithSlot(slotCands(mtype));
      if (hit) { $('model').value = hit.p.id + '::' + hit.m.id; $('model').dispatchEvent(new Event('change')); kind = slotKindFor(mtype); }
    }
    if (!kind) return { ok: false, code: 'noslot', why: (auto ? '没有哪个型号收' + mtype + '这类素材' : '当前型号没有能接收' + mtype + '的入口') };
    const def = SLOT_DEF[kind];
    if (!slots.some(x => x.kind === kind)) {
      const fit = fitComboFor([def.role]);
      if (fit && fit.id !== cur().combo) setCombo(fit.id);
    }
    const arr = slotItems(kind), sl = slots.find(x => x.kind === kind);
    if (!sl) return { ok: false, code: 'noslot', why: '当前型号没有「' + def.label + '」这个入口（换型号或清空已选素材再试）' };
    if (blockedSlotKinds().has(kind)) return { ok: false, code: 'blocked', why: def.label + '与已选素材互斥，请先清空已选素材' };
    if (arr.length >= sl.max) return { ok: false, code: 'full', why: def.label + '已满（最多 ' + sl.max + ' 个）' };
    const src = String(p.src || '');
    const idn = p.assetId ? String(p.assetId) : '';
    if (arr.some(x => (idn ? String(x.assetId) === idn : (!!src && (x.src === src || x.url === src)))))
      return { ok: false, code: 'dup', why: '这条素材已经在「' + def.label + '」里了' };
    const name = String(p.name || '').replace(/\s+/g, ' ').trim().slice(0, 14) || mtype;
    /* 平台产物 / 本机地址直接落槽：这一步只画磁贴，字节等真正提交时再取。
       以前只有 `/asset/<id>` 走这一条，右栏卡片拖过来时 `src` 常是签名外链或
       `/getv?url=…`，于是要先下载成功才画 —— 下载一失败就“拖了没反应”。
       视频转首帧那一档仍必须先取字节，不能走这条。 */
    const directSrc = String(src || (idn && window.Api && Api.assetSrc ? Api.assetSrc(idn) : '') || '');
    /* 视频落「首帧 / 尾帧」槽：直接从地址取那一帧，**不下载整段视频**。
       地址取不了（blob: / 没有地址）才走下面「取回字节 → 本地文件」那条。 */
    if (mtype === '视频' && def.videoFrame && directSrc && !/^blob:/i.test(directSrc)) {
      const which = def.videoFrame === 'last' ? '尾' : '首';
      setStatus('正在从视频《' + name + '》取' + which + '帧…');
      try {
        const it = await Wb.vframe.fromSrc(directSrc, def.videoFrame, name);
        it.kind = kind;
        arr.push(it);
        renderInputArea(); updateMode(); updateGoState();
        persistInputsSoon();
        setStatus('<span class="ok">✓ 已取' + which + '帧作为' + def.label + '</span>');
        return { ok: true, kind, name };
      } catch (err) {
        return { ok: false, code: 'noframe', why: '取帧失败：' + err.message };
          }
    }
    const direct = !(mtype === '视频' && def.videoFrame)
      && !!directSrc && !/^blob:/i.test(directSrc);
    if (direct) {
      arr.push({ assetId: idn, url: directSrc, src: directSrc, dl: String(p.dl || ''),
        name, type: mtype, kind, fromLib: true });
      renderInputArea(); updateMode(); updateGoState();
      persistInputsSoon();
      return { ok: true, kind, name };
    }
    if (!src && !p.fileKey && !p.file) return { ok: false, code: 'nosrc', why: '这条素材取不到字节' };
    let blob = p.file || null;
    if (!blob) {
      setStatus('正在取回素材字节…');
      try {
        blob = p.fileKey ? await Fav.fileOf({ kind: 'local', fileKey: p.fileKey })
          : await AssetTransfer.blobOf(p.dl || (window.Api && Api.mediaSrc ? Api.mediaSrc(src) : src));
      } catch (err) {
        return { ok: false, code: 'nobytes', why: '取回素材失败：' + errText(err) };
          }
    }
    if (!blob || !blob.size) return { ok: false, code: 'nobytes', why: '这条素材的字节取不到了（本机文件可能已经不在了）' };
    const f = new File([blob], name + (mtype === '视频' ? '.mp4' : window.isAudioType(mtype) ? '.mp3' : '.png'),
      { type: blob.type || 'application/octet-stream' });
    const n = await addSlotFiles(kind, [f]);
    if (!n) return { ok: false, code: 'rejected', why: slotLastErr || (def.label + '没收这条素材（类型或体积不在这一栏的声明里）') };
    return { ok: true, kind, name };
  }
  /* ---------- 两栏联动：视频栏的提示词 → 图像栏 · 图像栏的产物 → 视频栏参考素材 ----------
     两件事都不新造写入格式：填提示词把三处一起写（textarea 节点 + 这一型草稿 + 盘上那份
     `studio_prompt_image`），落素材槽的唯一出口仍是 refIntoSlot（拖放那一路走 AssetRef，
     两条不许各长一份）。
     两条「送过去」都住在 pages/studio/cross-col.js —— 一份实现两个方向。 */
  const cross = createCrossCol({
    $, type: () => TYPE, st: ST, setType,
    inputs, slotDef: SLOT_DEF,
    slots: () => slots, slotItems, slotRoom, blockedSlotKinds, slotTakesType,
    clearSlot, fitComboFor, setCombo, bestRefModel, refIntoSlot,
    renderInputArea, updateMode, updateGoState, paintToVideoBtn,
    confirm: Confirm, toast: Toast, setStatus, writeLS, cur, provGroups,
  });
  $('toImageBtn').onclick = () => { cross.promptIntoImage().catch(e => setStatus('<span class="err">' + window.esc(errText(e)) + '</span>')); };
  /* 多选条上那颗：勾的图片里有才点得动（与「存回本机」同一个范围口径 —— 先勾选才有点的理由）。 */
  function paintToVideoBtn() {
    const btn = $('bulkToVideo');
    if (btn) btn.disabled = !taskMulti().selected().some(it => window.mediaKindOf(it.mtype) === 'image');
  }
  $('bulkToVideo').onclick = () => {
    cross.imagesIntoVideoRef(taskMulti().selected()).catch(e => setStatus('<span class="err">' + window.esc(errText(e)) + '</span>'));
  };
  return {
    selected, taskKeyOf, fileNameOf, cardList, renderAll, tally, fillPages, pager, refIntoSlot,
  };
}
