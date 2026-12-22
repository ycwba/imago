/* 文字 AI · 提示词分类表与 Skill 契约/场景表，门面装配见 ../text-ai.js。 */
export function createTextAiPrompts() {
  return {
  /* ---------- 提示词的分类表（2026-10） ----------
     设置页「提示词润色」那张卡**按这张表画**：分类标题、每条的名称、它用在哪、占位符说明全在这里。
     以前那 11 条是设置页里写死的 11 个 `.polish-block`（外加保存 / 读取 / 恢复默认三处各抄一遍键名），
     加一条指令要改四个地方，漏一处就是「设置页列出来了、存盘没存上」或者反过来。
     格式：反引号包起来的会渲染成 <code>，其余按纯文本转义。 */
  PROMPTS: [
    { id: 'gen', name: '通用润色（工作台 / 导演台）',
      note: '这几条是用户点「AI 润色」时用的，改它们影响所有页面。',
      items: [
        { key: 'video', label: '视频提示词润色', used: '工作台「视频」那一栏的「AI 润色」 · 导演台右栏「AI 润色提示词」',
          ref: '这一条按 **MiniMax H3 官方手册**的公式写：`完整提示词 = 参考素材说明 + 核心创意 + 画面过程说明`。'
            + '改它时建议保留这几条 —— 它们都来自那份手册点名的常见失败模式：运镜写具体动作（`truck left + pan right`）而不是「环绕运镜」；'
            + '要一镜到底必须明说（不说模型会自己切镜）；画面内文字与台词逐字写出；不要 BGM 就别自相矛盾。'
            + '`@参考图1` / `@角色名` 这类素材引用标记必须原样保留（导演台提交时会把它们换成平台的引用语法）。' },
        { key: 'img', label: '图片提示词润色', used: '图片工作台「AI 润色」',
          ref: '这一条按通行的图片提示词公式写：`用途 → 主体 → 环境 → 构图 → 光线 → 风格与媒介 → 色彩与材质 → 画幅与限制`。'
            + '改它时建议保留这三条最常见的坑：一次只选一种视觉语言（同时写「超写实」和「卡通」模型只会取折中）、'
            + '光线不能省（影响最大的单项）、构图不能省（不写只会给居中中景的安全构图）。' },
        { key: 'audio', label: '配音稿润色', used: '工作台「语音」那一栏的「AI 润色」' },
        { key: 'follow', label: '再改一版（润色结果出来之后接着对话）',
          used: '三个工作台与导演台：润色结果面板下面那一行「还要怎么改」，写完按回车就按这句话在当前那一版上再改',
          ref: '这一条不改写整稿的思路，只按用户那一句改，所以「其余原样保留」与「不要反问」两条请留着 —— '
            + '少了第一条，用户说一句「短一点」模型会把风格也一起换掉；少了第二条，这一轮又会开始追问，'
            + '而面板上根本没有再答题的地方（它不在会反问的那三条里）。占位符：`{what}` 这一版是什么稿子。' },
        { key: 'story', label: '分镜切片规划（张数与拆分维度可选 + 每张提示词）', used: '导演台右栏「按描述生成这一镜的画面」',
          ref: '要求文字 AI `只返回 JSON`（`{"frames":[{"t":0,"prompt":"…"}]}`），由它决定生成几张、每张在第几秒、每张画什么。改这条时请保留 JSON 格式要求，否则会退化成按 2.5 秒硬切片。'
            + '用户消息里会带「张数：…」「拆分维度：…」两行（那一排选项没选就写「自动」那句）。' },
        { key: 'split', label: '剧本拆分镜', used: '导演台「拆分镜」',
          ref: '要求文字 AI `只返回 JSON`（`{"title":"…","scenes":[{"name":"场景 1","shots":[{"ref":"s1-2","prompt":"…","duration":5}]}]}`）；消息里附上带 `ref` 编号的现有分镜清单，AI 改哪一镜就带它的 ref、新镜头不带。改这条时请保留 JSON 格式要求。\n拆分前程序会先走一轮**反问**（与润色同一套问答：AI 自己判断要不要问，问答面板就地展开，回答按硬约束落实 —— 就是要求里「硬约束」那一条；设置里选「从不问」整轮跳过）。' },
        { key: 'split_follow', label: '拆分镜再调整（确认弹窗里「按这句再改」）',
          used: '导演台「拆分镜」审查弹窗 → 对着拆好的方案说一句要怎么改，AI 在它上面再改一轮',
          ref: '要求文字 AI `只返回 JSON`（格式与拆分镜同款），但输出的是**改后的完整方案** —— `scenes` 里要有全部镜头（改过的与没改的），程序拿它整份替换。改这条时请保留「只改点名的那几处」与「输出完整方案」两条：少了前者，用户没点名的镜头会被顺手改掉；少了后者，没回的那几条镜头就真丢了。' },
        { key: 'shot_config', label: '批量改生成配置（生成全部视频弹窗里「按这句改配置」）',
          used: '导演台「生成全部分镜」弹窗 → 对着这批镜头说一句要换成什么型号 / 画质 / 时长，AI 只回配置',
          ref: '要求文字 AI `只返回 JSON`（`{"scope":"all|listed","shotIds":[],"model":"","duration":5,"params":{},"overrides":[]}`）。改这条时请保留「只写配置、不碰提示词与镜头结构」与「没点名的键不写」两条：少了前者会把画面内容整段改掉，少了后者会把用户手挑的档位按默认值冲掉。' },
        { key: 'img_split', label: '图片片段拆分（一段描述 → 几张图的提示词）', used: '工作台「图像」栏「拆分片段生成」',
          ref: '要求文字 AI `只返回 JSON`（`{"frames":[{"label":"片段名","prompt":"…"}]}`）。改这条时请保留 JSON 格式要求，否则拆分会直接报「没有给出可用的拆分方案」。' },
      ] },
    { id: 'charpic', name: '素材库 · 出图',
      note: '素材库的预览图与各类设定图出图前，先由文字 AI 把设定写成高质量提示词，再交给图片 AI。',
      items: [
        { key: 'char_image', label: '角色脸 / 三视图 / 场景图提示词', used: '素材库页画预览图、角色资产（三视图 / 表情 / 服装 / 道具）',
          ref: '占位符：`{what}` 要画什么（角色定妆照 / 三视图 / 空场景图）、`{name}` 角色或场景名、`{look}` 外貌与环境设定、`{style}` 这一段画风、`{ar}` 画幅。' },
      ] },
    { id: 'voice', name: '素材库 · 声音',
      note: '这一条决定「谁怎么出声」：它逐位决定每位角色的声音从哪里来。',
      items: [
        { key: 'char_voice', label: '给每位角色定音色', used: '素材库页「✧ 让 AI 给角色定声音」与「画完就给他定声音」',
          ref: '`{ways}` = 这一家语音平台真能用的定音色方式（预设 / 声音描述 / 参考音频复刻），`{preset}` = 平台声明的预设音色清单（`id｜名字 · 语言 · 性别`），`{cast}` = 这一次要定声音的角色清单（人设、外貌、有没有本人的参考音频）。\n要求文字 AI `只返回 JSON`（`{"roles":[{"name":"…","way":"preset|design|clone","voice":"…","note":"…"}]}`），改这条时请保留 JSON 格式要求：程序按 `name` 对上角色、按 `way` 挑对应型号，音色 id 只认清单里真有的那一些（编一个 id 平台不认，要到配音时才报错）。' },
      ] },
  ],
  /* 取「用户改过的，没有就用内置默认」——页面与设置页共用这一份。
     askNote=true 时把「补充信息」那段也接上（只有会反问的三条润色指令要）。 */
  /* 这些指令是「一次把活干完」的（缺的信息由指令自己补全），
     接上「可以反问」只会让模型把输出变成问题，所以显式排除。
     **story / split 也在这一列里**（导演台那两条）：它们要的是 JSON / 结构化分镜，
     页面拿 `parseJsonLoose` / `parseFrames` 去解 —— 模型一旦先反问，解出来就是空，
     界面报「AI 没有给出可用的分镜结构」。而设置页把 `prompt('story')` 的结果**整段写回**
     `sk_polish_story`（那是用户在设置页里能改的那一栏），只要 ASK_NOTE 被拼上去，
     下一次进设置页改动任何一项，那趟自动保存的整页 DOM 扫描会把它连 ASK_NOTE 一起写回盘上，
     导演台读到的就是带着「你可以追问」的指令。
     拆分镜的「反问」不走这条路：它是**单独的一轮**（导演台先调 `askPolish` 判断
     要不要问，问答面板收答案后随生成轮的正文交上去）—— 这几条的正文里因此永远不该出现
     ASK_NOTE，而「回答是硬约束」由要求清单里的那一条写明。 */
  NO_ASK: ['char_image', 'char_voice', 'story', 'split', 'img_split', 'follow', 'split_follow', 'shot_config',
    'board_assets', 'polish_bible', 'web_refs', 'asset_pick', 'line_write'],
  /* 「没有存盘时这条指令应该长什么样」——**只算默认，绝不碰存盘**。
     两处共用这一份，免得各算一遍：
       · prompt()：没有存盘就返回它（用户改过的优先）
       · 设置页：textarea 初始化成它，保存时拿它当「要不要真的存盘」的判据
     加它的理由是一个反复咬人的坑：设置页那个输入框**初始化时就是默认值**，
     而保存那一步以前把 `el.value` 原样写进 sk_polish_<kind>。于是「打开设置页点一次保存」
     就把默认**盖死**成存盘副本 —— 以后再改 TextAI.DEF，这台机器永远读不到新默认。
     本项目已经被咬过一次（story / split 被拼上「补充信息」，只能靠 stripAskNote 逐条打补丁），
     2026-10 修「指令里写死人称」时又发现：修好的默认对已经存过盘的用户一条都不生效。 */
  /* 「这一条指令由哪份 Skill 提供」—— contract 是唯一身份。
     正文由 web/ui/skills.js 在启动时按已启用的 Skill 备进 window.__skillBodies；
     没备到（旧页面 / 刚装好还没刷新）就退回下面 DEF 的同源副本，行为不变。 */
  SKILL_CONTRACT: {
    video: 'polish.video', img: 'polish.image', audio: 'polish.voice', follow: 'polish.follow',
    line_write: 'line_write.json',
    story: 'story.json', split: 'split.json', img_split: 'img_split.json',
    /* 拆分镜审查弹窗「按这句再改」那一条：对着已拆好的方案按一句话再改一轮。 */
    split_follow: 'split_follow.json',
    shot_config: 'shot_config.json',
    char_image: 'char.image.json', char_voice: 'char.voice.json',
    /* 拆分镜那一条「判断哪些新角色/场景/物品要建档并出图」的指令。 */
    board_assets: 'board_assets.json',
    /* 2026-11：原来写死在代码里的三段提示词收成 Skill（设置页能改）。 */
    polish_bible: 'polish_bible.json',
    web_refs: 'web_refs.json',
    asset_pick: 'asset_pick.json',
  },
  /* 每个 contract 的占位符说明（设置页「变量参数」那一栏从这里出）。
     变量的含义以前只散在正文里，界面上讲不清 —— 这份表是唯一说明来源。
     没有占位符的 contract 也要写空数组（「无」也是说明）。 */
  SKILL_VARS: {
    'polish.video': [
      { name: 'glossary', from: '导演台共享词汇表（术语与通用规则）', desc: '术语 / 引用写法 / 连续性 / 参考图名额' },
      { name: 'duration', from: '本次请求的成片时长', desc: '秒数；切点与动作要落在里面' },
      { name: 'mode', from: '输入模式', desc: '纯文字 / 首尾帧 / 参考素材 / 组合档名' },
      { name: 'model', from: '当前型号', desc: '型号 id 与平台名' },
      { name: 'ar', from: '画幅', desc: '成片宽高比或尺寸' },
      { name: 'assets', from: '这一镜挂的参考素材', desc: '每条的引用标记、角色与用途' },
    ],
    'polish.image': [
      { name: 'glossary', from: '导演台共享词汇表（术语与通用规则）', desc: '术语 / 引用写法 / 连续性 / 参考图名额' },
      { name: 'model', from: '当前型号', desc: '型号 id 与平台名' },
      { name: 'ar', from: '画幅', desc: '图片宽高比或尺寸' },
      { name: 'assets', from: '这一张挂的参考素材', desc: '每条的引用标记、角色与用途' },
    ],
    'polish.voice': [
      { name: 'glossary', from: '导演台共享词汇表（术语与通用规则）', desc: '术语 / 引用写法 / 连续性 / 参考图名额' },
    ],
    'polish.follow': [{ name: 'what', from: '用户这一轮的修改要求', desc: '跟着改的具体指令' }],
    'line_write.json': [
      { name: 'glossary', from: '导演台共享词汇表（术语与通用规则）', desc: '术语 / 引用写法 / 连续性 / 参考图名额' },
      { name: 'prompt', from: '这一镜的画面提示词', desc: '台词要贴着的画面' },
      { name: 'duration', from: '这一镜的时长', desc: '台词要能在这段时间里念完' },
      { name: 'cast', from: '素材库的角色清单', desc: '说话人优先从这里选' },
      { name: 'line', from: '这一镜已有的台词', desc: '没有就是空' },
      { name: 'neighbors', from: '上一镜 / 下一镜的画面与台词', desc: '用来接话，不改它们' },
      { name: 'onscreen', from: '这一镜提示词里 @ 到的人物', desc: '说话人优先从这里选' },
    ],
    'story.json': [
      { name: 'glossary', from: '导演台共享词汇表（术语与通用规则）', desc: '术语 / 引用写法 / 连续性 / 参考图名额' },
    ],
    'split.json': [
      { name: 'glossary', from: '导演台共享词汇表（术语与通用规则）', desc: '术语 / 引用写法 / 连续性 / 参考图名额' },
      { name: 'what', from: '用户的正文 / 修改要求', desc: '新剧情、续写或对着现有分镜的一句要求' },
      { name: 'cast', from: '素材库的角色清单', desc: '可选演员名单' },
      { name: 'assets', from: '素材库的场景/道具清单', desc: '可用素材' },
      { name: 'board', from: '现有分镜清单（带 ref 编号）', desc: '改哪一镜就带它的 ref' },
      { name: 'dur', from: '每镜时长范围', desc: '这一次型号能取的每镜秒数区间（不是成片总长）' },
      { name: 'models', from: '这一次可选的视频型号与配置', desc: '一行一个型号：时长区间 / 声明项 / 能不能接首帧' },
    ],
    'split_follow.json': [
      { name: 'glossary', from: '导演台共享词汇表（术语与通用规则）', desc: '术语 / 引用写法 / 连续性 / 参考图名额' },
      { name: 'what', from: '用户这一轮的调整要求', desc: '对着当前方案说的一句' },
      { name: 'cast', from: '素材库的角色清单', desc: '可选演员名单' },
      { name: 'assets', from: '素材库的场景/道具清单', desc: '可用素材' },
      { name: 'dur', from: '每镜时长范围', desc: '这一次型号能取的每镜秒数区间（不是成片总长）' },
      { name: 'models', from: '这一次可选的视频型号与配置', desc: '一行一个型号：时长区间 / 声明项 / 能不能接首帧' },
    ],
    'shot_config.json': [
      { name: 'glossary', from: '导演台共享词汇表', desc: '镜头 / 候选 / 草稿' },
      { name: 'board', from: '这一批镜头与当前配置摘要', desc: 'id 原样带回，逐镜一句摘要' },
      { name: 'models', from: '这一次可选的视频型号与配置', desc: '型号键 / 配置键 / 取值 / 时长区间' },
      { name: 'what', from: '用户这一句改配置的要求', desc: '只写型号 / 时长 / 参数' },
    ],
    'img_split.json': [],
    'char.image.json': [
      { name: 'what', from: '用户的描述', desc: '要画什么' },
      { name: 'name', from: '角色/场景名', desc: '素材名称' },
      { name: 'look', from: '外观描述', desc: '外形特征' },
      { name: 'style', from: '画风偏好', desc: '美术风格' },
      { name: 'ar', from: '画幅比', desc: '图片宽高比' },
    ],
    'char.voice.json': [
      { name: 'ways', from: '音色候选列表', desc: '可选音色' },
      { name: 'preset', from: '音色预设', desc: '用户选的音色档' },
      { name: 'cast', from: '角色清单', desc: '现有角色' },
    ],
    'board_assets.json': [
      { name: 'glossary', from: '导演台共享词汇表（术语与通用规则）', desc: '术语 / 引用写法 / 连续性 / 参考图名额' },
      { name: 'cast', from: '素材库的角色清单', desc: '现有角色' },
      { name: 'assets', from: '素材库的场景/道具清单', desc: '现有素材' },
      { name: 'board', from: '当前分镜', desc: '分镜内容' },
    ],
    'polish_bible.json': [
      { name: 'glossary', from: '导演台共享词汇表（术语与通用规则）', desc: '术语 / 引用写法 / 连续性 / 参考图名额' },
    ],
    'web_refs.json': [],
    'asset_pick.json': [
      { name: 'max', from: '一次建议挑的条数上限', desc: '程序给的软上限' },
    ],
  },
  /* Skill 的「使用场景」：设置页 Skill 卡的一级菜单 = 场景，点一个场景看
     「这一步会拿到什么」+「这个场景的 Skill」。
     一个场景 = 一个 contract = 一类活儿的写法（contract 的真相在上面的 SKILL_CONTRACT）。
     场景名与「用在哪」**沿用 PROMPTS** —— 那是这条指令的唯一说明处，这里不抄第二份；
     PROMPTS 里没有的两条（助手、拆分镜素材判定）自带说明。
     分组是 PROMPTS 没有的东西：那一组（gen / charpic / voice）分的是「提示词长什么样」，
     这里分的是「这一处活儿在哪个工作台做」。 */
  SKILL_SCENE_GROUPS: [
    { id: 'assistant', name: 'AI 助手', note: '按需触发，不占固定位' },
    { id: 'studio', name: '工作台', note: '视频 · 图像 · 语音' },
    { id: 'director', name: '导演台', note: '拆分镜 · 分镜 · 成片' },
    { id: 'chars', name: '素材库', note: '角色 · 场景 · 音色' },
  ],
  SKILL_SCENES: [
    { group: 'assistant', key: 'assistant', assistant: true, label: 'AI 助手',
      used: '助手在回合里自己判断加载：预载最多 2 份进系统提示词 + 按需最多 2 份走工具结果；用户在问题里点名的优先钉住。它不占固定位 —— 下面是候选，命中触发词才会被带进回合。' },
    { group: 'studio', key: 'video' },
    { group: 'studio', key: 'img' },
    { group: 'studio', key: 'audio' },
    { group: 'studio', key: 'img_split' },
    { group: 'studio', key: 'follow' },
    { group: 'director', key: 'story' },
    { group: 'director', key: 'line_write', label: '按镜头写台词',
      used: '导演台右栏「台词」里那颗「AI 生成台词」：按这一镜的提示词与时长写一句能念完的台词' },
    { group: 'director', key: 'split' },
    { group: 'director', key: 'split_follow', label: '拆分镜再调整',
      used: '导演台「拆分镜」审查弹窗里的「按这句再改」：对着拆好的方案说一句，AI 在它上面改一轮' },
    { group: 'director', key: 'shot_config', label: '批量改生成配置',
      used: '导演台「生成全部分镜」弹窗里的「按这句改配置」：只写型号 / 时长 / 参数，不碰画面内容' },
    { group: 'director', key: 'board_assets', label: '拆分镜素材判定',
      used: '导演台「拆分镜」→ 判断哪些新角色/场景/物品要建档并出图' },
    { group: 'director', key: 'asset_pick', label: '挑本次素材',
      used: '导演台「拆分镜」开始前：从素材范围里先挑出这段剧本用得到的素材（之后你可以增删）' },
    { group: 'director', key: 'web_refs', label: '联网找参考',
      used: '导演台「拆分镜」打开「联网找参考」时：列出需要真实参考图 / 存进素材库 / 需要你确认的东西' },
    { group: 'director', key: 'polish_bible', label: '连续性设定',
      used: '导演台「润色全部文案」开始前：通读全片，统一人物 / 场景 / 风格的英文描述' },
    { group: 'chars', key: 'char_image' },
    { group: 'chars', key: 'char_voice' },
  ],
  };
}
