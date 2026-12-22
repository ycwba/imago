/* 表单族 · InlinePolish 就地润色面板，门面装配见 ../forms.js。 */
/* ============================================================================
   InlinePolish —— 就地润色面板（不弹窗，展开在提示词输入框下方）
     · InlinePolish.loading(host, text)          占位：显示「正在润色…」
     · InlinePolish.show(host, o)                结果面板（结果可编辑，用户决定是否替换）
         o.after      润色后的文本
         o.title      面板标题（默认「AI 润色结果」；平台改写工具写自己的名字）
         o.note       小字说明（附带了几张素材图 / 为什么没带图…）
         o.reference  参照稿（可展开的对照文本，默认收起；如平台改写的中文稿）
         o.referenceLabel 参照稿那一颗开关的名字（默认「参照稿」）
         o.before     原文（只用于显示字数对比）
         o.applyLabel 「替换」按钮文案，默认「替换原提示词」
         o.onEdit(v)  用户改动结果文本时回调（页面可把值存进自己的状态，重渲染不丢）
         o.onApply(v) 点「替换」时回调（页面在这里写回输入框）
         o.onRetry()  点「重新润色」时回调 → Promise<{after, note}|string>
         o.onReask()  点「改回答」时回调（两段式润色才给这个按钮，见下）
         o.onClose()  点「放弃」时回调
         o.onFollow(你那句话, 屏幕上这一版, ctl, ctx)
                    传了这一项才画「还要怎么改」那一行（没实现就不摆一颗点了没反应的按钮）。
                    结果面板上可以直接和 AI 对话：写一句要求 → 按回车或点「按这句再改」→
                    新那一版就地换进 textarea，你打过的每一句留在面板下面当对话记录。
                    `ctl.push(片段, 种类)` 接流式（边写边灌）、`ctl.signal` 接中止；跑着的时候
                    那颗按钮变成「停止这一轮」，停下后屏幕上回到改之前那一版（不会留半截）。
                    `ctx.answers` = 这一段先前那几题的回答（`interactive` 转发时给，页面不用自己记）。
         o.talk       先前那几轮「你说」的记录（**页面持有的数组**：整栏重画后还能画回来）。
         o.followPlaceholder 那一行输入框的提示语（按这一处润的是什么写，别用通用的一句）
     · InlinePolish.ask(host, o)                 问答面板（就地反问，每题 = 候选 + 最后一个自由输入框）
     · InlinePolish.live(host, o)                流式面板（边收边画；返回 { push, note, fail, text }）
     · InlinePolish.interactive(host, o)         两段式润色：先反问 → 按回答润色 → 结果面板（同一块面板内换内容）
         · o.run(answersText, ctl)：ctl 是流式接口（ctl.push(片段, 种类) + ctl.signal）——
           页面愿意流式就把 ctl.push 接到 TextAI.chatStream 的 onDelta、把 ctl.signal 传进 opts，
           不接也完全可以（面板照旧显示「正在润色…」）。
     · InlinePolish.clear(host)                  收起面板（纯 DOM 清理，不触发 onClose）
     · InlinePolish.btnHTML(o)                   那一颗「AI 润色」按钮（全站唯一一副画法与唯一一句名字）
         o.id      按钮 id（页面接线用）
         o.scope   改的是哪一段字（「这一镜的提示词」/「这一句配音」）——只有说明句跟着变，按钮名不变
         o.extra   说明句末尾再补一句（例如「只改字，不合成」）
         o.busyOn / o.disabled  当前是不是在跑 / 是否禁用
       忙与闲由页面切：`window.aiBtnState(btn, true|false)`（只换 `.tx` 那一行字，图标原样留着）。
   ========================================================================== */
(function () {
  window.InlinePolish = {
    /* ---------- 那一颗「AI 润色」按钮（名字、说明句、忙时那一句话都只在这一处）----------
       三个入口做的是同一件事：工作台改提示词、导演台右栏改这一镜的提示词、导演台配音那一行
       改这一句要念的话 —— 所以按钮名与外壳只这一份，作用域的差异只写进说明句，按钮上那一行字不动。
       忙与闲也只换 `.tx` 那一行（window.aiBtnState），不重写整副 innerHTML：重写会丢掉 `.ic` 那一层，
       图标一会儿是强调色、一会儿跟字同色，还原之后就成了另一副样子。 */
    btnHTML(o) {
      const opt = o || {};
      const what = opt.scope || '这一版提示词';
      return window.aiBtnHTML({ id: opt.id, disabled: opt.disabled, label: 'AI 润色', busy: '润色中…',
        busyOn: opt.busyOn,
        title: what + (opt.extra ? '；' + opt.extra : '') });
    },
    /* 「按这句再改」那一行的两颗状态：结果面板（这份文件上面）与审阅弹窗（下面那一份）画的是
       同一件事，话只写这一处，两处都读它。 */
    FOLLOW: { again: '按这句再改', stop: '停止这一轮' },
    clear(host) {
      if (!host) return;
      host.innerHTML = '';
      host.hidden = true;
    },
    loading(host, text) {
      if (!host) return;
      host.hidden = false;
      host.innerHTML = `<div class="pinl"><div class="pinl-load"><span class="spin-dot"></span>${window.esc(text || '正在润色…')}</div></div>`;
    },
    /* ---------- 流式面板：AI 一边写一边画出来（不弹窗、不换界面）----------
       「正在润色…／正在写剧本」这种干等的占位有个实打实的毛病：长文本十几秒，
       人看不到 AI 往哪个方向写，也就无从判断要不要中途停。这一版把收到的每一段就地画出来。
         o = { title, onStop() }
       返回控制器：push(片段, 'content'|'reasoning') / note(文字) / fail(文字) / text()
       · 'content' 进正文（滚动跟随最新一行），'reasoning' 进上面那行「思考」小字 ——
         那是模型的草稿，不是给人抄进提示词的正文，混在一起会毁掉结果。
       · 收尾不用调它：调用方紧接着用 show() 把同一块换成可编辑的结果面板（正文一模一样，不跳）。 */
    live(host, o) {
      o = o || {};
      const noop = { push() {}, note() {}, fail() {}, text: () => '' };
      if (!host) return noop;
      host.hidden = false;
      host.innerHTML = `<div class="pinl pinl-live">
        <div class="pinl-hd">
          <span class="pinl-tt">${icon('sparkles', 13)}<span data-tt>${window.esc(o.title || 'AI 正在写…')}</span></span>
          <span class="pinl-note"></span>
        </div>
        <div class="pinl-think" hidden></div>
        <pre class="pinl-out" spellcheck="false"></pre>
        <div class="pinl-ft">
          ${o.onStop ? '<button type="button" class="ghost" data-act="stop">停止这一轮</button>' : '<span class="pinl-load"><span class="spin-dot"></span>正在接收…</span>'}
          <span class="pinl-len"></span>
        </div>
      </div>`;
      const el = host.firstElementChild;
      const out = el.querySelector('.pinl-out');
      const think = el.querySelector('.pinl-think');
      const lenEl = el.querySelector('.pinl-len');
      /* 「停止这一轮」是这一块里唯一的中止入口：以前只画了按钮、没绑事件，
         点了毫无反应（而面板还在继续收流）。按下就断开上游，并把按钮钉成「正在停止…」，
         连点不会重复 abort；收尾由调用方的 fail() 把按钮收掉。 */
      const stopBtn = el.querySelector('[data-act="stop"]');
      let stopped = false;
      if (stopBtn && o.onStop) {
        stopBtn.onclick = () => {
          if (stopped) return;
          stopped = true;
          stopBtn.disabled = true;
          stopBtn.textContent = '正在停止…';
          try { o.onStop(); } catch (e) { /* 已经断了也算停：不往外抛，免得把面板打碎 */ }
        };
      }
      let text = '', thinkTxt = '', over = false;
      /* 一次 reader.read() 常带好几帧，逐帧写 DOM + 读三项布局会把主线程占满；压成每帧至多一次。 */
      const paintOut = window.StreamPaint.coalesce(() => {
        if (!el.isConnected) return;
        out.textContent = text;
        /* 只在自己真的滚到底时才跟：中途往上翻看前面的内容，不该被下一帧拽回底部 */
        if (out.scrollTop + out.clientHeight >= out.scrollHeight - 24) out.scrollTop = out.scrollHeight;
        lenEl.textContent = text.trim().length + ' 字';
      }, 50);
      const paintThink = window.StreamPaint.coalesce(() => {
        if (!el.isConnected) return;
        think.hidden = false;
        think.textContent = '思考：' + thinkTxt;
        think.scrollTop = think.scrollHeight;
      }, 50);
      return {
        push(piece, kind) {
          if (over || !piece) return;
          if (kind === 'reasoning') { thinkTxt += piece; paintThink.run(); return; }
          text += piece;
          paintOut.run();
        },
        note(t) { el.querySelector('.pinl-note').textContent = t || ''; },
        /* 收尾（停止 / 失败 / 换面板）要看到最后一屏：先同步画掉还挂着的那一帧 */
        text: () => { paintOut.flush(); paintThink.flush(); return text; },
        /* 失败（含中途停止）时把已经写出来的字留在原地，只在顶上补一句原因 ——
           面板里明明有内容却整块清掉，用户看到的就是一次凭空消失的生成。 */
        fail(msg) {
          paintOut.flush();
          paintThink.flush();
          over = true;
          const sp = el.querySelector('.pinl-load');
          if (sp) sp.remove();
          if (stopBtn) stopBtn.remove();        // 已经结束了，不再留一颗能点的「停止」
          el.querySelector('[data-tt]').textContent = '这次没写完';
          el.insertAdjacentHTML('afterbegin', `<div class="pinl-err">${window.esc(msg || '生成失败')}</div>`);
        },
      };
    },
    show(host, o) {
      if (!host) return null;
      o = o || {};
      host.hidden = false;
      host.innerHTML = `<div class="pinl">
        <div class="pinl-hd">
          <span class="pinl-tt">${icon('sparkles', 13)} ${window.esc(o.title || 'AI 润色结果')}</span>
          <span class="pinl-note">${window.esc(o.note || '')}</span>
        </div>
        <textarea class="pinl-ta" spellcheck="false" placeholder="润色结果"></textarea>
        ${o.reference ? `<div class="pinl-ref"><button type="button" class="ui-linkbtn" data-act="ref">${window.esc(o.referenceLabel || '参照稿')}</button><div class="pinl-refbody" hidden></div></div>` : ''}
        <div class="pinl-talk" hidden></div>
        ${o.onFollow ? `<div class="pinl-chat">
          <input class="pinl-chatin" type="text" spellcheck="false" placeholder="${window.esc(o.followPlaceholder || '还要怎么改？')}">
          <button type="button" class="ghost" data-act="follow">${icon('sparkles', 13)} ${InlinePolish.FOLLOW.again}</button>
        </div>` : ''}
        <div class="pinl-ft">
          <button type="button" class="pri" data-act="apply" title="Ctrl/⌘+Enter 提交">${window.esc(o.applyLabel || '替换原提示词')}</button>
          ${o.onReask ? '<button type="button" class="ghost" data-act="reask">' + icon('sparkles', 13) + ' 改回答</button>' : ''}
          <button type="button" class="ghost" data-act="retry">${icon('refresh', 13)} 重新润色</button>
          <button type="button" class="ghost" data-act="close">放弃</button>
          <span class="pinl-len"></span>
        </div>
      </div>`;
      const el = host.firstElementChild;
      const ta = el.querySelector('.pinl-ta');
      const lenEl = el.querySelector('.pinl-len');
      const noteEl = el.querySelector('.pinl-note');
      const before = String(o.before == null ? '' : o.before);
      const paintLen = () => {
        lenEl.textContent = (before ? '原文 ' + before.trim().length + ' 字 → ' : '') + '润色后 ' + ta.value.trim().length + ' 字';
      };
      const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(Math.max(ta.scrollHeight, 92), Math.round(window.innerHeight * 0.4)) + 'px'; };
      ta.value = o.after || '';
      paintLen(); grow();
      ta.oninput = () => { paintLen(); grow(); if (o.onEdit) o.onEdit(ta.value); };
      const applyBtn = el.querySelector('[data-act="apply"]');
      const retry = el.querySelector('[data-act="retry"]');
      const fbtn = el.querySelector('[data-act="follow"]');
      const finp = el.querySelector('.pinl-chatin');
      /* 一轮在跑（重新润色或按这句再改）就不许再开第二轮：两个 handler 都会往同一个 textarea 写字，
         叠起来后界面上那一版是谁写的都说不清。 */
      let busy = false;
      const setBusy = on => {
        busy = on;
        applyBtn.disabled = on; retry.disabled = on;
        if (fbtn) {
          fbtn.disabled = false;                     // 「停止」在跑的时候必须能点
          fbtn.innerHTML = on ? icon('stop', 13) + ' ' + InlinePolish.FOLLOW.stop
            : icon('sparkles', 13) + ' ' + InlinePolish.FOLLOW.again;
        }
        ta.readOnly = on;
      };
      /* 对话记录：`o.talk` 是页面自己存的那一份数组（导演台的编辑器每 3 秒整栏重画一次，
         只存在面板闭包里就会被抹掉）。页面没传就在本地记，本轮会话里照样看得见。 */
      const rounds = Array.isArray(o.talk) ? o.talk : [];
      const talk = el.querySelector('.pinl-talk');
      const paintTalk = () => {
        if (!talk) return;
        talk.hidden = !rounds.length;
        talk.innerHTML = rounds.map((t, i) => `<div class="pinl-turn">第 ${i + 1} 轮 · 你说：${window.esc(t)}</div>`).join('');
      };
      paintTalk();
      /* 参照稿（对照稿那一路：主稿进框、对照稿给人对照）：默认收起，点一下展开 ——
         长文本不该替用户决定「永远摊在面板里」。follow / 重新润色出了新对照稿也跟着换；
         块不在而新稿非空时当场补一块（首轮没出、下一轮才出的那条路），新稿为空就整块收掉。 */
      let refWrap = el.querySelector('.pinl-ref');
      let refTxt = String(o.reference == null ? '' : o.reference).trim();
      const setRef = txt => {
        const t = String(txt == null ? '' : txt).trim();
        refTxt = t;
        if (!refWrap) {
          if (!t) return;
          const at = el.querySelector('.pinl-talk') || el.querySelector('.pinl-chat') || el.querySelector('.pinl-ft');
          refWrap = document.createElement('div');
          refWrap.className = 'pinl-ref';
          refWrap.innerHTML = '<button type="button" class="ui-linkbtn" data-act="ref">' + window.esc(o.referenceLabel || '参照稿')
            + '</button><div class="pinl-refbody" hidden></div>';
          at.parentNode.insertBefore(refWrap, at);
          refWrap.querySelector('[data-act="ref"]').onclick = () => {
            const b = refWrap.querySelector('.pinl-refbody');
            b.hidden = !b.hidden;
          };
        }
        const body = refWrap.querySelector('.pinl-refbody');
        body.textContent = t;
        body.hidden = !t;
        refWrap.hidden = !t;
      };
      setRef(o.reference);
      function apply() {
        const v = ta.value.trim();
        if (!v) return;
        /* 第二个参数把此刻面板里的对照稿交回页面：双稿那一路拿它随任务归档（英中两稿都落本地）。 */
        if (o.onApply) o.onApply(v, { reference: refTxt });
        window.InlinePolish.clear(host);
      }
      applyBtn.onclick = apply;
      /* 必要快捷键：润色面板 Ctrl/⌘+Enter 提交（走 click，busy 时按钮 disabled 不重复提交）。 */
      ta.onkeydown = e => { if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === 'Enter') { e.preventDefault(); applyBtn.click(); } };
      el.querySelector('[data-act="close"]').onclick = () => { if (o.onClose) o.onClose(); window.InlinePolish.clear(host); };
      const reask = el.querySelector('[data-act="reask"]');
      if (reask) reask.onclick = () => { if (o.onReask) o.onReask(); };
      retry.onclick = async () => {
        if (!o.onRetry || busy) return;
        const keep = ta.value, keepNote = noteEl.textContent;
        let acc = '';
        setBusy(true);
        noteEl.textContent = '正在重新润色…';
        /* 与「按这句再改」同一套：字直接灌进这一块结果面板，页面愿意流式就接 ctl.push。
           ⚠ 页面**不许**在这一轮里把宿主换成 `live` 流式面板 —— 那会把这一块连同
           「替换 / 放弃 / 再问一句」那一排按钮一起销毁，跑完只剩一个只读的正文框。 */
        const ctl = {
          push(piece, kind) {
            if (kind === 'reasoning' || !piece) return;
            acc += piece;
            ta.value = acc; paintLen(); grow();
          },
          signal: null,                          // 这一颗没有「停止」，所以没有可中止的信号
        };
        try {
          const r = await o.onRetry(ctl);
          const next = (r && typeof r === 'object') ? r : { after: r };
          ta.value = next.after || '';
          if (next && next.reference !== undefined) setRef(next.reference);
          noteEl.textContent = next.note || keepNote;
          paintLen(); grow();
          if (o.onEdit) o.onEdit(ta.value);
        } catch (e) {
          ta.value = keep;
          el.insertAdjacentHTML('afterbegin', `<div class="pinl-err">重新润色失败：${window.esc(errText(e))}</div>`);
          noteEl.textContent = keepNote;
        }
        setBusy(false);
      };
      /* ---------- 「按这句再改」：结果出来之后接着和 AI 说 ----------
         传了 onFollow 才画这一行（没实现就不摆一颗点了没反应的按钮）。
         `o.onFollow(你那句话, 屏幕上这一版, ctl)`：ctl.push 接流式（边写边往 textarea 里灌），
         ctl.signal 接中止（跑着的时候那颗按钮就是「停止这一轮」）。 */
      if (fbtn) {
        let ab = null;
        const stop = () => { if (ab) { try { ab.abort(); } catch (e) {} } };
        fbtn.onclick = async () => {
          if (busy) { stop(); return; }              // 正在跑：这一颗现在是「停止」
          const askTxt = String(finp.value || '').trim();
          if (!askTxt) {
            noteEl.textContent = '先写一句要怎么改';
            window.focusQuiet(finp);
            return;
          }
          if (typeof AbortController === 'function') ab = new AbortController();
          const keep = ta.value, keepNote = noteEl.textContent;
          let acc = '';
          setBusy(true);
          noteEl.textContent = '正在按这句再改…';
          const ctl = {
            push(piece, kind) {
              if (kind === 'reasoning' || !piece) return;   // 模型草稿不进正文
              acc += piece;
              ta.value = acc; paintLen(); grow();
            },
            get signal() { return ab && ab.signal; },
          };
          let r;
          try { r = await o.onFollow(askTxt, keep, ctl); }
          catch (e) {
            ta.value = keep; paintLen(); grow();
            const gone = ab && ab.signal && ab.signal.aborted;
            noteEl.textContent = keepNote;
            el.insertAdjacentHTML('afterbegin', `<div class="pinl-err">${gone
              ? '这一轮已经停下'
              : '这一轮没改成：' + window.esc(errText(e))}</div>`);
            ab = null; setBusy(false);
            return;
          }
          const next = (r && typeof r === 'object') ? r : { after: r };
          if (next.after) { ta.value = next.after; if (o.onEdit) o.onEdit(ta.value); }
          if (next.reference !== undefined) setRef(next.reference);
          rounds.push(askTxt); paintTalk();
          noteEl.textContent = [next.note, '已按这句再改一版']
            .filter(Boolean).join(' · ');
          finp.value = '';
          paintLen(); grow();
          ab = null; setBusy(false);
        };
        /* Enter 发送、Shift+Enter 不换行（这一格本来就是单行输入）。
           中文输入法选词上屏那一下也会触发一次 keydown，不放过它就是把半句话发出去。 */
        finp.onkeydown = e => {
          if (e.key !== 'Enter') return;
          if (e.isComposing || e.keyCode === 229) return;
          e.preventDefault(); fbtn.onclick();
        };
      }
      return el;
    },
    /* ---------- 问答面板（两段式润色的第一段，就地问，不弹窗）----------
       每题 = 若干候选（点一下选中）+ **最后一个组件是自由输入框**：
       候选永远覆盖不到的写法，就靠那个输入框兜住（用户可以两个都不选、自己写）。
         o = { title, intro, questions:[{q, options:[]}], submitLabel, skipLabel,
                onSubmit(answersText) → void|Promise, onSkip() → void|Promise }
       answersText 交给 run() 拼进第二段提示词，所以问答和润色之间不用页面自己转格式。 */
    ask(host, o) {
      if (!host) return null;
      o = o || {};
      const qs = (o.questions || []).filter(q => q && String(q.q || '').trim());
      host.hidden = false;
      host.innerHTML = `<div class="pinl pinl-qa">
        <div class="pinl-hd">
          <span class="pinl-tt">${icon('sparkles', 13)} ${window.esc(o.title || 'AI 想先问几个问题')}</span>
        </div>
        ${o.intro ? `<div class="pinl-note" style="display:block">${window.esc(o.intro)}</div>` : ''}
        <div class="pinl-qs"></div>
        <div class="pinl-ft">
          <button type="button" class="pri" data-act="go" title="Ctrl/⌘+Enter 提交">${window.esc(o.submitLabel || '按回答继续润色')}</button>
          <button type="button" class="ghost" data-act="skip">${window.esc(o.skipLabel || '跳过，直接润色')}</button>
          <span class="pinl-len"></span>
        </div>
      </div>`;
      const el = host.firstElementChild;
      const box = el.querySelector('.pinl-qs');
      /* state 可由调用方给（导演台每次重渲染编辑器都要把已选中的答案画回来，不能丢）；
         选/写任何一处都经 onChange 回传，调用方存进自己的状态里。 */
      const state = qs.map((q, i) => {
        const s = (o.state || [])[i] || {};
        return { pick: s.pick == null ? '' : String(s.pick), own: String(s.own || '') };
      });
      qs.forEach((q, i) => {
        const wrapEl = document.createElement('div');
        wrapEl.className = 'pinl-q';
        const opts = Array.isArray(q.options) ? q.options.filter(x => String(x || '').trim()) : [];
        wrapEl.innerHTML = `<div class="pinl-qt"></div>`
          + (opts.length ? `<div class="pinl-opts">${opts.map((t, j) => `<button type="button" class="pinl-opt" data-i="${i}" data-j="${j}"></button>`).join('')}`
            /* 「其他」永远是最后一个候选：点了就进自由输入 —— 候选覆盖不到的写法有个明确的入口，
               不必自己去找那个输入框（找不到就等于没有这个功能）。 */
            + `<button type="button" class="pinl-opt pinl-other" data-i="${i}" data-j="other"><span class="ic">${icon('pencil', 12)}</span>其他</button></div>` : '')
          /* 自由输入永远是每题的最后一块 —— 候选里没有的写法靠它 */
          + `<div class="pinl-own"><input type="text" data-i="${i}" placeholder="或者自己写…"></div>`;
        wrapEl.querySelector('.pinl-qt').textContent = q.q;
        const inp = wrapEl.querySelector('.pinl-own input');
        const chips = [...wrapEl.querySelectorAll('.pinl-opt')].filter(c => c.dataset.j !== 'other');
        const otherChip = wrapEl.querySelector('.pinl-other');
        opts.forEach((t, j) => { chips[j].textContent = t; chips[j].title = t; });
        const sync = () => {
          chips.forEach(c => c.classList.toggle('on', state[i].pick !== '' && state[i].pick === c.dataset.j));
          const onOther = state[i].own.trim().length > 0;
          if (otherChip) otherChip.classList.toggle('on', onOther);
          inp.classList.toggle('on', onOther);
          inp.placeholder = onOther ? '写下你的答案…' : '或者自己写…';
        };
        chips.forEach(c => c.onclick = () => {
          const j = c.dataset.j;
          state[i].pick = (state[i].pick !== '' && state[i].pick === j) ? '' : j;
          if (state[i].pick) state[i].own = '';
          inp.value = state[i].own;
          sync(); count();
        });
        if (otherChip) otherChip.onclick = () => {
          state[i].pick = '';
          sync();
          window.focusQuiet(inp);        // 「其他」= 就地打字，焦点直接送过去；打了字这个芯片就高亮
        };
        inp.oninput = () => { state[i].own = inp.value; if (state[i].own) state[i].pick = ''; sync(); count(); };
        inp.value = state[i].own;
        box.appendChild(wrapEl);
        sync();
      });
      const lenEl = el.querySelector('.pinl-len');
      const count = () => {
        const n = state.filter(s => s.pick !== '' || s.own.trim()).length;
        lenEl.textContent = qs.length ? '已回答 ' + n + ' / ' + qs.length + ' 题（没答的按默认理解走）' : '';
        if (o.onChange) o.onChange(state.map(s => ({ pick: s.pick, own: s.own })));
      };
      const goBtn = el.querySelector('[data-act="go"]');
      const text = () => qs.map((q, i) => {
        const s = state[i];
        const v = s.own.trim() || (s.pick !== '' ? String((q.options || [])[+s.pick] || '') : '');
        return v ? (q.q + ' → ' + v) : (q.q + ' → （未回答）');
      }).join('\n');
      goBtn.onclick = () => { goBtn.disabled = true; const t = text(); if (o.onSubmit) o.onSubmit(t); };
      /* 必要快捷键：问答面板 Ctrl/⌘+Enter 提交。走 click() 而不是直调 onclick：
         提交后按钮已 disabled，click() 不会再触发，直调会让 onSubmit 跑两遍。 */
      el.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === 'Enter') { e.preventDefault(); goBtn.click(); }
      });
      el.querySelector('[data-act="skip"]').onclick = () => { if (o.onSkip) o.onSkip(); };
      count();
      return el;
    },
    /* 两段式润色：先反问要点 → 按回答润色 → 出结果面板。全程在同一块面板里换内容，不开新弹窗。
       o = { ask(): Promise<[{q,options}]>, run(answersText): Promise<{after,note}|string>,
              before, applyLabel, onEdit, onApply, onStatus(text, isErr), note }
       问不出来（模型没按格式回 / 调用失败）就跳过问答直接润色，不把用户卡在这一步。 */
    async interactive(host, o) {
      if (!host || !o) return null;
      const self = this;
      let questions = [];
      let asked = false;
      let lastState = o.state || null;
      /* 问不问问交给 AI：它读完内容自己决定（o.ask() 返回 {need, questions}）。
         程序不按字数拍板 —— 一句 30 字可能很清楚，一段 200 字也可能全是废话。
         设置里选「从不问」时 o.ask 干脆不传，直接进润色。 */
      if (o.ask) {
        asked = true;
        this.loading(host, '正在判断还缺什么…');
        let r = [];
        try { r = (await o.ask()) || []; } catch (e) { r = []; }
        questions = Array.isArray(r) ? r : (r.need ? (r.questions || []) : []);
      }
      const run2 = async (answers, noAskNote) => {
        self.loading(host, answers ? '正在按你的回答润色…' : '正在润色…');
        /* 流式：面板**在第一个片段到达时**才建 —— 页面不支持流式（还是一次性 chat）时
           一个字节都收不到，看到的和以前完全一样，不会先摆出一个空面板。
           signal 交给页面转发给 TextAI.chatStream，「停止」要真能把请求断掉（不是把面板藏起来）。 */
        let lv = null, ab = null, pendingNote = '';
        /* 面板还没进入流式（或在等第一片正文）时，把「带了什么 / 没带什么」先写进加载态里 ——
           视频 / 音频被能力或体积挡掉时，用户当场就能看到原因，不用等结果出来才去读一行小字。 */
        const noteInLoading = t => {
          if (!t) return;
          const box = host.querySelector('.pinl');
          if (!box) return;
          let el = box.querySelector('.pinl-note');
          if (!el) {
            el = document.createElement('div');
            el.className = 'pinl-note';
            box.appendChild(el);
          }
          el.textContent = t;
        };
        const push = (piece, kind) => {
          if (!lv) {
            ab = new AbortController();
            lv = self.live(host, { title: 'AI 正在写…', onStop: () => ab.abort() });
            /* 首片正文到达才建面板：在那之前准备好的「随附素材」说明先攒着，
               面板一出现就补上（「已附带：视频…」/「没带：…」都要当场看得见）。 */
            if (pendingNote) lv.note(pendingNote);
          }
          lv.push(piece, kind);
        };
        const ctl = {
          push,
          /* 调用方在 prep 之后把「带了什么 / 没带什么」交上来 —— 这条以前只在最后的结果面板里出现，
             跑的那十几秒里用户完全不知道视频 / 音频有没有真发出去。 */
          note: t => {
            pendingNote = String(t || '');
            if (lv) lv.note(pendingNote); else noteInLoading(pendingNote);
          },
          get signal() { return ab && ab.signal; },
        };
        let r;
        try {
          r = await o.run(answers || '', ctl);
        } catch (e) {
          const msg = errText(e);
          if (ab && ab.signal.aborted) {
            self.clear(host);
            if (o.onStatus) o.onStatus('已停下，原文没动', false);
            return null;
          }
          if (lv) { lv.fail(msg); return null; }   // 写出来的字留着，原因补在顶上
          self.clear(host);
          if (o.onStatus) o.onStatus('润色失败：' + msg, true);
          return null;
        }
        const next = (r && typeof r === 'object') ? r : { after: r };
        const note = [o.note, next.note, answers ? '已按你的回答润色' : (noAskNote || '')].filter(Boolean).join(' · ');
        const el = self.show(host, {
          after: next.after, note, before: o.before, applyLabel: o.applyLabel,
          reference: next.reference, referenceLabel: o.referenceLabel || '对照稿',
          onEdit: o.onEdit, onApply: o.onApply,
          /* 「重新润色」用同一份回答重跑；问答在前面（「改回答」按钮），所以不会把回答问丢。
             ctl 也一并递给页面：它拿 ctl.push 就能把这一轮边收边灌进结果框，
             不递的话页面只能退回一次性 chat（等十几秒再整块蹦出来）。 */
          onRetry: async ctl => o.run(answers || '', ctl),
          /* 「改回答」重画**同一批问题**（已选的答案带回去），不重新问一遍模型 ——
             再问一次模型多半会直接回润色结果，问题就丢了。 */
          onReask: questions.length ? () => renderAsk() : null,
          /* 「按这句再改」：把这一轮的**回答**一并交给页面（第 4 个参数），
             否则页面只能自己记住用户点过哪些候选 —— 那一笔账在这里现成。 */
          onFollow: o.onFollow ? (askText, current, ctl) => o.onFollow(askText, current, ctl, { answers: answers || '' }) : null,
          talk: o.talk, followPlaceholder: o.followPlaceholder,
        });
        if (o.onStatus) o.onStatus('', false);
        return el;
      };
      const renderAsk = () => self.ask(host, {
        title: o.askTitle, intro: o.askIntro, questions,
        state: lastState,
        onChange: st => { lastState = st; },
        onSubmit: t => run2(t, ''),
        onSkip: () => run2('', ''),
      });
      if (!questions.length) return run2('', asked ? '这次没能反问，直接润色' : '');
      return renderAsk();
    },
  };
})();
