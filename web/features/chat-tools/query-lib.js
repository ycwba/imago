/* 助手工具目录 · 只读查询表前半（技能/任务/素材/设置）与任务行小件，门面装配见 ../chat-tools.js。 */
export function createChatToolsQueryLib(S) {
  const { CACHES, DRA, K_NOTICE, SCOPE_TYPE, autoRun, cap, caps, charRows, ctxFiles, domPicks, hostCtx, localHistory, modelNow, num, page, pageZh, probeWatch, provFlags, provNow, reg, remoteHistory, save, snapOn, usableMap, usageStat, when, wread } = S;
  /* ============================================================================
     只读查询表：arg / doc / run 三份只写一次，系统提示词里的清单由这张表现拼。
     这一张表里全是 GET 与本机读，没有任何写入 —— 写入一律走下面的 ACTS（要确认）。
     ========================================================================== */
  /* 看图只有这一份：read_file 的图片分支与 asset_open 都调它。
     成功回 { text, model }，失败回 { err }；调用方只负责把 err 原样说给模型。 */
  async function lookAtImage(label, src, ask) {
    if (!window.TextAI) return { err: '文字 AI 客户端没有加载（web/domain/text-ai.js）' };
    const r = await reg();
    const prov = await provNow();
    const model = modelNow(prov);
    if (!prov || !model) return { err: '没法看图：文字 AI 还没在设置里选好供应方与型号（设置页「供应商与密钥 → 文字」那一档）。' };
    const vis = await TextAI.visionAsync(r, prov, model);
    if (!vis.ok) return { err: '型号「' + vis.model + '」不能识图（' + vis.why + '）。要真看图就去设置页换成支持图片的型号，或把「识图能力」设为支持。' };
    const imgs = await TextAI.prepImages([{ label: label || '素材', src }], { max: 1 });
    if (!imgs.length) return { err: '这张图读不出像素（可能损坏、不是图片，或链接已经取不到字节）。' };
    const q = String(ask || '说清画面里真实可见的内容：主体、场景、光线、色调、构图，以及能用于生图的描述要点。');
    try {
      const txt = await window.AiStream.text(r, '你是看图助手。只说这张图里真实可见的内容，不要编造、不要替它补没画出来的东西。用中文，短句。',
        q, { images: imgs, model, noTools: true, prov });
      return { text: txt, model };
    } catch (e) { return { err: '看图这一步失败了：' + cap(errText(e), 220) }; }
  }
  /* --------------------------------------------------------------------------
     任务详情：本机先认人（哪一家 / 产物号 / 提示词），平台再问一次现状。
     一次查多条只发一轮请求：`Api.pollMany` 是「一批问回一次」的唯一入口
     （列表型平台在同一轮里共用一份列表快照，见 api.js 的 LIST_SNAP）。
     查不到按原因分档说清楚 —— 「本机没有记录」不许说成「平台没有这条」。
     -------------------------------------------------------------------------- */
  const taskProv = id => (id && window.Api && Api.provOf) ? Api.provOf(id) : null;
  const taskName = prov => (prov && (prov.displayName || prov.name || prov.id)) || '';
  const taskTs = v => {
    const ms = (window.AssetLib && AssetLib.tsMs) ? AssetLib.tsMs(v) : 0;
    return ms ? when(ms) : '';
  };
  function taskStatusZh(p) {
    if (!p) return '';
    const raw = String(p.status || '');
    const zh = (window.Wb && Wb.stText) ? Wb.stText(raw) : raw;
    return zh || (p.failed ? '生成失败' : p.done ? '已完成' : '生成中');
  }
  /* 查不到的那一条：结论一句 + 本机缓存里最后一次看到的样子（不能替代平台现状，但能说明它曾是什么）。 */
  function taskMiss(r, why) {
    const e = r.entry;
    const o = { 任务号: r.genId || r.taskId || r.assetId, 结论: why };
    if (r.provId) o.平台 = taskName(taskProv(r.provId)) || r.provId;
    if (e) {
      const bits = [];
      if (e.status) bits.push('最后一次看到：' + (taskStatusZh({ status: e.status }) || e.status));
      if (e.assetId) bits.push('产物号 ' + e.assetId);
      if (e.ts) bits.push(taskTs(e.ts));
      if (bits.length) o.本机记录 = bits.join(' · ');
    }
    return o;
  }
  function taskRowOf(r, prov, p) {
    const e = r.entry || {};
    const o = {
      任务号: p.genId || r.genId || r.taskId || '',
      平台: taskName(prov) || r.provId,
      状态: taskStatusZh(p) + (p.running ? '（还在跑，过一会儿再看）' : ''),
    };
    if (p.error) o.错误 = cap(p.error, 300);
    if (p.assetId) o.产物号 = p.assetId;
    if (p.url) o.产物地址 = cap(p.url, 200);
    if (p.model) o.型号 = p.model;
    const spec = [p.tier, p.res, p.ar, p.quality, p.format,
      p.count ? p.count + ' 份' : '', p.duration ? p.duration + ' 秒' : ''].filter(Boolean);
    if (spec.length) o.规格 = spec.join(' · ');
    const cost = (window.Api && Api.priceText) ? Api.priceText(prov, p) : '';
    if (cost) o.消耗 = cost;
    /* 平台不给提示词时 parseItem 已从本机归档补上（promptLocal 标明来源）。 */
    const prompt = p.prompt || e.prompt || '';
    if (prompt) { o.提示词 = cap(prompt, 400); o.提示词来源 = p.promptLocal || (!p.prompt && e.prompt) ? '本机归档' : '平台'; }
    if (window.AssetLocal && AssetLocal.stateOf) {
      const st = AssetLocal.stateOf({ provider: (prov && prov.id) || r.provId,
        assetId: p.assetId || e.assetId, genId: p.genId || r.genId, url: p.url });
      const lid = AssetLocal.localAssetIdOf
        ? (AssetLocal.localAssetIdOf(p.url || '') || AssetLocal.localAssetIdOf(e.src || '')) : '';
      o.在本机 = st.local ? (lid || '有') : '没有（要留一份就去资产库把这一条存回本机）';
    }
    const t = [p.created ? '提交 ' + taskTs(p.created) : '', p.completed ? '完成 ' + taskTs(p.completed) : '']
      .filter(x => x && !/ 0?$/.test(x));
    if (t.length) o.时间 = t.join(' · ');
    o.查到 = when(Date.now());
    return o;
  }
  async function taskDetailRows(items, providerId) {
    const L = window.AssetLib || null;
    const rows = (items || []).map(it => {
      const taskId = String((it && it.taskId) || '').trim();
      const assetId = String((it && it.assetId) || '').trim();
      let entry = null;
      try {
        if (L && taskId) entry = L.findByTaskId(taskId, providerId) || L.findByAssetId(taskId, providerId);
        if (!entry && L && assetId) entry = L.findByAssetId(assetId, providerId) || L.findByTaskId(assetId, providerId);
      } catch (e) { entry = null; }
      const provId = String(providerId || (entry && entry.provider) || '').trim();
      const genId = String(taskId || (entry && (entry.genId || entry.taskId || entry.id)) || assetId || '').trim();
      return { given: taskId || assetId, taskId, assetId, entry, provId, genId };
    });
    const res = new Map();
    const todo = [];
    for (const r of rows) {
      if (!r.given) { res.set(r, taskMiss(r, '没给任务号（taskId / ids）或产物号（assetId）。')); continue; }
      if (/^la_/.test(r.taskId || r.assetId)) {
        res.set(r, taskMiss(r, '这是本机资产号（la_ 开头），不是平台任务号；要看这份文件用 asset_open，'
          + '要查它从哪一次生成来，就把对应的任务号或平台产物号拿来查。'));
        continue;
      }
      if (!r.provId) {
        res.set(r, taskMiss(r, '本机缓存里没有这个号，也不知道它属于哪一家平台 —— 给 provider（平台 id）再查一次；'
          + '本机添加了哪些平台见 overview。'));
        continue;
      }
      const prov = taskProv(r.provId);
      if (!prov) { res.set(r, taskMiss(r, '注册表里没有平台 id「' + r.provId + '」。')); continue; }
      const ep = prov.endpoints || {};
      if (!ep.detail && !ep.poll && !ep.list) {
        res.set(r, taskMiss(r, '「' + taskName(prov) + '」没有声明可查任务的接口（注册表 endpoints 里没有 detail / poll / list），查不了它上面的任务。'));
        continue;
      }
      if (!r.genId || (!r.taskId && !r.entry)) {
        res.set(r, taskMiss(r, '只给了产物号，本机缓存里没找到它对应的任务号；平台是按任务号查的，这一条查不了。'));
        continue;
      }
      todo.push(r);
    }
    const groups = new Map();
    for (const r of todo) {
      if (!groups.has(r.provId)) groups.set(r.provId, []);
      groups.get(r.provId).push(r);
    }
    for (const [provId, list] of groups) {
      const prov = taskProv(provId);
      const got = new Map();
      try {
        const m = await Api.pollMany(prov, list.map(r => r.genId));
        m.forEach((v, k) => got.set(String(k), v));
      } catch (e) {
        list.forEach(r => res.set(r, taskMiss(r, '查这一批任务失败了：' + cap(errText(e), 220))));
        continue;
      }
      const onlyList = String(prov.pollVia || '') === 'list' || (!prov.endpoints.detail && !prov.endpoints.poll);
      for (const r of list) {
        const hit = got.get(r.genId);
        if (!hit) {
          res.set(r, taskMiss(r, onlyList
            ? '在「' + taskName(prov) + '」的任务列表里没有找到这个号（可能已被平台清理，或不在最近这几页里）。'
            : '平台上没有回这一条（按这个任务号查不到）。'));
          continue;
        }
        if (hit.error) {
          res.set(r, taskMiss(r, '查这条任务失败了：' + cap(errText(hit.error), 220)));
          continue;
        }
        if (!hit.p) {
          res.set(r, taskMiss(r, '本机没有记录，平台上也没查到这一条。'));
          continue;
        }
        res.set(r, taskRowOf(r, prov, hit.p));
      }
    }
    return rows.map(r => res.get(r) || taskMiss(r, '这一条没有查成。'));
  }
  async function taskDetailOne(taskId, assetId, providerId) {
    const rows = await taskDetailRows([{ taskId, assetId }], providerId);
    return rows[0];
  }
  async function taskDetailMany(ids, providerId) {
    const rows = await taskDetailRows(ids.map(id => ({ taskId: id })), providerId);
    return { 条数: rows.length, 条目: rows };
  }
  const TOOLS = {
    skill: {
      arg: '{ "id": "Skill 的 id" }',
      doc: '读一份 Skill 的正文（这一类提示词/流程该怎么写）。本轮已加载的那两份可以直接读；没加载的你自己判断要不要读（清单在【可用 Skill】里）——回合内最多再读 2 份、按需总额度约 1000 token，超了会回「预算用完了」。加载后照它的写法，但输出契约与格式优先',
      async run(a, meta) {
        const id = String((a && (a.id || a.name)) || '').trim();
        if (!window.WbSkills) return { 错误: 'Skill 客户端没有加载（web/ui/skills.js）' };
        if (!id) {
          const items = await window.WbSkills.list();
          return { 用法: '给一个 id', 可用: items.filter(x => x.enabled).map(x => x.id) };
        }
        const turn = meta && meta.turn;
        const inTurn = turn && (turn.skills || []).some(x => x.id === id);
        if (inTurn) {
          const hit = ((meta && meta.ctx && meta.ctx.skills) || []).find(x => x.id === id);
          if (hit) {
            return { id: hit.id, name: hit.name, contract: hit.contract || '', version: hit.version || 1,
              body: hit.body, truncated: !!hit.truncated, chars: hit.chars, truncatedChars: hit.truncatedChars };
          }
        }
        /*  放开「必须用户点名」：助手可以自己判断要哪一份（清单本来就在系统提示词里）。
「同一轮前后依据不一致」用两道闸化解：回合内按需最多 2 份（份数封顶）+
           按需总额度 ON_DEMAND_BUDGET（预算算总量，不许绕开）。 */
        const onDemand = ((turn && turn.skills) || []).filter(x => x && x.onDemand);
        if (onDemand.length >= 2) {
          return { 错误: '这一轮按需读够 2 份了（' + onDemand.map(x => x.id).join('、') + '）：下一轮再读，或先用已有的这几份',
            本轮已加载: ((turn && turn.skills) || []).map(x => x.id) };
        }
        const items = await window.WbSkills.list();
        const m = items.find(x => x.id === id);
        if (!m) return { 错误: '没有这个 Skill：' + id, 可用: items.filter(x => x.enabled).map(x => x.id) };
        const s = await window.WbSkills.full(id);
        const full0 = String(s.body || '');
        const est = (window.WbSkills.estTokens || (t => Math.ceil(String(t || '').length / 2)));
        const capTokens = Number(window.WbSkills.ON_DEMAND_BUDGET) || 1000;
        const usedTokens = Number(turn && turn.onDemandTokens) || 0;
        const room = capTokens - usedTokens;
        if (room < 80) {
          return { 错误: '预算用完了（按需额度 ' + capTokens + ' token，已用 ' + usedTokens + '）：换一份更小的，或先回我',
            本轮已加载: ((turn && turn.skills) || []).map(x => x.id) };
        }
        /* 先按 6000 字符截，再按剩余预算截 —— 两道都过才发出去，截了哪一道都写清。 */
        let body = full0.slice(0, 6000);
        let truncChars = Math.min(full0.length, 6000);
        let byBudget = false;
        const tk0 = est(body);
        if (tk0 > room) {
          const keep = Math.max(0, Math.floor(body.length * room / tk0));
          body = body.slice(0, keep);
          truncChars = keep;
          byBudget = true;
        }
        const tk = est(body);
        const rec = { id: s.id, name: s.name || s.id, version: s.version || 1, onDemand: true,
          contentHash: String(s.contentHash || ''), chars: full0.length,
          truncated: truncChars < full0.length, truncatedChars: truncChars, tokens: tk };
        if (turn) {
          if (!Array.isArray(turn.skills)) turn.skills = [];
          turn.skills.push(rec);
          turn.onDemandTokens = usedTokens + tk;
          turn.user.skillIds = (turn.user.skillIds || []).concat(s.id);
          turn.scope.skills = (turn.scope.skills || []).concat({ id: rec.id, name: rec.name, version: rec.version, contentHash: rec.contentHash });
          save();
        }
        return { id: s.id, name: s.name || s.id, contract: s.contract || '', version: s.version || 1,
          body: body, truncated: rec.truncated, chars: full0.length, truncatedChars: rec.truncatedChars,
          截断原因: rec.truncated ? (byBudget ? '按需预算只剩 ' + room + ' token，只带了正文的一部分' : '超过 6000 字符上限') : '',
          按需额度: { 已用: usedTokens + tk, 上限: capTokens } };
      },
    },
    overview: {
      arg: '无参数',
      doc: '本机现状一页：代理与平台、文字 AI 当前用哪家哪个型号、素材库/收藏/缓存/归档各有多少条、此刻在哪个页面、这次带了哪几个附件',
      async run() {
        const r = await reg();
        await caps(r);
        const ok = await usableMap(r);
        const pf = provFlags(r);
        const tp = TextAI.prov(r);
        const data = {};
        data.素材库 = charRows().length;
        if (window.Fav) data.收藏 = Fav.list().length;
        if (window.AssetLib) Object.keys(CACHES).forEach(k => { data[CACHES[k]] = AssetLib.listCache(k).read().length; });
        try {
          const pl = window.PromptLog ? await PromptLog.list() : null;
          data.提示词归档 = pl ? pl.count : '没加载归档模块';
          data.归档目录 = pl && pl.dir;
        } catch (e) { data.提示词归档 = '取不到：' + cap(errText(e), 120); }
        const out = {
          此刻: { 页面: page() + '（' + pageZh() + '）', 时间: window.fmtWhen(Date.now()) },
          界面上选中的: domPicks(),
          代理: { 注册表版本: r.version || 0, 平台数: (r.providers || []).length },
          文字AI: tp ? { 供应方: tp.id, 名称: tp.name || tp.id, 型号: TextAI.model(tp), 本机密钥: !!TextAI.key(tp), 服务端密钥: await TextAI.envHas(tp) } : '注册表里没有 kind=text 的供应商（文字 AI 用不了）',
          平台: (r.providers || []).map(p => ({ id: p.id, 名称: p.name || p.displayName || p.id, 类型: p.kind,
            型号数: (p.models || []).length, 可用: !!ok[Api.keyId(p)],
            来源: pf.src(p), 停用: pf.off(p) ? '已停用（各页下拉里没有它，要问用户去设置页重新启用）' : '' })),
          本机数据: data,
          用量: usageStat(7),
          附件: ctxFiles().map((f, i) => i + ' = ' + f.name + '（' + f.kind + '，' + window.fmtBytes(f.size) + '）'),
        };
        /* 添加失败被丢掉的那些必须说出来，否则「我明明加了自定义平台，助手说没有这家」没法解释 */
        const dropped = ((r.custom && r.custom.dropped) || []).map(x => x.id + '：' + x.why);
        if (dropped.length) out.添加未生效的平台 = dropped;
        if (r.custom && r.custom.reason) out.自定义清单读不了 = r.custom.reason;
        const ctx = hostCtx();
        /* 「当前界面」这一项不是坏了，是**只有少数页面注册了快照**（它们的关键状态在页面闭包里，外面读不到）。
           不写清这一句，模型会以为查询缺了一块、反复去找那个不存在的开关。 */
        if (ctx) out.当前界面 = ctx;
        else out.当前界面 = '这一页没有额外注册只读快照（它看得见的下拉值已经在「界面上选中的」里了）；只有把状态关在页面闭包里的页面才有这一项';
        return out;
      },
    },
    tasks: {
      arg: '无参数',
      doc: '助手替你提交、还在等平台结果的那几条任务（这一条会真去平台问一次状态）；用户问「我刚那条怎么样了」就用它，别猜',
      async run() {
        const st = wread();
        if (!st.items.length) return '助手手上没有替你提交过还在等的任务。（你自己在图片台/视频台点的任务不归这里记，去那一页的列表看）';
        const { rows } = await probeWatch(st.items);
        return rows.map(o => ({
          任务号: o.rec.id, 平台: o.rec.prov, 型号: o.rec.model || '',
          提示词: cap(o.rec.prompt || '', 80), 提交于: when(o.rec.at), 现在: o.状态,
          产物: o.产物 || '', 错误: o.错误 || '',
        })).concat([{ 说明: '结掉的任务会当场在这一层说一声，并写进【这台机器上刚发生过的动作】；这里只留还在等的与这一轮刚问到的' }]);
      },
    },
    /* ---------- 本机历史任务：既给模型一份事实，也直接在下面画出卡片 ----------
       两条路，分工写清楚：
         · 默认（本地）读三个工作台那一份列表缓存 —— 立刻返回，但**只反映「这个浏览器上次拉到过什么」**。
         · remote:true 走 remoteHistory()，真去平台列表接口查账号里的全部任务。
       查到的条目一律画在回答下面：图片能看、视频能就地播、语音能听。 */
    history: {
      arg: '{ "remote": true, "kind": "image|video|audio|all", "provider": "平台 id", "status": "done|failed|…", "q": "关键词", "limit": 6, "pages": 2, "show": true }',
      doc: '本机历史任务与产物。默认查本机列表缓存（快、离线）；加 "remote": true 就真去平台的列表接口查这个账号下的全部任务（慢十几秒，只给声明了列表接口的平台）—— 用户说「平台上还有别的吗」「我换台机器做的」「删掉浏览器之后那些呢」就用 remote。问**某一条任务**就把任务号直接写进 q（判据含任务号 / 平台 / 型号 / 提示词 / 状态）',
      async run(a) {
        return a && (a.remote || a.live || a.source === 'api') ? remoteHistory(a) : localHistory(a);
      },
    },
    models: {
      arg: '{ "kind": "image|video|audio|text" }（省略 = 全部）',
      doc: '平台与型号清单：每家的型号、参数取值、接受哪些输入槽位（上限与文件类型）',
      async run(a) {
        const r = await reg();
        await caps(r);
        const ok = await usableMap(r);
        const kind = String(a.kind || a.type || '').toLowerCase();
        const pf = provFlags(r);
        const list = (r.providers || []).filter(p => !kind || p.kind === kind);
        if (!list.length) return '没有 kind=' + kind + ' 的平台。不带 kind 再查一次可以看全部。';
        return list.map(p => ({
          平台: p.id, 名称: p.name || p.displayName, 类型: window.provKindZh(p.kind), 可用: !!ok[Api.keyId(p)],
          来源: pf.src(p), 停用: pf.off(p) ? '已停用（各页下拉里没有它，别替它提交任务）' : '',
          型号: (p.models || []).map(m => ({
            id: m.id, 名称: m.name || m.id,
            参数: cap(Object.entries(m.options || {}).filter(([k]) => k !== 'inputSpecs')
              .map(([k, v]) => k + '=' + (typeof v === 'object' ? JSON.stringify(v) : String(v))).join(' · '), 700),
            输入: window.Capabilities ? Capabilities.specs(m).map(s => s.role + '×' + (s.max || '?') + (Capabilities.ruleText(m, s.role) ? '（' + Capabilities.ruleText(m, s.role) + '）' : '')).join('；') : '',
          })),
        }));
      },
    },
    model: {
      arg: '{ "id": "型号 id" }',
      doc: '单个型号的能力详情（参数取值、默认值、输入槽位与上限、能力来自平台接口还是本项目兜底声明）',
      async run(a) {
        const r = await reg();
        await caps(r);
        const want = String(a.id || a.model || '').trim();
        if (!want) return '要给型号 id，例如 {"id":"seedream-4"}。先用 models 查有哪些。';
        for (const p of (r.providers || [])) {
          const m = (p.models || []).find(x => x && (x.id === want || x.name === want));
          if (!m) continue;
          return {
            平台: p.id, 名称: p.name || p.displayName, 类型: p.kind, 型号: m.id, 显示名: m.name || m.id,
            能力来源: (window.Capabilities && Capabilities.srcTextOf(Capabilities.sourceOf(p))) || '还没从这家平台取过能力（按本项目的平台声明走）',
            参数: m.options || {},
            输入槽位: window.Capabilities ? Capabilities.specs(m) : (m.inputRoles || m.modes || '没有能力模块'),
            模型级声明: { modes: m.modes, maxRefImages: m.maxRefImages, output: m.output },
          };
        }
        return { 错误: '注册表里没有型号「' + want + '」', 提示: '先用 models 查出清单，id 要照抄' };
      },
    },
    chars: {
      arg: '{ "q": "关键词", "group": "分组名（照下面条目里「分组」那一栏的写法给）" }（都省略 = 全部）',
      doc: '素材库（角色 / 场景 / 道具）：类型、分组、预览图 / 设定图、声音、人设与描述、场景的时段。q 与素材库页搜索框同一套判据（名字 / 人设 / 描述 / 分组 / 时段 / 设定图名 / 声音）',
      async run(a) {
        const rows = charRows();
        if (!rows.length) return '素材库还是空的。到「素材库」页新建一条（角色 / 场景 / 道具都行），它会被导演台与工作台一起复用。';
        const q = String(a.q || a.name || '').toLowerCase();
        /* 「算不算这一组」全站只有 `Lib.groupMatch` 一把尺子（素材库页的整组筛选、导演台的素材范围都问它）。
           以前这里按字面 `c.group === g` 比，而组名是自由文本：名单把「校园篇」与「校园篇 」合成一组
           显示 12 条，这一句只筛得出 10 条 —— 助手报的数与素材库页下拉上的数对不上。
           模块没加载上（极端情况）才退回裸字段，与下面那三块读法同一立场。 */
        const D = DRA();
        const g = String(a.group || '').trim();
        /* 关键词查哪些字段跟着素材库页那一份判据走（`Lib.hayOf`）：以前这里只查名字，
           用户问「那个下雨的仓库」助手回「库里没有」，而库里就躺着一条叫「仓库」、时段写着「深夜」的场景。 */
        const hay = c => (D && D.Lib && D.Lib.hayOf) ? D.Lib.hayOf(c)
          : String(c.name || '').toLowerCase();
        let hit = q ? rows.filter(c => hay(c).includes(q)) : rows;
        if (g) hit = hit.filter(c => (D && D.Lib && D.Lib.groupMatch)
          ? D.Lib.groupMatch(c, g) : String(c.group || '').trim() === g);
        const n = num(a.limit, 40);
        /* 素材库的类型 / 预览图 / 描述这三条读法只在 chars.js 有一份；
           这一份查询在没有它的极端情况下（模块没加载上）退回裸字段，不能拿裸标识去猜。 */
        /* 道具（2026-10 加的第三种类型）在兜底分支里以前会被说成「角色」——
           助手于是会建议用户「把这位角色拉进这一集」，而拉进去的是一件物件。 */
        const castKindZh = c => D ? D.LIB_KINDS[D.libKindOf(c)]
          : (c.kind === 'scene' ? '场景' : c.kind === 'prop' ? '道具' : '角色');
        const onlyVoice = c => !!D && D.voiceOnlyOf(c);
        const descOf = c => D ? D.descOf(c) : (c.look || c.desc || c.bio || '');
        const picOf = c => (D ? D.picOf(c) : (c.face || c.img)) || '';
        return { 共: rows.length, 匹配: hit.length, 条目: hit.slice(0, n).map(c => ({
          /* 编号要报出来：助手下一轮要「把这一条拉进某一集」「按这一条去出图」全靠它指认，
             只报名字时两位同名素材就分不开了（素材库允许同名不同人，合并判据是「同名 + 同类型」）。 */
          编号: c.id,
          名称: c.name,
          类型: castKindZh(c) + (onlyVoice(c) ? '（只出声）' : ''),
          分组: c.group || '',
          时段: c.time || '',
          人设: cap(c.bio, 160), 描述: cap(descOf(c), 240),
          预览图: !!picOf(c), 候选图: (c.faces || []).length,
          /* 资产是**一个扁平列表**了（任意种类、不限张数、每张自己一个名字）。
             这里原来按字典的 `Object.keys(c.assets)` 遍历，在列表形状下恒为空 ——
             助手会说「这个角色没有资产」而界面上明明摆了四张；
             后来改成读 `a.kind`（类别），资产有了自己的名字之后又会与界面对不上。
             走 `Cast.assetsOf` 一份（老字典它会现算），报的是**用户自己起的名字**。 */
          资产: (DRA() && Chars.Cast && Chars.Cast.assetsOf(c) || []).map(a => (Chars.Cast.assetName(a) || '?') + '=' + cap(a.src, 500)),
          音色: c.voice || '', 音色描述: cap(c.voiceNote, 120), 参考音频: !!c.refAudio,
        })) };
      },
    },
    find: {
      arg: '{ "q": "一句话描述", "scope": "all|assets|favorites|chars", "limit": 12 }',
      doc: '本地语义检索：不调平台、不花 tokens，按标题/提示词/备注/台词/分组/平台做中文分词与加权排序。用户说「找那个下雨的天台镜头」「我收藏里适合做封面的」「有没有叫小雅的」先用它；结果带上序号 / 本机或云端 / 匹配理由',
      async run(a) {
        const q = String(a && (a.q || a.query || a.text) || '').trim();
        if (!q) return '要给 q（一句话描述），例如 {"q":"下雨的天台"}。';
        const scope = String(a.scope || 'all').toLowerCase();
        const docs = [];
        const add = (source, id, item, title, text, type, provider, ts) => docs.push({
          source, id, item, title: title || '', text: text || '', type: type || '', provider: provider || '', ts: Number(ts) || 0,
        });
        if ((scope === 'all' || scope === 'favorites') && window.Fav) {
          Fav.list().forEach(x => add('收藏', x.key, x,
            x.prompt || x.name || x.type || '收藏条目',
            [x.prompt, x.note, x.providerName, x.provider, x.type, x.model].filter(Boolean).join(' · '),
            x.type, x.providerName || x.provider, x.ts));
        }
        if ((scope === 'all' || scope === 'chars') && DRA() && DRA().Lib && DRA().Lib.list) {
          DRA().Lib.list().forEach(c => {
            const kind = DRA().LIB_KINDS ? DRA().LIB_KINDS[DRA().libKindOf(c)] : c.kind;
            add('素材库', c.id, c, c.name || '未命名素材',
              [c.name, c.look, c.bio, c.desc, c.group, c.time, c.voice, c.voiceNote].filter(Boolean).join(' · '),
              kind, '素材库', c.ts || c.at);
          });
        }
        if ((scope === 'all' || scope === 'assets') && window.AssetLib) {
          Object.keys(CACHES).forEach(k => AssetLib.listCache(k).read().forEach(e => {
            add('资产库', e.genId || e.id || '', e,
              e.prompt || e.name || e.type || '产物',
              [e.prompt, e.model, e.providerName, e.provider, e.type, e.status].filter(Boolean).join(' · '),
              e.type, e.providerName || e.provider, AssetLib.tsMs ? AssetLib.tsMs(e.ts || e.created) : (e.ts || e.created));
          }));
        }
        if (!docs.length) return '本机没有可检索的条目（收藏 / 素材库 / 资产缓存都是空的）。';
        const S = window.SemanticSearch;
        const ranked = S ? S.rank(docs, q, { limit: Math.min(40, num(a.limit, 12)) })
          : docs.filter(d => (d.title + ' ' + d.text).toLowerCase().includes(q.toLowerCase()))
            .slice(0, Math.min(40, num(a.limit, 12))).map(item => ({ item, score: 1, why: '字面命中' }));
        const hit = ranked.map(r => ({ ...r.item, score: r.score, why: r.why }));
        return {
          查询: q, 范围: scope, 候选: docs.length, 匹配: hit.length,
          条目: hit.map((x, i) => ({
            序号: i + 1, 来源: x.source, 名称: cap(x.title, 80), 类型: x.type, 平台: x.provider,
            本机: (!window.AssetLocal || !AssetLocal.stateOf) ? '—'
              : (AssetLocal.stateOf(x.item).local ? '有' : '没有'),
            匹配度: x.score, 命中: x.why, 编号: x.id,
            内容: cap([x.text, x.item && x.item.note ? '备注：' + x.item.note : ''].filter(Boolean).join(' · '), 260),
          })),
          说明: '这只是本机排序结果；要交给文字 AI 再理解就继续用 fav / chars / assets 查明细。',
        };
      },
    },
    fav: {
      arg: '{ "q": "关键词", "limit": 20 }',
      doc: '我的收藏：类型 / 平台 / 型号 / 提示词，q 会同时搜名称、提示词、平台与备注',
      async run(a) {
        if (!window.Fav) return '没加载收藏模块';
        const all = Fav.list();
        const q = String(a.q || '').toLowerCase();
        const hit = q ? all.filter(x => ((x.name || '') + ' ' + (x.prompt || '') + ' ' + (x.providerName || '') + ' ' + (x.provider || '') + ' ' + (x.type || '') + ' ' + (x.note || '')).toLowerCase().includes(q)) : all;
        const n = Math.min(num(a.limit, 20), 60);
        return { 共: all.length, 匹配: hit.length, 条目: hit.slice(0, n).map(x => ({
          类型: x.type, 名称: x.name || '', 平台: x.providerName || x.provider, 型号: x.model || '',
          时长: x.duration || null, 有产物: !!(x.src || x.dl || x.url), 收藏于: when(x.ts),
          备注: cap(x.note, 120), 提示词: cap(x.prompt, 240),
        })) };
      },
    },
    assets: {
      arg: '{ "scope": "image|video|audio|all", "status": "done|failed|…", "limit": 25 }',
      doc: '本机列表缓存里的产物与任务（不是平台实时状态，只反映「这个浏览器上次拉到过什么」）',
      async run(a) {
        if (!window.AssetLib) return '没加载资产库模块';
        const scope = String(a.scope || a.kind || 'all').toLowerCase();
        if (scope !== 'all' && !SCOPE_TYPE[scope]) return 'scope 只认 image / video / audio / all';
        const want = String(a.status || '').toLowerCase();
        const n = Math.min(num(a.limit, 25), 80);
        const out = [];
        Object.keys(CACHES).forEach(k => {
          const rows = AssetLib.listCache(k).read();
          /* scope 按条目自己的 type 筛（不是按缓存键分家 —— 现在只有一份缓存了） */
          const scoped = scope === 'all' ? rows
            : rows.filter(e => SCOPE_TYPE[scope].indexOf(String(e.type || '')) >= 0);
          const pick = want ? scoped.filter(e => String(e.status || '').toLowerCase() === want) : scoped;
          out.push({ 来源: CACHES[k], 条数: scoped.length, 列出: pick.slice(0, n).map(e => ({
            类型: e.type, 平台: e.providerName || e.provider, 型号: e.model || '', 状态: e.status || '',
            有产物: !!e.src, 时长: e.duration || null, 时间: when(e.created), 任务号: e.genId || e.id || '',
            提示词: cap(e.prompt, 200),
          })) });
        });
        return out;
      },
    },
    prompts: {
      arg: '{ "q": "关键词", "limit": 20 }',
      doc: '提示词归档（本机文件夹里的记录）：条数、目录、以及匹配到的归档（平台 / 型号 / 任务号 / 前 300 字）',
      async run(a) {
        if (!window.PromptLog) return '没加载归档模块';
        let d = null;
        try { d = await PromptLog.list(); }
        catch (e) { return '取不到归档索引：' + cap(errText(e), 160) + '（代理没在跑，或归档目录被移走了）'; }
        const q = String(a.q || '').toLowerCase();
        const rows = (d.recent || []).filter(r => !q || ((r.pr || '') + ' ' + (r.t || '') + ' ' + (r.m || '') + ' ' + (r.p || '')).toLowerCase().includes(q));
        const n = Math.min(num(a.limit, 20), 60);
        return { 总数: d.count, 目录: d.dir, 索引里扫到: (d.recent || []).length, 匹配: rows.length,
          条目: rows.slice(0, n).map(r => ({ 平台: r.p, 型号: r.m, 任务号: r.i, 类型: r.k, 标题: r.t, 时间: when(r.ts), 提示词: cap(r.pr, 320) })) };
      },
    },
    usage: {
      arg: '{ "days": 7 }',
      doc: '文字 AI 用量：次数与 tokens，按型号分组（只有 tokens，本平台不按元计费）',
      async run(a) { return usageStat(num(a.days || a.day, 7)); },
    },
    settings: {
      arg: '无参数',
      doc: '设置概况：文字 AI 选了哪家、各家的密钥/自定义地址/型号、识图与反问开关、主题、各页列表分页、归档目录（不回显任何密钥内容）',
      async run() {
        const r = await reg();
        const out = {
          文字AI: { 已保存的供应方: window.LS.get('sk_text_prov') || '（没选过，按默认可用逻辑挑）',
            识图开关: TextAI.visionMode(), 润色前反问: TextAI.askMode() },
          各家: [],
          /* 「侧栏余额」有两个口径，以前这一行把它们混成一条报了：
             `sb_bal_on` 是**整区开不开**，`sb_bal_show` 存的是**隐藏名单**（哪些家不显示，默认全显示）。
             用户问「余额怎么不显示」时，拿隐藏名单当开关读出来的是一个列表，答不到真凶。 */
          界面: { 主题: window.LS.get('dir_theme') || 'system', 配色: window.LS.get('dir_palette') || 'ocean',
            侧栏展开: window.LS.get('sb_open') || '',
            侧栏余额区: window.LS.get('sb_bal_on') === '0' ? '已关掉整区' : '开',
            侧栏余额隐藏了哪几家: (window.SbBal && SbBal.off()) || [] },
          /* 助手自己这一层的开关也报出来：用户问「为什么它刚才自己就提交了」要能答得上。
             这几项故意不在 writableKeys 白名单里 —— 「不用确认」能被 AI 自己打开是不安全的，
             系统通知的授权还在浏览器那一层，AI 改了开关也弹不出来。 */
          助手: { 执行前不用确认: autoRun() ? '已开启（卡片照画，校验做完就自动提交）' : '关闭（要点「执行」）',
            球吸附边缘: snapOn() ? '开' : '关',
            系统通知: (window.LS.get(K_NOTICE) === '1' ? '设置里勾了' : '没勾') + '；浏览器授权：'
              + (window.Notification ? Notification.permission : '这个浏览器不支持'),
            在等的任务: wread().items.length },
          列表分页: S.pageRows().map(x => ({ 页面: x.name, 模式: window.pageModeOf(x.key), 每页: window.pageSizeOf(x.key) })),
          能改的: Object.keys(await S.writableKeys()),
          改不了的: 'sk_key_*（密钥）与 sk_base_*（自定义地址）只能你自己在设置页填 —— 助手碰它们会把密钥写进对话记录、或把 A 家的密钥发到 B 家的地址',
        };
        for (const p of TextAI.all(r)) {
          const kid = TextAI.keyId(p);
          out.各家.push({ 供应方: p.id, 本机密钥: !!window.LS.get('sk_key_' + kid), 服务端密钥: await TextAI.envHas(p),
            自定义地址: window.LS.get('sk_base_' + kid) || '（用官方地址 ' + (p.base || '?') + '）',
            保存的型号: window.LS.get('sk_model_' + kid) || '', 自己添的型号: TextAI.custom(p) });
        }
        try { const pl = window.PromptLog ? await PromptLog.list() : null; out.归档目录 = pl && pl.dir; } catch (e) { out.归档目录 = '取不到'; }
        return out;
      },
    },
  };
  return { lookAtImage, taskProv, taskName, taskTs, taskStatusZh, taskMiss, taskRowOf, taskDetailRows, taskDetailOne, taskDetailMany, TOOLS };
}
