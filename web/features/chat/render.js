/* 助手域：消息 / 回合 / 卡片渲染与流式气泡 —— 由 chat.js 按域机械拆出（纯搬移，不改逻辑与文案）。
   跨域状态住 state.js（活绑定读、setter 写），跨域函数经 deps 递入
   （后建域先给转发、调用时现取，与拆分前同一闭包里函数声明提升同义）。 */
import { autoRun, msgs, live, liveEl, setLiveEl, refs, acts, turns, el, esc, cap, when } from './state.js';

export function createChatRender(deps) {
  const {
    page, save, push, restoreFiles, finishTask, cardsNode, turnOf, send, openPanel, note, ACTS, actUndo, CHAT_TOOLS,
  } = deps;

  /* ---------- 画 ---------- */
  /* 你发出去的那条：正文里的「[引用素材：名字]」渲染成**高亮文字**（跟输入框里那一个同款手法），
     悬停给出类型 / 资产号 / 任务号 —— 号写出来才看得见，不藏在悬停里。 */
  function meHtml(m) {
    const refs = m.refs || [];
    const t = String(m.t || '');
    const re = /\[引用素材：([^\]\n]*)\]/g;
    let html = '', last = 0, mm;
    while ((mm = re.exec(t))) {
      html += esc(t.slice(last, mm.index));
      const r = refs.find(x => x && x.short === mm[1])
        || refs.find(x => x && x.name === mm[1])
        || refs.find(x => x && x.assetId && mm[1].indexOf(x.assetId) >= 0) || null;
      const meta = r ? [r.type, r.assetId ? '资产 ' + r.assetId : '', r.taskId ? '任务 ' + r.taskId : '']
        .filter(Boolean).join(' · ') : '';
      html += '<span class="ac-mref"' + (meta ? ' title="' + esc(meta) + '"' : '') + '>' + esc(mm[0]) + '</span>';
      last = mm.index + mm[0].length;
    }
    html += esc(t.slice(last));
    return html;
  }
  const QUICK = [
    '我现在哪些平台能用？', '素材库里有哪些角色？', '这一条素材的音色配好了吗？',
    '生图有哪些型号，分别支持什么参数？', '最近 7 天文字 AI 用了多少？', '把这张图看看，照它的样子出一张',
  ];
  /* 空态的问题样本跟着脚下这一页走：在导演台问「哪些平台能用」不如问「这镜缺什么」有用。 */
  const QUICK_BY_PAGE = {
    'director.html': ['这一镜还缺什么？', '帮我比较这几条候选', '把这段接到上一镜要怎么改？', '按当前分镜找不连贯的地方'],
    'assets.html': ['这一屏哪些本机还没有？', '找出最近失败的任务', '把这一屏存回本机', '按提示词找一条适合做封面的'],
    'chars.html': ['库里哪些角色还没有预览图？', '这一条适合配什么声音？', '找出同一个角色的不同设定图'],
    'studio.html': ['这一栏有哪些型号能用？', '按当前参数估一下这次要花多少', '这条提示词适合哪个型号？'],
    'favorites.html': ['我收藏里有哪些适合做封面的？', '按备注找一条素材'],
    'usage.html': ['这个月花在哪几家？', '哪一家余额快没了？', '最近失败的任务多吗？'],
    'settings.html': ['哪一家密钥还没配？', '本机环境还缺什么？', '哪些自定义供应商没被代理认出来？'],
  };
  const quickFor = () => QUICK_BY_PAGE[page()] || QUICK;
  function runNode(m) {
    const d = document.createElement('div');
    /* 状态挂在卡上：待确认（st 为空）是琥珀，做完是普通卡，失败/结果未知各有各的色。 */
    d.className = 'ac-m ac-run ' + (m.st ? 's-' + m.st : 's-gate');
    const c = document.createElement('div');
    c.className = 'ac-bd ac-run-card';
    const hd = document.createElement('div');
    hd.className = 'ac-run-hd';
    /* 标题**按动作取**，不是写死两个 —— 以前只有 generate 与 set_setting 两张卡，
       加上「填输入框 / 点按钮」之后一律写「提交生成任务」会让用户以为助手要花钱，
       而这一下要的只是把字填好。判据只此一份（ACTS 各自的标题）。 */
    hd.textContent = (ACTS[m.act] && ACTS[m.act].title || ACTS[m.act] && ACTS[m.act].名 || '执行')
      + (m.auto ? ' · 按设置自动执行' : ' · 等你确认');
    c.appendChild(hd);
    (m.人话 || [m.t]).forEach(L => {
      const row = document.createElement('div');
      row.className = 'ac-run-row';
      row.textContent = L;                       // 提示词与型号名都是外部文本：只走 textContent
      c.appendChild(row);
    });
    if (m.out) {
      const st = document.createElement('div');
      /* 「结果未知」是第四种状态：不是成功也不是失败，颜色与措辞都不能复用那两档
         （复用 err 那档等于换个样子说「失败」，用户还是会立刻重做）。 */
      st.className = 'ac-run-st ' + (m.st === 'err' ? 'err'
        : m.st === 'uncertain' ? 'uncertain'
        : m.st === 'run' ? 'run' : 'ok');
      st.textContent = m.out;
      c.appendChild(st);
    }
    /* 改完的那几处要留在卡片上：只写一句「做完了」的话，用户想回头看一眼刚动的是哪一镜，
       只能自己翻时间线找。定位按钮每一条 ids 一枚（导演台是镜头），
       点了才跳 —— 执行完那一下只闪、不抢当前视图。 */
    if (m.st === 'ok' && Array.isArray(m.changedIds) && m.changedIds.length) {
      const row = document.createElement('div');
      row.className = 'ac-run-changed';
      const lab = document.createElement('span');
      lab.textContent = '改动了 ' + m.changedIds.length + ' 处';
      row.appendChild(lab);
      m.changedIds.forEach((id, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ac-loc';
        b.dataset.changedId = id;
        b.textContent = m.changedIds.length > 1 ? '定位 ' + (i + 1) : '定位';
        b.onclick = () => locateChanged(m, id);
        row.appendChild(b);
      });
      c.appendChild(row);
    }
    d.appendChild(c);
    if (!m.st) {
      const ft = document.createElement('div');
      ft.className = 'ac-run-bd';
      const go = document.createElement('button');
      go.className = 'tool acc';
      go.textContent = '执行';
      const no = document.createElement('button');
      no.className = 'ghost';
      no.textContent = '取消';
      go.onclick = () => execRun(m);
      no.onclick = () => {
        m.st = 'cancel';
        m.out = '用户没执行，这一条作废（数据与任务都没动）';
        acts.push({ 动作: m.act, 结果: '被取消', 说明: cap(m.t, 200), at: Date.now() });
        save(); paint();
      };
      ft.appendChild(go); ft.appendChild(no);
      d.appendChild(ft);
    }
    return d;
  }
  /* 真的执行这一张卡片。校验在画卡片之前就全做完了（见 send 里RUN 那一支），
     所以「不用确认」只是省掉那一下点击 —— 一张卡片只认一次执行这条不能省：
     重复提交 = 平台那边多一条任务（没有幂等键的家尤其如此）。 */
  /* 卡片执行完，把结果回填到回合里的动作条目（state / changedIds / undo）。
     回合是刷新后仍能看到「这一轮到底动了什么」的唯一结构化账；卡片本身只是气泡。 */
  function turnActionPatch(m, patch) {
    const t = turnOf(m && m.turnId);
    if (!t) return;
    const a = (t.actions || []).find(x => x.id === (m && m.aid));
    if (!a) return;
    Object.assign(a, patch || {});
    if (patch && Array.isArray(patch.changedIds) && patch.changedIds.length) {
      const key = /^(select_take|cut_timeline|set_clip|undo_edit|timeline_apply)$/.test(m.act) ? 'clips'
        : /^subtitle_/.test(m.act) ? 'subtitles' : '';
      if (key) t.changed[key] = patch.changedIds;
    }
    save();
  }
  /* 一处改动属于哪一页：看这一轮冻结的作用域，不看用户此刻停在哪 ——
     切走之后回执还留在会话里，点「定位」应当回它当初动过的那一页。 */
  const changedOrigin = t => {
    const r = String((t && t.scope && t.scope.route) || '');
    if (/^director\.html/.test(r)) return 'director';
    return '';
  };
  const originZh = n => (n === 'director' ? '导演台' : '');
  function locateChanged(m, id) {
    const name = changedOrigin(turnOf(m && m.turnId));
    if (!name) return note('这一处不在可定位的页面里', 'warn');
    const B = window.WBBridge && WBBridge.get ? WBBridge.get(name) : null;
    if (!B || typeof B.locate !== 'function') {
      return note('先切到' + originZh(name) + '再点「定位」：它现在还没有加载', 'warn');
    }
    let r = null;
    try { r = B.locate([id], { focus: true }); } catch (e) { r = { ok: false, reason: errText(e) }; }
    if (!r || r.ok === false) return note((r && r.reason) || ('没找到这一处：' + id), 'warn');
    note('已定位到：' + (r.label || id), 'info');
  }
  /* 执行成功那一下的静默高亮：只闪、不切视图；桥拒绝（不在前台 / 找不到）就当没这回事，
     不拿一句「导演台不在前台」打扰一个刚刚才提交成功的动作。 */
  function flashChanged(t, ids) {
    const name = changedOrigin(t);
    if (!name || !ids || !ids.length) return;
    try {
      const B = window.WBBridge && WBBridge.get ? WBBridge.get(name) : null;
      if (B && typeof B.locate === 'function') B.locate(ids, { focus: false });
    } catch (e) {}
  }
  async function execRun(m) {
    if (m.st && m.st !== 'uncertain') return;    // 已执行 / 取消过：再点什么都不做
    if (live) { note('正在写回答，先按「停止」再执行', 'warn'); return; }
    m.st = 'run';
    m.out = '正在提交…';
    save(); paint();
    try {
      /* fail-closed：这一张卡片只能从注册表跑。以前目录没装成时这里直接调 `ACTS[m.act].run`，
         等于把 planToken（一次性、点了第二次就没了）、幂等键与串行锁整个跳过 ——
         同一条「提交生成」能被点成两笔付费任务。没有 planId 的旧卡片同理：宁可报错也不猜。 */
      if (!CHAT_TOOLS.registry()) throw new Error(CHAT_TOOLS.regClosed());
      if (!m.planId) throw new Error('这张卡片没有执行凭据：让助手重新提一次');
      const r = await CHAT_TOOLS.registry().run(m.planId, { pin: m.钉, card: m, route: page(), operationId: m.opId });
      if (r && r.thrown) throw r.thrown;
      if (r && r.ok === false && r.reason && !r.text) r = { ok: false, text: r.reason };
      const changedIds = (r && (r.changedIds || r.ids)) || [];
      m.st = r && r.ok === false ? 'err' : 'ok';
      m.out = (r && r.text) || '做完了';
      if (m.st === 'ok' && changedIds.length) m.changedIds = changedIds.slice();
      acts.push({ 动作: m.act, 结果: m.st === 'err' ? '失败' : '成功', 说明: cap(m.out, 300), at: Date.now() });
      turnActionPatch(m, {
        state: m.st === 'err' ? 'error' : 'ok', resultText: cap(m.out, 500),
        changedIds,
        undo: (r && r.undo) || actUndo(m.act) || '',
      });
      if (m.st === 'ok') flashChanged(turnOf(m.turnId), changedIds);
    } catch (e) {
      /* 「结果未知」**绝不写成「失败」**。
         Net 默认 30 秒没回响应就超时，而视频平台建任务经常超过 30 秒 ——
         那不是边缘情况，是常态。这一路上游很可能已经受理并扣了费，
         卡片写「失败了」的话，用户最自然的反应是再问一次让助手重做 —— **那就是第二次扣费**。
         同一个 App 里 studio.html 与导演台都专门分出了这一类（判据是 Api.maybeSubmitted），
         只有助手这条路径缺了这道防线。 */
      if (window.Api && Api.maybeSubmitted && Api.maybeSubmitted(e)) {
        m.st = 'uncertain';
        m.out = '已提交但没等到回应，可能已经扣费。'
          + '先到工作台的右栏列表核对，别马上重做：再点一次就是第二次扣费。';
        acts.push({ 动作: m.act, 结果: '结果未知', 说明: cap(m.out, 300), at: Date.now() });
        turnActionPatch(m, { state: 'uncertain', resultText: cap(m.out, 500) });
      } else {
        m.st = 'err';
        m.out = '失败了：' + cap(errText(e), 400);
        acts.push({ 动作: m.act, 结果: '失败', 说明: cap(m.out, 300), at: Date.now() });
        turnActionPatch(m, { state: 'error', resultText: cap(m.out, 500), error: cap(errText(e), 300) });
      }
    }
    save(); paint();
  }

  /* ---------- 选择框：助手拿不准时把选项摆出来，复用工作台那套面板 ---------- */
  /* 上限只为界面装得下（八题十候选就够一屏了），不是「不许问这么多」——
     真的超了就在面板里写明裁掉多少，用户自己在自由输入框里补。 */
  const ASK_Q_MAX = 8, ASK_O_MAX = 10;
  /* 每题的别名与候选夹取走公共层那一份（TextAI.qaOf），这里只留「一屏装得下几题」——
     以前这两处各抄一遍四个别名，抄出两份不一样的上限（润色 6 个候选不限题数、这里 8 题 ×10），
     同一段模型回包在两处解析出的题数与候选数能不同。 */
  function askOf(arg) {
    return TextAI.qaOf(arg, ASK_O_MAX).slice(0, ASK_Q_MAX);
  }
  function askNode(m) {
    const d = document.createElement('div');
    d.className = 'ac-ask';
    if (m.st) {                                   // 已经答过：收成一行，别再摆一遍没答完的面板
      d.className += ' done';
      d.textContent = '（这组问题你已经答过）' + m.st;
      return d;
    }
    const host = document.createElement('div');
    d.appendChild(host);
    const cut = (m.qs || []).filter(q => q.cut).length;
    InlinePolish.ask(host, {
      title: '助手想先问你几件事',
      intro: '不想选候选就点最后一个「其他」自己写。'
        + (cut ? '（有 ' + cut + ' 题候选太多，只画了前 ' + ASK_O_MAX + ' 个）' : ''),
      questions: m.qs,
      submitLabel: '按这些回答继续',
      skipLabel: '先不用了，你按默认理解走',
      state: m.pick || [],
      /* 选/写任何一处都存回这条消息：paint() 是全量重画（任务出结果、系统通知都会触发），
         不存的话用户点了一半的候选会被重画抹掉。 */
      onChange(st) { m.pick = st; },
      onSubmit(t) {
        m.st = cap(t, 300);
        save();
        send('（按你在上面给的选项回答了）\n' + t);
      },
      onSkip() {
        m.st = '（跳过了）';
        save();
        send('（那几个问题我跳过了，你按默认理解往下走；拿不准就明说缺什么，别猜。）');
      },
    });
    return d;
  }

  /* ---------- 本轮 Skill 芯片 ----------
     正文不复制进回合（只存了元数据），点开时现读；读不到就说读不到。
     库里那份与本轮快照的版本或内容哈希不同，说明这一轮带的是旧写法 —— Skill 每轮开跑前
     才取一次，改完当轮不会热更新，不标「下一轮生效」会让用户以为刚才的修改没保存。 */
  /* 版本号只有作者手写时才会变，Skill Hub 里改正文不动版本号是常事：所以「这一轮带的是不是旧写法」
     要拿内容哈希再判一次。每份 Skill 20 秒最多读一次全文（一轮最多两份），两次读之间走缓存。 */
  const SKILL_LIVE_TTL = 20000;
  let skillLiveAt = 0;
  const skillLiveMap = new Map();
  async function liveSkill(id, force) {
    if (force || Date.now() - skillLiveAt > SKILL_LIVE_TTL) { skillLiveAt = Date.now(); skillLiveMap.clear(); }
    if (skillLiveMap.has(id)) return skillLiveMap.get(id);
    let v = null;
    try {
      const f = await window.WbSkills.full(id);
      v = { hash: String(f.contentHash || ''), version: Number(f.version) || 1, enabled: f.enabled !== false };
    } catch (e) { v = null; }
    skillLiveMap.set(id, v);
    return v;
  }
  function skillState(s, now, live) {
    if (!now && !live) return 'gone';
    if ((now && now.enabled === false) || (live && live.enabled === false)) return 'off';
    const ver = (now && now.version) || (live && live.version) || 1;
    if (String(ver) !== String(s.version || 1)) return 'next';
    const hash = (live && live.hash) || (now && now.contentHash) || '';
    if (s.contentHash && hash && String(hash) !== String(s.contentHash)) return 'next';
    return '';
  }
  async function openSkill(s) {
    let full = null;
    try { full = await window.WbSkills.full(s.id); } catch (e) { full = null; }
    if (!full) return note('「' + (s.name || s.id) + '」读不出来', 'warn');
    let now = null;
    try { now = (await window.WbSkills.list()).find(x => x && x.id === s.id) || null; } catch (e) {}
    const live = await liveSkill(s.id, true);
    const st = skillState(s, now, live);
    const libVer = (live && live.version) || (now && now.version) || 1;
    const ver = '本轮用的是 v' + (s.version || 1)
      + (s.truncated ? '（正文过长，只带了前 ' + s.truncatedChars + ' 字）' : '');
    const sub = st === 'next' ? ver + ' · 库里已经是 v' + libVer + '：改过的写法下一轮才生效'
      : st === 'off' ? ver + ' · 库里这份已经停用：下一轮不再带它'
        : st === 'gone' ? ver + ' · 库里已经找不到这一份了'
          : ver + ' · 与本轮用的是同一份';
    await window.UiDialog.open({
      title: (full.name || s.name || s.id) + '（' + s.id + '）',
      sub,
      html: '<pre class="ac-skill-pre">' + esc(full.body || '（正文是空的）') + '</pre>',
      actions: [{ label: '关闭', primary: true }],
    });
  }
  function skillStrip(sks) {
    const box = document.createElement('div');
    box.className = 'ac-skills';
    const btns = new Map();
    sks.forEach(s => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ac-skill';
      b.dataset.skillId = s.id;
      b.title = '看这一份 Skill 的正文';
      b.textContent = (s.name || s.id) + ' · v' + (s.version || 1);
      b.onclick = () => openSkill(s);
      btns.set(s.id, b);
      box.appendChild(b);
    });
    try {
      if (window.WbSkills) Promise.all([window.WbSkills.list().catch(() => [])]
        .concat(sks.map(s => liveSkill(s.id)))).then(res => {
        const items = res[0] || [], lives = res.slice(1);
        sks.forEach((s, i) => {
          const b = btns.get(s.id);
          if (!b) return;
          const st = skillState(s, (items || []).find(x => x && x.id === s.id), lives[i]);
          if (st !== 'next' && st !== 'off') return;
          const em = document.createElement('em');
          em.className = 'ac-skill-tag' + (st === 'off' ? ' off' : '');
          em.textContent = st === 'off' ? '已停用' : '下一轮生效';
          b.appendChild(em);
        });
      }).catch(() => {});
    } catch (e) {}
    return box;
  }
  /* 这一轮的工具活动拆成三块：工序（画成一条脊）、这一轮带的 Skill、来源。
     以前是三样并排的块（.ac-turn 折叠卡 + .ac-skills + .ac-src），
     现在收进**一张工单卡**的三层：工序在上，Skill 在工序之前，来源在最后。 */
  function turnParts(m) {
    const t = turnOf(m.turnId);
    if (!t) return null;
    const src = (t.sources || []).filter(x => x && /^https?:\/\//i.test(x.url || ''));
    return { skills: t.skills || [], sources: src, tools: t.tools || [], status: t.status, error: t.error };
  }
  /* 工序脊的节点：这一轮做过的每一道工序一个节点 —— 绿=做完 红=失败 蓝=在跑 琥珀=等你点头。
     名字走 chat-tools.js 那份短名表（TOOLS 表里只有 id，界面上要给人看中文）。 */
  function toolZhOf(name) {
    try { if (CHAT_TOOLS && typeof CHAT_TOOLS.toolZh === 'function') return CHAT_TOOLS.toolZh(name); } catch (e) {}
    return String(name || '');
  }
  function actTitleOf(act) {
    const a = ACTS && ACTS[act];
    return (a && (a.title || a.名)) || String(act || '');
  }
  function durOfTool(x) {
    if (!x || !x.endedAt || !x.startedAt) return '';
    const s = Math.max(0, Math.round((x.endedAt - x.startedAt) / 1000));
    return s ? s + 's' : '';
  }
  function spineNodes(parts) {
    const seen = new Set();
    const nodes = [];
    parts.forEach(p => {
      if (p.r === 'turn') {
        const t = turnOf(p.turnId);
        if (!t) return;
        (t.tools || []).forEach(x => {
          const k = x.id || x.name;
          if (seen.has(k)) return;
          seen.add(k);
          nodes.push({
            kind: 'tool', name: toolZhOf(x.name), raw: x.name, state: x.state || '',
            ms: durOfTool(x), err: x.error || '', size: x.size || 0, args: x.argsDigest || '',
          });
        });
      } else if (p.r === 'run') {
        nodes.push({
          kind: 'act', name: actTitleOf(p.act), state: p.st || '', act: p.act,
          ms: '', err: p.out || '', detail: (p.人话 || []).join(' · '),
        });
      }
    });
    return nodes;
  }
  /* 这一轮带的 Skill（它是这一轮的前提，放在工序之前） */
  function collectSkills(parts) {
    const sks = [];
    parts.forEach(p => {
      if (p.r !== 'turn') return;
      const t = turnOf(p.turnId);
      if (!t) return;
      (t.skills || []).forEach(s => { if (s && !sks.some(x => x.id === s.id)) sks.push(s); });
    });
    return sks;
  }
  function spineEl(nodes) {
    if (!nodes.length) return null;
    const box = document.createElement('div');
    box.className = 'ac-spine';
    const rows = nodes.map(n => {
      let st = 'done';
      if (n.kind === 'act') {
        if (!n.state) st = 'wait';
        else if (n.state === 'err') st = 'bad';
        else if (n.state === 'uncertain') st = 'wait';
        else if (n.state === 'run') st = 'run';
        else if (n.state === 'cancel') st = 'skip';
      } else {
        if (n.state === 'error') st = 'bad';
        else if (n.state === 'running') st = 'run';
      }
      const more = n.err || (n.args ? '参数 ' + cap(n.args, 60) : '') || n.detail || '';
      const row = document.createElement('div');
      row.className = 'ac-sp-row ' + st;
      const dot = document.createElement('i');
      dot.className = 'ac-sp-dot';
      const nm = document.createElement('span');
      nm.className = 'ac-sp-name';
      nm.textContent = n.name;
      const ms = document.createElement('span');
      ms.className = 'ac-sp-ms';
      ms.textContent = n.ms;
      row.appendChild(dot); row.appendChild(nm); row.appendChild(ms);
      if (more) {
        const d = document.createElement('div');
        d.className = 'ac-sp-more';
        d.textContent = more;
        row.appendChild(d);
      }
      return row;
    });
    rows.forEach(r => box.appendChild(r));
    const tg = document.createElement('button');
    tg.type = 'button';
    tg.className = 'ac-sp-toggle';
    tg.textContent = '展开工序';
    tg.onclick = () => {
      const open = box.classList.toggle('open');
      tg.textContent = open ? '收起工序' : '展开工序';
    };
    box.appendChild(tg);
    return box;
  }
  /* 来源列表：模型正文里的 [来源 n] 必须一眼能点开，
     藏进「工具活动」等于让用户先展开一层才拿得到链接。 */
  function srcBox(src) {
    const sb = document.createElement('div');
    sb.className = 'ac-src';
    const sh = document.createElement('div');
    sh.className = 'ac-src-h';
    sh.textContent = '来源';
    sb.appendChild(sh);
    src.forEach(x => {
      const a = document.createElement('a');
      a.className = 'ac-src-a';
      a.href = window.safeHref ? window.safeHref(x.url) : '';
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = '[来源 ' + (x.n || '?') + '] ' + (x.title || x.url)
        + (x.domain ? ' · ' + x.domain : '');
      sb.appendChild(a);
    });
    return sb;
  }
  /* 工单卡：动了手的那一轮。卡左缘一条状态色带，卡内从上到下是固定的几层。 */
  function jobCard(parts, nodes) {
    const card = document.createElement('article');
    card.className = 'ac-job s-' + jobState(parts);
    /* ① 这一轮带的 Skill（它是这一轮的前提，放在工序之前） */
    const sks = collectSkills(parts);
    const srcs = [];
    parts.forEach(p => {
      if (p.r !== 'turn') return;
      const t = turnParts(p);
      if (!t) return;
      t.sources.forEach(x => { if (!srcs.some(y => y.n === x.n && y.url === x.url)) srcs.push(x); });
    });
    if (sks.length) card.appendChild(skillStrip(sks));
    /* ② 工序脊 */
    const spine = spineEl(nodes);
    if (spine) card.appendChild(spine);
    /* ③ 其余按原来的先后顺序：执行闸 → 结论 → 产物 → 选择框 → 过程小条 */
    parts.forEach(p => { if (p.r !== 'turn' && p.r !== 'note' && p.r !== 'err') card.appendChild(node(p)); });
    /* ④ 来源 */
    if (srcs.length) card.appendChild(srcBox(srcs));
    return card;
  }

  function node(m) {
    /* 'turn'（工具活动）不再单独成块 —— 它已经被工序脊吸收了（见 jobCard / spineEl）。 */
    if (m.r === 'run') return runNode(m);
    if (m.r === 'cards') return cardsNode(m);
    if (m.r === 'ask') return askNode(m);
    const d = document.createElement('div');
    if (m.r === 'step') { d.className = 'ac-step'; d.textContent = m.t; return d; }
    d.className = 'ac-m ac-' + (m.r === 'me' ? 'me' : m.r);
    const b = document.createElement('div');
    b.className = 'ac-bd';
    /* 助手的回答与「任务出结果了」那条通知按 markdown 画（模型本来就爱用 ** 和列表）；
       用户自己那条保持原样 —— 他要确认的是「我打出去的就是这句」，渲染一遍反而对不上。
       灰色小条与报错是界面文案，本来就不带 markdown。存的是原文（m.t），
       所以「复制」按钮复制的仍是原始 markdown，刷新后重画也还是它。 */
    if (m.r === 'ai' || m.r === 'note') {
      b.className += ' md';
      if (window.Md) Md.mount(b, m.t); else b.textContent = m.t;
    } else b.textContent = m.t;
    /* 用户那条：正文里的「[引用素材：名字]」渲染成**高亮文字** ——
       跟输入框里那一个同款手法，悬停给出类型 / 资产号 / 任务号。
       引用不再走下面那排小芯片了：它已经回到正文里（那排芯片只留附件 —— 文件不是正文的一部分）。 */
    if (m.r === 'me') {
      b.innerHTML = meHtml(m);
      if ((m.fs || []).length) {
        const fw = document.createElement('div');
        fw.className = 'ac-mfs';
        (m.fs || []).forEach(f => {
          const s = document.createElement('span');
          s.className = 'ac-fi' + (f.ok ? '' : ' warn');
          s.title = (f.ok ? '' : '字节已不在 ') + (f.note || '') + '｜' + (f.name || '');
          s.textContent = (f.kind || '文件') + '·' + cap(f.name || '', 18);
          fw.appendChild(s);
        });
        d.appendChild(fw);
      }
    }
    d.appendChild(b);
    /* 「重发」：答到一半出错时挂在这条下面（m.again 是当时那句原话）。
       以前失败后**没有任何出口** —— 输入框在发请求之前就清空了，想再问一遍得重打一遍。 */
    if (m.again) {
      const ft2 = document.createElement('div');
      ft2.className = 'ac-ft';
      const ag = document.createElement('button');
      ag.textContent = '重新问一次';
      ag.title = '把原话放回输入框（附件也一并放回）';
      ag.onclick = () => {
        try { el.ta.value = m.again; } catch (e) {}
        if (m.files && m.files.length) restoreFiles(m.files);
        openPanel();
        if (window.focusQuiet) window.focusQuiet(el.ta); else el.ta.focus();
      };
      ft2.appendChild(ag);
      d.appendChild(ft2);
    }
    if (m.r === 'ai' || m.r === 'note') {
      const ft = document.createElement('div');
      ft.className = 'ac-ft';
      const span = document.createElement('span');
      span.textContent = when(m.at);
      const cp = document.createElement('button');
      cp.textContent = '复制';
      cp.onclick = async () => {
        if (await window.copyText(m.t)) note('已复制到剪贴板', 'ok');
        else note('浏览器不让直接复制，选中正文手动复制吧', 'warn');
      };
      ft.appendChild(span); ft.appendChild(cp);
      d.appendChild(ft);
    }
    return d;
  }
  /* ---------- 一轮 = 你发出去的那条 + 助手的回应 ----------
     助手的回应有两种形态：
       · 纯回答（没调工具、没动作、没产物）→ **一条气泡**（左对齐）
       · 动过手（查了 / 写了 / 提交了 / 产出了）→ **一张工单卡**（左缘一条状态色带）
     消息存储格式一个字没动（还是那串扁平的 msgs）—— 只是画的时候按轮归堆。
     怎么分轮：以「你发出去的那条」为界，它后面到下一条之前的块都归这一轮。 */
  /* 回合级重画缓存：工具循环里每条 push 都触发整屏重画，60 条消息 × 每条一次 DOMParser
     是那口最深的锅。回合一旦被更新的回合接上就不再变，签名没变的回合把节点**原样**
     挂回去（搬动节点不重建，里面的按钮 / 选择框状态原样保留）。签名要盖住渲染会读的
     全部可变字段：st / out / pick / changedIds / qs，与 turn 卡的 status 和每道工序的状态。 */
  const turnCache = new Map();   // 回合首条消息对象 → { sig, el }
  function turnSigOf(me, parts) {
    let s = me ? String(me.at) + ',' + (me.st || '') + ',' + String(me.t || '').length : '';
    for (const m of parts) {
      s += '|' + String(m.at) + ',' + m.r + ',' + (m.st || '') + ',' + String(m.out || '')
        + ',' + (m.pick ? JSON.stringify(m.pick) : '')
        + ',' + (m.changedIds ? m.changedIds.length : 0)
        + ',' + (Array.isArray(m.qs) ? m.qs.length : 0);
      if (m.r === 'turn') {
        const t = turnOf(m.turnId);
        if (t) {
          /* 工单卡读的每一处可变字段都在这：状态 / 错误 / 每道工序的状态·错因·体积·
             参数摘要·起止（时长）·来源清单。漏一处就是「卡画着旧样子」。 */
          s += ',' + (t.status || '') + ',' + (t.error || '');
          const tools = Array.isArray(t.tools) ? t.tools : [];
          for (const x of tools) {
            s += ',' + (x.state || '') + ',' + (x.error || '') + ',' + (x.size || 0)
              + ',' + String(x.argsDigest || '') + ',' + (x.startedAt || 0) + ',' + (x.endedAt || 0);
          }
          const src = Array.isArray(t.sources) ? t.sources : [];
          for (const x of src) s += ',' + String((x && x.url) || '');
        }
      }
    }
    return s;
  }
  function cachedTurnEl(me, parts) {
    const key = me || parts[0];
    const sig = turnSigOf(me, parts);
    const hit = turnCache.get(key);
    if (hit && hit.sig === sig) return hit.el;
    const el = turnEl(me, parts);
    turnCache.set(key, { sig, el });
    while (turnCache.size > 48) turnCache.delete(turnCache.keys().next().value);
    return el;
  }
  function turnsEl() {
    const wrap = document.createElement('div');
    wrap.className = 'ac-turns';
    let me = null;            // 这一轮你发的那条
    let parts = [];           // 这一轮助手的块
    const closeTurn = () => {
      if (!me && !parts.length) return;
      wrap.appendChild(cachedTurnEl(me, parts));
      me = null; parts = [];
    };
    msgs.forEach(m => {
      if (m.r === 'me') { closeTurn(); me = m; return; }
      parts.push(m);
    });
    closeTurn();
    return wrap;
  }
  function turnEl(me, parts) {
    const t = document.createElement('div');
    t.className = 'ac-turn';
    if (me) t.appendChild(node(me));
    /* 「动没动手」看的是**有没有真工序**（查了 / 提了动作 / 产出了东西），
       不是看这一轮有没有消息 —— 纯回答也会带一份 Skill（那只是「按什么规范写」，
       它没查、没写、没花钱，不该因此升格成一张工单卡）。 */
    const nodes = spineNodes(parts);
    const hasCards = parts.some(x => x.r === 'cards');
    if (nodes.length || hasCards) {
      t.appendChild(jobCard(parts, nodes));
    } else {
      /* 纯回答：一条气泡（选择框也在这儿），外面挂这一轮带的 Skill。 */
      parts.filter(x => x.r === 'ai' || x.r === 'ask').forEach(x => t.appendChild(node(x)));
      const sks = collectSkills(parts);
      if (sks.length) t.appendChild(skillStrip(sks));
    }
    /* 通知与报错是这一轮的旁白，摆在卡的外面。 */
    parts.filter(x => x.r === 'note' || x.r === 'err').forEach(x => t.appendChild(node(x)));
    return t;
  }
  /* 这一轮的状态：卡左缘那条色带按它上色（绿=做完 / 琥珀=等你点头 / 红=失败 / 紫=在跑）。 */
  function jobState(parts) {
    let fail = false, run = false, wait = false;
    parts.forEach(p => {
      if (p.r === 'err') fail = true;
      else if (p.r === 'run') {
        if (!p.st) wait = true;
        else if (p.st === 'err' || p.st === 'uncertain') fail = true;
        else if (p.st === 'run') run = true;
      } else if (p.r === 'turn') {
        const t = turnOf(p.turnId);
        if (!t) return;
        if (t.status === 'error') fail = true;
        if ((t.tools || []).some(x => x.state === 'error')) fail = true;
        if ((t.tools || []).some(x => x.state === 'running')) run = true;
      }
    });
    if (fail) return 'failed';
    if (wait) return 'gate';
    if (run) return 'running';
    return 'done';
  }
  /* jump=true：这一次重画**一定要**滚到底 —— 打开/切换会话、清空、刚发出去一句话，
     这些时候用户要看的就是最新那条，哪怕重画前他正往上翻着找上一次的答案。
     不加参数而让所有 paint 都滚到底，等于把「往上翻」这个动作废掉了：
     finishTask 那 12 秒一轮的定时器、系统通知、任务出结果都会重画，翻上去的手感会被一次次拽回来。 */
  function paint(jump) {
    const box = el.body;
    if (!box) return;
    /* 正在流式写出的那条气泡要在重画之后**原样挂回去**：
       paint() 是全量重画（box.innerHTML=''），而 push() 无条件调它 ——
       finishTask 由 12 秒定时器驱动，正好落在流式期间时，那条气泡会被摘出 DOM 当场消失
       （请求还在跑、还在扣 tokens，字却不见了）。挂的是**同一个节点**，
       所以 addStream 闭包里那几个 bd/th/cur 引用照样有效，已经写出来的字也还在。 */
    /* 重画之前先看一眼「用户此刻是不是贴着底」与「最后一条是不是他自己刚发的」——
       这两个判据必须在 innerHTML='' **之前**读，清空之后再量就永远是 0。 */
    const wasBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 40;
    const lastMine = !!msgs.length && msgs[msgs.length - 1].r === 'me';
    const keep = live ? liveEl : null;
    /* 清空 + 逐条重建罩在公共件里：`box.innerHTML = ''` 之后新节点从 0 起，正在往上翻的人
       会被弹回顶。要不要贴底是**故意的滚动**，判据在上面那两行读（必须排在清空之前量），
       写在 keep 返回之后 —— 公共件的还原是无条件的，抢在它前面写就会被抹掉。 */
    Wb.viewport.keep(box, () => {
        box.innerHTML = '';
        if (!msgs.length) {
          const w = document.createElement('div');
          w.className = 'ac-wel';
          const who = document.createElement('div');
          who.className = 'ac-who';
          /* 开场白里那句「你点执行才真做」是这一层的承诺，勾了自动执行就不能再说这句话 */
          who.textContent = '查询都现查，数字都照结果说。要提交生成任务或改设置，我会先画一张卡片写清「哪一家、哪个型号、什么参数、素材从哪来」，'
            + (autoRun() ? '勾了「执行前不用确认」，卡片会自己提交。'
              : '你点「执行」才真做。')
            + '密钥和自定义地址我不碰。';
          w.appendChild(who);
          /* 空态的第一颗不是问句，是一颗**能立刻拿到答案**的按钮：
             新用户点开抽屉看到六颗问句，得自己猜「我该问什么」；
             而 `doctor` 那份体检（代理在不在线、哪家真能用、这个浏览器能不能出片、云同步配没配）
             写得很全却只有模型能调 —— 用户没有界面入口。
             这颗走的是现成那条 send（照样经文字 AI 那条路，拿到的是一份**说人话**的体检结论），
             不另搭一套：另搭一套就会与 doctor 那份判据走样。 */
          const dr = document.createElement('button');
          dr.className = 'ac-qi ac-dr';
          dr.textContent = '先体检这台机器';
          dr.title = '代理在不在线、哪几家能用、导出条件、云同步';
          dr.onclick = () => send('先给我做一次这台机器的体检，告诉我缺什么、每样怎么补');
          w.appendChild(dr);
          const q = document.createElement('div');
          q.className = 'ac-q';
          quickFor().forEach(s => {
            const b = document.createElement('button');
            b.className = 'ac-qi';
            b.textContent = s;
            b.onclick = () => send(b.textContent);
            q.appendChild(b);
          });
          w.appendChild(q);
          box.appendChild(w);
        } else box.appendChild(turnsEl());
        if (keep && keep.parentNode !== box) box.appendChild(keep);
    });
    /* 「贴到底」只在该贴的时候贴：任务出结果、系统通知、切页都会触发整块重画，
     * 而用户常常正在往上翻上一条结果 —— 无条件 scrollHeight 把他刚找到的那一行拽回底部
     * （表现为「往上翻两行它自己跳回去」）。
     * 三种情况才贴：调用方明说（切会话 / 新建 / 清空 / 刚发出去一条）、重画前本来就贴着底。
     * 那 40px 与 addStream 的 follow() 同一口径。 */
    if (jump || wasBottom || lastMine) box.scrollTop = box.scrollHeight;
  }
  /* 流式那一条：先只画已经收到的字，收尾时整块换成正式气泡 */
  function addStream() {
    const d = document.createElement('div');
    d.className = 'ac-m ac-ai ac-live';
    d.innerHTML = '<div class="ac-think" hidden></div><div class="ac-bd md"></div><div class="ac-ft"><span data-cur>正在写…</span></div>';
    const box = el.body;
    box.appendChild(d);
    const bd = d.querySelector('.ac-bd'), th = d.querySelector('.ac-think'), cur = d.querySelector('[data-cur]');
    let t = '', tt = '';
    const follow = () => { if (box.scrollTop + box.clientHeight >= box.scrollHeight - 40) box.scrollTop = box.scrollHeight; };
    /* 流式也按 markdown 画：一次回答里最常见的形态就是「**型号**：`x`」这种带标记的行，
       边收边渲染才看得出结构在成形。正文与思考各一个节拍器：一次 reader.read() 常带好几帧，
       逐帧碰 DOM + 读布局会把主线程占满，这里压成每帧至多一次。 */
    const paint = StreamPaint.coalesce(() => {
      if (!bd.isConnected) return;
      if (window.Md) { try { Md.stream(bd, t); } catch (e) { Md.mount(bd, t); } } else bd.textContent = t;
      follow();
    }, 80);
    const paintThink = StreamPaint.coalesce(() => {
      if (!th.isConnected) return;
      th.hidden = false;
      th.textContent = '思考：' + tt;
      th.scrollTop = th.scrollHeight;
    }, 120);
    d.scrollIntoView({ block: 'nearest' });
    setLiveEl(d);                       // paint() 靠它把这条保住（见 paint 里的说明）
    return {
      push(p, kind) {
        if (kind === 'reasoning') { tt += p; paintThink.run(); }
        else { t += p; paint.run(); }
      },
      note(s) { cur.textContent = s; },
      /* text() 是「按停止」与出错收尾时读全文的地方，那里必须看到最后一屏：
         所以把还没落笔的那一帧同步画掉（只等 rAF 的话，按下停止会少一截字）。 */
      text: () => { paint.flush(); paintThink.flush(); return t; },
      drop() { paint.cancel(); paintThink.cancel(); d.remove(); if (liveEl === d) setLiveEl(null); },
    };
  }


  return {
    meHtml, QUICK, QUICK_BY_PAGE, quickFor, runNode, turnActionPatch, changedOrigin, originZh, locateChanged, flashChanged, execRun, ASK_Q_MAX, askOf, askNode, SKILL_LIVE_TTL, skillLiveAt, skillLiveMap, liveSkill, skillState, openSkill, skillStrip, turnParts, toolZhOf, actTitleOf, durOfTool, spineNodes, collectSkills, spineEl, srcBox, jobCard, node, turnCache, turnSigOf, cachedTurnEl, turnsEl, turnEl, jobState, paint, addStream,
  };
}
