/* 型号清单偏好一族：设置页勾出来的显示 / 隐藏 / 手填型号，合到 provider 声明上。
   声明数据在 server/registry-data.js，装配与合并入口 allProviders 在
   server/registry-config.js；状态仓的 readKey 由装配层注入。 */
'use strict';

function createModelPrefs(deps) {
  const { readKey } = deps;

  /* ============================================================================
     型号清单偏好（设置页那一张「型号清单」卡里勾出来的）
     ----------------------------------------------------------------------------
     存 localStorage 的 `sk_model_prefs`（ui.js 的 DataSync 顺手镜像成 `.data/sk_model_prefs.json`，
     `sk_model_` 这一条同步前缀盖得住它，所以云同步与整包备份都不用另外登记）：
     `{ "<keyId>:<kind>": { "typed": ["型号id"], "off": ["型号id"] } }`
     两件事合在一个键里是刻意的：「显示 / 隐藏」与「自己添加 / 删掉」改的都是同一份清单，
     拆成两个键就会出现「只删得掉、藏不住」或反之（而界面上一颗勾覆盖的是整行）。
     v24 起按 **账号 + 能力档** 分槽：同一把密钥下文字与语音各有各的型号清单，否则 MiMo
     那种「一个账号两类模型、共用一个 /v1/models」的家会把 TTS 型号混进文字下拉。
     旧的 `"<keyId>": …` 那份仍然读：**只作兜底**，并且按这一条的 modelsFilter / modelsExclude
     过滤（文字档排掉 -tts，语音档只留 -tts）；用户在新槽里改过一次之后就不再读旧格子。

     为什么**不**拿 `sk_text_models_<kid>` 继续用：那一键只管文字一类，
     生成三类若各长出一个「手填型号」的键与判据，就是同一件事的第四份实现（文字 AI 那份已经
     在 ModelPrefs 里，读旧键的一次性搬迁见 assetlib.js 的 `ModelPrefs.migrate`）。

     合并只在这一个地方做（allProviders）：/registry、relay 转发、/capabilities 三处都读它，
     分开合就会出现「设置页藏掉了、下拉里还在」。 */
  const MODEL_PREFS_KEY = 'sk_model_prefs';
  const modelPrefsNotice = { reason: '' };
  /* 缓存键与 customProviders 同一套：状态仓里那份正文。 */
  let _prefsCache = { raw: null, map: {} };
  function modelPrefs() {
    let text = null;
    try { text = readKey(MODEL_PREFS_KEY); }
    catch (e) { modelPrefsNotice.reason = '读取 ' + MODEL_PREFS_KEY + ' 失败：' + e.message; return {}; }
    if (_prefsCache.raw === text) return _prefsCache.map;
    if (!text) { _prefsCache = { raw: text, map: {} }; modelPrefsNotice.reason = ''; return {}; }
    let raw = null;
    try { raw = JSON.parse(text); } catch (e) {
      /* 读不动就当没勾过（退回上游清单），但要把原因留下：设置页那句「有 N 家勾过没被代理认」
         与「我明明藏了、它还挂着」只有这一处能说清。 */
      modelPrefsNotice.reason = '读取 ' + MODEL_PREFS_KEY + ' 失败：' + e.message;
      _prefsCache = { raw: text, map: {} };
      return {};
    }
    modelPrefsNotice.reason = '';
    /* 客户端可能走 Store（信封 { data: 值, ts }）也可能裸写 JSON 文本，值本身还可能是一串 JSON。
       一层层解到对象为止，最多两次 —— 超过两次就是有人手改了盘上的文件，按没勾过处理。 */
    for (let i = 0; i < 2; i++) {
      if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch { raw = null; break; } continue; }
      if (raw && !Array.isArray(raw) && typeof raw.data === 'object' && raw.data !== null) { raw = raw.data; continue; }
      break;
    }
    const out = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      Object.entries(raw).forEach(([kid, v]) => {
        const list = a => (Array.isArray(a) ? a.map(x => String(x).trim()).filter(Boolean) : []);
        out[String(kid)] = { typed: list(v && v.typed), off: list(v && v.off), got: Array.isArray(v && v.got) ? v.got.slice(0, 500) : [] };
      });
    }
    _prefsCache = { raw: text, map: out };
    return out;
  }
  /* 用户手填的那个型号，能力声明从哪来（**只在这一处**答这个问题）：
     ① provider 的 `modelDocs` —— 「文档里写过这个 id 支持什么」的表（见下面那五家的注释），
        它不是清单，只有用户真填了这个 id 才用得上；
     ② provider 级 `newModelDefaults` —— 这一族型号的起步能力（mimo 早就在用这一档）；
     ③ 都没有 → 只带 id。此时参数面板是空的，界面会照实说「这个型号没有能力声明」，
        而不是替平台猜一档（猜出来的档位发过去就是上游报错）。 */
  function modelDeclFor(prov, id) {
    const hit = (prov.modelDocs || []).find(m => m && m.id === id);
    if (hit) return { ...hit };
    const d = prov.newModelDefaults;
    if (d) {
      const m = { id, name: id, modes: d.modes || [], options: { ...(d.options || {}) } };
      if (d.ttsMode) m.ttsMode = d.ttsMode;
      if (d.inputRoles) m.inputRoles = { ...d.inputRoles };
      return m;
    }
    return { id, name: id, modes: [], options: {} };
  }
  /* 把偏好合到一条 provider 上：追加手填的、剔掉勾掉的。没有偏好的家**原样返回**（不复制），
     免得每次 /registry 都把十几条声明重抄一遍 —— 也免得有人以为「复制出来的那份才是真的」。 */
  function withModelPrefs(p, prefs) {
    const kid = String(p.keyId || p.id);
    const kind = String(p.modelKind || p.kind || '');
    /* 新槽优先（账号 + 能力档）；旧的按账号那一份只作兜底。 */
    const pref = (kind && prefs[kid + ':' + kind]) || prefs[kid];
    /* 识别 / 搜索挂在文字 provider 上时，这两档的型号保存在自己的槽里（kids:asr / :search）。
       不能并进 `models`（那会把文字下拉染成识别型号），单独挂一份 `serviceModels`，
       由这两档的转发路由先读它。 */
    const serviceModels = {};
    (p.extraCaps || []).forEach(c => {
      if (c !== 'asr' && c !== 'search') return;
      const sp = prefs[kid + ':' + c];
      if (!sp) return;
      const ids = [...new Set([...(sp.typed || []), ...(sp.got || []).map(m => (m && m.id) || m)]
        .map(x => String(x || '').trim()).filter(Boolean))];
      if (ids.length) serviceModels[c] = ids;
    });
    const hasService = Object.keys(serviceModels).length > 0;
    if (!pref || (!pref.typed.length && !pref.off.length)) {
      return hasService ? { ...p, serviceModels } : p;
    }
    /* 旧兜底那一份可能混着同一账号另一类模型的 id：按这一条自己的过滤声明筛一遍。
       modelsFilter 是白名单（语音档只留 -tts），modelsExclude 是黑名单（文字档排掉 -tts）。 */
    const reCache = new Map();
    const reOf = src => { if (!reCache.has(src)) { try { reCache.set(src, new RegExp(src)); } catch { reCache.set(src, null); } } return reCache.get(src); };
    const prefAllowed = id => {
      const s = String(id || '');
      if (!s) return false;
      const rf = p.modelsFilter ? reOf(p.modelsFilter) : null;
      const rx = p.modelsExclude ? reOf(p.modelsExclude) : null;
      if (rf && !rf.test(s)) return false;
      if (rx && rx.test(s)) return false;
      return true;
    };
    const typed = pref.typed.filter(prefAllowed);
    const off = pref.off.filter(prefAllowed);
    if (!typed.length && !off.length) return hasService ? { ...p, serviceModels } : p;
    const models = (p.models || []).slice();
    typed.forEach(id => { if (!models.some(m => m && m.id === id)) models.push(modelDeclFor(p, id)); });
    const merged = { ...p, models: off.length ? models.filter(m => !off.includes(String(m && m.id))) : models };
    /* 手填的型号在 /capabilities 那一侧是「接口没给过的」，apply 会把它们保留（声明优先），
       但上游真给出同 id 的声明时应当覆盖 —— 那已由 Capabilities.apply 第一段循环做掉。
       这里刻意不再往 provider 上抄一份「哪些是手填的 / 哪些被藏了」：页面本来就读同一个 localStorage 键，
       多带一份就是第二个真相源（两边不一致时没人说得清哪一份是用户刚勾的）。 */
    if (hasService) merged.serviceModels = serviceModels;
    return merged;
  }

  return { MODEL_PREFS_KEY, modelPrefsNotice, modelPrefs, withModelPrefs };
}

module.exports = { createModelPrefs };
