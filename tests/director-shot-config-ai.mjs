#!/usr/bin/env node
/* 「按这句改配置」的共用纯件：AI 回的规格 → 逐镜稀疏覆盖。
   只认 shot-cfg 的 changeSpecOf，不在这里另写配置键清单。 */
import assert from 'node:assert/strict';
import { changeSpecOf } from '../web/director/shot-cfg.js';
import { applySpecToChoices, boardTextOf } from '../web/director/shot-config-ai.js';
import { hasAny, applyPart, specTargetsOf } from '../web/director/change-spec.js';

const shots = [{ id: 's1', name: '镜头一' }, { id: 's2', name: '镜头二' }, { id: 's3', name: '镜头三' }];
const board = boardTextOf(shots, null);
assert.ok(board.includes('id: s1') && board.includes('id: s3'), '镜头清单要带 id 供 AI 点名');

const choices = new Map();
const all = changeSpecOf({
  scope: 'all', model: 'probevideo/probe-v2', duration: '6.4', params: { quality: 'pro', seed: 37 },
  overrides: [{ shotId: 's2', duration: 4, params: { quality: 'std' } }],
});
assert.equal(applySpecToChoices(all, shots, choices), 3, '整批改动覆盖所有镜头');
assert.deepEqual(choices.get(shots[0]), { params: { quality: 'pro', seed: 37 }, model: 'probevideo/probe-v2', dur: 6 });
assert.deepEqual(choices.get(shots[1]), { params: { quality: 'std', seed: 37 }, model: 'probevideo/probe-v2', dur: 4 },
  '逐镜例外覆盖顶层那两格，没点名的键仍继承');

const listed = new Map();
const one = changeSpecOf({ scope: 'listed', shotIds: ['s3'], params: { seed: 9 } });
assert.equal(applySpecToChoices(one, shots, listed), 1, 'listed 只改点名的镜头');
assert.deepEqual(listed.get(shots[2]), { params: { seed: 9 } });
assert.equal(listed.has(shots[0]), false);

const none = new Map();
assert.equal(applySpecToChoices(changeSpecOf({ scope: 'all' }), shots, none), 0,
  'AI 一句配置都没给时不产生任何覆盖');

/* 公共内核（配置域与拆分镜域共用这一份）：命中判定 / 稀疏写入 / 对象合并 / 空值跳过。 */
assert.equal(hasAny({ shotId: 's1' }), false, '身份键不算改动');
assert.equal(hasAny({ name: '' }), false);
assert.equal(hasAny({ prompt: '改了' }), true);
const target = { params: { keep: 1 } };
assert.equal(applyPart(target, { name: '', params: { seed: 7 }, model: 'm' },
  { name: 'name', params: { slot: 'params', merge: true }, model: 'model' }), 2,
  '空串跳过、对象合并只盖点名的键');
assert.deepEqual(target, { params: { keep: 1, seed: 7 }, model: 'm' });
const t2 = [{ ref: 's1-1' }, { ref: 's1-2' }];
const hits = specTargetsOf({ scope: 'listed', spec: {}, overrides: [{ ref: 's1-2', prompt: '改' }] }, t2, x => x.ref, 'ref');
assert.equal(hits.length, 1, '公共内核按 ref 身份命中（拆分镜域）');
assert.equal(hits[0].shot.ref, 's1-2');
assert.equal(hits[0].parts.length, 1);

console.log('✓ director-shot-config-ai：整批 / 逐镜例外 / 点名 / 空规格 / 公共内核 全部通过');
