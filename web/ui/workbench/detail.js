/* 工作台公共任务层 · 任务详情面板，门面装配。 */
export function createWbDetail(ctx) {
  const { esc, ST } = ctx;
  return {
    /* ---------- 任务卡片「详情」面板（资产库 / 图片 / 视频 / 语音共用一份） ----------
       以前四页各写一份 renderDetail + fmtDetail + promptBlockHTML：同一个字段四种解释，
       连「耗时」算法都不一致（VGENV 完成的任务没有 completed_at，只看它会显示成「进行中」）。
       现在统一在这里，页面只提供适配器：
         cfg = {
           prompt(item)     提示词（默认 item.prompt）
           status(item)     状态原文（默认 item.status）
           provider(item)   平台对象（经 Api.pollTask 取详情，认 pollVia；没有就只显示本地信息）
           taskId(item)     平台任务号（空 = 只显示本地信息）
           rows(item, g)    页面专有行 [[标签, 值]]（如音色 / tokens / 服务端润色）
           refs(item, g)    参考图 [{assetId,url,role}]（默认取 g.inputs 里的图片）
           openRef(ids, idx, item, g, refs)  点参考图的查看器（refs = [{assetId,url,role}]，url 优先于 id）
           actions(item, g) 额外按钮 HTML；bindActions(host, item, g) 负责接线
           onData(item, g)  拿到详情后的回调（页面保存当前详情用）
         }
       渲染入口：Wb.detail.render(item, host)（异步、可重复调用；同一任务 60 秒内不重复请求） */
    detail: {
      cfg: {}, _cache: new Map(),
      init(cfg) { this.cfg = cfg || {}; },
      /* 详情这一半与灯箱那一半同属「前台页要用哪份取数规则」：登记进 lightbox 那张表，
         换回这一页时由 spa:page 一起装回来（见 Wb.lightbox.use）。 */
      use(file, cfg) {
        this.cfg = cfg || {};
        const L = window.Wb && window.Wb.lightbox;
        if (L && L.use) L.use(file, { detail: cfg });
      },
      _isFinished(status) { return /succeed|complet|done|fail|cancel/i.test(String(status || '')); },
      async _fetch(item) {
        const c = this.cfg;
        const prov = c.provider ? c.provider(item) : null;
        const id = c.taskId ? c.taskId(item) : '';
        if (!prov || !id || !prov.endpoints) return null;
        /* 走 Api.pollTask：它认 registry 的 pollVia:'list'，详情端点不可用时退回列表按任务号找。
           以前这里按 endpoints.detail/poll 自己拼 —— VGENV 声明了 pollVia:'list'（详情端点是 404 空壳），
           于是卡片「详情」永远只剩本地那几行，上游真实参数/参考素材看不到。 */
        const key = prov.id + '|' + id;
        const hit = this._cache.get(key);
        if (hit && Date.now() - hit.ts < hit.ttl) return hit.g;
        let g = null;
        try { g = (await window.Api.pollTask(prov, id)).raw || null; } catch (e) { return null; }
        if (!g) return null;
        const p = window.Api.parseItem(prov, g);
        if (this._cache.size > 200) this._cache.clear();
        this._cache.set(key, { ts: Date.now(), ttl: this._isFinished(p && p.status) ? 60000 : 5000, g });
        return g;
      },
      /* 详情里的提示词格（双稿时带语言切换钮）：显示哪份、切换钮出不出，唯一口径 Wb.promptViews。 */
      _promptHTML(pv) {
        const btn = pv.both
          ? '<button type="button" class="ghost mini" data-langprompt title="在这条提示词的中英文稿之间切换">' + esc(pv.otherLabel) + '</button>'
          : '';
        return '<div class="det-prompt-hd">完整提示词'
          + (pv.text ? btn + '<button type="button" class="ghost mini" data-copyprompt>复制</button>' : '')
          + '</div>'
          + '<div class="det-prompt' + (pv.text ? '' : ' t-sub') + '">' + esc(pv.text || '（无提示词）') + '</div>';
      },
      /* 提示词那一格固定高度、框内滚动（卡片里还要摆参数与参考图）：**不做展开**，
         超出靠滚动看。 */
      _shell(pv) {
        return this._promptHTML(pv)
          + '<div class="det-sep"></div><div class="det-body">加载中…</div><div class="det-extra"></div>';
      },
      /* 本机归档的提示词在索引里只存了前 300 字（省内存、省流量，够列表卡片用）：
         详情面板要给人看全文，就按任务号回源取整份再换掉这一段。
         顺带覆盖另一种情况：条目压根没提示词（索引里查不到），但归档文件其实存在（索引只带最近若干条）。 */
      async _upgradePrompt(host, provId, id, shown, seq) {
        if (!window.PromptLog || !id) return;
        let full = '';
        try { full = await PromptLog.findByTask(provId, id); } catch { return; }
        full = String(full || '');
        /* 等回来的这一份要确认「这块面板还是在问这一条」：面板可能已经被别的条目重画过了
           （host.isConnected 一直是 true，挡不住这种覆盖 —— 表现是新那条的提示词被旧的顶掉）。 */
        if (!full || full.length <= String(shown || '').length || !host.isConnected || (seq != null && host._detSeq !== seq)) return;
        const hd = host.querySelector('.det-prompt-hd'), el = host.querySelector('.det-prompt');
        if (!hd || !el) return;
        /* 回源拿到的不只是全文：对照稿（随同一次 /find 一起回来）也在这里补上 ——
           条目上原有的 promptAlt 只有索引里的 300 字，详情这一格要的是整份。 */
        const item = host._detItem || {};
        const a = (window.Api && Api.promptAltFullFor) ? Api.promptAltFullFor(id) : null;
        const pv = Wb.promptViews({
          prompt: full,
          promptLang: (a && a.lang) || item.promptLang || '',
          promptAlt: (a && a.alt) || item.promptAlt || '',
          promptAltLang: (a && a.altLang) || item.promptAltLang || '',
        });
        host._pv = pv;
        hd.outerHTML = this._promptHTML(pv);
        el.remove();
        this._bindPrompt(host);
      },
      _defaultRefs(g) {
        return ((g && g.inputs) || []).filter(i => i && (i.role === 'reference_image' || i.role === 'first_frame'
          || i.role === 'last_frame' || i.media_type === 'image'))
          .map(i => ({ assetId: i.asset_id || i.assetId, url: i.url, role: i.role || '参考图' }));
      },
      /* 行数据：先放「本地记录里就有的」，拿到上游详情后再补「只有接口才知道的」 */
      /* 行数据：**只显示这条任务真的有的字段** ——
         上游详情优先（它给的是实际请求值），本地记录兜底；
         空值 / 空数组 / 平台占位值（none / auto）一律不显示，
         参数里已展示过的字段（比例/分辨率/时长…）不再重复出现。 */
      _rows(item, g) {
        const c = this.cfg, it = item || {}, rows = [];
        const pm = (g && g.parameters) || {};
        const seen = new Set();
        const NOISE = new Set(['none', 'auto', 'null', 'undefined', 'n/a', 'na', '-']);
        const push = (k, v) => {
          if (v === '' || v == null) return;
          if (Array.isArray(v) && !v.length) return;                 // 空数组（如没有资产 ID）不占一行
          if (typeof v === 'number' && Number.isNaN(v)) return;
          if (typeof v === 'string' && NOISE.has(v.trim().toLowerCase())) return;
          if (seen.has(k)) return;                                    // 同名行只留第一条
          seen.add(k);
          rows.push([k, v]);
        };
        const QZ = { draft: '草稿', standard: '标准', final: '精修' };
        const MODE_ZH = { text_to_image: '文生图', image_edit: '参考图编辑', text_to_video: '文生视频',
          first_last_frame: '首尾帧', reference_images: '参考图', reference_video: '参考视频', reference_audio: '参考音频' };
        const P_ZH = { aspect_ratio: '比例', quality: '画质', resolution: '分辨率', output_count: '数量',
          duration: '时长', output_format: '格式', optimize_prompt: '优化提示词', width: '宽', height: '高', seed: '种子' };
        const T_ZH = { duration: '时长', resolution: '分辨率', aspect_ratio: '比例', progress: '进度(%)',
          queue_position: '队列位置', note: '备注', priority: '优先级', webhook: '回调',
          /* VGENV 顶层回的那些（文档 02 节的参数表；turbo_requested 是「用户请求了」、
             turbo 是「平台这一次真给了」，两个都留在详情里才对得上报价与账单） */
          seed: '随机种子', upscale: '超分', turbo: 'Turbo', turbo_requested: '请求了 Turbo',
          motion_start_seconds: '动作起点(秒)', preserve_source_audio: '保留原声音',
          creation_intent: '创作意图' };
        /* 平台返回但「对人没用」的字段：对象类型名、内部 id、原始时间戳 */
        const T_SKIP = new Set(['object', 'source', 'route_goal', 'workspace_id', 'user_id', 'project_id',
          'revision', 'api_version', 'status_code', 'metadata', 'optimized_prompt', 'id', 'prompt',
          'inputs', 'input', 'outputs', 'output', 'parameters',
          /* 原始时间戳：上面已经用「创建时间 / 耗时 / 完成时间」表达过了，再列 ISO 串只是噪音 */
          'created_at', 'completed_at', 'updated_at', 'queued_at', 'started_at', 'finished_at', 'expires_at',
          'download_expires_at', 'uploaded_at', 'expires']);
        const isTypeName = v => typeof v === 'string' && /^(video|image|audio|list|asset|generation|job)./.test(v);
        const upParam = k => (pm[k] != null && !isTypeName(pm[k]) ? pm[k] : undefined);
        const finished = g ? this._isFinished(g.status) : false;
        const rawStatus = g ? g.status : (c.status ? c.status(item) : it.status);

        push('状态', ST[rawStatus] || rawStatus);
        push('型号', (g && g.model) || it.model);
        push('平台', it.providerName);
        push('类型', it.type);
        push('模式', g && (MODE_ZH[g.mode] || g.mode));
        push('档位', (g && g.tier) || it.tier);
        push('格式', String(it.format || upParam('output_format') || '').toUpperCase());
        push('比例', it.ar || upParam('aspect_ratio'));
        push('分辨率', it.res || upParam('resolution'));
        const qv = it.quality || upParam('quality');
        push('画质', qv ? (QZ[qv] || qv) : '');
        /* 时长：上游参数优先（那是实际请求值），本地记录兜底；两者只留一行 */
        const durUp = upParam('duration');
        const dur = durUp != null ? durUp : (it.duration != null ? it.duration : it.dur);
        push('时长', (dur != null && dur !== '') ? dur + ' 秒' : '');
        push('数量', upParam('output_count'));
        push('大小', it.size ? window.Wb.fmtSize(it.size) : '');
        const cost = (window.AssetLib && AssetLib.costOf) ? AssetLib.costOf(it) : { cost: null, unit: '' };
        push('费用', it.priceText || (cost.cost != null ? (cost.unit === '元' ? '¥' + Number(cost.cost).toFixed(4) : cost.cost + ' ' + cost.unit) : ''));
        if (g && g.credits) push('积分', (g.credits.charged ?? 0) + ' 已扣 / ' + (g.credits.held ?? 0) + ' 冻结');
        const micros = g ? ((g.price && g.price.amount_micros) ?? g.amount_micros) : null;
        if (micros != null) push('费用', '¥' + (Number(micros) / 1e6).toFixed(4));
        push('创建时间', window.fmtWhen((g && g.created_at) || it.ts));
        if (g && g.created_at) {
          /* 是否跑完要看**状态**，不能只看 completed_at —— VGENV 完成的任务只给 updated_at */
          const endAt = g.completed_at || g.updated_at;
          const end = (finished && endAt) ? new Date(endAt) : new Date();
          const sec = Math.max(0, Math.round((end - new Date(g.created_at)) / 1000));
          const txt = window.Wb.fmtSec(sec);
          push('耗时', txt + ((finished && endAt) ? '' : '（进行中）'));
          push('完成时间', finished ? window.fmtWhen(endAt) : '');
        }
        if (c.rows) (c.rows(item, g) || []).forEach(r => push(r[0], r[1]));
        if (!g) { push('错误', it.error || it.failMsg); return rows; }
        /* 剩下的参数与顶层标量：只补还没出现过的，且跳过噪音字段 */
        Object.entries(pm).forEach(([k, v]) => {
          if (v == null || typeof v === 'object' || isTypeName(v) || T_SKIP.has(k)) return;
          if (k === 'progress' && finished) return;                   // 已完成还显示「进度 100%」没意义
          push(P_ZH[k] || T_ZH[k] || k, v);
        });
        Object.entries(g).forEach(([k, v]) => {
          if (v == null || typeof v === 'object' || T_SKIP.has(k) || isTypeName(v)) return;
          if (k === 'status' || k === 'model' || k === 'mode' || k === 'tier' || k === 'error') return;
          if (k === 'progress' && finished) return;                   // 已完成还显示「进度 100%」没意义
          push(T_ZH[k] || k, v);
        });
        const outs = g.outputs || [];
        const sizes = outs.map(o => (o && o.byte_length ? window.Wb.fmtSize(o.byte_length) : '')).filter(Boolean);
        if (sizes.length) push('大小', sizes.join(' / '));
        const outIds = outs.map(o => o && o.asset_id).filter(Boolean);
        push('资产ID', outIds.length ? outIds : (it.assetId ? [it.assetId] : []));
        if (g.error) push('错误', (g.error && (g.error.message || g.error.code)) || JSON.stringify(g.error));
        push('任务ID', g.id || it.genId || it.vid || it.gen_id || '');
        return rows;
      },
      _rowsHTML(rows) {
        return (rows || []).map(r => {
          const v = Array.isArray(r[1])
            ? '<span class="det-ids">' + r[1].map(x => '<span class="did" data-id="' + esc(String(x)) + '" title="点击复制">' + esc(String(x)) + '</span>').join('') + '</span>'
            : esc(String(r[1]));
          return '<div class="det-row"><span class="k">' + esc(r[0]) + '</span><span>' + v + '</span></div>';
        }).join('');
      },
      _extraHTML(item, g) {
        const c = this.cfg;
        const refs = c.refs ? (c.refs(item, g) || []) : this._defaultRefs(g);
        let html = '';
        if (refs.length) {
          html += '<div class="det-k">参考图 / 输入图（' + refs.length + '）</div><div class="det-refs">'
            + refs.map((r, i) => {
              const src = r.assetId ? Api.assetSrc(r.assetId) : Api.mediaSrc(r.url || '');
              return '<img src="' + esc(src) + '" data-i="' + i + '" title="' + esc(r.role || '参考图') + '">';
            }).join('') + '</div>';
        }
        if (c.actions) {
          const a = c.actions(item, g);
          if (a) html += '<div class="det-sep"></div><div class="det-acts">' + a + '</div>';
        }
        return html;
      },
      /* 提示词的「复制」**画完就要能点**：以前它挂在 _bind 里，而 _bind 要等平台详情回来才跑
         （慢的家十几秒）—— 那段时间面板停在「加载中…」，提示词看得见、复制却是死的。 */
      _bindPrompt(host) {
        const cp = host.querySelector('[data-copyprompt]');
        if (cp) cp.onclick = async e => {
          e.stopPropagation(); e.preventDefault();
          const el = host.querySelector('.det-prompt');
          const txt = el ? el.textContent || '' : '';
          if (!txt || txt === '（无提示词）') return;
          const ok = window.copyText ? await window.copyText(txt) : false;
          cp.textContent = ok ? '已复制 ✓' : '复制失败';
          setTimeout(() => { cp.textContent = '复制'; }, 1300);
        };
        /* 双稿切换（详情里的语言钮）：点一下在中文 / 英文两份之间换，复制跟着换。 */
        const sw = host.querySelector('[data-langprompt]');
        if (sw) sw.onclick = e => {
          e.stopPropagation(); e.preventDefault();
          const v = host._pv;
          if (!v || !v.both) return;
          const el = host.querySelector('.det-prompt');
          const next = sw.dataset.cur === 'en' ? 'zh' : 'en';
          if (el) el.textContent = next === 'zh' ? v.zh : v.en;
          sw.dataset.cur = next;
          sw.textContent = next === 'zh' ? '看中文稿' : '看英文稿';
        };
      },
      _bind(host, item, g) {
        const c = this.cfg;
        this._bindPrompt(host);
        host.querySelectorAll('.did').forEach(el => {
          el.onclick = async e => {
            e.stopPropagation();
            /* 走公共剪贴板（copyText 里带 execCommand 降级）：非安全上下文下
               navigator.clipboard 压根没有，直接调它等于这颗按钮永远「复制失败」。 */
            const ok = window.copyText ? await window.copyText(el.dataset.id || '') : false;
            el.title = ok ? '已复制 ✓' : '复制失败';
          };
        });
        const imgs = [...host.querySelectorAll('.det-refs img')];
        if (imgs.length && c.openRef) {
          const refs = c.refs ? (c.refs(item, g) || []) : this._defaultRefs(g);
          /* 第 5 个参数把 refs 原样给页面：里面可能带 url（别家平台的参考图没有本家 asset_id，
             只给 id 就只能去 /asset/<id> 撞运气，多半是 404）。 */
          imgs.forEach((im, i) => im.onclick = e => { e.stopPropagation(); c.openRef(refs.map(r => r.assetId).filter(Boolean), i, item, g, refs); });
        }
        if (c.bindActions) c.bindActions(host, item, g);
      },
      /* 进行中的任务：耗时每秒跳一下（只看本地状态，不需要再请求接口） */
      _liveDuration(host, item, g) {
        if (host._detTimer) { clearInterval(host._detTimer); host._detTimer = null; }
        if (!g || !g.created_at || this._isFinished(g.status)) return;
        const row = [...host.querySelectorAll('.det-row')].find(r => {
          const k = r.querySelector('.k');
          return k && k.textContent === '耗时';
        });
        if (!row) return;
        const cell = row.lastElementChild;
        const hidden = el => { for (let n = el; n; n = n.parentElement) { if (n.hidden) return true; } return false; };
        host._detTimer = setInterval(() => {
          if (!host.isConnected || hidden(host)) { clearInterval(host._detTimer); host._detTimer = null; return; }
          if (window.__spaActivity && !window.__spaActivity.visible()) return;   // 切走的页不空转，回来下一秒自己补上
          const sec = Math.max(0, Math.round((Date.now() - new Date(g.created_at)) / 1000));
          cell.textContent = window.Wb.fmtSec(sec) + '（进行中）';
        }, 1000);
      },
      /* 进行中的任务：进度只在接口里 —— 每 5 秒回源一次，只把「进度(%)」那一行原地换掉
         （整块重画会把展开的参考图、滚到的位置与选中的文字甩掉）。跑完 / 失败再整块重画一次收尾。
         进度条与状态行的「实时」就靠这一份；关掉面板、切走页面、任务结束都会停表。 */
      _liveProgress(host, item, g) {
        if (host._detProgTimer) { clearInterval(host._detProgTimer); host._detProgTimer = null; }
        if (!g || this._isFinished(g.status)) return;
        const c = this.cfg;
        const prov = c.provider ? c.provider(item) : null;
        const id = c.taskId ? c.taskId(item) : '';
        if (!prov || !id || !prov.endpoints) return;
        const seq = host._detSeq;
        const hidden = el => { for (let n = el; n; n = n.parentElement) { if (n.hidden) return true; } return false; };
        const stop = () => { clearInterval(host._detProgTimer); host._detProgTimer = null; };
        const gone = () => !host.isConnected || host._detSeq !== seq || hidden(host) || !host.offsetParent;
        host._detProgTimer = setInterval(async () => {
          if (gone()) { stop(); return; }
          if (window.__spaActivity && !window.__spaActivity.visible()) return;
          if (host._detProgBusy) return;               // 上一轮还没回来就不叠发
          host._detProgBusy = true;
          this._cache.delete(prov.id + '|' + id);        // 绕过「进行中 5 秒」那一档缓存，这一轮要的是最新进度
          let fresh = null;
          try { fresh = await this._fetch(item); } catch (e) { host._detProgBusy = false; return; }
          host._detProgBusy = false;
          if (gone()) { stop(); return; }
          if (!fresh) return;
          const p = window.Api.parseItem(prov, fresh);
          const val = (p && p.progress != null) ? p.progress : (fresh.progress != null ? fresh.progress : null);
          const row = [...host.querySelectorAll('.det-row')].find(r => {
            const k = r.querySelector('.k');
            return k && k.textContent === '进度(%)';
          });
          if (row && val != null) {
            const cell = row.lastElementChild;
            if (cell && cell.textContent !== String(val)) cell.textContent = String(val);
          }
          if (!p || p.done || p.failed) { stop(); this.render(item, host); }
        }, 5000);
      },
      async render(item, host) {
        if (!host || !item) return;
        /* 一块面板只认「最后一次点开的那一条」。详情与提示词归档都是异步的：
           A 还在路上时用户去点 B，A 的回话后到就把 B 的面板写成了 A 的内容 ——
           原来只判 host.isConnected，而面板一直连在文档上，拦不住这种覆盖。
           序号在每次重画开头自增，回话到达时不再是最新那一份就直接丢弃。 */
        const seq = (host._detSeq || 0) + 1;
        host._detSeq = seq; host._detItem = item;
        const c = this.cfg;
        const prompt = String((c.prompt ? c.prompt(item) : item.prompt) || '');
        const pv = Wb.promptViews({
          prompt,
          promptLang: item.promptLang || '',
          promptAlt: item.promptAlt || '',
          promptAltLang: item.promptAltLang || '',
        });
        host._pv = pv;
        host.innerHTML = this._shell(pv);
        /* 提示词的按钮不等平台详情：画出来这一刻就接线（详情那一段到了再补参数行）。 */
        this._bindPrompt(host);
        /* 卡上那份可能来自本机归档的 300 字索引（平台接口不返回提示词的家尤其如此）：
           详情要的是全文，所以只要拿得到任务号就回源问一次 —— 归档那份更长才替换。 */
        {
          const id = c.taskId ? c.taskId(item) : (item.genId || item.id || '');
          if (id) this._upgradePrompt(host, item.provider, id, prompt, seq);
        }
        const body = host.querySelector('.det-body');
        const extra = host.querySelector('.det-extra');
        let g = null, err = '';
        try { g = await this._fetch(item); }
        catch (e) { err = '详情读取失败：' + e.message + '（以下为本机记录）'; }
        if (!host.isConnected || host._detSeq !== seq) return;   // 面板关掉了，或已经被别的条目重画过
        body.innerHTML = (err ? '<div class="det-row"><span class="k">详情</span><span>' + esc(err) + '</span></div>' : '')
          + this._rowsHTML(this._rows(item, g));
        extra.innerHTML = this._extraHTML(item, g);
        this._bind(host, item, g);
        this._liveDuration(host, item, g);
        this._liveProgress(host, item, g);
        if (c.onData) { try { c.onData(item, g); } catch (e) {} }
      },
    },

  };
}
