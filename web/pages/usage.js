/* 用量与余额 —— 从 usage.html 迁到 Vue 3 的第二个页面。
   行为一律照旧：代理没起来 / 没配密钥 / 无余额接口三种空态各说各的，
   同一把密钥只画一张卡，账单 / 曲线 / 语音 / 文字 AI 四块读数都从原来的数据函数来；
   组件只负责「这一屏长什么样」，Dropdowns / Chips / Wb.loadNote / Net.save 仍是全站那一份实现。 */
import { ref, reactive, computed, onMounted, nextTick } from '../../vue.runtime.esm-browser.prod.js';
import { render } from '../render/usage.js';

const ROUND = v => Math.round((Number(v) || 0) * 100) / 100;

/* 平台显示名只有一份读法：注册表声明的 `displayName` / `name`（文字 AI 那几家名字里带的
   「文字 AI」是接口类型、不是厂商名，去掉它）。与 usage.html 完全一致。 */
function provLabel(p) {
  if (!p) return '';
  const t = String(p.displayName || p.name || '').trim();
  return t.replace(/\s+文字\s*AI\s*/g, ' ').trim() || t;
}
/* 账单与用量记录里只存了 provider id，按 id 现问注册表（问不到就照实显示那一个 id，不编名字） */
function kidLabel(reg, kid) {
  return provLabel((((reg && reg.providers) || [])
    .find(x => (x.keyId || x.id) === kid || x.id === kid))) || kid || '文字 AI';
}

/* 取 JSON：失败要能区分「读不到」和「内容为空」——两者都返回 null 时，
   最后界面统一显示「还没有配置任何平台的密钥」，代理没起来时会被误导 */
async function getJson(url) {
  try {
    const r = await window.Net.fetch(url, { timeout: 10000, retry: 1 });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } catch (e) {
    console.warn('[usage] 读取失败 ' + url + '：', e && e.message);
    return null;
  }
}

/* 自动配色：按平台名稳定分配（同一平台永远同色）。
   色值只在 `tokens.css` 的 `--chart-*`（唯一一份），这里现读 CSS 变量；
   读不到（没有 document / 变量被删）就退回当前文字色，绝不写死第二套十六进制。 */
const CHART_VARS = ['--chart-1', '--chart-2', '--chart-3', '--chart-4', '--chart-5', '--chart-6',
  '--chart-7', '--chart-8', '--chart-9', '--chart-10', '--chart-11', '--chart-12'];
let chartPalette = null, chartPaletteTheme = '';
function chartColors() {
  const theme = (typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme')) || 'light';
  if (chartPalette && chartPaletteTheme === theme) return chartPalette;
  let list = [];
  try {
    const cs = getComputedStyle(document.documentElement);
    list = CHART_VARS.map(v => cs.getPropertyValue(v).trim()).filter(Boolean);
  } catch { /* 读不到就退回文字色 */ }
  chartPalette = list.length ? list : ['currentColor'];
  chartPaletteTheme = theme;
  return chartPalette;
}
/* 图例上那一行只放得下十六个字：名字已经由 `provLabel` 归一，不再在这里按平台写正则 */
const shortName = p => String(p || '').slice(0, 16);

export default {
  name: 'UsageView',
  setup() {
    const rootEl = ref(null);
    const chartUnitsEl = ref(null);
    const fPlatformEl = ref(null);

    const reloading = ref(true);
    const failed = ref('');
    const upd = ref('');

    const balanceCards = ref([]);
    const balanceLoading = ref(true);
    const balanceTip = ref(null);       // null | { kind: 'proxy' | 'warn' | 'none', why? }

    const chartHtml = ref('<div class="empty">加载中…</div>');

    const voiceStat = ref(null);
    const voiceEmpty = ref('');
    const voiceModelRows = ref([]);
    const voiceRecentRows = ref([]);

    const aiLoaded = ref(false);
    const aiStat = ref(null);
    const aiPriceNote = ref('');
    const aiModelRows = ref([]);
    const aiDailyRows = ref([]);

    const bills = ref([]);
    const billMore = ref(false);
    const billErrs = ref({});
    const billErr = ref('');
    const billLoading = ref(true);
    const billDownHtml = ref('');
    const billCntText = ref('');
    const kpiRows = ref([]);
    const billRows = ref([]);
    const curBillRows = ref([]);

    const platformOptions = ref([]);
    const fPlatform = ref('');
    const fRange = ref('30');
    const fQ = ref('');

    /* ---------- 平台消费明细（声明了 endpoints.ledger 的平台账单，如拾帧） ----------
       与「账单明细」那块本机生成记录是两回事：这里读的是平台自己记的账（充值 / 扣费 / 余额）。
       字段名只读注册表 ledger 声明，页面不认平台字段。 */
    const ledProvs = ref([]);           // [{ kid, name, prov, decl }]
    const ledKid = ref('');
    const ledFrom = ref('');
    const ledTo = ref('');
    const ledLoading = ref(false);
    const ledErr = ref('');
    const ledRows = ref([]);
    const ledTotals = ref(null);
    const ledAt = ref('');

    /* 平台账单里的日期就是 YYYY-MM-DD（平台按 Asia/Shanghai 算），本地拼本月 1 日 → 今天 */
    const dayStr = t => {
      const d = new Date(t);
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    };
    function buildLedgerProvs(reg, configured) {
      const out = [], seen = new Set();
      ((reg && reg.providers) || []).forEach(p => {
        if (!(p.endpoints && p.endpoints.ledger)) return;
        const kid = p.keyId || p.id;
        if (seen.has(kid) || !configured.some(c => c.kid === kid)) return;
        seen.add(kid);
        out.push({ kid, name: provLabel(p), prov: p, decl: p.ledger || {} });
      });
      return out;
    }
    function ledRowDesc(r) {
      const d = r || {};
      return [d.type, d.model].filter(Boolean).join(' · ');
    }
    /* 表格直接吃的一份（按声明字段取好、金额带货币、正负分色） */
    const ledView = computed(() => {
      const item = (ledProvs.value || []).find(x => x.kid === ledKid.value);
      if (!item) return [];
      const d = item.decl || {}, cur = d.currency || '';
      return ledRows.value.map(r => {
        const n = Number(r[d.amountField]);
        return {
          time: String(r[d.timeField] || ''),
          desc: ledRowDesc(r),
          amt: (Number.isFinite(n) ? (n < 0 ? '' : '+') + cur + ledAmt(n) : ''),
          neg: Number.isFinite(n) && n < 0,
          bal: r[d.balanceField] != null ? cur + ledAmt(r[d.balanceField]) : '',
          title: [d.jobField && r[d.jobField], d.modelField && r[d.modelField]]
            .filter(Boolean).join(' · ') || '',
        };
      });
    });
    const ledTotalsText = computed(() => {
      const t = ledTotals.value;
      const item = (ledProvs.value || []).find(x => x.kid === ledKid.value);
      const tot = (item && item.decl && item.decl.totals) || null;
      if (!t || !tot) return '';
      const cur = (item && item.decl && item.decl.currency) || '';
      const parts = [];
      if (tot.spent && t[tot.spent] != null) parts.push('支出 ' + cur + ledAmt(t[tot.spent]));
      if (tot.added && t[tot.added] != null) parts.push('充值 ' + cur + ledAmt(t[tot.added]));
      return parts.join(' · ');
    });
    const ledAmt = v => {
      const n = Number(v);
      return Number.isFinite(n) ? (Math.round(n * 1000) / 1000).toString() : '';
    };
    let ledSeq = 0;
    async function loadLedger() {
      const seq = ++ledSeq;
      const item = (ledProvs.value || []).find(x => x.kid === ledKid.value) || null;
      ledRows.value = []; ledTotals.value = null; ledErr.value = ''; ledAt.value = '';
      if (!item) return;
      const from = ledFrom.value.trim(), to = ledTo.value.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
        ledErr.value = '日期写成 YYYY-MM-DD 再查'; return;
      }
      if (from > to) { ledErr.value = '起始日期晚于结束，先改回来再查'; return; }
      ledLoading.value = true;
      try {
        const d = await window.Api.request(item.prov, 'ledger', { query: 'from=' + from + '&to=' + to });
        if (seq !== ledSeq) return;   // 换了平台/日期：旧响应不许盖新查询
        const rows = (d && item.decl.dataField && d[item.decl.dataField]) || (Array.isArray(d) ? d : []);
        ledRows.value = Array.isArray(rows) ? rows : [];
        ledTotals.value = (d && d.totals) || null;
        ledAt.value = window.fmtHMS(Date.now());
      } catch (e) {
        if (seq === ledSeq) ledErr.value = window.errText(e, '读取失败');
      } finally { if (seq === ledSeq) ledLoading.value = false; }
    }
    function onLedKidChange(e) { ledKid.value = e.target.value; loadLedger(); }
    function onLedFrom(e) { ledFrom.value = e.target.value; }
    function onLedTo(e) { ledTo.value = e.target.value; }
    /* 平台自己的表格导出（&format=csv）：拿原文落一个文件，不按本地行重拼 */
    async function exportLedger() {
      const item = (ledProvs.value || []).find(x => x.kid === ledKid.value) || null;
      if (!item || ledErr.value) return;
      const from = ledFrom.value, to = ledTo.value, name = item.name;
      try {
        const r = await window.Net.fetch(window.Api.url(item.prov, 'ledger')
          + '?from=' + from + '&to=' + to + '&format=csv', { timeout: 20000 });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const text = await r.text();
        const blob = new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' });
        window.Net.save(blob, name + '消费明细-' + from + '_' + to + '.csv');
        window.Toast.receipt('已导出平台消费明细');
      } catch (e) { window.Toast.warn('导出失败：' + window.errText(e, '读取失败')); }
    }

    let REG = null;
    let envStatus = null;               // /env-status 的结果：null = 读不到（代理没起来）
    let chartUnit = 'all';              // all | 积分 | 元
    const colorCache = new Map();
    let colorIdx = 0;

    /* ---------- 文字 AI 用量只有这一份读取入口 ---------- */
    function readUsage() { return window.TextAI.readUsageLog(); }

    /* ---------- 平台归并：判据只认注册表（同一家的生图 / 视频算同一个） ---------- */
    function apiOf(name, provider) {
      const p = ((REG && REG.providers) || []).find(x =>
        (provider && (x.id === provider || x.keyId === provider)) || x.keyId === name || x.id === name);
      if (p) return provLabel(p) || p.keyId || p.id || String(name || '').trim() || '其它';
      const raw = String(name || '').trim();
      if (!raw) return '其它';
      return raw.replace(/^文字\s*AI（(.+)）$/, '$1').replace(/^AI 生成\s*·\s*/, '')
        .replace(/[\s·:：-]*(生图|视频|图片|音频|音乐)$/, '').trim() || raw;
    }

    function colorOf(name) {
      const hit = colorCache.get(name);
      if (hit) return hit;
      const colors = chartColors();
      const c = colors[colorIdx++ % colors.length];
      colorCache.set(name, c);
      return c;
    }

    /* ---------- 已配置的平台（判据只有一份：`Api.provUsable`） ---------- */
    async function loadConfigured(reg) {
      const env = await window.Api.envStatus();
      envStatus = window.Api.envKnown() ? env : null;   // null = 读不到，{} = 读到了但没配密钥
      const list = [];
      for (const prov of ((reg && reg.providers) || [])) {
        if (!window.Api.provUsable(prov, env)) continue;
        const kid = prov.keyId || prov.id;
        /* 只补「密钥从哪来」那一句：custom 而两把都没有的也在用（刚添加完总得看得见） */
        const local = String(window.LS.get('sk_key_' + kid) || '').trim() !== '';
        const hasEnv = !!((env || {})[kid] && (env || {})[kid].hasEnv);
        list.push({ prov, kid, source: local ? '页面密钥' : hasEnv ? '服务端环境密钥' : '自己添加的' });
      }
      return list;
    }

    /* ---------- 余额 ----------
       同一密钥的平台只查一次，展示名用 displayName（不分开统计） */
    let balSeq = 0;
    async function loadBalances(reg, configured) {
      const seq = ++balSeq;
      const mine = () => seq === balSeq;
      const has = kid => configured.some(c => c.kid === kid);
      /* 「这一家列在用、但两把密钥都没有」= 刚添加完的自定义条目：别真去打一趟必然失败的接口 */
      const noKey = kid => (configured.find(c => c.kid === kid) || {}).source === '自己添加的';
      const jobs = [];
      if (window.Api) window.Api.setRegistry(reg);

      /* 供应商卡片改成「先出现（查询中占位）再更新内容」——不再等 Promise.all(jobs) 跑完
         才一次性整批放出来，跟账单/AI 统计那条 onBatch 流式渲染是同一个思路。pushOrUpdate
         既管「同一把密钥只留一张卡」的合并规则（原来在 Promise.all 之后那段收尾逐一对应），
         也管「卡片已经在 balanceCards.value 这个响应式数组里就原地更新属性（触发重渲染），
         不在就新增一张（立刻可见）」。 */
      const lead = t => String(t || '').split('：')[0];
      const hasHint = t => String(t || '').includes('用的是：');
      function pushOrUpdate(card) {
        if (!mine()) return;   // 上一轮的迟到结果不许并进这一轮的卡片
        const k = card.kid || card.name;
        const arr = balanceCards.value;
        const idx = arr.findIndex(c => (c.kid || c.name) === k);
        if (idx < 0) { arr.push(card); return; }
        const prev = arr[idx];
        /* 占位卡（val 还是「…」）被第一次真实结果替换：整张覆盖，不跟「查询中…」那句合并——
           否则会出现「431 积分 查询中… · 冻结 0 · ACTIVE」这种占位文案粘在真实结果前面的
           怪状态（这正是本轮要修的 bug：曾经在真实浏览器里截图看到过）。只有当两条路径都已经
           各自拿到真实结果时，才走下面的合并去重逻辑。 */
        if (prev.val === '…') { Object.assign(prev, card); return; }
        if (prev.val === '—' && card.val !== '—' && card.val !== '…') { prev.val = card.val; prev.unit = card.unit; }
        if (!prev.model && card.model) prev.model = card.model;
        /* 同一次失败会被两条路各报一遍：冒号前那段（失败类别）一样就当成同一次失败，只留带得动的那条。 */
        if (card.ex && lead(prev.ex) && lead(prev.ex) === lead(card.ex)) {
          if (hasHint(card.ex) || (!hasHint(prev.ex) && card.ex.length > prev.ex.length)) prev.ex = card.ex;
        } else {
          for (const s of String(card.ex || '').split(' · ')) {
            if (s && !prev.ex.split(' · ').includes(s)) prev.ex = prev.ex ? prev.ex + ' · ' + s : s;
          }
        }
      }

      balanceLoading.value = false;
      balanceTip.value = null;
      balanceCards.value = [];   // 先清空再逐张填，避免切平台/刷新重入时残留上一轮的卡

      const genProvs = [];
      ((reg && reg.providers) || []).forEach(p => {
        if (!p.endpoints || !p.endpoints.credits) return;
        const kid = p.keyId || p.id;
        if (genProvs.some(x => (x.keyId || x.id) === kid)) return;
        genProvs.push(p);
      });
      genProvs.forEach(p => {
        const kid = p.keyId || p.id;
        if (!has(kid)) return;
        const name = provLabel(p);
        const ic = p.kind === 'video' ? window.icon('video', 15) : (p.kind === 'image' ? window.icon('film', 15) : window.icon('coin', 15));
        if (noKey(kid)) { pushOrUpdate({ kid, ic, name, unit: '', val: '—', ex: '还没填密钥' }); return; }
        pushOrUpdate({ kid, ic, name, unit: '', val: '…', ex: '查询中…' });
        jobs.push((async () => {
          try {
            const raw = await window.Api.request(p, 'credits');
            const b = window.Api.balance(p, raw);
            if (!b.ok) { pushOrUpdate({ kid, ic, name, unit: '', val: '—', ex: b.err || '读取失败' }); return; }
            /* 单位跟着 balance 返回的 unit 走；数字怎么报（积分千分位 / 金额 ¥ 两位）
               只在 Api.balNum 一处定，卡片这里不再自己写第二套分支。 */
            const val = window.Api.balNum(b.available, b.unit);
            const ex = [b.frozen ? ('冻结 ' + window.Api.balNum(b.frozen, b.unit)) : '', b.note].filter(Boolean).join(' · ');
            pushOrUpdate({ kid, ic, name, unit: b.unit, val, ex });
          } catch (e) { pushOrUpdate({ kid, ic, name, unit: '', val: '—', ex: '查询失败：' + e.message }); }
        })());
      });

      // 文字 AI：已配置的每个平台都单独查余额（展示名现读注册表）
      const textProvs = configured.filter(c => c.prov.kind === 'text');
      textProvs.forEach(c => {
        const label = provLabel(c.prov) || c.kid;
        if (noKey(c.kid)) { pushOrUpdate({ kid: c.kid, ic: window.icon('brain', 15), name: label, unit: '', val: '—', ex: '还没填密钥' }); return; }
        const model = window.TextAI.model(c.prov);
        pushOrUpdate({ kid: c.kid, ic: window.icon('brain', 15), name: label, model, unit: '', val: '…', ex: '查询中…' });
        jobs.push((async () => {
          const r = await window.TextAI.fetchBalance(reg, c.prov);
          /* 型号不塞进卡片标题：标题只放平台名，型号作为一条说明（model） */
          if (r.ok) {
            pushOrUpdate({ kid: c.kid, ic: window.icon('brain', 15), name: label, model, unit: r.currency || 'CNY',
              val: (r.currency === 'CNY' || !r.currency ? '¥' : '') + Number(r.amount).toFixed(2),
              ex: [r.extra, c.source, r.available === false ? '不可用' : ''].filter(Boolean).join(' · ') });
          } else if (r.unsupported) {
            pushOrUpdate({ kid: c.kid, ic: window.icon('brain', 15), name: label, model, unit: '', val: '无余额接口', ex: c.source });
          } else {
            pushOrUpdate({ kid: c.kid, ic: window.icon('brain', 15), name: label, model, unit: '', val: '—', ex: '查询失败：' + r.reason });
          }
        })());
      });

      // 没有余额接口的家也照实画一张卡，不能静默跳过——这些不用等网络，直接画。
      {
        const taken = new Set(balanceCards.value.map(c => c.kid));
        ((reg && reg.providers) || []).forEach(p => {
          if (p.endpoints && p.endpoints.credits) return;
          const kid = p.keyId || p.id;
          if (!kid || !has(kid) || taken.has(kid)) return;
          taken.add(kid);
          pushOrUpdate({ kid, ic: window.icon('coin', 15), name: p.displayName || p.name || kid, unit: '', val: '无余额接口',
            ex: p.site ? '到 ' + p.site + ' 的账户页查' : '' });
        });
      }

      /* 一家都没有（没配置任何平台）这件事在同步建卡这一步就能确定，不用等网络结果 */
      if (!balanceCards.value.length) {
        // 区分三种情况，别把「读不到配置」说成「没配密钥」
        const envOk = envStatus !== null;
        balanceTip.value = envOk ? { kind: 'none' } : { kind: 'warn' };
      }

      await Promise.all(jobs);
      return balanceCards.value.length;
    }

    /* ---------- 账单 ---------- */
    /* P5.2：本地文字 AI 用量条目 → 账单行，供流式渲染与最终整份计算共用。 */
    function usageRowOf(u) {
      const pt = u.pt || 0, ct = u.ct || 0;
      const desc = `${pt.toLocaleString()} 输入 + ${ct.toLocaleString()} 输出 tokens`;
      return {
        ts: u.at, platform: kidLabel(REG, u.prov), genId: '',
        what: u.model || 'chat',
        desc,
        descShort: String(desc).slice(0, 60),
        genShort: '',
        status: 'succeeded',
        tokens: pt + ct,          // 文字 AI 只统计 tokens，不算金额
        cost: null, unit: '',
      };
    }
    /* P5.2：平台返回的原始条目 → 账单行的转换单拎出来，`loadBills` 的 onBatch 流式渐进渲染
       与最终整份覆盖都走同一份转换，不会出现「流式那段」与「最终那段」各自一套、彼此不一致。 */
    function entryToRow(e) {
      const c = window.AssetLib.costOf(e);
      const isVoice = window.isAudioType(e.type);
      const desc = [e.prompt || '', e.tier ? e.tier : '', e.res || '',
        e.voice ? '音色 ' + e.voice : '',
        e.chars ? e.chars + ' 字' : '',
        e.tokens ? e.tokens + ' tokens' : '',
        e.duration ? e.duration + 's' : '', e.format ? String(e.format).toUpperCase() : ''].filter(Boolean).join(' · ');
      return {
        ts: window.AssetLib.tsMs(e.ts), platform: e.providerName || e.provider || '—', provider: e.provider || '', genId: e.genId || e.id || '',
        what: (e.type || '素材') + (e.model ? ' · ' + e.model : '') + (isVoice && e.voice ? ' · ' + e.voice : ''),
        isVoice, chars: e.chars || null, tokens: e.tokens || null, duration: e.duration || null,
        desc,
        descShort: String(desc).slice(0, 60),
        genShort: String(e.genId || e.id || '').slice(0, 8),
        status: e.gstatus || (e.status === 'done' ? 'succeeded' : e.status || ''),
        cost: c.cost, unit: c.unit,
      };
    }
    async function loadBills(seq) {
      const out = [];
      billMore.value = false; billErrs.value = {}; billErr.value = '';
      try {
        upd.value = '加载中…';
        /* 只拉最近 2 页（每平台各 100 条）；hasMore / errors 必须接住 */
        /* P5.2：onBatch 每到一批就先渐进渲染一次——各平台到一批亮一批，不等全部平台都回来；
           末尾仍用 res.entries 整份重算一次 `out` 兜底（双缓冲去重已在 AssetLib.settleEntries
           里处理过，这里只是把同一份转换逻辑先跑一遍，不改变最终落点）。 */
        const streamed = [];
        const res = await window.AssetLib.load({
          pages: 2,
          onBatch(entries) {
            if (seq != null && seq !== reloadSeq) return;   // 旧一轮的流式批次不许画进新一轮
            const added = (entries || []).filter(e => e.kind === 'asset' || e.kind === 'task').map(entryToRow);
            if (!added.length) return;
            streamed.push(...added);
            bills.value = streamed.concat(readUsage().map(u => usageRowOf(u)));
            renderChart();
            renderBills();
          },
        });
        billMore.value = !!res.hasMore;
        billErrs.value = res.errors || {};
        (res.entries || []).filter(e => e.kind === 'asset' || e.kind === 'task').forEach(e => out.push(entryToRow(e)));
      } catch (e) { billErr.value = errText(e); }
      readUsage().forEach(u => out.push(usageRowOf(u)));
      out.sort((a, b) => b.ts - a.ts);
      return out;
    }

    function renderBills() {
      const pf = fPlatform.value, days = Number(fRange.value), q = fQ.value.trim().toLowerCase();
      const since = days ? Date.now() - days * 86400000 : 0;
      const rows = bills.value.filter(b => (!pf || b.platform === pf) && (!since || (b.ts || 0) >= since)
        && (!q || ((b.desc || '') + ' ' + (b.what || '') + ' ' + (b.genId || '')).toLowerCase().includes(q)));
      const scSum = rows.filter(r => r.unit === '积分').reduce((a, r) => a + (r.cost || 0), 0);
      const yuanSum = rows.filter(r => r.unit === '元').reduce((a, r) => a + (r.cost || 0), 0);
      const tkSum = rows.reduce((a, r) => a + (r.tokens || 0), 0);
      const noPrice = rows.filter(r => r.cost == null && r.tokens == null).length;
      const LIMIT = 300;
      const shown = rows.slice(0, LIMIT);
      /* 失败来源走公共层 `Wb.loadNote` 的悬浮卡（自管、可关闭）；这里每轮把当前 errs 递进去当驱动 */
      if (window.Wb) Wb.loadNote(billErrs.value, 'billRetry', reloadAll);
      // 计数写清楚「只显示了前 N 条」「还有几页没读」
      billCntText.value = `${rows.length} 条`
        + (rows.length > LIMIT ? `（表格只列出前 ${LIMIT} 条）` : '')
        + (billMore.value ? ' · 只读了最近 2 页' : '')
        + ` · 积分 ${ROUND(scSum)}`
        + (yuanSum ? ' · 金额 ¥' + yuanSum.toFixed(4) : '')
        + (tkSum ? ' · 文字 AI ' + tkSum.toLocaleString() + ' tokens' : '')
        + (noPrice ? ` · ${noPrice} 条平台未返回价格` : '')
        + (billErr.value ? ' · 生成记录读取失败：' + billErr.value : '');
      const rangeTxt = days ? '近 ' + days + ' 天' : '全部时间';
      kpiRows.value = [
        { k: '账单条数', v: String(rows.length), d: rangeTxt },
        { k: '积分消费', v: String(ROUND(scSum)), d: rangeTxt + (noPrice ? ' · ' + noPrice + ' 条未返回价格' : '') },
        { k: '金额消费', v: '¥' + yuanSum.toFixed(2), d: tkSum ? '文字 AI ' + tkSum.toLocaleString() + ' tokens' : rangeTxt },
      ];
      billRows.value = shown;
      billLoading.value = false;
      billDownHtml.value = '';
      curBillRows.value = rows;      // 导出 CSV 用（筛选后的全部，不只是表格里显示的）
      // 平台下拉选项
      const ps = [...new Set(bills.value.map(b => b.platform))].filter(Boolean);
      platformOptions.value = ps;
      if (pf && !ps.includes(pf)) fPlatform.value = '';
      if (window.Dropdowns) nextTick(() => {
        if (fPlatformEl.value) window.Dropdowns.sync(fPlatformEl.value);
      });
    }

    function billRowTitle(b) {
      return String((b.desc || '') + ' ' + (b.genId || '')).slice(0, 300);
    }

    /* ---------- 图表 ---------- */
    function buildSeries(list, days) {
      const N = days, buckets = [];
      for (let i = N - 1; i >= 0; i--) {
        const d = new Date(); d.setDate(d.getDate() - i);
        buckets.push({ key: window.dayKey(d), label: (d.getMonth() + 1) + '/' + d.getDate() });
      }
      const idx = new Map(buckets.map((b, i) => [b.key, i]));
      const series = new Map();     // API → { name, unit, vals[], total, subs:Map(子类型→每日值) }
      list.forEach(b => {
        if (b.cost == null) return;
        const bk = idx.get(window.dayKey(b.ts));
        if (bk == null) return;
        const key = apiOf(b.platform, b.provider);
        if (!series.has(key)) series.set(key, { name: key, unit: b.unit || '', vals: new Array(N).fill(0), total: 0, subs: new Map() });
        const sv = series.get(key);
        const v = Number(b.cost) || 0;
        sv.vals[bk] += v;
        sv.total += v;
        if (!sv.unit && b.unit) sv.unit = b.unit;
        // 记录来源明细（生图 / 视频 / …），用于悬停时展示拆分
        const sub = String(b.platform || '');
        if (sub && sub !== key) {
          if (!sv.subs.has(sub)) sv.subs.set(sub, new Array(N).fill(0));
          sv.subs.get(sub)[bk] += v;
        }
      });
      let arr = [...series.values()].sort((a, b) => b.total - a.total);
      if (chartUnit !== 'all') arr = arr.filter(sv => sv.unit === chartUnit);
      return { buckets, series: arr };
    }

    function chartSvg(list, days) {
      const { buckets, series } = buildSeries(list, days);
      const unitChips = chartUnitsEl.value;
      if (unitChips && window.Chips) {
        const units = [...new Set(list.filter(b => b.cost != null).map(b => b.unit || ''))].filter(Boolean);
        window.Chips.render(unitChips, [['all', '全部'], ...units.map(u => [u, u === '积分' ? '积分' : '金额（' + u + '）'])],
          chartUnit, v => { chartUnit = v; renderChart(); });
      }
      if (!series.length) {
        return window.Wb.emptyHTML('该单位下近 ' + days + ' 天没有消费记录');
      }
      const max = Math.max(1, ...buckets.map((_, i) => Math.max(0, ...series.map(sv => sv.vals[i]))));
      const W = 760, H = 160, bw = W / buckets.length;
      const n = series.length;
      const barW = Math.max(2.5, Math.min(14, (bw - 6) / n));
      const bars = buckets.map((b, i) => {
        const x0 = i * bw + 3;
        const inner = series.map((sv, k) => {
          const v = sv.vals[i];
          if (!v) return '';
          const h = Math.max(1, Math.round((v / max) * (H - 34)));
          const x = x0 + k * barW;
          const fmtV = x2 => x2.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
          const parts = [...sv.subs.entries()]
            .filter(([, arr]) => arr[i] > 0)
            .map(([sub, arr]) => sub.replace(/^SparkCine\s*/, '').replace(/^VGENV\s*/, '') + ' ' + fmtV(arr[i]));
          const tip = `${b.label} · ${sv.name}：${fmtV(v)} ${sv.unit}` + (parts.length > 1 ? '（' + parts.join(' + ') + '）' : '');
          const fill = n === 1 ? (v >= max ? 'var(--pri)' : 'var(--line2)') : colorOf(sv.name);
          return `<rect x="${x.toFixed(1)}" y="${H - 24 - h}" width="${Math.max(2, barW - 1).toFixed(1)}" height="${h}" rx="2" fill="${window.esc(fill)}">
        <title>${window.esc(tip)}</title></rect>`;
        }).join('');
        const step = Math.ceil(buckets.length / 14);
        const lab = i % step === 0 || i === buckets.length - 1
          ? `<text x="${x0 + (bw - 6) / 2}" y="${H - 6}" font-size="10" text-anchor="middle" fill="var(--faint)">${window.esc(b.label)}</text>` : '';
        return `<g>${inner}${lab}</g>`;
      }).join('');
      const legend = series.map(sv => {
        const subs = [...sv.subs.keys()].map(x => x.replace(/^SparkCine\s*/, '').replace(/^VGENV\s*/, '')).filter(Boolean);
        const subTxt = subs.length ? `<i class="t-sub" style="background:transparent;width:auto;margin: 0 0 0 var(--sp-2);font-style:normal">（${window.esc(subs.slice(0, 3).join('/'))}${subs.length > 3 ? '…' : ''}）</i>` : '';
        return `<span title="${window.esc(sv.name)}"><i style="background:${window.esc(colorOf(sv.name))}"></i>${window.esc(shortName(sv.name))}${subTxt}${sv.unit ? ' · ' + window.esc(sv.unit) : ''} <b class="t-sub" style="font-weight:500">${ROUND(sv.total).toLocaleString()}</b></span>`;
      }).join('');
      return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="每日消费曲线">${bars}</svg>
    <div class="legend" style="flex-wrap:wrap">${legend}<span style="margin-left:auto">近 ${days} 天</span></div>`;
    }

    function renderChart() {
      chartHtml.value = chartSvg(bills.value, Number(fRange.value) || 30);
    }

    /* ---------- 语音用量：从资产库里的语音条目汇总（字数 / 接口 tokens / 时长） ---------- */
    function renderVoiceStat() {
      const rows = bills.value.filter(b => b.isVoice);
      const cnt = rows.length;
      const chars = rows.reduce((a, r) => a + (Number(r.chars) || 0), 0);
      const tokens = rows.reduce((a, r) => a + (Number(r.tokens) || 0), 0);
      const secs = rows.reduce((a, r) => a + (Number(r.duration) || 0), 0);
      if (cnt) {
        voiceEmpty.value = '';
        voiceStat.value = {
          count: cnt,
          chars,
          tokens,
          secs,
          hasCost: rows.some(r => r.cost != null),
        };
      } else {
        voiceStat.value = null;
        voiceEmpty.value = '还没有语音记录';
      }
      // 按模型/音色汇总
      const byModel = new Map();
      rows.forEach(r => {
        const k = r.what || '语音';
        const cur = byModel.get(k) || { cnt: 0, chars: 0, tokens: 0, secs: 0 };
        cur.cnt++; cur.chars += Number(r.chars) || 0; cur.tokens += Number(r.tokens) || 0; cur.secs += Number(r.duration) || 0;
        byModel.set(k, cur);
      });
      voiceModelRows.value = [...byModel.entries()]
        .sort((a, b) => b[1].cnt - a[1].cnt)
        .map(([name, v]) => ({ name, ...v }));
      voiceRecentRows.value = rows.slice(0, 10);
    }

    function renderAiStat() {
      const usage = readUsage();
      // 只按 tokens 汇总（不折算金额）
      const byModel = new Map();
      usage.forEach(u => {
        const k = u.model || 'chat';
        const cur = byModel.get(k) || { calls: 0, pt: 0, ct: 0 };
        cur.calls++; cur.pt += u.pt || 0; cur.ct += u.ct || 0;
        byModel.set(k, cur);
      });
      const tk = window.dayKey(Date.now());
      const today = usage.filter(u => window.dayKey(u.at) === tk);
      const todayTokens = today.reduce((a, u) => a + (u.pt || 0) + (u.ct || 0), 0);
      const all = usage.reduce((a, u) => ({ pt: a.pt + (u.pt || 0), ct: a.ct + (u.ct || 0) }), { pt: 0, ct: 0 });
      aiStat.value = {
        todayCalls: today.length,
        todayTokens,
        totalCalls: usage.length,
        totalTokens: all.pt + all.ct,
        pt: all.pt,
        ct: all.ct,
      };
      aiPriceNote.value = usage.length ? '' : '还没有调用记录';
      aiModelRows.value = [...byModel.entries()]
        .sort((a, b) => (b[1].pt + b[1].ct) - (a[1].pt + a[1].ct))
        .map(([model, v]) => ({ model, ...v }));
      /* 先按天分组一次（天数与笔数一起数），不再对最近 10 天每天全量 filter 一遍 */
      const byDay = new Map(), byDayN = new Map();
      usage.forEach(u => {
        const k = window.dayKey(u.at);
        byDay.set(k, (byDay.get(k) || 0) + (u.pt || 0) + (u.ct || 0));
        byDayN.set(k, (byDayN.get(k) || 0) + 1);
      });
      const days = [...byDay.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 10);
      aiDailyRows.value = days.map(([day, tokens]) => ({
        day,
        tokens,
        calls: byDayN.get(day) || 0,
      }));
      aiLoaded.value = true;
    }

    /* ---------- 代理没起来时的这一页该长什么样 ----------
       读不到注册表就当场把三块面板换成一句能照做的话，状态行也照实说。 */
    function showProxyDown(why) {
      const tip = window.Wb.emptyHTML(['代理未启动，跑启动.bat 再刷新。']);
      balanceLoading.value = false;
      balanceCards.value = [];
      balanceTip.value = { kind: 'proxy', why: why || '' };
      chartHtml.value = tip;
      billLoading.value = false;
      billDownHtml.value = tip;
      upd.value = '代理没起来';
    }

    /* 请求代际号：连点「刷新」或按 R 会同时跑两趟，旧那趟后回来会把新数据盖回去。
       每一段写状态之前先验「我还是不是最新那一趟」。 */
    let reloadSeq = 0;
    async function reloadAll() {
      const seq = ++reloadSeq;
      const mine = () => seq === reloadSeq;
      reloading.value = true;
      try {
        /* 账单先起跑（它不依赖本页的 REG，AssetLib 自己有注册表缓存）：
           账单/图表/AI 统计与余额并行，互不挡路 —— 原来四段串行，
           余额接口动辄几秒，账单排在它后面就是进页 4 秒才出内容的全部原因。 */
        const billsP = loadBills(seq);
        /* P5.2：renderAiStat() 只读本地 readUsage()，不依赖账单/注册表——不必等最慢的那一路
           网络请求回来才画，先画掉。 */
        renderAiStat();
        try { REG = await window.Api.registry(); } catch (e) { REG = null; }
        /* 读不到注册表 = 代理不在（这一页所有数据都经它）：当场说清并收工 */
        if (!REG) { if (mine()) showProxyDown('代理没响应'); return; }
        if (!mine()) return;
        const configured = await loadConfigured(REG);
        if (!mine()) return;
        /* 平台消费明细：先认哪家声明了 ledger（当前只有拾帧），默认查本月；
           第一次进页拉一轮，之后改日期 / 换平台由面板自己的按钮触发 */
        ledProvs.value = buildLedgerProvs(REG, configured);
        if (ledProvs.value.length && !ledKid.value) {
          ledKid.value = ledProvs.value[0].kid;
          const now = new Date();
          if (!ledFrom.value) ledFrom.value = dayStr(new Date(now.getFullYear(), now.getMonth(), 1).getTime());
          if (!ledTo.value) ledTo.value = dayStr(Date.now());
          loadLedger();
        }
        /* 「平台消费明细」那块是 v-if 后挂上的：挂载时那一轮 Dropdowns.build 没见过它的下拉，
           不在这里补一遍就是一颗没装饰的原生小下拉（与右栏两颗对不齐） */
        if (ledProvs.value.length && window.Dropdowns && rootEl.value) nextTick(() => {
          try {
            window.Dropdowns.build(rootEl.value);
            rootEl.value.querySelectorAll('.ddwrap select').forEach(s => window.Dropdowns.sync(s));
          } catch (e) { console.warn('[usage] 平台下拉装饰失败：', e && e.message); }
        });
        /* 余额自己往 cards 里灌（内部本就并行打各平台），不 await：账单先到先画，
           余额一家到账亮一家，谁慢都不挡谁。 */
        loadBalances(REG, configured).catch(e => { console.warn('[usage] 余额加载失败：', e && e.message); });
        const b = await billsP;
        if (!mine()) return;
        bills.value = b;
        renderChart();
        renderVoiceStat();
        renderBills();
        /* 状态行把这一趟的失败与截断一起说出来 */
        let s = '更新于 ' + window.fmtHMS(Date.now());
        if (billErr.value) s += ' · 生成记录读取失败：' + billErr.value;
        const errN = Object.keys(billErrs.value || {}).length;
        if (errN) s += ' · 有 ' + errN + ' 个来源没读回来';
        if (billMore.value) s += ' · 账单只读了各平台最近 2 页';
        if (mine()) upd.value = s;
      } catch (e) {
        if (mine()) upd.value = '加载出错：' + e.message;
      } finally { if (mine()) reloading.value = false; }
    }

    /* 导出当前筛选出的账单（不是只导出屏幕上那 300 行） */
    function exportBills() {
      if (!curBillRows.value.length) { window.Toast.warn('当前没有可导出的账单'); return; }
      /* 首字符是 = + - @ 的字段在 Excel 里会被当公式执行：前置单引号中和（显示不变）。 */
      const q = s => {
        let v = String(s == null ? '' : s);
        if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;
        return '"' + v.replace(/"/g, '""') + '"';
      };
      /* 表头必须与数据行一一对应（9 列） */
      const head = ['时间', '平台', '类型', '描述', '任务/资产ID', '状态', '花费', '单位', 'tokens'];
      const lines = [head.map(q).join(',')].concat(curBillRows.value.map(b => [
        window.fmtWhenSec(b.ts), b.platform || '', b.what || '', b.desc || '',
        b.genId || '', b.status || '', b.cost == null ? '' : b.cost, b.unit || '', b.tokens == null ? '' : b.tokens,
      ].map(q).join(',')));
      // 加 BOM：Excel 打开中文不乱码
      const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
      window.Net.save(blob, '用量账单-' + new Date().toISOString().slice(0, 10) + '.csv');
      window.Toast.receipt('已导出 ' + curBillRows.value.length + ' 条账单');
    }

    /* 筛选件的值在事件里当场落进 ref 再重算：v-model 的指令监听与模板上的 @input / @change
       谁先挂上没有保证，只读 ref 会慢一拍（打一个字才筛上一个字）。 */
    function onPlatformChange(e) { fPlatform.value = e.target.value; renderBills(); }
    function onRangeChange(v) { fRange.value = String(v && v.target ? v.target.value : v); renderBills(); renderChart(); }
    function onQInput(e) { fQ.value = e.target.value; renderBills(); }

    const refreshIcon = window.icon ? window.icon('refresh', 13) : '';

    onMounted(async () => {
      try {
        /* 外壳空闲时才会补 workbench.js；这里等它一次，账单上方的重试提示就有着落。
           它没就绪也照常往下走（那一块提示会退回空串，别的面板不受影响）。 */
        await window.__spaLoadScript('web/ui/workbench.js', () => window.Wb);
      } catch (e) {
        console.warn('[usage] workbench.js 没就绪：', e && e.message);
      }
      if (!window.Api || !window.AssetLib || !window.TextAI || !window.Net || !window.Toast) {
        failed.value = '公共模块没有就绪';
        if (window.PageReport) PageReport.pageFail('用量', failed.value);
        reloading.value = false;
        return;
      }
      await nextTick();
      /* 模板里那几颗静态 `<span data-icon>`：ui.js 的 fillIcons 只在外壳 DOMContentLoaded 跑过一次，
         那时本页还没挂载 —— 不在这里补一遍，按钮上的图标是空的。 */
      if (rootEl.value) window.fillIcons(rootEl.value);
      try { if (window.Dropdowns && rootEl.value) window.Dropdowns.build(rootEl.value); }
      catch (e) { console.warn('[usage] Dropdowns.build 失败：', e && e.message); }
      try {
        await reloadAll();
      } finally {
        window.dispatchEvent(new Event('sb-balance-refresh'));
      }
    });

    return {
      retryLoad: () => { if (window.__spaReload) window.__spaReload(); },
      rootEl, chartUnitsEl, fPlatformEl,
      reloading, failed, upd,
      balanceCards, balanceLoading, balanceTip,
      chartHtml,
      voiceStat, voiceEmpty, voiceModelRows, voiceRecentRows,
      aiLoaded, aiStat, aiPriceNote, aiModelRows, aiDailyRows,
      billLoading, billDownHtml, billCntText, billRows, kpiRows,
      platformOptions, fPlatform, fRange, fQ,
      reloadAll, exportBills, onPlatformChange, onRangeChange, onQInput, billRowTitle,
      ledProvs, ledKid, ledFrom, ledTo, ledLoading, ledErr, ledView, ledTotalsText, ledAt,
      loadLedger, onLedKidChange, onLedFrom, onLedTo, exportLedger,
      fmtWhen: window.fmtWhen, refreshIcon,
    };
  },
  render,
};
