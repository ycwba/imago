/* 设置页域：语音识别（ASR）与联网搜索两条通道 —— 由 settings.js 按卡片域机械拆出（纯搬移，不改逻辑与文案）。
   跨域依赖只走 createSettingsChannels(deps) 递入；后建域的函数由装配层给转发、调用时现取，
   与拆分前同一闭包里函数声明提升同义。注册表与环境密钥住 state.js。 */
import { ref, reactive, computed, nextTick } from '../../../vue.runtime.esm-browser.prod.js';
import { REG } from './state.js';

export function createSettingsChannels(deps) {
  const {
    mbOf, provEpoch, acctAll, autoServiceKid, hostKidOf, renderProv,
  } = deps;

  /* ---------- 语音识别（ASR）与联网搜索：服务端设置，模块按需加载 ----------
     这两项不进 localStorage：密钥只在代理那一边的 .data/asr.json / search.json，
     页面读回来只有 hasKey。设置页只负责画表单，查询/转写仍走 window.Asr / window.Search。 */
  const asrProvEl = ref(null);
  const searchChannelEl = ref(null);
  const asr = reactive({
    route: 'auto', language: '',
    /* 型号空着 = 用这一家声明里的默认型号（whisper-1 / glm-asr-2512 / FunAudioLLM/SenseVoiceSmall…） */
    service: { providerId: '', model: '', baseUrl: '', hasKey: false },
  });
  const asrKey = ref('');
  const asrLocal = ref(null);
  const asrBrowser = ref(null);
  const asrBusy = ref(false);
  const asrMsg = ref('');
  const asrTestText = ref('');
  const asrProvOpts = ref([]);
  const search = reactive({
    enabled: false, provider: 'auto', maxResults: 5,
    credentialSource: 'channel', model: '', baseUrl: '', hasKey: false,
  });
  const searchKey = ref('');
  const searchChannelOpts = ref([]);
  const searchBusy = ref(false);
  const searchMsg = ref('');
  const searchTestQ = ref('');
  const searchResults = ref([]);
  const searchTested = ref(false);
  const searchRead = ref(null);

  const asrLocalText = computed(() => {
    const l = asrLocal.value;
    if (!l) return '加载中…';
    if (l.available) return '可用 · ' + (l.model || '（模型）') + (l.bytes ? ' · ' + mbOf(l.bytes) : '');
    return '不可用：' + (l.why || '缺少运行包');
  });
  const asrBrowserText = computed(() => {
    const b = asrBrowser.value;
    if (!b) return '加载中…';
    if (b.complete) return '已就绪 · ' + mbOf(b.bytes || 0);
    if (!b.files || !b.files.length) return '还没下载';
    return '缺 ' + b.missing.length + ' 个文件（已有 ' + mbOf(b.bytes || 0) + '）：再跑一次浏览器内识别会接着补齐';
  });
  const searchEngineName = computed(() => {
    provEpoch.value;
    const id = String(search.provider || '');
    if (id === 'tavily') return 'Tavily';
    if (!id || id === 'auto') {
      const kid = autoServiceKid('search');
      const m = acctAll().find(x => x.keyId === kid);
      if (m) return '自动 · ' + m.name;
      /* 一家渠道都没有、但单独存了一把搜索密钥：服务端会退回 Tavily（它只认这一把）。 */
      return search.hasKey ? '自动 · Tavily' : '自动（还没有能用的搜索服务）';
    }
    const p = (REG.providers || []).find(x => x.id === id);
    return p ? p.name : id;
  });
  const searchCredText = computed(() => {
    if (search.provider === 'tavily') return search.hasKey ? '已单独存了一把 Tavily 密钥' : 'Tavily 要单独填一把搜索密钥';
    if ((!search.provider || search.provider === 'auto') && !autoServiceKid('search')) {
      return search.hasKey ? '自动 · 用单独那把 Tavily 密钥' : '还没有能用的搜索服务';
    }
    if (search.hasKey && search.credentialSource !== 'manual') {
      return '单独那把当前不用（渠道密钥生效）';
    }
    if (search.hasKey && search.credentialSource === 'manual') return '已单独存了一把搜索密钥';
    if (search.credentialSource === 'channel') return '用这家账号那把密钥：' + searchEngineName.value;
    return '还没填密钥';
  });
  /* 当前选中的搜索引擎是不是 chat 那一族（OpenRouter）：只有它需要「对话型号」这一格 */
  const searchNeedsModel = computed(() => {
    provEpoch.value;
    const id = String(search.provider || '');
    let p = null;
    if (id && id !== 'tavily' && id !== 'auto') p = (REG.providers || []).find(x => x.id === id) || null;
    else if (!id || id === 'auto') {
      const kid = autoServiceKid('search');
      p = kid ? (REG.providers || []).find(x => String(x.keyId || x.id) === kid) || null : null;
    }
    return !!(p && p.search && p.search.style === 'chat');
  });
  /* 识别这一档现在会落到谁：选了哪家就是哪家；选「自动」就是第一家声明了 asr 且接上的账号。
     型号框空着时，placeholder 用这家声明里的默认型号 —— 用户能看见「不发这一格会发什么」。 */
  const asrProvider = computed(() => {
    provEpoch.value;
    const id = String(asr.service.providerId || '');
    if (id) return (REG.providers || []).find(p => p.id === id || p.keyId === id) || null;
    /* 手填了接口地址 = 不用任何一家的声明（服务端也是这么判的），别在提示里点错名。 */
    if (String(asr.service.baseUrl || '').trim()) return null;
    const kid = autoServiceKid('asr');
    return kid ? (REG.providers || []).find(p => String(p.keyId || p.id) === kid) || null : null;
  });
  const asrModelPh = computed(() => {
    const p = asrProvider.value;
    const first = p && Array.isArray(p.models) && p.models[0] && p.models[0].id ? String(p.models[0].id) : '';
    return first || (p && p.asr && p.asr.model) || 'whisper-1';
  });
  /* 在线识别有没有落点：没有的话，本机识别卡里的「在线服务 / 自动」要说明先接一家云供应商。 */
  const asrOnlineReady = computed(() => {
    provEpoch.value;
    return !!hostKidOf('asr');
  });
  const asrProviderText = computed(() => {
    provEpoch.value;
    const p = asrProvider.value;
    if (!p) {
      if (String(asr.service.baseUrl || '').trim()) return '手填的接口地址';
      const names = (REG.providers || []).filter(x => x.kind === 'text' && x.asr)
        .map(x => x.name).slice(0, 4).join(' / ');
      return names
        ? '已声明语音识别，还没配密钥：' + names
        : '还没有一家支持语音识别的供应商';
    }
    const name = p.name + (p.custom ? '（我的）' : '');
    return asr.service.providerId ? ('在线服务走「' + name + '」') : ('自动 · 在线服务走「' + name + '」');
  });

  /* 语音识别 / 联网搜索各自的「在线服务商」候选：只列注册表里**同时**声明了
     extraCaps 与端点声明（asr / search）的那几档 —— 与能力格、服务端转发读的是同一份声明。
     手加的那一档（只有语音识别可以手加）排在最后，名字后面写清「手动声明」。
     存着的那一家即便已经不在这份清单里，也照样列出来并写明原因 —— 藏掉它的话下拉会空着，
     而请求仍在用它；用户看不出该改哪儿。 */
  function serviceProvOpts(cap, curId) {
    const seen = new Set();
    const list = [];
    (REG.providers || []).forEach(p => {
      if ((p.extraCaps || []).indexOf(cap) < 0) return;
      if (!(cap === 'asr' ? p.asr : p.search)) return;
      const kid = String(p.keyId || p.id);
      if (seen.has(kid)) return;
      seen.add(kid);
      list.push({ id: p.id, name: p.name + (p.custom ? '（我的）' : '') });
    });
    const cur = ['auto', 'tavily'].includes(String(curId || '')) ? '' : String(curId || '');
    if (cur && !list.some(x => x.id === cur)) {
      const p = (REG.providers || []).find(x => x.id === cur);
      list.unshift({ id: cur, name: (p ? p.name : cur) + '（没有注册这一档，改选一个）' });
    }
    return list;
  }
  function syncServiceProvs() {
    asrProvOpts.value = serviceProvOpts('asr', asr.service.providerId);
    searchChannelOpts.value = serviceProvOpts('search', search.provider);
    nextTick(() => {
      [asrProvEl.value, searchChannelEl.value].forEach(el => {
        if (el && window.Dropdowns) Dropdowns.sync(el);
      });
    });
  }

  /* 语音识别与联网搜索这两组的值不在 localStorage —— 它们要 POST 给代理，存 .data/asr.json
     与 .data/search.json。这两页改成自动保存之后，只有卡片里那颗「保存」会落盘，
     而页脚那句「✓ 已存本机」把没写出去的它们一起算了进去：改了渠道/型号不点保存，
     离开页面就丢。下面这一对签名只用来判断「这一组真的变了没有」，自动保存据此顺带把它们也存了。 */
  const asrSig = () => JSON.stringify([asr.route, asr.language, asr.service.providerId,
    asr.service.model, asr.service.baseUrl, String(asrKey.value || '').trim()]);
  const searchSig = () => JSON.stringify([search.enabled, search.provider, search.maxResults,
    search.credentialSource, search.model, search.baseUrl, String(searchKey.value || '').trim()]);
  let asrSavedSig = '';
  let searchSavedSig = '';
  /* 两组各自那一条在途 POST：手动按钮与页脚自动保存撞在一起时第二条等第一条（见 saveAsr / saveSearch）。 */
  let asrSaving = null;
  let searchSaving = null;

  async function loadAsr() {
    try {
      if (!window.Asr) await window.__spaLoadScript('web/domain/asr.js', () => window.Asr);
      const d = await window.Asr.settings();
      const s = d.settings || {};
      asr.route = s.route || 'auto';
      asr.language = s.language || '';
      asr.service.providerId = (s.service && s.service.providerId) || '';
      asr.service.model = (s.service && s.service.model) || '';
      asr.service.baseUrl = (s.service && s.service.baseUrl) || '';
      asr.service.hasKey = !!(s.service && s.service.hasKey);
      asrKey.value = '';
      asrLocal.value = d.local || null;
      asrMsg.value = '';
      asrSavedSig = asrSig();
    } catch (e) { asrMsg.value = '读不到语音识别设置：' + errText(e); }
    syncServiceProvs();
    /* 浏览器内模型的状态单独问（/models/status）：它不属于 asr.json，读不到也不影响上面那一组 */
    if (window.Asr && window.Asr.browserStatus) {
      window.Asr.browserStatus()
        .then(st => { asrBrowser.value = st; renderProv(); })
        .catch(() => { asrBrowser.value = null; renderProv(); });
    }
  }
  async function saveAsr() {
    /* 撞车只发一条：卡片那颗「保存」与页脚自动保存那一趟同一下撞上来时，第二条**等**第一条的结果。
       以前这里是 `if (asrBusy.value) return false` —— 手动那次明明写成功了，自动那一趟却拿到
       一个 false，回执成了「语音识别那一张卡没存进去」；同时 asrSavedSig 只在自动那一趟里推进，
       手动存完之后签名还停在旧值，下一次自动保存又把同一组值原样再 POST 一遍（多一个 .bak、
       多一次版本号）。签名现在在这一个函数里推进，两个入口共用同一份账。 */
    if (asrSaving) return asrSaving;
    if (!window.Asr) { asrMsg.value = '这一组还没加载起来：等它出来再存'; return false; }
    asrBusy.value = true; asrMsg.value = '保存中…';
    asrSaving = (async () => {
      try {
        const svc = {
          providerId: asr.service.providerId, model: asr.service.model, baseUrl: asr.service.baseUrl,
        };
        if (String(asrKey.value || '').trim()) svc.key = asrKey.value.trim();
        const d = await window.Asr.save({ route: asr.route, language: asr.language, service: svc });
        const s = d.settings || {};
        asr.service.hasKey = !!(s.service && s.service.hasKey);
        asrLocal.value = d.local || asrLocal.value;
        asrKey.value = '';
        asrSavedSig = asrSig();          // 密钥清空之后再取签名：那才是「已经落盘的那一组」的样子
        asrMsg.value = '✓ 已保存（密钥只存在代理那一边）';
        return true;
      } catch (e) { asrMsg.value = '✗ ' + errText(e); return false; }
      finally { asrBusy.value = false; asrSaving = null; }
    })();
    return asrSaving;
  }
  async function clearAsrKey(ev) {
    if (asrBusy.value || !window.Asr) return;
    /* 清掉之后只能重新填：走两下确认（Confirm.arm），点一下就删掉密钥的手感不能有 */
    if (window.Confirm && Confirm.arm(ev && ev.currentTarget, '确认清掉',
      { note: '清掉后只能重新填写；渠道与 .env 里那把不受影响。' })) return;
    asrBusy.value = true;
    try {
      const d = await window.Asr.save({ clearKey: true });
      asr.service.hasKey = !!(d.settings && d.settings.service && d.settings.service.hasKey);
      asrMsg.value = '已清掉单独存的密钥；之后按渠道 / .env 走';
    } catch (e) { asrMsg.value = '✗ ' + errText(e); }
    finally { asrBusy.value = false; }
  }
  let asrTestCtl = null;
  let asrTestJob = '';
  /* 「测试识别」在浏览器内路线下可能是几分钟（首次还要经代理下几百 MB 模型）：
     识别中再点同一颗就是不等了 —— 掐掉 worker，代理那已建出的任务补一次取消。 */
  async function cancelAsrTest() {
    const id = asrTestJob;
    asrTestJob = '';
    try { if (asrTestCtl) asrTestCtl.abort(); } catch (e) { /* 已经在收尾 */ }
    if (id) { try { await window.Asr.cancel(id); } catch (e) { /* 跑完了 / 取消不掉：状态由那一单自己报 */ } }
    asrMsg.value = '已取消识别';
  }
  async function testAsr() {
    if (asrBusy.value) { await cancelAsrTest(); return; }
    if (!window.Asr) return;
    let got = [];
    try {
      got = await window.AssetPicker.open({ types: ['音频'], multiple: false, limit: 1, title: '选一段短音频试识别' });
    } catch (e) { Toast.err('打不开素材选择：' + errText(e)); return; }
    if (!got || !got.length) return;
    const it = got[0];
    const aid = String(it.assetId || it.id || '');
    const src = it.src || Api.assetSrc(aid);
    if (!src) { Toast.err('这条资产没有可读地址'); return; }
    asrBusy.value = true; asrTestText.value = ''; asrMsg.value = '已提交，识别中…';
    const ctl = new AbortController();
    asrTestCtl = ctl;
    try {
      const r = await window.Asr.transcribe({
        src, route: asr.route, signal: ctl.signal,
        onStage: s => { if (!ctl.signal.aborted) asrMsg.value = window.Asr.stageText(s); },
      });
      asrTestJob = r.jobId || '';
      const j = await window.Asr.wait(r.jobId, t => {
        if (!ctl.signal.aborted) asrMsg.value = '识别中… ' + Math.round((t.progress || 0) * 100) + '%';
      }, { signal: ctl.signal });
      if (j.state === 'done') {
        const segs = j.segments || [];
        asrMsg.value = '✓ 识别完成（' + segs.length + ' 段）';
        asrTestText.value = segs.slice(0, 6).map(s => s.text).join('\n');
      } else {
        asrMsg.value = '✗ ' + (j.error || j.state);
      }
    } catch (e) { asrMsg.value = ctl.signal.aborted ? '已取消识别' : '✗ ' + errText(e); }
    finally { asrBusy.value = false; asrTestCtl = null; asrTestJob = ''; }
  }

  async function loadSearch() {
    try {
      if (!window.Search) await window.__spaLoadScript('web/domain/search.js', () => window.Search);
      const d = await window.Search.settings();
      const s = d.settings || {};
      search.enabled = !!s.enabled;
      search.provider = s.provider || 'auto';
      search.maxResults = Number(s.maxResults) || 5;
      search.credentialSource = s.credentialSource || 'channel';
      search.model = s.model || '';
      search.baseUrl = s.baseUrl || '';
      search.hasKey = !!s.hasKey;
      searchKey.value = '';
      searchMsg.value = '';
      searchSavedSig = searchSig();
      syncServiceProvs();
    } catch (e) { searchMsg.value = '读不到联网搜索设置：' + errText(e); }
  }
  async function saveSearch() {
    /* 与 saveAsr 同一shape：撞车只发一条，签名在这一个函数里推进（理由见那里的注释）。 */
    if (searchSaving) return searchSaving;
    if (!window.Search) { searchMsg.value = '这一组还没加载起来：等它出来再存'; return false; }
    searchBusy.value = true; searchMsg.value = '保存中…';
    searchSaving = (async () => {
      try {
        const p = {
          enabled: search.enabled, provider: search.provider, maxResults: search.maxResults,
          credentialSource: search.credentialSource,
          model: search.model, baseUrl: search.baseUrl,
        };
        if (String(searchKey.value || '').trim()) p.key = searchKey.value.trim();
        const d = await window.Search.save(p);
        search.hasKey = !!(d.settings && d.settings.hasKey);
        searchKey.value = '';
        searchSavedSig = searchSig();            // 同样：清掉密钥输入之后再取签名
        searchMsg.value = '✓ 已保存（密钥只存在代理那一边）';
        return true;
      } catch (e) { searchMsg.value = '✗ ' + errText(e); return false; }
      finally { searchBusy.value = false; searchSaving = null; }
    })();
    return searchSaving;
  }
  /* 换在线服务商：型号回到这一家的默认值（placeholder 里写着），接口地址与单独那把密钥
     都属于上一家、一并清掉（服务端 patch 里有同一道）——不清的话，上一家的地址会把
     这一家的密钥发到别人的域名上。表单本身也搬到新那家的账号卡里（能力在哪家、设置就在哪家）。 */
  function onAsrProvChange() {
    asr.service.model = '';
    asr.service.baseUrl = '';
    asr.service.hasKey = false;
    asrKey.value = '';
    asr.route = 'service';
    asrMsg.value = '换了在线服务商：上一家的接口地址 / 型号 / 单独密钥已清空';
    renderProv();
  }
  /* 语音识别路线（本机识别那张卡里）：换路线会改变「谁顶着这一档」，重画一次状态牌。 */
  function onAsrRouteChange() {
    renderProv();
  }
  function onSearchProvChange() {
    /* 换一家 = 上一家的接口地址 / 型号 / 单独密钥都作废（服务端 patch 里也有同一道）。
       留在框里的上一家地址会把这一家的密钥发到别人的域名上；界面上先把值清掉，
       免得下一次自动保存又把旧值原样发回去。 */
    search.baseUrl = '';
    search.model = '';
    search.credentialSource = 'channel';
    searchKey.value = '';
    search.hasKey = false;
    searchMsg.value = '换了搜索服务：上一家的接口地址 / 型号 / 单独密钥已清空';
    renderProv();
  }
  /* 在「用这家账号的密钥」那一档往框里打字，就是要单独用这一把 ——
     不暗示这一下，「填了却不生效」会看起来像坏了。 */
  function onSearchKeyInput() {
    if (String(searchKey.value || '').trim() && search.provider !== 'tavily') search.credentialSource = 'manual';
  }
  async function clearSearchKey(ev) {
    if (searchBusy.value || !window.Search) return;
    if (window.Confirm && Confirm.arm(ev && ev.currentTarget, '确认清掉',
      { note: '清掉后只能重新填写；渠道与 .env 里那把不受影响。' })) return;
    searchBusy.value = true;
    try {
      const d = await window.Search.save({ clearKey: true });
      search.hasKey = !!(d.settings && d.settings.hasKey);
      searchMsg.value = '已清掉单独存的搜索密钥';
    } catch (e) { searchMsg.value = '✗ ' + errText(e); }
    finally { searchBusy.value = false; }
  }
  async function testSearch() {
    if (searchBusy.value || !window.Search) return;
    const qv = String(searchTestQ.value || '').trim();
    if (!qv) { Toast.err('先填一个搜索词'); return; }
    searchBusy.value = true; searchMsg.value = '搜索中…'; searchResults.value = []; searchRead.value = null;
    try {
      const r = await window.Search.search({ query: qv, limit: search.maxResults });
      searchResults.value = (r.results || []).filter(x => /^https?:\/\//i.test(String(x.url || '')));
      searchTested.value = true;
      searchMsg.value = searchResults.value.length
        ? '✓ ' + searchResults.value.length + ' 条' + (r.cached ? '（10 分钟缓存）' : '') + ' · ' + (r.provider || '')
        : '上游没有返回结果';
    } catch (e) {
      searchTested.value = true;
      searchMsg.value = '✗ ' + errText(e);
    } finally { searchBusy.value = false; }
  }
  async function readFirstSearch() {
    if (!window.Search || !searchResults.value.length) return;
    searchMsg.value = '读网页中…';
    try {
      const p = await window.Search.read(searchResults.value[0].url);
      searchRead.value = p;
      searchMsg.value = '✓ 已读正文' + (p.truncated ? '（超过 4 万字，已截断）' : '');
    } catch (e) { searchMsg.value = '✗ ' + errText(e); }
  }

  return {
    asr, asrKey, asrLocal, asrBrowser, asrBusy, asrMsg, asrTestText, asrProvOpts, asrProvEl,
    search, searchKey, searchChannelOpts, searchChannelEl, searchBusy, searchMsg,
    searchTestQ, searchResults, searchTested, searchRead,
    asrLocalText, asrBrowserText, searchCredText, searchEngineName, searchNeedsModel,
    asrModelPh, asrProviderText, asrOnlineReady,
    syncServiceProvs, loadAsr, saveAsr, clearAsrKey, testAsr,
    loadSearch, saveSearch, onAsrProvChange, onAsrRouteChange,
    onSearchProvChange, onSearchKeyInput, clearSearchKey, testSearch, readFirstSearch,
    asrSig, searchSig, asrSavedSigOf: () => asrSavedSig, searchSavedSigOf: () => searchSavedSig,
  };
}
