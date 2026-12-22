/* 导演台生成域门面：只装配。实现按域在 engine/gen/（chain-wait 接续等待 /
   poll 轮询与镜像 / submit 单镜提交 / plan 批量计划与报价 / dialog 批量弹窗 /
   polish 润色全部 / run 批量执行 / recover 开机恢复），engine.js 只留状态与接线。
   引擎状态一律经 createGen(E) 递进来的访问器读写；短片的身份（proj / WS / REG）每次现读，
   不在这一份里缓存 —— 切换短片、清缓存、导入工程都会换掉它们。
   跨域件经 S 传递：装配顺序即依赖顺序（后建域在顶部从 S 解构先建域的出口），
   共享可变状态只住在所属域里（genAllRun 在 run、batchFitN 在 dialog），不进 S。 */
import { shotHasVideo } from '../takes.js';
import { createGenChainWait } from './gen/chain-wait.js';
import { createGenPoll } from './gen/poll.js';
import { createGenSubmit } from './gen/submit.js';
import { createGenPlan } from './gen/plan.js';
import { createGenDialog } from './gen/dialog.js';
import { createGenPolish } from './gen/polish.js';
import { createGenRun } from './gen/run.js';
import { createGenRecover } from './gen/recover.js';

export function createGen(E) {
  const S = {};
  /* 逐域 assign：后建域在顶部从 S 解构先建域的出口，合并成一次多参 assign 时
     全部工厂先于 assign 求值，S 还是空的，解构全是 undefined（批次 11 截图时实测抓到）。 */
  Object.assign(S, createGenChainWait(E, S));
  Object.assign(S, createGenPoll(E, S));
  Object.assign(S, createGenSubmit(E, S));
  Object.assign(S, createGenPlan(E, S));
  Object.assign(S, createGenDialog(E, S));
  Object.assign(S, createGenPolish(E, S));
  Object.assign(S, createGenRun(E, S));
  Object.assign(S, createGenRecover(E, S));
  const {
    voiceAssetBase, announceDoneCandidates, submitCandidate, drawShot, genBtnLabel,
    spawnCandidateShot, poller, resumeKeyframes, reconcilePendingPics,
    chainStateOf, genAllPlan, genAllScopeDialog, runGenAll, refreshGenAllBtn,
    abortGenAll, genAllRunning, genAllWaitOf, runPolishAll, refreshPolishAllBtn,
  } = S;
  return {
    /* 轮询与提交 */
    voiceAssetBase, announceDoneCandidates, submitCandidate, drawShot, shotHasVideo, genBtnLabel,
    spawnCandidateShot, pollKick: () => poller.kick(), resumeKeyframes, reconcilePendingPics,
    /* 接续与批量：状态、计划、报价、执行与停止；genAllRun 只以「有没有在跑」出去，批次对象不外泄 */
    chainStateOf, genAllPlan, genAllScopeDialog, runGenAll, refreshGenAllBtn,
    abortGenAll, genAllRunning, genAllWaitOf,
    /* 润色全部文案：批量入口与按钮刷新（挂在 genAll 同一帧，同一处读数） */
    runPolishAll, refreshPolishAllBtn,
  };
}
