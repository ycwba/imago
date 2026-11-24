#!/usr/bin/env node
/* 分镜结构化纯函数：快照 / 清单正文 / 统一格式解析与落盘点 / 新短片命名判据。
   用最小镜头工厂与状态桩，不碰 DOM / 网络。
   ⚠ `matchSceneOf` 用的是 `window.nameKey`（公共层那份归一）：Node 里没有 window，
   这里挂一个与 createBoardTools 注入同口径的桩。 */
import assert from 'node:assert/strict';
import { createBoardTools, matchSceneOf, isUntouchedShot, isDefaultSceneName, isDefaultProjName } from '../web/director/board.js';

globalThis.window = globalThis.window || { nameKey: s => String(s || '').trim().toLowerCase() };

let seq = 0;
const tools = createBoardTools({
  durWritable: () => true,
  nameKey: s => String(s || '').trim().toLowerCase(),
  /* 新镜头 = 一镜 + 一条默认候选（描述与配置都在候选身上）。 */
  newShot: () => ({ id: 'new' + (++seq), name: '', candidates: [{ vid: 'c' + (++seq), status: 'draft', origin: 'auto', prompt: '', dur: 0 }] }),
  setShotDur: (sh, v) => { const c = (sh.candidates || [])[0]; if (c) c.dur = v; },
  removeShot: (sc, sh) => {
    const i = sc.shots.indexOf(sh);
    if (i < 0 || sc.shots.length <= 1) return false;
    sc.shots.splice(i, 1);
    return true;
  },
  uid: () => 'scene-new',
  Wb: { stLive: () => false },
  feedScenePics: () => ({ added: 0, why: '' }),
  clampShotDurations: () => ({ fixed: 0, detail: '', more: 0 }),
  /* AI 点的随附图挂镜（bindShotPics 的桩）：按图号全收，够验证挂图账的形状。 */
  bindShotPics: (sh, idxs) => ({ n: idxs.length, shots: idxs.length ? 1 : 0, dup: 0, why: '', unknown: 0 }),
  /* 清单正文里那句「型号：…」的桩：真拼法归 shot-cfg.js（那边自己有一份判据）。 */
  takeCfgText: take => (take && take.model ? '探针 · ' + take.model + (take.tier ? ' · ' + take.tier : '') : ''),
});

const scenes = [{
  id: 'sc1', name: '场景一', shots: [
    { id: 's1', name: '镜头 1', line: '', lineWho: '', note: '原来的画面说明',
      candidates: [{ vid: 'c1', status: 'draft', origin: 'auto', prompt: '旧提示词', dur: 5,
        model: 'shot-a', tier: 'fast', opts: { looks: 'anime' },
        adv: { bools: { bool_generate_audio: '0' }, topBools: {}, shape: {} } }] },
    { id: 's2', name: '镜头 2', line: '', lineWho: '',
      candidates: [{ vid: 'c2', status: 'draft', origin: 'auto', prompt: '第二镜', dur: 5 }] },
  ],
}];
const snap = tools.snapBoard(scenes);
assert.equal(snap.length, 1);
assert.equal(snap[0].shots[0].sh.id, 's1');
assert.equal(snap[0].shots[0].dur, 5);
assert.equal(snap[0].shots[0].ref, 's1-1', '快照行带 ref 锚点（s场-镜）');
assert.equal(snap[0].shots[1].ref, 's1-2');
assert.ok(!('line' in snap[0].shots[0]), '快照不再喂台词（拆分镜不产出 line/speaker）');
assert.equal(snap[0].shots[0].note, '原来的画面说明', '快照带 note：稀疏改动行与未改行都靠它当底稿，落盘不会用空串抹掉原说明');
assert.equal(snap[0].shots[0].model, 'shot-a', '快照带这一镜现在用的型号');
assert.deepEqual(snap[0].shots[0].opts, { looks: 'anime' }, '快照带声明型配置');
assert.equal(snap[0].shots[0].adv.bools.bool_generate_audio, '0', '快照带三处高级声明');
assert.equal(snap[0].shots[1].model, '', '没设过型号的镜头就是空串');
const text = tools.boardListText(snap);
assert.ok(text.includes('场景 1') && text.includes('s1-1') && text.includes('旧提示词'), text);
assert.ok(!text.includes('台词'), '清单正文不再列台词段');
assert.ok(text.includes('型号：探针 · shot-a · fast'), '清单正文要写出这一镜的型号与配置：' + text);

/* ---------- 统一格式解析：改（带 ref）+ 加（不带 ref）一份方案 ---------- */
{
  const pics = [{ src: 'data:image/png;base64,x' }, { src: 'data:image/png;base64,y' }];
  const j = {
    title: '测试短片',
    scenes: [
      { name: '场景一', shots: [
        { ref: 's1-1', prompt: '新提示词', duration: 8, name: '改后名', note: '画面说明',
          model: 'probe/shot-a', params: { tier: 'fast', looks: 'anime', seed: 12345 } },
        { prompt: '新增的一镜', duration: 4 },
        { ref: 's9-9', prompt: '对不上的也当新镜' },
      ] },
      { name: '新场景', shots: [{ prompt: '别场镜头', chain: 'tail', pics: ['图1'] }] },
    ],
  };
  const parsed = tools.boardFullItemsOf(j, snap, pics);
  assert.equal(parsed.title, '测试短片');
  assert.equal(parsed.updN, 1);
  assert.equal(parsed.addN, 3);
  assert.equal(parsed.kept, 1, '没被 ref 提到的现有镜头数（s2）');
  assert.equal(parsed.unknownRefs, 1, '对不上的 ref 照实计数');
  assert.equal(parsed.skipped, 0);
  const up = parsed.items[0];
  assert.equal(up.upd, true);
  assert.equal(up.shotId, 's1');
  assert.equal(up.text, '新提示词');
  assert.equal(up.dur, 8);
  assert.equal(up.name, '改后名');
  assert.equal(up.model, 'probe/shot-a', 'AI 写的型号原样挂在行上');
  assert.deepEqual(up.params, { tier: 'fast', looks: 'anime', seed: 12345 }, 'AI 写的参数原样挂着（认领在 shot-cfg）');
  const chainNew = parsed.items[3];
  assert.equal(chainNew.chain, 'tail');
  assert.deepEqual(chainNew.pics, [], '接上一镜的新镜不挂图（互斥）');
  assert.deepEqual(parsed.picChain, [0], '冲突图号进账，审查弹窗报数');
  /* 空正文的新镜没有意义：跳过并计数。 */
  const j2 = { scenes: [{ name: '场景一', shots: [{ prompt: '' }] }] };
  assert.equal(tools.boardFullItemsOf(j2, snap, pics).skipped, 1);
  /* ref 行 prompt 空着 = 保持原文（只改名 / 时长的行合法）。 */
  const j3 = { scenes: [{ name: '场景一', shots: [{ ref: 's1-1', prompt: '', name: '只改名' }] }] };
  const p3 = tools.boardFullItemsOf(j3, snap, pics);
  assert.equal(p3.updN, 1);
  assert.equal(p3.items[0].text, '旧提示词', '改镜行 prompt 空着回落到原文');
}

/* ---------- 统一格式落盘：ref 行就地改、新行按场景归并追加、未提及原样保留 ---------- */
{
  const scenes2 = [{
    id: 'sc1', name: '场景一', shots: [
      { id: 's1', name: '镜头 1', line: '', lineWho: '',
        candidates: [{ vid: 'c1', status: 'draft', origin: 'auto', prompt: '旧提示词', dur: 5 }] },
      { id: 's2', name: '镜头 2', line: '', lineWho: '',
        candidates: [{ vid: 'c2', status: 'draft', origin: 'auto', prompt: '第二镜', dur: 5 }] },
    ],
  }];
  const snap2 = tools.snapBoard(scenes2);
  const j = { scenes: [{ name: '场景一', shots: [
    { ref: 's1-1', prompt: '新提示词', duration: 8, name: '改后名' },
    { prompt: '新增的一镜', duration: 4 },
  ] }, { name: '新场景', shots: [{ prompt: '别场镜头' }] }] };
  const parsed = tools.boardFullItemsOf(j, snap2, []);
  const out = tools.applyBoardFull(parsed.items, scenes2, []);
  assert.equal(out.upd, 1);
  assert.equal(out.add, 2);
  assert.equal(out.newScenes, 1);
  assert.equal(out.kept, 1, '没被 ref 提到的 s2 原样保留');
  assert.equal(out.skipped, 0);
  assert.equal(scenes2[0].shots.length, 3, '新镜追加进同名那一场的末尾');
  assert.equal(scenes2[0].shots[0].candidates[0].prompt, '新提示词', '改稿写进这一镜的默认候选');
  assert.equal(scenes2[0].shots[0].candidates[0].dur, 8);
  assert.equal(scenes2[0].shots[0].name, '改后名');
  assert.equal(scenes2[0].shots[2].candidates[0].prompt, '新增的一镜');
  assert.equal(scenes2[1].name, '新场景');
  assert.equal(scenes2[1].shots[0].candidates[0].prompt, '别场镜头');
  assert.equal(out.touched.length, 3, '改到的与新插的都要交给调用方夹时长');
}

/* ---------- 型号与配置落盘：只有带着 cfg 的行才写；没提的镜头一个字都不动 ---------- */
{
  const sc4 = [{ id: 'sc4', name: '场景', shots: [
    { id: 's6', name: '一镜', line: '', lineWho: '',
      candidates: [{ vid: 'c6', status: 'draft', origin: 'auto', prompt: '原样', dur: 5,
        model: 'old-model', tier: 'fast', res: '720p', opts: { keep: '1' },
        adv: { bools: {}, topBools: {}, shape: {} } }] },
    { id: 's7', name: '二镜', line: '', lineWho: '',
      candidates: [{ vid: 'c7', status: 'draft', origin: 'auto', prompt: '没提', dur: 5,
        model: 'stay-model', tier: 'quality' }] },
  ] }];
  const cfg = {
    model: 'shot-a', modelAuto: '', modelChosen: true, provider: 'probe', modelKey: 'probe/shot-a',
    dur: 9, tier: 'quality', res: '1080p', ar: '16:9',
    opts: { looks: 'cinematic' },
    adv: { bools: { bool_generate_audio: '1' }, topBools: {}, shape: { upscale: '2x', seed: 12345 } },
    entry: null, base: null,
  };
  const items = [{ upd: true, shotId: 's6', text: '原样', name: '', dur: 9, chain: '', pics: [], cfg: cfg }];
  const out = tools.applyBoardFull(items, sc4, []);
  assert.equal(out.upd, 1);
  const c6 = sc4[0].shots[0].candidates[0];
  assert.equal(c6.model, 'shot-a', '型号落到默认候选上');
  assert.equal(c6.modelAuto, '', '明确点名的型号不留「程序代选」标记');
  assert.equal(c6.tier, 'quality');
  assert.equal(c6.res, '1080p');
  assert.equal(c6.ar, '16:9', '标准字段按型号声明补齐');
  assert.deepEqual(c6.opts, { looks: 'cinematic' }, 'opts 整份替换（旧键清掉）');
  assert.equal(c6.adv.shape.upscale, '2x', '高级开关整份落到候选上');
  assert.equal(c6.adv.shape.seed, 12345, '平台级形状字段（随机种子）也要落到候选上');
  assert.equal(c6.dur, 9);
  const c7 = sc4[0].shots[1].candidates[0];
  assert.equal(c7.model, 'stay-model', '没被点名的镜头型号不动');
  assert.equal(c7.tier, 'quality', '没被点名的镜头标准字段也不动');
}

/* ---------- 首尾帧与参考图互斥：接续镜不挂图；有图的镜头不改接续 ---------- */
{
  const sc2 = [{ id: 'sc2', name: '场景', shots: [
    { id: 's3', name: '接续镜', line: '', lineWho: '',
      candidates: [{ vid: 'c3', status: 'draft', origin: 'auto', prompt: '接续', dur: 5, linkPrev: 'tail' }] },
    { id: 's4', name: '有图镜', line: '', lineWho: '',
      candidates: [{ vid: 'c4', status: 'draft', origin: 'auto', prompt: '有图', dur: 5, refImages: ['/asset/la_x'] }] },
  ] }];
  const snap2 = tools.snapBoard(sc2);
  assert.equal(snap2[0].shots[0].refs, false);
  assert.equal(snap2[0].shots[1].refs, true, '快照要标出已有参考素材');
  assert.equal(tools.snapBoard([{ id: 's', name: '场', shots: [{ id: 'x', name: '', line: '', lineWho: '',
    candidates: [{ vid: 'c', status: 'draft', origin: 'auto', prompt: '', dur: 5,
      keyframes: [{ assetId: 'la_k' }] }] }] }])[0].shots[0].refs, true, '画面切片也占参考素材槽位');
  assert.equal(tools.snapBoard([{ id: 's', name: '场', shots: [{ id: 'x', name: '', line: '', lineWho: '',
    candidates: [{ vid: 'c', status: 'draft', origin: 'auto', prompt: '', dur: 5,
      refVideo: { src: 'x' } }] }] }])[0].shots[0].refs, true, '参考视频也占参考素材槽位');
  const list2 = tools.boardListText(snap2);
  assert.ok(list2.includes('接上一镜') && list2.includes('有参考素材'), list2);

  const pics2 = [{ src: 'data:image/png;base64,x' }];
  /* AI 把有图的镜头改成接续还点了图：接续被拒，图照常带上（这次是用户手里的唯一线索）。
     ref 按场的序号编：这里只有一场，两镜是 s1-1（接续镜）/ s1-2（有图镜）。 */
  const jBad = { scenes: [{ name: '场景', shots: [
    { ref: 's1-2', chain: 'tail', pics: ['图1'] },
    { ref: 's1-1', chain: 'tail', pics: ['图1'] },
  ] }] };
  const pBad = tools.boardFullItemsOf(jBad, snap2, pics2);
  assert.deepEqual(pBad.items[0].pics, [0], '有参考素材的 ref 行图照常带上（落盘会拒接续）');
  assert.deepEqual(pBad.items[1].pics, [], '本来就接续的行摘图并进冲突账');
  assert.deepEqual(pBad.picChain, [0]);
  const outBad = tools.applyBoardFull(pBad.items, sc2, pics2);
  assert.equal(outBad.chainRefused, 1, '已有参考素材的镜头没改成接续');
  assert.equal(sc2[0].shots[0].candidates[0].linkPrev, 'tail', '本来就接续的那一镜保持原样');
  assert.ok(!sc2[0].shots[1].candidates[0].linkPrev, '有图镜没有被改成接续');
  assert.equal(outBad.picN, 1, '被拒的那一行图照常挂');
  /* 取消接续：chain 空串落下去，程序选的型号标记一起清。 */
  const sc3 = [{ id: 'sc3', name: '场景', shots: [
    { id: 's5', name: '接续镜', line: '', lineWho: '',
      candidates: [{ vid: 'c5', status: 'draft', origin: 'auto', prompt: '接续', dur: 5, linkPrev: 'tail', modelAuto: 'chain' }] },
  ] }];
  const pOff = tools.boardFullItemsOf({ scenes: [{ name: '场景', shots: [{ ref: 's1-1', chain: '' }] }] },
    tools.snapBoard(sc3), []);
  const outOff = tools.applyBoardFull(pOff.items, sc3, []);
  assert.equal(outOff.unchained, 1);
  assert.equal(sc3[0].shots[0].candidates[0].linkPrev, '', '取消接续落到候选上');
  assert.equal(sc3[0].shots[0].candidates[0].modelAuto, '', '程序选的型号标记一起清掉');
}

/* ---------- 新短片命名判据：默认值比对，动过一格就不算没动过 ---------- */
{
  const mkShot = over => Object.assign({ id: 'x', name: '新镜头', draw: 1, line: '', lineWho: '', note: '',
    candidates: [{ vid: 'c', status: 'draft', origin: 'auto', prompt: '' }] }, over || {});
  assert.equal(isUntouchedShot(mkShot()), true, '新建镜头的占位 = 没动过');
  assert.equal(isUntouchedShot(mkShot({ candidates: [{ vid: 'c', status: 'draft', origin: 'auto', prompt: '写了' }] })), false, '写了提示词就算动过');
  assert.equal(isUntouchedShot(mkShot({ name: '手改名' })), false, '改过名不算没动过');
  assert.equal(isUntouchedShot(mkShot({ draw: 3 })), false, '改过张数不算没动过');
  assert.equal(isUntouchedShot(mkShot({ candidates: [
    { vid: 'c', status: 'draft', origin: 'auto', prompt: '' },
    { vid: 'c2', status: 'draft', origin: 'manual', prompt: '' },
  ] })), false, '加过候选不算没动过');
  assert.equal(isUntouchedShot(mkShot({ candidates: [{ vid: 'c', status: 'draft', origin: 'auto', prompt: '', refImages: ['x'] }] })), false, '挂过图不算没动过');
  assert.equal(isUntouchedShot(mkShot({ line: '有台词' })), false, '写过台词不算没动过');
  assert.equal(isDefaultSceneName('场景 1'), true);
  assert.equal(isDefaultSceneName('场景 12'), true);
  assert.equal(isDefaultSceneName('雨夜街头'), false);
  assert.equal(isDefaultProjName('未命名短片'), true);
  assert.equal(isDefaultProjName('未命名短片 2'), true);
  assert.equal(isDefaultProjName(''), true);
  assert.equal(isDefaultProjName('雨夜'), false);
}

/* ---------- 场景归并的认场（统一格式的落盘只用这一份）----------
   用户实测：现有「xxx」，AI 回「场景1 xxx」——直接同名匹配就会另起一场。
   剥编号前缀后要认回同一场；精确名优先；剥不动的照旧算新场景。 */
{
  const list = [{ name: 'xxx', shots: [] }, { name: '街头夜谈', shots: [] }];
  assert.equal(matchSceneOf('xxx', list), list[0], '精确名优先');
  assert.equal(matchSceneOf('场景1 xxx', list), list[0], '「场景1 xxx」剥掉编号前缀认回「xxx」');
  assert.equal(matchSceneOf('第2场 街头夜谈', list), list[1], '「第N场 」前缀同样剥');
  assert.equal(matchSceneOf('场景 1：街头夜谈', list), list[1], '带分隔符的前缀也剥');
  assert.equal(matchSceneOf('完全新的场景名', list), null, '剥不出前缀的照旧算新场景');
  assert.equal(matchSceneOf('', list), null, '空名不算任何一场');
}

/* ---------- 稀疏变更规格（与「按这句改配置」同形）：只输出改动 + kept 展示全部 ---------- */
{
  const pics = [{ src: 'data:image/png;base64,x' }];
  /* 只改 s1-1 的提示词 + 时长，另加一镜；s1-2 没提到 → kept。
     （scope:'listed' + 顶层改动为空：只有 overrides 点名的镜头算改；
       scope:'all' 的顶层 spec 会作用于全部镜头，那是「全片统一」的语义，另测。） */
  const spec = {
    title: '稀疏短片', scope: 'listed',
    overrides: [{ ref: 's1-1', prompt: '稀疏改后的提示词', duration: 6, params: { seed: 7 } }],
    adds: [{ scene: '场景一', prompt: '稀疏新增的一镜', duration: 4 }],
  };
  const parsed = tools.boardFullItemsOf(spec, snap, pics);
  assert.equal(parsed.title, '稀疏短片');
  assert.equal(parsed.updN, 1, '只有带 ref 的 override 算改镜');
  assert.equal(parsed.addN, 1, 'adds 算新镜');
  assert.equal(parsed.kept, 1, '没点名的 s1-2 作为 kept 报数');
  assert.equal(parsed.items.length, 2, 'items 只有改 + 增，kept 不混进落盘行');
  const up = parsed.items.find(it => it.upd);
  assert.equal(up.shotId, 's1');
  assert.equal(up.text, '稀疏改后的提示词');
  assert.equal(up.dur, 6, 'override.duration 经公共内核叠到这一镜');
  assert.equal(up.note, '原来的画面说明', '稀疏行没写 note → 用快照原值填底稿，落盘不会清空原说明');
  const added = parsed.items.find(it => !it.upd);
  assert.equal(added.scene, '场景一', '新增镜的场景名照 adds.scene 走，不能全挤进「场景 1」');
  assert.ok(!parsed.items.some(it => it.kept), 'kept 不进 items（由 apply.js 单独并入审查弹窗）');
  assert.equal(parsed.keptItems.length, 1, 'keptItems 带回未改镜头供审查展示');
  assert.equal(parsed.keptItems[0].ref, 's1-2');
  assert.equal(parsed.keptItems[0].orig.prompt, '第二镜', 'kept 带原快照值');
  /* 旧完整方案输入照旧走原分支（上面已验证），两路互不干扰。 */
  const old = tools.boardFullItemsOf({ scenes: [{ name: '场景一', shots: [{ ref: 's1-1', prompt: '旧路' }] }] }, snap, pics);
  assert.equal(old.items.length, 1);
  assert.equal(old.items[0].text, '旧路');
  /* merge 行（删镜）：展开成 drops，不膨胀成改镜。 */
  const merged = tools.boardFullItemsOf({ scope: 'listed', overrides: [{ ref: 's1-2', merge: true }] }, snap, pics);
  assert.equal(merged.items.length, 0);
  assert.equal(merged.drops.length, 1);
  assert.equal(merged.drops[0].ref, 's1-2');
}

/* 已有参考图：快照要带出地址与标签；摘掉一张（basePics 里、不在 pics 里）要真的从候选删掉。 */
{
  const sc = [{ id: 'scX', name: '场', shots: [{ id: 'sx', name: '', candidates: [{
    vid: 'cx', status: 'draft', origin: 'auto', prompt: '原词', dur: 5,
    refImages: ['/asset/la_a?v=2', '/asset/la_b?v=2'],
    refMeta: [{ id: 'la_a', label: '小雅' }, { id: 'la_b', label: '阿伟' }],
  }] }] }];
  const sp = tools.snapBoard(sc);
  assert.equal(sp[0].shots[0].refPics.length, 2, '快照带出每一张已有参考图');
  assert.equal(sp[0].shots[0].refPics[0].label, '小雅', '快照带出 refMeta 的显示名');
  assert.equal(sp[0].shots[0].refPics[1].assetId, 'la_b', '快照带出库条目 id');
  /* 弹窗图片表：前段是这趟随附图（图1），后段追加已有图（图2、图3）。 */
  const picsTable = [{ kind: 'image', src: 'data:image/png;base64,AA' },
    { kind: 'image', src: '/asset/la_a?v=2', rawSrc: '/asset/la_a?v=2', fromRef: true },
    { kind: 'image', src: '/asset/la_b?v=2', rawSrc: '/asset/la_b?v=2', fromRef: true }];
  /* 用户摘掉第二张已有图：basePics = [1,2]，pics 只剩 [0,2]。 */
  const row = { upd: true, shotId: 'sx', text: '原词', name: '', dur: 5, note: '', chain: '',
    pics: [0, 2], basePics: [1, 2], cfg: null };
  const r = tools.applyBoardFull([row], sc, picsTable);
  assert.equal(r.upd, 1);
  const def = sc[0].shots[0].candidates[0];
  assert.deepEqual(def.refImages, ['/asset/la_b?v=2'], '被摘的已有图从候选真正删掉，没摘的保留');
  assert.deepEqual(def.refMeta, [{ id: 'la_b', label: '阿伟' }], 'refMeta 与 refImages 同步删');
}

console.log('✓ 导演台分镜工具：快照 / 清单 / 统一格式解析与落盘 / 命名判据 / 场景认回 / 稀疏变更规格 / 已有参考图带出与摘除');
