/* DataSync — 与本地代理的数据文件同步（信封 ts、体积 + 逐字节对账、突发写合并、整包备份）。
   从 web/ui/ui.js 拆出；依赖 Store / Kv / Net / Toast，加载顺序在这四个之后。 */
(function () {
  /* 整包备份的格式版本：导出写它、导入只认它。
     v2 起包里多一段 `server`（/backup/export 出的整份状态快照：业务键、资产索引、
     提示词归档，不含密钥），所以「本机数据文件」也跟着包走 —— v1 那种只带
     浏览器 localStorage/IndexedDB 的包不是一份完整备份。旧形状一律拒绝，不做双读兼容。 */
  const PACK_VERSION = 2;
  /* 哪些键跟着 `.data` 走只由 ui.js 的 UI_PREFS 答（三节声明 + 显式标记）。
     认不出的一律不同步；声明还没求值时宁可这一轮不同步，也不让 DataSync 整块挂掉。
     顺序判据在 tests/settings-schema.cjs。 */
  const syncable = key => !!key
    && !!(window.UI_PREFS && window.UI_PREFS.syncOf) && window.UI_PREFS.syncOf(key);


  const TOL = 3000;                          // 容忍 3 秒的时钟/写入误差，避免两边来回覆盖
  const pending = new Map();                 // key → { t: 定时器, body: 待发内容（null = 删除） }
  const sanitize = k => k.replace(/[^A-Za-z0-9_-]/g, '_');
  /* 不进 localStorage 的镜像键：本体在 IndexedDB（导演台工作区），页面把快照单独递给我们。
     下面 queue 里那道「发送前再比一眼本机当前值」的闸门对它们没有意义 —— 本机根本没有这个值，
     一比就永远「不一致」，镜像静默不落地（踩过：.data/workspace.json 停在两天前，
     换机器 / 清过浏览器缓存时恢复出来的是旧工作区，签名外链的换新也白做）。 */
  const NO_LOCAL = new Set(['workspace']);
  /* 「这条待发的内容还是不是本机的当前值」——**一处判据，三个调用点**
     （queue 的定时器 / flush / flushKeepalive 都问它）。
     以前三处各写一遍，其中只有 queue 那份带了 NO_LOCAL 豁免，于是：
     保存工程 → 800ms 内切页或切标签 → flushKeepalive 认为「本机没有这个值，不一致」
     → 把这次保存当过期任务丢掉（.data/workspace.json 停在旧内容）；
     就算当时没丢、后来进了死信，boot 里的补传（:2551 那个 flush）也会用同样的理由再丢一次 ——
     「上次没送出去的任务这里补一次」对 workspace 永远补不上。 */
  const diverged = (key, body) => {
    const cur = window.LS.get(key);
    const stale = body == null ? (cur != null && cur !== '') : cur !== body;
    return stale && !NO_LOCAL.has(key);
  };


  /* 多标签页写同一份 `.data`：以前两个标签页同时 flush 就是最后的那个覆盖前面的。
     浏览器支持 Web Locks 时把每一次写入串起来（单个键仍是最新值赢，但不再交叉写坏整表）；
     不支持就保持原样（不能因为少一个 API 让设置完全存不了）。 */
  function withDataLock(fn) {
    try {
      if (typeof navigator !== 'undefined' && navigator.locks && navigator.locks.request) {
        return navigator.locks.request('wb-data-write', fn);
      }
    } catch (e) {}
    return Promise.resolve().then(fn);
  }
  async function putData(key, body) {
    return withDataLock(async () => {
      const r = await window.Net.fetch('/data/' + encodeURIComponent(sanitize(key)), {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body, timeout: 15000, retry: 0,
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    });
  }
  /* 一次请求写多键：服务端只落一次盘（state.json 11MB，逐把写就是逐把整包重写 + fsync）。
     与 putData 同样过 data 写锁，避免和单键写交叉。键名按落盘口径 sanitize。 */
  async function putBatch(items) {
    if (!items || !items.length) return 0;
    return withDataLock(async () => {
      const r = await window.Net.fetch('/data/batch', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: items.map(x => ({ key: sanitize(x.key), body: x.body })) }),
        timeout: 15000, retry: 0,
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      return Number(j && j.written) || 0;
    });
  }
  async function delData(key) {
    return withDataLock(async () => {
      const r = await window.Net.fetch('/data/' + encodeURIComponent(sanitize(key)), { method: 'DELETE', timeout: 15000, retry: 0 });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return true;
    });
  }
  /* 读回某个数据文件的内容，**返回原始文本**。
     不能假设是 JSON：同步的键里有一半存的是普通字符串
     （dir_theme=dark、sk_polish_*=提示词文本、sk_key_*=密钥、page_mode_=page…），
     JSON.parse 会直接抛错。需要对象的地方由调用方自己 JSON.parse。 */
  async function getData(key) {
    const r = await window.Net.fetch('/data/' + encodeURIComponent(sanitize(key)), { timeout: 15000, retry: 0 });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  }

  let mirrorBroken = false;                  // 已经提示过一次就别刷屏
  /* 突发写合并：同一个键 800ms 内只发最后一次（导演台每 500ms 就去抖保存，直接发会把代理刷爆）。
     队列里连**内容**一起记下来：body 为 null 表示「本地删了」，flush 时必须走删除接口 ——
     以前队列只记定时器、flush 时再去读 localStorage，删除任务就被丢掉了
     （服务器文件没删 → 下次 boot 把已删数据又拉回本地）。
     tries = 已经失败几次：失败**不能把任务丢掉**（以前一失败就只剩一句 Toast，
     那份修改永远停在浏览器里，代理重启/网络抖一下就算白写），
     按 800ms×3 的退避重试，最多 4 次；本地 localStorage 始终是写成功的，所以只是「晚一点落盘」。 */
  const RETRY_MAX = 4;
  /* 对账（boot）跑完之前，本地写入先进暂存表，不立刻镜像到 .data/。
     boot 的拉取是异步的：一个刚打开的页面 —— 尤其是一个全新的浏览器上下文
     （自动化验证、换机器、清过浏览器数据）—— 完全可能在读到数据文件之前就写了一次
     「它以为的内容」。那次写走的是「最后写入者赢」，会把还没读到的真实数据整个顶掉
     （收藏就是这么被清空的）。
     对账结束后统一补发：queue 本来就会比对本机当前值，
     已经被 boot 覆盖掉的过期暂存自然丢弃，真正属于本机的修改照常落盘。 */
  let booting = false;
  const held = new Map();                        // key → 待发内容（null = 删除）
  function releaseHeld() {
    const jobs = [...held.entries()];
    held.clear();
    for (const [k, body] of jobs) queue(k, body);
  }
  function queue(key, body, tries) {
    /* 队列按**落盘文件名**（sanitize 后）合并，但「本机当前值」必须用**原始键**比：
       含点的键（page_size_*.<x> 之类）sanitize 成下划线之后 localStorage 里根本没有，
       diverged 永远判「不一致」，那一份修改就被静默丢掉。 */
    const k = sanitize(key);
    const raw = String(key);
    const payload = body == null ? null : String(body);
    if (booting && !tries) { held.set(raw, payload); return; }
    const prev = pending.get(k);
    if (prev) clearTimeout(prev.t);
    const n = tries || 0;
    const t = setTimeout(async () => {
      pending.delete(k);
      /* 发之前再看一眼本机当前值：合并窗口里如果值被别处改写（例如 boot 刚从服务器拉回更新的一份），
         这条任务就已经过期，发出去会把旧的盖给新的。判据在 diverged 一处（NO_LOCAL 那些键本机没有值，不比）。 */
      if (diverged(raw, payload)) return;
      try {
        if (payload == null) await delData(k);
        else await putData(k, payload);
      } catch (e) {
        if (n < RETRY_MAX) {
          queue(raw, payload, n + 1);
        } else {
          /* 重试也用完：把任务**留在队列里**（没有定时器的死信），
             下次开页面（boot 里的 flush）或去设置页点同步时还会再试一次。
             以前这里是直接丢弃 + 一句 Toast，删除类任务一丢就永远丢了 ——
             服务器那份还在，之后每次启动都被它把已删的数据拉回浏览器。 */
          pending.set(k, { t: 0, body: payload, tries: n, failed: e.message, key: raw });
          if (!mirrorBroken) {
            mirrorBroken = true;
            if (window.Toast) window.Toast.warn('本机已保存，但没落到数据文件：' + e.message + '（到「设置 → 数据与同步」重试）');
          }
        }
      }
    }, n ? Math.min(20000, 800 * Math.pow(3, n)) : 800);
    pending.set(k, { t, body: payload, tries: n, key: raw });
  }
  /* 关页面 / 切到后台时把还没发出去的写送出去：
     800ms 合并窗口 + 网络往返经常来不及，「改完就关标签页」那一次修改会丢。
     keepalive 让浏览器在页面卸载后仍把请求发完（单请求上限约 64KB，超了只能尽力而为 ——
     真正的兜底是 boot() 里「本地比服务器新就补传」那段）。 */
  function flushKeepalive() {
    const jobs = [...pending.entries()];
    if (!jobs.length) return;
    for (const [key, job] of jobs) {
      clearTimeout(job.t);
      /* 和 queue 的定时器、flush 一样先过 diverged：boot 对账期间暂存的写补发之后，
         页面经常马上被刷新一次（changed→reload），这条任务很可能已经被服务器那份覆盖，
         不做这一步就会把「拉回真实数据之前那份误写」用 keepalive 送出去，用户数据又被顶掉。 */
      if (diverged(job.key || key, job.body)) continue;
      const url = '/data/' + encodeURIComponent(key);
      const keep = job.body == null || job.body.length < 60000;
      try {
        fetch(url, job.body == null
          ? { method: 'DELETE', keepalive: keep }
          : { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: job.body, keepalive: keep });
      } catch {}
    }
    pending.clear();
  }
  window.addEventListener('pagehide', flushKeepalive);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushKeepalive(); });
  /* 从服务器写回本地的值不要再镜像一次：钩子会把刚拉下来的内容又 PUT 回服务器，
     于是「只是拉了一份一样的数据」也把服务器文件的 mtime 顶新 ——
     两边的新旧关系被自己搅乱，还会白白多发 N 个请求。 */
  let selfWrite = false;
  function localSet(key, value) {
    selfWrite = true;
    try { localStorage.setItem(key, value); } finally { selfWrite = false; }
  }
  /* 统一钩子：把 localStorage 的写入/删除接到镜像上。
     为什么不在各调用点手动调 mirror：全站有几十处直接 localStorage.setItem（任务提示词记录、
     文字 AI 用量、收藏、设置项…），漏一处那份数据就不会落盘。挂钩子能一次覆盖所有现存与将来的写入。 */
  (function hookStorage() {
    try {
      const proto = window.Storage && window.Storage.prototype;
      if (!proto || proto.__scHooked) return;
      const rawSet = proto.setItem, rawDel = proto.removeItem;
      proto.setItem = function (k, v) {
        rawSet.call(this, k, v);
        try {
          if (this !== localStorage) return;
          /* 同标签页写入广播：各模块听这一条作废自己的缓存，不再各自猴补原型。 */
          window.dispatchEvent(new CustomEvent('wb:storage-write', { detail: { key: k } }));
          if (!selfWrite && syncable(k)) queue(k, String(v));
        } catch {}
      };
      proto.removeItem = function (k) {
        rawDel.call(this, k);
        try {
          if (this !== localStorage) return;
          window.dispatchEvent(new CustomEvent('wb:storage-write', { detail: { key: k } }));
          if (syncable(k)) queue(k, null);
        } catch {}
      };
      proto.__scHooked = true;
    } catch (e) { console.warn('[DataSync] 存储钩子安装失败（数据仍可用，只是不自动落盘）：', e.message); }
  })();
  window.DataSync = {
    /* 本地 → 服务器（突发写合并：同一键 800ms 内只发最后一次） */
    mirror(key, body) {
      if (!syncable(key)) return;
      queue(key, body);
    },
    /* 导演台的工作区存在 IndexedDB（不是 localStorage 键），走同一条发送管道单独镜像 */
    mirrorWs(body) { queue('workspace', body); },
    /* 取服务器上的工作区；比本地新才返回（否则 null，让页面继续用本地的） */
    async workspaceFromServer(localTs) {
      try {
        const r = await window.Net.fetch('/data', { timeout: 10000, retry: 0 });
        if (!r.ok) return null;
        const f = ((await r.json()).files || []).find(x => x.key === 'workspace');
        if (!f || f.mtime <= (Number(localTs) || 0) + TOL) return null;
        const txt = await getData('workspace');
        if (!txt) return null;
        const d = JSON.parse(txt);
        return (d && d.data) ? d.data : null;
      } catch { return null; }
    },
    /* 数据文件恢复 / 整包导入之后必须让 boot() 再跑一次：它按「每页每会话只跑一次」防循环，
       而「恢复 → 刷新页面」正是在同一会话里发生的 —— 不清这个标记，
       刚恢复的数据不会进浏览器（页面看起来像没恢复）。 */
    resetBootFlags() {
      try {
        for (let i = sessionStorage.length - 1; i >= 0; i--) {
          const k = sessionStorage.key(i);
          if (k && k.startsWith('__synced_')) sessionStorage.removeItem(k);
        }
      } catch {}
    },
    /* 立即把所有待发送的写推上去（设置页手动推 / 整包导出前调用） */
    async flush() {
      const jobs = [...pending.entries()];
      pending.clear();
      let n = 0;
      /* 一次性 flush 里常有几把键同时到期（用量 / 余额 / 任务账各写各的）。
         有值的键攒成一批走 /data/batch —— 服务端对整批只留一次快照、只整包重写一次 state.json；
         逐把 putData 会让 11MB 的文件重写 N 遍，正是「不操作也周期性卡一下」的一笔大头。 */
      const batch = [];
      const dels = [];
      for (const [key, job] of jobs) {
        if (job.t) clearTimeout(job.t);
        /* 队列里的内容已经不是本机当前值了（期间用户又写过，或者 boot 刚从服务器拉回更新的一份）
           → 这条任务过期，直接丢掉：再发会把较旧的内容盖到较新的上面。
           判据同样走 diverged（workspace 那类本机没有值的键要放行，见那里的说明）。 */
        if (diverged(job.key || key, job.body)) continue;
        if (job.body == null) dels.push([key, job]);
        else batch.push([key, job]);
      }
      if (batch.length) {
        try {
          n += await putBatch(batch.map(([key, job]) => ({ key, body: job.body })));
        } catch (e) {
          /* 批量端点不可用（老代理 / 网络抖）：逐把退回单键写，别让这批修改丢在本地。 */
          for (const [key, job] of batch) {
            try { await putData(key, job.body); n++; }
            catch (e2) { queue(job.key || key, job.body); }
          }
        }
      }
      for (const [key, job] of dels) {
        try { await delData(key); n++; }
        catch (e) { queue(job.key || key, job.body); }
      }
      return n;
    },
    /* 本地已有的可同步键 */
    localKeys() {
      const out = [];
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (syncable(k)) out.push(k);
        }
      } catch {}
      return out;
    },
    /* 启用功能时的一次性补传：本地有、服务器没有的，全部推上去 */
    async pushAll() {
      const r = await window.Net.fetch('/data', { timeout: 15000, retry: 0 });
      if (!r.ok) throw new Error('读不到数据目录清单（HTTP ' + r.status + '）');
      const files = (await r.json()).files || [];
      let n = 0;
      for (const key of this.localKeys()) {
        const body = window.LS.get(key);
        if (!body) continue;
        const srv = files.find(f => f.key === sanitize(key));
        const localTs = window.Store.tsOf(key);
        if (srv && localTs <= srv.mtime + TOL) continue;        // 服务器不旧 → 不用传
        try { await putData(key, body); n++; } catch (e) { console.warn('[DataSync] 上传 ' + key + ' 失败：', e.message); }
      }
      return n;
    },
    /* 服务器 → 本地，返回被覆盖的键数 */
    async pullAll() {
      const r = await window.Net.fetch('/data', { timeout: 15000, retry: 0 });
      if (!r.ok) throw new Error('读不到数据目录清单（HTTP ' + r.status + '）');
      const files = (await r.json()).files || [];
      let n = 0;
      for (const f of files) {
        const key = f.key;
        if (!syncable(key)) continue;
        const localTs = window.Store.tsOf(key);
        if (localTs && localTs >= f.mtime - TOL) continue;      // 本地不旧 → 不覆盖
        try {
          const txt = await getData(key);
          if (txt == null) continue;
          const cur = localStorage.getItem(key);
          if (cur === txt) continue;                       // 内容一样 → 不用写
          localSet(key, txt);
          n++;
        } catch (e) { console.warn('[DataSync] 拉取 ' + key + ' 失败：', e.message); }
      }
      return n;
    },
    /* 启动时自动对账：服务器有更新就覆盖本地并刷新一次（每页每次会话只刷一次，避免循环） */
    async boot() {
      if (!window.Store.available) return;
      const page = (location.pathname.split('/').pop() || 'director.html');
      const flag = '__synced_' + page;
      try {
        if (sessionStorage.getItem(flag)) return;              // 本次会话已经同步过
        booting = true;                                        // 对账期间本地写入先暂存（见 queue 里的说明）
        const r = await window.Net.fetch('/data', { timeout: 8000, retry: 0 });
        if (!r.ok) return;
        const files = (await r.json()).files || [];
        const byKey = new Map(files.map(f => [f.key, f]));
        const localKeys = this.localKeys();
        if (!files.length && !localKeys.length) return;        // 全新环境，没什么可同步
        let changed = 0, seeded = 0, repaired = 0;
        const byteLen = s => { try { return new TextEncoder().encode(s).length; } catch { return s.length; } };
        /* 遍历「本地 ∪ 数据文件」而不是只遍历本地：
           只遍历本地的话，清掉浏览器数据后（localStorage 为空）反而什么都不会恢复 ——
           而「清缓存后自动恢复」正是这个功能的目的。 */
        for (const key of new Set([...localKeys, ...byKey.keys()])) {
          if (!syncable(key)) continue;                        // 数据文件里还有 workspace 这类非 localStorage 键
          const srv = byKey.get(sanitize(key));
          byKey.delete(sanitize(key));                         // 处理过就出队（下面只按本轮的键判断，不重复处理）
          const localRaw = localStorage.getItem(key);           // 注意：空字符串也算「本地没有」（老数据可能是空值）
          if (!localRaw) {
            /* 本地没有、数据文件里有 → 「浏览器数据被清过 / 换了台机器」：拉回来。
               以前这个情况在下面会命中两处分支：多发一次请求、changed 计数翻倍。 */
            if (!srv) continue;
            try {
              const remoteRaw = await getData(key);
              if (remoteRaw != null && remoteRaw !== '') { localSet(key, remoteRaw); changed++; }
            } catch (e) { console.warn('[DataSync] 恢复 ' + key + ' 失败：', e.message); }
            continue;
          }
          if (!srv) {                                          // 数据文件里没有 → 先把本机已有数据补传上去
            try { await putData(key, localRaw); seeded++; } catch (e) {}
            continue;
          }
          /* 两边都有：先比体积（便宜的启发式），体积相同**不能直接跳过** ——
             等长修改（grid→list、换一个等长的密钥 / 模型名）体积一模一样，
             只看体积的话另一台机器的更新永远拉不回来，两边状态静默分叉。
             体积相同但服务器文件更新时，照样取回来逐字节比对。 */
          const localTs = window.Store.tsOf(key);
          const sameSize = Math.abs(srv.size - byteLen(localRaw)) <= 1;
          /* 本地明确比数据文件新 → 这是**上次没发出去的写**（代理当时没启动 / 关页面时来不及 /
             重试也用完了）。以前这里只是「保留本地的」然后什么都不做，于是 .data/ 永远停在旧内容，
             换机器、备份拿到的都是那份旧的 —— 现在顺手补传一次。
             （只有带 ts 的信封格式能判出来；纯字符串的值 ts=0，不参与这条，交给写钩子。） */
          if (localTs && localTs > srv.mtime + TOL) {
            try { await putData(key, localRaw); repaired++; } catch (e) {}
            continue;
          }
          if (sameSize && srv.mtime <= localTs + TOL) continue;         // 体积相同且服务器不新 → 不用管
          if (localTs && srv.mtime <= localTs + TOL) continue;          // 本地不旧 → 保留本地的
          let remoteRaw = null;
          try { remoteRaw = await getData(key); } catch (e) { console.warn('[DataSync] 拉取 ' + key + ' 失败：', e.message); continue; }
          if (remoteRaw == null || remoteRaw === localRaw) continue;    // 内容一样 → 不动，也不刷新
          try { localSet(key, remoteRaw); changed++; } catch {}
        }
        /* 上面那些「上次没送出去」的任务（代理当时没启动 / 重试次数用完）在这里补一次。
           flush 会自己判过期，不会把旧内容盖到新内容上。 */
        if (pending.size) { try { await this.flush(); } catch (e) {} }
        sessionStorage.setItem(flag, '1');
        if (changed) {
          /* 正在输入 / 页面有未保存改动时不强刷：同步来的值已经在本机存储里，
             手动刷新后生效；强刷会把没保存的输入一起带走。 */
          const ae = document.activeElement;
          const typing = ae && (ae.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || ''));
          let dirty = false;
          try { dirty = !!(window.__spaDirty && window.__spaDirty()); } catch (e) { /* 脏判定读不到就只看输入焦点 */ }
          if (typing || dirty) {
            window.Toast.warn('刚从本机数据文件同步了 ' + changed + ' 项；你正在输入，先不刷新，刷新页面后生效');
          } else {
            /* 这句交给**刷新之后**那份文档去说（`Toast.after`）：600 毫秒之后整页 `location.reload()`，
               当场弹的那一句 —— 无论哪一档 —— 都会被它自己宣布的那次刷新杀掉，
               而这次刷新是页面自己动的，用户没点任何东西，界面上必须留下一句「刚才发生了什么」。 */
            window.Toast.after('刚从本机数据文件同步了 ' + changed + ' 项（页面为此刷新了一次）', 'warn');
            setTimeout(() => location.reload(), 600);
          }
        } else if (repaired) {
          console.log('[DataSync] 补传 ' + repaired + ' 项没落盘的本地修改到 .data/');
        } else if (seeded) {
          console.log('[DataSync] 首次启用：已把 ' + seeded + ' 项本机数据写入 .data/');
        }
      } catch (e) {
        console.warn('[DataSync] 启动同步跳过：', e.message);
        /* 代理还没起来时 boot 只会失败一次就再没人重试：30 秒后补跑一次（只补一次）。 */
        if (!this._bootRetried) {
          this._bootRetried = true;
          setTimeout(() => { try { this.boot(); } catch (err) { /* 重试再失败就等下次开页面 */ } }, 30000);
        }
      }
      finally { booting = false; releaseHeld(); }               // 不管对账成不成功，暂存的本地写入都要补发
    },
    /* ---------- 浏览器持久化存储（方案 B）----------
       让浏览器不因磁盘紧张自动回收 IndexedDB/localStorage（不防用户手动清理）。
       返回 { supported, granted }；设置页会显示状态。 */
    async persist() {
      if (!navigator.storage || !navigator.storage.persist) return { supported: false, granted: false };
      try {
        if (navigator.storage.persisted && await navigator.storage.persisted()) return { supported: true, granted: true };
        const granted = await navigator.storage.persist();
        return { supported: true, granted };
      } catch { return { supported: true, granted: false }; }
    },
    async persistState() {
      if (!navigator.storage || !navigator.storage.persisted) return { supported: false };
      try {
        const granted = await navigator.storage.persisted();
        let usage = null;
        if (navigator.storage.estimate) {
          const e = await navigator.storage.estimate();
          usage = { usedBytes: Number(e.usage || 0), quotaBytes: Number(e.quota || 0) };
        }
        return { supported: true, granted, usage };
      } catch { return { supported: true, granted: false }; }
    },

    /* ---------- 整包备份 / 恢复（方案 C，v2）----------
       把「这台机器上的全部数据」打成一个 JSON（不含密钥，导入后需重填）：
         · localStorage 里参与同步的业务键（密钥键不带，判据 UI_PREFS.secretOf）
         · IndexedDB：导演台工作区、本地导入的视频、收藏的本地文件、音色复刻的参考音频
         · server：/backup/export 出的服务端整份快照（state.json 的业务键、
           资产索引、提示词归档正文，服务端同样剥密钥），带 sha256 校验和
       本地文件（Blob）按需打包：只导出数据时跳过，打包文件时转成 base64。
       提示词归档不再另走 PromptLog 导出第二份 —— 服务端快照里已经带了，恢复时同名的不覆盖。
       要带哪几个库来自 Kv 的登记表（backup:true 的那些），这里不再抄一遍库/表名。 */
    /* 备份中心的唯一出口：端点字符串只在这一个方法里出现一次，
       设置页只看 DataSync 的这几枚方法，不再自己拼 /backup/... */
    async backupCall(cmd, body) {
      const isGet = cmd === 'status' || cmd === 'export';
      return window.Net.json('/backup/' + cmd, isGet
        ? { timeout: 30000, retry: 0 }
        : { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body || {}), timeout: 120000, retry: 0 });
    },
    backupStatus() { return this.backupCall('status'); },
    backupCreate(reason) { return this.backupCall('create', { reason: reason || 'manual' }); },
    backupVerify() { return this.backupCall('verify'); },
    backupPreview(id) { return this.backupCall('preview', { snapshot: id }); },
    backupRestore(id, keys) { return this.backupCall('restore', { snapshot: id, keys: keys || null }); },
    get IDB_TARGETS() {
      return Object.entries(window.Kv.TARGETS)
        .filter(([, t]) => t.backup)
        .map(([key, t]) => ({ key, db: t.db, store: t.store, label: t.label }));
    },
    async _idbDump(dbName, storeName, withBlobs) {
      /* 走 Kv（连接按库名复用、缺仓库会补建）。以前这里自己 open(dbName, 1)：
         导演台把库补建到 v2 之后，写死版本 1 会抛 VersionError → 整份库在备份里静默消失。 */
      const rows = await Kv.entries(dbName, storeName).catch(() => []);
      const enc = [];
      for (const [k, v] of rows) {
        if (v && typeof v === 'object' && typeof v.arrayBuffer === 'function' && typeof v.size === 'number') {
          if (!withBlobs) continue;                                  // 跳过大文件
          try {
            const b64 = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.onerror = rej; fr.readAsDataURL(v); });
            enc.push([k, { __blob: true, type: v.type || '', b64 }]);
          } catch (e) { console.warn('[DataSync] 打包文件失败 ' + k + '：', e.message); }
        } else enc.push([k, v]);
      }
      return enc;
    },
    async _idbRestore(dbName, storeName, rows) {
      const list = Array.isArray(rows) ? rows : [];
      /* 开库都失败时，这一张表里的每一条都没写进去 —— 回执必须把这笔账报出来，不能只回 0 条。 */
      if (!await Kv.open(dbName, storeName).catch(() => null)) return { ok: 0, failed: list.length };
      let ok = 0, failed = 0;
      for (const [k, v] of list) {
        let val = v;
        if (v && v.__blob) {
          try {
            val = new Blob([window.b64Bytes(v.b64)], { type: v.type || 'application/octet-stream' });
          } catch { failed++; continue; }
        }
        try {
          await Kv.put(dbName, storeName, k, val);
          ok++;
        } catch (e) { failed++; console.warn('[DataSync] 写入 ' + k + ' 失败：', e.message); }
      }
      return { ok, failed };
    },
    /* 格式闸门：界面在弹确认框之前就调一次（免得让人读完摘要才被拒），写入口自己再调一次。
       只认当前这一版 —— 更高版本的包里字段形状可能已经变了，硬读会把半份数据写进本机；
       v1 那种没有服务端段的包也不放行：它不是完整备份，导进来等于把 .data 留在旧状态。 */
    assertPack(pack) {
      if (!pack || pack.type !== 'ai-workbench-backup') throw new Error('不是本工具导出的备份文件');
      if (pack.version == null) throw new Error('这份备份缺少可识别的格式版本');
      if (pack.version > PACK_VERSION) throw new Error('这份备份来自更新版本（v' + pack.version + '），请先升级再导入');
      if (pack.version !== PACK_VERSION) throw new Error('这份备份是旧版 v' + pack.version + '，已不再支持；请用当前版本重新导出');
      const s = pack.server;
      if (!s || typeof s !== 'object' || s.version !== PACK_VERSION || !s.state || typeof s.state !== 'object'
        || typeof s.checksum !== 'string') throw new Error('这份备份缺少服务端快照（不是完整的整包备份）');
    },
    /* 导入前的差异摘要（纯读，不写任何东西）。要说清两件容易被误会的事：
       ① 导入是「覆盖备份里有的键」，不在备份里的当前数据不会被删；
       ② 提示词归档同名不覆盖，那几份不会回来。 */
    describePack(pack) {
      const lsKeys = Object.keys(pack.localStorage || {});
      const tables = Object.entries(pack.indexedDB || {});
      const rows = tables.reduce((n, [, list]) => n + (Array.isArray(list) ? list.length : 0), 0);
      const srv = (pack && pack.server) || {};
      const serverKeys = Object.keys(srv.state || {}).length;
      const promptPack = (srv.prompts && Array.isArray(srv.prompts.files)) ? srv.prompts.files : [];
      const prompts = promptPack.length;
      const inPack = new Set(lsKeys);
      let kept = 0;
      for (const k of this.localKeys()) if (!inPack.has(k) && window.LS.get(k) != null) kept++;
      const text = '备份版本 v' + pack.version + '（导出于 ' + String(pack.ts || '未知时间').slice(0, 10) + '）：'
        + '将覆盖本机设置与数据 ' + lsKeys.length + ' 项、服务端业务键 ' + serverKeys + ' 项、'
        + '本地文件 ' + rows + ' 条（' + tables.length + ' 张表）；'
        + '提示词归档 ' + prompts + ' 份（同名不覆盖）；'
        + '不在备份里的当前数据 ' + kept + ' 项会保留，不会被删；'
        + '包里若有密钥与已删功能的旧配置会被忽略，本机密钥不被覆盖。'
        + '导入前会先校验服务端快照的校验和，对不上就一项都不写。';
      return { ls: lsKeys.length, tables: tables.length, rows, prompts, serverKeys, kept, text };
    },
    /* 导出整包。includeBlobs=false 时只带数据（体积小、够恢复设置与工作区）。
       服务端那一段**恒带**：state.json 的业务键、资产索引、提示词归档正文
       都在里面（不含密钥），带 sha256 校验和。少这一段就不算整包 ——
       宁可导出失败，也不吐出一个「看起来成功、恢复时才发现缺一半」的包。 */
    async exportAll(includeBlobs) {
      const r = await this.backupCall('export');
      const srv = r && r.pack;
      if (!r || !r.ok || !srv || srv.version !== PACK_VERSION || typeof srv.checksum !== 'string') {
        throw new Error('服务端快照读不出来或版本不对，已中止导出');
      }
      if (r.containsSecrets !== false) throw new Error('服务端快照仍标注含密钥（代理版本太旧），已中止导出');
      const ls = {};
      for (const k of this.localKeys()) {
        if (window.UI_PREFS && window.UI_PREFS.secretOf(k)) continue;   // 整包不含密钥
        if (k.startsWith('sk_cloud_')) continue;                          // 已删功能的存量配置不带
        const v = window.LS.get(k);
        if (v != null) ls[k] = v;
      }
      const idb = {};
      for (const t of this.IDB_TARGETS) {
        const rows = await this._idbDump(t.db, t.store, includeBlobs);
        if (rows.length) idb[t.db + '/' + t.store] = rows;
      }
      return {
        type: 'ai-workbench-backup', version: PACK_VERSION,
        ts: new Date().toISOString(), includeBlobs: !!includeBlobs,
        localStorage: ls, indexedDB: idb, server: srv,
      };
    },
    /* 导入整包：**先让代理校验并恢复服务端那一段**，校验和对不上 / 版本不对时代理一项都不写，
       这里也跟着一项都不写（不先动 localStorage，免得半份数据落地）。
       之后才把浏览器那两段写回，回执把两头的成功与失败条数都报出来。 */
    async importAll(pack) {
      this.assertPack(pack);
      const srv = await this.backupCall('import', { pack: pack.server });
      let nLs = 0, nIdb = 0, failed = 0;
      for (const [k, v] of Object.entries(pack.localStorage || {})) {
        /* 旧包兼容读入、忽略密钥部分：密钥键与已删功能的存量配置不写回本机。 */
        if ((window.UI_PREFS && window.UI_PREFS.secretOf(k)) || k.startsWith('sk_cloud_')) continue;
        try { localStorage.setItem(k, v); nLs++; }
        catch (e) { failed++; console.warn('[DataSync] 恢复 ' + k + ' 失败：', e.message); }
      }
      for (const [path, rows] of Object.entries(pack.indexedDB || {})) {
        const [dbName, storeName] = path.split('/');
        const r = await this._idbRestore(dbName, storeName, rows);
        nIdb += r.ok; failed += r.failed;
      }
      failed += Number(srv && srv.failed) || 0;
      return {
        localStorage: nLs, indexedDB: nIdb,
        server: { written: Number(srv && srv.written) || 0, ok: !!(srv && srv.ok),
          prompts: Number(srv && srv.promptsRestored) || 0, message: (srv && srv.message) || '' },
        failed,
      };
    },
  };
  /* 页面加载后自动对账一次；并顺手申请持久化存储（不需要用户手势）。
     旧键清理**排在 boot 之后**：boot 会拿 `.data/` 里的文件去补 localStorage（清过浏览器数据后靠它恢复），
     先清本地再对账的话，那几份死文件会被「恢复」回来 —— 顺序反了就等于没清。
     `ModelPrefs.migrate()` 排在同一站，道理一模一样：它把旧的 `sk_text_models_<kid>` 并进
     `sk_model_prefs` 然后**把旧键删掉**。放在脚本求值阶段（boot 之前）删的话，正在跑的 boot
     看见「服务器有、本地没有」会把旧键拉回来，紧接着的 flush 又把手里那份 DELETE 送出去 ——
     于是每次开页面都重复一遍「拉回来 / 删掉」，还在 `.data/` 留下一串 `.bak`。 */
  const afterSynced = () => {
    try { if (window.ModelPrefs) window.ModelPrefs.migrate(); } catch (e) {}
    return migrateRenamedKeys().then(sweepLegacyKeys, sweepLegacyKeys).then(sweepLegacyDbs, sweepLegacyDbs);
  };
  const afterBoot = () => { window.DataSync.boot().then(afterSynced, afterSynced); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', afterBoot);
  else afterBoot();
  setTimeout(() => { try { window.DataSync.persist(); } catch {} }, 1500);
})();
