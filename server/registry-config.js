/* 供应商注册表的装配层：声明数据在 server/registry-data.js（REGISTRY 纯数据），
   两份本机覆盖各成一件——自定义接口 server/registry-custom.js、
   型号清单偏好 server/registry-prefs.js。这一份只做装配与对外接口：
   调用方与导出形状不变，合并入口 allProviders 只在这里。 */
'use strict';
const { REGISTRY } = require('./registry-data.js');
const { createCustomProviders } = require('./registry-custom.js');
const { createModelPrefs } = require('./registry-prefs.js');

// 自定义接口与型号偏好都要读 .data 里的文件，所以这两族做成工厂：
// app 组合根把状态仓的 readKey 与 security 的 safeOutboundUrl 注进来。
function createRegistryConfig(deps) {
  const { readKey, safeOutboundUrl } = deps;
  const { CUSTOM_RELAY, customNotice, customProviders, buildCustom } =
    createCustomProviders({ readKey, safeOutboundUrl });
  const { MODEL_PREFS_KEY, modelPrefsNotice, modelPrefs, withModelPrefs } =
    createModelPrefs({ readKey });

  /* 内置 + 自定义 + 型号偏好。/registry、relay 转发、/capabilities
     三处都读它 —— 合并只在这一个地方做，免得出现「设置页加好了、能力接口却说找不到平台」。
     偏好只读一次（一次 statSync + 可能的解析）再逐家套：一条请求里问二十次同一个文件没有意义。 */
  let _allCache = { prefs: null, custom: null, out: null };
  function allProviders() {
    const prefs = modelPrefs();
    const custom = customProviders();
    if (_allCache.out && _allCache.prefs === prefs && _allCache.custom === custom) return _allCache.out;
    const out = REGISTRY.providers.concat(custom).map(p => withModelPrefs(p, prefs));
    _allCache = { prefs, custom, out };
    return out;
  }


  /* ---------- 注册表端点命名 ----------
     素材上传端点统一叫 uploads / complete（客户端只认这一套名字）。
     没有「老写法也认」那一层：改名就同时改声明，改完必须重启代理，
     否则页面拿到的是旧注册表、上传直接报「暂无素材上传接口」——
     这种情况由 REGISTRY.version 与页面的旧代理提示来说清楚。 */


  return {
    CUSTOM_RELAY, customNotice, MODEL_PREFS_KEY, modelPrefsNotice,
    allProviders, customProviders, buildCustom, modelPrefs,
  };
}

/* assetStore 声明 + 它点名的那一家供应商 → 「换地址」要用的口径（base / keyEnv 只从供应商那里取一次）。
   没有声明、或点名的那一家不存在 → null（调用方按「这家没有资产接口」处理，不猜一家兜底）。 */
function resolveAssetStore(reg) {
  const d = reg && reg.assetStore;
  if (!d || !d.retrieve) return null;
  const p = (reg.providers || []).find(x => x && x.id === d.provider);
  if (!p) return null;
  return {
    provider: p.id,
    base: String(p.base || '').replace(/\/+$/, ''),
    keyEnv: p.keyEnv || '',
    retrieve: d.retrieve,
    urlFields: Array.isArray(d.urlFields) && d.urlFields.length ? d.urlFields : ['url'],
    mimeField: d.mimeField || '',
  };
}

/* 型号清单响应 → 数组（形状只认顶层 modelList.fields 那一份声明）。
   页面那份是 Api.modelRows —— 两边跑在不同的运行时（CJS / 经典脚本），无法共享一个文件，
   但字段表与判定顺序都取自同一处声明，漂不了。 */
function modelRowsOf(reg, d) {
  if (Array.isArray(d)) return d;
  const fields = (reg && reg.modelList && Array.isArray(reg.modelList.fields) && reg.modelList.fields.length)
    ? reg.modelList.fields : ['data', 'models', 'result', 'items'];
  for (const f of fields) {
    const v = d && d[f];
    if (Array.isArray(v)) return v;
  }
  return [];
}

module.exports = { REGISTRY, createRegistryConfig, resolveAssetStore, modelRowsOf };
