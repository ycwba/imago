/* 导演台生成域·轮询：所有短片的在途候选清单、平台任务轮询、自动镜像投递与素材名。装配在 ../gen.js，跨域件经 S 取。 */
import { candidateBase, voiceBase, shotCtxOf, candidateIndex } from '../../naming.js';

export function createGenPoll(E, S) {
const {
  wsOf, projOf, provById, canStatus, setSelectedCandidate, sortCandidates,
  saveScheduleSoft, saveScheduleSlow, renderScenesLive, setForceMid, renderSoft, updateMidLive,
  updateBanner, updateProjUI,
} = E;
const { settleShot } = S;
let scenesDirty = false;         // 这一轮轮询里「左栏关心的东西」到底变没变
/* 活儿清单：**所有短片**里带平台任务号、又没到终态的候选（不只是当前这一部）。
   以前只看 allShots()（= 当前短片）：在短片 A 上点了「生成全部分镜」，随手切到 B ——
   A 的镜头就永远停在「● 生成中」加一条不动的进度条，再也不会更新；
   批量收尾的消息还会写进 B 的左栏，看着像是在说 B。
   `mine` = 「这一条属于我现在正看着的那部短片」：只有在途候选属于当前短片时才允许
   触发左栏 / 中栏重画（在别的短片上重画当前短片 = 串台）。落盘是全局的，照旧。
   每条候选配一个 `{ c, sh, mine }` 的壳，是因为轮询器只认「一个任务对象」，
   而这里写回状态之外还要知道它属于哪个镜头、要不要重画。
   **壳要跨轮复用同一个对象**（下面 shells 那张缓存）：公共轮询器按任务对象记「这一条连续失败几次」，
   每轮新建一个壳等于那份计数永远从零开始 —— 坏掉的详情端点就又变成「一直转圈、一声不吭」。 */
let pollShells = new Map();      // 候选对象 → 它的壳（身份稳定；每轮整张换掉，留下的只有这一轮还认得的）
function pollTasks() {
  const next = new Map();
  const out = [];
  for (const p0 of (wsOf().projects || [])) {
    if (!p0 || !Array.isArray(p0.scenes)) continue;
    const mine = p0 === projOf();
    p0.scenes.forEach(sc => (sc.shots || []).forEach(sh => (sh.candidates || []).forEach(c => {
      if (!c || !c.vid) return;
      const t = pollShells.get(c) || {};
      t.c = c; t.sh = sh; t.mine = mine;              // 归属每轮现跟，只有身份是攒下来的
      next.set(c, t);
      out.push(t);
    })));
  }
  pollShells = next;
  return out;
}
/* 「这一条还要不要问」：本机占位号（tmp_ / tk_）与草稿不问，终局也不问。
   tk_ 是 cloneTakeOf 给候选的出生号（＋候选 / 批量补建都从它出发）：
   提交成功那一刻才会被平台任务号换掉 —— 只要 vid 还挂着本机前缀，平台上就根本没有这条任务，
   去问只能拿到 404。以前排除名单里只有 tmp_ 前缀与终态，于是「＋候选」建出的草稿
   被当成在跑的任务去问：provider 空的当场被标成「平台清单里没有这一家」的假失败，
   provider 继承自源候选的问 3 轮 404 后被标成「平台上找不到这条任务」——
   用户看到的就是「刚加的候选还没点生成就显示生成失败」。
   'creating' 仍不在排除名单里 —— 「create 已经回了任务号、状态还停在 creating」的候选
   （vid 已是真任务号）必须被问一次。 */
function pollLive(t) {
  const c = t.c;
  const vid = String(c.vid || '');
  return !vid.startsWith('tmp_') && !vid.startsWith('tk_') && c.status !== 'draft'
    && !['succeeded', 'failed', 'cancelled'].includes(c.status);
}
/* 一个候选出画面后推一次「已生成」：自动镜像不再等某个列表页加载 AssetLib。
   这一处只管两件事：同一个候选不投第二遍、把候选形状翻成公共字段。
   地址有没有、是不是本地导入的候选（la_ 号 / /asset/la_）由 `AssetLocal.announce` 判
   —— 那一道闸四个生产点共用一份（见 local.js 的 announce 说明）。 */
/* 这一条候选的素材名（不带扩展名）：`场景01-雨夜街头_镜头03-推门_候选2`。
   库里的文件名、本机索引名、FCPXML 媒体包名都用它 —— 三处同源才不会出现
   「素材库里叫一个名、包里的 media/ 又叫另一个名」。所属镜头由调用方递进来
   （轮询那两处手里都有 sh）—— 以前在这里按 allShots()（**当前短片**）反查，
   短片 A 的任务在切到 B 之后跑完，名字就回落到提示词前缀，三处同源在这一路上断了。 */
function shotOwnerOf(sh) {
  for (const p of ((wsOf() && wsOf().projects) || [])) {
    if ((p.scenes || []).some(s => (s.shots || []).includes(sh))) return p;
  }
  return null;
}
function candidateAssetBase(c, shRef) {
  let sh = shRef || null;
  let owner = sh ? shotOwnerOf(sh) : null;
  if (!sh) {
    for (const p of ((wsOf() && wsOf().projects) || [])) {
      for (const sc of (p.scenes || [])) {
        const hit = (sc.shots || []).find(x => (x.candidates || []).indexOf(c) >= 0);
        if (hit) { sh = hit; owner = p; break; }
      }
      if (sh) break;
    }
  }
  const ctx = sh && owner ? shotCtxOf(owner, sh) : null;
  return ctx ? candidateBase(ctx, candidateIndex(sh, c)) : '';
}
function voiceAssetBase(v, shRef) {
  let sh = shRef || null;
  let owner = null;
  if (!sh) {
    for (const p of ((wsOf() && wsOf().projects) || [])) {
      for (const sc of (p.scenes || [])) {
        const hit = (sc.shots || []).find(x => x.id === (v && v.shotId));
        if (hit) { sh = hit; owner = p; break; }
      }
      if (sh) break;
    }
  } else owner = shotOwnerOf(sh);
  const ctx = sh && owner ? shotCtxOf(owner, sh) : null;
  return ctx ? voiceBase(ctx) : '';
}
/* 这一批候选已经投过自动镜像。**只在内存里**（WeakSet，不写进候选对象）：
   以前是 `c._mirrorAnnounced`，会跟着 .data/workspace.json 与项目文件一起序列化出去 ——
   换机器导入后每一条都带着「已投过」，历史补扫整批跳过，候选永远不落盘。 */
const announcementSent = new WeakSet();
/* fresh = 这一条是**这一轮刚生成出来的**（只有 pollOne 那一处传 true）。
   它决定要不要打 mustSave：导演台刚生成的作品不受「历史产物自动存本机」开关管；
   而开机 / 导入后的历史补扫只是「补齐以前没存的」，必须听开关的，否则关掉开关的人
   一打开老工程就会被强制下载几十上百条历史候选。 */
function announceAssetDone(c, shRef, fresh) {
  if (!c || typeof c !== 'object' || announcementSent.has(c)) return;
  const src = String(c.url || (c.assetId ? Api.assetSrc(c.assetId) : ''));
  if (!src) return;
  announcementSent.add(c);
  window.AssetLocal.announce([{
    /* 导演台自己刚生成的候选：不受设置页「历史产物自动存本机」开关管（那个开关只管历史补齐）。
       作品没落到本机，项目文件导出 / 换设备 / 离线回看就全靠不住 —— mustSave 见 local.js。 */
    mustSave: !!fresh,
    kind: 'asset', provider: c.provider || '', assetId: c.assetId || '', genId: c.vid || '',
    type: '视频', format: c.format || 'mp4', status: 'done', src,
    name: candidateAssetBase(c, shRef),            // base，不带扩展名（见 local.js 的 nameOf）
    prompt: c.prompt || '', model: c.model || '', tier: c.tier || '', res: c.res || '', ar: c.ar || '',
    duration: c.duration ?? null, credits: c.credits ?? null, priceMicros: c.priceMicros ?? null,
    currency: c.currency || '', priceText: c.priceText || '', gstatus: c.gstatus || c.status || '',
    created: c.created || '', completed: c.completed || '',
  }]);
}
function announceDoneCandidates() {
  try {
    /* 起点扫**所有短片**（不只是当前这一部）：切走之后跑完的候选同样要投自动镜像。
       这一趟是**历史补扫**，不传 fresh —— 关掉「历史产物自动存本机」的人不该因为
       打开老工程就被强制下载一批旧候选（只有真正刚生成的那一条才 mustSave）。 */
    ((wsOf() && wsOf().projects) || []).forEach(p => (p.scenes || []).forEach(sc => (sc.shots || []).forEach(sh =>
      (sh.candidates || []).forEach(c => { if (c && c.status === 'succeeded' && c.url) announceAssetDone(c, sh); }))));
  } catch (e) { /* 自动镜像是尽力而为，抛错不该打断这一屏渲染 */ }
}
function pollOne(t) {
  const { c, sh } = t;
  let mine = t.mine;
  /* 防御性短路：草稿与仍挂本机占位号（tmp_ / tk_）的候选在平台上根本不存在，
     问一次就错一次（provider 空的当场被标假失败，provider 真的 404 攒 miss）。
     pollLive 已把这一类挡在轮询之外，这里再挡一道 —— 别的调用路径进来的也走同一条安全线。 */
  const vid0 = String(c.vid || '');
  if (c.status === 'draft' || vid0.startsWith('tmp_') || vid0.startsWith('tk_')) return Promise.resolve();
  const prov = provById(c.provider);
  /* 认不出平台（换过端口 / 清过缓存 / 那一家被停用）：**当场把话说清**，
     而不是继续轮询一条永远问不到的 URL（`pollTask(null,…)` 每次都失败，
     用户看到的是任务永远停在「生成中」）。
     说清之后仍然标 failed —— 用户能点重试，而重试会重新提交一条新任务。 */
  if (!prov) {
    c.status = 'failed';
    c.error = '这一条属于「' + (c.provider || '?') + '」，但当前平台清单里没有这一家 —— '
      + '到「设置 → 供应商与密钥」重新勾一下它，再点重试';
    c.progress = '';
    return Promise.resolve();
  }
  /* 轮询返回「状态没变、进度没动」是最常见的情况（占比压倒性），以前那种情况照样在
     .finally 里付一整轮 renderScenes()：整块重建左栏、逐镜头重挂十几个监听器。
     左栏实际只看这几样：选中候选的 url、有没有在跑的候选、跑着的那个的进度、状态文案。
     所以进请求前先把这几个值记下来，回来一比，没变就不重画。 */
  const dStatus = c.status, dProgress = c.progress, dUrl = c.url, dSel = sh.selId;
  /* 落盘分两档：**硬信号**（状态 / 地址 / 时长 / 错误 / 价格 / 资产号 / 选用 / 队列位）任一变了
     走 300ms 软保存；只有 progress 在动时走 10s 慢保存 —— 以前 progress 每轮都变，
     每 3 秒一次整份工作区序列化 + IndexedDB + 镜像 POST，正是生成期卡顿的主要来源之一。
     任务号一落盘就等于已付的钱：拿任务号属于硬信号（assetId 变了必走快保存）。 */
  const dHard = [c.status, c.url, c.duration, c.error, c.priceText, c.priceMicros, c.assetId, c.queue_position, sh.selId].join('|');
  let p2done = false;
  /* 统一走 Api.pollTask：它认 registry 的 pollVia:'list'。以前这里自己按 endpoints.detail 拼请求，
     而 VGENV 的 /v2/videos/{id} 是 404 空壳 —— 在跑的任务会被判成「平台上找不到这条任务」，
     界面裂成假失败卡 + 列表里真实的完成卡，用户重试就是重复扣费（只走 Api.pollTask 这类统一入口）。 */
  const pollVid = c.vid, pollProvider = c.provider;
  const stillMine = () => c.vid === pollVid && c.provider === pollProvider
    && (sh.candidates || []).includes(c);
  return Api.pollTask(prov, pollVid).then(r => {
    if (!stillMine()) return;
    const v = (r && r.raw) || null;
    const p = r && r.p;
    // 状态/进度/产出/费用全部按 registry 的 list.map 解析（平台差异不再写在这里）
    if (p) {
      c.status = p.status ? canStatus(p.status) : c.status;
      c.miss = 0;                                     // 这一轮在平台上找到了它
      c.progress = p.progress ?? 0;
      if (p.duration != null) c.duration = p.duration;
      c.error = p.error || null;
      if (v && v.queue_position != null) c.queue_position = v.queue_position;
      if (p.priceMicros != null) c.priceMicros = p.priceMicros;
      const pt = Api.priceText(prov, p);
      if (pt) c.priceText = pt;
      if (p.done && p.assetId) {              // 产出是资产 id → 本地直链，不受签名有效期影响
        c.assetId = p.assetId;
        c.url = Api.assetSrc(p.assetId);
      } else if (p.done && p.url) {           // 产出是可播放 URL
        c.url = p.url;
      }
      if (p.done || p.failed) {
        if (!sh.selId && p.done) { setSelectedCandidate(sh, c); }   // 第一条成功的自动选用
        if (p.done) announceAssetDone(c, sh, true);      // 真·刚生成：mustSave，见 announceAssetDone
        p2done = true;                                   // 这一条刚出结果 → 立刻重画中栏
      }
    } else if (r) {
      /* 列表接口通了、但里面已经没有这条任务：多半被清理或过期了，结掉卡片。
         但要**连续几轮**都没有才认 —— 刚提交的任务可能还没同步进列表，游标翻页也可能这一轮没翻到，
         单次落空就把卡片结掉，正是「任务明明在做完的那一刻变成失败」的成因之一。 */
      c.miss = (c.miss || 0) + 1;
      if (c.miss >= 3) {
        c.status = 'failed';
        c.error = '平台上找不到这条任务（可能已被清理或过期），可重新生成';
        p2done = true;
      }
    }
  }).catch(e => {
    if (!stillMine()) return;
    /* 平台上查不到这条任务（404：已被清理 / 任务号失效）：结掉这张卡并写明原因，
       以前 .catch(()=>{}) 一律吞掉 —— 卡片永远停在「生成中」，还每 3 秒空打一次接口。
       判定只认 404 与明确的「不存在」措辞：403 多半是限流或鉴权抖一下，任务号还有效，
       当场结掉就是把还能跑的任务说成失败（三个工作台都是这个口径）；
       /40[34]/ 在整条消息里找子串更不行 —— 任务号或金额里带 403/404 的普通错误会被误判。 */
    const gone = e && (e.status === 404 || /不存在|未找到|not\s*found/i.test(String(e.message || '')));
    if (gone && (c.miss = (c.miss || 0) + 1) >= 3) {
      c.status = 'failed';
      c.error = '平台上找不到这条任务（可能已被清理或过期），可重新生成';
      p2done = true;
      return;                       // 这条已经结掉，不必再算成「刷新失败」
    }
    /* 其它错误（超时 / 5xx / 断连）交给公共轮询器：它按「整轮全失败」退避并提示，
       按「同一条连续三次」单独说一句 —— 以前这里只 console.warn，一条坏掉的详情端点
       会让卡片永远转圈、界面一声不吭，而且每 3 秒照打不误。 */
    throw e;
  }).finally(() => {
    if (!stillMine()) return;
    mine = shotOwnerOf(sh) === projOf();
    sortCandidates(sh);                                  // 生成的往前排、排队/生成中的往后排
    /* 这一条刚落定（出画面 / 失败）就叫醒等它尾帧的接续镜：批量执行器挂在 `waitShotDone`
       上，晚一轮就是一个轮询间隔的白等；重复调用无副作用（`settleShot` 只认落定状态）。 */
    settleShot(sh);
    const hardSig = [c.status, c.url, c.duration, c.error, c.priceText, c.priceMicros, c.assetId, c.queue_position, sh.selId].join('|');
    if (hardSig !== dHard) saveScheduleSoft();
    else if (c.progress !== dProgress) saveScheduleSlow();
    /* 左栏只在真的变了时才重画（见上面 dStatus 那段）：走 scenesLive —— 结构签名没变时
       只就地改进度条，整列重建留给真正的结构变化（完成 / 失败 / 顺序变动）。 */
    if (mine && (c.status !== dStatus || c.progress !== dProgress || c.url !== dUrl || sh.selId !== dSel)) scenesDirty = true;
    if (mine) {
      if (scenesDirty) { scenesDirty = false; renderScenesLive(); }
      /* 刚出结果（成功 / 终态失败）：占位→播放器是结构变化，必须**当场**完整重画中栏。
         以前只 setForceMid(true) 留着，但轮询器的 onChange 只刷横幅 / 项目 UI，从不调
         renderSoft —— 这枚标志没人消费，中栏就一直停在旧空态，要等用户点别处或刷新才好。
         非完成态仍走就地更新，别每 3 秒重建一次播放器。 */
      if (p2done) { setForceMid(true); renderSoft(['mid']); }
      else updateMidLive();
    }
  });
}
/* 「什么时候问、问多密、连续失败怎么办」交回公共轮询器 Wb.poller（与工作台、资产库同一台）：
   ① 间隔听设置页那一项「任务刷新间隔」（以前这里写死 3 秒 setInterval，那项设置对导演台形同虚设）；
   ② 整轮失败会指数退避、同一条连续三次会单独说一句（以前只 console.warn）；
   ③ 切走标签页自动暂停、回到前台立刻补一次（以前是本页自己抄的一份 visibilitychange）；
   ④ 一轮没跑完不会再起一轮 —— 所以原来那个「这一条正在请求中」的 polling Set 是多余的，删掉。
   切回某一部短片时补一次状态行：靠 onChange（这一轮有任何一条变过就重画横幅）。 */
const poller = Wb.poller({
  label: '分镜', interval: 3000, page: 'director.html',
  tasks: pollTasks,
  isRunning: pollLive,
  sig: t => [t.c.status, t.c.progress, t.c.url, t.c.miss].join('|'),
  pollOne,
  onChange: () => { updateBanner(); updateProjUI(); },
});
return { shotOwnerOf, voiceAssetBase, announceDoneCandidates, poller };
}
