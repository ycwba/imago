/* 设置页域：偏好卡片（分页 / 外观 / 产物存放 / 素材库 / 网络 / 清单行） —— 由 settings.js 按卡片域机械拆出（纯搬移，不改逻辑与文案）。
   跨域依赖只走 createSettingsPrefs(deps) 递入；后建域的函数由装配层给转发、调用时现取，
   与拆分前同一闭包里函数声明提升同义。注册表与环境密钥住 state.js。 */
import { reactive } from '../../../vue.runtime.esm-browser.prod.js';
import { REG } from './state.js';

/* 步进器（.ui-stepper）± 点法只有一份：改 input 值后派发 change，
   各宿主原有的 change 监听（写盘 / 网络参数）照常收到。 */
if (!document.documentElement.dataset.stepperBound) {
  document.documentElement.dataset.stepperBound = '1';
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('.ui-stepper [data-step]');
    if (!b || b.disabled) return;
    const inp = b.parentElement.querySelector('input');
    if (!inp) return;
    const step = Number(inp.step) || 1;
    let v = (Number(inp.value) || 0) + Number(b.dataset.step) * step;
    if (inp.min !== '') v = Math.max(Number(inp.min), v);
    if (inp.max !== '') v = Math.min(Number(inp.max), v);
    inp.value = String(Math.round(v * 1000) / 1000);
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
const stepperHTML = inner => '<span class="ui-stepper"><button type="button" data-step="-1" aria-label="减小">−</button>'
  + inner + '<button type="button" data-step="1" aria-label="增大">+</button></span>';
const switchHTML = (attr, key, on, label) => '<button type="button" class="ui-switch" role="switch" '
  + attr + '="' + window.esc(key) + '" aria-checked="' + (on ? 'true' : 'false')
  + '" aria-label="' + window.esc(label) + '"></button>';

export function createSettingsPrefs(deps) {
  const {
    assistantBoxEl, charsBoxEl, netBoxEl, pageBoxEl, polishBoxEl,
    storePrefsBoxEl, storeRowsEl, uiPrefsBoxEl, q, qa, mbOf, SET_ROWS,
    markChanged, refreshPrompt, syncNav,
  } = deps;

  /* ---------- 列表分页 ---------- */
  function renderPageSettings() {
    const box = pageBoxEl.value;
    if (!box) return;
    const rows = window.PAGE_TARGETS.rows, SZ = window.PAGE_TARGETS.size, MD = window.PAGE_TARGETS.modes;
    box.innerHTML = '';
    rows.forEach(t => {
      const row = document.createElement('div');
      row.className = 'krow thin';
      row.innerHTML = '<span class="kn">' + window.esc(t.name) + '</span>'
        + '<select data-mode="' + window.esc(t.key) + '" style="flex:0 0 140px">'
        + MD.map(m => '<option value="' + m + '" ' + (window.pageModeOf(t.key) === m ? 'selected' : '') + '>'
          + (m === 'page' ? '翻页' : '动态加载') + '</option>').join('')
        + '</select>'
        + '<span class="t-sub">每页</span>'
        + '<input type="number" min="' + SZ.min + '" max="' + SZ.max + '" data-size="' + window.esc(t.key) + '" value="' + window.pageSizeOf(t.key) + '" style="flex:0 0 90px">'
        + '<span class="t-sub">条</span>';
      box.appendChild(row);
    });
    if (window.Dropdowns) Dropdowns.build(box);
  }
  /* 返回「这一趟有没有真的改掉某一项」—— 分页档位是刷新页面才生效的那一类。 */
  function savePageSettings(W0) {
    const box = pageBoxEl.value;
    if (!box) return false;
    const rows = window.PAGE_TARGETS.rows, SZ = window.PAGE_TARGETS.size;
    const defSize = k => (rows.find(r => r.key === k) || {}).defSize || SZ.min;
    let changed = false;
    const W = (k, v) => { if (window.LS.get(k) !== v && W0(k, v)) changed = true; };
    box.querySelectorAll('[data-mode]').forEach(s => W('page_mode_' + s.dataset.mode, s.value));
    box.querySelectorAll('[data-size]').forEach(i =>
      W('page_size_' + i.dataset.size, String(Math.max(SZ.min, Math.min(SZ.max, Number(i.value) || defSize(i.dataset.size))))));
    return changed;
  }

  /* ---------- 外观与界面 + 产物存放（控件全部由 ui.js 的 UI_PREFS 现算） ---------- */
  const UI_PREF_CARDS = [
    { box: () => uiPrefsBoxEl.value, groups: ['look', 'list'] },
    { box: () => storePrefsBoxEl.value, groups: ['store'] },
  ];
  function uiRow(r, box) {
    const row = document.createElement('div');
    row.dataset.uik = r.key;
    if (r.kind === 'bool') {
      row.className = 'ui-switch-row';
      row.innerHTML = '<span>' + window.esc(r.name) + '</span>' + switchHTML('data-ui', r.key, false, r.name);
      box.appendChild(row);
      return;
    }
    row.className = 'krow thin';
    const kn = document.createElement('span');
    kn.className = 'kn';
    kn.textContent = r.name;
    const seg = document.createElement('div');
    seg.className = 'ui-seg';
    seg.dataset.ui = r.key;
    const themeIc = { light: 'sun', dark: 'moon', system: 'auto' };
    seg.innerHTML = r.opts.map(o => '<button type="button" data-v="' + window.esc(o[0]) + '" aria-pressed="false"'
      + (r.swatches ? ' class="pal-btn" title="' + window.esc(o[1]) + '" aria-label="' + window.esc(o[1]) + '"' : '') + '>'
      + (r.swatches ? '<span class="pal-dot" data-pal="' + window.esc(o[0]) + '" aria-hidden="true"></span>'
        : (r.key === 'dir_theme' && themeIc[o[0]]
          ? '<span class="ic" data-icon="' + themeIc[o[0]] + '" data-size="14"></span>' : ''))
      + (r.swatches ? '' : window.esc(o[1])) + '</button>').join('');
    if (r.swatches) seg.classList.add('pal-seg');
    if (window.fillIcons) window.fillIcons(seg);
    row.appendChild(kn);
    row.appendChild(seg);
    box.appendChild(row);
  }
  function renderUiPrefs() {
    const rows = (window.UI_PREFS && UI_PREFS.rows) || [];
    if (!rows.length) return;
    UI_PREF_CARDS.forEach(c => { const b = c.box(); if (b) b.innerHTML = ''; });
    rows.forEach(r => {
      const card = UI_PREF_CARDS.find(c => c.groups.indexOf(r.group) >= 0) || UI_PREF_CARDS[0];
      const box = card.box();
      if (!box) return;
      uiRow(r, box);
      let cur = window.LS.get(r.key) || '';
      if (r.kind === 'bool') {
        const cb = box.querySelector('[data-ui="' + r.key + '"]');
        if (cb) {
          cb.setAttribute('aria-checked', cur === '1' ? 'true' : 'false');
          cb.onclick = () => {
            cb.setAttribute('aria-checked', cb.getAttribute('aria-checked') === 'true' ? 'false' : 'true');
            cb.dispatchEvent(new Event('change', { bubbles: true }));
          };
        }
        return;
      }
      const seg = box.querySelector('.ui-seg[data-ui="' + r.key + '"]');
      if (!seg) return;
      if (!r.opts.some(o => o[0] === cur)) cur = r.def;
      seg.querySelectorAll('[data-v]').forEach(b => {
        b.classList.toggle('on', b.dataset.v === cur);
        b.setAttribute('aria-pressed', b.dataset.v === cur ? 'true' : 'false');
        b.onclick = () => {
          seg.querySelectorAll('[data-v]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
          markChanged();
        };
      });
    });
    const storeBox = storePrefsBoxEl.value;
    /* 底部一行实况：产物镜像存了多少、占了多少盘（口径只有 AssetLocal 一处）。 */
    try {
      if (window.AssetLocal && storeBox) {
        const line = document.createElement('div');
        line.className = 'hint sm';
        line.style.marginTop = '8px';
        const paint = st => {
          if (!st) return;
          const busy = st.inFlight > 0 ? '，正在存 ' + st.inFlight + ' 份' : '';
          const okLine = st.on
            ? ('本机已存 ' + st.count + ' 个产物，共 ' + mbOf(st.bytes) + busy
              + '（单个超过 200 MB 的不自动存）')
            : '历史产物补存已关闭；导演台刚生成的产物仍会存进本机（工作台按这一档走）。';
          const parts = [okLine];
          if (st.on && st.lastAt) {
            parts.push(st.lastErr
              ? '最后一次没存成：' + st.lastErr
              : '最后一次存成功。');
          }
          line.textContent = parts.join('　·　');
        };
        paint(AssetLocal.info ? AssetLocal.info() : AssetLocal.stats());
        if (AssetLocal.syncStats) AssetLocal.syncStats().then(paint).catch(() => {});
        if (AssetLocal.onInfo) storeStatsOff = AssetLocal.onInfo(i => paint(i));
        storeBox.appendChild(line);
      }
    } catch (e) {}
    renderExportDir(storeBox);
    renderLocalLib(storeBox);
    syncUiNeeds();
  }
  let storeStatsOff = null;
  /* ---------- 导出目录（浏览器 File System Access 句柄）----------
     成片与「导出素材」落到哪：showDirectoryPicker() 的句柄 → createWritable()；
     没有句柄时走普通下载（Wb.save）。**与「本机资产库」不是一回事**：
     那一格是服务端路径（代理写，/pick-dir），这一档是浏览器句柄（浏览器写）。 */
  function renderExportDir(box) {
    if (!box || !window.ExportDir) return;
    const head = document.createElement('div');
    head.className = 'sect-t';
    head.textContent = '导出目录';
    box.appendChild(head);
    const row = document.createElement('div');
    row.className = 'krow';
    const lab = document.createElement('span');
    lab.className = 'kn';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tool';
    const clr = document.createElement('button');
    clr.type = 'button';
    clr.className = 'ghost';
    clr.textContent = '清除';
    const why = document.createElement('span');
    why.className = 'hint sm';
    if (!ExportDir.supported()) {
      lab.textContent = '未选择';
      btn.textContent = '选择文件夹';
      btn.disabled = true;
      btn.title = '浏览器不支持选目录';
      why.textContent = '不支持选目录，存系统下载文件夹';
      clr.disabled = true;
    } else {
      const paint = name => {
        if (name) {
          lab.textContent = name;
          btn.textContent = '重新选择';
          clr.disabled = false;
          why.textContent = '';
        } else {
          lab.textContent = '未选择（产物会进系统下载文件夹）';
          btn.textContent = '选择文件夹';
          clr.disabled = true;
          why.textContent = '';
        }
      };
      ExportDir.name().then(paint).catch(() => paint(''));
      btn.onclick = async () => {
        btn.disabled = true;
        const old = btn.textContent;
        btn.textContent = '等待选择…';
        try {
          const r = await ExportDir.pick();
          if (r.cancelled) { why.textContent = '你取消了，目录没改。'; }
          else if (!r.ok) { why.innerHTML = '<b class="t-err">没选到：</b>' + window.esc(r.why || ''); }
          else { paint(r.name); why.textContent = '✓ 已选好：' + r.name; }
        } finally { btn.disabled = false; btn.textContent = old; ExportDir.name().then(paint).catch(() => {}); }
      };
      clr.onclick = async () => {
        await ExportDir.forget();
        paint('');
        why.textContent = '已清除：产物会进系统下载文件夹';
      };
    }
    row.appendChild(lab); row.appendChild(btn); row.appendChild(clr); row.appendChild(why);
    box.appendChild(row);
  }
  /* 依附别的开关的那一项（needs）当场收起来 / 放出来。 */
  function syncUiNeeds() {
    const rows = (window.UI_PREFS && UI_PREFS.rows) || [];
    rows.forEach(r => {
      if (!r.needs || !r.needs.length) return;
      const el = q('[data-uik="' + r.key + '"]');
      if (el) el.hidden = !UI_PREFS.visible(r);
    });
  }

  /* ---------- 本机资产库：产物住在哪儿 ----------
     产物**只有一份**：库根\类型\<规范名>.<ext>，默认根就是用户翻得到的 下载\成像。
     「按类型另存到指定文件夹」那一族（三档开关 + 三格目录 + 补存 + 上次没存成）整块撤掉 ——
     实测一次生成写两遍同样的字节，两份都躺在用户自己的盘上。
     这一卡只做一件事：把库根指到哪儿（只有**一个**目录）。
     库根不是浏览器里的偏好：代理的 localRoot() 读的是 .data\sk_local_dir.json，
     所以这里写 localStorage 的 sk_local_dir，由 DataSync 镜像过去（同步名单在 datasync.js）。
     ⚠ 换根**不搬文件**，这一页也没有「把旧根搬进来」的入口：代理只扫当前根，
        旧根里那些产物在库里读不到文件（回源外链与费用记录照样在）。
        要接着用得自己在文件管理器里把旧根那一堆挪进新根 —— 挪进去就按 fid / 内容签名认回。 */
  const NO_PROXY_TXT = '没接到本机代理，读不到现在的位置 —— 先确认代理在跑。';
  const libRootDir = () => String(window.LS.get('sk_local_dir') || '').trim();
  function libRootSet(dir) {
    const v = String(dir || '').trim();
    /* 空串是「用默认」，不是「没配过」：把键删掉，代理那侧就读回落下载\成像。
       留一个空字符串在盘上，下次对账会把它当成一份有内容的配置拉回另一台机器。 */
    if (v) window.LS.set('sk_local_dir', v); else window.LS.del('sk_local_dir');
  }

  function renderLocalLib(box) {
    if (!box) return;
    const head = document.createElement('div');
    head.className = 'sect-t';
    head.textContent = '本机资产库';
    box.appendChild(head);

    const row = document.createElement('div');
    row.className = 'krow';
    const kn = document.createElement('span');
    kn.className = 'kn'; kn.textContent = '位置';
    const inp = document.createElement('input');
    inp.type = 'text'; inp.dataset.libdir = '1';
    inp.placeholder = '默认：下载\\成像';
    inp.value = libRootDir();
    inp.style.minWidth = '260px';
    /* 只有 change 才落盘，没有 oninput：半截路径一旦进盘，那几毫秒里正好存回的产物
       会新建并写进一个谁都没挑过的目录。 */
    inp.onchange = () => { saveLibDir(); };
    const why = document.createElement('span');
    why.className = 'hint sm'; why.dataset.libNote = '1';
    const pick = document.createElement('button');
    pick.type = 'button'; pick.className = 'tool'; pick.textContent = '📁 选择…';
    pick.onclick = () => pickLibDir(inp, pick, why);
    const rst = document.createElement('button');
    rst.type = 'button'; rst.className = 'ghost'; rst.textContent = '恢复默认';
    rst.title = '清空这一格 → 产物回到系统「下载」下的 成像\\';
    rst.onclick = async () => {
      if (Confirm.arm(rst, '确认恢复默认', { key: 'lib-rst', hint: '再点一次就清空这一格目录' })) return;
      inp.value = '';
      await saveLibDir();
      setLibNote('已恢复默认。');
    };
    row.appendChild(kn); row.appendChild(inp); row.appendChild(pick); row.appendChild(rst); row.appendChild(why);
    box.appendChild(row);

    /* 生效位置那一行读代理的读数，不读这一格：改了目录要重启才生效、或者那一格压根没被认，
       都只有「代理现在用的到底是哪儿」说得出真相。 */
    const where = document.createElement('div');
    where.className = 'hint sm'; where.dataset.libWhere = '1';
    where.textContent = '加载中…';
    box.appendChild(where);

    /* 口径说清楚：索引 / 对账 / 播放都只看这一个目录，不翻机器上其它地方 ——
       用户问过「会不会去下载夹、桌面找」，答案必须写在设置页上。换机迁移一句话带过。 */
    const scope = document.createElement('div');
    scope.className = 'hint sm';
    scope.textContent = '资产库只认这个目录（图片\\ 视频\\ 音频\\，含子目录），不翻本机其它地方；'
      + '换机器时把「导出媒体包」的 media\\ 挪进来即可。';
    box.appendChild(scope);
    refreshLibRoot();
  }

  async function refreshLibRoot() {
    const el = q('[data-lib-where]');
    if (!el) return;
    if (!window.Api || !Api.sysStatus) { el.textContent = NO_PROXY_TXT; return; }
    try {
      const s = await Api.sysStatus(true);
      const d = (s && s.目录 && s.目录.资产) || {};
      const state = String(d.状态 || '');
      el.innerHTML = '代理现在用的位置：<b>' + window.esc(d.路径 || '（没读到）') + '</b>'
        + (state && state !== '可写' ? ' · ' + window.esc(state) : '')
        + '　·　账在 .data\\local-assets\\';
    } catch (e) {
      el.innerHTML = '<b class="t-err">读不到现在生效的位置：</b>' + window.esc(errText(e));
    }
  }

  async function pickLibDir(inp, btn, why) {
    if (!window.Api || !Api.pickDir) { if (why) why.innerHTML = '<b class="t-err">这页没加载到代理接口</b>'; return; }
    const old = btn.textContent;
    btn.disabled = true;
    btn.textContent = '等待选择…';
    if (why) why.textContent = '文件夹选择框已弹出（可能在窗口后面）';
    try {
      const r = await Api.pickDir({ title: '选择本机资产库放在哪里', start: String(inp.value || '').trim() });
      if (r && r.cancelled) { if (why) why.textContent = '你取消了，位置没改。'; return; }
      if (!r || !r.ok || !r.dir) {
        if (why) why.innerHTML = '<b class="t-err">没选到文件夹：</b>' + window.esc((r && r.error && r.error.message) || '代理没有回路径');
        return;
      }
      inp.value = r.dir;
      await saveLibDir();
      if (why) why.textContent = '已选好 · 下一次生成才落到这里';
    } catch (e) {
      if (why) why.innerHTML = '<b class="t-err">弹不出文件夹选择框：</b>' + window.esc(errText(e));
    } finally {
      btn.disabled = false;
      btn.textContent = old;
    }
  }

  /* 改位置**不搬文件**：新产物落新根，旧根里的字节留在原处，这一页不代用户动它。
     这里也不弹二次确认框 —— 那一格就是给用户改的，改完把「代理现在用的是哪儿」摊在眼前比弹窗有用。 */
  async function saveLibDir() {
    const el = q('[data-libdir]');
    const want = String((el && el.value) || '').trim();
    const prev = libRootDir();
    libRootSet(want);
    markChanged();
    /* 库根是代理读**盘上那一份**：先把镜像写落定（LS.set 只写 localStorage，
       DataSync 那 800ms 的合并还没发出去），再问代理 —— 否则这两行读数一新一旧。
       提示词归档就住在这个根下面，它显示的那条路径也得当场跟着换。 */
    try { if (window.DataSync && DataSync.flush) await DataSync.flush(); } catch (e) { /* 代理不在就先看旧读数，下次刷新再对齐 */ }
    await refreshLibRoot();
    await refreshPrompt();
    if (prev !== want) {
      setLibNote(want ? ('位置已改（下一次生成才落到这里，库里的文件不动）。')
        : '已留空，用默认位置。');
    }
  }

  function setLibNote(text, isErr) {
    const el = q('[data-lib-note]');
    if (!el) return;
    el.textContent = text;
    el.style.color = isErr ? 'var(--err)' : '';
  }
  function saveUiPrefs(W, Wdel) {
    /* 开关读的是 AssetLocal 那一份谓词（缺省「没存过 = 开」）：这里手抄一次 `LS.get(...) !== 'off'`
       就是第二套默认值，两边漂开的表现是「界面说开着，队列一条不排」。 */
    const __wasSaveOn = AssetLocal.saveOn();
    for (const r of ((window.UI_PREFS && UI_PREFS.rows) || [])) {
      const el = q('[data-ui="' + r.key + '"]');
      if (!el) continue;
      if (r.kind === 'bool') {
        if (el.getAttribute('aria-checked') === 'true') W(r.key, '1'); else Wdel(r.key);
      } else {
        const b = el.querySelector('.on');
        if (b) W(r.key, b.dataset.v);
      }
    }
    const top = window.top || window;
    /* 两根轴的偏好（dir_palette / dir_theme）刚才已写进存储；这里只让外壳**重新解析**一次 ——
       「跟随系统」要先看系统档位，所以不能把值直接写进 dataset.theme。 */
    try { if (top.__themeApply) top.__themeApply(); } catch (e) {
      /* 外壳引导脚本没跑起来：主题停在上一档，其余偏好照常保存。 */
    }
    try { if (top.__sbApplyOpen) top.__sbApplyOpen(); } catch (e) {}
    /* 刚把这颗开关从关拨到开：记下开启时刻，「只存新产物」那一档据此划界。 */
    if (AssetLocal.saveOn() && !__wasSaveOn) AssetLocal.markSaveOn();
    /* 「自动存档位 / 左栏两块开关」以前在这里手抄三份 LS.set —— 现在它们是 SET_ROWS 里的行，
       由自动保存那一趟的 saveManifestRows 统一落盘（一处声明，写盘只有一条路）。 */
    syncUiNeeds();
    try {
      const top = window.top || window;
      if (top.__sbApplyBalance) top.__sbApplyBalance();
      else if (top.__sbRefresh) top.__sbRefresh();
      if (top.__sbApplyOpen) top.__sbApplyOpen();
    } catch (e) {}
  }
  /* 主题两根轴的高亮以**存储**为准重画：解析可能来自别处（左下角那颗主题按钮、
     系统深色档变化），这时两排分段要跟着亮到新档位，而不是停在旧的那一格。 */
  function syncThemePrefs() {
    const rows = (window.UI_PREFS && UI_PREFS.rows) || [];
    for (const key of ['dir_palette', 'dir_theme']) {
      const r = rows.find(x => x.key === key);
      const seg = q('.ui-seg[data-ui="' + key + '"]');
      if (!r || !seg) continue;
      let cur = window.LS.get(key) || '';
      if (!r.opts.some(o => o[0] === cur)) cur = r.def;
      seg.querySelectorAll('[data-v]').forEach(b => { b.classList.toggle('on', b.dataset.v === cur); b.setAttribute('aria-pressed', b.dataset.v === cur ? 'true' : 'false'); });
    }
    syncNav();
  }

  /* ---------- 素材库的设置（控件、默认值、文案全部来自 Chars.SET） ---------- */
  /* 型号下拉只有那一份实现（Chars.Pipe.modelSelectHTML，按平台分组）。
     「自动」那一档是**空值**：空 = 用注册表里第一个声明了这个 mode 的型号
     （顺序由设置页的「型号清单偏好」决定），也就是「不指定、按默认走」。 */
  function modelCtl(id, it, val) {
    let h = '';
    try { h = Chars.Pipe.modelSelectHTML(REG, { kind: it.modelKind, mode: it.mode, value: val, emptyText: '这一类还没有平台' }); }
    catch (e) { h = '<span class="hint sm">读不到平台清单</span>'; }
    if (h.indexOf('<select ') !== 0) return h;
    h = h.replace('<select ', '<select data-set="' + window.esc(id) + '" style="flex:0 0 260px" ');
    h = h.replace(/(<select [^>]*>)/, '$1<option value=""' + (val ? '' : ' selected') + '>自动（平台清单里第一个）</option>');
    return h;
  }
  function renderCharsSet() {
    const box = charsBoxEl.value;
    if (!box) return;
    const SET = window.Chars && window.Chars.SET;
    if (!SET) { box.innerHTML = '<span class="hint sm">读不到素材库设置表，刷新一下</span>'; return; }
    box.innerHTML = '';
    Object.keys(SET).forEach(id => {
      const it = SET[id];
      const val = Chars.setting(id);
      let ctl;
      if (it.kind === 'bool') {
        ctl = switchHTML('data-set', id, val !== '0', it.label);
      } else if (it.kind === 'num') {
        ctl = stepperHTML('<input type="number" min="0" step="' + window.esc(it.step || '0.5') + '" data-set="' + id + '" value="' + window.esc(val) + '">')
          + (it.unit ? '<span class="t-sub">' + window.esc(it.unit) + '</span>' : '');
      } else if (it.kind === 'model') {
        ctl = modelCtl(id, it, val);
      } else {
        ctl = '<select data-set="' + id + '" style="flex:0 0 210px">'
          + (it.options || []).map(o => '<option value="' + window.esc(o.id) + '"' + (o.id === val ? ' selected' : '') + '>' + window.esc(o.label) + '</option>').join('')
          + '</select>';
      }
      const row = document.createElement('div');
      row.className = it.kind === 'bool' ? 'ui-switch-row' : 'krow thin';
      row.innerHTML = '<span class="kn">' + window.esc(it.label) + '</span>' + ctl;
      const sw = row.querySelector('.ui-switch');
      if (sw) sw.onclick = () => {
        sw.setAttribute('aria-checked', sw.getAttribute('aria-checked') === 'true' ? 'false' : 'true');
        sw.dispatchEvent(new Event('change', { bubbles: true }));
      };
      box.appendChild(row);
    });
    if (window.Dropdowns) Dropdowns.build(box);
  }
  function saveCharsSet(W, Wdel) {
    const box = charsBoxEl.value;
    const SET = window.Chars && window.Chars.SET;
    if (!box || !SET) return;
    box.querySelectorAll('[data-set]').forEach(el => {
      const it = SET[el.dataset.set]; if (!it) return;
      if (it.kind === 'bool') W(it.key, el.getAttribute('aria-checked') === 'true' ? '1' : '0');
      else if (it.kind === 'num') {
        const n = Number(el.value);
        W(it.key, String(Number.isFinite(n) && n > 0 ? n : Number(it.def)));
      } else if (it.kind === 'model') {
        /* 空 = 「自动」：把键**删掉**，不要留一个空串（留空串与没存过是两种意思）。 */
        if (el.value) W(it.key, el.value); else Wdel(it.key);
      } else if (el.value) W(it.key, el.value);
    });
  }

  /* ---------- 润色行为（提示词正文在 Skill 里，这里只剩「要不要先反问」；行本身在 SET_ROWS 声明） ----------
     旧版手改残留（sk_polish_* 除 ask）代码不再读，
     页面不再有「旧版清理」按钮 —— 代码也不再读那些键（优先级只剩 Skill 正文 → 内置默认）。 */

  /* ---------- AI 助手（四颗开关的行在 SET_ROWS 声明；这里只剩通知授权的说明行） ---------- */
  function noticeState() {
    if (!window.Notification) return '这个浏览器不给网页弹通知';
    const p = Notification.permission;
    if (p === 'granted') return '浏览器已授权';
    if (p === 'denied') return '浏览器已拒绝授权 —— 去地址栏左边的「网站设置」里放开';
    return '还没授权';
  }
  function paintNoticeState() {
    const txt = noticeState();
    qa('[data-notice-state]').forEach(el => { el.textContent = txt; });
    const btn = q('[data-notice-btn]');
    if (btn) btn.disabled = !window.Notification || (window.Notification && Notification.permission === 'granted');
  }
  async function askNotice() {
    try { await Notification.requestPermission(); } catch (e) { Toast.err('授权失败：' + errText(e)); }
    paintNoticeState();
    if (window.Notification && Notification.permission === 'granted') {
      Toast.receipt('已授权');
      const cb = q('[data-mkey="ai_chat_notice"]');
      if (cb && !cb.checked) { cb.checked = true; markChanged(); }
    }
  }

  /* ---------- 网络与刷新（默认值与上下限只在 ui.js 的 Net.NUMS 一张表；行本身在 SET_ROWS 声明） ---------- */
  const NET_SP = (window.Net && window.Net.NUMS) || {
    timeout: { key: 'sk_net_timeout', def: 30, min: 5, max: 300 },
    retry: { key: 'sk_net_retry', def: 1, min: 0, max: 5 },
    poll: { key: 'sk_poll_sec', def: 4, min: 2, max: 60 },
  };
  const net = reactive({ timeout: 30, retry: 1, poll: 4 });
  function initNet() {
    ['timeout', 'retry', 'poll'].forEach(n => { net[n] = window.Net ? Net.num(n) : NET_SP[n].def; });
  }
  function onNetChange(name, ev) {
    if (!window.Net) return;
    const v = ev && ev.target ? ev.target.value : net[name];
    /* 回填真正在用的那一个：填 999 显示 300；写不进去显示旧值并当场说清。 */
    const r = Net.setNum(name, v);
    net[name] = r.value;
    if (!r.ok) Toast.err('这个数没存进本机：本机存储满，先清缓存。');
    if (ev && ev.target) ev.target.value = net[name];
    markChanged();
  }

  /* ---------- SET_ROWS 的渲染与写盘（一处声明，两处现取） ---------- */
  const MANIFEST_HOSTS = () => ({
    net: netBoxEl.value, store: storeRowsEl.value, assistant: assistantBoxEl.value, polish: polishBoxEl.value,
  });
  function checkedOf(r) {
    const v = window.LS.get(r.key);
    if (v == null) return !!r.def;
    if (r.on != null && v === r.on) return true;
    if (r.off != null && v === r.off) return false;
    return !!r.def;
  }
  function renderManifestRows() {
    const hosts = MANIFEST_HOSTS();
    Object.keys(hosts).forEach(k => { const b = hosts[k]; if (b) b.innerHTML = ''; });
    SET_ROWS.forEach(r => {
      const box = hosts[r.card];
      if (!box) return;
      const row = document.createElement('div');
      row.className = r.kind === 'check' ? 'krow tight' : 'krow thin';
      if (r.kind === 'num') {
        /* data-mkey 用存储键（r.num），Net.NUMS 的名字（r.name）只管取值区间与回调 ——
           写盘那头按存储键找回这一行，再交给 Net.setNum。 */
        const nk = r.num || r.name;
        const sp = (window.Net && window.Net.NUMS && window.Net.NUMS[r.name]) || NET_SP[r.name] || {};
        row.innerHTML = '<span class="kn">' + window.esc(r.label) + '</span>'
          + stepperHTML('<input type="number" data-mkey="' + window.esc(nk) + '" min="' + (sp.min || 0)
          + '" max="' + (sp.max || 999) + '" step="' + (sp.step || 1) + '" value="' + window.esc(String(net[r.name])) + '">')
          + (r.unit ? '<span class="hint sm">' + window.esc(r.unit) + '</span>' : '');
        row.querySelector('input').addEventListener('change', ev => onNetChange(r.name, ev));
      } else if (r.kind === 'check') {
        row.className = 'ui-switch-row';
        row.innerHTML = '<span>' + window.esc(r.label) + '</span>'
          + switchHTML('data-mkey', r.key, checkedOf(r), r.label);
        if (r.after === 'notice') {
          row.insertAdjacentHTML('beforeend',
            '<span class="acts"><button class="ghost mini" type="button" data-notice-btn>现在授权</button></span>'
            + '<span class="sub-line" data-notice-state></span>');
          row.querySelector('[data-notice-btn]').onclick = () => askNotice();
          row.querySelector('.ui-switch').addEventListener('change', () => paintNoticeState());
        }
      } else {
        const cur = window.LS.get(r.key) || '';
        const val = r.opts.some(o => o[0] === cur) ? cur : r.def;
        row.innerHTML = '<span class="kn">' + window.esc(r.label) + '</span>'
          + '<select data-mkey="' + window.esc(r.key) + '" style="flex:1 1 260px;max-width:460px">'
          + r.opts.map(o => '<option value="' + window.esc(o[0]) + '"' + (o[0] === val ? ' selected' : '') + '>'
            + window.esc(o[1]) + '</option>').join('')
          + '</select>';
      }
      const sw = row.querySelector('.ui-switch');
      if (sw) sw.onclick = () => {
        sw.setAttribute('aria-checked', sw.getAttribute('aria-checked') === 'true' ? 'false' : 'true');
        sw.dispatchEvent(new Event('change', { bubbles: true }));
      };
      box.appendChild(row);
    });
    if (window.Dropdowns) Object.keys(hosts).forEach(k => { const b = hosts[k]; if (b) Dropdowns.build(b); });
    paintNoticeState();
  }
  /* 自动保存写盘的那一段：屏幕上每一项按声明的三态落盘。 */
  function saveManifestRows(W, Wdel) {
    qa('[data-mkey]').forEach(el => {
      const k = el.dataset.mkey;
      if (el.type === 'number') {
        const r = SET_ROWS.find(x => x.kind === 'num' && (x.num || x.name) === k);
        if (window.Net && r) {
          const out = Net.setNum(r.name, el.value);
          if (!out.ok) W(k, String(out.intended));   // 再写一次让失败进 failedKeys 统一报
        }
        return;
      }
      const r = SET_ROWS.find(x => x.key === k);
      if (!r) return;
      if (r.kind === 'check') {
        const out = el.getAttribute('aria-checked') === 'true' ? r.on : r.off;
        if (out == null) Wdel(r.key); else W(r.key, String(out));
      } else {
        W(r.key, el.value || String(r.def || ''));
      }
    });
  }

  return {
    renderPageSettings, renderUiPrefs, renderCharsSet, initNet, renderManifestRows,
    syncThemePrefs, savePageSettings, saveUiPrefs, saveCharsSet, saveManifestRows,
    disposePrefs: () => { if (storeStatsOff) { try { storeStatsOff(); } catch (e) {} storeStatsOff = null; } },
  };
}
