#!/usr/bin/env node
/* 导演台批次 2 回归判据：异步身份小件、转场/溢出/重复 id、克隆 modelKey、
   融合身份、SRT 边界、项目包限额。纯函数，不碰真实数据。 */
import assert from 'node:assert/strict';
import { createOpSeq, createInFlight, canonicalOf, fingerprintOf, utf8Bytes, createBoundedMap }
  from '../web/director/op-identity.js';
import { normalizeFilm, transitionMax, transitionWindow, audibleVoices, deriveTimeline }
  from '../web/director/film.js';
import { cloneTakeOf, takeBatchOf } from '../web/director/takes.js';
import { canMergeClips, removeClipAt } from '../web/director/tl-cut.js';
import { srtParse, srtSerialize, resegment } from '../web/director/srt.js';
import { assertProjectPack, PROJECT_PACK_TYPE, PROJECT_PACK_VERSION, projectPackChecksum }
  from '../web/director/project-pack.js';

/* 异步身份 */
const seq = createOpSeq();
const a = seq.next(); const b = seq.next();
assert.equal(seq.isCurrent(a), false);
assert.equal(seq.isCurrent(b), true);
seq.invalidate();
assert.equal(seq.isCurrent(b), false);

const flight = createInFlight();
let runs = 0;
const p1 = flight.run('k', async () => { runs++; return 7; });
const p2 = flight.run('k', async () => { runs++; return 9; });
assert.equal(p1, p2, '同 key 并发只跑一趟');
assert.equal(await p1, 7);
assert.equal(runs, 1);
assert.equal(await flight.run('k', async () => { runs++; return 9; }), 9, '跑完后可再跑');

assert.equal(canonicalOf({ b: 1, a: [2, { d: 4, c: 3 }] }), canonicalOf({ a: [2, { c: 3, d: 4 }], b: 1 }));
assert.notEqual(fingerprintOf({ a: 1 }), fingerprintOf({ a: 2 }));
assert.equal(utf8Bytes('中文'), 6);
const bounded = createBoundedMap(2);
bounded.set('a', 1); bounded.set('b', 2);
assert.deepEqual(bounded.set('c', 3), [['a', 1]], '有界表淘汰最旧并报出');
assert.equal(bounded.get('a'), undefined);

/* 转场上限与相邻语义 */
assert.equal(transitionMax({ duration: 0.1 }, { duration: 5 }), 0.05, '极短段上限是较短段一半');
const film = normalizeFilm({
  clips: [
    { id: 'c1', kind: 'video', src: 'x.mp4', duration: 2, sourceDuration: 2, transition: { id: 'fade', duration: 9 } },
    { id: 'c2', kind: 'video', src: 'y.mp4', duration: 2, sourceDuration: 2, gap: 1 },
    { id: 'c2', kind: 'video', src: 'z.mp4', duration: 1, sourceDuration: 1, transition: { id: 'fade', duration: 1 } },
  ],
  voices: [], captions: [], markers: [],
});
assert.equal(new Set(film.clips.map(c => c.id)).size, 3, '重复 clip id 重编');
assert.equal(film.clips[2].transition, undefined, '末段转场删除');
const tl = deriveTimeline(film.clips);
assert.equal(transitionWindow(tl.rows[0], tl.rows[1]), null, '有 gap 不写转场窗');

/* lane 溢出计入 skipped */
const many = normalizeFilm({
  clips: [{ id: 'c1', kind: 'video', src: 'x.mp4', duration: 10, sourceDuration: 10 }],
  voices: Array.from({ length: 14 }, (_, i) => ({
    id: 'v' + i, src: 'a.wav', start: 0, duration: 2, sourceDuration: 2, lane: i,
  })),
  captions: [], markers: [],
});
const vv = audibleVoices(many);
assert.ok(vv.skipped.overflow >= 2, '溢出行计入 skipped.overflow');
assert.ok(vv.list.length <= 12, '溢出配音不进片');

/* 克隆带 modelKey 且深拷贝 */
const shot = { id: 's1', candidates: [] };
const src = {
  vid: 'v1', prompt: '一句', model: 'm1', modelKey: 'prov/m1', status: 'draft',
  refImages: ['/asset/a'], refMeta: [{ label: '甲' }], refVideo: { asset_id: 'rv1' },
  keyframes: [{ t: 0, assetId: 'k1' }],
};
const cloned = cloneTakeOf(shot, src, () => 'u1');
assert.equal(cloned.modelKey, 'prov/m1', '克隆带 modelKey');
cloned.refMeta[0].label = '乙';
cloned.refVideo.asset_id = 'rv2';
cloned.keyframes[0].assetId = 'k2';
assert.equal(src.refMeta[0].label, '甲', 'refMeta 深拷贝');
assert.equal(src.refVideo.asset_id, 'rv1', 'refVideo 深拷贝');
assert.equal(src.keyframes[0].assetId, 'k1', 'keyframes 深拷贝');

/* 空草稿不占名额 */
const batch = takeBatchOf({ draw: 2, candidates: [
  { vid: 'a', status: 'draft', prompt: '' },
  { vid: 'b', status: 'draft', prompt: '有字' },
] });
assert.equal(batch.need, 1, 'need 按 usable 计');

/* 融合身份 */
const base = { kind: 'video', src: 'x.mp4', duration: 2, sourceStart: 0, sourceDuration: 2, playbackRate: 1 };
assert.equal(canMergeClips({ ...base, shotId: 's1' }, { ...base, shotId: 's2', sourceStart: 2 }), false,
  '不同镜头不融合');
assert.equal(canMergeClips({ ...base, src: '' }, { ...base, src: '', sourceStart: 2 }), false,
  '空 src 不融合');
assert.equal(removeClipAt([{ id: 'a' }, { id: 'b' }], -1).clips.length, 2, '负 index 不删最后一段');

/* SRT */
assert.equal(srtParse('1\n00:99:99,000 --> 00:00:02,000\n字\n').length, 0, '分秒越界拒绝');
const srt = srtSerialize([{ start: 0, end: 1, text: '上\n\n下' }], { bom: false });
assert.equal(srtParse(srt)[0].text, '上\n下', '正文空行清洗后可重导入');
const re = resegment([{ id: 'c1', start: 0, end: 4, text: '一二三四五六七八九十甲乙丙丁戊己庚辛壬癸子丑寅卯', voiceId: 'v1', detachedVoiceId: 'v9' }], 8);
assert.ok(re.length > 1 && re.changed, 'resegment 报 changed');
assert.equal(re[1].detachedVoiceId, 'v9', 'resegment 保字段');
assert.ok(re[re.length - 1].end <= 4.01, 'resegment 不越原区间');

/* 项目包限额与地址 scheme */
const proj = { id: 'p1', scenes: [{ id: 'sc1', shots: [{ id: 's1', candidates: [
  { vid: 'v1', prompt: 'x', url: 'javascript:alert(1)' },
] }] }] };
const pack = { type: PROJECT_PACK_TYPE, version: PROJECT_PACK_VERSION, projects: [proj],
  checksum: projectPackChecksum(JSON.stringify([proj])) };
assert.throws(() => assertProjectPack(pack), /不认的视频地址/);

console.log('✓ director-batch2');
