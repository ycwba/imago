#!/usr/bin/env node
/* 文字 AI 的多模态判定与随附素材：
   ① 能力字段：input_modalities / 布尔开关 / 能力数组 → 图片 / 声音 / 视频三类；
   ② 判定优先级：设置页手动指定 > 接口字段 > 平台声明 > 不支持；
   ③ content part 形状：image_url / input_audio / video_url 与平台可声明的两种替换形状；
   ④ 编号说明按类各数各的；润色提示里说清附了哪几类；
   ⑤ prepareMedia 只放行能力支持的那几类，并逐条报出「没带 / 为什么」。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

let n = 0;
const ok = (c, m) => { n += 1; assert.ok(c, m); };

/* ---- 加载真实的 text-ai.js ESM 门面（域文件在 web/domain/text-ai/，只要一个 window 壳）---- */
const store = new Map();
const ctx = {
  window: {
    LS: {
      get: k => (store.has(k) ? store.get(k) : ''),
      set: (k, v) => store.set(k, v),
    },
    Store: { read: () => [], write: () => {}, sweep: () => 0 },
    Api: { errorMessage: () => 'err', modelRows: () => [] },
    TplVars: { fill: (tpl, vals) => String(tpl == null ? '' : tpl).replace(/\{(\w+)\}/g, (m, k) => {
      const v = vals && vals[k];
      return (v == null || v === '') ? m : String(v);
    }) },
  },
  console,
};
globalThis.window = ctx.window;
await import(new URL('../web/domain/text-ai.js', import.meta.url).href);
const TextAI = ctx.window.TextAI;
ok(TextAI && Array.isArray(TextAI.MEDIA_KINDS) && TextAI.MEDIA_KINDS.length === 3, 'text-ai.js 门面没能加载出多模态判定');

/* ---- ① 能力字段 ---- */
const D = m => TextAI.detectModalities(m);
ok(D({ input_modalities: ['text', 'image'] }).image === true, 'input_modalities 里的 image 要认成支持图片');
ok(D({ input_modalities: ['text', 'image'] }).audio === false, 'input_modalities 没写 audio 就是不吃声音');
ok(D({ architecture: { input_modalities: ['text', 'audio', 'video'] } }).audio === true
  && D({ architecture: { input_modalities: ['text', 'audio', 'video'] } }).video === true, 'architecture.input_modalities 也要认');
ok(D({ supports_video: true }).video === true, 'supports_video 布尔要认');
ok(D({ capabilities: ['vision', 'audio', 'video'] }).image === true
  && D({ capabilities: ['vision', 'audio', 'video'] }).audio === true
  && D({ capabilities: ['vision', 'audio', 'video'] }).video === true, '能力数组里的三种写法都要认');
ok(D({ input_modalities: ['text', 'vision'] }).image === true, 'vision 是图片那一类的同义词');
ok(D({}).image === null && D({}).audio === null && D({}).video === null, '没给任何信号时返回 null（交给下一级判定）');

/* ---- ② 判定优先级 ---- */
const prov = { id: 'p1', keyId: 'p1', name: '测试家', models: [{ id: 'm-no' }, { id: 'm-decl', vision: true, audio: false, video: true }] };
TextAI._meta = { 'm-meta': { image: true, audio: true, video: false, fields: { image: 'input_modalities' } } };
TextAI._metaFor = 'p1';
let r = TextAI.media(null, prov, 'm-meta');
ok(r.image.ok && r.audio.ok && !r.video.ok, '接口字段：三类各按自己的值判');
ok(/接口字段 input_modalities/.test(r.image.why), '图片的 why 要指出是哪个字段说的');
/* 型号自己的输入能力覆盖（ModelPrefs）优先于账号级旧开关与接口字段。 */
ctx.window.ModelPrefs = { mediaOf: (p2, id) => (id === 'm-meta' ? { video: 'off', audio: 'on' } : {}) };
r = TextAI.media(null, prov, 'm-meta');
ok(!r.video.ok && /这个型号手动指定不支持/.test(r.video.why), '型号级覆盖：视频设为不支持');
ok(r.audio.ok && /这个型号手动指定支持/.test(r.audio.why), '型号级覆盖：声音设为支持');
delete ctx.window.ModelPrefs;
r = TextAI.media(null, prov, 'm-decl');
ok(r.image.ok && !r.audio.ok && r.video.ok, '接口没这型号时用平台声明（vision/audio/video）');
r = TextAI.media(null, prov, 'm-no');
ok(!r.image.ok && /都没说/.test(r.image.why), '三级都没说 → 不支持，并说清没声明');
store.set('sk_text_video', 'on');
r = TextAI.media(null, prov, 'm-meta');
ok(r.video.ok && /设置里已开启/.test(r.video.why), '设置页手动开启要压过接口字段');
store.set('sk_text_audio', 'off');
r = TextAI.media(null, prov, 'm-meta');
ok(!r.audio.ok && /设置里已关闭/.test(r.audio.why), '设置页手动关闭要压过接口字段');
store.clear();
/* 异步版沿用同一份内存能力（不重新拉接口） */
const asyncMedia = await (async () => {
  TextAI.rawModels = async () => { throw new Error('不该在能力已就位时回源'); };
  return await TextAI.mediaAsync(null, prov, 'm-meta');
})();
ok(asyncMedia.image.ok && asyncMedia.audio.ok, 'mediaAsync 在内存能力就位时直接用，不回源');

/* ---- ③ content part 形状 ---- */
const img = TextAI._mediaParts({ kind: 'image', url: 'data:image/jpeg;base64,AAA' }, prov);
ok(img.length === 1 && img[0].type === 'image_url' && img[0].image_url.url.indexOf('data:image') === 0, '图片走 image_url');
const au = TextAI._mediaParts({ kind: 'audio', url: 'data:audio/wav;base64,QUJD' }, prov);
ok(au.length === 1 && au[0].type === 'input_audio' && au[0].input_audio.data === 'QUJD' && au[0].input_audio.format === 'wav',
  '声音默认走 input_audio（纯 base64 + 格式）');
const au2 = TextAI._mediaParts({ kind: 'audio', url: 'data:audio/mpeg;base64,QUJD' }, { mediaInput: { audio: 'audio_url' } });
ok(au2.length === 1 && au2[0].type === 'audio_url', '平台声明 audio_url 时换成那个形状');
const vi = TextAI._mediaParts({ kind: 'video', url: 'data:video/mp4;base64,QUJD' }, prov);
ok(vi.length === 1 && vi[0].type === 'video_url', '视频默认走 video_url');
const vi2 = TextAI._mediaParts({ kind: 'video', url: 'data:video/mp4;base64,QUJD' }, { mediaInput: { video: 'input_video' } });
ok(vi2.length === 1 && vi2[0].type === 'input_video' && vi2[0].input_video.format === 'mp4', '平台声明 input_video 时换成 base64 + 格式');

/* ---- ③-b 一轮真正发出去的正文：三类素材按能力合并进 content[] ---- */
TextAI._meta = { 'm-multi': { image: true, audio: true, video: true } };
TextAI._metaFor = 'p1';
const built = await TextAI._body(null, { id: 'p1', keyId: 'p1', name: '测试家' }, '系统', '正文', {
  model: 'm-multi',
  media: [
    { kind: 'image', label: '图', url: 'data:image/jpeg;base64,AAA' },
    { kind: 'audio', label: '声', url: 'data:audio/wav;base64,QUJD' },
    { kind: 'video', label: '片', url: 'data:video/mp4;base64,QUJD' },
  ],
});
const content = built.body.messages[1].content;
ok(Array.isArray(content) && content.length === 4 && content[0].type === 'text'
  && content.slice(1).map(x => x.type).join(',') === 'image_url,input_audio,video_url',
  '正文之后按顺序接三类素材：' + JSON.stringify(content.map(x => x.type)));
ok(/图1 = 图/.test(content[0].text) && /视频1 = 片/.test(content[0].text) && /音频1 = 声/.test(content[0].text),
  '正文末尾带三类素材的编号说明');

/* ---- ④ 编号说明与润色提示 ---- */
const legend = TextAI.mediaLegend([
  { kind: 'image', label: '图·首帧' }, { kind: 'video', label: '参考视频' }, { kind: 'image', label: '图·尾帧' }, { kind: 'audio', label: '参考音频' },
]);
ok(/图1 = 图·首帧/.test(legend) && /视频1 = 参考视频/.test(legend) && /图2 = 图·尾帧/.test(legend) && /音频1 = 参考音频/.test(legend),
  '三类各按自己的顺序编号');
const pe = TextAI.polishExtra({ media: [{ kind: 'image' }, { kind: 'video' }] });
ok(pe.some(x => /图片 \/ 视频/.test(x) && /随附素材/.test(x)), '有素材时要说清附了哪几类');
ok(TextAI.polishExtra({ images: [{ label: 'a' }] }).some(x => /图片/.test(x)), '老的 images 入口也要说「图片」');
ok(TextAI.polishExtra({ text: '@参考图1 和 @小雅' }).some(x => /原样保留/.test(x)), '@引用标记要交代原样保留');
const mn = TextAI.materialNote([
  { label: '首帧', token: '@参考图1', sent: true },
  { label: '参考视频', token: '@视频1', sent: false, hint: '沿用它的运镜' },
]);
ok(/已随这条消息附上/.test(mn) && /无法随消息附上/.test(mn) && /@视频1/.test(mn), '素材清单要分开写「附上了」与「附不了」');

/* ---- ⑤ prepareMedia：只放行能力支持的，并逐条报原因 ---- */
TextAI._meta = { 'm-all': { image: true, audio: true, video: false } };
TextAI.prepImages = async list => list.map(x => ({ kind: 'image', label: x.label, url: 'data:image/jpeg;base64,AAA' }));
TextAI._mediaDataUrl = async (src, kind) => 'data:' + (kind === 'audio' ? 'audio/wav' : 'video/mp4') + ';base64,QUJD';
const pm = await TextAI.prepareMedia(null, [
  { kind: 'image', label: '看图', src: 'a' },
  { kind: 'audio', label: '听声', src: 'b' },
  { kind: 'video', label: '看片', src: 'c' },
], { prov, model: 'm-all' });
ok(pm.media.length === 2 && pm.media[0].kind === 'image' && pm.media[1].kind === 'audio', '只带能力支持的那两类');
ok(/视频「看片」没带/.test(pm.note), '没带的那一类要逐条说清');
ok(pm.caps && pm.caps.video && pm.caps.video.ok === false, 'caps 要一起交回去（页面据此决定要不要抽帧）');
/* 旧入口仍只交图片，且「一张都没带」时给一句人话 */
const legacy = await TextAI.polishImages(null, [], { prov, model: 'm-all' });
ok(legacy.images.length === 0 && legacy.note === '', '没有图片时旧入口安静返回');

/* ---- ⑥ 图片编号批注图：原图之后紧跟一张 isMask 部件，原图打 hasMask；编号口跳过它 ---- */
TextAI.shrink = async () => 'data:image/jpeg;base64,AAA';
const pm2 = await TextAI.prepareMedia(null, [
  { kind: 'image', label: '看图', src: 'a', mask: 'm1' },
  { kind: 'image', label: '没画的', src: 'b' },
], { prov, model: 'm-all' });
ok(pm2.media.length === 3, '原图 + 它的掩码 + 无掩码原图 = 三发：' + pm2.media.length);
ok(pm2.media[0].hasMask === true && pm2.media[1].isMask === true && /编号批注图/.test(pm2.media[1].label)
  && !pm2.media[2].hasMask && !pm2.media[2].isMask,
  '批注图紧跟原图、标记只打在自己与原图上：' + JSON.stringify(pm2.media.map(x => x.label)));
/* 批注图必须走 PNG：编号与线框硬边经 JPEG 会被糊掉。
   （本判据前段已把 prepImages 打桩，原图不经过 shrink，这里只会记到批注图那一次调用。） */
{
  const calls = [];
  const realShrink = TextAI.shrink;
  TextAI.shrink = async (src, edge, q, mime) => { calls.push({ src: String(src).slice(0, 4), mime: mime || '' }); return 'data:image/png;base64,AAA'; };
  await TextAI.prepareMedia(null, [{ kind: 'image', label: '看图', src: 'a', mask: 'm1' }], { prov, model: 'm-all' });
  TextAI.shrink = realShrink;
  ok(calls.length === 1 && calls[0].src === 'm1' && calls[0].mime === 'image/png',
    '掩码那一发按 PNG 压缩（彩色分区无损）：' + JSON.stringify(calls));
}
TextAI.shrink = async () => null;
const pm4 = await TextAI.prepareMedia(null, [{ kind: 'image', label: '看图', src: 'a', mask: 'm1' }], { prov, model: 'm-all' });
ok(pm4.media.length === 1 && !pm4.media[0].hasMask && /批注图没带/.test(pm4.note), '批注图读不出来时逐条说明，原图照带');
TextAI.shrink = async () => 'data:image/jpeg;base64,AAA';
const pm5 = await TextAI.prepareMedia(null, [{ kind: 'audio', label: '听声', src: 'b', mask: 'm1' }], { prov, model: 'm-all' });
ok(pm5.media.length === 1 && pm5.media[0].kind === 'audio', '非图片条目不认掩码');
/* 没显式给 kind 的条目兜底成 image，掩码也要认（归属判定用归一化之后的 kind） */
const pm6 = await TextAI.prepareMedia(null, [{ label: '没写 kind', src: 'a', mask: 'm1' }], { prov, model: 'm-all' });
ok(pm6.media.length === 2 && pm6.media[0].hasMask === true && pm6.media[1].isMask === true,
  '没写 kind 的图片条目兜底成 image 后仍带批注图：' + pm6.media.length);
/* 旧入口：批注图部件留在 images 里随请求发出，但编号只数素材图、批注图在原图行注明 */
const pl = await TextAI.polishImages(null, [
  { label: '参考图1', src: 'a', mask: 'm1' },
  { label: '参考图2', src: 'b' },
], { prov, model: 'm-all' });
ok(pl.images.length === 3, '批注图部件留在 images 里（要随请求发出）：' + pl.images.length);
ok(pl.note.includes('图1 = 参考图1（它的下一张图是编号批注图') && pl.note.includes('图2 = 参考图2'),
  '编号只数素材图：' + pl.note);
ok(/编号批注图/.test(pl.note) && !/按颜色点名/.test(pl.note), '编号说明换成编号批注语义：' + pl.note);
ok(!pl.note.includes('图3'), '批注图不占编号');

/* 结构化批注：旧 PNG 包成 legacyMask，新文档归一化；文案把每条编号与文案拼给模型。
   旧文档里的 note（补一句）已下线：读入时照实丢弃，不再进提示词。 */
{
  const legacy = TextAI.readAnnots('data:image/png;base64,AAA');
  ok(legacy && legacy.items.length === 0 && legacy.legacyMask === 'data:image/png;base64,AAA',
    '旧掩码 PNG 只作只读参考层，不伪装成结构化批注');
  const doc = { v: 1, note: '整体再淡一点', seq: 3, items: [
    { id: 'k1', n: 1, type: 'box', points: [[0.1, 0.2], [0.3, 0.4]], text: '改成草地' },
    { id: 'k2', n: 2, type: 'point', points: [[0.5, 0.6]], text: '' },
  ] };
  const got = TextAI.readAnnots(doc);
  ok(got && got.seq === 3 && got.items.length === 2 && got.items[1].text === '' && got.note === undefined,
    'v1 文档按形状归一化，空文案保留为未填，note 一律不收');
  ok(TextAI.annotText(got) === '编号批注：1=改成草地；2=未填',
    '编号文案拼进提示词：' + TextAI.annotText(got));
  ok(TextAI.readAnnots({ v: 9, items: [] }) === null && TextAI.annotText(null) === '',
    '坏形状与空值安静返回，不绊倒润色链路');
}

/* ---- ⑦ data: 就地解码（页面的 CSP 不放行 fetch('data:…')）----
   拆分镜挑图时每张都定型成 dataURL；`_blob` 若拿它去 fetch，浏览器当场判「连不上」，
   于是每张图都「读不出来」、界面还把原因说成「型号不识图」。这里钉住：dataURL 必须
   在本地解成 Blob，一次网络都不发。 */
{
  ctx.Blob = Blob;
  ctx.atob = atob;
  globalThis.netFetch = ctx.netFetch = () => { throw new Error('dataURL 不该走网络'); };
  const raw = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const blob = await TextAI._blob('data:image/png;base64,' + raw.toString('base64'));
  ok(blob && blob.size === raw.length && blob.type === 'image/png',
    'dataURL 就地解成 Blob（不走 fetch）：' + (blob && blob.size) + ' 字节 / ' + (blob && blob.type));
  ok(Buffer.from(await blob.arrayBuffer()).equals(raw), 'dataURL 解出来的字节要与原文一致');
  let bad = '';
  try { await TextAI._blob('data:image/png;base64,@@@'); } catch (e) { bad = String(e && e.message || e); }
  ok(/不该走网络/.test(bad), '坏 base64 落回取字节那条路（这里被判成「读不出来」）：' + bad);
}

console.log('文字 AI 多模态判定与随附素材：' + n + ' 条断言通过');
