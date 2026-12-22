/* 工作台跨域可变状态：各域（core / models / slots / params / polish / submit /
   history-* / boot）共读共写的那批变量只住这一份，读走导出的活绑定（裸名与拆分前一致），
   写走同名 setter（导入绑定不能直接赋值）。
   页面每次挂载 runPage 先 resetStudioState() 回到初值，与拆分前「闭包里新建一份」同义；
   域内自有状态仍住各域工厂里，不进这一份。 */
/* 每一档只点一次名：`zh` 既画在分段开关上，也拼进提交按钮那一句（`生成` + `zh`）。 */
export const TYPES = {
  video: { zh: '视频', provKind: 'video', adv: '高级设置' },
  image: { zh: '图像', provKind: 'image', adv: '生成设置' },
  audio: { zh: '音频', provKind: 'audio', adv: '合成设置' },
};
export const TYPE_LIST = ['video', 'image', 'audio'];

function newState() {
  return {
    model: '',                                  // '平台id::型号id'
    prompt: '',
    style: '',                                  // 音色设计模型的风格描述
    topBools: {},                               // 平台顶层开关（create.topBools）的当前值，按类型各存一份
    shape: {},                                  // create.shapeFields 声明的顶层非布尔字段
    autoVals: {},                               // 「上次是界面自动填的」——只记值
    touched: {},                                // 用户亲手点过哪些控件（键 = 控件 id）
    liveModels: null,                           // 语音台现取的型号：{ 平台id: [型号] }
    inputs: { image: [], video: [], audio: [], frame_first: [], frame_last: [] },
    combo: '',                                  // 选中的「输入模式」（Capabilities.combos 的一条 id）
    lastModelId: '',                            // 参数面板上一次是给哪个型号画的
  };
}

export let TYPE = '';
export let REG = { providers: [] };
export let ST = { video: newState(), image: newState(), audio: newState() };
export const cur = () => ST[TYPE];

/* 清空撤销快照（core 写、params 的清空接线读） */
export let clearedShot = null;
export let clearedTimer = 0;

/* 素材槽现状（slots 维护，paintLeft 与右栏读） */
export let slots = [];
export let slotLastErr = '';
export let overSlot = null;

/* 提交进行中计数（params 判定、submit 增减） */
export let submitting = 0;

/* 右栏历史数据（history-data 维护，卡片与工具区读） */
export let serverEntries = [];
export let serverHasMore = true;
export let serverErrs = {};
export let audioTasks = [];
export let searchQ = '';
export let filterKind = 'all';
export let aiPick = null;
export let aiRank = null;
export let aiWhy = '';
export let aiChipHost = null;
export let aiBtnEl = null;
export let aiAsked = false;   // 正在问 AI：回包落定时要把「这句话已经消化过」登记给公共搜索条
export let mergedBatch = null;
export let hiddenCloud = 0;

/* 多选态与滚动续拉（history-cards / history-tools / boot） */
export let multiMode = false;
export let pullMore = null;

/* 写入口：与上面每个 let 一一对应，只赋值不做别的。 */
export function setTypeValue(v) { TYPE = v; }
export function setReg(v) { REG = v; }
export function setClearedShot(v) { clearedShot = v; }
export function setClearedTimer(v) { clearedTimer = v; }
export function setSlots(v) { slots = v; }
export function setSlotLastErr(v) { slotLastErr = v; }
export function setOverSlot(v) { overSlot = v; }
export function setSubmitting(v) { submitting = v; }
export function setServerEntries(v) { serverEntries = v; }
export function setServerHasMore(v) { serverHasMore = v; }
export function setServerErrs(v) { serverErrs = v; }
export function setAudioTasks(v) { audioTasks = v; }
export function setSearchQ(v) { searchQ = v; }
export function setFilterKind(v) { filterKind = v; }
export function setAiPick(v) { aiPick = v; }
export function setAiRank(v) { aiRank = v; }
export function setAiWhy(v) { aiWhy = v; }
export function setAiChipHost(v) { aiChipHost = v; }
export function setAiBtnEl(v) { aiBtnEl = v; }
export function setAiAsked(v) { aiAsked = v; }
export function setMergedBatch(v) { mergedBatch = v; }
export function setHiddenCloud(v) { hiddenCloud = v; }
export function setMultiMode(v) { multiMode = v; }
export function setPullMore(v) { pullMore = v; }

/* 挂载时回到初值：与拆分前每次 runPage 新建闭包变量同义。 */
export function resetStudioState() {
  TYPE = ''; REG = { providers: [] };
  ST = { video: newState(), image: newState(), audio: newState() };
  clearedShot = null; clearedTimer = 0;
  slots = []; slotLastErr = ''; overSlot = null;
  submitting = 0;
  serverEntries = []; serverHasMore = true; serverErrs = {}; audioTasks = []; searchQ = ''; filterKind = 'all'; aiPick = null; aiRank = null; aiWhy = ''; aiChipHost = null; aiBtnEl = null; aiAsked = false; mergedBatch = null; hiddenCloud = 0;
  multiMode = false; pullMore = null;
}
