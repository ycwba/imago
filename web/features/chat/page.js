/* 助手域：这一页 / 界面盘点 / 供应商与型号判据 —— 由 chat.js 按域机械拆出（纯搬移，不改逻辑与文案）。
   跨域状态住 state.js（活绑定读、setter 写），跨域函数经 deps 递入
   （后建域先给转发、调用时现取，与拆分前同一闭包里函数声明提升同义）。 */
import { REG, setChatREG, el, cap, num, $, contractTexts, setContractsReady, setTokenOf, setRedactOf, setTextUtilReady } from './state.js';

export function createChatPage(deps) {
  const {
    save, note,
  } = deps;

  /* ---------- 这一页 / 脚下那一页 ---------- */
  /* 「供应商类型」的名字与顺序读 ui-pure.js 的 provKindZh / provKinds 一份（2026-10-15）：
     以前这一族有四处 —— 这里一张表 + 一份手抄的键序、设置页同样两份。 */
  /* 提示词里指代当前页：名字只有一份，在 web/core/routes.js（侧栏与路由读的也是那张表）。 */
  const pageZh = () => {
    const f = page();
    const hit = window.WB_ROUTES && window.WB_ROUTES.byFile && window.WB_ROUTES.byFile[f];
    return (hit && (hit.aiLabel || hit.label)) || f;
  };
  /* 左栏只有一个「工作台」入口，跳过去时按类型带上 ?t=（video / image / audio） */
  function page() {
    const h = String(location.hash || '').replace(/^#\/?/, '').split('?')[0];
    if (h) return /\.[a-z]+$/i.test(h) ? h : h + '.html';
    return String(location.pathname || '').replace(/^.*\//, '') || 'director.html';
  }
  /* 页面注册在这份 window 上的只读快照（那种「状态关在页面闭包里」的页面） */
  function hostCtx() {
    try {
      const fn = window.__acPageCtx;
      if (typeof fn !== 'function') return null;
      return fn();
    } catch (e) { return '页面快照失败：' + cap(errText(e), 160); }
  }
  /* 左栏导航项只从 DOM 现取，不在这里抄一份页面清单 */
  function navItems() {
    try {
      return [...document.querySelectorAll('.sidebar nav a[data-page]')].map(a => ({
        page: a.getAttribute('data-page'),
        label: ((a.querySelector('.lb') || {}).textContent || a.textContent || '').trim(),
        active: a.classList.contains('active'),
      }));
    } catch (e) { return []; }
  }

  async function reg() {
    if (REG && REG.providers && REG.providers.length) return REG;
    try { setChatREG(await Api.registry()); }
    catch (e) { throw new Error('本地代理没响应（' + errText(e) + '）—— 先确认 node proxy.js 在跑'); }
    return REG;
  }
  async function caps(r) {
    if (window.Capabilities) { try { await Capabilities.load(r); } catch (e) { /* 拉不到就用 registry 兜底声明 */ } }
  }
  /* 「这家能不能用」= 本机填了密钥，或服务端 .env 配了（envHas 内部 60 秒缓存） */
  async function usableMap(r) {
    const out = {};
    for (const p of (r.providers || [])) out[Api.keyId(p)] = !!(Api.key(p) || (await TextAI.envHas(p)));
    return out;
  }
  /* 一家平台在界面上是什么处境，三件事都不在注册表里，只能现问：
     ① 内置还是你在设置页自己加的（`prov.custom`，代理合并时打的标）；
     ② 你有没有把它「停用」（sk_off_<kid>，存在本机、只在本机生效，页面的下拉都按它过滤）；
     ③ 添加失败被丢掉的那些（/registry 的 custom.dropped —— 否则「我明明加了，助手却说没有这家」没法解释）。
     不报 ②：助手会说「这家可用」而页面下拉里根本没有它，两边各讲一套。 */
  function provFlags(r) {
    return {
      off: p => !!(window.Api && Api.isOff && Api.isOff(p)),
      src: p => (p.custom ? '自定义（照 ' + (p.customShapeName || p.customShape || '?') + ' 的接口形状）' : '内置'),
      /* 被丢掉的条目按 id 查（一家最多一条） */
      dropped: id => ((r.custom && r.custom.dropped) || []).filter(x => x && x.id === id)[0],
      notice: (r.custom && r.custom.reason) || '',
    };
  }
  /* 拿数据层（`window.Chars`）收一个口：boot-assistant 在空闲时把 chars.js
     补进外壳这一份文档，助手与页面同文档，直接读 window.Chars；
     读不到时调用方退到 `Store.read(...)` 裸读（判据退化但照常返回，见 charRows）。 */
  const DRA = () => {
    try { if (window.Chars) return window.Chars; } catch (e) {}
    return null;
  };
  /* 「数据层那一层在不在」—— 素材库的读写动作要靠它（`newForm` / `commitForm` / `save` / `remove`），
     只有 Store 那点裸读是干不了这些的。答案是「不在」时要说清为什么，而不是照旧执行一半。 */
  const needDRA = () => {
    const D = DRA();
    if (D && D.Lib && D.Lib.save) return D;
    throw new Error('现在不在内容页里（助手挂在应用外壳上），拿不到素材库那一层。'
      + '切到「素材库」那一页再问我一次就行 —— 那一页开着的时候我能直接读写真实数据');
  };
  const charRows = () => { const D = DRA(); return D ? D.Lib.list() : (Store.read('char_lib', []) || []); };

  function usageStat(days) {
    const arr = (window.TextAI && TextAI.readUsageLog()) || [];
    const span = num(days, 7);
    const cut = Date.now() - span * 864e5;
    const win = arr.filter(x => x && Number(x.at) >= cut);
    const sum = k => win.reduce((a, x) => a + (Number(x[k]) || 0), 0);
    const by = {};
    win.forEach(x => {
      const k = (x.prov || '?') + '/' + (x.model || '?');
      const b = by[k] || (by[k] = { 次数: 0, 输入tokens: 0, 输出tokens: 0 });
      b.次数++; b.输入tokens += Number(x.pt) || 0; b.输出tokens += Number(x.ct) || 0;
    });
    return { 总记录: arr.length, 窗口天: span, 窗口内次数: win.length, 输入tokens: sum('pt'), 输出tokens: sum('ct'), 按型号: by };
  }

  /* 界面上当前选中的下拉：扫脚下那页的 DOM，不用页面配合。 */
  function domPicks() {
    const out = [];
    let list = [];
    try { list = [...document.querySelectorAll('select[id]')]; } catch (e) { return out; }
    list.forEach(s => {
      /* 判可见要看包着它的那一层：Dropdowns 把原生 select 藏进 .dd 里当数据源（它自己永远不可见） */
      const probe = s.closest('.dd') || s;
      if (probe.offsetParent === null || s.closest('[hidden]')) return;
      const opts = [...(s.selectedOptions || [])];
      if (!opts.length) return;
      const lb = (s.labels && s.labels.length) ? s.labels[0]
        : (s.closest('label') || (s.parentElement && s.parentElement.querySelector('label')) || null);
      const name = String((lb && lb.textContent) || s.id).replace(/\s+/g, ' ').trim().slice(0, 18);
      const val = opts.map(o => String(o.textContent || o.value).trim()).join('、');
      out.push(name + ' = ' + val.slice(0, 46));
    });
    return out.slice(0, 16);
  }

  /* 联网搜索按需加载：shell 不常驻 web/domain/search.js，三张生成页由 needs 先补齐，
     其余场合（收藏 / 用量 / 资产库 / 已加载完才弹出的助手）谁先用谁补。 */
  async function ensureSearchMod() {
    if (window.Search) return window.Search;
    if (typeof window.__spaLoadScript !== 'function') throw new Error('这一层没有按需加载器，联网搜索用不了');
    await window.__spaLoadScript('web/domain/search.js', () => window.Search);
    if (!window.Search) throw new Error('联网搜索模块没有就绪');
    return window.Search;
  }
  /* 来源编号跟着这一轮走（不是每次搜索各自从 1 数）：一轮里搜两次时，模型照
     「来源编号」引用就不会两个 [来源 1] 指到不同的网页。卡片只画这一份。 */
  function noteSource(turn, src) {
    if (!turn || !src) return 0;
    const url = String(src.url || '').trim();
    if (!/^https?:\/\//i.test(url)) return 0;
    if (!Array.isArray(turn.sources)) turn.sources = [];
    const hit = turn.sources.find(x => x && x.url === url);
    if (hit) return hit.n;
    if (turn.sources.length >= 20) return 0;
    const n = turn.sources.length + 1;
    turn.sources.push({ n, title: cap(String(src.title || url), 200), url, domain: String(src.domain || '') });
    return n;
  }
  function searchFail(e) {
    const kind = (e && (e.kind || (e.data && e.data.kind))) || '';
    const msg = errText(e);
    const head = {
      disabled: '联网搜索没有启用（设置 → 联网搜索，打开开关并配一个渠道）',
      'not-configured': '还没有可用的搜索密钥（设置 → 联网搜索）',
      timeout: '搜索超时',
      network: '网络失败',
      upstream: '上游拒绝了这次搜索',
      'bad-request': '参数不对',
    }[kind] || '搜索失败';
    return { 错误: head + (msg && msg !== head ? '：' + cap(msg, 300) : ''), kind: kind || 'unknown' };
  }

  /* ============================================================================
     UI 原语：填输入框 / 点按钮 / 读当前页状态
     ----------------------------------------------------------------------------
     为什么要有这三样：助手原来只能**读数据**与**提交生成任务**，
     而这个项目里绝大多数功能（加一段、选类型、挑素材、开某张卡、翻到下一集）
     都是「操作页面上的一个控件」，没有对应的动作 —— 于是助手能回答「怎么做」却做不了，
     用户问一句就得自己去点。这三样把它能做的事从「13 个查询 + 1 个写」扩到「整个项目」。
     为什么敢让模型点按钮：① **一切都先在卡片上列清单**，用户点「执行」才真做（与 generate / set_setting 同一道闸）；
     ② 危险动作另有 `RISKY` 名单，命中就要求用户**再确认一次**（花钱 / 删数据 / 覆盖）；
     ③ 定位靠**界面上看得见的文字**（按钮文案 / title / aria-label / label），
        不靠猜 class 或 id —— 看得见的文字正是用户自己找那个按钮时用的东西。
     ========================================================================== */
  /* 「看得见的文字」—— 取一个控件叫什么。这是定位的**唯一**依据。
     读的是节点上用户能看见/ 读屏能念出来的那几处（title / aria-label / 旁边的 label），
     顺序按用户实际会念的那几处排。文本按钮与 placeholder 都在内 —— 一个输入框
     旁边的 label 就是用户会说的那个名字。 */
  function labelOf(el) {
    if (!el) return '';
    const bits = [];
    const t = (el.tagName || '').toLowerCase();
    if (t !== 'input' && t !== 'textarea' && t !== 'select') {
      const own = Array.from(el.childNodes).filter(n => n.nodeType === 3)
        .map(n => String(n.textContent || '').trim()).join(' ').trim();
      if (own) bits.push(own);
    }
    for (const a of ['title', 'aria-label', 'placeholder', 'data-label', 'name']) {
      const v = el.getAttribute && el.getAttribute(a);
      if (v && String(v).trim()) bits.push(String(v).trim());
    }
    /* 输入框 / 下拉的名字在它旁边的 label 上（for=id 或包着它）*/
    const box = el.closest && el.closest('label');
    if (box) { const s = String(box.textContent || '').replace(el.textContent || '', '').trim(); if (s) bits.push(s); }
    const fid = el.id && Array.from((el.ownerDocument || document).querySelectorAll('label[for]'))
      .find(l => l.getAttribute('for') === el.id);
    if (fid) { const s = String(fid.textContent || '').trim(); if (s) bits.push(s); }
    return bits.join(' · ').replace(/\s+/g, ' ').trim();
  }
  /* 在「脚下这一页」里找控件。
     `within` 可以是页面上某个容器的可见文字（先找到那个容器，再在它里面找）——
     同一个文案在一页里出现多次时（九个侧栏项都叫「设置」之类），这是唯一的区分办法。
     找不到就**如实说找不到并把候选列出来**，绝不猜一个相近的（点错按钮比点不到更糟）。 */
  /* 「**不是给助手点的**」—— 助手自己那一层（抽屉）与外壳侧栏。
     助手要操作的是**内容页**上的控件；让它点到自己的「新建会话 / 历史会话 / 收起」是笑话，
     让它点到侧栏的「设置 / 资产库」也不对（那是导航，用 go 那条路更稳，而且 `go` 只跳内容页）。
     判据只此一处 —— findUI 与 uiInventory 都过滤它，两处各判一次就会漏。 */
  function notForAi(el) {
    return !!(el.closest && el.closest('#acPanel,#acBall,.sidebar,.sb-bal-card'));
  }
  function findUI(q, kind, within) {
    const sel = kind === 'input' ? 'input:not([type=hidden]),textarea,select'
      : kind === 'button' ? 'button,[role=button],a.btn,.ui-linkbtn,.tool,.ghost,.pri,.seg button,label.ck'
        : '*';
    /* 文档就是当前这一份（助手与页面同文档，常驻页面池）：侧栏、抽屉与
       当前页控件都在里面，notForAi 负责把助手自己与外壳那一层滤掉。 */
    const doc = document;
    let root = doc;
    if (within) {
      const hosts = Array.from(doc.querySelectorAll('div,section,form,fieldset,tr,li'))
        .filter(el => String(el.textContent || '').trim().length < 4000);
      const hit = hosts.filter(el => String(labelOf(el) || '').indexOf(within) >= 0
        || String(el.textContent || '').trim().indexOf(within) >= 0)
        .sort((a, b) => (a.textContent || '').length - (b.textContent || '').length)[0];
      if (hit) root = hit;
    }
    const want = String(q || '').trim();
    const all = Array.from(root.querySelectorAll(sel)).filter(el => {
      if (!el.offsetParent && el.tagName !== 'BODY') return false;        // 藏起来的不给点
      if (el.disabled) return false;
      if (notForAi(el)) return false;                                     // 助手自己与外壳不给点
      return true;
    });
    const score = el => {
      const lb = labelOf(el);
      if (!lb) return -1;
      if (lb === want) return 1000;
      /* 「按钮：拍这一段」被问成「拍这一段」要能中；而「开始」不该因为按钮叫
         「开始拍第 3 段」就当成同一个 —— 那是两件事（一个是开始拆剧本，一个是开拍）。
         所以：整串包含给的分按**贴合度**排（差得越少分越高），
         而且只有当「找的那串」是按钮文字的**开头**时才给高分（用户念的就是头那几个字）。 */
      const at = lb.indexOf(want);
      if (at >= 0) {
        const head = at === 0 ? 200 : 0;
        const tight = Math.max(0, 200 - Math.min(180, (lb.length - want.length) * 6));
        const wordEdge = /[\s·、，,]/.test(lb.charAt(at - 1) || ' ') ? 40 : 0;
        return head + tight + wordEdge;
      }
      if (want.indexOf(lb) >= 0 && lb.length >= 3) return 60;   // 按钮更短、问得更长
      return -1;
    };
    /* 同分时取**文字最短**的那个：页面上「重拍」与「重拍这一段的全部台词」都有时，
       用户说的「重拍」指的是前者 —— 取长的那个等于替他点了一颗更大的按钮。 */
    const scored = all.map(el => ({ el, s: score(el), n: labelOf(el).length }))
      .filter(x => x.s >= 0)
      .sort((a, b) => (b.s - a.s) || (a.n - b.n));
    return { hit: scored.length ? scored[0].el : null, all, scored, root };
  }
  /* 可点的控件清单 —— `page_state` 查询用它。**只列看得见的、没藏的**，
     免得清单长到几百行把上下文塞满；超过上限就按区块截断并说明。 */
  function uiInventory(kind, limit) {
    const sel = kind === 'input' ? 'input:not([type=hidden]),textarea,select' : 'button,[role=button],a.btn,.ui-linkbtn';
    const out = [];
    const doc = document;
    Array.from(doc.querySelectorAll(sel)).forEach(el => {
      if (!el.offsetParent) return;
      if (el.disabled) return;
      if (notForAi(el)) return;
      const lb = labelOf(el);
      if (!lb) return;
      const t = (el.tagName || '').toLowerCase();
      out.push({ 名字: cap(lb, 40), 类型: t === 'button' || t === 'a' ? '按钮' : (t === 'select' ? '下拉' : (t === 'textarea' ? '多行输入框' : '输入框')),
        位置: cap(zoneOf(el), 24), 当前: t === 'select' || t === 'input' ? String(el.value || '').slice(0, 60) : '' });
    });
    const n = limit || 120;
    return { 共: out.length, 列出: out.slice(0, n), 说明: out.length > n ? ('这一页一共 ' + out.length + ' 个可操作的控件，这里只列了前 ' + n + ' 个；'
      + '要的控件不在里面就换一个更具体的名字，或先翻到它所在的那一块') : '' };
  }
  /* 控件在页面的哪一块 —— 用最近的带标题的容器（panel-head / 卡片标题 / 段条），
     这样清单里同一段有五个按钮时，用户与助手都说得清「是哪一个」。 */
  function zoneOf(el) {
    const z = el.closest && el.closest('[data-zone],.panel-head,.pf-head,.ui-note,.dr-seg,.card,.cardhead,.seg,.hd,.head,section,fieldset');
    if (z) {
      const nm = (z.getAttribute && (z.getAttribute('data-zone') || z.getAttribute('data-title')))
        || String(z.querySelector && (z.querySelector('b,h3,h4,label,.hd-t,.cardhead b') || {}).textContent || '').trim();
      if (nm) return nm;
    }
    return document.title || '本页';
  }

  /* 机器契约正文只有 contracts.js 一份（Skill 只补充怎么写，输出格式不许被它改掉）。
     compose 是同步的，所以这里先把那句正文取进内存。 */
  try {
    setContractsReady(import('/web/domain/text-ai/contracts.js').then(m => {
      for (const k of m.contractKeys()) contractTexts[k] = m.contractFor(k);
      return contractTexts;
    }).catch(() => ({})));
  } catch (e) { setContractsReady(Promise.resolve({})); }
  /* 查询结果的预算按 tokens 算，不按字数：同一段中文与英文在模型那边的占用差四倍，
     按字符数兜不住真正的溢出（text-util.js 的 estimateTokens 是那份唯一估算）。
     发给模型之前也由同一个模块抹掉密钥形状的串。 */
  try {
    setTextUtilReady(import('/web/domain/chat/text-util.js').then(m => {
      if (m && typeof m.estimateTokens === 'function') setTokenOf(m.estimateTokens);
      if (m && typeof m.redactSecrets === 'function') setRedactOf(m.redactSecrets);
      return m;
    }).catch(() => null));
  } catch (e) { setTextUtilReady(Promise.resolve(null)); }

  /* 「这个动作危险吗」—— 命中就要求用户**在卡片上再确认一次**。
     这不是猜：名单里点名的都是**真的会花钱或真的丢本机数据**的动作
     （生成类花真钱、删除类丢数据、导出/另存会往磁盘写、恢复默认会覆盖设置）。
     刻意**不含**「上传」「打开」「保存」「提交」这类中性的词 ——
     「上传剧本文件」只是打开一个文件选择器、「保存设置」只是写一条偏好，
     把它们算成危险会让这一层天天弹二次确认，用户很快就一路点过去，闸就白设了。
     宁可漏判（漏判还有「用户点执行」那道主闸），不要误判（误判只是让闸失效）。 */
  const RISKY = /(删除|删掉|删了|清空|丢弃|移除|重置|恢复默认|清掉|开始拍|就拍|重拍|再拍|再来|生成|出图|出整集|导出全部|导出成片|发布|另存|覆盖)/;
  function riskyOf(name) {
    const s = String(name || '');
    const m = RISKY.exec(s);
    return m ? m[1] : '';
  }

  /* 页面快照给模型看的是一段**合法 JSON**：以前直接 `cap(JSON.stringify(pc),1600)`，
     截在对象中间会得到一个坏掉的 JSON，模型只能猜。这里按字段递归收窄（字符串 120 / 数组 6 条），
     仍然超长就从低优先级字段开始丢，并在 `_省略` 里报数 —— 丢的是字段，不是 JSON 结构。 */
  function compactCtx(pc) {
    const cutS = (s, n) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };
    const val = (v, d) => {
      if (typeof v === 'string') return cutS(v, d ? 80 : 120);
      if (Array.isArray(v)) {
        const a = v.slice(0, 6).map(x => val(x, (d || 0) + 1));
        if (v.length > 6) a.push('…共 ' + v.length + ' 条');
        return a;
      }
      if (v && typeof v === 'object') {
        const o = {};
        Object.keys(v).slice(0, 16).forEach(k => { o[k] = val(v[k], (d || 0) + 1); });
        return o;
      }
      return v;
    };
    const raw = (pc && typeof pc === 'object') ? pc : {};
    const PRI = ['页面', '项目', '场景', '当前镜头', '镜头id', '选用', '成片', '候选', '焦点', '字幕', '标记', '可撤销', '可重做'];
    const o = {};
    PRI.forEach(k => { if (raw[k] !== undefined && raw[k] !== '') o[k] = val(raw[k], 0); });
    Object.keys(raw).forEach(k => { if (o[k] === undefined && raw[k] !== '' && raw[k] != null) o[k] = val(raw[k], 0); });
    let s = JSON.stringify(o);
    const keys = Object.keys(o);
    while (s.length > 1500 && keys.length > 3) {
      const k = keys.pop();
      delete o[k];
      o._省略 = (Number(o._省略) || 0) + 1;
      s = JSON.stringify(o);
    }
    return s;
  }


  return {
    page, hostCtx, navItems, reg, caps, usableMap, provFlags, DRA, needDRA, charRows, usageStat, domPicks, ensureSearchMod, noteSource, searchFail, labelOf, notForAi, findUI, uiInventory, zoneOf, RISKY, riskyOf, compactCtx, pageZh,
  };
}
