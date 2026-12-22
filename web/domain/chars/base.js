/* 素材库 · 存储键 / 小工具 / 设置项 SET，门面装配见 ../chars.js。 */
export function createCharsBase(S) {
  /* ---------- 存储键（都在 ui.js 的同步名单里，跟着 .data 镜像走）----------
     本模块只认新名；旧名的兼容与搬运全在 ui.js 那一站，别在这里再加一层回退。 */
  const K_CHARS = 'char_lib';           // 素材库
  /* 空分组名单。素材条目自己带 group，名单原本只从条目里现算；新建组时还没有条目，
     所以另存一份「用户建过的组名」，groups() 把两边并起来。char_ 前缀在 DataSync 白名单里。 */
  const K_GROUPS = 'char_groups';
  /* 一份素材身上最多留几张候选图（预览图与各类设定图共用这一条上限）：
     这是**本机留着挑的张数**，不是平台一次能出几张 —— 一次出几张看设置里的「候选张数」与
     `max_outputs` 声明（previewCap）。上限取 8：设置页那一档最大就是 8，
     上限比它小就会出现「我设了 8、界面上只有 4 格」。 */
  const FACE_CAP = 8;
  /* 一条角色身上最多留几条**声音**候选（同一句台词合成几条让你试听挑）。
     声音没有 `max_outputs` 那类声明，所以一次能出几条要另算（见 Pipe.voiceCap）：
     预设音色那位看这一型号声明的音色清单有几把，描述 / 复刻那位没有清单，只按这个上限多试几遍。
     同样跟设置里的「候选张数」走（默认 3），上限留 8。 */
  const VOICE_CAND_CAP = 8;

  /* ---------- 小工具 ---------- */
  const uid = p => (p || 'd') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const esc = s => window.esc(s);          // 唯一实现在 ui-pure.js
  /* 图标同理：几何只有 ui-pure.js 的 ICONS 一份，本文件不手写任何 path。
     默认带 `<span class="ic">` 外壳（ui.css 那条 :where(button,…) .ic 靠它消掉
     SVG 的 baseline 缝）；只有嵌进已有外壳时才传第三个参数 1。 */
  const ic = (name, size, bare) => {
    const s = window.icon(name, size);
    return bare ? s : '<span class="ic">' + s + '</span>';
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const nowTs = () => Date.now();
  function read(k, def) { try { return (window.Store && Store.read) ? Store.read(k, def) : def; } catch { return def; } }
  function write(k, v, cap) {
    if (!(window.Store && Store.write)) return { ok: false, error: '存储不可用' };
    return Store.write(k, v, { cap });
  }
  /* 素材库整份读盘缓存：库里每条都带 faces / assets / bio / look，一条几百 KB 很常见，
     而页面每画一张卡就要重新 `getItem` + `JSON.parse` 一遍（一次 render 要解析 4 + 卡片数 次）。
     写盘与别的标签页改过时立刻作废（`writeLib` 与下面的 storage 监听）；
     另加 2 秒软过期，兜住「别处直写 localStorage」那条路（数据文件恢复写回不走本标签页的 storage 事件）。
     ⚠ 返回的是**同一份引用**：本文件里直接改元素的地方都是「改了立刻 writeLib」；
     新加「读出来 → 改 → 不写」的路径时别拿它当私有副本。 */
  let _libCache = null, _libAt = 0;
  const TTL_LIB = 2000;
  function listLib() {
    if (_libCache && Date.now() - _libAt < TTL_LIB) return _libCache.slice();
    const a = read(K_CHARS, []);
    _libCache = Array.isArray(a) ? a : [];
    _libAt = Date.now();
    /* 交出数组副本：调用方 push/splice 不许污染缓存本体（元素本身仍共享，改元素要走 save）。 */
    return _libCache.slice();
  }
  window.addEventListener('storage', e => { if (!e.key || e.key === K_CHARS) { _libCache = null; _libAt = 0; } });
  /* ---------- 素材库的设置项：默认值与取值只在这里点一次名 ----------
     界面上的文案与**真的发给 AI 的那份参数**必须同一份判据 —— 各写一份就会出现「提示说会、其实没发」。
     设置页也照这张表渲染控件（能力驱动）。
     键名一律带 char_ 前缀（2026-10 由 dr_ 改过来）。搬运见 ui.js 的 migrateRenamedKeys()。 */
  const SET = {
    /* 音色方式（2026-10 用户要求：「不应该使用固定音色的模型让我选择音色」）：
       默认 auto = 自动挑**这一家最好的那一种**，顺序是生成音色 > 音色复刻 > 预设音色。
       换一家只有预设型号的语音平台时，auto 落到预设上并照实说明，
       而不是把一排固定音色摆出来让人猜哪个像。 */
    ttsMode: { key: 'char_tts_mode', kind: 'opt', def: 'auto', label: '音色怎么定',
      options: [{ id: 'auto', label: '自动（优先生成音色）' }, { id: 'design', label: '按描述生成音色' },
        { id: 'clone', label: '复刻参考音频' }, { id: 'preset', label: '从固定音色里挑' }] },
    /* 素材页的默认生图型号（2026-10 用户要求：「去除页面里显示的本页默认，
       依然使用设置页原来那个素材页默认设置的默认」）：
       这一项**就是**那个默认 —— 空 = 自动（用注册表里第一个声明了 text_to_image 的型号，
       顺序由设置页的「型号清单偏好」决定）。
       素材库页面上不再有「本页默认」面板，但每一处生成位仍能当场换型号 ——
       换的那一次只管那一处，不写回这里（写回来就成了「按上次那个跑」）。 */
    imgModel: { key: 'char_img_model', kind: 'model', modelKind: 'image', mode: 'text_to_image', def: '',
      label: '默认生图型号' },
    /* 默认语音型号：同上，那一处是出声音与定音色。 */
    ttsModel: { key: 'char_tts_model', kind: 'model', modelKind: 'audio', mode: 'text_to_speech', def: '',
      label: '默认语音型号' },
    /* 候选张数：角色、场景、道具**一次出几张**让你挑。
       它是**下限**，实际张数由两个数取小的那个：
         ① 这个设置（这里，1~8）—— 它是**默认值**：页面每一处都能当场改，改完只管那一处；
         ② 这一次用的生图型号声明的 `max_outputs`（`previewCap`）——
            上游只让一次出一张时，摆 3 个格子也没用，界面上照实说是 1 张。
       一次出 3 张 = 3 倍的钱，所以默认值取 3（够挑、又不像「再出 4 张」那么肉疼），
       想要更省就改 1（等于回到只出一张、挑不了）。 */
    candN: { key: 'char_cand_n', kind: 'num', def: '3', unit: '张', step: '1', min: '1', max: '8',
      label: '默认一次出几张候选' },
    /* 语音候选的条数：一次合成几条声音让你试听挑。
       与图那项**分开设**：图说「张」、语音说「条」，混成一项就没法只调一边
       （想多画两张图不代表想多合成四条声音）。 */
    voiceN: { key: 'char_voice_n', kind: 'num', def: '3', unit: '条', step: '1', min: '1', max: '8',
      label: '默认一次出几条语音' },
  };
  /* 「这一次要出几张候选」：**判据只有这一处**（页面按钮文案、生图提交、界面上标的上限都读它）。
     夹到 `previewCap`（上游声明的上限）—— 请求一个上游只让出 1 张的模型出 3 张，
     要么被拒、要么只回 1 张，界面上写 3 就是骗人。 */
  function candCount(REG, opts, id, model) {
    const want = Math.round(Number(setting(id || 'candN'))) || Number(SET.candN.def);
    /* 型号没给就自己按这一集选的生图接口挑一个（与 drawPreview 同一个 pickProvModel）——
       页面要显示「再画 3 张」那个数字时手里只有 REG 与 opts，不该自己再写一遍挑法。
       连生图平台都没配时 previewCap(undefined) = 1，界面照实显示 1 张。 */
    let m = model;
    if (!m) {
      const v = S.pickProvModel(REG || { providers: [] }, 'image', (opts || {}).imgModel, 'text_to_image');
      m = v && v.model;
    }
    return Math.max(1, Math.min(want, S.previewCap(m)));
  }
  function setting(id) {
    const it = SET[id]; if (!it) return '';
    let raw = null;
    try { raw = localStorage.getItem(it.key); } catch { return it.def; }
    return raw == null || raw === '' ? it.def : raw;
  }
  const candN = () => { const n = Number(setting('candN')); return Number.isFinite(n) && n >= 1 ? Math.round(n) : Number(SET.candN.def); };
  /* 语音候选的条数：与图那项分开设（`char_voice_n`），读法与 `candN` 同一套。 */
  const voiceN = () => { const n = Number(setting('voiceN')); return Number.isFinite(n) && n >= 1 ? Math.round(n) : Number(SET.voiceN.def); };
  const TIME_OFS = [{ id: '深夜', label: '深夜' }, { id: '白天', label: '白天' }, { id: '黄昏', label: '黄昏' }, { id: '清晨', label: '清晨' }];

  /* 角色：kind='actor' 出镜，kind='narrator' 只出声（旁白）。
     素材库里的条目有「角色 / 场景 / 道具」三种（见下面 LIB_KINDS），旁白是角色的一种出声方式。 */
  return { K_CHARS, K_GROUPS, FACE_CAP, VOICE_CAND_CAP, uid, esc, ic, clamp, nowTs, read, write, get _libCache() { return _libCache; }, set _libCache(v) { _libCache = v; }, get _libAt() { return _libAt; }, set _libAt(v) { _libAt = v; }, TTL_LIB, listLib, SET, candCount, setting, candN, voiceN, TIME_OFS };
}
