/* 导演台生成域·批量执行：「生成全部分镜」的依赖式调度、停止、等待文案与按钮刷新。装配在 ../gen.js，跨域件经 S 取。 */
import { runWithDeps } from '../../chain.js';
import * as ShotCfg from '../../shot-cfg.js';
import { defaultTakeOf, takePromptOf } from '../../takes.js';

export function createGenRun(E, S) {
const {
  $, allShots, scheduleSave, loadCredits, renderAll, setModelPool,
  shotBlockReason, setStatus, projOf, wsOf,
} = E;
const { GEN_CONCUR, chainWaits, armChainWait, chainStateOf, waitShotDone, settleShot, catOf, mergeChoiceOf, batchDraftOf, batchFingerprintOf, genAllPlan, applyBatchConfig, pushPlaceholders, submitCandidate, refreshPolishAllBtn } = S;
let gaEstTimer = null;
function dirForeground() {
  try { return window.__spaActivity.visible('director.html'); } catch (e) { return true; }
}
function refreshGenAllBtn() {
  if (genAllRun) return;
  clearTimeout(gaEstTimer);
  gaEstTimer = setTimeout(() => {
    gaEstTimer = null;
    const btn = $('genAll');
    if (!btn || !dirForeground() || genAllRun || btn.getAttribute('aria-busy') === 'true') return;
    const plan = genAllPlan();
    btn.textContent = '生成全部分镜';
    btn.disabled = !plan.todo.length;
    btn.title = plan.todo.length ? '' : '没有待生成镜头';
    /* 润色那颗与它同一时机刷（同一帧读数）：文案/镜头一变，两颗按钮一起说真话。 */
    refreshPolishAllBtn();
  }, 1500);
}
let genAllRun = null;            // 正在跑的那一批（切换短片 / 收尾时读它）
/* 本次批量里「正在等上一镜」的镜头（计划里带依赖的那些）：左栏行、顺序条、候选占位与
   中栏空态都读这一句。点按钮之后新加的镜头不在这一份里 —— 它们没被这次批量排进计划，
   也就不该说「在等」。这一镜自己的候选已经提交出去（创建中 / 排队 / 在跑）就不算等：
   那时的说法是「生成中」，不是「等上一镜」。 */
let genWaitIds = new Set();
function genAllWaitOf(sh) {
  if (!sh || !genWaitIds.has(sh.id)) return '';
  const c = (sh.candidates || []).find(x => x && x.linkPrev === 'tail' && !x.firstFrame);
  if (!c || ['creating', 'queued', 'running'].includes(c.status)) return '';
  const all = allShots();
  const i = all.indexOf(sh);
  const prev = i > 0 ? all[i - 1] : null;
  return '等待上一镜生成中' + (prev && prev.name ? '（等「' + prev.name + '」出画面再接尾帧）' : '');
}
function abortGenAll(why) {
  if (!genAllRun) return;
  genAllRun.abort = why;
  /* 唤醒所有等待：执行器会按「上一镜没成」把等它的那些标成 blocked，然后收尾。 */
  /* w.resolve 是 Promise 的 resolve：已结算再唤醒不会抛；这里只是防止一枚坏掉的等待
     拖住「停止」这一步，它后面的收尾仍要继续。 */
  chainWaits.forEach(w => { try { w.resolve(false); } catch (e) { /* resolve 本身不会失败，见上 */ } });
  chainWaits.clear();
}
async function runGenAll(plan) {
  if (genAllRun) return;
  clearTimeout(gaEstTimer);
  gaEstTimer = null;
  const runProj = projOf();
  const run = { runProj, abort: '', waitSince: new Map(), targets: plan.ok.concat(plan.wait) };
  genAllRun = run;
  /* 型号池在这一次批量里生效：接续镜重挑型号只在池子里挑，不跳到池子外。 */
  setModelPool(plan.uni && plan.uni.models);
  const alive = () => !run.abort && projOf() === runProj && wsOf().curId === runProj.id;
  /* 计划里带依赖的镜头开始「等上一镜」：中栏空态从这一刻起按等待文案说话。
     集合在收尾时清空，下一轮按新计划重算。 */
  genWaitIds = new Set([...plan.deps.keys()].map(sh => sh.id));
  renderAll();
  /* 本批里的依赖目标先挂好 deferred：依赖方开始等的时候，它可能还没轮到提交（状态是 todo）。 */
  plan.deps.forEach(prev => armChainWait(prev));
  let outs = [];
  try {
    outs = await runWithDeps({
      items: run.targets,
      deps: plan.deps,
      limit: GEN_CONCUR,
      stateOf: sh => chainStateOf(sh),
      wait: dep => {
        if (!alive()) return Promise.resolve(false);
        if (!run.waitSince.has(dep)) run.waitSince.set(dep, Date.now());
        return waitShotDone(dep).finally(() => run.waitSince.delete(dep));
      },
      onBlocked: sh => { settleShot(sh); },
      run: async sh => {
        try {
          if (!alive()) throw new Error('已停止（切换了短片）');
          const planned = plan.takes.get(sh) || [];
          const freshN = plan.fresh.get(sh) || 0, def = defaultTakeOf(sh);
          const units = [...new Set([...planned, ...(freshN ? [def] : [])])];
          if (!allShots().includes(sh) || planned.some(c => !(sh.candidates || []).includes(c) || c.status !== 'draft')
            || units.some(c => plan.sources.get(c) !== batchFingerprintOf(sh, c))) {
            throw new Error('候选已变化，请重新确认生成');
          }
          if (units.some(c => c.linkPrev === 'tail' && !c.firstFrame)) {
            const live = allShots(), i = live.indexOf(sh);
            if ((i > 0 ? live[i - 1] : null) !== plan.prevMap.get(sh)) throw new Error('镜头顺序已变化，请重新确认生成');
          }
          for (const c of units) {
            const draft = plan.drafts.get(c);
            const reason = shotBlockReason(sh, null, takePromptOf(sh, draft), draft);
            if (reason) throw new Error(reason);
            const again = batchDraftOf(sh, c, mergeChoiceOf(sh, plan.uni, plan.choices.get(sh) || {})).draft;
            /* 与 genAllPlan 同一道读回：`ensureShotCombo` 会把空的模式回落到实际能用的那一档。
               少了这一步，重算出的 draft 还停在空模式，被误判成「型号能力已变化」。 */
            shotBlockReason(sh, null, takePromptOf(sh, again), again);
            if (ShotCfg.cfgStampOf(again, catOf()) !== ShotCfg.cfgStampOf(draft, catOf())) {
              throw new Error('型号能力已变化，请重新确认生成');
            }
          }
          planned.forEach(c => {
            applyBatchConfig(c, plan.drafts.get(c));
            c.status = 'creating'; c.error = null; c.progress = null;
          });
          const fresh = freshN ? pushPlaceholders(sh, freshN) : [];
          fresh.forEach(c => applyBatchConfig(c, plan.drafts.get(def)));
          const phs = planned.concat(fresh);
          renderAll(); scheduleSave();
          const stopErr = new Error('已停止（切换了短片）');
          let okN = 0, firstErr = null;
          for (let i = 0; i < phs.length; i++) {
            if (!alive()) {
              /* 没提交的那几条不能留着「创建中」：它们永远拿不到任务号。
                 计划里的候选退回草稿（文字还在），新建占位直接取消。 */
              for (let j = i; j < phs.length; j++) {
                if (j < planned.length) {
                  phs[j].status = 'draft';
                  phs[j].error = null;
                  phs[j].progress = null;
                } else {
                  phs[j].status = 'cancelled';
                  phs[j].error = '已停止（切换了短片），这一条没有提交';
                }
              }
              throw stopErr;
            }
            try { await submitCandidate(sh, phs[i]); okN++; }
            catch (e) {
              /* 与 drawShot 同一口径：这一条失败就停手（不接着花后面的钱），
                 剩下的占位也结掉（它们从没提交出去，留成「创建中」永远不动）。
                 计划里的候选退回草稿 —— 文字还在，删掉它或重新点都能再来。 */
              for (let j = i + 1; j < phs.length; j++) {
                if (j < planned.length) {
                  phs[j].status = 'draft';
                  phs[j].error = null;
                  phs[j].progress = null;
                } else {
                  phs[j].status = 'failed';
                  phs[j].error = '这一批在前一条失败后没有提交（删掉即可重试）';
                }
              }
              firstErr = firstErr || e;
              break;
            }
          }
          renderAll(); scheduleSave();
          if (!okN) throw firstErr || new Error('没有提交成功任何一条');
          return okN;
        } finally {
          settleShot(sh);           // 提交失败 / 全部失败的那一镜立刻唤醒等它的镜头
        }
      },
    });
  } finally {
    chainWaits.clear();
    genAllRun = null;
    genWaitIds = new Set();
    setModelPool(null);
  }
  const aborted = !!run.abort || projOf() !== runProj;
  if (aborted) {
    Toast.warn('生成全部分镜已停止：' + (run.abort || '切换了短片'));
    return;
  }
  const failedShots = outs.filter(r => r && !r.ok && !r.blocked).length;
  /* 级联 blocked 的那几镜（上一镜失败，等它尾帧的没提交）：以前一声不吭 —— 界面上
     那两镜像什么都没发生过，用户只能猜「为什么生成全部分镜跳过了它们」。
     一个占位都不建（没提交的镜头没有任务号，建占位等于假装排队），但回执必须说清。 */
  const blockedShots = outs.filter(r => r && r.blocked).length;
  loadCredits();
  renderAll();
  if (failedShots) {
    setStatus('<span class="err">有 ' + failedShots + ' 镜提交失败：它们现在算「一条都没成」，'
      + '再点「生成全部分镜」只会补它们（已成功的镜头不会重投）</span>'
      + '<br>' + outs.filter(r => r && r.error).map(r => esc((r.item.name || '未命名镜头') + '：' + errText(r.error))).join('；')
      + (blockedShots ? '<br>另有 ' + blockedShots + ' 镜未提交' : ''));
  } else if (blockedShots) {
    setStatus('<span class="meta">另有 ' + blockedShots + ' 镜等着接上一镜的尾帧，这一次没有提交</span>');
  }
}
return { refreshGenAllBtn, genAllWaitOf, abortGenAll, runGenAll, genAllRunning: () => !!genAllRun };
}
