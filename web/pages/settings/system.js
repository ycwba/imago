/* 设置页域：本机维护（体检 / 更新 / 磁盘用量 / 清理缓存 / 提示词归档） —— 由 settings.js 按卡片域机械拆出（纯搬移，不改逻辑与文案）。
   跨域依赖只走 createSettingsSystem(deps) 递入；后建域的函数由装配层给转发、调用时现取，
   与拆分前同一闭包里函数声明提升同义。注册表与环境密钥住 state.js。 */
import { ref, reactive } from '../../../vue.runtime.esm-browser.prod.js';

export function createSettingsSystem(deps) {
  const {
    histBoxEl, mbOf, promptRecentEl, setDocEl, sysRowsEl, updRowsEl, usageRowsEl,
  } = deps;

  /* ---------- 本机环境（GET /sys-status，纯读） ---------- */
  const sysInfo = ref('');
  const sysCopyDisabled = ref(true);
  const sysBusy = ref(false);
  let lastSys = null;
  /* ---------- 仓库更新（GET /repo-update-check，只检测不拉取）---------- */
  const updInfo = ref('');
  const updBusy = ref(false);
  let lastUpd = null;
  /* 一行 = 名字 + 状态芯片 + 详情；芯片只有三档（ok / warn / err）。 */
  function chipRow(label, cls, chip, detail, title) {
    const e = s => window.esc(String(s == null ? '' : s));
    return '<div class="krow tight"><span class="kn">' + e(label) + '</span>'
      + '<span class="ui-tag ' + cls + '">' + e(chip) + '</span>'
      + '<span class="dir-name"' + (title ? ' title="' + e(title) + '"' : '') + '>' + e(detail) + '</span></div>';
  }
  /* 成片导出问的是**这个浏览器**（成片在页面里合成）：
     一行芯片 + 三个分项，分项说明进 title，与助手 doctor 读同一份 Api.exportCaps。 */
  function capsRow(c) {
    const items = c.items || [];
    const detail = items.length
      ? items.map(x => x.name + (x.ok ? ' 能用' : ' 不能用')).join(' · ')
      : (c.why || '');
    const title = [c.why || ''].concat(items.map(x => x.name + '：' + (x.ok ? '能用' : '不能用')
      + (x.detail ? ' —— ' + x.detail : ''))).filter(Boolean).join('\n');
    return chipRow('成片导出（本浏览器）', c.cls, c.chip, detail, title);
  }
  function dirRow(label, d) {
    if (!d) return chipRow(label, 'warn', '没读到', '代理没返回这一项');
    const r = Api.sysDir(d);
    return chipRow(label, r.cls, r.chip, (d.路径 || '?') + (r.why ? '（' + r.why + '）' : ''), d.路径);
  }
  function sysText(s) {
    return ['成像 本机环境体检 ' + window.fmtWhen(s.at || Date.now())]
      .concat(Api.sysStatusLines(s)).join('\n');
  }
  function syncSysCopyBtn() {
    sysCopyDisabled.value = !lastSys;
  }
  async function refreshSys(fresh) {
    sysInfo.value = '';
    let s = null;
    try { s = await Api.sysStatus(fresh); }
    catch (e) {
      lastSys = null; syncSysCopyBtn();
      /* 「重新体检」这一次点下去，这一格的行数与高度都会变（错误占位比正常那一叠短得多）：
         用户就站在这张卡上，塌掉的又在他视野上方 —— 点名这一页在滚的那条文档。 */
      if (sysRowsEl.value) {
        window.Wb.viewport.keep(setDocEl.value, () => {
          sysRowsEl.value.innerHTML = e && e.status === 404
            ? '<div class="ui-note info">本地代理的版本太旧，这一项它还不支持。'
              + '用「启动.bat → 2 停止 → 1 启动」重启一下，回来点「重新体检」。</div>'
            : '<div class="ui-note err">读不到本机环境：' + window.esc(errText(e)) + '</div>';
        });
      }
      return;
    }
    lastSys = s; syncSysCopyBtn();
    /* 这一格不来自代理：导出能力只在浏览器里问得出来 */
    const caps = await Api.exportCaps(fresh);
    const p = s.代理 || {};
    const old = Api.oldProxyNotice(p.版本);
    let html = '';
    html += chipRow('本地代理', old ? 'err' : 'ok', old ? '版本太旧' : '在运行',
      (p.产品版本 ? '成像 v' + p.产品版本 + ' · ' : '')
        + '注册表 v' + (p.版本 || '?') + ' · 端口 ' + (p.端口 || '?') + ' · Node ' + (p.进程 || '?'),
      '代理目录：' + (p.目录 || ''));
    const hh = Api.sysHealth(s.健康);
    const healthSub = s.健康
      ? ('已运行 ' + hh.存活 + ' · 最后一次干活 ' + hh.最后请求
        + (hh.cls !== 'ok' ? ' —— 出路：回到启动器点「重启」' : ''))
      : hh.why;
    html += chipRow('代理健康', hh.cls, hh.chip, healthSub,
      (s.健康 ? [(hh.why || ''), Api.sysFaultLines(hh.最近, 3).join('\n')] : []).concat(Api.SYS_WHY.健康).filter(Boolean).join('\n'));
    const op = s.出站代理;
    if (op) {
      const on = /^走 /.test(op.状态 || '');
      html += chipRow('出站代理', on ? 'ok' : 'warn', on ? '走代理' : '直连',
        (op.来源 || '没检测到代理'), op.绕过 || '');
    }
    html += capsRow(caps);
    const rl = s.转发;
    if (rl) {
      html += chipRow('平台转发闸', rl.档 || 'warn', rl.芯片 || '?',
        '每家同时在途 ' + (rl.同时在途 || '?') + ' 条 · 排队上限 ' + (rl.排队上限 || '?') + ' 条 · 被限流最多重问 '
        + (rl.重试上限 || '?') + ' 次 · 最多等 ' + (rl.最多等秒 || '?') + ' 秒',
        (rl.说明 || '') + '\n' + Api.relayLines(rl, 3).join('\n') + '\n' + (rl.来源 || ''));
    }
    const dirs = s.目录 || {};
    html += dirRow('数据目录（.data）', dirs.数据);
    html += dirRow('本机资产目录', dirs.资产);
    html += dirRow('成片目录', dirs.渲染);
    if (old) html += '<div class="ui-note err">' + window.esc(old) + '</div>';
    if (sysRowsEl.value) window.Wb.viewport.keep(setDocEl.value, () => { sysRowsEl.value.innerHTML = html; });
    sysInfo.value = '上次体检：' + window.fmtHMS(s.at || Date.now())
      + (fresh ? ' · 刚重新探过' : ' · 这一轮是代理缓存的（换过浏览器请点「重新体检」）');
  }
  async function recheckSys() {
    if (sysBusy.value) return;
    sysBusy.value = true;
    try { await refreshSys(true); } finally { sysBusy.value = false; }
  }
  /* 会话令牌轮换：旧令牌立即失效；响应带新 Cookie，当前标签与同浏览器其它标签
     （共用 Cookie 罐）下一次请求自动续上；别的浏览器/配置存的旧令牌 401，
     重新打开工作台页面才领新令牌。语义与 server/app/session.js 同一份说法。 */
  const sessionBusy = ref(false);
  async function rotateSessionToken() {
    if (sessionBusy.value) return;
    const ok = await Confirm.ask({ title: '轮换会话令牌？', okLabel: '轮换',
      body: '旧令牌立即失效：抄走的副本、别的浏览器里存的那份都会被拒绝。\n'
        + '这个标签和同一浏览器其它标签会自动续上，不用刷新；别的浏览器重新打开工作台页面即可。' });
    if (!ok) return;
    sessionBusy.value = true;
    try {
      const r = await Net.fetch('/session/rotate', { method: 'POST', timeout: 10000, retry: 0 });
      if (!r.ok) {
        let why = '代理 HTTP ' + r.status;
        try { const j = await r.json(); if (j && j.error && j.error.message) why = j.error.message; } catch (e) { /* 非 JSON 回包：用状态码说话 */ }
        throw new Error(why);
      }
      Toast.receipt('会话令牌已轮换，旧令牌已失效');
    } catch (e) { Toast.err('轮换失败：' + errText(e)); }
    finally { sessionBusy.value = false; }
  }
  async function copySys() {
    if (!lastSys) { Toast.status('现在没有可复制的体检结果：先点「重新体检」', 'err'); return; }
    const okc = await window.copyText(sysText(lastSys));
    Toast.status(okc ? '已复制 ' + sysText(lastSys).split('\n').length + ' 行体检结果'
      : '浏览器不让写剪贴板；体检结果还在上面这一栏，手动选也行', okc ? 'ok' : 'err');
  }

  /* ---------- 仓库更新（GET /repo-update-check，只检测不拉取）----------
     跟上面本机环境那张卡走的是同一套样式（chipRow 一行徽标），但数据源不同：
     这边问的是 git 仓库而不是代理进程。只检测不拉代码——真要更新，用户自己用
     git 或别的工具操作；这里负责把「有没有新的」说清楚。 */
  function writeUpdRows(html) {
    if (updRowsEl.value) window.Wb.viewport.keep(setDocEl.value, () => { updRowsEl.value.innerHTML = html; });
  }
  async function refreshUpdate() {
    updInfo.value = '';
    let r = null;
    try { r = await Api.repoUpdateCheck(); }
    catch (e) {
      lastUpd = null;
      writeUpdRows('<div class="ui-note err">检查更新失败：' + window.esc(errText(e)) + '</div>');
      return;
    }
    lastUpd = r;
    const t = Api.repoUpdateText(r);
    writeUpdRows(chipRow('仓库更新', t.cls, t.chip, t.line));
    updInfo.value = r && r.checkedAt ? '上次检查：' + window.fmtHMS(r.checkedAt) : '';
  }
  async function checkUpdate() {
    if (updBusy.value) return;
    updBusy.value = true;
    try { await refreshUpdate(); } finally { updBusy.value = false; }
  }

  /* ---------- 资产库磁盘用量（GET /assets-usage，纯读） ---------- */
  const usageInfo = ref('');
  const usageCopyDisabled = ref(true);
  const usageBusy = ref(false);
  let lastUsage = null;
  const SHOW_TOP = 3;
  function usageText(u) {
    return ['成像 本机资产库用量 ' + (window.fmtWhen ? window.fmtWhen(u.at || Date.now()) : '')]
      .concat(Api.usageLines(u)).join('\n');
  }
  function syncUsageCopyBtn() { usageCopyDisabled.value = !lastUsage; }
  async function refreshUsage(fresh) {
    /* fresh = 「重新数一遍」那一档：绕过代理侧 30s 的用量报告缓存 */
    /* 这一格三条出口都整块 innerHTML 重来（读不到 / 代理太旧 / 真读数，高度差很多）：
       「重新数一遍」那一下用户就站在这张卡上，所以点名这一页在滚的那条文档还视口。 */
    const writeRows = html => {
      if (usageRowsEl.value) window.Wb.viewport.keep(setDocEl.value, () => { usageRowsEl.value.innerHTML = html; });
    };
    usageInfo.value = '';
    let u = null;
    try { u = await Api.assetsUsage(fresh); }
    catch (e) {
      lastUsage = null; syncUsageCopyBtn();
      writeRows('<div class="ui-note err">数不出本机资产库：' + window.esc(errText(e)) + '</div>');
      return;
    }
    lastUsage = u; syncUsageCopyBtn();
    /* 404 → Api.assetsUsage 交回 null：说「这一项旧代理不支持」，不说「0 字节」。 */
    if (!u) {
      writeRows('<div class="ui-note info">本地代理的版本太旧，这一项它还不支持。'
        + '用「启动.bat → 2 停止 → 1 启动」重启一下，回来点「重新数一遍」。</div>');
      return;
    }
    const d = u.目录 || {};
    let html = chipRow('本机资产库', u.档 || 'warn', u.芯片 || '?',
      (u.因由 || []).join(' · ') || '没有要提醒的', d.路径 || '');
    html += '<div class="dir-name" style="white-space:pre-wrap;line-height:var(--lh-1-7);margin-top: var(--sp-4)">'
      + window.esc(Api.usageLines(u, SHOW_TOP).join('\n')) + '</div>';
    writeRows(html);
    usageInfo.value = '数于 ' + (window.fmtHMS ? window.fmtHMS(u.at || Date.now()) : '');
  }
  async function recountUsage() {
    if (usageBusy.value) return;
    usageBusy.value = true;
    /* 「重新数一遍」点名 fresh：代理侧 30s 的用量缓存对这一下不生效 */
    try { await refreshUsage(true); } finally { usageBusy.value = false; }
  }
  async function copyUsage() {
    if (!lastUsage) { Toast.status('现在没有可复制的读数：先点「重新数一遍」', 'err'); return; }
    const txt = usageText(lastUsage);
    const okc = await window.copyText(txt);
    Toast.status(okc ? '已复制 ' + txt.split('\n').length + ' 行读数'
      : '浏览器不让写剪贴板；读数还在上面这一栏，手动选也行', okc ? 'ok' : 'err');
  }

  /* ---------- 清理缓存 ---------- */
  const cacheMsg = ref('');
  const cacheUsage = ref('');
  const cacheBusy = reactive({ api: false, meta: false, thumb: false, missed: false });
  function paintCacheUsage() {
    let total = 0; const rows = [];
    for (const k of window.LS.keys()) {
      const b = (k.length + String(window.LS.get(k) || '').length) * 2;
      total += b; rows.push([k, b]);
    }
    rows.sort((a, b) => b[1] - a[1]);
    const top = rows.slice(0, 3).map(([k, b]) => k + ' ' + mbOf(b)).join('、');
    cacheUsage.value = '本机 localStorage 现在约 ' + mbOf(total)
      + '（浏览器上限通常约 5 MB）'
      + (total > 3.5 * 1024 * 1024 ? ' —— 快满了：清理「本地任务记录」或素材库里不要的条目' : '')
      + (top ? '；占得最多：' + top : '');
  }
  async function runClear(key, fn) {
    if (cacheBusy[key]) return;
    cacheBusy[key] = true; cacheMsg.value = '';
    try { cacheMsg.value = await fn(); }
    catch (e) { cacheMsg.value = '✗ 清理失败：' + errText(e); }
    finally { cacheBusy[key] = false; paintCacheUsage(); }
  }
  const proxyCaches = async () => {
    const r = await Net.fetch('/clear-cache', { method: 'POST', timeout: 10000, retry: 0 });
    if (!r.ok) throw new Error('代理 HTTP ' + r.status + '（代理版本太旧？重启一下代理即可）');
    return (await r.json()).cleared || {};
  };
  function clearApiCache() {
    return runClear('api', async () => {
      Api.clearCaches();
      const c = await proxyCaches();
      const zh = { list: '列表', detail: '详情', assetUrl: '资产地址', cap: '能力' };
      return '✓ 本机应答缓存已清空；代理侧 ' + Object.keys(zh).map(k => zh[k] + ' ' + (c[k] || 0)).join('、')
        + ' 条';
    });
  }
  function clearMetaCache() {
    return runClear('meta', async () => '✓ 已清掉 ' + TextAI.clearMeta() + ' 个型号的接口形状/识图判定');
  }
  function clearThumbCache() {
    return runClear('thumb', async () => {
      const n = await Wb.thumbs.clearAll();
      return '✓ 已清掉 ' + n + ' 张缩略图与 ' + Wb.clearSizes() + ' 条体积探测结果';
    });
  }
  function clearMissedCache() {
    return runClear('missed', async () => '✓ 已清掉 ' + PromptLog.clearMissed() + ' 条「本机没有归档」标记');
  }
  /* 本地任务记录：kind / 键名 / 显示名都从 Wb.History 的声明现取，这里不写死平台。 */
  function renderHistRows() {
    const host = histBoxEl.value;
    if (!host) return;
    const kinds = (window.Wb && Wb.History.kinds()) || [];
    const repaint = () => {
      host.innerHTML = kinds.map(k => {
        const n = Wb.History.read(k.kind).length;
        return '<div class="krow" style="gap: var(--sp-8);flex-wrap:wrap;margin-top: var(--sp-8)">'
          + '<span class="kn">本地任务记录</span>'
          + '<span class="sub-line">' + window.esc(k.label) + '：本机 ' + n + ' 条。'
          + (n ? '清掉后本机存的任务号与提示词就没了，删除还会同步进数据文件与云端。'
               : '本机没有记录。')
          + '</span>'
          + '<button type="button" class="ghost mini danger wide" data-hist="' + window.esc(k.kind) + '"'
          + (n ? '' : ' disabled') + '>清空</button></div>';
      }).join('');
      host.querySelectorAll('[data-hist]').forEach(b => { b.onclick = () => clearHist(b.dataset.hist); });
    };
    /* 「清空」按下去之后这一栏的说明会变（有条数 → 「本机没有记录」），
       旁边还有缓存那一节跟着缩 —— 点名这一页在滚的那条文档。 */
    window.Wb.viewport.keep(setDocEl.value, repaint);
  }
  async function clearHist(kind) {
    const k = ((Wb.History.kinds() || []).find(x => x.kind === kind)) || { label: kind };
    const n = Wb.History.read(kind).length;
    const yes = await Confirm.ask({
      title: '清空' + k.label + '？', danger: true, okLabel: '确定清空',
      body: '这会删掉本机 ' + n + ' 条' + k.label + '（任务号、提示词、产物地址）。'
        + '删除会同步到数据文件（.data/）和云端，云端会保留一份覆盖前的备份。',
    });
    if (!yes) return;
    if (!Wb.History.clear(kind)) { cacheMsg.value = '✗ 清空失败：浏览器存储写不进去'; return; }
    cacheMsg.value = '✓ 已清空 ' + k.label + '（' + n + ' 条）';
    renderHistRows();
    paintCacheUsage();
  }

  /* ---------- 提示词归档 ----------
     归档目录**不给位置**：它固定跟着「本机资产库」那个根走（根下 `提示词\`），
     这里只把代理现算出来的路径读出来显示。以前这一格让用户另存一个 prompt_dir，
     与库根各指一处 —— 换了库根，归档还留在老地方，用户得记住两个位置。 */
  const promptDir = ref('加载中…');
  const promptInfo = ref('加载中…');
  const promptMsg = ref('');
  const promptOpenBusy = ref(false);
  function paintPrompt(d) {
    const rows = d.recent || [];
    promptInfo.value = rows.length ? (d.count + ' 份归档') : '还没有归档';
    promptDir.value = d.dir || '';
    if (!promptRecentEl.value) return;
    /* 最近清单从 8 行缩成一句占位（或反过来）：这一格的高度跟着变，点名这一页在滚的那条文档。 */
    window.Wb.viewport.keep(setDocEl.value, () => {
      if (!rows.length) { promptRecentEl.value.textContent = '还没有归档'; return; }
      promptRecentEl.value.innerHTML = rows.slice(0, 8).map(r => {
        const t = window.fmtWhenSec(r.ts);
        return '<div>· <b>' + window.esc(r.t || r.f) + '</b> <span class="t-sub">' + window.esc(r.k || '') + ' · ' + window.esc(t) + '</span></div>';
      }).join('') + (rows.length > 8 ? '<div>…共 ' + d.count + ' 份，仅列最近 8 份</div>' : '');
    });
  }
  async function refreshPrompt() {
    try { paintPrompt(await PromptLog.list()); }
    catch (e) {
      /* 路径是代理现算的：读不到时不能继续挂着上一次那一格（换过库根就会骗人） */
      promptInfo.value = '读不到（本地代理没在运行？）';
      promptDir.value = '读不到（本地代理没在运行）';
      if (promptRecentEl.value) promptRecentEl.value.textContent = '';
    }
  }
  function initPromptArchive() {
    if (!window.PromptLog) return;
    refreshPrompt();
  }
  function promptRefresh() { promptMsg.value = ''; refreshPrompt(); }
  async function openPromptDir() {
    if (promptOpenBusy.value) return;
    promptOpenBusy.value = true;
    try { const d = await PromptLog.open(); promptMsg.value = '✓ 已打开：' + d.dir; }
    catch (e) { promptMsg.value = '打不开目录：' + errText(e); }
    finally { promptOpenBusy.value = false; }
  }

  return {
    sysInfo, sysCopyDisabled, sysBusy, recheckSys, copySys, sessionBusy, rotateSessionToken,
    updInfo, updBusy, checkUpdate, usageInfo, usageCopyDisabled, usageBusy,
    recountUsage, copyUsage, cacheMsg, cacheUsage, cacheBusy,
    clearApiCache, clearMetaCache, clearThumbCache, clearMissedCache, renderHistRows,
    refreshSys, refreshUsage, paintCacheUsage,
    promptDir, promptInfo, promptMsg, promptOpenBusy, refreshPrompt,
    initPromptArchive, promptRefresh, openPromptDir,
  };
}
