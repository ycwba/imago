/* ============================================================================
   表单族公共件 —— 就地润色 / 润色审阅 / 页内确认 / 通用弹窗 / 提示词表单
   ---------------------------------------------------------------------------
   从 ui.js 切出（一个文件里十几个 `window.<Name>` 面挤在一起）。
   这里只放「弹窗与表单」这一族（含日期选择弹层 DatePicker）；调用点仍是 window.InlinePolish / PromptReview /
   Confirm / UiDialog / PromptForm，一个都没改。每个面仍是自己的 IIFE，彼此只经
   window 面调用；共享的转义与图标仍读 ui.js 的 window.esc / window.icon。
   加载顺序：ui.js → forms.js（见 shell.html），两者都排在页面模块之前。
   ========================================================================== */
/* ---------- 重画弹窗正文时把视口放回去 ----------
   弹窗正文（.pr-body）自己会滚；整片重画它（重新规划 / 正在润色… / 换一版）会让那一栏的
   滚动位被浏览器夹回上限（=0）—— 用户看着就是「点一颗按钮，视角跳回最上面」。
   公共件 Wb.viewport.keep 是唯一实现（在 web/ui/workbench.js，按锚点还视口）；
   这一份文件比 workbench.js 先加载，所以取的时候要判它有没有到位 ——
   没到位就照原样做，**不在这里自己写第二份**。 */
function keepBodyScroll(el, fn) {
  /* InlinePolish.clear 收场时会把宿主藏掉（它自己的面板要收起来）。过程弹窗的正文格
     在流式结束后接着要给审阅画清单，所以每次落笔前先把宿主亮回来。 */
  if (el) el.hidden = false;
  if (window.Wb && Wb.viewport && Wb.viewport.keep) return Wb.viewport.keep(el, fn);
  return fn();
}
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
          <button type="button" class="pri" data-act="apply">${window.esc(o.applyLabel || '替换原提示词')}</button>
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
          <button type="button" class="pri" data-act="go">${window.esc(o.submitLabel || '按回答继续润色')}</button>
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

/* ============================================================================
   CfgStrip —— 「型号与配置」那一条的画法 / 接线 / 重画，全站只有这一份。
   拆分镜审阅弹窗与「生成全部分镜」范围弹窗都调它；它自己不认识型号目录、也不认识任何
   配置键 —— 画什么 / 写哪儿全问调用方递的适配器 A：
     A.catalog / A.fields(row) / A.advDecls(row) / A.advHTML(row)
     A.start(row) / A.setModel(row,key) / A.setParam(row,key,value)
     A.readAdv(row,root) / A.toggleTopBool(row,key)
   opt: { u, model:false 不画型号, sparse:true 空值=不统一 }。
   hooks: { touch(), changed(kind,key), repaint(), note(text,bad) }。
   ========================================================================== */
window.CfgStrip = (function () {
  const modelKeyOf = (row, A) => {
    const c = (row && (row.cfg || row.base)) || null;
    if (!c) return '';
    if (c.modelKey) return c.modelKey;
    const mid = String(c.model || '');
    if (!mid) return '';
    const bare = mid.slice(mid.lastIndexOf('/') + 1);
    const hit = A && A.catalog && A.catalog.byId ? A.catalog.byId.get(bare) : null;
    return hit ? hit.key : mid;
  };
  function cfgStripHTML(row, A, opt) {
    if (!A) return '';
    const o = opt || {}, id = o.u === undefined ? (row && row.u) : o.u;
    const sparse = !!o.sparse;
    const modelOpts = (() => {
      const cat = A.catalog || { list: [] };
      const cur = modelKeyOf(row, A);
      const groups = new Map();
      (cat.list || []).forEach(e => {
        const g = groups.get(e.providerName) || [];
        g.push(e); groups.set(e.providerName, g);
      });
      /* 「按程序默认」只在还没选过型号的行上给：已经定了型号的行摆一个空选项，
         选了它又回落到底稿上那个型号，看着像点了没反应。批量顶部把空值当「不统一」。 */
      let out = cur ? '' : '<option value="">' + (sparse ? '（不统一）' : '（按程序默认）') + '</option>';
      let hit = !cur;
      groups.forEach((list, name) => {
        out += '<optgroup label="' + window.esc(name) + '">' + list.map(e => {
          if (e.key === cur) hit = true;
          return '<option value="' + window.esc(e.key) + '"' + (e.key === cur ? ' selected' : '') + '>'
            + window.esc(e.name) + '</option>';
        }).join('') + '</optgroup>';
      });
      if (!hit && cur) out += '<option value="' + window.esc(cur) + '" selected>' + window.esc(cur) + '（当前）</option>';
      return out;
    })();
    const flds = ((A.fields && A.fields(row)) || []).filter(f => f && f.draw !== false);
    const cells = flds.map(f => {
      const val = f.value === undefined || f.value === null ? '' : String(f.value);
      const head = '<span class="bcfg-i"><i>' + window.esc(f.label) + '</i>';
      if (f.kind === 'int' || f.kind === 'number') {
        return head + '<input class="ui-inp bcfg-in" type="number" step="'
          + (f.kind === 'int' ? '1' : 'any') + '" data-cfg="' + window.esc(f.key) + '" data-u="' + window.esc(id)
          + '" value="' + window.esc(val) + '"'
          + (f.min !== undefined && Number.isFinite(Number(f.min)) ? ' min="' + f.min + '"' : '')
          + (f.max !== undefined && Number.isFinite(Number(f.max)) ? ' max="' + f.max + '"' : '')
          + '></span>';
      }
      return head + '<select class="bcfg-sel" data-native data-cfg="' + window.esc(f.key)
        + '" data-u="' + window.esc(id) + '">'
        + (sparse ? '<option value=""' + (val === '' ? ' selected' : '') + '>不统一</option>' : '')
        + (f.list || []).map(v => '<option value="' + window.esc(v) + '"'
          + (String(v) === val ? ' selected' : '') + '>' + window.esc(v) + '</option>').join('')
        + '</select></span>';
    }).join('');
    const adv = (A.advDecls && A.advDecls(row)) || { count: 0 };
    const advBtn = adv.count
      ? '<button type="button" class="chip sm bcfg-adv" data-adv="' + window.esc(id) + '">高级 (' + adv.count + ')</button>' : '';
    const advBox = adv.count
      ? '<div class="bcfg-advbox" data-advbox="' + window.esc(id) + '" hidden>'
        + ((A.advHTML && A.advHTML(row)) || '') + '</div>' : '';
    const modelCell = o.model === false ? ''
      : '<span class="bcfg-i bcfg-m"><i>型号</i><select class="bcfg-sel bcfg-model" data-native'
        + ' data-model="' + window.esc(id) + '">' + modelOpts + '</select></span>';
    return '<div class="bcfg-row">' + modelCell + cells + advBtn + '</div>' + advBox;
  }
  function bindCfgStrip(box, row, A, hooks) {
    if (!box || !A) return;
    const h = hooks || {}, touch = () => { if (h.touch) h.touch(); };
    const changed = (kind, key) => { if (h.changed) h.changed(kind, key); };
    const sel = box.querySelector('.bcfg-model');
    if (sel) sel.onchange = () => {
      touch();
      if (A.setModel) A.setModel(row, sel.value);
      changed('model');
      if (h.repaint) h.repaint();
    };
    box.querySelectorAll('[data-cfg]').forEach(el => {
      /* 一律在 change 上落值：数值格打一半（空串 / 只有负号）不该被当成一个取值。 */
      el.onchange = () => { touch(); if (A.setParam) A.setParam(row, el.dataset.cfg, el.value); changed('param', el.dataset.cfg); };
    });
    const advBtn = box.querySelector('.bcfg-adv'), advBox = box.querySelector('.bcfg-advbox');
    if (!advBtn || !advBox) return;
    advBtn.onclick = () => { advBox.hidden = !advBox.hidden; advBtn.classList.toggle('on', !advBox.hidden); };
    const syncAdv = () => {
      touch();
      if (A.readAdv) {
        const got = A.readAdv(row, advBox);
        if (got && row.cfg) {
          row.cfg.adv = { bools: got.bools || {}, topBools: got.topBools || {}, shape: got.shape || {} };
          if (got.bad && got.bad.length && h.note) h.note(got.bad.join('、'), true);
        }
      }
      changed('adv');
    };
    advBox.querySelectorAll('[data-bool],[data-sf]').forEach(el => { el.onchange = syncAdv; });
    advBox.querySelectorAll('[data-tb]').forEach(btn => {
      btn.onclick = () => {
        touch();
        if (A.toggleTopBool) A.toggleTopBool(row, btn.getAttribute('data-tb'));
        changed('adv');
        if (h.repaint) h.repaint();
      };
    });
  }
  function paint(box, row, A, hooks, opt) {
    if (!box) return;
    const wasOpen = (() => {
      const b = box.querySelector('.bcfg-advbox');
      return !!(b && !b.hidden);
    })();
    box.innerHTML = cfgStripHTML(row, A, opt);
    if (wasOpen) {
      const b = box.querySelector('.bcfg-advbox');
      if (b) b.hidden = false;
      const btn = box.querySelector('.bcfg-adv');
      if (btn) btn.classList.add('on');
    }
    bindCfgStrip(box, row, A, hooks);
  }
  return { html: cfgStripHTML, bind: bindCfgStrip, paint: paint, modelKeyOf: modelKeyOf };
})();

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

/* ============================================================================
   PromptForm —— 通用表单弹窗（剧本分镜 / 新建素材 共用）
   const v = await PromptForm.open({
     title, sub, okLabel,
     fields: [{ key, label, type:'textarea'|'text'|'number'|'select'|'pic'|'pics', value, placeholder, hint,
                options:[{v,t}], hidden:true, required:true }],
     // `pic` 单图：值是图片地址，挑图动作在字段定义的 pick(api) 里（api.set(key,{value:地址}) 换图）。
     // `pics` 多图：值是 [{label,src},…] 数组（隐藏 input 存 JSON），pick(api) 里追加后调
     //   api.set(key, 数组) 就地重画缩略行；values() / 确定交回的都是数组。
     // required：这一栏留空就拦住「确定」并在下方说一句。不拦的话关窗本身就是回执，
     //   用户以为存好了、实际拿到一个空标题。单行输入框按 Enter 等于点「确定」（textarea 不管 Enter，它是换行）。
     // 要在弹窗里做「选了这一项，别几项跟着改口」才传 onChange —— 公共层不认识具体语义，
     // 它只交出三个口子：读现在的值、改某一行的文字（标签 / 占位 / 说明）、藏一整行。
     // api 见下面的 parts 那一段；重画整张表单是不给的（那会把用户刚打的字清掉）。
     onChange(key, api) {},
   });   // 取消返回 null；带 hidden 的那一行不会出现在返回值里
   ========================================================================== */
(function () {
  window.PromptForm = {
    open(o) {
      return new Promise(resolve => {
        /* 同一时刻只留一张：不清理的话连点两次「拆分镜」会叠出两张 #pfDlg，
           界面里能同时看到两层，getElementById 只拿得到第一张。 */
        document.querySelectorAll('dialog#pfDlg').forEach(d => window.DialogSettle.settle(d, d.__dialogCancel));
        const dlg = document.createElement('dialog');
        dlg.id = 'pfDlg';
        dlg.className = 'ui-dlg' + (o.size === 'workflow' ? ' ui-dlg-workflow' : '');
        /* 开窗前记下触发它的那个节点：关掉之后还给它的焦点（见下面 done）。
           必须在这里记 —— 关窗那一刻 activeElement 已经是弹窗里的按钮了。 */
        const pfOpener = document.activeElement;
        /* 图片那一栏的缩略图（`type:'pic'`）：有值就画图，没值画一句「还没有图」。 */
        const pfPicHTML = v => (v
          ? '<img src="' + window.esc(window.Api && Api.mediaSrc ? Api.mediaSrc(v) : v) + '" alt="">'
          : '<span class="none">还没有图</span>');
        /* 多图栏（`type:'pics'`）：值是 [{label,src,kind},…] 数组，隐藏 input 里存它的 JSON 字符串 ——
           取数口子照旧读 .value，这里只多一道解析（坏 JSON / 缺 src 的条目丢弃，按空数组算）。
           kind 缺省按 image 画（老调用方没带 kind 的条目不受影响）。 */
        const pfPicsVal = s => {
          try { const a = JSON.parse(s); return Array.isArray(a) ? a.filter(x => x && x.src) : []; }
          catch (e) { return []; }
        };
        const pfKindOf = p => (p && (p.kind === 'video' || p.kind === 'audio')) ? p.kind : 'image';
        const pfPicsHTML = arr => ((arr || []).map((p, i) => (p && p.src
          ? `<span class="pf-picit${pfKindOf(p) !== 'image' ? ' av' : ''}" data-picview="${i}"
              title="${window.esc(p.label || '')}（点开预览）">`
            + (pfKindOf(p) === 'video'
              ? `<span class="av">${icon('film', 16)}<i>视频</i></span>`
              : pfKindOf(p) === 'audio'
                ? `<span class="av">${icon('mic', 16)}<i>音频</i></span>`
                : `<img src="${window.esc(p.src)}" alt="">`)
            + `<button type="button" class="pf-picrm" data-picrm="${i}" title="摘掉这份">${icon('close', 10)}</button></span>`
          : '')).join('') || '<span class="none">还没有素材</span>');
        /* 剪贴板里的图 → dataURL：粘贴走这一份。公共层不压缩、不认资产库，
           原样读字节 —— 与挑图那一路「取消 = 不动」同一立场，读不出来就当没贴。 */
        const pfBlobURL = file => new Promise(res => {
          const r = new FileReader();
          r.onload = () => res(String(r.result || ''));
          r.onerror = () => res('');
          r.readAsDataURL(file);
        });
        const fields = o.fields || [];
        /* 图片那一栏（type:'pic'）的动作由调用方给（见下面 data-picpick 的接线）：
           公共层不认识资产库 / 我的收藏 / 本地上传，也不该认识。 */
        const picOf = {};
        dlg.innerHTML = `<div class="pf-head"><b>${window.esc(o.title || '输入')}</b>${o.sub ? `<div class="sub">${window.esc(o.sub)}</div>` : ''}</div>
          <div class="pf-body">${fields.map((f, i) => {
            const id = 'pf_' + i;
            let ctl;
            if (f.type === 'textarea') ctl = `<textarea id="${id}" placeholder="${window.esc(f.placeholder || '')}">${window.esc(f.value || '')}</textarea>`;
            else if (f.type === 'select') ctl = `<select id="${id}">${(f.options || []).map(x => `<option value="${window.esc(x.v)}"${String(x.v) === String(f.value) ? ' selected' : ''}>${window.esc(x.t)}</option>`).join('')}</select>`;
            else if (f.type === 'pic') {
              /* 值存在一个 hidden input 里 —— `values()` 照旧读 `.value`，取数口子不必为它开特例。
                 缩略图与那颗按钮摆在一起，选完由 `api.set(key, {value})` 换图（见 set 里那一段）。 */
              picOf[id] = f;
              ctl = `<input type="hidden" id="${id}" value="${window.esc(f.value || '')}">`
                + `<div class="pf-pic"><span class="pf-pic-t" data-picbox="${id}">${pfPicHTML(f.value)}</span>`
                + `<button type="button" class="ghost mini" data-picpick="${id}">${window.esc(f.pickLabel || '挑一张')}</button></div>`;
            }
            else if (f.type === 'pics') {
              /* 多图版：同样存 hidden input（这次是 JSON 字符串），缩略行可逐张 × 摘；
                 挑图动作仍由调用方的 pick(api) 给，追加完调 `api.set(key, 数组)` 就地重画。 */
              picOf[id] = f;
              const arr0 = Array.isArray(f.value) ? f.value.filter(x => x && x.src) : pfPicsVal(f.value || '');
              ctl = `<input type="hidden" id="${id}" value="${window.esc(JSON.stringify(arr0))}">`
                + `<div class="pf-pics"><span class="pf-pics-t" data-picsbox="${id}">${pfPicsHTML(arr0)}</span>`
                + `<button type="button" class="ghost mini" data-picpick="${id}">${window.esc(f.pickLabel || '挑图')}</button></div>`;
            }
            /* 勾选框：字包在 label 里（点字即勾），值是「勾没勾」而不是一段文字。 */
            else if (f.type === 'checkbox') ctl = `<label class="pf-check-l"><input id="${id}" type="checkbox"${f.value ? ' checked' : ''}><span>${window.esc(f.label || '')}</span></label>`;
            else ctl = `<input id="${id}" type="${f.type || 'text'}" value="${window.esc(f.value == null ? '' : String(f.value))}" placeholder="${window.esc(f.placeholder || '')}">`;
            /* 勾选框那一行的字已经在 label 里 —— 外层那条标题不再画（否则字重复）。 */
            const lab = f.type === 'checkbox' ? '' : `<label for="${id}">${window.esc(f.label || '')}</label>`;
            return `<div class="pf-field${f.type === 'checkbox' ? ' pf-check' : ''}"${f.hidden ? ' hidden' : ''} data-key="${window.esc(f.key)}"${f.required ? ' data-required="1"' : ''}>${lab}${ctl}${f.hint != null ? `<div class="hint">${window.esc(f.hint)}</div>` : ''}</div>`;
          }).join('')}</div>
          <div class="pf-foot"><span class="sp"></span>
            <button type="button" class="ghost" id="pfCancel">取消</button><button type="button" class="pri" id="pfOk">${window.esc(o.okLabel || '确定')}</button></div>`;
        document.body.appendChild(dlg);
        dlg.showModal();
        /* select 字段也过公共下拉组件（原生留在 DOM 里当数据源，读取仍走 .value） */
        if (window.Dropdowns) Dropdowns.build(dlg);
        /* 「某一项变了要让别的项跟着改口」的那三个口子（`onChange`）。
           为什么不给页面一份重画整张表单的能力：重画会把用户刚打进去的字清掉。
           所以这里只交出**改文字 / 改取值 / 藏一整行**三样，哪一类给哪几句话是页面自己的语义，
           公共层不认识「角色」与「场景」。`hint != null` 才画那一行 —— 页面想「先留空、等选了再填」
           就传 `hint: ''`，不然没有节点可填。 */
        const parts = {};
        dlg.querySelectorAll('.pf-field').forEach(el => {
          /* 勾选框那一行的 label 包着输入框本体（点字即勾）—— 它不是「这一行的标题」：
             set() 改标题会把输入框一起冲掉，所以这一格留 null。 */
          parts[el.dataset.key] = { row: el, ctl: el.querySelector('textarea,input,select'),
            lab: el.querySelector('input[type="checkbox"]') ? null : el.querySelector('label'),
            hint: el.querySelector('.hint') };
        });
        const api = {
          values() {
            const out = {};
            for (const k of Object.keys(parts)) {
              const c = parts[k].ctl;
              if (!c) continue;
              const pf = picOf[c.id];
              /* 勾选框读的是勾没勾（.checked）—— .value 是那个 value 属性，与勾没勾无关。 */
              if (c.type === 'checkbox') { out[k] = c.checked ? '1' : ''; continue; }
              out[k] = (pf && pf.type === 'pics') ? pfPicsVal(c.value) : String(c.value).trim();
            }
            return out;
          },
          set(key, patch) {
            const p = parts[key];
            if (!p || !patch) return;
            /* 多图栏的简写：set(key, [{label,src},…]) 直接给数组，等价 {value: 数组} */
            const v = Array.isArray(patch) ? { value: patch } : patch;
            if ('label' in v && p.lab) p.lab.textContent = v.label;
            if ('placeholder' in v && p.ctl) p.ctl.placeholder = v.placeholder || '';
            if ('hint' in v && p.hint) p.hint.textContent = v.hint;
            if ('value' in v && p.ctl) {
              const pf = picOf[p.ctl.id];
              /* 勾选框的值是「勾没勾」：写 .checked，不动 .value。 */
              if (p.ctl.type === 'checkbox') {
                p.ctl.checked = !!v.value;
              } else if (pf && pf.type === 'pics') {
                const arr = (Array.isArray(v.value) ? v.value : []).filter(x => x && x.src);
                p.ctl.value = JSON.stringify(arr);
                const box = dlg.querySelector('[data-picsbox="' + p.ctl.id + '"]');
                if (box) box.innerHTML = pfPicsHTML(arr);
                return;
              } else {
                p.ctl.value = v.value == null ? '' : String(v.value);
                /* 程序化改完 select 必须通知公共下拉：浮层那份列表是 build 那一刻的快照，
                   不 sync 就是按钮上写着 A、真实选中的是 B（与「填完 options 要 sync」同一条）。 */
                if (p.ctl.tagName === 'SELECT' && window.Dropdowns) Dropdowns.sync(p.ctl);
                /* 图片那一栏：值变了要把缩略图一起换掉（隐藏 input 自己不会画） */
                const box = dlg.querySelector('[data-picbox="' + p.ctl.id + '"]');
                if (box) box.innerHTML = pfPicHTML(p.ctl.value);
              }
            }
            if ('hidden' in v) p.row.hidden = !!v.hidden;
          },
        };
        /* 图片那一栏那颗「挑一张」：动作完全由调用方给（公共层不认识资产库 / 收藏 / 本地上传）。
           没给 pick 的就把按钮藏掉 —— 摆一颗点了什么都不发生的按钮比不摆更糟。 */
        dlg.querySelectorAll('[data-picpick]').forEach(btn => {
          const f = picOf[btn.dataset.picpick];
          if (!f || typeof f.pick !== 'function') { btn.hidden = true; return; }
          btn.onclick = async () => {
            try { await f.pick(api); } catch (e) { Toast.err('选图失败：' + errText(e)); }
          };
        });
        /* 多图栏缩略上的 ×：从数组里摘掉那一张再 set 回去 —— 隐藏值与缩略行一起就地更新。
           点缩略本身 = 预览（公共灯箱，`view` 由调用方给；没给就不接，别摆一颗死按钮）。 */
        dlg.addEventListener('click', e => {
          const v = e.target.closest('[data-picview]');
          if (v && !e.target.closest('[data-picrm]')) {
            const box = v.closest('[data-picsbox]');
            const pf = box && picOf[box.dataset.picsbox];
            if (pf && pf.type === 'pics' && typeof pf.view === 'function') {
              const row = v.closest('.pf-field');
              const p = row && parts[row.dataset.key];
              const arr = p && p.ctl ? pfPicsVal(p.ctl.value) : [];
              const item = arr[+v.dataset.picview];
              if (item) { try { pf.view(item, arr); } catch (err) { /* 预览失败不打断输入 */ } }
              return;
            }
          }
          const b = e.target.closest('[data-picrm]');
          if (!b) return;
          const box = b.closest('[data-picsbox]');
          const pf = box && picOf[box.dataset.picsbox];
          if (!pf || pf.type !== 'pics') return;
          const row = b.closest('.pf-field');
          const p = row && parts[row.dataset.key];
          if (!p || !p.ctl) return;
          const arr = pfPicsVal(p.ctl.value);
          arr.splice(+b.dataset.picrm, 1);
          api.set(row.dataset.key, arr);
        });
        const pfKindOfFile = f => /^video\//.test(f && f.type) || /\.(mp4|mov|webm|m4v)$/i.test((f && f.name) || '') ? 'video'
          : /^audio\//.test(f && f.type) || /\.(mp3|wav|m4a|ogg|oga|flac|aac)$/i.test((f && f.name) || '') ? 'audio' : 'image';
        const PF_KIND_ZH = { image: '图片', video: '视频', audio: '音频' };
        const pfKindsOf = pf => (Array.isArray(pf.kinds) && pf.kinds.length) ? pf.kinds : ['image'];
        const picsFilesOf = (dt, pf) => {
          const kinds = new Set(pfKindsOf(pf));
          const takes = f => f && kinds.has(pfKindOfFile(f));
          const out = [];
          if (dt && dt.items && dt.items.length) {
            for (const it of dt.items) {
              if (it.kind === 'file') {
                const f = it.getAsFile();
                if (takes(f)) out.push(f);
              }
            }
          }
          if (!out.length && dt && dt.files && dt.files.length) {
            for (const f of dt.files) if (takes(f)) out.push(f);
          }
          return out;
        };
        const addPicsFiles = async (key, files) => {
          const pf = picOf[parts[key].ctl.id] || {};
          const toSrc = typeof pf.onFile === 'function' ? pf.onFile : pfBlobURL;
          const arr = pfPicsVal(parts[key].ctl.value);
          let added = 0, fail = 0;
          for (const f of files) {
            try {
              const r = await toSrc(f);
              if (!r) { fail++; continue; }
              const it = typeof r === 'string'
                ? { kind: pfKindOfFile(f), label: '粘贴的' + (PF_KIND_ZH[pfKindOfFile(f)] || '素材'), src: r }
                : r;
              arr.push(it); added++;
            } catch (e) { fail++; }
          }
          if (fail) Toast.warn(fail + ' 份素材读不出来，没带上');
          if (!added) return;
          api.set(key, arr);
          if (!fail) Toast.status('已贴入 ' + added + ' 份素材', 'ok');
        };
        const firstPicsKey = () => Object.keys(parts).find(k => {
          const c = parts[k].ctl, pf = c && picOf[c.id];
          return pf && pf.type === 'pics';
        });
        dlg.addEventListener('paste', e => {
          const key = firstPicsKey();
          if (!key) return;
          const pf = picOf[parts[key].ctl.id] || {};
          const files = picsFilesOf(e.clipboardData, pf);
          if (!files.length) return;
          e.preventDefault();
          addPicsFiles(key, files).catch(err => {
            Toast.err('贴入失败：' + errText(err));
          });
        });
        /* 拖图进弹窗与粘贴同一副落点：dragover 必须拦默认（否则 drop 不触发），
           缩略行当场亮描边告诉用户「松手就落这里」；拖走的没有图就还原。 */
        const hotBox = () => {
          const key = firstPicsKey();
          return key ? dlg.querySelector('[data-picsbox="' + parts[key].ctl.id + '"]') : null;
        };
        dlg.addEventListener('dragover', e => {
          const dt = e.dataTransfer;
          if (!dt || !Array.from(dt.types || []).includes('Files')) return;
          if (!firstPicsKey()) return;
          e.preventDefault();
          if (dt.dropEffect != null) dt.dropEffect = 'copy';
          const box = hotBox();
          if (box) box.classList.add('hot');
        });
        dlg.addEventListener('dragleave', e => {
          if (e.target && e.target.nodeType === 1 && e.target.closest && e.target.closest('.pf-pics-t')) {
            const box = hotBox(); if (box) box.classList.remove('hot');
          }
        });
        dlg.addEventListener('drop', e => {
          const box = hotBox(); if (box) box.classList.remove('hot');
          const key = firstPicsKey();
          if (!key) return;
          const pf = picOf[parts[key].ctl.id] || {};
          const files = picsFilesOf(e.dataTransfer, pf);
          if (!files.length) return;
          e.preventDefault(); e.stopPropagation();   // 表单自己收下这张图，别冒泡给外壳助手
          addPicsFiles(key, files).catch(err => {
            Toast.err('拖入失败：' + errText(err));
          });
        });
        dlg.addEventListener('dragend', () => { const box = hotBox(); if (box) box.classList.remove('hot'); });
        if (typeof o.onChange === 'function') {
          for (const k of Object.keys(parts)) {
            const c = parts[k].ctl;
            if (c) c.addEventListener('change', () => o.onChange(k, api));
          }
          /* 表单刚打开时也走一次：调用方要按**默认值**决定哪几行先露出来
             （例：新建素材时默认类型是角色，「出声」那一行要露；换到道具就收）。
             没有这一下，页面只能把所有行的初值都写死在 fields 里 ——
             而初值里那些「这一行该不该露」是互相依赖的（露/收要看别的行现在是什么值），
             写死就会出现「默认是道具却摆着出图勾选框」这种界面与行为不一致。 */
          try { o.onChange(String(Object.keys(parts)[0] || ''), api); } catch (e) {}
        }
        const done = out => {
          if (dlg.__dialogSettle && !dlg.__dialogClosing) {
            dlg.__dialogClosing = true;
            try { if (dlg.__dialogSettle(out)) return; } finally { dlg.__dialogClosing = false; }
          }
          try { dlg.close(); } catch {} dlg.remove();
          if (pfOpener && pfOpener.isConnected && typeof pfOpener.focus === 'function') { try { if (window.focusQuiet) window.focusQuiet(pfOpener); else pfOpener.focus(); } catch {} }
          resolve(out);
        };
        window.DialogSettle.arm(dlg, null, v => done(v));
        dlg.querySelector('#pfCancel').onclick = () => done(null);
        dlg.addEventListener('cancel', e => { e.preventDefault(); done(null); });
        /* 必填行留空不许「静默关闭」：关窗本身就是回执，用户以为存了，实际拿到的是一个空标题。
           藏起来的行不算必填（与下面取值同一条判据）：这一栏此刻不该存在，就不该拦着确定。 */
        dlg.querySelector('#pfOk').onclick = () => {
          const out = {};
          const miss = [];
          dlg.querySelectorAll('.pf-field').forEach(el => {
            /* 藏起来的行不算「填了」：这一类没有这一栏时，交回页面的就该是没有这一栏。
               留着它会把上一次切换时那个 select 的取值一起递出去（页面据此写字段就写错了）。 */
            if (el.hidden) return;
            const k = el.dataset.key, ctl = el.querySelector('textarea,input,select');
            const pf = picOf[ctl.id];
            /* 勾选框读 .checked（.value 是那个 value 属性，与勾没勾无关）。 */
            out[k] = ctl.type === 'checkbox' ? (ctl.checked ? '1' : '')
              : (pf && pf.type === 'pics') ? pfPicsVal(ctl.value) : ctl.value.trim();
            if (el.dataset.required && !out[k]) {
              const lab = el.querySelector('label');
              miss.push((lab && lab.textContent) || k);
            }
          });
          if (miss.length) { Toast.warn('先把「' + miss.join('」「') + '」填上'); return; }
          if (o.validate) {
            const err = o.validate(out);
            if (err) { Toast.err(err); return; }
          }
          done(out);
        };
        /* 单行输入框按 Enter = 点确定：这一类弹窗就一栏「标题」，不提交的话用户打完字只能去摸鼠标。
           textarea 不接管（Enter 是换行），隐藏的值（pic 那一栏）与勾选类也不算输入焦点。
           `isComposing` 必须判：中文输入法里 Enter 是「把候选字落进输入框」，不是「提交」。 */
        dlg.addEventListener('keydown', e => {
          if (e.key !== 'Enter' || e.isComposing || e.shiftKey) return;
          const t = e.target;
          if (!t || t.tagName !== 'INPUT') return;
          const ty = String(t.type || 'text').toLowerCase();
          if (ty === 'hidden' || ty === 'checkbox' || ty === 'radio' || ty === 'file' || ty === 'button') return;
          e.preventDefault();
          dlg.querySelector('#pfOk').click();
        });
        const first = dlg.querySelector('textarea,input,select');
        if (first) setTimeout(() => window.focusQuiet(first), 60);
      });
    },
  };
})();

/* ============================================================================
   DatePicker —— 自定义日期选择弹层（替换浏览器原生日历，与全站样式统一）
   用法：DatePicker.open(holderEl, inputEl, { onPick })   holder 需 position:relative
   ========================================================================== */
(function () {
  let openPop = null;
  /* 日历格子的键就是上面那一份 dayKey（同一个文件里两份手拼「年-月-日」，改补零时只会改到一半，
     表现是选了 2026-1-5 而输入框写着 2026-01-05）。dayKey 挂在 window 上，本 IIFE 排在它后面。 */
  const iso = window.dayKey;
  const WEEK = ['一', '二', '三', '四', '五', '六', '日'];

  function close() {
    if (!openPop) return;
    openPop.pop.remove();
    openPop = null;
  }
  document.addEventListener('click', e => {
    if (openPop && !e.target.closest('.dp-pop') && !e.target.closest('.datepick')) close();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });

  function paint() {
    const { pop, input, opts, view } = openPop;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const cur = input.value ? new Date(input.value + 'T00:00:00') : null;
    const first = new Date(view.getFullYear(), view.getMonth(), 1);
    const startIdx = (first.getDay() + 6) % 7;            // 周一为第一列
    const daysInMonth = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
    const prevDays = new Date(view.getFullYear(), view.getMonth(), 0).getDate();
    const cells = [];
    for (let i = startIdx - 1; i >= 0; i--) cells.push({ d: new Date(view.getFullYear(), view.getMonth() - 1, prevDays - i), out: true });
    for (let i = 1; i <= daysInMonth; i++) cells.push({ d: new Date(view.getFullYear(), view.getMonth(), i), out: false });
    while (cells.length % 7 !== 0 || cells.length < 42) {
      const last = cells[cells.length - 1].d;
      cells.push({ d: new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1), out: true });
      if (cells.length >= 42) break;
    }
    pop.innerHTML = `<div class="dp-head">
        <button type="button" class="dp-nav" data-nav="-1" title="上个月">‹</button>
        <b>${view.getFullYear()} 年 ${view.getMonth() + 1} 月</b>
        <button type="button" class="dp-nav" data-nav="1" title="下个月">›</button>
      </div>
      <div class="dp-week">${WEEK.map(w => `<span>${w}</span>`).join('')}</div>
      <div class="dp-grid">${cells.map(c => {
        const t = c.d.getTime();
        const cls = ['dp-day'];
        if (c.out) cls.push('out');
        if (t === today.getTime()) cls.push('today');
        if (cur && iso(c.d) === iso(cur)) cls.push('sel');
        return `<button type="button" class="${cls.join(' ')}" data-d="${iso(c.d)}">${c.d.getDate()}</button>`;
      }).join('')}</div>
      <div class="dp-foot">
        <button type="button" class="ghost mini" data-act="today">今天</button>
        <button type="button" class="ghost mini" data-act="clear">清除</button>
        <span style="flex:1"></span>
        <button type="button" class="ghost mini" data-act="close">关闭</button>
      </div>`;
    pop.querySelectorAll('[data-nav]').forEach(b => b.onclick = e => {
      e.stopPropagation();
      view.setMonth(view.getMonth() + Number(b.dataset.nav));
      paint();
    });
    pop.querySelectorAll('[data-d]').forEach(b => b.onclick = e => {
      e.stopPropagation();
      input.value = b.dataset.d;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      if (opts && opts.onPick) opts.onPick(b.dataset.d);
      close();
    });
    pop.querySelector('[data-act="today"]').onclick = e => {
      e.stopPropagation();
      input.value = iso(new Date());
      input.dispatchEvent(new Event('change', { bubbles: true }));
      if (opts && opts.onPick) opts.onPick(input.value);
      close();
    };
    pop.querySelector('[data-act="clear"]').onclick = e => {
      e.stopPropagation();
      input.value = '';
      input.dispatchEvent(new Event('change', { bubbles: true }));
      if (opts && opts.onPick) opts.onPick('');
      close();
    };
    pop.querySelector('[data-act="close"]').onclick = e => { e.stopPropagation(); close(); };
  }

  window.DatePicker = {
    open(holder, input, opts) {
      if (openPop && openPop.input === input) { close(); return; }
      close();
      const pop = document.createElement('div');
      pop.className = 'dp-pop';
      holder.appendChild(pop);
      const base = input.value ? new Date(input.value + 'T00:00:00') : new Date();
      openPop = { pop, input, opts: opts || {}, view: new Date(base.getFullYear(), base.getMonth(), 1) };
      paint();
    },
    close,
  };
})();

/* ============================================================================
   SplitPlan —— 「把一段描述拆成 N 张图」那一排选项（张数 / 拆分维度 / 自定义）
   ---------------------------------------------------------------------------
   工作台图像栏的「拆分片段生成」与导演台右栏的「按描述生成这一镜的画面」是同一种控制面：
   先挑张数与拆法，再点「开始规划」请文字 AI 出这一批提示词。两处共用这一排形状，
   也共用**拼进用户消息的那两句话的写法**。
   两份契约仍然分开：工作台发 img_split.json（片段名 + 提示词），导演台发 story.json
   （每一张还要给一个 t 秒点，且夹在镜头时长里）—— 所以「自动」那两档的话术按家族各写一句，
   共享的是控制面与那句话的句式，不是输出形状。
     · FAM[家]                    counts / dims（第一档恒是「自动」那个空值）/ id / 话术 / 那颗「开始」按钮的画法
     · SplitPlan.ids(fam)         -> { count, dim, custom, customWrap, go, cancel }
       （那一排外面的壳 —— 工作台的 .pinl、导演台的展开旗子 —— 由调用方自己拿着，件不画）
     · SplitPlan.html(fam, cur)   -> 那一排 .split-opts 的字符串（排布与密度在 ui.css）
         cur = { count, dimKey, custom, busy }：当前值由调用方递进来。导演台右栏每 3 秒整片重画，
         DOM 里存不住选择 —— 谁重画谁负责再给一次（值本身存在调用方那一层）。
     · SplitPlan.read(fam, get)   -> { fam, count, dimKey, custom, dim }（dim = 真正发出去的那一句：
         选「自定义…」时取框里的字）。get 是节点取手，件内一个字都不查 DOM ——
         页面那一层不许出现 document.getElementById，只能交 `id => R[id]` 或 `id => document.getElementById(id)` 进来。
     · SplitPlan.selOf(fam, v)     同一份补全，v 是已经拿在手的 { count, dimKey, custom }
        （导演台那一栏每 3 秒整片重画，值存在它自己的模块变量里，DOM 只是那一排选项的一次画法）
     · SplitPlan.userLines(sel)   -> '\n\n张数：…\n拆分维度：…'（直接接在描述后面）
     · SplitPlan.isCustom(sel)    选的是不是「自定义…」那一档
     · SplitPlan.syncCustom(fam, get, o) 「自定义…」那一格的显隐，并把光标续进那一格（o.focus 由调用方给）
   ========================================================================== */
(function () {
  const CUSTOM = '__custom';
  const FAM = {
    wb: {
      ids: { count: 'splitCount', dim: 'splitDim', custom: 'splitDimCustom',
        customWrap: 'splitDimCustomWrap', go: 'splitGo', cancel: 'splitCancel' },
      counts: ['', '2', '3', '4', '5', '6'],
      dims: ['', '按时间顺序', '按场景变化', '按动作或状态阶段', CUSTOM],
      autoCount: '你按内容复杂度定（2 到 6 张）',
      autoDim: '你选最自然的（时间先后 / 场景变化 / 动作阶段都行，拆法写进每个片段名）',
      customPh: '例：按主角情绪变化',
      acts: () => '<button class="tool acc" type="button" id="splitGo">开始规划</button>'
        + '<button class="tool" type="button" id="splitCancel">取消</button>',
    },
    dir: {
      ids: { count: 'kfSplitCount', dim: 'kfSplitDim', custom: 'kfSplitDimCustom',
        customWrap: 'kfSplitDimCustomWrap', go: 'kfSplitGo' },
      /* 上限 8 与 parseFrames 那一道夹同一条尺子：给到 9 也只会拿到前 8 张，
         下拉里摆一档点得到却永远少一张的选项，不如不摆。 */
      counts: ['', '2', '3', '4', '5', '6', '7', '8'],
      dims: ['', '按时间均匀', '按动作或状态阶段', '按主体或景别变化', CUSTOM],
      autoCount: '你按内容复杂度定（3 到 6 张）',
      autoDim: '你选最自然的（时间均匀 / 动作阶段 / 景别变化都行）',
      customPh: '例：按光线从黄昏到夜里',
      /* 忙态必须画在按钮自己身上：这一栏每 3 秒重画一次，靠代码改 textContent 的那一份
         状态活不过下一次重画（aiBtnHTML 把两句话挂在 data-idle / data-busy 上，重画也认）。 */
      acts: cur => window.aiBtnHTML({ id: 'kfSplitGo', label: '开始规划', busy: '规划中…', busyOn: !!(cur && cur.busy) }),
    },
  };
  function famOf(fam) {
    const f = FAM[fam];
    if (!f) throw new Error('SplitPlan 没有「' + fam + '」这一家');
    return f;
  }
  const optHTML = (list, cur) => list.map(v => '<option value="' + window.esc(v) + '"'
    + (String(cur == null ? '' : cur) === v ? ' selected' : '') + '>'
    + window.esc(v === '' ? '自动' : v === CUSTOM ? '自定义…' : v) + '</option>').join('');

  window.SplitPlan = {
    CUSTOM,
    FAM,
    ids(fam) { return Object.assign({}, famOf(fam).ids); },
    html(fam, cur) {
      const f = famOf(fam), id = f.ids, c = cur || {};
      const customOn = String(c.dimKey || '') === CUSTOM;
      return '<div class="split-opts">'
        + '<label>张数 <select id="' + id.count + '">' + optHTML(f.counts, c.count) + '</select></label>'
        + '<label>拆分维度 <select id="' + id.dim + '">' + optHTML(f.dims, c.dimKey) + '</select></label>'
        + '<label id="' + id.customWrap + '"' + (customOn ? '' : ' hidden') + '>'
        + '<input id="' + id.custom + '" maxlength="60" placeholder="' + window.esc(f.customPh) + '"'
        + ' value="' + window.esc(c.custom || '') + '"></label>'
        + '<span class="sp"></span>' + f.acts(c) + '</div>';
    },
    read(fam, get) {
      const id = famOf(fam).ids;
      const boxVal = k => {
        const n = get(id[k]);
        return String((n && n.value) || '').trim();
      };
      return window.SplitPlan.selOf(fam, { count: boxVal('count'), dimKey: boxVal('dim'), custom: boxVal('custom') });
    },
    selOf(fam, v) {
      const s = v || {};
      const dimKey = String(s.dimKey || '').trim(), custom = String(s.custom || '').trim();
      return { fam, count: String(s.count || '').trim(), dimKey, custom, dim: dimKey === CUSTOM ? custom : dimKey };
    },
    isCustom(sel) { return !!sel && sel.dimKey === CUSTOM; },
    userLines(sel) {
      const f = famOf(sel && sel.fam ? sel.fam : 'wb');
      const s = sel || {};
      return '\n\n张数：' + (s.count ? ('恰好 ' + s.count + ' 张，一张不多一张不少') : f.autoCount)
        + '\n拆分维度：' + (s.dim || f.autoDim);
    },
    syncCustom(fam, get, o) {
      const id = famOf(fam).ids;
      const dim = get(id.dim), wrap = get(id.customWrap), box = get(id.custom);
      const on = !!(dim && dim.value === CUSTOM);
      if (wrap) wrap.hidden = !on;
      if (on && box && o && o.focus) { try { o.focus(box); } catch (e) { /* 光标放进去是顺手，不是这一格能不能用的前提 */ } }
      return on;
    },
  };
})();
