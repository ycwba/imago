/* 工作台公共任务层 · 灯箱与灯箱详情/底部操作条，门面装配。 */
export function createWbLightbox(ctx) {
  const { esc } = ctx;
  return {
    /* ---------- 灯箱「详情」（三个工作台共用，外观与资产库灯箱一致） ----------
       预览大图 / 视频 / 音频时，底部那排会自动多一个「详情」按钮，点开就是完整的详情面板
       （与卡片上的「详情」是同一个渲染器，所以两处信息一致）。
       用法：
         Wb.lbDetail.init({ render: (item, host) => {…}, label: '详情' });
         Wb.lbDetail.show(item);     // 每次灯箱换内容时调用：收起详情并记住当前条目
       约定：页面提供 render(item, host)，host 是写入目标（页面自己的 .det-* 样式直接生效）。 */
    lbDetail: {
      _cfg: null, _item: null, _box: null, _btn: null,
      init(cfg) {
        const lb = document.getElementById('lightbox');
        const bar = document.getElementById('lbBar');
        if (!lb || !bar) return;
        this._cfg = cfg || {};
        let box = document.getElementById('lbDetailBox');
        if (!box) {
          box = document.createElement('div');
          box.id = 'lbDetailBox';
          lb.appendChild(box);
        }
        this._box = box;
        let btn = document.getElementById('lbDetailBtn');
        if (!btn) {
          btn = document.createElement('button');
          btn.className = 'ghost';
          btn.id = 'lbDetailBtn';
          btn.title = '查看这条产物的完整信息';
          bar.appendChild(btn);      // 放最右，和资产库灯箱同序：信息 · 下载 · 详情
        }
        btn.textContent = this._cfg.label || '详情';
        btn.onclick = e => { e.stopPropagation(); this.toggle(); };
        this._btn = btn;
      },
      /* 切换灯箱内容时调用：收起详情并记住当前条目 */
      show(item) { this._item = item; this.close(); },
      close() {
        const box = this._box;
        if (box) {
          if (box._detTimer) { clearInterval(box._detTimer); box._detTimer = null; }   // 页面可能挂了状态轮询
          box.style.display = 'none';
          box.innerHTML = '';
        }
        if (this._btn) this._btn.classList.remove('on');
      },
      toggle() {
        if (!this._box || !this._item || !this._cfg || !this._cfg.render) return;
        if (this._box.style.display === 'block') { this.close(); return; }
        this._box.style.display = 'block';
        if (this._btn) this._btn.classList.add('on');
        try { this._cfg.render(this._item, this._box); }
        catch (e) {
          this._box.textContent = '详情加载失败：' + errText(e);
          console.warn('[Wb] 灯箱详情渲染失败：', e);
        }
      },
    },

    /* ---------- 灯箱底部操作条（全站共用：信息 · 下载） ----------
       以前三台各写一份，长得不一样：图片台是两个 <button type="button">（有 hover），视频/语音台是一个 <a>
       （没有 hover、带下划线）。现在按钮在这里统一生成，样式统一放在 ui.css 的 #lbBar 一段
       —— 结构上保证各台一致。下载走浏览器默认方式（Wb.save → Net.save）。
       页面只要提供两件事：
         fileName(item)  下载时的文件名
         urlOf(item)     下载地址；返回空字符串表示这条没有文件可下载（按钮自动隐藏） */
    lbBar: {
      _cfg: null, _item: null,
      init(cfg) {
        const bar = document.getElementById('lbBar');
        if (!bar) return;
        this._cfg = cfg || {};
        if (document.getElementById('lbSave')) return;      // 已经建过就不重复建
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ghost';
        b.id = 'lbSave';
        b.textContent = '下载';
        b.onclick = async e => {
          e.stopPropagation();
          const it = this._item;
          const url = (it && this._cfg.urlOf) ? this._cfg.urlOf(it) : '';
          if (!url) { window.Toast.warn('这条没有可下载的文件'); return; }
          const name = (this._cfg.fileName ? this._cfg.fileName(it) : '') || 'download';
          const old = b.textContent;
          b.disabled = true;
          b.textContent = '下载中…';
          try {
            await window.Wb.save(url, name);
          } catch (err) { window.Toast.err(errText(err)); }
          finally { b.disabled = false; b.textContent = old; }
        };
        bar.appendChild(b);
      },
      /* 灯箱换内容时调用：更新计数与信息，并按「有没有可下载地址」决定按钮显隐。
         o.parts 可以是字符串，也可以是 Promise<string>（例如体积要探测、尺寸要等媒体元数据），
         每个 Promise 落定后立刻重画 —— 所以信息是「逐步补齐」的，不用等全部就绪。 */
      show(item, o = {}) {
        this._item = item;
        const c = document.getElementById('lbCount');
        if (c) c.textContent = o.count || '';
        const parts = Array.isArray(o.parts) ? o.parts.slice() : (o.info != null ? [o.info] : []);
        const paint = () => this.setInfo(parts.filter(x => x != null && x !== '').join(' · '));
        paint();
        parts.forEach((p, i) => {
          if (p && typeof p.then === 'function') {
            p.then(v => { parts[i] = v || ''; if (this._item === item) paint(); })
             .catch(() => { parts[i] = ''; });
          }
        });
        const url = (this._cfg && this._cfg.urlOf) ? this._cfg.urlOf(item) : '';
        const sb = document.getElementById('lbSave');
        if (sb) sb.hidden = !url;
      },
      /* 媒体元数据加载完后再补信息（尺寸/体积等）：只改文字，不动按钮 */
      setInfo(text) {
        const i = document.getElementById('lbInfo');
        if (i) i.textContent = text || '';
      },
    },

    /* ---------- 灯箱（全站一份：资产库 / 收藏 / 三个工作台） ----------
       五个页面原来各写一份灯箱，还各有一套 DOM（#lbImg / #lbVideo / #lbAudio / #lbStage）
       与各自的信息条；收藏页干脆没有预览。现在收敛到这里：
         · DOM 由本模块创建（#lightbox > ‹ + #lbStage + › + #lbBar），页面不用再手写一遍
         · 信息条与「下载 / 详情」直接用 Wb.lbBar + Wb.lbDetail
         · 图片 / 视频 / 音频 / 「进行中的任务」占位都在这里渲染
       页面只声明（cfg）：
         list()            翻页范围（通常是当前视图的条目）
         keyOf(item)       在列表里定位用
         srcOf(item)       媒体地址；可以是 Promise（收藏的本地文件要先读 IndexedDB）
         nameOf(item)      下载时的文件名
         kindOf(item)      'image' | 'video' | 'audio' | 'task'（其它值按图片处理）
         info(item, el)    信息行内容数组（可含 Promise）
         detail            详情渲染（默认 Wb.detail.render）
         onShow(item)      每次换内容后的回调 */
    lightbox: {
      cfg: null, list: [], idx: 0, _cur: null, _lb: null,
      init(cfg) {
        this.cfg = cfg || {};
        this._mount();                    // 补结构本身就是幂等的：已有就只补缺的节点
        /* 老写法（页面在挂载时 init 一次）也按当前前台登记这一份，别只等新的 use() */
        this.use(null, { lb: cfg });
        /* 幂等闸：KeepAlive 的页面每次切回来都会再跑一次 onMounted → 再 init 一次。
           以前每次都在 document 上多挂一份 keydown / spa:page 监听，而灯箱全站只有这一副：
           先开过其他页再进收藏，按一次 → 一次翻两页（监听有几份就翻几页）。
           所以「换配置」随时允许，「装监听」只此一次。 */
        if (this._inited) return;
        this._inited = true;
        const W = window.Wb;
        W.lbBar.init({
          fileName: it => (W.lightbox.cfg.nameOf ? W.lightbox.cfg.nameOf(it) : '') || 'download',
          urlOf: it => (it && it.__lbUrl) || '',
        });
        W.lbDetail.init({
          label: (cfg && cfg.detailLabel) || '详情',
          render: (item, host) => (cfg && cfg.detail ? cfg.detail(item, host) : W.detail.render(item, host)),
        });
        const lb = document.getElementById('lightbox');
        const clickOut = e => {
          if (e.target.id === 'lightbox' || e.target.id === 'lbStage') {
            const m = lb.querySelector('video, audio');
            if (m) { try { m.pause(); } catch (err) {} }
            W.lightbox.close();
          }
        };
        lb.onclick = clickOut;
        document.getElementById('lbPrev').onclick = e => { e.stopPropagation(); W.lightbox.step(-1); };
        document.getElementById('lbNext').onclick = e => { e.stopPropagation(); W.lightbox.step(1); };
        document.addEventListener('keydown', e => {
          if (lb.style.display !== 'flex') return;
          if (e.key === 'ArrowLeft') W.lightbox.step(-1);
          else if (e.key === 'ArrowRight') W.lightbox.step(1);
          else if (e.key === 'Escape') {
            /* Esc 只关灯箱：preventDefault 掐掉浏览器的默认动作，不然开着灯箱预览时
               一按 Esc 会把它借宿的那张模态表单一起关掉（用户只想关预览）。 */
            e.preventDefault();
            const m = lb.querySelector('video, audio');
            if (m) { try { m.pause(); } catch (err) {} }
            W.lightbox.close();
          }
        });
        /* 常驻页面池：切走这一页时灯箱是挂在外壳 body 上的，不关就会盖住下一页。
           切进来时把「这一页登记过的那份配置」装上（见 use）——不然看过资产库再回收藏，
           收藏的灯箱还在按资产库的 list 翻页。 */
        window.addEventListener('spa:page', e => {
          const d = e && e.detail;
          if (!d) return;
          if (d.visible === false) { W.lightbox.close(); return; }
          W.lightbox._applyFront(d.file);
        });
      },
      /* 前台页配置登记处。灯箱与详情全站只有这一份，而 Vue 页面是 KeepAlive 常驻的：
         以前四页各写一套「进来了抢占、走了归还」，只要有一页忘了归还（收藏就是那一份），
         切回别的页时翻的还是上一家那一份 list / keyOf。现在只登记「这一页要哪一份」，
         换前台由 spa:page 装上：登过记的那页换自己那份，没登记过的页保持现状（不抢别人家的）。
         file 传 null = 按当前前台页登记。pair 的 lb / detail 都可以不给，给了才换。 */
      use(file, pair) {
        const W = window.Wb;
        W.lightbox._owners = W.lightbox._owners || new Map();
        const f = file || (window.__spaActivity && window.__spaActivity.file ? window.__spaActivity.file() : null);
        if (!f) return;
        if (!pair) { W.lightbox._owners.delete(f); return; }
        /* 合并而不是整份替换：init 只带灯箱那一份，页面后来补 detail 时不能把灯箱那份冲掉 */
        const prev = W.lightbox._owners.get(f) || {};
        const next = Object.assign({}, prev, pair);
        W.lightbox._owners.set(f, next);
        const cur = window.__spaActivity && window.__spaActivity.file ? window.__spaActivity.file() : null;
        if (f === cur) W.lightbox._applyPair(next);
      },
      _applyPair(pair) {
        const W = window.Wb;
        if (pair.lb) W.lightbox.cfg = pair.lb;
        if (pair.detail) W.detail.cfg = pair.detail;
      },
      _applyFront(file) {
        const W = window.Wb;
        const p = file && (W.lightbox._owners || new Map()).get(file);
        if (p) W.lightbox._applyPair(p);
      },
      /* 灯箱节点：在文档里就用文档里那一枚；被模态宿主带走但节点还完整时捡回来。
         不另建第二副，灯箱上的监听与底条都省得重绑。 */
      _node() {
        const lb = document.getElementById('lightbox');
        if (lb) return lb;
        return this._lb && !this._lb.isConnected ? this._lb : null;
      },
      /* 创建灯箱 DOM；页面里已经有 #lightbox（老标记：只有 #lbImg/#lbVideo/#lbAudio）时补齐结构并清掉老节点，
         这样「标记换成共用结构」这件事是自愈的，不会因为某个页面忘了改而少了 #lbStage。 */
      _mount() {
        let lb = this._node();
        if (!lb) {
          lb = document.createElement('div');
          lb.id = 'lightbox';
          lb.innerHTML = '<button type="button" class="lb-btn" id="lbPrev">‹</button>'
            + '<div id="lbStage"></div>'
            + '<button type="button" class="lb-btn" id="lbNext">›</button>'
            + '<div id="lbBar"><span id="lbCount"></span><span id="lbInfo"></span></div>';
          document.body.appendChild(lb);
          this._lb = lb;
          return;
        }
        if (!lb.querySelector('#lbStage')) {
          const stage = document.createElement('div');
          stage.id = 'lbStage';
          const next = lb.querySelector('#lbNext');
          lb.insertBefore(stage, next || null);
        }
        if (!lb.querySelector('#lbBar')) {
          const bar = document.createElement('div');
          bar.id = 'lbBar';
          bar.innerHTML = '<span id="lbCount"></span><span id="lbInfo"></span>';
          lb.appendChild(bar);
        }
        this._lb = lb;
      },
      isOpen() { const lb = document.getElementById('lightbox'); return !!lb && lb.style.display === 'flex'; },
      /* 模态对话框（showModal 的 <dialog>）在浏览器的 top layer 里，body 下的普通元素永远画在它
         下面 —— 拆分镜表单里点开随附素材预览，灯箱就被整张表单盖住（用户实测「无法正常查看」）。
         所以打开时若屏上有模态对话框，就把灯箱节点**搬进那张对话框**（与它同进 top layer），
         关掉再搬回 body：搬的是同一个节点，<img>/<video> 不重新加载。取**最后一个**模态
         （后开的表单在上）。 */
      _adoptModal() {
        const lb = this._node();
        if (!lb) return;
        const modals = Array.from(document.querySelectorAll('dialog[open]'))
          .filter(d => { try { return d.matches(':modal'); } catch (e) { return true; } });
        const host = modals.length ? modals[modals.length - 1] : null;
        if (host && lb.parentNode !== host) {
          host.appendChild(lb);
          /* 模态一关就搬回 body：调用方多是 `dlg.close()` 紧跟 `dlg.remove()`，
             不搬的话灯箱跟着宿主一起被摘掉，下一次打开就拿不到 #lbStage。 */
          if (!host.__lbHold) {
            host.__lbHold = true;
            const held = lb;
            host.addEventListener('close', () => {
              host.__lbHold = false;
              /* close 事件是排队发的：宿主可能已经被摘掉，这时 getElementById 找不到它，
                 用挂上去的那一枚把节点接回 body。 */
              const l = document.getElementById('lightbox') || held;
              if (l && (l.parentNode === host || !l.isConnected)) document.body.appendChild(l);
            }, { once: true });
          }
        } else if (!host && lb.parentNode !== document.body) document.body.appendChild(lb);
      },
      /* 打开：优先在当前视图里定位（找不到就单张显示被点的那条，别打开别的）。
         第二个参数可以显式给一组翻页范围（例如「详情里的参考图」这种临时列表）。 */
      open(item, listOverride) {
        const c = this.cfg || {};
        let list = (Array.isArray(listOverride) && listOverride.length) ? listOverride.slice() : ((c.list ? c.list() : []) || []);
        const key = c.keyOf ? String(c.keyOf(item) || '') : '';
        /* keyOf 在个别条目上抛错（例如老数据少了 id）不该把整个预览带崩：退回按对象定位 */
        let i = -1;
        try { i = key ? list.findIndex(x => String(c.keyOf(x)) === key) : list.indexOf(item); }
        catch (e) { i = list.indexOf(item); }
        if (i < 0) { list = [item]; i = 0; }
        this.list = list;
        this.idx = i;
        this.show();
      },
      step(d) {
        if (!this.list.length) return;
        this.idx = ((this.idx + d) % this.list.length + this.list.length) % this.list.length;
        this.show();
      },
      async show() {
        if (!this.list.length) return;
        const c = this.cfg || {};
        const it = this.list[this.idx];
        this._cur = it;
        const W = window.Wb;
        /* 灯箱节点可能跟着开预览的那张模态一起被摘掉：每次画之前补齐结构。
           拿不到节点就安静收手 —— 一次预览不该变成未处理 Promise。 */
        this._mount();
        this._adoptModal();
        let stage = document.getElementById('lbStage');
        let lb = document.getElementById('lightbox');
        if (!stage || !lb) return;
        stage.innerHTML = '<div class="lb-hint">加载中…</div>';
        lb.style.display = 'flex';
        W.lbDetail.show(it);
        let src = '';
        try { src = await Promise.resolve(c.srcOf ? c.srcOf(it) : (it.src || '')); }
        catch (e) { stage.innerHTML = '<div class="lb-hint">' + esc('读取失败：' + errText(e)) + '</div>'; return; }
        /* cfg 的取数规则不认这个条目形状时（别的页面留下的 cfg、老条目少字段）退回条目
           自己带的地址：灯箱不该因为「规则对不上」就宣判「没有可预览的内容」。 */
        if (!src && it) src = it.src || it.url || it.dl || '';
        if (this._cur !== it) return;                       // 期间又换了一条：丢弃这次结果
        /* 等地址这一小段里宿主模态可能已经关掉（节点随 dlg.remove() 一起没了）：
           重新挂一副再把内容画进去，别画在脱离文档的壳里。 */
        if (!stage.isConnected) {
          this._mount();
          this._adoptModal();
          stage = document.getElementById('lbStage');
          lb = document.getElementById('lightbox');
          if (!stage || !lb) return;
          lb.style.display = 'flex';
        }
        it.__lbUrl = src || '';                             // lbBar 的下载按钮用它（同步取）
        /* kind 同理：cfg 说不出（返回空 / 没声明）就先问条目自己的 kind，最后才当图片 */
        const kind = (c.kindOf ? c.kindOf(it) : null) || (it && it.kind) || 'image';
        const mk = tag => { const el = document.createElement(tag); el.src = src; el.controls = true; el.autoplay = true; return el; };
        /* 视频 / 音频也要有加载失败的兜底：图片那一支本来就有（下面 im.onerror），
           媒体这两支漏了 —— 于是盘上那份成片没了之后灯箱里是一片黑，界面上什么都不说。 */
        const mediaBad = el => {
          el.onerror = () => {
            const tip = document.createElement('div');
            tip.className = 'lb-hint';
            tip.textContent = '读不出来：文件可能被移走或清理，上游地址也可能过期。重新「存回本机」或再导出一遍。';
            stage.innerHTML = '';
            stage.appendChild(tip);
          };
        };
        stage.innerHTML = '';
        if (kind === 'task') {
          stage.innerHTML = '<div class="lb-hint">' + esc(it.status === 'failed' ? '生成失败' : '生成中…') + '</div>';
        } else if (kind === 'video') {
          const v = mk('video');
          mediaBad(v);
          stage.appendChild(v);
        } else if (kind === 'audio') {
          const au = mk('audio');
          mediaBad(au);
          stage.appendChild(au);
        } else if (src) {
          const im = document.createElement('img');
          im.src = src;
          im.loading = 'lazy';
          im.onerror = () => { stage.innerHTML = '<div class="lb-hint">图片不可用</div>'; };
          stage.appendChild(im);
        } else {
          stage.innerHTML = '<div class="lb-hint">这条没有可预览的内容</div>';
        }
        const parts = (c.info ? (c.info(it, stage.firstElementChild) || []) : []);
        W.lbBar.show(it, { count: (this.idx + 1) + ' / ' + this.list.length, parts });
        /* 媒体自己的尺寸/时长要等元数据：到点后重算一次信息行（页面只写 cfg.info 就行） */
        const media = stage.firstElementChild;
        if (media && (media.tagName === 'IMG' || media.tagName === 'VIDEO' || media.tagName === 'AUDIO')) {
          const ev = media.tagName === 'IMG' ? 'load' : 'loadedmetadata';
          media.addEventListener(ev, () => {
            if (this._cur !== it) return;
            W.lbBar.show(it, { count: (this.idx + 1) + ' / ' + this.list.length, parts: (c.info ? (c.info(it, media) || []) : []) });
          }, { once: true });
        }
        if (c.onShow) { try { c.onShow(it); } catch (e) {} }
      },
      close() {
        const lb = this._node();
        if (lb) lb.style.display = 'none';
        const stage = lb ? lb.querySelector('#lbStage') : null;
        if (stage) stage.innerHTML = '';
        this._adoptModal();                       // 关掉搬回 body：别跟着某张已关的对话框一起消失
        window.Wb.lbDetail.close();
      },
    },

  };
}
