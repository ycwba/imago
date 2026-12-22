/* 导演台 e2e 种子工厂：候选 / 镜头 / 工作区的字段形状只有这一份。
   候选字段一变只改这里，不再逐条判据各抄一份（旧形状的判据迁移时逐条对齐到这里）。
   覆盖字段走 opts 浅合并；数组字段每条种子现造，不共享引用。 */
'use strict';

function candOf(vid, prompt, opts = {}) {
  const status = opts.status || 'draft';
  return {
    vid, shotId: '', created: Date.now(), prompt,
    origin: status === 'draft' ? 'auto' : 'imported', status,
    progress: status === 'succeeded' ? 100 : 0,
    url: null, error: null, selected: false, locked: false,
    trimS: null, trimE: null, provider: status === 'succeeded' ? 'probevideo' : '',
    priceText: '', priceMicros: null, duration: status === 'succeeded' ? 5 : null,
    model: 'probe-v1', modelAuto: '', tier: 'fast', res: '768p', ar: '16:9', size: '', dur: 5,
    refImages: [], refMeta: [], refVideo: null, refAudio: null, keyframes: [], combo: '',
    firstFrame: null, lastFrame: null, linkPrev: '',
    ...opts,
  };
}

function shotOf(id, name, candidates, opts = {}) {
  return { id, name, draw: 1, line: '', lineWho: '', note: '', selId: null, candidates, ...opts };
}

function workspaceOf(id, name, shots, opts = {}) {
  return {
    projects: [{
      id, name, curScene: 0, curShot: 0,
      scenes: [{ id: 'sc1', name: '场景 1', shots }],
      film: { clips: [], voices: [], captions: [], markers: [], tracks: { visibility: {}, locks: {} } },
    }],
    curId: id, roles: [], ts: Date.now(), ...opts,
  };
}

module.exports = { candOf, shotOf, workspaceOf };
