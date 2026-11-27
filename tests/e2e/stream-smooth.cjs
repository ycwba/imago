#!/usr/bin/env node
/* 流式输出节流：300 片连灌时画面与整篇渲染一致、渲染次数远低于片数、无长任务、无大掉帧；
   InlinePolish.live 收尾 / 失败都能同步拿到最后一屏。 */
'use strict';
const h = require('./harness.cjs');
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 1500 字上下，含段落、列表、带空行的围栏代码块与表格 —— 切点会落在这些结构中间。 */
const SOURCE = (() => {
  const parts = [];
  for (let i = 0; i < 6; i++) {
    parts.push('第 ' + (i + 1) + ' 段：' + '流式输出'.repeat(18) + '。**加粗**与 `代码` 混排，收一半时也要成形。', '');
    parts.push('- 条目甲 ' + i, '- 条目乙 ' + i, '');
  }
  parts.push('```js', 'const x = 1;', '', 'const y = 2;', '```', '');
  parts.push('| 列一 | 列二 |', '| --- | --- |', '| 值一 | 值二 |', '');
  parts.push('收尾：' + '尾'.repeat(300));
  return parts.join('\n');
})();
const PIECE = Math.max(4, Math.round(SOURCE.length / 300));

(async () => {
  let proxy, browser, page;
  try {
    proxy = await h.startProxy();
    browser = await h.launchBrowser();
    page = await browser.newPage();
    await page.goto(proxy.base + '/shell.html#settings.html');
    await page.waitFor(() => !!(window.AiChat && window.Md && window.StreamPaint), 15000);
    await page.eval(async (src, pieceLen) => {
      const sm = window.__SM = { renders: 0, stream: 0, mount: 0, long: 0, longOk: false, maxGap: 0, rec: false, midEqual: null, midMargin: null };
      /* 数渲染次数：Md.html 内部调的也是 window.sanitizeHTML，包这一层才数得到 */
      const orig = window.sanitizeHTML;
      window.sanitizeHTML = function (s) { sm.renders++; return orig(s); };
      const stOrig = window.Md.stream, mtOrig = window.Md.mount;
      window.Md.stream = function (el, t) { sm.stream++; return stOrig(el, t); };
      window.Md.mount = function (el, t) { sm.mount++; return mtOrig(el, t); };
      try {
        new PerformanceObserver(l => { l.getEntries().forEach(e => { if (e.duration > 100) sm.long++; }); })
          .observe({ entryTypes: ['longtask'] });
        sm.longOk = true;
      } catch (e) { /* 环境不支持 longtask：这一条不判 */ }
      let lastT = performance.now();
      const tick = now => {
        const gap = now - lastT; lastT = now;
        if (sm.rec && gap > sm.maxGap) sm.maxGap = gap;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);

      let got = '';
      window.TextAI.chatStream = async (r, sys, user, opts, onDelta) => {
        sm.rec = true;
        for (let i = 0; i < src.length; i += pieceLen) {
          const p = src.slice(i, i + pieceLen);
          got += p;
          if (onDelta) onDelta(p, 'content');
          if (i >= pieceLen * 200 && sm.midEqual === null) {
            /* 给节拍器一拍，再看流式中此刻的画面是不是就是「整篇渲染这一截」 */
            await new Promise(r2 => setTimeout(r2, 200));
            const bd = document.querySelector('.ac-live .ac-bd');
            const norm = s => String(s)
              .replace(/<!--md-stream-->/g, '')
              .replace(/<button[^>]*md-copy[^>]*>[^<]*<\/button>/g, '');
            sm.midEqual = !!bd && norm(bd.innerHTML) === window.Md.html(got);
            sm.midMargin = bd && bd.lastElementChild ? getComputedStyle(bd.lastElementChild).marginBottom : null;
          }
          await new Promise(r2 => setTimeout(r2, 6));
        }
        sm.rec = false;
        return got;
      };
      localStorage.setItem('sk_text_prov', 'deepseek');
      localStorage.setItem('sk_model_deepseek', 'stub-model');
      localStorage.setItem('dir_theme', 'light');
      window.AiChat.open();
      return true;
    }, SOURCE, PIECE);
    await sleep(1200);
    await page.eval(() => AiChat.ask('用一段话讲讲流式输出'));
    await page.waitFor(() => !!(window.__SM && !window.__SM.rec
      && document.querySelector('.ac-m.ac-ai:not(.ac-live) .ac-bd')
      && !document.querySelector('.ac-live')), 30000);

    const r = await page.eval((src, pieceLen) => {
      const sm = window.__SM;
      const norm = s => String(s)
        .replace(/<!--md-stream-->/g, '')
        .replace(/<button[^>]*md-copy[^>]*>[^<]*<\/button>/g, '');
      const fin = document.querySelector('.ac-m.ac-ai:not(.ac-live) .ac-bd');
      return {
        midEqual: sm.midEqual,
        midMargin: sm.midMargin,
        finalEqual: !!fin && norm(fin.innerHTML) === window.Md.html(src),
        finalMargin: fin && fin.lastElementChild ? getComputedStyle(fin.lastElementChild).marginBottom : null,
        renders: sm.renders,
        stream: sm.stream,
        mount: sm.mount,
        pieces: Math.ceil(src.length / pieceLen),
        long: sm.long,
        longOk: sm.longOk,
        maxGap: Math.round(sm.maxGap),
      };
    }, SOURCE, PIECE);
    if (r.midEqual !== true) throw new Error('流式中的画面与整篇渲染不一致（切点落错 / 字被丢）');
    if (r.midMargin !== '0px') throw new Error('流式中最后一块没有贴住底边（锚点破坏了 :last-child）：' + r.midMargin);
    if (!r.finalEqual) throw new Error('收尾定型的画面与整篇渲染不一致');
    if (r.finalMargin !== '0px') throw new Error('收尾最后一块没有贴住底边：' + r.finalMargin);
    if (!(r.renders < r.pieces / 3)) throw new Error('渲染次数没有压下来：' + r.renders + ' 次 / ' + r.pieces + ' 片（stream ' + r.stream + ' / mount ' + r.mount + '）');
    /* 增量路每次都抛错就会掉进整篇重画的兜底：mount 次数暴涨就是那种假绿 */
    if (!(r.mount < 5)) throw new Error('流式期间整篇重画了 ' + r.mount + ' 次（增量渲染没走到）');
    if (r.longOk && r.long > 0) throw new Error('流式期间有 ' + r.long + ' 次 >100ms 的长任务');
    if (!(r.maxGap < 400)) throw new Error('流式期间最长帧间隔 ' + r.maxGap + 'ms（掉帧）');

    const ip = await page.eval(async (src) => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const lv = window.InlinePolish.live(host, {});
      const body = src.slice(0, 1600);
      for (let i = 0; i < body.length; i += 3) lv.push(body.slice(i, i + 3), 'content');
      const txt = lv.text();
      const ok1 = txt === body
        && host.querySelector('.pinl-out').textContent === body
        && host.querySelector('.pinl-len').textContent === body.trim().length + ' 字';

      const host2 = document.createElement('div');
      document.body.appendChild(host2);
      const lv2 = window.InlinePolish.live(host2, {});
      lv2.push('半截', 'content');
      lv2.push('也要留在面板里', 'content');
      lv2.fail('这次没写完');
      const ok2 = host2.querySelector('.pinl-out').textContent === '半截也要留在面板里';

      const host3 = document.createElement('div');
      document.body.appendChild(host3);
      const lv3 = window.InlinePolish.live(host3, {});
      lv3.push('想一想', 'reasoning');
      /* 节拍器首帧走 rAF：等两帧再量 */
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const th = host3.querySelector('.pinl-think');
      const ok3 = !th.hidden && th.textContent === '思考：想一想';

      host.remove(); host2.remove(); host3.remove();
      return { ok1, ok2, ok3, len: txt.length };
    }, SOURCE);
    if (!ip.ok1) throw new Error('InlinePolish 收尾没有同步拿到全文（' + ip.len + ' 字）');
    if (!ip.ok2) throw new Error('InlinePolish 失败时最后一片没有画出来');
    if (!ip.ok3) throw new Error('InlinePolish 思考行没有画出来');

    if (page.errors.length) throw new Error('控制台错误：' + page.errors.join(' | '));
    console.log('✓ 流式输出通过（' + r.pieces + ' 片 / 渲染 ' + r.renders + ' 次 / stream ' + r.stream + ' / mount ' + r.mount + ' / 最长帧 ' + r.maxGap + 'ms）');
  } catch (e) {
    console.error('✗ ' + (e && e.stack || e));
    process.exitCode = 1;
  } finally {
    if (page) page.close();
    if (browser) await browser.close();
    if (proxy) await proxy.stop();
  }
})();