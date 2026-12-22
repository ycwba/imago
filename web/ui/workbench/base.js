/* 工作台公共任务层 · 状态与格式化：状态文案/判定只有这一份，门面 web/ui/workbench.js 装配。 */
export const esc = s => window.esc(s);          // 唯一实现在 ui-pure.js
export const kindRank = t => window.mediaKindRank(t);   // 文件类型档位顺序的唯一实现在 ui-pure.js

/* ---------- 状态：三台共用同一套文案与判定 ----------
   文案表尽量把各家平台的措辞都收进来（succeeded / success / completed、queued / pending / waiting…），
   否则卡片上会直接摆一个英文原词，看着像状态没解析出来。 */
export const ST = {
  creating: '创建中', created: '创建中', init: '创建中', initialized: '创建中', submitted: '已提交',
  queued: '排队中', queue: '排队中', queuing: '排队中', pending: '排队中', waiting: '排队中', scheduled: '排队中',
  running: '生成中', processing: '生成中', progress: '生成中', synthesizing: '合成中',
  succeeded: '已完成', succeed: '已完成', success: '已完成', successful: '已完成',
  done: '已完成', completed: '已完成', complete: '已完成', finished: '已完成', ready: '已完成',
  failed: '生成失败', fail: '生成失败', error: '生成失败', aborted: '已中止', rejected: '被拒绝',
  uncertain: '结果未知',
  cancelled: '已取消', canceled: '已取消', expired: '已过期', invalid: '无效',
};
/* 兜底词表：判定的**唯一判据**是 api.js 的 Api.classifyStatus（它认 registry 的 statusMap），
   下面这两份补的是「这一个词平台没进 statusMap」那一种，不是「api.js 没加载」那一种
   （api.js 由外壳静态加载，页面脚本顺序不该成为判据）。 */
const RUNNING = ['creating', 'created', 'init', 'initialized', 'submitted', 'queued', 'queue', 'queuing',
  'pending', 'waiting', 'scheduled', 'running', 'processing', 'progress', 'synthesizing'];
const FAILED = ['failed', 'fail', 'error', 'aborted', 'rejected', 'cancelled', 'canceled', 'expired', 'invalid'];
export const cls = s => Api.classifyStatus(null, s);
/* 空状态不算「活的」：本地记录刚建出来时 status 可能还没写，判成在跑会让轮询器永远扫它。 */
export const norm = s => String(s == null ? '' : s).trim().toLowerCase();
export const stLive = s => { const t = norm(s); if (!t) return false;
  const c = cls(t); return c ? (c === 'running' || c === 'queued') : RUNNING.includes(t); };
export const stBad = s => { const t = norm(s); if (!t) return false;
  const c = cls(t); return c ? c === 'failed' : FAILED.includes(t); };

/* ---------- 本地历史：统一 key / 上限，各台都走这一份 ---------- */

export function createWbStatus() {
  return {
    stText(s) { const t = norm(s); return ST[t] || s || ''; },
    /* 活 / 失败的判定只看状态串，页面别再自己列 ['failed','cancelled'] 这种词表
       （少一个同义词就会把已完成的任务画成失败，或者把在跑的任务从轮询集合里漏掉）。 */
    stLive,
    stBad,
    isRunning(t) { return !!t && stLive(t.status); },
    isFailed(t) { return !!t && stBad(t.status); },
    /* 「提交结果未知」：平台可能已经受理。不是失败，所以不许画成一按就重发的普通「重试」。 */
    isUncertain(t) { return !!t && cls(norm(t.status)) === 'uncertain'; },

    /* ---------- 卡片身份键（右栏 DOM 复用、详情展开状态、灯箱定位都靠它） ----------
       以前各页写成 `vid || assetId || prompt`：同一段提示词提交两条、两条又都没有任务号时
       （详情 404 后页面会把 vid 清空），两张卡撞同一个键 —— Wb.cards 认成同一张，
       展开状态和内容互相串（表现为「卡片点详情串到另一条」「两条任务显示同一张图」）。
       兜底因此换成「平台 + 创建时间 + 提示词长度与前缀」：这三项都来自平台返回的那条记录，
       刷新列表后仍能稳定复现，同时几乎不可能撞车。
       ids：本页字段优先级（图片台一条任务出多张图，asset_id 必须排在 gen_id 前）。 */
    taskKey(t, ids) {
      if (!t) return '';
      const cand = ids || [t.vid, t.gen_id, t.genId, t.asset_id, t.assetId, t.taskId, t.id];
      const id = cand.find(v => v != null && String(v) !== '');
      if (id != null) return 'i:' + String(id);
      const p = String(t.prompt || '');
      return 'x:' + (t.provider || t.providerName || '') + ':' + (t.ts || 0) + ':' + p.length + ':' + p.slice(0, 40);
    },

    /* ---------- 文件大小 ---------- */
    /* 统一的体积文案（原来只有图片台有，三台各写一份迟早会不一致） */
    /* 与 ui.js 的 window.fmtBytes 逐字相同（同一个守卫、同一个换算循环），只差形参名。
       原来是第三份，ui.js 那份的注释写着「界面各处共用一份」，这里没跟上。
       走惰性查找而不是模块顶层引用：这样模块加载顺序不用动。 */
    fmtSize(bytes) { return window.fmtBytes(bytes); },

    /* ---------- 时间文案（全站一份） ---------- */
    /* 「跑了多久」那一行的写法。原来有三份逐字相同的式子：详情面板这一处、下面 1289 行那个每秒重画的
       计时器、导演台的候选卡。三份会各自漂（比如「不足一分钟要不要写 0 分」这种口径），
       而它恰好是最容易「改了一处、另外两处没人知道」的那类文案。 */
    fmtSec(sec) {
      const s = Math.max(0, Math.round(Number(sec) || 0));
      return s >= 60 ? Math.floor(s / 60) + ' 分 ' + (s % 60) + ' 秒' : s + ' 秒';
    },
    /* 播放器上那行 mm:ss。导演台三处各抄过一份同样的 padStart 式子（剪辑甲板 / 候选播放器 / 插针跳转后
       的读数），一处改成就同时显示 1:05 与 01:05 两种写法。
       函数体**不许用 `this`**：导演台把它包成 `fmtClock: (...a) => Wb.fmtClock(...a)`（engine.js 递给
       play / timeline 那一层的依赖表），脱离对象调用时 `this` 是 undefined（拿对象方法当裸函数调的那一类坑）。 */
    fmtClock(t) {
      const v = (!isFinite(t) || t < 0) ? 0 : Number(t);
      /* 这一行刻意保留 `padStart(2, '0') + ':' + padStart(2, '0')` 那个原始形状（不抽 `p2`）：
         播放器读数是全站唯一一份手拼 mm:ss（「格式化」），形状保持一眼认得出。 */
      return String(Math.floor(v / 60)).padStart(2, '0') + ':' + String(Math.floor(v % 60)).padStart(2, '0');
    },
    /* 实测某个媒体文件的体积 —— 上游接口基本都不返回体积（实测 VGENV / SparkCine 都没有），
       而下载整个文件只为量一下大小显然不行。这里只发一个 Range: bytes=0-0 的探测请求：
       服务端会回 Content-Range: bytes 0-0/<总大小>，拿到头就立刻断开，不下载正文。
       外部链接走代理的 /getv（同源，所以 JS 读得到这些响应头）。结果按 URL 缓存。 */
    _sizes: new Map(),
    async mediaSize(src) {
      const s = String(src || '');
      if (!s) return 0;
      if (this._sizes.has(s)) return this._sizes.get(s);
      const url = /^https?:/i.test(s) ? '/getv?url=' + encodeURIComponent(s) : s;
      const ctl = new AbortController();
      try {
        const r = await fetch(url, { headers: { Range: 'bytes=0-0' }, signal: ctl.signal });
        /* 只认 206（服务端支持 Range，响应头是 bytes 0-0/总长）与 200（忽略 Range、回整份）。
           416 / 403 这类错误响应的 content-length 是错误页的大小，拿它当体积会显示成错的值。 */
        if (r.status !== 206 && r.status !== 200) { ctl.abort(); return 0; }
        const cr = r.headers.get('content-range') || '';
        const total = /\/(\d+)\s*$/.exec(cr);
        let size = total ? Number(total[1]) : Number(r.headers.get('content-length') || 0);
        ctl.abort();                       // 只要响应头，正文不要
        if (!Number.isFinite(size) || size <= 0) return 0;   // 拿不到就当没有，不显示
        if (this._sizes.size > 200) this._sizes.clear();
        this._sizes.set(s, size);
        return size;
      } catch { return 0; }
    },
    /* 设置页「清空缓存」：体积探测结果（每条地址一次 Range 请求）也是缓存，清掉下次重新探 */
    clearSizes() {
      const n = this._sizes.size;
      this._sizes.clear();
      return n;
    },
  };
}
