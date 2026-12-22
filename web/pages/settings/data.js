/* 设置页域：数据与备份（备份中心） —— 由 settings.js 按卡片域机械拆出（纯搬移，不改逻辑与文案）。
   跨域依赖只走 createSettingsData(deps) 递入；后建域的函数由装配层给转发、调用时现取，
   与拆分前同一闭包里函数声明提升同义。注册表与环境密钥住 state.js。 */
import { ref, reactive } from '../../../vue.runtime.esm-browser.prod.js';

export function createSettingsData(deps) {
  const {
    backupListEl, impAllFileEl, mbOf,
    stopPendingSave, reloadAfter, snapshotBefore, undoNote,
  } = deps;

  /* ---------- 数据与备份 ---------- */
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
      + rows.map(x => '<div class="snap-row">'
        + '<span class="snap-key">' + escH(x.reason) + '</span>'
        + '<span class="snap-meta">' + escH(fmtTime(x.ts)) + ' · ' + Number(x.keys || 0) + ' 键 / '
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
  /* v2 整包恒带服务端快照（业务键 / 资产索引 / 提示词归档，不含密钥），
     所以「要不要带归档」不再是一个选项 —— 少那一段就不算整包。
     唯一还能选的是本地文件字节（视频 / 参考音频那些大 Blob）。 */
  async function exportAll() {
    const pick = await Confirm.choose({
      title: '导出整包备份', body: '整包不含密钥（导入后需重填）。本地文件（视频、参考音频）要不要一起打包？',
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

  const fmtTime = ts => window.fmtWhenSec(ts) || '—';
  const escH = s => window.esc(s);
  const panelBox = title => '<div class="snap-box">'
    + '<div class="cb-title">' + title + '</div>';

  return {
    dataInfo, dataInfoTitle, dataMsg, persistInfo, persistGranted, dataBusy,
    backupInfo, backupMsg, backupRows, backupBusy, refreshBackupCenter,
    createBackup, verifyBackup, refreshDataInfo, refreshPersistInfo, copyDataDir,
    reloadDataInfo, askPersist, pushData, pullData, exportAll, pickImportAll, onImportAllFile,
  };
}
