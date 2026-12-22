/* 表单族 · PromptReview AI 结果确认弹窗，门面装配见 ../forms.js。 */
import { keepBodyScroll } from './base.js';
/* ============================================================================
   PromptReview —— AI 结果确认弹窗（多条规划结果用；单段润色走 InlinePolish 就地面板）
     · PromptReview.open({ title, sub, before, after, hint, applyLabel, retry })
         → 单段文本：左原文 / 右可编辑结果；resolve(编辑后的文本) 或 null（取消）
         · retry: async () => newText   「重新润色」按钮用
     · PromptReview.openList({ title, sub, items:[{label,text}], hint, applyLabel, retry })
         → 多段（如分镜切片）：逐条可编辑 / 可删除；resolve([{label,text}]) 或 null
     · PromptReview.openList({ ..., mode:'board', durEditable, estimate })
         → 分镜那一种：按场分组、每条改名字与秒数、组内拖动排序、顶部三个读数、
           点「重新规划」时**用户改过的那几条原样留着**；带 `ref` 的行会亮出编号
           （写入时就地更新那一镜）。不传 `mode` 的调用方走的是上面那份平铺实现，
           一个字节都没动 —— 这是这一条的红线（时间切片、图像拆段都在那一边）。
   ========================================================================== */
(function () {
  function mount(title, sub, shell, size) {
    /* 过程面板 → 审阅是同一张弹窗：拆完换标题接着用（关掉再开屏幕中间会闪一下）。
       接手时把过程期的取消出口摘掉，foot 恢复成调用方要画的样子。 */
    if (shell && shell.isConnected && shell.open) {
      shell.__prAbort = null;
      shell.classList.toggle('ui-dlg-workflow', size === 'workflow');
      const head = shell.querySelector('.pr-head');
      const t = head && head.querySelector('b');
      if (t) t.textContent = title || '';
      const old = head && head.querySelector('.sub');
      if (sub) {
        if (old) old.textContent = sub;
        else if (head) head.insertAdjacentHTML('beforeend', `<div class="sub">${window.esc(sub)}</div>`);
      } else if (old) old.remove();
      shell.querySelectorAll('.pr-foot > *').forEach(el => { el.style.display = ''; });
      /* 取消按钮的文字 / 停用在过程期可能被换过面（「停止」→「正在停止…」并停用），
         接手的一方一律从这一档起画。 */
      const pc = shell.querySelector('#prCancel');
      if (pc) { pc.textContent = '取消'; pc.disabled = false; }
      return shell;
    }
    /* 同一时刻只留一张（与 PromptForm 同一条）：连点两次会叠出两张模态，
       底下那张 getElementById 拿不到、也关不掉。 */
    document.querySelectorAll('dialog#prDlg').forEach(d => window.DialogSettle.settle(d, d.__dialogCancel));
    const dlg = document.createElement('dialog');
    dlg.id = 'prDlg';
    dlg.className = 'ui-dlg' + (size === 'workflow' ? ' ui-dlg-workflow' : '');
    dlg.innerHTML = `<div class="pr-head"><b>${window.esc(title)}</b>${sub ? `<div class="sub">${window.esc(sub)}</div>` : ''}</div>
      <div class="pr-body" id="prBody"></div>
      <div class="pr-foot"><button type="button" class="ghost" id="prRetry">${icon('refresh', 13)} 重新润色</button>
        <span class="hint" id="prHint"></span><span class="sp"></span>
        <button type="button" class="ghost" id="prCancel">取消</button>
        <button type="button" class="pri" id="prOk"></button></div>`;
    document.body.appendChild(dlg);
    dlg.showModal();
    return dlg;
  }
  function close(dlg, out, resolve) {
    if (dlg.__dialogSettle && !dlg.__dialogClosing) {
      dlg.__dialogClosing = true;
      try { if (dlg.__dialogSettle(out)) return; } finally { dlg.__dialogClosing = false; }
    }
    try { dlg.close(); } catch {} dlg.remove(); resolve(out);
  }
  function closeProcess(dlg) {
    if (!dlg) return;
    try { dlg.close(); } catch (e) { /* 已经关掉了，接着摘节点 */ }
    dlg.remove();
  }

  /* ---------- 「按这句再改」那一行（结果面板 InlinePolish.show 的同款，搬进审阅弹窗）----------
     生成完、确认写入之前，用户还能对着**当前这份**说一句要求，AI 在它上面再改一轮。
     只在调用方给了 o.onFollow 时出现；分组审阅（mode:'board'）与平铺审阅共用这一份。
       · o.onFollow(你那句话, ctl, currentItems) → Promise<items数组 | { items, assets }>
         currentItems = 弹窗里**此刻**的那一份（含用户手改的每一格）—— 改要落在它身上，
         不是落在最初那份上；ctl.push / ctl.signal 与润色的 onFollow 同一个契约
         （流式就地画在弹窗里的 live 面板、可中止）。
       · hooks.snapshot()     把此刻的条目交回调用方（形状与进弹窗时一致）
       · hooks.install(items, assets)   跑完了换清单（assets 只有分镜那一路会重问后给）
       · blocked()            空清单时「采用」本来就该禁用 —— 收尾恢复时问它
     对话记录（rounds）是弹窗自己的状态：模态一关就没了，不需要跨重画保存。
     一轮在跑时「重新规划」也要让路（两个动作都会整份换清单，叠着跑谁盖谁都说不清）。 */
  function mountFollow(dlg, o, okBtn, blocked, hooks) {
    if (typeof o.onFollow !== 'function') return { busy: () => false };
    const foot = dlg.querySelector('.pr-foot');
    const wrap = document.createElement('div');
    wrap.className = 'pr-follow';
    wrap.innerHTML = `<div class="pr-talk" hidden></div><div class="pr-live" hidden></div>
      <div class="pr-fnote" hidden></div>
      <div class="pr-followrow">
        <input class="pr-followin" type="text" spellcheck="false"
          placeholder="${window.esc(o.followPlaceholder || '还要怎么改？')}">
        <button type="button" class="ghost pr-followbtn">${icon('sparkles', 13)} ${window.InlinePolish.FOLLOW.again}</button>
      </div>`;
    foot.parentNode.insertBefore(wrap, foot);
    const talk = wrap.querySelector('.pr-talk');
    const liveHost = wrap.querySelector('.pr-live');
    const fnoteEl = wrap.querySelector('.pr-fnote');
    const inp = wrap.querySelector('.pr-followin');
    const btn = wrap.querySelector('.pr-followbtn');
    const retryBtn = dlg.querySelector('#prRetry');
    const rounds = [];
    const paintTalk = () => {
      talk.hidden = !rounds.length;
      talk.innerHTML = rounds.map((t, i) => `<div class="pr-turn">第 ${i + 1} 轮 · 你说：${window.esc(t)}</div>`).join('');
    };
    const fnote = (t, bad) => {
      fnoteEl.textContent = t || '';
      fnoteEl.hidden = !t;
      fnoteEl.classList.toggle('bad', !!bad);
    };
    let busy = false, ab = null;
    const setBusy = on => {
      busy = on;
      okBtn.disabled = on || blocked();
      if (retryBtn) retryBtn.disabled = on;
      btn.innerHTML = on ? icon('stop', 13) + ' ' + window.InlinePolish.FOLLOW.stop
        : icon('sparkles', 13) + ' ' + window.InlinePolish.FOLLOW.again;
    };
    const run = async () => {
      if (busy) { if (ab) { try { ab.abort(); } catch (e) { /* 请求已经收尾的话再 abort 无害，兜住就好 */ } } return; }   // 跑着时这一颗是「停止」
      const askText = String(inp.value || '').trim();
      if (!askText) { fnote('先写一句要怎么改', true); window.focusQuiet(inp); return; }
      /* 清单被删空之后这一行还能点（按钮不在 blocked 闸里）：对着一份空底稿改一轮，
         AI 回什么都对不上号，当场拦下说清，而不是让用户等十几秒收一句报错。 */
      if (blocked()) { fnote('清单已经空了：先删掉这条要求、或点「重新规划」重出一版', true); return; }
      if (typeof AbortController === 'function') ab = new AbortController();
      setBusy(true);
      fnote('', false);
      let lv = null;
      const reveal = () => { try { liveHost.scrollIntoView({ block: 'nearest' }); } catch (e) { /* 弹窗刚换内容：滚不动就算了 */ } };
      const ctl = {
        push(piece, kind) {
          if (kind === 'reasoning' || !piece) return;
          if (!lv) {
            lv = window.InlinePolish.live(liveHost, { title: o.followTitle || 'AI 正在按这句话调整…',
              onStop: () => { if (ab) { try { ab.abort(); } catch (e) { /* 请求已经不在跑：再 abort 无害，兜住就好 */ } } } });
            /* 流式面板长在弹窗底部的 follow 行里：清单几十行时它在视野外，
               用户盯着一动不动的清单以为点了没反应 —— 面板一出现就把它带进视野。 */
            reveal();
          }
          lv.push(piece, kind);
        },
        /* 慢的那一步（如 follow 之后的待建素材判定）在弹窗里说一声：只动 fnote 行，
           不往流式正文里混提示文字。 */
        note(t) { fnote(String(t || ''), false); },
        get signal() { return ab && ab.signal; },
      };
      try {
        const r = await o.onFollow(askText, ctl, hooks.snapshot());
        if (!dlg.isConnected) return;
        if (ab && ab.signal.aborted) throw new DOMException('已停止', 'AbortError');
        const fresh = (r && typeof r === 'object' && !Array.isArray(r)) ? r : { items: r };
        hooks.install(fresh.items || fresh, fresh.assets);
        rounds.push(askText); paintTalk();
        fnote('已按你这句话改过一版', false);
        inp.value = '';
        window.InlinePolish.clear(liveHost);   // 清单已经换掉，流式那一段不再留
      } catch (e) {
        const gone = ab && ab.signal && ab.signal.aborted;
        const msg = gone ? '这一轮已经停下' : ('这一轮没改成：' + errText(e));
        if (lv) lv.fail(msg); else fnote(msg, true);
        /* 失败不清 live：已经写出来的字就是这一轮唯一拿到的结果 */
      }
      ab = null;
      setBusy(false);
    };
    btn.onclick = run;
    inp.onkeydown = e => {
      if (e.key !== 'Enter') return;
      if (e.isComposing || e.keyCode === 229) return;   // 中文输入法选词上屏那一下不发
      e.preventDefault(); run();
    };
    return { busy: () => busy };
  }

  /* ============================ 分镜审阅（mode:'board'）============================
     与平铺那一份同住本 IIFE、共用 mount / close / `.pr-*` 外壳，但**代码路径完全分开**：
     openList 只在 `o.mode === 'board'` 时走进这里并当场 return，平铺那段一行不经过。
     条目契约 {key, scene, name, dur, text}：
       · `key` = 这一镜在「AI 这一趟方案」里的身份。点「重新规划」后靠它认「哪几条是我改过的」，
         不靠第几条 —— 组内拖过、删过几条之后序号就指错人了（调用方没给时按「场名 + 该场第几镜」现推）。
       · `scene` = **场名**（不是序号），相邻同名并成一组；拖动只许在本组内进行 ——
         跨场等于替用户把这一镜改到另一场去，那是拆分镜弹窗 `move` 的活，不是这里的一条手势。
       · `pics` = AI 给这一镜点的随附图（`o.pics` 表里的 0 基下标数组）：图N → 下标的解析只在
         producers 那一头做（board.js 的 `picsIdxOf`，全站唯一一份），进弹窗时已是下标；
         行上能就地摘（摘了 = 不给这一镜挂那张）；没附图的调用方两样都不给，字段恒为空数组。
       · `dur` = 秒数或 null（未定）。这里**一律不夹区间**：夹取只有落盘后 `clampShotDurations`
         那一处。弹窗里夹一回、落盘再夹一回，界面上的数与发出去的数就是两回事。
       · 时长输入格、总时长读数、估价三处一起听 `o.durEditable`（调用方递 `durWritable()`）：
         一家都没声明区间时这条链压根写不进秒数，就不该在界面上把它们求和、更不该按秒数估价。
       · `o.estimate(rows)` 由调用方给（导演台用它问 `AssetLib.estimateCost`），这一层只负责显示；
         空串 / 抛错都只说「报价不可用」，不拦采用 —— 估价问不到不等于这批镜头不能拆。 */
  function openBoard(o, dlg, body, okBtn, resolve) {
    let uid = 0, rows = [];
    const canDur = !!o.durEditable, canEst = typeof o.estimate === 'function';
    /* 图片地址由调用方（导演台 producers）在传 o.pics 前就地归一：随附图是 dataURL、
       已有参考图过 assetSrc/mediaSrc，这里只认现成 src —— ui 层不直接读 domain 的 Api。 */
    const picSrcOf = p => String((p && p.src) || '');
    /* 「型号与配置」那一行只在调用方递了适配器时画（只有导演台会递）：
       这一层不认识型号目录、也不认识任何配置键 —— 画几项、能取什么值、改一格写到哪儿，
       全问 `o.cfg`。没有适配器时整块不出现，平铺与其它调用方一个字节都不变。 */
    const CFG = (o.cfg && typeof o.cfg === 'object') ? o.cfg : null;
    const cfgOfRow = r => r.cfg || r.base || null;
    /* 第一次改这一行时把「底稿」落实成一份真正可写的 cfg（之后就一直跟着行走）。 */
    const touchCfg = r => {
      if (!r.cfg && CFG && typeof CFG.start === 'function') r.cfg = CFG.start(r);
      return r.cfg;
    };
    /* 配置条的 DOM / 接线 / 重画全在公共件 CfgStrip 里（批量弹窗用同一份）；
       这里只递这一行的适配器与「改完要做什么」。 */
    const cfgStripHTML = r => CfgStrip.html(r, CFG, { u: r.u });
    function normAll(arr) {
      const seen = new Map();
      const picsN = Array.isArray(o.pics) ? o.pics.length : 0;
      return (arr || []).map(x => {
        const src = x && typeof x === 'object' ? x : {};
        const scene = String(src.scene == null ? '' : src.scene).trim() || '未分组';
        let key = String(src.key == null ? '' : src.key).trim();
        if (!key) { const n = (seen.get(scene) || 0) + 1; seen.set(scene, n); key = scene + '·' + n; }
        const raw = src.dur == null ? src.duration : src.dur;
        const d = Number(raw);
        /* AI 点的随附图进弹窗时已是下标（producers 用 board.js 的 picsIdxOf 解析并丢过越界号）；
           这里只按张数再夹一道，防调用方漂移。 */
        const pr = Array.isArray(src.pics)
          ? src.pics.filter(i => Number.isInteger(i) && i >= 0 && i < picsN) : null;
        return { u: ++uid, key, scene, name: String(src.name == null ? '' : src.name),
          dur: Number.isFinite(d) && d > 0 ? d : null,
          /* 接上一镜（`chain:'tail'`）由程序拆长镜头时标上，人也能在导演台里改；
             这里只读不改 —— 它决定这一镜提交时的首帧从哪儿来，弹窗里至少得让人看见。
             `chainModel` 是拆的时候挑好的接续型号，落盘时一起带走。 */
          chain: src.chain === 'tail' ? 'tail' : '',
          chainModel: String(src.chainModel == null ? '' : src.chainModel),
          text: String(src.text == null ? '' : src.text), raw: src, edited: false,
          /* 型号与配置（只有导演台会给）：`cfg` = 归一后的那一份，`base` = 没指定配置时的底稿。
             本层不认识它们的内容 —— 画什么、改一格写哪儿，全由调用方递进来的 `o.cfg` 适配器说。 */
          cfg: (src.cfg && typeof src.cfg === 'object') ? src.cfg : null,
          base: (src.base && typeof src.base === 'object') ? src.base : null,
          /* AI 点的随附图 + 这一镜已有的参考图：只存合法下标（两者已在 producers 侧并成一张表）。
             basePics 是「进入弹窗前就有」的那批：摘掉它们要真正从镜头上删，不是只从这一行摘。 */
          pics: pr ? pr.slice() : [],
          basePics: Array.isArray(src.basePics)
            ? src.basePics.filter(i => Number.isInteger(i) && i >= 0 && i < picsN) : [] };
      });
    }
    rows = normAll(o.items);
    const snapshot = () => rows.map(r => Object.assign({}, r.raw, {
      key: r.key, scene: r.scene, name: r.name, dur: r.dur, text: r.text,
      chain: r.chain, chainModel: r.chainModel, pics: (r.pics || []).slice(),
      /* 配置也要交回去：落盘（applyToTake）与整批估价（quoteKeyOf）读的就是这一份。
         没归一的行走 `base` 兜底 —— 那表示「没点这一镜的配置，按现状算」。 */
      cfg: r.cfg || null, base: r.base || null }));
    const byU = u => { for (const r of rows) if (r.u === u) return r; return null; };

    /* 三个读数摆在标题与清单之间：`mount()` 那份外壳里没有这一行（平铺那一路零足迹），
       由这里插进去 —— 删条目、拖动、改秒数之后这一行必须跟着变，而它变得**不许动清单**。 */
    const sum = document.createElement('div');
    sum.className = 'pr-sum';
    /* 修改一份已有分镜时给两个视图：只看这一趟动过的 / 看改完后的全部。
       没有「改」这回事时（纯新增 / 平铺弹窗）不画这一档 —— 全是改动，分了也没意义。
       复用公共 `.ui-seg`（gen/dialog.js 的候选筛选同款），不另起组件。 */
    const canSeg = (o.items || []).some(x => x && (x.kept || x.upd));
    let view = 'changed';
    const isChanged = r => !!(r && (r.edited || (r.raw && (r.raw.upd || r.raw.kept !== true))));
    sum.innerHTML = `<span class="s"><i>镜数</i><b id="prN">0</b></span>
      <span class="s"><i>总时长</i><b id="prTot">—</b></span>
      ${canEst ? '<span class="s"><i>估价</i><b id="prEst">—</b></span>' : ''}
      ${canSeg ? '<span class="ui-seg pr-view" role="tablist" aria-label="分镜视图">'
        + '<button type="button" class="on" data-view="changed" aria-pressed="true">仅改动 <b id="prChangedN">0</b></button>'
        + '<button type="button" data-view="all" aria-pressed="false">全部</button></span>' : ''}
      <span class="pn" id="prPin" hidden></span>`;
    dlg.querySelector('.pr-head').after(sum);
    const qN = sum.querySelector('#prN'), qTot = sum.querySelector('#prTot');
    const qEst = sum.querySelector('#prEst'), qPin = sum.querySelector('#prPin');
    /* 切视图只重画清单：sum（含芯片）、输入框的数据、okBtn 的 rows 全不动。 */
    if (canSeg) sum.querySelectorAll('[data-view]').forEach(b => {
      b.onclick = () => {
        const v = b.dataset.view;
        if (v === view) return;
        view = v;
        sum.querySelectorAll('[data-view]').forEach(x => {
          const on = x.dataset.view === view;
          x.classList.toggle('on', on); x.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        paint();
      };
    });

    /* 按**相邻同名**并组（拖动只在一场内换序，所以相邻就足够，不必全场排序）。
       名字不叫 `groups` —— 那个名字是 `Chars.Lib` 分组名单三兄弟的一份判据（按 `nameKey` 合并），
       这一处只是「弹窗里把同一场的镜头画在同一个组头下面」，两件事共用一个名字迟早让人认错。 */
    function sceneGroups(list) {
      const out = []; let cur = null;
      (list || rows).forEach(r => {
        if (!cur || cur.scene !== r.scene) { cur = { scene: r.scene, items: [] }; out.push(cur); }
        cur.items.push(r);
      });
      out.forEach(g => g.items.forEach((r, i) => { r.no = i + 1; }));
      return out;
    }
    function rowHTML(r) {
      const dur = canDur
        ? `<span class="bdur"><input class="pb-dur" type="number" min="1" step="1" data-u="${r.u}" value="${r.dur == null ? '' : r.dur}" aria-label="这一镜几秒"><i>秒</i></span>`
        : '';
      const textCell = `<textarea class="pb-text" data-u="${r.u}">${window.esc(r.text)}</textarea>`;
      /* AI 给这一镜点的随附图：缩略一格一枚，× 就地摘（摘了 = 不给这一镜挂那张）。
         缩略格放进正文格内部 —— 行上左右各列的位置因此恒定，不随每行挂了几张而挪动；
         挂图是「这一镜长什么样」的一部分，排在正文前头先看见。 */
      const picThumbs = (Array.isArray(o.pics) && r.pics && r.pics.length)
        ? `<span class="pr-pics">${r.pics.map(i => {
            const p = (o.pics || [])[i];
            const src = picSrcOf(p);
            if (!src) return '';
            return `<span class="pr-pic${(r.basePics || []).indexOf(i) >= 0 ? ' is-base' : ''}" data-lb="${i}" title="图${i + 1}${p.label ? ' · ' + window.esc(p.label) : ''}（点开大图）">
              <img src="${window.esc(src)}" alt=""><button type="button" class="pr-picrm" data-picrm="${i}" data-u="${r.u}"
                title="这一镜不挂这张图">${icon('close', 10)}</button></span>`;
          }).join('')}</span>` : '';
      /* 配置条挂在正文下面（在 `.bcol` 内）：只画控件，不写解释句。 */
      const cfgCell = CFG ? `<div class="bcfg" data-u="${r.u}">${cfgStripHTML(r)}</div>` : '';
      const bodyCell = (picThumbs || cfgCell)
        ? `<div class="bcol">${picThumbs}${textCell}${cfgCell}</div>` : textCell;
      const chain = r.chain === 'tail'
        ? '<span class="bchain" title="尾帧接首帧">接上一镜</span>' : '';
      /* 带 ref 的行是「改这一镜现有内容」：把编号亮出来，与新增的行一眼分开。
         没动过的 kept 行要说清「原样保留」，别让人以为写入时会覆盖它。 */
      const keptRow = !!(r.raw && r.raw.kept && !r.edited);
      const refTag = (r.raw && r.raw.ref)
        ? `<span class="bchain${keptRow ? ' is-kept' : ''}" title="${keptRow ? '这一镜没改，原样保留' : '写入时就地更新这一镜'}">${window.esc(keptRow ? '未改 · ' + String(r.raw.ref) : String(r.raw.ref))}</span>`
        : '';
      return `<div class="pr-row brow${r.edited ? ' pin' : ''}" data-u="${r.u}" data-scene="${window.esc(r.scene)}">
        <span class="grip" draggable="true" title="在本场景内拖动排序">${icon('list', 12)}</span>
        <span class="no">${r.no}</span>
        <input class="pb-name" data-u="${r.u}" value="${window.esc(r.name)}" placeholder="镜头名" aria-label="这一镜的名字">
        ${dur}
        ${chain}${refTag}
        ${bodyCell}
        <button type="button" class="x iconbtn" data-del="${r.u}" title="删掉这一条">${icon('close', 11)}</button>
      </div>`;
    }
    function paint() {
      /* 「待建素材」那块在镜头清单**上面** —— 它决定的是「这一镜引用谁」，
         放在下面会被镜头那一大堆挤到看不见。 */
      keepBodyScroll(body, () => {
        /* 视图只管**显示哪几行**：出口的 rows / snapshot / 估价 / okBtn 一律读全量，
           切到「仅改动」绝不能把 kept 行从采用结果里删掉。 */
        const shown = (!canSeg || view === 'all') ? rows : rows.filter(isChanged);
        body.innerHTML = assetRowsHTML() + (shown.length
          ? sceneGroups(shown).map(g => `<div class="pr-grp" data-scene="${window.esc(g.scene)}">
              <div class="gh"><b>${window.esc(g.scene)}</b><span class="gn">${g.items.length} 镜</span></div>
              ${g.items.map(rowHTML).join('')}</div>`).join('')
          : `<div class="pr-loading">${window.esc(canSeg && !rows.length ? (o.empty || '没有可用的镜头') : '这一趟没有改动，切到「全部」看改完后的分镜')}</div>`);
      });
      okBtn.disabled = !rows.length;
      bindRows();
      bindAssets();
      paintBoardSum();
    }
    /* 就地改一格 = 只写数据 + 改读数，**不重画清单**：整表重画会把正在敲的那格换掉、光标跳走
       （导演台台词区那条 `paintDrift` 的教训在这里一模一样）。只有删条与拖完才 paint()。 */
    function markPin(r) {
      r.edited = true;
      const el = body.querySelector('.brow[data-u="' + r.u + '"]');
      if (el) el.classList.add('pin');
    }
    function bindRows() {
      body.querySelectorAll('.pb-name').forEach(el => {
        el.oninput = () => { const r = byU(+el.dataset.u); if (!r) return; r.name = el.value; markPin(r); };
      });
      body.querySelectorAll('.pb-dur').forEach(el => {
        el.oninput = () => {
          const r = byU(+el.dataset.u); if (!r) return;
          const v = Number(el.value);
          r.dur = Number.isFinite(v) && v > 0 ? v : null;
          markPin(r); paintBoardSum();
        };
      });
      body.querySelectorAll('.pb-text').forEach(el => {
        el.oninput = () => { const r = byU(+el.dataset.u); if (!r) return; r.text = el.value; markPin(r); };
      });
      /* 随附图缩略点开走公共灯箱（与资产库 / 收藏同一副）：× 才是摘图，点图本身是看。 */
      body.querySelectorAll('.pr-pic[data-lb]').forEach(el => {
        el.onclick = e => {
          if (e.target.closest('[data-picrm]')) return;
          const p = (o.pics || [])[+el.dataset.lb];
          if (!p || !window.Wb || !Wb.lightbox) return;
          /* 灯箱整表入手：把这一份的地址也归一，否则缩略看着正常、放大却是被 CSP 拦掉的外链。 */
          const table = (o.pics || []).map(x => Object.assign({}, x, { src: picSrcOf(x) }));
          try { Wb.lightbox.open(table[+el.dataset.lb] || p, table); } catch (err) { /* 灯箱没就绪就当没点 */ }
        };
      });
      body.querySelectorAll('[data-del]').forEach(b => {
        b.onclick = () => { const r = byU(+b.dataset.del); const i = rows.indexOf(r); if (i >= 0) rows.splice(i, 1); paint(); };
      });
      body.querySelectorAll('[data-picrm]').forEach(b => {
        b.onclick = () => {
          const r = byU(+b.dataset.u); if (!r) return;
          r.pics = (r.pics || []).filter(x => x !== +b.dataset.picrm);
          const cell = b.closest('.pr-pic');
          if (cell) cell.remove();          // 就地摘一枚，不整行重画（与改格那一族同一立场）
          markPin(r); paintBoardSum();
        };
      });
      if (CFG) bindCfg();
      bindDrag();
    }
    /* ---- 配置条：公共件只认适配器与钩子，重画只换这一行的配置条 ---- */
    function cfgHooks(r) {
      return {
        touch: () => touchCfg(r),
        changed: kind => {
          if (kind === 'model' && r.cfg && r.cfg.dur != null) r.dur = r.cfg.dur;
          markPin(r); paintBoardSum();
        },
        repaint: () => paintCfgRow(r),
        note: (text, bad) => note(text, bad),
      };
    }
    function bindCfg() {
      body.querySelectorAll('.bcfg').forEach(box => {
        const r = byU(+box.dataset.u);
        if (r) CfgStrip.bind(box, r, CFG, cfgHooks(r));
      });
    }
    function paintCfgRow(r) {
      const box = body.querySelector('.bcfg[data-u="' + r.u + '"]');
      if (box) CfgStrip.paint(box, r, CFG, cfgHooks(r), { u: r.u });
    }
    let dragU = null;
    const clearMarks = () => body.querySelectorAll('.dropbef,.dropaft').forEach(n => n.classList.remove('dropbef', 'dropaft'));
    const afterMid = (e, row) => { const b = row.getBoundingClientRect(); return e.clientY > b.top + b.height / 2; };
    function bindDrag() {
      body.querySelectorAll('.grip').forEach(g => {
        const row = g.parentNode;
        g.addEventListener('dragstart', e => {
          dragU = +row.dataset.u;
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            try { e.dataTransfer.setData('text/plain', String(dragU)); } catch {}
          }
          row.classList.add('drag');
        });
        g.addEventListener('dragend', () => { dragU = null; row.classList.remove('drag'); clearMarks(); });
      });
      body.querySelectorAll('.brow').forEach(row => {
        row.addEventListener('dragover', e => {
          const from = byU(dragU), to = byU(+row.dataset.u);
          /* 跨场（或拖到自己身上）时**不 preventDefault**：浏览器于是给「禁止落」的光标，
             既不落点也不弹一句「拖不过去」—— 这一条做不到是设计，不是坏了，别拿 Toast 喊。 */
          if (!from || !to || from === to || from.scene !== to.scene) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
          clearMarks();
          row.classList.add(afterMid(e, row) ? 'dropaft' : 'dropbef');
        });
        row.addEventListener('dragleave', () => row.classList.remove('dropbef', 'dropaft'));
        row.addEventListener('drop', e => {
          const from = byU(dragU), to = byU(+row.dataset.u);
          const tail = afterMid(e, row);
          clearMarks();
          if (!from || !to || from === to || from.scene !== to.scene) return;
          e.preventDefault();
          rows.splice(rows.indexOf(from), 1);
          let j = rows.indexOf(to); if (tail) j++;
          rows.splice(j, 0, from);
          dragU = null;                       // 拖把手那个节点已经随整表重画换掉，dragend 未必还落到它身上
          paint();
        });
      });
    }
    /* 读数：条数与秒数同步改，估价异步问（见下面 queueEst）。 */
    function paintBoardSum() {
      if (typeof o.describe === 'function') {
        const sub = dlg.querySelector('.pr-head .sub');
        if (sub) sub.textContent = o.describe(snapshot()) || '';
      }
      qN.textContent = String(rows.length);
      const chgN = sum.querySelector('#prChangedN');
      if (chgN) chgN.textContent = String(rows.filter(isChanged).length);
      if (canDur) {
        let tot = 0, miss = 0;
        rows.forEach(r => { if (r.dur == null) miss++; else tot += r.dur; });
        qTot.textContent = tot > 0 ? Math.round(tot) + ' 秒' + (miss ? '（' + miss + ' 镜没填时长）' : '')
          : (miss ? '时长都没填' : '—');
      } else { sum.querySelectorAll('.s')[1].hidden = true; }
      queueEst();
    }
    /* 估价的三条规矩（与导演台 `refreshEst` 那一族同一立场）：
       ① 影响价钱的那几个数没变就不重问，也不把屏幕上已有的数擦成「估价中…」；
       ② 连续改格只问一次（去抖 500ms），期间回来的旧答案按序号作废；
       ③ 问不到只说「报价不可用」，采用那颗按钮照常能点。 */
    let estSig = '', estSeq = 0, estTimer = null;
    function queueEst() {
      if (!canEst) return;
      /* 影响价钱的输入也要进指纹：改了型号 / 档位 / 分辨率为 / 通用配置 / 高级开关，
         估价必须重问 —— 只看秒数会让「界面换了型号，价还是上一型的」一直摆在那儿。 */
      const sig = rows.length + '|' + rows.map(r => (r.dur == null ? '' : r.dur)
        + (r.cfg ? ':' + [r.cfg.model, r.cfg.tier, r.cfg.res, r.cfg.ar, r.cfg.size, r.cfg.format,
          JSON.stringify(r.cfg.opts || {}), JSON.stringify(r.cfg.adv || {})].join('~') : '')).join(',');
      if (sig === estSig) return;
      estSig = sig;
      estSeq++;
      if (qEst) qEst.textContent = '估价中…';
      if (estTimer) clearTimeout(estTimer);
      estTimer = setTimeout(() => { estTimer = null; runEst(); }, 500);
    }
    async function runEst() {
      const my = ++estSeq;
      const list = snapshot();
      let t = '';
      try { t = String((await o.estimate(list)) || ''); } catch { t = ''; }
      if (my !== estSeq || !dlg.isConnected) return;
      if (qEst) qEst.textContent = t.trim() || '待报价';
    }
    /* 「重新规划」：新方案覆盖上来，但**用户改过的那几条原样留着**（判据是「改过没有」，不是第几条）。
       归并按场走：新方案里还在的场按新顺序摆，改过的那几条接在本场新条目之后；
       只剩钉住条目的场（新方案里没有这一场了）整组追加到表尾并计数说明。 */
    function mergeFresh(fresh, previous) {
      const pinned = previous.filter(r => r.edited);
      const pk = new Set(pinned.map(r => r.key));
      const fmap = new Map(), pmap = new Map(), scenes = [];
      const put = (m, r) => { if (!m.has(r.scene)) m.set(r.scene, []); m.get(r.scene).push(r); };
      fresh.forEach(r => { if (pk.has(r.key)) return; put(fmap, r); if (scenes.indexOf(r.scene) < 0) scenes.push(r.scene); });
      pinned.forEach(r => put(pmap, r));
      pmap.forEach((_, s) => { if (scenes.indexOf(s) < 0) scenes.push(s); });
      const freshKeys = new Set(fresh.map(r => r.key));
      const out = []; let orphan = 0;
      scenes.forEach(s => {
        const ps = pmap.get(s) || [];
        ps.forEach(r => { if (!freshKeys.has(r.key)) orphan++; });
        (fmap.get(s) || []).concat(ps).forEach(r => out.push(r));
      });
      return { out, pinned: pinned.length, orphan };
    }
    function note(t, bad) {
      if (!qPin) return;
      qPin.textContent = t || '';
      qPin.hidden = !t;
      qPin.classList.toggle('bad', !!bad);
    }
    /* 「待建素材」那块（`o.assetEditable`）：拆分镜那一条要建档的角色/场景/物品。
       它**不是镜头** —— 所以单独一块，画在镜头清单上面：可逐条改名字 / 外貌 / 音色描述、可删。
       确认时把编辑后的那一份交给调用方（`o.onAssets(assets)`）——
       用回调而不是改返回值形状，是为了不破坏现有那些「返回数组」的调用方。 */
    let assets = Array.isArray(o.assets) ? o.assets.map(a => Object.assign({}, a)) : [];
    const canAssets = !!o.assetEditable;
    /* 素材名字的归一：跟全站那把尺子（window.nameKey）一样 —— 「小雅」与「小雅 」算同一条。
       没有 window.nameKey 时退回 trim + 小写（判据不会更严，只是近名可能不合并）。 */
    const nameKeyOf = s => {
      const t = String(s == null ? '' : s).trim();
      if (!t) return '';
      return (window.nameKey ? window.nameKey(t) : t.toLowerCase());
    };
    /* 「素材确认」（2026-11 起与联网找参考合并成一张清单）：每条带 AI 的建议（存 / 不存 + 理由），
       可逐条改：存不存、名字、类别、描述、音色、分组、图从哪来（搜索图 / 写入后出图 / 先不出图）。
       分组默认是项目组（`o.assetGroupDefault`），可从已有分组里挑或直接写一个新组名；
       顶上一行能把全部条目一键设成同一组。确认时整份交给调用方，`save` 为假的那几条调用方不建。 */
    const groupList = Array.isArray(o.assetGroups) ? o.assetGroups.filter(Boolean) : [];
    const defGroup = String(o.assetGroupDefault || '');
    /* 默认值补在画之前（幂等）：「按这句再改」「重新规划」换进来的新条目也走这一处。 */
    const fillAssetDefaults = () => assets.forEach(a => {
      if (a.save === undefined) a.save = a.aiSave !== false;
      if (a.group === undefined) a.group = defGroup;
      if (!a.picSrc) a.picSrc = a.pic ? 'search' : 'draw';
    });
    function assetRowsHTML() {
      if (!canAssets) return '';
      fillAssetDefaults();
      if (!assets.length) return '<div class="pr-assets"><div class="gh"><b>素材确认</b>'
        + '<span class="gn">0 条</span></div><div class="pr-note">这一趟没有要存进素材库的东西</div></div>';
      const nSave = assets.filter(a => a.save && String(a.name || '').trim()).length;
      const dl = '<datalist id="paGroupList">' + [...new Set([defGroup].concat(groupList).filter(Boolean))]
        .map(g => '<option value="' + window.esc(g) + '"></option>').join('') + '</datalist>';
      return '<div class="pr-assets"><div class="gh"><b>素材确认</b>'
        + '<span class="gn">存 ' + nSave + ' / ' + assets.length + ' 条</span>'
        + '<span class="pa-bulk"><input class="pa-bulkg" list="paGroupList" value="' + window.esc(defGroup) + '" placeholder="分组名" aria-label="全部设为这个分组">'
        + '<button type="button" class="ghost mini" data-abulk="1">全部设为这个组</button></span></div>'
        + '<div class="pr-note">AI 的建议已经勾好：勾上的写入时存进素材库（之后拆分镜、生图都能 @ 它），不勾的只在这一趟里用。每条都能改。</div>'
        + dl
        + assets.map((a, i) => `<div class="pr-arow${a.save ? '' : ' off'}" data-a="${i}">
            <label class="pa-save" title="存进素材库"><input type="checkbox" data-asave="${i}"${a.save ? ' checked' : ''}></label>
            ${a.pic ? `<img class="pa-pic" alt="" src="${window.esc(a.pic)}">` : ''}
            <input class="pa-name" data-a="${i}" value="${window.esc(a.name || '')}" placeholder="名字" aria-label="这一条素材的名字">
            <select class="pa-kindsel" data-akind="${i}" aria-label="类别">${[['actor', '角色'], ['scene', '场景'], ['prop', '物品']]
              .map(([k, t]) => `<option value="${k}"${(a.kind || 'actor') === k ? ' selected' : ''}>${t}</option>`).join('')}</select>
            <input class="pa-look" data-a="${i}" value="${window.esc(a.look || '')}" placeholder="外貌 / 场景 / 物品描述" aria-label="外貌描述">
            ${(a.kind || 'actor') === 'actor' ? `<input class="pa-voice" data-a="${i}" value="${window.esc(a.voice || '')}" placeholder="音色描述（30~80 字）" aria-label="音色描述">` : ''}
            <input class="pa-group" data-agroup="${i}" list="paGroupList" value="${window.esc(a.group || '')}" placeholder="分组（空 = 未分组）" aria-label="存进哪个分组">
            <select class="pa-picsrc" data-apic="${i}" aria-label="图从哪来">${(a.pic ? [['search', '用搜索图']] : [])
              .concat([['draw', '写入后出图'], ['none', '先不出图']])
              .map(([k, t]) => `<option value="${k}"${a.picSrc === k ? ' selected' : ''}>${t}</option>`).join('')}</select>
            <span class="pa-ai${a.aiSave === false ? ' no' : ''}" title="${window.esc(a.why || '')}">${a.aiSave === false ? 'AI 建议不存' : 'AI 建议存'}${a.why ? ' · ' + window.esc(a.why) : ''}</span>
            <button type="button" class="x iconbtn" data-adel="${i}" title="从清单里去掉">${icon('close', 11)}</button>
          </div>`).join('')
        + '</div>';
    }
    function bindAssets() {
      if (!canAssets) return;
      /* 改过的打一个 `edited` 标记 —— 「重新规划」那一轮据此把改过的那几条原样留着
         （与镜头清单的 mergeFresh 同一立场）。 */
      const mark = a => { if (a) a.edited = true; };
      const assetAt = el => assets[+(el.dataset.a || el.dataset.asave || el.dataset.akind || el.dataset.agroup || el.dataset.apic)];
      body.querySelectorAll('.pa-name').forEach(el => {
        el.oninput = () => { const a = assetAt(el); if (a) { a.name = el.value; mark(a); } };
      });
      body.querySelectorAll('.pa-look').forEach(el => {
        el.oninput = () => { const a = assetAt(el); if (a) { a.look = el.value; mark(a); } };
      });
      body.querySelectorAll('.pa-voice').forEach(el => {
        el.oninput = () => { const a = assetAt(el); if (a) { a.voice = el.value; mark(a); } };
      });
      body.querySelectorAll('.pa-group').forEach(el => {
        el.oninput = () => { const a = assetAt(el); if (a) { a.group = el.value.trim(); mark(a); } };
      });
      body.querySelectorAll('[data-asave]').forEach(el => {
        el.onchange = () => { const a = assetAt(el); if (a) { a.save = el.checked; mark(a); paint(); } };
      });
      body.querySelectorAll('[data-akind]').forEach(el => {
        el.onchange = () => { const a = assetAt(el); if (a) { a.kind = el.value; mark(a); paint(); } };
      });
      body.querySelectorAll('[data-apic]').forEach(el => {
        el.onchange = () => { const a = assetAt(el); if (a) { a.picSrc = el.value; mark(a); } };
      });
      const bulk = body.querySelector('[data-abulk]');
      if (bulk) bulk.onclick = () => {
        const g = String((body.querySelector('.pa-bulkg') || {}).value || '').trim();
        assets.forEach(a => { a.group = g; mark(a); });
        paint();
      };
      body.querySelectorAll('[data-adel]').forEach(b => {
        b.onclick = () => { assets.splice(+b.dataset.adel, 1); paint(); };
      });
    }
    okBtn.onclick = () => {
      const per = new Map(), out = [];
      rows.forEach(r => {
        /* 空正文照旧丢掉（「这一条没写出任何东西」= 不采用它），`keep` 是调用方留的例外 ——
           与平铺那一份同一个判据。 */
        if (!r.raw.keep && !(r.text || '').trim()) return;
        const n = (per.get(r.scene) || 0) + 1; per.set(r.scene, n);
        const row = {
          key: r.key, scene: r.scene, name: r.name, dur: r.dur, text: r.text,
          shotNo: n,                       // 该场第几镜：只给报告用，落盘认的是数组顺序
          label: r.scene + ' · 镜头 ' + n,
          /* 接续标记与拆的时候挑好的型号（空串 = 这一镜不接）：落盘要写 `linkPrev` / `model`，
             没这两项，弹窗里看得见的「接上一镜」写进去就没了。 */
          chain: r.chain === 'tail' ? 'tail' : '',
          chainModel: r.chainModel,
          /* 型号与配置（导演台那一趟）：落盘只认这一份；`base` 是这一行没指定时的底稿。 */
          cfg: r.cfg || null, base: r.base || null,
          /* AI 点的随附图（下标数组，可能已被人在弹窗里摘过几张）：落盘要按它挂参考图。 */
          pics: (r.pics || []).slice(),
        };
        /* 「未改」的展示行：用户在弹窗里动过就翻成改镜（就地更新），原样则保留 kept 让落盘跳过。 */
        const merged = Object.assign({}, r.raw, row);
        if (r.raw.kept && r.edited) {
          merged.kept = false;
          merged.upd = true;
          merged.shotId = r.raw.shotId;
        } else if (r.raw.kept) {
          merged.kept = true;
        }
        out.push(merged);
      });
      if (typeof o.validate === 'function') {
        const why = o.validate(out);
        if (why) { note(why, true); return; }
      }
      /* 「待建素材」那一份交给调用方（拆分镜那一条要拿去建档出图）。
         用回调而不是改返回值形状 —— 返回值是数组，改形状会破坏现有那些调用方。 */
      if (canAssets && typeof o.onAssets === 'function') {
        try { o.onAssets(assets.filter(a => String(a.name || '').trim())); } catch (e) { /* 交不回去也不拦采用 */ }
      }
      close(dlg, out, resolve);
    };
    dlg.querySelector('#prCancel').onclick = () => close(dlg, null, resolve);
    dlg.addEventListener('cancel', e => { e.preventDefault(); close(dlg, null, resolve); });
    const retry = dlg.querySelector('#prRetry');
    /* 「按这句再改」：新方案是**从此刻这份改出来的**（手改已经喂回去了）——
       整份替换，不走 mergeFresh 的「改过的留着」那一条（那是给「从剧本重拆」的重新规划用的：
       那份新方案不认识用户的手改）。待建素材照旧保住手改的那几条（与重新规划同一立场）。 */
    const follow = mountFollow(dlg, o, okBtn, () => !rows.length, {
      /* 快照带 raw（ref / shotId 在里面）：follow 轮回来时「改哪一镜」的锚点不能丢。 */
      snapshot,
      install: (freshItems, freshAssets) => {
        rows = normAll(freshItems || []);
        if (canAssets && Array.isArray(freshAssets)) {
          const editedNames = new Set(assets.filter(a => a.edited).map(a => nameKeyOf(a.name)));
          const seen = new Set(editedNames);
          assets = assets.filter(a => editedNames.has(nameKeyOf(a.name)))
            .concat((freshAssets || []).filter(a => a && !seen.has(nameKeyOf(a.name))).map(a => Object.assign({}, a)));
        }
        paint();
      },
    });
    if (o.retry) {
      retry.innerHTML = icon('refresh', 13) + ' 重新规划';
      retry.onclick = async () => {
        if (follow.busy()) return;               // 「按这句再改」在跑：让它跑完，别两路一起换清单
        retry.disabled = true; retry.textContent = '规划中…';
        note('');
        const mine = rows;                 // 问失败时要原样退回的这一版：一个字都不动
        const mineAssets = assets.slice(); // 同上：待建素材那一份也一个字都不动
        rows = []; paint();
        let fresh = null, why = '';
        try { fresh = normAll(await o.retry()); } catch (e) { why = errText(e); }
        if (!dlg.isConnected) return;
        if (why) {
          rows = mine; paint();
          note('重新规划失败：' + why, true);
        } else {
          const m = mergeFresh(fresh, mine);
          rows = m.out;
          /* 待建素材：新一轮的清单也换掉，但**用户改过的那几条原样留着**
             （与镜头的 mergeFresh 同一立场：改过的不被新一轮冲掉）。 */
          if (canAssets && typeof o.retryAssets === 'function') {
            const editedNames = new Set(mineAssets.filter(a => a.edited).map(a => nameKeyOf(a.name)));
            let fa = null;
            try { fa = await o.retryAssets(); } catch (e) { fa = null; }
            if (!dlg.isConnected) return;
            if (Array.isArray(fa)) {
              const keep = mineAssets.filter(a => editedNames.has(nameKeyOf(a.name)));
              const seen = new Set(keep.map(a => nameKeyOf(a.name)));
              assets = keep.concat(fa.filter(a => a && !seen.has(nameKeyOf(a.name))).map(a => Object.assign({}, a)));
            } else {
              assets = mineAssets;    // 没问成 / 没提供这一路 → 保持原样，不清空
            }
          }
          paint();
          note(m.pinned ? '已留着改过的 ' + m.pinned + ' 条'
            + (m.orphan ? '，其中 ' + m.orphan + ' 条原样保留' : '') : '', false);
        }
        retry.disabled = false; retry.innerHTML = icon('refresh', 13) + ' 重新规划';
      };
    } else retry.style.display = 'none';
    paint();
  }

  window.PromptReview = {
    /* ---------- 过程面板（转圈 / AI 反问 / 流式都画在这张居中弹窗里）----------
       与随后的审阅是**同一张**：调用方把返回的 dlg 作为 openList 的 `shell` 交回去，
       那边的 mount(title, sub, shell) 只换标题接着用，屏幕中间不闪。
       foot 只留一颗「取消」（Esc 同一路）：先调 onAbort（调用方收掉自己等着的 Promise），
       再把弹窗收掉。审阅接手后 __prAbort 已摘掉，Esc 归审阅自己的出口。
       `cancelLabel` 换那颗按钮的字；`keepOpenOnAbort` 让停止**只中止在途请求**、
       弹窗留在原地等调用方收尾（要么把同一张弹窗换成审阅，要么自己 closeProcess）——
       按钮当场换面并停用，连点不会重复中止。 */
    openProcess(o) {
      o = o || {};
      const dlg = mount(o.title || 'AI 正在准备…', o.sub, null, o.size);
      dlg.querySelector('#prOk').style.display = 'none';
      dlg.querySelector('#prRetry').style.display = 'none';
      dlg.__prAbort = typeof o.onAbort === 'function' ? o.onAbort : null;
      const cancelBtn = dlg.querySelector('#prCancel');
      cancelBtn.textContent = o.cancelLabel || '取消';
      const abort = () => {
        const fn = dlg.__prAbort;
        if (typeof fn !== 'function') return;   // 审阅已经接手：Esc 让审阅自己的出口处理
        dlg.__prAbort = null;
        if (o.keepOpenOnAbort) {
          cancelBtn.textContent = '正在停止…';
          cancelBtn.disabled = true;
        } else {
          closeProcess(dlg);
        }
        fn();
      };
      cancelBtn.onclick = abort;
      dlg.addEventListener('cancel', e => { e.preventDefault(); abort(); });
      /* 切页强关也走 abort：调用方等着的那趟请求要收到中止，不能只关画面。 */
      window.DialogSettle.arm(dlg, null, () => abort());
      return dlg;
    },
    closeProcess(dlg) { closeProcess(dlg); },

    open(o) {
      return new Promise(resolve => {
        const dlg = mount(o.title || 'AI 润色结果', o.sub, null, o.size);
        window.DialogSettle.arm(dlg, null, v => close(dlg, v, resolve));
        const body = dlg.querySelector('#prBody');
        const okBtn = dlg.querySelector('#prOk');
        okBtn.textContent = o.applyLabel || '采用这段提示词';
        dlg.querySelector('#prHint').textContent = o.hint || '';
        const paint = after => {
          keepBodyScroll(body, () => {
            body.innerHTML = `<div class="pr-cols">
              <div class="pr-col"><h4>原始内容</h4><div class="ro" id="prBefore"></div></div>
              <div class="pr-col"><h4>AI 润色后（可编辑）</h4><textarea id="prAfter"></textarea></div>
            </div>`;
          });
          body.querySelector('#prBefore').textContent = o.before || '(空)';
          body.querySelector('#prAfter').value = after;
          /* 焦点送进输入框是为了「光标接着打」，**不是**为了把视角拽过去 → preventScroll */
          if (window.focusQuiet) window.focusQuiet(body.querySelector('#prAfter'));
        };
        paint(o.after || '');
        okBtn.onclick = () => close(dlg, (body.querySelector('#prAfter').value || '').trim() || null, resolve);
        dlg.querySelector('#prCancel').onclick = () => close(dlg, null, resolve);
        dlg.addEventListener('cancel', e => { e.preventDefault(); close(dlg, null, resolve); });
        const retry = dlg.querySelector('#prRetry');
        if (o.retry) {
          retry.onclick = async () => {
            retry.disabled = true; retry.textContent = '润色中…';
            keepBodyScroll(body, () => { body.innerHTML = '<div class="pr-loading"><span class="spin-dot"></span>正在重新润色…</div>'; });
            try { paint(await o.retry()); } catch (e) { paint(''); body.insertAdjacentHTML('afterbegin', `<div class="hint t-err" style="margin-bottom: var(--sp-8)">重新润色失败：${window.esc(e.message)}</div>`); }
            retry.disabled = false; retry.innerHTML = icon('refresh', 13) + ' 重新润色';
          };
        } else retry.style.display = 'none';
      });
    },

    openList(o) {
      return new Promise(resolve => {
        const dlg = mount(o.title || 'AI 规划结果', o.sub, o.shell, o.size);
        window.DialogSettle.arm(dlg, null, v => close(dlg, v, resolve));
        const body = dlg.querySelector('#prBody');
        const okBtn = dlg.querySelector('#prOk');
        okBtn.textContent = o.applyLabel || '采用并开始生成';
        dlg.querySelector('#prHint').textContent = o.hint || '';
        /* 分镜那一种走上面那一套分组审阅，**当场 return**：下面这份平铺实现不认识 mode，
           时间切片与图像拆段那些调用方（不传 mode）走的还是原路 —— 一条 if 之外的字节都不动。 */
        if (o.mode === 'board') { openBoard(o, dlg, body, okBtn, resolve); return; }
        /* 条目上**多带的字段原样带着走**（`...x`）：导演台「修改现有分镜」拿它记 op / 目标镜头
           / 改哪几段（label 与 text 只是给人的两栏）。以前这里只挑 label / text 重拼 ——
           调用方拿回条目时附加字段全丢了，只能靠标签正则回查，场景名一改就对不上号。
           重拼 label / text 两个键是为了保住老形状（调用方都读这两项）。 */
        let items = (o.items || []).map(x => ({ ...x, label: x.label, text: x.text }));
        const paint = () => {
          /* `it.sub` 是可选的一行小字（只给人看「这一条会改什么」，如「原：… · 时长 5→8 秒」），
             不参与编辑 —— 要改的正文在右边的 textarea 里。 */
          keepBodyScroll(body, () => {
            body.innerHTML = items.length ? items.map((it, i) => `<div class="pr-row" data-i="${i}">
                <span class="tt">${window.esc(it.label)}${it.sub ? `<span class="psub">${window.esc(it.sub)}</span>` : ''}</span>
                <textarea data-i="${i}">${window.esc(it.text || '')}</textarea>
                ${(it.ref || (it.before != null && String(it.before) !== String(it.text || ''))) ? `<div class="pr-ref">${it.ref ? `<button type="button" class="ui-linkbtn" data-refbtn="${i}" data-refkind="ref">对照稿</button>` : ''}${(it.before != null && String(it.before) !== String(it.text || '')) ? `<button type="button" class="ui-linkbtn" data-refbtn="${i}" data-refkind="before">原文</button>` : ''}<div class="pr-refbody" hidden></div></div>` : ''}
                <button type="button" class="x iconbtn" data-del="${i}" title="删掉这一条">${window.icon('close', 11)}</button>
              </div>`).join('') : `<div class="pr-loading">${window.esc(o.empty || '没有可用的画面')}</div>`;
          });
          okBtn.disabled = !items.length;
          body.querySelectorAll('textarea').forEach(ta => ta.oninput = () => { items[+ta.dataset.i].text = ta.value; });
          body.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { items.splice(+b.dataset.del, 1); paint(); });
          /* 条目自带的对照稿（润色全部文案那一路）：默认收起，点一颗展开看那一条的中文版。 */
          /* 「原文」（`it.before`）同一块展开区：点哪颗显示哪一份，再点同一颗收起。 */
          body.querySelectorAll('[data-refbtn]').forEach(b => {
            const fb = b.parentElement.querySelector('.pr-refbody');
            b.onclick = () => {
              const kind = b.dataset.refkind || 'ref';
              if (!fb.hidden && fb.dataset.kind === kind) { fb.hidden = true; return; }
              const it = items[+b.dataset.refbtn] || {};
              fb.textContent = String((kind === 'before' ? it.before : it.ref) || '');
              fb.dataset.kind = kind;
              fb.hidden = false;
            };
          });
        };
        paint();
        /* 空正文的条目默认丢掉（「这一张没写出任何东西」= 不生成它）；`keep` 是给
           「只改名字 / 时长，没有正文可展示」那一类留的例外 —— 正文那一格本来就是空的，
           照默认丢它等于用户点了「写入」而改动一条都没落下去。 */
        okBtn.onclick = () => close(dlg, items.filter(x => x.keep || (x.text || '').trim()), resolve);
        dlg.querySelector('#prCancel').onclick = () => close(dlg, null, resolve);
        dlg.addEventListener('cancel', e => { e.preventDefault(); close(dlg, null, resolve); });
        const retry = dlg.querySelector('#prRetry');
        /* 「按这句再改」（平铺审阅，导演台「修改现有分镜」那一路在用）：此刻的条目递回去当底稿。 */
        const follow = mountFollow(dlg, o, okBtn, () => !items.length, {
          snapshot: () => items.map(x => ({ ...x })),
          install: freshItems => { items = (freshItems || []).map(x => ({ ...x, label: x.label, text: x.text })); paint(); },
        });
        if (o.retry) {
          /* `retryLabel` / `retryBusy`：调用方可以换掉「重新规划」的说法（润色全部文案那一路是「重试失败的 N 条」）；
             retry 收到**此刻的条目快照**（含用户手改），返回新的整份条目 —— 不认参数的老调用方照旧。 */
          const rLabel = () => (typeof o.retryLabel === 'function' ? o.retryLabel() : o.retryLabel) || '重新规划';
          retry.innerHTML = icon('refresh', 13) + ' ' + window.esc(rLabel());
          retry.onclick = async () => {
            if (follow.busy()) return;             // 「按这句再改」在跑：让它跑完
            const snap = items.map(x => ({ ...x }));
            retry.disabled = true; retry.textContent = o.retryBusy || '规划中…';
            keepBodyScroll(body, () => { body.innerHTML = '<div class="pr-loading"><span class="spin-dot"></span>' + window.esc(o.retryBusy || '正在重新规划…') + '</div>'; });
            try { items = (await o.retry(snap)).map(x => ({ ...x, label: x.label, text: x.text })); }
            catch (e) { items = o.retryKeep ? snap : []; body.insertAdjacentHTML('afterbegin', `<div class="hint t-err" style="margin-bottom: var(--sp-8)">${window.esc(o.retryKeep ? '重试失败' : '重新规划失败')}：${window.esc(e.message)}</div>`); }
            retry.disabled = false; retry.innerHTML = icon('refresh', 13) + ' ' + window.esc(rLabel());
            paint();
          };
        } else retry.style.display = 'none';
      });
    },
  };
})();
