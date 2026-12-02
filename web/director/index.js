/* 导演台：把原先那份独立文档装进 Vue 页面池里的一个「作用域岛」。
   目标不是重写那 600 KB 的剪辑/时间线逻辑（它已经被大量行为判据钉住），而是：
     · 不再用 iframe —— 页面与外壳同一份文档，切换只靠 KeepAlive；
     · 导演台对 DOM 的读写全部落在自己的 `.director-page` 根里（document 代理），
       不会去碰别的页面；键盘 / 指针这类 document/window 监听在页面不可见时直接放行；
     · 页面样式只在可见时挂上，选择器全部挂在 `.director-page` 名下，不会染到侧栏与其它页。
   等这一岛的边界稳定下来，再把内部一块块换成 Vue 组件。 */
import { ref, onMounted, onActivated, onDeactivated, onBeforeUnmount } from '../../vue.runtime.esm-browser.prod.js';
import { createEditorMedia } from './media.js';
import { scopeCss } from './style-scope.js';
import { render } from '../render/director.js';

function extractTemplate(html) {
  const bodyAt = html.indexOf('<body>');
  const body = html.slice(bodyAt + 6, html.indexOf('</body>'));
  const sm = /<style[^>]*>([\s\S]*?)<\/style>/.exec(html);
  return { body, style: sm ? sm[1] : '' };
}

/* 模板在模块求值期就开取：以前排在 boot() 里，要等 needs 补载完、页面挂上 DOM 才发出
   这一趟 —— 现在它跟 needs、engine 那条模块链并行。no-cache = 每次向本地代理复验
   ETag（304 就不重下），改了模板也能立刻生效。boot 还没跑时先吞掉拒绝，
   真失败由 boot 的 try/catch 记报。 */
const templateP = fetch('web/director/template.html', { cache: 'no-cache' }).then(r => {
  if (!r.ok) throw new Error('模板取不回来：HTTP ' + r.status);
  return r.text();
});
templateP.catch(() => {});

export default {
  name: 'DirectorView',
  setup() {
    const host = ref(null);
    const failed = ref('');
    const loading = ref(true);
    let styleEl = null;
    let active = { value: true };
    let installed = false;
    let engineApi = null;   // 挂载后才有：工作台递过来的那张图要在 mount 之后才取得走
    const listeners = [];   // { target, type, fn, wrapped }

    function add(target, type, fn, opts) {
      if (typeof fn !== 'function') return;
      const wrapped = e => { if (active.value) fn.call(target, e); };
      target.addEventListener(type, wrapped, opts);
      listeners.push({ target, type, fn, wrapped, opts });
    }
    function remove(target, type, fn, opts) {
      const i = listeners.findIndex(x => x.target === target && x.type === type && x.fn === fn);
      if (i < 0) return;
      target.removeEventListener(type, listeners[i].wrapped, opts);
      listeners.splice(i, 1);
    }

    function makeEnv() {
      const doc = document, win = window;
      const bodyProxy = new Proxy(doc.body, {
        get(t, p) {
          /* 导演台会往 body 上挂拖拽示意 / @ 浮层 / 对话框：把它们收进页面根里，
             切走时随 KeepAlive 一起离屏，不会盖住别的页。 */
          if (p === 'appendChild') return node => host.value.appendChild(node);
          if (p === 'contains') return node => host.value.contains(node);
          const v = Reflect.get(t, p, t);
          return typeof v === 'function' ? v.bind(t) : v;
        },
      });
      const docProxy = new Proxy(doc, {
        get(t, p) {
          if (p === 'getElementById') {
            /* 岛内 id 查询带挂树校验的缓存：播放期每个 UI 节拍都要查好几个 id（配音位置、
               状态行…），每次全子树 querySelector 是播放态最密的一笔 DOM 扫描。
               重画换掉的节点 contains 不上了就重查（一趟只有树的深度），不会拿旧节点。 */
            const idCache = new Map();
            return id => {
              const key = String(id || '');
              const hit = idCache.get(key);
              if (hit && host.value.contains(hit)) return hit;
              const node = host.value.querySelector('#' + (window.CSS && CSS.escape ? CSS.escape(key) : key));
              if (node) idCache.set(key, node); else idCache.delete(key);
              return node;
            };
          }
          if (p === 'querySelector') return sel => host.value.querySelector(sel);
          if (p === 'querySelectorAll') return sel => host.value.querySelectorAll(sel);
          if (p === 'addEventListener') return (type, fn, opts) => add(doc, type, fn, opts);
          if (p === 'removeEventListener') return (type, fn, opts) => remove(doc, type, fn, opts);
          if (p === 'body') return bodyProxy;
          const v = Reflect.get(t, p, t);
          return typeof v === 'function' ? v.bind(t) : v;
        },
      });
      const winProxy = new Proxy(win, {
        get(t, p) {
          if (p === 'addEventListener') return (type, fn, opts) => add(win, type, fn, opts);
          if (p === 'removeEventListener') return (type, fn, opts) => remove(win, type, fn, opts);
          const v = Reflect.get(t, p, t);
          return typeof v === 'function' ? v.bind(t) : v;
        },
        set(t, p, v) { t[p] = v; return true; },
      });
      return { docProxy, winProxy };
    }

    async function boot() {
      if (installed) return;
      installed = true;
      try {
        /* 这几件事一起要：五份公共经典脚本、模板 HTML、engine 那条模块链。
           以前一份一份 await，进这一页要串行等四次往返。并起来的前提都查过：
             · workbench.js / chars.js / export-formats.js 在求值期都不读对方（chars.js 只在函数里用
               `Wb.Blobs`，export-formats 只挂 window.ExportFormats），互不依赖才敢同时插；
             · engine.js 顶层只有 import，整个函数体在 `mount()` 里（`Wb.ST` 那一行也在里面），
               而 mount 照旧等到模板上完 DOM 才调 —— 提前取模块只是提前取字节。
           模板 HTML 在模块求值期就开取（no-cache，304 不重下），这里等的是同一个 promise。
           媒体后端也要在 mount 之前到位：切片的 <video> 只在 media-backend.js 里造
，那一条链没有自己的兜底可退。 */
        const scriptsP = Promise.all([
          window.__spaLoadScript('web/ui/workbench.js', () => window.Wb),
          window.__spaLoadScript('web/media-backend.js', () => window.MediaBackend),
          window.__spaLoadScript('web/domain/chars.js', () => window.Chars),
          window.__spaLoadScript('web/domain/export-formats.js', () => window.ExportFormats),
          /* 原始请求面板（不常驻在 shell.html —— 别处打开它就是白下一次）。 */
          window.__spaLoadScript('web/ui/raw-request.js', () => window.RawRequest),
        ]);
        const engineP = import('./engine.js');
        await Promise.all([scriptsP, templateP, engineP]);
        if (!window.Wb || !window.Api || !window.AssetLib || !window.Chars || !window.ExportFormats) {
          throw new Error('公共模块没有就绪（web/ui/workbench.js / web/domain/chars.js / web/domain/export-formats.js / assetlib.js）');
        }
        const html = await templateP;
        const page = extractTemplate(html);
        if (!page.body) throw new Error('导演台模板取不出来');
        host.value.innerHTML = page.body;
        /* 样式只在可见时挂；每条选择器挂到 `.director-page` 前缀下（body/html 那几条由 spa-director.css 接住）。
           不用 @scope：强制夜间模式这类扩展按 CSSOM 规则类型逐条改写，@scope 整块会被跳过 ——
           页面底变暗、左右栏与底栏仍白。 */
        styleEl = document.createElement('style');
        styleEl.textContent = scopeCss(page.style, '.director-page');
        styleEl.setAttribute('data-spa-director', '1');
        document.head.appendChild(styleEl);
        const env = makeEnv();
        /* 剪辑页的预览/导出/配音共用一个本机优先解析器；引擎通过 window 取它。 */
        env.winProxy.EditorMedia = createEditorMedia({ assetLocal: window.AssetLocal, api: window.Api });
        /* 引擎是真正的 ES 模块（可被 node --check 静态检查），document / window 两份代理按参数传进去；
           不再用 new Function 执行字符串；Vue 模板已在开发期预编译（严格 CSP 不需要 unsafe-eval）。 */
        engineApi = await engineP;
        engineApi.mount(env.docProxy, env.winProxy);
        if (window.fillIcons) window.fillIcons(host.value);
        if (window.Dropdowns) window.Dropdowns.build(host.value);
      } catch (e) {
        console.error('[director] 启动失败：', e);
        failed.value = String(errText(e));
        if (window.PageReport) PageReport.pageFail('导演台', failed.value, e);
        installed = false;
        if (styleEl) { try { styleEl.remove(); } catch (err) {} styleEl = null; }
      } finally {
        loading.value = false;
      }
    }

    onMounted(async () => { await boot(); });
    let lastVW = window.innerWidth, lastVH = window.innerHeight;
    onActivated(() => {
      active.value = true;
      try { if (window.__directorSlicePause) window.__directorSlicePause(false); } catch (e) {}
      /* P4.1：styleEl 带 `.director-page` 作用域，切走不摘除——复访秒切时不再触发一次全文档
         样式重算；只在它真的掉了（极少见，例如被外部脚本清过 head）时才补挂一次。 */
      if (styleEl && !styleEl.isConnected) document.head.appendChild(styleEl);
      /* 隐藏期间素材库改过图：wb:char-pic 的监听在不可见时被 active 闸收掉，事件到不了 ——
         切回来先对一次账，把工程里绑着那条素材的参考图地址跟上（芯片缩略图与提交体读的都是它）。 */
      try { if (window.__directorLibRefs) window.__directorLibRefs(); } catch (e) { /* 对不上账不影响切页 */ }
      /* P4.1：隐藏期间可能改过窗口尺寸——只在尺寸真的变了才补发 resize，不是每次复访都白重排一次。 */
      const vw = window.innerWidth, vh = window.innerHeight;
      if (vw !== lastVW || vh !== lastVH) {
        lastVW = vw; lastVH = vh;
        setTimeout(() => { try { window.dispatchEvent(new Event('resize')); } catch (e) {} }, 0);
      }
    });
    onDeactivated(() => {
      active.value = false;
      try { if (window.__directorSlicePause) window.__directorSlicePause(true); } catch (e) {}
      /* P4.1：styleEl 不在切走时摘除（见 onActivated 注释）；只记一下尺寸，供下次复访比对。 */
      lastVW = window.innerWidth; lastVH = window.innerHeight;
      try { if (window.Dropdowns) window.Dropdowns.closeAll(); } catch (e) {}
      try { if (window.Wb && Wb.lightbox && Wb.lightbox.isOpen && Wb.lightbox.isOpen()) Wb.lightbox.close(); } catch (e) {}
    });
    onBeforeUnmount(() => {
      active.value = false;
      for (const x of listeners.splice(0)) {
        try { x.target.removeEventListener(x.type, x.wrapped, x.opts); } catch (e) {}
      }
      if (styleEl) { try { styleEl.remove(); } catch (e) {} styleEl = null; }
    });

    return { host, failed, loading, retryLoad: () => { if (window.__spaReload) window.__spaReload(); } };
  },
  render,
};
