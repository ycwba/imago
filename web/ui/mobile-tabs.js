/* 手机（≤760px）上多栏页面的「底部切换条」。
   导演台三栏（分镜 / 画面 / 编辑）、工作台两栏（生成 / 结果）在手机上上下堆起来要滚很久才找到下一栏，
   这里给它们各挂一条底部切换条：一次只显示一栏，切换条点哪栏显示哪栏。
   只做两件事：往页面根节点里塞一条 .m-tabs、在 .layout 上写 data-mtab；显示 / 隐藏全在 vercel.css 6m。
   桌面宽度下切换条与 data-mtab 都不起作用（CSS 只在 760 以下认它们）。 */
(function () {
  if (window.self !== window.top) return;
  const PAGES = [
    { root: '.director-page', tabs: [['col-left', '分镜', 'film'], ['col-mid', '画面', 'image'], ['col-right', '编辑', 'pencil']],
      /* 点了左栏的某一镜 → 自动切到「画面」 */
      jump: [['.shot-item', 'col-mid']] },
    { root: '.studio-page', tabs: [['col-left', '生成', 'sparkles'], ['col-right', '结果', 'layers']], jump: [] },
  ];
  const tabIcon = n => (window.icon ? window.icon(n, 18) || '' : '');
  const KEY = 'm_tab_';

  function mount(cfg) {
    const root = document.querySelector(cfg.root);
    if (!root) return;
    const layout = root.querySelector('.layout');
    if (!layout || layout.dataset.mtabBound === '1') return;
    layout.dataset.mtabBound = '1';
    const saved = (window.LS && window.LS.get(KEY + cfg.root)) || cfg.tabs[0][0];
    const bar = document.createElement('nav');
    bar.className = 'm-tabs';
    bar.setAttribute('role', 'tablist');
    bar.setAttribute('aria-label', '切换栏目');
    bar.innerHTML = cfg.tabs.map(([k, label, icon]) =>
      '<button type="button" role="tab" data-mt="' + k + '"><span class="m-tabs-ic">' + tabIcon(icon) + '</span><span>' + label + '</span></button>').join('');
    const setTab = k => {
      if (!cfg.tabs.some(t => t[0] === k)) k = cfg.tabs[0][0];
      layout.dataset.mtab = k;
      bar.querySelectorAll('button').forEach(b => {
        const on = b.dataset.mt === k;
        b.classList.toggle('on', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      try { if (window.LS) window.LS.set(KEY + cfg.root, k); } catch (e) { /* 隐私模式禁存时保留本次选择 */ }
    };
    bar.addEventListener('click', e => {
      const b = e.target.closest('button[data-mt]');
      if (!b) return;
      setTab(b.dataset.mt);
      try { const col = layout.querySelector('.' + b.dataset.mt); if (col) col.scrollTop = 0; } catch (e2) { /* 栏目可能已随切页卸载，滚动失败不影响切换 */ }
      root.scrollTop = 0;
    });
    (cfg.jump || []).forEach(([sel, k]) => {
      layout.addEventListener('click', e => {
        if (!window.matchMedia('(max-width: 760px)').matches) return;
        const hit = e.target.closest(sel);
        /* 点的是镜头行里的按钮 / 输入框（改名、删除）就不跳 */
        if (!hit || e.target.closest('button, input, textarea, [contenteditable]')) return;
        setTimeout(() => setTab(k), 0);
      });
    });
    root.appendChild(bar);
    /* 图标表可能晚于这里就绪：空的补画一次 */
    requestAnimationFrame(() => bar.querySelectorAll('.m-tabs-ic').forEach((s, i) => {
      if (!s.firstChild) s.innerHTML = tabIcon(cfg.tabs[i][2]);
    }));
    setTab(saved);
  }

  const scan = () => PAGES.forEach(mount);
  document.documentElement.dataset.mobileTabs = '1';
  const start = () => {
    scan();
    /* 页面是按需挂载的（KeepAlive）：盯着 #app，新页面挂上来就补一条。
       只看「有没有新页面根节点进来」才 scan —— 之前页面内任何重画（导演台每拖一下、
       列表翻页都整块 innerHTML）都会触发 MO → scan() 遍历所有页签名，白做一遍。
       KeepAlive 的页面是整棵子树一次性插进来的，新增节点里一定能找到 .director-page
       或 .studio-page；找不到就说明这次变动只是页面内部，无需 scan。 */
    const app = document.getElementById('app') || document.body;
    const PAGE_SEL = PAGES.map(p => p.root).join(',');
    let t = 0;
    new MutationObserver(ms => {
      let fresh = false;
      for (const m of ms) {
        if (!m.addedNodes || !m.addedNodes.length) continue;
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          if ((node.matches && node.matches(PAGE_SEL)) || node.querySelector(PAGE_SEL)) { fresh = true; break; }
        }
        if (fresh) break;
      }
      if (!fresh) return;
      if (!t) t = requestAnimationFrame(() => { t = 0; scan(); });
    }).observe(app, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
