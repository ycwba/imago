/* 助手工具目录 · ACTS 写入动作表，门面装配见 ../chat-tools.js。 */
export function createChatToolsActs(S) {
  const { EF, adjustCheck, chkChar, chkRemoveChar, clickCheck, directorCheck, directorRun, exportSaveCheck, exportSaveRun, exportStartCheck, exportStartRun, fillCheck, genCheck, mediaTranscribeCheck, mediaTranscribeRun, runAdjust, runChar, runClick, runFill, runGenerate, runRemoveChar, subRunWith, subtitleImportCheck, subtitleImportRun, subtitleResegCheck, subtitleUpdateCheck, timelineApplyCheck, timelineApplyRun } = S;
  const ACTS = {
    generate: {
      arg: '{ "provider": "平台 id", "model": "型号 id", "prompt": "提示词", "params": { "count|duration|res|ar|quality|tier|format": 值 }, "inputs": [ { "role": "reference_image", "file": 0 } ] }',
      doc: '向图片/视频平台提交一次生成任务（花钱的动作）。inputs 只能引用 files 里的附件序号或本机 asset 号；型号、取值、槽位上限都要先查过',
      title: '提交生成任务（要花钱）', check: genCheck, run: runGenerate,
    },
    /* ---------- 素材库的三个动作（新增/改名/删除） ----------
       为什么要有：素材库是助手唯一「看得见却改不了」的一层 ——
       `chars` 查询能列出来，但用户要改一条只能自己切到素材库页去。
       而这三件事都不需要判断画面好不好，正是助手该干的（「把叫小雅的那位改成短发」）。
       全走 `Lib` 那一层（`newForm` / `commitForm` / `save` / `remove`），
       **页面不许自己拼字段** —— 那些函数各自带判据与拒绝条件（读坏了拒写、同名即同一条）。
       写动作一律要用户在卡片上点「执行」。 */
    save_char: {
      title: '新建或更新一条素材',
      arg: '{ "name": "名字", "kind": "actor|scene|prop", "group": "可选分组", "look": "外貌 / 描述", "bio": "可选人设", "time": "场景的时段", "replace": "按名字覆盖已有的（默认不覆盖，只新建）" }',
      doc: '往素材库里新建一条（角色 / 场景 / 道具）。同名同类型会走 Lib.save 的合并规则；'
        + '只是改已有的一条就带上它的名字（replace:true 直接覆盖，不合并）。'
        + '**出图与定音色请让用户自己在素材库页点** —— 那两件要花钱，且要先看过图再定，不该由助手替他决定',
      check: chkChar, run: runChar,
    },
    remove_char: {
      title: '从素材库删掉一条',
      arg: '{ "name": "名字", "kind": "可选：限actor|scene|prop" }',
      doc: '删掉素材库里的一条。会先说清这一条是什么、删掉会影响谁，再由用户确认',
      check: chkRemoveChar, run: runRemoveChar,
    },
    set_setting: {
      arg: '{ "key": "dir_theme", "value": "dark" }',
      doc: '改一项设置。能改哪些**以 settings 查询里「能改的」那一份清单为准**（别凭印象报键名）；'
        + '密钥 sk_key_* 与自定义地址 sk_base_* 明确不让改',
      title: '改一项设置', check: adjustCheck, run: runAdjust,
    },
    /* ---------- 三个 UI 原语：让助手能操作整个项目，而不只是读数据 ---------- */
    fill: {
      arg: '{ "name": "控件上看得见的文字", "value": "要填进去的内容", "within": "可选：限定在页面上哪一块里找" }',
      title: '往输入框里填一段字（不提交）',
      doc: '往这一页的某个输入框/下拉里填一段字（或选一个下拉项）。'
        + '先 page_state 看清楚有哪些控件、叫什么、在哪一块，别凭印象猜名字。'
        + '**只填不点**：填完不会自动提交，用户自己按那颗按钮（提交类按钮一律要人点）',
      check: fillCheck, run: runFill,
    },
    click: {
      arg: '{ "name": "按钮上看得见的文字", "within": "可选：限定在哪一块里找" }',
      title: '点一个按钮',
      doc: '点这一页上的某个按钮/链接。'
        + '先 page_state 看清单。花钱、删数据、覆盖这三类会**再问一次**才执行（卡片上写明是什么动作）',
      check: clickCheck, run: runClick,
    },
    /* ---------- 导演台时间线：写入走编辑器自己的那一条桥 ----------
       块按 id 点名（timeline_get 里拿），名次类指法（index 第几段 / at 第几秒）也能现找；
       select_take 仍按镜头 + 第几条候选点名。**绝不让模型用 click 去点轨道**：
       轨道上那排控件指向的是「用户此刻指着的那一块」，模型看不见那个焦点。 */
    select_take: {
      arg: '{ "take": 2, "shot": 1, "shotId": "可选：镜头 id", "scene": 1 }',
      title: '选一条候选进成片（导演台）',
      doc: '在导演台把某一镜的第 take 条候选设为「选用」——成片这一镜从此按这一条算。'
        + '不写 shot 就指当前镜；take 从 1 开始。动手前先看【当前界面】里的候选清单与选用状态。',
      check: a => directorCheck('select', a), run: a => directorRun('select', a),
    },
    /* 改某一镜的型号与配置：目标解析 shotId > scene + shot > 当前镜；take 缺省 = 默认候选。
       params 是**开放对象**：键来自 shot_models 里那个型号那一行，代码里没有固定清单。 */
    configure_shot: {
      arg: '{ "scene": 1, "shot": 2, "shotId": "可选", "take": "可选：默认这条镜头的默认候选", "model": "型号 id（来自 shot_models）", "duration": 5, "params": { "那个型号那一行里的键": "那一行里的取值" } }',
      title: '改某一镜的型号与参数（导演台）',
      doc: '改导演台某一镜的型号与配置。先读 shot_models 拿型号 id 与那个型号能填的键 / 取值。'
        + '目标按 shotId，或 scene（第几场，从 1）+ shot（第几镜，从 1），都不给就指当前镜；'
        + 'take 缺省 = 这一镜的默认候选。params 的键只能取该型号那一行列出的配置；'
        + '时长写顶层 duration（不要放进 params）；生成条数由用户控制，不要给。'
        + '型号不存在 / 键不认识 / 值越界会被当场拒绝并列出实际可用的键与值；改坏了用 undo_edit 退回。',
      check: a => directorCheck('shot', a), run: a => directorRun('shot', a),
    },
    /* 一次改一批镜头：scope=all 用当前短片所有镜头，listed 用 shots 点名；
       桥那头整批只开一个撤销窗口，配置认领与单镜同一份 shot-cfg。 */
    configure_shots: {
      arg: '{ "scope": "all|listed", "shots": [{ "scene": 1, "shot": 2, "shotId": "可选" }], "model": "可选", "duration": 5, "params": {}, "overrides": [{ "shotId": "某镜 id", "duration": 4, "params": {} }] }',
      title: '批量改镜头配置（导演台）',
      doc: '一次改导演台一批镜头的型号与配置。先读 shot_models 拿型号 id 与能填的键 / 取值。'
        + 'scope 写 "all" 改当前短片所有镜头；写 "listed" 时必须在 shots 里点名（每项给 shotId，或 scene + shot）。'
        + '顶层写共同的改动，overrides 按 shotId 写逐镜例外；没点名的键不写，时长写顶层 duration。'
        + '执行前会逐镜预览改后配置；改坏了用 undo_edit 一次退回整批。',
      check: a => directorCheck('shots', a), run: a => directorRun('shots', a),
    },
    cut_timeline: {
      arg: '{ "way": "split|left|right|remove|duplicate|merge", "id": "可选：画面段 id", "at": 4.2, "index": 1 }',
      title: '剪成片时间线（导演台）',
      doc: '在导演台剪成片上的某一段画面：split 在成片第 at 秒切开；left / right 以 at 为界剪掉开头/末尾那截；'
        + 'remove 整段删掉（后面的段前移，格子原地变黑场用不到——那是「删掉」的语义）；duplicate 复制一份紧跟其后；'
        + 'merge 把这一段与下一段融合。at 是**成片秒**（不是素材源秒）。'
        + '目标段按 id 点名，或按 index（第几段，从 1）/ at（落在哪一秒里）现找；不写就用当前焦点段。'
        + '切开/左右切必须给 at。剪坏了用 undo_edit，别用 click 点轨道按钮。',
      check: a => directorCheck('cut', a), run: a => directorRun('cut', a),
    },
    set_clip: {
      arg: '{ "kind": "clip|voice", "id": "块 id", "speed": 2, "volume": 0.8, "muted": false, "lane": 0, "start": 3.2, "end": 8, "srcStart": 0, "srcEnd": 4.8, "slip": 1.5, "roll": -1, "slide": 2, "moveTo": 10, "transition": { "id": "crossfade", "duration": 0.5 } }',
      title: '改某一块的属性（导演台）',
      doc: '改成片上某一块的属性。kind：clip=画面段、voice=配音块；块按 id 点名（先 timeline_get 拿 id）。'
        + '画面段可改：speed（0.25–4，1=原速）、volume（0–4，1=原声）、muted、lane（第几行）、start/end（成片秒，start 只能往后裁）、'
        + 'srcStart/srcEnd（素材源秒的窗口）、slip（源窗口平移）、roll（与下一段的切点平移）、slide（整体滑动，要左右邻居）、'
        + 'moveTo（挪到成片第几秒）、transition（与下一段之间的转场，给 {id,duration} 或 null 摘掉）。'
        + '配音块可改：speed / volume / fadeIn / fadeOut（秒）/ lane / start / end / srcStart / srcEnd。'
        + '几何改动（start / end / srcStart·srcEnd / slip / roll / slide / moveTo）一次只做一处、不与别的字段混给。',
      check: a => directorCheck('set', a), run: a => directorRun('set', a),
    },
    undo_edit: {
      arg: '{ "mode": "undo|redo", "steps": 1 }',
      title: '撤销 / 重做最近一步（导演台）',
      doc: '撤销或重做导演台最近的时间线编辑（与工具条同一份撤销栈），steps 最多 5。'
        + '助手刚改过时间线、或用户在导演台改坏了，都用这一条退回去 —— 不要去点侧栏或刷新页面。'
        + '一次批量剪辑（timeline_apply）每条 op 各占一个撤销条目，要整批退回就把 steps 给到条数。',
      check: a => directorCheck('undo', a), run: a => directorRun('undo', a),
    },
    /* ---------- 批量剪辑：编排现有四个桥 op，不新增桥 op ----------
       模型只需要「一次把这条链做完」；每次 run 自带撤销窗（一条 = 一个撤销条目），
       中途失败时助手逐条 undo 退回。任一条不合法在画卡片之前就整批拒绝。 */
    timeline_apply: {
      arg: '{ "ops": [ { "op": "select|cut|set", ...那一条 op 自己的参数 }, … ] }',
      title: '一次做完一串剪辑（导演台）',
      doc: '把多条剪辑合成一次提交：ops 里每条的 op 只能是 select / cut / set（字幕改动不进来，走 subtitle_*）。'
        + 'cut 要带 way（split/left/right/remove/duplicate/merge，split/left/right 还要 at）；'
        + 'set 要带 kind 与要改的字段。整批先全部校验，有一条不对就一条都不做；'
        + '通过后逐条执行，每条一个撤销条目（undo_edit 退一步是一条）。'
        + '典型用法：先 cut 切开，再对后半段 set speed。',
      check: timelineApplyCheck, run: timelineApplyRun,
    },
    /* ---------- 字幕三条写动作：都落桥的 set + kind:'subtitle' ----------
       字幕挂在整份成片上，时间就是成片秒（与 SRT / 导出同一把尺子）。 */
    subtitle_update: {
      arg: '{ "id": "可选：单条字幕 id", "text": "可选", "start": 0.5, "end": 2.4, "position": "top|middle|bottom", "highlight": true, "remove": false, "entries": [ { "text": "…", "start": 0, "end": 2.4, "position": "可选" } ], "regenerate": true }',
      title: '改字幕（导演台）',
      doc: '改字幕：单条给 id + 要改的字段（text / start / end / position / highlight / remove，时间都是**成片秒**，多字段一起给算一次编辑）；'
        + '整轨给 entries（[{text,start,end,position?}]，成片秒，整份替换）或 regenerate:true（按配音补齐**还没挂字幕**的块，'
        + '已挂的不动）。贴 SRT 用 subtitle_import_srt，按字数重切用 subtitle_resegment。改完要重新导出才是新的那一份。',
      check: subtitleUpdateCheck, run: a => subRunWith({}, a),
    },
    subtitle_resegment: {
      arg: '{ "maxChars": 14 }',
      title: '按每行字数重切字幕（导演台）',
      doc: '把成片现有字幕按每行最多 maxChars 个字重新分段（内容不变，时间按字数比例分）。'
        + '除 maxChars 外不要带别的字段。',
      check: subtitleResegCheck, run: a => subRunWith({}, a),
    },
    subtitle_import_srt: {
      arg: '{ "text": "整份 SRT 正文", "assetId": "可选：本机那份 .srt 的资产号" }',
      title: '导入 SRT（导演台）',
      doc: '把一份 SRT 灌进成片字幕：正文里的时间就是**成片秒**（与轨道、导出同一把尺子）。'
        + 'text 直接贴正文，或给本机资产号 assetId 让页面去读那一份。上限 2MB / 5000 条。',
      check: subtitleImportCheck, run: subtitleImportRun,
    },
    /* ---------- 转写（花钱/长任务）与导出（长任务 / 写资产库）---------- */
    media_transcribe: {
      arg: '{ "take": 1, "shot": 1, "assetId": "可选", "src": "可选", "language": "zh", "route": "auto|browser|local|service" }',
      title: '提交一次语音转写（导演台）',
      doc: '对某一镜选用的画面（或指定资产）里的音轨做一次语音识别，回任务号（在线与本地路线提交即回，'
        + '浏览器内路线要等本页 worker 跑完才回）：状态与分段结果用 media_transcription 读。'
        + '走哪条路由语音识别设置决定，回执会照实说：'
        + '浏览器内 Whisper 与本地路线不扣费（浏览器路线首次要先下几百 MB 模型，可能等几分钟），只有在线路线按次计费。'
        + '结果**不会**自动改写台词或字幕，要落进字幕得再用 subtitle_update。',
      check: mediaTranscribeCheck, run: mediaTranscribeRun,
    },
    export_start: {
      arg: '{ "format": "' + EF.ids().join('|') + '" }',
      title: '开始一次导出（导演台）',
      doc: '按当前时间线导出：' + EF.list().map(f => f.id + '=' + f.doc).join('；')
        + '。只回记录号，进度用 export_status 查。导出始终本机优先：已有当前成片不会重联合成。'
        + 'project 会在本机资产库下的 FCPXML工程/ 生成持久工程目录（project.fcpxml + media/ + '
        + 'subtitles.srt + missing.txt，不写 zip），不启动任何剪辑软件，导入那一步由用户在自己的软件里完成。',
      check: exportStartCheck, run: exportStartRun,
    },
    export_save_to_assets: {
      arg: '{ "name": "export_list 里的文件名", "title": "可选：资产显示名" }',
      title: '把导出的那份存进本机资产库（导演台）',
      doc: '从**本次页面会话**里刚合成的那份成片字节存进本机资产库（读会话 Blob 缓存，走 Api.saveLocalAsset；'
        + '不是从渲染目录按文件名复制，刷新页面后缓存就没了，得重新导出一次成片）。'
        + '**保存为新资产，不会删原文件，也没法撤销**（重复存同一份会认成已有那条，不会堆两份）。',
      check: exportSaveCheck, run: exportSaveRun,
    },
  };

  /* 工具的作用域与参数形状：目录本体仍只有 TOOLS / ACTS 一张表，这里只补
     「哪些页面能用」与「参数长什么样」两项，供 ActionRegistry.list 与提示词过滤共用。
     跨页硬调不静默执行 —— runTool 与注册表都会按当前 route 拒绝并说明先切页。 */
  return { ACTS };
}
