/* 公共组件样例页：只做深浅色切换（页面 CSP 不允许行内脚本，所以单独一个文件）。 */
(function () {
  var html = document.documentElement;
  var btn = document.getElementById('galTheme');
  if (!btn) return;
  btn.addEventListener('click', function () {
    var dark = html.getAttribute('data-theme') === 'dark';
    html.setAttribute('data-theme', dark ? 'light' : 'dark');
  });
})();
