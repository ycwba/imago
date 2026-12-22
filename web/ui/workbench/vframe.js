/* 工作台公共任务层 · 浏览器内取视频帧，门面装配。 */
export function createWbVframe() {
  return {
    /* ---------- 浏览器内取视频帧（首帧槽位选视频时用） ----------
       <video> 解码 → seek → canvas 抓帧，全程在本机做，不经过任何服务端。
       素材地址必须同源：外链统一走 /getv 或 /fetch（同源、支持 Range），否则 canvas 被抓污、
       toBlob / toDataURL 直接抛错。视频台的「首帧槽位选视频」与导演台的「接上一镜尾帧 /
       用视频当首帧」共用这一份实现（以前两个页面各写一套：一个出 PNG File、一个出 JPEG dataURL）。 */
    vframe: {
      /* 统一取帧器（web/media-backend.js，经典脚本挂 window.MediaBackend）的按需补载。
         主档 mediabunny（vendor 的 ESM，动态 import）、兜底 <video> —— 两条链都在那一份里。
         这里只留转发壳：Wb.vframe 是经典脚本不能 import ESM，而 MediaBackend 内部能。 */
      _mb: null,
      _mbReady() {
        if (window.MediaBackend) { this._mb = window.MediaBackend; return Promise.resolve(this._mb); }
        if (this._mb) return this._mb;
        this._mb = new Promise(res => {
          const done = () => res(window.MediaBackend || null);
          /* ⚠ __spaLoadScript 的第二个参数是「加载完应该出现的那个全局」的检测函数，不是回调：
             以前这里把 done 当 test 传进去 —— test() 当场返回 undefined，加载器于是判定「已经就绪」，
             一个 <script> 都不插，MediaBackend 永远不存在（切片退 <video>、导入读不到时长、导出退精确 seek，
             全都优雅降级，界面上看不出坏）。路径也要带前导斜杠，否则相对当前文档解析会歪。 */
          if (window.__spaLoadScript) window.__spaLoadScript('/web/media-backend.js', () => !!window.MediaBackend).then(done, done);
          else {                                     // 没有 SPA 加载器时（独立页）用裸 script
            const s = document.createElement('script');
            s.src = '/web/media-backend.js';
            s.onload = done;
            s.onerror = done;
            document.head.appendChild(s);
          }
        });
        return this._mb;
      },
      /* 解码器只看 media-backend.js 那一份：`createElement('video')` 只许出现在那里。
         这一层只留转发；那一份没就位就照实报错，不再自己造第二只 <video>。
         调用方拿这些原语的路径（导演台切片）都在取活之前 await 过 `_mbReady()`。 */
      _video() {
        const mb = window.MediaBackend;
        if (!mb || !mb._video) throw new Error('浏览器内媒体后端没加载起来');
        return mb._video;
      },
      el(src) { return this._video().el(src); },
      /* 用完把解码器交出去：不摘 src 的话一路解码一直挂着，几十格就把整页拖慢 */
      release(v) { return this._video().release(v); },
      meta(v) { return this._video().meta(v); },
      seek(v, t) { return this._video().seek(v, t); },
      /* which：'last' 取最后一帧（默认）/ 'first' 取第一帧；atSeconds 有值时截该时刻（用于剪辑后的尾帧）。
         返回 { blob, w, h }。转发给 MediaBackend.grab（主档 mediabunny → 兜底 <video>）。 */
      async grab(src, which, atSeconds) {
        const mb = await this._mbReady();
        if (!mb) throw new Error('浏览器内媒体后端没加载起来，取不了帧');
        return mb.grab(src, which, atSeconds);
      },
      /* 抓一帧 → 最长边 maxSide（默认 1600）的 JPEG dataURL：直接当首帧图存放（要写本地存档，不能太大）。
         转发给 MediaBackend.dataURL（它内部走 grab → 缩放 → JPEG）。 */
      async dataURL(src, which, atSeconds, maxSide) {
        const mb = await this._mbReady();
        if (!mb) throw new Error('浏览器内媒体后端没加载起来，取不了帧');
        return mb.dataURL(src, which, atSeconds, maxSide);
      },
      async dataURLFromFile(f, which, maxSide) {
        /* File 直接交给解码层：MediaBackend 会选 BlobSource。
           自己再包一层 blob: 地址交给 UrlSource 会在部分文件上卡住（见 MediaBackend 的说明）。 */
        return await this.dataURL(f, which, null, maxSide);
      },
      /* 地址直接取一帧 → 首帧槽位要的图片素材（不下载整段视频）。
         src 可以是同源 /asset、/getv、外链（内部会包 /fetch）或 File / Blob。 */
      async fromSrc(src, which, label) {
        const last = which !== 'first' && which !== 'start';
        const { blob } = await this.grab(src, which);
        const base = String(label || 'video').replace(/\.[^.]+$/, '') || 'video';
        const png = new File([blob], base + (last ? '-尾帧' : '-首帧') + '.png', { type: 'image/png' });
        return { file: png, url: URL.createObjectURL(png), name: png.name, type: '图片', fromVideo: label || '视频' };
      },
      /* 视频文件 → 首帧槽位要的图片素材（PNG，文件名保留来源视频名，方便用户认出来源）。
         返回 { file, url, name, type:'图片', fromVideo }；槽位 kind 由调用方补。 */
      async fromFile(f, which) {
        return await this.fromSrc(f, which, f && f.name);
      },
    },

  };
}
