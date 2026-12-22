/* 表单族 · UiDialog 自定义内容弹窗，门面装配见 ../forms.js。 */
/* ============================================================================
   UiDialog —— 自定义内容的弹窗（复用 Confirm 那一套 .pr-* 外壳，全站只有一个弹窗外壳）
   ---------------------------------------------------------------------------
   Confirm 只能「一段文字 + 确定/取消」，PromptForm 只能「若干字段 + 一个确定」。
   碰上「要放一个 <audio> 让用户试听，还要三个按钮」这类，页面就只能自己手搓 <dialog> ——
   结果每个页面各写一份 .dr-head/.dr-foot，样式慢慢走样。所以把外壳提到这里：
     const v = await UiDialog.open({
       title, sub,
       body(el) { el.innerHTML = '…'; },          // 自定义内容（音频、预览、列表…）
       actions: [{ label:'不用配乐', value:'off' }, { label:'换一段', value:'change' }, { label:'取消', value:null }],
       onOpen(el, close) { … },                    // 需要自己接管关闭时用
     });   // 返回被点按钮的 value；Esc / 取消返回 null
   ========================================================================== */
(function () {
  window.UiDialog = {
    open(o) {
      o = o || {};
      /* 开口前先清掉上一次的残留：直接调 dlg.close() 不会 remove 节点，
         留着就会撞 id（下一次 getElementById 拿到的是上一个的空壳，看着像「弹窗没换内容」）。 */
      document.querySelectorAll('dialog.ui-dlg').forEach(d => window.DialogSettle.settle(d, d.__dialogCancel));
      return new Promise(resolve => {
        const dlg = document.createElement('dialog');
        dlg.id = o.id || 'uiDlg';
        dlg.className = 'ui-dlg' + (o.size === 'workflow' ? ' ui-dlg-workflow' : '');
        const head = document.createElement('div');
        head.className = 'pr-head';
        const b = document.createElement('b'); b.textContent = o.title || '';
        head.appendChild(b);
        if (o.sub) { const s = document.createElement('div'); s.className = 'sub'; s.textContent = o.sub; head.appendChild(s); }
        const body = document.createElement('div'); body.className = 'pr-body';
        const foot = document.createElement('div'); foot.className = 'pr-foot';
        dlg.appendChild(head); dlg.appendChild(body); dlg.appendChild(foot);
        const opener = document.activeElement;
        document.body.appendChild(dlg);
        /* 关掉之后把焦点还给叫它出来的那颗按钮（与 Confirm.shut 同一条规矩）：
           不然按 Esc 收起弹窗后焦点落在 body 上，键盘用户得从页面头重新 Tab 一遍。 */
        const close = v => {
          if (dlg.__dialogSettle && !dlg.__dialogClosing) {
            dlg.__dialogClosing = true;
            try { if (dlg.__dialogSettle(v)) return; } finally { dlg.__dialogClosing = false; }
          }
          try { dlg.close(); } catch {} dlg.remove();
          if (opener && opener.isConnected && typeof opener.focus === 'function') { try { if (window.focusQuiet) window.focusQuiet(opener); else opener.focus(); } catch {} }
          resolve(v);
        };
        window.DialogSettle.arm(dlg, null, v => close(v));
        /* o.html 是调用方拼好的可信标记（与 body 回调同级）：外来文本必须先 esc / sanitizeHTML 再进来。 */
        if (typeof o.body === 'function') o.body(body, close); else if (o.html) body.innerHTML = o.html;
        const acts = o.actions || [{ label: '取消', value: null }];
        if (o.dangerFirst) acts.forEach(a => { if (a.danger) foot.appendChild(aBtn(a, close)); });
        acts.forEach(a => { if (!o.dangerFirst || !a.danger) foot.appendChild(aBtn(a, close)); });
        dlg.addEventListener('cancel', e => { e.preventDefault(); close(null); });
        dlg.showModal();
        if (typeof o.onOpen === 'function') o.onOpen(body, close);
        /* 首焦点避开 danger 那颗：一排按钮里第一颗是「删掉」时，顺手按 Enter 就直接执行了。 */
        const first = foot.querySelector('button:not(.danger)') || foot.querySelector('button');
        if (first) window.focusQuiet(first);
      });
    },
  };
  function aBtn(a, close) {
    const b = document.createElement('button');
    b.className = (a.cls || (a.primary ? 'pri' : 'ghost')) + (a.danger ? ' danger' : '');
    b.textContent = a.label || '';
    b.onclick = async () => {
      if (typeof a.onClick === 'function') {
        /* onClick 可以是 async（先弹表单再决定关不关窗）：同步版直接判返回值，
           返回 Promise 就 await —— 以前不 await，`Promise() === false` 永远不成立，
           async onClick 想「不关窗就地刷新」根本拦不住关闭。 */
        const r = a.onClick();
        if (r === false || (r && typeof r.then === 'function' && await r === false)) return;
      }
      close(a.value === undefined ? null : a.value);
    };
    return b;
  }
})();
