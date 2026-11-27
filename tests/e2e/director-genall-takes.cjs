#!/usr/bin/env node
/* 「生成全部分镜」就地更新已有候选（用户点名的主行为）。
   种子：一镜 + 一条默认候选（auto、描述「镜一画面」、还没有画面）。
   假平台：create 记下请求体；detail 回 succeeded（产物 = 真字节样本视频的 dataURL）。
   必须成立的三件事：
     ① 那一镜的候选**数量没多**（界面上没有多出第二张卡 —— 以前批量会另建一张 auto 占位）；
     ② 那条候选的状态离开了「草稿」（它自己跑起来了）；
     ③ 提交体里的提示词就是**那条候选自己的描述**（不是别的句子）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const h = require('./harness.cjs');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const B64 = fs.readFileSync(h.clipFixture()).toString('base64');

/* 一镜 + 一条默认候选（描述与配置都在候选身上）。 */
const shotOf = (id, name, prompt) => ({ id, name, draw: 1, line: '', lineWho: '', note: '', selId: null,
  candidates: [{ vid: 'tk_' + id, shotId: id, created: Date.now(), prompt, origin: 'auto',
    status: 'draft', progress: 0, url: null, error: null, selected: false, locked: false,
    trimS: null, trimE: null, provider: '', priceText: '', priceMicros: null, duration: null,
    model: 'probe-v1', modelAuto: '', tier: 'fast', res: '768p', ar: '16:9', size: '', dur: 5,
    refImages: [], refMeta: [], refVideo: null, refAudio: null, keyframes: [], combo: '',
    firstFrame: null, lastFrame: null, linkPrev: '' }] });

const wsOf = () => ({ projects: [{ id: 'pr_gen', name: '批量探针', curScene: 0, curShot: 0,
  scenes: [{ id: 'sc1', name: '场景 1', shots: [shotOf('sh1', '镜头一', '镜一画面')] }],
  film: { clips: [], voices: [], captions: [], markers: [], tracks: { visibility: {}, locks: {} } } }],
  curId: 'pr_gen', roles: [], ts: Date.now() });

/* 假平台：与 chain-auto 同一套（registry 里 unshift 一家即两处同时生效，拦掉它的 Api.request）。 */
function installProbe() {
  const cfg = window.__GEN = { create: [], quotes: [], tasks: {}, seq: 0 };
  const prov = {
    id: 'probevideo', kind: 'video', name: '探针视频', displayName: '探针视频',
    relay: '/probevideo', keyEnv: 'PROBEVIDEO_KEY', site: 'https://probe.invalid',
    endpoints: { create: '/v1/videos', detail: '/v1/videos/{id}', list: '/v1/videos', quote: '/v1/quote' },
    models: [{ id: 'probe-v1', name: '探针一号', min: 2, max: 10, modes: ['first_last_frame'] },
      /* 时长按平台真实的样子声明成一段区间（[2,6] = 2~6 秒）：
         时长档只认「区间」声明，离散的 [2,4,6] 不会被展开成档位 —— 那一镜会没有时长，
         报价也就问不出来（这一族是公共层的既有口径，不在本次改动范围内）。 */
      { id: 'probe-v2', name: '探针二号', min: 2, max: 6, modes: ['first_last_frame'], options: { max_outputs: 2, qualities: ['std', 'pro'], bools: { watermark: { def: true } }, durations: [2, 6], combos: [
        { id: 'text', mode: 'text_to_video', label: '纯文字', roles: [] },
        { id: 'frame', mode: 'first_last_frame', label: '首帧', roles: [{ role: 'first_frame', min: 1, max: 1 }] },
      ] } },
      { id: 'probe-v3', name: '探针三号', min: 2, max: 4, modes: ['text_to_video'], options: { durations: [2, 4], combos: [
        { id: 'text', mode: 'text_to_video', label: '纯文字', roles: [] },
      ] } }],
    pricing: { type: 'quote', currency: '¥', endpoint: 'quote', method: 'POST', body: { model: 'model', seed: 'seed', quality: 'quality', duration: 'duration' } },
    create: { body: { model: 'model', prompt: 'prompt', quality: 'quality', duration: 'duration' },
      topBools: { turbo: { label: '加速', def: true } },
      shapeFields: { seed: { kind: 'int', label: '随机种子', min: 0 } },
      inputTemplates: {
      first_frame: { to: 'inputs', tmpl: { role: '$role', url: '$url' } },
      last_frame: { to: 'inputs', tmpl: { role: '$role', url: '$url' } },
    } },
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

/* 候选条上的卡片（带 vid 的那些）：数量与标题里的状态。 */
const candStateOf = page => page.eval(() => {
  const cards = [...document.querySelectorAll('#midBody .cand-thumb[data-vid]')];
  return cards.map(c => ({ vid: c.dataset.vid, title: String(c.getAttribute('title') || '') }));
});

const choose = (page, selector, value) => page.eval((sel, v) => {
  const input = document.querySelector(sel);
  if (!input) throw new Error('找不到选项 ' + sel);
  input.value = v;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}, selector, value);
/* 型号池：勾一颗（值是目录键 平台/型号）。 */
const pickPool = (page, key) => page.eval(k => {
  const box = document.querySelector('input[data-mkey="' + k + '"]');
  if (!box) throw new Error('找不到型号 ' + k);
  if (box.checked) return;
  box.checked = true;
  box.dispatchEvent(new Event('change', { bubbles: true }));
}, key);
/* 统一模式那一档的值是跨型号签名，按档名选更稳。 */
const chooseByLabel = (page, selector, label) => page.eval((sel, lb) => {
  const input = document.querySelector(sel);
  if (!input) throw new Error('找不到选项 ' + sel);
  const opt = [...input.options].find(o => o.textContent.trim() === lb);
  if (!opt) throw new Error('没有这一档：' + lb);
  input.value = opt.value;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}, selector, label);
const clickEl = (page, selector) => page.eval(sel => {
  const el = document.querySelector(sel);
  if (!el) throw new Error('找不到元素 ' + sel);
  el.click();
}, selector);
const action = (page, name) => page.eval(n => {
  const b = [...document.querySelectorAll('dialog.ui-dlg .pr-foot button')].find(x => x.textContent === n);
  if (!b || b.disabled) throw new Error('动作不可用 ' + n);
  b.click();
}, name);
const openBatch = async page => {
  await page.waitFor(() => !document.getElementById('genAll').disabled, 8000).catch(async () => {
    throw new Error('批量按钮一直不可用：' + JSON.stringify(await page.eval(() => ({
      text: document.getElementById('genAll')?.textContent,
      title: document.getElementById('genAll')?.title,
      busy: document.getElementById('genAll')?.getAttribute('aria-busy'),
    }))));
  });
  await page.eval(() => document.getElementById('genAll').click());
  await page.waitFor(() => document.querySelector('.pl-scope-list .pl-shot'), 8000).catch(async () => {
    throw new Error('批量弹窗没列出镜头：' + JSON.stringify(await page.eval(() => ({
      dialogs: document.querySelectorAll('dialog.ui-dlg[open]').length,
      text: document.querySelector('dialog.ui-dlg[open]')?.textContent.slice(0, 300),
    }))));
  });
};
const generationDialogBox = page => page.eval(() => {
  const dlg = document.querySelector('dialog.ui-dlg[open]'), r = dlg.getBoundingClientRect();
  const foot = dlg.querySelector('.pr-foot').getBoundingClientRect();
  if (!dlg.classList.contains('ui-dlg-workflow') || foot.bottom > r.bottom || foot.top < r.top) {
    throw new Error('固定流程弹窗的页脚越界');
  }
  return { width: r.width, height: r.height };
});
const storedShots = async proxy => {
  const data = await (await fetch(proxy.base + '/data/workspace', { headers: { cookie: proxy.cookie } })).json();
  return data.data.projects[0].scenes[0].shots;
};
const mixedWorkspace = () => {
  const ws = wsOf(), sh1 = ws.projects[0].scenes[0].shots[0];
  sh1.candidates[0].prompt = '长描述 <雨夜> & 第一版\n' + '雨水沿着路沿流过，远处路灯映在潮湿街道上。\n'.repeat(80);
  sh1.candidates.push({ ...structuredClone(sh1.candidates[0]), vid: 'tk_second', prompt: '第二版画面' });
  sh1.candidates.push({ ...structuredClone(sh1.candidates[0]), vid: 'tk_done', status: 'succeeded', prompt: '已完成画面' });
  const blank = shotOf('sh2', '镜头二', '');
  const ref = shotOf('sh3', '镜头三', '首帧画面');
  ref.candidates[0].firstFrame = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  ws.projects[0].scenes[0].shots.push(blank, ref);
  return ws;
};

(async () => {
  let proxy = null, browser = null, page = null;
  try {
    proxy = await h.startProxy();
    browser = await h.launchBrowser();
    page = await boot(proxy, browser, 'gen');

    /* ① 批量之前：只有那一条默认候选。 */
    const before = await candStateOf(page);
    if (before.length !== 1) throw new Error('种子不对：候选条上应有 1 条，实际 ' + before.length + ' 条');

    await page.eval(() => { const b = document.getElementById('genAll'); if (b) b.click(); });
    await page.waitFor(() => {
      const b = document.querySelector('dialog.ui-dlg:has(.pl-scope) .pr-foot .pri');
      return b && !b.disabled;
    }, 8000);
    await page.eval(() => document.querySelector('dialog.ui-dlg .pr-foot .pri').click());
    await page.waitFor(() => window.__GEN.create.length >= 1, 20000, 200);

    /* ③ 提交体里的提示词就是那条候选自己的描述。 */
    const c = await page.eval(() => window.__GEN.create);
    const prompt = String((c[0].body && c[0].body.prompt) || '');
    if (prompt.indexOf('镜一画面') < 0) throw new Error('提交体不是那条候选的描述：' + prompt);
    assert.equal('quality' in c[0].body, false, '没点配置时提交体不带画质');
    assert.equal('seed' in c[0].body, false, '没点配置时提交体不带种子');

    /* ①② 候选条上还是那一条（数量没多），状态已经离开「草稿」。 */
    await sleep(1500);
    const after = await candStateOf(page);
    if (after.length !== 1) throw new Error('批量生成多出了候选：' + after.length + ' 条（'
      + JSON.stringify(after.map(x => x.title)) + '）');
    if (/待写描述|草稿/.test(after[0].title)) throw new Error('那条候选还在草稿：' + after[0].title);

    assert.deepEqual(page.errors, [], '基础生成无页面错误');
    await page.close();
    page = await boot(proxy, browser, 'config', mixedWorkspace());
    await page.setSize(1200, 900);
    await openBatch(page);
    const batchBox = await generationDialogBox(page);
    assert.deepEqual(batchBox, { width: 804, height: 704 });
    await sleep(1800);
    assert.equal(await page.eval(() => document.getElementById('genAll').disabled), true, '弹窗期间旧定时器不解禁');
    await page.eval(() => { void document.getElementById('genAll').onclick(); });
    assert.equal(await page.eval(() => document.querySelectorAll('dialog.ui-dlg[open]').length), 1, '批量配置入口互斥');
    assert.equal(await page.eval(() => document.querySelectorAll('.pl-takes [data-role="take"]').length), 4,
      '已出片镜头的草稿与空描述草稿全部列出，成片不重投');
    assert.equal(await page.eval(() => document.querySelector('.pl-prompt').open), false);
    await page.eval(() => document.querySelector('.pl-prompt summary').click());
    const preview = await page.eval(() => {
      const details = document.querySelector('.pl-prompt'), box = details.querySelector('.pl-prompt-body');
      box.scrollTop = 120;
      return { open: details.open, height: box.clientHeight, total: box.scrollHeight,
        overflow: getComputedStyle(box).overflowY, text: box.textContent, htmlInjected: !!box.querySelector('雨夜') };
    });
    assert.ok(preview.open && preview.height >= 140 && preview.height <= 180 && preview.total > preview.height);
    assert.equal(preview.overflow, 'auto');
    assert.ok(preview.text.includes('<雨夜> &'));
    assert.equal(preview.htmlInjected, false);
    await choose(page, '[data-sh="sh1"][data-role="model"]', 'probevideo/probe-v2');
    assert.equal(await page.eval(() => document.querySelector('.pl-prompt').open), true, '选型保留展开');
    assert.equal(await page.eval(() => document.querySelector('.pl-prompt-body').scrollTop), 120, '选型保留文案滚动');
    await choose(page, '[data-sh="sh1"][data-role="mode"]', 'frame');
    assert.equal(await page.eval(() => [...document.querySelectorAll('.pr-foot button')]
      .find(b => b.textContent === '仅保存配置').disabled), true, '缺少首帧的模式不保存');
    assert.equal(await page.eval(() => document.querySelector('.pr-foot .pri').disabled), true, '不兼容模式不生成');
    await choose(page, '[data-sh="sh1"][data-role="mode"]', 'text');
    await choose(page, '[data-sh="sh2"][data-role="model"]', 'probevideo/probe-v3');
    await choose(page, '[data-sh="sh3"][data-role="model"]', 'probevideo/probe-v3');
    assert.equal(await page.eval(() => [...document.querySelectorAll('.pr-foot button')]
      .find(b => b.textContent === '仅保存配置').disabled), true, '不能静默丢首帧换纯文字型号');
    await choose(page, '[data-sh="sh3"][data-role="model"]', 'probevideo/probe-v1');
    for (const f of ['bad', 'draft', 'can', 'all']) {
      await page.eval(filter => document.querySelector('.pl-scope-chips [data-f="' + filter + '"]').click(), f);
      const active = await page.eval(() => {
        const on = document.querySelector('.pl-scope-chips button.on');
        const off = document.querySelector('.pl-scope-chips button:not(.on)');
        return { id: on.dataset.f, pressed: on.getAttribute('aria-pressed'),
          highlighted: getComputedStyle(on).backgroundColor !== getComputedStyle(off).backgroundColor };
      });
      assert.deepEqual(active, { id: f, pressed: 'true', highlighted: true });
      assert.deepEqual(await generationDialogBox(page), batchBox, '筛选与展开不改变弹窗尺寸');
    }
    await page.screenshot(path.resolve(__dirname, '../../.renders/batch-generation.png'));
    for (const width of [760, 520]) {
      await page.setSize(width, 800);
      const narrowBox = await generationDialogBox(page);
      await page.eval(() => document.querySelector('.pl-scope-chips [data-f="bad"]').click());
      assert.deepEqual(await generationDialogBox(page), narrowBox, '窄窗空筛选不缩小');
      await page.eval(() => document.querySelector('.pl-scope-chips [data-f="all"]').click());
      assert.deepEqual(await generationDialogBox(page), narrowBox, '窄窗全量不撑大');
      assert.equal(await page.eval(() => {
        const dlg = document.querySelector('dialog.ui-dlg'), rect = dlg.getBoundingClientRect();
        return rect.left >= 0 && rect.right <= innerWidth + 1 && dlg.scrollWidth <= dlg.clientWidth + 1;
      }), true, '窄窗不横溢 ' + width);
    }
    await page.setSize(1200, 900);
    assert.equal(await page.eval(() => window.__GEN.create.length), 0, '预览不生成');
    await action(page, '取消');
    await openBatch(page);
    assert.ok((await page.eval(() => [...document.querySelectorAll('.pl-take .meta')].map(x => x.textContent)))
      .every(text => !text.includes('探针二号') && !text.includes('探针三号')), '取消不写入型号');
    await choose(page, '[data-sh="sh1"][data-role="model"]', 'probevideo/probe-v2');
    await choose(page, '[data-sh="sh1"][data-role="mode"]', 'text');
    await choose(page, '[data-sh="sh2"][data-role="model"]', 'probevideo/probe-v3');
    await action(page, '仅保存配置');
    await page.waitFor(async () => {
      const data = await (await fetch('/data/workspace')).json();
      return data.data.projects[0].scenes[0].shots[0].candidates.filter(c => c.status === 'draft').every(c => c.model === 'probe-v2');
    }, 8000);
    const saved = await storedShots(proxy);
    assert.equal(saved[0].candidates.length, 3, '保存不增候选');
    assert.equal(saved[0].candidates.find(c => c.vid === 'tk_done').model, 'probe-v1', '保存不改成片');
    assert.ok(saved[0].candidates.filter(c => c.status === 'draft').every(c => c.model === 'probe-v2' && c.combo === 'text'));
    assert.equal(saved[1].candidates[0].model, 'probe-v3', '每镜独立型号');
    assert.equal(saved[1].candidates[0].status, 'draft', '空描述也只改配置');
    assert.equal(saved[1].candidates[0].prompt, '');
    assert.ok(saved[2].candidates[0].firstFrame, '不丢首帧');
    assert.equal(await page.eval(() => window.__GEN.create.length), 0, '仅保存无创建请求');
    await page.close();
    page = await browser.newPage();
    await page.skipDataSyncBoot();
    await page.goto(proxy.base + '/shell.html#director.html');
    await page.waitFor(() => window.WBBridge?.get('director')?.ready(), 25000);
    await page.eval(b64 => { window.__PROBE_MP4_URL = 'data:video/mp4;base64,' + b64; }, B64);
    await page.eval(installProbe);
    await openBatch(page);
    assert.ok(await page.eval(() => document.querySelector('[data-shot="sh1"] .pl-take .meta').textContent.includes('探针二号')),
      '刷新后恢复型号');
    await page.eval(() => {
      document.querySelector('[data-sh="sh2"][data-role="shot"]').click();
      document.querySelector('[data-sh="sh3"][data-role="shot"]').click();
    });
    await page.waitFor(() => !document.querySelector('.pr-foot .pri').disabled, 8000);
    await action(page, '开始生成');
    await page.waitFor(() => window.__GEN.create.length === 2, 20000);
    const sent = await page.eval(() => window.__GEN.create.map(x => x.body));
    assert.ok(sent.every(x => x.model === 'probe-v2'), '按保存型号提交');
    assert.ok(sent.some(x => x.prompt.includes('长描述')) && sent.some(x => x.prompt.includes('第二版画面')));
    assert.ok(sent.every(x => !x.prompt.includes('已完成画面')), '只生成草稿');
    assert.deepEqual(page.errors, [], '批量编辑与生成无页面错误');
    await page.close();
    const advancedWs = wsOf(), advancedShot = advancedWs.projects[0].scenes[0].shots[0];
    advancedShot.candidates[0].model = 'probe-v2';
    page = await boot(proxy, browser, 'advanced', advancedWs);
    await page.eval(() => document.querySelector('#scenesBox .shot-item').click());
    await page.waitFor(() => document.querySelector('#edDraw') && document.querySelector('[data-tb="turbo"]'), 8000);
    await choose(page, '#edDraw', '2');
    await page.eval(() => {
      const turbo = document.querySelector('#edTopBools [data-tb="turbo"]');
      if (turbo.classList.contains('on')) turbo.click();
    });
    await choose(page, '#edBoolRows [data-bool="watermark"]', '0');
    await choose(page, '#edShapeFields [data-sf="seed"]', '37');
    await openBatch(page);
    await page.waitFor(() => !document.querySelector('.pr-foot .pri').disabled, 8000);
    const quoted = await page.eval(() => window.__GEN.quotes);
    assert.ok(quoted.some(q => q.model === 'probe-v2' && q.turbo === false && q.seed === 37),
      '询价带所选高级参数：' + JSON.stringify({ quoted, ui: await page.eval(() => document.querySelector('.pl-scope').textContent) }));
    await action(page, '开始生成');
    await page.waitFor(() => window.__GEN.create.length === 2, 20000);
    const advancedBodies = await page.eval(() => window.__GEN.create.map(x => x.body));
    assert.ok(advancedBodies.every(x => x.turbo === false && x.seed === 37 && x.watermark === false),
      '已有候选与补建候选均使用已报价高级参数：' + JSON.stringify(advancedBodies));
    assert.deepEqual(page.errors, [], '高级参数补建无页面错误');
    await page.close();

    /* ---- 统一配置 + 逐镜覆盖：配置全按平台声明列，落到报价、保存与提交 ---- */
    const twoShots = () => {
      const ws = wsOf();
      ws.projects[0].scenes[0].shots[0].candidates[0].model = 'probe-v2';
      const s2 = shotOf('sh2', '镜头二', '镜二画面');
      s2.candidates[0].model = 'probe-v2';
      ws.projects[0].scenes[0].shots.push(s2);
      return ws;
    };
    page = await boot(proxy, browser, 'uni', twoShots());
    await page.setSize(1200, 900);
    /* 文字 AI 打桩：这一条只验「弹窗里一句话 → 逐镜配置覆盖」，真联网不在这条判据里。
       全站 AI 调用统一走流式（askConfigSpec 优先 T.chatStream，见 shot-config-ai.js）：
       桩要把 chatStream 一起替掉 —— 只替 chat 的话，真的 chatStream 会拿这份假供应商发起真请求。 */
    await page.eval(() => {
      window.__AI_CALLS = [];
      const T = window.TextAI;
      T.prov = () => ({ id: 'probe-text' });
      T.key = () => 'sk-probe-text';
      const answer = () => JSON.stringify({ scope: 'all', params: { quality: 'pro' },
        overrides: [{ shotId: 'sh2', duration: 4 }] });
      T.chat = async (reg, sys, user) => {
        window.__AI_CALLS.push({ sys, user });
        return answer();
      };
      T.chatStream = async (reg, sys, user, opts, onDelta) => {
        window.__AI_CALLS.push({ sys, user, stream: true });
        if (typeof onDelta === 'function') onDelta(answer());
        return answer();
      };
    });
    await openBatch(page);
    assert.equal(await page.eval(() => document.querySelector('.batch-ai-btn').disabled), false, '有文字 AI 时改配置按钮可用');
    assert.equal(await page.eval(() => !!document.querySelector('#batchCfg [data-cfg="quality"]')), true,
      '顶部配置条按型号声明列出画质档');
    assert.equal(await page.eval(() => document.querySelector('.batch-cfg-note').textContent), '统一配置：未填');
    await page.eval(() => {
      document.querySelector('.batch-ai-in').value = '两镜都换 pro 画质，第二镜改成 4 秒';
      document.querySelector('.batch-ai-btn').click();
    });
    await page.waitFor(() => document.querySelector('.batch-ai-note').textContent.includes('已按这句话改了'), 8000);
    const aiCall = await page.eval(() => window.__AI_CALLS[0]);
    assert.ok(aiCall && aiCall.sys.includes('只写配置') && aiCall.user.includes('两镜都换 pro'),
      '弹窗内那句话走了 shot_config 契约：' + JSON.stringify(aiCall));
    assert.equal(await page.eval(() => document.querySelector('.pl-shot-cfg[data-sh="sh2"] [data-cfg="quality"]').value), 'pro',
      'AI 改配置落到逐镜覆盖');
    assert.equal(await page.eval(() => document.querySelector('.pl-shot-cfg[data-sh="sh2"] [data-role="cfg-dur"]').value), '4',
      'AI 的逐镜时长落到那一镜');
    await pickPool(page, 'probevideo/probe-v2');
    await chooseByLabel(page, '#batchMode', '纯文字');
    await clickEl(page, '.pl-shot-cfg[data-sh="sh1"] > summary');
    await choose(page, '.pl-shot-cfg[data-sh="sh1"] [data-role="cfg-dur"]', '4');
    await choose(page, '#batchCfg [data-cfg="quality"]', 'pro');
    await clickEl(page, '#batchCfg .bcfg-adv');
    await choose(page, '#batchCfg [data-sf="seed"]', '37');
    await choose(page, '#batchCfg [data-bool="watermark"]', '0');
    await clickEl(page, '#batchCfg [data-tb="turbo"]');
    await page.waitFor(() => window.__GEN.quotes.some(q => q.quality === 'pro' && q.seed === 37
      && q.turbo === false && q.duration === 4), 10000).catch(async () => {
      throw new Error('统一配置询价未就绪：' + JSON.stringify(await page.eval(() => ({
        quotes: window.__GEN.quotes,
        price: document.querySelector('.batch-price').textContent,
      }))));
    });
    const uniNote = await page.eval(() => document.querySelector('.batch-cfg-note').textContent);
    assert.match(uniNote, /统一配置：[1-9]\d* 镜生效/, '顶部报数说明有几镜生效：' + uniNote);
    await action(page, '仅保存配置');
    await page.waitFor(async () => {
      const data = await (await fetch('/data/workspace')).json();
      return data.data.projects[0].scenes[0].shots.slice(0, 2)
        .every(s => s.candidates[0].quality === 'pro');
    }, 8000).catch(async () => {
      throw new Error('统一配置没写进工作区：' + JSON.stringify(await storedShots(proxy)));
    });
    const uniSaved = await storedShots(proxy);
    assert.ok(uniSaved.slice(0, 2).every(s => {
      const t = s.candidates[0];
      return t.model === 'probe-v2' && t.combo === 'text' && t.dur === 4 && t.quality === 'pro'
        && t.status === 'draft'
        && t.adv.shape.seed === 37 && t.adv.topBools.turbo === false
        && t.adv.bools['bool_watermark'] === '0';
    }), '统一配置写到每条草稿：' + JSON.stringify(uniSaved.map(s => s.candidates[0])));

    await openBatch(page);
    await clickEl(page, '.pl-shot-cfg[data-sh="sh2"] > summary');
    assert.equal(await page.eval(() => document.querySelector('.pl-shot-cfg[data-sh="sh2"] [data-cfg="quality"]').value), 'pro',
      '逐镜配置区显示这一镜已保存的规格，不是默认值');
    assert.equal(await page.eval(() => document.querySelector('.pl-shot-cfg[data-sh="sh2"] [data-role="cfg-dur"]').value), '4',
      '逐镜时长回显已保存的秒数');
    await choose(page, '.pl-shot-cfg[data-sh="sh2"] [data-cfg="quality"]', 'std');
    await choose(page, '.pl-shot-cfg[data-sh="sh2"] [data-role="cfg-dur"]', '6');
    assert.equal(await page.eval(() => document.querySelector('.pl-shot-cfg[data-sh="sh1"] [data-cfg="quality"]').value), 'pro',
      '逐镜覆盖不重置别的镜头');
    await page.waitFor(() => !document.querySelector('.pr-foot .pri').disabled, 10000).catch(async () => {
      throw new Error('逐镜覆盖后报价未就绪：' + JSON.stringify(await page.eval(() => ({
        price: document.querySelector('.batch-price').textContent,
        sum: document.querySelector('.pl-scope-sum').textContent,
        notes: [...document.querySelectorAll('.pl-shot-cfg summary .cfg-label')].map(x => x.textContent),
      }))));
    });
    /* 报价是异步的：等按钮可用与点击放在同一次 eval，免得中间又被下一次报价刷新关掉。 */
    await page.waitFor(() => {
      const b = [...document.querySelectorAll('dialog.ui-dlg .pr-foot button')].find(x => x.textContent === '开始生成');
      if (!b || b.disabled) return false;
      b.click();
      return true;
    }, 10000);
    await page.waitFor(() => window.__GEN.create.length === 2, 20000).catch(async () => {
      throw new Error('两镜未都提交：' + JSON.stringify({
        bodies: await page.eval(() => window.__GEN.create.map(x => x.body)),
        pageErrors: page.errors,
        workspace: (await storedShots(proxy)).map(s => s.candidates.map(c => ({ st: c.status, e: c.error }))),
      }));
    });
    const uniBodies = await page.eval(() => window.__GEN.create.map(x => x.body));
    const b1 = uniBodies.find(x => (x.prompt || '').includes('镜一画面'));
    const b2 = uniBodies.find(x => (x.prompt || '').includes('镜二画面'));
    assert.ok(b1 && b2, '两镜都提交');
    assert.deepEqual([b1.quality, b1.duration, b1.seed, b1.turbo, b1.watermark],
      ['pro', 4, 37, false, false], '顶部统一的标准字段与三排进提交体');
    assert.deepEqual([b2.quality, b2.duration, b2.seed, b2.turbo, b2.watermark],
      ['std', 6, 37, false, false], '逐镜只改点名的那两格，其余沿用');
    assert.deepEqual(page.errors, [], '统一配置与逐镜覆盖无页面错误');
    await page.close();

    /* ---- 型号池：多选 → 每镜按素材自动匹配；池里配不上的只拦那一镜 ---- */
    const poolWs = () => {
      const ws = wsOf(), list = ws.projects[0].scenes[0].shots;
      /* 这一镜有首帧：池里只有收首帧的那一型（探针二号）接得下。 */
      list[0].candidates[0].firstFrame = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
      const plain = shotOf('sh2', '镜头二', '镜二画面');
      const keep = shotOf('sh3', '镜头三', '镜三画面');
      keep.candidates[0].model = 'probe-v2';
      list.push(plain, keep);
      return ws;
    };
    page = await boot(proxy, browser, 'pool', poolWs());
    await page.setSize(1200, 900);
    /* 页面自己也会给当前镜头问一次价（那是导演台右栏的估价，与这一批无关）：
       只看开弹窗之后新问的那几次。 */
    const quotesBefore = await page.eval(() => window.__GEN.quotes.length);
    await openBatch(page);
    /* 勾两型：先勾纯文字那型（探针三号），再勾收首帧那型（探针二号）。
       带首帧的那一镜只能落到探针二号；纯文字那镜按勾选先后落到探针三号；
       自己的型号还在池子里的那一镜留在探针二号（用户挑过的不被统一配置换掉）。 */
    await pickPool(page, 'probevideo/probe-v3');
    await pickPool(page, 'probevideo/probe-v2');
    await page.waitFor(() => !document.querySelector('.pr-foot .pri').disabled, 8000).catch(() => {});
    const poolNote = await page.eval(() => document.querySelector('.batch-cfg-note').textContent);
    assert.match(poolNote, /探针/, '报数说清每一镜落到哪一型：' + poolNote);
    const poolMetas = await page.eval(() => [...document.querySelectorAll('.pl-shot-head .meta')].map(x => x.textContent));
    assert.ok(poolMetas[0] && poolMetas[0].includes('探针二号'),
      '带首帧的那一镜落到收首帧的型号：' + JSON.stringify(poolMetas));
    assert.ok(poolMetas[1] && poolMetas[1].includes('探针三号'),
      '纯文字那镜落到先勾的那一型：' + JSON.stringify(poolMetas));
    assert.ok(poolMetas[2] && poolMetas[2].includes('探针二号'),
      '自己的型号还在池子里的那镜不动：' + JSON.stringify(poolMetas));
    const quotedModels = await page.eval(n => [...new Set(window.__GEN.quotes.slice(n).map(q => q.model))], quotesBefore);
    assert.ok(quotedModels.includes('probe-v2') && quotedModels.includes('probe-v3'),
      '报价按型号分组：' + JSON.stringify({
        quotes: await page.eval(() => window.__GEN.quotes),
        takes: await page.eval(() => [...document.querySelectorAll('.pl-take .meta')].map(x => x.textContent)),
        price: await page.eval(() => document.querySelector('.batch-price').textContent),
        note: poolNote,
      }));
    await action(page, '开始生成');
    await page.waitFor(() => window.__GEN.create.length >= 2, 20000);
    const poolBodies = await page.eval(() => window.__GEN.create.map(x => x.body));
    assert.ok(poolBodies.some(b => b.model === 'probe-v2') && poolBodies.some(b => b.model === 'probe-v3'),
      '提交体按各镜匹配到的型号：' + JSON.stringify(poolBodies.map(b => b.model)));
    assert.deepEqual(page.errors, [], '型号池匹配无页面错误');
    await page.close();

    /* 池子里没有收得下这镜素材的型号 → 只拦那一镜，其余照跑。 */
    page = await boot(proxy, browser, 'poolmiss', poolWs());
    await page.setSize(1200, 900);
    await openBatch(page);
    await pickPool(page, 'probevideo/probe-v3');
    await page.waitFor(() => !document.querySelector('.pr-foot .pri').disabled, 8000).catch(() => {});
    const missNote = await page.eval(() => document.querySelector('.batch-cfg-note').textContent);
    assert.match(missNote, /没配上型号/, '报数说清有一镜配不上：' + missNote);
    const missWhy = await page.eval(() => [...document.querySelectorAll('.pl-take .meta')].map(x => x.textContent));
    assert.ok(missWhy.some(t => t.includes('所选型号都不收')), '那一镜写明为什么不能生成：' + JSON.stringify(missWhy));
    assert.deepEqual(page.errors, [], '型号池配不上无页面错误');
    await page.close();

    /* ---- 侧栏助手：configure_shots 的 check → run → undo_edit 一次退回整批 ---- */
    page = await boot(proxy, browser, 'assistant', twoShots());
    const spec = { scope: 'listed', shots: [{ shotId: 'sh1' }, { shotId: 'sh2' }],
      model: 'probe-v2', params: { quality: 'pro' }, overrides: [{ shotId: 'sh2', duration: 4 }] };
    const assistantPreview = await page.eval(a => window.WBBridge.get('director').check('shots', a), spec);
    assert.equal(assistantPreview.ok, true, '助手批量改配置先给预览：' + JSON.stringify(assistantPreview));
    assert.equal(assistantPreview.lines.length, 2, '预览逐镜列出改后配置');
    const done = await page.eval(a => window.WBBridge.get('director').run('shots', a), spec);
    assert.equal(done.ok, true, '助手批量写入：' + JSON.stringify(done));
    assert.equal(done.changedIds.length, 2);
    await page.waitFor(async () => {
      const data = await (await fetch('/data/workspace')).json();
      return data.data.projects[0].scenes[0].shots.every(s => s.candidates[0].quality === 'pro');
    }, 8000).catch(() => {});
    const wrote = await storedShots(proxy);
    assert.ok(wrote.every(s => s.candidates[0].quality === 'pro'),
      '助手整批写入画质：' + JSON.stringify({ preview: assistantPreview, done, wrote: wrote.map(s => s.candidates[0]) }));
    assert.equal(wrote[1].candidates[0].dur, 4, '助手逐镜例外只改那一镜的时长');
    const undoBefore = await page.eval(() => window.WBBridge.get('director').history().可撤销);
    const undoCheck = await page.eval(() => window.WBBridge.get('director').check('undo', { mode: 'undo' }));
    const undoRun = await page.eval(() => window.WBBridge.get('director').run('undo', { mode: 'undo' }));
    assert.equal(undoRun.ok, true, '一次撤销整批：' + JSON.stringify({ undoCheck, undoRun }));
    await page.waitFor(async () => {
      const data = await (await fetch('/data/workspace')).json();
      return data.data.projects[0].scenes[0].shots.every(s => !s.candidates[0].quality);
    }, 8000).catch(() => {});
    const undone = await storedShots(proxy);
    assert.ok(undone.every(s => !s.candidates[0].quality),
      '一次撤销退回整批：' + JSON.stringify(undone.map(s => s.candidates[0].quality)));
    assert.equal(await page.eval(() => window.WBBridge.get('director').history().可撤销), undoBefore - 1);
    assert.deepEqual(page.errors, [], '助手批量改配置无页面错误');
    console.log('✓ 批量生成：就地更新、逐镜选型、模式闸、仅保存/取消无提交、草稿、固定尺寸、提示词滚动、高亮、互斥、补建高级参数与刷新、弹窗 AI 一句话改配置、助手批量写入一次撤销');
  } catch (e) {
    /* 页面里的报错要一并报出来：这条判据盯的是「点下去有没有反应」，
       引擎起不来时静默超时最费时间。 */
    if (page && page.errors && page.errors.length) console.error('页面错误：\n' + page.errors.join('\n'));
    throw e;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (proxy) await proxy.stop().catch(() => {});
  }
})().catch(e => { console.error('✗ ' + (e && e.message || e)); process.exit(1); });
