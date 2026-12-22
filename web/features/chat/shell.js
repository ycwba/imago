/* 助手域：抽屉展开 / 固定 / 悬浮球 / 浮窗几何 —— 由 chat.js 按域机械拆出（纯搬移，不改逻辑与文案）。
   跨域状态住 state.js（活绑定读、setter 写），跨域函数经 deps 递入
   （后建域先给转发、调用时现取，与拆分前同一闭包里函数声明提升同义）。 */
import { K_XY, K_SNAP, K_WATCH, K_DOCK, el, dockW, setDockW } from './state.js';

export function createChatShell(deps) {
  const {
    addFiles, addRefText, paintRefMarks, wread, tickBadge, paintHint, note, mount, closeHist, paintHist,
  } = deps;

  /* ---------- 展开 / 收起 ----------
     展开状态**不跨刷新保存**：记住「上次是开着的」等于每一次刷新都先把抽屉糊在页面上，
     而这一层是悬浮球 —— 想要的时候点一下就有。 */
  /* ---------- 固定到右侧（把页面挤到左边） ----------
     与浮层共用同一个面板：开着的时候按偏好决定「盖上去」还是「让出右边这一条」。
     页面 #app 的宽度在 shell.html 里是 calc(100% - --sbw)，这里用内联 calc 再把面板这一条扣掉 ——
     内联胜过外壳与侧栏那几条类规则，而 --sbw 照旧跟着侧栏展开 / 收起变。
     窄窗口不挤（DOCK_MIN）：挤完只剩一条缝，操作页面反而更难受，这时退回浮层。 */
  const DOCK_MIN = 900;
  /* 偏好没设过 = **浮层（球旁小浮窗）**：点球开出来的就是贴着球那一块，不是右侧一整条。
     用户自己点过「固定」之后才按固定开 —— 尊重他的选择，不每次点球都掰回浮窗。
     窄于 DOCK_MIN 时固定档仍退回浮层，偏好本身不改（见 applyDock）。 */
  const dockOn = () => window.LS.get(K_DOCK) === '1';
  /* 实际摆成哪一档：偏好是固定、但窗口窄于 DOCK_MIN 时仍退回浮层（与 applyDock 的 `on` 同一判据）。 */
  const floatNow = () => !(dockOn() && window.innerWidth >= DOCK_MIN);
  function applyDock() {
    const app = document.getElementById('app');
    const on = dockOn() && isOpen() && window.innerWidth >= DOCK_MIN && !!el.panel;
    const wasDock = document.documentElement.classList.contains('ac-dock');
    document.documentElement.classList.toggle('ac-dock', on);
    if (app) app.style.width = on
      ? 'calc(100% - var(--sbw) - ' + Math.round(dockW) + 'px)' : '';
    /* 从固定退回悬浮（窄窗 / 点按钮）时浮窗还没摆过：先贴到球旁边，别让它停在 0,0。 */
    if (wasDock && !on && isOpen()) placeFloat();
  }
  function paintDockBtn() {
    if (!el.dock) return;
    const on = dockOn();
    const narrow = window.innerWidth < DOCK_MIN;
    el.dock.classList.toggle('on', on);
    el.dock.setAttribute('aria-pressed', on ? 'true' : 'false');
    el.dock.title = on
      ? ('改回浮层' + (narrow ? '（窗口太窄，先按浮层显示）' : ''))
      : '固定到右侧';
  }
  function setOpen(v) {
    /* 浮窗先摆好再亮：位置由球现算，晚一步会看到它从静态位置滑到锚点旁边。 */
    if (v && floatNow()) placeFloat();
    document.documentElement.classList.toggle('ac-open', !!v);
    /* 关闭态必须**移出焦点顺序**，光有 pointer-events:none 是不够的 ——
       那只挡鼠标，不挡焦点：收起之后按 Tab，焦点会依次落进屏幕外的
       「＋文件 / 输入框 / 发送 / 清空 / 两个下拉」：往看不见的输入框打字看不到任何字，
       按回车就把这句发了；Tab 到「清空」按回车，当前这段对话当场消失。
       文件里已经有人知道 [hidden] 对 display:flex 无效（.ac-hist[hidden] 那处补过），
       面板这一处漏了同一个处理。inert 一句话把整块移出焦点与点击，不支持的浏览器再退 visibility。
       收起时把焦点还给悬浮球（键盘用户不至于丢在屏幕外）。 */
    if (el.panel) {
      try { el.panel.inert = !v; } catch (e) {}
      el.panel.classList.toggle('closed', !v);
    }
    applyDock();
    if (!v) {
      /* 历史浮层与遮罩挂在面板外面：面板一收，它们不会跟着走 —— 不收就会一直浮在页面上。 */
      closeHist();
      try { if (el.ball) { if (window.focusQuiet) window.focusQuiet(el.ball); else el.ball.focus(); } } catch (e) {}
      return;
    }
    if (el.ta) { if (window.focusQuiet) window.focusQuiet(el.ta); else el.ta.focus(); }
    /* 面板收起时量不到矩形（宽高为 0），展开后补画一次引用高亮 */
    try { requestAnimationFrame(() => paintRefMarks()); } catch (e) { /* 收起态量不到矩形，这一次画不了就等下一次展开再补 */ }
    if (el.body) el.body.scrollTop = el.body.scrollHeight;
    /* 抽屉一开就算「看过了」：球上的点清掉，但等待清单不动 ——
       它记的是「有没有提醒过你」，不是「任务还没完」。 */
    const st = wread();
    if (st.unread) {
      st.unread = 0;
      /* 只清「没看的条数」，不动等待清单（清单变了要重启看护，这里不该有这个副作用）。 */
      Store.write(K_WATCH, { items: st.items, unread: 0 }, { label: '助手在等的任务' });
    }
    tickBadge(st);
  }
  const isOpen = () => document.documentElement.classList.contains('ac-open');
  /* 不叫 open/close：模块里 shadow 掉全局 open 以后，谁再想 window.open 一下就被无声改道 */
  function openPanel() {
    paintHint().catch(e => { if (el.hint) el.hint.textContent = '读不到当前文字 AI 设置：' + errText(e); });
    if (!isOpen()) setOpen(true);   // 「开的时候落到最新一条」在 setOpen 里，这里不再刷一遍
    if (el.histBox && !el.histBox.hidden) paintHist();
  }
  function closePanel() { if (isOpen()) { closeHist(); setOpen(false); } }

  /* ---------- 悬浮球：位置可拖，落在 ai_chat_xy ---------- */
  const BALL = 46;
  function xyGet() {
    try {
      const o = window.LS.json(K_XY, null);
      if (o && Number.isFinite(Number(o.x)) && Number.isFinite(Number(o.y))) return { x: Number(o.x), y: Number(o.y) };
    } catch (e) {}
    return null;
  }
  /* 左栏那一块是 z=90，悬浮球只有 z=56：球停在它覆盖的那一条里就点不到了（等于把助手弄丢）。
     所以左边界让开 --sbw（切到满形态时 sidebar.js 把它改成 232px），存过的旧位置也在下一次摆放时挪回来。 */
  const sbW = () => {
    const cs = getComputedStyle(document.documentElement);
    const v = parseFloat(cs.getPropertyValue('--sbw'));
    /* 窄窗 + 侧栏展开时，sidebar.js 把 --sbw 写成窄形态的宽度（56px），
       而浮层**实际**是满形态那一档的宽度（--sbw-full）—— 球停在 74~120px 就被浮层完全盖住，
       点不到也看不见。而 sb:toggle 那条「重摆一次」本来就为防这个，读到的却是错的 56，
       于是**主动把球摆到了会被盖住的位置**。所以这里取两者的大。
       满形态的宽度读 **--sbw-full 令牌**，不写死数字 —— 侧栏改宽，它自己跟着改。
       判据只此一份：clampXY 与 snapXY 都调它。 */
    const narrowOpen = document.documentElement.classList.contains('sb-narrow')
      && document.documentElement.classList.contains('sb-open');
    const full = parseFloat(cs.getPropertyValue('--sbw-full')) || 0;
    const real = narrowOpen ? full : 0;
    const a = Number.isFinite(v) && v > 0 ? v : 0;
    return Math.max(a, real);
  };
  /* 页头标题避让区：标题左缘在侧栏 + --shell-px 处、页头带高 --sz-head，
     球吸到左上角（snap 左边 + y 靠顶）正好压住标题首字（用户截图「工作台」只剩「作台」）。
     球心落进标题区横向范围时，y 不许进页头带 —— 往下让到带底之下；
     标题区之外（中部 / 右侧）不受影响，照旧可停靠。clampXY 是摆放 / 拖动 /
     吸附 / resize / 侧栏切换的唯一出口，存过的坏位置下一次摆放也被挪正并写回。 */
  const headAvoid = () => {
    const cs = getComputedStyle(document.documentElement);
    const px = parseFloat(cs.getPropertyValue('--shell-px'));
    const hh = parseFloat(cs.getPropertyValue('--sz-head'));
    return {
      /* 标题 + 副行横向占位上限：三字标题 19px 约 60px，副行更长，给 200px 封顶区 */
      right: sbW() + (Number.isFinite(px) && px > 0 ? px : 28) + 200,
      bottom: Number.isFinite(hh) && hh > 0 ? hh : 72,
    };
  };
  const clampXY = (x, y) => {
    const cx = Math.max(8 + sbW(), Math.min(window.innerWidth - BALL - 6, x));
    const maxY = Math.max(6, window.innerHeight - BALL - 6);
    let cy = Math.max(6, Math.min(maxY, y));
    const av = headAvoid();
    if (cx < av.right && cy < av.bottom) cy = Math.min(maxY, av.bottom + 6);
    return { x: cx, y: cy };
  };
  /* 拖到边上就「吸」住（设置页 AI 助手那一卡可关，键 ai_chat_snap，默认开）：
     球是 46px 的小目标，停在离边 20px 的位置上既难点中也容易和窗口边缘的滚动条打架，
     贴边摆反而一眼能看到、也腾出了中间的位置。
     **左右两边任意高度都吸**（不是只有贴着边的那 26px 才吸）：判据是「球心落在可用区哪一半」，
     松手时在左半边就去最左、右半边就去最右。以前的「离边 ≤26px」在窗口宽时等于大部分地方都不吸，
     往边上甩一把却没吸住，手感是「有时候吸有时候不吸」。
     **上下不吸**：球留在松手时的高度，贴边只管左右 —— 一条竖排的边才看得出「贴住了」，
     上下都贴就成了贴满四边的一个角，反而不知道它算哪一边。
     左边那条界让开 sbW()：吸附不能把球塞进侧栏（z=90）盖住的那一带，否则等于把助手弄丢。
     分界线用**可用区**（扣掉侧栏之后）的中点，不是窗口中点 —— 侧栏展开时可用区整体偏右，
     拿窗口中点判会把明显偏右的位置也吸到左边。 */
  const snapOn = () => window.LS.get(K_SNAP) !== '0';
  function snapXY(x, y) {
    if (!snapOn()) return { x, y };
    const minX = 8 + sbW(), maxX = window.innerWidth - BALL - 6;
    x = x <= (minX + maxX) / 2 ? minX : maxX;
    return { x, y };
  }
  function placeBall() {
    if (!el.ball) return;
    const saved = xyGet();
    const p0 = clampXY(...Object.values(saved || { x: window.innerWidth - BALL - 16, y: window.innerHeight - BALL - 18 }));
    /* 摆放与「拖完松手」必须走同一条判据：吸附开着就按**当前窗口**再吸一次边。
       以前这里只 clamp 不吸，于是两种情况把球留在半屏：
       ① 全新 profile 的默认坐标是「离右边留 16px」，从来没吸过边；
       ② 窗口一变宽（或存档是另一台宽度算出来的），`clampXY` 只把**超出**的拽回来，
          比右边小的那个坐标原样留着 —— 球就停在「上一次那个宽度的右边」，离新右边差几百 px，
          看上去就是「助手怎么在屏幕中间」（用户报的这一条）。
       上下不吸是 snapXY 自己的口径（只管左右），关了吸附它原样返回，所以用户手摆的位置不会被动。 */
    const p = clampXY(...Object.values(snapXY(p0.x, p0.y)));
    el.ball.style.left = p.x + 'px';
    el.ball.style.top = p.y + 'px';
    /* 摆正之后把坐标也写回去（只在真的挪过的时候写）：不写的话「保存值」和「看见的位置」是两回事，
       而下一次 pointerdown 用的是保存值 —— 侧栏一展开球就到 208，手一抓却从 70 起算，
       球会先往左跳 138px 再跟着手走。收起侧栏时同理会被拽回旧位置。 */
    if (saved && (saved.x !== p.x || saved.y !== p.y)) {
      try { localStorage.setItem(K_XY, JSON.stringify({ x: p.x, y: p.y })); } catch (e) {}
    }
  }
  /* ---------- 浮窗（悬浮档）：贴着球的小窗，宽高可调 ----------
     与固定档是同一个 `#acPanel`，只是摆法不同：
       · 固定档 —— `top:0;right:0;bottom:0`，页面让出宽度（CSS 里 `html.ac-dock`）；
       · 悬浮档 —— 位置按球的矩形现算（`--ac-left/top`），宽 `--ac-w`、高 `--ac-h`。
     落点默认在球的左上方（浮窗右下角贴着球左上角，留 8px）；球在左半边就翻到右侧、
     在上边就翻到下边，最后 clamp 进视口并让开侧栏（与 `clampXY` 同一把 `sbW` 尺子）。
     **浮窗不再能脱离球**：它只能随球一起挪（拖标题栏挪的就是球，见 mount 里那段）。
     以前拖过浮窗会记 `ai_chat_fxy` 表示「已脱离，此后不再跟球」——
     那个状态是自相矛盾的（球在左下、浮窗在右上，两者再无关系），
     而用户要的正是「一组东西一起动」。那个键已作废，盘上残留由 `web/ui/ui.js` 的
     `sweepLegacyKeys()`（LEGACY_KEYS 名单）在 boot 时清掉 —— 这里不写它，也不读它。 */
  const FLOAT_GAP = 8;
  let floatX = 0, floatY = 0;
  /* 用 offsetWidth/offsetHeight 而不是 getBoundingClientRect：收起态的浮窗带 scale(.96)，
     而 setOpen 是「先摆位置再挂 ac-open」，那一刻量 rect 会得到缩过的 405×540 ——
     按它算出的间距就比实际小一截（浮窗贴不到球边上）。offset 尺寸不受 transform 影响。 */
  const panelSize = () => {
    const w = el.panel ? el.panel.offsetWidth : 0;
    const h = el.panel ? el.panel.offsetHeight : 0;
    return { w: Math.round(w || dockW), h: Math.round(h || 560) };
  };
  /* 浮窗的夹取用自己的宽高（不是球那 46×46 的算法）：四边都不越界，左边界让开侧栏。 */
  function clampPanelXY(x, y, w, h) {
    const minX = 8 + sbW(), minY = 6;
    const maxX = Math.max(minX, window.innerWidth - w - 6);
    const maxY = Math.max(minY, window.innerHeight - h - 6);
    return { x: Math.max(minX, Math.min(maxX, x)), y: Math.max(minY, Math.min(maxY, y)) };
  }
  function paintFloatPos() {
    if (!el.panel) return;
    el.panel.style.setProperty('--ac-left', Math.round(floatX) + 'px');
    el.panel.style.setProperty('--ac-top', Math.round(floatY) + 'px');
    /* 放大 / 淡入的原点在球那一侧：浮窗在球的左边就从右沿长出来，在上边就从下沿长出来。 */
    const b = el.ball ? el.ball.getBoundingClientRect() : null;
    if (b) {
      const { w, h } = panelSize();
      const ox = b.left + b.width / 2 < floatX + w / 2 ? '0%' : '100%';
      const oy = b.top + b.height / 2 < floatY + h / 2 ? '0%' : '100%';
      el.panel.style.setProperty('--ac-to', ox + ' ' + oy);
    }
  }
  /* 跟球摆：浮窗永远贴着球 —— 位置一律现算，没有第二份「拖走过」的存档。 */
  function placeFloat() {
    if (!el.panel || !floatNow()) return;
    const { w, h } = panelSize();
    const b = el.ball ? el.ball.getBoundingClientRect() : null;
    let x = 8 + sbW(), y = 6;
    if (b) {
      x = b.left - FLOAT_GAP - w;
      if (x < 8 + sbW()) x = b.right + FLOAT_GAP;
      y = b.top - FLOAT_GAP - h;
      if (y < 6) y = b.bottom + FLOAT_GAP;
    }
    const c = clampPanelXY(x, y, w, h);
    floatX = c.x; floatY = c.y;
    paintFloatPos();
  }
  /* 尺寸变了（拖宽 / 拖高 / 窗口 resize）之后只把当前位置 clamp 回来，不重新跟球 ——
     否则调一次宽就可能整块跳到球的另一侧。 */
  function clampFloat() {
    if (!el.panel || !floatNow()) return;
    const { w, h } = panelSize();
    const c = clampPanelXY(floatX, floatY, w, h);
    floatX = c.x; floatY = c.y;
    paintFloatPos();
  }
  /* 球动了 → 浮窗跟着（浮窗不再有「脱离球」这个状态）。 */
  function followBall() {
    if (!el.panel || !floatNow()) return;
    placeFloat();
  }
  function bindBallDrag() {
    const b = el.ball;
    let start = null, moved = false;
    b.addEventListener('pointerdown', e => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const p = xyGet() || { x: b.offsetLeft, y: b.offsetTop };
      start = { x: p.x, y: p.y, px: e.clientX, py: e.clientY };
      moved = false;
      try { b.setPointerCapture(e.pointerId); } catch (err) {}
    });
    b.addEventListener('pointermove', e => {
      if (!start) return;
      const dx = e.clientX - start.px, dy = e.clientY - start.py;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
      moved = true;
      b.classList.add('drag');
      const c = clampXY(start.x + dx, start.y + dy);
      b.style.left = c.x + 'px';
      b.style.top = c.y + 'px';
      followBall();
    });
    const end = e => {
      if (!start) return;
      try { b.releasePointerCapture(e.pointerId); } catch (err) {}
      b.classList.remove('drag');
      if (moved) {
        const s = snapXY(b.offsetLeft, b.offsetTop);
        const c = clampXY(s.x, s.y);
        try { localStorage.setItem(K_XY, JSON.stringify({ x: c.x, y: c.y })); } catch (err) {}
        b.style.left = c.x + 'px'; b.style.top = c.y + 'px';
        followBall();
      }
      start = null;
    };
    b.addEventListener('pointerup', end);
    b.addEventListener('pointercancel', end);
    /* click 在 pointerup 之后还会发一次：拖动过就把它吃掉，不要拖完顺手把抽屉开合一遍 */
    b.addEventListener('click', () => {
      if (moved) { moved = false; return; }
      if (isOpen()) closePanel(); else openPanel();
    });
    /* 球也是 drop 落点（面板收起时这是**唯一**看得见的地方）：
       ① 素材引用 → 写进输入框并打开面板；② 外部文件 → 上传；③ 别的（例如拖一段文字）一概不拦。
       dragover 必须 preventDefault，否则 drop 根本不触发 —— 两条要落的分支都要放行。 */
    const ballOver = e => {
      const dt = e.dataTransfer;
      const isRef = !!(window.AssetRef && window.AssetRef.isRef(dt));
      if (!isRef && !window.isExternalFileDrag(e)) return;
      e.preventDefault();
      try { dt.dropEffect = 'copy'; } catch (err) { /* 个别引擎对 dragover 里的只读 DataTransfer 赋值抛错：提示光标丢得起，拖放照常 */ }
      b.classList.toggle('ac-drop', isRef);   // 只有引用才点亮：拖文件是上传，不是引用
    };
    b.addEventListener('dragenter', ballOver);
    b.addEventListener('dragover', ballOver);
    b.addEventListener('dragleave', e => { if (!b.contains(e.relatedTarget)) b.classList.remove('ac-drop'); });
    b.addEventListener('dragend', () => b.classList.remove('ac-drop'));
    b.addEventListener('drop', async e => {
      b.classList.remove('ac-drop');
      const dt = e.dataTransfer;
      if (window.AssetRef && window.AssetRef.isRef(dt)) {
        e.preventDefault(); e.stopPropagation();
        const ref = window.AssetRef.read(dt);
        if (!ref) { note('拖过来的这条素材没带可用的号或地址，没能引用', 'warn'); return; }
        addRefText(ref);
        openPanel();
        return;
      }
      if (!window.isExternalFileDrag(e)) return;
      const list = dt && dt.files;
      if (!list || !list.length) return;
      e.preventDefault(); e.stopPropagation();
      openPanel();
      await addFiles(list);
    });
    /* 拖窗沿时 resize 一帧好几个事件，placeBall / applyW·applyH 都要做「读布局 → 写样式」——
       rAF 合帧，一帧只摆一次；sb:toggle 是离散事件（形态真变才发，见 sidebar.js），保持直接调。 */
    let ballRaf = 0;
    window.addEventListener('resize', () => {
      if (ballRaf) return;
      ballRaf = window.requestAnimationFrame(() => { ballRaf = 0; placeBall(); });
    });
    /* 侧栏收起 ↔ 展开改的是 --sbw（56 / 232），而球不会自己动：球原先贴在左边 74px 处，
       一展开就被侧栏（z=90）盖住，点不到 = 助手看着像没了。sidebar.js 每次 apply() 末尾发这一条。 */
    window.addEventListener('sb:toggle', () => { placeBall(); followBall(); });
  }


  return {
    DOCK_MIN, dockOn, floatNow, applyDock, paintDockBtn, setOpen, isOpen, openPanel, closePanel, BALL, xyGet, sbW, clampXY, snapOn, snapXY, placeBall, FLOAT_GAP, floatX, panelSize, clampPanelXY, paintFloatPos, placeFloat, clampFloat, followBall, bindBallDrag,
  };
}
