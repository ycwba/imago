#!/usr/bin/env node
/* 拆分镜的「型号与配置」编排层（web/director/shot-cfg.js）：目录 / 目录文本 / 动态字段 /
   归一（含 strict 拒绝）/ 接续回落 / 时长夹取 / 唯一写入口 / 报价参数与分组键。
   ⚠ 这里装的是**真的** gen-forms.js（vm 里只补 window / localStorage 这些宿主）：
   动态配置那一格（`options.looks`）在代码里没有任何一张表认得它 ——
   它能出现在目录文本、配置项、提交体与报价体，正是这条判据要证明的那件事。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

/* ---------- 装 gen-forms.js（AdvParams / AdvExtras 的真身） ---------- */
const ctx = {
  console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {},
  Promise, JSON, Math, Date, Number, String, Object, Array, Map, Set, WeakMap, WeakSet, RegExp, Error,
  URL, URLSearchParams, encodeURIComponent, decodeURIComponent, isFinite,
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  navigator: { userAgent: 'node' },
  location: { href: 'http://localhost:5175/' },
  document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
    createElement: () => ({ style: {}, dataset: {}, appendChild() {}, setAttribute() {} }) },
  fetch: () => Promise.reject(new Error('no net')),
  btoa: s => Buffer.from(s, 'binary').toString('base64'),
  atob: s => Buffer.from(s, 'base64').toString('binary'),
  Blob: class {}, FileReader: class {},
  esc: s => String(s == null ? '' : s),
  errText: e => String((e && e.message) || e || ''),
  LS: { get: () => '', set() {}, setJson() {}, json: (k, d) => d },
};
ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
ctx.addEventListener = () => {}; ctx.removeEventListener = () => {}; ctx.dispatchEvent = () => {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'web/domain/gen-forms.js'), 'utf8'), ctx,
  { filename: 'web/domain/gen-forms.js' });
assert.ok(ctx.AdvParams && ctx.AdvExtras, 'gen-forms.js 没装起来：AdvParams / AdvExtras 缺失');
/* shot-cfg 通过 window.* 取公共层；Capabilities 这一层本判据只给最小桩（它自己的判据另有测试）。 */
ctx.Capabilities = {};
globalThis.window = ctx;

const ShotCfg = await import('../web/director/shot-cfg.js');

/* ---------- 一份声明：`looks` 是虚构的配置键（代码里没人认识它） ---------- */
const groups = [{
  id: 'probe', name: '探针视频', displayName: '探针', keyId: 'probe',
  create: {
    topBools: { auto_polish: { label: '自动润色', def: false } },
    shapeFields: {
      upscale: { label: '超分', kind: 'select', from: 'caps.upscale' },
      /* 平台级非布尔字段（拾帧的 seed / steps 那一类）：没有 only / need / from，
         任何一档都该出现在目录文本、配置项、摘要与写入口里。 */
      seed: { kind: 'int', label: '随机种子', min: 0, max: 4294967295 },
    },
  },
  models: [
    { id: 'shot-a', name: 'A 型', options: {
      tiers: ['fast', 'quality'], resolutions: ['720p', '1080p'],
      aspect_ratios: ['16:9', '9:16'], durations: [4, 12], max_outputs: 2,
      defaults: { tier: 'quality', resolution: '1080p' },
      bools: { generate_audio: { def: true } },
      inputSpecs: [{ role: 'first_frame', max: 1 }, { role: 'last_frame', max: 1 }],
      looks: ['cinematic', 'anime'],
      fields: { looks: { label: '风格' } },
    } },
    { id: 'shot-b', name: 'B 型', options: {
      durations: [2, 5], aspect_ratios: ['1:1'], inputSpecs: [],
    } },
  ],
}, {
  id: 'other', name: '另一家', displayName: '另一家',
  models: [{ id: 'shot-a', name: '同名型号', options: { durations: [3, 6] } }],
}];

const cat = ShotCfg.catalogOf(groups);
assert.equal(cat.list.length, 3);
assert.ok(cat.byKey.get('probe/shot-a'), '全名索引');
assert.ok(cat.byKey.get('other/shot-a'));
assert.equal(cat.byId.has('shot-a'), false, '型号 id 不唯一时不进 byId（按裸 id 认人会认到别家）');
assert.equal(cat.byId.get('shot-b').provider, 'probe');
assert.equal(cat.byKey.get('probe/shot-a').first, true);
assert.equal(cat.byKey.get('probe/shot-b').first, false);
assert.equal(cat.byKey.get('probe/shot-a').max, 12);

/* ---------- 目录文本：声明里有什么写什么，虚构配置也在 ---------- */
const text = ShotCfg.modelsText(cat);
assert.ok(text.includes('探针 · A 型（probe/shot-a）'), '每一行都要带能照抄的型号键：' + text);
assert.ok(text.includes('tier fast/quality'), text);
assert.ok(text.includes('duration 4–12 秒'), text);
assert.ok(text.includes('looks cinematic/anime'), '虚构的声明型配置要出现在目录文本里：' + text);
assert.ok(text.includes('可接首帧'), text);
assert.ok(!/B 型[^\n]*可接首帧/.test(text), '不能接首帧的型号不写这一句');
/* 高级三排也要进目录文本：型号布尔 / 平台顶层开关 / 平台级非布尔字段。
   以前 `modelsText` 只拼 `fieldsOf`（标准字段 + 型号级数组配置），seed / steps / turbo
   这类名字 AI 根本看不到 —— 用户说「统一随机种子」它也无从下笔。 */
assert.ok(text.includes('generate_audio 开/关'), '型号布尔要进目录文本：' + text);
assert.ok(text.includes('auto_polish 开/关'), '平台顶层开关要进目录文本：' + text);
assert.ok(text.includes('seed 0–4294967295'), '平台级形状字段要进目录文本：' + text);

/* ---------- 配置项：标准字段 + 通用的那一格 ---------- */
const flds = ShotCfg.fieldsOf({ model: 'probe/shot-a' }, cat);
const byKey = new Map(flds.map(f => [f.key, f]));
assert.ok(byKey.has('tier') && byKey.has('resolution') && byKey.has('aspect_ratio'));
assert.ok(!byKey.has('duration'), '时长由镜头那一格管，不在配置行里再画一遍');
assert.ok(!byKey.has('count'), '条数由用户控制，不在配置行里');
const looks = byKey.get('looks');
assert.equal(looks.standard, false);
assert.equal(looks.label, '风格');
assert.deepEqual(looks.list, ['cinematic', 'anime']);
assert.equal(looks.value, 'cinematic', '没给值时按声明的第一项');
assert.equal(byKey.get('tier').value, 'quality', '标准字段按声明的默认值');

/* ---------- 归一：型号 + 标准字段 + 虚构配置 + 高级开关 ---------- */
{
  const r = ShotCfg.normalize({ model: 'probe/shot-a', duration: 20, params: {
    tier: 'fast', resolution: '720p', looks: 'anime',
    generate_audio: false, auto_polish: true, upscale: '2x',
  } }, { catalog: cat });
  const c = r.cfg;
  assert.equal(c.model, 'shot-a');
  assert.equal(c.modelChosen, true);
  assert.equal(c.tier, 'fast');
  assert.equal(c.res, '720p');
  assert.equal(c.ar, '16:9', '没给的标准字段按声明默认补齐');
  assert.equal(c.opts.looks, 'anime');
  assert.equal(c.adv.bools.bool_generate_audio, '0');
  assert.equal(c.adv.topBools.auto_polish, true);
  assert.equal(c.adv.shape.upscale, '2x');
  assert.equal(c.dur, 12, '时长按型号上限夹取');
  assert.ok(r.notes.some(x => /上限夹到 12/.test(x)), JSON.stringify(r.notes));
  const sum = ShotCfg.summaryOf(c, cat);
  assert.ok(sum.includes('探针 · A 型') && sum.includes('风格 anime') && sum.includes('12 秒'), sum);
}

/* ---------- 平台级形状字段：归一 / 摘要 / 审查弹窗三处都认 ---------- */
{
  const r = ShotCfg.normalize({ model: 'probe/shot-a', params: { seed: 12345 } }, { catalog: cat });
  assert.equal(r.cfg.adv.shape.seed, 12345, 'seed 按声明写进 adv.shape，不再当「这个型号没有这一项」');
  const sum = ShotCfg.summaryOf(r.cfg, cat);
  assert.ok(sum.includes('随机种子 12345'), '摘要要印出种子：' + sum);
  const adv = ShotCfg.advDeclsOf(r.cfg, cat);
  const seed = adv.shape.find(x => x.key === 'seed');
  assert.ok(seed, '审查弹窗的高级区要画得出种子');
  assert.equal(seed.value, '12345');
}

/* ---------- 归一：认不出 / 越界 / 不认识的键（非 strict 记一条，strict 当场拒） ---------- */
{
  const r = ShotCfg.normalize({ model: 'nope', params: { looks: 'doc' } }, { catalog: cat, base: { model: 'probe/shot-b' } });
  assert.equal(r.cfg.model, 'shot-b', '认不出型号 → 回落这一镜原来的型号');
  assert.ok(r.notes.some(x => /不在这一次的型号里/.test(x)), JSON.stringify(r.notes));
  assert.equal(r.cfg.opts.looks, undefined, '回落后的型号没有 looks 这一项');

  const bad = ShotCfg.normalize({ model: 'probe/shot-a', params: { looks: 'doc' } }, { catalog: cat });
  assert.equal(bad.cfg.opts.looks, undefined);
  assert.ok(bad.notes.some(x => /不在取值里/.test(x)), JSON.stringify(bad.notes));

  const junk = ShotCfg.normalize({ model: 'probe/shot-a', params: { mystery: 1 } }, { catalog: cat });
  assert.equal(junk.cfg.opts.mystery, undefined, '不认识的键不进 opts');
  assert.equal(junk.cfg.tier, 'quality', '给了型号 = 按该型号的默认值补齐标准字段');
  assert.ok(junk.notes.some(x => /mystery/.test(x)), JSON.stringify(junk.notes));

  assert.throws(() => ShotCfg.normalize({ model: 'probe/shot-a', params: { mystery: 1 } }, { catalog: cat, strict: true }),
    /这个型号没有这一项[\s\S]*looks[\s\S]*seed/, 'strict 要拒并列出实际可用的键（含高级三排）');
  assert.throws(() => ShotCfg.normalize({ model: 'nope' }, { catalog: cat, strict: true }),
    /没有「nope」这个型号/);
  assert.throws(() => ShotCfg.normalize({ model: 'probe/shot-a', params: { count: 3 } }, { catalog: cat, strict: true }),
    /生成条数由用户控制/);
  assert.throws(() => ShotCfg.normalize({ model: 'probe/shot-a', params: { duration: 5 } }, { catalog: cat, strict: true }),
    /时长写顶层 duration/);
}

/* ---------- 接续：不收首帧的型号回落，并记成程序代选 ---------- */
{
  const r = ShotCfg.normalize({ model: 'probe/shot-b', chain: 'tail' }, { catalog: cat });
  assert.equal(r.cfg.model, 'shot-a');
  assert.equal(r.cfg.modelChosen, false);
  assert.equal(r.cfg.modelAuto, 'chain');
  assert.ok(r.notes.some(x => /不收/.test(x)), JSON.stringify(r.notes));
  assert.throws(() => ShotCfg.normalize({ model: 'probe/shot-b', chain: 'tail' }, { catalog: cat, strict: true }),
    /不收首帧/);
}

/* ---------- 空配置：既没型号也没参数 = 不动这一镜 ---------- */
assert.equal(ShotCfg.normalize({ duration: 6 }, { catalog: cat }).cfg, null);
assert.equal(ShotCfg.normalize({ params: {} }, { catalog: cat }).cfg, null);

/* ---------- 「把型号照抄回来」不许把这一镜手挑的配置抹成默认值 ---------- */
{
  const base = { model: 'probe/shot-a', modelKey: 'probe/shot-a', tier: 'fast', res: '720p',
    opts: { looks: 'anime' }, adv: { bools: { bool_generate_audio: '0' }, topBools: {}, shape: {} }, dur: 5 };
  const same = ShotCfg.normalize({ model: 'probe/shot-a' }, { catalog: cat, base: base });
  assert.equal(same.cfg, null, '型号没变、也没给参数 → 不动这一镜');
  const sameDur = ShotCfg.normalize({ model: 'probe/shot-a', duration: 8 }, { catalog: cat, base: base });
  assert.equal(sameDur.cfg.onlyDur, true, '只给时长 → 只落时长');
  assert.equal(sameDur.cfg.dur, 8);
  assert.equal(sameDur.cfg.opts.looks, 'anime', '只改时长那份仍带着底稿的配置（估价不失真）');
  const durOnly = ShotCfg.normalize({ duration: 7 }, { catalog: cat, base: base, allowDurOnly: true });
  assert.equal(durOnly.cfg.onlyDur, true);
  assert.equal(durOnly.cfg.dur, 7);
  assert.equal(ShotCfg.normalize({ duration: 7 }, { catalog: cat, base: base }).cfg, null,
    '拆分镜那一路只给时长 = 不动配置（时长由镜头那一格落）');
  const def = { vid: 'c9', model: 'probe/shot-a', tier: 'fast', res: '720p', dur: 5,
    opts: { looks: 'anime' }, adv: { bools: {}, topBools: {}, shape: {} } };
  ShotCfg.applyToTake(def, sameDur.cfg);
  assert.equal(def.dur, 8);
  assert.deepEqual(def.opts, { looks: 'anime' }, '只改时长不碰 opts');
  assert.equal(def.tier, 'fast', '只改时长不碰标准字段');
}

/* ---------- 唯一写入口：写到候选上（标准字段落点 / opts / adv / 型号） ---------- */
{
  const def = { vid: 'c1', prompt: '', dur: 4, model: '', modelAuto: '', opts: { old: 'x' },
    adv: { bools: { bool_old: '1' }, topBools: {}, shape: {} }, tier: 'fast', res: '720p', ar: '16:9' };
  const c = ShotCfg.normalize({ model: 'probe/shot-a', duration: 9, params: {
    tier: 'quality', looks: 'cinematic', generate_audio: true } }, { catalog: cat }).cfg;
  ShotCfg.applyToTake(def, c);
  assert.equal(def.model, 'shot-a');
  assert.equal(def.modelAuto, '', '明确点名的型号不留「程序代选」标记');
  assert.equal(def.tier, 'quality');
  assert.equal(def.res, '1080p');
  assert.deepEqual(def.opts, { looks: 'cinematic' }, 'opts 整份替换：旧键不留在候选上');
  assert.equal(def.adv.bools.bool_generate_audio, '1');
  assert.equal(def.adv.bools.bool_old, undefined);
  assert.equal(def.dur, 9);
}

/* ---------- 报价：标准字段 + 顶层开关 + 泛型参数（型号布尔 + opts） ---------- */
{
  const c = ShotCfg.normalize({ model: 'probe/shot-a', duration: 8, params: {
    tier: 'fast', looks: 'anime', generate_audio: false, auto_polish: true, upscale: '2x' } },
  { catalog: cat }).cfg;
  const q = ShotCfg.quoteArgsOf(c, cat, { count: 2 });
  assert.equal(q.entry.key, 'probe/shot-a');
  assert.equal(q.prov.id, 'probe');
  assert.equal(q.body.count, 2);
  assert.equal(q.body.duration, 8);
  assert.equal(q.body.tier, 'fast');
  assert.equal(q.body.res, '1080p');
  assert.equal(q.body.topBools.auto_polish, true);
  assert.equal(q.body.upscale, '2x', '形状字段走 body 顶层');
  assert.equal(q.body.params.looks, 'anime', '声明型配置走泛型 params 通道');
  assert.equal(q.body.params.generate_audio, false, '型号布尔也走 params');
  const k1 = ShotCfg.quoteKeyOf(c, cat);
  const c2 = ShotCfg.normalize({ model: 'probe/shot-a', duration: 8, params: {
    tier: 'fast', looks: 'cinematic', generate_audio: false, auto_polish: true, upscale: '2x' } },
  { catalog: cat }).cfg;
  assert.notEqual(k1, ShotCfg.quoteKeyOf(c2, cat), '配置一变，报价分组键就变');
  assert.equal(k1, ShotCfg.quoteKeyOf(JSON.parse(JSON.stringify(c)), cat), '同一份配置的键稳定');
}

/* ---------- 高级声明：审查弹窗「高级 (N)」的三排 ---------- */
{
  const c = ShotCfg.normalize({ model: 'probe/shot-a' }, { catalog: cat }).cfg;
  const adv = ShotCfg.advDeclsOf(c, cat);
  assert.deepEqual(adv.bools.map(x => x.key), ['generate_audio']);
  assert.deepEqual(adv.topBools.map(x => x.key), ['auto_polish']);
  assert.deepEqual(adv.shape.map(x => x.key), ['upscale', 'seed']);
  assert.equal(adv.count, 4);
  assert.equal(adv.bools[0].on, true, '没动过按声明默认');
}

/* ---------- 批量选择：一次只改点名的格，其余整份摊平后按声明认领 ---------- */
const mkTake = over => Object.assign({
  vid: 'tk', prompt: '一句提示词', model: 'shot-a', provider: 'probe', modelAuto: '', combo: '',
  dur: 5, tier: 'fast', res: '720p', ar: '16:9', quality: 'hd', format: 'mp4',
  opts: { looks: 'cinematic' },
  adv: { bools: { bool_generate_audio: '1' }, topBools: { auto_polish: true }, shape: { seed: 7 } },
}, over || {});
{
  const src = mkTake();
  const r = ShotCfg.applyChoice(src, { params: { looks: 'anime' } }, { catalog: cat });
  assert.equal(r.take.opts.looks, 'anime', '只改一格');
  assert.equal(r.take.tier, 'fast', '没点名的档位不按默认重写');
  assert.equal(r.take.res, '720p');
  assert.equal(r.take.dur, 5);
  assert.equal(r.take.adv.shape.seed, 7, '高级项原样带着');
  assert.equal(src.opts.looks, 'cinematic', '纯件不改传入的候选');
  const other = mkTake({ vid: 'other' });
  const r2 = ShotCfg.applyChoice(other, { params: { looks: 'anime' } }, { catalog: cat });
  assert.equal(r2.take.opts.looks, 'anime');
  assert.equal(src.opts.looks, 'cinematic', '一次选择只影响递进去的这一条');
  assert.deepEqual(ShotCfg.applyChoice(src, {}, { catalog: cat }).cfg, null, '空选择 = 不动这一镜');
}
/* 换型号：旧型号的配置按新声明清掉，秒数 / 比例按新型号夹，notes 只报这一件事。 */
{
  const src = mkTake({ dur: 11 });
  const r = ShotCfg.applyChoice(src, { model: 'probe/shot-b', dur: 11 }, { catalog: cat });
  assert.equal(r.take.model, 'shot-b');
  assert.equal(r.take.opts.looks, undefined, 'B 型没有 looks：旧键清掉');
  assert.equal(r.take.adv.bools.bool_generate_audio, undefined, 'B 型没有型号布尔：旧键清掉');
  assert.equal(r.take.ar, '1:1', '比例按新声明回落');
  assert.equal(r.take.dur, 5, '时长按新声明上限夹');
  assert.equal(ShotCfg.applyChoice(src, { model: 'probe/shot-b' }, { catalog: cat }).take.dur, 11,
    '没点时长就不动它：调用方已按新型号重算过，这里不再用区间覆盖离散取值');
  assert.ok(r.notes.some(n => /looks/.test(n)), JSON.stringify(r.notes));
}
/* 只改时长：只落秒数，标准字段 / opts / adv 一个字不动。 */
{
  const r = ShotCfg.applyChoice(mkTake(), { dur: 10 }, { catalog: cat });
  assert.equal(r.take.dur, 10);
  assert.equal(r.take.tier, 'fast');
  assert.equal(r.take.opts.looks, 'cinematic');
  assert.equal(r.take.adv.shape.seed, 7);
  assert.equal(r.cfg.onlyDur, true, '只改时长走 onlyDur，写入口只落秒数');
}
/* 清一格：空值 = 不统一 / 清掉这一项。 */
{
  const r = ShotCfg.writeParam(mkTake(), cat, 'looks', '', { catalog: cat });
  assert.equal(r.cfg.opts.looks, undefined, '空值 = 清掉这一格');
  assert.equal(r.cfg.tier, 'fast', '其余配置原样保留');
  const r2 = ShotCfg.writeParam(mkTake(), cat, 'looks', 'anime', { catalog: cat });
  assert.equal(r2.cfg.opts.looks, 'anime');
}
/* 指纹 / 报价键：配置一变就变，提示词与 vid 不掺和；型号空时按 fallback 补一型。 */
{
  const a = mkTake(), b = mkTake({ opts: { looks: 'anime' } });
  assert.notEqual(ShotCfg.cfgStampOf(a, cat), ShotCfg.cfgStampOf(b, cat), '配置变了指纹就变');
  assert.equal(ShotCfg.cfgStampOf(a, cat), ShotCfg.cfgStampOf(mkTake({ vid: 'v2', prompt: '别的句子' }), cat),
    '文字与 vid 不进配置指纹');
  const q1 = ShotCfg.quoteKeyOfTake(mkTake({ model: '', provider: '' }), cat, { id: 'shot-b', provider: 'probe' });
  const q2 = ShotCfg.quoteKeyOfTake(mkTake({ model: '', provider: '', opts: { looks: 'anime' } }), cat,
    { id: 'shot-b', provider: 'probe' });
  assert.ok(q1 && q1 !== q2, '型号空时按补出的型号分组，配置不同仍不同键');
  const qcat = ShotCfg.catalogOf([{ id: 'q', models: [{ id: 'm', options: {
    durations: [5], tiers: ['a'], resolutions: ['x'], aspect_ratios: ['y'], sizes: ['s'],
    output_formats: ['mp4'], qualities: ['hd', 'uhd'] } }] }]);
  const qa = ShotCfg.normalize({ model: 'q/m', params: { quality: 'hd' } }, { catalog: qcat }).cfg;
  const qb = ShotCfg.normalize({ model: 'q/m', params: { quality: 'uhd' } }, { catalog: qcat }).cfg;
  assert.notEqual(ShotCfg.quoteKeyOf(qa, qcat), ShotCfg.quoteKeyOf(qb, qcat), 'SPEC 里的 quality 也进报价键');
}
/* 整份搬运：目标上多出来的标准键要删；三排只由 AdvExtras 画。 */
{
  const target = mkTake({ quality: 'old', format: 'webm' });
  ShotCfg.copyCfgTo(target, ShotCfg.normalize({ model: 'probe/shot-a' }, { catalog: cat }).cfg, cat);
  assert.equal(target.quality, undefined, '新型号没声明画质：旧值不留');
  assert.equal(target.format, undefined, '新型号没声明格式：旧值不留');
  const html = ShotCfg.advHtmlOf(mkTake(), cat);
  assert.ok(html.includes('data-sf="seed"'), '高级三排的 HTML 仍由 AdvExtras 出：' + html);
}
/* AI / 助手的配置改动：类型归一，不在这里认键。 */
{
  const s = ShotCfg.changeSpecOf({ scope: 'listed', shotIds: ['s1-2'], model: 'probe/shot-a',
    duration: '8.4', params: { seed: '123', looks: 'anime', nested: { a: 1 } },
    overrides: [{ shotId: 's2-1', duration: 'x', params: { tier: 'fast' } }] });
  assert.equal(s.scope, 'listed');
  assert.deepEqual(s.shotIds, ['s1-2']);
  assert.equal(s.spec.duration, 8);
  assert.deepEqual(s.spec.params, { seed: '123', looks: 'anime', nested: '[object Object]' });
  assert.equal(s.overrides[0].duration, null, '非数时长不当成 0 秒');
  assert.deepEqual(s.overrides[0].params, { tier: 'fast' });
}

/* ---------- 型号池：多选型号 → 每镜按素材自动匹配 ---------- */
{
  /* 能力层的最小桩：这一族有两种输入模式、两种收得下素材的型号
     （判据本身另有测试，这里只把「模式 / role」这两件事摆出来）。 */
  ctx.Capabilities = {
    roleZh: r => ({ first_frame: '开头画面', last_frame: '结尾画面', reference_image: '参考图' }[r] || r),
    specs: m => {
      const modes = m.modes || [], out = [];
      if (modes.includes('first_last_frame')) out.push({ role: 'first_frame', min: 0, max: 1 }, { role: 'last_frame', min: 0, max: 1 });
      return out;
    },
    combos: m => (m.options.combos || []),
    comboLabel: c => c.label || c.id,
    comboOf: (m, id) => (m.options.combos || []).find(c => c.id === id) || null,
    comboCovering: (m, roles) => (m.options.combos || [])
      .find(c => (roles || []).every(r => (c.roles || []).some(x => x.role === r))) || null,
    fallbackCombo: (m, id, roles) => {
      const list = m.options.combos || [];
      if (!list.length) return '';
      if (id && list.some(c => c.id === id)) return id;
      const fit = list.find(c => (roles || []).every(r => (c.roles || []).some(x => x.role === r)));
      return (fit || list[0]).id;
    },
  };
  const poolCat = ShotCfg.catalogOf([{
    id: 'pv', name: '池子平台', displayName: '池子平台',
    models: [
      { id: 'pv-frame', name: '首帧型', modes: ['first_last_frame'], options: {
        durations: [2, 6], resolutions: ['720p'], aspect_ratios: ['16:9'],
        combos: [
          { id: 'text', mode: 'text_to_video', label: '纯文字', roles: [] },
          { id: 'frame', mode: 'first_last_frame', label: '首帧', roles: [{ role: 'first_frame', min: 1, max: 1 }] },
        ] } },
      { id: 'pv-text', name: '纯字型', modes: ['text_to_video'], options: {
        durations: [2, 6], resolutions: ['720p'], aspect_ratios: ['16:9'],
        combos: [{ id: 'text', mode: 'text_to_video', label: '纯文字', roles: [] }] } },
    ] }]);

  /* 带首帧的那一镜落到收首帧的那一型（池子里另一型收不下就被剔掉）。 */
  const m1 = ShotCfg.matchModelOf(poolCat, ['pv/pv-text', 'pv/pv-frame'], ['first_frame'], '');
  assert.equal(m1.key, 'pv/pv-frame', '带首帧的镜头落到收首帧的型号');
  assert.equal(m1.why, '');
  /* 池子里没有收得下的型号 → 说清缺哪一项（role 名走公共层）。 */
  const m2 = ShotCfg.matchModelOf(poolCat, ['pv/pv-text'], ['first_frame'], '');
  assert.equal(m2.key, '', '配不上就没有型号');
  assert.match(m2.why, /所选型号都不收/, '落选原因说清楚：' + m2.why);
  assert.match(m2.why, /开头画面/, '落选原因点出缺哪一项：' + m2.why);
  /* 这一镜自己的型号还在池子里 → 用回它（用户挑过的不被统一配置换掉）。 */
  const m3 = ShotCfg.matchModelOf(poolCat, ['pv/pv-text', 'pv/pv-frame'], [], 'pv/pv-frame');
  assert.equal(m3.key, 'pv/pv-frame', '自己的型号还在池子里就留在它上面');
  /* 自己的型号不在池子里 → 按勾选先后。 */
  const m4 = ShotCfg.matchModelOf(poolCat, ['pv/pv-text', 'pv/pv-frame'], [], 'pv/别的');
  assert.equal(m4.key, 'pv/pv-text', '按勾选先后取第一个收得下的');

  /* 池子里的模式并集：同一个 role 签名在几家都算同一档。 */
  const combos = ShotCfg.poolCombosOf(poolCat, ['pv/pv-frame', 'pv/pv-text']);
  const text = combos.find(c => c.id === 'text');
  const frame = combos.find(c => c.id === 'frame');
  assert.ok(text && frame, '池子里的模式都列出来了');
  assert.equal(text.owners.length, 2, '两家都有「纯文字」这一档 → 并成一项');
  assert.equal(frame.owners.length, 1, '只有一家有「首帧」这一档');
  /* 统一模式解析到某一型：id 命中 → role 签名命中 → 按素材回落（并记回落）。 */
  assert.equal(ShotCfg.comboForShotOf({ id: 'frame', roles: ['first_frame'] },
    poolCat.byKey.get('pv/pv-frame'), ['first_frame']).id, 'frame', '同一个型号上按 id 命中');
  const fell = ShotCfg.comboForShotOf({ id: 'frame', roles: ['first_frame'] },
    poolCat.byKey.get('pv/pv-text'), []);
  assert.equal(fell.id, 'text', '这一型没有那一档 → 落回它自己的那一档');
  assert.equal(fell.fellBack, true, '回落要记一笔（界面上说「按型号回落」）');
  assert.equal(ShotCfg.comboForShotOf(null, poolCat.byKey.get('pv/pv-text'), []).fellBack, false,
    '没点名模式就不算回落');

  /* 配置项取并集：同一格在几家都有 → 一格，记下哪几型认领它。 */
  const flds = ShotCfg.poolFieldsOf(poolCat, ['pv/pv-frame', 'pv/pv-text'], {});
  const res = flds.find(f => f.key === 'resolution');
  assert.ok(res, '两型都声明的画质档在并集里');
  assert.equal(res.owners.length, 2, '并集那一格记着哪几型认领它');
  /* 稀疏取值：只显示用户真填过的（空 = 不统一），不拿声明默认冒充已统一。 */
  const sparse = ShotCfg.sparseFieldsOf(flds, { resolution: '720p' });
  assert.equal(sparse.find(f => f.key === 'resolution').value, '720p', '填过的那格显示填的值');
  assert.equal(sparse.find(f => f.key === 'aspect_ratio').value, '', '没填的那格是空的（不统一）');
}

/* 型号键（平台/型号）要跟着落到候选上：只落裸 id 时两家同名会认到别家去。 */
{
  const c = ShotCfg.normalize({ model: 'probe/shot-a' }, { catalog: cat }).cfg;
  const take = {};
  ShotCfg.applyToTake(take, c);
  assert.equal(take.modelKey, 'probe/shot-a', '型号键跟着落盘');
  assert.equal(take.model, 'shot-a', '裸 id 也照旧落');
  const other = ShotCfg.normalize({ model: 'other/shot-a' }, { catalog: cat }).cfg;
  const take2 = {};
  ShotCfg.applyToTake(take2, other);
  assert.equal(take2.modelKey, 'other/shot-a', '换型号时旧键跟着换');
}

console.log('✓ director-shot-cfg 全部通过');
