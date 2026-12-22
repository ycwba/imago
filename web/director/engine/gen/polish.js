/* 导演台生成域·润色全部文案：范围选择、整批问答、全片基调与逐条流式润色。装配在 ../gen.js，跨域件经 S 取。 */
import { parseJsonLoose } from '../../util.js';
import { defaultTakeOf, setTakePrompt, shotPromptOf, takeStatusZh } from '../../takes.js';

export function createGenPolish(E, S) {
const {
  $, allShots, scheduleSave, renderAll, shotPolishOf, setStatus,
  projOf, wsOf, regOf,
} = E;
const { takePromptHTML, keepPromptViews, restorePromptViews } = S;
/* 批量润色：镜头 / 候选两级选择，整批问答，逐条流式；审阅确认后才写回。
   素材与系统提示词沿用单镜的 shotPolishOf，文字请求独立于视频生成批次。 */
const POLISH_CONCUR = 4;
let polishAllRun = null;         // { ab, runProj, results, failed }
/* 每条候选都进范围列表；空描述只展示，不参加润色。
   key 是写回时的稳定身份，seq 决定结果排序。 */
function polishAllTargets() {
  const all = allShots();
  const targets = [];
  let seq = 0;
  all.forEach(sh => {
    /* 「画面」这一类没有了：每条候选就是一条候选镜头，各带自己那句描述。
       默认候选（这一镜的主描述）也是一条普通目标 —— 它同样可以单独润。 */
    (sh.candidates || []).forEach((c, i) => {
      if (!c) return;
      const own = String(c.prompt == null ? '' : c.prompt);
      const short = '候选 ' + (i + 1) + '（' + takeStatusZh(c) + '）';
      targets.push({ key: 't:' + sh.id + ':' + c.vid, kind: 'take', shot: sh, cand: c, vid: c.vid,
        text: own, canPolish: !!own.trim(), short, label: (sh.name || '未命名镜头') + ' · ' + short, seq: seq++ });
    });
  });
  return { targets, skipped: all.length - new Set(targets.filter(t => t.canPolish).map(t => t.shot)).size };
}
function refreshPolishAllBtn() {
  const btn = $('polishAll');
  if (!btn) return;
  if (polishAllRun) {
    btn.textContent = '停止润色';
    btn.disabled = false;
    btn.removeAttribute('title');
    return;
  }
  const { targets } = polishAllTargets();
  /* 同步近似「能不能润」：选中一家 + 本机有它的密钥（或环境密钥探到过）。
     环境密钥档在点击后还会被 TextAI.canRun 真判一次 —— 这里的闸只管把按钮的话说准。 */
  const pv = window.TextAI ? TextAI.prov(regOf()) : null;
  const hasAI = !!(pv && (TextAI.key(pv)
    || (TextAI._envIds && TextAI._envIds[TextAI.keyId(pv)])));
  const hasText = targets.some(t => t.canPolish);
  btn.textContent = '润色全部文案';
  btn.disabled = !hasText || !hasAI;
  const why = !hasText ? '暂无候选描述'
    : !window.TextAI || !pv ? '请在设置中选择文字 AI'
    : !hasAI ? '请在设置中填写文字 AI 密钥' : '';
  if (why) btn.title = why;
  else btn.removeAttribute('title');
}
/* 范围弹窗：芯片只切候选列表的显示（勾选集合跨芯片保留）；镜头行管它名下可润色目标，
   目标行各自可勾。底部那格「发给 AI 的备注」整批共用（与拆分镜同一句式，只进这一次请求）。
   一条都没勾时「开始润色」禁用 —— 主按钮在 body 画完之后才建，所以那道闸接在 onOpen 里。 */
async function polishAllScope(targets, skipped) {
  const groups = [];
  const byShot = new Map();
  targets.forEach(t => {
    let g = byShot.get(t.shot.id);
    if (!g) {
      g = { shot: t.shot, items: [] };
      byShot.set(t.shot.id, g);
      groups.push(g);
    }
    g.items.push(t);
  });
  const eligible = targets.filter(t => t.canPolish);
  const picked = new Set(eligible.map(t => t.key));
  const views = new Map();
  let sumEl = null, listEl = null, noteEl = null, syncGo = () => {};
  const v = await window.UiDialog.open({
    size: 'workflow',
    title: '润色文案',
    body(el) {
      el.innerHTML = '<div class="pl-scope">'
        + '<div class="pl-scope-chips ui-seg" role="group" aria-label="候选状态">'
        + '<button type="button" class="on" data-f="all" aria-pressed="true">全部</button>'
        + '<button type="button" data-f="done" aria-pressed="false">视频已生成</button>'
        + '<button type="button" data-f="todo" aria-pressed="false">未生成视频</button>'
        + '<button type="button" data-f="draft" aria-pressed="false">草稿</button>'
        + '</div>'
        + '<div class="pl-scope-list"></div>'
        + '<label class="pgroup"><span>润色备注（可选）</span><textarea class="ui-inp pl-note" rows="2"></textarea></label>'
        + '<div class="dlg-hint pl-scope-sum" role="status"></div>'
        + '</div>';
      listEl = el.querySelector('.pl-scope-list');
      sumEl = el.querySelector('.pl-scope-sum');
      noteEl = el.querySelector('.pl-note');
      const chips = el.querySelectorAll('.pl-scope-chips.ui-seg > button');
      let filter = 'all';
      const paint = () => {
        keepPromptViews(listEl, views);
        const active = document.activeElement;
        const focus = active && listEl.contains(active) ? {
          role: active.dataset.role, key: active.dataset.key,
          shot: active.closest('.pl-shot')?.dataset.shot,
        } : null;
        const vis = groups.map(g => ({ g, items: g.items.filter(t => filter === 'all'
          || (filter === 'draft' ? t.cand.status === 'draft'
            : filter === 'done' ? t.cand.status === 'succeeded' : t.cand.status !== 'succeeded')) }))
          .filter(v => v.items.length);
        Wb.viewport.keep(el, () => {
          listEl.innerHTML = vis.length ? vis.map(({ g, items }) => {
            const name = g.shot.name || '未命名镜头';
            const ready = g.items.filter(t => t.canPolish);
            const allOn = ready.length && ready.every(t => picked.has(t.key));
            return '<div class="pl-shot" data-shot="' + esc(g.shot.id) + '">'
              + '<label class="pl-shot-head"><input type="checkbox" data-role="shot" aria-label="' + esc(name + ' · 全部候选') + '"'
              + (allOn ? ' checked' : '') + (!ready.length ? ' disabled' : '') + '>'
              + '<b>' + esc(name) + '</b>'
              + '<span class="meta">' + ready.length + ' 可润色</span>'
              + '</label>'
              + '<div class="pl-takes">' + items.map(t =>
                '<div class="pl-take"><label class="pl-take-check"><input type="checkbox" data-role="take" data-key="' + esc(t.key) + '" aria-label="' + esc(t.label) + '"'
                + (picked.has(t.key) ? ' checked' : '') + (!t.canPolish ? ' disabled' : '') + '><span>' + esc(t.short) + '</span></label>'
                + takePromptHTML(t.text, t.key, views) + '</div>').join('')
              + '</div></div>';
          }).join('') : '<div class="empty">暂无候选</div>';
          restorePromptViews(listEl, views);
          [...listEl.querySelectorAll('input[data-role="shot"]')].forEach(inp => {
            const g = byShot.get(inp.closest('.pl-shot').dataset.shot);
            inp.indeterminate = !!(g && !inp.checked && g.items.some(t => t.canPolish && picked.has(t.key)));
          });
          const vidSel = eligible.filter(t => picked.has(t.key) && t.cand.status === 'succeeded').length;
          sumEl.textContent = '已选 ' + picked.size + ' / ' + eligible.length + ' 项'
            + (vidSel ? ' · 其中 ' + vidSel + ' 项已有视频（改文案后与视频不一致）' : '')
            + (skipped ? ' · 无描述 ' + skipped + ' 镜' : '');
          syncGo();
        }, { absolute: true });
        if (focus) {
          const next = [...listEl.querySelectorAll('input')].find(inp => inp.dataset.role === focus.role
            && inp.dataset.key === focus.key && inp.closest('.pl-shot').dataset.shot === focus.shot);
          if (next) window.focusQuiet(next);
        }
      };
      el.querySelector('.pl-scope-chips').addEventListener('click', e => {
        const b = e.target.closest('button[data-f]');
        if (!b) return;
        filter = b.dataset.f;
        [...chips].forEach(x => {
          x.classList.toggle('on', x === b);
          x.setAttribute('aria-pressed', String(x === b));
        });
        paint();
        window.focusQuiet(b);
      });
      listEl.addEventListener('change', e => {
        const inp = e.target;
        if (!inp || inp.tagName !== 'INPUT' || inp.disabled) return;
        const g = byShot.get(inp.closest('.pl-shot').dataset.shot);
        if (!g) return;
        if (inp.dataset.role === 'shot') {
          g.items.filter(t => t.canPolish).forEach(t => { if (inp.checked) picked.add(t.key); else picked.delete(t.key); });
        } else if (inp.checked) picked.add(inp.dataset.key);
        else picked.delete(inp.dataset.key);
        paint();
      });
      paint();
    },
    onOpen(el) {
      const dlg = el.closest('dialog');
      const go = dlg && dlg.querySelector('.pr-foot .pri');
      syncGo = () => { if (go) go.disabled = !picked.size; };
      syncGo();
    },
    actions: [{ label: '取消', value: null }, { label: '开始润色', value: 'go', primary: true }],
  });
  return v === 'go'
    ? { targets: eligible.filter(t => picked.has(t.key)), note: noteEl ? noteEl.value.trim() : '' }
    : null;
}
/* 润色前那一轮**整体**问答（与拆分镜同一套两段式）：问的是影响整批的取向
   （画风 / 光线 / 镜头语言），AI 自己判断要不要问；设置里选「从不问」整轮跳过。
   返回回答正文（'' = 没问出来 / 跳过）。独立的流程弹窗，问答完就收（批量的过程弹窗随后开）。 */
async function polishAskRound(chosen) {
  if (!TextAI.shouldAsk()) return '';
  const ask = { dead: false, resolve: null };
  const dlg = window.PromptReview.openProcess({
    size: 'workflow',
    title: '润色问答',
    onAbort() {
      ask.dead = true;
      const u = ask.resolve; ask.resolve = null;
      if (u) u(null);              // null = 取消（区别于「跳过」的空串）：整批不开跑
    },
  });
  const body = dlg.querySelector('#prBody');
  const askLive = InlinePolish.live(body, { title: '正在判断要不要先问几个问题…' });
  const sys = '你是专业视频提示词指导。用户即将对一批镜头的画面提示词做整体润色（每条各润一遍）。'
    + '请先判断要不要先问几个问题 —— 只问影响**整批**的问题（画风与视觉基调、光线与时段、'
    + '镜头语言取向、要不要统一的氛围词）；单条镜头自己的细节不用问。';
  const user = '这一批要润色的镜头提示词（共 ' + chosen.length + ' 条）：\n'
    + chosen.slice(0, 60).map(t => '- ' + t.label + '：' + String(t.text || '').replace(/\s+/g, ' ').slice(0, 200)).join('\n')
    + (chosen.length > 60 ? '\n（另有 ' + (chosen.length - 60) + ' 条未列）' : '');
  let r = { need: false, questions: [] };
  try {
    r = await TextAI.askPolish(regOf(), sys, user, {
      focus: POLISH_ASK_FOCUS, onDelta: (p, k) => askLive.push(p, k),
    });
  } catch (e) { /* 问不成不拦这一趟：照旧直接润 */ }
  if (ask.dead) return null;
  const qs = (r && r.need && Array.isArray(r.questions)) ? r.questions : [];
  if (!qs.length) { window.PromptReview.closeProcess(dlg); return ''; }
  InlinePolish.clear(body);
  InlinePolish.ask(body, {
    title: '整体取向',
    questions: qs,
    state: [],
    onChange: st => {},
    submitLabel: '开始润色',
    skipLabel: '跳过问答',
    onSubmit: t => { if (!ask.dead && ask.resolve) { const u = ask.resolve; ask.resolve = null; u(t || ''); } },
    onSkip: () => { if (!ask.dead && ask.resolve) { const u = ask.resolve; ask.resolve = null; u(''); } },
  });
  const t = await new Promise(res => { ask.resolve = res; });
  window.PromptReview.closeProcess(dlg);
  return t === null ? null : t || '';
}
/* ---------- 连续性设定（润色全部文案的第一步） ----------
   每条候选是**单独**一次文字 AI 调用、之后又是单独一次视频生成：各条看不到彼此，
   同一个人物 / 场景各写各的英文，生成出来就对不上。所以开跑前先让 AI 通读整部短片，
   定一份「人物外貌 / 场景环境 / 全片风格」的固定英文句子，用户可以就地改；
   每一条润色都带着它、要求逐字照抄。设定存在短片上（proj.polishBible），下次直接复用。 */
const BIBLE_MAX_BOARD = 14000;
function polishBoardText() {
  const proj = projOf();
  const lines = [];
  let used = 0;
  ((proj && proj.scenes) || []).forEach((sc, si) => {
    lines.push('【' + ((sc && sc.name) || ('场景 ' + (si + 1))) + '】');
    ((sc && sc.shots) || []).forEach((sh, k) => {
      const d = defaultTakeOf(sh);
      const txt = String(shotPromptOf(sh) || '').replace(/\s+/g, ' ').trim();
      const room = Math.max(120, Math.min(600, BIBLE_MAX_BOARD - used));
      const line = '  ' + (k + 1) + '. ' + (sh.name || '未命名镜头') + (d && d.linkPrev === 'tail' ? '（接上一镜）' : '')
        + '：' + (txt ? txt.slice(0, room) : '（无描述）');
      used += line.length;
      lines.push(line);
    });
  });
  return lines.join('\n');
}
/* 提示词里 @ 到的素材（只取库里真有的那几条，带外貌描述）：设定里的人物句照它写。 */
function polishCastText(boardText) {
  const C = window.Chars;
  if (!C || !C.Lib || typeof C.Lib.list !== 'function') return '';
  let lib = [];
  try { lib = C.Lib.list() || []; } catch (e) { return ''; }
  const out = [];
  lib.forEach(e => {
    const nm = String((e && e.name) || '').trim();
    if (!nm || boardText.indexOf('@' + nm) < 0) return;
    let desc = '';
    try { desc = C.descOf ? String(C.descOf(e) || '') : String(e.desc || ''); } catch (x) { desc = ''; }
    out.push('- @' + nm + (desc ? '：' + desc.replace(/\s+/g, ' ').slice(0, 300) : ''));
  });
  return out.slice(0, 40).join('\n');
}
function bibleTextOf(j) {
  if (!j || typeof j !== 'object') return '';
  const L = [];
  const st = String(j.style || '').trim();
  if (st) L.push('风格：' + st);
  (Array.isArray(j.characters) ? j.characters : []).forEach(c => {
    const n = String((c && c.name) || '').trim(), en = String((c && (c.en || c.desc)) || '').trim();
    if (n && en) L.push('人物 ' + (n.startsWith('@') ? n : '@' + n) + '：' + en);
  });
  (Array.isArray(j.scenes) ? j.scenes : []).forEach(c => {
    const n = String((c && c.name) || '').trim(), en = String((c && (c.en || c.desc)) || '').trim();
    if (n && en) L.push('场景 ' + n + '：' + en);
  });
  (Array.isArray(j.props) ? j.props : []).forEach(c => {
    const n = String((c && c.name) || '').trim(), en = String((c && (c.en || c.desc)) || '').trim();
    if (n && en) L.push('道具 ' + n + '：' + en);
  });
  return L.join('\n');
}
async function polishBibleAsk(note, answers, signal, host) {
  const board = polishBoardText();
  const cast = polishCastText(board);
  /* 指令正文在 Skill（polish_bible.json，设置页可改）；格式与判据都写在那一份里。 */
  const sys = TextAI.prompt('polish_bible');
  const user = '全片镜头（按顺序）：\n' + board
    + (cast ? '\n\n素材库里这些人物 / 素材的已定描述：\n' + cast : '')
    + (note ? '\n\n用户备注（整批取向）：' + note : '')
    + (answers ? '\n\n' + TextAI.answersNote(answers) : '');
  /* 通读全片要十几秒：过程面板里逐字吐出原文，别让「正在通读…」一直转圈看不出死活。 */
  const txt = window.AiStream
    ? await AiStream.text(regOf(), sys, user, { host, signal, noTools: true, title: '正在通读全片，统一人物 / 场景 / 风格…' })
    : await TextAI.chat(regOf(), sys, user, { signal });
  const j = parseJsonLoose(txt);
  const t = bibleTextOf(j);
  if (!t) throw new Error('AI 没有给出可用的连续性设定');
  return t;
}
/* 返回：设定正文（'' = 这一批不用设定）或 null（取消整批）。 */
async function polishBibleRound(runProj, note, answers) {
  let text = String((runProj && runProj.polishBible) || '').trim();
  let fresh = !text;
  for (;;) {
    if (fresh) {
      const ab = new AbortController();
      const dlg = window.PromptReview.openProcess({ size: 'workflow', title: '连续性设定', onAbort: () => ab.abort() });
      const bibleHost = dlg.querySelector('#prBody');
      let why = '';
      try { text = await polishBibleAsk(note, answers, ab.signal, bibleHost); }
      catch (e) { if (ab.signal.aborted) { window.PromptReview.closeProcess(dlg); return null; } why = errText(e); }
      window.PromptReview.closeProcess(dlg);
      if (why) { Toast.warn('没生成出连续性设定（' + why + '），可以直接润色或重试'); text = text || ''; }
      fresh = false;
    }
    let ta = null;
    const v = await window.UiDialog.open({
      size: 'workflow',
      title: '连续性设定',
      sub: '每个镜头都是单独生成的：这份设定里的英文句子会逐字写进每一条，人物、场景、画风才对得上。可以直接改。',
      body(el) {
        el.innerHTML = '<div class="dlg-hint" style="margin-top:0">一行一条：「风格：…」「人物 @名字：…」「场景 名字：…」「道具 名字：…」</div>'
          + '<textarea class="ui-inp" spellcheck="false" style="width:100%;min-height:calc(var(--sz-ctl) * 12);margin-top:var(--sp-8);'
          + 'font-family:inherit;font-size:var(--fs-13);line-height:var(--lh-1-5);resize:vertical"></textarea>';
        ta = el.querySelector('textarea');
        ta.value = text;
      },
      actions: [
        { label: '取消', value: null },
        { label: '不用设定', value: 'skip' },
        { label: '重新生成', value: 'regen' },
        { label: '使用这份设定', value: 'go', primary: true },
      ],
    });
    const cur = ta ? String(ta.value || '').trim() : text;
    if (v === null) return null;
    if (v === 'skip') return '';
    if (v === 'regen') { text = cur; fresh = true; continue; }
    if (runProj && cur !== String(runProj.polishBible || '')) { runProj.polishBible = cur; scheduleSave(); }
    return cur;
  }
}
function bibleExtraOf(text) {
  const t = String(text || '').trim();
  return t ? '【连续性设定】（整批镜头共用。每一镜都是单独生成的，这份设定是它们前后对得上的依据）'
    + '这一镜里出现下面哪个人物 / 场景 / 道具，就把对应那一句英文**逐字照抄**进英文正式稿（不要改写、缩写或换近义词），'
    + '「风格」那一句写在开头；这一镜没出现的不要硬加。原文这一镜的剧情明确改了某一项（换装、受伤、天色变了）时以原文为准，其余照设定：\n'
    + t : '';
}
/* 相邻镜头：润这一条时把上一镜 / 下一镜的原文一起交代（只作衔接参考，不改它们）。
   接上一镜尾帧的那一条，开头必须承接上一镜的落幅。 */
function neighborExtraOf(t) {
  const all = allShots();
  const i = all.indexOf(t.shot);
  if (i < 0) return '';
  const neighborText = x => String(x || '').replace(/\s+/g, ' ').trim().slice(0, 600);
  const prev = i > 0 ? all[i - 1] : null, next = i < all.length - 1 ? all[i + 1] : null;
  const chained = !!((t.cand && t.cand.linkPrev === 'tail') || (!t.cand && defaultTakeOf(t.shot)?.linkPrev === 'tail'));
  const bits = [];
  if (prev) bits.push('上一镜「' + (prev.name || '未命名镜头') + '」：' + (neighborText(shotPromptOf(prev)) || '（无描述）'));
  if (next) bits.push('下一镜「' + (next.name || '未命名镜头') + '」：' + (neighborText(shotPromptOf(next)) || '（无描述）'));
  if (!bits.length) return '';
  return '【相邻镜头】（只作衔接参考：不要改写它们，也不要把它们的内容写进这一镜）\n' + bits.join('\n')
    + '\n衔接要求：这一镜开头时人物的位置、朝向、姿势、手里的东西要和上一镜结尾对得上，结尾要能自然接到下一镜；'
    + '人物左右走向与视线方向前后保持一致。'
    + (chained && prev ? '这一镜**接上一镜尾帧**（提交时取上一镜最后一帧当首帧）：从上一镜结尾那一刻的状态往下写，不要重复上一镜已经发生的动作。' : '');
}
/* 整批问答的 focus：只问影响整批的取向（每条自己的细节不问）。 */
const POLISH_ASK_FOCUS = '整批镜头共同的画风与视觉基调、光线与时段、'
  + '镜头语言（景别与运镜）取向、要不要统一的氛围词';
async function runPolishAll() {
  /* 运行中再点 = 停止（按钮文案已换成「停止润色」） */
  if (polishAllRun) { polishAllRun.ab.abort(); return; }
  const runProj = projOf();
  const sameProject = () => projOf() === runProj && wsOf().curId === runProj.id;
  const { targets, skipped } = polishAllTargets();
  if (!targets.some(t => t.canPolish)) { setStatus('<span class="err">暂无候选描述</span>'); return; }
  /* 真判一次：供应商选没选、密钥（本机 / 服务端 .env）有没有 —— 与单镜润色同一把尺。 */
  if (!(window.TextAI && await TextAI.canRun(regOf()))) {
    setStatus('<span class="err">文字 AI 未配置，请前往设置</span>');
    return;
  }
  if (!sameProject()) { setStatus('短片已切换，润色已取消'); return; }
  const scope = await polishAllScope(targets, skipped);
  if (!scope || !scope.targets.length) return;
  if (!sameProject()) { setStatus('短片已切换，润色已取消'); return; }
  const chosen = scope.targets;
  const batchNote = scope.note || '';
  /* 润前一轮整体问答：回答对整批生效（polishExtra 把它拼成硬约束）；null = 取消，整批不开跑。 */
  const batchAnswers = await polishAskRound(chosen);
  if (batchAnswers === null) { setStatus('已取消'); return; }
  if (!sameProject()) { setStatus('短片已切换，润色已取消'); return; }
  /* 第二步：连续性设定（整批共用、可就地改）。null = 取消整批；'' = 这一批不用。 */
  const bible = await polishBibleRound(runProj, batchNote, batchAnswers);
  if (bible === null) { setStatus('已取消'); return; }
  if (!sameProject()) { setStatus('短片已切换，润色已取消'); return; }
  const bibleExtra = bibleExtraOf(bible);
  const ab = new AbortController();
  const run = { ab, runProj, results: [], failed: [] };
  polishAllRun = run;
  refreshPolishAllBtn();
  /* 过程弹窗与随后的审阅是同一张：结束后把 dlg 交给 openList 就地换内容。
     停止只掐在途请求、不关弹窗（keepOpenOnAbort）—— 已经润好的那几条还要摆出来审阅。 */
  const dlg = window.PromptReview.openProcess({
    size: 'workflow',
    title: '润色中…',
    sub: chosen.length + ' 条',
    keepOpenOnAbort: true,
    cancelLabel: '停止',
    onAbort: () => { ab.abort(); },
  });
  const body = dlg.querySelector('#prBody');
  body.innerHTML = '<div class="pr-proc">' + chosen.map(t =>
    '<div class="pr-proc-row"><div class="pr-proc-h"><span class="nm">' + esc(t.label)
    + '</span><span class="st">等待</span></div><div class="pr-proc-tx"></div></div>').join('') + '</div>';
  const rows = [...body.querySelectorAll('.pr-proc-row')];
  const bufs = chosen.map(() => '');
  const dirty = new Set();
  let flushTimer = 0;
  const flushRows = () => {
    flushTimer = 0;
    dirty.forEach(i => {
      const tx = rows[i] && rows[i].querySelector('.pr-proc-tx');
      if (tx && tx.textContent !== bufs[i]) tx.textContent = bufs[i];
    });
    dirty.clear();
  };
  const touchRow = i => {
    dirty.add(i);
    if (!flushTimer) flushTimer = setTimeout(flushRows, 80);
  };
  const setRowState = (i, st, bad) => {
    const s = rows[i] && rows[i].querySelector('.st');
    if (!s) return;
    s.textContent = st;
    s.classList.toggle('bad', !!bad);
  };
  /* 当前这一趟的中止口：首轮用 ab；审阅里「重试失败的」另起一枚（首轮那枚可能已经停过）。 */
  let curAb = ab;
  /* 润一条（首轮与重试共用）：成功进 run.results，失败进 run.failed（记下标，重试按它找回目标）。 */
  const polishOne = async i => {
    const t = chosen[i];
    const sig = curAb.signal;
    bufs[i] = '';
    setRowState(i, '润色中…');
    try {
      const P = shotPolishOf(t.shot, t.text);
      const ctl = {
        push(piece, kind) { if (kind === 'reasoning' || !piece) return; bufs[i] += piece; touchRow(i); },
        note() { /* 素材附带的说明只进单镜面板，这一栏只看正文 */ },
        get signal() { return sig; },
      };
      const r = await P.callFor(t.text, { ctl, answers: batchAnswers, note: batchNote,
        extra: [bibleExtra, neighborExtraOf(t)],
        /* 主稿先出、对照稿还在写的那几秒说一声，行状态别停在「润色中…」让人以为卡了。 */
        onZh: () => setRowState(i, '对照稿生成中…') });
      if (sig.aborted) { setRowState(i, '已停止'); return; }
      const after = String((r && r.after) || bufs[i]).trim();
      if (!after) {
        run.failed.push({ i, label: t.label, why: '文字 AI 没有返回内容' });
        setRowState(i, '失败：没有返回内容', true);
        return;
      }
      bufs[i] = after;
      flushRows();
      const ref = String((r && r.reference) || '').trim();
      run.results.push({ key: t.key, kind: t.kind, shotId: t.shot.id, vid: t.vid,
        label: t.label, text: after, ref: ref, seq: t.seq, before: t.text,
        hasVideo: !!(t.cand && t.cand.status === 'succeeded') });
      setRowState(i, '完成');
    } catch (e) {
      if (sig.aborted) { setRowState(i, '已停止'); return; }
      run.failed.push({ i, label: t.label, why: errText(e) });
      setRowState(i, '失败：' + errText(e), true);
    }
  };
  let queue = chosen.map((_, i) => i);
  /* 4 路并发：逐条是独立的文字 AI 调用，代理的在途闸按平台算，再开多也只是排队。
     每条结果按自己的 seq 进结果表，与完成先后无关。 */
  const worker = async () => {
    while (queue.length && !curAb.signal.aborted) await polishOne(queue.shift());
  };
  try {
    await Promise.all(Array.from({ length: Math.min(POLISH_CONCUR, chosen.length) }, worker));
  } finally {
    if (flushTimer) { clearTimeout(flushTimer); flushTimer = 0; }
    flushRows();
    /* 停在排队里的那些不会再开始了：逐行标清，免得留着「等待」让人以为还在跑。 */
    rows.forEach((row, i) => {
      const s = row.querySelector('.st');
      if (s && s.textContent === '等待') setRowState(i, '已停止');
    });
    polishAllRun = null;
    refreshPolishAllBtn();
  }
  run.results.sort((a, b) => a.seq - b.seq);
  if (!run.results.length) {
    window.PromptReview.closeProcess(dlg);
    const why = run.failed.length ? ('：' + run.failed[0].why) : '';
    setStatus(ab.signal.aborted
      ? '已停止'
      : '<span class="err">润色失败 ' + run.failed.length + ' 条' + esc(why) + '；请重试</span>');
    return;
  }
  const rowOf = r => ({ key: r.key, kind: r.kind, shotId: r.shotId, vid: r.vid,
    label: r.label, text: r.text, ref: r.ref || '', before: r.before,
    sub: r.hasVideo ? '这条候选已有视频：写入后文案会和已生成的视频对不上' : '' });
  const failHint = () => run.failed.map(f => f.label + '：' + f.why).join('；');
  const retryFailed = async current => {
    const idxs = run.failed.map(f => f.i);
    run.failed = [];
    const n0 = run.results.length;
    curAb = new AbortController();
    queue = idxs.slice();
    polishAllRun = { ab: curAb, runProj, results: run.results, failed: run.failed };
    refreshPolishAllBtn();
    try { await Promise.all(Array.from({ length: Math.min(POLISH_CONCUR, idxs.length) }, worker)); }
    finally { polishAllRun = null; refreshPolishAllBtn(); }
    const fresh = run.results.slice(n0);
    const hintEl = dlg.querySelector('#prHint');
    if (hintEl) hintEl.textContent = failHint();
    const rb = dlg.querySelector('#prRetry');
    if (rb && !run.failed.length) setTimeout(() => { rb.style.display = 'none'; }, 0);
    const keep = (current || []).map(x => ({ ...x }));
    fresh.forEach(r => keep.push({ ...rowOf(r), seq: r.seq }));
    const seqOf = x => { const t = chosen.find(c => c.key === x.key); return t ? t.seq : 1e9; };
    return keep.sort((a, b) => seqOf(a) - seqOf(b));
  };
  /* 审阅清单：同一张弹窗就地换标题与内容；取消一个字不动。 */
  const reviewed = await window.PromptReview.openList({
    size: 'workflow',
    shell: dlg,
    title: '润色结果',
    sub: (ab.signal.aborted ? '已停止 · ' : '') + '完成 ' + run.results.length + ' 条'
      + (run.failed.length ? ' · 失败 ' + run.failed.length + ' 条' : ''),
    items: run.results.map(rowOf),
    applyLabel: '写入文案',
    hint: failHint(),
    /* 失败的那几条单独重试（不整批重跑）：用户已经手改过的条目原样保留，新润好的按顺序插回去。 */
    retry: run.failed.length ? retryFailed : null,
    retryLabel: () => '重试失败的 ' + run.failed.length + ' 条',
    retryBusy: '正在重试失败的条目…',
    retryKeep: true,
  });
  if (!reviewed || !reviewed.length) { setStatus('已取消'); return; }
  if (!sameProject()) {
    setStatus('<span class="err">短片已切换，未写入</span>');
    return;
  }
  const live = [];
  ((runProj && runProj.scenes) || []).forEach(sc => (sc.shots || []).forEach(sh => live.push(sh)));
  let n = 0, gone = 0, vidN = 0;
  reviewed.forEach(row => {
    const text = String(row.text || '').trim();
    if (!text) return;
    const sh = live.find(x => x.id === row.shotId);
    if (!sh) { gone++; return; }
    const c = (sh.candidates || []).find(x => x && x.vid === row.vid);
    if (!c) { gone++; return; }
    setTakePrompt(sh, c, text, row.ref ? { alt: row.ref, lang: 'en', altLang: 'zh' } : null);
    if (c.status === 'succeeded') vidN++;
    n++;
  });
  renderAll(); scheduleSave();
  setStatus('<span class="ok">已写入 ' + n + ' 条</span>'
    + (gone ? '<span class="meta"> · 已删除 ' + gone + ' 条</span>' : '')
    + (vidN ? '<span class="meta"> · 其中 ' + vidN + ' 条已有视频，重新生成后才和文案一致</span>' : '')
    + (run.failed.length ? '<span class="meta"> · 失败 ' + run.failed.length + ' 条</span>' : ''));
}
return { runPolishAll, refreshPolishAllBtn };
}
