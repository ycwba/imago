/* 工作台公共任务层 · 卡片族：多选/展开/状态牌/动作区/收藏星/卡片列表，门面装配。 */
export function createWbCards(ctx) {
  const { esc, anchorCardFocus, emptyHTML, viewport } = ctx;
  return {
    /* 多选：一份状态 + 一套操作（资产库与工作台共用这一份）。
       勾选框 `.pick`、批量条 `.bulkbar` 是公共样式；这里管的是「哪些条目被勾中了」这一份状态。
       两页的差别只有三处，别的都一样：条目身份（keyOf）、当前这一屏看得见的条目（visible）、
       改完之后怎么重画（onChange）与怎么切多选态（onMode）。 */
    multi(opts) {
      const o = opts || {};
      const keyOf = o.keyOf || (x => String(x));
      const visible = o.visible || (() => []);
      const onChange = o.onChange || (() => {});
      /* 多选态本身归页面（Vue ref / 普通变量都行）：模式 = mode.isOn() / mode.set(v)。
         没给 mode 时这里自己存一份 st.on。 */
      const mode = o.mode || null;
      /* 勾选集合：页面自己有就传进来（它自己的卡片签名要读），不给就这里新建。 */
      const sel = o.sel || new Set();
      /* 收藏这一族（批量收藏 / 批量取消收藏）：**语义由页面给，批量那一圈只有这一份**。
         三页都要这两颗动作，但「哪些条目算同一条」「怎么算已收藏」三页不一样
         （资产库按产物号、工作台按任务产物、收藏页按收藏项自己的键）→ 页面给：
         fav: { can, isOn, add, remove }。 */
      const favCfg = o.fav || null;
      const st = { on: false };
      const api = {
        st, sel,
        get on() { return mode ? !!mode.isOn() : st.on; },
        has(it) { return sel.has(keyOf(it)); },
        setMode(v) {
          const on = !!v;
          if (!on) sel.clear();
          if (mode) mode.set(on); else st.on = on;
          onChange();
        },
        toggle(it, on) {
          const k = keyOf(it);
          if (on === undefined) on = !sel.has(k);
          if (on) sel.add(k); else sel.delete(k);
          onChange();
        },
        selected() { return visible().filter(it => sel.has(keyOf(it))); },
        /* 「全选」按下去到底做什么，取决于当前这一屏是不是已经全选了 —— 判据只写这一处，
           按钮文案与点击行为都读它。 */
        allOn(list) { const l = list || visible(); return l.length > 0 && l.every(it => sel.has(keyOf(it))); },
        setAll(on) {
          const l = visible();
          if (!l.length) return;
          const cur = api.allOn(l);
          const want = on === undefined ? !cur : !!on;
          l.forEach(it => { if (want) sel.add(keyOf(it)); else sel.delete(keyOf(it)); });
          onChange();
        },
        clear() { sel.clear(); onChange(); },
        /* ---------- 批量收藏：选中那几条里「还没收藏的」收进去，「已收藏的」拿出来 ---------- */
        /* 计数与批量循环只有这一份；页面只给「这一条算不算已收藏 / 怎么收怎么拿」。 */
        favState() {
          if (!favCfg) return { on: 0, off: 0, can: 0 };
          let on = 0, off = 0, can = 0;
          for (const it of api.selected()) {
            if (favCfg.can && !favCfg.can(it)) continue;
            can++;
            if (favCfg.isOn(it)) on++; else off++;
          }
          return { on, off, can };
        },
        /* 收：只收「还能收且还没收藏」的 —— 已经收藏的再收一次没有意义。 */
        favAdd() {
          if (!favCfg) return 0;
          let n = 0;
          for (const it of api.selected()) {
            if (favCfg.can && !favCfg.can(it)) continue;
            if (favCfg.isOn(it)) continue;
            favCfg.add(it); n++;
          }
          onChange();
          return n;
        },
        /* 拿：只拿「已经收藏在收藏里」的。 */
        favRemove() {
          if (!favCfg) return 0;
          let n = 0;
          for (const it of api.selected()) {
            if (!favCfg.isOn(it)) continue;
            favCfg.remove(it); n++;
          }
          onChange();
          return n;
        },
        /* 批量条上那句提示：选中的这些里有多少还没收 / 已经收着（三页同一句）。 */
        favTip() {
          const f = api.favState();
          if (!f.can) return '';
          const bits = [];
          if (f.off) bits.push(f.off + ' 条还没收藏');
          if (f.on) bits.push(f.on + ' 条已收藏');
          return bits.join(' · ');
        },
        /* 批量条那三处读数直接写进页面的 ref：Vue 的那几页（资产库 / 收藏页）接法一样，
         所以这一份收在这里，页面只把自己的 ref 递进来 —— 不各写一份 paintBar。 */
      paintRefs(refs) {
        if (!refs) return;
        this.paintBar({
          count: t => { refs.count.value = t; },
          all: t => { refs.all.value = t; },
          canDown: ok => { refs.canDown.value = !ok; },
          allDisabled: none => { refs.allDisabled.value = none; },
          favAdd: ok => { if (refs.favAddDisabled) refs.favAddDisabled.value = !ok; },
          favRemove: ok => { if (refs.favRemoveDisabled) refs.favRemoveDisabled.value = !ok; },
        });
      },
      /* ---------- 批量条那三处读数（两页同一句）：已选几项 / 全选那颗的文案 / 下载键能不能点。 */
        countText(n) {
          return n === sel.size ? ('已选 ' + sel.size + ' 项')
            : ('已选 ' + sel.size + ' 项（当前筛选下可见 ' + n + ' 项）');
        },
        allText(list) {
          const l = list || visible();
          return api.allOn(l) ? '取消全选' : ('全选当前列表' + (l.length ? '（' + l.length + ' 项）' : ''));
        },
        /* 批量条：两页的批量条长得不一样（资产库是 Vue 绑的，工作台是 DOM 节点），
           写的却是同一件事 —— 页面给一组 setter，判据与文案只有这一份。 */
        paintBar(bar) {
          if (!bar) return;
          if (bar.show) bar.show(api.on);
          if (!api.on) return;
          const items = api.selected();
          bar.count(api.countText(items.length));
          bar.all(api.allText());
          if (bar.canDown) bar.canDown(items.some(o.canDownload));
          if (bar.allDisabled) bar.allDisabled(!visible().length);
          /* 收藏那两颗：能不能点由「选中的这些里还有没有能收 / 能拿的」决定。 */
          if (favCfg) {
            const f = api.favState();
            if (bar.favAdd) bar.favAdd(f.off > 0);
            if (bar.favRemove) bar.favRemove(f.on > 0);
          }
        },
      };
      return api;
    },

    /* ---------- 就地展开（资产库与收藏页共用这一份） ----------
       展开的**行为**（一次只开一条、按钮的字跟着变、Esc 收起、连线落在哪儿）
       与展开的**长相**（`.exp` / `.is-open`，在 ui.css 的公共层）是同一件事的两半 ——
       两页各写一半，早晚会长歪。 */
    expand: {
      /* 打开 / 收起一张卡。
         o: { force: true|false }   不给就切换
         返回：现在是不是开着 */
      open(card, o) {
        if (!card) return false;
        const opt = o || {};
        const want = opt.force === undefined ? !card.classList.contains('is-open') : !!opt.force;
        /* 一次只开一条：同时开几条会把页面拉扯得不像话。
           范围 = 最近的列表容器（页面给 data-kit-scope），没有就整份文档。 */
        const scope = opt.scope || card.closest('[data-kit-scope]') || document;
        scope.querySelectorAll('.is-open').forEach(c => { if (c !== card) this.close(c); });
        card.classList.toggle('is-open', want);
        this.sync(card);
        return want;
      },
      /* 按钮上的字跟着状态走：「展开详情」↔「收起详情」。
         文字装在 .tx 里、chevron 装在 .ic 里，改字与 aria-expanded 都在这一处；
         chevron 的朝向由 aria-expanded 的样式规则翻转。 */
      sync(card) {
        const btn = card && card.querySelector('[data-kit-toggle]');
        if (!btn) return;
        const on = card.classList.contains('is-open') || card.classList.contains('open')
          || card.classList.contains('is-band');
        window.btnText(btn, on ? '收起详情' : '展开详情');
        btn.setAttribute('aria-expanded', String(on));
      },
      close(card) {
        if (!card) return;
        card.classList.remove('is-open');
        this.sync(card);
      },
      closeAll(scope) {
        (scope || document).querySelectorAll('.is-open').forEach(c => this.close(c));
      },
      /* 连线落在哪儿是**量出来的**，不是猜的：量那个格子与带子的矩形，
         把横坐标写进带子上的 CSS 变量（--kit-anchor）。
         换成第 2 列、第 3 列，线也跟着挪。 */
      anchor(band, tile) {
        if (!band || !tile) return;
        const b = band.getBoundingClientRect();
        const t = tile.getBoundingClientRect();
        band.style.setProperty('--kit-anchor', Math.round(t.left - b.left + t.width / 2) + 'px');
      },
    },

    /* ---------- 卡片动作区：三台同一套按钮、同一套顺序 ---------- */
    /* 失败原因那一行**永远画**（没有就空着）：卡片列是一格一格的网格，
       有那一行与没有那一行差两行字的高度，同一屏就会出现高一片矮一片的卡片。
       样式那边把这一格钉成固定两行（ui.css 的 .terr），所以空着与写满占的位置一样。 */
    /* ---------- 任务卡的「状态牌」占位（资产库与工作台共用这一份） ----------
       没有画面的那一格用同一套牌子说话：排队 / 进行中（带进度条）/ 失败（带短因）/
       结果未知（可能已扣费）。以前资产库有这套牌子、工作台自己画一行转圈小字 ——
       同一类任务在两页的底色、结构与信息量都不一样。 */
    plateHTML(o) {
      const it = o || {};
      if (it.kind !== 'task') return '';
      const st = String(it.status || '').toLowerCase();
      const txt = this.stText(it.status);
      const CALMED = ['cancelled', 'canceled', 'expired', 'invalid', 'aborted', 'rejected'];
      if (CALMED.includes(st)) {
        return '<div class="timg"><span class="plate plate--plain"><span class="plate-st">' + esc(txt) + '</span></span></div>';
      }
      if (this.isUncertain(it.status)) {
        return '<div class="timg"><span class="plate plate--unc"><span class="plate-st">' + esc(txt) + '</span>'
          + '<span class="plate-t">可能已扣费</span></span></div>';
      }
      if (this.stBad(it.status)) {
        /* 短因取平台原话的头一截（429 / 内容审核…），完整原话在下面那一行与展开的详情里。 */
        const short = String(it.failMsg || '').replace(/\s+/g, ' ').trim().slice(0, 22);
        return '<div class="timg"><span class="plate plate--fail"><span class="plate-st">' + esc(txt) + '</span>'
          + (short ? '<span class="plate-t">' + esc(short) + '</span>' : '') + '</span></div>';
      }
      if (st === 'queued') {
        return '<div class="timg"><span class="plate plate--plain"><span class="plate-st">' + esc(txt) + '</span></span></div>';
      }
      if (this.stLive(it.status)) {
        return '<div class="timg"><span class="plate plate--live"><span class="plate-st">' + esc(txt) + '</span>'
          + '<span class="plate-bar"><i style="width:' + (Number(it.progress) || 0) + '%"></i></span></span></div>';
      }
      return '';
    },
    /* 卡片内就地播放的那一格（工作台右栏与资产库共用一份）：inline 视频 + 左下角播放钮；
       点画面本体进灯箱（接线归页面）。外观在 ui.css 的 .timg.playable 一族；
       接线是 bindCardPlay。 */
    playableMediaHTML(src, opts = {}) {
      return '<div class="timg playable">' + window.Wb.thumbs.mediaHTML(src, {
        inline: true, videoAttrs: 'playsinline preload=metadata',
        mediaAttrs: 'title="点画面全屏观看"' + (opts.mediaAttrs ? ' ' + opts.mediaAttrs : ''),
      }) + '<button class="tplay" type="button" title="播放 / 暂停">' + icon('play', 22) + '</button></div>';
    },
    /* playableMediaHTML 那一格的接线：左下角那颗在 播放 / 暂停 之间换图标，播放中整颗淡出、
       鼠标移回画面才回来（.playing 归 CSS）。wrap 是 .timg 那一格；音频卡同吃这一份。 */
    bindCardPlay(wrap) {
      const btn = wrap && wrap.querySelector('.tplay');
      const media = wrap && wrap.querySelector('video, audio');
      if (!btn || !media) return;
      const setState = playing => { wrap.classList.toggle('playing', !!playing); btn.innerHTML = icon(playing ? 'pause' : 'play', 22); };
      btn.onclick = e => {
        e.stopPropagation();
        if (media.paused) { const pr = media.play(); if (pr && pr.catch) pr.catch(() => {}); }
        else media.pause();
      };
      ['play', 'pause', 'ended'].forEach(ev => media.addEventListener(ev, () => setState(ev === 'play')));
      setState(false);
    },
    /* ---------- 音频卡缩略图（资产库 / 工作台共用一副） ----------
       音频没有画面，缩略图槽里铺一块 `plate--audio` 牌：格式名（WAV / MP3）+ 时长徽标。
       两页各写一份迟早漂开（工作台那一份是话筒图标深底块，用户点名要跟资产库一致），
       所以画法只有这一份；时长读法也只有 audioDur 一份（见下）。 */
    audioPlateHTML(o) {
      const oo = o || {};
      const dur = Number(oo.duration);
      return '<div class="timg"><span class="plate plate--audio"><span class="plate-st">'
        + esc(String(oo.ext || '').toUpperCase() || '音频') + '</span>'
        + (dur > 0 ? '<span class="plate-t">' + esc((Math.round(dur * 10) / 10) + 's') + '</span>' : '')
        + '</span></div>';
    },
    /* 音频的真实时长：条目字段里常常没有（本机索引 / 平台列表都不记音频时长），
       从媒体元数据现探一次 —— Audio preload=metadata 只拉文件头，本机 /asset/ 几乎瞬时。
       缓存键与缩略图同一份身份（Api.mediaKey，剥签名），探过一次全站都有；
       探到就自动填进 wrap 里那块 `plate--audio`（没有徽标节点就补一个），
       页面不用自己管「探完重画」。探不出（断链 / 超时 10 秒）缓存 0，不再重探。 */
    audioDur: {
      _map: new Map(),
      _jobs: new Map(),
      secondsOf(src) {
        const key = (window.Api && Api.mediaKey) ? Api.mediaKey(src) : String(src || '');
        return this._map.get(key) || 0;
      },
      probe(src, wrap, onGot) {
        const key = (window.Api && Api.mediaKey) ? Api.mediaKey(src) : String(src || '');
        const fillBadge = v => {
          if (!v) return;
          const plate = wrap && wrap.querySelector && wrap.querySelector('.plate--audio');
          if (!plate) return;
          let t = plate.querySelector('.plate-t');
          if (!t) { t = document.createElement('span'); t.className = 'plate-t'; plate.appendChild(t); }
          t.textContent = (Math.round(v * 10) / 10) + 's';
          if (onGot) onGot(v);
        };
        if (this._map.has(key)) { fillBadge(this._map.get(key)); return; }
        if (this._jobs.has(key)) { this._jobs.get(key).then(fillBadge).catch(() => {}); return; }
        const p = new Promise(resolve => {
          const a = document.createElement('audio');
          a.preload = 'metadata';
          let done = false;
          const done1 = v => {
            if (done) return;
            done = true;
            this._map.set(key, v || 0);
            resolve(v || 0);
            try { a.removeAttribute('src'); a.load(); } catch (e) {}
          };
          a.onloadedmetadata = () => done1(Number.isFinite(a.duration) ? Number(a.duration) : 0);
          a.onerror = () => done1(0);
          setTimeout(() => done1(0), 10000);
          a.src = (window.Api && Api.mediaSrc) ? Api.mediaSrc(src) : String(src || '');
        });
        this._jobs.set(key, p.finally(() => this._jobs.delete(key)));
        p.then(fillBadge).catch(() => {});
      },
    },
    /* 双稿提示词的显示口径（唯一一份）：默认显示中文那份，可切另一语言。
       rec 带 prompt 与可选的 promptLang / promptAlt / promptAltLang —— 两边语言各出得来一份
       且不相同时才算双稿（给切换钮）；只有一份（旧任务 / 没润过 / 模型没按两段式来）就原样显示。
       为什么默认中文：对照稿是给人读的那一份，任务卡与详情先让人对着读，要看提交原文再切。 */
    promptViews(rec) {
      const p = String((rec && rec.prompt) || '');
      const alt = String((rec && rec.promptAlt) || '');
      const lang = String((rec && rec.promptLang) || '');
      const altLang = String((rec && rec.promptAltLang) || '');
      const zh = (lang === 'zh' ? p : '') || (altLang === 'zh' ? alt : '');
      const en = (lang === 'en' ? p : '') || (altLang === 'en' ? alt : '');
      const both = !!(zh && en && zh !== en);
      return { zh, en, both, text: both ? zh : (zh || p || alt || ''), other: both ? en : '', otherLabel: '看英文稿' };
    },
    taskHTML(o) {
      const err = String(o.error || '');
      const pv = this.promptViews(o);
      const langBtn = pv.both
        ? '<button type="button" class="ui-linkbtn tlang" data-langsw="1" data-cur="zh" title="在这条提示词的中英文稿之间切换">' + esc(pv.otherLabel) + '</button>'
        : '';
      return o.mediaHTML + '<div class="tmain">'
        + '<div class="card-top"><div class="card-badge">'
        + (o.type ? '<span class="task-kind">' + esc(o.type) + '</span>' : '')
        + '<span class="task-status ' + esc(o.tone || '') + '">' + esc(o.status) + '</span>'
        + (o.badgeHTML || '') + '</div><span class="date">' + esc(o.date) + '</span></div>'
        + '<div class="tprompt" title="' + esc(pv.text) + '"><span class="tp-tx">' + esc(pv.text || '(无提示词)') + '</span>' + langBtn + '</div>'
        + '<div class="terr"' + (err ? ' title="' + esc(err) + '"' : '') + '>' + esc(err) + '</div>'
        + '<div class="meta2" title="' + esc(o.meta) + '">' + esc(o.meta) + '</div>'
        + '<div class="acts">' + o.actionsHTML + '</div>' + o.detailHTML + '</div>';
    },
    /* o = { preview, previewLabel, download, cancel, retry, remove, removeFile, hasMedia }
       标准那一族（详情 / 预览 / 下载 / 取消 / 重试 / 删除）的显隐判据只在这里；
       页面私有动作走 `o.items`（`o.attr` 选事件委托属性）或 `extraHTML` + `extraBind`。
       文字在 .tx、图标在 .ic：换字只走 btnText，换图标只走 iconSet。 */
    actsHTML(t, o = {}) {
      const button = it => '<button type="button" class="ghost card-act'
        + (it.danger ? ' danger' : '') + (it.mini ? ' mini' : '') + (it.primary ? ' card-act-primary' : '')
        + (it.cls ? ' ' + esc(it.cls) : '') + '"'
        + (it.act !== undefined ? ' ' + (o.attr || 'data-a') + '="' + esc(it.act) + '"' : '')
        + Object.entries(it.data || {}).map(([k, v]) => ' data-' + k + '="' + esc(v) + '"').join('')
        /* 窄列里的定高按钮会把长文字截断（ui.css 的 .tx），所以没写 title 的那一颗把整句文字放进 title ——
           截掉的半句只在 hover 时才看得见，没有第二处出处。 */
        + ((it.title || it.label) ? ' title="' + esc(it.title || it.label) + '"' : '')
        + (it.expanded === undefined ? '' : ' aria-expanded="' + !!it.expanded + '"')
        + (it.pressed === undefined ? '' : ' aria-pressed="' + !!it.pressed + '"')
        + (it.busy ? ' data-busy="1" aria-busy="true"' : '')
        + (it.disabled || it.busy ? ' disabled' : '') + '>'
        + (it.icon ? '<span class="ic">' + icon(it.icon, 15) + '</span>' : '')
        + '<span class="tx">' + esc(it.label) + '</span></button>';
      if (o.items) return o.items.map(button).join('') + (o.extraHTML || '');
      const run = this.isRunning(t), failed = this.isFailed(t), unc = this.isUncertain(t);
      const B = [button({ cls: 'dt', icon: 'chevronDown', label: '展开详情', expanded: false, data: { 'kit-toggle': '' } })];
      if (o.afterDetailHTML) B.push(o.afterDetailHTML);
      if (o.preview) B.push(button({ cls: 'pv', icon: 'expand', label: o.previewLabel || '预览' }));
      if ((o.preview || o.hasMedia) && o.download !== false) {
        B.push(button({ cls: 'dl2', icon: 'download', label: '下载', primary: true }));
      }
      if (run && (o.cancel || o.cancelWhy)) {
        B.push(button({ cls: 'cx', icon: 'stop', label: '取消', danger: true, disabled: !o.cancel, title: o.cancelWhy }));
      }
      if ((failed || unc) && o.retry) {
        B.push(button({ cls: 'rt' + (unc ? ' warn' : ''), icon: 'refresh',
          label: o.retryLabel || (unc ? '重发（可能再扣一次费）' : '重试') }));
      }
      if (o.saveLocal) B.push(button({ cls: 'sv', icon: 'download', label: '再存一次本机' }));
      if (o.remove) B.push(button({ cls: 'del', icon: 'trash', label: '删除记录', danger: true }));
      if (o.removeFile) B.push(button({ cls: 'delfile', icon: 'trash', label: '删除文件', danger: true, title: '删除本机文件' }));
      return B.join('') + (o.extraHTML || '');
    },
    /* 给动作区接线。回调都由页面提供，但「取消 / 删除」的确认、报错、按钮忙碌态在这里统一处理 */
    bindActs(el, t, o = {}) {
      const q = s => el.querySelector(s);
      const on = (sel, fn) => { const b = q(sel); if (b) b.onclick = e => { e.stopPropagation(); e.preventDefault(); fn(b); }; };

      /* 双稿切换钮（卡片提示词行）：点一下在中文 / 英文两份之间换。
         停止冒泡 —— .tprompt 整行点开详情是页面自己的监听，换语言不能把详情也拽开。 */
      el.querySelectorAll('.tprompt [data-langsw]').forEach(b => {
        b.onclick = e => {
          e.stopPropagation(); e.preventDefault();
          const v = this.promptViews(t);
          if (!v.both) return;
          const line = b.closest('.tprompt');
          const tx = line && line.querySelector('.tp-tx');
          if (!tx) return;
          const next = b.dataset.cur === 'en' ? 'zh' : 'en';
          tx.textContent = next === 'zh' ? v.zh : v.en;
          line.title = tx.textContent;
          b.dataset.cur = next;
          b.textContent = next === 'zh' ? '看中文稿' : '看英文稿';
        };
      });

      on('.dt', () => o.onDetail && o.onDetail());
      on('.pv', () => o.onPreview && o.onPreview());
      const busy = async (btn, busyText, fn) => {
        const old = btn.innerHTML;
        btn.disabled = true;
        btn.dataset.busy = '1'; btn.setAttribute('aria-busy', 'true');
        window.btnText(btn, busyText);
        try { await fn(); }
        catch (e) { window.Toast.err(errText(e)); }
        finally {
          btn.disabled = false; btn.innerHTML = old;
          delete btn.dataset.busy; btn.removeAttribute('aria-busy');
        }
      };
      on('.dl2', btn => busy(btn, '下载中…', () => this.save(o.dlUrl || t.dl || t.media, o.fileName || 'download')));

      on('.cx', async btn => {
        const ok = await window.Confirm.ask({
          title: '取消这个任务？', danger: true, okLabel: '取消任务', cancelLabel: '继续等',
          body: '取消后可能仍会计费。',
        });
        if (!ok) return;
        await busy(btn, '取消中…', async () => {
          // 取消失败必须让用户知道（以前是静默吞掉、界面还谎报「已取消」）
          if (o.onCancel) await o.onCancel(t);
        });
      });

      on('.rt', btn => {
        /* 结果未知那一档先确认：用户要的往往是「核对」，不是「再买一次」。 */
        if (this.isUncertain(t)) {
          window.Confirm.ask({
            title: '这条的结果还没核对清楚', danger: true, okLabel: '仍然重发', cancelLabel: '先去核对',
            body: '上一次提交可能已扣费，先刷新核对再重发。',
          }).then(ok => { if (ok) retry(btn); });
          return;
        }
        retry(btn);
      });
      /* 重发/重试共用的那一段。失败分两种，界面必须说不同的话：
         「提交结果未知」（那次提交可能已受理 = 已扣费）不能报成「重试失败」，
         也不许把按钮恢复成「重试」再让用户点一次 —— 判据全站只有 Api.maybeSubmitted 一份。 */
      async function retry(btn) {
        if (btn.disabled) return;                       // 同步上锁：等 await 再锁就晚了，连点会发出去两次
        const old = btn.innerHTML;
        btn.disabled = true;
        btn.dataset.busy = '1'; btn.setAttribute('aria-busy', 'true');
        window.btnText(btn, '重试中…');
        let uncertain = false;
        try { if (o.onRetry) await o.onRetry(t); }
        catch (e) {
          uncertain = !!Api.maybeSubmitted(e);
          window.btnText(btn, uncertain ? '结果未知 · 先去核对' : '重试失败');
          if (uncertain) window.Toast.warn('这次重发可能已建新任务并扣费，先刷新核对。');
          else window.Toast.err(e);
        } finally {
          delete btn.dataset.busy; btn.removeAttribute('aria-busy');
        }
        setTimeout(() => {
          if (!btn.isConnected || uncertain) return;
          btn.disabled = false; btn.innerHTML = old;
        }, 2500);
      }

      on('.sv', btn => busy(btn, '存本机中…', async () => { if (o.onSaveLocal) await o.onSaveLocal(t); }));

      on('.del', async () => {
        const ok = await window.Confirm.ask({
          title: '删除这条记录？', danger: true, okLabel: '删除', 
          body: '只删本地记录，平台上的任务与文件不受影响。',
        });
        if (ok && o.onRemove) o.onRemove(t);
      });
      on('.delfile', async () => {
        const ok = await window.Confirm.ask({
          title: '删除本机文件？', danger: true, okLabel: '删除文件',
          body: '删除后不可恢复。',
        });
        if (ok && o.onRemoveFile) await o.onRemoveFile(t);
      });
      /* 页面私有那几颗（与 extraHTML 成对）：接线也归页面，公共件只负责在这一排装完之后交出去。 */
      if (o.extraBind) o.extraBind(el, t);
      return el;
    },

    /* ---------- 卡面那颗星（★ 收藏 / ★ 已收藏）：资产库与工作台共用 ----------
       收藏的身份与落盘在 domain/fav.js（Fav.assetKey / isEntry / toggleEntry）。
       **ui 层不读 domain 的收藏表**（分层方向），所以：
         · favBtnHTML(on)  只按「在不在收藏里」画按钮，on 由页面给；
         · bindFavBtn(el, act)  收 / 拿是 act.toggle()，当前状态是 act.isOn()，都由页面接进来。
       按钮结构、切完的字与亮灭、提示只有这一份 —— 两个页面各写一份的话，
       迟早会漂成两套（资产库那份曾经就是这么长出来的）。
       两个页面的条目字段本来就不一样（资产库 src / type / duration，工作台 raw / mtype / durationSec），
       归一化只在 favEntryOf 里做一次：src 优先取原始地址（raw），media 是已经拼好的播放地址，
       拿它去存收藏会带上会话参数。没有产物号的任务收不进收藏（还没字节），
       页面按「有没有 assetId」决定画不画这颗星。 */
    favEntryOf(e) {
      return {
        provider: e.provider || '', providerName: e.providerName || '',
        assetId: e.assetId || e.id || '', genId: e.genId || e.taskId || '', taskId: e.taskId || '',
        type: e.type || e.mtype || '', prompt: e.prompt || '',
        promptAlt: e.promptAlt || '', promptLang: e.promptLang || '', promptAltLang: e.promptAltLang || '',
        src: e.src || e.raw || e.media || '', dl: e.dl || '', rawSrc: e.rawSrc || '',
        format: e.format || '',
        duration: e.duration != null ? e.duration : (e.durationSec != null ? e.durationSec : null),
      };
    },
    favBtnHTML(on) {
      const starred = !!on;
      return this.actsHTML(null, { items: [{ act: 'favorite', cls: 'favbtn',
        icon: starred ? 'starFill' : 'star', label: starred ? '已收藏' : '收藏', pressed: starred }] });
    },
    bindFavBtn(el, act) {
      const fb = el && el.querySelector('.favbtn');
      if (!fb || !act) return;
      fb.onclick = ev => {
        ev.stopPropagation();
        const before = !!act.isOn();
        const on = !!act.toggle();
        fb.setAttribute('aria-pressed', String(on));
        window.iconSet(fb, on ? 'starFill' : 'star', 15);
        window.btnText(fb, on ? '已收藏' : '收藏');
        if (on !== before) window.Toast.ok(on ? '已收藏' : '已取消收藏');   // 星标自己会亮，归安静档
      };
    },

    /* ---------- 任务卡片列表（右栏）：按键复用 DOM、指纹变了才重绘 ----------
       这一层原来三个台各写一份（「列表里不再有的卡片怎么移除」都写得不一样，图片台还有
       一张卡片逃出轮询的 bug —— 见 addGalleryItem 的注释）。现在统一在这里，页面只提供适配器：
         box        容器元素或 id
         keyOf(item)  稳定键（同一个条目两次渲染必须得到同一个键）
         sigOf(item)  指纹：变了才重绘这一张（避免轮询/翻页把整列重建）
         htmlOf(item) 卡片 innerHTML
         bind(el,item)     新建后绑定交互（按钮、展开状态恢复…）
         paint(el,item)    重绘已有卡片（默认 htmlOf + bind；页面想复用媒体节点就自己实现）
         emptyHTML()       空态 HTML
         notesHTML()       列表上方的提示条（如「无效记录」）：返回 '' 表示没有
         itemClass         卡片节点用的类（默认 `task`）：别的列表（收藏 / 素材库的 `card`）
                           靠这一项才用得了同一份对齐逻辑
       用法：const list = Wb.cards.create({...}); list.paint(items);

       重画会把焦点所在的输入框整片换掉：正在打字那一格丢了焦点、光标跳到开头。所以
       `paint()` 每次先 `anchorCardFocus(box)` 记住「在哪一格、第几个字符」，对齐完再放回去 ——
       焦点本来不在列表里时这两句都是空转，页面不用各写一份（素材库那种自己 v-for 的列表
       也直接调 `Wb.cards.anchorFocus`，全站只此一处实现）。 */
    cards: {
      anchorFocus: anchorCardFocus,
      create(o) {
        const els = new Map();
        const box = (typeof o.box === 'string') ? document.getElementById(o.box) : o.box;
        const CLS = o.itemClass || 'task';
        const sigOf = o.sigOf || (() => '');
        const paint = (el, it) => {
          if (o.paint) o.paint(el, it);                      // 页面自己画（可复用媒体节点）
          else { el.innerHTML = o.htmlOf(it); if (o.bind) o.bind(el, it); }
        };
        return {
          els, box,
          el: key => els.get(String(key)),
          count: () => els.size,
          /* 全量对齐：位置没变就不动 DOM（缩略图不重解码、不闪）。
             这一箱 DOM 动完，**视口要跟着走**（重画不许把视线甩回顶）：
             整片重画这一箱时按锚点把位置放回去 —— 公共件 Wb.viewport.keep
             （以前靠外壳那份全局猴补，已撤掉）。
             `outer` 罩的是**外面那一层在滚的**那一只：同一箱卡片在宽窗里由 `#result` 自己滚，
             在 ≤960px 那一档 CSS 把它放开成 `overflow:visible`、改由整块布局滚（资产库那页更是
             从头到尾由页根滚）。列表变短时被夹回上限的是当时真正在滚的那一只，调用点不该各判一次窗宽。 */
          paint(items) {
            const back = anchorCardFocus(box);
            const list = items || [];
            viewport.keep(box, () => {
              if (!list.length) {
                /* els 不清：整片重画把节点从 DOM 里摘走，但「这一张卡长什么样」还在这些节点上。
                   搜一个不命中的词再清空，是这一箱最贵的一趟 —— 1500 张卡从零重建实测约 1.2 秒，
                   留着节点直接插回去就掉到「同一批节点对一遍序」那一档（约 0.25 秒）。
                   内容变了照旧重画：下一次对齐按 key 找回节点，sig 对不上就走 paint。 */
                box.innerHTML = (o.emptyHTML ? o.emptyHTML() : emptyHTML('暂无内容')) + (o.notesHTML ? o.notesHTML() : '');
                return;
              }
              box.querySelectorAll('.empty').forEach(e => e.remove());
              if (o.notesHTML) {
                const html = o.notesHTML();
                const note = box.querySelector('.list-note');
                if (note) { if (html) note.outerHTML = html; else note.remove(); }
                else if (html) box.insertAdjacentHTML('afterbegin', html);
              }
              let ref = box.querySelector('.' + CLS);
              for (const it of list) {
                const key = String(o.keyOf(it));
                let el = els.get(key);
                if (!el) {
                  el = document.createElement('div');
                  el.className = CLS;
                  el.dataset.tkey = key;
                  els.set(key, el);
                  paint(el, it);                                  // 新建也走页面的 paint：样式与重绘完全一致
                  el._sig = sigOf(it);
                  el._item = it;
                  if (o.onNew) o.onNew(el, it);
                } else {
                  el._item = it;
                  if (el._sig !== sigOf(it)) { paint(el, it); el._sig = sigOf(it); }
                }
                if (el === ref) ref = ref.nextElementSibling;
                else box.insertBefore(el, ref);
              }
              while (ref) {
                const nx = ref.nextElementSibling;
                if (ref.classList && ref.classList.contains(CLS)) ref.remove();
                ref = nx;
              }
              /* 摘下来的那些仍挂在 els 上（见空列表那一段），所以这里要给它一个上限：
                 只多留「这一屏这么多」的一份，超出的按插入顺序（最旧的先）剪掉。
                 不然反复筛几轮，节点数只涨不落。 */
              const hold = list.length + 64;
              if (els.size > hold * 2) {
                for (const [k, n] of els) {
                  if (els.size <= hold) break;
                  if (!n.isConnected) els.delete(k);
                }
              }
            }, { outer: true });
            back();
          },
          clear() { els.clear(); box.innerHTML = ''; },
        };
      },
    },

  };
}
