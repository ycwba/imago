#!/usr/bin/env node
/* 缩略图首帧共用判据（2026-11-27 用户点名：同一视频导演台取过、任务卡又取一次）：
   director 的切片缓存 key（sliceKey）与 Wb.thumbs.keyOf 是同一把尺 —— 导演台那趟 WebCodecs
   解码出首帧后回填公共缓存，任务卡再要同一份素材的首帧就直接命中，不再开第二只解码器。

   判四件事（都在 page 上下文里跑，不需要真视频文件）：
     ① putFrame(src, dataUrl) 之后 Wb.thumbs.get(src) 命中（缓存真的写进去了）；
     ② mediaHTML(src) 直接出 <img src=dataURL>，不再出待抽帧的 <video data-src>（不再二次取）；
     ③ 同一 key 再 putFrame 不同图不覆盖（only-if-empty：已有的是更高分辨率的正经缩略图）；
     ④ 回填后 Wb.thumbs.bind 不再触发 MediaBackend 抽帧（spy 计数为 0）。 */
'use strict';
const assert = require('assert/strict');
const h = require('./harness.cjs');

(async () => {
  let proxy, browser, page;
  try {
    proxy = await h.startProxy();
    browser = await h.launchBrowser();
    page = await browser.newPage();
    await page.goto(proxy.base + '/shell.html#assets.html');
    await page.waitFor(() => window.Wb && window.Wb.thumbs && typeof window.Wb.thumbs.putFrame === 'function', 30000);

    const r = await page.eval(async () => {
      const T = window.Wb.thumbs;
      const src = '/asset/la_probe_video?v=2';
      const sameIdentity = '/asset/la_probe_video?v=2&r=123456';   // 防缓存参数变化应算同一身份（keyOf 剥 r/v）
      const dataA = 'data:image/jpeg;base64,' + btoa('first-frame-A');
      const dataB = 'data:image/jpeg;base64,' + btoa('first-frame-B');

      /* spy 掉真正会开解码器的地方：_extract（Wb.thumbs 唯一的取帧入口）。 */
      let extractCalls = 0;
      const origExtract = T._extract;
      T._extract = function (...a) { extractCalls++; return origExtract.apply(this, a); };

      const k = T.keyOf(src);
      const sameKey = T.keyOf(sameIdentity) === k;
      const ok1 = T.putFrame(src, dataA);
      const gotA = T.get(sameIdentity) === dataA;             // 换签名也命中（keyOf 归一化）
      const html = T.mediaHTML(src);
      const directImg = /^<img/.test(html) && html.indexOf(dataA) >= 0 && html.indexOf('data-src') < 0;

      /* only-if-empty：已有图不许被 160px 的切片帧盖掉。 */
      const ok2 = T.putFrame(src, dataB);
      const keptA = T.get(src) === dataA;

      /* bind 一个 wrap：命中缓存时直接贴帧，不应触发 _extract（即不再解码）。 */
      const wrap = document.createElement('div');
      const media = document.createElement('video');
      wrap.appendChild(media); document.body.appendChild(wrap);
      T.bind(wrap, media, src);
      const noDecode = extractCalls === 0;
      wrap.remove();
      T._extract = origExtract;

      return { k, sameKey, ok1, gotA, directImg, ok2, keptA, noDecode, extractCalls };
    });

    assert.equal(r.sameKey, true, '换签名的同一素材应算出同一个缩略图 key');
    assert.equal(r.ok1, true, 'putFrame 首次回填应成功');
    assert.equal(r.gotA, true, '回填后同一身份（换签名）应直接命中');
    assert.equal(r.directImg, true, '命中后 mediaHTML 应直接出缓存图，不再出待抽帧的 video：' + r.directImg);
    assert.equal(r.ok2, false, '同 key 已有图时 putFrame 应拒绝覆盖');
    assert.equal(r.keptA, true, '已有的高分辨率缩略图不能被切片帧盖掉');
    assert.equal(r.noDecode, true, '回填命中后 bind 不应再触发抽帧（第二次解码），实际 ' + r.extractCalls + ' 次');

    assert.deepEqual(page.errors, [], '缩略图回填全程无页面错误：' + page.errors.join(' | '));
    console.log('✓ 缩略图首帧共用：回填命中 / 换签名同身份 / 不覆盖 / 不再二次解码（8 项）');
    await browser.close(); browser = null;
    await proxy.stop(); proxy = null;
    process.exitCode = 0;
  } catch (e) {
    console.error('✗ ' + (e && e.stack || e));
    if (page) { try { console.error('  控制台：' + JSON.stringify((page.errors || []).slice(0, 4))); } catch (x) {} }
    if (browser) await browser.close().catch(() => {});
    if (proxy) await proxy.stop().catch(() => {});
    process.exitCode = 1;
  }
})();
