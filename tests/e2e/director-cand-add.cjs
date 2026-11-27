#!/usr/bin/env node
/* ＋候选与生成按钮的回归判据（2026-11-27 用户报告的三类 bug）：
   种子：A 镜两条候选（一条草稿 + 一条已出片）+ B 镜一条草稿。
   必须成立的四件事：
     ① ＋候选建出的草稿**不被轮询误杀**：等过两轮轮询周期仍是 draft、没有失败文案
        （以前 tk_ 占位号不在轮询排除名单，provider 空的当场被标「平台清单里没有这一家」）；
     ② 切走再切回镜头后，正在看的还是切走前那条候选：生成按钮仍是「生成这条」、可点
        （以前全局下标在重排后指到别的候选，误报「这条候选已有视频」）；
     ③ 点生成提交失败：候选**原地上**标失败，不另开新候选；
     ④ 失败后原地重试：同一条候选提交出去（不另开、不改别的候选）。 */
'use strict';
const fs = require('fs');
const assert = require('assert/strict');
const h = require('./harness.cjs');

const sleep = h.sleep;
const B64 = fs.readFileSync(h.clipFixture()).toString('base64');   // 重试成功的产物（样本视频 dataURL）

/* 一条候选的种子字段（与 director-genall-takes 同一份形状）。
   已出片那条不带 url（候选排序对「无产物的已完成」与草稿同档，稳定保序 —— 不喂假地址）。 */
const candOf = (vid, prompt, status = 'draft') => ({ vid, shotId: '', created: Date.now(), prompt,
  origin: status === 'draft' ? 'auto' : 'imported', status, progress: status === 'succeeded' ? 100 : 0,
  url: null, error: null, selected: false, locked: false,
  trimS: null, trimE: null, provider: status === 'succeeded' ? 'probevideo' : '', priceText: '',
  priceMicros: null, duration: status === 'succeeded' ? 5 : null,
  model: 'probe-v1', modelAuto: '', tier: 'fast', res: '768p', ar: '16:9', size: '', dur: 5,
  refImages: [], refMeta: [], refVideo: null, refAudio: null, keyframes: [], combo: '',
  firstFrame: null, lastFrame: null, linkPrev: '' });
const shotOf = (id, name, cands) => ({ id, name, draw: 1, line: '', lineWho: '', note: '', selId: null,
  candidates: cands });
const wsOf = () => ({ projects: [{ id: 'pr_add', name: '候选探针', curScene: 0, curShot: 0,
  scenes: [{ id: 'sc1', name: '场景 1', shots: [
    shotOf('shA', '镜头甲', [candOf('tk_d1', '第一版画面'), candOf('tk_s1', '已出片画面', 'succeeded')]),
    shotOf('shB', '镜头乙', [candOf('tk_b1', '乙镜画面')]),
  ] }],
  film: { clips: [], voices: [], captions: [], markers: [], tracks: { visibility: {}, locks: {} } } }],
  curId: 'pr_add', roles: [], ts: Date.now() });

/* 假平台（与 director-genall-takes 同一套）：create 记下请求体；detail 回 succeeded；
   `failCreate` 注入一次提交失败（余额不足那一类）。 */
function installProbe() {
  const cfg = window.__GEN = { create: [], quotes: [], tasks: {}, seq: 0, failCreate: false };
  const prov = {
    id: 'probevideo', kind: 'video', name: '探针视频', displayName: '探针视频',
    relay: '/probevideo', keyEnv: 'PROBEVIDEO_KEY', site: 'https://probe.invalid',
    endpoints: { create: '/v1/videos', detail: '/v1/videos/{id}', list: '/v1/videos', quote: '/v1/quote' },
    models: [{ id: 'probe-v1', name: '探针一号', min: 2, max: 10, modes: ['first_last_frame'] }],
    pricing: { type: 'quote', currency: '¥', endpoint: 'quote', method: 'POST',
      body: { model: 'model', duration: 'duration' } },
    create: { body: { model: 'model', prompt: 'prompt', duration: 'duration' } },
    list: { map: { id: 'id', status: 'status', outputUrl: 'video_url', duration: 'duration', error: 'error.message' },
      statusMap: { succeeded: 'done', failed: 'failed' } },
  };
  return Api.registry().then(reg => {
    reg.providers.unshift(prov);
    if (window.LS && window.LS.set) window.LS.set('sk_key_probevideo', 'sk-probe');
    const fetch0 = Net.fetch.bind(Net);
    Net.fetch = async (url, opts) => {
      if (new URL(url, location.href).pathname !== '/probevideo/v1/quote') return fetch0(url, opts);
      cfg.quotes.push(JSON.parse(opts.body));
      return new Response(JSON.stringify({ amount_micros: 1000000 }), { headers: { 'content-type': 'application/json' } });
    };
    const req0 = Api.request.bind(Api);
    Api.request = async (p, name, opts) => {
      if (!p || p.id !== 'probevideo') return req0(p, name, opts);
      const o = opts || {};
      if (name === 'create') {
        if (cfg.failCreate) throw new Error('余额不足（判据注入的提交失败）');
        cfg.create.push({ at: Date.now(), body: JSON.parse(JSON.stringify(o.body || {})) });
        const tid = 't' + (++cfg.seq);
        cfg.tasks[tid] = { polls: 0 };
        return { id: tid, status: 'queued' };
      }
      if (name === 'detail') {
        const tid = String(o.id);
        const t = cfg.tasks[tid] || (cfg.tasks[tid] = { polls: 0 });
        t.polls++;
        if (t.polls >= 2) return { id: tid, status: 'succeeded', video_url: window.__PROBE_MP4_URL, duration: 5 };
        return { id: tid, status: 'queued', progress: 30 + t.polls * 20 };
      }
      if (name === 'list') return { data: [] };
      if (name === 'quote') { cfg.quotes.push(o.body); return { ok: true, amount: 1 }; }
      return req0(p, name, opts);
    };
    return true;
  });
}

async function boot(proxy, browser, label, workspace = wsOf()) {
  const page = await browser.newPage();
  await page.clearStorage(new URL(proxy.base).origin);
  await page.skipDataSyncBoot();
  const put = await fetch(proxy.base + '/data/workspace', {
    method: 'PUT', headers: { cookie: proxy.cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ v: 1, ts: Date.now(), data: workspace }),
  });
  if (!put.ok) throw new Error(label + '：写入探针工作区失败 HTTP ' + put.status);
  await page.goto(proxy.base + '/shell.html?b=' + label + '#director.html');
  await page.waitFor(() => window.WBBridge && window.WBBridge.get('director')
    && window.WBBridge.get('director').ready(), 25000);
  await page.eval(b64 => { window.__PROBE_MP4_URL = 'data:video/mp4;base64,' + b64; }, B64);
  await page.eval(installProbe);
  return page;
}

/* 右栏生成按钮此刻的样子：文案 + 可点性。 */
const genOneState = page => page.eval(() => {
  const b = document.getElementById('genOne');
  return b ? { label: b.textContent, disabled: b.disabled, title: b.getAttribute('title') || '' } : null;
});
/* 中栏候选条上的 vid 清单（当前条带 .cur）。 */
const stripState = page => page.eval(() => [...document.querySelectorAll('#midBody .cand-thumb[data-vid]')]
  .map(t => ({ vid: t.dataset.vid, cur: t.classList.contains('cur') })));
/* 落盘工作区里 A 镜的候选（软保存 300ms —— 调用方自己 waitFor）。 */
const savedCands = async proxy => {
  const data = await (await fetch(proxy.base + '/data/workspace', { headers: { cookie: proxy.cookie } })).json();
  return data.data.projects[0].scenes[0].shots[0].candidates;
};

(async () => {
  let proxy = null, browser = null, page = null;
  try {
    proxy = await h.startProxy();
    browser = await h.launchBrowser();
    page = await boot(proxy, browser, 'cand-add');

    /* 开局画的是第一条草稿：按钮「生成这条」。 */
    await page.waitFor(() => (document.getElementById('genOne') || {}).textContent === '生成这条', 10000);
    /* 点到已出片那条：按钮明说不能生成 —— 「已有视频」的显示路径本身是对的。 */
    await page.eval(() => document.querySelector('#midBody .cand-thumb[data-vid="tk_s1"]').click());
    await page.waitFor(() => (document.getElementById('genOne') || {}).textContent === '这条候选已有视频', 8000);
    /* 点回草稿那条：可点、可生成。 */
    await page.eval(() => document.querySelector('#midBody .cand-thumb[data-vid="tk_d1"]').click());
    await page.waitFor(() => (document.getElementById('genOne') || {}).textContent === '生成这条', 8000);
    assert.equal((await genOneState(page)).disabled, false, '草稿候选的生成按钮可点');

    /* ② 切走（镜头乙）再切回（镜头甲）：正在看的仍是 tk_d1，按钮不能变成「已有视频」。
       （轮询在切走期间可能重排甲镜候选 —— 全局下标只做钳制的话就指到别的候选。） */
    await page.eval(() => document.querySelector('#scenesBox .shot-item[data-sid="shB"]').click());
    await page.waitFor(() => (document.querySelector('#midBody .sname') || {}).value === '镜头乙', 8000);
    await page.eval(() => document.querySelector('#scenesBox .shot-item[data-sid="shA"]').click());
    await page.waitFor(() => (document.querySelector('#midBody .sname') || {}).value === '镜头甲', 8000);
    const strip = await stripState(page);
    assert.ok(strip.find(t => t.vid === 'tk_d1' && t.cur), '切回后正在看的还是切走前那条：' + JSON.stringify(strip));
    assert.equal((await genOneState(page)).label, '生成这条', '切回后按钮不误报已有视频');

    /* ① ＋候选：克隆当前这条（草稿），马上选中。 */
    await page.eval(() => document.querySelector('#midBody .cand-thumb.addcand').click());
    await page.waitFor(async () => {
      const d = await (await fetch('/data/workspace')).json();
      return d.data.projects[0].scenes[0].shots[0].candidates.length === 3;
    }, 8000);
    assert.equal((await genOneState(page)).label, '生成这条', '新增候选直接可生成');

    /* ① 轮询误杀回归：等过两轮轮询周期（间隔 3 秒），草稿仍是 draft 且没有失败文案 ——
       以前 tk_ 占位被当成平台任务去问，provider 空的当场标失败。 */
    await sleep(7000);
    const cands = await savedCands(proxy);
    assert.equal(cands.length, 3, '候选数量不变：' + JSON.stringify(cands.map(c => ({ vid: c.vid, st: c.status }))));
    const drafts = cands.filter(c => c.status === 'draft');
    assert.equal(drafts.length, 2, '两条草稿都还在（已出片那条不算）：'
      + JSON.stringify(cands.map(c => ({ vid: c.vid, st: c.status }))));
    assert.ok(drafts.every(c => !c.error), '草稿没有失败文案：' + JSON.stringify(drafts.map(c => c.error)));
    assert.deepEqual(page.errors, [], '新增候选与切镜无页面错误');

    /* ③ 提交失败：注入一次 create 失败，点生成 —— 原候选上标失败，不开新候选。 */
    await page.eval(() => { window.__GEN.failCreate = true; });
    await page.eval(() => document.getElementById('genOne').click());
    await page.waitFor(async () => {
      const d = await (await fetch('/data/workspace')).json();
      return d.data.projects[0].scenes[0].shots[0].candidates.some(c => c.status === 'failed');
    }, 15000);
    assert.equal((await savedCands(proxy)).length, 3, '提交失败不另开候选');
    const failed = (await savedCands(proxy)).find(c => c.status === 'failed');
    assert.ok(failed.vid.startsWith('tk_') && /余额不足/.test(String(failed.error || '')),
      '失败写在原候选上：' + JSON.stringify(failed));
    assert.equal(await page.eval(() => window.__GEN.create.length), 0, '失败的请求不算已提交');

    /* ④ 原地重试：撤销注入的失败，再点一次 —— 同一条候选提交出去（vid 换成平台任务号），候选数量不变。 */
    assert.equal((await genOneState(page)).label, '重试这条', '失败候选的按钮明说是原地重试');
    await page.eval(() => { window.__GEN.failCreate = false; });
    await page.eval(() => document.getElementById('genOne').click());
    await page.waitFor(async () => {
      const d = await (await fetch('/data/workspace')).json();
      const list = d.data.projects[0].scenes[0].shots[0].candidates;
      return list.length === 3 && list.some(c => /^t\d/.test(String(c.vid)));
    }, 20000);
    const retried = (await savedCands(proxy)).find(c => /^t\d/.test(String(c.vid)));
    assert.ok(['queued', 'running', 'succeeded'].includes(retried.status),
      '重试后这条候选跑起来了：' + JSON.stringify(retried));
    assert.equal(retried.prompt, '第一版画面', '重试的还是那条候选（描述没换）');
    assert.equal((await savedCands(proxy)).filter(c => c.status === 'failed').length, 0, '失败卡已结掉');
    assert.equal(await page.eval(() => window.__GEN.create.length), 1, '重试恰好多一次提交');
    const body = await page.eval(() => window.__GEN.create[0].body);
    assert.equal(body.prompt, '第一版画面', '提交体带的是那条候选自己的描述');
    assert.deepEqual(page.errors, [], '提交失败与重试无页面错误');

    console.log('✓ ＋候选：草稿不被轮询误杀、切镜切回游标跟人、提交失败原地上标、原地重试不另开候选');
  } catch (e) {
    if (page && page.errors && page.errors.length) console.error('页面错误：\n' + page.errors.join('\n'));
    throw e;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (proxy) await proxy.stop().catch(() => {});
  }
})().catch(e => { console.error('✗ ' + (e && e.message || e)); process.exit(1); });
