/* 接口层 · Api 本机落盘/缓存/retrieve/轮询，门面装配见 ../api.js（经典脚本，排在门面之前加载）。 */
function createApiTasks(S) {
  const { BALANCE_RE, LIST_SNAP, LIST_SNAP_TTL, RETRIEVED, RETRIEVE_TTL, rawFetch, withHint } = S;
  return {
    /* 弹系统自带的文件夹选择框，让用户点着挑一个目录回来。
       浏览器自己给不了真实路径（`<input webkitdirectory>` 只给文件夹名、File System Access
       给的是存不下来的句柄），所以这条路必须由**本机代理**去弹 —— 拿到的是一条真路径字符串，
       能存进设置、能发给代理、刷新后还在。
       `retry: 0` 是硬要求：这是 POST 且没有幂等键，而每一次重试都会在用户屏幕上**再弹一个框**。
       超时要给足 5 分钟（代理那边也是 5 分钟），用户是在慢慢翻目录，不是网络慢。 */
    async pickDir({ title, start } = {}) {
      return rawFetch('/pick-dir', {
        method: 'POST', retry: 0, timeout: 5.5 * 60 * 1000,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title || '', start: start || '' }),
      });
    },
    /* 提示词补显示：平台不返回 prompt 时，从归档索引里取（见 PromptLog，同步读内存缓存）
       先按「平台|任务号」精确查，再退到只按任务号查 —— 归档里写的平台名可能和列表来源不是一套
       （媒体路由把同一上游的条目归到另一个 provider id），只查前者就会误报「本机没归档」。 */
    promptFor(provId, id) {
      const P = window.PromptLog;
      if (!P || !id) return '';
      return P.cached(provId, id) || P.cachedById(id) || '';
    },
    /* 对照稿补显示：与 promptFor 同一把尺（PromptLog 的另一半缓存）。有才返回
       { alt, lang, altLang }，没有返回 null —— 显示层凭它画不带切换钮的那条路。 */
    promptAltFor(provId, id) {
      const P = window.PromptLog;
      if (!P || !id) return null;
      return P.altCached(provId, id) || P.altCachedById(id) || null;
    },
    /* 对照稿的**整份**（详情回源那一路）：findByTask 取全文时对照稿随同一次请求进了
       PromptLog 的整份缓存，这里只递读取口 —— ui 层读 domain 的公共面都走这一层门面。 */
    promptAltFullFor(id) {
      const P = window.PromptLog;
      if (!P || !id) return null;
      return P.fullAltOf(id) || null;
    },
    /* 本地生成产物落盘：同步返回的二进制（语音等）存成本机资产，返回 { id, url, ... }
       大类型代理按扩展名 / mime 现算（图片、视频、音频都存得住），media_type 只在两者都认不出时才用。 */
  /* 大文件直传：Blob / File 直接作请求体（octet-stream），XHR 自带 upload.onprogress 真进度。
     base64 那条路对 100MB 的视频要付出 ~5× 峰值内存（raw / base64 / JSON / 解码各一份），
     超过 8MB 的素材走这一条；小文件仍走 saveLocalAsset（省一次建连）。 */
  saveLocalAssetStream({ blob, name, mime, format, meta, onProgress }) {
    return new Promise((resolve, reject) => {
      if (!blob || !blob.size) { reject(new Error('这份素材的字节是空的')); return; }
      const q = new URLSearchParams();
      q.set('name', String(name || ''));
      q.set('mime', String(mime || blob.type || ''));
      q.set('format', String(format || ''));
      try { q.set('meta', encodeURIComponent(JSON.stringify(meta || {}))); } catch (e) { q.set('meta', '{}'); }
      const xhr = new window.XMLHttpRequest();
      xhr.open('POST', '/local-assets/stream?' + q.toString());
      xhr.responseType = 'json';
      if (onProgress) {
        xhr.upload.onprogress = e => { if (e.lengthComputable) { try { onProgress(e.loaded, e.total); } catch (err) { /* 进度回调不许打断上传 */ } } };
      }
      xhr.onload = () => {
        const d = xhr.response || null;
        if (xhr.status >= 200 && xhr.status < 300 && d && (d.id || d.assetId)) { resolve(d); return; }
        const msg = (d && d.error && d.error.message) || ('HTTP ' + xhr.status);
        reject(Object.assign(new Error(msg), { status: xhr.status }));
      };
      xhr.onerror = () => reject(Object.assign(new Error('网络中断，上传没完成'), { status: 0 }));
      xhr.timeout = 10 * 60 * 1000;
      xhr.ontimeout = () => reject(Object.assign(new Error('上传超时（10 分钟），没完成'), { status: 0 }));
      xhr.send(blob);
    });
  },
  async saveLocalAsset({ name, mime, format, data, meta, media_type }) {
      return rawFetch('/local-assets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, mime, format, data, media_type, meta: meta || {} }),
      });
    },
    /* 自动镜像的新通道：浏览器只递「从哪取」，字节由本地代理流式落盘。
       旧代理没有这一条 → 404，调用方回退到 base64 那条；大文件不会再在浏览器里
       经历 Blob → base64 → fetch body 的 5 倍内存放大。 */
    async saveLocalFromUrl({ url, name, mime, format, meta, media_type }) {
      return rawFetch('/local-assets/from-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, name, mime, format, media_type, meta: meta || {} }),
        timeout: 10 * 60 * 1000,   // 大文件也要有总上限，代理卡住不能永久占镜像队列
        retry: 0,
      });
    },
    /* 代理端缓存（缩略图 / 切片帧）：与浏览器 origin 无关的一份持久层。
       键走查询参数（可能含 / ? : 与中文）；字节原样存取；清空走不带 key 的 DELETE。 */
    cacheGet(t, key) {
      return netFetch('/cache/' + t + '?key=' + encodeURIComponent(key), { credentials: 'same-origin', timeout: 15000, retry: 0 })
        .then(r => (r.ok ? r.blob() : null))
        .catch(() => null);
    },
    cachePut(t, key, bytes) {
      return netFetch('/cache/' + t + '?key=' + encodeURIComponent(key), {
        method: 'PUT', credentials: 'same-origin', timeout: 30000, retry: 0,
        headers: { 'Content-Type': 'application/octet-stream' },
        body: bytes,
      }).then(r => r.ok).catch(() => false);
    },
    cacheDel(t, key) {
      return netFetch('/cache/' + t + '?key=' + encodeURIComponent(key), { method: 'DELETE', credentials: 'same-origin', timeout: 15000, retry: 0 })
        .then(r => (r.ok ? r.json() : { ok: false }))
        .catch(() => ({ ok: false }));
    },
    cacheClear(t) {
      return netFetch('/cache/' + t, { method: 'DELETE', credentials: 'same-origin', timeout: 30000, retry: 0 })
        .then(r => (r.ok ? r.json() : { ok: false }))
        .catch(() => ({ ok: false }));
    },
    /* 按一批 key 取（首屏只拉当前页用到的那几十条，不整表）：GET ?keys=k1,k2 → { items } */
    cacheGetMany(t, keys) {
      const list = (Array.isArray(keys) ? keys : []).filter(Boolean).slice(0, 500);
      if (!list.length) return Promise.resolve([]);
      return netFetch('/cache/' + t + '?keys=' + list.map(encodeURIComponent).join(','), { credentials: 'same-origin', timeout: 30000, retry: 0 })
        .then(r => (r.ok ? r.json() : { items: [] }))
        .then(j => (Array.isArray(j && j.items) ? j.items : []))
        .catch(() => []);
    },
    /* 整表拉回（暖启动）：GET 不带 key → { items: [{k, v, ts}] } */
    cacheAll(t) {
      return netFetch('/cache/' + t, { credentials: 'same-origin', timeout: 60000, retry: 0 })
        .then(r => (r.ok ? r.json() : { items: [] }))
        .then(j => (Array.isArray(j && j.items) ? j.items : []))
        .catch(() => []);
    },
    /* 取响应里的点路径（'choices.0.message.audio.data'），数组下标也支持 */
    pickPath(raw, path) {
      return String(path || '').split('.').reduce((v, k) => (v == null ? undefined : v[/^\d+$/.test(k) ? Number(k) : k]), raw);
    },
    /* 同步返回的产物：OpenAI 兼容生图（POST {base}/images/generations）当场就把图给回来，
       没有任务号、没有轮询 —— 以前这一类平台只能等一个永远不会出现的任务号。
       三个字段名由 registry 的 create.sync 声明（items 数组的位置、url 字段、b64 字段），
       页面照声明取数，不按平台 id 分支；没声明 sync 的平台这里返回 null，走原来的「建任务→轮询」。
       返回 [{url}|{b64}]：url 多半带有效期（SiliconFlow 1 小时），所以调用方要**当场取回字节**存本机，
       不能把外链直接塞进列表 —— 明天打开就全是一排裂图。 */
    syncMedia(prov, res) {
      const s = (prov && prov.create && prov.create.sync) || null;
      if (!s || !res) return null;
      const arr = this.pickPath(res, s.items);
      if (!Array.isArray(arr) || !arr.length) return null;
      const out = [];
      arr.forEach(it => {
        if (it == null) return;
        if (typeof it === 'string') { out.push({ url: it }); return; }
        const url = s.url ? this.pickPath(it, s.url) : it.url;
        const b64 = s.b64 ? this.pickPath(it, s.b64) : it.b64_json;
        if (url) out.push({ url: String(url) });
        else if (b64) out.push({ b64: String(b64) });
      });
      return out.length ? out : null;
    },
    /* ---- 通用 retrieve 环节：产物不是直接给地址，而是先给一个「文件号」----------------
       有一族平台的产物**不给可播放地址**，只给一个 file_id / handle，要再换一次接口才拿得到
       （MiniMax 的 /v1/files/retrieve 就是这一族；很多平台的「文件下载」接口也是）。
       这一族以前只能整个平台不接：产物字段空着 → 任务卡在「生成中」，或者列表里根本没有文件。
       registry 用两处声明表达它，页面与轮询器**只调这两个入口**，不按平台 id 分支：
         endpoints.retrieve = '/v1/files/retrieve?file_id={id}'   ← {id} 在 query 里也照样替换
         retrieve: { idFrom: 'file_id', urlFrom: 'file.download_url' }
       换回来的地址写进条目的 __url，parseItem / normalize 读不到产物地址时兜底用它。
       声明了 idFrom 却没声明 endpoints.retrieve（或者平台压根没这一族）时一律返回 null，
       调用方按「没换到地址」处理，不猜字段、不按平台 id 补判据。 */
    async retrieveItem(prov, raw, taskId) {
      const cfg = (prov && prov.retrieve) || null;
      if (!cfg || !raw || typeof raw !== 'object') return null;
      if (!(prov.endpoints && prov.endpoints.retrieve)) return null;
      let fid = this.pickPath(raw, cfg.idFrom || 'file_id');
      /* taskFallback：回包里没有任务号时用轮询的任务号（拾帧的 /result 只给 pickup_url，
         换地址却要用 job_id —— 轮到这一条时任务号就在手上，从 pollTask 一路递下来）。 */
      if ((fid == null || fid === '' || typeof fid === 'object') && cfg.taskFallback && taskId != null && taskId !== '') {
        fid = taskId;
      }
      if (fid == null || fid === '' || typeof fid === 'object') return null;
      const key = (prov.id || prov.relay || '?') + '|' + fid;
      const hit = RETRIEVED.get(key);
      if (hit) {
        if (Date.now() - hit.at < RETRIEVE_TTL) return hit.promise ? hit.promise : hit.url;
        RETRIEVED.delete(key);                       // 过期了重问（签名地址多半也过期了）
      }
      if (RETRIEVED.size > 200) RETRIEVED.delete(RETRIEVED.keys().next().value);
      const promise = this.request(prov, 'retrieve', { id: String(fid), noCache: true })
        .then(d => {
          const u = this.pickPath(d, cfg.urlFrom || 'file.download_url');
          if (u == null || typeof u === 'object') {
            /* 没换到地址不缓存：拾帧排队中 /result 回 ready:false、没有 pickup_url。
               缓存一个 null 六十秒会让「刚完成那一刻」也读这个空值，白等一轮 TTL。 */
            RETRIEVED.delete(key);
            return null;
          }
          const s = String(u);
          RETRIEVED.set(key, { at: Date.now(), url: s });
          return s;
        })
        .catch(() => { RETRIEVED.delete(key); return null; });      // 失败不缓存：下一轮重问
      RETRIEVED.set(key, { at: Date.now(), url: null, promise });
      return promise;
    },
    /* 把一条轮询/列表响应里的文件号换成真实地址（就地写 raw.__url）。
       已经能从 list.map 直接取到产物地址的条目不额外问一次（省一轮请求）。
       taskId：回包没有任务号时给 retrieveItem 兜底（见 retrieve.taskFallback）。 */
    async resolveItem(prov, raw, taskId) {
      if (!raw || typeof raw !== 'object' || raw.__url) return raw;
      if (!(prov && prov.retrieve)) return raw;
      const mapped = this.pick(raw, ((prov.list || {}).map || {}).outputUrl);
      if (mapped) return raw;                        // 平台这次直接给了地址：不用再换
      const url = await this.retrieveItem(prov, raw, taskId);
      if (url) raw.__url = url;
      return raw;
    },
    /* 「这一家到底取不取得消」的唯一判据：注册表有没有声明 cancel 端点。
       界面按它决定画 active 还是 disabled 的取消按钮，调用点不要再自己比平台 id。 */
    canCancel(prov) {
      return !!(prov && prov.endpoints && prov.endpoints.cancel);
    },
    async cancel(prov, id) {
      return this.request(prov, 'cancel', { id, method: (prov && prov.cancelMethod) || 'POST' });
    },
    /* 详情：优先 detail 端点，没声明就用 poll */
    async detail(prov, id) {
      const hasDetail = prov && prov.endpoints && prov.endpoints.detail;
      return this.request(prov, hasDetail ? 'detail' : 'poll', { id });
    },
    /* 轮询单条任务：返回 { raw, p }（p = parseItem 结果，可能为 null）。
       优先用 detail/poll 端点；**端点不可用时退回列表端点按任务号找** ——
       VGENV 的 /v2/videos/{id} 实测是 404 空壳错误（只有 statusCode/code/message），
       只认它的后果是「任务永远停在排队中」，而且 404 还会被误判成「任务已被清理」把任务号清掉，
       于是同一个任务在界面上裂成两张：一张假的失败卡 + 列表里真实的已完成卡。
       平台也可以用 registry 的 provider.pollVia:'list' 直接声明走列表。 */
    async pollTask(prov, id) {
      const viaList = String((prov && prov.pollVia) || '') === 'list';
      let firstErr = null;
      if (!viaList) {
        try {
          const detail = await this.detail(prov, id);
          /* retrieve 换地址只在 done 时做：拾帧的 /result 在未完成时回 ready:false、没有 pickup_url，
             排队中就去换只会白打一轮（且换不到）。用 classifyStatus 读状态（纯函数、无副作用）——
             不能先 parseItem 一遍再看 done，那会让 done 那一条在换地址之前就按空地址 offer 一次下载。
             taskId 递下去，供回包里没有任务号的平台（taskFallback）兜底。 */
          const lspec = (prov && prov.list) || {};
          const st = classifyStatus(lspec, this.pick(detail, ((lspec.map || {}).status) || ''));
          const raw = st === 'done' ? await this.resolveItem(prov, detail, id) : detail;
          const p = this.parseItem(prov, raw);
          if (p && p.status) return { raw: raw, p: p };
          // 响应里没有状态字段（平台没实现详情接口）→ 落到下面的列表兜底
        } catch (e) { firstErr = e; }
      }
      const spec = (prov && prov.list) || {};
      if (!spec || !prov.endpoints || !prov.endpoints.list) {
        if (firstErr) throw firstErr;                       // 既没有列表声明又请求失败：如实抛出
        return { raw: null, p: null };
      }
      const query = new URLSearchParams();
      query.set(spec.limitParam || 'limit', String(spec.limit || LIST_LIMIT_DEF));
      let d = await this.request(prov, 'list', { query, noCache: true });
      const items = (spec.dataField ? d[spec.dataField] : d.data) || [];
      const idPath = (spec.map || {}).id || 'id';
      let raw = items.find(x => String(this.pick(x, idPath)) === String(id));
      /* 第一页没找到时按游标继续翻（最多再翻 2 页）：
         「一页到底」的平台翻不动，但列表很长时老任务只在后面几页，
         只查第一页会把它误判成「平台已清理」→ 卡片被结掉、任务号被清掉。 */
      let cursor = this.listCursor(prov, d);
      for (let page = 0; !raw && cursor && page < 2; page++) {
        const q2 = new URLSearchParams();
        q2.set(spec.limitParam || 'limit', String(spec.limit || LIST_LIMIT_DEF));
        q2.set(spec.cursorParam || 'cursor', String(cursor));
        d = await this.request(prov, 'list', { query: q2, noCache: true });
        const more = (spec.dataField ? d[spec.dataField] : d.data) || [];
        raw = more.find(x => String(this.pick(x, idPath)) === String(id));
        const next = this.listCursor(prov, d);
        if (!next || String(next) === String(cursor)) break;      // 游标没前进 → 到底
        cursor = next;
      }
      /* 文件号 → 真实地址：拿到条目后统一换一次（同一轮里同一个 file_id 只问一次）。
         没换到的照原样交给 parseItem —— 它会按「成功但产物字段空着」继续判成生成中，下一轮再换。 */
      if (raw) await this.resolveItem(prov, raw);
      return { raw: raw || null, p: raw ? this.parseItem(prov, raw) : null };
    },
    /* 列表下一页游标：registry 声明的 cursorField 优先（显式声明成空串 = 这接口不支持翻页，认了）。
       声明的字段在响应里没有时现认几个常见名字 —— 只翻第一页的话，稍老的任务在第一页找不到，
       会被误判成「平台已清理」而结掉、清掉任务号。 */
    listCursor(prov, d) {
      if (!d || typeof d !== 'object') return null;
      const cf = ((prov && prov.list) || {}).cursorField;
      if (cf === '') return null;
      const keys = ['next_cursor', 'nextCursor', 'next_token', 'nextToken', 'next_page', 'nextPage', 'next'];
      if (cf && !keys.includes(cf)) keys.unshift(cf);
      const at = o => { for (const k of keys) { const v = o && o[k]; if (v != null && v !== '') return String(v); } return null; };
      return at(d) || at(d.pagination) || at(d.meta);
    },
    /* 批量取状态：一次问回多个任务的状态（轮询器一轮里会对每个在跑的任务各调一次）。
       · 有 detail 端点的平台 → 逐条问（语义与 pollTask 完全一致，单条失败不影响同一批里的其它条）；
       · registry 声明了 pollVia:'list' 的平台（VGENV）→ **一次列表请求解出这一批**：
         逐条问的话 N 个任务每轮就是 N 次「100 条的列表」请求（VGENV 列表实测 2.4 秒/次），
         上游被打爆、请求互相排队，状态反而更不准 —— 一条都刷不出来还一直转圈。
       同一轮（LIST_SNAP_TTL 内）的多次调用共用同一份列表快照，所以 N 条任务只打一次列表。
       返回 Map<任务号, { raw, p }>；单条出错写 { error }（页面按 404/查不到分别处置）。 */
    async pollMany(prov, ids) {
      const A = this;
      const want = [...new Set((ids || []).filter(Boolean).map(String))];
      const out = new Map();
      if (!want.length) return out;
      const spec = (prov && prov.list) || {};
      const viaList = String((prov && prov.pollVia) || '') === 'list';
      if (viaList && prov.endpoints && prov.endpoints.list) {
        const idPath = (spec.map || {}).id || 'id';
        const rows = d => (Array.isArray(d) ? d : ((d && (spec.dataField ? d[spec.dataField] : d.data)) || []));
        const snap = (key, build) => {          // 同一轮里的调用共用一次请求
          const now = Date.now(), hit = LIST_SNAP.get(key);
          if (hit && now - hit.at < LIST_SNAP_TTL) return hit.promise;
          const promise = build();
          LIST_SNAP.set(key, { at: now, promise });
          promise.catch(() => LIST_SNAP.delete(key));      // 失败不缓存，下一轮重新打
          return promise;
        };
        const pid = prov.id || prov.relay || 'list';
        const q1 = new URLSearchParams();
        q1.set(spec.limitParam || 'limit', String(spec.limit || LIST_LIMIT_DEF));
        /* 状态刷新用代理的短缓存（列表端点的 cacheTtl）就够：视频生成以分钟计，
           为「快 2 秒」把上游那份 100 条列表每 4 秒重拉一遍不值当。 */
        const page1 = await snap(pid + '|p1', () => A.request(prov, 'list', { query: q1 }));
        const found = new Map();
        rows(page1).forEach(x => { const id = String(A.pick(x, idPath)); if (want.includes(id)) found.set(id, x); });
        /* 第一页没找全的按游标继续翻（最多再翻 2 页，与 pollTask 同一口径：
           列表很长时老任务只在后面几页）。 */
        const cursor0 = A.listCursor(prov, page1);
        if (cursor0 && want.some(id => !found.has(id))) {
          const pages = await snap(pid + '|more', async () => {
            const acc = [];
            let cursor = cursor0;
            for (let i = 0; i < 2 && cursor; i++) {
              const q = new URLSearchParams();
              q.set(spec.limitParam || 'limit', String(spec.limit || LIST_LIMIT_DEF));
              q.set(spec.cursorParam || 'cursor', String(cursor));
              const d = await A.request(prov, 'list', { query: q });
              acc.push(d);
              const next = A.listCursor(prov, d);
              if (!next || String(next) === String(cursor)) break;      // 游标没前进 → 到底
              cursor = next;
            }
            return acc;
          });
          pages.forEach(d => rows(d).forEach(x => {
            const id = String(A.pick(x, idPath));
            if (want.includes(id) && !found.has(id)) found.set(id, x);
          }));
        }
        /* 走列表拿状态的这族平台，产物也可能只给文件号：统一换一次再解析。
           任务号一并递下去，回包没号时（taskFallback）拿它兜底。 */
        await Promise.all([...found.entries()].map(([id, r]) => A.resolveItem(prov, r, id)));
        want.forEach(id => { const raw = found.get(id); if (raw) out.set(id, { raw, p: A.parseItem(prov, raw) }); });
        return out;      // 没找到的就不进 Map —— 页面据此判断「列表里查不到这条任务」
      }
      await Promise.all(want.map(async id => {
        try { const r = await A.pollTask(prov, id); out.set(id, { raw: (r && r.raw) || null, p: (r && r.p) || null }); }
        catch (e) { out.set(id, { error: e }); }
      }));
      return out;
    },
    /* 余额：按 balance.style 解析成统一结构 { unit, available, frozen, spent?, note?, ok, err? }
       —— 文字与语音类**不按类型过滤**（以前只有图片/视频平台声明了 credits，文字/语音一家都画不出来）。
       每种 style 自己从 raw 取数，**不要都挤在 entry 上**：OpenRouter 回 { data:{…} }（对象）、
       DeepSeek 回 { balance_infos:[…] }（数组），两者都过不了下面那条「数组取第一项 / data[0]」的
       通用入口，硬套进去只会读出一个空对象，然后侧栏显示「获取失败」。 */
    /* 这一次是不是「余额 / 额度不够」（判据 BALANCE_RE，全站一份）。
       页面据此把「去用量与余额」那个入口也画出来 —— 只给一句「先到用量与余额页看看」
       而那页还得自己找，等于没说。 */
    isBalanceErr(e) { return BALANCE_RE.test(String(errText(e)|| '')); },
    /* 错误文本 / 错误对象：全站一处（settings / studio / asr / search / actions 都只读这里）。
       `Net.errorText` 负责解析代理回包的形状；这一层只补两个域级约定：
       ① 没给一句话时给出这一路请求的兜底；② 平台回的错误码与 HTTP 状态原样带上（搜索页要分档）。 */
    errText(e, fallback) { return withHint(errText(e, fallback)); },
    errOf(e, fallback) {
      const x = new Error(errText(e, fallback || '请求失败'));
      if (e && e.data && e.data.kind) x.kind = e.data.kind;
      if (e && e.status) x.status = e.status;
      return x;
    },
  };
}
