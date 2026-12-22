/* 设置页域：数据与同步（备份中心 / 云同步） —— 由 settings.js 按卡片域机械拆出（纯搬移，不改逻辑与文案）。
   跨域依赖只走 createSettingsData(deps) 递入；后建域的函数由装配层给转发、调用时现取，
   与拆分前同一闭包里函数声明提升同义。注册表与环境密钥住 state.js。 */
import { ref, reactive, computed } from '../../../vue.runtime.esm-browser.prod.js';

export function createSettingsData(deps) {
  const {
    backupListEl, cloudConflictsEl, impAllFileEl, mbOf, setDocEl,
    stopPendingSave, reloadAfter, snapshotBefore, undoNote,
  } = deps;

  /* ---------- 数据与同步 ---------- */
  const dataInfo = ref('加载中…');
  const dataInfoTitle = ref('');
  const dataMsg = ref('');
  const persistInfo = ref('加载中…');
  const persistGranted = ref(false);
  const dataBusy = reactive({ copy: false, push: false, pull: false, exp: false, imp: false });
  /* ---------- 备份中心：本机快照的唯一界面（端点只经 DataSync 走 /backup/*） ----------
     健康提示必须说清「哪一份坏了」：state.json 校验不过时代理会拒绝写入，
     这时界面上要是还写「正常」，用户就会一直以为自己的修改存下来了。 */
  const backupInfo = ref('加载中…');
  const backupMsg = ref('');
  const backupRows = ref([]);
  const backupBusy = reactive({ create: false, verify: false, refresh: false });
  async function refreshBackupCenter() {
    if (backupBusy.refresh) return;
    backupBusy.refresh = true;
    try {
      const st = await DataSync.backupStatus();
      const bad = [];
      if (st.stateDegraded) bad.push('状态仓：' + st.stateDegraded);
      if (st.degraded) bad.push('快照仓：' + st.degraded);
      if (!st.verified) bad.push('快照校验没过：' + (st.bad || []).join('、'));
      backupInfo.value = st.ok
        ? '✓ 正常 · ' + st.count + '/5 份快照 · 最近 ' + (st.lastAt ? fmtTime(st.lastAt) : '尚无')
          + (st.fsyncDegraded ? ' · 落盘同步退化：' + st.fsyncDegraded : '')
        : '⚠ ' + (bad.join('；') || '备份状态异常，先别覆盖数据');
      backupRows.value = st.snapshots || [];
      if (st.legacy && st.legacy.migrated) backupInfo.value += ' · 旧数据文件已转成 state.json（' + st.legacy.migrated + ' 个业务键），原文件已删除';
    } catch (e) {
      backupInfo.value = '读不到备份状态（代理没在运行？）';
      backupRows.value = [];
    }
    renderBackupRows();
    backupBusy.refresh = false;
  }
  function renderBackupRows() {
    const box = backupListEl.value;
    if (!box) return;
    const rows = backupRows.value || [];
    if (!rows.length) { box.innerHTML = ''; return; }
    box.innerHTML = panelBox('本机快照（' + rows.length + ' 份，最多留 5 份）')
      + rows.map(x => '<div class="cloud-row">'
        + '<span class="cloud-key">' + escH(x.reason) + '</span>'
        + '<span class="cloud-meta">' + escH(fmtTime(x.ts)) + ' · ' + Number(x.keys || 0) + ' 键 / '
        + Number(x.prompts || 0) + ' 归档' + (x.assetsIndex ? ' / 含资产索引' : '') + '</span>'
        + '<button type="button" class="ghost mini xs" data-snap="' + escH(x.id) + '" data-act="preview">看差异</button>'
        + '<button type="button" class="ghost mini xs" data-snap="' + escH(x.id) + '" data-act="restore">恢复这份</button>'
        + '</div>').join('') + '</div>';
    box.querySelectorAll('[data-snap]').forEach(b => { b.onclick = () => backupRowAct(b.dataset.snap, b.dataset.act); });
  }
  async function backupRowAct(id, act) {
    try {
      if (act === 'preview') {
        const d = await DataSync.backupPreview(id);
        const go = await Confirm.ask({ title: '恢复这份快照？', danger: true, okLabel: '恢复并刷新',
          body: (d.text || '') + ' 恢复前会再留一份当前数据的快照。' });
        if (!go) return;
      } else {
        const go = await Confirm.ask({ title: '恢复这份快照？', danger: true, okLabel: '恢复并刷新',
          body: '会用这份快照覆盖当前业务键与提示词归档，然后刷新页面。恢复前会再留一份当前数据的快照。' });
        if (!go) return;
      }
      await doRestore(id);
    } catch (e) { backupMsg.value = '失败：' + errText(e); }
  }
  async function doRestore(id) {
    await stopPendingSave();
    try {
      const r = await DataSync.backupRestore(id);
      Toast.after((r.message || '已从快照恢复') + '（页面为此刷新了一次）');
      try { DataSync.resetBootFlags(); } catch (e) {}
      reloadAfter(900);
    } catch (e) { backupMsg.value = '恢复失败：' + errText(e); }
  }
  async function createBackup() {
    if (backupBusy.create) return;
    backupBusy.create = true;
    try {
      const r = await DataSync.backupCreate('manual');
      backupMsg.value = r && r.created === false ? '已有相同内容的快照（' + (r.why || '内容没变') + '）' : '✓ 已留一份快照';
      await refreshBackupCenter();
    } catch (e) { backupMsg.value = '留快照失败：' + errText(e); }
    finally { backupBusy.create = false; }
  }
  async function verifyBackup() {
    if (backupBusy.verify) return;
    backupBusy.verify = true;
    try {
      const r = await DataSync.backupVerify();
      backupMsg.value = r.ok ? '✓ 全部 ' + r.count + ' 份快照校验通过' : '✗ 校验没过：' + (r.bad || []).join('、');
      await refreshBackupCenter();
    } catch (e) { backupMsg.value = '校验失败：' + errText(e); }
    finally { backupBusy.verify = false; }
  }
  async function refreshDataInfo() {
    try {
      const r = await Net.fetch('/data', { timeout: 15000 });
      const d = await r.json();
      const n = (d.files || []).length;
      const kb = (d.files || []).reduce((a, f) => a + f.size, 0);
      dataInfo.value = d.dir + ' · ' + n + ' 份数据 · ' + window.fmtBytes(kb);
      dataInfoTitle.value = d.dir;
    } catch (e) { dataInfo.value = '读不到（代理没在运行？）'; }
  }
  async function refreshPersistInfo() {
    if (!window.DataSync) return;
    const st = await DataSync.persistState();
    if (!st.supported) { persistInfo.value = '该浏览器不支持持久化申请'; return; }
    const use = st.usage ? '（已用 ' + mbOf(st.usage.usedBytes) + ' / 配额 ' + mbOf(st.usage.quotaBytes) + '）' : '';
    persistInfo.value = (st.granted ? '✓ 已持久化' : '⚠ 未持久化：磁盘紧张时浏览器可能自动清理') + use;
    persistGranted.value = !!st.granted;
  }
  async function copyDataDir() {
    if (dataBusy.copy) return;
    dataBusy.copy = true;
    try {
      const d = await Net.json('/data', { timeout: 15000 });
      const ok = await window.copyText(d.dir);
      dataMsg.value = ok ? '✓ 路径已复制：' + d.dir : '复制失败，路径见左边';
    } catch (e) { dataMsg.value = '读不到数据目录'; }
    finally { dataBusy.copy = false; }
  }
  function reloadDataInfo() { refreshDataInfo(); refreshPersistInfo(); refreshBackupCenter(); }
  async function askPersist() {
    const r = await DataSync.persist();
    dataMsg.value = r.granted ? '✓ 已获得持久化存储' : '浏览器没有授予（多用几次再来）';
    refreshPersistInfo();
  }
  async function pushData() {
    if (dataBusy.push) return;
    dataBusy.push = true; dataMsg.value = '正在写入…';
    try { const n = await DataSync.pushAll(); dataMsg.value = '✓ 已把本机数据写入 .data/（' + n + ' 项）'; }
    catch (e) { dataMsg.value = '失败：' + errText(e); }
    finally { dataBusy.push = false; refreshDataInfo(); }
  }
  async function pullData() {
    const ok = await Confirm.ask({ title: '从数据文件恢复？', danger: true, okLabel: '恢复并刷新',
      body: '会覆盖当前数据并自动刷新。覆盖前会在「数据与备份」留一份本机快照。' });
    if (!ok) return;
    if (dataBusy.pull) return;
    dataBusy.pull = true; dataMsg.value = '正在留一份快照…';
    try {
      await stopPendingSave();
      const snap = await snapshotBefore('从数据文件恢复');
      dataMsg.value = '正在恢复…';
      const n = await DataSync.pullAll();
      Toast.after('已从数据文件恢复 ' + n + ' 项（页面为此刷新了一次）' + undoNote(snap));
      reloadAfter(800);
    } catch (e) { dataMsg.value = '失败：' + errText(e); dataBusy.pull = false; }
  }
  /* v2 整包恒带服务端快照（业务键 / 资产索引 / 提示词归档 / 云同步状态），
     所以「要不要带归档」不再是一个选项 —— 少那一段就不算整包。
     唯一还能选的是本地文件字节（视频 / 参考音频那些大 Blob）。 */
  async function exportAll() {
    const pick = await Confirm.choose({
      title: '导出整包备份', body: '本地文件（视频、参考音频）要不要一起打包？',
      options: [
        { value: 'data', label: '只导出数据（推荐）', hint: '设置、历史、收藏、工作区 + 服务端整份快照；体积小' },
        { value: 'all', label: '连本地文件一起导出', hint: '再把 IndexedDB 里的大文件转成 base64，体积可能很大' },
      ],
    });
    if (!pick) return;
    if (dataBusy.exp) return;
    dataBusy.exp = true; dataMsg.value = '正在打包…';
    try {
      const pack = await DataSync.exportAll(pick === 'all');
      const json = JSON.stringify(pack);
      const name = 'ai-workbench-整包备份-v2-' + new Date().toISOString().slice(0, 10)
        + (pick === 'all' ? '-含文件' : '') + '.json';
      const blob = new Blob([json], { type: 'application/json' });
      Net.save(blob, name);
      const sp = (pack.server && pack.server.prompts) || {};
      const skipped = Number(sp.skipped) || 0;
      dataMsg.value = '✓ 已导出（' + mbOf(blob.size) + '，服务端 ' + Object.keys(pack.server.state || {}).length
        + ' 项业务键、提示词归档 ' + ((sp.files || []).length) + ' 份'
        + (skipped ? '（另有 ' + skipped + ' 份超出上限没带上）' : '') + '）';
    } catch (e) { dataMsg.value = '导出失败：' + errText(e); }
    finally { dataBusy.exp = false; }
  }
  function pickImportAll() { if (impAllFileEl.value) impAllFileEl.value.click(); }
  function onImportAllFile(e) {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const r = new FileReader();
    r.onload = async () => {
      try {
        const pack = JSON.parse(r.result);
        /* 版本闸门放在弹确认框之前：高版本的包连「将覆盖什么」都不该让人白读一遍。
           写入口 importAll 里还有同一道（调的是同一个 assertPack）。 */
        DataSync.assertPack(pack);
        const desc = DataSync.describePack(pack);
        const ok = await Confirm.ask({ title: '导入整包备份？', danger: true, okLabel: '导入并刷新',
          body: '会覆盖当前数据并自动刷新。覆盖前会在「数据与备份」留一份本机快照。 ' + desc.text });
        if (!ok) return;
        dataMsg.value = '正在留一份快照…';
        await stopPendingSave();
        await snapshotBefore('导入整包');
        dataMsg.value = '正在导入…';
        /* 服务端那一段先校验 checksum，对不上就一项都不写（DataSync.importAll 里排在最前）。 */
        const res = await DataSync.importAll(pack);
        Toast.after('已从备份导入：' + res.localStorage + ' 项浏览器数据'
          + (res.indexedDB ? '、' + res.indexedDB + ' 个本地文件' : '')
          + (res.server ? '；服务端 ' + res.server.written + ' 项业务键、归档 ' + res.server.prompts + ' 份' : '')
          + (res.failed ? '；⚠ 有 ' + res.failed + ' 项没写进去（本机存储写满或被占用）' : '')
          + '；恢复前的当前数据已另留一份快照（页面为此刷新了一次）');
        reloadAfter(900);
      } catch (err) { dataMsg.value = '导入失败：' + errText(err); }
    };
    r.onerror = () => { dataMsg.value = '读取文件失败'; };
    r.readAsText(f);
  }

  /* ---------- 云同步（WebDAV） ---------- */
  const CK = { url: 'sk_cloud_url', user: 'sk_cloud_user', pass: 'sk_cloud_pass', keys: 'sk_cloud_keys', prompts: 'sk_cloud_prompts' };
  /* 默认云端地址的唯一一份在代理侧（server/data-hub/cloud.js 的 CLOUD_DEFAULT_URL）：
     页面留空 → .env → 两处都没填才轮到它。这里只从 /cloud/status 取回来做输入提示，
     绝不预填进输入框 —— 预填会被当成「页面填了」，反而把 .env 写的地址压掉。 */
  const cloudUrl = ref('');
  const cloudDefaultUrl = ref('');
  const cloudUrlHint = computed(() => cloudDefaultUrl.value
    ? '留空 = 用 .env；都没填就用 ' + cloudDefaultUrl.value
    : '留空 = 用 .env；都没填用内置默认');
  const cloudUser = ref('');
  const cloudPass = ref('');
  const cloudKeys = ref(false);
  const cloudPrompts = ref(false);
  const cloudMsg = ref('');
  const cloudState = ref('读取同步状态…');
  const cloudBusy = reactive({ test: false, push: false, pull: false, sync: false });
  /* 三格与 .env 的 CLOUD_WEBDAV_* 一一对应：留空 = 请求头不带这一项、代理回退到 .env，
     地址那一格连 .env 也空时再由代理用内置默认；填了 = 以页面为准。
     本机没存过这个键、或存的就是空串，输入框都保持空（以前会把默认地址顶回来）。 */
  function initCloud() {
    const g = k => window.LS.get(CK[k]);
    cloudUrl.value = g('url') || '';
    cloudUser.value = g('user') || '';
    cloudPass.value = g('pass') || '';
    cloudKeys.value = g('keys') === '1';
    cloudPrompts.value = g('prompts') === '1';
  }
  /* 这五格里存的是云端地址、账号与应用密码：写盘走 `window.LS`（本机存储唯一包装），
     写不进去时必须当场说清 —— 否则界面显示「已保存」，下次同步又读回空配置。 */
  function saveCloud() {
    let okAll = true;
    for (const [k, v] of [
      [CK.url, String(cloudUrl.value || '').trim()],
      [CK.user, String(cloudUser.value || '').trim()],
      [CK.pass, String(cloudPass.value || '')],
      [CK.keys, cloudKeys.value ? '1' : '0'],
      [CK.prompts, cloudPrompts.value ? '1' : '0'],
    ]) if (!window.LS.set(k, v)) okAll = false;
    if (okAll) return true;
    cloudMsg.value = '✗ 云端设置没存进本机：本机存储写不进去。'
      + '这一次仍按当前填的走，但刷新后会回到旧配置。';
    return false;
  }
  function cloudHeaders() {
    saveCloud();
    /* 三格一律只在非空时才带请求头：留空的那一格由代理读 .env 补上，填了的压过 .env。 */
    const h = { 'Content-Type': 'application/json' };
    const u = String(cloudUrl.value || '').trim(), n = String(cloudUser.value || '').trim(), p = String(cloudPass.value || '');
    if (u) h['x-cloud-url'] = u;
    if (n) h['x-cloud-user'] = n;
    if (p) h['x-cloud-pass'] = p;
    if (cloudKeys.value) h['x-cloud-keys'] = '1';
    return h;
  }
  /* 归档目录不在正文里：代理按库根现算「提示词\」，页面没有第二个位置可发。 */
  const cloudBody = () => JSON.stringify(cloudPrompts.value ? { prompts: 1 } : {});
  /* 一次云端操作最多等 5 分钟。以前是 timeout:0（永不超时）又没有 AbortController：
     WebDAV 卡住时这一页会永远停在「处理中…」，只能刷新页面才能恢复。
     上限取 5 分钟而不是 2 分钟，是因为第一次同步可能整包搬提示词归档 ——
     两分钟会误伤一次本来在正常跑的操作（中止只是不再等，代理那一头还在跑，话要说清）。 */
  const CLOUD_MAX_MS = 300000;
  const cloudCtl = { test: null, push: null, pull: null, sync: null };
  /* 忙的时候那颗按钮就变成「中止这次」：不需要用户去找第二处入口 */
  function cloudAbort(cmd) {
    const c = cmd ? cloudCtl[cmd] : null;
    if (!c) return;
    try { c.abort(); } catch (e) {}
  }
  async function cloudCall(cmd) {
    /* 云端操作互斥：push 与 pull 同时跑会互相覆盖对方刚同步的结果。 */
    if (Object.values(cloudBusy).some(Boolean)) return;
    cloudBusy[cmd] = true; cloudMsg.value = '';
    const ctl = new AbortController(); cloudCtl[cmd] = ctl;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; try { ctl.abort(); } catch (e) {} }, CLOUD_MAX_MS);
    try {
      const r = await Net.fetch('/cloud/' + cmd, { method: 'POST', headers: cloudHeaders(), body: cloudBody(), timeout: 0, retry: 0, signal: ctl.signal });
      const d = await r.json();
      if (!r.ok) throw new Error((d.error && d.error.message) || ('HTTP ' + r.status));
      let extra = '';
      if ((d.overwritten || []).length) {
        const list = d.overwritten.slice(0, 4).join('、') + (d.overwritten.length > 4 ? '…' : '');
        extra += '；用云端覆盖了本机较旧的 ' + d.overwritten.length + ' 份（覆盖前已留一份本机快照：' + list + '）';
      }
      if ((d.averted || []).length) {
        extra += '；另有 ' + d.averted.length + ' 份' + (cmd === 'push'
          ? '云端更新，本次没上传'
          : '本机更新，本次没下载');
      }
      if ((d.conflicts || []).length) {
        extra += '；' + d.conflicts.length + ' 份两边都改过，列为冲突待选择';
      }
      if ((d.autoPicked || []).length) {
        extra += '；' + d.autoPicked.length + ' 份首次同步按时间取了较新的一份（' + d.autoPicked.slice(0, 3).join('、') + (d.autoPicked.length > 3 ? '…' : '') + '）';
      }
      if (d.prompts) {
        const p = d.prompts;
        if (p.error) extra += '；提示词归档没同步：' + p.error;
        else {
          if (p.up) extra += '；归档上传 ' + p.up + ' 份';
          if (p.down) extra += '；归档下载 ' + p.down + ' 份';
          if (p.onlyRemote) extra += '；云端有 ' + p.onlyRemote + ' 份这次没拿下来'
            + (cmd === 'push' ? '（这次只上传；点「↓ 从云端下载」或「⇅ 一键双向同步」取回）' : '');
          if (p.failed && p.failed.length) extra += '；归档 ' + p.failed.length + ' 份失败：' + p.failed.slice(0, 3).join('、') + (p.failed.length > 3 ? '…' : '');
        }
      } else if (cloudPrompts.value) {
        extra += '；提示词归档没有参与这次同步';
      }
      const note = (d.message || '完成') + extra;
      cloudMsg.value = '✓ ' + note;
      if ((cmd === 'pull' || cmd === 'sync') && (d.down || d.count)) {
        try { DataSync.resetBootFlags(); } catch (e) {}
        Toast.after(note + '（页面为此刷新了一次）');
        reloadAfter(900);
      }
      refreshDataInfo();
      refreshCloudPanel();
    } catch (e) {
      const m = String(errText(e)|| '');
      cloudMsg.value = timedOut
        ? '✗ 等了满 ' + Math.round(CLOUD_MAX_MS / 1000) + ' 秒还没回来，已经不等了。'
          + '代理那一头可能仍在跑：先看下面的同步状态，别连着重发。'
        : /^请求已取消/.test(m)
          ? '✗ 已中止这次等待：代理那一头仍在跑，先看下面的同步状态。'
          : '✗ ' + m;
    }
    finally { clearTimeout(timer); cloudCtl[cmd] = null; cloudBusy[cmd] = false; }
  }
  async function cloudPush() { await DataSync.flush(); cloudCall('push'); }
  async function cloudSync() { await DataSync.flush(); cloudCall('sync'); }
  async function cloudPull() {
    const ok = await Confirm.ask({ title: '从云端下载？', danger: true, okLabel: '下载并刷新',
      body: '云端比本机新的数据会覆盖到本机（含 .data/ 数据文件），然后自动刷新页面。' });
    if (ok) cloudCall('pull');
  }
  const fmtTime = ts => window.fmtWhenSec(ts) || '—';
  const escH = s => window.esc(s);
  const panelBox = title => '<div class="cloud-box">'
    + '<div class="cb-title">' + title + '</div>';
  let cloudPanelSeq = 0;
  async function refreshCloudPanel() {
    if (!cloudState) return;
    const seq = ++cloudPanelSeq;
    let d = null;
    try { d = await Net.json('/cloud/status', { timeout: 10000 }); }
    catch (e) { if (seq === cloudPanelSeq) cloudState.value = '读不到同步状态（代理没在运行？）'; return; }
    if (seq !== cloudPanelSeq) return;
    /* 默认地址只从代理这一份拿，页面不写第二遍；代理是老版本时保留旧提示文案。 */
    cloudDefaultUrl.value = String(d.defaultUrl || '');
    cloudState.value = (d.lastAt ? '上次同步 ' + fmtTime(d.lastAt) + '：' + (d.lastResult || '') : '还没有同步过')
      + (d.envConfigured ? ' · 凭据在代理侧（账号密码留空即用）' : '')
      + (d.prompts ? (d.prompts.error ? '；提示词归档：' + d.prompts.error
        : '；提示词归档 ' + d.prompts.count + ' 份' + (cloudPrompts.value ? ' · 随同步' : ' · 未随同步'))
        : '');
    /* 冲突：每条两个按钮，选完立即执行（选云端会先留一份本机快照） */
    const cf = d.conflicts || [];
    const cBox = cloudConflictsEl.value;
    if (cBox) {
      /* 整块是 innerHTML 重来的：一份冲突选完，那一行没了（面板可能整块塌掉）——
         用户就站在这块上面点的手，塌掉的又是他视野上方的东西，得按锚点把那一行钉住。
         这一页在滚的是右边那条文档，所以点名它。 */
      window.Wb.viewport.keep(setDocEl.value, () => {
        if (!cf.length) { cBox.innerHTML = ''; return; }
        cBox.innerHTML = panelBox('冲突待选择（' + cf.length + ' 份）')
          + cf.map(x => '<div class="cloud-row">'
            + '<span class="cloud-key">' + escH(x.key) + '</span>'
            + '<span class="cloud-meta">本机 ' + escH(fmtTime(x.localTs)) + ' ／ 云端 ' + escH(fmtTime(x.remoteTs)) + '</span>'
            + '<button type="button" class="ghost mini xs" data-cf="' + escH(x.key) + '" data-side="local">用本机覆盖云端</button>'
            + '<button type="button" class="ghost mini xs" data-cf="' + escH(x.key) + '" data-side="remote">用云端覆盖本机</button>'
            + '</div>').join('') + '</div>';
        cBox.querySelectorAll('[data-cf]').forEach(b => {
          b.onclick = async () => {
            const key = b.dataset.cf, side = b.dataset.side;
            if (side === 'remote') {
              const ok = await Confirm.ask({ title: '用云端版本覆盖本机？', danger: true, okLabel: '覆盖本机',
                body: '会覆盖本机这份数据（覆盖前自动留一份本机快照可恢复），然后刷新页面。' });
              if (!ok) return;
            }
            b.disabled = true;
            try {
              const r = await Net.fetch('/cloud/resolve', { method: 'POST', headers: cloudHeaders(), body: JSON.stringify({ key, side }), timeout: 60000, retry: 0 });
              const rd = await r.json();
              if (!r.ok) throw new Error((rd.error && rd.error.message) || ('HTTP ' + r.status));
              if (side === 'remote') {
                /* 只有「用云端覆盖本机」才需要刷新（那一份数据要重新进浏览器）。 */
                Toast.after((rd.message || '已用云端版本覆盖本机') + '（页面为此刷新了一次）');
                try { DataSync.resetBootFlags(); } catch (e) {}
                reloadAfter(900);
              } else {
                cloudMsg.value = '✓ ' + (rd.message || '已用本机覆盖云端');
                refreshCloudPanel();
              }
            } catch (e) { Toast.err('解决冲突失败：' + errText(e)); b.disabled = false; }
          };
        });
      });
    }
  }

  return {
    dataInfo, dataInfoTitle, dataMsg, persistInfo, persistGranted, dataBusy,
    backupInfo, backupMsg, backupRows, backupBusy, refreshBackupCenter,
    createBackup, verifyBackup, refreshDataInfo, refreshPersistInfo, copyDataDir,
    reloadDataInfo, askPersist, pushData, pullData, exportAll, pickImportAll, onImportAllFile,
    cloudUrl, cloudUrlHint, cloudUser, cloudPass, cloudKeys, cloudPrompts, cloudMsg,
    cloudState, cloudBusy, initCloud, saveCloud, cloudCall, cloudAbort,
    cloudPush, cloudSync, cloudPull, refreshCloudPanel,
  };
}
