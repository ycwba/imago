/* 工作台公共任务层 · 可拖拽分栏，门面装配。 */
export function createWbSplit() {
  return {
    /* ---------- 可拖拽分栏（三个工作台 + 导演台） ----------
       拖拽条的 DOM 由这里创建：页面只要保证容器定位过（position:relative）、栏宽走 CSS 变量。
       三个工作台共用一个存储键 wb_split —— 任意一页拖过一次，另外两页立刻同宽，切页栏宽不再跳
       （这是「三页右栏必须同宽」那条约定的延续）。
       用法：Wb.split.enable({ box:'.layout', key:'wb_split',
              cols:[{ el:'.col-left' }, { el:'.col-right' }],
              handles:[{ left:0, right:1, resize:0, varName:'sp0', min:300, max:900 }] })
       handles 里 resize 指「拖这条时改哪一栏的宽度」：导演台中间那条拖的是右栏（resize:2），
       往右拖反而变窄，所以方向要按 resize 在缝隙左边还是右边自动取反。 */
    split: {
      _read(key) { try { const v = JSON.parse(localStorage.getItem(key) || '{}'); return (v && typeof v === 'object') ? v : {}; } catch { return {}; } },
      enable(o) {
        const box = typeof o.box === 'string' ? document.querySelector(o.box) : o.box;
        if (!box || box._wbSplit) return null;
        /* 轴：x = 左右分栏（工作台两栏 / 导演台三栏），y = 上下分栏（导演台底栏那条轨道坞）。
           两条轴共用**同一份把手外观与落盘口径** —— 底栏那根把手以前是手写的第二套，
           悬停的样子、拖动的手感、双击复位都和左右栏不一样（用户点名）。 */
        const axis = o.axis === 'y' ? 'y' : 'x';
        const cols = (o.cols || []).map(c => (typeof c.el === 'string' ? box.querySelector(c.el) : c.el)).filter(Boolean);
        /* resize 是**列下标**，0 是合法值（导演台轨道坞就拖第 0 栏）——
           以前这里按真假过滤，`resize: 0` 被当成「没给」，那条把手从来没生成过。 */
        const hs = (o.handles || []).filter(h => cols[h.left] != null && cols[h.right] != null && Number.isInteger(h.resize) && cols[h.resize] != null);
        if (!hs.length) return null;
        box._wbSplit = true;
        const key = o.key || 'wb_split';
        const st = this._read(key);
        const clamp = (h, w) => Math.round(Math.min(h.max || 1200, Math.max(h.min || 160, w)));
        /* 落盘加 trailing debounce：拖拽期间 `move` 按屏幕刷新率触发（60~120 Hz），
           以前每一个 pointermove 都同步写一次 localStorage（还连带 Storage 钩子的 queue）。
           wb_split 在同步名单里，queue 的 800 ms 合并窗口只压得住 PUT，压不住 setItem 本身。
           拖拽中最多每 250 ms 写一次，松手时 flush 一次落定 —— 观感与「实时保存」无异。 */
        let saveT = 0;
        const flush = () => { if (saveT) { clearTimeout(saveT); saveT = 0; } try { localStorage.setItem(key, JSON.stringify(st)); } catch (e) {} };
        const save = () => { if (saveT) clearTimeout(saveT); saveT = setTimeout(flush, 250); };
        /* 「这一栏的尺寸已经被写死了」的旗标，挂在**被拖的那一栏**上：
           拖过 / 有存下来的值 → 挂上；双击复位 → 摘掉。
           页面靠它分两种口径（导演台轨道坞就是这一种）：没拖过时那一栏按内容算，
           拖过之后那个像素就是它的尺寸 —— 与左右栏「默认弹性、拖过写死」同一套。 */
        const markFixed = (h, on) => {
          const t = cols[h.resize];
          if (!t) return;
          if (on) { if (!t.hasAttribute('data-split-fixed')) t.setAttribute('data-split-fixed', '1'); }
          else if (t.hasAttribute('data-split-fixed')) t.removeAttribute('data-split-fixed');
        };
        const put = (h, w) => { st[h.varName] = w; box.style.setProperty('--' + h.varName, w + 'px'); markFixed(h, true); save(); };
        const clear = h => { delete st[h.varName]; box.style.removeProperty('--' + h.varName); markFixed(h, false); save(); };
        hs.forEach(h => { if (Number(st[h.varName]) > 0) { box.style.setProperty('--' + h.varName, clamp(h, st[h.varName]) + 'px'); markFixed(h, true); } });
        const made = hs.map(h => {
          const el = document.createElement('div');
          const target = cols[h.resize];
          el.className = 'wb-split' + (axis === 'y' ? ' wb-split-y' : '');
          el.title = axis === 'y' ? '拖动调整上下高度 · 双击恢复默认' : '拖动调整左右占比 · 双击恢复默认';
          el.innerHTML = '<i></i>';
          if (axis === 'y') {
            /* 上下那条：把手挂进被拖那一栏，由 CSS 绝对定位到它的**上沿正中**（骑在边线上）——
               所以宿主必须是那一栏自己（它得是定位祖先），而不是外层 box。
               那一栏藏起来（生成态坞是 hidden）把手也跟着藏：它是那一栏的一部分。 */
            const host = (typeof o.handleHost === 'string' ? document.querySelector(o.handleHost) : o.handleHost) || target;
            if (host) host.insertBefore(el, host.firstChild);
          } else {
            box.appendChild(el);
          }
          el.addEventListener('pointerdown', e => {
            if (e.button !== 0 || el._hide) return;
            const target = cols[h.resize];
            const rect = target.getBoundingClientRect();
            /* 上下那条：把手在**顶上**，往上拖 = 变高（与左右栏「拖缝隙右边那栏就反向」同一套反向逻辑）。 */
            const start = axis === 'y' ? e.clientY : e.clientX;
            const startW = axis === 'y' ? rect.height : rect.width;
            const sign = axis === 'y' ? -1 : (h.resize <= h.left ? 1 : -1);
            el.setPointerCapture(e.pointerId);
            el.classList.add('on');
            document.body.classList.add(axis === 'y' ? 'wb-splitting-y' : 'wb-splitting');
            e.preventDefault();
            const move = ev => put(h, clamp(h, startW + sign * ((axis === 'y' ? ev.clientY : ev.clientX) - start)));
            const up = () => {
              el.removeEventListener('pointermove', move);
              el.removeEventListener('pointerup', up);
              el.removeEventListener('pointercancel', up);
              el.classList.remove('on');
              document.body.classList.remove(axis === 'y' ? 'wb-splitting-y' : 'wb-splitting');
              flush();                       // 松手落定：把拖拽期间防抖掉的那一次补上（见 save 那段）
              layout();
            };
            el.addEventListener('pointermove', move);
            el.addEventListener('pointerup', up);
            el.addEventListener('pointercancel', up);
          });
          /* 复位是一次性动作，不属于「拖拽期间防抖那一串」：当场落定（与松手那条 flush 同理），
             否则双击之后立刻关标签页，复位还没写进去，下次开页又读回旧的那一档。 */
          el.addEventListener('dblclick', () => { clear(h); flush(); layout(); });
          return { h, el };
        });
        /* 拖拽条贴在两栏之间那条缝的正中：位置完全按实际渲染结果算，
           所以没拖过时（弹性栏宽）和拖过之后（写死 px）都能对齐；窄到堆叠成单列时直接藏掉。 */
        function layout() {
          const b = box.getBoundingClientRect();
          made.forEach(({ h, el }) => {
            if (axis === 'y') {
              /* 上下那条的几何全在 CSS 里（贴在宿主上沿、左右通长），这里只判「那一栏还在不在」：
                 生成态整条坞是 hidden，把手跟着藏掉，别留一根拖不动的死把手。 */
              const t = cols[h.resize].getBoundingClientRect();
              const hide = t.height <= 0 || t.width <= 0;
              el._hide = hide;
              el.classList.toggle('hide', hide);
              return;
            }
            const r = cols[h.left].getBoundingClientRect(), nr = cols[h.right].getBoundingClientRect();
            const gapL = r.right - b.left, gapR = nr.left - b.left;
            // 上下堆叠（窄窗口断点）或缝隙被挤没 → 这条不可用
            const hide = nr.top - r.bottom > 4 || r.height <= 0 || gapR - gapL < 6;
            el._hide = hide;
            el.classList.toggle('hide', hide);
            if (hide) return;
            el.style.left = Math.round((gapL + gapR) / 2 - el.offsetWidth / 2) + 'px';
            el.style.top = Math.round(r.top - b.top) + 'px';
            el.style.height = Math.round(Math.max(24, Math.min(r.height, nr.height))) + 'px';
          });
        }
        layout();
        let ro = null;
        if (window.ResizeObserver) {
          ro = new ResizeObserver(layout);
          ro.observe(box);
          cols.forEach(c => ro.observe(c));        // 左栏自己变高/变矮时条子要跟着
        }
        const onSplitVisible = () => { if (!document.hidden) layout(); };
        window.addEventListener('resize', layout);
        // 文档在后台时 ResizeObserver 不出帧（比如 iframe 刚切走又切回），回到前台要补算一次
        window.addEventListener('load', layout);
        document.addEventListener('visibilitychange', onSplitVisible);
        box._wbSplitLayout = layout;
        /* 这一套东西（观察器 + 三个全局监听 + 拖拽条 DOM）必须能整套摘掉：
           页面重建时 enable 会换一个新 box（_wbSplit 在新 box 上还是 undefined），
           旧监听留在 window 上就会越叠越多，每个 resize 都去算已经不存在的 DOM。 */
        const destroy = () => {
          if (saveT) { clearTimeout(saveT); saveT = 0; }
          try { if (ro) ro.disconnect(); } catch (e) { /* 观察器已经断开：继续摘监听 */ }
          window.removeEventListener('resize', layout);
          window.removeEventListener('load', layout);
          document.removeEventListener('visibilitychange', onSplitVisible);
          made.forEach(({ el }) => { try { el.remove(); } catch (e) { /* 条子可能已被页面重建移走 */ } });
          try { box._wbSplit = false; } catch (e) { /* 只做标记，失败也不影响销毁 */ }
          box._wbSplitOff = null;
          delete box._wbSplitLayout;
        };
        box._wbSplitOff = destroy;
        return { layout, cols, handles: made, destroy };
      },
    },

  };
}
