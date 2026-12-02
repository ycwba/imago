/* 导演台Mid域：由 engine.js 按域机械搬出（内部保持命令式、按域拆模块，
   engine.js 只留状态与接线）。区间内的代码逐字保留，只有点名的几处引擎可变状态改经访问器读，
   区间外的名字一律由 createMid(E) 递进来 —— 这一份里不留第二套工程数据。
   document / window 用参数名遮蔽全局：页面作用域岛递进来的那两份代理继续生效，
   弹层、拖拽示意与键盘监听不会挂到别的常驻页面上。 */
import { filmOf, filmTotal, candidateWindow, srcHeadOf, srcUsedOf } from '../film.js';
import { takePromptOf, anyPromptOf } from '../takes.js';

export function createMid(E, document, window) {
  const {
  cfg,
    $,
    playSafe,
    Play,
    projOf,
    allShots,
    curScene,
    curShot,
    fmtDur,
    restoreCurCandOf,
    shotDurText,
    shotReady,
    dragBusy,
    filmEdited,
    scheduleSave,
    scheduleSaveQuiet,
    thumbKey,
    shotStatusOf,
    candThumbInner,
    candPlaceholder,
    candAddTile,
    midCandExpandOf,
    bindPbFull,
    fullscreenHold,
    playerMediaOf,
    playerAreaHTML,
    candActsHTML,
    bindCandActs,
    selectCandidate,
    scrollCurThumbIntoView,
    bindCandidateStrip,
    sortCandidates,
    renderScenesSoon,
    midEditTrimOf,
    setTrimMode,
    importMedia,
    importMediaFile,
    curDraftCand,
    Timeline,
    Edit,
    syncGenGate,
    syncAtBack,
    renderEditor,
    renderAll,
    setStatus,
    genAllWaitOf,
  } = E;

/* 「这一条候选是用哪句话生成的」—— 当前查看的那条候选自己的描述（候选各自一份，没有回落）。
   为什么必须按**候选**取：一条候选镜头一份自己的描述（`c.prompt` 恒为字符串），
   提示词框、生成闸、润色原文都读这一份。 */
function promptTextOf(sh) {
  const c = sh && (sh.candidates || [])[projOf().curCand];
  return takePromptOf(sh, c);
}
/* 把提示词框按**当前查看的候选**刷一遍（字数、@ 高亮镜像、按钮状态一起）。
   selectCandidate 走的就是它 —— 那一条路刻意不重画整栏（重画会重建候选缩略图）。 */
function paintPromptBox(sh) {
  const ta = $('edPrompt');
  if (!ta || !sh) return;
  const txt = promptTextOf(sh);
  if (ta.value !== txt) ta.value = txt;
  const pc = $('pCnt'); if (pc) pc.textContent = ta.value.trim().length + ' 字';
  syncGenGate(sh);
  syncAtBack(sh);
}
/* 中栏空态：按这一镜的实际情况给出文案（不再写死「点右侧生成这一镜」） */
function playerEmptyText(sh) {
  /* 生成全部分镜的接续链里，这一镜正在等上一镜出画面：先说清在等什么，
     不摆「这条候选还没有描述」那种要用户动手的指路。等待集合只在点按钮那一刻装配，
     之后新加的镜头永远不在里面（它没参与这一次批量）。 */
  const wait = genAllWaitOf(sh);
  if (wait) return [wait, ''];
  if (curDraftCand()) {
    if (!promptTextOf(sh).trim()) return ['这条候选还没有描述', '在右侧「提示词」里写一句，再点「生成这条」'];
    return ['这条候选还没有画面', '点右侧「生成这条」开始生成'];
  }
  /* 还没写提示词时**不要**推荐「AI 润色提示词」：那道润色入口的守卫是
     「提示词不能为空」（见 polish 那一支的 if (!cfg(sh).prompt.trim())），
     而新工作区默认只有一个空镜头 —— 于是这句话推荐的那个按钮，
     对第一次打开的人**必定失败**。
     也不能说「直接点生成，平台会自己编」：空提示词会被 shotBlockReason 拦下（NO_PROMPT_WHY），
     生成按钮压根不发起请求 —— 那是另一句兑现不了的承诺。
     只说一件照做就能成的事：先写一句。（引号里给出可照抄的句式，省掉「该写什么」的猜测。）
     候选自己的描述也算这一镜有文字：只有基准与候选全空时才是「还没有画面描述」。 */
  if (!anyPromptOf(sh)) return ['这一镜还没有画面描述',
    '先在右边写一句就能生成 —— 例：「她站在天台栏杆边，风把头发吹起来，背影」'];
  if (!sh.candidates.length) return ['画面还没生成', '点右侧「生成这一镜（' + (sh.draw || 1) + ' 条）」开始生成'];
  if (sh.candidates.some(c => Wb.stLive(c.status))) return ['正在生成这一镜…', ''];
  if (sh.candidates.every(c => ['failed', 'cancelled'].includes(c.status))) return ['这一镜生成失败', '候选卡上有失败原因，改改提示词或换个型号再来一次'];
  return ['候选还没有画面', '稍等片刻，或点右侧再生成一条'];
}
/* 画面比例：按真实画面尺寸算（导入的本地视频 / 资产库选的视频 / 生成的视频都用它），
   标准比例给「16:9」这种写法，非标准给近似整数比或小数比；tooltip 里带实际像素 */
function ratioLabel(w, h) {
  if (!w || !h) return '';
  const STD = [[16 / 9, '16:9'], [9 / 16, '9:16'], [4 / 3, '4:3'], [3 / 4, '3:4'], [1, '1:1'],
               [21 / 9, '21:9'], [9 / 21, '9:21'], [3 / 2, '3:2'], [2 / 3, '2:3'], [5 / 4, '5:4'], [4 / 5, '4:5']];
  const r = w / h;
  for (const [v, l] of STD) if (Math.abs(r - v) / v < 0.02) return l;      // 2% 以内算标准比例
  const g = (a, b) => (b ? g(b, a % b) : a);
  const k = g(w, h) || 1;
  const a = Math.round(w / k), b = Math.round(h / k);
  return (a <= 40 && b <= 40) ? a + ':' + b : r.toFixed(2) + ':1';
}
function updateArBadge(media) {
  const el = document.getElementById('arBadge');
  if (!el || !media) return;
  const w = media.videoWidth || media.naturalWidth || 0, h = media.videoHeight || media.naturalHeight || 0;
  if (!w || !h) return;
  el.textContent = ratioLabel(w, h);
  el.title = w + '×' + h;
}
/* 撤销 / 重做那两颗按钮已删（2026-10 用户点名）：它们埋在候选条下面那一排里，
   笔记本 / 外接键盘没有 Ctrl 的场景用不上，而剪辑态左栏的「历史编辑记录」本来就能点着退回去。
   快捷键（Ctrl+Z / Ctrl+Y）与那一处历史都还在。 */
/* 拖动中途被推迟的那一次中栏重建（见 renderMid 开头那一条）：只留一个待补的定时器 */
let midDeferT = 0;
/* 中栏上一轮画的是哪个镜头（id）：换了镜头才做一次候选游标找回（见 renderMid 里的 restoreCurCandOf）。 */
let midShownShot = '';
function renderMid() {
  /* 手里正有一次拖动 → 这一轮不重建整列（`dragBusy()` 一份判据，三处手势都算）。
     撞在拖动中途重建会把手指底下那个节点换掉：拖动中的就地重画找不到节点，
     表现是「拖到一半画面不动，松手才跳到位」，而轮询每 3 秒就会撞一次。
     松手那一下本来就走了 `filmEdited()` → 整栏重画，所以这一支只是兜底：
     手势的 `up` 里有提前 return（没改动任何东西）时，这一栏仍然会在拖动结束后补画一次。 */
  if (dragBusy()) {
    if (!midDeferT) midDeferT = setTimeout(() => { midDeferT = 0; if (!dragBusy()) renderMid(); }, 600);
    return;
  }
  const col = $('midCol');
  const body = col ? col.querySelector('#midBody') : null;
  if (!col || !body) return;
  col.classList.toggle('is-trim', midEditTrimOf());
  /* 全屏正开着 → 这一轮欠着，退出那一刻补画（判据与理由在 `fullscreenHold`）。
     必须排在 `dragBusy()` 后面、`body.innerHTML =` 那一族任何写操作之前 —— 早退得越靠前，
     少做的副作用越多（下面那几行会改 `proj.curCand`，还会摘走 `keepBox` 那只播放器节点）。 */
  if (fullscreenHold(col)) return;
  const sc = curScene(), sh = curShot();
  if (!sh) {
    body.innerHTML = window.Wb.emptyHTML('左侧添加场景和镜头开始创作');
    const hs = col.querySelector('#shotStripHost');
    if (hs) hs.hidden = true;
    return;
  }
  /* 记住播放器状态：整列每 3 秒重建一次，同一 src 时接着播，不再打断预览。
     剪辑态记「成片第几秒」而非甲板的段内秒 —— 拿段内秒接回去会跳到另一段。 */
  const oldPl = col.querySelector('#player');
  const keepPlay = midEditTrimOf()
    ? (Play.plan.length ? { t: Play.t, paused: !Play.playing } : null)
    : (oldPl ? { src: oldPl.getAttribute('src'), t: oldPl.currentTime, paused: oldPl.paused } : null);
  const idx = allShots().indexOf(sh) + 1;
  /* 换了镜头才做一次「找回正在看的那条」（restoreCurCandOf 按 vid 定位）：
     proj.curCand 是全局下标，轮询在别的镜头上重排过候选后，下标会指到别人身上 ——
     只做范围钳制的话，切回来看到的往往是已出片那条，右栏误报「已有视频」。
     同一镜头的重画不做这一步：显式焦点（助手跳转 / 导入定位）刚写好的 curCand 不被盖掉。 */
  if (midShownShot !== sh.id) { midShownShot = sh.id; restoreCurCandOf(sh); }
  sortCandidates(sh);                              // 有片的排前面、排队/生成中的排后面（顺序变了当前条会跟着走）
  const cands = sh.candidates;
  if (cands.length) projOf().curCand = Math.max(0, Math.min(Number(projOf().curCand) || 0, cands.length - 1));
  const cur = cands[projOf().curCand] || cands[0];
  const sel = sh.candidates.find(c => c.vid === sh.selId);
  /* 重画与接线整段罩在公共件里（`Wb.viewport.keep`）：`body.innerHTML =` 会把中栏的纵向滚动位与
     候选条的横向滚动位连容器一起换掉，表现是「点一下切档 / 一次轮询，画面弹回栏顶」。
     宽窗滚 `.mid-body` 自己，窄窗（≤900px）三栏放开、外层 `.director-page` 在滚 —— `outer` 一起稳住。
     播放器节点的收养（`keepBox`）管的是「不重新解码」，与滚动位是两件事，照旧留在这里。 */
  window.Wb.viewport.keep(body, () => {
    /* 整列重建会把播放区那一只 `.player-box` 一起换掉（新节点要重新加载素材、重新 seek，
       画面黑一下 —— 每 3 秒一次）。能保住就摘下来、画完塞回原处：节点不动就没有「闪」。
       · 剪辑态：这一轮画的还是剪辑态的预览面（有静止层）且 `Play` 手里有成片可播 ——
         暂停状态照样每 3 秒销毁重建，而「看着暂停的画面改剪辑」正是最常走的那条。
       · 不剪辑：新画的这只放的还是同一条素材才保；换了候选 / 镜头，保着旧节点等于显示另一条视频。
       ⚠ 保住之后下面那段一次性接线要跟着跳过：监听挂在长期活着的节点上会一层层叠。 */
    let keepBox = null;
    {
      const old2 = col.querySelector('.player-box');
      const pm = playerMediaOf(sh);
      if (!old2) { /* 这一轮本来就没有播放器可保（空态 / 还没候选） */ }
      else if (pm && oldPl && oldPl.getAttribute('src') === pm.src) { keepBox = old2; old2.remove(); }
      else if (midEditTrimOf() && old2.querySelector('#playerStill') && Play.plan.length) { keepBox = old2; old2.remove(); }
    }
    /* 候选媒体与播放器同理由：整列重画不能把已经解码好的小图 / 正在抽帧的节点换掉。
       按候选号 + 媒体身份配对，顺序变化不影响复用；新缓存已出 <img> 时优先用新图。 */
    const keepCand = new Map();
    if (!midEditTrimOf()) body.querySelectorAll('#candThumbs .cand-thumb[data-vid]').forEach(t => {
      const c = cands.find(x => String(x.vid) === t.dataset.vid);
      const media = t.querySelector('video, img');
      if (c && c.url && media) keepCand.set(String(c.vid), {
        media, key: thumbKey(c), ready: t.classList.contains('ready'),
      });
    });
    body.innerHTML = `
      <div class="mid-head">
        <span class="no">${String(idx).padStart(2, '0')}</span>
        <input class="sname" value="${esc(sh.name)}">
        <span class="meta">${esc(sc.name)} · ${shotDurText(sh)} · ${sel ? '已选用' : '未选用'}</span>
        <span class="sp"></span>
        <!-- 工作模式只剩「剪辑」一枚开关（用户点名去掉「顺序」）：镜头顺序条已经常驻在栏底，
             不再需要先点开才看得到。撤销 / 重做走 Ctrl+Z / Ctrl+Y 与剪辑态左栏的历史记录。 -->
        <span class="ui-seg mid-mode" role="tablist" aria-label="工作模式">
          <button type="button" class="${midEditTrimOf() ? 'on' : ''}" id="trimBtn" role="tab" aria-selected="${midEditTrimOf() ? 'true' : 'false'}">${icon('scissors', 13)} 剪辑</button>
        </span>
      </div>
      <div class="player-wrap" id="playerWrap">${playerAreaHTML(sh)}</div>
      ${/* 剪辑态不画候选条与「选用 / 锁定 / 删除」那排（用户点名）：轨道坞 + 播放器就是剪辑的全部，
           换候选回生成态点候选条。 */ ''}
      ${midEditTrimOf() ? '' : `
      <div class="cand-strip${midCandExpandOf() ? ' expanded' : ''}">
        <div class="thumbs" id="candThumbs">${cands.length ? cands.map((c, i) => candThumbInner(c, i === projOf().curCand)).join('') + candAddTile() : candPlaceholder()}</div>
        ${cands.length ? `<span class="cand-pager">
          <button type="button" class="ghost" id="candExpand" title="${midCandExpandOf() ? '收成一排左右滚动' : '展开成多行，一屏看完所有候选'}">${window.icon(midCandExpandOf() ? 'chevronUp' : 'chevronDown', 13)}</button>
          <button type="button" class="ghost" id="cPrev" title="上一条候选">${window.icon('stepBack', 14)}</button>
          <span class="cand-count">${projOf().curCand + 1} / ${cands.length}</span>
          <button type="button" class="ghost" id="cNext" title="下一条候选">${window.icon('stepNext', 14)}</button>
        </span>` : ''}
      </div>
      <div class="cand-acts" id="candActs">
        <!-- 导入是项目级动作，但这一屏最常用 —— 跟「选用 / 锁定 / 删除」同一排（用户点名搬到这儿）。
             尾段包成 #candActsRest：切换候选的快路径只整块换这一段，导入与弹性空的节点（连绑定）不动。 -->
        <button type="button" class="ghost" id="importMid" title="导入视频 / 素材：视频成为这一镜的新候选，图片成为静态段">${icon('box', 13)} 导入</button>
        <span class="sp"></span>
        <span class="rest" id="candActsRest">${candActsHTML(sh)}</span>
      </div>`}
      <div class="mid-tools">
        <span class="total">${fmtDur(filmTotal(filmOf(projOf()).clips))}</span>
      </div>`;
    if (keepBox) {
      const nb = col.querySelector('.player-box');
      if (nb) nb.replaceWith(keepBox);
    }
    if (keepCand.size) {
      const tiles = new Map([...col.querySelectorAll('#candThumbs .cand-thumb[data-vid]')]
        .map(t => [t.dataset.vid, t]));
      keepCand.forEach((kept, vid) => {
        const tile = tiles.get(vid), fresh = tile && tile.querySelector('video, img');
        const c = cands.find(x => String(x.vid) === vid);
        if (!tile || !fresh || !c || thumbKey(c) !== kept.key) return;
        if (kept.media.tagName === 'VIDEO' && fresh.tagName === 'IMG') return;
        fresh.replaceWith(kept.media);
        if (kept.ready) {
          tile.classList.add('ready');
          const ph = tile.querySelector('.tph');
          if (ph) ph.remove();
        }
      });
    }
    // 事件
    col.querySelector('.sname').oninput = e => { sh.name = e.target.value; renderScenesSoon(); scheduleSave('改镜头名'); };
    /* 切镜走左栏的分镜列表，撤销 / 重做走 Ctrl+Z / Ctrl+Y 与剪辑态左栏的「历史编辑记录」。
       「导出成片 / 导出素材」的出口住在页头（绑一次就好）：这一排每 3 秒随整列重建，
       绑在这里等于每次重建都重绑，导出中的按钮文案会被下一次重画冲掉。 */
    bindCandidateStrip(col);       // 候选瓦片 / 占位卡 / 「加一条候选」都要绑上（没有候选时也要能点）
    const cPrevEl = col.querySelector('#cPrev'), cNextEl = col.querySelector('#cNext');
    if (cands.length && cPrevEl && cNextEl) {
      cPrevEl.onclick = () => { selectCandidate(Math.max(0, projOf().curCand - 1)); scrollCurThumbIntoView(); };
      cNextEl.onclick = () => { selectCandidate(Math.min(cands.length - 1, projOf().curCand + 1)); scrollCurThumbIntoView(); };
      // 媒体节点按候选身份复用；没有可复用节点时再由公共层从缓存取小图。
      bindCandActs(col);
    }
    // 导入入口跟着这一排走（每一轮重建都要重绑）
    const impBtn = col.querySelector('#importMid');
    if (impBtn) impBtn.onclick = () => importMedia();
    col.querySelector('#trimBtn').onclick = () => {
      const on = !midEditTrimOf();
      setTrimMode(on);
      setStatus(on ? '已切到剪辑模式' : '已退出剪辑模式');
    };
    /* 剪辑态时间线板（`.tl-board`，铺满页宽）与三栏平级：生成态整块 hidden，剪辑态画出来。
       播放器仍在中栏 —— 两种模式切换时中栏那几块一个像素不动。
       板的接线只做一次（`Timeline.bind` 把处理器委托在板上），之后每次重建只重画内容；
       滚动位置由 `Timeline.render()` 自己收着，不靠这边记账。 */
    const board = document.getElementById('tlBoard');
    const boardBody = board ? board.querySelector('#tlBoardBody') : null;
    if (midEditTrimOf() && boardBody) {
      board.hidden = false;
      if (!boardBody.__bound) { Timeline.bind(boardBody); boardBody.__bound = true; }
      else Timeline.render();
      if (!boardBody.__boundEdit) { Edit.bind(boardBody); boardBody.__boundEdit = true; }
    } else if (board) {
      board.hidden = true;
      /* 生成态里那块板看不见，板上没有手势可言，Edit 那一份**文档级**键盘监听更要摘掉 ——
         否则 Delete / M / 空格 会在「正在写提示词」的那一栏后面剪到一条看不见的轨道。
         摘掉之后 `__bound` 仍然留着（Timeline 那一份不挂文档级监听，重画时接着用）。 */
      if (boardBody && boardBody.__boundEdit) { Edit.unbind(); boardBody.__boundEdit = false; }
    }
    /* 镜头顺序条是**生成态**那一侧的东西（与候选条同族）：剪辑态里它让位给轨道板 ——
       和左右两栏一样，两种模式各有自己的栏，不把生成态那一套留在剪辑屏上（用户点名）。
       生成态里它常显（不再由「顺序」开关决定），可点可拖排序。 */
    {
      const hs = col.querySelector('#shotStripHost');
      if (hs) hs.hidden = !!midEditTrimOf();
      if (!midEditTrimOf()) renderShotStrip(col);
    }
    wireMidPlayer(col, { cur, sh, keepPlay, keepBox });
    /* 剪辑态视频栏不滚（用户点名）：播放盒尺寸已改纯 CSS（.player-wrap 是 size 容器，
       盒宽由容器高现算，template.html 那边一条 min() 定）—— 拖轨道坞 / 改窗口全程跟手，
       不再需要整栏重画时 JS 现量 --mid-avail（那份旧量法拖坞后不重算，正是滚动条的根因）。 */
    if (window.Dropdowns) Dropdowns.build(col);   // 中栏参数条重建后重新包装下拉
  });
}
/* 中栏播放器的整段接线只有这一份（生成态整栏重画与 selectCandidate 重画播放区都调它）：
   自制控件、播放态换面、剪辑态交播放核、生成态的保留窗约束。 */
function wireMidPlayer(col, ctx) {
  const { cur, sh, keepPlay, keepBox } = ctx;
  /* 拖视频进播放区 = 导入本镜候选：与「导入」按钮同一条出口（Import.importMediaFile）。
     监听挂在 `#playerWrap` 上，节点上用 `__dropBound` 挡重复 —— 整栏重画换新节点要重绑，
     切候选（selectCandidate 复用同一只 playerWrap）只接一次，不会一层层叠。
     只收「从窗口外拖进来的文件」（isExternalFileDrag：页面内拖卡片带 text/html，不算）；
     文件合不合法由 importMediaFile 自己判（类型 / 大小 / 去重都有现成的说明话术）。 */
  const pw = col.querySelector('#playerWrap');
  if (pw && !pw.__dropBound) {
    pw.__dropBound = true;
    const takesFile = e => !!(window.isExternalFileDrag && window.isExternalFileDrag(e));
    const overFile = e => {
      if (!takesFile(e)) return;
      e.preventDefault(); e.stopPropagation();
      try { e.dataTransfer.dropEffect = 'copy'; } catch (err) { /* 设不上就按引擎默认效果走 */ }
      pw.classList.add('drop-on');
    };
    pw.addEventListener('dragenter', overFile);
    pw.addEventListener('dragover', overFile);
    pw.addEventListener('dragleave', e => {
      if (!e.relatedTarget || !pw.contains(e.relatedTarget)) pw.classList.remove('drop-on');
    });
    pw.addEventListener('drop', async e => {
      pw.classList.remove('drop-on');
      if (!takesFile(e)) return;
      e.preventDefault(); e.stopPropagation();
      const files = [...((e.dataTransfer && e.dataTransfer.files) || [])];
      for (const f of files) await importMediaFile(f);
    });
  }
  // 自制播放控件：只有播放 / 暂停（原生控件已移除，时间跳转只在剪辑里插针）
  const pl = col.querySelector('#player'), pb = col.querySelector('#pbBtn');
  /* 播到片尾后再次播放：末窗播完会停在末尾，直接 play() 只会重复最后一小段。
     记下「这次是停在片尾」和重播该从哪一秒起（保留窗的第一段开头，没有窗就 0）。
     这份状态跟着这一次接线走；换候选 / 整栏重建会重新接线，自然归零。 */
  let heldEnd = false, replayAt = 0;
    /* 可摘接线只有这一份：`pl.__pbCtl` 现读，谁建了句柄就归谁摘（剪辑态由播放核接线，没有句柄就直接挂）；
       mm:ss 读数只有 workbench.js 的 Wb.fmtClock 一份（这一处、候选播放器那一处、插针跳转那一处以前各写一份） */
    const onPl = (ev, fn, opt) => {
      const ctl = pl && pl.__pbCtl;
      const o = Object.assign({}, opt || {}, ctl ? { signal: ctl.signal } : {});
      if (pl) pl.addEventListener(ev, fn, o);
    };
    if (pl && pb && midEditTrimOf()) {
      /* 剪辑态：主时钟、媒体对齐、配音与转场全在播放核里；这一句只是把新的预览面接上去。 */
      Play.bind(col, keepPlay, keepBox);
    } else if (pl && pb) {
      bindPbFull(col.querySelector('.player-box'));
      if (pl.readyState >= 1) updateArBadge(pl);
      /* 整列重建保住旧节点之后，`addEventListener` 那一族不能每 3 秒再叠一层：
         同一只 `<video>` 上会挂几十个 `syncTime`，每个闭包抓着它那一轮的候选，越滚越慢。
         所以每次接线前先把上一份摘掉（`AbortController` 的 signal 传给 addEventListener）；
         这也顺带修了「切换候选只换 src」那一路旧监听指着上一条候选的错。
         属性类接线（`onclick` / `onplay` / `onloadedmetadata`）后者覆盖前者，不用摘。 */
      if (pl.__pbCtl) { try { pl.__pbCtl.abort(); } catch (e) { /* 播控句柄已经结束了就没有可中止的 */ } }
      const ctl = (typeof AbortController === 'function') ? new AbortController() : null;
      pl.__pbCtl = ctl;
      onPl('loadedmetadata', () => updateArBadge(pl), { once: true });
      const sync = () => { pb.innerHTML = icon(pl.paused ? 'play' : 'pause', 15); };
      // 声音开关（与播放/暂停同一类按钮），偏好记在本地
      const mb = col.querySelector('#pbMute');
      pl.muted = window.LS.get('dir_muted') === '1';
      if (mb) {
        mb.innerHTML = icon(pl.muted ? 'speakerOff' : 'speaker', 14);
        mb.onclick = e => {
          e.stopPropagation();
          pl.muted = !pl.muted;
          mb.innerHTML = icon(pl.muted ? 'speakerOff' : 'speaker', 14);
          mb.title = pl.muted ? '已静音' : '声音已开启';
          window.LS.set('dir_muted', pl.muted ? '1' : '0');
        };
      }
      // 时长信息：当前时间 / 总时长（总时长优先用视频真实时长）
      const tb = col.querySelector('#pbTime');
      const syncTime = () => {
        if (!tb) return;
        const total = (isFinite(pl.duration) && pl.duration > 0) ? pl.duration : ((cur && cur.duration) || 0);
        tb.textContent = Wb.fmtClock(pl.currentTime) + ' / ' + Wb.fmtClock(total);
        tb.title = '视频时长 ' + Wb.fmtClock(total) + (pl.muted ? '（已静音）' : '');
      };
      syncTime();
      onPl('timeupdate', syncTime);
      onPl('loadedmetadata', syncTime);
      onPl('durationchange', syncTime);
      /* 点播放：若上一次停在片尾（末窗 constraint 或原生 ended），先 seek 回保留窗起点再播 ——
         不这么做的话 currentTime 还钉在末尾，一放就是「只重复最后一秒」然后又被拉回末尾暂停。 */
      const togglePlay = () => {
        if (pl.paused) {
          if (heldEnd) {
            heldEnd = false;
            try { pl.currentTime = replayAt; } catch (e) { /* seek 被拒就按浏览器从头播 */ }
          }
          playSafe(pl);
        } else pl.pause();
        sync();
      };
      pb.onclick = e => { e.stopPropagation(); togglePlay(); };
      pl.onclick = () => { togglePlay(); };
      pl.onplay = sync; pl.onpause = sync;
      pl.onended = () => { heldEnd = true; sync(); };
      // 视频元数据到手后回填真实时长（有些数据源不带 duration 字段）
      pl.onloadedmetadata = () => {
        const d = pl.duration;
        if (isFinite(d) && d > 0 && cur && (!cur.duration || Math.abs(cur.duration - d) > 0.3)) {
          const had = Number(cur.duration) > 0;
          cur.duration = Math.round(d * 10) / 10;
          if (cur.trimE == null) cur.trimE = cur.duration;
          /* 这一格时长是从视频元数据学来的，不是用户写的，所以按「原来有没有值」分开结算
             （与右栏参数回写同一把尺子）：原来是空 = 程序第一次填 → 静默落盘，
             不占撤销步数、不推进助手的修订号（开机只是打开一页就多一枚「编辑」是假账）；
             原来存过值且差过 0.3 秒 = 动的确实是工程里那份数 → 进撤销栈并写明是谁改的。 */
          if (had) scheduleSave('时长按视频元数据收正');
          else scheduleSaveQuiet();
          renderMid();
        }
      };
      sync();
      /* 整列重建后接回原来的播放进度（src 未变时）。节点被整块保住时这一支整个跳过：
         进度与播放态还在原地，再 `currentTime =` 一次等于自己造一次 seek，画面黑一下。 */
      if (!keepBox && keepPlay && keepPlay.src && pl.getAttribute('src') === keepPlay.src) {
        const resume = () => {
          if (keepPlay.t > 0.2) { try { pl.currentTime = keepPlay.t; } catch { /* seek 被拒（元数据还没到）就保持当前位置 */ } }
          if (!keepPlay.paused) playSafe(pl);
        };
        if (pl.readyState >= 1) resume();
        else onPl('loadedmetadata', resume, { once: true });
      }
    }
    // 生成态：播放裁剪约束（剪掉的那一截不放）
    if (pl && cur && !midEditTrimOf()) {
      /* 保留窗按成片那一份算：这一镜已提升的片段在素材里各占一段源窗口（剪辑态改过刀这里跟着改）；
         还没提升时退候选自己的裁剪窗（`candidateWindow` 与 promoteCandidate 同一份）。
         按窗播，不是按「[第一段的头, 最后一段的尾]」播：中间剪掉的那一截不会照样放过去。
         落在窗外跳到紧随其后的那窗开头；后面没有窗了就停在最后一窗末尾、暂停。 */
      const kept = (filmOf(projOf()).clips || [])
        .filter(c => c && c.shotId === sh.id && c.candId === cur.vid && c.kind !== 'image')
        .map(c => [srcHeadOf(c), srcHeadOf(c) + srcUsedOf(c)])
        .sort((a, b) => a[0] - b[0]);
      if (!kept.length) { const w = candidateWindow(cur); kept.push([w.sourceStart, w.sourceStart + w.sourceDuration]); }
      onPl('timeupdate', () => {
        const t = pl.currentTime;
        const inside = kept.some(([a, b]) => t >= a - 0.05 && t <= b + 0.02);
        if (inside) return;
        const next = kept.find(([a]) => a > t);
        const last = kept[kept.length - 1];
        if (next) { try { pl.currentTime = next[0] + 0.01; } catch (e) { /* seek 被拒（元数据还没到）就保持当前位置 */ } }
        else if (t > last[1]) {
          try { pl.currentTime = last[1]; } catch (e) { /* seek 被拒（元数据还没到）就保持当前位置 */ }
          heldEnd = true; replayAt = kept[0][0];           // 停在片尾：下次点播放从第一段开头重来
          pl.pause(); if (pb) pb.innerHTML = icon('play', 15);
        } else { try { pl.currentTime = kept[0][0]; } catch (e) { /* seek 被拒（元数据还没到）就保持当前位置 */ } }
      });
    }
}
/* 顺序模式：一行镜头缩略图（每个镜头一张），可点击切换、可拖动排序。
   与左栏同一把尺：先算**结构签名**（镜头 id / 缩略键 / 状态或等待文案 / 选中 / 接续），
   没变就不重建 —— 这一排跟着中间栏的每次重画走，轮询在跑时白重建一次就是几十个节点。 */
let stripSig = '';
let stripExpanded = window.LS.get('dir_strip_expand') === '1';
function paintStripToggle(col) {
  const host = col.querySelector('#shotStripHost');
  if (!host) return;
  host.classList.toggle('expanded', stripExpanded);
  const tg = host.querySelector('#stripToggle');
  if (!tg) return;
  /* chevron 描述**内容的去向**：这一栏钉在中栏底部，展开是多行往上长（收起的那行仍在下面），
     所以收起态画朝上（点它往上展开）、展开态画朝下（点它收回去）。 */
  tg.innerHTML = icon(stripExpanded ? 'chevronDown' : 'chevronUp', 12);
  tg.title = stripExpanded ? '收成一行左右滚动' : '展开成多行，一屏看完所有镜头';
  if (!tg.__bound) {
    tg.__bound = true;
    tg.onclick = e => {
      e.stopPropagation();
      stripExpanded = !stripExpanded;
      window.LS.set('dir_strip_expand', stripExpanded ? '1' : '0');
      paintStripToggle(col);
    };
  }
}
function renderShotStrip(col) {
  const wrap = col.querySelector('#shotStrip');
  if (!wrap) return;
  paintStripToggle(col);
  const sig = allShots().map(sh => {
    const c = sh.candidates.find(x => x.vid === sh.selId);
    const waitTxt = genAllWaitOf(sh);
    return sh.id + '|' + (c ? thumbKey(c) : String(cfg(sh).firstFrame || ''))
      + '|' + (waitTxt || shotStatusOf(sh).text)
      + '|' + (sh === curShot() ? 'S' : '')
      + '|' + (cfg(sh).linkPrev === 'tail' ? 'C' : '');
  }).join('\n');
  if (sig === stripSig) return;
  stripSig = sig;
  /* 重画之前先把「此刻已经出画的那一枚媒体」按镜头收起来，建完再照身份收养（与 renderScenes 那一族同一条路）。
     顺序模式那一排跟着中间栏每 3 秒重建一次，而 `<video>` 一销毁就得重新抽帧、缓存没命中时整排退回占位 ——
     用户报的「各个地方的视频预览都在闪」，这一排就是第三份（左栏在 renderScenes、中间栏在 renderMid）。
     只收「已经画上且带得上缩略键」的那些：`data-thumb-key` 在键过长（dataURL）时公共层故意不落到属性上，
     读不到就照旧重画，不拿「大概是同一份」当判据。 */
  const keepThumb = new Map();
  wrap.querySelectorAll('.strip-item').forEach(x => {
    const m = x.querySelector('video, img');
    if (x.dataset.sid && m && m.getAttribute('data-thumb-key')) keepThumb.set(x.dataset.sid, { m, ready: x.classList.contains('mready') });
  });
  /* `.shot-strip` 自己就是那一格竖着滚的容器（template.html 里 overflow-y:auto，宿主封顶 --strip-h）：
     `wrap.innerHTML = ''` 之后逐格重建，滚动位在清空那一刻被夹回 0 —— 表现是「顺序条滚到第 30 镜，
     一次 3 秒轮询 / 点一下切镜就弹回条首」。锚点认每一格身上的 data-sid，按身份挪回原来那个位置。 */
  Wb.viewport.keep(wrap, () => {
    wrap.innerHTML = '';
    const all = allShots();
    all.forEach((sh, k) => {
      const c = sh.candidates.find(x => x.vid === sh.selId);
      const it = document.createElement('div');
      const prev = k > 0 ? all[k - 1] : null;
      const chained = cfg(sh).linkPrev === 'tail';
      const depOk = chained && prev && shotReady(prev);
      const depText = chained
        ? (prev
          ? (depOk ? '已等到第 ' + k + ' 镜' : '等第 ' + k + ' 镜' + (prev.name ? '「' + prev.name + '」' : '') + '出画面（' + shotStatusOf(prev).text + '）')
          : '等上一镜（这一镜在最前，没有可等的）')
        : '';
      it.className = 'strip-item' + (sh === curShot() ? ' sel' : '') + (shotReady(sh) ? ' ready' : '') + (chained ? ' chained' : '');
      it.dataset.sid = sh.id;
      it.draggable = true;
      const stripRaw = c?.url || cfg(sh).firstFrame || '';
      const stripKey = c?.url ? thumbKey(c) : Wb.thumbs.keyOf(stripRaw);
      const thumb = c?.url ? Wb.thumbs.mediaHTML(c.url, { key: stripKey })
        : cfg(sh).firstFrame ? Wb.thumbs.mediaHTML(cfg(sh).firstFrame, { type: 'image', key: stripKey, mediaAttrs: 'loading="lazy"' })
        : `<div class="ph"></div>`;
      it.innerHTML = `${thumb}<span class="sn">${String(k + 1).padStart(2, '0')}</span>
        <span class="st">${genAllWaitOf(sh) || (shotReady(sh) ? shotDurText(sh) : shotStatusOf(sh).text)}</span>`
        + (chained ? `<span class="dep${depOk ? ' ok' : ''}" title="${esc(depText)}">${icon(depOk ? 'check' : 'link', 10)}</span>` : '');
      it.title = sh.name + (chained && prev ? ' · ' + depText : '') + '（点击切换，拖动排序）';
      /* 收养的条件只有一个：这一格此刻显示的还是**同一份素材**的首帧（键对得上）。
         换了选用的候选就不收 —— 留着旧节点等于界面在替用户说假话（卡片上播的是另一条视频的封面），
         而序号与状态那两行是重建的，收养动不到它们。 */
      const media = it.querySelector('video, img');
      const kept = keepThumb.get(String(sh.id));
      if (kept && media && kept.m.getAttribute('data-thumb-key') === media.getAttribute('data-thumb-key')) {
        media.replaceWith(kept.m);
        /* 占位层那一片只在「旧的那一枚真的已经画上」时撤：`.mready` 是公共层出画之后加在 wrap 上的，
           搬进新 wrap 时它不会自己跟过来，所以要照旧那一格的账补上，否则收养来的画面被 .tph 盖住 = 白闪一次。 */
        if (kept.ready) {
          it.classList.add('mready');
          const tph = it.querySelector('.tph');
          if (tph) tph.remove();
        }
        Wb.thumbs.bind(it, kept.m, stripRaw, 'mready');
      } else Wb.thumbs.bind(it, media, stripRaw, 'mready');
      it.onclick = () => {
        const sc = projOf().scenes.find(s2 => s2.shots.includes(sh));
        projOf().curScene = projOf().scenes.indexOf(sc); projOf().curShot = sc.shots.indexOf(sh);
        renderAll();
      };
      const idxOf = s => { const sc = projOf().scenes.find(x => x.shots.includes(s)); return { si: projOf().scenes.indexOf(sc), xi: sc.shots.indexOf(s) }; };
      it.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', 'shotstrip:' + k); e.dataTransfer.effectAllowed = 'move'; });
      it.addEventListener('dragover', e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; });
      it.addEventListener('drop', e => {
        e.preventDefault(); e.stopPropagation();
        const d2 = e.dataTransfer.getData('text/plain');
        if (!d2.startsWith('shotstrip:')) return;
        const from = +d2.split(':')[1];
        if (from === k) return;
        const f = idxOf(all[from]), t2 = idxOf(all[k]);
        const moved = projOf().scenes[f.si].shots.splice(f.xi, 1)[0];
        /* 同上：同一场景里往后拖，插入下标要减一格，否则落点比手指位置远一个 */
        const at = (f.si === t2.si && f.xi < t2.xi) ? t2.xi - 1 : t2.xi;
        projOf().scenes[t2.si].shots.splice(at, 0, moved);
        const sc = projOf().scenes.find(x => x.shots.includes(moved));
        projOf().curScene = projOf().scenes.indexOf(sc); projOf().curShot = sc.shots.indexOf(moved);
        filmEdited();                      // 顺序也是成片内容：改完按需自动重合并
      });
      wrap.appendChild(it);
    });
  });
}

  return {
    promptTextOf,
    paintPromptBox,
    playerEmptyText,
    updateArBadge,
    renderMid,
    wireMidPlayer,
  };
}
