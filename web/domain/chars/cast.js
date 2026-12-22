/* 素材库 · 角色资产与角色卡标记（Cast），门面装配见 ../chars.js。 */
export function createCharsCast(S) {
  const { FACE_CAP, TIME_OFS, esc, ic, isPropItem, isSceneItem, libVoiceEntries, previewVoice, refAudioMiss, refAudioSrc, ttsModeOf, ttsOf, ttsWays, voiceCap, voiceOf, voiceWay, voices } = S;
  const ASSET_KINDS = { three: '三视图', expr: '表情表', costume: '服装', prop: '手持道具', custom: '自定义' };
  /* 场景身上的同类资产不叫「表情 / 服装」——同一份 tpl 键，两种类型各有一套说法 */
  const SCENE_ASSET_KINDS = { three: '多角度', expr: '不同时段', costume: '陈设细节', prop: '物件', custom: '自己加的' };

  /* ---------- 角色资产：一个角色可以挂**任意多张**，每张自己一个名字 ----------
     2026-10 之前 `assets` 是 `{ three: src, expr: src, … }` —— 每类**只能一张**，
     所以「三视图」天然就是一个坑位，用户想再加一张表情图或第二套衣服就没有地方放。
     接着改成按类别分栏的列表，也还是「类别」在前面 —— 用户要的是**一张图一个名字**。

     现在它是**一个扁平列表**：`[{ id, name, tpl, src, note, propIds }]`。
       · `name` —— 这一张叫什么，界面上唯一显示的东西，**用户可以自己改**。
       · `tpl`  —— 用哪个出图模板生成的，只是**出处**（界面上不再按它分栏）。
       · 两者都没有硬上限：种类是用户自己写的字符串，张数由「＋加一张」决定。

     ⚠ 老数据是这个字典形状，而且**不能删**（用户花钱画出来的图）——
       所以 `assetsOf()` 是**唯一的读入口**，它见到字典就现算成列表（同一个 src、propIds 空），
       见到列表就直接用。写回一律 `assetsSave()`，落盘就是列表。
       ⚠ 上一版的列表条目存的是 `kind`（类别）。`kind` 在这里现算成 `tpl`，
         名字取模板名 —— 用户改过的名字优先（`name` 存在就用它）。
       绝不能在别处再写一份 `item.assets[kind]` —— 那会产生一个谁也读不到的影子副本。 */
  let _assetSeq = 0;
  const newAssetId = () => 'as' + (Date.now().toString(36).slice(-5)) + (_assetSeq++).toString(36);
  /* 一条资产归一化：`kind` → `tpl`，名字缺省取模板名。
     **返回新对象**（不是引用）—— 库里与剧集是同一批数据的两份拷贝（toLibItem / toEpisodeChar），
     共用条目对象的话，在一边改名字或关联道具，另一边跟着变，而界面上看着是两份独立数据。 */
  const normAsset = (x, fbTpl) => {
    const tpl = x.tpl || x.kind || fbTpl || 'custom';
    return {
      id: x.id || newAssetId(),
      name: String(x.name || '').trim() || ASSET_KINDS[tpl] || SCENE_ASSET_KINDS[tpl] || tpl || '资产',
      tpl, src: x.src, note: x.note || '', propIds: (x.propIds || []).slice(),
    };
  };
  function assetsOf(item) {
    const a = item && item.assets;
    if (!a) return [];
    if (Array.isArray(a)) return a.filter(x => x && x.src).map(x => normAsset(x));
    /* 老字典 → 列表。只在读的时候现算，不改原对象：
       一条只读的查询顺手把用户的数据结构改掉，是很难查的一类副作用
       （保存时机一变，那次改写就跟着丢了）。 */
    /* id 必须稳定：以前拼了 newAssetId()，每次读都是新 id，setAssetName / removeAsset /
       setAssetProps 按 id 定位全部失效（点改名改的是下一次读才出现的另一张）。
       用字典键本身（对象键唯一且落盘前后不变）；落盘一次后就是列表里的同一枚 id。 */
    return Object.keys(a).filter(k => a[k]).map(k => normAsset({ id: k, kind: k, src: a[k] }));
  }
  function assetsSave(item, list) {
    item.assets = (list || []).filter(x => x && x.src).map(x => normAsset(x));
    return item.assets;
  }
  /* 界面上显示的名字 —— **唯一**的一份。两个入口：
     ① 存着的资产：`assetName(a)`
     ② 出图模板：`assetLabel(item, tpl)`（模板还没有变成资产之前的说法） */
  const assetName = a => (a && a.name) || '资产';
  /* 按 id 找一张（找不到返回 null，不抛 —— 界面上「这一张已经没了」就当没有这一格） */
  const assetById = (item, id) => assetsOf(item).find(x => x.id === id) || null;
  const assetsOfTpl = (item, tpl) => assetsOf(item).filter(x => x.tpl === tpl);
  function addAsset(item, o) {
    if (!o || !o.src) return null;
    const list = assetsOf(item).slice();
    const a = normAsset({ id: newAssetId(), name: o.name, tpl: o.tpl || o.kind, src: o.src, note: o.note, propIds: o.propIds });
    list.push(a);
    assetsSave(item, list);
    return a;
  }
  function removeAsset(item, id) {
    const list = assetsOf(item).filter(x => x.id !== id);
    assetsSave(item, list);
  }
  /* 改名字：界面上一个可就地改的输入框。空名字**不许存** ——
     空的那一张在列表里就是一个没有标签的缩略图，用户根本分不清哪张是哪张。 */
  function setAssetName(item, id, name) {
    const nm = String(name == null ? '' : name).trim();
    const list = assetsOf(item);
    const a = list.find(x => x.id === id);
    if (!a) return null;
    if (!nm) return a;                      /* 空名不改：留原来的，不把标签抹成空串 */
    a.name = nm.slice(0, 24);
    assetsSave(item, list);
    return a;
  }
  /* 关联道具：这一张图上带着哪几件（换衣服那张要连同那顶帽子一起发） */
  function setAssetProps(item, id, propIds) {
    const list = assetsOf(item);
    const a = list.find(x => x.id === id);
    if (!a) return null;
    a.propIds = (propIds || []).slice();
    assetsSave(item, list);
    return a;
  }
  /* 库 ↔ 剧 两边合并一份资产列表：按 **src** 去重（库里存的是 JSON，每次读写都是新对象，
     `new Set` 认引用不认内容，等于没去重），剧侧（add）覆盖库侧，**新出的排前面**。
     ⚠ 以前这里是 `Object.assign({}, base.assets, char.assets)` —— 那写法对**字典**成立，
        资产改成列表之后它会把数组摊成 `{"0":…,"1":…}`：不报错，但 `Array.isArray` 变 false，
        于是每一张图都变成「读不到」，界面上整格消失。 */
  function mergeAssetLists(baseList, addList, cap) {
    const seen = new Set(), out = [];
    for (const x of (addList || []).concat(baseList || [])) {
      if (!x || !x.src || seen.has(x.src)) continue;
      seen.add(x.src);
      /* 归一化走 `normAsset`（它接受 `kind` 也接受 `tpl`）——这里手搓一份字段清单的话，
         漏掉 `name` 的迁移就会把用户改过的名字退回模板名。 */
      out.push(normAsset({ id: x.id, name: x.name, tpl: x.tpl || x.kind, src: x.src, note: x.note, propIds: x.propIds }));
    }
    const n = cap || FACE_CAP * 4;
    return out.length > n ? out.slice(0, n) : out;
  }
  /* 「出图模板」的标签（ASSET_KINDS / SCENE_ASSET_KINDS）。
     ⚠ 它**不是**存着的资产在界面上显示的名字 —— 那个走 `assetName(a)`。
       以前两者是一回事（界面上按类别分栏），现在资产有了自己的名字，
       再拿模板名去显示就会把用户起的名盖掉。 */
  function assetLabel(item, tpl) {
    /* 道具没有资产子项，它那张图就是它自己：这里返回空串而不是硬套角色那套标签
       （「道具的道具」这种话说出来没法看）。界面上道具那一栏本来就不画这一块。 */
    if (isPropItem(item)) return '';
    const t = isSceneItem(item) ? SCENE_ASSET_KINDS : ASSET_KINDS;
    return t[tpl] || ASSET_KINDS[tpl] || tpl || '';
  }
  /* 「点『AI 出』时能给哪几个模板」—— **只有这一份判据**，两页都读它。
     这不是资产的分类，是**出图时的选项**；存下来的资产是扁平的、名字自己起。
     道具与场景返回空数组：它们只有自己那一张图，没有资产子项。 */
  function assetTplsOf(item) {
    if (!item || isPropItem(item) || isSceneItem(item)) return [];
    return Object.keys(ASSET_KINDS);
  }
  /* 场景「时段」那一列的选项。时间基准只有 `TIME_OFS` 一份，但**存着的值未必在里面**：
     AI 会写「傍晚」「凌晨」，素材库里那条也可能是人自己敲的。选项里没有它时整个 select
     一项 selected 都没有 → 浏览器默认显示第一项「深夜」，于是下拉写着深夜、
     提示词里却是那个真时段（「每个 `<select>` 都得有兜底项」）。
     所以：不在表里的值**照实列出来并选中**，既不骗人，也让用户能直接改回表里的档。
     以前这一段只长在拍短剧页里，素材库页要画同一个下拉就只能再抄一份。 */
  function timeOptsHTML(item) {
    const list = (TIME_OFS || []).slice();
    const cur0 = String((item && item.time) || '深夜');
    if (cur0 && !list.some(t => t.id === cur0)) list.push({ id: cur0, label: cur0 });
    return list.map(t => `<option value="${esc(t.id)}"${t.id === cur0 ? ' selected' : ''}>${esc(t.label)}</option>`).join('');
  }
  /* 声波条：一串高低不同的竖杠，纯装饰（不假装是真实波形） */
  const WAVE = (() => { let s = ''; for (let i = 0; i < 22; i++) { const h = 25 + ((i * 37) % 70); s += '<i style="height:' + h + '%"></i>'; } return s; })();
  /* 「这一条身上有哪几张角色资产」一句话 —— 现在报的是**用户自己起的名字**。
     一张都没有时返回**空串**（那一行整个不出现），而不是「还没画」：
     资产是**自己加**的（任意种类、不限张数），系统不再认定「缺哪几类」，
     说「还没画」是在报一件根本不存在的事 —— 界面上看着像欠了债，实际一行就能跳过。 */
  function assetNames(c) {
    const list = assetsOf(c);
    return list.length ? list.map(a => esc(assetName(a))).join('、') : '';
  }
  function voiceName(REG, opts, id, mode) { const v = voices(REG, opts, mode).find(x => x.id === id); return v ? v.name : (id || ''); }
  /* 音色：真从注册表取（平台 preset 音色就那几个，不编名），
     没配语音平台时明说「设置页配好语音接口才有音色」，不摆三个假的「声音 1/2/3」。 */
  function voiceChips(REG, opts, c) {
    const vs = voices(REG, opts, c && c.voiceMode);
    if (!vs.length) return '<span class="hint">这个语音型号没有可选的预设音色</span>';
    /* 角色身上那个 id 可能是**别家的**（换了语音型号、或从素材库拉进来的）：
       配音时会退回这个型号的第一个音色，但这件事必须当场说出来，不能让人以为还在用自己挑的那个。 */
    const v = voiceOf(REG, { opts: opts }, c);
    return (v.stale ? `<span class="ui-tag is-warn">存的「${esc(v.saved)}」不是这个型号的声音，这次按「${esc((v.list[0] || {}).name || '')}」念</span>` : '')
      + vs.slice(0, 6).map(x => `<button type="button" class="chip${c.voice === x.id ? ' on' : ''}" data-act="voice" data-vid="${esc(x.id)}"
        title="${esc([x.name, x.lang, x.gender].filter(Boolean).join(' · '))}">${esc(x.name)}</button>`).join('')
      + (vs.length > 6 ? `<span class="hint">共 ${vs.length} 个</span>` : '');
  }
  /* 「这一位用哪种方式定声音」那一排：只列**这一家真有型号**的方式（ttsWays 现算），
     只有一种时整排不出现（摆一个只有一项的开关等于骗人点一下）。
     AI 定过音色（voiceBy='ai'）也在这一行说一声，人可以直接改。 */
  function voiceWaySeg(REG, opts, c) {
    const ways = ttsWays(REG, opts);
    if (!ways.ok) return '';
    const list = [];
    if (ways.preset.length) list.push({ id: 'preset', label: '预设音色' });
    if (ways.design) list.push({ id: 'design', label: '写声音描述' });
    if (ways.clone) list.push({ id: 'clone', label: '复刻参考音频' });
    if (list.length < 2) return '';
    const cur = (c && c.voiceMode) || voiceWay(c, REG, opts).mode;
    return '<span class="ui-seg" role="group" aria-label="这一位的声音怎么定">' + list.map(x =>
      `<button type="button" class="${x.id === cur ? 'on' : ''}" data-act="voiceway" data-way="${esc(x.id)}"
        title="${x.id === cur ? '这位现在用：' + x.label : '改成：' + x.label}">${x.label}</button>`).join('') + '</span>';
  }
  /* 声音那一块按**这一位角色自己**的定音色方式渲染（voiceWay → 注册表声明的 ttsMode，
     AI 定过音色之后每位角色可能各不相同）：
       preset → 一排预设音色胶囊
       design → 一个「声音描述」输入框（这个型号压根没有预设音色）
       clone  → 上传一段参考音频做音色复刻
       none   → 说清还没配语音接口
     以前整集只问一次「当前型号是哪一种」：AI 把小雅定成复刻、旁白定成预设时，
     卡片上摆的控件与真正发出去的对不上。 */
  function voiceBoxHTML(REG, opts, c) {
    const w = voiceWay(c, REG, opts);
    const vm = w.mode;
    if (vm === 'none') return '<span class="hint">还没配语音接口：到设置页填一个语音平台的密钥</span>';
    const mn = esc((w.model || {}).name || '这个型号');
    /* 要的方式这一家没有型号：界面必须说「其实这次按 X 念」，不能继续显示复刻上传框 */
    const fb = w.fellback ? `<span class="ui-tag is-warn">这位想用「${esc(WAY_LABEL[w.want] || w.want)}」，这个平台没有对应型号，现在按「${esc(WAY_LABEL[vm])}」出声</span>` : '';
    /* 「用素材库里的另一位」这两条（用户要求：「使用素材进行描述或克隆」）：
       · description 档 —— 拿别人写好的**音色描述**填进这一格（不另造一段）；
       · clone 档 —— 拿别人挂着的**参考音频**当这一位的嗓子。
       候选名单只有 `libVoiceEntries` 那一份（页面与选择器都读它），这里不另列。
       库里没有可拿的就不摆那颗按钮（摆一颗点了没反应的更糟）。 */
    const libNotes = vm === 'design' ? libVoiceEntries('note') : [];
    const libAudios = vm === 'clone' ? libVoiceEntries('audio') : [];
    const takeNote = libNotes.length
      ? `<button type="button" class="ghost" data-act="vnotepick" title="从素材库挑一位">${ic('users', 12)} 用素材的音色描述</button>` : '';
    const takeAudio = libAudios.length
      ? `<button type="button" class="ghost mini" data-act="vaudiopick" title="从素材库挑一位">${ic('users', 12)} 用素材的声音克隆</button>` : '';
    if (vm === 'design') return fb + '<input class="ui-inp ui-in" data-act="voicenote" placeholder="描述这个人的声音：男/女、年纪、清亮还是沙哑、语速快慢、情绪底子" '
      + 'value="' + esc(c.voiceNote || '') + '">'
      + `<span class="hint">「${mn}」按这段描述出声${(c.voiceBy === 'ai' && String(c.voiceNote || '').trim()) ? '（AI 按人设写的）' : ''}`
      /* 说清它会跟着这一位走（用户要求「同一个角色下次用之前的音色提示词」）：
         描述随角色进素材库、拉进下一集时一起带过去，所以同一个人不用每集重写一遍。 */
      + '。这段描述随这一位进素材库，下一集也带过去</span>'
      + takeNote;
    if (vm === 'clone') return fb + (c.refAudio
        ? `<span class="ui-tag is-ok">参考音频：${esc(String(c.refAudioName || '已挂的那一段').slice(0, 18))}</span>`
        : '<span class="hint">还没有参考音频：这一段要 3~10 秒干净的人声</span>')
      + `<button type="button" class="ghost mini" data-act="refaudio">${c.refAudio ? '换一段' : ic('upload', 12) + ' 上传参考音频'}</button>`
      + (c.refAudio ? '<button type="button" class="ui-linkbtn" data-act="refclear">去掉</button>' : '')
      + takeAudio;
    return fb + '<span class="ui-voice-list">' + voiceChips(REG, opts, c) + '</span>';
  }
  const WAY_LABEL = { preset: '预设音色', design: '声音描述', clone: '参考音频复刻' };
  const wayLabel = m => WAY_LABEL[m] || m || '';
  /* 占位那一格：转圈 + 一句「这一项正在生成，好了会自动出现」。
     要换行就写 \n，逐段转义后再拼 <br> —— 占位文字里会混进角色名，整句当 HTML 直拼就是一条 XSS。
     `cls` 只换外形：默认是行内那一颗小胶囊（候选排里用），传 'fill' 就是铺满一个格子
     （那些深色缩略槽）。标记与转义只有这一份，页面各自再写一份就会漏转义。 */
  function waitHTML(t, cls) {
    return '<span class="ui-wait' + (cls ? ' ' + cls : '') + '"><i></i>'
      + String(t).split('\n').map(x => esc(x)).join('<br>') + '</span>';
  }
  /* 图片候选那一排（预览图的 faces / 某类设定图的 assetCands[kind] 共用这一段）：
     选中的那张标 on，其余给一个「用这一张」。动作名由页面传（o.act / o.zoom），两页用同一套名字：
     useface / useacand / zoom —— 因为「换完这张要不要重拍」是页面自己的事，标记只有一份。
     `o.extra` 是这一格要多带的属性（例如设定图的 data-kind="three"），`o.tail` 是接在行尾的标记
     （那颗「一次出 N 张」的按钮）—— 带 tail 时哪怕一张候选还没有也要把这一排行画出来，
     否则「还没有候选」和「连出候选的入口都没有」在界面上长成同一个样子。 */
  /* 从候选排里删掉一张 —— **只有这一份**（素材库页的角色 / 场景 / 道具卡共用）。
     为什么要有：攒了一排不满意的候选，原来只能「用这一张」或整个重出，
     挑剩下来的永远留在那儿 —— 而「出4 张里3 张不要」是最常见的结局。
     `pick` 是「这一类的候选放在哪个字段」：`faces`（角色/场景/道具的预览图）
     或机位构图那种别的字段；`got/set` 是读写那个「正在用的」字段（`face` / `img`）。
     删掉正在用的那一张时**顺位递补**成第一张，而不是把这一类清空 ——
     清空的话用户会发现「我删了一张预览图，整张卡的脸也没了」。 */
  function dropFaceCand(item, src, io2) {
    const a2 = io2 || {};
    const before = (item.faces || []).slice();
    const next = before.filter(x => x && x.src !== src);
    if (next.length === before.length) return { ok: false, why: '这一张已经不在了' };
    item.faces = next;
    if (a2.got && a2.got(item) === src) {
      /* 正在用的那张被删了：顺位递补（原来那张位置上的下一张；没有了就空）。 */
      const idx = before.findIndex(x => x && x.src === src);
      const fill = next[idx] || next[0] || null;
      if (a2.set) a2.set(item, fill ? fill.src : '');
    }
    return { ok: true, left: next.length };
  }

  function picCandsHTML(list, cur, o) {
    o = o || {};
    const arr = (Array.isArray(list) ? list : []).filter(x => x && x.src);
    if (!arr.length && !o.tail) return '';
    const nm = o.name || '';
    /* 动作挂在哪个属性上：**两页的派发方式不同** —— 角色 / 场景 / 道具卡（`bindCastCard`）
       与素材库页按 `data-act` 派发，右栏（`bindSideCtl`）按 `data-a`。
       写死 `data-act` 时，机位候选那一排（摆在右栏里）点「用这一张」什么都不会发生 ——
       那一列只认 `data-a`。所以这里让调用方说一声，两边各自接上。 */
    const A = o.attr || 'data-act';
    return '<div class="ui-cands"><span class="lab">' + esc(o.label || '候选') + '</span>'
      + arr.map((x, i) => {
        const on = cur && x.src === cur;
        const label = esc(String(x.name || ('第 ' + (i + 1) + ' 张')));
        return '<span class="ui-cand' + (on ? ' on' : '') + '">'
          + '<img src="' + esc(Api.mediaSrc(x.src)) + '" ' + A + '="' + esc(o.zoom || 'zoom') + '"'
          + ' data-src="' + esc(x.src) + '" data-name="' + esc((nm ? nm + ' · ' : '') + label) + '" alt="">'
          + '<span class="t">' + label + '</span>'
          + '<button type="button" class="ui-linkbtn" ' + A + '="' + esc(o.act || '') + '" data-src="' + esc(x.src) + '"'
          + (o.extra || '') + (on ? ' disabled' : '') + '>' + (on ? '在用' : '用这一张') + '</button>'
          /* 删掉这一张候选（`o.del` 由调用方给动作名）：攒了一排不满意的，得能一张张清掉 ——
             以前只能「用这一张」或整个重出，挑剩下的永远留在那儿。 */
          + (o.del ? '<button type="button" class="ui-linkbtn danger" ' + A + '="' + esc(o.del) + '" data-src="' + esc(x.src) + '"'
            + (o.extra || '') + '>删掉</button>' : '')
          + '</span>';
      }).join('') + (o.tail || '') + '</div>';
  }
  /* 声音候选那一排：一次合成几条试听、挑一条当这一位的声音。
     「用这一条」那颗按钮**只在预设音色那一位出现** —— 描述 / 复刻那一位挑哪条都不改变
     以后拍出来的声音，摆一颗能点、点了什么都不换的按钮比不摆更糟（见 Pipe.voiceCap 的 pickable）。
     「拿这条去克隆」是**另一件事**（用户要求）：把这一条**已经存下来的音频**挂成这一位的
     参考音频、方式切到复刻 —— 于是这一位以后（包括下一集）都按这段声音念，
     而不是每次重新按描述生成一遍（那一次生成出来的声音每次都不一样）。
     判据 `ttsWays(...).clone`：这一家没有复刻型号时**不摆**那颗按钮 ——
     点了会静默退回描述/预设，界面上却写着「克隆」，那是骗人。 */
  function voiceCandsHTML(REG, opts, c, o) {
    o = o || {};
    const cap = voiceCap(REG, opts, c);
    const all = (c && c.voiceCands) || [];
    const list = all.filter(x => x && x.src);
    /* 没出来的那几条**要报出来**，不能整个滤掉：出 3 条挂 2 条时界面上只剩 1 条能播，
       用户以为只出了 1 条 —— 于是反复点「一次出 3 条」，一次又一次地花 Synthesize 的钱。
       voiceCands 已经把失败原因记在 rec.err 上，这里把它摆出来（与图片候选排的失败显示对齐）。 */
    const failed = all.filter(x => x && !x.src && x.err);
    /* **有理由要说的时候不许整块藏起来**。
       以前这一行是 `cap.mode === 'none' || (!list.length && !failed.length && !(cap.n > 1))`，
       于是「这一位还没写声音描述」这类新的守卫（cap.n=0 + cap.why 有话）会让整块直接返回空串 ——
       按钮没了、原因也跟着没了，界面上一点痕迹都不留：那正是「按了没反应」的另一种样子。
       现在只要 `cap.why` 有话就把这一块画出来（按钮仍然不摆，理由写在下面）。
       顺带把「还没配语音接口」也纳进来：以前它在候选区一个字都不说。 */
    if (!list.length && !failed.length && !(cap.n > 1) && !cap.why) return '';
    /* 正在出的那几条要有格子（`o.waiting` 是页面那一轮现在的文案）：
       只有底栏一句忙碌文字，界面这里看着就像「出了 0 条」或者「卡住了」。
       那颗「一次出几条」的按钮也留着（禁用）：整排只剩一个转圈，看着就像入口没了。 */
    if (o.waiting) {
      return '<div class="ui-cands"><span class="lab">声音候选</span>' + waitHTML(o.waiting)
        + (cap.n > 1 ? '<button type="button" class="ghost mini" data-act="vgen" data-n="' + cap.n + '" disabled>一次出 ' + cap.n + ' 条试听</button>' : '')
        + '</div>';
    }
    const canClone = !!ttsWays(REG, opts).clone;
    const rows = list.map(x => {
      const on = cap.pickable && x.voice && x.voice === c.voice;
      const nm = String(x.name || voiceName(REG, opts, x.voice, x.mode) || wayLabel(x.mode)).slice(0, 18);
      const cloned = !!(c.refAudio && c.refAudio === x.src);
      return '<span class="ui-cand' + (on ? ' on' : '') + '">'
        + '<button type="button" class="ui-linkbtn" data-act="vplay" data-src="' + esc(x.src) + '"'
        + ' title="播本机存着的这一段">' + ic('play', 11) + '</button>'
        + '<span class="t">' + esc(nm) + (x.dur ? ' · ' + x.dur + 's' : '') + '</span>'
        + (cap.pickable ? '<button type="button" class="ui-linkbtn" data-act="vuse" data-vid="' + esc(x.voice || '')
          + '" data-vname="' + esc(nm) + '"' + (on ? ' disabled' : '') + '>' + (on ? '在用' : '用这一条') + '</button>' : '')
        + (canClone ? '<button type="button" class="ui-linkbtn" data-act="vclone" data-src="' + esc(x.src) + '"'
          + ' data-name="' + esc(nm) + '"' + (cloned ? ' disabled' : '')
          + ' title="挂成这一位的参考音频">' + (cloned ? '正在用它' : '拿这条去克隆') + '</button>' : '')
        + '</span>';
    }).join('');
    const gen = cap.n > 1 ? '<button type="button" class="ghost mini" data-act="vgen" data-n="' + cap.n + '">一次出 ' + cap.n + ' 条试听</button>' : '';
    const why = cap.why ? '<span class="hint">' + esc(cap.why) + '</span>' : '';
    const bad = failed.length
      ? '<span class="hint err">有 ' + failed.length + ' 条没出来：' + esc(failed.map(x => x.err).join('；').slice(0, 160)) + '</span>' : '';
    const note = (!cap.pickable && list.length)
      ? '<span class="hint">这几条是同一种声音'
        + (canClone ? '；想固定一条按「拿这条去克隆」' : '') + '</span>' : '';
    return '<div class="ui-cands"><span class="lab">声音候选</span>' + rows + bad + gen + why + note + '</div>';
  }
  /* 试听圆钮 + 声波 + 方式选择 + 声音控件 + 声音候选那一排
     （两页同一段标记，样式在 ui.css 的 .ui-vrow / .ui-voice / .ui-cands；
      `o.waiting` 透给候选那一排，正在合成时格子要有占位） */
  /* 「这一条会不会说话」——**只有这一份判据**，两页都读它。
     2026-10 有了道具之后，「哪几类有声音」变成一个会漏的判断：写成
     `!isSceneItem(c) ? … : ''` 那种二元判断，道具会落到「有声音」那一支，
     于是道具卡上摆出一整块音色胶囊与试听按钮 —— 点下去 TTS 那边收到一个「角色名」
     当台词念出来。改判据的地方越多，越要把它收在一处。 */
  function isVoiced(item) { return !!item && !isSceneItem(item) && !isPropItem(item); }
  function voiceRowHTML(REG, opts, c, o) {
    /* 场景与道具不出这一块（它们不出声）：返回空串而不是在页面里各自 if 一次 ——
       少一处判断就少一处「这一页忘了改」。 */
    if (!isVoiced(c)) return '';
    return '<div class="ui-vrow"><div class="ui-voice"><button type="button" class="play" data-act="play" title="试听（会真的合成一小段）">' + ic('play', 12) + '</button>'
      + '<div class="wv">' + WAVE + '</div>' + voiceBoxHTML(REG, opts, c) + '</div>'
      + voiceWaySeg(REG, opts, c)
      /* 两条留痕：定成了说一句「AI 按人设定的」（人可以直接改），没定成写清**为什么** ——
         不写的话「自动定音色」失败在界面上就是无声消失，用户到第 4 步才发现没人说话。 */
      + (c.voiceAuto ? '<div class="hint">画完角色时 AI 按人设定成了这个声音：' + esc(String(c.voiceAuto).slice(0, 40))
          + '</div>' : '')
      + (c.voiceErr ? '<div class="ui-note err">没定成声音：' + esc(String(c.voiceErr).slice(0, 160))
          + '<button type="button" class="ui-linkbtn" data-act="revoice">再让 AI 定一次</button></div>' : '')
      + voiceCandsHTML(REG, opts, c, o) + '</div>';
  }
  /* 「这一位身上有没有声音」的一枚状态芯片（素材库列表与详情都要用） */
  function voiceTag(c) {
    if (!isVoiced(c)) return '';
    const way = (c && c.voiceMode) && WAY_LABEL[c.voiceMode] ? WAY_LABEL[c.voiceMode] : '';
    const who = c && c.voiceBy === 'ai' ? 'AI 定' : (way || '');
    const tag = who ? who + ' · ' : '';
    return c.refAudio
      ? `<span class="ui-tag is-ok">${tag}参考音频 · ${esc(String(c.refAudioName || '已存的那一段').slice(0, 12))}</span>`
      : (c.voice
        ? `<span class="ui-tag">${tag}音色 · ${esc(String(c.voiceName || c.voice).slice(0, 14))}</span>`
        : (String(c.voiceNote || '').trim()
          ? `<span class="ui-tag">${tag}声音描述 · ${esc(c.voiceNote.trim().slice(0, 14))}</span>`
          : '<span class="ui-tag is-warn">还没有声音</span>'));
  }
  /* 参考音频「能收哪些」：类型 / 单个大小都现读**复刻那个型号**的能力声明（不是界面上当前选中的
     那个预设型号 —— 它压根没有 reference_audio 这一槽，规则会算成空）。 */
  function refAudioRule(REG, opts) {
    const hit = ttsOf(REG, opts, 'clone') || {};
    const rule = (window.Capabilities && Capabilities.rule && hit.model)
      ? Capabilities.rule(hit.model, 'reference_audio') : { max: 1, accept: '', maxBytes: 0 };
    const types = (window.Capabilities && Capabilities.slotTypes && hit.model)
      ? Capabilities.slotTypes(hit.model, 'reference_audio') : ['音频', '音乐'];
    return { types: types, rule: Object.assign({}, rule, { max: 1 }), upload: rule.accept ? { accept: rule.accept } : undefined,
      model: hit.model || null, can: ttsModeOf(hit.model) === 'clone' };
  }
  /* 「能不能试听 / 够不够开拍条件」按**这一位自己**的方式判（以前整集问一次当前型号，
     AI 把不同角色定成不同方式后就会说错话）。返回带 mode，前置条件那一栏据此分组。 */
  function voiceReady(REG, opts, c) {
    const w = voiceWay(c, REG, opts);
    const vm = w.mode;
    if (vm === 'none') return { ok: false, mode: 'none', why: '还没配语音接口：到设置页填一个语音平台的密钥' };
    if (vm === 'clone') return c.refAudio ? { ok: true, mode: vm } : { ok: false, mode: vm, why: '要有参考音频：先「上传参考音频」（3~10 秒干净人声）' };
    if (vm === 'design') return String(c.voiceNote || '').trim()
      ? { ok: true, mode: vm } : { ok: false, mode: vm, why: '先写一句声音描述（男/女、年纪、清亮还是沙哑）' };
    const vs = voices(REG, opts, vm);
    if (c.voice) return { ok: true, mode: vm };
    return vs.length ? { ok: false, mode: vm, why: '先在下面挑一个音色' } : { ok: false, mode: vm, why: '这个型号没有可选的预设音色' };
  }
  /* 试听这一整段流程素材库页要用，包括那三个容易写漏的点：
     ① 先按型号判「缺什么」，② 会真的花钱所以先 Confirm 一句，③ opts 一定传下去 ——
     不传就退回「注册表里第一个语音型号」，于是试听的是 A、拍出来是 B。
     返回值而不是抛错：{ why } 缺条件、{ cancelled } 用户自己关掉、{ label } 真放出来了。 */
  let previewAud = null;
  /* 当前试听那个 blob 地址。每点一次试听就多一个 blob URL，显式 revoke 才回收，
     换一条时把上一条收掉。
     注意顺序：先 revoke **旧**的，再 new Audio(新 url) —— 反了会让刚拿到的地址变死链。 */
  let previewAudUrl = '';
  function dropPreviewUrl() {
    if (!previewAudUrl) return;
    try { URL.revokeObjectURL(previewAudUrl); } catch (e) { /* blob 忘了释放也会被浏览器回收，不影响试听 */ }
    previewAudUrl = '';
  }
  async function preview(REG, opts, c, o) {
    const stage = (o && o.onStage) || function () {};
    if (previewAud) { try { previewAud.pause(); } catch (e) { /* 本来就停着就没有需要停的 */ } }
    previewAud = null;
    dropPreviewUrl();
    const rdy = voiceReady(REG, opts, c);
    if (!rdy.ok) return { why: rdy.why };
    /* 试听不再先弹一层模态问「会合成一小段」（2026-10 依用户要求去掉弹窗）：
       合成一小段本身就在按钮下方就地显示进度（onStage），结果直接放音，
       按错了关掉播放器就完事，比一层拦截弹窗更贴合「就地试听」。 */
    stage('正在合成「' + ((c && c.name) || '') + '」的试听…');
    try {
      /* 刻意**不传 c.voice**：previewVoice 里 `voiceId || voiceOf(...)` 会让存下来的那个 id 短路掉校验，
         于是「存的 X 不是这个型号的声音」（界面已经挂了黄标）时，试听放的是 X、拍出来的是 Y ——
         正是这里注释声称已避免的「试听听着是 A、拍出来是 B」。传 null 让它自己走 voiceOf。 */
      const url = await previewVoice(REG, c, null, opts);
      previewAudUrl = url;
      previewAud = new Audio(url);
      previewAud.play().catch(() => { if (window.Toast) Toast.err('浏览器拦了自动播放，点一下再放'); });
      const vm = voiceWay(c, REG, opts).mode;
      return { label: vm === 'clone' ? '参考音频复刻' : vm === 'design' ? ((c.voiceNote || '按描述出声').slice(0, 20)) : voiceName(REG, opts, c.voice, vm), mode: vm };
    } finally { stage(''); }
  }
  /* 播**本机已经存着**的那一段（候选试听、也播身上挂着的那条参考音频）：不再合成、不再花一次，所以不问那一句。
     和 preview 共用同一个 previewAud —— 两条候选各放各的就会叠成一团噪音。
     地址从 `refAudioSrc` 现算（键与地址两种存法都认，见上面那一段）：以前这里直接 `Api.mediaSrc(src)`，
     于是 IndexedDB 那个短键被当相对路径去 fetch，素材库页点「试听她自己的那段」只回一句失败。 */
  async function playAsset(src) {
    if (!src) return { why: '这一段不在了，重新出一次候选' };
    if (previewAud) { try { previewAud.pause(); } catch (e) { /* 本来就停着就没有需要停的 */ } previewAud = null; }
    dropPreviewUrl();                                  // 换成资产地址了，上一条试听的 blob 地址收掉
    const u = await refAudioSrc(src);
    if (!u) return { why: refAudioMiss() };
    const a = new Audio(u);
    previewAud = a;
    try { await a.play(); } catch (e) { return { why: '浏览器没让自动播放：' + errText(e) }; }
    return { ok: true };
  }

  /* 下载的文件名不在这里洗：判据全站只有 `ui-pure.js` 的 `fileSafe` 一份。
     这一族以前有三份换法（这里换下划线、页面那两处换连字符、assetlib 那份直接删字符），
     而「第 1 段第 2 次」这类名字全靠长度与分隔对得上，换法不一致下载目录里就认不出是哪一集。 */

  /* 素材改名回填的**唯一改写规则**（纯函数）：把工程里所有镜头对这一条的引用刷成新名 ——
     ① 每条候选 prompt 正文的 `@旧名` token；② refMeta 里 id 对得上的 label
     （老工程没 id 的按 label 认一次）—— 每条候选各带一份 refMeta，镜头级那份只在
     还没被导演台转过形状的旧工程里，一并认。
     refMeta.id 一个字不动 —— 身份与名字分开，引用不断。
     token 边界：`@旧名` 后面是 `·`（`@小雅·三视图` 那种资产 token）只换名字段；后面紧跟别的
     名字字符（`@小雅雅` 是另一位）不动。边界字符集与 loadRefUse 认名字的那一套一致，但 `·`
     在这里是名字边界（它后面的「三视图」是资产名，不是名字的一部分）。
     返回改动过的**镜数**（一镜里多处只算一处，与 loadRefUse 数引用的口径一致）。
     只改传进来的这份 projects，不碰盘、不弹窗 —— 落盘归调用方（导演台在场走 scheduleSaveQuiet，
     不在场走 Kv + 镜像）。 */
  return { ASSET_KINDS, SCENE_ASSET_KINDS, _assetSeq, newAssetId, normAsset, assetsOf, assetsSave, assetName, assetById, assetsOfTpl, addAsset, removeAsset, setAssetName, setAssetProps, mergeAssetLists, assetLabel, assetTplsOf, timeOptsHTML, WAVE, assetNames, voiceName, voiceChips, voiceWaySeg, voiceBoxHTML, WAY_LABEL, wayLabel, waitHTML, dropFaceCand, picCandsHTML, voiceCandsHTML, isVoiced, voiceRowHTML, voiceTag, refAudioRule, voiceReady, previewAud, previewAudUrl, dropPreviewUrl, preview, playAsset };
}
