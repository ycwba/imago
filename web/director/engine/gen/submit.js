/* 导演台生成域·提交：占位候选、单镜提交（in-flight 防重）、生成按钮文案与克隆镜头。装配在 ../gen.js，跨域件经 S 取。 */
import { createInFlight } from '../../op-identity.js';
import { cloneTakeOf, defaultTakeOf, originOf, takeHasVideo, takePromptOf } from '../../takes.js';

export function createGenSubmit(E, S) {
const {
  cfg, uid, curScene, mkCandidateBase, ensureChainModel, scheduleSave,
  dlStage, assetStoreId, sameAssetSpace, renderAll, applyRefSyntax, refTokenize,
  resolvedModel, ROLE_ZH, comboLabel, shotUsedRoles, shotCombo, shotInputCaps,
  shotAdvCtx, shotAdvExtras, shotKeyframes, shotInputEntries, NO_PROMPT_WHY, needProv,
  projOf, regOf, resolveChainFrame, videoPlanOf, trackCurCandOf,
} = E;
const { shotOwnerOf, settleShot } = S;
/* ---------- 创建视频（可一次生成多条，按注册路由选择提供商）---------- */
/* 建一条**新的候选镜头**：从源候选（默认那条）克隆提示词与全套配置 ——
   它不是「空壳占位」，是一条**完整可用**的候选镜头（自己的描述、自己的型号与素材）。
   批量生成只在这一镜张数不够时才建它；已有的待生成候选一律**就地更新状态**，不另建替代品。 */
function pushPlaceholders(sh, count, origin = 'auto', text = null) {
  const phs = [];
  const src = defaultTakeOf(sh) || (sh.candidates || [])[0] || null;
  for (let k = 0; k < count; k++) {
    /* 字段清单归 mkCandidateBase / cloneTakeOf 那一份；这里只补「已经提交出去了」才有的两项：
       占位状态、平台回的价格文案。请求时长在 `dur`，产物时长在 `duration`（两件事）。 */
    const ph = cloneTakeOf(sh, src, uid);
    ph.origin = origin;
    ph.status = 'creating';
    ph.priceText = '';
    ph.duration = undefined;
    if (text != null) ph.prompt = text;
    phs.push(ph);
    sh.candidates.push(ph);
  }
  renderAll(); scheduleSave();
  return phs;
}
const submitInFlight = createInFlight();
function submitCandidate(sh, ph) {
  return submitInFlight.run(ph, () => submitCandidateOnce(sh, ph));
}
async function submitCandidateOnce(sh, ph) {
  const owner0 = shotOwnerOf(sh);
  const stillThere = () => (sh.candidates || []).includes(ph) && shotOwnerOf(sh) === owner0 && !!owner0;
  if (!stillThere()) throw new Error('这一条候选已经不在镜头里，没有提交');
  const p = String(takePromptOf(sh, ph)).trim();
  ph.origin = originOf(ph);
  /* 这一条的描述就是它自己的：没有「沿用画面」那一层了 —— 提交时发出去的就是这句。 */
  /* 占位符原样发出去 = 模型收到一个它不认识的 token：素材还没出图时提一句，
     别等成片出来才发现画面不对（导出前那道提醒在 export.js，这一道管提交）。 */
  if (/@待建:/.test(p)) Toast.warn('提示词里还有 @待建:… 的占位（素材还没出图）：这次会原样发给平台，出图后建议重生成这一镜');
  ensureChainModel(sh, ph);                     // 接续镜头先落到支持首帧的型号上，再问能力与报价
  const rm = resolvedModel(ph);
  if (!rm) throw new Error('没有支持这一镜素材的型号（当前输入：' +
    (shotUsedRoles(ph).map(r => ROLE_ZH[r] || r).join(' / ') || '纯文字') + '）：换一个支持它的型号，或清空这组素材');
  /* 时长按**真正发请求这一家**再夹一次：落盘那一夹（clampShotDurations）可能发生在
     接续型号落定之前 —— ensureChainModel 换到的另一家 min/max 不同，越界值发出去就是一句 4xx。 */
  const durPlan = videoPlanOf(sh, ph).kinds.duration;
  if (durPlan.list.length && Number(ph.dur) !== Number(durPlan.value)) {
    ph.dur = Number(durPlan.value);
    scheduleSave('时长按型号收正');
  }
  const modelId = rm.id;
  /* 提交这一下必须用 needProv：认不出平台就**停下并说清**，绝不默默发给另一家
     （见 provOf 那段注释 —— 那个兜底正是「model must match …/…」这个看不懂的报错的来源）。 */
  const prov = needProv(rm.provider, (rm.name || modelId));
  const icSub = shotInputCaps(ph);
  /* 这一镜手上的素材与当前输入模式说不通的地方（缺料 / 超料 / 不收 / 互斥），提交前照界面同一份
     判据兜一次：走到这里说明是导入 / 历史数据留下的状态，界面已经拦过一遍了。
     ⚠ 绝不静默丢掉素材 —— 用户传进去的东西要么发出去，要么把原因说出来。 */
  const gapLines = (icSub.gaps && icSub.gaps.lines) || [];
  /* 这一镜手上的素材（提交与归档文案都按同一份数）：画面切片只数真的有资产号的，
     生成失败或被删掉的不能算「已带上」。 */
  const kfs = shotKeyframes(ph);
  /* @名字 → @参考图N → 平台声明的引用语法。归档那一份存的是**原始**描述（还是 @名字，
     人看得懂、复用也方便），只有真正发出去的 body 用转换后的。 */
  const pApi = applyRefSyntax(refTokenize(ph, p, icSub), prov);
  /* 高级设置那一读要**在归档之前**做完：摘要里写的是「这一次真的发出去了哪些顶层开关」，
     先拼好文案才不会出现「归档写着平台润色、提交体里根本没有」这种自相矛盾的存档。 */
  const ex = shotAdvExtras(ph);
  const ctxAdv = shotAdvCtx(ph);
  const cbAdv = shotCombo(ph);
  try {
      // 放在 try 里：抛错时占位候选会被标成「失败」，不会留下一堆排队中的僵尸占位
      if (gapLines.length) throw new Error(gapLines.join('；') + '（' + (rm.name || modelId) + '）');
      /* 越界的形状字段（种子、超分档那种）当场拒掉，不发一个必然被上游驳回的请求：
         界面已经压暗并写了原因，走到这里说明是导入 / 历史数据留下的值。 */
      if (ex.bad.length) throw new Error(ex.bad.join('、'));
      const videoTemplate = Api.inputTemplate(prov, 'reference_video');
      if (icSub.refVideo && ph.refVideo && videoTemplate?.requiresAudio && ph.refVideo.preparedFor !== prov.id) {
        const ref = ph.refVideo;
        const source = ref.src || (sameAssetSpace(ref.provider, assetStoreId()) && ref.asset_id ? Api.assetSrc(ref.asset_id) : '');
        if (!source) throw new Error('这份旧参考视频未检查音轨，请重新选择原视频；上传时会自动补静音音轨');
        ref.asset_id = await AssetTransfer.toAsset(prov.id, source, { reg: regOf(), name: ref.name, role: 'reference_video', onStage: dlStage('参考视频') });
        ref.provider = prov.id;
        ref.preparedFor = prov.id;
        scheduleSave();
      }
      /* 接上一镜尾帧：只在这一刻解析（上一镜可能刚刚跑完），显式首帧优先。
         解析结果只做内存缓存，不写工程、不落盘。失败会落进下面的 catch，把这条占位标成失败。 */
      const chainFrame = (ph.linkPrev === 'tail' && !ph.firstFrame) ? await resolveChainFrame(sh, ph) : null;
      if (!stillThere()) throw new Error('这一条候选已经不在镜头里，没有提交');
      const nFrame = (ph.firstFrame ? 1 : 0) + (ph.lastFrame ? 1 : 0) + (chainFrame ? 1 : 0);
      /* 归档到提示词文件夹时要写在文件头里的信息：存**原始**描述（含 @参考图N 的写法，
         比平台语法更好复用），镜头名 + 时长/画幅等参数一并记下。见 PromptLog
         「输入模式」也要记：同一句提示词在「智能参考」与「视频换人」下发出去的是两种请求、
         两种价，隔一个月回看这个文件的人（往往就是用户自己）得知道当时按哪一种出的。 */
      /* 双稿：候选上带着的对照稿（润色 / 润色全部文案采用过的）随任务进归档 ——
         任务卡默认显示中文那份、可切英文，数据来源就是这一条归档。 */
      const log2 = { type: '导演台-分镜', prompt: p,
        promptLang: String(ph.promptLang || ''), promptAlt: String(ph.promptAlt || ''),
        promptAltLang: String(ph.promptAltLang || ''), meta: {
        镜头: sh.name || '', 模型档位: ph.tier, 分辨率: ph.res, 画幅: ph.ar, 尺寸: ph.size || '',
        时长: ph.dur ? ph.dur + 's' : '',
        输入模式: cbAdv ? comboLabel(cbAdv) : '',
        顶层参数: ex.summary,
        参考素材: [nFrame ? nFrame + ' 帧' : '', chainFrame ? '接上一镜尾帧' : '',
          kfs.length ? kfs.length + ' 关键帧' : '',
          (ph.refImages || []).length ? ph.refImages.length + ' 参考图' : '',
          ph.refVideo ? '参考视频' : '', ph.refAudio ? '参考音频' : ''].filter(Boolean).join(' / ') } };
      /* 提交体完全交给 `Api.createBody` + registry 声明（与工作台同一条路）：
         标准字段往哪个上游字段名映射、哪些要嵌进 parameters、顶层开关与形状字段怎么过滤、
         素材按什么形状进请求体，全是声明里的事，页面不抄第二份。 */
      const inputEntries = await shotInputEntries(ph, prov, icSub, chainFrame);
      if (!stillThere()) throw new Error('这一条候选已经不在镜头里，没有提交');
      const v = await Api.request(prov, 'create', { method: 'POST', log: log2,
        body: Api.createBody(prov, {
          model: modelId, prompt: pApi, tier: ph.tier, duration: ph.dur || undefined,
          res: ph.res, ar: ph.ar, size: ph.size, quality: ph.quality, format: ph.format,
          note: sh.name || '',                       // 只有声明了 acceptsNote 的那一族会真的带上（见 Api.createBody）
          inputEntries,
          /* `creation_intent` 是**上游真字段**（省略 = 普通生成，person_replacement = 动作换人）；
             `mode` 不是字段 —— 平台按送上来的素材自己推断，多发一个 mode 必被拒（实测），
             它只当声明里 when / hide 的上下文走 `shape` 递进 createBody，永远不进请求体。
             以前这一路根本不带 intent：换了「视频换人」档，提交体发出的还是普通生成。 */
          creation_intent: ctxAdv.intent,
          /* `ph.opts` = 这一条候选上「型号声明里的通用配置」（拆分镜 / 审查弹窗写进来的）。
             与三排高级开关一起走 `createBody` 的泛型通道：落点由 registry 的提交声明决定
             （嵌套 parameters 还是顶层），页面不为新配置加映射。 */
          shape: { mode: ctxAdv.mode, intent: ctxAdv.intent, caps: ctxAdv.caps, model: modelId },
          params: Object.assign({}, ex.params, ph.opts || {}),
        }) });
      /* 三种「上游说没成」的形状都要认（`Api.request` 返回的是上游原始响应体）：
         `{error:{message}}`（SparkCine 那一族与照它克隆的中转）、
         顶层 `statusCode >= 400`（VGENV 那一族）、
         以及只回一个业务 `code` 而没有任务号（如 MiniMax / 智谱那一族）。
         少认一种就是把一个真失败当成「任务已建」，卡片会一直转圈等一条不存在的任务。 */
      if (v.error) throw new Error(v.error.message || '创建失败');
      if (Number(v.statusCode) >= 400) throw new Error(v.message || v.code || '创建失败');
      if (v.code && !v.id) throw new Error(v.message || v.code || '创建失败');
      if (!v.id) { const e0 = new Error('平台没有返回任务号'); e0.maybeSubmitted = true; throw e0; }
    if (!stillThere()) Toast.warn('候选已删除，但平台任务已创建（' + v.id + '），到平台任务列表查看');
    Object.assign(ph, {
      vid: v.id, provider: prov.id, status: v.status || 'queued', progress: 0,
      priceText: Api.priceText(prov, Api.parseItem(prov, v)) || '',
      duration: v.duration || null, error: null, created: ph.created || Date.now(), prompt: ph.prompt,
    });
    renderAll(); scheduleSave();
  } catch (e) {
    /* 「结果未知」不能写成「失败」：超时 / 断连 / 5xx 时请求多半已经被平台受理，
       显示成失败就会诱导用户重拍 —— 重复建任务、重复扣费。
       判据只用 Api.maybeSubmitted（全站一份，认传输层超时 / 断连的那条消息）：
       以前判的是属性 e.maybeSubmitted —— 它只在 5xx / 408 / 200-读不出 JSON 时被设置，
       **传输层超时**（Net.read 抛的「请求超时」）根本没走到那两行，于是最常见的那一种
       被当成了普通失败，「别急着重拍」那句警告一句不出。 */
    const unknown = !!(window.Api && Api.maybeSubmitted ? Api.maybeSubmitted(e) : (e && e.maybeSubmitted));
    ph.status = 'failed';
    ph.error = (unknown ? '提交结果未知（平台可能已受理，重拍会再扣一次费）：' : '') + errText(e);
    if (unknown) Toast.warn('这条提交结果未知：平台可能已经建好任务，先刷新候选，别急着重拍');
    /* 这一镜可能已经没有任何在跑的候选了：等它尾帧的接续镜不能干等到轮询下一轮
       （提交阶段就失败的那一条根本不会被轮询碰到）。 */
    settleShot(sh);
    renderAll(); scheduleSave();
    throw e;
  }
}
/* 单镜生成：一条条提交（「生成这一镜」按钮用）。
   promptText 缺省读当前候选的有效描述（按钮那一档传提示词框里正显示的那一句）。
   每条候选都带自己那一句描述（没有「沿用画面」那一层了）：
   张数不够时补建的那几条克隆自默认候选。 */
async function drawShot(sh, count, promptText) {
  const p = String(promptText != null ? promptText : takePromptOf(sh, null)).trim();
  if (!p) throw new Error(NO_PROMPT_WHY);
  /* 新建的候选克隆自默认候选（提示词与全套配置一起克隆），描述就是这一句 ——
     没有「沿用画面」那一层了，每条候选只管自己那份。 */
  const phs = pushPlaceholders(sh, count, 'manual', p);
  for (let k = 0; k < count; k++) {
    try { await submitCandidate(sh, phs[k]); }
    catch (e) {
      /* 这一条失败就停手（不接着花后面的钱），但**把剩下的占位也结掉**：
         它们从没提交出去，留成「创建中」永远不会动（轮询按 tmp_ 号跳过），卡片会一直挂着。 */
      for (let j = k + 1; j < count; j++) {
        phs[j].status = 'failed';
        phs[j].error = '这一批在前一条失败后没有提交（删掉即可重试）';
      }
      renderAll(); scheduleSave();
      throw e;
    }
  }
}
/* 「生成」那颗按钮这一刻会做什么，文案与 #genOne 的分支、shotBlockReason 同一判据：
   当前候选已经出过视频就置灰（按钮文案也直说），不再点一下偷偷开一条新镜头。
   同一镜里另选了空候选时照旧可以「生成这条」。 */
const genBtnLabel = sh => {
  const c = cfg(sh);
  if (takeHasVideo(c)) return '这条候选已有视频';
  /* 失败 / 取消的那一条，点下去是**原地重试这一条**（见 #genOne onclick 那句注释）：
     以前这里落到「生成这一镜（N 条）」—— 那一支只在「当前候选失败过」时才画得出来，
     文案说的是整镜、动作却只重试一条。 */
  return (c && ['failed', 'cancelled'].includes(c.status)) ? '重试这条' : '生成这条';
};
/* 在当前场景这一镜之后原地开一条新镜头（保留给「再来一版」这类显式调用）：
   配置照源候选克隆，选用清空；**必须留一条草稿候选** —— 空 candidates 会让全站
   `cfg(sh)` 拿到 null，右栏立刻抛 `reading 'model'` / `reading 'firstFrame'`。 */
function spawnCandidateShot(sh) {
  const sc = curScene();
  const ns = JSON.parse(JSON.stringify(sh));
  ns.id = uid();
  ns.name = sh.name + ' · 新候选';
  const src = defaultTakeOf(sh) || mkCandidateBase(sh, 'tmp_draft_' + uid());
  ns.candidates = [cloneTakeOf(ns, src, uid)];
  ns.selId = null;
  const at = sc.shots.indexOf(sh);
  sc.shots.splice(at < 0 ? sc.shots.length : at + 1, 0, ns);
  projOf().curShot = at < 0 ? sc.shots.length - 1 : at + 1;
  projOf().curCand = 0;
  trackCurCandOf(ns);
  return ns;
}
return { pushPlaceholders, submitCandidate, drawShot, genBtnLabel, spawnCandidateShot };
}
