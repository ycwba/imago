/* 助手工具目录 · 素材库与调整动作，门面装配见 ../chat-tools.js。 */
export function createChatToolsActsChar(S) {
  const { DRA, needDRA, reg } = S;
  function pageRows() {
    const t = window.PAGE_TARGETS;
    return (t && t.rows) || [];
  }
  /* 素材库那张设置表在 chars.js 里。外壳层引了它；单页被直接打开时这一页多半没引，
     就现取一次 —— 否则同一个助手「从外壳进」和「直接开页面」两种情况下能改的清单不一样，
     用户在设置页看得见的开关，助手却回一句「不让改这一项」。 */
  let charsLib = null;
  async function charsSET() {
    if (window.Chars && window.Chars.SET) return window.Chars.SET;
    if (!charsLib) charsLib = new Promise(res => {
      const s = document.createElement('script');
      s.src = 'chars.js';
      s.onload = s.onerror = () => setTimeout(() => res((window.Chars && window.Chars.SET) || null), 0);
      document.head.appendChild(s);
    });
    return charsLib;
  }
  /* 能改的设置项白名单。密钥与自定义地址**故意不在里面**：
     sk_key_* 会把密钥写进对话记录（.data/ai_chat.json 跟着云同步出网），
     sk_base_* 容易造成「A 家密钥打到 B 家地址」那种必然失败的组合。 */
  async function writableKeys() {
    /* 静态那一档只由 ui.js 的 UI_PREFS.assistSpecs() 现拼（名 / 取值 / 说都在声明里，
       与设置页读同一张表）；分页 / 素材库设置 / 各家当前型号要等清单，
       声明里写着 assist:'page'|'chars'|'model' 才去取。声明缺失就交出空表 —— 助手宁可不改，也不猜。 */
    const up = window.UI_PREFS || {};
    const out = (typeof up.assistSpecs === 'function') ? Object.assign({}, up.assistSpecs()) : {};
    const dyn = g => typeof up.assistDynamic === 'function' && up.assistDynamic(g);
    if (dyn('page')) {
      const t = window.PAGE_TARGETS || { rows: [], modes: ['page', 'more'], size: { min: 1, max: 100 } };
      (t.rows || []).forEach(x => {
        out['page_mode_' + x.key] = { 名: x.name + ' · 列表模式', 取值: t.modes || ['page', 'more'], 说: 'page = 翻页，more = 加载更多' };
        out['page_size_' + x.key] = { 名: x.name + ' · 每页条数', 范围: t.size || { min: 1, max: 100 }, 说: '整数' };
      });
    }
    if (dyn('chars')) {
      /* 键名、默认值、取值全来自 chars.js 的 Chars.SET，这里照同一张表列出来。
         再抄一份键名就会出现「助手能改的」和「设置页有的」对不上。 */
      const DS = await charsSET();
      if (DS) Object.keys(DS).forEach(id => {
        const it = DS[id];
        if (it.kind === 'bool') out[it.key] = { 名: '素材库 · ' + it.label, 取值: ['1', '0'], 说: '1 = 开启，0 = 关掉' };
        else if (it.kind === 'num') out[it.key] = { 名: '素材库 · ' + it.label, 数值: true,
          /* 单位与「它管不了什么」都照声明走，不写死成某一项的单位。 */
          说: (it.unit ? '单位是' + it.unit + '，' : '') + '要大于 0。' + (it.hint || '') };
        else out[it.key] = { 名: '素材库 · ' + it.label, 取值: (it.options || []).map(x => x.id),
          说: (it.options || []).map(x => x.id + ' = ' + x.label).join('；') };
      });
    }
    if (dyn('model')) {
      /* 文字 AI 的默认型号按供应方各存一份，可以改；要先知道有哪些供应方，所以是异步 */
      try {
        const r = await reg();
        for (const p of TextAI.all(r)) {
          const kid = TextAI.keyId(p);
          out['sk_model_' + kid] = { 名: (p.name || p.id) + ' · 当前型号', 文本: true,
            说: '这一家当前用的型号。**只能填从它自己的 /models 拉回来的、或用户自己填的**；' +
                '填一个清单里没有的会在保存时被挡下。一个型号都还没取到时这里就是空的' };
        }
      } catch (e) { /* 代理没响应时至少有静态那几项 */ }
    }
    return out;
  }
  /* ---------- 素材库：新建/更新 与 删除 ---------- */
  const CHAR_KINDS = { actor: '角色', scene: '场景', prop: '道具' };
  /* ⚠ `charRefs`（「库里这一位被哪些短剧引用」）随拍短剧页删除一起去掉了 ——
     素材库现在是**就地编辑** char_lib 的唯一数据源，不再往任何一集里塞拷贝，
     所以删一条只影响它自己，没有「别处还留着旧的那份」这回事。 */
  function chkChar(a) {
    try { needDRA(); } catch (e) { return { err: e.message }; }
    if (!a || typeof a !== 'object') return { err: 'save_char 的参数要是一个 JSON 对象：{"name":"小雅","kind":"actor","look":"齐肩黑发"}' };
    const name = String(a.name || a.名字 || '').trim().slice(0, 20);
    if (!name) return { err: '要给 name（这条素材的名字）' };
    const kind = String(a.kind || a.类型 || 'actor').trim();
    if (!CHAR_KINDS[kind]) return { err: 'kind 只能是 actor（角色）/ scene（场景）/ prop（道具）' };
    const D = DRA();
    const same = (D.Lib.list() || []).find(x => x && x.name === name && D.libKindOf(x) === kind);
    const isUpdate = !!same;
    if (isUpdate && !a.replace) {
      return { err: '素材库里已经有「' + name + '」这条' + CHAR_KINDS[kind]
        + '了。要改它就带 "replace": true（直接覆盖，不合并）；只是想新建一条换个名字就行。' };
    }
    const look = String(a.look || a.外貌 || a.desc || a.描述 || '');
    const fields = [
      '类型：' + CHAR_KINDS[kind],
      '分组：' + (String(a.group || '').trim() || '（未分组）'),
      look ? (kind === 'scene' ? '描述：' : kind === 'prop' ? '外观：' : '外貌：') + look : (kind === 'scene' ? '描述：（空）' : '外貌：（空）'),
      a.bio ? '人设：' + a.bio : '',
      kind === 'scene' ? '时段：' + (String(a.time || '').trim() || '深夜（默认）') : '',
      '图片与音色：' + (isUpdate ? '保留原来那份' : '还没有（要在素材库页出图 / 定音色，那两件要花钱）'),
    ].filter(Boolean);
    return { 说明: (isUpdate ? '覆盖' : '新建') + '素材库里的「' + name + '」',
      人话: fields, 是更新: isUpdate,
      原: isUpdate ? { look: same.look || same.desc || '', group: same.group || '' } : null };
  }
  /* run 一律**自己重新跑一次 check**（与 runAdjust / runGenerate 同一约定：
     校验结果不靠「上一步存着」传进来 —— 那份状态在弹窗关掉、页面重画之后就没了）。 */
  async function runChar(a, _pin, m) {
    const chk = chkChar(a);
    if (chk.err) return { ok: false, text: chk.err };
    /* 「执行前不用我点确认」放开的是**提交前那一下点击**，不该顺手把「写素材库」也交出去：
       用户勾它是为了少点一次生成确认，而这一支会直接改本机库里的条目。
       自动档下再问一次（手动档卡片本身就是那一次确认）。`remove_char` 本来就有自己的第二次确认。 */
    if (m && m.auto) {
      const nm = String(a.name || a.名字 || '').trim();
      const ok = (window.Confirm && Confirm.ask)
        ? await Confirm.ask({
          title: '助手要写入素材库：' + nm,
          body: (chk.是更新 ? '覆盖已有的「' + nm + '」' : '新建一条「' + nm + '」')
            + '。设置里勾了「执行前不用确认」，但改素材库这一步仍单独问一次 —— 它会直接落盘。',
          okLabel: chk.是更新 ? '覆盖写入' : '写入',
        })
        : false;
      if (!ok) return { ok: false, text: '已取消（素材库没有改动）' };
    }
    const D = needDRA();
    /* 归一在这里做一遍（check 里做过一次是为了写卡片；run 里要再做是因为
       run 不该依赖「上一步算过什么」）。取值口子是同几个字段名，别自己另列一套。 */
    const src = a || {};
    const fields = {
      name: String(src.name || src.名字 || '').trim().slice(0, 20),
      kind: String(src.kind || src.类型 || 'actor').trim(),
      group: String(src.group || '').trim(),
      look: String(src.look || src.外貌 || src.desc || src.描述 || ''),
      bio: String(src.bio || src.人设 || ''),
      time: String(src.time || '').trim(),
    };
    /* 覆盖时留空 = **不**清掉原来那份（用户只想改外貌、没提分组，不该把分组也抹了）。 */
    if (!fields.look && chk.是更新) fields.look = (chk.原 && chk.原.look) || '';
    if (!fields.group && chk.是更新) fields.group = (chk.原 && chk.原.group) || '';
    const r = D.Lib.commitForm(fields, {});
    if (r && r.error) return { ok: false, text: '没存进去：' + r.error };
    const saved = r.item;
    try { if (window.__charsChanged) window.__charsChanged(); } catch (e) {}
    return { ok: true, text: (chk.是更新 ? '已更新' : '已存进素材库') + '：' + saved.name
      + '（' + (CHAR_KINDS[fields.kind] || '角色') + (saved.group ? ' · ' + saved.group : '') + '）。'
      + '图片与音色还是空的话，到素材库那一页勾选后点「补预览图」与「AI 定声音」' };
  }
  function chkRemoveChar(a) {
    try { needDRA(); } catch (e) { return { err: e.message }; }
    if (!a || typeof a !== 'object') return { err: 'remove_char 的参数要是一个 JSON 对象：{"name":"小雅"}' };
    const name = String(a.name || a.名字 || '').trim();
    if (!name) return { err: '要给 name（要删掉哪一条的名字）' };
    const kind = String(a.kind || a.类型 || '').trim();
    const D = DRA();
    const hit = (D.Lib.list() || []).filter(x => x && x.name === name && (!kind || D.libKindOf(x) === kind));
    if (!hit.length) return { err: '素材库里没有叫「' + name + '」' + (kind ? '这条' + (CHAR_KINDS[kind] || kind) : '') + '。先用 chars 查一下现有哪些。' };
    if (hit.length > 1) return { err: '有 ' + hit.length + ' 条都叫「' + name + '」（'
      + hit.map(x => CHAR_KINDS[D.libKindOf(x)] || '角色').join('、') + '）。加 kind 限一下要删哪一类。' };
    return { 说明: '从素材库删掉「' + name + '」',
      人话: ['类型：' + (CHAR_KINDS[D.libKindOf(hit[0])] || '角色'),
        '本机存的图片与音频文件不会被删（只是从素材库里摘掉这一条）',
        '导演台与工作台里正在用这一位的参考图会跟着失效',
        '删除不可撤销 —— 真的要删才点执行'],
      危险: true };
  }
  async function runRemoveChar(a) {
    const chk = chkRemoveChar(a);
    if (chk.err) return { ok: false, text: chk.err };
    /* 删除要**第二次**确认：它不可撤销，而且这一档用户是「让它顺手清掉一条」。 */
    if (window.Confirm && Confirm.ask) {
      const nm = String(a.name || a.名字 || '').trim();
      const ok = await Confirm.ask({
        title: '从素材库删掉「' + nm + '」？',
        body: '删除不可撤销。本机的图片音频文件不动，只是从素材库里摘掉这一条。',
        okLabel: '删掉', danger: true,
      });
      if (!ok) return { ok: false, text: '没有删（你取消了）' };
    }
    const D = needDRA();
    const nm2 = String(a.name || a.名字 || '').trim();
    const kind2 = String(a.kind || '').trim();
    const target = (D.Lib.list() || []).find(x => x && x.name === nm2 && (!kind2 || D.libKindOf(x) === kind2));
    if (!target) return { ok: false, text: '素材库里已经找不到「' + nm2 + '」了（可能刚被别人删了）' };
    const r = D.Lib.remove(target.id);
    if (r && r.ok === false) return { ok: false, text: '没能删掉：' + (r.why || r.error || '未知原因') };
    try { if (window.__charsChanged) window.__charsChanged(); } catch (e) {}
    return { ok: true, text: '已从素材库删掉「' + nm2 + '」。' };
  }
  async function adjustCheck(a) {
    if (!a || typeof a !== 'object') return { err: 'set_setting 的参数要是一个 JSON 对象：{"key":"dir_theme","value":"dark"}' };
    const key = String(a.key || a.键 || '').trim();
    if (!key) return { err: '要给 key（设置项的键名）' };
    if (/^sk_(key|base)_/i.test(key)) return { err: key + ' 不让助手改：密钥与自定义地址只能在设置页由你填（前者会跟着对话记录出网，后者容易造成跨家的密钥错配）' };
    const table = await writableKeys();
    const spec = table[key];
    if (!spec) return { err: '不让改这一项：' + key + '。能改的是：' + Object.keys(table).join(' / ') };
    const val = a.value === undefined || a.value === null ? '' : String(a.value).trim();
    if (!val && !spec.文本) return { err: key + ' 没给 value' };
    if (spec.取值 && !spec.取值.includes(val)) return { err: key + ' 只能取 ' + spec.取值.join(' / ') + '，给的是「' + val + '」' };
    if (spec.数值) {
      const n = Number(val);
      if (!Number.isFinite(n) || n <= 0) return { err: key + ' 要一个大于 0 的数字，给的是「' + val + '」' };
      return { 键: key, 名: spec.名, 值: String(n), 旧: window.LS.get(key) || '', 说: spec.说 };
    }
    if (spec.范围) {
      const n = Number(val);
      if (!Number.isFinite(n)) return { err: key + ' 要整数，给的是「' + val + '」' };
      if (n < spec.范围.min || n > spec.范围.max) return { err: key + ' 要在 ' + spec.范围.min + '–' + spec.范围.max + ' 之间' };
      return { 键: key, 名: spec.名, 值: String(Math.round(n)), 旧: window.LS.get(key) || '', 说: spec.说 };
    }
    return { 键: key, 名: spec.名, 值: val, 旧: window.LS.get(key) || '', 说: spec.说 };
  }
  async function runAdjust(a) {
    const chk = await adjustCheck(a);
    if (chk.err) throw new Error(chk.err);
    window.LS.set(chk.键, chk.值);
    /* 这几项改的是**当前窗口**的样子，只写键要等下次进页面才看不出来：
       主题两根轴（配色 / 日夜）的解析只有 shell-boot.js 的 __themeApply 一处、
       左栏重排只有 sidebar.js 挂出来的钩子，别在这里自己算。 */
    if (chk.键 === 'dir_theme' || chk.键 === 'dir_palette') {
      try { window.__themeApply && window.__themeApply(); } catch (e) {
        /* 外壳引导脚本没跑起来：主题停在上一档，键值已经写入。 */
      }
    }
    if (chk.键 === 'sb_open') { try { window.__sbApplyOpen && window.__sbApplyOpen(); } catch (e) {} }
    return { ok: true, text: '已改「' + chk.名 + '」：' + (chk.旧 || '（原来没设过）') + ' → ' + chk.值 + '\n' + chk.说
      + '\n这一项和设置页存的是同一份，设置页那边现在改完就自动落盘，切回去会读到新值。' };
  }

  return { pageRows, charsLib, charsSET, writableKeys, CHAR_KINDS, chkChar, runChar, chkRemoveChar, runRemoveChar, adjustCheck, runAdjust };
}
