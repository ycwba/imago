/* 设置页域：设置导入 / 导出 / 恢复默认 —— 由 settings.js 按卡片域机械拆出（纯搬移，不改逻辑与文案）。
   跨域依赖只走 createSettingsTransfer(deps) 递入；后建域的函数由装配层给转发、调用时现取，
   与拆分前同一闭包里函数声明提升同义。注册表与环境密钥住 state.js。 */

export function createSettingsTransfer(deps) {
  const {
    impSetFileEl, flushPending, stopPendingSave, saveStateOf, setSkLeaving,
  } = deps;

  /* ---------- 设置导入 / 导出 / 恢复默认 ---------- */
  /* 「什么算设置」只问 ui.js 的 UI_PREFS：导出、导入过滤、恢复默认三处同一套判据。
     认不出的键一律 false（不说「能动」）—— 设置声明没加载出来时宁可这次什么都不导。 */
  const isSettingKey = k => !!(window.UI_PREFS && window.UI_PREFS.exportOf) && window.UI_PREFS.exportOf(k);
  const RESET_KEEP = (window.UI_PREFS && window.UI_PREFS.keepKeys) ? window.UI_PREFS.keepKeys() : [];
  function exportSettings(includeKeys) {
    const out = {};
    for (const k of window.LS.keys()) {
      if (!k) continue;
      if (!isSettingKey(k)) continue;
      if (!includeKeys && window.UI_PREFS.secretOf(k)) continue;
      out[k] = window.LS.get(k);
    }
    return { type: 'ai-workbench-settings', version: 1, ts: new Date().toISOString(), includeKeys: !!includeKeys, data: out };
  }
  /* 覆盖前的唯一退路：代理的快照仓（.data/backup.json）。
     以前是往浏览器下载目录丢一份 JSON —— 下载可能被拦、可能被清理，而且没人看得见
     它到底存没存成。现在统一留一份带校验和的快照，设置页那张卡随时能列出来恢复。
     留不成不拦路，但回执必须如实说「这一次撤不回来」。 */
  async function snapshotBefore(tag) {
    try {
      const r = await DataSync.backupCreate('before-' + tag);
      return (r && r.id) ? String(r.id) : '';
    } catch (e) { return ''; }
  }
  const undoNote = snap => snap
    ? '。撤销：到「数据与备份」恢复快照 ' + snap
    : '。⚠ 覆盖前没能留下快照，这一次撤不回来';
  async function exportSetup() {
    const flushed = await flushPending();
    if (flushed !== 'ok') {
      Toast.err('设置没能完整存进本机：' + (saveStateOf().failed || saveStateOf().skipped) + '。先处理好再导出，免得导出的是旧值。');
      return;
    }
    const withKeys = await Confirm.choose({
      title: '导出设置', body: '平台密钥要不要一起导出？',
      options: [
        { value: 'nokeys', label: '不含密钥（推荐）', hint: '只导接口地址、目录、分页、润色指令等设置' },
        { value: 'keys', label: '含密钥', hint: '文件里会有明文密钥，别外传' },
      ],
    });
    if (!withKeys) return;
    const pack = exportSettings(withKeys === 'keys');
    /* 与 resetSetup 的 fail-safe 对称：声明缺失时 isSettingKey 恒 false，导出会是
       一份空 data —— 看起来成功、实际什么都没带走，宁可当场拒绝。 */
    if (!(window.UI_PREFS && window.UI_PREFS.exportOf) && !Object.keys(pack.data || {}).length) {
      Toast.err('设置声明没加载出来，这次什么都没导出');
      return;
    }
    const json = JSON.stringify(pack, null, 2);
    const name = 'ai-workbench-设置-' + new Date().toISOString().slice(0, 10) + '.json';
    Net.save(new Blob([json], { type: 'application/json' }), name);
    Toast.receipt('已导出设置' + (withKeys === 'keys' ? '（含密钥）' : ''));
  }
  function pickImportSetup() { if (impSetFileEl.value) impSetFileEl.value.click(); }
  function onImportSetupFile(e) {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const r = new FileReader();
    r.onload = async () => {
      try {
        const d = JSON.parse(r.result);
        if (!d || !['ai-workbench-settings', 'sparkcine-settings'].includes(d.type) || !d.data) throw new Error('不是本工具导出的设置文件');
        const n = Object.keys(d.data).length;
        const extra = Object.keys(d.data).filter(k => !isSettingKey(k));
        const ok = await Confirm.ask({ title: '导入设置', okLabel: '导入并覆盖',
          body: '将写入 ' + (n - extra.length) + ' 项设置，同名项覆盖，然后刷新页面。'
            + (extra.length ? '\n文件里另有 ' + extra.length + ' 项不是设置项，会跳过：'
              + extra.slice(0, 5).join('、') + (extra.length > 5 ? ' 等' : '') : '') });
        if (!ok) return;
        await stopPendingSave();
        const snap = await snapshotBefore('导入设置');
        const bad = [];
        Object.entries(d.data).forEach(([k, v]) => {
          if (extra.includes(k)) return;
          if (!window.LS.set(k, v)) bad.push(k);
        });
        const wrote = n - bad.length - extra.length;
        if (bad.length) {
          Toast.after('已导入 ' + wrote + ' 项，' + bad.length + ' 项没写进去（本机存储满，先清一点再试）：'
            + bad.slice(0, 3).join('、') + (bad.length > 3 ? ' 等' : '')
            + undoNote(snap), 'err');
        } else if (extra.length) {
          Toast.after('已导入 ' + wrote + ' 项；文件里另有 ' + extra.length + ' 项不是设置（' + extra.slice(0, 3).join('、')
            + (extra.length > 3 ? ' 等' : '') + '），已跳过'
            + undoNote(snap));
        } else {
          Toast.after('已导入 ' + wrote + ' 项设置（页面为此刷新了一次）'
            + undoNote(snap));
        }
        reloadAfter(900);
      } catch (err) { Toast.err('导入失败：' + errText(err)); }
    };
    r.onerror = () => Toast.err('读取文件失败');
    r.readAsText(f);
  }
  async function resetSetup() {
    /* fail-safe：声明缺失时 isSettingKey 恒 false、RESET_KEEP 为空 —— 看起来「清了」其实什么都没清；
       反过来要是哪天判反了就会把不该清的清掉。宁可当场拒绝这一次。 */
    if (!window.UI_PREFS || !window.UI_PREFS.exportOf || !window.UI_PREFS.keepKeys) {
      Toast.err('设置声明没加载出来，这次「恢复默认」没有执行');
      return;
    }
    const ok = await Confirm.ask({ title: '恢复默认设置？', danger: true, okLabel: '清空设置',
      body: '会清掉：密钥、接口地址与型号、自定义供应商、润色指令、分页、网络与分栏等全部设置。\n'
        + '不会清掉：主题、视图偏好、生成历史、资产、收藏与素材库。\n'
        + '清空前会在「数据与备份」留一份本机快照，随时能撤回。' });
    if (!ok) return;
    await stopPendingSave();
    const snap = await snapshotBefore('恢复默认');
    const n = Store.sweep(k => !RESET_KEEP.includes(k) && isSettingKey(k));
    Toast.after('已清除 ' + n + ' 项设置，其余各项回到内置默认（页面为此刷新了一次）'
      + undoNote(snap));
    reloadAfter(800);
  }
  async function reloadAfter(ms) {
    setSkLeaving(true);
    await stopPendingSave();
    setTimeout(() => location.reload(), ms || 800);
  }

  return {
    exportSetup, pickImportSetup, onImportSetupFile, resetSetup,
    snapshotBefore, undoNote, reloadAfter,
  };
}
