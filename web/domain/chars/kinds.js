/* 素材库 · 三种类型 / 新建对象 / 库读写与搜索，门面装配见 ../chars.js。 */
export function createCharsKinds(S) {
  const { FACE_CAP, K_CHARS, K_GROUPS, VOICE_CAND_CAP, read, uid, write } = S;
  function newChar(o) {
    o = o || {};
    return {
      id: uid('c'),
      name: o.name || '新角色',
      kind: o.kind || 'actor',                 // actor | narrator（库条目：actor | scene）
      voiceOnly: !!o.voiceOnly,                 // 库里存的「这一位只出声」：拉进某一集时还原成 narrator
      group: String(o.group || '').slice(0, 20), // 素材分组：整组一起交给 AI 用（库与剧侧都带）
      bio: o.bio || '',                         // 一句话人设
      look: o.look || '',                       // 外貌（画脸与一致性都用它）
      /* faces 是**候选排**（界面上的「候选脸」那一排，见 picCandsHTML）。
         一次出 N 张 = N 条不同的提示词（见 CAND_VAR），攒在这里让用户挑。
         candTurn = 已经轮转到第几条差异轴：靠它保证「再画 N 张」拿到的是**下一批**轴，
         而不是把同一批重画一遍（那等于让用户花两次钱挑同一组图）。 */
      faces: Array.isArray(o.faces) ? o.faces : [],   // [{src, name}] 候选
      candTurn: Number(o.candTurn) || 0,              // 差异轴轮转位（不归一成 0 以外的也没关系，只取数值）
      face: o.face || '',                       // 选中的那张（预览图 + 传给生图/生视频 AI 的脸）
      /* 身份锚点：出图 / 出资产 / 导演台取参考图时**优先**用这一张。
         与 `face` 分开是有意的：`face` 是卡片上展示的那张，锚点是「认人最准的那张」
         （正脸、白底、五官清楚）。没设 = 跟随预览图，老数据一个字节不用迁移。 */
      anchor: o.anchor || '',
      /* 角色资产：一个列表，每张有类型与关联道具 ——
         [{ id, kind:'three'|'expr'|'costume'|'custom', src, note, propIds:['p1'] }]。
         2026-10 之前是 `{ three: src, … }` 那种「每类只能一张」的字典；老数据不删，
         读的那一处（`Cast.assetsOf`）见到字典会现算成列表。这里只在**新建**时归一，
         存着的旧对象在下次被改动时也会被 assetsSave 改写成列表。 */
      assets: S.assetsOf({ assets: (o && o.assets) || {} }),
      assetCands: o.assetCands || {},           // 每类资产的其余候选：{ three: [{src}], … }，挑中才写进 assets
      voice: o.voice || '',                     // 预设音色 id（preset 型号用）
      voiceName: o.voiceName || '',
      voiceNote: o.voiceNote || '',             // 音色描述（design 型号用）
      voiceMode: o.voiceMode || '',             // 这一位用哪种方式定声音：'' = 跟界面上选中的语音型号，preset/design/clone
      voiceBy: o.voiceBy || '',                 // 'ai' = 这一位的声音是「让 AI 定音色」写上的（界面要标出来，人可以直接改）
      refAudio: o.refAudio || '',               // 参考音频（本机资产地址，clone 型号用它做音色复刻）
      refAudioId: o.refAudioId || '',           // 稳定身份：素材 id 或本机资产 id —— 地址只作兜底
      refAudioName: o.refAudioName || '',
      voiceCands: Array.isArray(o.voiceCands) ? o.voiceCands : [],   // 一次合成几条候选试听：[{voice, name, src, dur}]，挑中才写 voice
      /* 自动定音色的两条留痕（`autoVoice` 写）：`voiceErr` 是**没定成的原因**，
         `voiceAuto` 是定成的那句摘要。缺了 voiceErr，一次失败在界面上就是无声消失，
         用户只能看到第 4 步卡在「还没配声音」，不知道是没配语音平台还是 AI 没给方案。 */
      voiceErr: o.voiceErr || '',
      voiceAuto: o.voiceAuto || '',
      inLib: !!o.inLib,                         // 是否已存进素材库
      libId: o.libId || '',
    };
  }
  function newScene(o) {
    o = o || {};
    /* kind='scene' 显式写出来：库里「同类型 + 同名才算同一条」的合并判据要靠它，
       以前场景对象只有 desc / time 两个字段可猜 —— 一建出来就被 libKindOf 认成角色，
       于是整组加入时场景跑进了角色名单。 */
    return { id: uid('s'), kind: 'scene', name: o.name || '新场景', desc: o.desc || '', img: o.img || '',
      anchor: o.anchor || '',
      /* 场景也有「多角度 / 时段 / 陈设」这些设定图（库里存进 assets / assetCands 两个字段），
         字段不在对象上就会出现「出了图、回库里找不到那张备选」。 */
      assets: S.assetsOf({ assets: (o && o.assets) || {} }), assetCands: o.assetCands || {},
      time: o.time || '深夜', group: String(o.group || '').slice(0, 20) };
  }
  /* 道具（2026-10，与角色 / 场景平级的第三种类型）：
     字段沿用库那套（look = 描述、face = 预览图），**不**有声音、不有时段、没有资产子项 ——
     道具只有一张图就是它自己，表情表与服装那一套对它没有意义。
     `id` 前缀用 'p'：库里「同类型 + 同名才算同一条」的合并判据靠 libKindOf，不靠前缀，
     但前缀不同能在 log / 报错里一眼看出这条是哪一类。 */
  function newProp(o) {
    o = o || {};
    return { id: uid('p'), kind: 'prop', name: o.name || '新道具',
      look: o.look || '',                                  // 道具描述（出图就靠它）
      bio: o.bio || '',                                     // 一句话用途（发给文字 AI）
      face: o.face || '',                                   // 预览图（出图或自己传）
      anchor: o.anchor || '',
      group: String(o.group || '').slice(0, 20),
      faces: Array.isArray(o.faces) ? o.faces : [],
      candTurn: Number(o.candTurn) || 0,               // 差异轴轮转位（与库条目同义，见 CAND_VAR）
      assets: o.assets || {}, assetCands: o.assetCands || {},
      inLib: !!o.inLib, libId: o.libId || '' };
  }

  /* ============================================================================
     二、素材库那份「读得出来吗」的判据
     ----------------------------------------------------------------------------
     库里的东西读不出来的时候**不能当成「本来就没有」**。
     Store.read 为了「别让一条脏数据卡死整页」，解析失败与「不是信封」都直接返回默认值 []；
     而 Lib.save / Lib.remove 都是「list() → 改一处 → 写回去」——
     那一刻一次普通保存就会把「空列表 + 当前这一条」写回去，磁盘上还完好的其它素材整批消失，
     且随 storage 钩子同步覆盖到 .data/char_lib.json。原始值非空而读出来是空 = 读坏了，不是没有。
     ========================================================================== */
  function brokenOf(key, label) {
    let raw = null;
    try { raw = localStorage.getItem(key); } catch { return '本机存储读不出来（隐私模式？）'; }
    if (raw == null || raw === '') return '';
    let p = null;
    try { p = JSON.parse(raw); } catch { return '这份' + label + '在本机解析不了（可能写坏了）'; }
    const isEnv = p && typeof p === 'object' && !Array.isArray(p) && 'data' in p;
    /* 不是信封 = 旧格式（历史上存过裸值）。Store.read 对它也返回默认值，同样是「看起来没有」。 */
    if (!isEnv) return '这份' + label + '是旧格式，现在读不出来';
    if (!Array.isArray(p.data)) return '这份' + label + '的结构不对';
    return '';
  }
  function libBroken() { return brokenOf(K_CHARS, '素材库数据'); }
  /* 空分组名单的读写：只存组名，不存条目。读坏时拒绝写，别拿默认空数组把旧名单洗掉。 */
  function readStoredGroups() {
    const why = brokenOf(K_GROUPS, '素材分组');
    if (why) return { names: [], why };
    const arr = read(K_GROUPS, []);
    const names = (Array.isArray(arr) ? arr : [])
      .map(x => String(x || '').trim().slice(0, 20)).filter(Boolean);
    return { names, why: '' };
  }
  function writeStoredGroups(names) { return write(K_GROUPS, names); }

  /* ============================================================================
     三、素材库
     ----------------------------------------------------------------------------
     存进来的角色跨剧复用：脸、声音、三视图都跟着走。场景存描述、时段与那张图；
     道具（2026-10）存描述与它自己那一张图。
     ========================================================================== */
  /* ---------- 素材库的三种类型：角色 / 场景 / 道具 ----------
     库里不再有「旁白」这一种类型：旁白只是**某一集里**这位角色只出声，
     所以读库时归成「角色 + voiceOnly」，拉进某一集时再还原成 kind='narrator'（配音链路照旧）。
     场景与道具条目沿用角色的字段名（look = 描述、face = 预览图），
     进出某一集时才换成 scene 自己的 desc / img —— 两套名字只在下面那几个边界函数里换。
     **道具**（2026-10）是与角色、场景平级的第三种类型：它有自己的名字、描述与预览图，
     出图不靠别人的脸（照描述直接出），也没有表情 / 服装 / 三视图那一套 —— 只有一张图就是它自己。 */
  const LIB_KINDS = { actor: '角色', scene: '场景', prop: '道具' };
  /* 三种类型各自「这一栏叫什么、给个什么例子、建完提醒什么」—— **全站只有这一份表**。
     新建弹窗与素材库卡片的编辑区都读它：以前同一个字段在两处是两个名字（编辑区写「场景描述（出场景图靠它）」、
     新建写「外貌 / 场景 / 道具描述（出图就靠它）」），而新建那一版把三种例子塞进一个占位里，
     选了什么类型都看到同一句又长又杂的话。
     ⚠ 这里**只管措辞**。「这一类到底有没有声音 / 时段 / 角色资产」仍然问 `isVoiced` /
        `isSceneItem` / `isPropItem` 那三份判据（数据层的字段形状说的），不在表里再立一套 ——
        两处各判一次就会出现「表说场景没时段、编辑区却画出来了」。
     放在数据层而不是页面里，是因为「新建一条素材」曾经有**两个入口**（素材库页、拍短剧的挑选弹窗）：
     写在页面里第二处就会漂 —— 事实正是漂过：短剧那份没有场景的「时段」一行（建出来的场景只能事后
     回编辑区补），例子还是三种类型混在一格。拍短剧页 2026-10 删除，现在只剩素材库页一个入口，
     但表仍然留在数据层 —— 表单一旦挪回页面，再加第二个入口时就会重新漂一遍。 */
  const KIND_FIELDS = {
    actor: {
      look: { lab: '外貌 / 人物特点', ph: '例：二十出头，齐肩黑发，总穿米色风衣' },
      bio: { lab: '一句话人设（发给文字 AI）', ph: '例：嘴硬心软的师姐，嘴上不饶人但每次都替别人收尾' },
      tip: '接下来在这一条里出图、定声音',
    },
    scene: {
      look: { lab: '场景描述', ph: '例：教学楼天台，傍晚，铁栏杆与晾衣绳' },
      bio: { lab: '一句话说明（不影响出图）', ph: '例：两人摊牌的地方，视野开阔但没有能躲的角落' },
      time: { lab: '时段' },
      tip: '光线按「时段」那一档走',
    },
    prop: {
      look: { lab: '道具描述', ph: '例：牛皮纸旧信封，边角磨白，盖一枚红蓝邮票' },
      bio: { lab: '一句话用途（发给文字 AI）', ph: '例：用来交代那半页没写完的地址' },
      tip: '道具只出那一张图',
    },
  };
  const kindF = k => KIND_FIELDS[k] || KIND_FIELDS.actor;
  /* 只在来源值非空时覆盖库值 —— 否则用户在库里手改的脸 / 音色会被「存进素材库」无声覆盖 */
  const nz = (v, base) => (v && String(v).length ? v : base);
  /* 候选列表（脸 / 设定图 / 声音）入库时的合并：**新的排在前面**、按 keyOf 去重、按上限裁掉。
     去重按内容而不是对象引用（库里每次读写都是新对象）；上限是全项目那两条（FACE_CAP / VOICE_CAND_CAP）。 */
  function mergeCands(fresh, old, cap, keyOf) {
    const key = keyOf || (x => x && x.src);
    const seen = new Set(); const out = [];
    for (const x of (Array.isArray(fresh) ? fresh : []).concat(Array.isArray(old) ? old : [])) {
      const k = x && key(x);
      if (!k || seen.has(k)) continue;
      seen.add(k); out.push(x);
      if (out.length >= cap) break;
    }
    return out;
  }
  /* 声音候选的去重键：**preset** 按音色 id 算（同一把嗓子不必并排两条），
     **design / clone** 按本机资产地址算 —— 那一位身上可能还留着上一代预设的 voice id，
     四条候选的 voice 一模一样，都按 voice 去重会把一批吸成一条。 */
  const voiceKey = x => (x ? ((x.mode || '') + '#' + ((x.mode === 'preset' ? x.voice : '') || x.src || '')) : '');
  function libKindOf(x) {
    /* 库条目自己存过 kind（`Lib.save` 每次都按它写）就**照它**，不要拿字段形状猜：
       猜的那套（`episodeKindOf`）认的是「有 desc / time 而没有 look」= 场景，而一条外貌还没填过的角色
       存进库时 `look` 是 undefined —— JSON 存盘会把这个键整个丢掉，读回来就「没有 look」了，
       于是它被认成场景（这条路随拍短剧页删了，但判据还在，别为了删页面把库里的类型认错）：
       而「同类型 + 同名才算重复」那道拦截也失效（库里能攒出两个一样的角色）。
       kind 只可能是 actor / scene / narrator（剧侧旁白），narrator 落到下面那行按形状判 —— 它带 look，判得出角色。 */
    if (x && (x.kind === 'scene' || x.kind === 'actor' || x.kind === 'prop')) return x.kind;
    return episodeKindOf(x) === 'scene' ? 'scene' : 'actor';
  }
  function libKindZh(x) { return LIB_KINDS[libKindOf(x)] || '素材'; }
  function voiceOnlyOf(x) { return !!x && (x.kind === 'narrator' || x.voiceOnly === true); }
  /* 「这一条是道具吗」——库条目与剧侧道具用同一个判据，不在两处各写一遍。
     走 libKindOf 就够了：它先认对象上存的 kind，认不到才按形状猜，而形状猜也只会猜出角色 / 场景。 */
  function isPropItem(x) { return libKindOf(x) === 'prop'; }
  /* 库条目 → 某一集里的角色对象 */
  function toEpisodeChar(src) {
    return { kind: voiceOnlyOf(src) ? 'narrator' : 'actor', name: src.name, group: src.group || '',
      bio: src.bio || '', look: src.look || '', face: src.face || '', faces: (src.faces || []).slice(0, FACE_CAP),
      /* 一次出多张设定图时的其余候选也要跟着带进这一集：只拷 assets 的话，
         库里那几「备选张」在这集里挑不到，等于界面上说「出了 4 张」而这里只有一张。 */
      assetCands: Object.assign({}, src.assetCands || {}),
      /* 资产走 assetsOf 归一：老库条目是 `{three: src}` 字典，库里新存的是列表，
         两边形状不一样 —— 直接 `Object.assign({}, src.assets)` 在列表形状下会把数组摊成
         `{"0":…}`，不报错，但每张图都读不到、界面上整格消失。 */
      assets: S.assetsOf({ assets: src.assets || {} }),
      voice: src.voice || '', voiceName: src.voiceName || '',
      voiceNote: src.voiceNote || '', voiceMode: src.voiceMode || '', voiceBy: src.voiceBy || '',
      /* 自动定音色那两条也一样跟着走：`voiceErr` 是「这一位为什么没声音」（没定成的要能带过来，
         否则拉进这一集就变成一位既没声音、界面也不说原因的角色）；`voiceAuto` 是定成的那句摘要。 */
      voiceErr: src.voiceErr || '', voiceAuto: src.voiceAuto || '',
      /* 声音候选也在拷贝清单里：漏了它，库里那几条试听拉进这一集就全没了，
         界面上一眼看得出「出过候选」，格子却是空的（字段拷贝漏字段那一类）。 */
      voiceCands: (src.voiceCands || []).slice(0, VOICE_CAND_CAP),
      refAudio: src.refAudio || '', refAudioId: src.refAudioId || '', refAudioName: src.refAudioName || '' };
  }
  /* 这一集里的这一条是角色、场景还是道具：场景有 desc 没有 look（AI 拆出来的那些字段都不全，所以两个都看） */
  function episodeKindOf(x) {
    if (!x) return 'actor';
    if (x.kind === 'scene' || x.kind === 'prop') return x.kind;
    return ('desc' in x || 'time' in x) && !('look' in x) ? 'scene' : 'actor';
  }

  /* ⚠ toEpisodeProp / toLibItem / inEpisode / episodePool 这一族「剧侧 ↔ 库」的互转，
     2026-10 随拍短剧页（pullInto / adopt / adoptAll 那一族）一并删除 ——
     素材库页是**就地编辑** char_lib，不再往任何一集里塞条目，所以没有第二份数据要对齐。 */

  /* 素材库存盘的两种「没存进去」都在这一处留话，页面只问一次：
     存盘失败必须看得见，不能界面照旧写「改完就地存」）。
     ① 配额撞满 / 存储不可用 —— `Store.write` 返回 {ok:false}，以前这里的返回值被整句丢掉；
     ② 库里那份读不出来（`libBroken`）—— 这时**根本不写**，写下去就是把整库洗成一条。 */
  let libWriteErr = '';
  function writeLib(xs) {
    /* 不传 cap：素材库**不再有 300 条的截断**（2026-10 用户要求：各种功能都不要加限制）。
       以前这里传 300，而 `Store.write` 的 cap 是**静默丢弃**（只 console.warn 一句）——
       用户看到的只是「我最老的素材凭空没了」。现在条数不限：
       真到浏览器 5MB 额度满时，Store.write 会**报出来**（带一句「到资产库清理或先下载再清」），
       那时候是响的失败，不是悄悄删人的东西。 */
    const r = write(K_CHARS, xs);
    /* 写盘之后缓存必须作废：返回同一份引用会让下一次 `Lib.list()` 读到的还是写入前那份。 */
    S._libCache = null; S._libAt = 0;
    libWriteErr = (r && r.ok === false) ? String(r.error || '本机存储写不进去') : '';
    return r;
  }
  const LIB_STOP = '：已停止保存，磁盘上原来的数据一个字没动。先别继续改'
    + '（会把整库覆盖掉）；到「设置」导出一次整包备份确认数据还在，再回来。';

  /* 「这一条素材能被搜到哪些字」只有这一份表。三个读它的地方：
     ① 素材库页的关键词过滤；② 那一行搜索说明（从这张表现拼，加一栏就一起变）；
     ③ AI 助手的 `chars` 查询。以前页面只查名字 / 人设 / 外貌 / 分组、助手只查名字，
     于是「深夜」「琪琪的常服」「中年男声」这些卡片上明摆着写的字，页面上搜不出、
     助手还要回一句「库里没有这一位」。
     时段只有场景有、设定图只有角色与老场景有、道具那些声音字段本来就不存在 ——
     取不到就并进空串，不按类型分叉。 */
  const SEARCH_FIELDS = [
    ['名字', c => c.name],
    ['人设', c => c.bio],
    ['描述', c => c.look || c.desc],
    ['分组', c => c.group],
    ['时段', c => c.time],
    ['设定图', c => S.assetsOf(c).map(a => a.name).join(' ')],
    ['声音', c => [c.voiceName, c.voiceNote, c.refAudioName].join(' ')],
  ];
  function hayOf(c, lower) {
    const s = SEARCH_FIELDS.map(f => String((f[1] || (() => ''))(c || {}) || '')).join('\n');
    return lower ? s.toLowerCase() : s;
  }

  /* ============================================================================
     素材库的对外接口 —— **这一份清单是「有哪些 API」的答案**
     ----------------------------------------------------------------------------
     为什么把它写成代码而不是文档：文档会过期，而这一层每个函数头上都有判据说明。
     `Chars.Lib.api()` 返回它（也挂成 `Chars.Lib.API`），页面、助手与新代码都能现查 ——
     「素材库能不能从外部调」这件事从此是可核对的事实，不用记。
     2026-10 拍短剧页删除后，这一族原来分三组（读 / 写 / 与某一集打交道），
     第三组整个没有了 —— 素材库不再往任何一集里塞条目。
     ========================================================================== */
  const LIB_API = [
    /* ---- 读（不花钱、不写盘）---- */
    ['list()', '库里全部条目（角色 / 场景 / 道具混在一个数组里，用 libKindOf 分类型）'],
    ['libKindZh(x)', '素材类型的中文名（角色 / 场景 / 道具）'],
    ['get(id)', '按 id 取一条；找不到 null'],
    ['hayOf(c)', '把一条拼成可搜索的一串文本（配合 SEARCH_FIELDS）'],
    ['SEARCH_FIELDS', '搜索覆盖哪几个字段（一份表，页面不要自己再列一遍）'],
    ['broken()', '这一份读得出来吗（空串 = 没问题）；读坏了时任何写入都会被拒'],
    ['groups()', '分组名单与每组条数（按名字排，未分组不进来；组名按 nameKey 合并；用户建过的空组也在）'],
    ['addGroup(name)', '新建一个空分组（按 nameKey 去重，已存在时返回 existing:true）'],
    ['groupMatch(x, want)', '这一条算不算在这一组（__none = 未分组 / 组名按 nameKey 比）；筛组与数条数共用这一份'],
    ['groupNameOf(x)', '这一条落在名单里的哪一组（返回名单那种写法；没分组返回空串）'],
    ['Chars.toEpisodeChar(src)', '库里那一条 → 剧侧角色对象（唯一的字段映射，外部不要自己拼）'],

    /* ---- 写（会落盘；save/remove 会自己拒「读坏了」）---- */
    ['save(char, {exact})', '存一条，返回 { ok, why, item }。默认按「同类型 + 同名」合并（库里手改的字段优先），exact:true 则原样覆盖'],
    ['remove(id)', '删一条，返回 { ok, why }。没删成 ok=false 且 why 说清原因，**调用方必须接**'],
    ['newForm({group, onlyFields})', '新建素材的表单。默认填完就建档；onlyFields:true 只做校验与归一、把字段交回（配commitForm 用）'],
    ['commitForm(fields)', '拿一份字段 + 挑好的图与音色**建档**（只有Fields 那条路用；这是那一路唯一写库的一下）'],
    ['writeError()', '取走最近一次写入失败的原因（取完即清；新代码优先用 save/remove 的返回值）'],
  ];
  return { newChar, newScene, newProp, brokenOf, libBroken, readStoredGroups, writeStoredGroups, LIB_KINDS, KIND_FIELDS, kindF, nz, mergeCands, voiceKey, libKindOf, libKindZh, voiceOnlyOf, isPropItem, toEpisodeChar, episodeKindOf, get libWriteErr() { return libWriteErr; }, set libWriteErr(v) { libWriteErr = v; }, writeLib, LIB_STOP, SEARCH_FIELDS, hayOf, LIB_API };
}
