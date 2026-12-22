/* 工作台公共任务层 · 产物保存/批量下载与生成就绪/取消，门面装配。 */
export function createWbActions() {
  return {
    /* ---------- 产物取回与保存（统一先判 HTTP 状态，不再把错误页存成成品） ---------- */
    blob(url, opts) { return window.Net.blob(url, { timeout: 180000, ...(opts || {}) }); },

    /* 下载：**一律走浏览器默认方式**（Net.save = createObjectURL + <a download>，存哪由浏览器/系统决定）。
       本项目不再有「下载位置 / 另存为」这一层：没有 File System Access 的目录句柄、
       没有 showSaveFilePicker、页面也不准自己再写一份下载落点 —— 全站只有 Net.save 这一份实现。 */
    async save(url, name) {
      const b = await this.blob(url);
      window.Net.save(b, name);
      return { ok: true };
    },

    /* 批量下载：资产库 / 工作台共用这一份（逐条下载 + 进度 + 成功/失败数）。
       items: [{ url, name }]（也认 { dl } / { src } 两个别名 —— 任务条目的地址就叫这两个）。
       nameOf: 可选，自己给文件名（不传就用条目上的 name，再不传就叫 download）。 */
    async downloadList(items, nameOf) {
      const list = (items || []).filter(x => x && (x.url || x.dl || x.src));
      if (!list.length) { window.Toast.warn('选中的条目里没有可下载的产物'); return { ok: 0, fail: 0 }; }
      const go = await window.Confirm.ask({
        title: '批量下载', body: '下载选中的 ' + list.length + ' 个产物？',
        okLabel: '开始下载', cancelLabel: '取消',
      });
      if (!go) return { ok: 0, fail: 0, canceled: true };
      let ok = 0, fail = 0;
      /* 逐条下载以前一个字不显示：三四十个文件要跑一两分钟，看上去就是「点了没反应」。
         进度只走 Toast.progress（全站这一处进度提示的实现）。 */
      const prog = window.Toast.progress('正在下载 0/' + list.length + '…');
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        const name = (nameOf ? nameOf(a) : '') || a.name || 'download';
        prog.set('正在下载 ' + (i + 1) + '/' + list.length + '：' + name);
        try { await this.save(a.url || a.dl || a.src, name); ok++; }
        catch (e) { fail++; console.warn('[Wb] 下载失败', a, e); }
      }
      prog.done(fail ? ('下载完成：成功 ' + ok + ' 个，失败 ' + fail + ' 个')
        : ('已下载 ' + ok + ' 个文件'), fail ? 9000 : 3200);
      return { ok, fail };
    },

    /* ---------- 统一「生成按钮就绪状态」（三个工作台共用一份，别各写一套）----------
       这里把两件事分开：
       ① 按钮禁用 + title（悬停能看到原因）始终生效 —— 这是「拦住别提交」；
       ② 按钮下方那行说明文案**不在首屏显示**：空输入框是正常初始态，不是用户做错了，
          一打开页面就顶着「请输入提示词」等于拿一句警示色刷屏。
       只有用户在输入区真改过内容 / 动过参数（input、change）之后，卡住的原因才显示出来；
       之后它跟着实时变化，改对了自行消失。 */
    ready(o) {
      const el = x => (typeof x === 'string' ? (document.getElementById(x) || document.querySelector(x)) : x);
      const btn = el(o.btn);
      if (!btn) return;
      btn.__rdOpt = o;                                   // 每次都记下最新的 reason / tip
      if (!btn.__rdBound) {
        btn.__rdBound = true;
        btn.__rdRun = () => {
          const c = btn.__rdOpt || {};
          const why = (c.reason && c.reason()) || '';
          btn.disabled = !!why;
          btn.title = why || '';
          const tip = el(c.tip);
          if (tip) {
            tip.textContent = why;
            // 默认隐藏写在 ui.css（#goWhy{display:none}），所以这里要显式给 block，不能置空
            tip.style.display = (why && btn.__rdTouched) ? 'block' : 'none';
          }
        };
        const scope = el(o.scope) || document;
        const touch = () => { btn.__rdTouched = true; btn.__rdRun(); };
        scope.addEventListener('input', touch, true);
        scope.addEventListener('change', touch, true);
      }
      btn.__rdRun();
    },

    /* ---------- 统一「取消失败要说出来」的调用 ---------- */
    async cancelTask(prov, id) {
      /* 平台对象必须由调用方给准：这里不再回退到某一家平台 —— 任务号在别家平台上可能是另一条（还扣着钱的）任务，
         猜错家等于取消别人的任务。 */
      const p = prov || null;
      if (!p) throw new Error('不知道这条任务属于哪个平台，先刷新列表再取消');
      if (!window.Api.canCancel(p)) throw new Error(window.Wb.cancelWhyNot(p));
      await window.Api.cancel(p, id);
    },
    /* 「这一家取不取消」那句话只在这里写一份：卡片上那颗压暗按钮的 title 与点下去的报错都用它。
       说清后果（任务会跑完、可能计费）而不是只说「不支持」，否则用户会以为按钮坏了。 */
    cancelWhyNot(prov) {
      const n = prov && (prov.displayName || prov.name || prov.id) || '这个平台';
      return n + ' 不支持取消：任务还是会跑完并计费。';
    },
  };
}
