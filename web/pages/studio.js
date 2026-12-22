/* 工作台（Vue 3，无构建）—— 由 studio.html 整页迁来。
   视频 / 图像 / 语音三合一：左栏一套表单按类型换内容，右栏是三类型合并的「这一台的生成历史」
   （它不是侧栏那个「资产库」—— 那一页读的是本机存下来的字节，这一栏读的是平台任务记录）。

   迁移方式：组件只负责「这一屏长什么样」（一份静态模板 + 一个根 ref），页面原来那一整段脚本
   原样搬进 `runPage()`，在挂载之后执行一次。这样每一条既有判据（能力驱动、AdvExtras、
   输入模式、拆分片段、轮询器、卡片、分页、存回本机）都逐字保留，不被「重写一遍」漂开。
   与其他已迁移页一致：数据与副作用全部走公共层（Api / Capabilities / AssetLib / AssetLocal /
   Wb / TextAI / InlinePolish / Dropdowns / Toast …），这里不出现第二份实现。

   与旧页面的差异只在「宿主」这一层（都写在对应位置）：
     · `$()` 不再是 document.getElementById，而是本组件根节点下的登记表（data-r / 动态块里的 id）；
     · 类型入口 `?t=` 现在在 hash 上，且要通知外壳（`window.__spaStudioType`）——
       `window.setType(t, fromUser)` 的语义与地址同步照旧；
     · 按类型各存的提示词在切回来时真的恢复（旧页面只存不读，与它自己那句「切回来不该丢」对不上）；
     · 分页那几颗按钮的 id 加 `st` 前缀（同一份文档里还有收藏 / 资产库两套 pgInfo）。 */
import { ref, inject, watch, nextTick, onMounted, onBeforeUnmount } from '../../vue.runtime.esm-browser.prod.js';
import { createBand, createAssetMention, libraryPicChoices, libraryTokenOf } from '../ui/index.js';
import { createCrossCol } from './studio/cross-col.js';
import { createImageSplit } from './studio/split.js';
import { createVideoFill } from './studio/videofill.js';
import { render } from '../render/studio.js';

/* 每一档只点一次名：`zh` 既画在分段开关上，也拼进提交按钮那一句（`生成` + `zh`）。 */
const TYPES = {
  video: { zh: '视频', provKind: 'video', adv: '高级设置' },
  image: { zh: '图像', provKind: 'image', adv: '生成设置' },
  audio: { zh: '音频', provKind: 'audio', adv: '合成设置' },
};
const TYPE_LIST = ['video', 'image', 'audio'];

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

/* 高级设置里三块类型面板的骨架（控件常驻 DOM、换类型只翻 hidden：用户挑过的值原地不动）。 */
const ADV_BODY_HTML =
  /* 每一排都要有 `<id>Wrap` 的包裹层：`paintAdv` 只按这个 id 决定「平台声明了才画」。
     以前这些格子直接挂在 .adv-grid 下、没有包裹 id —— 隐藏那一步永远找不到节点：
     没声明的平台留下一只**空下拉**（VGENV 视频的「生成条数」、SparkCine 视频的「档位」），
     而图像栏写死 hidden 的那几排反过来永远出不来（质量 / 比例 / 数量 / 格式连改都不能改）。
     初始都带 hidden，由第一趟 paintAdv 按声明打开，避免先闪一下空下拉。 */
  '<div class="adv-type" data-t="video">'
  + '<div class="adv-grid">'
  + '<div id="tierWrap" hidden><label>档位</label><select id="tier"></select></div>'
  + '<div id="resWrap" hidden><label>画质</label><select id="res"></select></div>'
  + '<div id="durWrap" hidden><label>时长（秒）</label><select id="dur"></select></div>'
  + '<div id="arWrap" hidden><label>画面比例</label><select id="ar"></select></div>'
  + '</div><div class="adv-grid"><div id="drawWrap" hidden><label>生成条数</label><select id="draw"></select><div class="sel-hint" id="drawHint"></div></div></div>'
  + '<div class="adv-grid" id="boolRows" style="margin-top: var(--sp-8)"></div>'
  + '</div>'
  + '<div class="adv-type" data-t="image" hidden>'
  + '<div class="adv-grid">'
  + '<div id="qualityWrap" hidden><label>质量</label><select id="quality"></select></div>'
  + '<div id="ratioWrap" hidden><label>画面比例</label><select id="ratio"></select><div class="sel-hint" id="ratioHint"></div></div>'
  + '<div id="sizeWrap" hidden><label>尺寸</label><select id="size"></select></div>'
  + '<div id="countWrap" hidden><label>数量</label><select id="count"></select><div class="sel-hint" id="countHint"></div></div>'
  + '<div id="formatWrap" hidden><label>格式</label><select id="format"></select><div class="sel-hint" id="formatHint"></div></div>'
  + '</div></div>'
  + '<div class="adv-type" data-t="audio" hidden>'
  + '<div class="adv-grid">'
  + '<div id="voiceCol"><label>音色</label><select id="voice"></select></div>'
  + '<div><label>输出格式</label><select id="formatA"></select></div>'
  + '</div></div>'
  + '<div class="adv-grid" id="topBools" style="margin-top: var(--sp-8)" hidden></div>'
  + '<div class="adv-grid" id="shapeFields" style="margin-top: var(--sp-8)" hidden></div>';

const StudioView = {
  name: 'StudioView',
  setup() {
    const pageEl = ref(null);
    const activeFile = inject('spaActiveFile', null);
    const spaRoute = inject('spaRoute', null);
    /* 前台判据只有公共层那一份：core/activity.js（外壳挂在 window.__spaActivity）。
       这里原来自己读 `spaActiveFile`：那只说明「路由选中的是这一页」，标签页整页切到后台时
       它照样为真，于是看不见的工作台还在按秒重画「还有几条没落定」那一行。 */
    const isActive = window.__spaActivity.forPage('studio.html');
    let cleanup = null;
    let disposed = false;

    /* 本页自己的节点登记表：模板上 data-r="名字" 的节点，以及被 innerHTML 灌进来的
       `#advBody` 里那批控件（键就是它们原来的 id）。原脚本里的 `$('tier')` 全部照旧能用，
       但一个 document.getElementById 都没有。 */
    const R = {};
    function collectMain() {
      if (!pageEl.value) return;
      pageEl.value.querySelectorAll('[data-r]').forEach(n => { R[n.dataset.r] = n; });
    }
    function collectAdv() {
      const box = R.advBody;
      if (!box) return;
      box.querySelectorAll('[id]').forEach(n => { R[n.id] = n; });
    }
    /* 两颗 AI 按钮由公共层画（外观、那一行字、忙时那句话都只有一份），模板里只留宿主。
       灌完按 id 登记进 R，下面的接线照旧用 `$('polishBtn')` / `$('splitBtn')`。 */
    function paintAiBtns() {
      const ph = R.polishHost;
      if (ph) {
        ph.innerHTML = InlinePolish.btnHTML({ id: 'polishBtn' });
        R.polishBtn = ph.firstElementChild;
      }
      const sh = R.splitHost;
      if (sh) {
        sh.innerHTML = window.aiBtnHTML({ id: 'splitBtn', label: '拆分片段生成', title: '拆成多张图的提示词' });
        R.splitBtn = sh.firstElementChild;
      }
      const hh = R.h3Host;
      if (hh) {
        hh.innerHTML = window.aiBtnHTML({ id: 'h3PolishBtn', label: 'H3 规范优化', busy: '优化中…',
          title: '按 H3 官方提示词规范改写成正式稿（成功后计费，失败不扣）' });
        R.h3PolishBtn = hh.firstElementChild;
      }
    }
    /* 「拆分片段生成」那一排选项（张数 / 拆分维度 / 自定义 + 两颗按钮）由公共层 SplitPlan 画 ——
       导演台右栏的「画面切片规划」用的是同一一份（同一副形状、同一句「张数：…／拆分维度：…」）。
       灌完按 id 登记进 R，下面的接线照旧用 `$('splitCount')`。 */
    function paintSplitOpts() {
      const host = R.splitOpts;
      if (!host) return;
      host.innerHTML = window.SplitPlan.html('wb');
      host.querySelectorAll('[id]').forEach(n => { R[n.id] = n; });
    }

    /* `?t=` 在 SPA 里挂在 hash 上（#studio.html?t=image）；直接打开旧地址时退回 search。 */
    function pageQuery() {
      const h = location.hash || '';
      const i = h.indexOf('?');
      if (i >= 0) return h.slice(i);
      return location.search || '';
    }

    function runPage() {
      const $ = id => R[id] || null;
      const disposers = [];
      const on = (target, ev, fn, opts) => {
        if (!target) return;
        target.addEventListener(ev, fn, opts);
        disposers.push(() => target.removeEventListener(ev, fn, opts));
      };
      let REG = { providers: [] };

      const ST = { video: newState(), image: newState(), audio: newState() };
      const cur = () => ST[TYPE];

      /* 「一键清空」的那份内存快照。清掉的是提示词 / 音色描述 / 参考素材 / 顶层开关，
         一次点错就全没了，所以清前先压一份、按钮翻转成「撤销清空」留 8 秒窗口。
         为什么撤销挂在按钮上而不是 toast 上：Toast 没有按钮位（receipt 只有一句话），
         再为这一件事造一个浮层就是第二套确认机制。
         快照只活在页面里，不落盘：参考素材的 blob: 地址已经释放，但每条浅拷贝仍带着 `file`，
         还原时重新 createObjectURL 就能把缩略图与提交用的字节一起找回来。
         声明放在最前面（而不是清空按钮那一处）：切类型时要能把窗口关掉，而 setType 在启动序列里就被调用。 */
      const CLEAR_UNDO_MS = 8000;
      let clearedShot = null;
      let clearedTimer = 0;
      function clearButtonPaint(undo) {
        const b = $('clearAll');
        if (!b) return;
        iconSet(b, undo ? 'undo' : 'trash', 14);
        btnText(b, undo ? '撤销清空' : '一键清空');
        b.title = undo ? ('把清掉的提示词、素材与参数放回来（' + (CLEAR_UNDO_MS / 1000) + ' 秒内有效）')
          : '清空提示词、素材与参数';
      }
      /* 过期 / 切类型 / 真的撤销了，都走这一条收摊。 */
      function dropClearShot() {
        clearTimeout(clearedTimer); clearedTimer = 0;
        if (!clearedShot) return;
        const m = clearedShot.inputs || {};
        Object.keys(m).forEach(k => (m[k] || []).forEach(releaseItemUrl));
        clearedShot = null;
        clearButtonPaint(false);
      }
      function restoreClearShot() {
        const shot = clearedShot;
        if (!shot) return;
        dropClearShot();
        const back = { image: [], video: [], audio: [], frame_first: [], frame_last: [] };
        Object.keys(back).forEach(k => {
          back[k] = (shot.inputs[k] || []).map(it => {
            const c = Object.assign({}, it);
            if (!c.url && c.file) { try { c.url = URL.createObjectURL(c.file); } catch (e) {} }
            /* 清空那一步把本地字节清掉了：撤销时从内存里那份原键放回去，fileKey 才还有效。 */
            if (c.fileKey && c.file) Wb.Blobs.put(c.fileKey, c.file);
            return c;
          });
        });
        const s = cur();
        s.inputs = back;
        /* 撤销清空：素材回来了，把「已移除」标位一起摘掉，不然刷新后又按批注记录少一批。 */
        Object.keys(back).forEach(k => back[k].forEach(annotsKeep));
        persistInputsSoon();
        s.prompt = shot.prompt; s.style = shot.style;
        s.topBools = Object.assign({}, shot.topBools);
        if ($('prompt')) $('prompt').value = shot.prompt || '';
        syncPromptBack();
        if ($('style')) $('style').value = shot.style || '';
        renderInputArea(); renderParams(); updateMode(); refreshEst(); updateGoState();
        setStatus('<span class="ok">✓ 已撤销清空</span>');
      }

      /* ============================ ① 类型 ============================ */
      function readTypeFromURL() {
        const m = /[?&]t=(video|image|audio)/.exec(pageQuery() || '');
        return m ? m[1] : '';
      }
      let TYPE = '';
      /* 原始请求折叠块：跟着当前类型换标签。面板里只有**将要发出的那一份请求**，
         随表单实时变（预览与提交同一份拼装逻辑；素材槽位在预览里是占位说明）。
         发出去的那一份不回看：完整提示词有 PromptLog 归档。 */
      function paintRawHost() {
        const host = pageEl.value && pageEl.value.querySelector('[data-raw-host]');
        if (!host || !window.RawRequest || !TYPE) return;
        host.innerHTML = RawRequest.liveHTML('studio:' + TYPE);
        RawRequest.bind(host);
        refreshPreview();
      }
      function setType(t, fromUser) {
        if (!TYPES[t]) t = 'video';
        /* 清空快照是「一栏一份」的：切了类型，那一栏的东西与按钮上「撤销清空」指的就不是同一样东西。 */
        if (TYPE && TYPE !== t) dropClearShot();
        TYPE = t;
        writeLS('studio_type', t);
        /* 常驻页面池里切页不 reload：类型变了要让外壳把 hash / 上次页一起改掉，
           否则刷新后会回到进来时那一档，而不是刚才在用的这一档。 */
        try {
          if (typeof window.__spaStudioType === 'function') window.__spaStudioType(t);
          else {
            const u = new URL(location.href);
            if (u.searchParams.get('t') !== t) { u.searchParams.set('t', t); history.replaceState(null, '', u.pathname + u.search + u.hash); }
          }
        } catch (e) {}
        const seg = $('typeSeg'), adv = $('advBody');
        if (seg) seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
        if (adv) adv.querySelectorAll('.adv-type').forEach(b => { b.hidden = b.dataset.t !== t; });
        $('go').textContent = '生成' + TYPES[t].zh;
        $('advTitle').textContent = TYPES[t].adv;
        paintRawHost();
        /* 每种类型各记一份提示词与音色描述：切回来接着写（旧页面只存不读，与它自己那句
           「切类型再切回来，写到一半的东西不该丢」对不上）。三份都在启动时从盘上读一次，
           之后只在输入时写盘 —— 切换时不再回读，免得「清空过又切回来」把旧稿捞出来。 */
        const s = cur();
        if ($('prompt')) $('prompt').value = s.prompt || '';
        syncPromptBack();
        if ($('style')) $('style').value = s.style || '';
        if (fromUser) paintLeft(true);
      }
      $('typeSeg').innerHTML = TYPE_LIST.map(k => '<button type="button" data-t="' + k + '"'
        + (k === (TYPE || 'video') ? ' class="on"' : '') + '>' + TYPES[k].zh + '</button>').join('');
      $('typeSeg').addEventListener('click', e => {
        const b = e.target.closest('button[data-t]');
        if (!b || b.dataset.t === TYPE) return;
        InlinePolish.clear($('polishInline'));
        setType(b.dataset.t, true);
        setStatus('');
      });

      /* ============================ ② 小工具 ============================ */
      const mediaOf = it => ((window.Api && Api.mediaSrc) ? Api.mediaSrc((it && (it.src || it.url)) || '') : ((it && (it.src || it.url)) || ''));
      const srcToDataURL = async src => {
        const r = await fetch((window.Api && Api.mediaSrc) ? Api.mediaSrc(src) : src);
        if (!r.ok) throw new Error('素材读取失败 HTTP ' + r.status);
        return await AssetTransfer.toDataURL(await r.blob());
      };
      const dataURLToB64 = durl => String(durl || '').replace(/^data:[^;]*;base64,/, '');
      /* 左栏状态行（`.wb-dock` 的 stStatus）：上传 / 压缩 / 取帧 / 加入素材 / 提交进度这些
         提示的归属就是这一页，写回面板里就地呈现，不再一律弹到右上角。错误留在行上直到下一次
         状态换掉它；普通回执 5 秒后自己收。极早期壳还没挂上时才退回全局 Toast。 */
      let stStatusT = 0;
      function setStatus(html) {
        const box = $('stStatus');
        clearTimeout(stStatusT);
        if (!box) { Toast.status(html); return; }
        if (!html) { box.hidden = true; box.innerHTML = ''; return; }
        box.innerHTML = window.sanitizeHTML ? window.sanitizeHTML(String(html)) : String(html);
        box.hidden = false;
        const txt = box.textContent.trim();
        if (!txt) { box.hidden = true; return; }
        const bad = !!box.querySelector('.err') || /失败|错误|异常|无法|超过|收不下|不支持|已满|互斥|中断|超时|没能/.test(txt);
        if (!bad) stStatusT = setTimeout(() => { box.hidden = true; box.innerHTML = ''; }, 5000);
      }
      function syncDropdowns() {
        if (window.Dropdowns && pageEl.value) { Dropdowns.build(pageEl.value); Dropdowns.sync(pageEl.value); }
      }
      /* 本地存储只走 `Store` 那一份（信封 / 上限 / 配额提示）。以前这里是裸 localStorage +
         `catch {}`：浏览器存储写满了界面一句话都不说，用户以为「这一档记住了」，刷新又回到默认。
         旧值存的是裸字符串（还没转换成信封），所以读的时候先按信封取、取不到再摸一次原始值；
         下一次写入就落进信封，两种格式不会并存太久。 */
      function readLS(k, d) {
        const v = Store.read(k, null);
        if (typeof v === 'string') return v;
        try { const raw = localStorage.getItem(k); return raw == null ? d : raw; } catch (e) { return d; }
      }
      function writeLS(k, v) { Store.write(k, v, { label: '工作台记住的内容' }); }
      const PICK_KEY = 'studio_pick';
      /* 型号按类型各记一份，整包是一个对象：交给 Store 存信封（旧值是裸 JSON，同样先摸一次） */
      function loadPicks() {
        const v = Store.read(PICK_KEY, null);
        if (v && typeof v === 'object' && !Array.isArray(v)) return v;
        let raw = null;
        raw = window.LS.json(PICK_KEY, null); if (raw == null) return {};
        return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
      }
      function savePick(type, val) {
        const all = loadPicks();
        all[type] = val;
        Store.write(PICK_KEY, all, { label: '工作台记住的型号' });
      }

      /* 图上批注跟着条目走：素材本体（File / blob:）不能序列化，所以只存结构化文档与导出的编号图，
         按条目的稳定身份索引。刷新后先按身份回填，再让用户点开接着画。
         存储写不进去时 Store 自己会提示；这里不额外吞错。 */
      const ANN_KEY = 'studio_annots';
      function annKeyOf(it) {
        if (!it) return '';
        return String(it.la || it.assetId || (it.src ? String(it.src).split('?')[0] : '')
          || (String(it.name || '') + ':' + String(it.size || '')));
      }
      function annotsAll() {
        const v = Store.read(ANN_KEY, null);
        return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
      }
      function saveAnnots(it, doc, png) {
        const k = annKeyOf(it);
        if (!k || !doc) return;
        const all = annotsAll();
        all[k] = { doc, png: png || '', name: String(it.name || ''), at: Date.now(),
          /* 工作台的参考素材本身不落盘，所以连条目身份一起记一份：刷新后把有稳定来源
             （本机资产 / 平台 assetId / 普通 http 地址）的那几条放回图片槽，批注才能接着画。
             blob: 地址活不过刷新，就不放回去。 */
          entry: { name: String(it.name || ''), type: String(it.type || '图片'),
            src: String(it.src || ''), url: String(it.url || ''),
            assetId: String(it.assetId || ''), la: String(it.la || ''),
            size: Number(it.size) || 0, fromLib: !!it.fromLib } };
        Store.write(ANN_KEY, all, { label: '工作台记住的批注' });
      }
      function restoreAnnots(it) {
        const k = annKeyOf(it);
        if (!k) return;
        const rec = annotsAll()[k];
        if (!rec) return;
        const doc = window.TextAI && TextAI.readAnnots ? TextAI.readAnnots(rec.doc) : rec.doc;
        it.annots = doc || null;
        it.mask = rec.png || it.mask || '';
      }
      /* 批注条目只在启动时按记录复活（见 restoreAnnotatedSlots）：用户删掉参考素材
         就得在记录上留一枚「已移除」标位，不然刷新后它又按批注记录长回素材槽。
         重新画批注（saveAnnots 整条重写）或撤销清空时把标位摘掉。 */
      function annotsForget(it) {
        const k = annKeyOf(it);
        if (!k) return;
        const all = annotsAll();
        if (!all[k]) return;
        all[k].removed = true;
        Store.write(ANN_KEY, all, { label: '工作台记住的批注' });
      }
      function annotsKeep(it) {
        const k = annKeyOf(it);
        if (!k) return;
        const all = annotsAll();
        if (!all[k] || !all[k].removed) return;
        all[k].removed = false;
        Store.write(ANN_KEY, all, { label: '工作台记住的批注' });
      }
      /* ============================ 参考素材的刷新留存 ============================
         素材槽清单按类型落 localStorage（studio_inputs_<type>）：添加过的刷新后还在，
         删掉的刷新后不回来。纯本地上传的字节（File）序列化不了，进 IndexedDB
         （Wb.Blobs，与音色复刻同一间库），清单里只存 fileKey 引用；删除时连字节一起清。
         有稳定来源的条目（/asset/ 地址、平台资产号、http 地址）只存来源，字节等提交现取。 */
      const INPUTS_KEY = type => 'studio_inputs_' + type;
      let inputsSaveTimer = 0;
      const stableSrcOf = x => {
        const s = String(x.src || ''), u = String(x.url || '');
        if (s && !/^blob:/i.test(s)) return s;
        if (u && !/^blob:/i.test(u)) return u;
        return '';
      };
      /* 删改后统一走这一份（200 ms 防抖，连删几张只写一次）。占位卡（拆分批量）不持久。
         类型在排程那一刻定死：防抖途中切了类型，存的还是原来那一栏的清单。 */
      function persistInputsSoon(t) {
        const type = t || TYPE;
        clearTimeout(inputsSaveTimer);
        inputsSaveTimer = setTimeout(() => { persistInputsNow(type); }, 200);
      }
      async function persistInputsNow(type) {
        type = type || TYPE;
        if (!type || !TYPES[type]) return;
        const st = ST[type];
        const list = [];
        for (const k of Object.keys(SLOT_DEF)) {
          for (const x of (st.inputs[k] || [])) {
            if (x.pending) continue;
            const src = stableSrcOf(x);
            let fileKey = String(x.fileKey || '');
            if (!fileKey && x.file && !src) {
              fileKey = x.fileKey = await window.Wb.Blobs.save(x.file);   // 本地上传：字节入库
            }
            list.push({ name: String(x.name || ''), type: String(x.type || ''), kind: k,
              src: x.src || '', url: /^blob:/i.test(String(x.url || '')) ? '' : String(x.url || ''),
              assetId: String(x.assetId || ''), dl: String(x.dl || ''), la: String(x.la || ''),
              fromLib: !!x.fromLib, fromVideo: String(x.fromVideo || ''), fileKey });
          }
        }
        Store.write(INPUTS_KEY(type), list, { label: '工作台记住的参考素材' });
      }
      /* 删除的本地条目把字节一起清掉（撤销清空会从内存里的 file 原键放回去）。 */
      function dropInputBytes(x) { const k = x && x.fileKey; if (k && window.Wb) Wb.Blobs.del(k); }
      /* 刷新后按清单放回素材槽；本地条目等 IndexedDB 字节就位再补画。 */
      function restoreInputs() {
        if (!TYPE || !TYPES[TYPE]) return;
        const list = Store.read(INPUTS_KEY(TYPE), null);
        if (!Array.isArray(list)) return;
        const box = cur().inputs;
        const needBytes = [];
        list.forEach(d => {
          if (!d || !d.kind || !SLOT_DEF[d.kind]) return;
          const it = { name: String(d.name || ''), type: String(d.type || '图片'), kind: d.kind,
            src: String(d.src || ''), url: String(d.url || ''), assetId: String(d.assetId || ''),
            dl: String(d.dl || ''), la: String(d.la || ''),
            fromLib: !!d.fromLib, fromVideo: String(d.fromVideo || '') };
          if (d.fileKey) { it.fileKey = String(d.fileKey); needBytes.push(it); }
          else if (!stableSrcOf(it) && !it.assetId && !it.dl) return;    // 什么都推导不出来，不放回
          (box[d.kind] = box[d.kind] || []).push(it);
          restoreAnnots(it);                                             // 批注按身份接回来
        });
        if (!needBytes.length) return;
        Promise.all(needBytes.map(async it => {
          const blob = await Wb.Blobs.get(it.fileKey);
          if (!blob) return;
          it.file = blob;
          if (it.url && it.url.startsWith('blob:')) { try { URL.revokeObjectURL(it.url); } catch (e) {} }
          it.url = URL.createObjectURL(blob);
        })).then(() => { renderInputArea(); updateMode(); refreshPreview(); }).catch(() => {});
      }
      /* 刷新后先把「有稳定来源」的批注条目放回图片槽（老会话没有留存清单，批注记录就是
         它们唯一的账）；没有本机身份的（blob:）放回也没图可看。
         这里必须在 boot() 定下 TYPE 之后才调：cur() = ST[TYPE]，TYPE 还是 '' 时 ST[''] 是 undefined，
         读 .inputs 会抛错并把整段启动打断（后面 const syncPromptBack / window.setType 全没定义，
         用户一点击类型按钮就在 setType 里撞暂时性死区）。调用点已挪进 boot()，这里再多挡一层。 */
      function restoreAnnotatedSlots() {
        if (!TYPE || !TYPES[TYPE]) return;
        const box = cur().inputs.image || (cur().inputs.image = []);
        Object.keys(annotsAll()).forEach(k => {
          const rec = annotsAll()[k];
          if (!rec || rec.removed || !rec.entry || box.some(x => annKeyOf(x) === k)) return;
          const e = rec.entry;
          if (!e.assetId && !e.la && /^blob:/.test(e.src)) return;
          const doc = window.TextAI && TextAI.readAnnots ? TextAI.readAnnots(rec.doc) : rec.doc;
          if (!doc) return;
          box.push({ name: e.name || '批注图片', type: e.type || '图片', src: e.src || '',
            url: e.url || '', assetId: e.assetId || '', la: e.la || '',
            size: Number(e.size) || 0, fromLib: !!e.fromLib, annots: doc, mask: rec.png || '' });
        });
      }
      /* 批注回填不在顶层调用：此处 TYPE 还是 ''，cur() 取不到 ST，调用会打断启动。
         真正的调用点在 boot() 里、TYPE 定下之后（见下）。 */

      /* ============================ ③ 注册表与型号 ============================ */
      const groups = () => Api.pickable((REG.providers || []).filter(p => p.kind === TYPES[TYPE].provKind));
      function provLabelOf(id) {
        /* 本机账行（盘对账补账 / 重绑 / 本地上传）没有平台注记：说「本机」，不亮裸 id */
        if (!id || id === 'local' || id === '本机') return '本机';
        const hit = (REG.providers || []).find(p => p.id === id);
        const name = (hit && hit.name) || id || '';
        return name.replace(/\s*(生图|视频|图片|音频|语音合成|音乐)$/, '') || name;
      }
      function provLabelFor(it) {
        const p = provById(it.provider);
        const known = it.mtype === '图片' || it.mtype === '视频' || window.isAudioType(it.mtype);
        const want = known ? window.mediaKindOf(it.mtype) : '';
        if (it.localAsset && p && want && p.kind !== want) return '本机';
        return provLabelOf(it.provider);
      }
      const provById = id => (REG.providers || []).find(p => p.id === id) || null;
      const provGroups = () => groups();
      function currentModel() {
        const val = $('model').value;
        const g = provGroups();
        /* modelDocs 也要查，而且查到的要和 p.models 里同 id 的那份合起来（声明兜底、能力优先）。 */
        for (const p of g) {
          const base = (p.models || []).concat((p.modelDocs) || []);
          for (const m of base) if (p.id + '::' + m.id === val) {
            const d = (p.models || []).find(x => x.id === m.id) || {};
            const out = Object.assign({}, m, d);
            out.options = Object.assign({}, m.options || {}, d.options || {});
            return { prov: p, model: out };
          }
        }
        const g0 = g[0];
        return g0 ? { prov: g0, model: (g0.models || [])[0] || {} } : { prov: null, model: {} };
      }
      function audioModels(prov) {
        const p = prov || null;
        const base = (p && p.models) || [];
        const declared = new Map((base.concat((p && p.modelDocs) || [])).map(m => [m.id, m]));
        const live = ((cur().liveModels || {})[p && p.id] || null);
        const off = m => !!(window.ModelPrefs && window.ModelPrefs.isOff(p, (m && m.id) || m));
        /* 能力接口给的是**这一家上游的原始清单**（MiMo 的 /v1/models 同时列 TTS 与对话模型）。
           语音台只列这一条声明收的型号：modelsFilter / modelsExclude 与设置页、代理同一套判据。
           modelsGrow:false 与 capabilities 同一口径：声明外型号不长进下拉 ——
           拾帧的 /v1/catalog 视频、图片、音频混在一份清单里，声明清一遍才不会把
           图片 / 视频型号漏进语音台。 */
        const allow = m => !(window.TextAI && TextAI.modelAllowed) || TextAI.modelAllowed(p, (m && m.id) || m);
        const locked = p && p.modelsGrow === false;
        const list = (live && live.length)
          ? live.filter(m => !off(m) && allow(m) && (!locked || declared.has(m.id)))
          : base;
        return list.map(m => {
          const d = declared.get(m.id) || {};
          const out = Object.assign({}, d, m);
          out.options = Object.assign({}, d.options || {}, m.options || {});
          return out;
        });
      }
      function renderModelOptions() {
        const sel = $('model');
        if (!sel) return;
        /* 每种类型各记一个型号（studio_pick）：本类型内存里那份优先，其次盘上记的那份，
           最后才是当前下拉值（换类型时它还是上一栏的型号，多半在新型号清单里根本不存在）。 */
        const prev = cur().model || loadPicks()[TYPE] || sel.value || '';
        const g = provGroups();
        let html;
        if (TYPE === 'audio') {
          const opts = g.map(p => ({ p, ms: audioModels(p) })).filter(x => x.ms.length);
          html = opts.length ? opts.map(({ p, ms }) =>
            '<optgroup label="' + window.esc(p.displayName || p.name) + '">'
            + ms.map(m => '<option value="' + window.esc(p.id + '::' + m.id) + '" title="' + window.esc(m.name || '') + '">' + window.esc(m.id) + '</option>').join('')
            + '</optgroup>').join('')
            : '<option value="">注册表里没有语音平台</option>';
        } else {
          html = g.map(p =>
            '<optgroup label="' + window.esc(p.displayName || p.name) + '">'
            + (p.models || []).map(m => '<option value="' + window.esc(p.id + '::' + m.id) + '" title="' + window.esc((m.name || '').replace(/"/g, '&quot;')) + '">' + window.esc(m.id) + '</option>').join('')
            + '</optgroup>').join('');
        }
        /* 选项没变就别碰 DOM：型号下拉是公共 Dropdowns 画的浮层，重画一次就换掉节点。 */
        const listChanged = sel.innerHTML !== html;
        if (listChanged) sel.innerHTML = html;
        const ok = prev && [...sel.options].some(o => o.value === prev);
        const next = ok ? prev : (sel.options[0] ? sel.options[0].value : '');
        const valChanged = sel.value !== next;
        if (valChanged) sel.value = next;
        if (sel.value) { cur().model = sel.value; savePick(TYPE, sel.value); }
        if (listChanged || valChanged || !sel._ddBuilt) syncDropdowns();
        if (TYPE === 'audio') loadLiveAudioModels();
      }
      const LIVE = { key: '', busy: null };
      async function loadLiveAudioModels() {
        if (TYPE !== 'audio') return;
        if (LIVE.busy) return;
        const run = (async () => {
          const st = cur();
          let env = {}, envKnown = false;
          try { env = await Api.envStatus(); envKnown = !!(Api.envKnown && Api.envKnown()); } catch (e) { env = {}; }
          const canJudge = !!(envKnown && Api.provUsable);
          const provs = provGroups().filter(p => p.endpoints && p.endpoints.models
            && (canJudge ? Api.provUsable(p, env) : true));
          const key = provs.map(p => p.id).join(',');
          if (key === LIVE.key) return;
          LIVE.key = key;
          if (!provs.length) return;
          st.liveModels = {};
          const got = await Promise.all(provs.map(async prov => {
            try {
              const d = await Api.request(prov, 'models');
              const list = Api.modelRows(d).map(m => (m && (m.id || m.name)) || '').filter(Boolean);
              const re = prov.modelsFilter ? new RegExp(prov.modelsFilter) : null;
              const found = list.filter(id => !re || re.test(id));
              if (!found.length) return null;
              const declared = new Map((prov.models || []).concat(prov.modelDocs || []).map(m => [m.id, m]));
              return [prov.id, found.map(id => declared.get(id) || Object.assign({ id, name: id }, prov.newModelDefaults || {}))];
            } catch (e) {
              console.warn('[studio] ' + (prov.name || prov.id) + ' 的型号列表接口不可用，用注册声明：', e.message);
              return null;
            }
          }));
          const okList = got.filter(Boolean);
          if (!okList.length) LIVE.key = '';
          okList.forEach(pair => { st.liveModels[pair[0]] = pair[1]; });
          if (TYPE !== 'audio' || cur() !== st) return;
          const keep = $('model').value;
          renderModelOptions();
          if (keep && [...$('model').options].some(o => o.value === keep)) $('model').value = keep;
        })();
        LIVE.busy = run;
        try { return await run; }
        finally { if (LIVE.busy === run) LIVE.busy = null; }
      }
      $('model').addEventListener('change', () => {
        cur().model = $('model').value;
        savePick(TYPE, cur().model);
        paintLeft();
        refreshCaps();
      });
      function paintSubNote() {
        const el = $('stSub');
        if (!el) return;
        const { prov } = currentModel();
        const lead = [];
        if (TYPE === 'audio') {
          const all = Api.pickable((REG.providers || []).filter(p => p.kind === 'audio'));
          if (all.length > 1 && prov) lead.push('当前这一家：' + (prov.displayName || prov.name) + '（共 ' + all.length + ' 家）');
        }
        let txt = lead.join(' · ');
        if (prov) {
          const src = (window.Capabilities && Capabilities.sourceOf) ? Capabilities.sourceOf(prov) : null;
          const bits = [];
          if (txt) bits.push(txt);
          if (src) bits.push(Capabilities.srcTextOf(src));
          if (TYPE !== 'audio') bits.push(prov.displayName || prov.name);
          txt = bits.join(' · ');
        }
        el.textContent = txt;
        el.classList.toggle('warn', false);
      }

      /* ============================ ④ 素材槽（三种类型共用一套） ============================ */
      const ROLE_ZH = (window.Capabilities && Capabilities.ROLE_ZH) || {};
      const SLOT_DEF = {
        image: { label: '参考图', ic: 'image', accept: 'image/*', role: 'reference_image' },
        video: { label: '参考视频', ic: 'film', accept: 'video/*', role: 'reference_video' },
        audio: { label: '参考音频', ic: 'mic', accept: 'audio/*', role: 'reference_audio' },
        frame_first: { label: '开头画面', ic: 'image', accept: 'image/*,video/*', role: 'first_frame', videoFrame: 'last',
          hint: '图片；选视频则取其最后一帧' },
        frame_last: { label: '结尾画面', ic: 'image', accept: 'image/*', role: 'last_frame' },
      };
      const ROLE_KIND = { reference_image: 'image', reference_video: 'video', reference_audio: 'audio',
        first_frame: 'frame_first', last_frame: 'frame_last' };
      let slots = [];
      let slotLastErr = '';
      let overSlot = null;
      const inputs = () => cur().inputs;
      function slotItems(kind) { const m = inputs(); if (!m[kind]) m[kind] = []; return m[kind]; }
      function slotTakesType(kind, mtype) {
        const def = SLOT_DEF[kind] || {};
        const acc = String(def.accept || '');
        if (mtype === '视频') return !!def.videoFrame || acc.includes('video');
        if (window.isAudioType(mtype)) return acc.includes('audio');
        return acc.includes('image');
      }
      const comboLabel = cb => (window.Capabilities && Capabilities.comboLabel) ? Capabilities.comboLabel(cb) : '';
      function comboList() {
        const { model } = currentModel();
        return (window.Capabilities && Capabilities.combos) ? Capabilities.combos(model) : [];
      }
      function comboNow() { return comboList().find(c => c.id === cur().combo) || null; }
      function heldRoles() { return Object.keys(SLOT_DEF).filter(k => slotItems(k).length).map(k => SLOT_DEF[k].role); }
      function fitComboFor(roles) {
        return (window.Capabilities && Capabilities.comboCovering)
          ? Capabilities.comboCovering(currentModel().model, roles) : null;
      }
      const comboChips = (list, id) => (window.Capabilities && Capabilities.comboChipsHTML) ? Capabilities.comboChipsHTML(list, id) : '';
      function ensureCombo() {
        const s = cur();
        if (!window.Capabilities || !Capabilities.fallbackCombo) { if (!comboList().length) s.combo = ''; return; }
        const want = Capabilities.fallbackCombo(currentModel().model, s.combo, heldRoles());
        if (s.combo !== want) s.combo = want;
      }
      function setCombo(id) {
        const s = cur();
        if (!id || s.combo === id || !comboList().some(c => c.id === id)) return;
        s.combo = id;
        paintLeft();
      }
      function renderModeChips() {
        /* 档位收哪些素材的说明行已删：素材槽磁贴自己写着「已有 N / max」，
           组件本身就是说明（判据 tests/copy-guard.mjs 守着它不回来）。 */
        const row = $('modeRow');
        const list = comboList();
        if (!list.length) {
          if (row) { row.hidden = true; row.innerHTML = ''; }
          return;
        }
        if (!row) return;
        const chips = comboChips(list, cur().combo);
        if (!chips) { row.hidden = true; row.innerHTML = ''; return; }
        row.hidden = false;
        row.innerHTML = chips;
        row.querySelectorAll('.ui-pill').forEach(b => { b.onclick = () => setCombo(b.dataset.cid); });
      }
      function modelSlots() {
        ensureCombo();
        const { model } = currentModel();
        const specs = (window.Capabilities && model) ? Capabilities.specs(model)
          : ((model && model.options && model.options.inputSpecs) || []);
        const cb = comboNow();
        const inCombo = cb ? new Set((cb.roles || []).map(r => r.role)) : null;
        const merged = [];
        specs.forEach(sp => {
          const kind = ROLE_KIND[sp.role];
          if (!kind) return;
          if (inCombo && !inCombo.has(sp.role)) return;
          let max = sp.max || 1;
          if (inCombo && window.Capabilities && Capabilities.rule) {
            max = Capabilities.rule(model, sp.role, cur().combo).max || 0;
          }
          max = TYPE === 'audio' ? 1 : Math.max(1, max);
          const hit = merged.find(y => y.kind === kind);
          if (hit) hit.max = Math.max(hit.max, max);
          else merged.push({ kind, max, role: sp.role, group: sp.group, accept: sp.accept || '', maxBytes: sp.maxBytes || 0 });
        });
        const ORDER = ['frame_first', 'frame_last', 'image', 'video', 'audio'];
        const rank = k => { const i = ORDER.indexOf(k); return i < 0 ? ORDER.length : i; };
        merged.sort((a, b) => rank(a.kind) - rank(b.kind));
        return merged;
      }
      function slotCounts() {
        const counts = {};
        Object.keys(SLOT_DEF).forEach(k => { const r = SLOT_DEF[k].role; if (r) counts[r] = slotItems(k).length; });
        return counts;
      }
      /* 差集与那句人话都取自 GenRules 那一份（它内部才是 Capabilities.comboGaps）：
         黄条与提交前那一句读同一份，页面不再自己算一遍数量与名字。 */
      function shapeGaps() {
        if (window.GenRules && GenRules.gaps) {
          const g = GenRules.gaps(currentModel().model, cur().combo, slotCounts());
          return Object.assign({ ok: !(g.missing.length || g.over.length || g.rejected.length || g.conflicts.length) }, g);
        }
        if (!window.Capabilities || !Capabilities.comboGaps) return { missing: [], over: [], rejected: [], conflicts: [], lines: [], ok: true };
        return Capabilities.comboGaps(currentModel().model, cur().combo, slotCounts());
      }
      function releaseItemUrl(it) {
        const u = it && it.url;
        if (u && String(u).startsWith('blob:')) { try { URL.revokeObjectURL(u); } catch (e) {} it.url = ''; }
      }
      function removeSlotItem(kind, i) { const arr = slotItems(kind); const hit = arr[i]; if (!hit) return; arr.splice(i, 1); releaseItemUrl(hit); annotsForget(hit); dropInputBytes(hit); persistInputsSoon(); }
      function clearSlot(kind) { slotItems(kind).forEach(x => { releaseItemUrl(x); annotsForget(x); dropInputBytes(x); }); inputs()[kind] = []; persistInputsSoon(); }
      function usedRoles() { return slots.filter(s => slotItems(s.kind).length).map(s => s.role).filter(Boolean); }
      function blockedSlotKinds() {
        if (!window.Capabilities || !Capabilities.blockedRoles) return new Set();
        const blocked = Capabilities.blockedRoles(currentModel().model, usedRoles());
        return new Set(slots.filter(s => s.role && blocked.has(s.role)).map(s => s.kind));
      }
      function conflictHint(blockedKinds) {
        const label = k => SLOT_DEF[k].label;
        const blockers = slots.filter(s => slotItems(s.kind).length).map(s => label(s.kind));
        const blocked = slots.filter(s => blockedKinds.has(s.kind)).map(s => label(s.kind));
        return blocked.length
          ? '「' + blockers.join(' / ') + '」与「' + blocked.join(' / ') + '」不能同时使用，清空后可切换'
          : '';
      }
      function flashSlotHint(msg) { setStatus('<span class="warn">' + window.esc(msg || conflictHint(blockedSlotKinds())) + '</span>'); }
      function slotRoom(sl) { return Math.max(0, sl.max - slotItems(sl.kind).length); }
      const unitOf = kind => (kind === 'video' || kind === 'audio') ? '段' : '张';
      function slotNote(sl) {
        const { prov, model } = currentModel();
        const bits = [];
        if (window.Capabilities && Capabilities.ruleText) { const t = Capabilities.ruleText(model, sl.role); if (t) bits.push(t); }
        const tpl = (window.Api && Api.inputTemplate) ? Api.inputTemplate(prov, sl.role) : null;
        if (tpl && tpl.requiresAudio) bits.push('需含音频轨');
        const def = SLOT_DEF[sl.kind];
        if (def.hint) bits.push(def.hint);
        return bits.filter(Boolean).join(' · ');
      }
      function slotTypes(sl) {
        const accept = sl.accept || SLOT_DEF[sl.kind].accept || '';
        const out = [];
        if (accept.includes('image')) out.push('图片');
        if (accept.includes('video') || SLOT_DEF[sl.kind].videoFrame) out.push('视频');
        if (accept.includes('audio')) out.push('音频');
        return out.length ? out : ['图片'];
      }
      async function addSlotFiles(kind, fileList, fitNote) {
        const files = [...fileList];
        const def = SLOT_DEF[kind] || SLOT_DEF.image;
        slotLastErr = '';
        const sl = slots.find(x => x.kind === kind);
        if (!sl) { setStatus('<span class="err">当前型号不支持「' + def.label + '」这类素材</span>'); return 0; }
        const max = sl.max;
        if (blockedSlotKinds().has(kind)) { flashSlotHint(def.label + '与已选素材互斥，请先清空已选素材'); return 0; }
        let added = 0;
        const shrunk = [];
        for (const raw of files) {
          let f = raw;
          const arr = slotItems(kind);
          if (arr.length >= max) { setStatus('<span class="err">' + def.label + '最多 ' + max + ' 个</span>'); break; }
          const isAud = f.type.startsWith('audio/'), isVid = f.type.startsWith('video/');
          if (isAud && !def.accept.includes('audio')) { setStatus('<span class="err">' + def.label + '不支持音频文件</span>'); continue; }
          /* 这一格声明的体积上限：图片在本机先压到装得下（尽量无损），视频 / 音频压不动，
             就地说明（这一格要交的就是原始字节，静默转有损更糟）。取首尾帧那一档不交原视频，不受限。 */
          if (sl.maxBytes && f.size > sl.maxBytes && !(isVid && def.videoFrame)) {
            setStatus('《' + (f.name || '文件') + '》超过上限，正在本机压缩…');
            const fit = await AssetTransfer.fitSlot(f, { accept: sl.accept || def.accept, maxBytes: sl.maxBytes });
            if (!fit.ok) {
              slotLastErr = def.label + '收不下：' + fit.note;
              setStatus('<span class="err">' + window.esc(slotLastErr) + '</span>');
              continue;
            }
            if (fit.compressed) {
              const ext = window.blobExtOf(fit.blob);
              f = new File([fit.blob], f.name.replace(/\.[^.]+$/, '') + '.' + ext,
                { type: fit.blob.type || f.type, lastModified: f.lastModified || Date.now() });
              fitNote = fit.note;
              shrunk.push(fit.note);
            }
          }
          if (isVid) {
            if (def.videoFrame) {
              const which = def.videoFrame === 'last' ? '尾' : '首';
              setStatus('正在从视频《' + (f.name || '') + '》取' + which + '帧…');
              try {
                arr.push(await Wb.vframe.fromFile(f, def.videoFrame));
                arr[arr.length - 1].kind = kind; added++;
                setStatus('<span class="ok">✓ 已取' + which + '帧作为' + def.label + '</span>');
              } catch (err) {
                slotLastErr = '取帧失败：' + err.message;
                setStatus('<span class="err">' + slotLastErr + '</span>');
              }
              continue;
            }
            if (!def.accept.includes('video')) { setStatus('<span class="err">' + def.label + '不支持视频文件</span>'); continue; }
            arr.push({ file: f, url: URL.createObjectURL(f), name: f.name, type: '视频', kind, fromLib: false, fitNote });
            added++;
            continue;
          }
          if (isAud) {
            arr.push({ file: f, url: URL.createObjectURL(f), name: f.name, type: '音频', kind, fromLib: false, fitNote });
            added++; continue;
          }
          if (!def.accept.includes('image')) { setStatus('<span class="err">' + def.label + '不支持图片文件</span>'); continue; }
          arr.push({ file: f, url: URL.createObjectURL(f), name: f.name, type: '图片', kind, fromLib: false, fitNote });
          added++;
        }
        if (shrunk.length) setStatus('<span class="ok">✓ ' + shrunk.join('；') + '</span>');
        renderInputArea(); updateMode();
        persistInputsSoon();
        return added;
      }
      async function openSlotPicker(sl) {
        const def = SLOT_DEF[sl.kind];
        const room = slotRoom(sl);
        if (room <= 0) { setStatus('<span class="err">' + def.label + '已满（最多 ' + sl.max + ' 个）</span>'); return; }
        const { model } = currentModel();
        const rule = (window.Capabilities && Capabilities.rule) ? Capabilities.rule(model, sl.role, cur().combo) : null;
        const vidBytes = def.videoFrame && window.Capabilities && Capabilities.rule
          ? (Capabilities.rule(model, 'reference_video', cur().combo).maxBytes || 0) : 0;
        if (rule && vidBytes > (rule.maxBytes || 0)) rule.maxBytes = vidBytes;
        const upAccept = [sl.accept, def.videoFrame ? 'video/*' : ''].filter(Boolean).join(',');
        const list = await AssetPicker.open({
          types: slotTypes(sl), multiple: room > 1, limit: room,
          rule: rule || null,
          chars: String(sl.accept || def.accept || '').includes('audio') ? 'audio' : undefined,
          title: '选择' + def.label + (room > 1 ? '（还能加 ' + room + ' 个）' : ''),
          upload: upAccept ? { accept: upAccept } : undefined,
        });
        if (!list || !list.length) return;
        let added = 0, missed = 0;
        const skipped = [];
        for (let i = 0; i < list.length; i++) {
          const en = list[i];
          const arr = slotItems(sl.kind);
          if (arr.length >= sl.max) {
            skipped.push('槽位已满，剩下 ' + (list.length - i) + ' 个没加');
            break;
          }
          if (en.dead) { missed++; continue; }
          if (en.file) {
            const n = await addSlotFiles(sl.kind, [en.file], en.fitNote);
            if (n) added += n; else skipped.push('本地文件没加进去');
            continue;
          }
          if (en.type === '视频' && !def.accept.includes('video') && !def.videoFrame) { skipped.push('这一格不收视频'); continue; }
          if (en.type === '图片' && !def.accept.includes('image')) { skipped.push('这一格不收图片'); continue; }
          if (en.assetId && arr.some(x => x.assetId === en.assetId)) { skipped.push('已经在槽里了'); continue; }
          if (en.type === '视频' && def.videoFrame) {
            const which = def.videoFrame === 'last' ? '尾' : '首';
            setStatus('正在从资产库视频里取' + which + '帧…');
            try {
              /* 直接按地址取帧：不把整段视频下载成本地文件（大视频那一趟要几分钟）。 */
              const src = window.Api && Api.mediaSrc ? Api.mediaSrc(en.src || en.dl) : (en.src || en.dl);
              const it = await Wb.vframe.fromSrc(src, def.videoFrame, en.prompt || 'video');
              it.kind = sl.kind;
              arr.push(it); added++;
              setStatus('<span class="ok">✓ 已取' + which + '帧作为' + def.label + '</span>');
            } catch (err) { skipped.push('取帧失败：' + err.message); }
            continue;
          }
          const item = { assetId: en.assetId, url: Api.mediaSrc(en.src), name: (en.prompt || '').slice(0, 14) || '资产',
            type: en.type, kind: sl.kind, fromLib: true, src: en.src, dl: en.dl || '' };
          const usableId = window.AssetTransfer && AssetTransfer.isPlatformId(en.assetId);
          if (en.type === '图片' && (!usableId || !/^\/asset\//.test(String(en.src || '')))) {
            try {
              const blob = await AssetTransfer.blobOf(en.dl || en.src);
              const f = new File([blob], (item.name || 'ref') + '.png', { type: blob.type || 'image/png' });
              if (item.url && item.url.startsWith('blob:')) { try { URL.revokeObjectURL(item.url); } catch (e) {} }
              item.file = f; item.url = URL.createObjectURL(f); item.src = item.url; delete item.assetId;
            } catch (e) {}
          }
          arr.push(item); added++;
        }
        renderInputArea(); updateMode();
        const skipTxt = skipped.length ? '；另有 ' + skipped.length + ' 个没加：'
          + skipped.slice(0, 3).join('、') + (skipped.length > 3 ? ' 等' : '') : '';
        if (missed) setStatus('<span class="err">' + window.esc(window.Chars.Pipe.refAudioMiss())
          + '（没加入 ' + missed + ' 个）</span>' + (added ? '　·　其余 ' + added + ' 个已加入' : '') + skipTxt);
        else if (added) setStatus('<span class="ok">✓ 已加入 ' + added + ' 个素材</span>' + skipTxt);
        else if (skipped.length) setStatus('<span class="err">一个都没加进去：' + skipped.join('；') + '</span>');
      }
      function slotTileHTML(sl, it, i, blocked) {
        const def = SLOT_DEF[sl.kind];
        const items = slotItems(sl.kind);
        const cap = def.label + (items.length > 1 ? ' ' + (i + 1) : '');
        if (it.pending) {
          return '<div class="asset-slot is-pending" data-slot="' + sl.kind + '" data-i="' + i + '"'
            + ' title="' + window.esc(it.label || '拆分片段') + '">'
            + '<span class="ic">' + icon(def.ic, 18) + '</span>'
            + '<span class="sub">生成中' + (it.label ? ' · ' + window.esc(it.label) : '') + '…</span>'
            + '<button type="button" class="x iconbtn on-dark" title="移除这个占位">' + icon('close', 11) + '</button>'
            + '<span class="cap">' + window.esc(cap + '占位') + '</span></div>';
        }
        const name = it.name || (it.fromLib ? '资产库素材' : '本地文件');
        const fromVid = it.fromVideo ? '（取自视频《' + it.fromVideo + '》的' + (def.videoFrame === 'first' ? '第一帧' : '最后一帧') + '）' : '';
        const fitTxt = it.fitNote ? '（' + it.fitNote + '）' : '';
        const body = window.isAudioType(it.type)
          ? '<span class="ic">' + icon('mic', 18) + '</span><span class="sub">' + window.esc(name) + '</span>'
          : Wb.thumbs.mediaHTML(mediaOf(it), { type: window.mediaKindOf(it.type) === 'video' ? undefined : 'image' });
        return '<div class="asset-slot' + (blocked ? ' conflict' : '') + '" data-slot="' + sl.kind + '" data-i="' + i + '"'
          + ' title="' + window.esc(cap + '：' + name + fitTxt + fromVid + '（点开查看 / × 移除）') + '">'
          + body + Wb.thumbs.maskHTML(it.mask) + ((it.mask || it.annots) ? '<span class="maskbadge">已批注</span>' : '')
          + '<button type="button" class="x iconbtn on-dark" title="移除这个素材">' + icon('close', 11) + '</button><span class="cap">' + window.esc(cap) + '</span></div>';
      }
      function wideSlotHTML(sl, it, i, blocked) {
        const def = SLOT_DEF[sl.kind];
        const note = slotNote(sl);
        if (it) {
          const name = it.name || (it.fromLib ? '资产库素材' : '本地文件');
          const thumb = it.type === '视频'
            ? '<span class="rvthumb">' + Wb.thumbs.mediaHTML(mediaOf(it)) + '</span>'
            : '<span class="ic">' + icon(def.ic, 18) + '</span>';
          const fitTxt = it.fitNote ? '（' + it.fitNote + '）' : '';
          return '<div class="slot-wide asset-slot has-media' + (blocked ? ' conflict' : '') + '" data-slot="' + sl.kind + '" data-i="' + i + '"'
            + ' title="' + window.esc(def.label + '：' + name + fitTxt) + '">'
            + thumb + '<span class="rvmeta"><b>' + window.esc(name) + '</b><span>' + def.label + (note ? ' · ' + window.esc(note) : '') + '</span></span>'
            + '<button type="button" class="x iconbtn on-dark" title="移除这个素材">' + icon('close', 11) + '</button></div>';
        }
        const items = slotItems(sl.kind);
        const sub = [];
        sub.push('已有 ' + items.length + ' / ' + sl.max + unitOf(sl.kind));
        if (note) sub.push(note);
        return '<div class="slot-wide asset-slot' + (blocked ? ' blocked' : '') + '" data-slot="' + sl.kind + '"'
          + ' title="' + window.esc(blocked ? def.label + '：与已选素材互斥，清空已选后可添加'
            : def.label + '：从资产库 / 我的收藏 / 本地上传挑') + '">'
          + '<span class="ic">' + icon(def.ic, 18) + '</span><span>' + (items.length ? '再加一个' : def.label) + '</span>'
          + (sub.length ? '<span class="sub">' + window.esc(sub.join(' · ')) + '</span>' : '') + '</div>';
      }
      const GRID_KINDS = ['image', 'frame_first', 'frame_last'];
      /* 已填的槽：本体点击 = 打开查看（图片可就地画掩码）；加 / 换走空槽那颗加号与 ×。
         以前本体点击也开选择器 —— 槽没满时是「再加一个」，满了只会弹「已满」，
         现在那些手势都在空槽加号上，本体留给「看」。 */
      async function viewSlotItem(it) {
        if (!it || !(it.file || it.src || it.url)) return;
        const kind = window.isAudioType(it.type) ? 'audio'
          : window.mediaKindOf(it.type) === 'video' ? 'video' : 'image';
        if (kind === 'image') restoreAnnots(it);
        /* 查看不新造 blob 地址：槽位上那一份就是同一份字节，每点一次造一个只漏不收。 */
        const src = (it.url && it.url.startsWith('blob:')) ? it.url
          : it.file ? (it.url = URL.createObjectURL(it.file)) : mediaOf(it);
        if (!window.Wb) { Toast.err('灯箱没加载起来'); return; }
        /* 总是设 ref 友好的 cfg：别的页留下的 cfg 的 srcOf / kindOf 不认 {src,kind} 形状的条目 */
        Wb.lightbox.init({
          keyOf: it => (it && it.src) || '', srcOf: it => (it && it.src) || '',
          kindOf: it => (it && it.kind) || 'image', list: () => [],
          nameOf: it => (it && it.label) || 'ref', info: it => [it.label || ''],
        });
        Wb.lightbox.open({ src, label: it.name || it.label || '', kind }, [{ src, label: it.name || '', kind }]);
        if (kind !== 'image') return;
        const ok = window.__spaLoadScript
          ? await window.__spaLoadScript('web/ui/lb-mask.js', () => window.LbMask)
            .then(() => !!window.LbMask).catch(() => false)
          : false;
        if (ok) LbMask.enter((url, doc) => {
          it.mask = url || '';
          it.annots = doc || null;
          saveAnnots(it, doc, it.mask);
          renderInputArea();
        }, { existing: it.annots || it.mask });
      }
      function bindSlotTile(t, sl, it, i, blocked) {
        const def = SLOT_DEF[sl.kind];
        const x = t.querySelector('.x');
        if (x) x.onclick = e => { e.stopPropagation(); removeSlotItem(sl.kind, i); renderInputArea(); updateMode(); };
        t.onclick = e => {
          if (e.target.closest('.x')) return;
          e.stopPropagation();
          if (blocked) { flashSlotHint(def.label + '与已选素材互斥，请先清空已选素材'); return; }
          if (it && !it.pending) { viewSlotItem(it); return; }
          openSlotPicker(sl);
        };
        if (it) {
          const med = t.querySelector('video, img');
          /* 参考视频槽里的缩略图包着 `.rvthumb`：ready 必须加在**它**身上 ——
             ui.css 的 `.rvthumb:not(.ready) .tph`（特异性更高）否则会让占位层一直盖着首帧，
             表现就是「参考视频放好了，缩略图却是一片灰」。其它槽位照旧绑在外层格子上。 */
          const wrap = t.querySelector('.rvthumb') || t;
          if (med) Wb.thumbs.bind(wrap, med, mediaOf(it));
        }
        return t;
      }
      function paintPromptHint() {
        const ta = $('prompt'), hint = $('promptHint');
        if (!ta) return;
        const b = window.CharLimits.tts(((currentModel().prov || {}).tts) || {});
        ta.placeholder = TYPE === 'audio'
          ? '要合成的文本' + (window.CharLimits.has(b) ? '（' + window.CharLimits.range(b) + ' 字）' : '')
            + '（数字、英文缩写建议写成读法）'
          : TYPE === 'image' ? '描述人物、动作、场景或感觉…（打 @ 可引用素材库）'
            : '描述这一段视频的画面、镜头运动与氛围…（打 @ 可引用素材库）';
        if (!hint) return;
        if (TYPE !== 'audio' || !window.CharLimits.has(b)) { hint.hidden = true; hint.textContent = ''; return; }
        const bits = [window.CharLimits.cntLine(ta.value, b)];
        const g = window.CharLimits.gap(ta.value, b);
        if (g) bits.push(g);
        const bad = window.CharLimits.over(ta.value, b);
        hint.hidden = false;
        hint.className = 'prompt-hint' + (bad ? ' bad' : '');
        hint.textContent = bits.join(' · ');
        $('promptBox').classList.toggle('over', bad);
      }
      function renderInputArea() {
        const area = $('inputArea');
        if (!area) return;
        slots = modelSlots();
        const ta = $('prompt');
        if (ta) {
          paintPromptHint();
          ta.title = slots.length ? '可上传素材，或拖素材卡进来'
            : (comboNow() ? '当前模式不带素材' : '当前型号只支持纯文字');
        }
        /* 重建这一段罩在公共件里。要稳住的容器不是 `#inputArea` 自己：宽窗里滚的是左栏正文那一段
           （`.wb-body`，见 wb.css —— 生成区钉在栏底，栏自己不再滚），
           ≤1100px 那一档 CSS 把正文放开成 `overflow:visible`、改由 `.wb .layout` 整块滚（滚动容器搬家了，
           调用点不判窗宽，现问 `Wb.viewport.host`）。`area.innerHTML = ''` 之后逐格 appendChild，
           上面这一段矮下去时浏览器会把滚动位夹回上限 —— 表现是「点一颗槽位上的 × 移除素材，左栏弹回顶」。
           移除 / 清空那两路都走这一份，所以只在重建处罩一次。
           keep 还要罩住 `modeRow` / `topBools` / `shapeFields` 这三块：它们也在同一只滚动容器里、
           换型号时按声明增删行（空壳与有内容差出一整排）。画在 keep 之前的话，滚动位在抓到之前
           就已经被浏览器夹过一次，夹掉的那一截事后补不回来。 */
        Wb.viewport.keep(Wb.viewport.host(area) || area, () => {
          renderModeChips();
          {
            const a = renderTopBools(), b = renderShapeFields();
            if (a || b) refreshEst();
          }
          area.innerHTML = '';
          clearSlotOver();
          const head = $('slotHead'), headNote = $('slotHeadNote');
          if (head) {
            head.hidden = false;
            if (headNote) headNote.textContent = slots.length ? '同类内顺序即提交顺序'
              : (comboNow() ? '这一档不带参考素材（换上面一档就能加）' : '当前型号只支持纯文字生成，换个型号能加参考素材');
          }
          if (!slots.length) return;              // 没有槽位：建完空的一栏就收，收尾那句在下面照旧跑
          const blockedKinds = blockedSlotKinds();
          const gridSlots = slots.filter(s => GRID_KINDS.indexOf(s.kind) >= 0);
          const wideSlots = slots.filter(s => GRID_KINDS.indexOf(s.kind) < 0);
          if (gridSlots.length) {
            const box = document.createElement('div');
            box.className = 'assets-grid';
            area.appendChild(box);
            gridSlots.forEach(sl => {
              const items = slotItems(sl.kind);
              const blocked = blockedKinds.has(sl.kind);
              items.forEach((it, i) => {
                const d = document.createElement('div');
                d.innerHTML = slotTileHTML(sl, it, i, blocked);
                box.appendChild(bindSlotTile(d.firstElementChild, sl, it, i, blocked));
              });
              if (slotRoom(sl) > 0) {
                const def = SLOT_DEF[sl.kind];
                const note = slotNote(sl);
                const a = document.createElement('div');
                a.className = 'asset-slot' + (blocked ? ' blocked' : '');
                a.dataset.slot = sl.kind;
                const sub = [];
                sub.push('已有 ' + items.length + ' / ' + sl.max + unitOf(sl.kind));
                if (note) sub.push(note);
                a.innerHTML = '<span class="ic">' + icon(def.ic, 18) + '</span>'
                  + (items.length ? '<span>再加一个</span>' : '<span>' + window.esc(def.label) + '</span>')
                  + (sub.length ? '<span class="sub">' + window.esc(sub.join(' · ')) + '</span>' : '');
                a.title = blocked ? def.label + '：与已选素材互斥，清空已选后可添加'
                  : def.label + '：从资产库 / 我的收藏 / 本地上传挑';
                a.onclick = e => {
                  e.stopPropagation();
                  if (blocked) { flashSlotHint(conflictHint(blockedKinds) || (def.label + '与已选素材互斥，不能同时使用')); return; }
                  openSlotPicker(sl);
                };
                box.appendChild(a);
              }
            });
          }
          wideSlots.forEach(sl => {
            const items = slotItems(sl.kind);
            const blocked = blockedKinds.has(sl.kind);
            items.forEach((it, i) => {
              const d = document.createElement('div');
              d.innerHTML = wideSlotHTML(sl, it, i, blocked);
              area.appendChild(bindSlotTile(d.firstElementChild, sl, it, i, blocked));
            });
            if (slotRoom(sl) > 0) {
              const d = document.createElement('div');
              d.innerHTML = wideSlotHTML(sl, null, 0, blocked);
              const t = d.firstElementChild;
              t.onclick = e => {
                e.stopPropagation();
                if (blocked) { flashSlotHint(conflictHint(blockedKinds) || (SLOT_DEF[sl.kind].label + '与已选素材互斥，不能同时使用')); return; }
                openSlotPicker(sl);
              };
              area.appendChild(t);
            }
          });
          const gaps = shapeGaps();
          const gLines = gaps.lines;
          if (gLines.length) {
            const badKinds = [...new Set(gaps.rejected.concat(gaps.over).map(x => ROLE_KIND[x.role]))].filter(Boolean);
            const fit = fitComboFor(heldRoles());
            const canSwitch = !!(fit && fit.id !== cur().combo);
            const box2 = document.createElement('div');
            box2.className = 'conflict-hint';
            box2.style.color = 'var(--warn)';
            box2.innerHTML = gLines.map(x => '<div>' + window.esc(x) + '</div>').join('')
              + (canSwitch ? '<button type="button" class="ui-linkbtn">切到「' + window.esc(comboLabel(fit)) + '」</button>' : '')
              + (badKinds.length ? (canSwitch ? ' 或 ' : '') + '<button type="button" class="ui-linkbtn">清空这些素材</button>' : '')
              + (!canSwitch && !badKinds.length ? (gaps.missing.length ? '：补上缺的那一类素材，或换一档 / 换型号'
                : '：换一档或换回支持的型号') : '');
            const go = box2.querySelector('.ui-linkbtn');
            if (go) go.onclick = () => setCombo(fit.id);
            const cl = box2.querySelectorAll('.ui-linkbtn')[1];
            if (cl) cl.onclick = () => { badKinds.forEach(k => clearSlot(k)); renderInputArea(); updateMode(); };
            area.appendChild(box2);
          }
        });
        updateGoState();
        /* 素材槽的每一次增删都从这一份重建走：原始请求跟着重算，上传完参考文件
           预览里当场出现对应占位（不加的话面板停在投素材前那份旧体上）。 */
        refreshPreview();
      }
      function updateMode() {
        const m = inputs();
        const used = Object.keys(SLOT_DEF).filter(k => (m[k] || []).length);
        if (TYPE === 'audio') {
          const mode = curTtsMode();
          $('mode').textContent = mode === 'clone' ? '音色复刻' : (mode === 'design' ? '音色设计' : '文生语音');
          return;
        }
        $('mode').textContent = used.length
          ? used.map(k => SLOT_DEF[k].label + ' ×' + m[k].length).join(' · ')
          : (TYPE === 'image' ? '文生图' : '文生视频');
      }

      /* ============================ ⑤ 参数面板 ============================ */
      /* 这一块整片重画：它在左栏（一只滚动容器）里，重画后上面那段的高度变了，
         视口可能被夹回顶 → 走公共件 Wb.viewport.keep（左栏按锚点还位）。 */
      Wb.viewport.keep($('leftCol'), () => { $('advBody').innerHTML = ADV_BODY_HTML; });
      collectAdv();
      const RATIO_HINT = {
        '1:1': ['方形，适合头像与商品图', ''], '16:9': ['横屏，适合风景与视频感画面', 'land'], '9:16': ['竖屏，适合手机全屏与人物', 'port'],
        '4:3': ['横版，构图更稳', 'land'], '3:4': ['竖版，人物更显高', 'port'], '3:2': ['横版，接近相机比例', 'land'],
        '2:3': ['竖版海报比例', 'port'], '21:9': ['超宽，电影宽银幕', 'land'], '4:5': ['竖版，社交平台常用', 'port'],
      };
      function sizePxText(s) {
        const v = String(s == null ? '' : s).trim();
        if (!v) return '';
        return /^\d+\s*[x×*]\s*\d+$/.test(v) ? v.replace(/\s*[x*]\s*/g, '×') : v;
      }
      const MODE_ZH = { preset: '预设音色', design: '音色设计', clone: '音色复刻',
        bgm: '背景音乐', dialogue: '分句配音' };
      function fillSel(sel, values, fmt, defKey, id, opts) {
        if (!sel || !values || !values.length) return;
        const o = opts || {};
        const av = cur().autoVals;
        const prev = sel.value;
        const untouched = !(cur().touched || {})[id];
        const defs = o.defaults || {};
        sel.innerHTML = values.map(v => '<option value="' + window.esc(String(v)) + '">' + window.esc(fmt ? fmt(v) : String(v)) + '</option>').join('');
        const has = v => v !== undefined && v !== null && values.some(x => String(x) === String(v));
        const dflt = defKey ? defs[defKey] : undefined;
        let next;
        if (untouched && has(dflt)) next = String(dflt);
        else if (has(prev)) next = prev;
        else if (has(dflt)) next = String(dflt);
        else next = String(values[0]);
        sel.value = next;
        av[id] = next;
        if (window.Dropdowns) window.Dropdowns.sync(sel);
      }
      const show = (id, on) => { const el = $(id); if (el) el.hidden = !on; };
      const val = id => { const el = $(id); return el ? el.value : ''; };
      function noteModel(m) {
        const s = cur();
        if (s.lastModelId !== (m && m.id)) { s.lastModelId = m && m.id; s.touched = {}; }
      }
      function modelLimits(m) {
        const o = (window.Capabilities && Capabilities.scopedOptions)
          ? Capabilities.scopedOptions(m, cur().combo) : ((m && m.options) || {});
        const maxOut = Number(o.max_outputs) > 0 ? Math.max(1, Math.floor(Number(o.max_outputs))) : 1;
        const maxRef = (window.Capabilities && m && m.id) ? Math.max(0, Capabilities.rule(m, 'reference_image', cur().combo).max) : 0;
        return { maxOut, maxRef, defs: o.defaults || {} };
      }
      const ADV = {
        video: { kinds: AdvParams.VIDEO_KINDS, units: { count: '条' }, prefix: true,
          ids: { tier: 'tier', resolution: 'res', aspect_ratio: 'ar', size: 'size', duration: 'dur', count: 'draw' } },
        image: { kinds: AdvParams.IMAGE_KINDS, units: { count: '张' },
          ids: { quality: 'quality', aspect_ratio: 'ratio', size: 'size', output_format: 'format', count: 'count' } },
      };
      function advPlan(model, family) {
        const a = ADV[family], ids = a.ids || {}, t = cur().touched || {};
        const now = {}, vals = {};
        a.kinds.forEach(k => {
          const id = ids[k];
          vals[k] = val(id);
          if (t[id]) now[k] = 1;
        });
        return AdvParams.plan(model, {
          kinds: a.kinds, ids: ids, cur: vals, touched: now, units: a.units,
          scoped: true, combo: cur().combo,
          prefix: a.prefix ? ((model && model.name) || '') : '',
        });
      }
      function paintSel(k) {
        const sel = $(k.id);
        if (!sel) return;
        sel.innerHTML = AdvParams.optionsHTML(k);
        sel.value = k.value;
        cur().autoVals[k.id] = k.value;
        if (window.Dropdowns) window.Dropdowns.sync(sel);
      }
      function paintAdv(plan) {
        Object.keys(plan.kinds).forEach(x => { const k = plan.kinds[x]; paintSel(k); show(k.id + 'Wrap', k.on); });
      }
      function renderVideoParams() {
        const { model } = currentModel();
        const changed = cur().lastModelId !== model.id;
        noteModel(model);
        const plan = advPlan(model, 'video');
        paintAdv(plan);
        const dc = plan.kinds.count;
        $('drawHint').textContent = dc.list.length > 1
          ? '单次最多 ' + dc.list.length + ' 条 · 视频一条一个任务提交' : '';
        renderBoolRows(model, changed);
        paintVideoHints(model);
      }
      function paintVideoHints(m) {
        $('advSum').textContent = advPlan(m || currentModel().model, 'video').summary;
      }
      function renderBoolRows(model, modelChanged) {
        const box = $('boolRows');
        if (!box) return;
        const b = window.AdvExtras.html.bools(model, { av: cur().autoVals, forceDef: !!modelChanged });
        box.innerHTML = b.html;
        box.hidden = !b.count;
        cur().autoVals._boolCount = b.count;
      }
      function readBoolParams() {
        return window.AdvExtras.boolsFromDom($('boolRows'), cur().autoVals);
      }
      function platTopBools() {
        return window.AdvExtras.topBoolDecls(currentModel().prov);
      }
      function shapeCaps() {
        const { model } = currentModel();
        if (TYPE === 'audio' || !model || !model.id) return null;
        if (!window.Capabilities || !Capabilities.shapeState) return null;
        return Capabilities.shapeState(model, cur().combo, heldRoles(), val('tier'));
      }
      function capRowKey() {
        const cs = shapeCaps();
        return [val('model'), cur().combo || '', val('tier'), heldRoles().join(','),
          cs ? (cs.known ? 'ok' : 'unknown') : 'nocaps'].join('|');
      }
      function topBoolCtx() {
        const cb = comboNow();
        /* `model` 给 `only.when.model` 判（拾帧的「声音原话」只挂在 h3_ref2v 上）——
           画与读同一份上下文，提交体（createBody 的 sctx）也带同一个值。 */
        return { mode: (cb && cb.mode) || '', intent: (cb && cb.intent) || '', caps: shapeCaps(),
          model: (currentModel().model && currentModel().model.id) || '' };
      }
      function topBoolNow(d) {
        return window.AdvExtras.topBoolStateOf(d, topBoolCtx());
      }
      const BOOLS_FP = { v: '' };
      function renderTopBools(force) {
        const box = $('topBools');
        if (!box) return false;
        const prov = currentModel().prov;
        const st = cur().topBools || (cur().topBools = {});
        const decl = platTopBools();
        window.AdvExtras.prune(st, decl);
        const fp = capRowKey() + '|' + decl.map(([f, d]) => {
          const s = topBoolNow(d);
          return f + ':' + (s.hidden ? '!' + s.note : (s.def ? 'd' : 'o'));
        }).join(';');
        if (!force && fp === BOOLS_FP.v) return false;
        BOOLS_FP.v = fp;
        const h = window.AdvExtras.html.topBools(prov, currentModel().model, topBoolCtx(), st);
        box.innerHTML = h.html;
        box.hidden = !decl.length;
        if (window.fillIcons) fillIcons(box);
        return true;
      }
      function platShapeFields() {
        return window.AdvExtras.shapeFieldDecls(currentModel().prov);
      }
      function shapeFieldNow(d) {
        return window.AdvExtras.shapeFieldStateOf(d, shapeCaps(), topBoolCtx());
      }
      function shapeFingerprint() {
        return capRowKey() + '|' + platShapeFields().map(([f, d]) => {
          const s = shapeFieldNow(d);
          return f + ':' + (s.shown ? ((s.values || []).join('|') || 'free') : '!' + (s.why || ''));
        }).join(';');
      }
      let SHAPE_FP = '';
      function renderShapeFields(force) {
        const box = $('shapeFields');
        if (!box) return false;
        const fp = shapeFingerprint();
        if (!force && fp === SHAPE_FP) return false;
        SHAPE_FP = fp;
        const decl = platShapeFields();
        const st = cur().shape || (cur().shape = {});
        window.AdvExtras.prune(st, decl);
        if (!decl.length) { box.hidden = true; box.innerHTML = ''; return true; }
        const h = window.AdvExtras.html.shapeFields(currentModel().prov, shapeCaps(), topBoolCtx(), st);
        box.innerHTML = h.html;
        box.hidden = !h.shownCount;
        if (window.Dropdowns && box.querySelector('select[data-sf]')) Dropdowns.build(box);
        return true;
      }
      function advExtras(bools) {
        const { prov } = currentModel();
        const ctx = topBoolCtx();
        return window.AdvExtras.read({
          root: $('advBody'), prov: prov, ctx: ctx, caps: ctx.caps,
          topBoolState: cur().topBools || {}, shapeState: cur().shape || {}, bools: bools || {},
        });
      }
      function curImageModel() {
        const g = provGroups();
        for (const p of g) { const m = (p.models || []).find(x => p.id + '::' + x.id === $('model').value); if (m) return m; }
        const f = g[0] ? (g[0].models || [])[0] : null;
        return f || {};
      }
      function renderImageParams() {
        const m = curImageModel();
        noteModel(m);
        const plan = advPlan(m, 'image');
        paintAdv(plan);
        const cnt = plan.kinds.count, fmt = plan.kinds.output_format;
        $('countHint').textContent = cnt.list.length > 1
          ? '单次最多 ' + cnt.list.length + ' 张' : '该型号单次只能 1 张';
        const src = (window.Capabilities && Capabilities.sourceOf) ? Capabilities.sourceOf(currentModel().prov) : null;
        const where = src ? Capabilities.srcTextOf(src) : '';
        $('formatHint').textContent = fmt.list.length > 1
          ? fmt.list.length + ' 种（' + (plan.defaults.output_format ? '平台默认 ' + String(plan.defaults.output_format).toUpperCase() : '未声明默认值') + '）· ' + where : '';
        paintImageHints();
      }
      function paintImageHints() {
        const r = val('ratio');
        const hint = RATIO_HINT[r];
        const px = sizePxText(val('size'));
        $('ratioHint').innerHTML = hint ? '<span class="' + hint[1] + '">' + hint[0]
          + (px ? ' · ' + px : '') + '</span>' : '';
        $('advSum').textContent = advPlan(curImageModel(), 'image').summary;
      }
      function curAudioModel() {
        const list = audioModels(currentModel().prov);
        return list.find(m => $('model').value.split('::').pop() === m.id) || list[0] || {};
      }
      function curTtsMode() {
        const m = curAudioModel();
        const prov = currentModel().prov;
        const tts = (prov && prov.tts) || {};
        /* tts.modes 声明驱动（拾帧那种）：型号自己的 ttsMode 若在声明的模式表里，直接用它
           （bgm / design / dialogue 三档各发不同字段）。没声明 modes 的平台（MiMo/MiniMax）
           一字不改，仍按 modes 标志或 ttsMode 走老三档。 */
        const declared = Array.isArray(tts.modes) ? tts.modes.map(x => x && x.id) : [];
        if (m.ttsMode && declared.includes(m.ttsMode)) return m.ttsMode;
        const modes = (m.options && m.options.modes) || m.modes || [];
        if (modes.includes('voice_clone')) return 'clone';
        if (modes.includes('voice_design')) return 'design';
        if (modes.includes('text_to_speech')) return 'preset';
        return m.ttsMode || 'preset';
      }
      /* 当前模式在 tts.modes 声明里的那一项（没有声明就 null）—— 控件显隐与字段清单都读它。 */
      function curTtsModeDecl() {
        const prov = currentModel().prov;
        const tts = (prov && prov.tts) || {};
        return (Array.isArray(tts.modes) ? tts.modes : []).find(x => x && x.id === curTtsMode()) || null;
      }
      /* 语音「这一次要发什么」——预览与实发共用这一份字段组装（与三型生成同一口径）。
         design: 声音描述=style、试音台词=text；bgm: 提示词=prompt、歌词=lyrics、时长；
         dialogue: 正文按行拆成台词表 JSON、时长、音色卡（音频槽 → inputEntries）。 */
      function audioTtsFields(model, prompt) {
        const mode = curTtsMode();
        const base = { model: (model && model.id) || '', mode,
          format: val('formatA') || '', reg: REG };
        if (mode === 'design') {
          return { ...base, prompt: (val('style') || ''), text: prompt };
        }
        if (mode === 'bgm') {
          return { ...base, prompt, lyrics: (val('lyrics') || ''),
            duration: Number(val('audioDur')) || 0 };
        }
        if (mode === 'dialogue') {
          /* 正文按行拆句：speakers[].ref_text 留空（音色卡的声音由参考音频给），
             lines[].at 按时长均分（平台按这一段戏的秒数排每句的起点）。 */
          const lines = String(prompt || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
          const dur = Number(val('audioDur')) || 0;
          const step = lines.length ? (dur / lines.length) : 0;
          const script = { speakers: lines.map((_, i) => ({ id: 's' + (i + 1), ref_text: '' })),
            lines: lines.map((s, i) => ({ speaker: 's' + (i + 1), text: s, at: Math.round(step * i * 100) / 100 })) };
          const entries = slotItems('audio').map((x, i) => {
            const nm = String(x.name || '').trim();
            return { role: 'reference_audio', file: x.file || x.blob || null,
              src: String(x.src || x.url || ''), name: nm || ('音色卡' + (i + 1)),
              /* 预览占位带上序号与素材名：几张音色卡长得一模一样就分不清哪张对应哪段声音。 */
              placeholder: '<音色卡' + (i + 1) + (nm ? '「' + nm + '」' : '') + '>' };
          });
          return { ...base, prompt: JSON.stringify(script), duration: dur,
            inputEntries: entries };
        }
        /* 老三档（preset / clone）：沿用原来的 text + style，公共层 synthTts 同步那条要用。 */
        return { ...base, text: prompt, style: (val('style') || '') };
      }
      function renderAudioParams() {
        const prov = currentModel().prov;
        const models = audioModels(prov);
        const m = models.find(x => $('model').value.split('::').pop() === x.id) || models[0] || {};
        const fmts = window.TtsAdv.formats(prov, m);
        fillSel($('formatA'), fmts, f => f.toUpperCase() + (f === 'pcm16' ? '（会自动封装成 WAV）' : ''), null, 'formatA');
        const voices = window.TtsAdv.voices(prov, m);
        const vs = $('voice');
        const prevVoice = vs.value;
        vs.innerHTML = window.TtsAdv.voiceOptionsHTML(voices, prevVoice);
        if (prevVoice && [...vs.options].some(o => o.value === prevVoice)) vs.value = prevVoice;
        if (window.Dropdowns) window.Dropdowns.sync(vs);
        applyAudioCaps();
      }
      function syncStyleRow() {
        const on = TYPE === 'audio';
        const decl = curTtsModeDecl();
        /* 有 tts.modes 声明的平台按 fields 表显隐；没声明的老平台沿用 mode id 判断（一字不变）。 */
        const fields = decl ? (decl.fields || []) : null;
        const has = f => fields ? fields.includes(f) : false;
        const mode = curTtsMode();
        const showStyle = on && (fields ? has('style') : mode === 'design');
        const showLyrics = on && (fields ? has('lyrics') : mode === 'bgm');
        const showDur = on && (fields ? has('duration') : (mode === 'bgm' || mode === 'dialogue'));
        const showScript = on && (fields ? has('script') : mode === 'dialogue');
        const row = $('styleRow'); if (row) row.hidden = !showStyle;
        const lyr = $('lyricsRow'); if (lyr) lyr.hidden = !showLyrics;
        const dur = $('audioDurRow'); if (dur) dur.hidden = !showDur;
        const sc = $('scriptHint'); if (sc) sc.hidden = !showScript;
      }
      function applyAudioCaps() {
        const mode = curTtsMode();
        show('voiceCol', mode === 'preset');
        syncStyleRow();
        paintPromptHint();
        $('advSum').textContent = [($('model').value.split('::').pop()), mode === 'preset' ? val('voice') : (MODE_ZH[mode] || mode), val('formatA')].filter(Boolean).join(' · ');
      }
      function readAudioBools() {
        return window.TtsAdv.read(currentModel().prov, topBoolCtx(), cur().topBools || {}).topBools;
      }
      function renderParams() {
        if (TYPE === 'video') renderVideoParams();
        else if (TYPE === 'image') renderImageParams();
        else { renderAudioParams(); paintSubNote(); renderTopBools(); renderShapeFields(); updateGoState(); refreshEst(); return; }
        paintSubNote();
        renderShapeFields();
        syncDropdowns();
        renderTopBools();
        updateGoState();
        refreshEst();
      }
      $('advBody').addEventListener('click', e => {
        const tb = e.target.closest && e.target.closest('[data-tb]');
        if (!tb) return;
        const f = tb.dataset.tb;
        const st = cur().topBools || (cur().topBools = {});
        const decl = platTopBools().find(x => x[0] === f);
        st[f] = st[f] === undefined ? !topBoolNow(decl && decl[1]).def : !st[f];
        renderTopBools(true); refreshEst(); updateGoState();
        /* 顶层开关也进提交体（AdvExtras.read 把它并进 params）——预览跟着翻。 */
        refreshPreview();
      });
      $('advBody').addEventListener('change', e => {
        const tid = e.target && e.target.id;
        if (tid && cur().touched) cur().touched[tid] = 1;
        const sf = e.target && e.target.dataset ? e.target.dataset.sf : '';
        if (sf) (cur().shape || (cur().shape = {}))[sf] = e.target.value;
        if (e.target.id === 'model') { paintSubNote(); refreshEst(); updateGoState(); refreshPreview(); return; }
        if (TYPE === 'audio') applyAudioCaps();
        else if (TYPE === 'image') paintImageHints();
        else { readBoolParams(); paintVideoHints(); }
        renderShapeFields(); renderTopBools();
        refreshEst(); updateGoState();
        /* 「将要发出的请求」跟着变：型号、档位、画幅、顶层开关都在请求体里。 */
        refreshPreview();
      });
      $('advBody').addEventListener('input', e => {
        if (e.target.id === 'style') { updateGoState(); refreshPreview(); return; }
        const sf = e.target && e.target.dataset ? e.target.dataset.sf : '';
        if (sf) (cur().shape || (cur().shape = {}))[sf] = e.target.value;
        refreshPreview();
      });
      const unfold = AdvParams.fold($('advHead'), $('adv'), 'studio_adv_closed');
      disposers.push(unfold);

      async function refreshCaps() {
        const { prov } = currentModel();
        if (!prov || !window.Capabilities) return;
        const hint = $('capHint');
        try {
          const d = await Capabilities.refreshProvider(REG, prov, {});
          if (!d) { hint.textContent = ''; paintSubNote(); return; }
          ensureCombo();
          renderParams(); renderInputArea();
          /* P2.2：video / image 分支 renderParams() 内部已经调过 syncDropdowns()，
             这里只给它不调的 audio 分支补一次，省掉另外两种类型的下拉重复重建。 */
          if (TYPE === 'audio') syncDropdowns();
          hint.textContent = Capabilities.srcTextOf(Capabilities.sourceOf(prov));
        } catch (e) {
          hint.textContent = '能力接口读取失败：' + e.message;
        }
        paintSubNote();
      }

      /* ============================ ⑥ 费用预估 ============================ */
      let estGen = 0;
      let estShown = '';
      async function refreshEst() {
        const box = $('costTxt');
        const { prov, model } = currentModel();
        const gen = ++estGen;
        const alive = () => gen === estGen;
        if (!prov) { box.textContent = '注册表未加载'; return; }
        if (!estShown || box.textContent !== estShown) box.textContent = '估价中…';
        const put = html => { if (!alive()) return; estShown = html; if (box.innerHTML !== html) box.innerHTML = html; };
        if (TYPE === 'audio') {
          const pr = prov.pricing || {};
          const m = curAudioModel();
          const chars = ($('prompt').value || '').trim().length;
          if (pr.type === 'per_1k_chars' && m.price && m.price.per1kChars != null && chars) {
            const c = chars / 1000 * m.price.per1kChars;
            put('约 <b>' + window.esc(pr.currency || '¥') + c.toFixed(4) + '</b> <span class="note">' + chars + ' 字 × ' + window.esc(pr.currency || '¥') + window.esc(m.price.per1kChars) + '/千字</span>');
          } else if (pr.type === 'quote' && pr.endpoint) put('以平台实时报价为准');
          else put('<span class="note">平台未提供价格' + (chars ? '（本次 ' + chars + ' 字）' : '') + '</span>');
          return;
        }
        const cb = comboNow();
        if (!model || !model.id) { put(window.esc(prov.name) + ' · <span class="note">型号还没取到</span>'); return; }
        const bools = readBoolParams();
        const ex = advExtras(bools);
        const ap = advPlan(model, TYPE === 'image' ? 'image' : 'video').payload;
        const params = Object.assign({}, ap, {
          prompt: $('prompt').value,
          count: TYPE === 'image' ? Math.max(1, Number(val('count')) || 1) : Math.max(1, Number(val('draw')) || 1),
          topBools: ex.topBools,
        });
        if (TYPE === 'video') Object.assign(params, {
          creation_intent: (cb && cb.intent) || '', mode: (cb && cb.mode) || '', caps: shapeCaps(),
        });
        Object.assign(params, ex.shapeFields);
        try {
          const r = await AssetLib.estimateCost(prov, model, params, {});
          put(r && r.ok
            ? window.esc(prov.name) + ' · <b>' + window.esc(r.text) + '</b> <span class="note">' + window.esc(r.detail || '') + '</span>'
            : (r && r.skip
              ? window.esc(prov.name) + ' · <span class="note">' + window.esc((r && r.reason) || '这一档平台不提供询价') + '，以平台结算为准</span>'
              : window.esc(prov.name) + ' · <span class="note">报价不可用（' + window.esc((r && r.reason) || '平台未返回价格') + '），仍可生成</span>'));
        } catch (e) {
          put('<span class="note">估价失败：' + window.esc(window.errText(e)) + '</span>');
        }
      }

      /* ============================ ⑦ 就绪判定 ============================
         判据整份在 web/domain/gen-rules.js：这里只做两件事 ——
           ① 把界面上的状态折算成 plain 数据（型号、提示词、槽位计数、语音方式、扩展字段的不合格项），
           ② 把结论码翻成**本栏的说法**。
         以前这里自己排一遍规则、助手那边再排一遍，同一组参数一边拦一边放；
         现在两侧只剩说法不同，「拦不拦、因为什么」是同一个 code。
         翻不出来的 code = 有人往 GenRules.CODES 里加了判据却没在这一侧给说法 —— 宁可说得泛，
         也绝不能返回空串（空串在 `Wb.ready` 那里等于「可以提交」，等于把新判据静默放行）。 */
      const BLOCK_ZH = {
        'no-provider': () => '注册表里没有可用的' + TYPES[TYPE].zh + '型号',
        'no-model': () => '注册表里没有可用的' + TYPES[TYPE].zh + '型号',
        'key-not-configured': v => '「' + ((v.args || {}).name || '') + '」还没配密钥：到设置页配好再来',
        'provider-off': v => '「' + ((v.args || {}).name || '') + '」你在设置页里停用了：到设置页重新启用',
        'kind-text': () => '这一栏不提交文字任务',
        'kind-audio': () => '这一栏不提交语音合成',
        'empty-prompt': v => (v.args || {}).kind === 'audio' ? '请输入要合成的文本' : '请输入提示词',
        'param-value': v => '参数取值不在这一型号的声明里：' + (((v.args || {}).key) || ''),
        /* 这三条的措辞本来就由公共层给（谁声明的规矩谁说话），这里只把它接出来。 */
        'tts-way': v => ((v.args || {}).why || ''),
        'char-limits': v => ((v.args || {}).why || ''),
        'shape-field': v => ((v.args || {}).why || ''),
        'slot-shape': v => (((v.args || {}).lines) || []).join('；'),
        'slot-pairs': v => (((v.args || {}).lines) || []).join('；'),
        'slot-source': v => '第 ' + (((v.args || {}).i) + 1) + ' 项素材取不到字节，重新选一次',
        'slot-template': v => '注册表没声明 ' + (((v.args || {}).role || '（没写槽位）')) + ' 的提交形状，这个槽位发不出去',
        'slot-bytes': v => '「' + (((v.args || {}).name) || '这份素材') + '」' + window.fmtBytes((v.args || {}).bytes || 0)
          + ' 超过 ' + ((v.args || {}).role) + ' 的单文件上限 ' + window.fmtBytes((v.args || {}).maxBytes || 0),
        'slot-accept': v => '「' + (((v.args || {}).name) || '这份素材') + '」是 ' + ((v.args || {}).mime || '未知类型')
          + '，' + ((v.args || {}).role) + ' 只收 ' + ((v.args || {}).accept || ''),
        'attachment-drift': () => '素材的来源变了，请重新选一次',
      };
      function blockText(v) {
        const f = BLOCK_ZH[v.code];
        const s = f ? String(f(v) || '') : '';
        return s || ('这一组参数还提交不了（' + v.code + '）');
      }
      function genFacts() {
        const { prov, model } = currentModel();
        const audio = TYPE === 'audio';
        return {
          surface: 'page', kind: TYPE, prov, model, prompt: $('prompt').value || '',
          combo: audio ? '' : cur().combo,
          slots: audio ? {} : slotCounts(),
          tts: audio ? { mode: curTtsMode(), design: $('style').value || '', ref: slotItems('audio').length } : null,
          /* 扩展字段（平台自己声明的那些）合格不合格由 AdvExtras 判 —— 它读的是画出来的那一排控件，
             这一条事实只有界面拿得到，所以由这里递进去，模块只决定「有不合格项就不许提交」。 */
          extrasBad: audio ? [] : advExtras().bad,
        };
      }
      function submitBlockReason() {
        /* 判据没装载完就**不许提交**（与动作注册表那侧同一立场：拿不到判据不等于判据通过）。
           正常路径下 shell.html 先把 web/domain/gen-rules.js 挂上，这里只是兜住加载顺序坏掉的情况。 */
        if (!window.GenRules || !GenRules.whyNot) return '提交判据没装载完，先刷新页面再试';
        const v = GenRules.whyNot(genFacts());
        return v ? blockText(v) : '';
      }
      /* 声明在 updateGoState 之前：这一带的 boot 序列里有人先调它，`let` 的暂时性死区会当场抛。 */
      let submitting = 0;
      function updateGoState() {
        if (!window.Wb) return;
        /* 「提交中」也算不就绪：Wb.ready 只看这条函数给的原因，动一下输入框就不会把在提交中的按钮重新点亮。 */
        Wb.ready({ btn: $('go'), tip: $('goWhy'), scope: $('leftCol'),
          reason: () => (submitting ? '正在提交，先等这一轮落定' : submitBlockReason()) });
      }
      $('prompt').addEventListener('input', () => { updateGoState(); paintPromptHint(); if (TYPE === 'audio') refreshEst(); refreshPreview(); });
      $('prompt').addEventListener('change', updateGoState);
      $('clearAll').onclick = async () => {
        /* 按钮此刻是「撤销清空」→ 这一击就是撤销，不再问第二遍。 */
        if (clearedShot) { restoreClearShot(); return; }
        const m = inputs();
        const nSlots = Object.keys(m).reduce((n, k) => n + (m[k] || []).length, 0);
        const hasText = !!((($('prompt').value || '') + ' ' + ($('style').value || '')).trim());
        /* 本来就是空的：这不是「做完了」而是「你点了但什么都没发生」，必须出声（warn 一定弹）。 */
        if (!nSlots && !hasText) { setStatus('<span class="warn">这一栏本来就是空的</span>'); return; }
        const parts = [];
        if (hasText) parts.push(TYPE === 'audio' ? '要合成的文本与音色描述' : '提示词');
        if (nSlots) parts.push(nSlots + ' 个参考素材');
        parts.push('参数');
        const ok = await Confirm.ask({
          title: '清空这一栏？',
          body: '将清掉' + parts.join('、') + '（只清' + TYPES[TYPE].zh + '这一栏）。'
            + '清掉后 ' + (CLEAR_UNDO_MS / 1000) + ' 秒内再点这个按钮可以撤销，过期或切走类型就找不回。',
          okLabel: '清空', cancelLabel: '先不清', danger: true,
        });
        if (!ok) return;
        clearedShot = {
          type: TYPE,
          prompt: $('prompt') ? $('prompt').value : (cur().prompt || ''),
          style: $('style') ? $('style').value : (cur().style || ''),
          topBools: Object.assign({}, cur().topBools),
          inputs: Object.keys(m).reduce((o, k) => { o[k] = (m[k] || []).map(it => Object.assign({}, it)); return o; }, {}),
        };
        Object.keys(m).forEach(k => (m[k] || []).forEach(releaseItemUrl));
        cur().inputs = { image: [], video: [], audio: [], frame_first: [], frame_last: [] };
        cur().prompt = ''; cur().style = ''; cur().topBools = {};
        $('prompt').value = ''; $('style').value = '';
        syncPromptBack();
        InlinePolish.clear($('polishInline'));
        renderInputArea(); renderParams(); updateMode(); refreshEst(); refreshPreview(); setStatus('');
        paintPromptHint(); updateGoState();
        clearButtonPaint(true);
        clearTimeout(clearedTimer);
        clearedTimer = setTimeout(dropClearShot, CLEAR_UNDO_MS);
        setStatus('<span class="ok">✓ 已清空这一栏 · ' + (CLEAR_UNDO_MS / 1000) + ' 秒内再点「撤销清空」可以放回来</span>');
      };

      /* ============================ ⑧ AI 润色 ============================ */
      const MEDIA_KIND_ZH = { image: '图片', video: '视频', audio: '音频' };
      function polishImageList() {
        const srcOf = it => it.file || it.src || it.url;
        const out = [];
        const m = inputs();
        if (TYPE === 'audio') return out;
        /* 编号与真正发出去的顺序一致：参考图 → 首帧 → 尾帧（提交时 SLOT_DEF 就是这个顺序）。
           画过批注的把编号图带上（label 注明，prepareMedia 排在紧随其后的那一发）；结构化
           批注另走 annot，由 TextAI.materialNote 拼进系统提示词，模型才能把编号和文案对上。 */
        let n = 0;
        const add = (it, role, note) => {
          const s = srcOf(it);
          if (!s) return;
          n += 1;
          out.push({ label: '参考图' + n + (note ? ' · ' + note : '') + (it.mask ? '（附编号批注图）' : ''),
            src: s, mask: it.mask || '', annot: it.annots || null, token: '@参考图' + n, role });
        };
        (m.image || []).forEach(it => add(it, 'reference_image'));
        (m.frame_first || []).forEach(it => add(it, 'first_frame', '首帧'));
        (m.frame_last || []).forEach(it => add(it, 'last_frame', '尾帧'));
        return out;
      }
      /* 这一轮要交给文字 AI 的素材：图片之外还有视频 / 音频 —— 编号与提交体一致
         （参考图 → 参考视频 → 参考音频），能力判定与字节读取都交给 TextAI.prepareMedia。 */
      function polishMediaAll() {
        const srcOf = it => it.file || it.src || it.url;
        const m = inputs();
        const out = [];
        const image = TYPE === 'audio' ? [] : polishImageList();
        image.forEach(x => out.push({ kind: 'image', label: x.label, src: x.src, mask: x.mask || '',
          annot: x.annot || null, token: x.token, role: x.role }));
        (m.video || []).forEach((it, i) => {
          const s = srcOf(it);
          if (s) out.push({ kind: 'video', label: '参考视频' + (m.video.length > 1 ? ' ' + (i + 1) : ''), src: s, token: '@视频' + (i + 1), role: 'reference_video' });
        });
        (m.audio || []).forEach((it, i) => {
          const s = srcOf(it);
          if (s) out.push({ kind: 'audio', label: '参考音频' + (m.audio.length > 1 ? ' ' + (i + 1) : ''), src: s, token: '@音频' + (i + 1), role: 'reference_audio' });
        });
        return out;
      }
      function polishMaterials() {
        const items = polishMediaAll().map(x => ({
          label: x.label, token: x.token, role: x.role, kind: MEDIA_KIND_ZH[x.kind], mk: x.kind,
          annot: x.annot || null, sent: false,
          hint: x.kind === 'video' ? '沿用它的运镜和节奏'
            : x.kind === 'audio' ? (TYPE === 'audio' ? '按这个音色来念' : '沿用它的节奏')
              : '',
        }));
        return items;
      }
      const POLISH_SYS = { video: 'video', image: 'img', audio: 'audio' };

      /* ============================ @素材（与导演台共用一份浮层） ============================
         候选 = 这一栏已有的参考素材 + 素材库（角色 / 场景 / 道具）。选中之后把 `@名字`
         写进提示词，素材库那一条顺手把它的图加进「参考图」槽位。 */
      function mentionNames() {
        const s = new Set();
        const D = window.Chars;
        const lib = (D && D.Lib) ? (D.Lib.list() || []) : [];
        lib.forEach(c => {
          const nm = String((c && c.name) || '').trim();
          if (!nm) return;
          s.add(nm);
          if (!D.Cast || !D.Cast.assetsOf) return;
          (D.Cast.assetsOf(c) || []).forEach(a => {
            if (!a || !a.src) return;
            const an = String((D.Cast.assetName && D.Cast.assetName(a)) || '').trim();
            if (an) s.add(nm + '·' + an);
          });
        });
        const m = inputs();
        let n = 0;
        if (TYPE !== 'audio') {
          (m.image || []).forEach(() => { n += 1; s.add('参考图' + n); s.add('图片' + n); });
          if ((m.frame_first || []).length) { n += 1; s.add('参考图' + n); s.add('图片' + n); s.add('首帧'); s.add('开头画面'); }
          if ((m.frame_last || []).length) { n += 1; s.add('参考图' + n); s.add('图片' + n); s.add('尾帧'); s.add('结尾画面'); }
        }
        (m.video || []).forEach((_, i) => { s.add('视频' + (i + 1)); s.add('参考视频'); s.add('参考视频' + (i + 1)); });
        (m.audio || []).forEach((_, i) => { s.add('音频' + (i + 1)); s.add('参考音频'); s.add('参考音频' + (i + 1)); });
        return s;
      }
      function studioMentionCands(q) {
        const D = window.Chars;
        const kw = String(q || '').toLowerCase();
        const out = [];
        const add = (name, meta, pic, extra) => {
          if (kw && name.toLowerCase().indexOf(kw) < 0 && meta.toLowerCase().indexOf(kw) < 0) return;
          out.push(Object.assign({ kind: 'ref', name, pic, meta }, extra));
        };
        const m = inputs();
        if (TYPE !== 'audio') {
          let n = 0;
          (m.image || []).forEach(it => {
            n += 1;
            add('参考图' + n, '本栏素材 · @参考图' + n + (it.name ? ' · ' + it.name : ''), mediaOf(it));
          });
          if ((m.frame_first || []).length) {
            n += 1;
            add('首帧', '本栏素材 · @参考图' + n, mediaOf(m.frame_first[0]));
          }
          if ((m.frame_last || []).length) {
            n += 1;
            add('尾帧', '本栏素材 · @参考图' + n, mediaOf(m.frame_last[0]));
          }
        }
        (m.video || []).forEach((it, i) => add('视频' + (i + 1), '本栏素材 · 参考视频' + (it.name ? ' · ' + it.name : ''), '', { ic: 'film' }));
        (m.audio || []).forEach((it, i) => add('音频' + (i + 1), '本栏素材 · 参考音频' + (it.name ? ' · ' + it.name : ''), '', { ic: 'mic' }));
        const lib = (D && D.Lib) ? (D.Lib.list() || []) : [];
        lib.forEach(c => {
          const nm = String((c && c.name) || '');
          if (!nm) return;
          if (kw && nm.toLowerCase().indexOf(kw) < 0) return;
          const pic = (D.refPicOf ? D.refPicOf(c) : D.picOf(c)) || '';
          const kindZh = (D.LIB_KINDS && D.LIB_KINDS[D.libKindOf(c)]) || '素材';
          const na = Math.max(0, (D.Cast.assetsOf(c) || []).length);
          out.push({ kind: 'lib', name: nm, entry: c, pic: pic, sub: libraryPicChoices(c).length > 1,
            meta: [kindZh, String(c.group || '').trim()].filter(Boolean).join(' · ')
              + (pic ? '' : ' · 还没有预览图') + (na ? ' · ' + na + ' 张资产' : ''),
            off: !pic && !na });
        });
        return out.slice(0, 30);
      }
      function studioMentionMeta(nm) {
        const D = window.Chars;
        const m = inputs();
        let n = 0;
        if (TYPE !== 'audio') {
          const imgs = (m.image || []).slice();
          for (let i = 0; i < imgs.length; i += 1) {
            n += 1;
            if (nm === '参考图' + n || nm === '图片' + n) {
              return { pic: mediaOf(imgs[i]), meta: '本栏素材 · 第 ' + n + ' 张图' + (imgs[i].name ? ' · ' + imgs[i].name : '') };
            }
          }
          if ((m.frame_first || []).length) { n += 1; if (nm === '首帧' || nm === '开头画面' || nm === '参考图' + n) return { pic: mediaOf(m.frame_first[0]), meta: '本栏素材 · 第 ' + n + ' 张图（首帧）' }; }
          if ((m.frame_last || []).length) { n += 1; if (nm === '尾帧' || nm === '结尾画面' || nm === '参考图' + n) return { pic: mediaOf(m.frame_last[0]), meta: '本栏素材 · 第 ' + n + ' 张图（尾帧）' }; }
        }
        const vi = /^视频(\d+)$/.exec(nm);
        if (vi && m.video && m.video[Number(vi[1]) - 1]) return { pic: '', ico: 'film', meta: '本栏素材 · 参考视频' + (m.video[Number(vi[1]) - 1].name ? ' · ' + m.video[Number(vi[1]) - 1].name : '') };
        if (nm === '参考视频' && m.video && m.video[0]) return { pic: '', ico: 'film', meta: '本栏素材 · 参考视频' + (m.video[0].name ? ' · ' + m.video[0].name : '') };
        const ai = /^音频(\d+)$/.exec(nm);
        if (ai && m.audio && m.audio[Number(ai[1]) - 1]) return { pic: '', ico: 'mic', meta: '本栏素材 · 参考音频' + (m.audio[Number(ai[1]) - 1].name ? ' · ' + m.audio[Number(ai[1]) - 1].name : '') };
        if (nm === '参考音频' && m.audio && m.audio[0]) return { pic: '', ico: 'mic', meta: '本栏素材 · 参考音频' + (m.audio[0].name ? ' · ' + m.audio[0].name : '') };
        const lib = (D && D.Lib) ? (D.Lib.list() || []) : [];
        const mentionKindZh = x => (D.LIB_KINDS && D.LIB_KINDS[D.libKindOf(x)]) || '素材';
        const sepAt = nm.indexOf('·');
        const host = sepAt > 0 ? lib.find(x => x && x.name === nm.slice(0, sepAt)) : null;
        const assetHit = host ? (D.Cast.assetsOf(host) || []).find(a => a && a.src
          && ((String((D.Cast.assetName && D.Cast.assetName(a)) || '').trim()) === nm.slice(sepAt + 1))) : null;
        if (assetHit) return { pic: assetHit.src, meta: mentionKindZh(host) + ' · ' + nm.slice(sepAt + 1) + '（' + (host.name || '') + ' 的资产）' };
        const c = lib.find(x => x && x.name === nm);
        if (!c) return null;
        const pic = (D.refPicOf ? D.refPicOf(c) : D.picOf(c)) || '';
        let meta = mentionKindZh(c);
        if (String(c.group || '').trim()) meta += ' · ' + String(c.group).trim();
        if (!pic) meta += ' · 还没有预览图';
        return { pic, meta };
      }
      /* 素材库那一条的一张图 → 这一栏的「参考图」槽位。
         判据与「点槽位选一张」那条链同一套：能力声明 / 互斥 / 上限 / 去重。 */
      function addLibPicToInputs(entry, pick) {
        const nm = (entry && entry.name) || '这一条';
        const note = String((pick && pick.note) || '').trim();
        const label = libraryTokenOf(nm, note);
        const pic = (pick && pick.src) || (window.Chars ? ((Chars.refPicOf ? Chars.refPicOf(entry) : Chars.picOf(entry))) : '');
        if (!pic) {
          return { ok: false, why: note
            ? '《' + nm + '》的' + note + '还没有图'
            : '《' + nm + '》还没有预览图，先到素材库给它出一张（或自己传一张）' };
        }
        const sl = slots.find(x => x.kind === 'image');
        if (!sl) {
          return { ok: false, why: TYPE === 'audio'
            ? '音频栏没有「参考图」这个入口，token 已写进提示词'
            : '当前型号没有「参考图」这个入口，token 已写进提示词' };
        }
        if (blockedSlotKinds().has('image')) return { ok: false, why: '参考图与已选素材互斥，先清空已选素材再加' };
        const arr = slotItems('image');
        if (arr.some(x => x.src === pic || x.url === mediaOf({ src: pic }))) return { ok: true, dup: true, label: label };
        if (arr.length >= sl.max) return { ok: false, why: '参考图最多 ' + sl.max + ' 张，先删掉一张再加' };
        arr.push({ src: pic, url: mediaOf({ src: pic }), name: label, type: '图片', kind: 'image', fromLib: true });
        renderInputArea(); updateMode();
        persistInputsSoon();
        return { ok: true, label: label };
      }
      function studioMentionPicked(c, pick, info) {
        if (!c || c.kind !== 'lib') return;
        const r = addLibPicToInputs(c.entry, pick);
        const token = (info && info.token) || ('@' + libraryTokenOf(c.name, pick && pick.note));
        if (r.ok && !r.dup) setStatus('<span class="ok">✓ 已把《' + window.esc(token) + '》加进参考图</span>');
        else if (r.dup) setStatus('《' + window.esc(token) + '》已经在参考图里了');
        else setStatus('<span class="warn">提示词里的 ' + window.esc(token) + ' 已经写上；' + window.esc(r.why) + '</span>');
      }
      const mention = createAssetMention({
        idPrefix: 'studioMention',
        ta: () => $('prompt'),
        back: () => $('promptBack'),
        names: mentionNames,
        cands: studioMentionCands,
        metaOf: studioMentionMeta,
        subChoices: entry => libraryPicChoices(entry),
        tokenOf: (c, pick) => (c.kind === 'lib' ? libraryTokenOf(c.name, pick && pick.note) : c.name),
        onPick: studioMentionPicked,
        emptyHTML: () => (window.Chars && Chars.Lib
          ? '素材库还是空的。到「素材库」页建几条角色 / 场景 / 道具。'
          : '读不到素材库模块，刷新一次；还不行就到「素材库」页看看能否打开。'),
      });
      const syncPromptBack = () => { try { mention.syncBack(); } catch (e) { /* 高亮失败不影响输入 */ } };

      $('polishBtn').onclick = async () => {
        const ta = $('prompt');
        /* 忙标位同样在入口第一行同步置上（与「拆分片段」同一条判据）：
           以前它在 await TextAI.canRun 之后，那一段里双击会把两条润色同时发出去，
           后回来的那份覆盖先回来的，白花一轮 tokens。 */
        const btn = $('polishBtn');
        if (btn.disabled) return;
        /* 忙与闲只切状态（公共层 aiBtnState）：那一行字与图标各归哪一格由画法那一份管，
           页面不另存「闲时那句话」的副本 —— 副本一漂，按钮还原后就成了另一副样子。 */
        window.aiBtnState(btn, true);
        const release = () => window.aiBtnState(btn, false);
        const refused = t => { release(); setStatus(t); };
        const original = ta.value.trim();
        if (original.length < 2) { refused('<span class="err">先写几个字再润色</span>'); return; }
        if (!TextAI.prov(REG)) { refused('<span class="err">没有可用的文字 AI</span>'); return; }
        if (!(await TextAI.canRun(REG))) { refused('<span class="err">请先在「设置」填文字 AI 密钥</span>'); return; }
        const host = $('polishInline');
        $('splitInline').hidden = true;
        const mediaList = () => polishMediaAll();
        let media = [];
        const materials = () => {
          const list = polishMaterials();
          /* 只有真的随消息附上的那几条才算 sent（能力没开或某一条读不出来时不写「已附上」）。 */
          const sent = new Set(media.map(x => x.kind + '|' + x.label));
          return list.map(x => Object.assign({}, x, { sent: sent.has(x.mk + '|' + x.label) }));
        };
        /* 润色那一发也留原始请求快照（掩码随图附上，只有这一路带）——tag 单独一段，
           面板在生成预览下面单列一块，两份不打架。 */

        /* 双稿切分（主稿 + 【对照稿】）：三档都走公共的 `AiStream.bi` —— 是否真的出对照稿
           由 Skill 正文决定，纯朗读稿那一路不出标记，切分器整份回主稿，行为与单稿版一致。
           流式时只把主稿灌进面板；对照稿不进面板，收尾随 run 的返回进结果面板的参照块。 */
        const refLangWord = TYPE === 'video' ? '中文' : '英文';
        let lastRefLang = '';
        const call = async (sys, user, ctl) => ctl
          ? AiStream.bi(REG, sys, user, { media, ctl })
          /* 没有结果面板 ctl 时也要流式：摊平 chunk 攒全文再切双稿，行为与原来整包一致。 */
          : TextAI.splitBi(await (typeof TextAI.chatStream === 'function'
            ? TextAI.chatStream(REG, sys, user, { media })
            : TextAI.chat(REG, sys, user, { media })));
        const prep = async () => { const p = await TextAI.prepareMedia(REG, mediaList()); media = p.media; return p; };
        const taskWord = TYPE === 'audio' ? '朗读稿' : TYPE === 'image' ? '生图提示词' : '视频提示词';
        /* Skill 正文里的 {duration} / {mode} / {model} / {ar} / {assets}：
           工作台知道这一次选的型号、时长、画幅与手上的素材，按当前控件值填进正文。 */
        const studioVarsNow = () => {
          const cm = currentModel();
          let payload = {};
          try {
            if ((TYPE === 'video' || TYPE === 'image') && cm && cm.model) {
              payload = advPlan(cm.model, TYPE === 'image' ? 'image' : 'video').payload;
            }
          } catch (e) { payload = {}; }
          const provName = (cm && cm.prov) ? (cm.prov.displayName || cm.prov.name || '') : '';
          const list = materials();
          return {
            duration: TYPE === 'video'
              ? (Number(payload.duration) > 0 ? Number(payload.duration) + ' 秒' : '按型号声明的默认时长')
              : '',
            mode: TYPE === 'video' ? (comboLabel(comboNow()) || '纯文字') : '',
            model: (cm && cm.model) ? String(cm.model.id || '') + (provName ? '（' + provName + '）' : '') : '未选型号',
            ar: payload.ar || payload.size || '按型号声明的默认画幅',
            assets: list.length ? TextAI.materialNote(list) : '这一次没有参考素材',
          };
        };
        /* 变量里的「附上了几张」取决于 prep 的结果，所以系统提示词在 prep 之后现拼。 */
        const studioSysNow = () => TextAI.prompt(POLISH_SYS[TYPE], undefined, studioVarsNow());
        /* 音频那一档没有 {assets} 变量，素材清单仍走 polishExtra 那句话。 */
        const extraMaterials = () => (TYPE === 'audio' ? materials() : undefined);
        const run = async (answers, ctl) => {
          const picked = await prep();
          if (ctl && ctl.note && picked.note) ctl.note(picked.note);
          const sys = TextAI.polishSys(studioSysNow(), TextAI.polishExtra({ media, materials: extraMaterials(), answers, text: original }));
          const r = await call(sys, TextAI.polishUser(taskWord, original), ctl);
          /* 对照稿记下语言（「按这句再改」要照它交代两段式）；没出对照稿就空着，
             follow 轮照空交代「不要写标记行」（纯朗读稿那一路）。 */
          lastRefLang = r.ref ? refLangWord : '';
          return { after: r.main, reference: r.ref, note: picked.note };
        };
        const ask = async () => {
          const picked = await prep();
          const sys = TextAI.polishSys(studioSysNow(), TextAI.polishExtra({ media, materials: extraMaterials(), stage: 'ask' }));
          return await TextAI.askPolish(REG, sys, TextAI.askUser(taskWord, original, { tail: '素材清单见系统提示' }),
            { media });
        };
        const follow = async (askText, current, ctl, ctx) => {
          const picked = await prep();
          if (ctl && ctl.note && picked.note) ctl.note(picked.note);
          const extra = TextAI.polishExtra({ media, materials: materials(), answers: (ctx && ctx.answers) || '' });
          const p = TextAI.followPrompt({ what: taskWord, ask: askText, current, extra, refLang: lastRefLang });
          const r = await call(p.sys, p.user, ctl);
          lastRefLang = r.ref ? refLangWord : '';
          return { after: r.main, reference: r.ref, note: picked.note };
        };
        try {
          await InlinePolish.interactive(host, {
            ask: TextAI.shouldAsk() ? ask : null, run, before: original,
            askTitle: 'AI 想先问几个问题', askIntro: '没答的按默认理解走',
            onFollow: follow,
            followPlaceholder: TYPE === 'audio'
              ? '还要怎么改？例：再口语一点 / 压到两句 / 数字写成中文读法'
              : '还要怎么改？例：运镜写具体动作 / 光线改成正午 / 只留一句',
            onApply: (v, extra) => {
              /* 对照稿随「采用」进草稿（提交时随任务进归档）；这一轮没出对照稿就清掉旧的。 */
              setDraftAlt(extra && extra.reference);
              ta.value = v;
              /* 走手打同一条链：草稿 / 闸门 / 估价 / **原始请求预览**都跟着刷新 ——
                 只写 value 的话，右侧「原始请求」会停在润色前那一句。 */
              ta.dispatchEvent(new Event('input', { bubbles: true }));
              setStatus('<span class="ok">✓ 已替换' + (TYPE === 'audio' ? '文本' : '提示词') + '</span>');
            },
            onStatus: t => setStatus(t),
          });
        } catch (e) { InlinePolish.clear(host); setStatus('<span class="err">润色失败：' + e.message + '</span>'); }
        finally { release(); }
      };

      /* ==================== ⑧-a2 H3 规范优化（平台自带改写，声明驱动） ====================
         拾帧的视频型号带一个官方改写接口（provider.promptTools.optimize 声明，成功计费、失败不扣）：
         按 H3 提示词规范把随手一句改写成正式稿。英文稿是要发去下单的那份（平台按它理解画面），
         中文稿只是给人对照的 —— 面板里默认收起，点「中文稿」展开。 */
      $('h3PolishBtn').onclick = async () => {
        const btn = $('h3PolishBtn');
        if (btn.disabled) return;
        const { prov, model } = currentModel();
        if (!window.PromptTools || !PromptTools.taskKindOf(prov, model && model.id)) return;
        window.aiBtnState(btn, true);
        const release = () => window.aiBtnState(btn, false);
        const refused = t => { release(); setStatus(t); };
        const original = $('prompt').value;
        if (original.trim().length < 2) { refused('<span class="err">先写几个字再优化</span>'); return; }
        try {
          const r = await PromptTools.optimize(prov, {
            prompt: original, model: model && model.id, duration: Number(val('dur')) || 0 });
          InlinePolish.show($('polishInline'), {
            title: 'H3 规范优化',
            note: (r.skill ? r.skill + ' · ' : '') + '英文稿写进提示词，中文稿供对照',
            after: r.en, before: original, reference: r.zh, referenceLabel: '中文稿',
            onApply: (v, extra) => {
              /* 英文稿进提示词、中文稿随「采用」进草稿 —— 与 AI 润色同一份存显（两稿都落本地） */
              setDraftAlt(extra && extra.reference);
              const ta = $('prompt');
              ta.value = v;
              /* 走手打同一条链（与 AI 润色同一份写回）：草稿 / 闸门 / 估价 / 原始请求都跟着刷新 */
              ta.dispatchEvent(new Event('input', { bubbles: true }));
              setStatus('<span class="ok">✓ 已替换提示词</span>');
            },
          });
        } catch (e) {
          setStatus('<span class="err">优化失败：' + window.esc(window.errText(e)) + '</span>');
        } finally { release(); }
      };

      /* ==================== ⑧-b 拆分片段批量生成（仅图像栏） ==================== */
      $('splitBtn').onclick = () => {
        const p = $('splitInline');
        const on = p.hidden;
        p.hidden = !on;
        if (on) { try { InlinePolish.clear($('polishInline')); } catch (e) {} }
      };
      $('splitCancel').onclick = () => { $('splitInline').hidden = true; };
      /* 那一排选项的读法与「自定义…」那一格的显隐都在 SplitPlan 里（与导演台同一份），
         这一页只负责：把节点取手递进去、把自定义那一格的字落到本机。 */
      const splitSel = () => window.SplitPlan.read('wb', $);
      $('splitDim').addEventListener('change', () => window.SplitPlan.syncCustom('wb', $, { focus: window.focusQuiet }));
      $('splitDimCustom').addEventListener('input', () => { writeLS('studio_split_dim_custom', $('splitDimCustom').value); });
      /* 「生成后填入视频栏」：确认拆分方案那一刻先把占位卡填进视频栏，生成完原位换真图。 */
      const videoFill = createVideoFill({
        type: () => TYPE, setType,
        slots: () => slots, slotItems, slotRoom, blockedSlotKinds,
        renderInputArea, writeLS, readLS, toast: Toast,
      });
      $('splitFillVideo').checked = videoFill.pref();
      $('splitFillVideo').addEventListener('change', () => videoFill.setPref($('splitFillVideo').checked));
      const split = createImageSplit({
        $, setStatus, reg: () => REG,
        polishImageList, polishMaterials, userLines: () => window.SplitPlan.userLines(splitSel()),
        inputs,
        uploadImageRefs, createImageOnce, withCreateRetry, saveSyncImages,
        adoptTasks, loadServer, tallyRun: () => tally.run(true), maybeSubmitErr: e => maybeSubmitErr(e),
        updateGoState, modelLimits, val, advPlan, advExtras, topBoolCtx,
      });
      let splitBusy = false;
      $('splitGo').onclick = async () => {
        /* 忙标位在入口第一行同步置上：以前它排在 await TextAI.canRun 之后，
           那一段空档里双击会开出两条拆分（同一段描述烧两份钱）。
           所以每个提前返回都要走 release() 放行。 */
        if (splitBusy) return;
        splitBusy = true;
        const btn = $('splitGo'), prev = btn.textContent;
        btn.disabled = true;
        const release = () => { splitBusy = false; btn.disabled = false; btn.textContent = prev; };
        const refused = t => { release(); setStatus(t); };
        if (($('prompt').value || '').trim().length < 2) { refused('<span class="err">先写一段描述再拆分</span>'); return; }
        if (!TextAI.prov(REG)) { refused('<span class="err">没有可用的文字 AI</span>'); return; }
        if (!(await TextAI.canRun(REG))) { refused('<span class="err">请先在「设置」填文字 AI 密钥</span>'); return; }
        const blk = submitBlockReason();
        if (blk) { refused('<span class="err">' + window.esc(blk) + '</span>'); return; }
        const { prov, model } = currentModel();
        let fillOn = false;
        try {
          btn.textContent = '规划片段…'; setStatus('正在拆分片段…');
          const planned = await split.planImageSegments();
          setStatus('');
          const est = await split.estimateLine(prov, model,
            planned.length * Math.max(1, Number(val('count')) || 1));
          const items = await PromptReview.openList({
            title: '片段拆分方案',
            sub: '按图像栏现在的设置逐条提交：' + split.settingsLine(model) + (est ? ' · ' + est : ''),
            items: planned.map(sg => ({ label: sg.label, text: sg.prompt, useRef: sg.useRef, sub: split.reviewSub(sg) })),
            applyLabel: '采用并生成这批图',
            hint: '逐条修改或删掉不想生成的片段',
            retry: async () => (await split.planImageSegments()).map(sg =>
              ({ label: sg.label, text: sg.prompt, useRef: sg.useRef })),
          });
          if (!items) { setStatus(''); return; }
          const segs = items.map(it => ({ label: String(it.label || '').slice(0, 12),
            prompt: String(it.text || '').trim(), useRef: it.useRef !== false })).filter(x => x.prompt);
          if (!segs.length) { Toast.err('没有可用的片段'); return; }
          $('splitInline').hidden = true;
          /* 参考图要趁还在图像栏时传好：填占位卡那一步会切到视频栏，
             之后 inputs() 问的就是视频栏那一份了。 */
          const refs = segs.some(s => s.useRef)
            ? (await uploadImageRefs(prov)).map(id => ({ assetId: id })) : [];
          fillOn = !!($('splitFillVideo') && $('splitFillVideo').checked);
          /* 设置快照必须趁还在图像栏时取：下面 fill() 会把界面切到视频栏，之后再读
             高级参数读到的是视频那一栏的声明（图片请求带上 turbo / prompt_optimization 被平台拒收）。 */
          const batchPlan = split.imageBatchPlan(model);
          const placed = fillOn ? videoFill.fill(segs) : 0;
          const fillNote = fillOn && placed < segs.length
            ? (placed ? '已填 ' + placed + ' / ' + segs.length + ' 张占位卡进视频栏（放不下的照常生成）'
              : '视频栏没有能收图片的空位，占位卡没填（照常生成）') : '';
          const msg = await split.submitImageBatch(segs, prov, model, {
            plan: batchPlan,
            refs,
            onTask: (i, taskId) => videoFill.markTask(i, taskId),
            onSync: (i, saved) => videoFill.resolveSaved(i, saved),
            onFail: (i, why) => videoFill.fail(i, why),
          });
          const orphans = fillOn ? videoFill.sweep() : 0;
          setStatus(msg + (fillNote ? '；' + fillNote : '')
            + (orphans ? '；' + orphans + ' 张占位卡没等到任务号，已摘掉' : ''));
        } catch (e) {
          if (fillOn) videoFill.sweep();
          setStatus(''); Toast.err('拆分片段失败：' + errText(e));
        } finally { release(); }
      };

      /* ============================ ⑨ 提交 ============================ */
      const SUBMIT_UI_MS = 12000, RESUBMIT_ARM_MS = 10000;
      const pendingSubmits = [];
      let submitRun = 0, armedAt = 0;
      /* 「还有没有没落定的提交」只看 inflight / uncertain 两种状态：一次生成多条时每条都有自己的记录，
         第一条回来不等于其余的也回来了。 */
      const unresolvedSubmit = () => pendingSubmits.find(s => s.state === 'inflight' || s.state === 'uncertain') || null;
      const resubmitArmed = () => armedAt && Date.now() - armedAt < RESUBMIT_ARM_MS;
      const maybeSubmitErr = e => !!(window.Api && Api.maybeSubmitted ? Api.maybeSubmitted(e) : false);
      /* 落定的记录只留最近 8 条，未落定的一条都不许丢：以前的 `while (length > 8) shift()`
         会把仍在途的那一条挤出去，界面立刻不再拦截，用户接着点就是第二份付费任务。 */
      function prunePending() {
        const done = pendingSubmits.map((s, i) => (s.state === 'settled' ? i : -1)).filter(i => i >= 0);
        for (let i = 0; i + 8 < done.length; i++) pendingSubmits[done[i]] = null;
        for (let i = pendingSubmits.length - 1; i >= 0; i--) if (!pendingSubmits[i]) pendingSubmits.splice(i, 1);
      }
      function trackSubmit(meta, work) {
        /* 每次调用一份**独立**记录：调用方传进来的只是一个描述（哪一次运行、哪一类、什么提示词），
           状态由这里自己维护 —— 一次生成多条时循环里传的是同一个对象，共用就把别人也「落定」了。 */
        const rec = Object.assign({}, meta || {});
        const at = Date.now();
        rec.at = at; rec.state = 'inflight';
        pendingSubmits.push(rec);
        prunePending();
        renderPendingHint();
        const late = () => Date.now() - at > SUBMIT_UI_MS;
        const settled = Promise.resolve().then(work).then(r => {
          rec.state = 'settled';
          if (late()) Toast.receipt('平台刚受理（等了 ' + Math.round((Date.now() - at) / 1000) + ' 秒）');
          prunePending();
          renderPendingHint();
          return r;
        }, e => {
          rec.failed = true;
          if (e && e.afterPaid) {
            /* 平台明确已经出活（钱已经花），失败的是本机落盘那一侧：没有什么可「核对」的，
               也不许报「创建失败」—— 由调用方按 savedFailed 给出「再存一次本机」那条路。 */
            rec.state = 'settled';
            prunePending();
            renderPendingHint();
            throw e;
          }
          if (maybeSubmitErr(e)) {
            rec.state = 'uncertain'; rec.note = errText(e) || '请求中断';
            setStatus('<span class="warn">平台可能已受理（' + rec.note + '）</span>');
            loadServer(1, true).catch(() => {}).then(r => {
              /* loadServer 把单页失败咽进 serverErrs 里照样 resolve：核对真做成了才算落定，
                 否则「已核对列表」这句话只是把「不知道」说成了「放心」。 */
              if (!r || !r.ok) {
                rec.note = '列表这次没取回来，还没核对上';
              } else {
                rec.state = 'settled';
                setStatus('<span class="warn">已核对，别重复生成</span>');
              }
              prunePending();
              renderPendingHint();
            });
          } else {
            rec.state = 'settled';
            setStatus('<span class="err">创建失败：' + window.esc(window.errText(e)) + '</span>');
            prunePending();
            renderPendingHint();
          }
          if (late()) Toast.err('创建失败：' + errText(e));
          throw e;
        });
        settled.catch(() => {});
        return settled;
      }
      function armResubmit() {
        armedAt = Date.now();
        setStatus('<span class="warn">上一次提交还在等平台响应：再点一次「生成」就会再提交一份</span>');
        renderPendingHint();
      }
      function renderPendingHint() {
        const box = $('pendingHint');
        if (!box) return;
        const un = unresolvedSubmit();
        if (!un) { box.style.display = 'none'; box.innerHTML = ''; stopPendingTick(); return; }
        startPendingTick();
        const secs = Math.max(1, Math.round((Date.now() - un.at) / 1000));
        box.style.display = '';
        box.innerHTML = '<span class="warn">还在等平台响应（' + secs + ' 秒）。'
          + '</span> 再点会重复扣费：<button type="button" class="ui-linkbtn" data-force>仍然提交</button>';
        const b = box.querySelector('[data-force]');
        if (b) b.onclick = () => { armedAt = Date.now(); $('go').click(); };
      }
      let pendingTick = null;
      function startPendingTick() { if (!pendingTick) pendingTick = setInterval(() => { if (document.hidden || !isActive()) return; renderPendingHint(); }, 1000); }
      function stopPendingTick() { if (pendingTick) { clearInterval(pendingTick); pendingTick = null; } }
      const onVis = () => { if (!document.hidden && isActive()) renderPendingHint(); };
      document.addEventListener('visibilitychange', onVis);
      disposers.push(() => document.removeEventListener('visibilitychange', onVis));

      const idemHeader = prov => ((prov && prov.create && prov.create.idempotencyKey === false) || !(window.crypto && crypto.randomUUID))
        ? {} : { 'Idempotency-Key': crypto.randomUUID() };
      async function withCreateRetry(doCreate, msg) {
        try { return await doCreate(); }
        catch (e) {
          if (window.Api && Api.isRetryableCreateError && Api.isRetryableCreateError(e)) {
            setStatus('<span class="warn">' + msg + '正在自动重试一次…</span>');
            await new Promise(r => setTimeout(r, 1200));
            return await doCreate();
          }
          throw e;
        }
      }
      async function uploadToPlatform(prov, blob, name, mime, onStage, role) {
        return await AssetTransfer.toAsset(prov.id, blob, { reg: REG, name, contentType: mime, onStage, role });
      }
      async function buildInputEntries(prov, model) {
        const entries = [];
        const m = inputs();
        for (const k of Object.keys(SLOT_DEF)) {
          if (k === 'audio' && TYPE === 'audio') continue;
          for (const x of (m[k] || [])) {
            if (x.pending) continue;                 // 拆分占位卡还在等图，不发
            const role = SLOT_DEF[k].role;
            const tpl = (window.Api && Api.inputTemplate) ? Api.inputTemplate(prov, role) : null;
            if (tpl && tpl.needsUpload) {
              const label = SLOT_DEF[k].label;
              const onStage = (st, info) => { const t = uploadStageText(st, info, label); if (t) setStatus(t); };
              const blob = await AssetTransfer.blobOf(x.file || x.dl || x.src || x.url, onStage);
              const mime = (x.file && x.file.type) || blob.type
                || (({ video: 'video/mp4', audio: 'audio/mpeg' })[window.mediaKindOf(x.type)] || 'image/png');
              const aid = await uploadToPlatform(prov, blob, x.name || (label + (mime.includes('video') ? '.mp4' : '')), mime, onStage, role);
              if (aid) entries.push({ role, assetId: aid });
            } else {
              const url = x.file ? await AssetTransfer.toDataURL(x.file) : await srcToDataURL(x.src || x.url);
              if (url) entries.push({ role, url });
            }
          }
        }
        return entries;
      }
      /* 素材槽位的**预览版**（不上传）：真发时 `buildInputEntries` 会把要上传的素材
         传到平台拿资产号，预览绝不能触发那次上传（占平台配额、真花时间）——
         所以这里用一句占位说明交出**同一个形状**。
         与真发那份的差别只有那一个值（资产号 → 占位说明），别的（role、落点、many 与否）完全一样。 */
      function buildInputEntriesPlan(prov, model) {
        const entries = [];
        const m = inputs();
        for (const k of Object.keys(SLOT_DEF)) {
          if (k === 'audio' && TYPE === 'audio') continue;
          /* 占位带上同类序号与素材名：一栏多份素材时占位长得一模一样就分不清哪份对应哪份
             （拾帧 H3 的提示词还按 <Picture 2> 这种序号引用素材）。 */
          const list = (m[k] || []).filter(x => !x.pending);
          let n = 0;
          for (const x of list) {
            const role = SLOT_DEF[k].role;
            const tpl = (window.Api && Api.inputTemplate) ? Api.inputTemplate(prov, role) : null;
            if (!tpl) continue;
            if (tpl.needsUpload) {
              n++;
              const nm = String(x.name || '').trim();
              entries.push({ role, placeholder: '<' + (SLOT_DEF[k].label || role)
                + (list.length > 1 ? n : '') + (nm ? '「' + nm + '」' : '') + '>' });
            } else {
              const src = String(x.src || x.url || '');
              if (!src) continue;
              entries.push({ role, url: src.indexOf('/asset/') === 0 ? ('<本机资产，发送时先转存：' + src + '>') : src });
            }
          }
        }
        return entries;
      }
      /* 这一栏**将要发出**的请求体（dry-run：一个网络请求都不发）。
         三型各拼各的，但每一型都复用**提交时那一份字段组装**（createVideoOnce / createImageOnce /
         合成那一路）—— 两边各拼一次的话，预览与实发迟早不一样。
         型号与平台都走 `currentModel()`（下拉里选中的那一个），与提交那条链同一份。 */
      function previewBody() {
        if (!window.Api || !TYPE) return null;
        const cm = currentModel();
        const prov = cm && cm.prov;
        if (!prov) return null;
        const model = cm.model || {};
        const prompt = ($('prompt') && $('prompt').value) || '';
        if (TYPE === 'video') {
          if (!model.id) return null;
          const cb = comboNow();
          const shape = { mode: (cb && cb.mode) || '', intent: (cb && cb.intent) || '', caps: shapeCaps() };
          const ap = advPlan(model, 'video').payload;
          const bools = readBoolParams();
          const ex = advExtras(bools);
          return Api.preview(prov, 'create', {
            model: model.id, prompt,
            tier: ap.tier || '', duration: Number(ap.duration) || 0, res: ap.res || '', ar: ap.ar || '',
            size: ap.size || '', creation_intent: shape.intent, shape,
            inputEntries: buildInputEntriesPlan(prov, model), params: ex.params,
          });
        }
        if (TYPE === 'image') {
          if (!model.id) return null;
          const ap = advPlan(model, 'image').payload;
          const std = { model: model.id, prompt };
          ['quality', 'ar', 'size', 'format'].forEach(k => { if (ap[k] !== undefined) std[k] = ap[k]; });
          const n = Math.max(1, Number(val('count')) || 1);
          if (ap.count !== undefined) std.count = n;
          /* 参考图与实发同一份拼装处：声明了模板的平台走 inputEntries（占位说明代替资产号），
             没声明的平台才是老的 `inputs` 直传 —— 预览里显示的体要就是真发会发的那一个。
             本地上传的条目只有 file / fileKey（刷新留存回来的连 file 都要等 IndexedDB 补），
             别按「有地址才算素材」把它滤掉。 */
          const refEntries = (inputs().image || []).filter(x => !x.pending
            && (x.assetId || x.src || x.url || x.file || x.fileKey));
          if (refEntries.length) {
            if (Api.inputTemplate && Api.inputTemplate(prov, 'reference_image')) {
              std.inputEntries = buildInputEntriesPlan(prov, model);
            } else {
              std.inputs = refEntries.map(x => ({ role: 'reference_image',
                asset_id: (x.assetId && (!window.AssetTransfer || AssetTransfer.isPlatformId(x.assetId))) ? x.assetId : (x.src || x.url) }));
            }
          }
          const ex = advExtras();
          std.params = ex.params;
          std.shape = topBoolCtx();
          return Api.preview(prov, 'create', std);
        }
        /* 语音：走公共层 `AiGen.previewTts`（与语音台同一份字段组装）。 */
        const m = curAudioModel();
        if (!m || !m.id) return null;
        const ex = advExtras();
        const audioFields = audioTtsFields(m, prompt);
        return window.AiGen && AiGen.previewTts ? AiGen.previewTts(prov, {
          ...audioFields, voice: (val('voice') || ''),
          format: val('formatA') || '', bools: ex.topBools || {},
        }) : null;
      }
      /* 刷新预览（去抖 + 防乱序在 RawRequest.schedule 里）。
         算不出来就保持上一份 —— **不显示空 JSON**（那会被读成「这次没有请求体」）。 */
      function refreshPreview() {
        if (!window.RawRequest || !RawRequest.schedule || !TYPE) return;
        const tag = 'studio:' + TYPE;
        RawRequest.schedule(tag, () => {
          const pv = previewBody();
          if (!pv) return null;
          const cm = currentModel();
          const prov = cm && cm.prov;
          return { label: '', provider: (prov && prov.id) || '', providerName: (prov && (prov.displayName || prov.name)) || '',
            endpoint: 'create', method: pv.method, path: pv.path, body: pv.body };
        });
      }
      async function createVideoOnce(prov, model, prompt, entries) {
        const modelId = (model && model.id) || String(model || '');
        if (!modelId) throw new Error('没选出要用的视频型号：在左栏「型号」里挑一个');
        const cb = comboNow();
        const shape = { mode: (cb && cb.mode) || '', intent: (cb && cb.intent) || '', caps: shapeCaps() };
        const ap = advPlan(model, 'video').payload;
        const t = { model: modelId, prompt, tier: ap.tier || '', res: ap.res || '', ar: ap.ar || '',
          dur: Number(ap.duration) || 0, size: ap.size || '', entries };
        const bools = readBoolParams();
        const ex = advExtras(bools);
        const d = await Api.request(prov, 'create', {
          method: 'POST', headers: idemHeader(prov),

          log: { type: '视频生成',
            /* 双稿：润色 / H3 优化采用过的对照稿随任务进归档（英中两稿都落本地） */
            promptLang: draftAltNow().lang, promptAlt: draftAltNow().alt, promptAltLang: draftAltNow().altLang,
            meta: { 模型档位: t.tier, 分辨率: t.res, 画幅: t.ar || t.size, 时长: t.dur ? t.dur + 's' : '',
            输入模式: cb ? comboLabel(cb) : '',
            顶层参数: ex.summary,
            参考素材: entries.length ? entries.length + ' 个' : '',
            生成音频: bools.generate_audio !== undefined ? (bools.generate_audio ? '是' : '否') : '',
            平台润色: (function () { const on = Object.keys(ex.topBools).filter(k => ex.topBools[k]); return on.length ? '是' : ''; })() } },
          body: Api.createBody(prov, { model: t.model, prompt: t.prompt, tier: t.tier, duration: t.dur, res: t.res, ar: t.ar,
            size: t.size, creation_intent: shape.intent, shape, inputEntries: t.entries,
            params: ex.params }),
        });
        if (d.error) throw new Error(d.error.message || '创建失败');
        const p = Api.parseItem(prov, d) || {};
        return { taskId: p.genId || d.id || d.task_id || d.requestId || d.job_id || p.assetId, priceText: Api.priceText(prov, p) };
      }
      /* refs：上传好的参考图（字符串资产号或 { assetId }）；plan：拆分批量那份设置快照
         （批次中途改界面不影响后面几条）。素材输入按 registry 的 inputTemplates 声明拼
         （与视频那一路同一份拼装处），没声明的平台退回老的 `inputs` 直传写法。 */
      async function createImageOnce(prov, model, prompt, refs, n, plan) {
        const refList = (refs || []).map(r => (typeof r === 'string' ? { assetId: r } : r))
          .filter(r => r && (r.assetId || r.url));
        const ap = plan ? (plan.payload || {}) : advPlan(model, 'image').payload;
        const inputs2 = [];
        ['quality', 'ar', 'size', 'format'].forEach(k => { if (ap[k] !== undefined) inputs2.push({ k: k, v: ap[k] }); });
        const std = { model: model.id, prompt };
        for (const x of inputs2) std[x.k] = x.v;
        if (ap.count !== undefined) std.count = n;
        if (refList.length) {
          if (Api.inputTemplate && Api.inputTemplate(prov, 'reference_image')) {
            std.inputEntries = refList.map(r => ({ role: 'reference_image', assetId: r.assetId || '', url: r.url || '' }));
          } else {
            std.inputs = refList.map(r => ({ role: 'reference_image', asset_id: r.assetId || r.url }));
          }
        }
        const ex = plan ? { params: plan.params || {}, topBools: {}, summary: plan.summary || '' } : advExtras();
        std.params = ex.params;
        std.shape = plan ? (plan.shape || {}) : topBoolCtx();
        const d = await Api.request(prov, 'create', {
          method: 'POST', headers: idemHeader(prov),

          log: { type: '图片生成',
            /* 双稿：润色采用过的对照稿随任务进归档 */
            promptLang: draftAltNow().lang, promptAlt: draftAltNow().alt, promptAltLang: draftAltNow().altLang,
            meta: { 画质: ap.quality || '', 画幅: ap.ar || '', 格式: ap.format || '',
            本批张数: n > 1 ? n + ' 张' : '', 参考图: refList.length ? refList.length + ' 张' : '',
            顶层参数: ex.summary } },
          body: Api.createBody(prov, std),
        });
        if (d.error) throw new Error(d.error.message || '创建失败');
        const sync = Api.syncMedia(prov, d);
        if (sync) return { sync, priceText: '' };
        const p = Api.parseItem(prov, d) || {};
        /* 任务号优先取 parseItem 按 list.map 解析出的 genId（拾帧回包把 id 嵌在 job_id 里，
           裸 d.id 拿不到；视频那一路 2070 早已这么写）—— 漏了它，拾帧图片会永远报
           「接口没有返回任务号」，明明已建单扣费。 */
        return { taskId: p.genId || d.id || d.task_id || d.job_id || p.assetId, priceText: Api.priceText(prov, p) };
      }
      async function saveSyncImages(prov, model, prompt, items, fmtChoice) {
        const out = [];
        const notes = [];
        const list2 = items || [];
        for (let i = 0; i < list2.length; i++) {
          const it = list2[i];
          let b64 = it.b64 || '';
          if (!b64 && it.url) {
            const onStage = (st, info) => { const t = uploadStageText(st, info, '产物'); if (t) setStatus(t); };
            let blob = null;
            try { blob = await AssetTransfer.blobOf(it.url, onStage); }
            catch (e) { notes.push('第 ' + (i + 1) + ' 张取不回字节：' + errText(e)); continue; }
            if (!blob) { notes.push('第 ' + (i + 1) + ' 张取不回字节（平台没给内容）'); continue; }
            b64 = dataURLToB64(await AssetTransfer.toDataURL(blob));
          }
          if (!b64) { notes.push('第 ' + (i + 1) + ' 张没有可保存的字节'); continue; }
          const url = it.url || '';
          const urlExt = (url.match(/\.(png|jpe?g|webp)(?:\?|$)/i) || [])[1];
          const raw = String(it.format || urlExt || fmtChoice
            || (model.options && model.options.defaults && model.options.defaults.output_format) || '').toLowerCase();
          const fmt = /^(png|jpe?g|webp)$/.test(raw) ? raw.replace('jpg', 'jpeg') : 'png';
          const ext = window.fileExtOf ? window.fileExtOf({ type: '图片', format: fmt }) : (fmt === 'jpeg' ? 'jpg' : fmt);
          let saved = null;
          try {
            saved = await Api.saveLocalAsset({
              name: '生图-' + (prompt || '').replace(/\s+/g, ' ').trim().slice(0, 16) + '.' + ext,
              mime: fmt === 'jpeg' ? 'image/jpeg' : (fmt === 'webp' ? 'image/webp' : 'image/png'),
              format: fmt === 'jpeg' ? 'jpeg' : fmt, data: b64,
              meta: { prompt, model: model.id, provider: prov.id },
            });
          } catch (e) { notes.push('第 ' + (i + 1) + ' 张存不进资产库：' + errText(e)); continue; }
          out.push({ id: saved.assetId || saved.id, url: saved.url || Api.assetSrc(saved.assetId || saved.id) });
        }
        out.notes = notes;
        return out;
      }
      async function audioRefBase64() {
        const it = slotItems('audio')[0];
        if (!it) return '';
        let blob = it.file || null;
        if (!blob && it.src) blob = await AssetTransfer.blobOf(it.src || it.url);
        if (!blob) return '';
        return await AssetTransfer.toDataURL(blob);
      }
      async function synthAudio(t) {
        const prov = currentModel().prov;
        /* 异步音频（拾帧三型）：字段组装走 audioTtsFields（与预览同一份），
           t 里带着提交那一刻快照的 mode / lyrics / duration / script / entries，不回头读 DOM。 */
        if (prov && prov.tts && prov.tts.async === true) {
          const r = await AiGen.synthTts(prov, {
            model: t.model, mode: t.voiceMode, prompt: t.prompt, text: t.text,
            style: t.style || '', lyrics: t.lyrics || '', duration: t.duration,
            inputEntries: t.audioEntries || [], format: t.format, reg: REG,
            name: (t.text || t.prompt || '语音').slice(0, 16),
            onStage: t.onStage, bools: t.bools || {}, meta: { 音频方式: MODE_ZH[t.voiceMode] || t.voiceMode },
          });
          return { assetId: r.assetId, url: r.url, format: r.format, bytes: r.bytes,
            usageText: r.genId ? ('任务 ' + r.genId) : '', priceText: '', transcript: '' };
        }
        const mode = t.voiceMode || 'preset';
        const useRef = mode === 'clone';
        const voiceValue = useRef ? (await audioRefBase64()) : (mode === 'design' ? '' : t.voice);
        const r = await AiGen.synthTts(prov, { model: t.model, text: t.text, style: t.style || '',

          voice: voiceValue, format: t.format, bools: t.bools || {},
          meta: { voice: useRef ? '参考音频复刻' : t.voice } });
        return { assetId: r.assetId, url: r.url, format: r.format, bytes: r.bytes,
          usageText: '', priceText: '', transcript: '' };
      }
      $('go').onclick = async () => {
        /* 同步守卫放在第一行：以前这里只靠 disabled，而 Wb.ready 在用户动一下提示词之后就按
           「输入合不合法」重写 disabled —— 提交还在路上，按钮却被重新点亮，再点一份就是第二次扣费。 */
        if (submitting) { setStatus('<span class="warn">还在提交中，已拦住</span>'); return; }
        const why = submitBlockReason();
        if (why) { setStatus('<span class="err">' + why + '</span>'); updateGoState(); return; }
        if (unresolvedSubmit() && !resubmitArmed()) { armResubmit(); return; }
        const { prov, model } = currentModel();
        const runId = ++submitRun;
        const uiDeadline = Date.now() + SUBMIT_UI_MS;
        submitting++;
        $('go').disabled = true;
        updateGoState();
        try {
          const rec = { run: runId, kind: TYPE, prompt: $('prompt').value, model: model.id };
          if (TYPE === 'audio') await submitAudio(rec);
          else if (TYPE === 'image') await submitImage(rec, prov, model);
          else await submitVideo(rec, prov, model, uiDeadline);
        } catch (e) {
          /* 记账层已经写过状态行了；这里只保证按钮状态回来 */
        } finally {
          submitting = Math.max(0, submitting - 1);
          updateGoState();
          renderPendingHint();
        }
      };
      async function submitVideo(rec, prov, model, uiDeadline) {
        const prompt = $('prompt').value.trim();
        const draw = Math.max(1, Number(val('draw')) || 1);
        const allIn = Object.keys(SLOT_DEF).flatMap(k => (inputs()[k] || []).map(x => ({ k, x })));
        let entries = [];
        if (allIn.length) {
          if (window.Capabilities) {
            const keep = Capabilities.submitRoles(model, allIn.map(({ k }) => SLOT_DEF[k].role));
            if (keep && keep.drop && keep.drop.length) {
              setStatus('<span class="warn">这个型号不收：' + keep.drop.map(r => ROLE_ZH[r] || r).join('、') + '，已不带去</span>');
            }
          }
          setStatus('处理输入素材…');
          /* 上传失败必须写回状态行：以前这里直接往外抛，外层 `submit()` 的 catch 只负责
             把按钮恢复，底栏就永远停在「正在申请参考视频上传地址…」那一句上 ——
             看起来像卡死，其实请求早失败了。 */
          try { entries = await buildInputEntries(prov, model); }
          catch (e) {
            setStatus('<span class="err">参考素材没能上传：' + window.esc(errText(e)) + '</span>');
            throw e;
          }
        }
        const created = [];
        let failed = 0;
        for (let i = 0; i < draw; i++) {
          const left = uiDeadline - Date.now();
          const p = trackSubmit(rec, async () => {
            const r = await withCreateRetry(() => createVideoOnce(prov, model, prompt, entries), '平台的提示词编译服务这次出错（任务未创建、未扣费），');
            const dur0 = Number(val('dur')) || 0;
            if (r && r.taskId) {
              const da = draftAltNow();
              created.push({ id: r.taskId, provider: prov.id, prompt,
                extra: { tier: val('tier'), res: val('res'), ar: val('ar'), dur: dur0, model: (model && model.id) || '',
                  promptAlt: da.alt, promptLang: da.lang, promptAltLang: da.altLang } });
            }
            tally.run(true);
            return r;
          });
          if (left > 0) { try { await Promise.race([p, new Promise(r => setTimeout(r, left))]); } catch (e) { /* 下面记账 */ } }
          try { await p; } catch (e) { failed++; }
        }
        if (created.length) {
          setStatus('<span class="ok">✓ 已提交 ' + created.length + ' 条任务</span>'
            + (failed ? '<span class="warn">（另有 ' + failed + ' 条没提交出去）</span>' : ''));
          adoptTasks(created).catch(() => {});
        } else setStatus('<span class="err">创建失败</span>' + (failed ? '（' + failed + ' 条都提交失败）' : ''));
      }
      async function uploadImageRefs(prov) {
        const assetIds = [];
        for (const p of (inputs().image || [])) {
          if (p.assetId && (!window.AssetTransfer || AssetTransfer.isPlatformId(p.assetId))) { assetIds.push(p.assetId); continue; }
          const onStage = (st, info) => { const t = uploadStageText(st, info, '参考图'); if (t) setStatus(t); };
          let file = p.file;
          if (!file) {
            const blob = await AssetTransfer.blobOf(p.url || p.src, onStage);
            file = new File([blob], 'ref.png', { type: blob.type || 'image/png' });
          }
          assetIds.push(await AssetTransfer.toAsset(prov.id, file, { reg: REG, name: file.name, onStage }));
        }
        return assetIds;
      }
      async function submitImage(rec, prov, model) {
        const prompt = $('prompt').value.trim();
        const lim = modelLimits(model);
        const total = Math.max(1, Number(val('count')) || 1);
        let assetIds = [];
        try { assetIds = await uploadImageRefs(prov); }
        catch (e) {
          setStatus('<span class="err">参考图没能上传：' + window.esc(errText(e)) + '</span>');
          throw e;
        }
        const perReq = Math.max(1, lim.maxOut);
        const created = [];
        const synced = [];
        let failed = 0;
        for (let left = total; left > 0; left -= perReq) {
          const n = Math.min(perReq, left);
          const p = trackSubmit(rec, async () => {
            const r = await withCreateRetry(() => createImageOnce(prov, model, prompt, assetIds, n), '平台的提示词编译服务这次出错（任务未创建、未扣费），');
            if (r && r.taskId) {
              const da = draftAltNow();
              created.push({ id: r.taskId, provider: prov.id, prompt,
                extra: { tier: val('tier'), res: val('res'), ar: val('ar'), quality: val('quality'), size: val('size'), model: (model && model.id) || '',
                  promptAlt: da.alt, promptLang: da.lang, promptAltLang: da.altLang } });
            }
            else if (r && r.sync) synced.push(...r.sync);
            tally.run(true);
            return r;
          });
          try { await p; } catch (e) { failed++; }
        }
        if (synced.length) {
          setStatus('<span class="ok">✓ 已返回，正在把产物存进资产库…</span>');
          let saved = [], saveErr = '';
          try { saved = await saveSyncImages(prov, model, prompt, synced, val('format')); }
          catch (e) { saveErr = errText(e); }
          const notes = saved.notes || [];
          if (saved.length) {
            setStatus('<span class="ok">✓ 已生成 ' + saved.length + ' 张，已存入资产库</span>'
              + (notes.length ? '<span class="warn">（另有 ' + notes.length + ' 张没存进去：' + notes.slice(0, 2).join('；') + '）</span>' : ''));
          } else if (saveErr) {
            setStatus('<span class="err">产物没能存进资产库：' + saveErr + '</span>');
          } else {
            setStatus('<span class="err">产物没有存进资产库：' + (notes.slice(0, 2).join('；') || '一张都没取到') + '</span>');
          }
          loadServer(1); tally.run(true);
        }
        if (created.length) {
          setStatus('<span class="ok">✓ 已提交 ' + created.length + ' 条任务</span>');
          adoptTasks(created).catch(() => {});
        } else if (!synced.length) setStatus('<span class="err">创建失败</span>');
      }
      async function submitAudio(rec) {
        const text = $('prompt').value.trim();
        const mode = curTtsMode();
        const t = { localId: 'at_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
          text, style: mode === 'design' ? $('style').value.trim() : '', model: $('model').value.split('::').pop(),
          format: val('formatA'), voice: mode === 'preset' ? val('voice') : (mode === 'clone' ? '参考音频复刻' : '音色设计'),
          voiceMode: mode, bools: readAudioBools(), status: 'creating', ts: Date.now(),
          mtype: '音频', provider: (currentModel().prov || {}).id || '', local: true };
        /* 异步音频：提交那一刻把这一档的字段（含台词表 / 歌词 / 时长 / 音色卡）快照进 t，
           synthAudio 只读 t、不回头读 DOM —— 换型号或改输入不影响已经发出去的这一条。 */
        if ((currentModel().prov || {}).tts && currentModel().prov.tts.async === true) {
          const af = audioTtsFields(curAudioModel(), text);
          t.prompt = af.prompt; t.lyrics = af.lyrics || ''; t.duration = af.duration;
          t.audioEntries = af.inputEntries || [];
          if (mode === 'design') t.style = af.prompt;
        }
        if (mode === 'clone') {
          const it = slotItems('audio')[0];
          const blob = it && (it.file || null);
          if (blob) { try { t.voiceRefKey = await Wb.Blobs.save(blob); t.voiceRefName = it.name || ''; } catch (e) { Toast.warn('参考音频没能存到本机库：重试时需要重新选择'); } }
        }
        if (window.PromptLog) {
          const da = draftAltNow();
          if (da.alt) { t.promptAlt = da.alt; t.promptLang = da.lang; t.promptAltLang = da.altLang; }
          PromptLog.save(REG, { type: '语音合成', prompt: t.text, model: t.model, task: t.localId, provider: t.provider,
            promptLang: da.lang, promptAlt: da.alt, promptAltLang: da.altLang,
            meta: { 音色方式: MODE_ZH[mode] || mode, 音色: mode === 'design' ? '' : t.voice, 风格描述: t.style,
              格式: t.format, 字数: t.text.length + ' 字' } });
        }
        audioTasks.unshift(t);
        saveAudioTasks();
        renderAll();
        const p = trackSubmit(rec, () => synthAudio(t).then(r => {
          if (t.provider && window.Api) Api.balOut.clear(t.provider);
          if ($('balTip')) { $('balTip').hidden = true; $('balTip').innerHTML = ''; }
          Object.assign(t, { status: 'done', assetId: r.assetId, url: r.url, dl: Api.assetDl(r.assetId, (t.text || 'voice').slice(0, 16) + '.' + r.format),
            format: r.format, bytes: r.bytes, localAsset: true, usageText: r.usageText || '', priceText: r.priceText || '', transcript: r.transcript || '' });
          setStatus('<span class="ok">✓ 合成完成，已存入资产库</span>');
          loadServer(1); tally.run(true);
          return r;
        }));
        try { await p; }
        catch (e) {
          /* 三条路分开走，写错的那条就是「用户点重试 = 第二次付费」：
             · savedFailed —— 平台已经合成、钱已经花，失败的是本机落盘：给「再存一次本机」，不给重发；
             · maybeSubmitted —— 不知道平台收没收到：写「结果未知」，重发要先过确认；
             · 其余才是真的没建任务，可以当普通失败重试。 */
          t.error = errText(e);
          if (e && e.savedFailed) {
            t.status = 'uncertain'; t.keepKey = e.keepKey || ''; t.noResend = true;
            setStatus('<span class="warn">' + window.esc(t.error) + ' —— 用卡片上的「再存一次本机」补存，别重发（重发会再扣一次费）</span>');
          } else if (maybeSubmitErr(e)) {
            t.status = 'uncertain';
            setStatus('<span class="warn">合成结果未知：' + window.esc(t.error) + '（平台可能已经合成并扣费，先刷新核对，别急着重发）</span>');
          } else {
            t.status = 'failed';
            setStatus('<span class="err">合成失败：' + window.esc(t.error) + '</span>');
          }
          showBalTip(e, t.provider);
        }
        finally { saveAudioTasks(); renderAll(); }
      }
      function showBalTip(e, provId) {
        const box = $('balTip');
        if (!box) return;
        if (!window.Api || !Api.isBalanceErr(e)) { box.hidden = true; box.innerHTML = ''; return; }
        if (provId) Api.balOut.mark(provId);
        box.hidden = false;
        box.innerHTML = '<div class="ui-note err" style="margin-top: var(--sp-8)">余额不足，先充值。'
          + '<button type="button" class="tool mini" data-balgo style="margin-left: var(--sp-8)">去「用量与余额」</button></div>';
        const b = box.querySelector('[data-balgo]');
        if (b) b.onclick = () => (window.GoPage ? GoPage.go('usage.html') : (location.hash = 'usage.html'));
      }

      /* ============================ ⑩ 右栏：这一台的生成历史 ============================ */
      const PAGE_MODE = window.pageModeOf('studio');
      const PAGE_SIZE = window.pageSizeOf('studio');
      const LIST_CACHE = AssetLib.listCache('studio_tasks_cache_v1');
      const MERGE_SERVER = (base, add) => AssetLib.mergeEntries(base, add);
      let serverEntries = [], serverCursors = {}, serverHasMore = true, serverGen = 0;
      let serverChain = Promise.resolve(), serverLoading = 0, serverErrs = {};
      let audioTasks = [];
      let searchQ = '', filterKind = 'all';
      /* AI 搜索挑出来的那一批：集合 / 名次 / 它给的那句理由。三个字段一起由 AiFind.state 给，
         清空也走它 —— 只清一半会让列表按一句已经作废的话排序。 */
      let aiPick = null, aiRank = null, aiWhy = '';
      let aiChipHost = null, aiBtnEl = null;
      let aiAsked = false;   // 正在问 AI：回包落定时要把「这句话已经消化过」登记给公共搜索条
      function loadAudioTasks() {
        audioTasks = Wb.History.read('audio');
        /* 刷新时还在途的不能判成「失败、可重试」：同步合成没有任务号，页面根本问不到平台那边
           到底出没出活。写成「结果未知」，重发要先过确认；只有平台明确回失败才置 failed。 */
        audioTasks.forEach(t => {
          if (Wb.stLive(t.status)) {
            t.status = 'uncertain';
            t.error = '提交时页面刷新了，先去资产库核对。';
          }
          if (t.keepKey && !(window.AiGen && AiGen.hasTtsBytes(t.keepKey))) t.keepKey = '';
        });
      }
      function saveAudioTasks() { return Wb.History.write('audio', audioTasks); }
      function priceTextOf(e) {
        const c = (window.AssetLib && AssetLib.costOf) ? AssetLib.costOf(e) : { cost: null, unit: '' };
        if (c.cost == null) return '';
        return c.unit === '元' ? '¥' + Number(c.cost).toFixed(4) : c.cost + ' ' + c.unit;
      }
      function entryToItem(e) {
        const isAsset = e.kind === 'asset';
        const aid = e.assetId || (isAsset ? (e.id || '') : '');
        const it = {
          mtype: e.type || '', provider: e.provider || '', providerName: e.providerName || '', model: e.model || '',
          status: isAsset ? 'succeeded' : (e.status || ''), kind: isAsset ? 'asset' : 'task',
          prompt: e.prompt || '',
          /* 归档索引只带前 300 字：带上这个标记，详情面板才会去 /prompts 回源取全文 */
          promptLocal: !!e.promptLocal,
          promptAlt: e.promptAlt || '', promptLang: e.promptLang || '', promptAltLang: e.promptAltLang || '',
          raw: e.src || '', media: isAsset ? mediaOf({ src: e.src }) : (e.src ? mediaOf({ src: e.src }) : ''),
          dl: e.dl || (aid ? Api.assetDl(aid) : ''),
          assetId: aid, taskId: isAsset ? '' : (e.genId || ''),
          /* 已完成产物也要留住生成任务号：详情要按它回源取**全文**提示词
             （本地归档索引只带前 300 字）、也要按它问平台拿上游参数。 */
          genId: e.genId || '',
          ts: e.ts ? new Date(e.ts).getTime() : 0,
          tier: e.tier, res: e.res, ar: e.ar, dur: e.duration, quality: e.quality, format: e.format,
          voice: e.voice, durationSec: e.duration, credits: e.credits, size: e.byteLength,
          priceText: priceTextOf(e), error: e.failMsg || '', local: false, localAsset: !!e.localAsset,
        };
        /* 轮询把一条在跑的任务升级成产物时，改动必须落回**这一条的来源条目**：
           卡片每一轮都从这里现取一个新对象，只改新对象的话下一次派生又回到「生成中」——
           表现为一张永远转圈的卡片（而平台那边早就出图了）。`_e` 只给这一条链用，不进签名、不渲染。 */
        it._e = e;
        return it;
      }
      function localAudioItem(t) {
        const lp = (window.Api && Api.prov && Api.prov(t.provider)) || null;
        return {
          mtype: '音频', provider: t.provider || '', providerName: (lp && (lp.displayName || lp.name)) || t.provider || '',
          model: t.model || '', status: t.status || 'creating', kind: t.assetId ? 'asset' : 'task',
          prompt: t.text || '', raw: t.url || '', media: t.url || '', dl: t.dl || '',
          promptAlt: t.promptAlt || '', promptLang: t.promptLang || '', promptAltLang: t.promptAltLang || '',
          assetId: t.assetId || '', taskId: '', localId: t.localId || t.id || '', ts: t.ts || 0,
          format: t.format, voice: t.voice, durationSec: t.duration, size: t.bytes,
          usageText: t.usageText || '', priceText: t.priceText || '', transcript: t.transcript || '',
          error: t.error || '', local: true, localAsset: !!t.localAsset, voiceRefKey: t.voiceRefKey, voiceMode: t.voiceMode,
          keepKey: t.keepKey || '', noResend: !!t.noResend,
          srcRef: t,
        };
      }
      const itemKey = it => Wb.taskKey(it, [it.assetId, it.taskId, it.localId]);
      let mergedBatch = null;
      const adoptBuf = [];
      /* 缓冲区只放「平台列表还没回、但本机已经提交过」的那几条：服务端一旦带上同一条，
         本地这份就退役（下面 mergedItems 里现删）。上限是兜底 —— 一家平台永远不列某条任务时，
         这里不能只增不减，否则每轮合并都扫一份越来越长的数组。 */
      const ADOPT_CAP = 200;
      function mergedItems() {
        if (mergedBatch) return mergedBatch;
        const out = [];
        const byKey = new Map();
        for (const e of serverEntries) {
          const it = entryToItem(e);
          if (!it.mtype) continue;
          out.push(it); byKey.set(itemKey(it), it);
        }
        /* 服务端这批条目露出的**全部**生成身份：任务号 + 产物号。
           占位条目手上只有任务号，而一次生成出图之后列表给的是 `kind:'asset'` 的行 ——
           任务号只留在 `genId` 上（`id` 是产物号、`taskId` 是提示词归档的问讯号），
           少认这一枚就少删一条占位：同一任务同时挂着「一张一直转圈的空白卡」与
           「一张已经出图的卡」（`mergeEntries` 还把平台那条 kind:'task' 的行收了，
           覆盖关系于是彻底断掉）。 */
        const srvIds = new Set();
        for (const e of serverEntries) for (const v of [e.id, e.genId, e.assetId]) {
          const s = String(v || ''); if (s) srvIds.add(s);
        }
        for (let i = adoptBuf.length - 1; i >= 0; i--) {
          const a = adoptBuf[i];
          const k = itemKey(a);
          const covered = byKey.has(k)
            || (a.taskId && srvIds.has(String(a.taskId)))
            || (a.assetId && srvIds.has(String(a.assetId)));
          if (covered) { adoptBuf.splice(i, 1); continue; }
          out.unshift(a); byKey.set(k, a);
        }
        if (adoptBuf.length > ADOPT_CAP) adoptBuf.splice(0, adoptBuf.length - ADOPT_CAP);
        const srvAssets = new Set(out.map(x => x.assetId).filter(Boolean));
        for (const t of audioTasks) {
          if (t.assetId && srvAssets.has(t.assetId)) {
            const hit = out.find(x => x.assetId === t.assetId);
            if (hit) { hit.usageText = hit.usageText || t.usageText || ''; hit.priceText = hit.priceText || t.priceText || '';
              hit.transcript = hit.transcript || t.transcript || ''; hit.voiceMode = hit.voiceMode || t.voiceMode || ''; hit.size = hit.size || t.bytes; }
            continue;
          }
          const it = localAudioItem(t);
          if (!byKey.has(itemKey(it))) { out.push(it); byKey.set(itemKey(it), it); }
        }
        return out;
      }
      /* 历史不按时间裁：平台取回多少就列多少（分页 / 搜索 / 类型档才是筛子）。
         以前默认只看最近 30 天、要按一下「查看全部」才放开，那一档按钮与它旁边的读数
         一起撤掉了 —— 库里本来就只有这一台机器的任务，藏掉旧的不省事，只让人以为丢了。 */
      let hiddenCloud = 0;
      function matched(it) {
        if (searchQ) {
          const hay = [it.prompt, it.taskId, it.assetId, it.model].join(' ').toLowerCase();
          if (!hay.includes(searchQ)) return false;
        }
        return true;
      }
      /* 一条任务归哪一档：平台声明里音频那一族有「音频」「音乐」两种写法，
         选择器与档位表只认「音频」这一个名字（isAudioType 是全站那一份读法）。 */
      const kindTabOf = it => (window.isAudioType(it.mtype) ? '音频' : it.mtype || '');
      function filteredItems() {
        const items = mergedItems()
          .filter(it => matched(it) && (filterKind === 'all' || kindTabOf(it) === filterKind)
            && !AssetLocal.hideAsCloud(it) && (!aiPick || aiPick.has(itemKey(it))));
        /* AI 挑过就按它给的名次排（跨类型的一批，时间序会把它的语义顺序打散）。 */
        return aiRank
          ? items.sort((a, b) => (aiRank.get(itemKey(a)) ?? Number.MAX_SAFE_INTEGER)
            - (aiRank.get(itemKey(b)) ?? Number.MAX_SAFE_INTEGER))
          : items.sort((a, b) => (b.ts || 0) - (a.ts || 0));
      }
      /* 类型筛选走公共件 Wb.kindFilter（全站一份：工作台 / 收藏页 / 资产库三处共用）。
         档位表是 ui.js 的 mediaKindTabs 那一副（全部 → 视频 → 图片 → 音频），四档恒在 ——
         以前这一页按「这一屏出现过的类型」现攒，音频那一档要等第一条音频到账才冒出来，
         整排跟着左右挪；顺序也不跟着数据到达顺序漂。 */
      let kindFilterApi = null;
      const kindCounts = new Map();
      function paintCounts() {
        const passable = mergedItems().filter(matched);
        const matched_ = passable.filter(it => !AssetLocal.hideAsCloud(it));
        hiddenCloud = passable.length - matched_.length;
        const c = new Map();
        matched_.forEach(it => { const k = kindTabOf(it); if (k) c.set(k, (c.get(k) || 0) + 1); });
        kindCounts.clear();
        c.forEach((n, k) => kindCounts.set(k, n));
        kindCounts.set('all', matched_.length);
        if (!kindFilterApi) {
          kindFilterApi = Wb.kindFilter.bind($('histFilter'), {
            kinds: window.mediaKindTabs('all'),
            value: filterKind,
            count: v => Number(kindCounts.get(v) || 0),
            onPick: v => { filterKind = v; pager.reset(); renderAll(); },
          });
        }
        kindFilterApi.setValue(filterKind);
      }
      /* 占位卡在「列表」这一路也要解：图出得快的时候，任务还没被轮询到就先以**已完成产物**
         进了列表（adoptBuf 里那条任务随即被它顶掉），而轮询器只轮询还在跑的条目 ——
         不在这里解，那几张占位卡就永远等不到人，回来还是占位状态。 */
      function resolveFillsFromEntries(list3) {
        if (!videoFill.pendingCount()) return;
        for (const e of (list3 || [])) {
          const tid = e.genId || (e.kind !== 'asset' ? e.id : '');
          if (!tid) continue;
          videoFill.resolveByTask(tid, {
            kind: e.kind === 'asset' ? 'asset' : 'task',
            assetId: e.assetId || (e.kind === 'asset' ? e.id : '') || '',
            media: e.kind === 'asset' ? mediaOf({ src: e.src }) : '',
            status: e.status || '', error: e.failMsg || '',
          });
        }
      }
      function loadServer(morePages, noCache, stage) {
        const gen = serverGen;
        /* `stage`（整栏重取那两条路给的一份临时落点）：这一次取回来的先进 stage，界面上那一份
           一个字不动，调用方确认取成了再换上。不传就是老路径（增量并到 serverEntries 上）。
           以前刷新是 `serverEntries = []` 之后再请求 —— 网络一坏，右栏就空着显示「还没有历史素材」，
           那是假的：任务都在平台那边，只是这一次没取回来。 */
        const run = async () => {
          if (gen !== serverGen) return { ok: false, stale: true, errors: {} };
          serverLoading++;
          const list = () => (stage ? stage.entries : serverEntries);
          const putList = v => { if (stage) stage.entries = v; else serverEntries = v; };
          try {
            const res = await AssetLib.load({
              pages: morePages || 1, reg: REG, cursors: stage ? stage.cursors : serverCursors, noCache: !!noCache,
              kinds: ['image', 'video', 'audio'],
              seen: new Set(), out: list(),
              onBatch: list2 => {
                if (gen !== serverGen) return;
                putList(MERGE_SERVER(list(), list2));
                if (!stage) { resolveFillsFromEntries(list2); renderAll(); }
              },
            });
            if (gen !== serverGen) return { ok: false, stale: true, errors: {} };
            putList(MERGE_SERVER(list(), res.entries));
            if (!stage) resolveFillsFromEntries(res.entries);
            const cursors = res.cursors, hasMore = res.hasMore, errs = res.errors || {};
            if (stage) { stage.cursors = cursors; stage.hasMore = hasMore; stage.errs = errs; }
            else { serverCursors = cursors; serverHasMore = hasMore; serverErrs = errs; }
            const alive = new Set(list().map(e => e.assetId || e.id).filter(Boolean));
            const before = audioTasks.length;
            audioTasks = audioTasks.filter(t => !t.assetId || alive.has(t.assetId));
            if (audioTasks.length !== before) saveAudioTasks();
            if (!stage) LIST_CACHE.write(serverEntries);
            /* 明确回成败：调用方要拿它判「这次核对到底做成了没有」，不能靠 resolve 本身。 */
            const errors = stage ? errs : serverErrs;
            return { ok: !Object.keys(errors).length, stale: false, errors };
          } catch (e) {
            console.warn('[studio] 历史列表加载失败：', e);
            const msg = window.Api.errText(e);
            if (gen === serverGen) setStatus('<span class="warn">历史列表这次没取回来（' + window.esc(msg) + '），点「刷新」再试</span>');
            return { ok: false, stale: gen !== serverGen, errors: { load: msg } };
          } finally {
            serverLoading = Math.max(0, serverLoading - 1);
            if (gen === serverGen) renderAll();
          }
        };
        serverChain = serverChain.then(run, run);
        return serverChain;
      }
      /* 「整栏重取一遍」只有这一条路（右上角刷新与删掉一条之后都走它）：
         先取到临时列表，成功才换上；整体失败就留着原来那一份，并出声说这次没取回来。 */
      async function reloadHist() {
        serverGen++;
        const stage = { entries: [], cursors: {}, hasMore: true, errs: {} };
        const r = await loadServer(1, true, stage);
        const lost = !r || r.stale || !!((r.errors || {}).load);
        if (!lost) {
          serverEntries = stage.entries; serverCursors = stage.cursors;
          serverHasMore = stage.hasMore; serverErrs = stage.errs;
          adoptBuf.length = 0;
          resolveFillsFromEntries(serverEntries);
          LIST_CACHE.write(serverEntries);
        }
        return { ok: !lost, lost, errors: (r && r.errors) || {} };
      }
      const busSync = Wb.busRefresh(async () => {
        serverCursors = {}; serverHasMore = true;
        await loadServer(1, true);
        tally.run(true);
      }, 8000);
      const busOff = Wb.busOn(busSync);
      disposers.push(() => busOff());
      /* 认领新任务只有 adoptTasks 这一份：它按供应商把一批任务号合并成一次 pollMany，
         占位条目与状态升级的构造法在同一处。以前旁边还挂着一条单任务版 adoptTask（逐条各发一次
         轮询请求，占位字段整段抄了一份），三个调用点全都只调批量的那一条 —— 已删。 */
      async function adoptTasks(list2) {
        if (!list2 || !list2.length) return;
        for (const one of list2) {
          const prov = provById(one.provider) || null;
          if (!prov) continue;
          const archP = one.prompt ? '' : (Api.promptFor(prov.id, one.id) || '');
          /* 双稿：提交时带下来的对照稿在 one.extra 里（extra 展开在后、以它为准）；
             没带的那一路（外部认领）退回归档缓存现问一份。 */
          const archA = (one.extra && one.extra.promptAlt) ? null
            : (Api.promptAltFor ? Api.promptAltFor(prov.id, one.id) : null);
          upsertItem(Object.assign({
            mtype: (window.AssetLib && AssetLib.mediaOf) ? AssetLib.mediaOf(prov, {}) : '',
            provider: prov.id, status: 'queued', prompt: one.prompt || archP || '',
            promptLocal: !one.prompt && !!archP,
            promptAlt: archA ? String(archA.alt || '') : '', promptLang: archA ? String(archA.lang || '') : '',
            promptAltLang: archA ? String(archA.altLang || '') : '',
            raw: '', media: '', dl: '', assetId: '', taskId: one.id, ts: Date.now(),
            local: false, localAsset: false,
          }, one.extra || {}));
        }
        renderAll(); poller.kick();
        const byProv = new Map();
        for (const one of list2) {
          const prov = provById(one.provider) || null;
          if (!prov) continue;
          if (!byProv.has(prov)) byProv.set(prov, []);
          byProv.get(prov).push(one);
        }
        await Promise.allSettled([...byProv].map(async ([prov, ones]) => {
          const got = await Api.pollMany(prov, ones.map(x => x.id));
          let changed = false;
          for (const one of ones) {
            const p = (got.get(String(one.id)) || {}).p;
            if (!p || !p.status) continue;
            upgradeItem(prov, p, one.prompt || Api.promptFor(prov.id, one.id) || '');
            changed = true;
          }
          if (changed) renderAll();
        }));
        poller.kick();
      }
      function upgradeItem(prov, p, fallbackPrompt) {
        const it = Object.assign(itemFromPoll(prov, p), { prompt: (p.prompt || '') || fallbackPrompt || '' });
        upsertItem(it);
        videoFill.resolveByTask(it.taskId, it);
      }
      /* 产物地址被平台收走之后，轮询回来的形状是「成功、但没有地址」。
         以前这里直接把它当成已完成（kind:'asset'），于是生成了一张没有 media 的空卡，
         另一头又停在「已完成 · 正在同步列表…」不动。现在按同一把尺子（30 分钟宽限期，
         与 AssetLib 的 OUTPUT_GONE_MS 一份）判三档： */
      const OUTPUT_GONE_MS = 30 * 60 * 1000;
      function itemFromPoll(prov, p) {
        const aid = p.assetId || '';
        const hasOut = !!(aid || p.url);
        /* 平台说「做完了」：p.done 是 parseItem 的通用成功判定，status 原话是第二份证据。 */
        const succeeded = !!(p.done || p.status === 'succeeded' || p.status === 'done' || p.status === 'completed');
        /* 「完成」得先有产物可指：没有地址的那一条不算出完的产物（否则就是一张空卡）。 */
        const done = hasOut && succeeded;
        /* 有完成时刻、且早过宽限期 → 产物地址多半已被平台清掉：写「已过期」，别再骗人说在生成。
           没有完成时刻就继续等（宁可多等一轮，也不能把刚出结果的算成过期）。 */
        const doneAt = Date.parse(String(p.completed || '')) || 0;
        const stale = !hasOut && succeeded && doneAt && (Date.now() - doneAt > OUTPUT_GONE_MS);
        /* 状态：出完了照平台原话；「说完成却没地址」过了宽限期 = 已过期，还在宽限期内 = 继续等（按生成中）；
           其余状态（排队 / 在跑 / 失败）一律照平台原话 —— 别把失败说成生成中（那会让它一直轮询下去）。 */
        const status = done ? (p.status || 'done')
          : (stale ? 'expired' : (succeeded ? 'running' : (p.status || 'running')));
        /* 平台不返回提示词时用本机归档索引兜底 —— 索引里只有前 300 字。
           标上 promptLocal，详情面板才知道要回源取全文（不然「完整提示词」只到 300 字）。 */
        const archP = p.prompt ? '' : (Api.promptFor(prov.id, p.id) || '');
        /* 双稿：对照稿与两边语言随归档缓存一起补（与提示词补显示同一把尺、同一时刻就位）。 */
        const archA = Api.promptAltFor ? Api.promptAltFor(prov.id, p.id || '') : null;
        return {
          mtype: (window.AssetLib && AssetLib.mediaOf) ? AssetLib.mediaOf(prov, p) : '',
          provider: prov.id, model: p.model || '', status,
          kind: done ? 'asset' : 'task', prompt: p.prompt || archP || '',
          promptLocal: !p.prompt && !!archP,
          promptAlt: archA ? String(archA.alt || '') : '', promptLang: archA ? String(archA.lang || '') : '',
          promptAltLang: archA ? String(archA.altLang || '') : '',
          raw: p.url || '', media: done ? (aid ? Api.assetSrc(aid) : Api.mediaSrc(p.url)) : '',
          dl: aid ? Api.assetDl(aid) : (p.url ? '/fetch?url=' + encodeURIComponent(p.url) : ''),
          assetId: aid, taskId: p.id || '', ts: Date.parse(p.created || '') || (p.completed ? Date.parse(p.completed) : 0) || Date.now(),
          tier: p.tier, res: p.res, ar: p.ar, dur: p.duration, durationSec: p.duration,
          /* 进度只在接口里：带上它，卡片那张状态牌的进度条才会跟着轮询走（签名里也带上，
             否则卡片不重画、条子永远停在 0） */
          progress: Number(p.progress) || 0,
          priceText: Api.priceText(prov, p) || '', error: p.error || '', local: false, localAsset: false,
        };
      }
      function upsertItem(it) {
        if (!it || !it.taskId) return;
        const k = itemKey(it);
        /* 同一任务的两种键形状必须认成同一条：占位那一份手上只有任务号（键 `i:任务号`），
           轮询回来的那一份已经带上产物号（键 `i:产物号`）。只按键找一定找不到，
           adoptBuf 就同时留着「一条还没加载出来的」与「一条已经出图的」——
           界面看到的正是同一个任务两张卡。 */
        const i = adoptBuf.findIndex(x => itemKey(x) === k
          || (x.taskId && it.taskId && String(x.taskId) === String(it.taskId))
          || (x.assetId && it.assetId && String(x.assetId) === String(it.assetId)));
        if (i >= 0) adoptBuf[i] = Object.assign(adoptBuf[i], it);
        else adoptBuf.push(it);
      }
      const running = it => Wb.isRunning(it) && !!it.taskId;
      const missOf = new Map();
      const missAdd = it => { const k = String(it.taskId || ''); if (!k) return 0; const n = (missOf.get(k) || 0) + 1; missOf.set(k, n); return n; };
      const missClear = it => { const k = String(it.taskId || ''); if (k) missOf.delete(k); };
      const missSweep = () => { if (missOf.size < 200) return;
        const live = new Set(mergedItems().map(it => String(it.taskId || '')).filter(Boolean));
        for (const k of [...missOf.keys()]) if (!live.has(k)) missOf.delete(k); };
      /* 「投一次生成完成」在这一处只负责两件事：同一个候选不投第二遍、把这一页的行形状
         翻成公共字段。地址有没有、是不是本机导入（la_）不由这里判 —— 那是
         `AssetLocal.announce` 那一道闸，四个生产点共用（见 local.js）。 */
      function announceMirror(it) {
        if (!it || it._mirrorAnnounced) return;
        const src = String(it.media || it.raw || '');
        if (!src) return;
        it._mirrorAnnounced = true;
        window.AssetLocal.announce([{
          kind: 'asset', provider: it.provider || '', assetId: it.assetId || '', genId: it.taskId || '',
          type: it.mtype || '', format: it.format || '', status: 'done', src,
          rawSrc: /^https?:/i.test(it.raw || '') ? it.raw : '',
          dl: it.dl || '', prompt: it.prompt || '', model: it.model || '', tier: it.tier || '',
          res: it.res || '', ar: it.ar || '', duration: it.dur ?? null,
          priceText: it.priceText || '', created: it.ts ? new Date(it.ts).toISOString() : '',
        }]);
      }
      /* 轮询读到的那一版写回**来源条目**：卡片每一轮都由条目现派生一份新对象，
         只改卡片那一份副本的话，下一次派生又回到旧状态 —— 表现是「平台早就出图了，
         卡片还在转圈」。条目字段与卡片字段不同名（`src` / `genId` / `failMsg` / `duration`），
         所以映射只写这一份。 */
      function writeThroughEntry(it, upd) {
        const e = it && it._e;
        if (!e) return;
        const done = upd.kind === 'asset';
        e.kind = done ? 'asset' : 'task';
        e.status = done ? 'done' : (upd.status || e.status);
        if (upd.assetId) { e.assetId = String(upd.assetId); e.id = e.assetId; }
        if (done) e.src = e.assetId ? Api.assetSrc(e.assetId) : (upd.raw || e.src || '');
        if (upd.raw && /^https?:/i.test(String(upd.raw))) e.rawSrc = upd.raw;
        if (upd.dl) e.dl = upd.dl;
        if (!done && upd.error) e.failMsg = String(upd.error);
        for (const [k, v] of [['prompt', upd.prompt], ['model', upd.model], ['tier', upd.tier],
          ['res', upd.res], ['ar', upd.ar], ['format', upd.format], ['voice', upd.voice]]) {
          if (!e[k] && v) e[k] = v;
        }
        if (upd.dur != null && e.duration == null) e.duration = upd.dur;
      }
      async function pollOne(it) {
        const prov = provById(it.provider);
        if (!prov || !it.taskId) return;
        const hit = (await Api.pollMany(prov, [it.taskId])).get(String(it.taskId)) || {};
        if (hit.error) {
          const msg = String((hit.error && hit.error.message) || hit.error);
          const gone = hit.error && hit.error.status === 404 || /不存在|未找到|not\s*found/i.test(msg);
          const miss = missAdd(it);
          if (gone && miss >= 3) {
            /* 只写「失败 + 原因」，任务号必须留着：清掉它等于把这张卡的身份抹了 ——
               itemKey 退化成「平台+时间+提示词」那一族，与列表里同一条产物再也对不上，
               界面上就是同一任务两张卡（一张空白、一张有图）。 */
            const why = '平台上找不到这条任务（可能已被清理或过期），可重试或重新提交';
            Object.assign(it, { status: 'failed', error: why });
            writeThroughEntry(it, { kind: 'task', status: 'failed', error: why });
            missClear(it);
          }
          throw hit.error;
        }
        const p = hit.p;
        if (!p) {
          const miss = missAdd(it);
          if (miss >= 3) {
            const why = '平台这次问不到这条任务了，可重试或重新提交';
            Object.assign(it, { status: 'failed', error: why });
            writeThroughEntry(it, { kind: 'task', status: 'failed', error: why });
          }
          throw new Error('no item');
        }
        missClear(it);
        const upd = itemFromPoll(prov, p);
        Object.assign(it, upd, { taskId: it.taskId, ts: it.ts || upd.ts, local: false });
        writeThroughEntry(it, upd);
        videoFill.resolveByTask(it.taskId, upd);
        if (upd.media && !Wb.isRunning(it)) announceMirror(it);
        missSweep();
      }
      const poller = Wb.poller({
        label: '生成', interval: 4000, page: 'studio.html',
        tasks: () => mergedItems(),
        isRunning: it => running(it),
        sig: it => [it.status, it.media, it.priceText, it.error].join('|'),
        pollOne,
        onChange: () => renderAll(),
      });

      /* ---------- 卡片 ---------- */
      const KIND_TAG = { 图片: 'image', 视频: 'video', 音频: 'mic' };
      /* 多选状态放在这里（卡片签名的读者）：卡片重画与否靠签名，
         签名里没有「多选中 / 已勾选」这一项 → 进多选时卡片不会被重画，勾选框就不会出现。 */
      let multiMode = false;
      const selected = new Set();
      const taskKeyOf = it => itemKey(it);
      const cardSig = it => [it.status, it.media, it.priceText, it.error, it.mtype, it.prompt, it.promptAlt || '', it.model,
        it.tier, it.res, it.ar, it.dur, it.voice, it.format, it.ts, it.progress || 0,
        (window.AssetLocal && AssetLocal.showBadge && AssetLocal.showBadge()) ? 'B' : '-',
        (window.AssetLocal && AssetLocal.stateOf) ? AssetLocal.stateOf(it).state : '-',
        /* 收藏位：另一页收 / 拿之后回到这一页，卡片要靠它重画出「已收藏」那颗星。
           没有产物号的任务收不进收藏，这一位固定 '-'（别让 'a:平台:' 这种空身份进判断）。 */
        it.assetId ? (window.Fav && window.Fav.isEntry(Wb.favEntryOf(it)) ? 'F' : '-') : '-',
        multiMode ? 'M' : '-', (multiMode && selected.has(taskKeyOf(it))) ? 'S' : '-'].join('|');
      function mediaBox(it) {
        /* 任务态的占位牌与资产库同一份（Wb.plateHTML）：进行中 / 排队 / 失败 / 结果未知
           的底色、结构与进度条长一个样，两页不再各画一套。 */
        const plate = Wb.plateHTML({ kind: 'task', status: it.status, failMsg: it.error, progress: it.progress });
        if (plate) return plate;
        /* 卡里的图 / 视频 / 音频一律 draggable="false"：卡本身才是拖动源（拖到左栏槽位 /
           助手球 = 引用这一条）。不关掉原生媒体拖动的话，从缩略图起手会被浏览器当成
           「拖一份媒体文件」——图片还能靠自带的地址兜底，视频 / 音频则整次拖动没有
           我们的载荷，落点是空的（与资产库卡片同一条口径）。 */
        if (it.mtype === '视频' && it.media) {
          return window.Wb.playableMediaHTML(it.media, { mediaAttrs: 'draggable="false"' });
        }
        if (window.isAudioType(it.mtype) && it.media) {
          /* 与资产库同一副（Wb.audioPlateHTML）：格式名 + 时长徽标。时长优先探针缓存里的
             真实值，条目记过的（分句配音 / 背景音乐的设定时长）先垫上，探到再修正；
             都没有就先空着，bindCard 里的探针探到自动填。 */
          return Wb.audioPlateHTML({ ext: window.fileExtOf(it),
            duration: Wb.audioDur.secondsOf(it.media) || Number(it.durationSec) || Number(it.dur) || 0 });
        }
        if (it.media) return '<div class="timg">' + Wb.thumbs.mediaHTML(it.media, { type: 'image', mediaAttrs: 'loading="lazy" draggable="false" title="点一下看大图"' }) + '</div>';
        if (it.mtype) return '<div class="timg">' + icon(KIND_TAG[it.mtype] || 'image', 24) + '</div>';
        return '<div class="timg">…</div>';
      }
      /* 本机 / 云端标识：与资产库 / 收藏同一个开关（sk_media_badge），不参与筛选。
         哪边有只问 AssetLocal.stateOf（与「存回本机」范围同一份判据），
         徽标本身（文案 / class / title）只有 ui/badge-state.js 那一份。 */
      function srcBadgeOf(it) {
        const AL = window.AssetLocal;
        if (!AL || !AL.showBadge || !AL.showBadge() || !AL.stateOf) return '';
        return window.badgeHTML(AL.stateOf(it));
      }
      /* 图片产物 → 导演台画面轨这一条链路不走（2026-10 用户点名）：要把图放进导演台走资产库
         （那一页才是本机字节的真相所在），任务卡上这几颗按钮都不许接回它。 */
      function cardHTML(it) {
        const bad = Wb.isFailed(it), unc = Wb.isUncertain(it);
        const run = running(it), cxProv = run ? provById(it.provider) : null;
        const canCx = run && window.Api.canCancel(cxProv);
        const meta = [provLabelFor(it), it.model, it.tier, it.res, it.ar,
          (it.dur != null && it.dur !== '' ? it.dur + 's'
            : (window.isAudioType(it.mtype) && it.durationSec ? it.durationSec + 's' : '')),
          it.voice ? '音色 ' + it.voice : '',
          it.format ? String(it.format).toUpperCase() : '',
          it.size ? Wb.fmtSize(it.size) : '',
          it.priceText ? '费用 ' + it.priceText : '', it.usageText || ''].filter(Boolean).join(' · ');
        return Wb.taskHTML({
          mediaHTML: mediaBox(it), type: it.mtype, status: Wb.stText(it.status),
          tone: run ? 'run' : unc ? 'warn' : bad ? 'err' : 'ok',
          badgeHTML: srcBadgeOf(it), date: window.fmtWhen(it.ts), prompt: it.prompt,
          promptAlt: it.promptAlt || '', promptLang: it.promptLang || '', promptAltLang: it.promptAltLang || '',
          error: (bad || unc) && it.error ? String(it.error) : '', meta,
          actionsHTML: Wb.actsHTML(it, {
            hasMedia: !!it.media, cancel: canCx,
            cancelWhy: (run && cxProv && !canCx) ? Wb.cancelWhyNot(cxProv) : '',
            retry: (bad || unc) && !it.noResend && !!(it.prompt || it.local),
            saveLocal: !!it.keepKey,
            remove: !!(it.local && !it.localAsset), removeFile: !!(it.local && it.localAsset && it.assetId),
            /* 卡面那颗星：与资产库同一颗（公共件 Wb.favBtnHTML），插在「展开详情」之后。
               还没有产物号的任务收不进收藏（收藏项存的是产物地址），这一档不画。 */
            afterDetailHTML: it.assetId
              ? Wb.favBtnHTML(!!(window.Fav && window.Fav.isEntry(Wb.favEntryOf(it)))) : '',
          }),
          detailHTML: '',
        });
      }
      function fileNameOf(it) {
        return window.fileStamp(it.ts) + ' ' + window.fileSafe(it.prompt || it.mtype || '素材') + '.' + window.fileExtOf(it);
      }
      function bindCard(d, it) {
        const dtBtn = d.querySelector('.dt');
        /* 开 / 收走公共件 createBand（与资产库紧凑档同一份）：详情接在那一行的下面，
           一次只开一条，按钮字样与 aria-expanded 归 Wb.expand。 */
        const flip = () => band.toggle(d, it);
        d.dataset.tkey = itemKey(it);
        d._item = it;
        if (dtBtn) dtBtn.onclick = e => { e.stopPropagation(); flip(); };
        const tp = d.querySelector('.tprompt');
        if (tp) tp.onclick = e => { e.stopPropagation(); flip(); };
        /* 重画回来的卡带着 is-band 类：新画的按钮默认是「展开详情」，照类名对齐一次。 */
        window.Wb.expand.sync(d);
        const imgWrap = d.querySelector('.timg');
        /* 点画面本体进灯箱（视频 / 音频同一份公共灯箱，音频条目渲染成全屏播放器）：
           先停掉卡里那份，别跟灯箱双声道；左下角那颗才是就地播放。 */
        if (imgWrap) {
          imgWrap.onclick = () => {
            const v = imgWrap.querySelector('video');
            if (v && !v.paused) v.pause();
            openLb(it);
          };
        }
        window.Wb.bindCardPlay(imgWrap);
        const wrap = imgWrap;
        const media = wrap ? wrap.querySelector('video[data-src], video[src], img') : null;
        if (wrap && media) Wb.thumbs.bind(wrap, media, it.media || '');
        /* 音频牌时长：条目没记（设计音色 / 同步 TTS 那几路都没有）就从元数据现探一次，
           探到由公共件自动填进牌（缓存按素材身份，换页回来不用重探）。 */
        if (wrap && window.isAudioType(it.mtype) && it.media) Wb.audioDur.probe(it.media, wrap);
        d.draggable = true;
        d.addEventListener('dragstart', e => {
          /* 按钮 / 输入框上起手不算引用（与资产库同一道闸）：卡里还有「播放 / 展开 / 收藏」这些
             可点件，从它们身上拖出去只该是一次误触，不该把这一条塞进参考素材。 */
          if (e.target.closest && e.target.closest('button, a, input, textarea, select, [contenteditable]')) { e.preventDefault(); return; }
          /* 载荷的唯一出口在 web/domain/asset-ref.cjs：工作台槽位与助手认的是同一份字段。
             提示词带完整的（以前只塞了前 40 字在 name 里），任务号 / 状态 / 平台 / 时间/
             在不在本机这些条目上现成就有 —— 助手要凭它们回答「这条后来怎么样了」。 */
          const p = window.AssetRef.set(e.dataTransfer, {
            kind: 'studio', id: it.assetId || it.taskId || '',
            name: (it.prompt || it.mtype || '').slice(0, 40),
            mtype: it.mtype, type: it.mtype, assetId: it.assetId, src: it.raw || it.media, dl: it.dl,
            prompt: it.prompt, from: 'studio',
            taskId: it.taskId, genId: it.taskId, status: it.status, model: it.model,
            provider: it.provider, providerName: it.providerName, ts: it.ts, localAsset: it.localAsset,
            size: it.size, error: it.error, credits: it.credits,
            tier: it.tier, res: it.res, ar: it.ar, dur: it.dur, quality: it.quality,
          });
          if (!p) { e.preventDefault(); return; }
          d.classList.add('dragging');
        });
        d.addEventListener('dragend', () => d.classList.remove('dragging'));
        Wb.bindActs(d, it, {
          fileName: fileNameOf(it),
          dlUrl: it.dl || it.media || '',
          onDetail: flip,
          onCancel: async () => { await Wb.cancelTask(provById(it.provider), it.taskId); it.status = 'cancelled'; renderAll(); Toast.receipt('已取消'); },
          onRetry: () => retryItem(it),
          onSaveLocal: async () => {
            const t = it.srcRef;
            if (!t || !t.keepKey) { Toast.err('这一条的音频留底已经不在了，只能重新合成'); return; }
            const r = await AiGen.retrySaveTts(t.keepKey);
            Object.assign(t, { status: 'done', assetId: r.assetId, url: r.url, keepKey: '', noResend: false, error: '',
              dl: Api.assetDl(r.assetId, (t.text || 'voice').slice(0, 16) + '.' + r.format),
              format: r.format, bytes: r.bytes, localAsset: true });
            saveAudioTasks(); loadServer(1); tally.run(true); renderAll();
            Toast.receipt('已补存进本机资产库（没有再花一次平台的钱）');
          },
          onRemove: () => { audioTasks = audioTasks.filter(x => x !== it.srcRef); saveAudioTasks(); renderAll(); tally.run(true); },
          onRemoveFile: () => deleteLocalAsset(it),
        });
        /* 收藏那颗星（★/☆）的接线在公共层：收 / 拿在 domain/fav.js 一份（与资产库同一个键）。 */
        Wb.bindFavBtn(d, {
          isOn: () => !!(window.Fav && window.Fav.isEntry(Wb.favEntryOf(it))),
          toggle: () => window.Fav.toggleEntry(Wb.favEntryOf(it)),
        });
        /* 多选态：点卡片就是勾选（不是打开大图）—— 与资产库同一套手感。
           勾选块是绝对定位的，卡片自己得是定位祖先（spa-studio.css 里给 .task 补了 position）。 */
        if (multiMode) {
          const on = selected.has(taskKeyOf(it));
          d.classList.toggle('picked', on);
          const pick = document.createElement('div');
          pick.className = 'pick' + (on ? ' on' : '');
          pick.textContent = on ? '✓' : '';
          pick.title = '勾选后批量下载';
          pick.tabIndex = 0;
          pick.setAttribute('role', 'checkbox');
          pick.setAttribute('aria-checked', on ? 'true' : 'false');
          pick.setAttribute('aria-label', '勾选这条（批量下载）');
          pick.onclick = e => { e.stopPropagation(); taskMulti().toggle(it); };
          pick.onkeydown = e => {
            if (e.key !== ' ' && e.key !== 'Enter') return;
            e.preventDefault(); e.stopPropagation();
            taskMulti().toggle(it);
          };
          d.appendChild(pick);
          /* 多选时点画面/点标题都是勾选，别再打开大图 */
          if (imgWrap) imgWrap.onclick = () => taskMulti().toggle(it);
          if (tp) tp.onclick = e => { e.stopPropagation(); taskMulti().toggle(it); };
        }
        return d;
      }
      function paintCard(d, it) {
        const old = d.querySelector('.timg video, .timg img');
        const oldKey = old ? (old.getAttribute('data-thumb-key') || '') : '';
        const oldCls = old ? old.className : '';
        if (old) old.remove();
        d.innerHTML = cardHTML(it);
        const now = d.querySelector('.timg video, .timg img');
        if (old && now && oldKey && now.getAttribute('data-thumb-key') === oldKey && now.className === oldCls) now.replaceWith(old);
        bindCard(d, it);
        return d;
      }
      /* 左栏已经有用户自己写的东西时，「重试」不许直接把它盖掉 —— 覆盖之前先确认。
         填回之后也不自动点生成：付费任务由用户自己那一下发起。 */
      async function confirmOverwriteDraft() {
        const hasDraft = ($('prompt').value || '').trim()
          || Object.keys(SLOT_DEF).some(k => (inputs()[k] || []).length);
        if (!hasDraft) return true;
        return !!(await window.Confirm.ask({
          title: '用这一条覆盖左栏？', danger: true, okLabel: '覆盖', cancelLabel: '先不覆盖',
          body: '会替换左栏的提示词与参数。',
        }));
      }
      async function retryItem(it) {
        if (submitting) { Toast.warn('还在提交中'); return; }
        if (!await confirmOverwriteDraft()) return;
        if (it.local) {
          const rec = it.srcRef || audioTasks.find(x => (x.localId || x.id) === it.localId);
          if (!rec) { Toast.err('这条本地记录已经不在了'); return; }
          if (rec.voiceMode === 'clone' && rec.voiceRefKey && !slotItems('audio').length) {
            const blob = await Wb.Blobs.get(rec.voiceRefKey);
            if (blob) { slotItems('audio').push({ file: blob, url: URL.createObjectURL(blob), name: rec.voiceRefName || '参考音频', type: '音频', kind: 'audio', fromLib: false }); renderInputArea(); persistInputsSoon(); }
          }
          setType('audio', true);
          $('prompt').value = rec.text || ''; $('style').value = rec.style || '';
          /* 双稿跟着回填：这条本地记录的对照稿（若有）也进草稿，重发时同样随任务归档。 */
          cur().promptAlt = rec.promptAlt || ''; cur().promptLang = rec.promptLang || ''; cur().promptAltLang = rec.promptAltLang || '';
          syncPromptBack();
          $('prompt').dispatchEvent(new Event('input', { bubbles: true }));   // 原始请求预览跟着刷新
          rec.status = 'creating'; rec.error = ''; rec.noResend = false; saveAudioTasks(); renderAll();
          setStatus('<span class="warn">已填回左栏，确认后点「生成」</span>');
          updateGoState();
          return;
        }
        const prov = provById(it.provider);
        if (!prov) { Toast.err('这家已经不在注册表里了'); return; }
        const type = it.mtype === '视频' ? 'video' : 'image';
        setType(type, true);
        const hit = ((provGroups().find(p => p.id === it.provider) || {}).models || [])
          .find(m => String(m && m.id) === String(it.model));
        if (!hit) {
          Toast.warn('型号已不在清单里，重新选一个。');
          return;
        }
        $('model').value = prov.id + '::' + hit.id;
        $('model').dispatchEvent(new Event('change'));
        $('prompt').value = it.prompt || '';
        /* 双稿跟着回填：这条任务的对照稿（若有）也进草稿，提交时同样随任务归档。 */
        cur().promptAlt = it.promptAlt || ''; cur().promptLang = it.promptLang || ''; cur().promptAltLang = it.promptAltLang || '';
        syncPromptBack();
        $('prompt').dispatchEvent(new Event('input', { bubbles: true }));   // 原始请求预览跟着刷新
        setStatus('<span class="warn">已填回左栏，确认后点「生成」</span>');
        updateGoState();
      }
      async function deleteLocalAsset(it) {
        try {
          const res = await AssetLib.remove(it);
          if (res && res.alreadyGone) Toast.warn('平台上这条已经不在了，列表已清掉');
          else Toast.receipt('已删除这条' + (it.mtype || '文件'));
        } catch (e) { Toast.err('删除失败：' + errText(e)); return; }
        audioTasks = audioTasks.filter(t => t.assetId !== it.assetId);
        saveAudioTasks();
        /* 先把这一条从界面上摘掉（当场看得见「删掉了」），再整栏重取一份换上；
           取砸了不动列表 —— 以前是清空再请求，网络一坏右栏就空着说「还没有历史素材」。 */
        const gone = itemKey(it);
        serverEntries = serverEntries.filter(x => itemKey(x) !== gone);
        renderAll();
        const r = await reloadHist();
        if (r.lost) Toast.warn('重取列表没成功：上面还是删掉这一条之后的那一份');
        tally.run(true); renderAll();
      }
      const cardList = Wb.cards.create({
        box: $('result'),
        keyOf: it => itemKey(it),
        sigOf: it => cardSig(it),
        paint: (d, it) => paintCard(d, it),
        emptyHTML: () => (aiPick
          ? Wb.emptyHTML('AI 没挑到合适的历史素材')
          : hiddenCloud
            ? Wb.emptyHTML(hiddenCloud + ' 条已按设置隐藏')
            : Wb.emptyHTML('还没有历史素材')),
        /* 悬浮提示卡由 Wb.loadNote 自管（挂 body、可关闭）；这里每轮把当前 errs 递进去当驱动 */
        notesHTML: () => Wb.loadNote(serverErrs, 'histRetry', () => loadServer(1, true)),
        /* 新卡片入场：走公共的 .card-enter（时长与位移在 ui.css 里，都取令牌），
           不在 JS 里另抄一份 6px / 280ms。 */
        onNew: el => { try { el.classList.add('card-enter'); } catch (e) {} },
      });
      /* 任务卡的详情接在那一行下面（与资产库紧凑档同一份公共件）。 */
      const band = createBand({
        keyOf: it => itemKey(it),
        cardOf: k => cardList.el(k),
        hostOf: () => $('result'),
        renderDetail: (it, host) => renderDetail(it, host),
        labelOf: it => Wb.stText(it.status),
      });
      const browseList = () => filteredItems().filter(x => x.media);
      function renderAll() {
        mergedBatch = mergedItems();
        try {
          const all = filteredItems();
          const items = pager.slice(all);
          pager.update();
          paintCounts();
          paintAi();
          cardList.paint(items);
          band.afterPaint();
          paintPullBtn();
          paintToVideoBtn();
          taskMulti().paintBar(bulkEls);
          /* 批量条上那句提示：选中的这些里有多少还没收 / 已经收着（公共件算，三页同一句）。 */
          const ftip = taskMulti().favTip();
          const tipEl = $('bulkTip');
          if (tipEl) tipEl.textContent = ftip ? ('点卡片即可勾选 · ' + ftip) : '点卡片即可勾选';
          /* 自动补存：开关开着时把这一屏「本机还没有」的条目排进镜像队列。 */
          try { window.AssetLocal && AssetLocal.offerAll(items); } catch (e) { /* 补存失败不影响列表 */ }
        } finally { mergedBatch = null; }
      }
      const tally = Wb.tally(() => AssetLib.countAll({ reg: REG, accept: e => !!e.type, maxPages: 3 }));
      tally.onDone.push(() => { try { renderAll(); } catch (e) {} });
      const pgRow = $('stPgRow');
      if (pgRow) pgRow.innerHTML = Wb.pager.rowHTML('st', { info: '第 1 页' });
      /* 动态加载档没有翻页按钮（资产库那一档也是把整行藏起来），
         跳页那一格按「每页多少条」把第 N 页取回来并落到那一页的头一条。 */
      if (PAGE_MODE !== 'page') {
        if (pgRow) pgRow.hidden = true;
        const goto = $('gotoBtn');
        if (goto) {
          goto.textContent = '跳页';
          goto.title = '按每页 ' + PAGE_SIZE + ' 条跳页';
        }
      }
      /* 取到第 N 页：把该页之前的内容都取回来（动态加载档的「跳页」就是这一句）。
         资产库那一页用同一份语义（gotoPageInput 里算 want 再续拉）。 */
      async function fillPages(need) {
        if (!need) {
          if (!serverHasMore) return;
          await loadServer(1);
          return;
        }
        let guard = 0;
        const floor = Math.max(1, need) * PAGE_SIZE;
        while (serverHasMore && guard++ < 20 && filteredItems().length < floor) await loadServer(1);
      }
      /* 翻页 = 换一屏：翻完要回到这一屏的顶上（用户点名的那一条）。
         页码真的变没变由公共件递进来；续拉（more 档）与筛选重画都不动视口。
         宽窗里滚的是 `#result` 自己，直接归零；≤960px 那一档 CSS 把它放开成 overflow:visible、
         改由整块布局滚 —— 往一只不滚的盒子写 scrollTop 是空转（不报错，只是没人滚），
         那一档要把**结果区的顶**落到可视顶，而不是把整块布局滚回表单那一头。 */
      function scrollResultTop() {
        const box = $('result');
        if (!box) return;
        const c = Wb.viewport.host(box) || box;
        if (c === box) box.scrollTop = 0;
        else Wb.pageHead.scrollToList(c, box);
      }
      const pager = Wb.pager.create({
        mode: PAGE_MODE, pageSize: PAGE_SIZE,
        pgPrevId: 'stPgPrev', pgNextId: 'stPgNext', pgInfoId: 'stPgInfo', gotoPage: 'stGotoPage',
        items: () => filteredItems(),
        hasMore: () => serverHasMore,
        total: () => tally.value(),
        searchQ: () => searchQ,
        render: changed => {
          if (changed) scrollResultTop();
          renderAll();
        },
        fill: fillPages,
      });
      $('result').addEventListener('click', e => {
        const card = e.target.closest('.task');
        if (!card || !card._item) return;
        if (e.target.closest('.dt') || e.target.closest('.tprompt') || e.target.closest('button')) return;
        if (e.target.closest('.acts')) return;
        if (e.target.closest('video') || e.target.closest('audio')) return;
        /* 缩略图不是「展开详情」的入口：图片点开是灯箱、视频有播放 / 全屏两颗按钮 ——
           以前这里漏了 .timg，点一下预览图会同时开灯箱与展开详情。 */
        if (e.target.closest('.timg')) return;
        /* 多选时点卡片是**勾选**，不是展开详情（与资产库同一套手感） */
        if (multiMode) { taskMulti().toggle(card._item); return; }
        band.toggle(card, card._item);
      });

      /* ---------- 详情 / 灯箱 ----------
         这两个是**全局单例**（外壳里收藏 / 资产库也各 init 过一次）：哪个页面最后 init，
         配置就归谁。所以这里把配置留成一份常量，每次打开前再挂回去 —— 否则从收藏页切过来，
         详情里「平台」那一行会按收藏那份读（Studio 的条目没有 note、名字也不一样）。
         灯箱只在没初始化过时 init（它每 init 一次就往 document 上再挂一条 keydown）。 */
      const DETAIL_CFG = {
        prompt: it => it.prompt,
        status: it => it.status,
        provider: it => provById(it.provider),
        /* 已完成产物没有 taskId（那是给轮询用的），但生成任务号仍在 genId 上：
           详情的「完整提示词」要按它回源取全文，上游参数也要按它问一次。 */
        taskId: it => it.taskId || it.genId || '',
        rows: it => [
          ['平台', it.provider ? provLabelFor(it) : ''],
          ['型号', it.model],
          ['档位', it.tier], ['质量', it.quality ? AdvParams.label('quality', it.quality) : ''],
          ['分辨率', it.res], ['比例', it.ar],
          ['时长', it.dur != null && it.dur !== '' ? it.dur + ' 秒' : ''],
          ['数量', it.credits != null && it.credits !== '' ? it.credits : ''],
          ['音色', it.voice], ['格式', it.format ? String(it.format).toUpperCase() : ''],
          ['接口用量', it.usageText || ''], ['转写', it.transcript || ''],
          ['大小', it.size ? Wb.fmtSize(it.size) : ''],
          ['费用', it.priceText],
          ['错误', it.error],
          ['任务ID', it.taskId || (it.assetId ? it.assetId : '（本机记录，无任务号）')],
        ],
      };
      const LB_CFG = {
        list: browseList,
        keyOf: it => itemKey(it),
        srcOf: it => it.media || '',
        nameOf: it => fileNameOf(it),
        kindOf: it => window.mediaKindOf(it.mtype),
        info: (it, el) => [
          provLabelFor(it), it.model,
          /* 音频条目没有 dur 字段：真实时长等元数据到点（show() 里 loadedmetadata 会重算一次） */
          (it.dur != null && it.dur !== '' ? it.dur + 's'
            : (el && el.tagName === 'AUDIO' && Number.isFinite(el.duration) && el.duration > 0
              ? (Math.round(el.duration * 10) / 10) + 's' : '')),
          it.ar, it.voice ? '音色 ' + it.voice : '',
          (el && el.videoWidth) ? el.videoWidth + '×' + el.videoHeight + 'px' : '',
          Wb.mediaSize(it.media).then(n => (n ? Wb.fmtSize(n) : '')),
        ],
      };
      /* 与收藏 / 资产库 / 素材库共用同一份登记：谁在前台就用谁那一份取数规则，
         由 spa:page 在切页时装回去。以前这里是「点开一次就硬塞自己那一份」，
         切去别的页既不归还也不重装，灯箱翻的是工作台那一份 list。 */
      function openLb(it) { Wb.lightbox.open(it, browseList()); }
      function renderDetail(it, host) { Wb.detail.render(it, host); }
      if (!Wb.lightbox.cfg) Wb.lightbox.init(LB_CFG);
      Wb.lightbox.use('studio.html', { lb: LB_CFG, detail: DETAIL_CFG });

      /* ---------- 复用：把一条历史素材的提示词 + 素材填进左栏 ---------- */
      const SLOT_CANDS = { 视频: ['video', 'frame_first'], 音频: ['audio'], 图片: ['image', 'frame_first', 'frame_last'] };
      const slotCands = mtype => SLOT_CANDS[mtype === '视频' ? '视频' : (window.isAudioType(mtype) ? '音频' : '图片')] || SLOT_CANDS['图片'];
      function slotKindFor(mtype) { return slotCands(mtype).find(k => slots.some(x => x.kind === k)) || null; }
      function findModelWithSlot(kinds) {
        const arr = (Array.isArray(kinds) ? kinds : [kinds]).map(k => (SLOT_DEF[k] || {}).role).filter(Boolean);
        if (!arr.length) return null;
        for (const p of provGroups()) for (const m of (p.models || [])) if (Capabilities.specs(m).some(sp => arr.includes(sp.role))) return { p, m };
        return null;
      }
      /* 「哪一家收参考图、一次收几张」只问声明：容量从大到小，被当前已选素材互斥挡掉的那几家不算。
         换型号那一档要说得出换成哪家、能收几张，不能盲选。 */
      function bestRefModel() {
        if (!window.Capabilities || !Capabilities.rule) return null;
        const role = SLOT_DEF.image.role, held = heldRoles();
        let best = null;
        for (const p of provGroups()) for (const m of (p.models || [])) {
          if (!Capabilities.specs(m).some(sp => sp.role === role)) continue;
          if (Capabilities.blockedRoles && Capabilities.blockedRoles(m, held).has(role)) continue;
          const cb = Capabilities.comboCovering ? Capabilities.comboCovering(m, [role]) : null;
          const max = (Capabilities.rule(m, role, cb && cb.id).max) || 0;
          if (max > 0 && (!best || max > best.max)) best = { p, m, max };
        }
        return best;
      }
      async function refIntoSlot(mtype, p, o) {
        const auto = !!(o && o.autoSwitch);
        let kind = (o && o.forceKind) || slotKindFor(mtype);
        if (!kind && auto) {
          const hit = findModelWithSlot(slotCands(mtype));
          if (hit) { $('model').value = hit.p.id + '::' + hit.m.id; $('model').dispatchEvent(new Event('change')); kind = slotKindFor(mtype); }
        }
        if (!kind) return { ok: false, code: 'noslot', why: (auto ? '没有哪个型号收' + mtype + '这类素材' : '当前型号没有能接收' + mtype + '的入口') };
        const def = SLOT_DEF[kind];
        if (!slots.some(x => x.kind === kind)) {
          const fit = fitComboFor([def.role]);
          if (fit && fit.id !== cur().combo) setCombo(fit.id);
        }
        const arr = slotItems(kind), sl = slots.find(x => x.kind === kind);
        if (!sl) return { ok: false, code: 'noslot', why: '当前型号没有「' + def.label + '」这个入口（换型号或清空已选素材再试）' };
        if (blockedSlotKinds().has(kind)) return { ok: false, code: 'blocked', why: def.label + '与已选素材互斥，请先清空已选素材' };
        if (arr.length >= sl.max) return { ok: false, code: 'full', why: def.label + '已满（最多 ' + sl.max + ' 个）' };
        const src = String(p.src || '');
        const idn = p.assetId ? String(p.assetId) : '';
        if (arr.some(x => (idn ? String(x.assetId) === idn : (!!src && (x.src === src || x.url === src)))))
          return { ok: false, code: 'dup', why: '这条素材已经在「' + def.label + '」里了' };
        const name = String(p.name || '').replace(/\s+/g, ' ').trim().slice(0, 14) || mtype;
        /* 平台产物 / 本机地址直接落槽：这一步只画磁贴，字节等真正提交时再取。
           以前只有 `/asset/<id>` 走这一条，右栏卡片拖过来时 `src` 常是签名外链或
           `/getv?url=…`，于是要先下载成功才画 —— 下载一失败就“拖了没反应”。
           视频转首帧那一档仍必须先取字节，不能走这条。 */
        const directSrc = String(src || (idn && window.Api && Api.assetSrc ? Api.assetSrc(idn) : '') || '');
        /* 视频落「首帧 / 尾帧」槽：直接从地址取那一帧，**不下载整段视频**。
           地址取不了（blob: / 没有地址）才走下面「取回字节 → 本地文件」那条。 */
        if (mtype === '视频' && def.videoFrame && directSrc && !/^blob:/i.test(directSrc)) {
          const which = def.videoFrame === 'last' ? '尾' : '首';
          setStatus('正在从视频《' + name + '》取' + which + '帧…');
          try {
            const it = await Wb.vframe.fromSrc(directSrc, def.videoFrame, name);
            it.kind = kind;
            arr.push(it);
            renderInputArea(); updateMode(); updateGoState();
            persistInputsSoon();
            setStatus('<span class="ok">✓ 已取' + which + '帧作为' + def.label + '</span>');
            return { ok: true, kind, name };
          } catch (err) {
            return { ok: false, code: 'noframe', why: '取帧失败：' + err.message };
              }
        }
        const direct = !(mtype === '视频' && def.videoFrame)
          && !!directSrc && !/^blob:/i.test(directSrc);
        if (direct) {
          arr.push({ assetId: idn, url: directSrc, src: directSrc, dl: String(p.dl || ''),
            name, type: mtype, kind, fromLib: true });
          renderInputArea(); updateMode(); updateGoState();
          persistInputsSoon();
          return { ok: true, kind, name };
        }
        if (!src && !p.fileKey && !p.file) return { ok: false, code: 'nosrc', why: '这条素材取不到字节' };
        let blob = p.file || null;
        if (!blob) {
          setStatus('正在取回素材字节…');
          try {
            blob = p.fileKey ? await Fav.fileOf({ kind: 'local', fileKey: p.fileKey })
              : await AssetTransfer.blobOf(p.dl || (window.Api && Api.mediaSrc ? Api.mediaSrc(src) : src));
          } catch (err) {
            return { ok: false, code: 'nobytes', why: '取回素材失败：' + errText(err) };
              }
        }
        if (!blob || !blob.size) return { ok: false, code: 'nobytes', why: '这条素材的字节取不到了（本机文件可能已经不在了）' };
        const f = new File([blob], name + (mtype === '视频' ? '.mp4' : window.isAudioType(mtype) ? '.mp3' : '.png'),
          { type: blob.type || 'application/octet-stream' });
        const n = await addSlotFiles(kind, [f]);
        if (!n) return { ok: false, code: 'rejected', why: slotLastErr || (def.label + '没收这条素材（类型或体积不在这一栏的声明里）') };
        return { ok: true, kind, name };
      }
      /* ---------- 两栏联动：视频栏的提示词 → 图像栏 · 图像栏的产物 → 视频栏参考素材 ----------
         两件事都不新造写入格式：填提示词把三处一起写（textarea 节点 + 这一型草稿 + 盘上那份
         `studio_prompt_image`），落素材槽的唯一出口仍是 refIntoSlot（拖放那一路走 AssetRef，
         两条不许各长一份）。
         两条「送过去」都住在 pages/studio/cross-col.js —— 一份实现两个方向。 */
      const cross = createCrossCol({
        $, type: () => TYPE, st: ST, setType,
        inputs, slotDef: SLOT_DEF,
        slots: () => slots, slotItems, slotRoom, blockedSlotKinds, slotTakesType,
        clearSlot, fitComboFor, setCombo, bestRefModel, refIntoSlot,
        renderInputArea, updateMode, updateGoState, paintToVideoBtn,
        confirm: Confirm, toast: Toast, setStatus, writeLS, cur, provGroups,
      });
      $('toImageBtn').onclick = () => { cross.promptIntoImage().catch(e => setStatus('<span class="err">' + window.esc(errText(e)) + '</span>')); };
      /* 多选条上那颗：勾的图片里有才点得动（与「存回本机」同一个范围口径 —— 先勾选才有点的理由）。 */
      function paintToVideoBtn() {
        const btn = $('bulkToVideo');
        if (btn) btn.disabled = !taskMulti().selected().some(it => window.mediaKindOf(it.mtype) === 'image');
      }
      $('bulkToVideo').onclick = () => {
        cross.imagesIntoVideoRef(taskMulti().selected()).catch(e => setStatus('<span class="err">' + window.esc(errText(e)) + '</span>'));
      };

      /* ---------- 右栏控件 ---------- */
      /* 搜索框 /「搜索」/ AI 搜索都由公共 Wb.filterBar 生成（.pgroup 里的那一格由它填）。
         onSearch 是输入防抖与回车/按钮共用的唯一出口；那颗按钮是公共件的 go 档。
         AI 那颗按钮与它的条件芯片是这一页的额外件（画法与文案在公共层 AiFind.btnHTML），
         以 extraHTML 插进同一格，bind 之后再捎回节点接自己的行为。 */
      const searchHost = $('searchHost');
      const searchFb = searchHost ? Wb.filterBar.bind(searchHost, {
        cls: '', chips: null, cnt: false, q: searchQ,
        placeholder: '搜索提示词 / ID',
        inputAttrs: { autocomplete: 'off', spellcheck: 'false' },
        /* 普通搜索 = 一次新的搜索：AI 挑过的那批先收回（换词就按词筛，不再叠 AI 的名次与集合）。 */
        onSearch: v => {
          searchQ = String(v == null ? '' : v).trim().toLowerCase();
          if (aiPick) { aiPick = null; aiRank = null; aiWhy = ''; }
          pager.reset();
          renderAll();
        },
        extraHTML: window.AiFind.btnHTML() + '<span data-fb="aiChip"></span>',
      }) : null;
      if (searchFb) {
        aiBtnEl = searchFb.el.querySelector('.fb-ai');
        if (aiBtnEl) aiBtnEl.onclick = async () => {
          aiAsked = true;
          try { await window.AiFind.run(AI); } finally { aiAsked = false; }
        };
        aiChipHost = searchFb.el.querySelector('[data-fb="aiChip"]');
        paintAi();
      }

      /* ---------- AI 搜索（公共件 AiFind，与素材库 / 收藏 / 资产库同一套） ----------
         搜索框里那句话交给文字 AI，它从这一栏已取回的历史里挑几条；挑中的集合与名次由
         AiFind.state 给，页面只把它们并进 filteredItems 的筛选与排序。 */
      function paintAi() {
        if (!aiChipHost) return;
        window.AiChip.show(aiChipHost, {
          on: !!aiPick, picked: aiPick && aiPick.size, why: aiWhy,
          clearId: 'stAiClear',
          /* 收掉 AI 结果 = 回到完整列表：框里那句原话一起清掉（留着会变成普通搜索词）。 */
          onClear: () => {
            searchQ = '';
            if (searchFb) { searchFb.setQuery(''); searchFb.markApplied(''); }
            window.AiFind.clear(AI);
          },
        });
      }
      /* 给 AI 看的那一屏只算**现在真能看见的**（「隐藏云端任务」算上），
         最多 100 条（与收藏页同一档）。当前搜索词与类型档不传 —— 那句话本身才是需求。 */
      const aiRoster = () => mergedItems().filter(it => !AssetLocal.hideAsCloud(it)).slice(0, 100);
      const AI = {
        btn: () => aiBtnEl,
        ask: () => (searchFb ? searchFb.value() : ''),
        focus: () => { if (searchFb) searchFb.focus(); },
        emptyMsg: '还没有历史素材',
        get noneMsg() {
          const all = mergedItems().length;
          return 'AI 没找到合适的历史素材（换个说法再试）' + (all > 100 ? '；这次只看了最近 100 条' : '');
        },
        roster: aiRoster,
        field: 'keys',
        known: k => aiRoster().some(x => itemKey(x) === k),
        payload: (query, roster) => ({
          需求: query,
          历史素材: roster.map(it => ({
            ID: itemKey(it), 类型: it.mtype,
            提示词: String(it.prompt || '').slice(0, 90),
            平台: it.providerName || it.provider || '', 型号: it.model || '',
            状态: Wb.stText(it.status) || '',
            日期: it.ts ? new Date(it.ts).toISOString().slice(0, 10) : '',
          })),
        }),
        sys: '你是素材检索助手：用户会用一句话描述需求，你要从他「生成历史」清单里挑出最合适的若干条。\n'
          + '规则：\n'
          + '1. 只输出 JSON，不要任何解释、不要 markdown 代码块。格式：{"keys":["历史ID"],"summary":"一句话说明挑了什么"}\n'
          + '2. 优先级：提示词 > 类型 / 平台 / 型号 > 日期；状态失败的那几条不要挑。\n'
          + '3. 宁缺毋滥：确实没有合适的就返回空数组，不要硬凑。\n'
          + '4. summary 说清你按什么理解的需求，界面会显示给用户看。',
        apply: s => {
          aiPick = s.pick; aiRank = s.rank; aiWhy = s.why;
          /* 这句话已经交给 AI 了：登记成「跑过的词」，失焦时不再当普通搜索重跑一遍。 */
          if (aiAsked && searchFb) searchFb.markApplied(searchFb.value());
        },
        onPick: () => {
          /* 原话已经翻译成号了，不再当普通词过滤（searchQ 清空，框里的字留着给用户改）；
             类型档同理 —— AI 挑的是跨类型的一批，档还锁着就看不见。 */
          searchQ = '';
          filterKind = 'all';
          pager.reset();
        },
        done: () => { pager.reset(); renderAll(); },
        say: t => { if (t) Toast.warn(t); },
      };
      function pullScope() {
        /* 范围 = **勾选的那几条**（不是整屏）：「存回本机」是多选条里的一颗，
           它存的就是选中的那些 —— 不多选就点它等于「把这一屏都存一遍」，那不是用户的意思。
           本机 / 去重 / 去空地址的判据在 AssetLocal.pullPlan 那一份（与卡片徽标同一份）。 */
        return AssetLocal.pullPlan(
          taskMulti().selected(),
          { keyOf: e => [e.provider, e.assetId || e.id || e.genId || e.taskId].join('|') });
      }
      function paintPullBtn() {
        const btn = $('pullLocalBtn');
        if (!btn) return;
        const picked = taskMulti().selected();
        AssetLocal.pullBar(btn, pullScope(), {
          what: '产物', zone: '选中的',
          empty: picked.length ? '选中的这些本机都已经有了' : '先勾选要存回本机的产物',
        });
      }
      $('pullLocalBtn').onclick = async () => {
        const b = $('pullLocalBtn');
        const picked = taskMulti().selected();
        const todo = pullScope();
        if (!picked.length) {
          /* 守卫型那一句走 warn 档：ok/info 默认被安静档吞掉，按钮看起来就是「点了没反应」。 */
          Toast.warn('先勾选要存回本机的产物');
          return;
        }
        if (!todo.length) {
          Toast.warn('选中的这些本机都已经有了');
          return;
        }
        AssetLocal.pullStart(b);
        const r = await AssetLocal.pullMany(todo.map(e => ({
          entry: e,
          name: String(e.prompt || e.name || '这一条').slice(0, 12),
          apply: u => { e.src = u; },
        })), { onProgress: (done, total) => btnText(b, '存回本机 ' + done + ' / ' + total) });
        AssetLocal.pullEnd(b);
        paintPullBtn();
        AssetLocal.pullReceipt(r);
        if (r.ok) renderAll();
      };
      $('sync').onclick = async () => {
        const b = $('sync');
        b.disabled = true; b.innerHTML = '<span class="spin-dot"></span> 刷新中';
        try {
          const r = await reloadHist();
          tally.run(true);
          /* 取砸了不动列表也不翻回第 1 页：用户在第 5 页找东西，一次网络失败不该把他弹回开头，
             更不该让他以为那一屏的历史没了。 */
          if (r.lost) Toast.warn('历史列表这次没取回来：上面还是刷新前的那一份，点「刷新」再试');
          renderAll();
        } finally {
          b.disabled = false; b.innerHTML = icon('refresh', 13) + ' 刷新';
          if (PAGE_MODE === 'more') setTimeout(autoLoadMore, 60);
        }
      };
      /* 跳页只有这一份：点按钮与在输入框里回车走同一条路。
         more 档的 go() 只改页码不补条目，回车直接走 pager.gotoInput 会「输入框清空了、列表没动」。 */
      const gotoNow = async () => {
        if (PAGE_MODE === 'page') { pager.gotoInput('gotoPage'); return; }
        /* 动态加载档：跳页 = 按「每页多少条」把第 N 页取回来，再落到这一页的头一条。
           以前只取不落：输入 3 之后画面还停在第一条，看着像没跳（列表只是变长了）。
           落点条目由页数 × 每页条数算 —— 每页条数就是设置页那一档（PAGE_SIZE）。 */
        const n = Math.max(1, Math.floor(Number($('stGotoPage').value) || 1));
        $('stGotoPage').value = '';
        await fillPages(n);
        renderAll();
        Wb.viewport.revealPage(filteredItems().map(it => cardList.el(itemKey(it))), n, PAGE_SIZE);
      };
      $('gotoBtn').onclick = gotoNow;
      $('stGotoPage').addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        gotoNow();
      });

      /* ---------- 多选 + 批量下载（与资产库同一套公共件） ----------
         勾选框 .pick、批量条 .bulkbar、批量下载 Wb.downloadList 三样都是公共件，
         这一页只提供「哪些条目被勾中了」这一份状态（多选态在卡片那一节声明）。 */
      /* 多选：状态与操作在公共件 `Wb.multi` 里（与资产库同一份，不许各写一套）。
         这一页只提供三件事：哪几个字段算同一条、当前这一屏看得见哪些、改完之后怎么重画。
         ⚠ workbench.js 是这一页**异步补载**的（onMounted 里 await），所以实例要等它到了再拿 ——
         在 setup 里就建它会拿到 undefined（页面一开就白屏）。 */
      let multiInst = null;
      const taskMulti = () => multiInst || (multiInst = window.Wb.multi({
        sel: selected,
        keyOf: taskKeyOf,
        visible: filteredItems,
        onChange: renderAll,
        canDownload: it => !!(it.dl || it.media || it.raw),
        /* 收藏这一族：右栏也能把产物收进「我的收藏」。
           身份用**产物号**（与资产库里同一条产物是同一个收藏键，不会收两次），
           还没有字节的任务（还在跑 / 失败）收不进去 —— can 挡着。
           收 / 拿的动作在 domain/fav.js（Fav.addEntry / removeEntry）一份。 */
        fav: {
          can: it => !!(it.assetId && (it.media || it.raw || it.dl)),
          isOn: it => !!(window.Fav && window.Fav.isEntry(studioFavEntry(it))),
          add: it => { window.Fav.addEntry(studioFavEntry(it)); },
          remove: it => { window.Fav.removeEntry(studioFavEntry(it)); },
        },
        mode: {
          isOn: () => multiMode,
          set: v => {
            multiMode = v;
            const box = $('result');
            /* 容器上挂的是**公共**那个开关类 `.multi`（ui.css 里 `.multi .task .pick` 才把
               勾选框露出来）：以前这一页挂的是自造的 `taskMulti`，于是多选时勾选框一直是
               隐形的 —— 选没选、选了哪几条全都看不见，「存选中的」就成了盲存。 */
            if (box) box.classList.toggle('multi', v);
            const btn = $('multiBtn');
            if (btn) btn.classList.toggle('active', v);
          },
        },
      }));
      /* 批量条那几个节点（这一页是 DOM 节点，资产库是 Vue 绑定）：只给公共件一组 setter。 */
      const bulkEls = {
        show: on => { const b = $('bulkBar'); if (b) b.hidden = !on; },
        count: t => { const c = $('bulkCnt'); if (c) c.textContent = t; },
        all: t => { const a = $('bulkAll'); if (a) a.textContent = t; },
        canDown: ok => { const d = $('bulkDown'); if (d) d.disabled = !ok; },
        favAdd: ok => { const d = $('bulkFavAdd'); if (d) d.disabled = !ok; },
        favRemove: ok => { const d = $('bulkFavRemove'); if (d) d.disabled = !ok; },
      };
      /* 收藏：这一页的条目是任务，右栏那一批产物 —— 收进「我的收藏」时用**产物号**当身份，
         与资产库里那一条是同一条（同一个收藏键，不会收两次）。
         条目归一在公共层（Wb.favEntryOf）：卡面那颗星、批量那两颗、翻页与详情里的收藏读同一份字段表。 */
      function studioFavEntry(it) { return Wb.favEntryOf(it); }
      function studioBulkFavAdd() {
        const n = taskMulti().favAdd();
        if (!n) { Toast.warn('选中的这些都已经在收藏里了'); return; }
        Toast.receipt('已收藏 ' + n + ' 条');
        renderAll();
      }
      function studioBulkFavRemove() {
        const n = taskMulti().favRemove();
        if (!n) { Toast.warn('都不在收藏里'); return; }
        Toast.receipt('已取消 ' + n + ' 条收藏');
        renderAll();
      }
      async function bulkDownload() {
        const items = taskMulti().selected().filter(it => it.dl || it.media || it.raw);
        if (!items.length) { Toast.warn('选中的条目里没有可下载的产物'); return; }
        await window.Wb.downloadList(items.map(it => ({ url: it.dl || it.media || it.raw, name: fileNameOf(it) })));
      }
      $('multiBtn').onclick = () => taskMulti().setMode(!multiMode);
      $('multiExit').onclick = () => taskMulti().setMode(false);
      $('bulkClear').onclick = () => taskMulti().clear();
      $('bulkAll').onclick = () => {
        const list = filteredItems();
        if (!list.length) return;
        taskMulti().setAll();
        renderAll();
      };
      $('bulkDown').onclick = bulkDownload;
      const bulkFavAddBtn = $('bulkFavAdd');
      if (bulkFavAddBtn) bulkFavAddBtn.onclick = studioBulkFavAdd;
      const bulkFavRemoveBtn = $('bulkFavRemove');
      if (bulkFavRemoveBtn) bulkFavRemoveBtn.onclick = studioBulkFavRemove;

      /* ---------- 左右两栏可拖动（公共件 Wb.split；拖拽条 DOM 与落盘都在那一层） ----------
         这一页以前没有开它：老工作台的启动代码带着 wb2 的 body 判断，页面迁到 SPA 之后
         那个判断再也没成立过（wb2 已是死代码），于是左右栏宽度一直写死在 minmax(380px,520px)。 */
      if (window.Wb && Wb.split && Wb.split.enable) {
        /* box 必须是**本页的** .layout：文档级选择器在 KeepAlive 页面池里会命中别的页
           （导演台也有 .layout），而那边早已 _wbSplit=true → enable 直接返回 null →
           工作台既没有把手、也读不到存下来的 wb_split（用户拖出来的那一档就白存了）。 */
        const layoutEl = pageEl.value ? pageEl.value.querySelector('.layout') : null;
        const sp = layoutEl ? Wb.split.enable({
          box: layoutEl, key: 'wb_split',
          cols: [{ el: '.col-left' }, { el: '.col-right' }],
          handles: [{ left: 0, right: 1, resize: 0, varName: 'sp0', min: 380, max: 900 }],
        }) : null;
        if (sp && sp.destroy) disposers.push(() => sp.destroy());
      }

      let pullMore = null;
      function autoLoadMore() { if (pullMore) pullMore(); }
      /* 隐藏页不发列表请求：KeepAlive 池里切页只离屏、不 unmount，这条监听在用户
         已经离开工作台之后还活着 —— 拖一下窗口边缘就会按「滚到底自动续拉」再打一次平台列表。
         页里其余 document 级监听第一行都有 isActive()，这一条不能是漏网的那个。 */
      const onResize = () => { if (!isActive()) return; if (PAGE_MODE === 'more') setTimeout(autoLoadMore, 120); };
      window.addEventListener('resize', onResize);
      disposers.push(() => window.removeEventListener('resize', onResize));

      /* ---------- 从右栏 / 操作系统拖到左栏当参考素材 ---------- */
      function slotRowOver(on) { const b = $('promptBox'); if (b) b.classList.toggle('over', on); }
      /* 「这一次拖动要不要接」两半各只问一处：站内拖过来的卡片带自己的载荷类型；
         真·外部文件走 ui.js 的 `isExternalFileDrag` —— 它把「同时带 text/html / text/uri-list」
         那种排掉（在页里拖一张图、拖一段选中内容也是 Files），否则页内拖一张卡片
         会被当成一次本地上传（收藏页就多出来过那么一条）。 */
      const dragHasPayload = e => {
        const dt = e && e.dataTransfer;
        if (!dt) return false;
        const types = Array.from(dt.types || []);
        return types.some(t => t === 'application/x-studio-ref' || t === 'application/x-asset-id')
          || window.isExternalFileDrag(e);
      };
      function markSlotOver(el) {
        if (overSlot === el) return;
        if (overSlot) overSlot.classList.remove('drop-on');
        overSlot = el;
        if (el) el.classList.add('drop-on');
      }
      function clearSlotOver() { if (overSlot) { overSlot.classList.remove('drop-on'); overSlot = null; } }
      async function dropRefMediaInto(kind, p) {
        const def = SLOT_DEF[kind];
        if (!slots.some(s => s.kind === kind)) { setStatus('<span class="err">当前型号没有「' + def.label + '」这个入口</span>'); return; }
        const mtype = p.mtype || '图片';
        if (!slotTakesType(kind, mtype)) { setStatus('<span class="err">' + def.label + '不收' + mtype + '素材</span>'); return; }
        const r = await refIntoSlot(mtype, p, { forceKind: kind });
        if (r.ok) { setStatus('<span class="ok">✓ 已把《' + window.esc(r.name || mtype) + '》加入' + def.label + '</span>'); return; }
        if (r.code === 'blocked') { flashSlotHint(r.why); return; }
        setStatus('<span class="err">' + window.esc(r.why) + '</span>');
      }
      async function dropOntoSlot(kind, dt) {
        const def = SLOT_DEF[kind];
        if (!def) return;
        if (!slots.some(s => s.kind === kind)) { setStatus('<span class="err">当前型号没有「' + def.label + '」这个入口</span>'); return; }
        const raw = dt.getData('application/x-studio-ref');
        if (raw) {
          let p = null; try { p = JSON.parse(raw); } catch (err) {}
          if (p && (p.src || p.assetId)) {
            /* 落在「不收这一型」的格子上不算错：照素材自己的类型找对的那一格。
               视频丢在参考图 / 音频丢在参考视频上都是这样 —— 用户想的是「放进来成参考」，
               不是先分清哪个格子叫什么。 */
            if (!slotTakesType(kind, p.mtype || '图片')) { await dropRefAuto(dt); return; }
            await dropRefMediaInto(kind, p); return;
          }
        }
        const aid = dt.getData('application/x-asset-id');
        if (aid) {
          const p = { mtype: '图片', assetId: aid, src: Api.assetSrc(aid), dl: Api.assetDl(aid) };
          if (!slotTakesType(kind, '图片')) { await dropRefAuto(dt); return; }
          await dropRefMediaInto(kind, p); return;
        }
        const files = [...(dt.files || [])];
        if (!files.length) return;
        /* 文件也一样：只要有一份不是这一格收的类型，就整批交给「按类型自动找格」。 */
        if (files.some(f => !fileFitsSlot(kind, f))) { await dropRefAuto(dt); return; }
        const n = await addSlotFiles(kind, files);
        if (n) setStatus('<span class="ok">✓ 已把 ' + n + ' 个文件加入' + def.label + '</span>');
      }
      function fileFitsSlot(kind, f) {
        const def = SLOT_DEF[kind] || {};
        const acc = String(def.accept || '');
        if (f.type.startsWith('video/')) return !!def.videoFrame || acc.includes('video');
        if (f.type.startsWith('audio/')) return acc.includes('audio');
        return acc.includes('image');
      }
      /* 这一份文件该落进哪一格：视频优先参考视频、其次首帧；声音只有参考音频；图片进参考图。 */
      function slotKindForFile(f) {
        const has = k => slots.some(x => x.kind === k);
        return f.type.startsWith('video/')
          ? (has('video') ? 'video' : (has('frame_first') ? 'frame_first' : null))
          : f.type.startsWith('audio/') ? (has('audio') ? 'audio' : null)
            : (has('image') ? 'image' : has('frame_first') ? 'frame_first' : (has('frame_last') ? 'frame_last' : null));
      }
      /* 没落在具体哪一格上（落在参考素材区空白处 / 提示词框）：按载荷自己的类型自动找一格。 */
      async function dropRefAuto(dt) {
        const raw = dt.getData('application/x-studio-ref');
        if (raw) {
          let p = null;
          try { p = JSON.parse(raw); } catch (err) {}
          if (p && (p.src || p.assetId)) { await dropRefMedia(p); return; }
        }
        const aid = dt.getData('application/x-asset-id');
        if (aid) {
          await dropRefMedia({ mtype: '图片', assetId: aid, src: Api.assetSrc(aid), dl: Api.assetDl(aid) });
          return;
        }
        const files = [...(dt.files || [])];
        if (!files.length) return;
        for (const f of files) {
          const want = slotKindForFile(f);
          if (!want) { setStatus('<span class="err">当前型号没有可接收该文件的入口</span>'); return; }
          await addSlotFiles(want, [f]);
        }
      }
      const areaEl = $('inputArea');
      ['dragover', 'dragenter'].forEach(ev => areaEl.addEventListener(ev, e => {
        if (!dragHasPayload(e)) return;
        const el = e.target && e.target.closest ? e.target.closest('[data-slot]') : null;
        e.preventDefault();
        e.stopPropagation();
        if (!el) { clearSlotOver(); slotRowOver(true); return; }
        slotRowOver(false);
        markSlotOver(el);
      }));
      areaEl.addEventListener('dragleave', e => {
        if (!e.relatedTarget || !areaEl.contains(e.relatedTarget)) { clearSlotOver(); slotRowOver(false); }
      });
      areaEl.addEventListener('drop', async e => {
        const el = e.target && e.target.closest ? e.target.closest('[data-slot]') : null;
        e.preventDefault();
        e.stopPropagation();
        clearSlotOver();
        slotRowOver(false);
        if (el) await dropOntoSlot(el.dataset.slot, e.dataTransfer);
        else await dropRefAuto(e.dataTransfer);
      });
      window.addEventListener('drop', clearSlotOver);
      disposers.push(() => window.removeEventListener('drop', clearSlotOver));
      window.addEventListener('dragend', clearSlotOver);
      disposers.push(() => window.removeEventListener('dragend', clearSlotOver));
      const boxEl = $('promptBox');
      ['dragover', 'dragenter'].forEach(ev => boxEl.addEventListener(ev, e => {
        if (!dragHasPayload(e)) return;
        e.preventDefault(); slotRowOver(true);
      }));
      boxEl.addEventListener('dragleave', e => { if (!boxEl.contains(e.relatedTarget)) slotRowOver(false); });
      boxEl.addEventListener('drop', async e => {
        e.preventDefault(); e.stopPropagation(); slotRowOver(false);   // 别让外壳助手再收一遍这份拖放
        if (e.dataTransfer) await dropRefAuto(e.dataTransfer);
      });
      async function dropRefMedia(p) {
        const mtype = p.mtype || '图片';
        const r = await refIntoSlot(mtype, p);
        if (r.ok) { setStatus('<span class="ok">✓ 已把《' + (r.name || mtype) + '》加入' + SLOT_DEF[r.kind].label + '</span>'); return; }
        if (r.code === 'blocked') { flashSlotHint(r.why); return; }
        if (r.code === 'dup') { setStatus(window.esc(r.why)); return; }
        setStatus('<span class="err">' + window.esc(r.why) + (r.code === 'noslot' ? '（换型号或清空已选素材再试）' : '') + '</span>');
      }

      /* ---------- 左栏整块重画（切类型 / 换型号之后） ----------
         这一串里每一处都可能改左栏那一列的高度（型号换了槽位就增删、参数区按声明重画、
         提示词框自己按内容长高），而左栏正文是一只滚动容器：用户在下面打字，切一次类型
         不该把视线甩回顶。要稳住的是**当下真正在滚的那一只**（宽窗是 `#leftCol` 里的 `.wb-body`，
         ≤1100px 那一档 CSS 把它放开成 overflow:visible、改由整块布局滚），所以现问 host。 */
      /* 切类型（absolute）整栏换成另一套表单：两边没有同一行可认，按像素位还；
         换型号 / 能力补画仍按锚点还（见 Wb.viewport.keep 的 opts.absolute）。 */
      function paintLeft(absolute) {
        /* P2.2：优先锚定 `.wb-body`（宽窗下真正在滚的那一只，子树只有左栏内容）；
           只有窄窗把它放开成 overflow:visible、改由外层整页滚时，才退回 host() 越级去找
           ——避免宽窗下 host() 顺着祖先一路走到页面根，_grab 把全页节点都扫一遍。 */
        const leftColEl = $('leftCol');
        const wbBodyEl = leftColEl && leftColEl.querySelector('.wb-body');
        const scroller = (wbBodyEl && Wb.viewport._scrolls(wbBodyEl)) ? wbBodyEl
          : (Wb.viewport.host(leftColEl) || leftColEl);
        Wb.viewport.keep(scroller, () => {
          renderModelOptions();
          slots = modelSlots();
          $('splitBtn').hidden = TYPE !== 'image';
          $('toImageBtn').hidden = TYPE !== 'video';
          /* 平台改写只在「视频 + 当前型号有 task_kind 映射」时出现（声明驱动，页面不认平台 id） */
          {
            const { prov, model } = currentModel();
            const hb = $('h3PolishBtn');
            if (hb) hb.hidden = !(TYPE === 'video' && window.PromptTools
              && PromptTools.taskKindOf(prov, model && model.id));
          }
          if (TYPE !== 'image') $('splitInline').hidden = true;
          renderParams();
          renderInputArea();
          paintSubNote();
          updateMode();
          updateGoState();
          refreshEst();
          syncStyleRow();
        }, absolute ? { absolute: true } : undefined);
      }

      /* ============================ ⑪ 启动 ============================ */
      let bootStopped = false;
      async function boot() {
        TYPE = readTypeFromURL() || readLS('studio_type', '') || 'video';
        if (!TYPES[TYPE]) TYPE = 'video';
        /* 批注回填要读 cur() = ST[TYPE]，必须在 TYPE 定下之后；放 runPage 顶层会在类型
           还没定时读 ST[''].inputs 抛错，整段启动中断，那才是那个 TDZ 报错的真正起点。
           留存清单先回（它是用户真实槽位的账），批注记录那条老路只补它没有的。 */
        restoreInputs();
        restoreAnnotatedSlots();
        const picks = loadPicks();
        /* 型号与提示词都按类型各备一份：型号记在 studio_pick，提示词记 studio_prompt_<type>，
           对照稿（双稿那一路）记 studio_promptalt_<type>。 */
        TYPE_LIST.forEach(t => {
          ST[t].prompt = readLS('studio_prompt_' + t, '');
          const a = readLS('studio_promptalt_' + t, null);
          ST[t].promptAlt = (a && a.alt) || ''; ST[t].promptLang = (a && a.lang) || ''; ST[t].promptAltLang = (a && a.altLang) || '';
        });
        ST[TYPE].model = picks[TYPE] || '';
        $('prompt').value = ST[TYPE].prompt;
        syncPromptBack();
        $('splitDimCustom').value = readLS('studio_split_dim_custom', '');
        setType(TYPE, false);
        /* P1.3：registry 与本机资产别名表并发等待，而不是串行——两者互不依赖。 */
        const [regResult] = await Promise.allSettled([
          Api.registry(),
          (window.AssetLocal && AssetLocal.ready) ? AssetLocal.ready() : Promise.resolve(),
        ]);
        REG = regResult.status === 'fulfilled' ? regResult.value : { providers: [] };
        if (bootStopped) return;
        if (window.Api) Api.setRegistry(REG);
        renderModelOptions();
        /* 同资产库：别名表已经与 registry 并发等待完毕，取不到就按「本机没有」先画，回头 locate 再补。 */
        if (!serverEntries.length) {
          const cached = LIST_CACHE.read();
          if (cached.length) serverEntries = cached;
        }
        loadAudioTasks();
        paintLeft();
        /* 全表 hydrate 退到空闲时（首屏缩略图走 bind 的按需批量取数） */
        const runStudioThumbFull = () => { Wb.thumbs.hydrate().then(n => { if (n && !bootStopped) { try { renderAll(); } catch (e) {} } }).catch(() => {}); };
        if (window.requestIdleCallback) window.requestIdleCallback(runStudioThumbFull, { timeout: 4000 }); else setTimeout(runStudioThumbFull, 1200);
        loadServer(1).then(() => { if (!bootStopped && PAGE_MODE === 'more') setTimeout(autoLoadMore, 60); })
          .catch(() => {})
          .then(() => { if (!bootStopped) tally.run(); });
        poller.kick();
        renderAll();
        pager.bindButtons();
        pullMore = pager.bindScroll($('result'));
        /* 能力清单是**逐家到货**的（每家落定广播一次 wb:cap-ready）：先挂上补画，再发那轮 load。
           不挂的话，型号下拉与素材槽停在「能力还没回来」的那一帧 —— 整轮 load 要等最慢的那一家
           （各家并发、每家最长 25 秒），SparkCine 明明几秒就回来了，参考图槽位却一直不出，
           看起来就是「参考能力加载不出来」。素材库与导演台各自接了同一份广播，这里是工作台那一份。 */
        let capRepaintTimer = 0;
        const repaintCaps = () => {
          if (bootStopped) return;
          clearTimeout(capRepaintTimer);
          capRepaintTimer = setTimeout(() => {
            if (bootStopped) return;
            renderModelOptions();
            paintLeft();
            refreshCaps();
          }, 250);
        };
        window.addEventListener('wb:cap-ready', repaintCaps);
        disposers.push(() => { clearTimeout(capRepaintTimer); window.removeEventListener('wb:cap-ready', repaintCaps); });
        try { await Capabilities.load(REG); } catch (e) {}
        if (bootStopped) return;
        renderModelOptions();
        paintLeft();
        refreshCaps();
      }
      boot().catch(e => {
        setStatus('<span class="err">启动失败：' + window.esc(window.errText(e)) + '</span>');
        console.error('[studio] 启动失败', e);
      });

      /* 提示词按类型各存一份（落盘 250 ms 防抖；pagehide 同步补写保证不丢） */
      let promptLsTimer = 0;
      mention.bind($('prompt'));
      disposers.push(() => mention.destroy());
      $('prompt').addEventListener('input', () => {
        cur().prompt = $('prompt').value;
        mention.sync();
        syncPromptBack();
        clearTimeout(promptLsTimer);
        promptLsTimer = setTimeout(() => { promptLsTimer = 0; writeLS('studio_prompt_' + TYPE, $('prompt').value); }, 250);
      });
      /* 双稿草稿：润色 / H3 优化采用的那一版对照稿挂在提示词草稿上（主稿提交用，
         对照稿只随任务进归档、给任务卡对照显示）。手动再改提示词不清对照稿 ——
         它是随上一次「采用」一起留下的参考，不是与主稿逐字节绑定的契约。 */
      let altLsTimer = 0;
      function draftAltNow() {
        const st = cur();
        return { alt: String(st.promptAlt || ''), lang: String(st.promptLang || ''), altLang: String(st.promptAltLang || '') };
      }
      function setDraftAlt(alt) {
        const st = cur();
        const t = String(alt == null ? '' : alt).trim();
        if (t) {
          st.promptAlt = t;
          st.promptLang = TYPE === 'video' ? 'en' : 'zh';
          st.promptAltLang = TYPE === 'video' ? 'zh' : 'en';
        } else {
          st.promptAlt = ''; st.promptLang = ''; st.promptAltLang = '';
        }
        clearTimeout(altLsTimer);
        altLsTimer = setTimeout(() => {
          altLsTimer = 0;
          const a = draftAltNow();
          writeLS('studio_promptalt_' + TYPE, a.alt ? { alt: a.alt, lang: a.lang, altLang: a.altLang } : null);
        }, 250);
      }
      /* 风格 / 歌词 / 时长（音频台三件）都直接进提交体：敲一个字预览就跟着翻
         （RawRequest.schedule 自带 300 ms 防抖，不用再叠一层）。 */
      $('style').addEventListener('input', () => { cur().style = $('style').value; refreshPreview(); });
      $('lyrics').addEventListener('input', refreshPreview);
      $('audioDur').addEventListener('input', refreshPreview);
      /* 「取一位素材的音色描述」：整链在公共层 `VoiceNote.run`（走统一选择器第四个来源），
         这里只交 value / write / say 三个口子。 */
      $('stylePick').onclick = () => window.VoiceNote.run({
        value: () => $('style').value,
        write: t => { $('style').value = t; cur().style = t; updateGoState(); refreshPreview(); },
        say: setStatus,
      });
      /* 关标签 / 刷新前把这一页手上的东西交出去。统一通道是 `__spaRegister(flush, dirty)`：
         外壳在 beforeunload 上问 dirty 决定要不要拦、刷新与 __spaReload 也跑同一张表。
         `pagehide` 只留作「后台标签页被系统回收」那一趟（它不经过 beforeunload），
         两边调的是同一个 flush —— 以前是「保存只挂 pagehide、拦不拦由外壳另一套判据说」，
         于是刷新时提示词那 250 ms 里的字直接没了。 */
      const flushPage = () => {
        clearTimeout(promptLsTimer); promptLsTimer = 0;
        clearTimeout(altLsTimer); altLsTimer = 0;
        writeLS('studio_prompt_' + TYPE, $('prompt').value);
        const da = draftAltNow();
        writeLS('studio_promptalt_' + TYPE, da.alt ? { alt: da.alt, lang: da.lang, altLang: da.altLang } : null);
        persistInputsNow();                       // 参考素材清单兜底补写（防抖途中的那一份）
        saveAudioTasks();
      };
      const offSaveHook = window.__spaRegister
        ? window.__spaRegister(flushPage, () => !!promptLsTimer)
        : null;
      const onPageHide = () => flushPage();
      window.addEventListener('pagehide', onPageHide);
      disposers.push(() => window.removeEventListener('pagehide', onPageHide));
      if (offSaveHook) disposers.push(offSaveHook);
      /* 收藏在别的页 / 别的标签页变了：卡面那颗星要跟着亮 / 灭。
         重画走签名（签名里带 F 位），只动真的变了的那几张 —— 与资产库听的是同一个事件名。 */
      const onStudioFavChange = () => { try { renderAll(); } catch (e) {} };
      window.addEventListener('fav-change', onStudioFavChange);
      disposers.push(() => window.removeEventListener('fav-change', onStudioFavChange));

      /* 外壳那条通道：类型切换（Vue 组件不在 iframe 里，web/app.js 的 iframe 钩子够不着）。 */
      window.setType = (t, fromUser) => setType(t, fromUser);
      window.__studioRepaint = () => { paintLeft(); renderAll(); };

      return () => {
        bootStopped = true;
        clearTimeout(promptLsTimer);
        dropClearShot();
        stopPendingTick();
        if (searchFb) searchFb.destroy();
        try { poller.stop(); } catch (e) {}
        disposers.forEach(fn => { try { fn(); } catch (e) {} });
        if (window.setType) delete window.setType;
        if (window.__studioRepaint) delete window.__studioRepaint;
      };
    }

    onMounted(async () => {
      if (!pageEl.value) return;
      collectMain();
      paintAiBtns();
      paintSplitOpts();
      try {
        /* 三份互不依赖（都是往 window 上挂自己的那一面），一起取：
           以前逐份 await，谁也没等谁，白串三条往返。 */
        await Promise.all([
          window.__spaLoadScript('web/ui/workbench.js', () => window.Wb),
          window.__spaLoadScript('web/domain/chars.js', () => window.Chars),
          /* 原始请求面板（不常驻在 shell.html）。 */
          window.__spaLoadScript('web/ui/raw-request.js', () => window.RawRequest),
        ]);
      } catch (e) {
        Toast.err('公共模块没有加载起来：' + window.errText(e));
        return;
      }
      if (!window.Wb || !window.Api || !window.AssetLocal || !window.AssetLib) {
        Toast.err('工作台依赖的公共模块没有就绪');
        return;
      }
      if (disposed) return;
      await nextTick();
      if (disposed) return;
      /* 模板里那些静态 <span data-icon>：ui.js 的 fillIcons 只在外壳 DOMContentLoaded 跑过一次，
         那时本组件还没挂载 —— 不在这里补一遍，四颗按钮上的图标全是空的。 */
      if (pageEl.value) window.fillIcons(pageEl.value);
      cleanup = runPage();
      /* 外壳从地址栏 / 别的页面切到另一档（?t=）时要真的换过去。 */
      if (activeFile) {
        watch(activeFile, f => { if (f === 'studio.html') { try { if (window.__studioRepaint) window.__studioRepaint(); } catch (e) {} } });
      }
      if (spaRoute) {
        watch(() => spaRoute.route && spaRoute.route.src, src => {
          if (disposed || !src || !/^studio\.html/.test(src)) return;
          const q = src.slice(src.indexOf('?') >= 0 ? src.indexOf('?') : src.length);
          const m = /[?&]t=(video|image|audio)/.exec(q);
          if (m && window.setType) { window.setType(m[1], false); if (window.__studioRepaint) window.__studioRepaint(); }
        });
      }
    });

    onBeforeUnmount(() => {
      disposed = true;
      if (cleanup) { try { cleanup(); } catch (e) {} cleanup = null; }
    });

    return { pageEl };
  },
  /* 静态模板：一份标记，不参与重绘（动态区域由脚本自己灌 innerHTML，Vue 不接管它们的子节点）。
     所有 `data-r` 名字就是旧页面里的 id —— 迁过来的脚本仍然写 `$('prompt')`，只是查的是本页登记表。 */
  render,
};

export default StudioView;
