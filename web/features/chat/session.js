/* 助手域：多会话记录 / 落盘 —— 由 chat.js 按域机械拆出（纯搬移，不改逻辑与文案）。
   跨域状态住 state.js（活绑定读、setter 写），跨域函数经 deps 递入
   （后建域先给转发、调用时现取，与拆分前同一闭包里函数声明提升同义）。 */
import { KEY, CAP, SESS_CAP, TURNS_CAP, ACTS_CAP, msgs, setMsgs, live, sending, SESS, setSESS, acts, setActs, turns, setTurns } from './state.js';

export function createChatSession(deps) {
  const {
    loadFiles, loadRefs, paint, note, paintHist,
  } = deps;

  /* ---------- 记录：多会话 ---------- */
  const sid = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const sess = () => SESS.list.find(s => s.id === SESS.cur) || SESS.list[0];
  /* 会话名 = 用户说的第一句话（截断）。没有用户消息就叫「空会话」，
     别拿助手的第一句当标题 —— 那是一段回答的开头，当标题没人认得出来。 */
  const titleOf = s => {
    const list = (s && s.msgs) || [];
    const isMe = x => x && x.r === 'me';
    /* 「只带了文件」那一条不当标题用（标题会变成一句占位话）：
       先找一句用户真打过的话；一句都没有，就拿那一条带的文件名。 */
    const real = list.find(x => isMe(x) && String(x.t || '').trim() && !/^（只带了文件/.test(String(x.t)));
    const cut = t => (t.length > 26 ? t.slice(0, 26) + '…' : t);
    if (real) return cut(String(real.t).replace(/\s+/g, ' ').trim());
    const withFile = list.find(x => isMe(x) && (x.fs || []).length);
    const names = withFile ? withFile.fs.map(x => String(x.name || '')).filter(Boolean) : [];
    return names.length ? cut(names.join('、')) : '';
  };
  function bind() { const s = sess(); setMsgs(s.msgs); setActs(s.acts); setTurns(s.turns || (s.turns = [])); }
  function newSession() {
    const s = { id: sid(), title: '', at: Date.now(), msgs: [], acts: [], turns: [] };
    SESS.list.push(s); SESS.cur = s.id;
    bind(); save();
    return s;
  }
  /* 切会话要拦的两种状态和「清空」那一条一样：正在写（字会丢）、
     还有一张没确认的卡片（那是用户本来打算执行的提案）。 */
  function canLeave() {
    /* 拦下时才说（说明为什么没换），而且说在抽屉里：切会话 / 新建 / 清空这三颗按钮都在抽屉上，
       右上角那条既压着抽屉标题，又离按钮半屏远。 */
    if (live || sending) { note('上一条还在写，先按「停止」', 'warn'); return false; }
    if (pendingRun()) { note('还有一张卡片等你处理', 'warn'); return false; }
    return true;
  }
  /* 返回**有没有真的切过去** —— 点一条之后要不要收起浮层看的就是这个：
     正在写 / 有未确认卡片时是被拦下的，这时候把列表也收掉就成了
     「点了、列表关了、什么都没换」，比不收更让人以为是自己点歪了。
     切成功**不弹提示**：浮层收起 + 对话区换成那一段本身就是反馈，
     再叠一条 toast 只会挡一下刚看到的字。拦下时才弹（说明为什么没换）。 */
  function gotoSession(id) {
    const s = SESS.list.find(x => x.id === id);
    if (!s || s.id === SESS.cur) return false;
    if (!canLeave()) return false;
    SESS.cur = id; bind(); save();
    paint(true); paintHist();
    return true;
  }
  async function delSession(id) {
    const s = SESS.list.find(x => x.id === id);
    if (!s) return;
    if (SESS.list.length <= 1) { note('至少留一个会话', 'warn'); return; }
    /* 删的正是当前这一段时，先把切会话那两条闸走一遍：删完要把 SESS.cur 换掉并 bind()，
       正在写的时候等于是「切走」，剩下的字会落进另一段。删别的段不受影响。 */
    if (SESS.cur === id && !canLeave()) return;
    /* 有内容的那一段要二次确认：删掉就找不回来了（对话记录跟着 .data 镜像落盘，
       但同步的那一份也不会因为你在这里删了就跟着删）。 */
    if ((s.msgs || []).length && window.Confirm) {
      const yes = await Confirm.ask({
        title: '删除这段会话？', danger: true, okLabel: '删除',
        body: '「' + (s.title || '（还没说话）') + '」这一段有 ' + s.msgs.length + ' 条记录，删掉就找不回来了。',
      });
      if (!yes) return;
    }
    SESS.list = SESS.list.filter(x => x.id !== id);
    if (SESS.cur === id) { SESS.cur = SESS.list[0].id; bind(); }
    save(); paint(true); paintHist();
    /* 删除这种「按下去东西就没了」的动作要有一句就地回执（历史列表里那一行确实少了，
       但用户看的常常是对话区，那里只是换成了另一段，容易被当成点错了）。 */
    note('已删掉「' + (s.title || '（还没说话）') + '」那一段');
  }
  function load() {
    let o = null;
    try { o = Store.read(KEY, null); } catch (e) { o = null; }
    /* v3 只多了 turns，msgs / acts 原样保留。老数据是**一条扁平数组**（v1），
       自动包成第一个会话 —— 原对话一条不丢，不做这个迁移的用户打开就是一片空白，
       看起来像「记录被清空了」。v2 → v3 不拆旧消息：历史仍按气泡渲染，只有新回合写 turns。 */
    if (o && Array.isArray(o.list)) {
      setSESS({ v: 3, cur: String(o.cur || ''), list: o.list.filter(s => s && Array.isArray(s.msgs)) });
      SESS.list.forEach(s => {
        if (!Array.isArray(s.acts)) s.acts = [];
        if (!Array.isArray(s.turns)) s.turns = [];
        if (!s.id) s.id = sid();
      });
    } else if (Array.isArray(o)) {
      setSESS({ v: 3, cur: '', list: [{ id: sid(), title: '', at: Date.now(), msgs: o, acts: [], turns: [] }] });
    } else {
      setSESS({ v: 3, cur: '', list: [] });
    }
    if (!SESS.list.length) SESS.list.push({ id: sid(), title: '', at: Date.now(), msgs: [], acts: [], turns: [] });
    if (!SESS.list.some(s => s.id === SESS.cur)) SESS.cur = SESS.list[0].id;
    bind();
    loadFiles();
    loadRefs();
  }
  /* 单条正文落盘的字节上限：粘贴一大段日志 / 一条超长工具回执就能顶过 localStorage 的 5MB，
     而 Store.write 是**整键**写 —— 一条超长消息会让整份会话记录被拒写（这一轮之后的对话全部不落盘）。
     内存里保留全文，只裁落盘那一份，截断处留下说明。 */
  const PERSIST_TEXT_MAX = 20000;
  function slimText(t) {
    const str = String(t == null ? '' : t);
    return str.length > PERSIST_TEXT_MAX
      ? str.slice(0, PERSIST_TEXT_MAX) + '\n…（这一条太长，历史里只留前 ' + PERSIST_TEXT_MAX + ' 字；本次会话里仍能看全）'
      : str;
  }
  function slimMsg(m) {
    if (!m || typeof m !== 'object') return m;
    const o = Object.assign({}, m);
    if (typeof o.t === 'string') o.t = slimText(o.t);
    if (Array.isArray(o.fs)) o.fs = o.fs.map(f => (f && typeof f.txt === 'string' && f.txt.length > PERSIST_TEXT_MAX)
      ? Object.assign({}, f, { txt: slimText(f.txt) }) : f);
    return o;
  }
  function slimSession(x) {
    const o = Object.assign({}, x, { msgs: (x.msgs || []).map(slimMsg) });
    o.turns = (x.turns || []).map(t => {
      if (!t || typeof t !== 'object') return t;
      const c = Object.assign({}, t);
      if (c.user && typeof c.user.text === 'string') c.user = Object.assign({}, c.user, { text: slimText(c.user.text) });
      if (c.assistant && typeof c.assistant.text === 'string') c.assistant = Object.assign({}, c.assistant, { text: slimText(c.assistant.text) });
      return c;
    });
    return o;
  }
  function save() {
    const s = sess();
    if (!s) return;
    s.msgs = msgs; s.acts = acts; s.turns = turns; s.at = Date.now();
    /* msgs 与 turns 都有上限，acts 以前一个都没有：它存的是每一次动作的完整回执，长会话能把
       整份 SESS 顶到几百 KB —— 而这一整包是每次 save() 全量写 localStorage 的，配额一满就是
       **整键拒写**：丢掉的不止 acts，是这一轮之后的全部对话。只裁落盘那一份，内存里继续留着。 */
    if (acts.length > ACTS_CAP) s.acts = acts.slice(-ACTS_CAP);
    /* turns 只存索引，正文仍在 msgs；上限按「最近 80 回合」裁，避免 localStorage 被
       历史工具记录顶满（长结果正文在 chatResults，不占这里）。 */
    if (turns.length > TURNS_CAP) s.turns = setTurns(turns.slice(-TURNS_CAP));
    if (!s.title) s.title = titleOf(s);
    if (SESS.list.length > SESS_CAP) {         // 丢最久没用的几条，当前这条永远留着
      const cut = SESS.list.length - SESS_CAP;
      const drop = SESS.list.filter(x => x.id !== s.id)
        .sort((a, b) => (a.at || 0) - (b.at || 0)).slice(0, cut).map(x => x.id);
      SESS.list = SESS.list.filter(x => drop.indexOf(x.id) < 0);
    }
    /* 字节预算：条数上限挡不住「每条都顶格」的会话，整包超配额会被整键拒写、
       之后的对话全不落盘。超预算先丢最久没用的会话（当前这条永远留），
       还超就只裁落盘那份的旧消息；丢了什么要说清。 */
    let list = SESS.list.map(slimSession);
    let bytes = JSON.stringify(list).length;
    let droppedSess = 0;
    while (bytes > 1200000 && list.length > 1) {
      let idx = -1, oldest = Infinity;
      list.forEach((x, i) => { if (x.id !== s.id && (x.at || 0) < oldest) { oldest = x.at || 0; idx = i; } });
      if (idx < 0) break;
      const goneId = list[idx].id;
      list.splice(idx, 1);
      SESS.list = SESS.list.filter(x => x.id !== goneId);
      droppedSess++;
      bytes = JSON.stringify(list).length;
    }
    if (bytes > 1200000) {
      const cur = list.find(x => x.id === s.id);
      if (cur) {
        while (bytes > 1200000 && cur.msgs.length > 20) { cur.msgs.shift(); bytes = JSON.stringify(list).length; }
        if (bytes > 1200000) { cur.acts = []; bytes = JSON.stringify(list).length; }
      }
    }
    if (droppedSess && window.Toast) Toast.warn('对话记录占满本机存储，已清掉最久没用的 ' + droppedSess + ' 个会话');
    const wr = Store.write(KEY, { v: SESS.v, cur: SESS.cur, list }, { label: 'AI 助手对话' });
    if (wr && wr.ok === false) {
      const now = Date.now();
      if (now - (save._warnedAt || 0) > 60000) {
        save._warnedAt = now;
        if (window.Toast) Toast.err('对话没存进本机：本机存储满，先清缓存。刷新后这一轮对话可能不在。');
      }
    }
  }
  /* save 的尾沿防抖：一轮 10 个工具的问答里，每道工序 save 一回、每条消息 push 又 save 一回
     —— 全是「40 会话 × 60 条」的全量序列化。热路径攒 400ms 合成一次；
     结构性变化（换会话 / 新建 / 删除 / 关层）仍走立即的 save()，关层前强制冲一次。 */
  let saveTimer = 0;
  function saveSoon() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => { saveTimer = 0; save(); }, 400);
  }
  function saveFlush() {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = 0;
    save();
  }
  function push(kind, text, extra, more) {
    /* more 是给气泡挂的「行为按钮」（如失败后的「重发」），与消息本体分开走：
       它不进 t（正文）也不进 fs（附件快照），只是让这一条能自己带一个出口。
       以前答到一半出错后**没有任何重发入口** —— 用户只能把原话重新打一遍。 */
    const m = Object.assign({ r: kind, t: String(text == null ? '' : text), at: Date.now() }, extra || {}, more || {});
    msgs.push(m);
    setMsgs(msgs.slice(-CAP));
    saveSoon();
    paint();
    return m;
  }
  const pendingRun = () => msgs.filter(m => m.r === 'run' && !m.st).length;


  return {
    sid, sess, titleOf, bind, newSession, canLeave, gotoSession, delSession, load, PERSIST_TEXT_MAX, slimText, slimMsg, slimSession, save, saveTimer, saveSoon, saveFlush, push, pendingRun,
  };
}
