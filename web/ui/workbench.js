/* ============================================================================
   workbench.js —— 三个工作台（图片 / 视频 / 语音）的公共任务层
   ---------------------------------------------------------------------------
   为什么要有这个文件：这三个页面 80% 的行为是同一件事 —— 拉任务、轮询状态、
   渲染卡片、取消 / 重试 / 删除、保存产物、分页搜索、本地历史。以前每个页面各写
   一套，于是同一个功能出现三种行为（例如「取消」只有视频台有，「重试」图片台没有，
   历史条数上限三个台各不相同）。这里把它收敛成一份实现，三个页面共用。

   用法（页面里）：
     Wb.ST              状态文案（三台统一）
     Wb.isRunning(t) / Wb.isFailed(t) / Wb.stText(s)
     Wb.actsHTML(t, o)  卡片底部那排按钮的 HTML（顺序/文案/危险色三台一致）
     Wb.actsHTML(t, { items })  非任务卡的私有动作条也走这一份（结构 / 危险色 / 转义一致）
     Wb.bindActs(el, t, o)  给上面那排按钮接线（取消/重试/删除都带确认与报错）
     Wb.favBtnHTML(e) / Wb.bindFavBtn(el, e)  卡面那颗星（★ 收藏），资产库与工作台共用
     Wb.History.read(kind) / Wb.History.write(kind, list)   带版本与上限的本地历史
     Wb.Blobs.put(k, blob) / get(k) / del(k)               大文件（参考音频等）存 IndexedDB
     Wb.blob(url) / Wb.save(url, name)                       产物下载（先判 HTTP 状态，再走浏览器默认下载）
     Wb.poller({...})   轮询器：没任务就休眠、连续失败会提示并退避、切走标签页自动暂停
     Wb.searchNote(n)   搜索框旁的「仅筛选已加载的 N 条」说明
     Wb.ready({...})    生成按钮的就绪状态：禁用 + 悬停说明一直在，按钮下方那行原因等用户动过手才显示
     Wb.thumbs.*        缩略图缓存（视频首帧 + 图片，全站共用一份）
     Wb.vframe.*        浏览器内取视频帧（首帧槽位选视频 / 接上一镜尾帧，共用一份）
   ========================================================================== */
/* 实现按域拆在 web/ui/workbench/（base 状态格式化 / history 历史与大文件 /
   filter 筛选工具条 / viewport 视口与页头 / vframe 取帧 / thumbs 缩略图 /
   detail 详情 / actions 保存与就绪 / cards 卡片族 / poller 总线与轮询 /
   pager 分页计数 / split 分栏 / lightbox 灯箱），本文件只装配 Wb 门面：
   对外接口、键序与加载契约（脚本 load 完 Wb 即完整）不变，调用方零改动。
   本文件是 ESM：静态 import 域文件，routes.js 的补载器按 module 挂载，
   域文件字节由路由表 chunk 预取（modulepreload 只取字节不执行）。 */
import { esc, kindRank, ST, createWbStatus } from './workbench/base.js';
import { createWbHistory } from './workbench/history.js';
import { createWbFilter } from './workbench/filter.js';
import { createWbViewport } from './workbench/viewport.js';
import { createWbVframe } from './workbench/vframe.js';
import { createWbThumbs } from './workbench/thumbs.js';
import { createWbDetail } from './workbench/detail.js';
import { createWbActions } from './workbench/actions.js';
import { createWbCards } from './workbench/cards.js';
import { createWbPoller } from './workbench/poller.js';
import { createWbPager } from './workbench/pager.js';
import { createWbSplit } from './workbench/split.js';
import { createWbLightbox } from './workbench/lightbox.js';

const ctx = { esc, kindRank, ST };
const status = createWbStatus();
const history = createWbHistory();
const filter = createWbFilter(ctx);
const viewportBag = createWbViewport();
const shared = { ...ctx, anchorCardFocus: filter.anchorCardFocus, emptyHTML: filter.emptyHTML, viewport: viewportBag.viewport };
const vframe = createWbVframe();
const thumbs = createWbThumbs(ctx);
const detail = createWbDetail(ctx);
const actions = createWbActions();
const cards = createWbCards(shared);
const poller = createWbPoller();
const pager = createWbPager(shared);
const split = createWbSplit();
const lightbox = createWbLightbox(ctx);

window.Wb = {
  ST,
  emptyHTML: filter.emptyHTML,
  filterBar: filter.filterBar,
  kindFilter: filter.kindFilter,
  viewport: viewportBag.viewport,
  pageHead: viewportBag.pageHead,
  stText: status.stText,
  stLive: status.stLive,
  stBad: status.stBad,
  isRunning: status.isRunning,
  isFailed: status.isFailed,
  isUncertain: status.isUncertain,
  taskKey: status.taskKey,
  fmtSize: status.fmtSize,
  fmtSec: status.fmtSec,
  fmtClock: status.fmtClock,
  _sizes: status._sizes,
  mediaSize: status.mediaSize,
  clearSizes: status.clearSizes,
  History: history.History,
  Blobs: history.Blobs,
  vframe: vframe.vframe,
  thumbs: thumbs.thumbs,
  detail: detail.detail,
  blob: actions.blob,
  save: actions.save,
  downloadList: actions.downloadList,
  multi: cards.multi,
  expand: cards.expand,
  plateHTML: cards.plateHTML,
  playableMediaHTML: cards.playableMediaHTML,
  bindCardPlay: cards.bindCardPlay,
  audioPlateHTML: cards.audioPlateHTML,
  audioDur: cards.audioDur,
  promptViews: cards.promptViews,
  taskHTML: cards.taskHTML,
  actsHTML: cards.actsHTML,
  bindActs: cards.bindActs,
  busEmit: poller.busEmit,
  busOn: poller.busOn,
  busRefresh: poller.busRefresh,
  favEntryOf: cards.favEntryOf,
  favBtnHTML: cards.favBtnHTML,
  bindFavBtn: cards.bindFavBtn,
  poller: poller.poller,
  searchNote: pager.searchNote,
  _loadNote: pager._loadNote,
  loadNote: pager.loadNote,
  cards: cards.cards,
  pager: pager.pager,
  tally: pager.tally,
  viewToggle: pager.viewToggle,
  split: split.split,
  lbDetail: lightbox.lbDetail,
  lbBar: lightbox.lbBar,
  lightbox: lightbox.lightbox,
  ready: actions.ready,
  cancelTask: actions.cancelTask,
  cancelWhyNot: actions.cancelWhyNot,
};



/* 三个工作台（<body class="wb2">）的分栏拖拽统一在这里装：
   页面不各写一遍，就不会出现某一页忘了装、切过去占比行为不一样。三页共用 wb_split 这一个键。 */
(function () {
  const boot = () => {
    if (!document.body || !document.body.classList || !document.body.classList.contains('wb2')) return;
    try {
      window.Wb.split.enable({
        box: '.layout', key: 'wb_split',
        cols: [{ el: '.col-left' }, { el: '.col-right' }],
        handles: [{ left: 0, right: 1, resize: 0, varName: 'sp0', min: 300, max: 900 }],
      });
    } catch (e) { console.warn('[Wb] 分栏拖拽初始化失败（不影响使用）：', e && e.message); }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

/* 页面池的「前台 / 后台」：抽帧队列与后台缩图只在看得见时跑。
   旧页面在 iframe 里（事件由外壳投到它自己的 window），Vue 页面与外壳同文档，
   只在切走时收到一条 visible:false —— 两种形态共用同一个语义。 */
(function () {
  const apply = v => { try { Wb.thumbs.setVisible(v); } catch (e) {} };
  window.addEventListener('spa:page', e => apply(!(e.detail && e.detail.visible === false)));
  document.addEventListener('visibilitychange', () => apply(!document.hidden));
  /* 这份模块可能比页面池晚加载：那时已经错过「现在藏着」那一条事件；
     后台标签页里首次加载也收不到 visibilitychange。 */
  if (window.__spaActivity ? !window.__spaActivity.visible() : document.hidden) apply(false);
})();
