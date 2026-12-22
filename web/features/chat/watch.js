/* 助手域：助手提交任务的看护与提醒 —— 由 chat.js 按域机械拆出（纯搬移，不改逻辑与文案）。
   跨域状态住 state.js（活绑定读、setter 写），跨域函数经 deps 递入
   （后建域先给转发、调用时现取，与拆分前同一闭包里函数声明提升同义）。 */
import { K_WATCH, K_NOTICE, acts, el, cap } from './state.js';

export function createChatWatch(deps) {
  const {
    reg, saveFlush, push, isOpen, openPanel, note,
  } = deps;

  /* ---------- 助手提交的任务：等它出结果，然后主动提醒 ----------
     为什么要在外壳自己等：提交之后页面可能立刻被切走（甚至关掉这一层），
     页面那份轮询就没了 —— 用户的原始诉求就是「他提交的任务完成后提醒我」。
     所以这里只跟**助手自己提交的那几条**，按平台分组走 Api.pollMany（声明了 pollVia:'list'
     的一家一次列表请求解出整批），不认领别人建的任务，也不重新提交（重提交就是重复扣费）。
     进度落在 ai_chat_watch：本机的事，不出网（同步名单判它 false）。 */
  const WATCH_EVERY = 12000;              // 12 秒一轮：图片/视频动辄几分钟，问太密只是在抢列表接口
  const WATCH_TTL = 60 * 60 * 1000;       // 最多等 1 小时，到点照实说「还没等到」，不假装失败也不无限挂着
  const WATCH_CAP = 12;
  let watchTimer = null;

  /* { items:[{id,prov,kind,model,prompt,at}], unread:N } —— unread 是「球上还没看的那几条结果」
     读写走公共 Store（带信封 / 上限 / 配额提示）。K_WATCH 以前是裸 JSON，这里先兼容一次旧格式再迁移。 */
  function wread() {
    let o = Store.read(K_WATCH, null);
    if (!o) {
      /* 旧格式兜底：Store.read 只认信封，裸 JSON 会被当成空；读一次原始值，有就迁移成新格式。 */
      o = window.LS.json(K_WATCH, null);
      if (o && (Array.isArray(o.items) || o.unread != null)) wwrite(o);
    }
    const items = Array.isArray(o && o.items) ? o.items.filter(x => x && x.id && x.prov) : [];
    return { items: items.slice(0, WATCH_CAP), unread: Math.max(0, Number(o && o.unread) || 0) };
  }
  function wwrite(st) {
    const payload = { items: (st.items || []).slice(0, WATCH_CAP), unread: Math.max(0, Number(st.unread) || 0) };
    Store.write(K_WATCH, payload, { label: '助手在等的任务' });
    tickBadge(payload);
    if (payload.items.length) startWatch(); else stopWatch();
  }
  function addWatch(rec) {
    const st = wread();
    const all = [Object.assign({ at: Date.now() }, rec)].concat(st.items);
    /* 挤出去的那几条要**说给用户听**：它们是已经提交、已经扣过钱的任务，
       从前 `slice(0, WATCH_CAP)` 一句不响就把最老的那条丢掉，于是「助手说它在等、其实不再跟了」，
       而界面上没有任何地方看得出少了一条。任务本身还在平台那边跑，所以只报「不再跟进」，
       绝不报成「失败了」，也不重新提交（重提交就是再扣一次钱）。 */
    const gone = all.slice(WATCH_CAP);
    st.items = all.slice(0, WATCH_CAP);
    wwrite(st);
    if (gone.length) push('note', '在等的任务最多记 ' + WATCH_CAP + ' 条，挤掉了最早的 '
      + gone.length + ' 条，不再跟进它们的结果（去「工作台」任务列表看）：'
      + gone.map(x => x.id).join('、'));
  }
  function stopWatch() {
    if (watchTimer) { clearTimeout(watchTimer); watchTimer = null; }
  }
  /* 标签页在后台时把这一轮降到 60 秒，回到前台立刻补一轮。
     以前不管看得见看不见都按 12 秒问：一个开着助手、人去别的网站挂了一小时的标签页，
     按 300 轮 ×「在等的每条各问一次列表接口」在抢同一家平台的转发闸（看不见就别问）。看护要的是「最后有个结果」，不是「每分钟都问一次」，所以降频不是停摆。 */
  const WATCH_HIDDEN_EVERY = 60000;
  const watchCadence = () => (typeof document !== 'undefined' && document.hidden ? WATCH_HIDDEN_EVERY : WATCH_EVERY);
  function startWatch() {
    stopWatch();
    watchTimer = setTimeout(() => { watchTimer = null; watchTick(); }, watchCadence());
  }
  /* 一句人话的状态：球上的点 + 抽屉里那条通知都从这儿来 */
  function tickBadge(st) {
    const d = el.dot;
    if (!d) return;
    const s = st || wread();
    const wait = s.items.length, fresh = s.unread;
    d.hidden = !(wait || fresh);
    d.textContent = String(fresh || wait);
    d.className = 'ac-dot' + (fresh ? ' new' : '');
    d.title = fresh ? fresh + ' 条结果等你看' : (wait ? '在等 ' + wait + ' 条任务的结果' : '');
  }
  /* 到终态（或到期）：写进对话、球上记一条没看过、系统通知（授权过才发） */
  function finishTask(rec, verdict, q) {
    const st = wread();
    st.items = st.items.filter(x => x.id !== rec.id);
    const 页 = '工作台';
    const 时 = Math.max(1, Math.round((Date.now() - (Number(rec.at) || Date.now())) / 60000));
    const lines = ['你 ' + 时 + ' 分钟前让我提交的那条任务：' + verdict,
      '平台：' + rec.prov + (rec.model ? ' · 型号 ' + rec.model : ''),
      '任务号：' + rec.id];
    if (q) {
      if (q.status) lines.push('接口回的状态：' + String(q.status));
      if (q.error) lines.push('它同时报了：' + cap(String(q.error), 220));
      const 产物 = q.url ? cap(String(q.url), 120) : (q.assetId ? String(q.assetId) : '');
      if (产物) lines.push('产物：' + 产物);
    }
    lines.push('去看：' + 页);
    if (!isOpen()) st.unread += 1;
    wwrite(st);
    push('note', lines.join('\n'));
    acts.push({ 动作: 'generate', 结果: verdict, 说明: cap(rec.prov + ' · ' + (rec.model || '') + ' · ' + rec.id, 200), at: Date.now() });
    sysNotify('AI 助手：任务' + verdict, (rec.model ? rec.prov + ' · ' + rec.model + ' · ' : '') + rec.id);
  }
  /* 一轮状态查询：轮询器与 tasks 查询共用这一份。
     各写一遍就会出现「球上的点说完了、助手回答里还在等」——同一批任务必须同一个判据。
     verdict 非空 = 可以结掉这一条（终态，或等到超时）；空 = 还在跑或这一轮问不通。 */
  async function probeWatch(items) {
    const rows = new Map();
    const setRow = (rec, o) => rows.set(rec.id, Object.assign({ rec }, o));
    let r = null;
    try { r = await reg(); } catch (e) { r = null; }
    if (!r || !Array.isArray(r.providers)) {
      items.forEach(rec => setRow(rec, { 状态: '问不到（代理没响应；这不算任务失败，下一轮还会问）' }));
      return { 代理: false, rows: [...rows.values()] };
    }
    const groups = new Map();
    items.forEach(rec => {
      const p = (r.providers || []).find(y => y && y.id === rec.prov);
      if (!p) { setRow(rec, { 状态: '注册表里已经没有这一家了', verdict: '等不到（注册表里已经没有这一家了）', q: null }); return; }
      if (!groups.has(p.id)) groups.set(p.id, { p, ids: [] });
      groups.get(p.id).ids.push(rec.id);
    });
    for (const { p, ids } of groups.values()) {
      let got = null;
      try { got = await Api.pollMany(p, ids); } catch (e) {
        // 这一家这一轮问不通：留着下一轮，别把它当成任务失败
        ids.forEach(id => { const rec = items.find(x => x.id === id); if (rec) setRow(rec, { 状态: '这一家问不通：' + cap(errText(e), 90) }); });
        continue;
      }
      ids.forEach(id => {
        const rec = items.find(x => x.id === id);
        if (!rec) return;
        const hit = got && typeof got.get === 'function' ? got.get(id) : null;
        const q = hit && hit.p;
        const expired = Date.now() - (Number(rec.at) || 0) > WATCH_TTL;
        if (!q) {   // 列表里查不到 / 详情没回：可能还没排上，也可能产物字段没写全 —— 不据此判失败
          setRow(rec, { 状态: expired ? '等到超时，这一家的接口里查不到这条' : '接口里暂时查不到这条（可能还没排上）',
            verdict: expired ? '还没等到结果（这一家在接口里查不到这条，或它一直没写终态）' : '', q: null });
          return;
        }
        if (q.running) {
          /* 「还在queued」这种半中半英的话，模型会当成状态名原样转述给用户。 */
          setRow(rec, { 状态: '还在平台那边跑（接口回 ' + (q.status || 'running') + (q.progress ? '，进度 ' + q.progress : '') + '）',
            verdict: expired ? '超时还没出（平台那边可能仍在排）' : '', q });
          return;
        }
        setRow(rec, { 状态: q.done ? '好了' : '失败了', verdict: q.done ? '好了' : '失败了', q,
          产物: q.url || q.assetId || '', 错误: q.error || '' });
      });
    }
    return { 代理: true, rows: [...rows.values()] };
  }
  let watchFails = 0;
  async function watchTick() {
    const st = wread();
    if (!st.items.length) { tickBadge(st); watchFails = 0; return; }
    /* 整轮包 try/catch，而且**无论成败都要再排下一轮**。
       以前 startWatch() 是最后一行：读清单、探状态、写结果里任何一处抛错，
       轮询链就静默断掉 —— 球上一直显示「在等 N 条」直到刷新，而任务其实早就好了。
       这是用户那句「任务完成后应该在会话中显示」最容易被忽略的一个成因。 */
    let bad = '';
    try {
      const { rows } = await probeWatch(st.items);
      /* 逐条 finishTask 会各读各写 localStorage，所以只结掉此刻还在清单里的那几条 */
      const alive = new Set(wread().items.map(x => x.id));
      rows.forEach(o => { if (o.verdict && alive.has(o.rec.id)) finishTask(o.rec, o.verdict, o.q); });
    } catch (e) {
      bad = errText(e);
    } finally {
      watchFails = bad ? watchFails + 1 : 0;
      /* 连续三轮（约 36 秒）问不通才说一次，别每 12 秒往对话里塞一条。 */
      if (watchFails === 3) {
        push('note', '连续 ' + watchFails + ' 轮没问到任务状态（' + cap(bad, 160) + '）。'
          + '不代表任务失败，还会继续问。');
      }
      startWatch();
    }
  }
  /* 回到前台先补一轮（用户在后台等的就是这一条结果，别让他再等一个周期），
     切去后台只把节奏换档 —— 重新排一次，别让旧的那颗 12 秒定时器留下来继续跑。 */
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { saveFlush(); if (wread().items.length) startWatch(); return; }
      if (!wread().items.length) return;
      stopWatch();
      watchTick();
    });
  }
  function sysNotify(title, body) {
    /* 桌面弹窗要两件事都成立：设置页勾了那一项 + 浏览器已经授权（授权只能由用户点一下换来，
       所以设置页给了一个「现在授权」的按钮，不在这儿偷偷 requestPermission）。 */
    try {
      if (localStorage.getItem(K_NOTICE) !== '1') return;
      if (!window.Notification || Notification.permission !== 'granted') return;
      const n = new Notification(title, { body: String(body || '').slice(0, 200), tag: 'ai-chat-task' });
      n.onclick = () => { try { openPanel(); n.close(); } catch (e) {} };
    } catch (e) {}
  }


  return {
    WATCH_EVERY, WATCH_TTL, WATCH_CAP, watchTimer, wread, wwrite, addWatch, stopWatch, WATCH_HIDDEN_EVERY, watchCadence, startWatch, tickBadge, finishTask, probeWatch, watchFails, watchTick, sysNotify,
  };
}
