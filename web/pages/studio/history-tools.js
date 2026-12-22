/* 工作台右栏控件：搜索与 AI 搜索 / 存回本机 / 多选批量 / 拖放进左栏。页面装配在 ../studio.js，跨域状态在 ./state.js。 */
import {
  aiAsked, aiBtnEl, aiChipHost, aiPick, aiRank, aiWhy, filterKind, multiMode, overSlot,
  pullMore, searchQ, slots, setOverSlot, setSearchQ, setFilterKind, setAiPick, setAiRank,
  setAiWhy, setAiChipHost, setAiBtnEl, setAiAsked, setMultiMode,
} from './state.js';
import { SLOT_DEF } from './slots.js';

export function createStudioHistoryTools(d) {
  const {
    $, PAGE_MODE, PAGE_SIZE, addSlotFiles, cardList, disposers, fileNameOf, fillPages,
    filteredItems, flashSlotHint, isActive, itemKey, mergedItems, on, pageEl, pager,
    refIntoSlot, reloadHist, renderAll, selected, setStatus, slotTakesType, tally, taskKeyOf,
  } = d;
  /* ---------- 右栏控件 ---------- */
  /* 搜索框 /「搜索」/ AI 搜索都由公共 Wb.filterBar 生成（.pgroup 里的那一格由它填）。
     onSearch 是输入防抖与回车/按钮共用的唯一出口；那颗按钮是公共件的 go 档。
     AI 那颗按钮与它的条件芯片是这一页的额外件（画法与文案在公共层 AiFind.btnHTML），
     以 extraHTML 插进同一格，bind 之后再捎回节点接自己的行为。 */
  const searchHost = $('searchHost');
  const searchFb = searchHost ? Wb.filterBar.bind(searchHost, {
    cls: '', chips: null, cnt: false, q: searchQ,
    placeholder: '搜索提示词 / ID',
    inputAttrs: { autocomplete: 'off', spellcheck: 'false' },
    /* 普通搜索 = 一次新的搜索：AI 挑过的那批先收回（换词就按词筛，不再叠 AI 的名次与集合）。 */
    onSearch: v => {
      setSearchQ(String(v == null ? '' : v).trim().toLowerCase());
      if (aiPick) { setAiPick(null); setAiRank(null); setAiWhy(''); }
      pager.reset();
      renderAll();
    },
    extraHTML: window.AiFind.btnHTML() + '<span data-fb="aiChip"></span>',
  }) : null;
  if (searchFb) {
    setAiBtnEl(searchFb.el.querySelector('.fb-ai'));
    if (aiBtnEl) aiBtnEl.onclick = async () => {
      setAiAsked(true);
      try { await window.AiFind.run(AI); } finally { setAiAsked(false); }
    };
    setAiChipHost(searchFb.el.querySelector('[data-fb="aiChip"]'));
    paintAi();
  }

  /* ---------- AI 搜索（公共件 AiFind，与素材库 / 收藏 / 资产库同一套） ----------
     搜索框里那句话交给文字 AI，它从这一栏已取回的历史里挑几条；挑中的集合与名次由
     AiFind.state 给，页面只把它们并进 filteredItems 的筛选与排序。 */
  function paintAi() {
    if (!aiChipHost) return;
    window.AiChip.show(aiChipHost, {
      on: !!aiPick, picked: aiPick && aiPick.size, why: aiWhy,
      clearId: 'stAiClear',
      /* 收掉 AI 结果 = 回到完整列表：框里那句原话一起清掉（留着会变成普通搜索词）。 */
      onClear: () => {
        setSearchQ('');
        if (searchFb) { searchFb.setQuery(''); searchFb.markApplied(''); }
        window.AiFind.clear(AI);
      },
    });
  }
  /* 给 AI 看的那一屏只算**现在真能看见的**（「隐藏云端任务」算上），
     最多 100 条（与收藏页同一档）。当前搜索词与类型档不传 —— 那句话本身才是需求。 */
  const aiRoster = () => mergedItems().filter(it => !AssetLocal.hideAsCloud(it)).slice(0, 100);
  const AI = {
    btn: () => aiBtnEl,
    ask: () => (searchFb ? searchFb.value() : ''),
    focus: () => { if (searchFb) searchFb.focus(); },
    emptyMsg: '还没有历史素材',
    get noneMsg() {
      const all = mergedItems().length;
      return 'AI 没找到合适的历史素材（换个说法再试）' + (all > 100 ? '；这次只看了最近 100 条' : '');
    },
    roster: aiRoster,
    field: 'keys',
    known: k => aiRoster().some(x => itemKey(x) === k),
    payload: (query, roster) => ({
      需求: query,
      历史素材: roster.map(it => ({
        ID: itemKey(it), 类型: it.mtype,
        提示词: String(it.prompt || '').slice(0, 90),
        平台: it.providerName || it.provider || '', 型号: it.model || '',
        状态: Wb.stText(it.status) || '',
        日期: it.ts ? new Date(it.ts).toISOString().slice(0, 10) : '',
      })),
    }),
    sys: '你是素材检索助手：用户会用一句话描述需求，你要从他「生成历史」清单里挑出最合适的若干条。\n'
      + '规则：\n'
      + '1. 只输出 JSON，不要任何解释、不要 markdown 代码块。格式：{"keys":["历史ID"],"summary":"一句话说明挑了什么"}\n'
      + '2. 优先级：提示词 > 类型 / 平台 / 型号 > 日期；状态失败的那几条不要挑。\n'
      + '3. 宁缺毋滥：确实没有合适的就返回空数组，不要硬凑。\n'
      + '4. summary 说清你按什么理解的需求，界面会显示给用户看。',
    apply: s => {
      setAiPick(s.pick); setAiRank(s.rank); setAiWhy(s.why);
      /* 这句话已经交给 AI 了：登记成「跑过的词」，失焦时不再当普通搜索重跑一遍。 */
      if (aiAsked && searchFb) searchFb.markApplied(searchFb.value());
    },
    onPick: () => {
      /* 原话已经翻译成号了，不再当普通词过滤（searchQ 清空，框里的字留着给用户改）；
         类型档同理 —— AI 挑的是跨类型的一批，档还锁着就看不见。 */
      setSearchQ('');
      setFilterKind('all');
      pager.reset();
    },
    done: () => { pager.reset(); renderAll(); },
    say: t => { if (t) Toast.warn(t); },
  };
  function pullScope() {
    /* 范围 = **勾选的那几条**（不是整屏）：「存回本机」是多选条里的一颗，
       它存的就是选中的那些 —— 不多选就点它等于「把这一屏都存一遍」，那不是用户的意思。
       本机 / 去重 / 去空地址的判据在 AssetLocal.pullPlan 那一份（与卡片徽标同一份）。 */
    return AssetLocal.pullPlan(
      taskMulti().selected(),
      { keyOf: e => [e.provider, e.assetId || e.id || e.genId || e.taskId].join('|') });
  }
  function paintPullBtn() {
    const btn = $('pullLocalBtn');
    if (!btn) return;
    const picked = taskMulti().selected();
    AssetLocal.pullBar(btn, pullScope(), {
      what: '产物', zone: '选中的',
      empty: picked.length ? '选中的这些本机都已经有了' : '先勾选要存回本机的产物',
    });
  }
  $('pullLocalBtn').onclick = async () => {
    const b = $('pullLocalBtn');
    const picked = taskMulti().selected();
    const todo = pullScope();
    if (!picked.length) {
      /* 守卫型那一句走 warn 档：ok/info 默认被安静档吞掉，按钮看起来就是「点了没反应」。 */
      Toast.warn('先勾选要存回本机的产物');
      return;
    }
    if (!todo.length) {
      Toast.warn('选中的这些本机都已经有了');
      return;
    }
    AssetLocal.pullStart(b);
    const r = await AssetLocal.pullMany(todo.map(e => ({
      entry: e,
      name: String(e.prompt || e.name || '这一条').slice(0, 12),
      apply: u => { e.src = u; },
    })), { onProgress: (done, total) => btnText(b, '存回本机 ' + done + ' / ' + total) });
    AssetLocal.pullEnd(b);
    paintPullBtn();
    AssetLocal.pullReceipt(r);
    if (r.ok) renderAll();
  };
  $('sync').onclick = async () => {
    const b = $('sync');
    b.disabled = true; b.innerHTML = '<span class="spin-dot"></span> 刷新中';
    try {
      const r = await reloadHist();
      tally.run(true);
      /* 取砸了不动列表也不翻回第 1 页：用户在第 5 页找东西，一次网络失败不该把他弹回开头，
         更不该让他以为那一屏的历史没了。 */
      if (r.lost) Toast.warn('历史列表这次没取回来：上面还是刷新前的那一份，点「刷新」再试');
      renderAll();
    } finally {
      b.disabled = false; b.innerHTML = icon('refresh', 13) + ' 刷新';
      if (PAGE_MODE === 'more') setTimeout(autoLoadMore, 60);
    }
  };
  /* 跳页只有这一份：点按钮与在输入框里回车走同一条路。
     more 档的 go() 只改页码不补条目，回车直接走 pager.gotoInput 会「输入框清空了、列表没动」。 */
  const gotoNow = async () => {
    if (PAGE_MODE === 'page') { pager.gotoInput('gotoPage'); return; }
    /* 动态加载档：跳页 = 按「每页多少条」把第 N 页取回来，再落到这一页的头一条。
       以前只取不落：输入 3 之后画面还停在第一条，看着像没跳（列表只是变长了）。
       落点条目由页数 × 每页条数算 —— 每页条数就是设置页那一档（PAGE_SIZE）。 */
    const n = Math.max(1, Math.floor(Number($('stGotoPage').value) || 1));
    $('stGotoPage').value = '';
    await fillPages(n);
    renderAll();
    Wb.viewport.revealPage(filteredItems().map(it => cardList.el(itemKey(it))), n, PAGE_SIZE);
  };
  $('gotoBtn').onclick = gotoNow;
  $('stGotoPage').addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    gotoNow();
  });

  /* ---------- 多选 + 批量下载（与资产库同一套公共件） ----------
     勾选框 .pick、批量条 .bulkbar、批量下载 Wb.downloadList 三样都是公共件，
     这一页只提供「哪些条目被勾中了」这一份状态（多选态在卡片那一节声明）。 */
  /* 多选：状态与操作在公共件 `Wb.multi` 里（与资产库同一份，不许各写一套）。
     这一页只提供三件事：哪几个字段算同一条、当前这一屏看得见哪些、改完之后怎么重画。
     ⚠ workbench.js 是这一页**异步补载**的（onMounted 里 await），所以实例要等它到了再拿 ——
     在 setup 里就建它会拿到 undefined（页面一开就白屏）。 */
  let multiInst = null;
  const taskMulti = () => multiInst || (multiInst = window.Wb.multi({
    sel: selected,
    keyOf: taskKeyOf,
    visible: filteredItems,
    onChange: renderAll,
    canDownload: it => !!(it.dl || it.media || it.raw),
    /* 收藏这一族：右栏也能把产物收进「我的收藏」。
       身份用**产物号**（与资产库里同一条产物是同一个收藏键，不会收两次），
       还没有字节的任务（还在跑 / 失败）收不进去 —— can 挡着。
       收 / 拿的动作在 domain/fav.js（Fav.addEntry / removeEntry）一份。 */
    fav: {
      can: it => !!(it.assetId && (it.media || it.raw || it.dl)),
      isOn: it => !!(window.Fav && window.Fav.isEntry(studioFavEntry(it))),
      add: it => { window.Fav.addEntry(studioFavEntry(it)); },
      remove: it => { window.Fav.removeEntry(studioFavEntry(it)); },
    },
    mode: {
      isOn: () => multiMode,
      set: v => {
        setMultiMode(v);
        const box = $('result');
        /* 容器上挂的是**公共**那个开关类 `.multi`（ui.css 里 `.multi .task .pick` 才把
           勾选框露出来）：以前这一页挂的是自造的 `taskMulti`，于是多选时勾选框一直是
           隐形的 —— 选没选、选了哪几条全都看不见，「存选中的」就成了盲存。 */
        if (box) box.classList.toggle('multi', v);
        const btn = $('multiBtn');
        if (btn) btn.classList.toggle('active', v);
      },
    },
  }));
  /* 批量条那几个节点（这一页是 DOM 节点，资产库是 Vue 绑定）：只给公共件一组 setter。 */
  const bulkEls = {
    show: on => { const b = $('bulkBar'); if (b) b.hidden = !on; },
    count: t => { const c = $('bulkCnt'); if (c) c.textContent = t; },
    all: t => { const a = $('bulkAll'); if (a) a.textContent = t; },
    canDown: ok => { const d = $('bulkDown'); if (d) d.disabled = !ok; },
    favAdd: ok => { const d = $('bulkFavAdd'); if (d) d.disabled = !ok; },
    favRemove: ok => { const d = $('bulkFavRemove'); if (d) d.disabled = !ok; },
  };
  /* 收藏：这一页的条目是任务，右栏那一批产物 —— 收进「我的收藏」时用**产物号**当身份，
     与资产库里那一条是同一条（同一个收藏键，不会收两次）。
     条目归一在公共层（Wb.favEntryOf）：卡面那颗星、批量那两颗、翻页与详情里的收藏读同一份字段表。 */
  function studioFavEntry(it) { return Wb.favEntryOf(it); }
  function studioBulkFavAdd() {
    const n = taskMulti().favAdd();
    if (!n) { Toast.warn('选中的这些都已经在收藏里了'); return; }
    Toast.receipt('已收藏 ' + n + ' 条');
    renderAll();
  }
  function studioBulkFavRemove() {
    const n = taskMulti().favRemove();
    if (!n) { Toast.warn('都不在收藏里'); return; }
    Toast.receipt('已取消 ' + n + ' 条收藏');
    renderAll();
  }
  async function bulkDownload() {
    const items = taskMulti().selected().filter(it => it.dl || it.media || it.raw);
    if (!items.length) { Toast.warn('选中的条目里没有可下载的产物'); return; }
    await window.Wb.downloadList(items.map(it => ({ url: it.dl || it.media || it.raw, name: fileNameOf(it) })));
  }
  $('multiBtn').onclick = () => taskMulti().setMode(!multiMode);
  $('multiExit').onclick = () => taskMulti().setMode(false);
  $('bulkClear').onclick = () => taskMulti().clear();
  $('bulkAll').onclick = () => {
    const list = filteredItems();
    if (!list.length) return;
    taskMulti().setAll();
    renderAll();
  };
  $('bulkDown').onclick = bulkDownload;
  const bulkFavAddBtn = $('bulkFavAdd');
  if (bulkFavAddBtn) bulkFavAddBtn.onclick = studioBulkFavAdd;
  const bulkFavRemoveBtn = $('bulkFavRemove');
  if (bulkFavRemoveBtn) bulkFavRemoveBtn.onclick = studioBulkFavRemove;

  /* ---------- 左右两栏可拖动（公共件 Wb.split；拖拽条 DOM 与落盘都在那一层） ----------
     这一页以前没有开它：老工作台的启动代码带着 wb2 的 body 判断，页面迁到 SPA 之后
     那个判断再也没成立过（wb2 已是死代码），于是左右栏宽度一直写死在 minmax(380px,520px)。 */
  if (window.Wb && Wb.split && Wb.split.enable) {
    /* box 必须是**本页的** .layout：文档级选择器在 KeepAlive 页面池里会命中别的页
       （导演台也有 .layout），而那边早已 _wbSplit=true → enable 直接返回 null →
       工作台既没有把手、也读不到存下来的 wb_split（用户拖出来的那一档就白存了）。 */
    const layoutEl = pageEl.value ? pageEl.value.querySelector('.layout') : null;
    const sp = layoutEl ? Wb.split.enable({
      box: layoutEl, key: 'wb_split',
      cols: [{ el: '.col-left' }, { el: '.col-right' }],
      handles: [{ left: 0, right: 1, resize: 0, varName: 'sp0', min: 380, max: 900 }],
    }) : null;
    if (sp && sp.destroy) disposers.push(() => sp.destroy());
  }

  function autoLoadMore() { if (pullMore) pullMore(); }
  /* 隐藏页不发列表请求：KeepAlive 池里切页只离屏、不 unmount，这条监听在用户
     已经离开工作台之后还活着 —— 拖一下窗口边缘就会按「滚到底自动续拉」再打一次平台列表。
     页里其余 document 级监听第一行都有 isActive()，这一条不能是漏网的那个。 */
  const onResize = () => { if (!isActive()) return; if (PAGE_MODE === 'more') setTimeout(autoLoadMore, 120); };
  window.addEventListener('resize', onResize);
  disposers.push(() => window.removeEventListener('resize', onResize));

  /* ---------- 从右栏 / 操作系统拖到左栏当参考素材 ---------- */
  function slotRowOver(on) { const b = $('promptBox'); if (b) b.classList.toggle('over', on); }
  /* 「这一次拖动要不要接」两半各只问一处：站内拖过来的卡片带自己的载荷类型；
     真·外部文件走 ui-pure.js 的 `isExternalFileDrag` —— 它把「同时带 text/html / text/uri-list」
     那种排掉（在页里拖一张图、拖一段选中内容也是 Files），否则页内拖一张卡片
     会被当成一次本地上传（收藏页就多出来过那么一条）。 */
  const dragHasPayload = e => {
    const dt = e && e.dataTransfer;
    if (!dt) return false;
    const types = Array.from(dt.types || []);
    return types.some(t => t === 'application/x-studio-ref' || t === 'application/x-asset-id')
      || window.isExternalFileDrag(e);
  };
  function markSlotOver(el) {
    if (overSlot === el) return;
    if (overSlot) overSlot.classList.remove('drop-on');
    setOverSlot(el);
    if (el) el.classList.add('drop-on');
  }
  function clearSlotOver() { if (overSlot) { overSlot.classList.remove('drop-on'); setOverSlot(null); } }
  async function dropRefMediaInto(kind, p) {
    const def = SLOT_DEF[kind];
    if (!slots.some(s => s.kind === kind)) { setStatus('<span class="err">当前型号没有「' + def.label + '」这个入口</span>'); return; }
    const mtype = p.mtype || '图片';
    if (!slotTakesType(kind, mtype)) { setStatus('<span class="err">' + def.label + '不收' + mtype + '素材</span>'); return; }
    const r = await refIntoSlot(mtype, p, { forceKind: kind });
    if (r.ok) { setStatus('<span class="ok">✓ 已把《' + window.esc(r.name || mtype) + '》加入' + def.label + '</span>'); return; }
    if (r.code === 'blocked') { flashSlotHint(r.why); return; }
    setStatus('<span class="err">' + window.esc(r.why) + '</span>');
  }
  async function dropOntoSlot(kind, dt) {
    const def = SLOT_DEF[kind];
    if (!def) return;
    if (!slots.some(s => s.kind === kind)) { setStatus('<span class="err">当前型号没有「' + def.label + '」这个入口</span>'); return; }
    const raw = dt.getData('application/x-studio-ref');
    if (raw) {
      let p = null; try { p = JSON.parse(raw); } catch (err) {}
      if (p && (p.src || p.assetId)) {
        /* 落在「不收这一型」的格子上不算错：照素材自己的类型找对的那一格。
           视频丢在参考图 / 音频丢在参考视频上都是这样 —— 用户想的是「放进来成参考」，
           不是先分清哪个格子叫什么。 */
        if (!slotTakesType(kind, p.mtype || '图片')) { await dropRefAuto(dt); return; }
        await dropRefMediaInto(kind, p); return;
      }
    }
    const aid = dt.getData('application/x-asset-id');
    if (aid) {
      const p = { mtype: '图片', assetId: aid, src: Api.assetSrc(aid), dl: Api.assetDl(aid) };
      if (!slotTakesType(kind, '图片')) { await dropRefAuto(dt); return; }
      await dropRefMediaInto(kind, p); return;
    }
    const files = [...(dt.files || [])];
    if (!files.length) return;
    /* 文件也一样：只要有一份不是这一格收的类型，就整批交给「按类型自动找格」。 */
    if (files.some(f => !fileFitsSlot(kind, f))) { await dropRefAuto(dt); return; }
    const n = await addSlotFiles(kind, files);
    if (n) setStatus('<span class="ok">✓ 已把 ' + n + ' 个文件加入' + def.label + '</span>');
  }
  function fileFitsSlot(kind, f) {
    const def = SLOT_DEF[kind] || {};
    const acc = String(def.accept || '');
    if (f.type.startsWith('video/')) return !!def.videoFrame || acc.includes('video');
    if (f.type.startsWith('audio/')) return acc.includes('audio');
    return acc.includes('image');
  }
  /* 这一份文件该落进哪一格：视频优先参考视频、其次首帧；声音只有参考音频；图片进参考图。 */
  function slotKindForFile(f) {
    const has = k => slots.some(x => x.kind === k);
    return f.type.startsWith('video/')
      ? (has('video') ? 'video' : (has('frame_first') ? 'frame_first' : null))
      : f.type.startsWith('audio/') ? (has('audio') ? 'audio' : null)
        : (has('image') ? 'image' : has('frame_first') ? 'frame_first' : (has('frame_last') ? 'frame_last' : null));
  }
  /* 没落在具体哪一格上（落在参考素材区空白处 / 提示词框）：按载荷自己的类型自动找一格。 */
  async function dropRefAuto(dt) {
    const raw = dt.getData('application/x-studio-ref');
    if (raw) {
      let p = null;
      try { p = JSON.parse(raw); } catch (err) {}
      if (p && (p.src || p.assetId)) { await dropRefMedia(p); return; }
    }
    const aid = dt.getData('application/x-asset-id');
    if (aid) {
      await dropRefMedia({ mtype: '图片', assetId: aid, src: Api.assetSrc(aid), dl: Api.assetDl(aid) });
      return;
    }
    const files = [...(dt.files || [])];
    if (!files.length) return;
    for (const f of files) {
      const want = slotKindForFile(f);
      if (!want) { setStatus('<span class="err">当前型号没有可接收该文件的入口</span>'); return; }
      await addSlotFiles(want, [f]);
    }
  }
  const areaEl = $('inputArea');
  ['dragover', 'dragenter'].forEach(ev => areaEl.addEventListener(ev, e => {
    if (!dragHasPayload(e)) return;
    const el = e.target && e.target.closest ? e.target.closest('[data-slot]') : null;
    e.preventDefault();
    e.stopPropagation();
    if (!el) { clearSlotOver(); slotRowOver(true); return; }
    slotRowOver(false);
    markSlotOver(el);
  }));
  areaEl.addEventListener('dragleave', e => {
    if (!e.relatedTarget || !areaEl.contains(e.relatedTarget)) { clearSlotOver(); slotRowOver(false); }
  });
  areaEl.addEventListener('drop', async e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-slot]') : null;
    e.preventDefault();
    e.stopPropagation();
    clearSlotOver();
    slotRowOver(false);
    if (el) await dropOntoSlot(el.dataset.slot, e.dataTransfer);
    else await dropRefAuto(e.dataTransfer);
  });
  window.addEventListener('drop', clearSlotOver);
  disposers.push(() => window.removeEventListener('drop', clearSlotOver));
  window.addEventListener('dragend', clearSlotOver);
  disposers.push(() => window.removeEventListener('dragend', clearSlotOver));
  const boxEl = $('promptBox');
  ['dragover', 'dragenter'].forEach(ev => boxEl.addEventListener(ev, e => {
    if (!dragHasPayload(e)) return;
    e.preventDefault(); slotRowOver(true);
  }));
  boxEl.addEventListener('dragleave', e => { if (!boxEl.contains(e.relatedTarget)) slotRowOver(false); });
  boxEl.addEventListener('drop', async e => {
    e.preventDefault(); e.stopPropagation(); slotRowOver(false);   // 别让外壳助手再收一遍这份拖放
    if (e.dataTransfer) await dropRefAuto(e.dataTransfer);
  });
  async function dropRefMedia(p) {
    const mtype = p.mtype || '图片';
    const r = await refIntoSlot(mtype, p);
    if (r.ok) { setStatus('<span class="ok">✓ 已把《' + (r.name || mtype) + '》加入' + SLOT_DEF[r.kind].label + '</span>'); return; }
    if (r.code === 'blocked') { flashSlotHint(r.why); return; }
    if (r.code === 'dup') { setStatus(window.esc(r.why)); return; }
    setStatus('<span class="err">' + window.esc(r.why) + (r.code === 'noslot' ? '（换型号或清空已选素材再试）' : '') + '</span>');
  }
  return {
    searchFb, paintAi, paintPullBtn, taskMulti, bulkEls, autoLoadMore, clearSlotOver,
  };
}
