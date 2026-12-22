#!/usr/bin/env node
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { validateProviders, validateAssetStore, validateInterfaceShapes } = require('../server/providers/validate.js');
const good = { id: 'a', name: 'A', kind: 'image', relay: '/a', models: [{ id: 'm' }], endpoints: { create: '/x' } };
const dupId = { ...good, name: 'A2' };
const docOnly = { id: 'c', name: 'C', kind: 'audio', relay: '/c', newModelDefaults: { modes: ['text_to_speech'] } };
const text = { id: 'd', name: 'D', kind: 'text', relay: '/textai/d', endpoints: { chat: '/chat/completions' } };
const bad = { id: 'b', kind: 'nope', relay: 'b' };
/* relay 共用只允许「等价声明」（base / keyEnv / endpoints 完全一致）：
   前缀挂了不等价的几家，转发按前缀取第一家，第二家的请求与密钥会打到第一家的地址上
   （v19 以前八家文字 AI 共用 /textai，OpenAI 的密钥被原样发给 api.deepseek.com）。 */
const equiv1 = { id: 'e1', name: 'E1', kind: 'video', relay: '/eq', keyId: 'eq', base: 'https://eq.example', keyEnv: 'EQ_KEY',
  endpoints: { create: '/gen', models: '/models' }, models: [{ id: 'm' }] };
const equiv2 = { ...equiv1, id: 'e2', kind: 'image' };           // 等价：合法共用
const inequiv = { ...equiv1, id: 'e3', base: 'https://other.example' };  // base 不同：必须红
const r = validateProviders([good, dupId, equiv1, equiv2, docOnly, text, bad, inequiv]);
assert.equal(r.ok, false);
assert.ok(r.invalid.some(x => x.id === 'a' && x.errors.some(e => /id 重复/.test(e))));
assert.ok(r.sharedRelays.includes('/eq'), '等价共用要登记在 sharedRelays');
assert.ok(!r.invalid.some(x => (x.id === 'e1' || x.id === 'e2') && /relay 前缀/.test(x.errors.join(''))),
  '等价声明共用 relay 是合法的');
assert.ok(r.invalid.some(x => x.id === 'e3' && /relay 前缀/.test(x.errors.join(''))), '不等价共用 relay 要红');
assert.ok(r.invalid.some(x => x.id === 'b' && x.errors.some(e => /kind/.test(e))));
assert.equal(validateProviders([good, equiv1, equiv2, docOnly, text]).ok, true);
assert.equal(validateProviders([{ id: 'x', name: 'X', kind: 'video', relay: '/x' }]).ok, false, '没有型号来源要报错');
assert.equal(validateProviders([{ id: 'x', name: 'X', kind: 'text', relay: '/x' }]).ok, false, '文字缺 chat 要报错');
/* modelsExclude：某些平台 /models 把 TTS 也列进来，文字档要能声明排掉哪一类。 */
assert.equal(validateProviders([{ ...text, id: 'x4', relay: '/textai/x4', modelsExclude: 1 }]).ok, false, 'modelsExclude 不是字符串要红');
assert.equal(validateProviders([{ ...text, id: 'x5', relay: '/textai/x5', modelsExclude: '-tts' }]).ok, true, 'modelsExclude 字符串合法');
/* extraCaps（语音识别 / 联网搜索）：拼错一个字母不会报错、只会让设置页少一格 —— 值必须按白名单查，
   而且只能挂在文字供应商上（只有它们才有 /audio/transcriptions 与对话模型）。
   两档还必须各带一份端点声明：只有 extraCaps 会在界面上多一行、点下去必失败；
   只有端点声明会没人看得见。 */
const asrDecl = { style: 'openai', path: '/audio/transcriptions', model: 'whisper-1' };
const searchDecl = { style: 'api', path: '/tools/search', body: { query: 'query', limit: 'count' },
  results: 'results', fields: { url: 'url' } };
assert.equal(validateProviders([{ ...text, id: 'x1', relay: '/textai/x1', extraCaps: ['asr', 'search'], asr: asrDecl, search: searchDecl }]).ok, true,
  '有 extraCaps + 端点声明才合法');
assert.equal(validateProviders([{ ...text, id: 'x2', relay: '/textai/x2', extraCaps: ['asrr'] }]).ok, false, '拼错的 extraCaps 要红');
assert.equal(validateProviders([{ ...text, id: 'x3', relay: '/textai/x3', extraCaps: 'asr' }]).ok, false, 'extraCaps 不是数组要红');
assert.equal(validateProviders([{ ...good, id: 'x4', relay: '/x4', extraCaps: ['asr'] }]).ok, false, '图片供应商声明 asr 要红');
assert.equal(validateProviders([{ ...text, id: 'x8', relay: '/textai/x8', extraCaps: ['asr'] }]).ok, false,
  '只有 extraCaps 没有端点声明要红（界面上画得出来、请求一定失败）');
assert.equal(validateProviders([{ ...text, id: 'x9', relay: '/textai/x9', asr: asrDecl }]).ok, false,
  '有端点声明但 extraCaps 里没有它要红（界面不会画，等于白写）');
assert.equal(validateProviders([{ ...text, id: 'x10', relay: '/textai/x10', extraCaps: ['asr'], asr: { ...asrDecl, style: 'nope' } }]).ok, false,
  'asr.style 不认识要红');
assert.equal(validateProviders([{ ...text, id: 'x11', relay: '/textai/x11', extraCaps: ['search'], search: { ...searchDecl, results: '' } }]).ok, false,
  '搜索没有 results 字段要红');
assert.equal(validateProviders([{ ...text, id: 'x12', relay: '/textai/x12', extraCaps: ['search'], search: { style: 'chat', path: '/chat/completions' } }]).ok, false,
  '对话式搜索没有 tool.type 要红');
/* refSyntax（素材引用语法）：H3 那一族是 <Picture {n}> / <Video {n}> / <Audio {n}>；
   少了 {n} 的模板会把每一张素材都写成同一个标签。 */
assert.equal(validateProviders([{ ...good, id: 'x5', relay: '/x5', refSyntax: { picture: '<Picture {n}>', video: '<Video {n}>', audio: '<Audio {n}>' } }]).ok, true, '合法的 refSyntax 要认');
assert.equal(validateProviders([{ ...good, id: 'x6', relay: '/x6', refSyntax: { picture: '<Picture>' } }]).ok, false, 'refSyntax 少了 {n} 要红');
assert.equal(validateProviders([{ ...good, id: 'x7', relay: '/x7', refSyntax: { image: '<Picture {n}>' } }]).ok, false, 'refSyntax 档名拼错要红');
/* 多段 relay（/textai/<id> 这种一段家族名 + 一段 id）是合法形状 */
assert.equal(validateProviders([{ ...good, id: 'p1', relay: '/textai/p1' }]).ok, true, '多段 relay 要认');
/* 声明了输入槽位（inputRoles）就必须有 create.inputTemplates 把它放进提交体 ——
   差一个就是「槽位画得出来、提交那一刻整个丢掉」，用户放了素材、钱照扣。 */
const slots = { id: 's1', name: 'S1', kind: 'video', relay: '/s1', endpoints: { create: '/x' },
  models: [{ id: 'm', inputRoles: { first_frame: { max: 1 } } }],
  create: { endpoint: 'create', body: { model: 'model' } } };
assert.equal(validateProviders([slots]).ok, false, 'inputRoles 没有对应 inputTemplates 要红');
assert.ok(validateProviders([slots]).errors.join('').includes('first_frame'));
slots.create.inputTemplates = { first_frame: { to: 'image', many: false, tmpl: '$url' } };
assert.equal(validateProviders([slots]).ok, true, '补上模板就合法');
/* TTS 模板族豁免：复刻的参考音频按约定走 create.template 的 {{voice}}（gen-forms.synthTts 同一收口），
   不走 inputTemplates —— 有 tts 声明的家族不按槽位查模板。 */
const ttsClone = { id: 't1', name: 'T1', kind: 'audio', relay: '/t1', endpoints: { create: '/x' },
  tts: { voices: [], textRole: 'assistant', styleRole: 'user', responsePath: 'x' },
  modelDocs: [{ id: 'm', ttsMode: 'clone', inputRoles: { reference_audio: { max: 1, min: 1 } } }],
  create: { endpoint: 'create', template: { model: '{{model}}', audio: { voice: '{{voice}}' } } } };
assert.equal(validateProviders([ttsClone]).ok, true, 'TTS 模板族的复刻槽位按约定走 {{voice}}，不该红');

/* S1 新声明字段：写错了机制会静默不生效（幂等键没进体 / 上传走错路 / 报价按 micros 读成 ¥0），
   所以每类字段的坏形状都要当场红，合法声明要认。 */
const declBase = { id: 'shz', name: '拾帧', kind: 'video', relay: '/shz', models: [{ id: 'm' }],
  endpoints: { create: '/web-api/jobs', uploads: '/v1/uploads' } };
const declGood = { ...declBase, create: {
  idempotencyBody: 'idempotency_key',
  upload: { style: 'raw', filenameHeader: 'X-Daipao-Filename', uriFrom: 'uri' },
  inputOrder: ['reference_image', 'reference_video', 'reference_audio'],
  sizeFields: { parent: 'params' },
}, retrieve: { idFrom: 'job_id', urlFrom: 'pickup_url', taskFallback: true },
  pricing: { type: 'quote', amountField: 'estimated_cost_cny', needDuration: false, nest: { parent: 'params' } },
  balance: { style: 'field', field: 'balance_cny' } };
assert.equal(validateProviders([declGood]).ok, true, '完整的 S1 声明要认');
const declBad = patch => validateProviders([{ ...declGood, ...patch }]);
assert.equal(declBad({ create: { ...declGood.create, idempotencyBody: 1 } }).ok, false, 'idempotencyBody 非字符串要红');
assert.equal(declBad({ create: { ...declGood.create, upload: { style: 'multipart' } } }).ok, false, '未知 upload.style 要红');
assert.equal(validateProviders([{ ...declGood, endpoints: { create: '/web-api/jobs' } }]).ok, false, 'raw 上传缺 endpoints.uploads 要红');
assert.equal(declBad({ create: { ...declGood.create, inputOrder: 'image' } }).ok, false, 'inputOrder 非数组要红');
assert.equal(declBad({ create: { ...declGood.create, sizeFields: { parent: 9 } } }).ok, false, 'sizeFields.parent 非字符串要红');
assert.equal(declBad({ retrieve: { taskFallback: 'yes' } }).ok, false, 'taskFallback 非布尔要红');
assert.equal(declBad({ pricing: { ...declGood.pricing, amountField: 9 } }).ok, false, 'amountField 非字符串要红');
assert.equal(declBad({ pricing: { ...declGood.pricing, needDuration: 'false' } }).ok, false, 'needDuration 非布尔要红');
assert.equal(declBad({ pricing: { ...declGood.pricing, nest: { parent: 'params', fields: 'duration_seconds' } } }).ok, false, 'pricing.nest.fields 非数组要红');
assert.equal(validateProviders([{ ...declGood, pricing: { ...declGood.pricing, nest: { parent: 'params', fields: ['duration_seconds'] } } }]).ok, true,
  'pricing.nest.fields 合法声明要认');
assert.equal(declBad({ balance: { style: 'field' } }).ok, false, 'balance.field 缺失要红');
/* 声明了 raw 上传但端点确实在的那一条（declGood 的 baseline 已覆盖）——这里只确认没声明这些字段的普通平台照旧合法 */
assert.equal(validateProviders([{ ...declBase, create: { body: { model: 'model' } } }]).ok, true,
  '没声明 S1 字段的普通平台一字不变');
/* 能力清单与平台工具的新声明（catalog / ledger / assistant / 配音）：坏形状要红，合法要认。 */
assert.equal(declBad({ modelsGrow: 'no' }).ok, false, 'modelsGrow 非布尔要红');
assert.equal(declBad({ modelsShape: '' }).ok, false, 'modelsShape 空串要红');
assert.equal(validateProviders([{ ...declGood, modelsShape: 'shizhenCatalog', modelsGrow: false }]).ok, true, 'modelsShape + modelsGrow 合法要认');
assert.equal(declBad({ ledger: { dataField: 'lines' } }).ok, false, 'ledger 缺 amountField 要红');
assert.equal(declBad({ ledger: { dataField: 'lines', amountField: 'amount_cny' } }).ok, false,
  '声明了 ledger 但 endpoints.ledger 没写要红');
assert.equal(validateProviders([{ ...declGood,
  endpoints: { ...declGood.endpoints, ledger: '/v1/account/ledger' },
  ledger: { dataField: 'lines', amountField: 'amount_cny', totals: { spent: 'spent_cny' } } }]).ok, true,
  'ledger 合法声明要认');
assert.equal(declBad({ promptTools: { optimize: { endpoint: 'nope' } } }).ok, false, 'promptTools 点名不存在的端点要红');
assert.equal(declBad({ promptTools: { optimize: { endpoint: 'assistant', poll: 3 } } }).ok, false, 'promptTools.poll 非字符串要红');
assert.equal(validateProviders([{ ...declGood,
  endpoints: { ...declGood.endpoints, assistant: '/v1/assistant/script', assistantPoll: '/v1/assistant/script/{id}' },
  promptTools: { optimize: { endpoint: 'assistant', poll: 'assistantPoll', taskKinds: { h3_t2v: 't2va' } } } }]).ok, true,
  'promptTools 合法声明要认');
assert.equal(declBad({ create: { ...declGood.create, voiceDub: { toggle: 'platform_voice' } } }).ok, false, 'voiceDub 缺 target/role 要红');
assert.equal(validateProviders([{ ...declGood, create: { ...declGood.create,
  voiceDub: { toggle: 'platform_voice', target: 'voice_audio', role: 'reference_audio', to: 'params', text: 'voice_text' } } }]).ok, true,
  'voiceDub 合法声明要认');
console.log('✓ provider 声明校验通过');

/* 真实注册表也要过同一套（这张判据以前只测 fixture，
   新加一家平台写坏了、`/capabilities` 少一档、设置页下拉空着，这里都不会红）。
   registry 从 app.js 搬进 registry-config.js 之后，测试才拿得到它 —— 搬之前那 3000 行
   组合根 require 一次就把整个代理连 .env 带监听都起起来了，所以只能测假的。 */
const { REGISTRY } = require('../server/registry-config.js');
assert.ok(Array.isArray(REGISTRY.providers) && REGISTRY.providers.length > 0, '真实注册表读不出来（REGISTRY.providers 空了？）');
const real = validateProviders(REGISTRY.providers);
assert.ok(real.ok, '真实注册表有坏声明：\n' + real.errors.map(e => '  · ' + e).join('\n'));
/* 四档都得有人：少一档不是「这一类还没接」，是设置页与工作台那一档整排空掉，
   而页面按声明画图，不会报错也不会有人发现。 */
assert.deepEqual(['image', 'video', 'audio', 'text'].filter(k => !REGISTRY.providers.some(p => p.kind === k)), [],
  '真实注册表缺类型档');

/* 上面那句 ok 之后，这条判据本身还是可能永远绿：校验器对着**一份本来就没毛病的表**
   当然回 true，谁也不知道它认不认得出真实条目长坏的样子。这里拿真实表的第一家改一个字，
   要求它必须被标红 —— 判据自己也得被验一次。 */
const corrupt = REGISTRY.providers.map((p, i) => (i === 0 ? { ...p, kind: 'nope' } : p));
const caught = validateProviders(corrupt);
assert.equal(caught.ok, false, '把真实注册表第一家改成非法 kind，校验器却没红 —— 上面那条真实表判据是空的');
assert.ok(caught.invalid.some(x => x.id === REGISTRY.providers[0].id && /kind/.test(x.errors.join(''))),
  '真实表改坏了，报错却没点名那一家');
/* MiMo：文字与语音共用一把密钥，两个 relay 段；文字档要能被 TextAI 认到，
   型号能力按 modelDocs 声明，并且 /models 里把 -tts 排掉。 */
const mimoText = REGISTRY.providers.find(p => p.id === 'mimo-text');
assert.ok(mimoText && mimoText.kind === 'text' && mimoText.keyId === 'mimo', 'MiMo 文字 AI 声明不见了');
assert.ok(mimoText.endpoints && mimoText.endpoints.chat && mimoText.endpoints.models, 'MiMo 文字档缺 chat / models 端点');
assert.ok((mimoText.modelDocs || []).some(m => m.id === 'mimo-v2.6-flash' && m.vision && m.audio && m.video),
  'MiMo 文字型号的三类输入能力没声明');
assert.equal(mimoText.modelsExclude, '-tts', 'MiMo 文字档没把 TTS 型号排掉');
console.log('✓ 真实注册表校验通过（' + REGISTRY.providers.length + ' 家，v' + REGISTRY.version + '）');

/* assetStore 声明（顶层一条）：/asset/<id>、渲染素材解析、本机补存三处都靠它知道
   「去问哪一家、换成响应里哪个字段的地址」。真表必须有，并且点名的供应商、retrieve 的 {id}
   与 urlFields 都得站得住 —— 坏任一样，运行期表现都是「资产永远取不回」且不抛错。
   三条变异各拆一样，要求校验器当场红。 */
const store = validateAssetStore(REGISTRY);
assert.equal(store.declared, true, '真实注册表没有 assetStore 声明：/asset/<id> 不知道去哪一家换地址');
assert.ok(store.ok, 'assetStore 声明有坏字段：\n' + store.errors.map(e => '  · ' + e).join('\n'));
const storeBad = patch => validateAssetStore(Object.assign({}, REGISTRY, { assetStore: Object.assign({}, REGISTRY.assetStore, patch) }));
assert.equal(storeBad({ provider: 'nope' }).ok, false, '点名的供应商不存在却没红');
assert.equal(storeBad({ retrieve: '/api/open/v1/assets/latest' }).ok, false, 'retrieve 少了 {id} 却没红');
assert.equal(storeBad({ urlFields: [] }).ok, false, 'urlFields 空着却没红');
assert.equal(validateAssetStore({ providers: REGISTRY.providers }).declared, false, '没有声明是合法状态');
const { resolveAssetStore } = require('../server/registry-config.js');
const resolved = resolveAssetStore(REGISTRY);
assert.ok(resolved && /^https:\/\//.test(resolved.base) && resolved.keyEnv,
  'resolveAssetStore 没从点名的供应商取到 base / keyEnv');
assert.equal(resolveAssetStore({ assetStore: { provider: 'nope', retrieve: '/x/{id}' }, providers: REGISTRY.providers }), null,
  '点名不存在时 resolveAssetStore 该回 null（不猜一家兜底）');
console.log('✓ assetStore 声明校验通过（' + resolved.provider + '）');

/* interfaceShapes（自定义供应商的接口族）：template 必须真实存在；
   声明了 needs:['retrieve'] 的族，模板必须有 endpoints.retrieve + retrieve 配置 ——
   以前 file-id-retrieve 形状写着「要再换一次地址」，模板却没有 retrieve 环节，
   按那一族添加的自定义供应商永远换不到产物地址，谁都不会红。 */
const shapes = validateInterfaceShapes(REGISTRY);
assert.ok(shapes.ok, '真实 interfaceShapes 有坏声明：\n' + shapes.errors.join('\n'));
const fakeReg = { providers: [{ id: 't1', name: 'T', kind: 'video', relay: '/t1', models: [{ id: 'm' }], endpoints: { create: '/x' } }],
  interfaceShapes: { video: [{ id: 'fr', name: 'F', template: 't1', needs: ['retrieve'] }] } };
assert.equal(validateInterfaceShapes(fakeReg).ok, false, '承诺 retrieve 而模板没有要红');
assert.equal(validateInterfaceShapes({ providers: fakeReg.providers, interfaceShapes: { video: [{ id: 'fr', name: 'F', template: 'nope' }] } }).ok, false,
  'template 指向不存在的 id 要红');
assert.equal(validateInterfaceShapes({ providers: fakeReg.providers }).ok, true, '没有 interfaceShapes 是合法状态');
console.log('✓ interfaceShapes 声明校验通过');

/* 型号清单响应形状：以前六处各抄一张字段表且互不相同（result 只有服务端认、items 只有资产库认）。
   现在统一读顶层 modelList.fields；这里验服务端那份照声明取数，并盯住页面不再长出第二张表。 */
const { modelRowsOf } = require('../server/registry-config.js');
assert.deepEqual(modelRowsOf(REGISTRY, [1]), [1], '响应本身是数组也要认');
for (const f of ['data', 'models', 'result', 'items']) {
  assert.deepEqual(modelRowsOf(REGISTRY, { [f]: [f] }), [f], '顶层 modelList.fields 里的 ' + f + ' 没被认出来');
}
assert.deepEqual(modelRowsOf(REGISTRY, { weird: [6] }), [], '没声明的字段不该被当成清单');
assert.deepEqual(modelRowsOf({ modelList: { fields: ['weird'] } }, { weird: [7] }), [7], '声明换了字段表却没照它取');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const apiSrc = read('web/domain/api/registry.js');
assert.ok(/modelRows\(d\)\s*\{/.test(apiSrc) && /_reg\.modelList/.test(apiSrc),
  'Api.modelRows 没读注册表的 modelList 声明');
const modelSites = ['web/domain/text-ai/chat.js', 'web/domain/text-ai/prov.js', 'web/director/engine.js', 'web/pages/studio/models.js', 'web/pages/settings/models.js', 'web/pages/settings/custom.js'];
for (const f of modelSites) {
  assert.ok(!/d\.data \|\| d\.models/.test(read(f)), f + ' 还自己抄着型号清单字段表，没走 Api.modelRows');
}
console.log('✓ 型号清单响应形状统一读 modelList 声明');
