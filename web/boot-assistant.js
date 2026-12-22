/* 空闲时补上 AI 助手那一层（悬浮球 / 抽屉 / 任务看护），只在外壳加载一次。 */
(function () {
  'use strict';
  /* 助手关着就不下载那一份：chat.js 自己在装之前也判同一条键，
     但那道闸在文件里面 —— 关着的人依旧白下一次 389KB 并求值一遍。判据只有一条，
     就是 chat.js 的 K_OFF：默认开（键不在 = 开着），只有明确存了 '1' 才算关。
     这一项是本机这一扇窗口的事，不进 .data 镜像（`UI_PREFS` 的同步名单判它 false），所以直接读 localStorage。
     行为没有变：以前关着时也只是「下载了但 early return，球不画」，现在连下载都省了；
     在设置页把助手重新打开，两种写法都要刷新一次才出球。 */
  var chatOff = false;
  try { chatOff = localStorage.getItem('ai_chat_off') === '1'; } catch (e) { /* 无痕 / 禁存储时读不到偏好：当作没关，照常加载助手 */ }
  var files = ['web/ui/workbench.js', 'web/domain/chars.js', 'web/domain/export-formats.js'];
  /* 工具循环与动作目录单独一份：chat.js 求值时就要用它组装 window.AiChat。
     两份都只在助手开着时下载。 */
  if (!chatOff) files.push('web/features/chat-tools.js');
  var tests = { 'web/ui/workbench.js': 'Wb', 'web/domain/chars.js': 'Chars',
    'web/domain/export-formats.js': 'ExportFormats', 'web/features/chat-tools.js': 'AiChatTools',
    'web/features/chat.js': 'AiChat' };
  var started = false;
  function one(f) {
    return window.__spaLoadScript(f, function () { return window[tests[f]]; }).catch(function () {});
  }
  function load() {
    if (started) return;
    started = true;
    /* 只补助手装载真正必需的那两份（TextAI 与它读的 PolishBi）。
       其余 needs（capabilities / asset-picker / datasync / prompt-log…）不在空闲时全装：
       助手里读它们的地方都带守卫或现加载，空闲全装等于抵消按需加载。 */
    /* 下面那句不带 catch 的时候，四份 needs 里任意一份失败就是一条 unhandled rejection
       （而且失败的那份脚本会被永久记住 —— 路由表那边已改成「失败不缓存」）。
       助手的取数本来就各自带兜底，这里吞掉的只是「补载没成」这个事实本身。 */
    /* 这几份互不依赖（各自往 window 上挂自己那一面），一起取 —— 以前逐份串着等，
       四趟往返叠在空闲窗里，助手球要晚几百毫秒才出来。chat.js 单独排最后：
       它求值时要读 Wb / Chars / ExportFormats，也要用到 chat-tools 的目录。 */
    /* 助手门面是 ESM、域文件在 web/features/chat/：与上面几份并行预取域文件字节
       （modulepreload 只取字节不执行、经 app.js 的钩子走唯一 link 出口），
       不点名就是门面→域文件两段串，球晚一拍。 */
    if (window.__spaPreloadModule) {
      for (const n of ['base', 'kinds', 'lib', 'draw', 'voice', 'synth', 'cast', 'rename']) {
        window.__spaPreloadModule('./domain/chars/' + n + '.js');
      }
      for (const n of ['def', 'prompts', 'prov', 'media', 'chat', 'polish', 'balance']) {
        window.__spaPreloadModule('./domain/text-ai/' + n + '.js');
      }
      if (!chatOff) {
        for (const n of ['state', 'page', 'prompt', 'session', 'files', 'refs', 'render',
          'watch', 'cards', 'send', 'shell', 'mount']) {
          window.__spaPreloadModule('./features/chat/' + n + '.js');
        }
        for (const n of ['query-lib', 'query-page', 'gen', 'acts-char', 'acts-ui',
          'acts-director', 'acts', 'meta', 'registry']) {
          window.__spaPreloadModule('./features/chat-tools/' + n + '.js');
        }
      }
    }
    Promise.all(files.map(one).concat([
      window.__spaNeeds(['web/domain/text-ai.js', 'web/domain/polish-bi.cjs']).catch(function () {}),
    ])).then(function () {
      if (!chatOff) one('web/features/chat.js');
    });
  }
  /* 等首屏收尾再进空闲队列：window load 出现说明外壳那串脚本与样式表已经走完，
     空闲档才不会跟首页自己的取数 / 求值抢主线程。load 万一不来（外壳整层失败），
     4 秒兜底让球照常出现。 */
  var kicked = false;
  function kick() {
    if (kicked) return;
    kicked = true;
    if (window.requestIdleCallback) window.requestIdleCallback(load, { timeout: 2500 });
    else setTimeout(load, 400);
  }
  window.addEventListener('load', function once() {
    window.removeEventListener('load', once);
    kick();
  });
  setTimeout(kick, 4000);
})();
