/* 导演台右栏·台词行：台词清单现算、行渲染与编辑绑定、表头读数。装配在 ../panel.js，跨域件经 S 取；document / window 是作用域岛递进来的代理。 */
import { speakerOf, lineTimeOf, lineRowHTML, deriveTimeline, estimateSpeechSeconds } from '../../film.js';
import { num } from '../../util.js';

export function createPanelLines(E, S, document, window) {
const {
  $, allShots, beginEdit, filmOf, scheduleSave, filmEdited,
  lineVoicedOf, openLineVoice,
} = E;
/* 每一镜的台词块窗口（成片秒）现算一次就留在这张表里：台词行本身不改变几何 ——
   打字时只照着它把那个读数补一遍（`paintLineWhen`），不必为一次击键把整片账重算。
   清单每次重画都重建这张表。 */
let lineGeoCache = new Map();
function lineTimeFor(geo) {
  /* geo = 这一句在成片上的那一块（已有配音，或这一镜画面段的起点）的 [start, duration]；
     这一镜还没进成片就传 null，读数照实写「成片 —」。 */
  return lineTimeOf(geo || null);
}
/* 台词那一档的每一行：一行 = 一镜的一句台词，读的是 sh.line / sh.lineWho 这一份数据。
   时间读数优先用这一句已有的配音块，没有配音时用这一镜画面段的起点 + 一句的估算时长 ——
   用户写台词时就能看见它将落在成片哪一秒。
   `includeEmptyMine`：当前这一镜即使还没台词也留一行，否则「给这一镜写第一句台词」指向一片空气。 */
function linePanelRows(curSh, opts) {
  const includeEmptyMine = !!(opts && opts.includeEmptyMine);
  const lib = (window.Chars && window.Chars.Lib && window.Chars.Lib.list()) || [];
  const film = filmOf();
  /* 一镜一句台词：读数跟着这一镜已有的配音块走；还没配音时只显示「未生成」。 */
  const blockOf = new Map();
  (film.voices || []).forEach(v => {
    if (v && v.shotId && !blockOf.has(v.shotId)) blockOf.set(v.shotId, { start: num(v.start), duration: num(v.duration) });
  });
  const clipStart = new Map();
  deriveTimeline(film.clips || []).rows.forEach(r => {
    const sid = r && r.clip && r.clip.shotId;
    if (sid && !clipStart.has(sid)) clipStart.set(sid, num(r.start));
  });
  lineGeoCache = new Map();
  const rows = allShots().map((x, i) => ({ x: x, no: i + 1 }))
    .filter(o => (includeEmptyMine && o.x === curSh) || String((o.x && o.x.line) || '').trim())
    .map(o => {
      const text = String(o.x.line || '');
      const geo = blockOf.get(o.x.id)
        || (clipStart.has(o.x.id) ? { start: clipStart.get(o.x.id), duration: estimateSpeechSeconds(text) } : null);
      lineGeoCache.set(o.x.id, geo);
      return {
        id: o.x.id, sh: o.x, no: o.no,
        text,
        who: String(o.x.lineWho || ''),
        speaker: speakerOf(o.x.lineWho, lib),
        time: lineTimeFor(geo),
        voiced: !!lineVoicedOf(o.x),
        empty: !text.trim(),
        mine: o.x === curSh,
      };
    });
  return rows.filter(r => r.mine).concat(rows.filter(r => !r.mine));
}
/* 说话人选项只有一份：这一档里两段可编辑的台词清单共用同一份 datalist。 */
function lineWhoDatalistHTML() {
  return '<datalist id="lineWhoList">' + ((window.Chars && Chars.Lib && Chars.Lib.list()) || [])
    .map(x => String((x && x.name) || '').trim()).filter((v, i, a) => v && a.indexOf(v) === i)
    .map(n => '<option value="' + esc(n) + '"></option>').join('') + '</datalist>';
}
/* 两段共用的行渲染：一行 = 一镜一句台词（说话人缩略图 / 名字 + 镜号 + 这一句在轨道上的时间读数）。 */
function lineRowsHTML(rows) {
  return rows.map(r => lineRowHTML(r, {
    esc: esc, icon: icon, mediaSrc: Api.mediaSrc,
    clickHint: '名字与台词直接改；点缩略图或标题切到这一镜，并把这一句填进「生成配音」',
  })).join('');
}
/* 只换一行的说话人头像：名字对上素材库就换成那一位，对不上画占位图。
   名字输入框本身就在用户手里，不重建、不回写 value（会打断输入法）。 */
function paintLineWho(row, x) {
  if (!row) return;
  const lib = (window.Chars && window.Chars.Lib && window.Chars.Lib.list()) || [];
  const sp = speakerOf(x.lineWho, lib);
  const tw = row.querySelector('.lr-thumb');
  if (tw) {
    tw.classList.toggle('ph', !sp.img);
    tw.title = sp.empty ? '未写说话人' : (sp.name + (sp.inLib ? '' : ' · 不在素材库'));
    tw.innerHTML = sp.img
      ? `<img src="${esc(Api.mediaSrc(sp.img))}" alt="" loading="lazy">`
      : `<span class="lr-ph">${icon('user', 14)}</span>`;
  }
  const inp = row.querySelector('.lr-name');
  if (inp) inp.title = '填素材库里同名的素材，音色会自动取过来' + (sp.empty ? '' : (sp.inLib ? '' : '（素材库里没有「' + sp.name + '」）'));
}
/* 只补一行右边那个时间：字数变了，估算时长要等下一次重画才按新字数重算，
   这里照着清单上次渲染时那份块窗口（`lineGeoCache`）就地换读数 —— 台词自己不动时间线。 */
function paintLineWhen(row, x) {
  const geo = row && lineGeoCache.get(x.id);
  if (!geo) return;
  const t = lineTimeFor(geo);
  const sp = row.querySelectorAll('.lr-when span');
  if (sp.length < 2) return;
  sp[1].textContent = t.whenText;
}
/* 台词就地编辑（这一档两段共用这一份 binder）。
   **不重画整栏**：重画会把正在敲的那一格换掉、光标跳走 —— 所以 `input` 只改数据 + 这一行的状态徽章
   与右边那个时间 + 两段表头读数，`change`（松手 / 失焦）才 `filmEdited()`：台词改了，
   （占位由 renderAll 现算），而字幕按台词派生、会烧进成片，所以这一改必须标脏成片并推进修订号。
   撤销快照在第一个字落下之前压（`beginEdit` 拍的是改**之前**那一份）。
   改台词一个字节都不动 `cfg(sh).prompt`：提示词改了台词不动，台词改了提示词也不动。 */
function bindLineEditors(root, curSh) {
  if (!root) return;
  /* 「生成语音」能不能点 / 说明句在打字时就要跟着走：只靠整栏重画的话，刚写完说话人它还是灰的。
     三句提示挂在按钮的 data-tip-* 上（渲染那一份），这里只挑一条，不另抄文案。 */
  const syncGenBtn = () => {
    const btn = root.querySelector('#lineGenVoice');
    if (!btn || !curSh) return;
    const hasLine = !!String(curSh.line || '').trim();
    const hasWho = !!String(curSh.lineWho || '').trim();
    btn.disabled = !(hasLine && hasWho);
    const tip = hasLine ? (hasWho ? btn.dataset.tipOk : btn.dataset.tipNoWho) : btn.dataset.tipNoLine;
    if (tip) btn.title = tip;
  };
  syncGenBtn();
  /* 一行两件控件（台词在 textarea 的 data-line-text，说话人在 input 的 data-line-who），
     认镜头靠的是行上的 data-lineid（film.js 的 lineRowHTML 写的那一枚）——
     只读一件的 dataset 会让另一件写不进数据。 */
  const of = el => {
    const row = el.closest('.line-row');
    const id = (row && row.dataset.lineid) || el.dataset.lineText || el.dataset.lineWho || '';
    return allShots().find(s2 => s2.id === id);
  };
  root.querySelectorAll('[data-line-text]').forEach(ta => {
    const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(96, ta.scrollHeight) + 'px'; };
    grow();
    let armed = false;
    ta.oninput = () => {
      const x = of(ta);
      if (!x) return;
      if (!armed) { armed = true; beginEdit('改台词'); }
      x.line = ta.value;
      grow();
      const lrow = ta.closest('.line-row');
      if (lrow) {
        const em = lrow.querySelector('.lr-top em');
        if (em) {
          const empty = !String(x.line || '').trim();
          const voiced = !empty && !!lineVoicedOf(x);
          em.className = empty ? 'none' : (voiced ? 'done' : 'none');
          em.textContent = empty ? '未写' : (voiced ? '已生成' : '未生成');
        }
        paintLineWhen(lrow, x);
      }
      paintLineCnts(curSh);
      if (x === curSh) syncGenBtn();
      scheduleSave();
    };
    ta.onchange = () => { armed = false; if (of(ta)) filmEdited(); };
  });
  /* 说话人就地写：与台词同一份理由（重画整栏会把正在敲的那一格换掉），只写数据。
     名字对上素材库时这一行的缩略图跟着换成那一位（对不上画占位图，名字照留）。
     它是工程数据（下一次合成按它选嗓子），所以与台词一样在第一个字落下之前压一份撤销快照；
     它不改「要念的话」，所以不上成片账。 */
  root.querySelectorAll('[data-line-who]').forEach(inEl => {
    let armed = false;
    inEl.oninput = () => {
      const x = of(inEl);
      if (!x) return;
      if (!armed) { armed = true; beginEdit('改说话人'); }
      x.lineWho = inEl.value;
      paintLineWho(inEl.closest('.line-row'), x);
      if (x === curSh) syncGenBtn();
      scheduleSave();
    };
    inEl.onchange = () => { armed = false; };
  });
  /* 点缩略图 / 标题 = 切到那一镜并把这一句填进合成框（与点轨道上那句配音同一个出口，
     一个计费请求都不发：合成只在「合成并加到这一轨」那一下）。 */
  root.querySelectorAll('.line-row.edit').forEach(row => {
    const jump = e => {
      if (e.target.closest('textarea, input, button, a, .lr-ta')) return;
      const x = allShots().find(s2 => s2.id === row.dataset.lineid);
      if (x) openLineVoice(x);
    };
    const head = row.querySelector('.lr-top');
    const th = row.querySelector('.lr-thumb');
    if (head) head.onclick = jump;
    if (th) th.onclick = jump;
  });
}
/* 两段表头读数现算（不重画清单）：只数**有字**的行，配音判据仍只有 `lineVoicedOf` 一份。
   本镜那一句还没写时直说「还没写」：拿「0 句」读数去报一个写作入口，读起来像控件坏了。 */
function lineCntTexts(sh) {
  const rows = allShots().filter(x => String((x && x.line) || '').trim());
  const mine = String((sh && sh.line) || '').trim();
  return {
    mine: mine ? mine.length + ' 字 · ' + (lineVoicedOf(sh) ? '已生成' : '未生成') : '还没写',
    all: rows.length + ' 句 · 未生成 ' + rows.filter(x => !lineVoicedOf(x)).length,
  };
}
function paintLineCnts(sh) {
  const t = lineCntTexts(sh);
  const a = $('lineCntMine'); if (a) a.textContent = t.mine;
  const b = $('lineCntAll'); if (b) b.textContent = t.all;
}
return { linePanelRows, lineWhoDatalistHTML, lineRowsHTML, bindLineEditors, lineCntTexts, paintLineCnts };
}
