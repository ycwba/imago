/* 工作台右栏数据：历史合并与筛选 / 服务端列表 / 认领与轮询。页面装配在 ../studio.js，跨域状态在 ./state.js。 */
import {
  REG, aiPick, aiRank, audioTasks, filterKind, hiddenCloud, mergedBatch, searchQ,
  serverEntries, serverErrs, serverHasMore, setServerEntries, setServerHasMore, setServerErrs,
  setAudioTasks, setFilterKind, setHiddenCloud,
} from './state.js';

export function createStudioHistoryData(d) {
  const {
    $, disposers, mediaOf, pager, provById, renderAll, setStatus, tally, videoFill,
  } = d;
  /* ============================ ⑩ 右栏：这一台的生成历史 ============================ */
  const PAGE_MODE = window.pageModeOf('studio');
  const PAGE_SIZE = window.pageSizeOf('studio');
  const LIST_CACHE = AssetLib.listCache('studio_tasks_cache_v1');
  const MERGE_SERVER = (base, add) => AssetLib.mergeEntries(base, add);
  let serverCursors = {}, serverGen = 0;
  let serverChain = Promise.resolve(), serverLoading = 0;
  /* AI 搜索挑出来的那一批：集合 / 名次 / 它给的那句理由。三个字段一起由 AiFind.state 给，
     清空也走它 —— 只清一半会让列表按一句已经作废的话排序。 */
  function loadAudioTasks() {
    setAudioTasks(Wb.History.read('audio'));
    /* 刷新时还在途的不能判成「失败、可重试」：同步合成没有任务号，页面根本问不到平台那边
       到底出没出活。写成「结果未知」，重发要先过确认；只有平台明确回失败才置 failed。 */
    audioTasks.forEach(t => {
      if (Wb.stLive(t.status)) {
        t.status = 'uncertain';
        t.error = '提交时页面刷新了，先去资产库核对。';
      }
      if (t.keepKey && !(window.AiGen && AiGen.hasTtsBytes(t.keepKey))) t.keepKey = '';
    });
  }
  function saveAudioTasks() { return Wb.History.write('audio', audioTasks); }
  function priceTextOf(e) {
    const c = (window.AssetLib && AssetLib.costOf) ? AssetLib.costOf(e) : { cost: null, unit: '' };
    if (c.cost == null) return '';
    return c.unit === '元' ? '¥' + Number(c.cost).toFixed(4) : c.cost + ' ' + c.unit;
  }
  function entryToItem(e) {
    const isAsset = e.kind === 'asset';
    const aid = e.assetId || (isAsset ? (e.id || '') : '');
    const it = {
      mtype: e.type || '', provider: e.provider || '', providerName: e.providerName || '', model: e.model || '',
      status: isAsset ? 'succeeded' : (e.status || ''), kind: isAsset ? 'asset' : 'task',
      prompt: e.prompt || '',
      /* 归档索引只带前 300 字：带上这个标记，详情面板才会去 /prompts 回源取全文 */
      promptLocal: !!e.promptLocal,
      promptAlt: e.promptAlt || '', promptLang: e.promptLang || '', promptAltLang: e.promptAltLang || '',
      raw: e.src || '', media: isAsset ? mediaOf({ src: e.src }) : (e.src ? mediaOf({ src: e.src }) : ''),
      dl: e.dl || (aid ? Api.assetDl(aid) : ''),
      assetId: aid, taskId: isAsset ? '' : (e.genId || ''),
      /* 已完成产物也要留住生成任务号：详情要按它回源取**全文**提示词
         （本地归档索引只带前 300 字）、也要按它问平台拿上游参数。 */
      genId: e.genId || '',
      ts: e.ts ? new Date(e.ts).getTime() : 0,
      tier: e.tier, res: e.res, ar: e.ar, dur: e.duration, quality: e.quality, format: e.format,
      voice: e.voice, durationSec: e.duration, credits: e.credits, size: e.byteLength,
      priceText: priceTextOf(e), error: e.failMsg || '', local: false, localAsset: !!e.localAsset,
    };
    /* 轮询把一条在跑的任务升级成产物时，改动必须落回**这一条的来源条目**：
       卡片每一轮都从这里现取一个新对象，只改新对象的话下一次派生又回到「生成中」——
       表现为一张永远转圈的卡片（而平台那边早就出图了）。`_e` 只给这一条链用，不进签名、不渲染。 */
    it._e = e;
    return it;
  }
  function localAudioItem(t) {
    const lp = (window.Api && Api.prov && Api.prov(t.provider)) || null;
    return {
      mtype: '音频', provider: t.provider || '', providerName: (lp && (lp.displayName || lp.name)) || t.provider || '',
      model: t.model || '', status: t.status || 'creating', kind: t.assetId ? 'asset' : 'task',
      prompt: t.text || '', raw: t.url || '', media: t.url || '', dl: t.dl || '',
      promptAlt: t.promptAlt || '', promptLang: t.promptLang || '', promptAltLang: t.promptAltLang || '',
      assetId: t.assetId || '', taskId: '', localId: t.localId || t.id || '', ts: t.ts || 0,
      format: t.format, voice: t.voice, durationSec: t.duration, size: t.bytes,
      usageText: t.usageText || '', priceText: t.priceText || '', transcript: t.transcript || '',
      error: t.error || '', local: true, localAsset: !!t.localAsset, voiceRefKey: t.voiceRefKey, voiceMode: t.voiceMode,
      keepKey: t.keepKey || '', noResend: !!t.noResend,
      srcRef: t,
    };
  }
  const itemKey = it => Wb.taskKey(it, [it.assetId, it.taskId, it.localId]);
  const adoptBuf = [];
  /* 缓冲区只放「平台列表还没回、但本机已经提交过」的那几条：服务端一旦带上同一条，
     本地这份就退役（下面 mergedItems 里现删）。上限是兜底 —— 一家平台永远不列某条任务时，
     这里不能只增不减，否则每轮合并都扫一份越来越长的数组。 */
  const ADOPT_CAP = 200;
  function mergedItems() {
    if (mergedBatch) return mergedBatch;
    const out = [];
    const byKey = new Map();
    for (const e of serverEntries) {
      const it = entryToItem(e);
      if (!it.mtype) continue;
      out.push(it); byKey.set(itemKey(it), it);
    }
    /* 服务端这批条目露出的**全部**生成身份：任务号 + 产物号。
       占位条目手上只有任务号，而一次生成出图之后列表给的是 `kind:'asset'` 的行 ——
       任务号只留在 `genId` 上（`id` 是产物号、`taskId` 是提示词归档的问讯号），
       少认这一枚就少删一条占位：同一任务同时挂着「一张一直转圈的空白卡」与
       「一张已经出图的卡」（`mergeEntries` 还把平台那条 kind:'task' 的行收了，
       覆盖关系于是彻底断掉）。 */
    const srvIds = new Set();
    for (const e of serverEntries) for (const v of [e.id, e.genId, e.assetId]) {
      const s = String(v || ''); if (s) srvIds.add(s);
    }
    for (let i = adoptBuf.length - 1; i >= 0; i--) {
      const a = adoptBuf[i];
      const k = itemKey(a);
      const covered = byKey.has(k)
        || (a.taskId && srvIds.has(String(a.taskId)))
        || (a.assetId && srvIds.has(String(a.assetId)));
      if (covered) { adoptBuf.splice(i, 1); continue; }
      out.unshift(a); byKey.set(k, a);
    }
    if (adoptBuf.length > ADOPT_CAP) adoptBuf.splice(0, adoptBuf.length - ADOPT_CAP);
    const srvAssets = new Set(out.map(x => x.assetId).filter(Boolean));
    for (const t of audioTasks) {
      if (t.assetId && srvAssets.has(t.assetId)) {
        const hit = out.find(x => x.assetId === t.assetId);
        if (hit) { hit.usageText = hit.usageText || t.usageText || ''; hit.priceText = hit.priceText || t.priceText || '';
          hit.transcript = hit.transcript || t.transcript || ''; hit.voiceMode = hit.voiceMode || t.voiceMode || ''; hit.size = hit.size || t.bytes; }
        continue;
      }
      const it = localAudioItem(t);
      if (!byKey.has(itemKey(it))) { out.push(it); byKey.set(itemKey(it), it); }
    }
    return out;
  }
  /* 历史不按时间裁：平台取回多少就列多少（分页 / 搜索 / 类型档才是筛子）。
     以前默认只看最近 30 天、要按一下「查看全部」才放开，那一档按钮与它旁边的读数
     一起撤掉了 —— 库里本来就只有这一台机器的任务，藏掉旧的不省事，只让人以为丢了。 */
  function matched(it) {
    if (searchQ) {
      const hay = [it.prompt, it.taskId, it.assetId, it.model].join(' ').toLowerCase();
      if (!hay.includes(searchQ)) return false;
    }
    return true;
  }
  /* 一条任务归哪一档：平台声明里音频那一族有「音频」「音乐」两种写法，
     选择器与档位表只认「音频」这一个名字（isAudioType 是全站那一份读法）。 */
  const kindTabOf = it => (window.isAudioType(it.mtype) ? '音频' : it.mtype || '');
  function filteredItems() {
    const items = mergedItems()
      .filter(it => matched(it) && (filterKind === 'all' || kindTabOf(it) === filterKind)
        && !AssetLocal.hideAsCloud(it) && (!aiPick || aiPick.has(itemKey(it))));
    /* AI 挑过就按它给的名次排（跨类型的一批，时间序会把它的语义顺序打散）。 */
    return aiRank
      ? items.sort((a, b) => (aiRank.get(itemKey(a)) ?? Number.MAX_SAFE_INTEGER)
        - (aiRank.get(itemKey(b)) ?? Number.MAX_SAFE_INTEGER))
      : items.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  }
  /* 类型筛选走公共件 Wb.kindFilter（全站一份：工作台 / 收藏页 / 资产库三处共用）。
     档位表是 ui-pure.js 的 mediaKindTabs 那一副（全部 → 视频 → 图片 → 音频），四档恒在 ——
     以前这一页按「这一屏出现过的类型」现攒，音频那一档要等第一条音频到账才冒出来，
     整排跟着左右挪；顺序也不跟着数据到达顺序漂。 */
  let kindFilterApi = null;
  const kindCounts = new Map();
  function paintCounts() {
    const passable = mergedItems().filter(matched);
    const matched_ = passable.filter(it => !AssetLocal.hideAsCloud(it));
    setHiddenCloud(passable.length - matched_.length);
    const c = new Map();
    matched_.forEach(it => { const k = kindTabOf(it); if (k) c.set(k, (c.get(k) || 0) + 1); });
    kindCounts.clear();
    c.forEach((n, k) => kindCounts.set(k, n));
    kindCounts.set('all', matched_.length);
    if (!kindFilterApi) {
      kindFilterApi = Wb.kindFilter.bind($('histFilter'), {
        kinds: window.mediaKindTabs('all'),
        value: filterKind,
        count: v => Number(kindCounts.get(v) || 0),
        onPick: v => { setFilterKind(v); pager().reset(); renderAll(); },
      });
    }
    kindFilterApi.setValue(filterKind);
  }
  /* 占位卡在「列表」这一路也要解：图出得快的时候，任务还没被轮询到就先以**已完成产物**
     进了列表（adoptBuf 里那条任务随即被它顶掉），而轮询器只轮询还在跑的条目 ——
     不在这里解，那几张占位卡就永远等不到人，回来还是占位状态。 */
  function resolveFillsFromEntries(list3) {
    if (!videoFill.pendingCount()) return;
    for (const e of (list3 || [])) {
      const tid = e.genId || (e.kind !== 'asset' ? e.id : '');
      if (!tid) continue;
      videoFill.resolveByTask(tid, {
        kind: e.kind === 'asset' ? 'asset' : 'task',
        assetId: e.assetId || (e.kind === 'asset' ? e.id : '') || '',
        media: e.kind === 'asset' ? mediaOf({ src: e.src }) : '',
        status: e.status || '', error: e.failMsg || '',
      });
    }
  }
  function loadServer(morePages, noCache, stage) {
    const gen = serverGen;
    /* `stage`（整栏重取那两条路给的一份临时落点）：这一次取回来的先进 stage，界面上那一份
       一个字不动，调用方确认取成了再换上。不传就是老路径（增量并到 serverEntries 上）。
       以前刷新是 `serverEntries = []` 之后再请求 —— 网络一坏，右栏就空着显示「还没有历史素材」，
       那是假的：任务都在平台那边，只是这一次没取回来。 */
    const run = async () => {
      if (gen !== serverGen) return { ok: false, stale: true, errors: {} };
      serverLoading++;
      const list = () => (stage ? stage.entries : serverEntries);
      const putList = v => { if (stage) stage.entries = v; else setServerEntries(v); };
      try {
        const res = await AssetLib.load({
          pages: morePages || 1, reg: REG, cursors: stage ? stage.cursors : serverCursors, noCache: !!noCache,
          kinds: ['image', 'video', 'audio'],
          seen: new Set(), out: list(),
          onBatch: list2 => {
            if (gen !== serverGen) return;
            putList(MERGE_SERVER(list(), list2));
            if (!stage) { resolveFillsFromEntries(list2); renderAll(); }
          },
        });
        if (gen !== serverGen) return { ok: false, stale: true, errors: {} };
        putList(MERGE_SERVER(list(), res.entries));
        if (!stage) resolveFillsFromEntries(res.entries);
        const cursors = res.cursors, hasMore = res.hasMore, errs = res.errors || {};
        if (stage) { stage.cursors = cursors; stage.hasMore = hasMore; stage.errs = errs; }
        else { serverCursors = cursors; setServerHasMore(hasMore); setServerErrs(errs); }
        const alive = new Set(list().map(e => e.assetId || e.id).filter(Boolean));
        const before = audioTasks.length;
        setAudioTasks(audioTasks.filter(t => !t.assetId || alive.has(t.assetId)));
        if (audioTasks.length !== before) saveAudioTasks();
        if (!stage) LIST_CACHE.write(serverEntries);
        /* 明确回成败：调用方要拿它判「这次核对到底做成了没有」，不能靠 resolve 本身。 */
        const errors = stage ? errs : serverErrs;
        return { ok: !Object.keys(errors).length, stale: false, errors };
      } catch (e) {
        console.warn('[studio] 历史列表加载失败：', e);
        const msg = window.Api.errText(e);
        if (gen === serverGen) setStatus('<span class="warn">历史列表这次没取回来（' + window.esc(msg) + '），点「刷新」再试</span>');
        return { ok: false, stale: gen !== serverGen, errors: { load: msg } };
      } finally {
        serverLoading = Math.max(0, serverLoading - 1);
        if (gen === serverGen) renderAll();
      }
    };
    serverChain = serverChain.then(run, run);
    return serverChain;
  }
  /* 「整栏重取一遍」只有这一条路（右上角刷新与删掉一条之后都走它）：
     先取到临时列表，成功才换上；整体失败就留着原来那一份，并出声说这次没取回来。 */
  async function reloadHist() {
    serverGen++;
    const stage = { entries: [], cursors: {}, hasMore: true, errs: {} };
    const r = await loadServer(1, true, stage);
    const lost = !r || r.stale || !!((r.errors || {}).load);
    if (!lost) {
      setServerEntries(stage.entries); serverCursors = stage.cursors;
      setServerHasMore(stage.hasMore); setServerErrs(stage.errs);
      adoptBuf.length = 0;
      resolveFillsFromEntries(serverEntries);
      LIST_CACHE.write(serverEntries);
    }
    return { ok: !lost, lost, errors: (r && r.errors) || {} };
  }
  const busSync = Wb.busRefresh(async () => {
    serverCursors = {}; setServerHasMore(true);
    await loadServer(1, true);
    tally().run(true);
  }, 8000);
  const busOff = Wb.busOn(busSync);
  disposers.push(() => busOff());
  /* 认领新任务只有 adoptTasks 这一份：它按供应商把一批任务号合并成一次 pollMany，
     占位条目与状态升级的构造法在同一处。以前旁边还挂着一条单任务版 adoptTask（逐条各发一次
     轮询请求，占位字段整段抄了一份），三个调用点全都只调批量的那一条 —— 已删。 */
  async function adoptTasks(list2) {
    if (!list2 || !list2.length) return;
    for (const one of list2) {
      const prov = provById(one.provider) || null;
      if (!prov) continue;
      const archP = one.prompt ? '' : (Api.promptFor(prov.id, one.id) || '');
      /* 双稿：提交时带下来的对照稿在 one.extra 里（extra 展开在后、以它为准）；
         没带的那一路（外部认领）退回归档缓存现问一份。 */
      const archA = (one.extra && one.extra.promptAlt) ? null
        : (Api.promptAltFor ? Api.promptAltFor(prov.id, one.id) : null);
      upsertItem(Object.assign({
        mtype: (window.AssetLib && AssetLib.mediaOf) ? AssetLib.mediaOf(prov, {}) : '',
        provider: prov.id, status: 'queued', prompt: one.prompt || archP || '',
        promptLocal: !one.prompt && !!archP,
        promptAlt: archA ? String(archA.alt || '') : '', promptLang: archA ? String(archA.lang || '') : '',
        promptAltLang: archA ? String(archA.altLang || '') : '',
        raw: '', media: '', dl: '', assetId: '', taskId: one.id, ts: Date.now(),
        local: false, localAsset: false,
      }, one.extra || {}));
    }
    renderAll(); poller.kick();
    const byProv = new Map();
    for (const one of list2) {
      const prov = provById(one.provider) || null;
      if (!prov) continue;
      if (!byProv.has(prov)) byProv.set(prov, []);
      byProv.get(prov).push(one);
    }
    await Promise.allSettled([...byProv].map(async ([prov, ones]) => {
      const got = await Api.pollMany(prov, ones.map(x => x.id));
      let changed = false;
      for (const one of ones) {
        const p = (got.get(String(one.id)) || {}).p;
        if (!p || !p.status) continue;
        upgradeItem(prov, p, one.prompt || Api.promptFor(prov.id, one.id) || '');
        changed = true;
      }
      if (changed) renderAll();
    }));
    poller.kick();
  }
  function upgradeItem(prov, p, fallbackPrompt) {
    const it = Object.assign(itemFromPoll(prov, p), { prompt: (p.prompt || '') || fallbackPrompt || '' });
    upsertItem(it);
    videoFill.resolveByTask(it.taskId, it);
  }
  /* 产物地址被平台收走之后，轮询回来的形状是「成功、但没有地址」。
     以前这里直接把它当成已完成（kind:'asset'），于是生成了一张没有 media 的空卡，
     另一头又停在「已完成 · 正在同步列表…」不动。现在按同一把尺子（30 分钟宽限期，
     与 AssetLib 的 OUTPUT_GONE_MS 一份）判三档： */
  const OUTPUT_GONE_MS = 30 * 60 * 1000;
  function itemFromPoll(prov, p) {
    const aid = p.assetId || '';
    const hasOut = !!(aid || p.url);
    /* 平台说「做完了」：p.done 是 parseItem 的通用成功判定，status 原话是第二份证据。 */
    const succeeded = !!(p.done || p.status === 'succeeded' || p.status === 'done' || p.status === 'completed');
    /* 「完成」得先有产物可指：没有地址的那一条不算出完的产物（否则就是一张空卡）。 */
    const done = hasOut && succeeded;
    /* 有完成时刻、且早过宽限期 → 产物地址多半已被平台清掉：写「已过期」，别再骗人说在生成。
       没有完成时刻就继续等（宁可多等一轮，也不能把刚出结果的算成过期）。 */
    const doneAt = Date.parse(String(p.completed || '')) || 0;
    const stale = !hasOut && succeeded && doneAt && (Date.now() - doneAt > OUTPUT_GONE_MS);
    /* 状态：出完了照平台原话；「说完成却没地址」过了宽限期 = 已过期，还在宽限期内 = 继续等（按生成中）；
       其余状态（排队 / 在跑 / 失败）一律照平台原话 —— 别把失败说成生成中（那会让它一直轮询下去）。 */
    const status = done ? (p.status || 'done')
      : (stale ? 'expired' : (succeeded ? 'running' : (p.status || 'running')));
    /* 平台不返回提示词时用本机归档索引兜底 —— 索引里只有前 300 字。
       标上 promptLocal，详情面板才知道要回源取全文（不然「完整提示词」只到 300 字）。 */
    const archP = p.prompt ? '' : (Api.promptFor(prov.id, p.id) || '');
    /* 双稿：对照稿与两边语言随归档缓存一起补（与提示词补显示同一把尺、同一时刻就位）。 */
    const archA = Api.promptAltFor ? Api.promptAltFor(prov.id, p.id || '') : null;
    return {
      mtype: (window.AssetLib && AssetLib.mediaOf) ? AssetLib.mediaOf(prov, p) : '',
      provider: prov.id, model: p.model || '', status,
      kind: done ? 'asset' : 'task', prompt: p.prompt || archP || '',
      promptLocal: !p.prompt && !!archP,
      promptAlt: archA ? String(archA.alt || '') : '', promptLang: archA ? String(archA.lang || '') : '',
      promptAltLang: archA ? String(archA.altLang || '') : '',
      raw: p.url || '', media: done ? (aid ? Api.assetSrc(aid) : Api.mediaSrc(p.url)) : '',
      dl: aid ? Api.assetDl(aid) : (p.url ? '/fetch?url=' + encodeURIComponent(p.url) : ''),
      assetId: aid, taskId: p.id || '', ts: Date.parse(p.created || '') || (p.completed ? Date.parse(p.completed) : 0) || Date.now(),
      tier: p.tier, res: p.res, ar: p.ar, dur: p.duration, durationSec: p.duration,
      /* 进度只在接口里：带上它，卡片那张状态牌的进度条才会跟着轮询走（签名里也带上，
         否则卡片不重画、条子永远停在 0） */
      progress: Number(p.progress) || 0,
      priceText: Api.priceText(prov, p) || '', error: p.error || '', local: false, localAsset: false,
    };
  }
  function upsertItem(it) {
    if (!it || !it.taskId) return;
    const k = itemKey(it);
    /* 同一任务的两种键形状必须认成同一条：占位那一份手上只有任务号（键 `i:任务号`），
       轮询回来的那一份已经带上产物号（键 `i:产物号`）。只按键找一定找不到，
       adoptBuf 就同时留着「一条还没加载出来的」与「一条已经出图的」——
       界面看到的正是同一个任务两张卡。 */
    const i = adoptBuf.findIndex(x => itemKey(x) === k
      || (x.taskId && it.taskId && String(x.taskId) === String(it.taskId))
      || (x.assetId && it.assetId && String(x.assetId) === String(it.assetId)));
    if (i >= 0) adoptBuf[i] = Object.assign(adoptBuf[i], it);
    else adoptBuf.push(it);
  }
  const running = it => Wb.isRunning(it) && !!it.taskId;
  const missOf = new Map();
  const missAdd = it => { const k = String(it.taskId || ''); if (!k) return 0; const n = (missOf.get(k) || 0) + 1; missOf.set(k, n); return n; };
  const missClear = it => { const k = String(it.taskId || ''); if (k) missOf.delete(k); };
  const missSweep = () => { if (missOf.size < 200) return;
    const live = new Set(mergedItems().map(it => String(it.taskId || '')).filter(Boolean));
    for (const k of [...missOf.keys()]) if (!live.has(k)) missOf.delete(k); };
  /* 「投一次生成完成」在这一处只负责两件事：同一个候选不投第二遍、把这一页的行形状
     翻成公共字段。地址有没有、是不是本机导入（la_）不由这里判 —— 那是
     `AssetLocal.announce` 那一道闸，四个生产点共用（见 local.js）。 */
  function announceMirror(it) {
    if (!it || it._mirrorAnnounced) return;
    const src = String(it.media || it.raw || '');
    if (!src) return;
    it._mirrorAnnounced = true;
    window.AssetLocal.announce([{
      kind: 'asset', provider: it.provider || '', assetId: it.assetId || '', genId: it.taskId || '',
      type: it.mtype || '', format: it.format || '', status: 'done', src,
      rawSrc: /^https?:/i.test(it.raw || '') ? it.raw : '',
      dl: it.dl || '', prompt: it.prompt || '', model: it.model || '', tier: it.tier || '',
      res: it.res || '', ar: it.ar || '', duration: it.dur ?? null,
      priceText: it.priceText || '', created: it.ts ? new Date(it.ts).toISOString() : '',
    }]);
  }
  /* 轮询读到的那一版写回**来源条目**：卡片每一轮都由条目现派生一份新对象，
     只改卡片那一份副本的话，下一次派生又回到旧状态 —— 表现是「平台早就出图了，
     卡片还在转圈」。条目字段与卡片字段不同名（`src` / `genId` / `failMsg` / `duration`），
     所以映射只写这一份。 */
  function writeThroughEntry(it, upd) {
    const e = it && it._e;
    if (!e) return;
    const done = upd.kind === 'asset';
    e.kind = done ? 'asset' : 'task';
    e.status = done ? 'done' : (upd.status || e.status);
    if (upd.assetId) { e.assetId = String(upd.assetId); e.id = e.assetId; }
    if (done) e.src = e.assetId ? Api.assetSrc(e.assetId) : (upd.raw || e.src || '');
    if (upd.raw && /^https?:/i.test(String(upd.raw))) e.rawSrc = upd.raw;
    if (upd.dl) e.dl = upd.dl;
    if (!done && upd.error) e.failMsg = String(upd.error);
    for (const [k, v] of [['prompt', upd.prompt], ['model', upd.model], ['tier', upd.tier],
      ['res', upd.res], ['ar', upd.ar], ['format', upd.format], ['voice', upd.voice]]) {
      if (!e[k] && v) e[k] = v;
    }
    if (upd.dur != null && e.duration == null) e.duration = upd.dur;
  }
  async function pollOne(it) {
    const prov = provById(it.provider);
    if (!prov || !it.taskId) return;
    const hit = (await Api.pollMany(prov, [it.taskId])).get(String(it.taskId)) || {};
    if (hit.error) {
      const msg = String((hit.error && hit.error.message) || hit.error);
      const gone = hit.error && hit.error.status === 404 || /不存在|未找到|not\s*found/i.test(msg);
      const miss = missAdd(it);
      if (gone && miss >= 3) {
        /* 只写「失败 + 原因」，任务号必须留着：清掉它等于把这张卡的身份抹了 ——
           itemKey 退化成「平台+时间+提示词」那一族，与列表里同一条产物再也对不上，
           界面上就是同一任务两张卡（一张空白、一张有图）。 */
        const why = '平台上找不到这条任务（可能已被清理或过期），可重试或重新提交';
        Object.assign(it, { status: 'failed', error: why });
        writeThroughEntry(it, { kind: 'task', status: 'failed', error: why });
        missClear(it);
      }
      throw hit.error;
    }
    const p = hit.p;
    if (!p) {
      const miss = missAdd(it);
      if (miss >= 3) {
        const why = '平台这次问不到这条任务了，可重试或重新提交';
        Object.assign(it, { status: 'failed', error: why });
        writeThroughEntry(it, { kind: 'task', status: 'failed', error: why });
      }
      throw new Error('no item');
    }
    missClear(it);
    const upd = itemFromPoll(prov, p);
    Object.assign(it, upd, { taskId: it.taskId, ts: it.ts || upd.ts, local: false });
    writeThroughEntry(it, upd);
    videoFill.resolveByTask(it.taskId, upd);
    if (upd.media && !Wb.isRunning(it)) announceMirror(it);
    missSweep();
  }
  const poller = Wb.poller({
    label: '生成', interval: 4000, page: 'studio.html',
    tasks: () => mergedItems(),
    isRunning: it => running(it),
    sig: it => [it.status, it.media, it.priceText, it.error].join('|'),
    pollOne,
    onChange: () => renderAll(),
  });
  return {
    PAGE_MODE, PAGE_SIZE, LIST_CACHE, loadAudioTasks, saveAudioTasks, itemKey, mergedItems,
    filteredItems, paintCounts, loadServer, reloadHist, adoptTasks, running, poller,
  };
}
