/* 助手域：抽屉装配 / 就地提示 / 历史浮层 —— 由 chat.js 按域机械拆出（纯搬移，不改逻辑与文案）。
   跨域状态住 state.js（活绑定读、setter 写），跨域函数经 deps 递入
   （后建域先给转发、调用时现取，与拆分前同一闭包里函数声明提升同义）。 */
import { K_XY, K_W, K_H, K_DOCK, msgs, setMsgs, live, aborter, files, SESS, acts, setActs, el, esc, when, $, dockW, setDockW } from './state.js';

export function createChatMount(deps) {
  const {
    sid, newSession, canLeave, gotoSession, delSession, load, save, saveFlush, addFiles, paintFiles, addRefText, refBlock, paintRefMarks, refTextChangedSoon, paintRefMarksSoon, refTextChanged, hideRefTip, refAtPoint, showRefTip, openRefDialog, paint, pageZh, wread, startWatch, tickBadge, paintHint, send, DOCK_MIN, dockOn, floatNow, applyDock, paintDockBtn, setOpen, openPanel, closePanel, BALL, clampXY, snapXY, placeBall, placeFloat, clampFloat, bindBallDrag,
  } = deps;

  /* ---------- 装到页面上 ---------- */
  /* 助手这一层挂在外壳上，而外壳没有内容页那条全局 border-box：
     `width:100%` 再叠上自己的 padding(10)+border(1)，确认卡片就比抽屉宽 22px，
     右边整条戳到窗口外（实测卡片右边缘 1510 > 视口 1500）。 */


  /* ---------- 抽屉里的就地提示 ----------
     助手的每一次操作都发生在这块抽屉里，而右上角那排 Toast 固定挂在 top:14 / right:16
     （z-index 200，抽屉是 56）——「新会话已开」「已删除那段会话」弹在那里，
     正好压在抽屉标题与刚点开的「历史会话」浮层上，离用户刚按的那颗按钮有半屏远。
     所以这一层的提示写回抽屉自己（输入框上面那一行），4 秒后让位给常驻的那条状态。
     只有「跳转失败」这种要跑到别的页面才看得见的仍然走 Toast —— 那时抽屉马上就没了。 */
  let noteT = 0;
  /* 清空后的 5 秒撤销：把这一段原样放回（只回内存态 + 重画 + save，不碰别的段）。
     按钮挂在 ac-row 上（清空那颗的旁边），5 秒或点一次就收掉。 */
  let undoBtn = null, undoT = 0;
  function clearUndo() {
    clearTimeout(undoT);
    if (undoBtn) { try { undoBtn.remove(); } catch (e) {} undoBtn = null; }
  }
  function offerUndo(data) {
    const row = el.wipe && el.wipe.parentNode;
    if (!row || !data || !data.msgs || !data.msgs.length) return;
    clearUndo();
    const b = document.createElement('button');
    b.className = 'ghost ac-undo'; b.type = 'button'; b.textContent = '撤销清空（5 秒）';
    b.onclick = () => {
      setMsgs(data.msgs); setActs(data.acts); save(); paint(true); paintHist();
      clearUndo();
      note('已撤销', 'ok');
    };
    undoBtn = b;
    row.appendChild(b);
    undoT = setTimeout(clearUndo, 5000);
  }
  function note(t, kind) {
    const n = el.note;
    if (!n) return;
    clearTimeout(noteT);
    /* 这一行是 `.ac-in` 里的一格，它一出现就把 `.ac-body`（flex:1）的高度吃掉一截。
       而「清空 / 新建 / 删会话」都是 paint(true) 贴完底**再**说一句 ——
       滚动位是按note 还没出现时那个更高的视口算的，于是刚贴到底的视图停在底部上方一行多
       （探针实测差 26px，150/450/1350ms 三个时刻读数一模一样，不是「内容还在长」）。
       判据必须在改布局之前取，且只有「本来就贴着底」才重新贴一次：
       用户正在往上翻的时候，一句回执不该把他拽回底部（与 paint() 那 40px 同一口径）。 */
    const b = el.body;
    const atBottom = !!b && b.scrollTop + b.clientHeight >= b.scrollHeight - 40;
    const s = String(t == null ? '' : t).trim();
    if (!s) { n.hidden = true; n.textContent = ''; return; }
    n.textContent = s;
    n.className = 'ac-note' + (kind === 'ok' || kind === 'warn' || kind === 'err' ? ' ' + kind : '');
    n.hidden = false;
    if (atBottom) b.scrollTop = b.scrollHeight;
    noteT = setTimeout(() => { n.hidden = true; n.textContent = ''; }, 4200);
  }

  function mount() {
    if (document.getElementById('acPanel')) return;
    /* 这一层的样式在 web/styles/chat.css（外壳统一挂载），不再在运行时插一段 <style>。
       球的直径读 --ac-ball —— 常量 BALL 是唯一出处，由这里写到 documentElement。 */
    document.documentElement.style.setProperty('--ac-ball', BALL + 'px');

    const ball = document.createElement('button');
    ball.id = 'acBall';
    ball.title = 'AI 助手（把素材拖到这里 = 引用这一条）';
    ball.setAttribute('aria-label', '打开 AI 助手');
    ball.innerHTML = window.icon('sparkles', 20);
    /* 球上的小圆点：在等几条任务 / 有几条结果还没看。抽屉收起时它是唯一的提醒入口，
       所以它画在球里而不是另起一个浮层（再叠一层就会和拖动、和侧栏的遮挡抢位置）。 */
    const dot = document.createElement('span');
    dot.className = 'ac-dot';
    dot.id = 'acDot';
    dot.hidden = true;
    ball.appendChild(dot);
    el.dot = dot;
    document.body.appendChild(ball);
    el.ball = ball;
    placeBall();
    bindBallDrag();
    /* 刷新/换页之后接着等：等待清单在 localStorage 里，任务号是平台给的，
       所以「关掉这一层再回来」不会重新提交一次（那是会重复扣费的）。 */
    tickBadge();
    if (wread().items.length) startWatch();

    const p = document.createElement('div');
    p.id = 'acPanel';
    p.setAttribute('role', 'complementary');
    p.setAttribute('aria-label', 'AI 助手');
    p.innerHTML = `
      <div class="ac-grip" id="acGrip" title="拖动调宽"></div>
      <div class="ac-grip-b" id="acGripB" title="拖动调高"></div>
      <div class="ac-hd">
        <span class="ac-tt">${window.icon('sparkles', 15)}AI 助手</span>
        <span class="ac-here" id="acHere"></span>
        <button type="button" class="ac-x ic" id="acDock" title="固定到右侧" aria-label="固定到右侧" aria-pressed="false"><span data-icon="panelRight" data-size="15"></span></button>
        <button type="button" class="ac-x ic" id="acNew" title="新建会话" aria-label="新建会话"><span data-icon="plus" data-size="15"></span></button>
        <button type="button" class="ac-x ic" id="acHist" title="历史会话" aria-label="历史会话"><span data-icon="clock" data-size="15"></span></button>
        <button type="button" class="ac-x" id="acClose" title="收起" aria-label="收起">×</button>
      </div>
      <div class="ac-scrim" id="acScrim" hidden></div>
      <div class="ac-hist" id="acHistBox" hidden>
        <div class="ac-hist-h"><b>历史会话</b><span id="acHistSum"></span><button type="button" class="ac-x" id="acHistClose" title="关掉">×</button></div>
        <div class="ac-hist-qrow"><input id="acHistQ" type="search" placeholder="搜索会话标题或内容…"></div>
        <div class="ac-hist-l" id="acHistList"></div>
      </div>
      <div class="ac-body" id="acBody"></div>
      <div class="ac-in">
        <div class="ac-files" id="acFiles" hidden></div>
        <div class="ac-ta-wrap" id="acTaWrap">
          <div class="ac-ref-layer" id="acRefLayer" aria-hidden="true"></div>
          <div class="ac-ta-mirror" id="acRefMirror" aria-hidden="true"></div>
          <textarea class="ac-ta" id="acTa" placeholder="问点什么；也可以把素材卡拖到悬浮球或这里（Enter 发送 · Shift+Enter 换行）"></textarea>
        </div>
        <div class="ac-row">
          <button type="button" class="ghost" id="acFile" title="添加文件">＋文件</button>
          <input type="file" id="acFileIn" multiple hidden>
          <span class="sp"></span>
          <button type="button" class="ghost danger" id="acWipe" title="清空对话记录">清空</button>
          <button type="button" class="ghost" id="acStop" hidden>停止</button>
          <button type="button" class="tool acc" id="acSend">发送</button>
        </div>
        <div class="ac-note" id="acNote" hidden></div>
        <div class="ac-hint" id="acHint"></div>
      </div>`;
    document.body.appendChild(p);

    el.panel = p;
    el.body = $('acBody'); el.ta = $('acTa'); el.send = $('acSend'); el.stop = $('acStop');
    el.wipe = $('acWipe'); el.here = $('acHere'); el.hint = $('acHint'); el.note = $('acNote');
    el.close = $('acClose'); el.attach = $('acFile'); el.fileIn = $('acFileIn'); el.files = $('acFiles');
    el.taWrap = $('acTaWrap'); el.refLayer = $('acRefLayer'); el.refMirror = $('acRefMirror');
    el.newS = $('acNew'); el.hist = $('acHist'); el.histBox = $('acHistBox'); el.histList = $('acHistList');
    el.scrim = $('acScrim');
    el.grip = $('acGrip'); el.gripB = $('acGripB'); el.histQ = $('acHistQ'); el.dock = $('acDock');
    /* 抽屉宽度：拖左沿调，记在本机（换台机器不带走）。窄窗口由 CSS 强制全屏。
       固定模式下这一条同时也是页面让出来的宽度 —— 拖动时页面跟着收放。 */
    const applyW = v => {
      const w = Math.max(360, Math.min(760, Math.min(Number(v) || 420, Math.max(360, window.innerWidth))));
      p.style.setProperty('--ac-w', w + 'px');
      setDockW(w);
      applyDock();
      clampFloat();
      return w;
    };
    /* 浮窗高度：拖下沿调，同样记在本机。固定档 `--ac-h` 不生效（CSS 只在 `html:not(.ac-dock)` 里读它），
       所以这里写了也不会把「撑满一列」变成「上边空一截」。 */
    const applyH = v => {
      const maxH = Math.max(240, window.innerHeight - 24);
      const h = Math.max(240, Math.min(maxH, Math.round(Number(v) || 560)));
      p.style.setProperty('--ac-h', h + 'px');
      clampFloat();
      return h;
    };
    let acH = applyH(window.LS.get(K_H));
    let acW = applyW(window.LS.get(K_W));
    if (el.grip) el.grip.addEventListener('pointerdown', e => {
      e.preventDefault();
      const startX = e.clientX, startW = p.getBoundingClientRect().width;
      try { el.grip.setPointerCapture(e.pointerId); } catch (err) {}
      const move = ev => { acW = applyW(startW + (startX - ev.clientX)); };
      const up = () => {
        el.grip.removeEventListener('pointermove', move);
        el.grip.removeEventListener('pointerup', up);
        el.grip.removeEventListener('pointercancel', up);
        try { localStorage.setItem(K_W, String(Math.round(acW))); } catch (err) {}
      };
      el.grip.addEventListener('pointermove', move);
      el.grip.addEventListener('pointerup', up);
      el.grip.addEventListener('pointercancel', up);
    });
    if (el.gripB) el.gripB.addEventListener('pointerdown', e => {
      e.preventDefault();
      const startY = e.clientY, startH = p.getBoundingClientRect().height;
      try { el.gripB.setPointerCapture(e.pointerId); } catch (err) { /* 指针已被别处抓走 / 已抬起：move 监听挂在把手上照常收得到，抓不抓只影响出窗跟随 */ }
      const move = ev => { acH = applyH(startH + (ev.clientY - startY)); };
      const up = () => {
        el.gripB.removeEventListener('pointermove', move);
        el.gripB.removeEventListener('pointerup', up);
        el.gripB.removeEventListener('pointercancel', up);
        try { localStorage.setItem(K_H, String(Math.round(acH))); } catch (err) { /* 写不进就这次不记高度（无痕 / 禁存储） */ }
      };
      el.gripB.addEventListener('pointermove', move);
      el.gripB.addEventListener('pointerup', up);
      el.gripB.addEventListener('pointercancel', up);
    });
    /* 浮窗拖动：**挪的是球，浮窗始终贴着球** —— 拖标题栏就是把「球 + 浮窗」这一组挪走。
       以前这里是拖浮窗自己，松手记 `ai_chat_fxy` 表示「已脱离，此后不再跟球」——
       那个状态自相矛盾（球在左下、浮窗在右上，两者再无关系），
       而用户要的正是「一组东西一起动」。现在没有脱离这回事了。
       只有标题栏的空白处能起拖（按钮上按下不算，否则「点固定」会先变成一次拖动）。
       位移过 4px 才起拖；拖完吃掉补发的 click。 */
    {
      const hd = p.querySelector('.ac-hd');
      const b = el.ball;
      let drag = null, pmoved = false;
      hd.addEventListener('pointerdown', e => {
        if (!floatNow() || !b || (e.button !== 0 && e.pointerType === 'mouse')) return;
        if (e.target.closest('button')) return;
        const br = b.getBoundingClientRect();
        drag = { px: e.clientX, py: e.clientY, bx: br.left, by: br.top };
        pmoved = false;
        try { hd.setPointerCapture(e.pointerId); } catch (err) { /* 抓不到也照拖：move/up 监听都挂在标题栏上，capture 只管拖出元素外还能跟上 */ }
      });
      hd.addEventListener('pointermove', e => {
        if (!drag) return;
        const dx = e.clientX - drag.px, dy = e.clientY - drag.py;
        if (!pmoved && Math.abs(dx) + Math.abs(dy) < 4) return;
        pmoved = true;
        p.classList.add('ac-move');
        const c = clampXY(drag.bx + dx, drag.by + dy);
        b.style.left = c.x + 'px';
        b.style.top = c.y + 'px';
        /* 浮窗回到球边 —— 它跟的是球，不是鼠标 */
        placeFloat();
      });
      const pend = e => {
        if (!drag) return;
        try { hd.releasePointerCapture(e.pointerId); } catch (err) { /* 之前没抓到过（或指针已没）：没有可释放的，直接收尾 */ }
        p.classList.remove('ac-move');
        if (pmoved) {
          /* 松手：球按自己的规矩吸边（左半边去最左、右半边去最右），坐标记本机。 */
          const s = snapXY(b.offsetLeft, b.offsetTop);
          const c = clampXY(s.x, s.y);
          try { localStorage.setItem(K_XY, JSON.stringify({ x: c.x, y: c.y })); } catch (err) {}
          b.style.left = c.x + 'px'; b.style.top = c.y + 'px';
          placeFloat();
        }
        /* pointercancel 之后浏览器不会补发 click：旗标得在这里清，否则下一次真点击会被吞掉。 */
        if (e.type === 'pointercancel') pmoved = false;
        drag = null;
      };
      hd.addEventListener('pointerup', pend);
      hd.addEventListener('pointercancel', pend);
      /* 拖完补发的那一下 click 不许落到标题栏按钮上（照球那颗的 moved 旗标）。 */
      p.addEventListener('click', e => {
        if (!pmoved) return;
        pmoved = false;
        e.stopPropagation();
        e.preventDefault();
      }, true);
    }
    let floatRaf = 0;
    window.addEventListener('resize', () => {
      if (floatRaf) return;
      floatRaf = window.requestAnimationFrame(() => {
        floatRaf = 0;
        acW = applyW(acW); acH = applyH(acH); paintDockBtn();
      });
    });
    /* 历史搜索防抖：每次击键要拼全部会话的正文再整列重建（最多 40 会话 × 60 条），
       打字路上不需要每个字符都搜一遍。 */
    if (el.histQ) {
      let histRaf = 0;
      el.histQ.oninput = () => {
        if (histRaf) return;
        histRaf = window.requestAnimationFrame(() => { histRaf = 0; paintHist(); });
      };
    }
    /* 图标只有 ICONS 一份几何：这里写 data-icon，由 ui-pure.js 的 fillIcons 填成 SVG */
    try { window.fillIcons(p); } catch (e) {}
    paintDockBtn();
    el.dock.onclick = () => {
      const next = !dockOn();
      try { localStorage.setItem(K_DOCK, next ? '1' : '0'); } catch (e) {}
      paintDockBtn();
      applyDock();
      if (!next) placeFloat();     // 切回悬浮档：摆到球旁边（浮窗永远随球，没有「拖走过」这一档）
      /* 摆到哪一档画面上看得见；只有「点了固定却没固定」这一种需要解释 */
      if (next && window.innerWidth < DOCK_MIN) note('窗口太窄，先按浮层显示');
    };

    syncHere();
    el.close.onclick = closePanel;
    el.send.onclick = () => send(el.ta.value);
    /* 新建会话：这一段留在历史里，随时能切回去；不是「清空」 */
    el.newS.onclick = () => {
      if (!canLeave()) return;
      newSession(); paint(true); paintHist();
      closeHist();
      try { if (window.focusQuiet) window.focusQuiet(el.ta); else el.ta.focus(); } catch (e) {}
      note('新会话已开');
    };
    el.hist.onclick = () => {
      if (!el.histBox) return;
      const show = el.histBox.hidden;
      el.histBox.hidden = !show;
      /* 底下那层淡遮罩：点别处能收，但界面上得**看得出**哪儿能点。 */
      if (el.scrim) el.scrim.hidden = !show;
      el.hist.classList.toggle('on', show);
      if (show) paintHist();
    };
    if (el.scrim) el.scrim.onclick = closeHist;
    /* closeHist 是模块级那一处（paintHist 选中一条后也要用它） */
    const histClose = $('acHistClose');
    if (histClose) histClose.onclick = closeHist;

    el.wipe.onclick = async () => {
      /* 拦的就是 canLeave() 那两条（与「新建会话」「切页」同一份判据）：
         paint() 会把正在写的那条气泡一起画掉 —— 字丢了而请求还在跑、还在扣 tokens；
         而没确认的卡片是用户本来打算执行的提案。 */
      if (!canLeave()) return;
      if (!msgs.length) { note('这一会话已经是空的了', 'info'); return; }
      /* 只要这一段有内容就二次确认（不再「历史里有别的段就跳过」）：
         清空吃掉的是当前这段，别的段切不回来替它。清完再给 5 秒撤销（就地那颗）。 */
      const others = Math.max(0, (SESS.list || []).length - 1);
      if (window.Confirm && Confirm.ask) {
        const ok = await Confirm.ask({
          title: '清空这一段对话？',
          body: others
            ? '当前这段 ' + msgs.length + ' 条会清掉，5 秒内可撤销；历史里另有 ' + others + ' 段可以切回去。'
            : '这是唯一的一段对话（历史里没有别的段），5 秒后撤销就没了、找不回来。要清吗？',
          okLabel: '清空', danger: true,
        });
        if (!ok) return;
      }
      const undo = { msgs: msgs.slice(), acts: acts.slice() };
      setMsgs([]); setActs([]); save(); paint(true); paintHist();
      /* 就地那一句按实际段数说话 —— 只有一段时不能说「历史里还留着别的段」（那是假的）。 */
      note(others ? '这一段对话清空了（历史会话里还留着 ' + others + ' 段）' : '这一段对话清空了');
      offerUndo(undo);
    };
    el.stop.onclick = () => {
      if (!aborter) return;
      try { aborter.abort(); } catch (e) {}
      if (live) live.note('已停止');
    };
    el.attach.onclick = () => el.fileIn.click();
    el.fileIn.onchange = async () => {
      const list = el.fileIn.files;
      if (list && list.length) await addFiles(list);   // 回一句「带进来几个」在 addFiles 里，三个入口共用一份
      el.fileIn.value = '';
    };
    /* 拖拽高亮只在「外部文件拖进来」时点亮：页内拖一张卡片，浏览器也会塞 dataTransfer.files，
       但它同时带 text/html / text/uri-list —— 判据走公共的 isExternalFileDrag，不自己看 Files。
       素材引用（application/x-studio-ref）仍要放行 preventDefault，否则 drop 事件不触发、引用写不进输入框；
       只是它不该点亮上传高亮（那不是往本机落文件）。 */
    const isRefDrag = e => !!(window.AssetRef && window.AssetRef.isRef(e.dataTransfer));
    ['dragenter', 'dragover'].forEach(t => p.addEventListener(t, e => {
      if (window.isExternalFileDrag(e)) { e.preventDefault(); p.classList.add('ac-drop'); }
      else if (isRefDrag(e)) { e.preventDefault(); }
    }));
    ['dragleave', 'dragend'].forEach(t => p.addEventListener(t, () => p.classList.remove('ac-drop')));
    p.addEventListener('drop', async e => {
      p.classList.remove('ac-drop');
      const dt = e.dataTransfer;
      /* 从资产库 / 工作台 / 素材库 / 收藏拖进来的卡片：把「引用的是哪一条」写进输入框。
         它不是文件，不能走 addFiles；模型下一轮靠 refBlock 的清单拿到它的号与地址。 */
      if (window.AssetRef && window.AssetRef.isRef(dt)) {
        e.preventDefault(); e.stopPropagation();
        const ref = window.AssetRef.read(dt);
        if (!ref) { note('拖过来的这条素材没带可用的号或地址，没能引用', 'warn'); return; }
        addRefText(ref);
        return;
      }
      /* 只有确属「外部文件拖入」才当上传：页内拖卡片带 Files 也不落 addFiles（收藏页曾因此多一条）。 */
      if (!window.isExternalFileDrag(e)) return;
      const list = dt && dt.files;
      if (!list || !list.length) return;
      e.preventDefault(); e.stopPropagation();
      await addFiles(list);
    });
    /* 曾经这里在 document 上挂了一层 dragover/drop 兜底（「抽屉收起时往窗口丢文件」）。
       但站点早就不是 iframe 池而是单文档 SPA，这一层覆盖全站每一个像素 —— 用户把文件拖到
       收藏页 / 工作台 / 表单上传区，本该由页面自己收，结果助手先把它抢走（openPanel + addFiles）。
       现在只有球（收起时唯一落点）与面板这两处 drop 会接文件；页面内部的上传区自己处理。 */
    /* Enter 发送、Shift+Enter 换行。
       **中文选词上屏那一下必须放行**：合成中的 Enter 还会再触发一次 keydown
       （isComposing 为 true，老浏览器上 keyCode 是 229），挡不住就是「刚选完字直接发出去」——
       在中文下几乎人人第一次都会踩到，所以这两个判据都要。
       Shift+Enter 换行不发。 */
    el.ta.onkeydown = e => {
      if (e.key !== 'Enter' || e.shiftKey) return;
      if (e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      send(el.ta.value);
    };
    /* 引用高亮的重算全在 paintRefMarks 里现量（不缓存尺寸）：
       打字/粘贴/删除、textarea 自己滚动、拉高输入框、窗口缩放、字体加载完成 —— 六处都要重画。 */
    el.ta.addEventListener('input', refTextChangedSoon);
    el.ta.addEventListener('scroll', paintRefMarksSoon);
    el.ta.addEventListener('mouseleave', hideRefTip);
    el.ta.addEventListener('mousemove', e => {
      const hit = refAtPoint(e.clientX, e.clientY);
      if (hit && hit.idx >= 0) showRefTip(hit.idx, e.clientX, e.clientY);
      else hideRefTip();
    });
    el.ta.addEventListener('click', e => {
      const hit = refAtPoint(e.clientX, e.clientY);
      if (!hit || hit.idx < 0) return;
      e.preventDefault();
      openRefDialog(hit.idx);
    });
    /* 以前高亮层上挂着一个 ×（.ac-ref-x）当删除入口，现在**没有**了：
       标记本来就是正文里的文字，键盘选中那段删掉就行 —— 删掉 = 这条引用作废
       （正文是真相，见 refTextChanged）。少一个按钮，也少一处「高亮没了但引用还在」的暗坑。 */
    window.addEventListener('resize', paintRefMarksSoon);
    if (window.ResizeObserver) {
      try { new ResizeObserver(() => paintRefMarksSoon()).observe(el.ta); } catch (e) { /* 挂不上就退到上面那行 resize 事件那一档，高亮晚一点刷新 */ }
    }
    try { if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => paintRefMarks()).catch(() => {}); } catch (e) { /* 字体晚到只影响高亮的贴合度：拿不到就按当前字体画 */ }
    load();
    paint(true);   // 首次装配 = 落在最新那一条（面板那时还收起，量不到高度；展开时 setOpen 会再滚一次）
    paintFiles();
    paintRefMarks();
    paintHint().catch(e => { el.hint.textContent = '读不到当前文字 AI 设置：' + errText(e); });

    /* 换页之后：左栏高亮、当前页名与「这一页的状态」都跟着刷新 */
    window.addEventListener('hashchange', syncHere);
    /* SPA 外壳用 pushState 切页时不发 hashchange（浏览器只在 hash 真变化时才发） */
    window.addEventListener('spa:navigate', syncHere);

    /* 断开时（关窗口 / 刷新外壳）把已经流出来的字落盘：否则「写了一半」凭空消失，
       用户只能重问一次 —— 而重问一次是白花一轮 tokens 的。 */
    window.addEventListener('pagehide', () => {
      saveFlush();
      if (!live) return;
      const t = live.text();
      if (!t.trim()) return;
      msgs.push({ r: 'ai', t: t + '\n\n（关掉/刷新这一层时这次回答断了，后面没写完）', at: Date.now() });
      save();                       // 现在是会话表，走 save() 才会写成 v2（直接 Store.write 会退回老格式）
    });
  }
  /* 收起历史浮层（模块级，不放在 mount() 里 —— paintHist 也要用，
     放在 mount() 的话那条点击处理够不着）。只改显隐与时钟按钮的高亮，不动对话区。 */
  function closeHist() {
    if (el.histBox) el.histBox.hidden = true;
    if (el.scrim) el.scrim.hidden = true;
    if (el.hist) el.hist.classList.remove('on');
  }
  /* 历史会话列表：按最近用过排（存的是创建顺序，这里排一次） */
  function paintHist() {
    const box = el.histList;
    if (!box) return;
    const q = String(($('acHistQ') || {}).value || '').trim().toLowerCase();
    const allItems = SESS.list.slice().sort((a, b) => (b.at || 0) - (a.at || 0));
    const items = q ? allItems.filter(s => (String(s.title || '') + ' ' + (s.msgs || []).map(m => m.t || '').join(' ')).toLowerCase().includes(q)) : allItems;
    const sum = $('acHistSum');
    if (sum) sum.textContent = q
      ? '找到 ' + items.length + ' / ' + allItems.length + ' 段'
      : allItems.length + ' 段 · 共 ' + msgs.length + ' 条（当前这段）';
    /* 会话列表那一格自己滚（`.ac-hist-list`）：按搜索框改一个字就换整列，行数少了浏览器把滚动位
       夹回上限 —— 表现是「滚到底下那几段会话，输入框里删一个字，列表弹回顶」。 */
    Wb.viewport.keep(box, () => {
        box.innerHTML = items.map(s => '<button type="button" class="ac-hs' + (s.id === SESS.cur ? ' on' : '') + '" data-sid="' + esc(s.id)
          + '" title="切到这段会话">'
          + '<div class="ac-hs-t">' + esc(s.title || '（还没说话）') + '</div>'
          + '<div class="ac-hs-m">' + esc(when(s.at)) + ' · ' + (s.msgs || []).length + ' 条'
          + (s.id === SESS.cur ? '<em class="ac-hs-cur">当前</em>' : '') + '</div>'
          /* ✕ 是删除的落点：
             所以它不再挂 role="button" —— 一个 Tab 不到的按钮角色比没有更难骗过读屏。 */
          + '<span class="ac-hs-x" data-del="' + esc(s.id) + '" title="删除这段会话" aria-hidden="true">✕</span></button>').join('');
    });
    box.querySelectorAll('.ac-hs').forEach(b => {
      b.onclick = ev => {
        if (ev.target.closest('[data-del]')) return;      // 删是另一件事，别顺手切过去
        /* 选中就收起：浮层是盖在对话区上面的，不收的话盖住刚切过去的这段话，
           还得再点一次 × 或点别处才知道切成功了。
           但**只在真切过去时收** —— 被 canLeave() 拦下时那是没换成的，
           列表跟着消失就成了「点了、关了、什么都没发生」，比不收更让人怀疑自己点歪了。 */
        if (gotoSession(b.dataset.sid)) closeHist();
      };
    });
    box.querySelectorAll('[data-del]').forEach(x => x.onclick = ev => {
      ev.stopPropagation(); delSession(x.dataset.del);
    });
  }

  function syncHere() {
    if (el.here) el.here.textContent = '在 ' + pageZh();
    /* 只有空会话才重画：开场白的问句随页换（每页不一样）。有对话时整层重画
       （几十条消息 × markdown）在布局刚被切页动过的时刻是一大笔强制回流，
       而对话内容与「现在在哪一页」无关 —— 任务卡的新状态由轮询与完成回调自己画。 */
    if (el.body && !msgs.length) paint();
  }

  return {
    noteT, undoBtn, clearUndo, offerUndo, note, mount, closeHist, paintHist, syncHere,
  };
}
