/* 助手跨域状态与常量：键名 / 上限 / 表格 / 会话与队列的活绑定只有这一份，
   各域读导出的活绑定（裸名与拆分前同一闭包里一致），写走 setter。
   域内自有状态仍住各域工厂里，不进这一份。 */
export const EF = window.ExportFormats;   // 导出格式表（web/domain/export-formats.js）：枚举 / 文案 / 校验都从它来

export const KEY = 'ai_chat';                 // 对话记录（Store 信封，跟着 .data 镜像走）
export const K_XY = 'ai_chat_xy';             // 悬浮球位置（{x,y}，拖动结束才落盘）
export const K_FILES = 'ai_chat_files';       // 附件的「身份」：名字 / 类型 / 本机资产地址（字节要么在本机资产里，要么是文本快照）
export const K_REFS = 'ai_chat_refs';         // 拖进来的素材引用：号 / 地址 / 类型（字节不预取，助手要看时自己取）
export const K_AUTO = 'ai_chat_auto';         // 「执行前不用我点确认」：只跳过那一下点击，校验与卡片照旧
export const K_SNAP = 'ai_chat_snap';         // 「拖到边上就吸住」（默认开；设置页那一项关掉 = 存 '0'）
export const K_WATCH = 'ai_chat_watch';       // 助手提交、还在等结果的任务 + 球上没看的条数（本机的事，不出网）
export const K_W = 'ai_chat_w';               // 抽屉宽度（本机窗口的事，不进 .data 镜像）
export const K_H = 'ai_chat_h';               // 浮窗高度（同上；固定档撑满，不用它）
export const K_DOCK = 'ai_chat_dock';         // 固定到右侧（把页面挤到左边）；本机窗口的事，不进 .data 镜像
export const K_NOTICE = 'ai_chat_notice';     // 「出结果弹系统通知」：要浏览器授权，授权按钮在设置页那一卡
export const K_REF_SEND = 'ai_chat_ref_send'; // 「引用发给助手时带哪些字段」：默认全带，设置页「AI 助手」那张卡上改
/* 这一档只裁**给模型看的那份清单**（refBlock）：
   工具侧（asset_open 按序号取）读的是这一轮真正发出去的那份完整记录，
   裁了清单也不影响助手按序号把字节取回来 —— 序号与清单始终是同一份。
   拖进来的东西、输入框里的高亮、消息下方那排记录，一样都不受它影响。 */
export const REF_SEND_MODES = ['all', 'image', 'task', 'asset', 'name'];
export const refSend = () => {
  const v = String(window.LS.get(K_REF_SEND) || 'all');
  return REF_SEND_MODES.indexOf(v) >= 0 ? v : 'all';
};
export const autoRun = () => window.LS.get(K_AUTO) === '1';
export const CAP = 60;                        // 单个会话的记录条数上限
export const SESS_CAP = 40;                   // 会话数上限（超了丢最久没用的那个，当前这条永远不丢）
export const TOOL_OUT = 7000;                 // 单条查询结果喂回模型的字数上限
export const CTX_ROOM = 20000;                // 一轮回答里查询结果最多占多少 tokens（次数不设上限，兜底的是上下文，见 addCtx）
export const STALE_MAX = 2;                   // 同一个查询连着问几遍还没换内容就算它卡住了 —— 唯一的兜底，不写进提示词
export const HIST = 14, HIST_EACH = 900;      // 带进上下文的最近条数 / 每条截断
export const READ_DEF = 6000, READ_MAX = 20000;
export const TURNS_CAP = 80;                  // 每个会话保留的结构化回合数（正文仍按 CAP 裁）
export const ACTS_CAP = 100;                  // 每个会话保留的动作回执条数（下面 save() 里裁）
export const RESULT_MAX = 8 * 1024;           // 超过这个字节的查询结果落 chatResults，turn 只存 id/大小/预览
export const RESULT_PAGE = 6000;              // tool_result_read 一页的字数
export const RESULT_KEEP = 40;                // 每个会话最多保留几份长结果（旧的先删）
/* 本机那份「首屏缓存」有两处：工作台合并成一张页之后是 `studio_tasks_cache_v1` 一份，
   资产库（与导演台的素材目录）另写 `assets_cache_v1` 一份。两个都要报，
   否则助手说「本机只有 N 条历史」而资产库明明开着几百条。 */
export const CACHES = { studio_tasks_cache_v1: '工作台历史', assets_cache_v1: '资产库首屏缓存' };
/* scope → 条目上的 type 字段（AssetLib.normalize 写的是中文媒体类型） */
export const SCOPE_TYPE = { image: ['图片'], video: ['视频'], audio: ['音频', '音乐'] };
export const TEXT_EXT = /\.(txt|md|markdown|json|jsonl|csv|tsv|log|ini|conf|ya?ml|toml|js|ts|tsx|jsx|css|scss|html|xml|srt|vtt|ass|py|sh|bat)$/i;
/* Api.createBody 认的标准字段名（其余参数走 params 透传，但必须由型号声明过） */
export const STD = { count: 'max_outputs', duration: 'durations', res: 'resolutions', ar: 'aspect_ratios',
  quality: 'qualities', tier: 'tiers', format: 'output_formats' };
export const VAL_ZH = { count: '张数/条数', duration: '时长（秒）', res: '分辨率', ar: '画幅', quality: '质量档', tier: '档位', format: '输出格式' };
export const LOCAL_SRC = /^\/asset\//;   // 本机资产地址的形状（附件字节来源判据，chat-tools 共用）
export const STUDIO_T = { video: 'video', image: 'image', audio: 'audio' };

export let REG = null;
export let msgs = [];
export let live = null;                       // 正在流式写出的那条（换页要把已写的字落盘）
export let liveEl = null;                     // 那条气泡的 DOM 节点：paint() 全量重画后要把它原样挂回去
/* 一次 send 从「发请求」到「收据画完」的整个区间（不只是正在流式写字的那一段）。
   两轮工具之间 live 是 null，只判 live 的话那个空档里能切会话：bind() 把
   msgs / acts / turns 三个引用换成另一段的，剩下的字与落盘就全写进了别的会话。 */
export let sending = 0;
export let aborter = null;
export let files = [];                        // 输入框上**还没发出去**的附件（内存 File + 本机资产地址）
/* 这一轮真正发出去的那一份。发完就把 files 清空，但这一轮还得继续用它 ——
   compose() 的 fileBlock() 与 attachImages() 读的是这个，不是 files。
   分成两个是因为它们是两件事：files 是「草稿」，这个是「这条消息带了什么」。
   这里带的是活的 File / blob: 引用（只在 send() 期间存在，绝不落盘）。 */
export let roundFiles = null;
/* 拖进来、还没发出去的素材引用（与 files 同族）。拖动时同时做两件事：
   进这个队列 + 往输入框追加一行 [引用素材：…]；**真相是队列** —— 用户把那一行改掉/删掉，
   模型这一轮仍按队列拿到它（回执会明说），因为队列才是「用户指的是哪一条」。 */
export let refs = [];
export let roundRefs = null;                   // 这一轮真正发出去的那一份（清草稿之后 refBlock 还要用它）
export const ctxRefs = () => (roundRefs && roundRefs.length) ? roundRefs : refs;
/* 助手这一头能看到的附件 = **这一轮真正发出去的那份**，没有就退回输入框上的草稿。
   所有读附件的地方（files 查询 / read_file / 生成卡片的 inputs 解析 / overview / doctor）
   一律走它 —— 直接读 files 的话，发完清空草稿就会让下一轮的 read_file 和
   「拿附件 0 当参考图提交」当场找不到东西，而那正是「文件发出去之后就不好使了」的另一半。 */
export const ctxFiles = () => (roundFiles && roundFiles.length) ? roundFiles : files;
/* 会话表：{ v:3, cur:会话号, list:[{id,title,at,msgs,acts,turns}] }。
   msgs / acts / turns 仍然是模块级变量，切换会话时整体重新指向当前那一份 ——
   这样「提交任务的结果」也跟着会话走，刷新后还在（以前 acts 是纯内存的 const，
   一刷新就没了，用户追问「刚才那个任务怎么样了」助手必然答不上来）。
   turns 是 v3 新增的结构化回合索引（工具 / 动作 / 改动 / 来源），旧消息仍按
   msgs 的气泡渲染；v2 数据读进来时 turns 只是空数组，不重写历史。 */
export let SESS = { v: 3, cur: '', list: [] };
export let acts = [];                         // 当前会话里发生过的动作（接回下一轮上下文，随会话落盘）
export let turns = [];                        // 当前会话的结构化回合（v3；v2 会话为空）
export const el = {};
/* ---------- 小工具 ---------- */
export const esc = s => window.esc(s);
export const cap = (v, n) => { const s = String(v == null ? '' : v); return s.length > n ? s.slice(0, n) + '…（共 ' + s.length + ' 字，截断了）' : s; };
export const num = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };
export const when = t => window.fmtWhen(Number(t) || 0);
export function $(id) { return document.getElementById(id); }

/* 机器契约与文字工具的就绪态：page 域装配时发起加载、send 域发送前等它，
   所以住跨域状态（初值与拆分前一致，加载那一拍仍在 page 工厂里）。 */
export let contractTexts = {};
export let contractsReady = null;
export let tokenOf = s => String(s == null ? '' : s).length;
export let redactOf = s => s;
export let textUtilReady = null;
/* 固定档面板宽：shell 域读、mount 域拖宽时写。 */
export let dockW = 420;

/* 跨域可变状态的写入口只有 setter（导入绑定不能直接赋值）；setter 回新值，
   与拆分前赋值表达式的值一致。 */
export function setChatREG(v) { return (REG = v); }
export function setMsgs(v) { return (msgs = v); }
export function setChatLive(v) { return (live = v); }
export function setLiveEl(v) { return (liveEl = v); }
export function setSending(v) { return (sending = v); }
export function setAborter(v) { return (aborter = v); }
export function setFiles(v) { return (files = v); }
export function setRoundFiles(v) { return (roundFiles = v); }
export function setRefs(v) { return (refs = v); }
export function setRoundRefs(v) { return (roundRefs = v); }
export function setSESS(v) { return (SESS = v); }
export function setActs(v) { return (acts = v); }
export function setTurns(v) { return (turns = v); }
export function setContractsReady(v) { return (contractsReady = v); }
export function setTokenOf(v) { return (tokenOf = v); }
export function setRedactOf(v) { return (redactOf = v); }
export function setTextUtilReady(v) { return (textUtilReady = v); }
export function setDockW(v) { return (dockW = v); }
