#!/usr/bin/env node
/* SplitAssets：范围解析 / 选项计数 / 目录与全文 / @名字 挂图。 */
import assert from 'node:assert/strict';
import { createSplitAssets } from '../web/director/split-assets.js';

const entries = [
  { name: '小雅', desc: '年轻女生，短发', pic: 'x' },
  { name: '河岸', desc: '黄昏的河岸' },
];
globalThis.window = {
  Chars: {
    Lib: {
      list: () => entries,
      groups: () => [{ name: '剧组' }],
      groupMatch: (x, g) => g === '剧组' && x.name === '小雅',
    },
    LIB_KINDS: { actor: '角色', scene: '场景' },
    libKindOf: x => (x.name === '河岸' ? 'scene' : 'actor'),
    descOf: x => x.desc || '',
    picOf: x => x.pic || '',
  },
};
const nameKey = s => String(s || '').trim().toLowerCase();
const byName = list => new Map((list || []).map(x => [nameKey(x.name), x]));
const pickOk = [];
/* 本机存储的探针：素材范围与「不新建素材」勾选框这两样只存本机（不进项目文件）。
   这里给它一份可清空的探针，好把「默认落点」「旧默认迁一次」这两条判据钉住。 */
const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: k => { store.delete(k); },
  clear: () => { store.clear(); },
};

const SA = createSplitAssets({
  BOARD_CTX_SHORT: 30, BOARD_CTX_PROMPT: 300, PICK_SOFT_MAX: 12,
  RULE_WITHOUT: '没有素材', RULE_WITH: '可用素材：', AT_TAIL: /[，。]+$/,
  libIdx: byName,
  libPicChoices: () => [],
  addLibPicToShot: (sh, x) => { pickOk.push(x.name); return { ok: true }; },
  nameKey,
  TextAI: {
    prompt: (kind, askNote, vars) => {
      assert.equal(kind, 'asset_pick', '挑素材必须读 asset_pick Skill');
      assert.equal(vars.max, '12', 'Skill 的软上限必须由调用方填入');
      return 'asset_pick 系统指令';
    },
    chat: async () => '{"assets":["小雅"]}',
  },
});

assert.equal(SA.resolve('none').kind, 'none');
assert.equal(SA.resolve('all').entries.length, 2);
assert.equal(SA.resolve('g:剧组').entries.length, 1);
assert.equal(SA.resolve('g:不存在').entries.length, 0);
const scopes = SA.scopes();
assert.ok(scopes.some(x => x.v === 'all' && /2 条/.test(x.t)));
assert.ok(scopes.some(x => x.v === 'g:剧组' && /1 条/.test(x.t)));
assert.match(SA.scopeText('g:剧组'), /分组「剧组」 1 条/);

/* ① 新增档位「不新建素材」：这一趟既不导入已有素材、也不往素材库建新档。 */
assert.equal(SA.scopes()[0].v, 'no-new', '第一档是不新建素材');
assert.ok(SA.scopes().some(x => x.v === 'none'), '不导入那一档还在');
assert.equal(SA.resolve('no-new').kind, 'none');
assert.equal(SA.resolve('no-new').entries.length, 0, '不新建那一档不喂任何条目');
assert.match(SA.scopeText('no-new'), /不新建素材/);

/* ② 库为空时这一行照样给两档（空态不该让这一行整个消失）。 */
{
  const saved = globalThis.window.Chars;
  globalThis.window.Chars = { Lib: { list: () => [], groups: () => [], groupMatch: () => false } };
  const emptyScopes = SA.scopes();
  globalThis.window.Chars = saved;
  assert.equal(emptyScopes.length, 2, '空库也给两档');
  assert.equal(emptyScopes[0].v, 'no-new');
  assert.ok(emptyScopes.some(x => x.v === 'none'), '空库也有「不导入素材」那一档');
}

/* ③ 默认落点：没选过 = 不新建。 */
store.clear();
assert.equal(SA.last(), 'no-new', '没选过就落在不新建那一档');

/* ④ 旧默认迁一次：旧版自动存下的 'none' 首读迁成 'no-new'，
   之后用户自己挑的档位照旧（哪怕他挑的就是 'none'）。 */
store.clear();
store.set('dir_asset_scope', 'none');
assert.equal(SA.last(), 'no-new', '旧默认迁到新默认');
assert.equal(store.get('dir_asset_scope'), 'no-new', '迁移后存的就是新默认');
assert.equal(store.get('dir_asset_scope_migr'), '1', '旗标只写一次');
store.set('dir_asset_scope', 'none');
assert.equal(SA.last(), 'none', '旗标写过一次之后自选的档位照旧');
store.clear();
store.set('dir_asset_scope', 'g:没了');
store.set('dir_asset_scope_migr', '1');
assert.equal(SA.last(), 'no-new', '认不出的档位落回默认');

/* ⑤ 「不新建素材」勾选框：默认**不勾**（不勾 = 允许新建 = 旧行为）。 */
store.clear();
assert.equal(SA.lastNoNew(), '0', '勾选框默认不勾');
assert.equal(SA.noNewOf('no-new', ''), true, 'no-new 档一律不建');
assert.equal(SA.noNewOf('none', ''), false, '不勾 = 允许新建 = 旧行为');
assert.equal(SA.noNewOf('none', '1'), true, '勾上 = 这一趟不建新档');
SA.rememberNoNew('1');
assert.equal(SA.lastNoNew(), '1');
assert.equal(SA.noNewOf('all', undefined), true, '没给值时按记住的那一份');
SA.rememberNoNew('');
assert.equal(SA.lastNoNew(), '0');

/* ⑥ 这一趟不喂素材：挑素材那一步直接短路，AI 那边一句「不要写 @名字」。 */
{
  const st = await SA.stage({}, '小雅在河岸', 'no-new', {});
  assert.equal(st.scopeVal, 'no-new');
  assert.equal(st.picked.length, 0);
  assert.equal(st.full, '');
  assert.equal(st.rule, '没有素材', '不新建那一档不喂任何素材');
  assert.equal(st.sub, '', '没有东西要报就不报');
}
const cat = SA.catalog(entries);
assert.match(cat, /小雅 · 角色/);
assert.match(cat, /河岸 · 场景/);
assert.match(cat, /还没有预览图/, '河岸没有预览图要标出来');
assert.match(SA.fullText([entries[0]]), /@小雅（角色）：年轻女生/);
const b = SA.bind([{ candidates: [{ vid: 'a', status: 'draft', origin: 'auto', prompt: '@小雅 走进河岸' }] }], entries);
assert.equal(b.n, 1);
assert.equal(b.shots, 1);
assert.deepEqual(pickOk, ['小雅']);
/* 认名走最长前缀匹配：标点尾巴 / 注记 / 正文连写都不再吞掉引用 ——
   这是「AI 写了 @ 却挂不上图」的根因（以前整段 token 当名字查库）。 */
pickOk.length = 0;
const bindOf = prompt => SA.bind([{ candidates: [{ vid: 'a', status: 'draft', origin: 'auto', prompt }] }], entries);
assert.equal(bindOf('@小雅，撑伞走过河岸').n, 1, '逗号尾巴不是名字的一部分');
assert.deepEqual(pickOk, ['小雅']);
pickOk.length = 0;
assert.equal(bindOf('@小雅（角色）出场').n, 1, '括号注记也不是名字的一部分');
assert.deepEqual(pickOk, ['小雅']);
pickOk.length = 0;
assert.equal(bindOf('@小雅撑着伞走过河岸').n, 1, '名字后直接连正文也能认出引用');
assert.deepEqual(pickOk, ['小雅']);
pickOk.length = 0;
/* 最长优先：「小雅丽」必须归小雅丽，不能被「小雅」抢走。 */
const entries2 = entries.concat([{ name: '小雅丽', desc: '另一位', pic: 'y' }]);
assert.equal(SA.bind([{ candidates: [{ vid: 'a', status: 'draft', origin: 'auto', prompt: '@小雅丽 在门口' }] }], entries2).n, 1);
assert.deepEqual(pickOk, ['小雅丽']);
/* 二级资产名只认中点写法：`@小雅·三视图` 那一路走 libPicChoices 的 note 匹配；
   正文尾巴（『，撑伞』）不进那一路。 */
pickOk.length = 0;
assert.equal(bindOf('@小雅，撑伞').n, 1);
assert.deepEqual(pickOk, ['小雅']);
/* 占位符跳过并计数；选中清单之外的名字回退全库认领。 */
const pend = bindOf('@待建:小雅 还没出图');
assert.equal(pend.n, 0);
assert.equal(pend.pending, 1, '占位符数出来报给调用方');
pickOk.length = 0;
assert.equal(SA.bind([{ candidates: [{ vid: 'a', status: 'draft', origin: 'auto', prompt: '@河岸 黄昏' }] }], []).n, 1,
  '没给选中清单时回退全库（AI 引用了没挑中的条目也能挂）');
assert.deepEqual(pickOk, ['河岸']);
/* shotsReferencing：@名字（含标点尾巴）算引用；占位符不算。 */
const shots = [
  { candidates: [{ vid: 'a', status: 'draft', origin: 'auto', prompt: '@小雅，撑伞走过' }] },
  { candidates: [{ vid: 'b', status: 'draft', origin: 'auto', prompt: '@待建:小雅 还没图' }] },
  { candidates: [{ vid: 'c', status: 'draft', origin: 'auto', prompt: '没提名字' }] },
];
assert.deepEqual(SA.shotsReferencing(shots, '小雅').map(x => x.candidates[0].vid), ['a'],
  '占位符不算引用（它归 shotsPending 管）');
const picked = await SA.pick({}, '小雅在河岸', entries);
assert.equal(picked.picked.length, 1);
assert.equal(picked.unknown, 0);
console.log('✓ 导演台 SplitAssets：范围 / 选项 / 目录 / 挂图（最长前缀认名）/ AI 挑选 / 引用查找');
