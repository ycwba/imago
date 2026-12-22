/* 表单族 · Confirm 页内确认 / 选择弹窗，门面装配见 ../forms.js。 */
/* ============================================================================
   Confirm —— 页内确认 / 选择弹窗（替代浏览器原生 confirm；样式与润色弹窗同一套）
   const ok = await Confirm.ask({ title, body, okLabel, cancelLabel, danger, sub });
   const v  = await Confirm.choose({ title, body, options: [{ value, label, hint }] });  // 取消返回 null
   ========================================================================== */
(function () {
  function shell(title, sub) {
    const dlg = document.createElement('dialog');
    dlg.id = 'cfDlg';
    dlg.className = 'ui-dlg';
    dlg.innerHTML = `<div class="pr-head"><b>${window.esc(title)}</b>${sub ? `<div class="sub">${window.esc(sub)}</div>` : ''}</div>
      <div class="pr-body" id="cfBody"></div>
      <div class="pr-foot" id="cfFoot"></div>`;
    /* 记下「是谁把弹窗叫出来的」：关掉之后焦点要还给那一个按钮。
       不还的话焦点落回 body，键盘用户按 Tab 得从页面头重新找一遍 ——
       而危险确认弹的正是「取消」，用户按 Esc 关掉后原本要改主意的那颗按钮已经不在焦点路径上了。
       挂在 dlg 身上而不是让每个调用点多传一个参数：shut 是唯一出口，认这一份就够。 */
    dlg.__opener = document.activeElement;
    document.body.appendChild(dlg);
    dlg.showModal();
    return { dlg, body: dlg.querySelector('#cfBody'), foot: dlg.querySelector('#cfFoot') };
  }
  const shut = (dlg, resolve, v) => {
    if (dlg.__dialogSettle && !dlg.__dialogClosing) {
      dlg.__dialogClosing = true;
      try { if (dlg.__dialogSettle(v)) return; } finally { dlg.__dialogClosing = false; }
    }
    const opener = dlg.__opener;
    try { dlg.close(); } catch {} dlg.remove();
    if (opener && opener.isConnected && typeof opener.focus === 'function') { try { if (window.focusQuiet) window.focusQuiet(opener); else opener.focus(); } catch {} }
    resolve(v);
  };
  /* 就地二次确认（Confirm.arm）当前那个「确认中」的按钮。
     整页**同时只有一个**：点别的地方、或点另一个删除按钮，上一个自动还原 ——
     界面上同时挂着两个「确认？再点一下」只会让人不知道哪一个是真的。
     状态记的是**按钮 + key**，不只是那个 DOM 节点：拍片记录那一列每次进度回调都整块
     innerHTML 重画，节点换人之后武装态必须能按 key 找回来（restoreArmed）。 */
  let armed = null;
  function paintArmed(el, a) {
    el.classList.add('armed');
    /* badge 模式（opts.badge）：**一个字都不动 el 的内容**，只在角上挂一枚小标签。
       默认画法是 textContent —— 那对按钮是对的（按钮只有一行字），可拿来武装**一张脸 /
       一张缩略图**就会把图整个冲掉：武装的那 5 秒里用户看到的是一块红底空白，
       而「等的就是再点一下」必须让他看清**是哪一张**才成立。
       还原走 disarm 里的 `el.innerHTML = a.html`（快照取自挂标签之前），所以下面
       不用另外记状态；只要别忘了把 armed-badge 这个 class 也摘掉。 */
    if (a.badge) {
      el.classList.add('armed-badge');
      const b = document.createElement('i');
      b.className = 'arm-badge';
      b.textContent = a.label || '确认';
      el.appendChild(b);
    }
    else el.textContent = a.label || '确认';
    /* 默认提示**不许写死「真删了」**：arm() 是通用的就地二次确认，不只删除在用 ——
       「重新拆剧本」这种**不删任何东西**、但要花钱的动作也走它，不传 hint 就会显示
       「再点一次就真删了」，等于在告诉用户一件根本没发生的事。
       所以默认说法从 label 里取动词：删除的地方照旧读成「真删了」，
       不删的地方读成它自己那个动词，一处判据、不用每个调用方各写一句。 */
    el.setAttribute('title', a.hint || ('再点一次就「' + (a.label || '执行') + '」 · 会自动取消'));
  }
  function disarm() {
    const a = armed; if (!a) return;
    armed = null;
    clearTimeout(a.timer);
    const el = a.el;
    if (!el) return;
    el.classList.remove('armed');
    el.classList.remove('armed-badge');
    /* 按钮可能已经被整块重画换掉了（内联脚本换过 innerHTML）—— 那就没什么可还原的 */
    if (el.isConnected) {
      el.innerHTML = a.html;
      if (a.title == null) el.removeAttribute('title'); else el.setAttribute('title', a.title);
    }
  }
  window.Confirm = {
    ask(o) {
      return new Promise(resolve => {
        const { dlg, body, foot } = shell(o.title || '确认操作', o.sub);
        window.DialogSettle.arm(dlg, false, v => shut(dlg, resolve, v));
        body.innerHTML = '<div class="cf-msg"></div>';
        body.querySelector('.cf-msg').textContent = o.body || '';
        const no = document.createElement('button');
        no.className = 'ghost'; no.textContent = o.cancelLabel || '取消';
        const yes = document.createElement('button');
        yes.className = 'pri' + (o.danger ? ' danger' : ''); yes.textContent = o.okLabel || '确定';
        foot.appendChild(Object.assign(document.createElement('span'), { className: 'sp' }));
        foot.appendChild(no); foot.appendChild(yes);
        no.onclick = () => shut(dlg, resolve, false);
        yes.onclick = () => shut(dlg, resolve, true);
        dlg.addEventListener('cancel', e => { e.preventDefault(); shut(dlg, resolve, false); });
        /* 危险操作把焦点放在「取消」：Enter 是「取消」而不是「执行删除」。
           普通确认仍然聚焦「确定」，不改那一类的顺手程度。 */
        window.focusQuiet(o.danger ? no : yes);
      });
    },
    choose(o) {
      return new Promise(resolve => {
        const { dlg, body, foot } = shell(o.title || '请选择', o.sub);
        window.DialogSettle.arm(dlg, null, v => shut(dlg, resolve, v));
        /* `bodyNode`：**带交互的正文**（选择器、预览、试听…）。走 o.body 的那条只放纯文本
           （textContent）—— 那是这一层的立场：用户可见的文案不塞未转义的 HTML。
           要真需要一块能点的内容，就由页面造好一个节点递进来（节点是它自己造的，不是字符串）。
           两者只许给一个；都给了以 bodyNode 为准（它显然是更具体的那一个）。 */
        if (o.bodyNode) body.appendChild(o.bodyNode);
        else if (o.body) { body.innerHTML = '<div class="cf-msg" style="margin-bottom: var(--sp-12)"></div>'; body.querySelector('.cf-msg').textContent = o.body; }
        const box = document.createElement('div');
        box.className = 'cf-opts';
        (o.options || []).forEach(op => {
          const b = document.createElement('button');
          b.className = 'cf-opt';
          b.innerHTML = '<b></b><span></span>';
          b.querySelector('b').textContent = op.label || '';
          b.querySelector('span').textContent = op.hint || '';
          if (!op.hint) b.querySelector('span').remove();
          b.onclick = () => shut(dlg, resolve, op.value);
          box.appendChild(b);
        });
        body.appendChild(box);
        const no = document.createElement('button');
        no.className = 'ghost'; no.textContent = o.cancelLabel || '取消';
        foot.appendChild(Object.assign(document.createElement('span'), { className: 'sp' }));
        foot.appendChild(no);
        no.onclick = () => shut(dlg, resolve, null);
        dlg.addEventListener('cancel', e => { e.preventDefault(); shut(dlg, resolve, null); });
        const first = box.querySelector('.cf-opt');
        if (first) window.focusQuiet(first);
      });
    },

    /* ---------- 就地二次确认：删除这类动作不弹窗，改为按钮自己变成「确认」 ----------
       为什么不用上面那个 ask()：删一段、删一次拍摄、删一个角色是**连着点**的动作，
       每点一下弹一次模态框，页面节奏就被打断一次 —— 而且模态框一关，焦点、滚动位置、
       正在看的那一段全得重新找回来（用户往往就是删完一条接着看下一条）。
       「再点一下就真删」放在原地，代价最低，也不会把人从当前这一屏挪走。
       返回 true = 刚武装（调用方就此停下，别做那件事）；false = 这是第二次点，请往下执行。

       opts: { ms, hint, note, key }
         ms   武装多久自动还原（默认 5 秒）
         hint 武装态的 title（默认「再点一次就真删了 · 点别处自动取消」）
         key  这一次动作的**稳定身份**（例如 takeId）。给了它，整块 innerHTML 重画之后
              能靠 restoreArmed 把武装态找回来 —— 拍片记录每次进度回调都重画，
              没有这一步就是「点一下变确认、进度一来又变回 ✕、再点一下又变确认」。
         note 后果说明 —— 弹窗没了，原来写在确认框正文里的那几句话要**留在眼前**，
              用 toast（它就响在这一秒、人正在看这个按钮）。**只写与这次删除直接相关的后果**：
              「还会连带 N 条拍摄」「N 次还在平台上跑着」这种；不影响这次操作的话一句都别写。 */
    arm(el, label, opts) {
      if (!el) return true;
      opts = opts || {};
      if (armed && armed.el === el) { disarm(); return false; }   // 第二次点：先还原，再放行
      disarm();                                                    // 整页同时只有一个「确认中」
      const ms = opts.ms || 5000;
      armed = { el: el, key: opts.key || '', label: label, hint: opts.hint || '', badge: !!opts.badge,
        html: el.innerHTML, title: el.getAttribute('title'), timer: 0, deadline: Date.now() + ms };
      paintArmed(el, armed);                                        // 按钮走文字、badge 模式走角标（见上）
      armed.timer = setTimeout(disarm, ms);
      if (opts.note && window.Toast) window.Toast.err(opts.note, ms);
      return true;
    },
    /* 重画之后把武装态按 key 挂回新节点（**必须带 key 的 arm 才有效**）。
       传 `find(key) → 按钮`。找不到就不动 —— 那一行多半真被删了，
       让 disarm 按原来的时限自己收尾就行。 */
    restoreArmed(find) {
      if (!armed || !armed.key || !find) return;
      const el = find(armed.key);
      if (!el || el === armed.el) return;
      const a = armed;
      clearTimeout(a.timer);
      a.el = el; a.html = el.innerHTML; a.title = el.getAttribute('title');
      paintArmed(el, a);
      const left = Math.max(1200, a.deadline - Date.now());
      a.timer = setTimeout(disarm, left);
    },
  };

  /* 「再点一下就真删」这句话只在原地成立：人一挪开注意力就该自动撤销，
     不能隔着一个仍然点得中的按钮等着下一次误触（点别处 / Esc 都还原）。
     监听装一次，用捕获阶段 —— 目标在**武装着的那一个**里就放过（那是第二次点击，由 arm 自己处理）。
     判别式是 `.armed` 而不是 `button.armed`：badge 模式武装的是一个 div（带脸的格子），
     写成 button.armed 的话，第二次点它自己反而会先把自己还原掉 ——
     arm 只看「armed 里是不是同一个 el」，还原完 armed 成了 null，于是又重新武装一遍，
     那个动作永远执行不到（看上去就是「点了没反应」）。 */
  if (typeof document !== 'undefined') {
    document.addEventListener('pointerdown', e => {
      if (!armed) return;
      const t = e.target;
      if (t && t.closest && t.closest('.armed')) return;
      disarm();
    }, true);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && armed) disarm(); }, true);
  }
})();
