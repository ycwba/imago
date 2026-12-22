/* 工作台 AI 润色与 @素材 / H3 规范优化 / 拆分片段接线。页面装配在 ../studio.js，跨域状态在 ./state.js。 */
import {
  REG, TYPE, slots,
} from './state.js';
import { createAssetMention, libraryPicChoices, libraryTokenOf } from '../../ui/index.js';
import { createImageSplit } from './split.js';
import { createVideoFill } from './videofill.js';

export function createStudioPolish(d) {
  const {
    $, adoptTasks, advExtras, advPlan, blockedSlotKinds, comboLabel, comboNow, createImageOnce,
    currentModel, inputs, loadServer, maybeSubmitErr, mediaOf, modelLimits, on,
    persistInputsSoon, readLS, renderInputArea, saveSyncImages, setDraftAlt, setStatus,
    setType, slotItems, slotRoom, submitBlockReason, tally, topBoolCtx, updateGoState,
    updateMode, uploadImageRefs, val, withCreateRetry, writeLS,
  } = d;
  /* ============================ ⑧ AI 润色 ============================ */
  const MEDIA_KIND_ZH = { image: '图片', video: '视频', audio: '音频' };
  function polishImageList() {
    const srcOf = it => it.file || it.src || it.url;
    const out = [];
    const m = inputs();
    if (TYPE === 'audio') return out;
    /* 编号与真正发出去的顺序一致：参考图 → 首帧 → 尾帧（提交时 SLOT_DEF 就是这个顺序）。
       画过批注的把编号图带上（label 注明，prepareMedia 排在紧随其后的那一发）；结构化
       批注另走 annot，由 TextAI.materialNote 拼进系统提示词，模型才能把编号和文案对上。 */
    let n = 0;
    const add = (it, role, note) => {
      const s = srcOf(it);
      if (!s) return;
      n += 1;
      out.push({ label: '参考图' + n + (note ? ' · ' + note : '') + (it.mask ? '（附编号批注图）' : ''),
        src: s, mask: it.mask || '', annot: it.annots || null, token: '@参考图' + n, role });
    };
    (m.image || []).forEach(it => add(it, 'reference_image'));
    (m.frame_first || []).forEach(it => add(it, 'first_frame', '首帧'));
    (m.frame_last || []).forEach(it => add(it, 'last_frame', '尾帧'));
    return out;
  }
  /* 这一轮要交给文字 AI 的素材：图片之外还有视频 / 音频 —— 编号与提交体一致
     （参考图 → 参考视频 → 参考音频），能力判定与字节读取都交给 TextAI.prepareMedia。 */
  function polishMediaAll() {
    const srcOf = it => it.file || it.src || it.url;
    const m = inputs();
    const out = [];
    const image = TYPE === 'audio' ? [] : polishImageList();
    image.forEach(x => out.push({ kind: 'image', label: x.label, src: x.src, mask: x.mask || '',
      annot: x.annot || null, token: x.token, role: x.role }));
    (m.video || []).forEach((it, i) => {
      const s = srcOf(it);
      if (s) out.push({ kind: 'video', label: '参考视频' + (m.video.length > 1 ? ' ' + (i + 1) : ''), src: s, token: '@视频' + (i + 1), role: 'reference_video' });
    });
    (m.audio || []).forEach((it, i) => {
      const s = srcOf(it);
      if (s) out.push({ kind: 'audio', label: '参考音频' + (m.audio.length > 1 ? ' ' + (i + 1) : ''), src: s, token: '@音频' + (i + 1), role: 'reference_audio' });
    });
    return out;
  }
  function polishMaterials() {
    const items = polishMediaAll().map(x => ({
      label: x.label, token: x.token, role: x.role, kind: MEDIA_KIND_ZH[x.kind], mk: x.kind,
      annot: x.annot || null, sent: false,
      hint: x.kind === 'video' ? '沿用它的运镜和节奏'
        : x.kind === 'audio' ? (TYPE === 'audio' ? '按这个音色来念' : '沿用它的节奏')
          : '',
    }));
    return items;
  }
  const POLISH_SYS = { video: 'video', image: 'img', audio: 'audio' };

  /* ============================ @素材（与导演台共用一份浮层） ============================
     候选 = 这一栏已有的参考素材 + 素材库（角色 / 场景 / 道具）。选中之后把 `@名字`
     写进提示词，素材库那一条顺手把它的图加进「参考图」槽位。 */
  function mentionNames() {
    const s = new Set();
    const D = window.Chars;
    const lib = (D && D.Lib) ? (D.Lib.list() || []) : [];
    lib.forEach(c => {
      const nm = String((c && c.name) || '').trim();
      if (!nm) return;
      s.add(nm);
      if (!D.Cast || !D.Cast.assetsOf) return;
      (D.Cast.assetsOf(c) || []).forEach(a => {
        if (!a || !a.src) return;
        const an = String((D.Cast.assetName && D.Cast.assetName(a)) || '').trim();
        if (an) s.add(nm + '·' + an);
      });
    });
    const m = inputs();
    let n = 0;
    if (TYPE !== 'audio') {
      (m.image || []).forEach(() => { n += 1; s.add('参考图' + n); s.add('图片' + n); });
      if ((m.frame_first || []).length) { n += 1; s.add('参考图' + n); s.add('图片' + n); s.add('首帧'); s.add('开头画面'); }
      if ((m.frame_last || []).length) { n += 1; s.add('参考图' + n); s.add('图片' + n); s.add('尾帧'); s.add('结尾画面'); }
    }
    (m.video || []).forEach((_, i) => { s.add('视频' + (i + 1)); s.add('参考视频'); s.add('参考视频' + (i + 1)); });
    (m.audio || []).forEach((_, i) => { s.add('音频' + (i + 1)); s.add('参考音频'); s.add('参考音频' + (i + 1)); });
    return s;
  }
  function studioMentionCands(q) {
    const D = window.Chars;
    const kw = String(q || '').toLowerCase();
    const out = [];
    const add = (name, meta, pic, extra) => {
      if (kw && name.toLowerCase().indexOf(kw) < 0 && meta.toLowerCase().indexOf(kw) < 0) return;
      out.push(Object.assign({ kind: 'ref', name, pic, meta }, extra));
    };
    const m = inputs();
    if (TYPE !== 'audio') {
      let n = 0;
      (m.image || []).forEach(it => {
        n += 1;
        add('参考图' + n, '本栏素材 · @参考图' + n + (it.name ? ' · ' + it.name : ''), mediaOf(it));
      });
      if ((m.frame_first || []).length) {
        n += 1;
        add('首帧', '本栏素材 · @参考图' + n, mediaOf(m.frame_first[0]));
      }
      if ((m.frame_last || []).length) {
        n += 1;
        add('尾帧', '本栏素材 · @参考图' + n, mediaOf(m.frame_last[0]));
      }
    }
    (m.video || []).forEach((it, i) => add('视频' + (i + 1), '本栏素材 · 参考视频' + (it.name ? ' · ' + it.name : ''), '', { ic: 'film' }));
    (m.audio || []).forEach((it, i) => add('音频' + (i + 1), '本栏素材 · 参考音频' + (it.name ? ' · ' + it.name : ''), '', { ic: 'mic' }));
    const lib = (D && D.Lib) ? (D.Lib.list() || []) : [];
    lib.forEach(c => {
      const nm = String((c && c.name) || '');
      if (!nm) return;
      if (kw && nm.toLowerCase().indexOf(kw) < 0) return;
      const pic = (D.refPicOf ? D.refPicOf(c) : D.picOf(c)) || '';
      const kindZh = (D.LIB_KINDS && D.LIB_KINDS[D.libKindOf(c)]) || '素材';
      const na = Math.max(0, (D.Cast.assetsOf(c) || []).length);
      out.push({ kind: 'lib', name: nm, entry: c, pic: pic, sub: libraryPicChoices(c).length > 1,
        meta: [kindZh, String(c.group || '').trim()].filter(Boolean).join(' · ')
          + (pic ? '' : ' · 还没有预览图') + (na ? ' · ' + na + ' 张资产' : ''),
        off: !pic && !na });
    });
    return out.slice(0, 30);
  }
  function studioMentionMeta(nm) {
    const D = window.Chars;
    const m = inputs();
    let n = 0;
    if (TYPE !== 'audio') {
      const imgs = (m.image || []).slice();
      for (let i = 0; i < imgs.length; i += 1) {
        n += 1;
        if (nm === '参考图' + n || nm === '图片' + n) {
          return { pic: mediaOf(imgs[i]), meta: '本栏素材 · 第 ' + n + ' 张图' + (imgs[i].name ? ' · ' + imgs[i].name : '') };
        }
      }
      if ((m.frame_first || []).length) { n += 1; if (nm === '首帧' || nm === '开头画面' || nm === '参考图' + n) return { pic: mediaOf(m.frame_first[0]), meta: '本栏素材 · 第 ' + n + ' 张图（首帧）' }; }
      if ((m.frame_last || []).length) { n += 1; if (nm === '尾帧' || nm === '结尾画面' || nm === '参考图' + n) return { pic: mediaOf(m.frame_last[0]), meta: '本栏素材 · 第 ' + n + ' 张图（尾帧）' }; }
    }
    const vi = /^视频(\d+)$/.exec(nm);
    if (vi && m.video && m.video[Number(vi[1]) - 1]) return { pic: '', ico: 'film', meta: '本栏素材 · 参考视频' + (m.video[Number(vi[1]) - 1].name ? ' · ' + m.video[Number(vi[1]) - 1].name : '') };
    if (nm === '参考视频' && m.video && m.video[0]) return { pic: '', ico: 'film', meta: '本栏素材 · 参考视频' + (m.video[0].name ? ' · ' + m.video[0].name : '') };
    const ai = /^音频(\d+)$/.exec(nm);
    if (ai && m.audio && m.audio[Number(ai[1]) - 1]) return { pic: '', ico: 'mic', meta: '本栏素材 · 参考音频' + (m.audio[Number(ai[1]) - 1].name ? ' · ' + m.audio[Number(ai[1]) - 1].name : '') };
    if (nm === '参考音频' && m.audio && m.audio[0]) return { pic: '', ico: 'mic', meta: '本栏素材 · 参考音频' + (m.audio[0].name ? ' · ' + m.audio[0].name : '') };
    const lib = (D && D.Lib) ? (D.Lib.list() || []) : [];
    const mentionKindZh = x => (D.LIB_KINDS && D.LIB_KINDS[D.libKindOf(x)]) || '素材';
    const sepAt = nm.indexOf('·');
    const host = sepAt > 0 ? lib.find(x => x && x.name === nm.slice(0, sepAt)) : null;
    const assetHit = host ? (D.Cast.assetsOf(host) || []).find(a => a && a.src
      && ((String((D.Cast.assetName && D.Cast.assetName(a)) || '').trim()) === nm.slice(sepAt + 1))) : null;
    if (assetHit) return { pic: assetHit.src, meta: mentionKindZh(host) + ' · ' + nm.slice(sepAt + 1) + '（' + (host.name || '') + ' 的资产）' };
    const c = lib.find(x => x && x.name === nm);
    if (!c) return null;
    const pic = (D.refPicOf ? D.refPicOf(c) : D.picOf(c)) || '';
    let meta = mentionKindZh(c);
    if (String(c.group || '').trim()) meta += ' · ' + String(c.group).trim();
    if (!pic) meta += ' · 还没有预览图';
    return { pic, meta };
  }
  /* 素材库那一条的一张图 → 这一栏的「参考图」槽位。
     判据与「点槽位选一张」那条链同一套：能力声明 / 互斥 / 上限 / 去重。 */
  function addLibPicToInputs(entry, pick) {
    const nm = (entry && entry.name) || '这一条';
    const note = String((pick && pick.note) || '').trim();
    const label = libraryTokenOf(nm, note);
    const pic = (pick && pick.src) || (window.Chars ? ((Chars.refPicOf ? Chars.refPicOf(entry) : Chars.picOf(entry))) : '');
    if (!pic) {
      return { ok: false, why: note
        ? '《' + nm + '》的' + note + '还没有图'
        : '《' + nm + '》还没有预览图，先到素材库给它出一张（或自己传一张）' };
    }
    const sl = slots.find(x => x.kind === 'image');
    if (!sl) {
      return { ok: false, why: TYPE === 'audio'
        ? '音频栏没有「参考图」这个入口，token 已写进提示词'
        : '当前型号没有「参考图」这个入口，token 已写进提示词' };
    }
    if (blockedSlotKinds().has('image')) return { ok: false, why: '参考图与已选素材互斥，先清空已选素材再加' };
    const arr = slotItems('image');
    if (arr.some(x => x.src === pic || x.url === mediaOf({ src: pic }))) return { ok: true, dup: true, label: label };
    if (arr.length >= sl.max) return { ok: false, why: '参考图最多 ' + sl.max + ' 张，先删掉一张再加' };
    arr.push({ src: pic, url: mediaOf({ src: pic }), name: label, type: '图片', kind: 'image', fromLib: true });
    renderInputArea(); updateMode();
    persistInputsSoon();
    return { ok: true, label: label };
  }
  function studioMentionPicked(c, pick, info) {
    if (!c || c.kind !== 'lib') return;
    const r = addLibPicToInputs(c.entry, pick);
    const token = (info && info.token) || ('@' + libraryTokenOf(c.name, pick && pick.note));
    if (r.ok && !r.dup) setStatus('<span class="ok">✓ 已把《' + window.esc(token) + '》加进参考图</span>');
    else if (r.dup) setStatus('《' + window.esc(token) + '》已经在参考图里了');
    else setStatus('<span class="warn">提示词里的 ' + window.esc(token) + ' 已经写上；' + window.esc(r.why) + '</span>');
  }
  const mention = createAssetMention({
    idPrefix: 'studioMention',
    ta: () => $('prompt'),
    back: () => $('promptBack'),
    names: mentionNames,
    cands: studioMentionCands,
    metaOf: studioMentionMeta,
    subChoices: entry => libraryPicChoices(entry),
    tokenOf: (c, pick) => (c.kind === 'lib' ? libraryTokenOf(c.name, pick && pick.note) : c.name),
    onPick: studioMentionPicked,
    emptyHTML: () => (window.Chars && Chars.Lib
      ? '素材库还是空的。到「素材库」页建几条角色 / 场景 / 道具。'
      : '读不到素材库模块，刷新一次；还不行就到「素材库」页看看能否打开。'),
  });
  const syncPromptBack = () => { try { mention.syncBack(); } catch (e) { /* 高亮失败不影响输入 */ } };

  $('polishBtn').onclick = async () => {
    const ta = $('prompt');
    /* 忙标位同样在入口第一行同步置上（与「拆分片段」同一条判据）：
       以前它在 await TextAI.canRun 之后，那一段里双击会把两条润色同时发出去，
       后回来的那份覆盖先回来的，白花一轮 tokens。 */
    const btn = $('polishBtn');
    if (btn.disabled) return;
    /* 忙与闲只切状态（公共层 aiBtnState）：那一行字与图标各归哪一格由画法那一份管，
       页面不另存「闲时那句话」的副本 —— 副本一漂，按钮还原后就成了另一副样子。 */
    window.aiBtnState(btn, true);
    const release = () => window.aiBtnState(btn, false);
    const refused = t => { release(); setStatus(t); };
    const original = ta.value.trim();
    if (original.length < 2) { refused('<span class="err">先写几个字再润色</span>'); return; }
    if (!TextAI.prov(REG)) { refused('<span class="err">没有可用的文字 AI</span>'); return; }
    if (!(await TextAI.canRun(REG))) { refused('<span class="err">请先在「设置」填文字 AI 密钥</span>'); return; }
    const host = $('polishInline');
    $('splitInline').hidden = true;
    const mediaList = () => polishMediaAll();
    let media = [];
    const materials = () => {
      const list = polishMaterials();
      /* 只有真的随消息附上的那几条才算 sent（能力没开或某一条读不出来时不写「已附上」）。 */
      const sent = new Set(media.map(x => x.kind + '|' + x.label));
      return list.map(x => Object.assign({}, x, { sent: sent.has(x.mk + '|' + x.label) }));
    };
    /* 润色那一发也留原始请求快照（掩码随图附上，只有这一路带）——tag 单独一段，
       面板在生成预览下面单列一块，两份不打架。 */

    /* 双稿切分（主稿 + 【对照稿】）：三档都走公共的 `AiStream.bi` —— 是否真的出对照稿
       由 Skill 正文决定，纯朗读稿那一路不出标记，切分器整份回主稿，行为与单稿版一致。
       流式时只把主稿灌进面板；对照稿不进面板，收尾随 run 的返回进结果面板的参照块。 */
    const refLangWord = TYPE === 'video' ? '中文' : '英文';
    let lastRefLang = '';
    const call = async (sys, user, ctl) => ctl
      ? AiStream.bi(REG, sys, user, { media, ctl })
      /* 没有结果面板 ctl 时也要流式：摊平 chunk 攒全文再切双稿，行为与原来整包一致。 */
      : TextAI.splitBi(await (typeof TextAI.chatStream === 'function'
        ? TextAI.chatStream(REG, sys, user, { media })
        : TextAI.chat(REG, sys, user, { media })));
    const prep = async () => { const p = await TextAI.prepareMedia(REG, mediaList()); media = p.media; return p; };
    const taskWord = TYPE === 'audio' ? '朗读稿' : TYPE === 'image' ? '生图提示词' : '视频提示词';
    /* Skill 正文里的 {duration} / {mode} / {model} / {ar} / {assets}：
       工作台知道这一次选的型号、时长、画幅与手上的素材，按当前控件值填进正文。 */
    const studioVarsNow = () => {
      const cm = currentModel();
      let payload = {};
      try {
        if ((TYPE === 'video' || TYPE === 'image') && cm && cm.model) {
          payload = advPlan(cm.model, TYPE === 'image' ? 'image' : 'video').payload;
        }
      } catch (e) { payload = {}; }
      const provName = (cm && cm.prov) ? (cm.prov.displayName || cm.prov.name || '') : '';
      const list = materials();
      return {
        duration: TYPE === 'video'
          ? (Number(payload.duration) > 0 ? Number(payload.duration) + ' 秒' : '按型号声明的默认时长')
          : '',
        mode: TYPE === 'video' ? (comboLabel(comboNow()) || '纯文字') : '',
        model: (cm && cm.model) ? String(cm.model.id || '') + (provName ? '（' + provName + '）' : '') : '未选型号',
        ar: payload.ar || payload.size || '按型号声明的默认画幅',
        assets: list.length ? TextAI.materialNote(list) : '这一次没有参考素材',
      };
    };
    /* 变量里的「附上了几张」取决于 prep 的结果，所以系统提示词在 prep 之后现拼。 */
    const studioSysNow = () => TextAI.prompt(POLISH_SYS[TYPE], undefined, studioVarsNow());
    /* 音频那一档没有 {assets} 变量，素材清单仍走 polishExtra 那句话。 */
    const extraMaterials = () => (TYPE === 'audio' ? materials() : undefined);
    const run = async (answers, ctl) => {
      const picked = await prep();
      if (ctl && ctl.note && picked.note) ctl.note(picked.note);
      const sys = TextAI.polishSys(studioSysNow(), TextAI.polishExtra({ media, materials: extraMaterials(), answers, text: original }));
      const r = await call(sys, TextAI.polishUser(taskWord, original), ctl);
      /* 对照稿记下语言（「按这句再改」要照它交代两段式）；没出对照稿就空着，
         follow 轮照空交代「不要写标记行」（纯朗读稿那一路）。 */
      lastRefLang = r.ref ? refLangWord : '';
      return { after: r.main, reference: r.ref, note: picked.note };
    };
    const ask = async () => {
      const picked = await prep();
      const sys = TextAI.polishSys(studioSysNow(), TextAI.polishExtra({ media, materials: extraMaterials(), stage: 'ask' }));
      return await TextAI.askPolish(REG, sys, TextAI.askUser(taskWord, original, { tail: '素材清单见系统提示' }),
        { media });
    };
    const follow = async (askText, current, ctl, ctx) => {
      const picked = await prep();
      if (ctl && ctl.note && picked.note) ctl.note(picked.note);
      const extra = TextAI.polishExtra({ media, materials: materials(), answers: (ctx && ctx.answers) || '' });
      const p = TextAI.followPrompt({ what: taskWord, ask: askText, current, extra, refLang: lastRefLang });
      const r = await call(p.sys, p.user, ctl);
      lastRefLang = r.ref ? refLangWord : '';
      return { after: r.main, reference: r.ref, note: picked.note };
    };
    try {
      await InlinePolish.interactive(host, {
        ask: TextAI.shouldAsk() ? ask : null, run, before: original,
        askTitle: 'AI 想先问几个问题', askIntro: '没答的按默认理解走',
        onFollow: follow,
        followPlaceholder: TYPE === 'audio'
          ? '还要怎么改？例：再口语一点 / 压到两句 / 数字写成中文读法'
          : '还要怎么改？例：运镜写具体动作 / 光线改成正午 / 只留一句',
        onApply: (v, extra) => {
          /* 对照稿随「采用」进草稿（提交时随任务进归档）；这一轮没出对照稿就清掉旧的。 */
          setDraftAlt(extra && extra.reference);
          ta.value = v;
          /* 走手打同一条链：草稿 / 闸门 / 估价 / **原始请求预览**都跟着刷新 ——
             只写 value 的话，右侧「原始请求」会停在润色前那一句。 */
          ta.dispatchEvent(new Event('input', { bubbles: true }));
          setStatus('<span class="ok">✓ 已替换' + (TYPE === 'audio' ? '文本' : '提示词') + '</span>');
        },
        onStatus: t => setStatus(t),
      });
    } catch (e) { InlinePolish.clear(host); setStatus('<span class="err">润色失败：' + e.message + '</span>'); }
    finally { release(); }
  };

  /* ==================== ⑧-a2 H3 规范优化（平台自带改写，声明驱动） ====================
     拾帧的视频型号带一个官方改写接口（provider.promptTools.optimize 声明，成功计费、失败不扣）：
     按 H3 提示词规范把随手一句改写成正式稿。英文稿是要发去下单的那份（平台按它理解画面），
     中文稿只是给人对照的 —— 面板里默认收起，点「中文稿」展开。 */
  $('h3PolishBtn').onclick = async () => {
    const btn = $('h3PolishBtn');
    if (btn.disabled) return;
    const { prov, model } = currentModel();
    if (!window.PromptTools || !PromptTools.taskKindOf(prov, model && model.id)) return;
    window.aiBtnState(btn, true);
    const release = () => window.aiBtnState(btn, false);
    const refused = t => { release(); setStatus(t); };
    const original = $('prompt').value;
    if (original.trim().length < 2) { refused('<span class="err">先写几个字再优化</span>'); return; }
    try {
      const r = await PromptTools.optimize(prov, {
        prompt: original, model: model && model.id, duration: Number(val('dur')) || 0 });
      InlinePolish.show($('polishInline'), {
        title: 'H3 规范优化',
        note: (r.skill ? r.skill + ' · ' : '') + '英文稿写进提示词，中文稿供对照',
        after: r.en, before: original, reference: r.zh, referenceLabel: '中文稿',
        onApply: (v, extra) => {
          /* 英文稿进提示词、中文稿随「采用」进草稿 —— 与 AI 润色同一份存显（两稿都落本地） */
          setDraftAlt(extra && extra.reference);
          const ta = $('prompt');
          ta.value = v;
          /* 走手打同一条链（与 AI 润色同一份写回）：草稿 / 闸门 / 估价 / 原始请求都跟着刷新 */
          ta.dispatchEvent(new Event('input', { bubbles: true }));
          setStatus('<span class="ok">✓ 已替换提示词</span>');
        },
      });
    } catch (e) {
      setStatus('<span class="err">优化失败：' + window.esc(window.errText(e)) + '</span>');
    } finally { release(); }
  };

  /* ==================== ⑧-b 拆分片段批量生成（仅图像栏） ==================== */
  $('splitBtn').onclick = () => {
    const p = $('splitInline');
    const on = p.hidden;
    p.hidden = !on;
    if (on) { try { InlinePolish.clear($('polishInline')); } catch (e) {} }
  };
  $('splitCancel').onclick = () => { $('splitInline').hidden = true; };
  /* 那一排选项的读法与「自定义…」那一格的显隐都在 SplitPlan 里（与导演台同一份），
     这一页只负责：把节点取手递进去、把自定义那一格的字落到本机。 */
  const splitSel = () => window.SplitPlan.read('wb', $);
  $('splitDim').addEventListener('change', () => window.SplitPlan.syncCustom('wb', $, { focus: window.focusQuiet }));
  $('splitDimCustom').addEventListener('input', () => { writeLS('studio_split_dim_custom', $('splitDimCustom').value); });
  /* 「生成后填入视频栏」：确认拆分方案那一刻先把占位卡填进视频栏，生成完原位换真图。 */
  const videoFill = createVideoFill({
    type: () => TYPE, setType,
    slots: () => slots, slotItems, slotRoom, blockedSlotKinds,
    renderInputArea, writeLS, readLS, toast: Toast,
  });
  $('splitFillVideo').checked = videoFill.pref();
  $('splitFillVideo').addEventListener('change', () => videoFill.setPref($('splitFillVideo').checked));
  const split = createImageSplit({
    $, setStatus, reg: () => REG,
    polishImageList, polishMaterials, userLines: () => window.SplitPlan.userLines(splitSel()),
    inputs,
    uploadImageRefs, createImageOnce, withCreateRetry, saveSyncImages,
    adoptTasks, loadServer, tallyRun: () => tally().run(true), maybeSubmitErr: e => maybeSubmitErr(e),
    updateGoState, modelLimits, val, advPlan, advExtras, topBoolCtx,
  });
  let splitBusy = false;
  $('splitGo').onclick = async () => {
    /* 忙标位在入口第一行同步置上：以前它排在 await TextAI.canRun 之后，
       那一段空档里双击会开出两条拆分（同一段描述烧两份钱）。
       所以每个提前返回都要走 release() 放行。 */
    if (splitBusy) return;
    splitBusy = true;
    const btn = $('splitGo'), prev = btn.textContent;
    btn.disabled = true;
    const release = () => { splitBusy = false; btn.disabled = false; btn.textContent = prev; };
    const refused = t => { release(); setStatus(t); };
    if (($('prompt').value || '').trim().length < 2) { refused('<span class="err">先写一段描述再拆分</span>'); return; }
    if (!TextAI.prov(REG)) { refused('<span class="err">没有可用的文字 AI</span>'); return; }
    if (!(await TextAI.canRun(REG))) { refused('<span class="err">请先在「设置」填文字 AI 密钥</span>'); return; }
    const blk = submitBlockReason();
    if (blk) { refused('<span class="err">' + window.esc(blk) + '</span>'); return; }
    const { prov, model } = currentModel();
    let fillOn = false;
    try {
      btn.textContent = '规划片段…'; setStatus('正在拆分片段…');
      const planned = await split.planImageSegments();
      setStatus('');
      const est = await split.estimateLine(prov, model,
        planned.length * Math.max(1, Number(val('count')) || 1));
      const items = await PromptReview.openList({
        title: '片段拆分方案',
        sub: '按图像栏现在的设置逐条提交：' + split.settingsLine(model) + (est ? ' · ' + est : ''),
        items: planned.map(sg => ({ label: sg.label, text: sg.prompt, useRef: sg.useRef, sub: split.reviewSub(sg) })),
        applyLabel: '采用并生成这批图',
        hint: '逐条修改或删掉不想生成的片段',
        retry: async () => (await split.planImageSegments()).map(sg =>
          ({ label: sg.label, text: sg.prompt, useRef: sg.useRef })),
      });
      if (!items) { setStatus(''); return; }
      const segs = items.map(it => ({ label: String(it.label || '').slice(0, 12),
        prompt: String(it.text || '').trim(), useRef: it.useRef !== false })).filter(x => x.prompt);
      if (!segs.length) { Toast.err('没有可用的片段'); return; }
      $('splitInline').hidden = true;
      /* 参考图要趁还在图像栏时传好：填占位卡那一步会切到视频栏，
         之后 inputs() 问的就是视频栏那一份了。 */
      const refs = segs.some(s => s.useRef)
        ? (await uploadImageRefs(prov)).map(id => ({ assetId: id })) : [];
      fillOn = !!($('splitFillVideo') && $('splitFillVideo').checked);
      /* 设置快照必须趁还在图像栏时取：下面 fill() 会把界面切到视频栏，之后再读
         高级参数读到的是视频那一栏的声明（图片请求带上 turbo / prompt_optimization 被平台拒收）。 */
      const batchPlan = split.imageBatchPlan(model);
      const placed = fillOn ? videoFill.fill(segs) : 0;
      const fillNote = fillOn && placed < segs.length
        ? (placed ? '已填 ' + placed + ' / ' + segs.length + ' 张占位卡进视频栏（放不下的照常生成）'
          : '视频栏没有能收图片的空位，占位卡没填（照常生成）') : '';
      const msg = await split.submitImageBatch(segs, prov, model, {
        plan: batchPlan,
        refs,
        onTask: (i, taskId) => videoFill.markTask(i, taskId),
        onSync: (i, saved) => videoFill.resolveSaved(i, saved),
        onFail: (i, why) => videoFill.fail(i, why),
      });
      const orphans = fillOn ? videoFill.sweep() : 0;
      setStatus(msg + (fillNote ? '；' + fillNote : '')
        + (orphans ? '；' + orphans + ' 张占位卡没等到任务号，已摘掉' : ''));
    } catch (e) {
      if (fillOn) videoFill.sweep();
      setStatus(''); Toast.err('拆分片段失败：' + errText(e));
    } finally { release(); }
  };
  return {
    mention, syncPromptBack, videoFill,
  };
}
