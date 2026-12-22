/* 导演台生成域·接续等待：这一镜成没成、等上一镜的闸与结算通知。装配在 ../gen.js，跨域件经 S 取。 */
import { hasTailFrame } from '../../chain.js';

export function createGenChainWait(E, S) {
/* 「这一镜试过、但一条都没成」—— failed / cancelled 也算「没出画面」。
   为什么必须单独判一次：批量提交失败（余额不足、上游 5xx、提示词被安全策略拦下）之后，
   那一镜留下的是一条 failed 候选；只按「有没有非草稿候选」筛的话，这些镜头**永远**进不了 todo ——
   补好额度再点「生成全部分镜」，得到的还是「所有镜头都已有生成结果，无需重复生成」，
   而失败提示明明写着「可单独重试这些镜头」。想重来只剩一条路：逐个进镜头、手动删掉那批失败候选。
   （有 succeeded 的镜头**不**算「试过没成」—— 想重跑是另一回事，那是「再生成一条」，不是补失败。） */
const shotAllFailed = sh => {
  /* 新建镜头默认有一条 draft 占位；把它算进来 every 恒 false，批量失败的镜头就永远进不了
     todo（重试入口报「都已有生成结果」）。先滤掉 draft，再要求至少真提交过一次。 */
  const real = (sh.candidates || []).filter(c => c && c.status !== 'draft');
  return real.length > 0 && real.every(c => ['failed', 'cancelled'].includes(c.status));
};
const GEN_CONCUR = 3;            // 同时在飞的提交窗口数（等待上一镜的时间不占名额）

/* ---------------- 生成全部镜头：依赖 + 生成前报价 ----------------
   两件事共用同一份 `genAllPlan()`：按钮下那行估价与点下去之后真正提交的必须是同一批镜头，
   否则「可生成 12 镜 / 预计 30 元」与真提交的 9 镜是两本账。
   接续镜（`linkPrev === 'tail'`）先等上一镜出画面再提交；等待不占并发名额（`runWithDeps` 的
   `limit` 只包住提交窗口）。 */

/* 一个镜头此刻在链条上的状态：done = 已有能当尾帧的画面 / failed = 试过但一条都没成 /
   running = 还有任务在跑 / todo = 还没提交过。等待与报价都读这一份。 */
function chainStateOf(sh) {
  if (hasTailFrame(sh)) return 'done';
  if (shotAllFailed(sh)) return 'failed';
  return ((sh && sh.candidates) || []).some(c => c && ['creating', 'queued', 'running'].includes(c.status))
    ? 'running' : 'todo';
}
/* 等一个镜头出画面 / 失败的 deferred：同一条只开一枚。
   ⚠ 只有「正在跑」或「排进了这一批、马上要提交」的镜头才许等：等一个 todo 且不在批的镜头
   永远不会醒（`genAllPlan` 已经把它判进 bad，不会走到这里）。 */
const chainWaits = new Map();
function armChainWait(sh) {
  let w = chainWaits.get(sh);
  if (!w) {
    w = {};
    w.p = new Promise(res => { w.resolve = res; });
    chainWaits.set(sh, w);
  }
  return w.p;
}
function waitShotDone(sh) {
  const st = chainStateOf(sh);
  if (st === 'done' || st === 'failed') return Promise.resolve(st === 'done');
  if (st === 'todo' && !chainWaits.has(sh)) return Promise.resolve(false);
  return armChainWait(sh);
}
/* 状态落定（成功 / 全部失败 / 根本没提交）时唤醒所有在等它的镜头。
   `pollOne` 的 finally、`submitCandidate` 的 catch、批量执行器都会调；重复调用无副作用。 */
function settleShot(sh) {
  if (!sh) return '';
  const st = chainStateOf(sh);
  if (st !== 'done' && st !== 'failed' && st !== 'todo') return st;
  const w = chainWaits.get(sh);
  if (w) { chainWaits.delete(sh); w.resolve(st === 'done'); }
  return st;
}

return { shotAllFailed, GEN_CONCUR, chainStateOf, chainWaits, armChainWait, waitShotDone, settleShot };
}
