/* 设置页域：自动保存管线（触发 / 合并 / 写盘实现）与注册表装载 —— 由 settings.js 按卡片域机械拆出（纯搬移，不改逻辑与文案）。
   跨域依赖只走 createSettingsSave(deps) 递入；后建域的函数由装配层给转发、调用时现取，
   与拆分前同一闭包里函数声明提升同义。注册表与环境密钥住 state.js。 */
import { REG, setREG, setEnvInfo } from './state.js';

export function createSettingsSave(deps) {
  const {
    rootEl, saveText, saveKind, qa, SAVE_DEBOUNCE_MS,
    cusFamilies, cusDefaultModels, renderCus,
    renderProv, refreshProvNotes, keyDraft, keyCleared, acctOffSet, textPick, setTextPick,
    syncServiceProvs, cleanKey, textFormOf,
    saveManifestRows, savePageSettings, saveUiPrefs, saveCharsSet,
    asrSig, searchSig, saveAsr, saveSearch, asrSavedSigOf, searchSavedSigOf,
  } = deps;

  /* ---------- 改完一项就自动存本机 ----------
     三条不能各自漂一处的性质：① 打字中途不存（触发只有 change 委托）；
     ② 一次只跑一趟（跑的时候又改了 → 结束后再跑一趟）；
     ③ 没存成要看得见（顶栏那一格常驻，外壳的 `__spaDirty` 据此继续拦切页）。 */
  let saveTimer = null, saveOkTimer = null, saveRun = null, saveAgain = false;
  let savePending = false, saveFailed = '', saveSkipped = '', saveOkAt = 0, skLeaving = false;

  function paintSaveState() {
    const fresh = saveOkAt && (Date.now() - saveOkAt < 4200);
    saveKind.value = saveFailed ? 'err' : (saveSkipped || savePending) ? 'wait' : fresh ? 'ok' : '';
    saveText.value = saveFailed ? '没存进本机：' + saveFailed
      : saveSkipped ? '这几项没写进去：' + saveSkipped
      : savePending ? '正在存进本机…'
      : fresh ? '✓ 已存本机'
      : '改一项就自动存本机';
  }
  function markChanged() {
    if (skLeaving) return;
    savePending = true;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(runSave, SAVE_DEBOUNCE_MS);
    paintSaveState();
  }
  /* 唯一的触发口：「这一项改完了」。只认落在本组件里的控件 —— 外壳同一份文档里
     还有侧栏与 AI 助手，它们也有输入框，不能拿它们的改动来存设置。 */
  function onRootChange(e) {
    const t = e && e.target;
    if (!t || !rootEl.value || !rootEl.value.contains(t)) return;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName || '')) markChanged();
  }
  async function runSave() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    if (saveRun) { saveAgain = true; return saveRun; }
    saveRun = (async () => {
      do {
        saveAgain = false;
        try { await saveAllNow(); }
        catch (err) { saveFailed = '这一趟自动保存被打断：' + String(errText(err)).slice(0, 90); }
        if (!saveFailed && !saveSkipped && !saveTimer && !saveAgain) saveOkAt = Date.now();
      } while (saveAgain);
      saveRun = null;
      savePending = !!saveTimer;
      paintSaveState();
      if (saveOkTimer) clearTimeout(saveOkTimer);
      if (saveOkAt) saveOkTimer = setTimeout(paintSaveState, 4300);
    })();
    return saveRun;
  }
  /* 三态：'ok' 全存进去了 / 'skipped' 有几项没写进去 / 'failed' 整趟没存成。
     导出这类「拿盘上值打包」的动作必须分清 skipped，不能把旧值当新值带走。 */
  async function flushPending() {
    if (saveTimer || saveFailed || saveSkipped) {
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      await runSave();
    } else if (saveRun) await saveRun;
    return saveFailed ? 'failed' : saveSkipped ? 'skipped' : 'ok';
  }
  function dropPending() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    savePending = false;
  }
  async function stopPendingSave() {
    dropPending();
    if (saveRun) await saveRun;
  }
  /* ---------- 旧供应商数据的最后一次搬迁 ----------
     旧版本有两条落盘形状：一条只有 `kind + shape + models`，以及「给已有账号补识别 / 搜索」
     的 `keyId + extras[]`。新实现只认 `caps[]`，启动时一次性把两者转过来，随后删掉
     更老的 `sk_caps_<keyId>`（那一份连型号都没有，已无法还原成可用声明）。
     搬迁失败不抛：下一次启动再试，界面上按空清单画，不拿旧形状当第二套真相。 */
  function migrateProviderStorage() {
    let changed = false;
    try {
      window.LS.keys().filter(k => k.indexOf('sk_caps_') === 0).forEach(k => {
        window.LS.del(k);
        /* 这一枚也可能是服务器镜像里的旧键：只删本机的话，下次开机 DataSync 又把它拉回来。 */
        try {
          if (window.Net && Net.fetch) {
            Net.fetch('/data/' + encodeURIComponent(k) + '?nobak=1', { method: 'DELETE', timeout: 8000, retry: 0 })
              .catch(() => {});
          }
        } catch (e) { /* 镜像删不掉下次启动会再清一遍，不拦本机这次搬迁 */ }
        changed = true;
      });
      const list = Api.customList();
      let dirty = false;
      list.forEach(e => {
        if (!e || typeof e !== 'object') return;
        if (Array.isArray(e.caps) && e.caps.length) {
          let changedCaps = false;
          const next = [];
          e.caps.forEach(c => {
            if (!c || typeof c !== 'object') return;
            const kind = String(c.kind || '');
            if (kind === 'text' && (c.asr || c.search)) {
              const textCap = { ...c };
              delete textCap.asr; delete textCap.search;
              next.push(textCap);
              ['asr', 'search'].forEach(field => {
                if (!c[field]) return;
                const from = String((c[field] && c[field].from) || '');
                const fams = cusFamilies(field);
                const shapeId = (fams.find(f => f.template === from) || {}).id || '';
                next.push({ kind: field, shape: from, shapeId, models: cusDefaultModels(field, shapeId) });
              });
              changedCaps = true;
            } else next.push(c);
          });
          if (changedCaps) { e.caps = next; dirty = true; }
          if ('extras' in e) { delete e.extras; dirty = true; }
          return;
        }
        const caps = [];
        if (e.kind && e.shape) {
          caps.push({ kind: e.kind, shape: e.shape, shapeId: e.shapeId || '', models: e.models || [] });
        }
        if (Array.isArray(e.extras)) {
          e.extras.forEach(x => {
            const kind = String((x && x.kind) || '');
            if (kind !== 'asr' && kind !== 'search') return;
            const from = String((x && x.from) || '');
            const fams = cusFamilies(kind);
            const shapeId = (fams.find(f => f.template === from) || {}).id || '';
            caps.push({ kind, shape: from, shapeId, models: cusDefaultModels(kind, shapeId) });
          });
        }
        if (!caps.length) return;
        e.caps = caps;
        delete e.kind; delete e.shape; delete e.shapeId; delete e.models; delete e.extras;
        dirty = true;
      });
      if (dirty) { Api.customSet(list); changed = true; }
    } catch (e) { /* 搬迁不成功就照空清单画，下一次启动再试 */ }
    return changed;
  }
  async function loadReg() {
    try { setREG(await Api.registry()); } catch (e) { setREG(null); }
    if (window.Api) Api.setRegistry(REG);
    try { setEnvInfo((window.Api && Api.envStatus) ? await Api.envStatus() : {}); } catch (e) { setEnvInfo({}); }
    const migrated = migrateProviderStorage();
    if (migrated) {
      try { Api.clearCaches(); setREG(await Api.registry()); } catch (e) { /* 刷新失败：下一次进设置页再来 */ }
      if (window.Api) Api.setRegistry(REG);
    }
    renderProv();
    renderCus();
    syncServiceProvs();
  }

  /* ---------- 自动保存**写盘的那一份实现**：屏幕上这一份表单整个扫进 localStorage ----------
     每一项都走 W / Wdel 两个口：单项失败只记下这一项、不拖累其它项；
     结尾把失败的键逐条报出来（顶栏那一句常驻，见 paintSaveState）。 */
  async function saveAllNow() {
    saveFailed = ''; saveSkipped = '';
    const tpBefore = textFormOf() ? textFormOf().prov() : null;
    const failedKeys = [];
    const W = (k, v) => { if (window.LS.set(k, v)) return true; if (failedKeys.indexOf(k) < 0) failedKeys.push(k); return false; };
    const Wdel = k => { if (window.LS.del(k)) return true; if (failedKeys.indexOf(k) < 0) failedKeys.push(k); return false; };
    /* 开写之前先探一下配额：已经满时下面几十项会逐项失败，报一长串键名不如当场说清。
       `LS.set` 把「写不进去」变成 false，探针按返回值判，不再靠异常。 */
    window.LS.del('_probe_write');   // 清掉旧版探针可能留下的残键
    const probeKey = '_probe_write_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    let quotaDead = !window.LS.set(probeKey, '1');
    window.LS.del(probeKey);
    if (quotaDead) {
      saveFailed = '本机存储满，先清缓存。';
      paintSaveState();
      return false;
    }
    const skipped = [];
    /* 先把「本轮改过、但此刻没画出来」的草稿落盘（筛选芯片会把卡片收起来）。
       密钥与「验证」走同一份 cleanKey —— 以前落盘存原值、验证用清洗值，
       粘贴带 `Bearer ` 前缀的密钥（厂商控制台大多这么给）验证 ✓ 通过、
       之后所有润色 / 识图 / 助手请求 401，用户以为是自己配错了。 */
    const domKeys = new Set(qa('[data-key]').map(i => i.dataset.key));
    /* 草稿只清真落盘的：写失败还清掉，不在 DOM 上的密钥就此丢失且无从重试。 */
    for (const [kid, v] of [...keyDraft]) {
      if (domKeys.has(kid)) continue;
      if (!cleanKey(v) || W('sk_key_' + kid, cleanKey(v))) keyDraft.delete(kid);
    }
    for (const kid of [...keyCleared]) {
      if (!domKeys.has(kid) && Wdel('sk_key_' + kid)) keyCleared.delete(kid);
    }
    if (textFormOf() && textFormOf().flushDrafts) textFormOf().flushDrafts(W, Wdel, skipped, domKeys);
    qa('[data-key]').forEach(inp => {
      const ok = cleanKey(inp.value)
        ? W('sk_key_' + inp.dataset.key, cleanKey(inp.value))
        : Wdel('sk_key_' + inp.dataset.key);
      if (ok) { keyDraft.delete(inp.dataset.key); keyCleared.delete(inp.dataset.key); }
    });
    /* 「暂时不用」在这里落盘（表单里其它地方一律不写盘）。先补「点过但此刻没画出来」的那几家：
       筛选芯片把卡片收起来时 DOM 里没有它们的勾选框，不清草稿下一次重画又会按盘上的旧值弹回。 */
    const domOff = new Set(qa('[data-off]').map(cb => cb.dataset.off));
    for (const [kid, v] of [...acctOffSet]) {
      if (domOff.has(kid)) continue;
      if (v ? W('sk_off_' + kid, '1') : Wdel('sk_off_' + kid)) acctOffSet.delete(kid);
    }
    qa('[data-off]').forEach(cb => {
      const ok = cb.checked ? W('sk_off_' + cb.dataset.off, '1') : Wdel('sk_off_' + cb.dataset.off);
      if (ok) acctOffSet.delete(cb.dataset.off);
    });
    /* 侧栏余额勾选：在现有名单上按这一行勾选增删，再顺手剪掉已经不存在的 kid。 */
    if (window.SbBal) {
      const off = new Set(SbBal.off());
      qa('[data-bal]').forEach(cb => { if (cb.checked) off.delete(cb.dataset.bal); else off.add(cb.dataset.bal); });
      const live = new Set((REG.providers || []).map(p => p.keyId || p.id));
      const balOut = SbBal.setList([...off].filter(k => live.has(k)));
      if (balOut && balOut.ok === false && failedKeys.indexOf('sb_bal_off') < 0) failedKeys.push('sb_bal_off');
    }
    /* 「作用文字 AI」= 点某一张卡上「文字对话」那一格的状态牌（单选档换主位）。
       换一家会整块重画，DOM 里已经没有刚点中那一块，所以这一项由草稿带着落盘。 */
    const tp = textFormOf() ? textFormOf().prov() : null;
    if (tp) {
      const pick = textPick();
      let pickOk = true;
      if (pick) pickOk = W(TextAI.provKey(), pick);
      else if (!window.LS.get(TextAI.provKey())) pickOk = W(TextAI.provKey(), tp.id);
      if (pickOk) { setTextPick(''); TextAI.setFormOverride(tp, null); }
    }
    /* 型号：每张卡上自己那个下拉，存进这一家的 sk_model_<keyId>（不按「当前那一家」筛）。 */
    qa('[data-tmodel]').forEach(sel => {
      const kid = sel.dataset.tmodel, m = sel.value;
      if (!m) return;
      const p = textFormOf() ? textFormOf().textProvOf(kid) : null;
      if (p && TextAI.ownsModel && !TextAI.ownsModel(p, m, textFormOf().fetchedOf(p))) {
        skipped.push('型号「' + m + '」（不属于' + (p.name || '这一家') + '）');
      } else if (W('sk_model_' + kid, m) && textFormOf() && textFormOf().dropDraft) {
        textFormOf().dropDraft(kid);
      }
    });
    /* 清单声明的那几行（润色反问 + AI 助手四颗开关 + 产物档位 + 左栏两块 + 网络三档数值）：
       值按 SET_ROWS 声明的三态现写，新增一行不用再回到这里补一句 W()。 */
    saveManifestRows(W, Wdel);
    const pgChanged = savePageSettings(W);
    saveUiPrefs(W, Wdel);
    saveCharsSet(W, Wdel);
    /* 语音识别 / 联网搜索：这两组不落 localStorage，改完也要跟着这一趟自动保存走
       （值真变过才发请求，没改不空跑）。存不进去就并进 skipped —— 页脚那句回执必须说实话。
       签名推进在 saveAsr / saveSearch 内部（手动那颗按钮走的是同一条），这里只留「变没变」这一道闸，
       不再在外层抄第二份账：手动存完之后外层还留着旧签名，下一次自动保存就把同一组值原样再发一遍。 */
    if (asrSig() !== asrSavedSigOf() && !(await saveAsr())) {
      skipped.push('语音识别那一张卡');
    }
    if (searchSig() !== searchSavedSigOf() && !(await saveSearch())) {
      skipped.push('联网搜索那一张卡');
    }
    const bad2 = skipped.concat(failedKeys.map(k => k + '（本机存不下）'));
    saveSkipped = bad2.length
      ? bad2.slice(0, 6).join('、') + (bad2.length > 6 ? ' 等 ' + bad2.length + ' 项' : '')
      : '';
    paintSaveState();
    /* 存完只**就地**重问「密钥来源」那一行与汇总，不整块 renderProv()（会把手指底下的节点换掉）。
       例外：换了「作用文字 AI」那一家必须重画（识图只画在当前那一家卡上）。 */
    refreshProvNotes();
    if ((textFormOf() ? textFormOf().prov() : null) !== tpBefore) renderProv();
    if (pgChanged) Toast.warn('分页档位存好了 —— 要刷新页面才生效', 5000);
    return failedKeys.length === 0;
  }

  return {
    markChanged, flushPending, stopPendingSave, loadReg, onRootChange, paintSaveState,
    saveStateOf: () => ({ pending: savePending, failed: saveFailed, skipped: saveSkipped, leaving: skLeaving }),
    setSkLeaving: v => { skLeaving = v; },
    disposeSave: () => { if (saveTimer) clearTimeout(saveTimer); if (saveOkTimer) clearTimeout(saveOkTimer); },
  };
}
