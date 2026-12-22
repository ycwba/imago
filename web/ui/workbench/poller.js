/* 工作台公共任务层 · 跨页总线与任务轮询器，门面装配。 */
/* ---------- 跨页 / 跨标签的「这边数据变了」总线 ----------
   为什么要有这一份：旧外壳换页时会把那一份 iframe 整个拆掉重建（现在是常驻页面池），
   所以每一页的轮询器只在自己活着的那段时间管用。用户停在资产库上时，工作台的轮询器已经不存在了，
   那边刚提交的任务这一页既不在列表里、也没人去问；反过来停在工作台时，导演台/短剧提交的任务同理。
   表现就是用户说的那句「任务状态变了，不手动刷新页面卡片就不会自动变」。
   BroadcastChannel 同源通用（同一标签页里的各个 iframe 之间、以及各标签页之间都能收到），
   但**不会回声给发消息的那一个 channel 对象** —— 而本页恰恰也需要收到（刚存好一份产物的那
   一页正是「右栏该出现成品」的那一页），所以 busEmit 里先手动跑一遍本地订阅者，再交给 channel。
   三种消息：
     · 'create' —— 某处提交了一条真任务（api.js 的 Api.request 那一个出口）
     · 'task'   —— 某页的轮询器问到了状态变化（Wb.poller 自己判的 dirty）
     · 'local'  —— 某页刚往本机落了一份产物字节（AssetLocal 的镜像队列）
   发的人只管发，收的人自己决定怎么补（各页订阅后按 Wb.busRefresh 合流，重拉一次列表）。
   不会形成回声风暴：'task' 只在**状态真的翻转**那一次发，收到重拉列表并不再翻转；
   'create'/'local' 同理各只发一次。没有 BroadcastChannel 的老浏览器只剩本页那一份，
   行为不比原来差（原来连这一份都没有）。 */
export const BUS = (function () {
  let ch = null;
  try { if (window.BroadcastChannel) ch = new BroadcastChannel('wb-bus'); } catch (e) { ch = null; }
  const subs = new Set();
  if (ch) ch.onmessage = e => {
    const d = e.data || {};
    for (const f of subs) { try { f(d.kind || '', d.detail || null); } catch (err) { console.warn('[Wb] 总线订阅者出错：', err); } }
  };
  return { ch, subs };
})();

export function createWbPoller() {
  return {
    /* ---------- 总线对外那几个口（定义见文件前面的 BUS） ---------- */
    busEmit(kind, detail) {
      const msg = { kind: kind, detail: detail || null };
      /* 本页自己那份先走：BroadcastChannel 不会把消息投给发消息的那一个 channel 对象，
         而「本页刚存好一份产物」恰恰是本页最该重拉列表的那一刻
         （勾了「不显示云端任务」时，右栏那条卡片只有在本机出现这份字节之后才会变成成品）。
         跨页 / 跨标签那一份交给 channel。 */
      for (const f of BUS.subs) { try { f(msg.kind, msg.detail); } catch (e) { console.warn('[Wb] 总线订阅者出错：', e); } }
      try { if (BUS.ch) BUS.ch.postMessage(msg); }
      catch (e) { console.warn('[Wb] 总线发送失败：', e); }
    },
    /* 订阅：返回退订函数。没有 BroadcastChannel 时也照样收得到本页自己那一份
       （上面 busEmit 里本地先走的那一圈），只是收不到别的标签页的。 */
    busOn(fn) {
      if (typeof fn !== 'function') return () => {};
      BUS.subs.add(fn);
      return () => BUS.subs.delete(fn);
    },
    /* 把「收到一条变化」包成「一段时间内最多反应一次」：一次批量镜像能连发几十条 'local'
       （还有 'task' / 'create'），逐条重拉列表就是把平台的列表接口打爆
       （它动辄 6~14 秒，而这一页正在等人家的结果）。
       先立即跑一次、这段时间内的后续都攒到末尾再跑一次 —— 只攒不跑会漏掉最后那一条，
       只跑不攒就是上面那个打爆；两头都要。 */
    busRefresh(fn, ms) {
      if (typeof fn !== 'function') return () => {};
      const every = Math.max(1000, Number(ms) || 8000);
      let last = 0, timer = null;
      const go = () => {
        timer = null; last = Date.now();
        try { fn(); } catch (e) { console.warn('[Wb] 收到别处的变化之后刷新失败：', e); }
      };
      return () => {
        if (timer) return;                       // 已经排了末尾那一次
        const wait = every - (Date.now() - last);
        if (wait <= 0) go(); else timer = setTimeout(go, wait);
      };
    },

    /* ---------- 轮询器 ---------- */
    /* 统一了三个台各自的轮询行为：
         · 没有进行中的任务 → 完全不发请求（不再每 3 秒空转）
         · 连续失败 3 次 → 提示一次并退避到最长 30 秒（网络/代理断了会明确告诉你）
         · 切到别的标签页 → 暂停；切回来立刻补一次
         · 只有状态真的变了才回调 onChange（避免整列表反复重绘） */
    poller(o) {
      /* 设置页的「任务刷新间隔」优先于页面写死的 interval：
         以前是 interval || 设置值，而三个工作台与资产库都传了固定值，那项设置形同虚设。
         区间与默认值不在这里写（那是 net.js 的 Net.NUMS 一张表）；
         storedNum 返回 null = 本机没存过，才退回页面自己传的那一个。
         **每次排下一次都现读**，所以设置页改完不必刷新页面 —— 至多再等一轮就换节奏。 */
      const baseMs = () => {
        const sec = window.Net && Net.storedNum ? Net.storedNum('poll') : null;
        return sec == null ? (o.interval || 4000) : sec * 1000;
      };
      const label = o.label || '任务';
      let timer = null, fails = 0, warned = false, stopped = false, ticking = false, tickGen = 0;
      const inFlight = new WeakSet();        // 已在问的任务：看门狗放行后下一轮不重复问同一条
      const taskFails = new WeakMap();       // 单任务连续失败计数（只提示一次）
      /* 连续失败时退避到最长 30 秒，但**不能短于用户设的那一档**。
         以前写的是 `Math.min(乘完的毫秒, 30000)`：30 秒这道封顶本来是给「连续失败」那一支的，
         顺手压在产品上就把「把刷新间隔设成 60 秒」的人永远按 30 秒轮 ——
         正是「设置页填得进去那个数、运行层按另一个上限走、界面上一个字都不说」。 */
      const BACKOFF_CAP = 30000;
      const delay = () => {
        const b = baseMs();
        return Math.max(b, Math.min(b * Math.pow(2, Math.max(0, fails - 2)), BACKOFF_CAP));
      };

      const runningList = () => (o.tasks() || []).filter(t => o.isRunning(t) && (o.filter ? o.filter(t) : true));
      const page = String(o.page || '');
      const visible = () => {
        if (window.__spaActivity ? !window.__spaActivity.visible() : document.hidden) return false;
        /* 常驻页面池里所有页面都还挂在一个文档里：只判 document.hidden 会把
           「切到别的页」当成仍然可见，隐藏页的轮询就不会停。 */
        if (page) {
          try { const r = window.__spaRoute && window.__spaRoute(); if (r && r.file !== page) return false; } catch (e) {}
        }
        return true;
      };

      async function tick() {
        if (stopped || ticking) return;
        /* 不可见就不排表：回页靠 spa:page、回标签页靠 visibilitychange 立刻补一轮，
           不再每 5 秒醒来空判一次。 */
        if (!visible()) return;
        const rs = runningList().filter(t => !inFlight.has(t));
        if (!rs.length) { fails = 0; return schedule(); }
        ticking = true;
        const gen = ++tickGen;
        /* 看门狗：某一轮 pollOne 永远不回（半开连接）时 ticking 会卡死、轮询从此停摆。
           超时先放行下一轮（在途任务由 inFlight 挡住不重复问），迟到那一轮的结果作废。 */
        const watchdog = setTimeout(() => {
          if (gen !== tickGen || stopped) return;
          tickGen++; ticking = false;
          schedule();
        }, 90000);
        let dirty = false;
        /* 并发上限：任务一多就几十条请求同一秒打出去。工作池逐个补位。 */
        const results = new Array(rs.length);
        let cursor = 0;
        const pollWorker = async () => {
          while (cursor < rs.length) {
            const i = cursor++, t = rs[i];
            inFlight.add(t);
            try {
              const before = o.sig ? o.sig(t) : t.status;
              await o.pollOne(t);
              const after = o.sig ? o.sig(t) : t.status;
              if (before !== after) dirty = true;
              results[i] = { status: 'fulfilled' };
            } catch (e) { results[i] = { status: 'rejected', reason: e }; }
            finally { inFlight.delete(t); }
          }
        };
        await Promise.all(Array.from({ length: Math.min(6, rs.length) }, pollWorker));
        clearTimeout(watchdog);
        if (gen !== tickGen) return;          // 已被看门狗作废：不拿旧结果报失败/重画
        ticking = false;
        const bad = results.filter(r => r.status === 'rejected');
        if (bad.length && bad.length === results.length) {
          fails++;
          if (fails >= 3 && !warned) {
            warned = true;
            window.Toast.warn(`${label}状态刷新连续失败：${bad[0].reason && bad[0].reason.message ? bad[0].reason.message : '网络异常'}`);
          }
        } else { fails = 0; warned = false; }
        /* 单任务持续失败也要说一声：以前只统计「全军覆没」，
           某一条任务的详情端点坏了（例如 404 / 上游改了形状）时，它会永远转圈、界面却一声不吭。 */
        results.forEach((r, i) => {
          const t = rs[i];
          if (!t) return;
          if (r.status === 'rejected') {
            const n = (taskFails.get(t) || 0) + 1;
            taskFails.set(t, n);
            if (n === 3) {
              const msg = (r.reason && r.reason.message) ? r.reason.message : '上游没有返回状态';
              window.Toast.warn(`${label}：有一条任务连续 ${n} 次刷新失败：${msg}`);
            }
          } else taskFails.delete(t);
        });
        if (dirty && o.onChange) { try { o.onChange(); } catch (e) { console.warn('[Wb] onChange 出错：', e); } }
        /* 状态真的翻了才说一声（'task' 只在 dirty 那一次发）：别的页面据此重拉自己的列表。 */
        if (dirty) window.Wb.busEmit('task', { label: label });
        schedule();
      }
      function schedule(wait) {
        if (stopped) return;
        clearTimeout(timer);
        timer = setTimeout(tick, Math.max(0, Number(wait) || delay()));
      }
      function onVisible() { if (visible()) { fails = 0; tick(); } }
      function onPage(e) {
        const d = e && e.detail;
        if (d && d.visible === false) return;
        if (page && d && d.file && d.file !== page) return;
        if (visible()) { fails = 0; tick(); }
      }
      function onUnload() { stopped = true; clearTimeout(timer); }
      document.addEventListener('visibilitychange', onVisible);
      window.addEventListener('spa:page', onPage);
      window.addEventListener('beforeunload', onUnload);

      schedule();
      return {
        tick,
        stop() {
          stopped = true; tickGen++; clearTimeout(timer);
          document.removeEventListener('visibilitychange', onVisible);
          window.removeEventListener('spa:page', onPage);
          window.removeEventListener('beforeunload', onUnload);
        },
        kick() { clearTimeout(timer); tick(); },
      };
    },

  };
}
