/* 工作台左栏整块重画与启动：boot 序列 / 草稿落盘 / 关页交接 / 清理。页面装配在 ../studio.js，跨域状态在 ./state.js。 */
import {
  REG, ST, TYPE, TYPES, TYPE_LIST, cur, pullMore, serverEntries, slots, setTypeValue, setReg,
  setSlots, setServerEntries, setPullMore,
} from './state.js';

export function createStudioBoot(d) {
  const {
    $, LIST_CACHE, PAGE_MODE, autoLoadMore, currentModel, disposers, dropClearShot,
    loadAudioTasks, loadPicks, loadServer, mention, modelSlots, pager, paintSubNote,
    persistInputsNow, poller, readLS, readTypeFromURL, refreshCaps, refreshEst, refreshPreview,
    renderAll, renderInputArea, renderModelOptions, renderParams, restoreAnnotatedSlots,
    restoreInputs, saveAudioTasks, searchFb, setStatus, setType, stopPendingTick,
    syncPromptBack, syncStyleRow, tally, updateGoState, updateMode, writeLS,
  } = d;
  /* ---------- 左栏整块重画（切类型 / 换型号之后） ----------
     这一串里每一处都可能改左栏那一列的高度（型号换了槽位就增删、参数区按声明重画、
     提示词框自己按内容长高），而左栏正文是一只滚动容器：用户在下面打字，切一次类型
     不该把视线甩回顶。要稳住的是**当下真正在滚的那一只**（宽窗是 `#leftCol` 里的 `.wb-body`，
     ≤1100px 那一档 CSS 把它放开成 overflow:visible、改由整块布局滚），所以现问 host。 */
  /* 切类型（absolute）整栏换成另一套表单：两边没有同一行可认，按像素位还；
     换型号 / 能力补画仍按锚点还（见 Wb.viewport.keep 的 opts.absolute）。 */
  function paintLeft(absolute) {
    /* P2.2：优先锚定 `.wb-body`（宽窗下真正在滚的那一只，子树只有左栏内容）；
       只有窄窗把它放开成 overflow:visible、改由外层整页滚时，才退回 host() 越级去找
       ——避免宽窗下 host() 顺着祖先一路走到页面根，_grab 把全页节点都扫一遍。 */
    const leftColEl = $('leftCol');
    const wbBodyEl = leftColEl && leftColEl.querySelector('.wb-body');
    const scroller = (wbBodyEl && Wb.viewport._scrolls(wbBodyEl)) ? wbBodyEl
      : (Wb.viewport.host(leftColEl) || leftColEl);
    Wb.viewport.keep(scroller, () => {
      renderModelOptions();
      setSlots(modelSlots());
      $('splitBtn').hidden = TYPE !== 'image';
      $('toImageBtn').hidden = TYPE !== 'video';
      /* 平台改写只在「视频 + 当前型号有 task_kind 映射」时出现（声明驱动，页面不认平台 id） */
      {
        const { prov, model } = currentModel();
        const hb = $('h3PolishBtn');
        if (hb) hb.hidden = !(TYPE === 'video' && window.PromptTools
          && PromptTools.taskKindOf(prov, model && model.id));
      }
      if (TYPE !== 'image') $('splitInline').hidden = true;
      renderParams();
      renderInputArea();
      paintSubNote();
      updateMode();
      updateGoState();
      refreshEst();
      syncStyleRow();
    }, absolute ? { absolute: true } : undefined);
  }

  /* ============================ ⑪ 启动 ============================ */
  let bootStopped = false;
  async function boot() {
    setTypeValue(readTypeFromURL() || readLS('studio_type', '') || 'video');
    if (!TYPES[TYPE]) setTypeValue('video');
    /* 批注回填要读 cur() = ST[TYPE]，必须在 TYPE 定下之后；放 runPage 顶层会在类型
       还没定时读 ST[''].inputs 抛错，整段启动中断，那才是那个 TDZ 报错的真正起点。
       留存清单先回（它是用户真实槽位的账），批注记录那条老路只补它没有的。 */
    restoreInputs();
    restoreAnnotatedSlots();
    const picks = loadPicks();
    /* 型号与提示词都按类型各备一份：型号记在 studio_pick，提示词记 studio_prompt_<type>，
       对照稿（双稿那一路）记 studio_promptalt_<type>。 */
    TYPE_LIST.forEach(t => {
      ST[t].prompt = readLS('studio_prompt_' + t, '');
      const a = readLS('studio_promptalt_' + t, null);
      ST[t].promptAlt = (a && a.alt) || ''; ST[t].promptLang = (a && a.lang) || ''; ST[t].promptAltLang = (a && a.altLang) || '';
    });
    ST[TYPE].model = picks[TYPE] || '';
    $('prompt').value = ST[TYPE].prompt;
    syncPromptBack();
    $('splitDimCustom').value = readLS('studio_split_dim_custom', '');
    setType(TYPE, false);
    /* P1.3：registry 与本机资产别名表并发等待，而不是串行——两者互不依赖。 */
    const [regResult] = await Promise.allSettled([
      Api.registry(),
      (window.AssetLocal && AssetLocal.ready) ? AssetLocal.ready() : Promise.resolve(),
    ]);
    setReg(regResult.status === 'fulfilled' ? regResult.value : { providers: [] });
    if (bootStopped) return;
    if (window.Api) Api.setRegistry(REG);
    renderModelOptions();
    /* 同资产库：别名表已经与 registry 并发等待完毕，取不到就按「本机没有」先画，回头 locate 再补。 */
    if (!serverEntries.length) {
      const cached = LIST_CACHE.read();
      if (cached.length) setServerEntries(cached);
    }
    loadAudioTasks();
    paintLeft();
    /* 全表 hydrate 退到空闲时（首屏缩略图走 bind 的按需批量取数） */
    const runStudioThumbFull = () => { Wb.thumbs.hydrate().then(n => { if (n && !bootStopped) { try { renderAll(); } catch (e) {} } }).catch(() => {}); };
    if (window.requestIdleCallback) window.requestIdleCallback(runStudioThumbFull, { timeout: 4000 }); else setTimeout(runStudioThumbFull, 1200);
    loadServer(1).then(() => { if (!bootStopped && PAGE_MODE === 'more') setTimeout(autoLoadMore, 60); })
      .catch(() => {})
      .then(() => { if (!bootStopped) tally.run(); });
    poller.kick();
    renderAll();
    pager.bindButtons();
    setPullMore(pager.bindScroll($('result')));
    /* 能力清单是**逐家到货**的（每家落定广播一次 wb:cap-ready）：先挂上补画，再发那轮 load。
       不挂的话，型号下拉与素材槽停在「能力还没回来」的那一帧 —— 整轮 load 要等最慢的那一家
       （各家并发、每家最长 25 秒），SparkCine 明明几秒就回来了，参考图槽位却一直不出，
       看起来就是「参考能力加载不出来」。素材库与导演台各自接了同一份广播，这里是工作台那一份。 */
    let capRepaintTimer = 0;
    const repaintCaps = () => {
      if (bootStopped) return;
      clearTimeout(capRepaintTimer);
      capRepaintTimer = setTimeout(() => {
        if (bootStopped) return;
        renderModelOptions();
        paintLeft();
        refreshCaps();
      }, 250);
    };
    window.addEventListener('wb:cap-ready', repaintCaps);
    disposers.push(() => { clearTimeout(capRepaintTimer); window.removeEventListener('wb:cap-ready', repaintCaps); });
    try { await Capabilities.load(REG); } catch (e) {}
    if (bootStopped) return;
    renderModelOptions();
    paintLeft();
    refreshCaps();
  }
  boot().catch(e => {
    setStatus('<span class="err">启动失败：' + window.esc(window.errText(e)) + '</span>');
    console.error('[studio] 启动失败', e);
  });

  /* 提示词按类型各存一份（落盘 250 ms 防抖；pagehide 同步补写保证不丢） */
  let promptLsTimer = 0;
  mention.bind($('prompt'));
  disposers.push(() => mention.destroy());
  $('prompt').addEventListener('input', () => {
    cur().prompt = $('prompt').value;
    mention.sync();
    syncPromptBack();
    clearTimeout(promptLsTimer);
    promptLsTimer = setTimeout(() => { promptLsTimer = 0; writeLS('studio_prompt_' + TYPE, $('prompt').value); }, 250);
  });
  /* 双稿草稿：润色 / H3 优化采用的那一版对照稿挂在提示词草稿上（主稿提交用，
     对照稿只随任务进归档、给任务卡对照显示）。手动再改提示词不清对照稿 ——
     它是随上一次「采用」一起留下的参考，不是与主稿逐字节绑定的契约。 */
  let altLsTimer = 0;
  function draftAltNow() {
    const st = cur();
    return { alt: String(st.promptAlt || ''), lang: String(st.promptLang || ''), altLang: String(st.promptAltLang || '') };
  }
  function setDraftAlt(alt) {
    const st = cur();
    const t = String(alt == null ? '' : alt).trim();
    if (t) {
      st.promptAlt = t;
      st.promptLang = TYPE === 'video' ? 'en' : 'zh';
      st.promptAltLang = TYPE === 'video' ? 'zh' : 'en';
    } else {
      st.promptAlt = ''; st.promptLang = ''; st.promptAltLang = '';
    }
    clearTimeout(altLsTimer);
    altLsTimer = setTimeout(() => {
      altLsTimer = 0;
      const a = draftAltNow();
      writeLS('studio_promptalt_' + TYPE, a.alt ? { alt: a.alt, lang: a.lang, altLang: a.altLang } : null);
    }, 250);
  }
  /* 风格 / 歌词 / 时长（音频台三件）都直接进提交体：敲一个字预览就跟着翻
     （RawRequest.schedule 自带 300 ms 防抖，不用再叠一层）。 */
  $('style').addEventListener('input', () => { cur().style = $('style').value; refreshPreview(); });
  $('lyrics').addEventListener('input', refreshPreview);
  $('audioDur').addEventListener('input', refreshPreview);
  /* 「取一位素材的音色描述」：整链在公共层 `VoiceNote.run`（走统一选择器第四个来源），
     这里只交 value / write / say 三个口子。 */
  $('stylePick').onclick = () => window.VoiceNote.run({
    value: () => $('style').value,
    write: t => { $('style').value = t; cur().style = t; updateGoState(); refreshPreview(); },
    say: setStatus,
  });
  /* 关标签 / 刷新前把这一页手上的东西交出去。统一通道是 `__spaRegister(flush, dirty)`：
     外壳在 beforeunload 上问 dirty 决定要不要拦、刷新与 __spaReload 也跑同一张表。
     `pagehide` 只留作「后台标签页被系统回收」那一趟（它不经过 beforeunload），
     两边调的是同一个 flush —— 以前是「保存只挂 pagehide、拦不拦由外壳另一套判据说」，
     于是刷新时提示词那 250 ms 里的字直接没了。 */
  const flushPage = () => {
    clearTimeout(promptLsTimer); promptLsTimer = 0;
    clearTimeout(altLsTimer); altLsTimer = 0;
    writeLS('studio_prompt_' + TYPE, $('prompt').value);
    const da = draftAltNow();
    writeLS('studio_promptalt_' + TYPE, da.alt ? { alt: da.alt, lang: da.lang, altLang: da.altLang } : null);
    persistInputsNow();                       // 参考素材清单兜底补写（防抖途中的那一份）
    saveAudioTasks();
  };
  const offSaveHook = window.__spaRegister
    ? window.__spaRegister(flushPage, () => !!promptLsTimer)
    : null;
  const onPageHide = () => flushPage();
  window.addEventListener('pagehide', onPageHide);
  disposers.push(() => window.removeEventListener('pagehide', onPageHide));
  if (offSaveHook) disposers.push(offSaveHook);
  /* 收藏在别的页 / 别的标签页变了：卡面那颗星要跟着亮 / 灭。
     重画走签名（签名里带 F 位），只动真的变了的那几张 —— 与资产库听的是同一个事件名。 */
  const onStudioFavChange = () => { try { renderAll(); } catch (e) {} };
  window.addEventListener('fav-change', onStudioFavChange);
  disposers.push(() => window.removeEventListener('fav-change', onStudioFavChange));

  /* 外壳那条通道：类型切换（Vue 组件不在 iframe 里，web/app.js 的 iframe 钩子够不着）。 */
  window.setType = (t, fromUser) => setType(t, fromUser);
  window.__studioRepaint = () => { paintLeft(); renderAll(); };

  const cleanupPage = () => {
    bootStopped = true;
    clearTimeout(promptLsTimer);
    dropClearShot();
    stopPendingTick();
    if (searchFb) searchFb.destroy();
    try { poller.stop(); } catch (e) {}
    disposers.forEach(fn => { try { fn(); } catch (e) {} });
    if (window.setType) delete window.setType;
    if (window.__studioRepaint) delete window.__studioRepaint;
  };
  return { paintLeft, draftAltNow, setDraftAlt, cleanup: cleanupPage };
}
