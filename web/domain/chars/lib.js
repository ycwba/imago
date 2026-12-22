/* 素材库 · Lib 素材库接口（读 / 写 / 新建表单），门面装配见 ../chars.js。 */
export function createCharsLib(S) {
  const { FACE_CAP, LIB_API, LIB_KINDS, LIB_STOP, SEARCH_FIELDS, TIME_OFS, VOICE_CAND_CAP, hayOf, kindF, libBroken, libKindOf, listLib, mergeCands, newChar, newProp, newScene, nowTs, nz, readStoredGroups, uid, voiceKey, voiceOnlyOf, writeLib, writeStoredGroups } = S;
  const Lib = {
    /* 接口清单（自描述）：`Chars.Lib.API` 或 `Chars.Lib.api()`。
       加了新接口就往那张表里加一行 —— 它是给人看的，也是给新代码找路的。 */
    API: LIB_API,
    api() { return LIB_API.slice(); },
    /* 搜索的字段表与那份「拼成一串」的文本：页面与助手都读这一处（见上面 SEARCH_FIELDS） */
    SEARCH_FIELDS,
    hayOf(c) { return hayOf(c, true); },
    list() { return listLib(); },
    /* 这一份读得出来吗（'' = 没问题）。页面在**任何**写入之前不需要问，因为 save / remove 自己会拒；
       要主动在界面上摆一句「这一页现在存不进去」时才用它。 */
    broken: libBroken,
    /* 取走最近一次素材库写入失败的原因（取完即清，避免下一次成功写入还带着旧账）。 */
    writeError() { const e = S.libWriteErr; S.libWriteErr = ''; return e; },
    /* 库里只有「素材」这一种东西了：2026-10 之前这里还挂着 inEpisode / episodePool / pullInto
       那一族（「把这一条拉进某一集」），拍短剧页删除后连同唯一调用方一起去掉了。 */
    save(char, o) {
      const broken = libBroken();
      if (broken) { S.libWriteErr = broken + LIB_STOP; return { ok: false, why: S.libWriteErr, item: char }; }
      const xs = Lib.list();
      /* 同名 = 同一个人（与 pullInto 的合并规则同一套）：以前只按 id 认，
         「阿May 存了、改名再存、另一集又存一个阿May」会在库里越攒越多，
         而「加入这一集」到底进哪一位就没人说得清了。 */
      const byId = xs.findIndex(x => x && x.id === char.id);
      /* 同名合并还要**同类型**：库里可以有一个叫「天台」的角色和一个叫「天台」的场景，
         只看名字会把场景存成角色（或反过来），于是类型悄悄变了。 */
      const byName = byId < 0 ? xs.findIndex(x => x && x.name && x.name === char.name && libKindOf(x) === libKindOf(char)) : -1;
      const merge = byId >= 0 ? xs[byId] : byName >= 0 ? xs[byName] : null;
      /* 以库为底、剧侧只覆盖**非空**字段 —— 否则用户在库里手改的脸/音色会被
         「存进素材库」无声覆盖（库 → 剧 → 库 往返一圈，手改全丢）。
         但素材库页**就地编辑那一条**时必须照实写（`{exact:true}`）：
         在那里把分组清空、把描述删干净就是真的要清空，否则「改了没反应」。 */
      const ex = !!(o && o.exact);
      /* 空白一律落成 ''，不能留 undefined：`Store.write` 是 JSON 存盘，undefined 的键会被丢掉，
         于是读回来的那条**根本没有这个字段** —— 任何「这个键在不在」的判断（`libKindOf` 以前那套
         按形状猜类型）都会跟着翻；也让「这条素材有没有外貌」在库里/剧里两种答案。 */
      const keep = (v, b) => { const r = ex ? (v == null ? '' : v) : nz(v, b); return r == null ? '' : r; };
      const base = merge || {};
      const c = Object.assign({}, base, {
        id: base.id || uid('c'),
        savedAt: nowTs(),
        /* 名字与类型必须一起拷：这两个字段以前不在拷贝清单里，于是**第一次入库**
           （base 是空的）就丢了名字 —— 素材库页里建的角色显示成「(无名)」，
           而「同名 = 同一个人」的合并判据也跟着失效（name 为空时 byName 永远找不到）。 */
        name: String(char.name || base.name || '新角色').trim().slice(0, 20),
        /* 类型只有「角色 / 场景」两种：库里存过 narrator 的（旧的旁白类型）归成角色 + voiceOnly，
           拉进某一集时再还原。场景条目沿用 look / face 两个字段名（desc / img 在这里换掉）。 */
        kind: libKindOf(char),
        voiceOnly: ex ? voiceOnlyOf(char) : (voiceOnlyOf(char) || base.voiceOnly === true),
        group: String(keep(char.group, base.group) || '').trim().slice(0, 20),
        look: keep(char.look || char.desc, base.look),        // 角色=外貌 / 场景=场景描述
        face: keep(char.face || char.img, base.face),         // 预览图（两种类型都有）
        anchor: keep(char.anchor, base.anchor),               // 身份锚点（空 = 跟随预览图）
        time: char.time || base.time || '',                   // 场景的光线时段
        bio: keep(char.bio, base.bio),
        voice: keep(char.voice, base.voice),
        voiceName: keep(char.voiceName, base.voiceName),
        voiceNote: keep(char.voiceNote, base.voiceNote),
        /* 「这一位用哪种方式定声音」也要入库：库里的小雅是复刻（带参考音频），
           拉进下一集时如果只拷了 mode 而没拷 refAudio，配音仍会按界面上选中的那个预设型号走 ——
           参考音频白存了。 */
        voiceMode: keep(char.voiceMode, base.voiceMode),
        /* 「这一位的声音是 AI 定的」那个标记也在拷贝清单里：以前只拷了 voice / voiceNote 而没拷 voiceBy，
           于是存进库、再拉回界面就看不出哪位是 AI 定的（那条「AI 定 ·」的标签整排消失）。 */
        voiceBy: keep(char.voiceBy, base.voiceBy),
        refAudio: keep(char.refAudio, base.refAudio),
        refAudioId: keep(char.refAudioId, base.refAudioId),
        refAudioName: keep(char.refAudioName, base.refAudioName),
        // faces 和 assets 需要特殊处理：数组和对象要合并而非简单覆盖
        /* 去重要按 **src** 比：库里存的是 JSON，每次读写都是新对象，
           `new Set([...a, ...b])` 认引用不认内容，等于没去重 —— 往返几轮就攒出一排一样的脸，
           而「认角色」那一排候选格全是重复图。上限和画脸那边一致。
           **新出的那一批排前面**：以前是 base 在前，库里的 4 张一攒满，重画出来的那几张
           就被上限裁掉 —— 表现是「明明重画了、界面上还是原来那四张」。 */
        faces: mergeCands(char.faces, base.faces, FACE_CAP),
        /* 资产是**列表**了，不能再 `Object.assign({}, …)`（那会把数组摊成 {"0":…}，
           不报错但每张图都读不到、界面上整格消失）。走 assetsOf + mergeAssetLists：
           老字典会在 assetsOf 里现算成列表，两边形状不同也能合。 */
        assets: S.mergeAssetLists(S.assetsOf({ assets: base.assets || {} }), S.assetsOf({ assets: char.assets || {} })),
        /* 设定图的其余候选也必须进拷贝清单：不在拷贝清单里就等于「一次出 4 张」只有一张落进库，
           刷新后那几备选全消失（字段拷贝漏字段那一类的坑）。按 kind 各并一组、按 src 去重。 */
        assetCands: (() => {
          const out = Object.assign({}, base.assetCands || {});
          const src = char.assetCands || {};
          for (const k of Object.keys(src)) out[k] = mergeCands(src[k], out[k], FACE_CAP);
          return out;
        })(),
        /* 声音候选同样要进库：只拷 char.voice 那一条的话，界面出了 4 条试听、刷新后只剩现在选中的那条。
           预设音色按「同一种方式 + 同一个音色」去重（重合成同一把嗓子不必并排两条），
           描述 / 复刻那一位没有音色 id，按本机资产地址各算一条。 */
        voiceCands: mergeCands(char.voiceCands, base.voiceCands, VOICE_CAND_CAP, voiceKey),
        /* 自动定音色的两条留痕（与 `newChar` 的字段表同一批）：`voiceErr` 是「这一位为什么没声音」，
           `voiceAuto` 是定成的那句摘要。库里不存它们，素材库页上「没定成声音：…（再让 AI 定一次）」
           那一块就是刷新即消失 —— 而这块的唯一用处正是让用户知道下一步该按哪一颗。 */
        voiceErr: keep(char.voiceErr, base.voiceErr),
        voiceAuto: keep(char.voiceAuto, base.voiceAuto),
        /* 差异轴的轮转位也必须入库：`drawPreview` 每次出完 N 张就把它加 N，
           不落盘就等于下一次出候选又从第一条轴开始 —— 用户花两次钱挑同一批图。 */
        candTurn: Number(char.candTurn || base.candTurn) || 0,
      });
      const i = merge ? (byId >= 0 ? byId : byName) : 0;
      if (merge) xs[i] = c; else xs.unshift(c);
      const wr = writeLib(xs);
      if (!wr || wr.ok === false) return { ok: false, why: S.libWriteErr || '本机存储写不进去', item: c };
      return { ok: true, why: '', item: c };
    },
    get(id) { return Lib.list().find(c => c && c.id === id) || null; },
    /* 分组名单（素材库页渲染「整组」那一排、导演台拆分镜列「素材范围」都读它）：按名字排，未分组不进来。
       组名是自由文本，所以**按 `window.nameKey` 合并**：「校园篇」「校园篇 」「校园 篇」在用户眼里是一组，
       以前按字面 trim 各算一份，表现是下拉写着「校园篇（12）」而筛出来只有 10 条 ——
       名单与筛组用的是两把尺子。名单里显示的是**库里第一次出现的那一种写法**。 */
    groups() {
      const m = new Map();
      for (const x of Lib.list()) {
        const g = String((x && x.group) || '').trim();
        if (!g) continue;
        const k = window.nameKey(g);
        const hit = m.get(k);
        if (hit) hit.n++; else m.set(k, { name: g, n: 1 });
      }
      /* 用户亲手建过的空组也在名单里（0 条），否则建完组还没放素材，它就从目录里消失了。 */
      for (const g of readStoredGroups().names) {
        const k = window.nameKey(g);
        if (!m.has(k)) m.set(k, { name: g, n: 0 });
      }
      return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh'));
    },
    /* 「这一条算不算在 `want` 这一组里」全站只这一份：素材库页筛组、数「未分组有几条」、
       导演台按组取素材范围都问它 —— 名单（上面 groups）与筛组必须是同一把尺子，
       否则那个数字就成了「点下去筛不出这么多」的承诺。
       `want` 用页面上那两个哨兵：`'__none'` = 未分组；其它字符串 = 某一组的显示名（按 nameKey 比）。
       **空串不在这里判**：它在这一页的意思是「全部组」，调用方自己短路。 */
    groupMatch(x, want) {
      const g = String((x && x.group) || '').trim();
      if (want === '__none') return !g;
      const k = window.nameKey(want);
      return !!g && !!k && window.nameKey(g) === k;
    },
    /* 下拉要怎么落：`want` 可能是一个**已经改掉的组名**（用户把那一组整体改名了）。
       直接拿字面去比 `<option>`，没有任何一项 selected，浏览器显示第一项「全部组」，
       而筛的仍是那个已不存在的名字 —— 界面上「全部组」却一条都筛不出来。
       这里按 `nameKey` 对回名单里的写法；对不上就回空串（= 全部组）。 */
    reconcileGroup(want, gs, hasNone) {
      const list = Array.isArray(gs) ? gs : Lib.groups();
      const w = String(want || '');
      if (!w) return '';
      if (w === '__none') return hasNone ? '__none' : '';
      const hit = list.find(g => window.nameKey(g.name) === window.nameKey(w));
      return hit ? hit.name : '';
    },
    /* 这一条**落在名单里的哪一组**（返回的是名单那一种写法，不是条目自己存的那一种）：
       素材库页「编辑完把档切过去」要用它 —— 直接拿 `c.group` 原文去选，可能选到一个下拉里没有的变体，
       下拉显示「全部组」而筛的却是那一组。没分组的返回空串（调用方按哨兵 `'__none'` 摆）。 */
    groupNameOf(x) {
      const hit = Lib.groups().find(g => Lib.groupMatch(x, g.name));
      return hit ? hit.name : '';
    },
    /* **把一整组素材改到另一个组名**（导演台「项目组改名」那一路）。
       组名是自由文本，所以「同一组」的判据是 `groupMatch`（按 nameKey 合并近名）——
       组里可能存着「校园篇」「校园篇 」两种写法，改组时**全部**改成新写法，
       只改其中一种写法的话，改完那组就裂成两半（名单与筛组的尺子各认一种）。
       返回 { n, why }：n = 改了几条；why = 没改成的原因（读坏了 / 库里没有那一组）。
       ⚠ 这是**改用户数据**：调用方必须先问过用户（导演台那一路只提示、问过才调）。 */
    renameGroup(oldName, newName) {
      const o = String(oldName || '').trim();
      const nw = String(newName || '').trim();
      if (!o || !nw) return { n: 0, why: '组名不能是空的' };
      if (window.nameKey(o) === window.nameKey(nw)) return { n: 0, why: '' };
      const lb = libBroken();
      if (lb) return { n: 0, why: '这一组没改：' + lb + '。磁盘上原来的数据一个字没动。' };
      const stored = readStoredGroups();
      if (stored.why) return { n: 0, why: '这一组没改：' + stored.why };
      const list = Lib.list();
      /* 按 `groupMatch` 认这一组（含近名变体），不是按字面比。 */
      const hit = list.filter(c => c && Lib.groupMatch(c, o));
      const storedHit = stored.names.some(n => window.nameKey(n) === window.nameKey(o));
      if (!hit.length && !storedHit) return { n: 0, why: '' };
      if (hit.length) {
        const next = list.map(c => (c && Lib.groupMatch(c, o)) ? Object.assign({}, c, { group: nw }) : c);
        writeLib(next);
        const e = Lib.writeError();
        if (e) return { n: 0, why: '这一组没改掉：' + e };
      }
      if (storedHit) {
        const names = stored.names.map(n => window.nameKey(n) === window.nameKey(o) ? nw : n);
        const r = writeStoredGroups(names.filter((n, i) => names.findIndex(x => window.nameKey(x) === window.nameKey(n)) === i));
        if (!r || !r.ok) return { n: hit.length, why: '素材已改名，但空组名单没写进去' };
      }
      return { n: hit.length, why: '' };
    },
    /* 新建一个空分组（用户点左栏「新建组」时走这里）。组名按 nameKey 去重；
       已存在的组不新建，返回 existing:true，让页面直接选中它。 */
    addGroup(name) {
      const nw = String(name || '').trim().slice(0, 20);
      if (!nw) return { ok: false, why: '组名不能是空的' };
      if (nw === '__none') return { ok: false, why: '这个组名不能用' };
      const hit = Lib.groups().find(g => window.nameKey(g.name) === window.nameKey(nw));
      if (hit) return { ok: true, name: hit.name, existing: true };
      const stored = readStoredGroups();
      if (stored.why) return { ok: false, why: stored.why };
      const names = stored.names.concat(nw)
        .filter((n, i, arr) => arr.findIndex(x => window.nameKey(x) === window.nameKey(n)) === i);
      const r = writeStoredGroups(names);
      if (!r || !r.ok) return { ok: false, why: (r && r.error) || '写不进本机存储' };
      return { ok: true, name: nw, existing: false };
    },
    remove(id) {
      /* 删之前先问一次「这一份读得出来吗」：下面拿的正是 `Lib.list()` 的结果当写入底座，
         读坏了还照旧写回去，磁盘上完好的那一整批就没了（与 `save` 同一立场，见 `brokenOf`）。 */
      const lb = libBroken();
      if (lb) {
        S.libWriteErr = '这一条没删掉：' + lb
          + '。磁盘上原来的数据一个字没动；到「设置」导出一次整包备份确认数据还在，再来删。';
        return { ok: false, why: S.libWriteErr };
      }
      const wr = writeLib(Lib.list().filter(c => c && c.id !== id));
      if (!wr || wr.ok === false) return { ok: false, why: S.libWriteErr || '这一条没删掉：本机存储写不进去' };
      return { ok: true, why: '' };
    },
    /* 「新建一条素材」那一张表单：字段、措辞、重名拦截、按类型建对象、存进库 —— 只有这一份。
       两个入口（素材库页的「新建」与当年的拍短剧挑选弹窗）各写一份时漂成了两副样子，
       短剧那一份连场景的「时段」都没给（见上面 KIND_FIELDS 那段）。
       页面之间的差异只有两件，都从参数进来 / 交回页面自己做：
       ① 分组默认值（素材库正筛着某一组时带过去）；
       ② 建完之后干什么（素材库要松开挡住它的筛选、开编辑区并滚过去）。
       返回值：`null` = 用户取消；`{ error }` = 没建成（那句话直接给人看）；
       `{ item, kind, tip }` = 建好了，`tip` 是这一类「接下来在哪儿出图 / 出声」的那句说明。 */
    /* 措辞表对外只有这一个口子：素材库页的卡片编辑区与新建回执都读它，页面不再自己抄一份。 */
    kindF,
    async newForm(o) {
      const opt = o || {};
      const kf = kindF('actor');
      /* 选了类型就把那一类的说法换上来。`PromptForm` 的 `onChange` 只交出「读值 / 改文字 / 藏一行」
         三个口子，整张表单不重画 —— 重画会把刚打进去的字清掉。 */
      const paint = (k, api) => {
        const f = kindF(k);
        api.set('look', { label: f.look.lab, placeholder: f.look.ph });
        api.set('bio', { label: f.bio.lab, placeholder: f.bio.ph });
        /* 时段只有场景有：给角色摆一行「填了也没地方存」的控件，比不给更让人糊涂。 */
        api.set('time', { hidden: k !== 'scene' });
      };
      const v = await PromptForm.open({
        title: '新建一条素材', okLabel: '存进库',
        fields: [
          { key: 'name', label: '名字', type: 'text', placeholder: '例：小雅 / 天台 / 旧信封' },
          { key: 'kind', label: '类型', type: 'select', value: 'actor',
            options: Object.keys(LIB_KINDS).map(k => ({ v: k, t: LIB_KINDS[k] })) },
          /* 分组带当前这一档：正看着「校园篇主要角色」这一组、顺手新建一位，
             十有八九是要加进这一组 —— 让人再抄一遍组名是多余的一步（筛到「未分组」时不带）。 */
          { key: 'group', label: '分组（可留空）', type: 'text',
            value: opt.group || '', placeholder: '例：校园篇主要角色' },
          /* 描述排在「人设」前面：它是出图与出资产的依据，先写「长什么样」再写「是什么人」更顺。
             （以前两行是反的，填表时很容易把外貌写成性格。） */
          { key: 'look', label: kf.look.lab, type: 'textarea', placeholder: kf.look.ph },
          /* 预览图**在建档这一步就能配**（用户要求）：不靠生成，直接从资产库 / 我的收藏 /
             本机文件里拿一张现成的。留空也行 —— 存好之后还能出图或再挑。
             选来的那张会先落成本机资产（本地上传的 blob: 地址一刷新就没了，
             工作台与资产库那边也认不出它）。 */
          { key: 'pic', label: '预览图（可留空）', type: 'pic', pickLabel: '挑一张',
            hint: '从资产库 / 我的收藏 / 本机文件里挑',
            pick: async api => {
              const got = await window.AssetPicker.open({ types: ['图片'], multiple: false, limit: 1,
                title: '给这一条选一张预览图' });
              if (!got || !got[0]) return;
              const it = got[0];
              const r = await window.AssetTransfer.toLocalAsset(it.file || it.dl || it.src || it.url,
                { name: ((api.values().name || '素材') + '-预览图').slice(0, 40), from: it.provider || 'picker' });
              api.set('pic', { value: r.src });
            } },
          { key: 'bio', label: kf.bio.lab, type: 'textarea', placeholder: kf.bio.ph },
          /* 一开是收着的（默认类型是角色）；选到场景才露出来。选项现读 `TIME_OFS`，
             不在页面里另写一份时段名单。 */
          { key: 'time', label: kindF('scene').time.lab, hint: kindF('scene').time.hint,
            type: 'select', value: '深夜', options: TIME_OFS.map(t => ({ v: t.id, t: t.label })),
            hidden: true },
        ],
        onChange: (key, api) => { paint(api.values().kind, api); },
        /* 重名**必须在这一步拦**：放到提交之后再报的话表单已经关了 ——
           用户刚打进去的名字、描述、人设一起丢掉，只剩一句 toast。
           validate 返回非空就停在表单里，输入全在。 */
        validate: f => {
          const nm = String(f.name || '').trim();
          if (!nm) return '名字不能空着';
          const cut = nm.slice(0, 20);
          if (Lib.list().some(x => x && x.name === cut && libKindOf(x) === f.kind)) {
            return '素材库里已经有「' + cut + '」这条' + (LIB_KINDS[f.kind] || '') + '了，换个名字';
          }
          return '';
        },
      });
      if (!v) return null;
      const name = String(v.name || '').trim().slice(0, 20);
      /* 兜底再查一次：表单开着的时候库可能被别的标签页改过（storage 事件那边会重画页面）。
         走到这里才失败属于极少数，照旧返回 error 由调用方说话。 */
      if (Lib.list().some(x => x && x.name === name && libKindOf(x) === v.kind)) {
        return { error: '素材库里已经有「' + name + '」这条' + LIB_KINDS[v.kind] + '了，换个名字' };
      }
      /* 场景也带上那句说明：`newScene` 是给剧侧用的（那边场景只有描述 / 图 / 时段三项，没有这一栏），
         而**库里**这一条的 bio 有人读 —— 关键词搜索（`Lib.SEARCH_FIELDS` 的「人设」）、
         素材库页的「AI 搜索」、以及描述空时 `descOf` 的退路。所以在这里补这一项，
         不动剧侧的对象：那一集里根本不存在放它的地方，硬加字段只会多一个没人读的键。 */
      /* 「先出后选」那条路要**只填不建**：`onlyFields` 为真时这里只做校验（名字 / 重名）与归一，
         把表单值原样交回去，由页面拿它去出图出声、让用户挑完再调 `commitForm` 建档。
         **必须排在建档之前** —— 放在 `Lib.save` 之后就等于「先出后选」这条路已经偷偷建了一条空记录，
         用户挑完图再 commit 时，那条重名记录会把它挡下来（同名即同一条）。
         以前只有「填完立刻建」一种走法，于是出图与出声只能发生在建之后 ——
         用户要么接受一张没挑选过的图，要么手动再重出一次。 */
      if (o && o.onlyFields) {
        return { fields: { name, kind: v.kind, group: String(v.group || ''), look: String(v.look || ''),
          bio: String(v.bio || ''), time: String(v.time || '深夜'), pic: v.pic || '' }, kind: v.kind };
      }
      const item = v.kind === 'scene'
        ? Object.assign(newScene({ name, desc: v.look, time: v.time, group: v.group }), { bio: v.bio || '' })
        : v.kind === 'prop' ? newProp({ name, look: v.look, bio: v.bio, group: v.group })
          : newChar({ name, kind: v.kind, bio: v.bio, look: v.look, group: v.group });
      /* 建档时挑好的那张预览图：`setPic` 按类型写到该写的字段上（角色/道具 face、场景 img），
         页面不必知道这一条存的是哪个键。 */
      if (v.pic) S.setPic(item, v.pic);
      const saved = Lib.save(item, { exact: true });
      /* 存不进去（配额撞满 / 库里那份读不出来）就别让页面接着说「建好了」。 */
      if (!saved.ok) return { error: saved.why };
      return { item: saved.item, kind: v.kind, tip: kindF(v.kind).tip };
    },
    /* 「先出后选」的第二半：拿一份字段 + 用户挑好的图与音色**建档**。
       建档这一下是唯一写库的地方（与 commitForm 是同一段），所以「哪些字段进了库」
       永远只有一个实现。`pic` 是挑中的那一张；`voice` 那几项直接写进库里那一条。 */
    commitForm(f, opts) {
      const o2 = opts || {};
      const kind = String((f && f.kind) || 'actor');
      const name = String((f && f.name) || '').trim().slice(0, 20);
      if (!name) return { error: '名字不能空着' };
      if (Lib.list().some(x => x && x.name === name && libKindOf(x) === kind)) {
        return { error: '素材库里已经有「' + name + '」这条' + (LIB_KINDS[kind] || '') + '了，换个名字' };
      }
      const item = kind === 'scene'
        ? Object.assign(newScene({ name, desc: f.look, time: f.time || '深夜', group: f.group }), { bio: f.bio || '' })
        : kind === 'prop' ? newProp({ name, look: f.look, bio: f.bio, group: f.group })
          : newChar({ name, kind, bio: f.bio, look: f.look, group: f.group });
      if (f.pic) S.setPic(item, f.pic);
      /* 挑好的音色（design 写描述 / preset 选 id / clone 带参考音频）直接写进库里那一条，界面上「声音」那块立刻认得出是 AI 定的还是用户挑的。 */
      if (f.voice) {
        item.voice = f.voice.voice || '';
        item.voiceName = f.voice.voiceName || '';
        item.voiceNote = f.voice.voiceNote || '';
        item.voiceMode = f.voice.voiceMode || 'preset';
        if (f.voice.refAudio) { item.refAudio = f.voice.refAudio; item.refAudioId = f.voice.refAudioId || ''; item.refAudioName = f.voice.refAudioName || ''; }
        item.voiceBy = f.voice.voiceBy || 'user';
      }
      if (Array.isArray(f.faces) && f.faces.length) item.faces = f.faces.slice(0, FACE_CAP);
      /* 新建那一步出的角色资产与声音试听也一起存进来 —— 「起一条就建齐」是那一页的承诺，建档这一下就该把这一条身上所有的图与声音收齐。 */
      if (Array.isArray(f.assets) && f.assets.length) item.assets = f.assets.slice();
      if (Array.isArray(f.voiceCands) && f.voiceCands.length) item.voiceCands = f.voiceCands.slice();
      /* 候选里**不许**再自动把 faces[0] 顶成主图：以前有这一句，于是页面说了「只用文字创建（不带主图）」，库里那条还是带着一张 —— 而且带的是用户没点过的那一张。主图只有一个来路：`f.pic`。 */
      const saved2 = Lib.save(item, { exact: true });
      if (!saved2.ok) return { error: saved2.why };
      return { item: saved2.item, kind, tip: kindF(kind).tip, dropped: o2.faceDrop || 0 };
    },
  };
  return { Lib };
}
