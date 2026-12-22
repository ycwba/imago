/* 外壳启动前的最小引导：解析主题（深浅 + 配色）与「我在外壳里」旗标。
   单独成文件是为了严格 CSP（script-src 'self' 不允许内联脚本）。

   主题是两根轴：
     · data-theme   只放**解析后**的 light / dark（永远不写 system）—— 样式按它取色；
     · data-palette 放配色名（ocean 缺省）。
   偏好（dir_theme / dir_palette）只在这里读；「跟随系统」= 听 matchMedia 的档位变化。
   这段必须先于样式表执行（shell.html 里它排在 <link> 之前），否则会先闪一帧浅色。 */
(function () {
  'use strict';
  var MODES = ['light', 'dark', 'system'];
  var PALETTES = ['ocean', 'teal', 'berry', 'amber'];
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  /* 存储不可用（隐私模式）就当没设过 —— 偏好坏了退回缺省，不抛。 */
  function readPref(k) {
    try { return localStorage.getItem(k) || ''; } catch (e) { return ''; }
  }

  /* 偏好里的档位：没设过 / 坏值都按缺省档算 —— 缺省是「跟随系统」（三档早已存在，只改默认值），
     所以空串也要跟着系统档走；matchMedia 变化那一处用的是同一份判定。 */
  function prefMode() {
    var mode = readPref('dir_theme');
    return MODES.indexOf(mode) < 0 ? 'system' : mode;
  }

  /* 把两根轴的偏好解析成 DOM 上的两个属性 —— 全站唯一一处。
     别处（侧栏那三档、设置页改动、助手改设置）都只调 window.__themeApply，
     不再自己写 dataset.theme：那会绕过「system 要先解析」这一步。 */
  function resolveTheme() {
    var root = document.documentElement;
    var mode = prefMode();
    var next = mode === 'system' ? (mq && mq.matches ? 'dark' : 'light') : mode;
    /* 切档那一帧禁过渡：否则带 transition 的元素慢慢变色、没写的瞬间跳，整屏波浪式换色。 */
    if (root.dataset.theme && root.dataset.theme !== next) {
      root.classList.add('theme-switching');
      requestAnimationFrame(function () { requestAnimationFrame(function () { root.classList.remove('theme-switching'); }); });
    }
    root.dataset.theme = next;
    /* 冷启动首帧背景：tokens.css 到达前变量未定义，先按解析结果铺底，深色不闪白。 */
    root.style.background = next === 'dark' ? 'rgb(8, 9, 10)' : 'rgb(247, 247, 248)';
    var pal = readPref('dir_palette');
    root.dataset.palette = PALETTES.indexOf(pal) >= 0 ? pal : 'ocean';
    try { if (window.__sbThemePaint) window.__sbThemePaint(); } catch (e) {
      /* 侧栏还没装上（或画失败）：档位高亮停在旧格不影响配色，下一次解析会再画。 */
    }
    try { document.dispatchEvent(new CustomEvent('sb:theme-applied')); } catch (e) {
      /* 极老的浏览器没有 CustomEvent：设置页那两格高亮退化成下次进页时正确。 */
    }
  }
  window.__themeApply = resolveTheme;

  /* 跟随系统：只有偏好是 system 时才跟；系统档变了立刻重解析。
     偏好已经钉成 light / dark 的不受系统影响。 */
  if (mq && mq.addEventListener) {
    mq.addEventListener('change', function () {
      if (prefMode() === 'system') resolveTheme();
    });
  }

  /* 跨标签同步：另一窗口改了主题/配色，本窗口跟上（storage 事件只在别的标签触发）。 */
  window.addEventListener('storage', function (e) {
    if (!e.key || e.key === 'dir_theme' || e.key === 'dir_palette') resolveTheme();
  });

  resolveTheme();
  window.__SB_SHELL = true;
})();
