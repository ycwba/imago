/* 导演台右栏·编辑器：renderEditor 整块重画与接线、生成按钮闸门刷新、能力落定补画。装配在 ../panel.js，跨域件经 S 取；document / window 是作用域岛递进来的代理。 */
import { setTakePrompt, takeHasVideo } from '../../takes.js';
import { insertToken } from '../../../ui/index.js';

export function createPanelEditor(E, S, document, window) {
const {
  cfg, $, projOf, REGOf, allShots, curShot,
  ensureChainModel, chainModelList, chainModelWhy, resolveChainFrame, renderSoft, scheduleSave,
  scheduleSaveQuiet, loadCredits, generateCandidate, debounce, renderScenes, midEditTrimOf,
  curDraftCand, promptTextOf, renderMid, renderVoiceCol, pickRefMedia, setPolishUI,
  renderPolishPanel, renderSplitPanel, polishPrompt, openPickDlg, dropSlotItem, setKfQ,
  setKfAr, setKfSize, setKfFormat, kfParamsSave, kfModelIdOf, setKfModelId,
  kfRunOf, kfSplitSel, kfSplitSet, kfSplitOpenOf, setKfSplitOpen, kfModelOf,
  paintKfAdv, kfExtrasVisible, kfAdvSumText, refreshEst, kfImgParams, kfRefMax,
  kfGenOpts, kfModelOptions, refreshKfEst, genOneImage, kfRefEntries, generateKeyframes,
  renderAll, updateBanner, setStatus, GenOf, wsLoadedOf,
} = E;
const { mention, resolvedModel, SLOT_ROLE, dropKindOf, ROLE_ZH, comboLabel, refVideoThumbSrc, shotCombo, shotInputCaps, chainPendingOf, refreshShotPreview, paintShotAdv, advSumText, videoPlanOf, conflictNote, NO_PROMPT_WHY, promptLimitNote, editorLockedOf, applyEditorLock, shotBlockReason, flashConflict, modelOptionsFor, refreshCapsForModel, viewShotMedia, fitRefsToModel, fitRefsNote, removeRefImage, mentionedMats, modeChipsHTML, bindModeChips } = S;
let edPromptTouched = false;      // 用户在这个镜的提示词框里动过手没有（决定底部那行要不要刷屏）
/* 换型号那一次要「按新声明的默认值」重画型号布尔那一排（用户点过的保住，没点过的跟声明走）。
   与工作台那个 `modelChanged` 参数同一语义，只是导演台的重绘入口在这里。 */
let edModelChanged = false;
/* 画面生成（生图型号）那一路的同一个旗标：换生图型号那一次，型号布尔按新声明的默认值重画。 */
let kfModelChanged = false;
/* 「生成」提交窗口期（上传素材可能要好几秒）：按钮的禁用**按它现算**（模板与 syncGenGate 两处都读）。
   光在 onclick 里 disable 那颗旧元素没用 —— pushPlaceholders 里那次 renderAll 会把按钮换掉，
   新元素又是可点的；上传中再点一次就是第二条提交、第二笔钱（双击即重复扣费）。 */
let genOneBusy = false;
/* 已生成的候选 = 那一次提交的配置快照：右栏只读，提示词 / 型号 / 素材 / 高级设置一律不改。
   判据与生成按钮、底部状态行完全同源（takeHasVideo），不另写一张状态表。 */
/* 底部那行「为什么还不能生成」跟三个工作台同一套规矩（见 workbench.js 的 Wb.ready）：
   空提示词是初始态、不是用户做错了，没动过手之前不拿它刷屏（按钮照样禁用，title 里写着原因）；
   一旦在提示词框里敲过字，卡住的原因就实时显示，改对了自行消失。 */
function footerCanText(canGen, why) {
  if (canGen) return '✓ 可以生成';
  if (why === NO_PROMPT_WHY && !edPromptTouched) return '';
  return esc(why);
}
/* 「这一镜能不能生成」在界面上有三个落点：整栏重画那一次（模板里的 `${canGen}`）、
   切换候选刷提示词框那一次、逐字敲描述那一次。三处必须问同一个 `shotBlockReason`：
   后两处以前自己写成 `!!ta.value.trim()`，于是在「视频换人」这一档只写了描述、
   参考视频一张没放，按钮就亮了、底部还打勾 —— 点下去才拿到平台那句 422，
   而这一档的要求明明就写在同一页刚画出来的那行说明里。 */
function syncGenGate(sh) {
  const why = shotBlockReason(sh);
  /* busy 也要算进去：提交窗口期里敲字触发这一处时，不许把按钮重新点亮（同一判据见 genOneBusy）。 */
  const g1 = $('genOne');
  if (g1) { g1.disabled = !!why || genOneBusy; if (why) g1.title = why; else g1.removeAttribute('title'); }
  const fc = $('edFooterCan');
  if (fc) {
    fc.className = 'can ' + (why ? 'no' : '');
    fc.innerHTML = footerCanText(!why, why);
    fc.title = why;
  }
  return why;
}

function renderEditor() {
  const col = $('edCol');
  mention.hide();                                 // 这一块要整片重画，@ 浮层先收掉（它挂在 body 上，不跟着换）
  mention.hidePeek();                             // 悬停小卡同理
  const sh = curShot();
  if (!sh) {
    /* 空项目（还没有任何镜头）时这一栏整个是空的：拆分镜恰恰常从这里发起。
       过程面板与审阅是同一张居中弹窗（apply 域自己管，不在这一栏里），这一笔照旧喊一声。 */
    Wb.viewport.keep(col, () => { col.innerHTML = ''; renderSplitPanel(); });
    return;                                         // 没有镜头先退出，别去解析模型
  }
  const takeLocked = editorLockedOf(sh);
  /* 接续镜头先确保型号能收首帧：能力槽位、素材判据与报价都读 `resolvedModel`，
     晚一步换型号就会画出「没有首帧槽、按钮却要带首帧」的一屏。
     ⚠ 已生成的候选跳过：那次提交用过什么型号就是什么，能力后来变了也不许回头改它。 */
  if (!takeLocked) {
    const modelBefore = cfg(sh).model;
    ensureChainModel(sh, cfg(sh));
    /* 与下面的参数回写同一把尺子：原来没存过型号 = 程序第一次挑一个能收首帧的填上，静默落盘；
       原来是用户选的那一型号被换掉 = 真的动了他的数据，进撤销栈、推进修订号，标签写明为什么换。
       以前两种都走无标签的普通 scheduleSave：接续镜一打开就先欠一枚「编辑」，撤销退回去
       只是把型号变回从来没选过。 */
    if (modelBefore !== cfg(sh).model) {
      if (modelBefore === undefined || modelBefore === null || modelBefore === '') scheduleSaveQuiet();
      else scheduleSave('接续型号按能力收正');
    }
  }
  const idx = allShots().indexOf(sh) + 1;
  const chainOn = cfg(sh).linkPrev === 'tail';
  const chainSlot = chainOn && !cfg(sh).firstFrame;
  const hasPrevShot = allShots().indexOf(sh) > 0;
  const ic = shotInputCaps(sh);                      // 该模型支持的输入（决定素材/参考入口显不显示）
  const mats = mentionedMats(sh, ic, chainPendingOf(sh));   // 「提到素材」那排芯片（按真实发送顺序编号）
  const vp = videoPlanOf(sh);
  const vk = vp.kinds;
  /* 只回写**这一家声明了**的那些档（没声明时 value 是空串，写回去等于把用户存的值抹掉）。
     duration 写成数字：`cfg(sh).dur` 进提交体、进关键帧秒点、进时间线，字符串会到处要比数。
     「存的值不在声明里、被 plan 的回落收正」与「这一档从来没存过值」是两件事，分开结算：
     · 收正（原来有值）——真的动了用户存过的数据：照旧落盘、进撤销栈、推进修订号，并报清收正了什么；
     · 补齐（原来是空）——程序第一次把型号声明的默认填进来，用户一个字节都没改过：
       静默落盘（scheduleSaveQuiet），不占撤销步数、不推进助手的修订号。
       以前它走普通 scheduleSave：打开一页谁都没碰，撤销栈里就多了一枚「编辑」，
       撤销退回去只是把字段变回空白，助手的 CAS 也凭空看见一次「工程又改过」。 */
  const drift = [];
  const fill = [];
  const empty = v => v === undefined || v === null || v === '';
  /* 参数回写落在**这一条候选的配置**上（`cfg(sh)`）；条数是镜头级的设置，仍写镜头本身。 */
  const ccPut = cfg(sh);
  const put = (holder, key, next, name, asNumber) => {
    if (!holder) return;
    const cur = holder[key];
    if (cur === (asNumber ? Number(next) : next)) return;
    (empty(cur) ? fill : drift).push(name + ' ' + (cur === undefined ? '（没存过）' : cur) + ' → ' + next);
    holder[key] = asNumber ? Number(next) : next;
  };
  /* 已生成的候选不跟着今天的型号声明「收正」：渲染只读，不动那次提交留下的任何取值。 */
  if (!takeLocked) {
    if (vk.tier.list.length) put(ccPut, 'tier', vk.tier.value, '档位');
    if (vk.resolution.list.length) put(ccPut, 'res', vk.resolution.value, '分辨率');
    if (vk.aspect_ratio.list.length) put(ccPut, 'ar', vk.aspect_ratio.value, '画幅');
    /* size 是「宽x高」那一族平台用的画幅写法（SiliconFlow 的 image_size / OpenAI 兼容的 size），
       与 ar（比例）是两种字段 —— 声明了才回写、才发，没声明的这一档一个字都不带。 */
    if (vk.size.list.length) put(ccPut, 'size', vk.size.value, '尺寸');
    if (vk.duration.list.length) put(ccPut, 'dur', vk.duration.value, '时长', true);
    put(sh, 'draw', vk.count.list.length ? vk.count.value : 1, '条数', true);
    if (drift.length) {
      scheduleSave('参数按型号声明收正');
      setStatus('「' + (sh.name || '这一镜') + '」的部分参数不在当前型号的声明里，已收正：' + drift.join('；') + '（可撤销退回）');
    } else if (fill.length) scheduleSaveQuiet();
  }
  /* 剪辑模式打开时右栏整片换成「声音栏」（用户点名的形状：像工作台那样合成一句配音，
     加的是剪辑那一轨）。镜头编辑器不画：两套控件同屏只会互相抢同一颗按钮。
     放在**参数回写之后**：那一串回写读的是中栏参数条的活控件，跳过它会让「改时长」在剪辑模式下静默失效。 */
  if (midEditTrimOf()) { renderVoiceCol(col, sh); return; }
  const hasDur = vk.duration.list.length > 0;
  const durMin = vk.duration.min, durMax = vk.duration.max;
  /* 能不能生成：提示词够长 + 有支持这些素材的模型 + 素材没有同时用互斥的两组 + 没有当前模型不支持的素材。
     以前只看提示词长度，非法状态也能点，点了才在后台报错。 */
  const blockWhy = shotBlockReason(sh, ic);
  const canGen = !blockWhy;
  // 素材互斥（模型声明驱动）：被挡住的槽位不能再加；两组都放了就是非法状态，生成前必须清一组
  const cNote = conflictNote(ic);
  const bFirst = ic.first && ic.blockedRoles.has('first_frame');
  const bLast = ic.last && ic.blockedRoles.has('last_frame');
  const bRef = ic.ref && ic.blockedRoles.has('reference_image');
  const bRefVideo = ic.refVideo && ic.blockedRoles.has('reference_video');
  const bRefAudio = ic.refAudio && ic.blockedRoles.has('reference_audio');
  /* 「按描述生成画面」那一档的高参：选项与上限现读**图片模型**的声明（不是这一镜视频模型的）。
     放在模板外面算，是因为摘要那一行与下面的说明句要用同一份数（抄两遍就会各说各的）。 */
  const kp = kfImgParams(sh);
  const kfRefN = (cfg(sh).refImages || []).filter(Boolean).length;
  const kfRefCap = kfRefMax(kp.model);
  const kfRefLine = kfRefCap
    ? (kfRefN
      ? '生成画面会带上这 ' + Math.min(kfRefN, kfRefCap) + ' 张参考图'
      + (kfRefN > kfRefCap ? ' · 一次最多收 ' + kfRefCap + ' 张，多出的 ' + (kfRefN - kfRefCap) + ' 张不带' : '')
      : '一次最多收 ' + kfRefCap + ' 张参考图（现在还没有）')
    : (kfRefN ? '这个生图型号没有「参考图」槽位 · 那 ' + kfRefN + ' 张参考图不会带上，画面只按文字生成'
      : '这个生图型号没有「参考图」槽位，画面只按文字生成');
  /* 「四档之外」那三排在这一路上到底画得出几颗（决定整块出不出现）：
     计数判据在公共层（AdvExtras.visibleCount：被形状藏掉的那一项不占数），页面不再自己数一遍。 */
  const kfExtras = kfExtrasVisible(sh);
  /* 「拆成几张 / 按什么维度拆」那一排：形状、话术与读法都在公共层 SplitPlan（与工作台图像栏
     「拆分片段生成」同一一份）。值与展开态都从引擎那一层现读再画回去 —— 这一栏每 3 秒整片重画，
     DOM 里存不住一次选择；`busy` 递进「开始规划」那颗按钮的画法，重画也认得出它在跑。 */
  const kfSplitHTML = kfSplitOpenOf()
    ? window.SplitPlan.html('dir', Object.assign(kfSplitSel(), { busy: kfRunOf() }))
    : '';
  /* 把 plan 算好的一档画进下拉：清单、当前值、显示名、这一档出不出现，全部读 AdvParams 那一份，
     这里只写导演台自己的 DOM（整块随编辑器重绘，与工作台「控件常驻 DOM」是两种画法、同一份数）。 */
  const advSel = (k, o) => (!k || !k.on) ? ''
    : `<div><label>${esc(k.label)}</label><select id="${esc(k.id)}">${AdvParams.optionsHTML(k, o)}</select></div>`;
  /* 素材磁贴的两件属性：能不能「点击添素材」（data-slot）与那句 title。
     `ok=false` 而手上**有**素材 = 这一档不收这一类（选了「视频换人」而这一镜留着首帧图那种）：
     格子照样画出来（`.stray` 那圈警示色），只是不给添素材的入口 ——
     藏掉它等于黄条指着一条看不见、也删不掉的素材，唯一的出路变成重开工作区。 */
  const strayNote = zh => zh + '：当前这一档不收这一类素材，点 × 删掉，或换回收它的档';
  const slotAttrs = (key, ok, blocked, stray, zh) =>
    (ok ? ` data-slot="${key}"` : '')
    + (stray ? ` title="${esc(strayNote(zh))}"` : blocked ? ' title="与已选素材互斥，不能同时使用"' : '');
  /* 这一栏是整片重画的：里面 .ed-body 是一只滚动容器，重画会把它连同位置一起换掉
     （以前靠外壳那份全局猴补兜着，现已撤掉）→ 走公共件 Wb.viewport.keep，按锚点还视口。 */
  const edHtml = `
    <div class="ed-head"><b>编辑这一镜</b><span class="no">第 ${idx} 镜</span></div>
    <div class="ed-body">
      <div class="ed-label"><span>提示词</span><span><button class="at-btn" id="atBtn" type="button" data-at-btn title="也可以直接在框里打 @">@ 素材</button><span class="cnt" id="pCnt">${promptTextOf(sh).trim().length} 字</span>${promptLimitNote(sh)}<button type="button" class="ghost mini" id="pClear">清空</button></span></div>
      <div class="ta-wrap">
        <!-- 镜像层：textarea 没法给某几个字上色，所以在它下面铺一层同字号同内边距的副本，
             只给 @片段 画底（文字本身透明，看得见的还是 textarea 里那行字 ——
             中文输入法正在拼的那几个字照旧看得见）。见 web/ui/asset-mention.js。 -->
        <div class="ta-back" id="edPromptBack" aria-hidden="true"></div>
        <textarea id="edPrompt" placeholder="描述这一镜的画面、镜头运动、氛围…">${esc(promptTextOf(sh))}</textarea>
      </div>
      ${/* 「提到素材」：这一镜真实会发出去的每一张图 / 一段视频 / 一段音频各一枚芯片，
           编号与提交前的 refTokenize、真正发出去的 content[] 同一份。
           点一下写进提示词；鼠标移上去弹预览（素材名 + 官方编号）。⚠ 这段注释在模板串里，一个反引号都不能有。 */
        mats.length ? `
        <div class="ed-label" style="margin-top: var(--sp-8)"><span>提到素材</span><span class="cnt">点一下写进提示词</span></div>
        <div class="mchips">${mats.map(m => {
          /* 有来源标签的写 `@小雅`（提交前会换成 @参考图N）；没有标签的写规范编号。
             首帧 / 尾帧 / 视频 / 音频各有自己的写法，点一下插入的就是芯片上这同一个 token。 */
          const tok = m.display || m.token;
          const full = '@' + m.token + (m.display && m.display !== m.token ? '（' + m.display + '）' : '') + ' · ' + m.note;
          const thumb = m.src
            ? `<img src="${esc(Api.mediaSrc(m.src))}" alt="" loading="lazy">`
            : `<span class="ic">${icon(m.media === 'video' ? 'film' : m.media === 'audio' ? 'mic' : m.pending ? 'link' : 'image', 14)}</span>`;
          const peek = m.src
            ? `<span class="peek"><img src="${esc(Api.mediaSrc(m.src))}" alt=""><b>${esc(m.display || m.label || tok)}</b><i>@${esc(m.token)} · ${esc(m.note)}</i></span>`
            : `<span class="peek"><b>${esc(m.display || m.label || tok)}</b><i>@${esc(m.token)} · ${esc(m.note)}</i></span>`;
          return `<button class="mchip" type="button" data-mat="${esc(tok)}" title="${esc(full)}">${thumb}<span class="mn">@${esc(tok)}</span>${peek}</button>`;
        }).join('')}</div>` : ''}
      <!-- 用法提示已经并进「@ 素材」那颗按钮的 title 与输入框 placeholder，这里不再重复一句 -->
      <!-- 润色按钮固定在提示词输入框左下方；结果就地展开在这行下面（不弹窗） -->
      <div class="btn-row">
        <!-- 与三个工作台同一颗按钮：名字、外观与忙时那一句话都取自公共层 InlinePolish.btnHTML，
             这里只说清「改的是这一镜的提示词」。 -->
        ${InlinePolish.btnHTML({ id: 'polishBtn', scope: '这一镜的提示词' })}
      </div>
      <div id="polishInline" hidden></div>
      ${/* 「输入模式」：平台把「一次请求能同时用哪些素材」写在能力声明里（Capabilities.combos），
           这一排就按那份声明出现或消失。只有把素材分成互斥几档的平台才画它；没有这种声明的家
           整块不出现，槽位沿用原来的互斥置灰（与工作台同一套判据、同一份画法）。
           排在「画面素材」那一格标签**之前**：它管的是下面这些槽位一次收哪几类，
           放在标签后面就读成了「画面素材的一种设置」（工作台也是这个顺序）。 */
        modeChipsHTML(sh)}
      <div class="ed-label" style="margin-top: var(--sp-16)"><span>画面素材</span><span class="cnt">顺序即参考顺序</span></div>
      ${(cfg(sh).keyframes || []).some(k => k.status === 'failed') ? `<button type="button" class="ghost mini" id="kfClearFailed" style="margin: 0 0 var(--sp-8)">清除失败的画面（${cfg(sh).keyframes.filter(k => k.status === 'failed').length}）</button>` : ''}
      <div class="btn-row">
        ${window.aiBtnHTML({ id: 'kfGenBtn', label: '按描述生成这一镜的画面', busy: '生成中…', busyOn: kfRunOf() })}
      </div>
      ${/* 点上面那颗先摊开这一排（张数 / 拆分维度 / 自定义），「开始规划」才真的问文字 AI。
             工作台图像栏的「拆分片段生成」是同一副形状。 */ kfSplitHTML}
      <!-- 规划那一轮的流式面板（公共 InlinePolish.live）。它必须留在 DOM 里：
           整列每 3 秒重画一次，面板会被重新拼出来的这一块带走 —— AiStream 每次 push 前
           会确认面板还在宿主里、不在就重画一块并补回已收到的字（见那一块说明）。
           注意：这一段在模板串里，注释里不许出现星号或反引号。 -->
      <div id="kfPlanInline" hidden></div>
      <div style="display:flex;align-items:center;gap: var(--sp-8);margin: calc(-1 * var(--sp-4)) 0 var(--sp-4)">
        <select id="kfModel" style="flex:1;min-width:120px;padding: var(--sp-4) var(--sp-8);background:var(--input);border: var(--hair) solid var(--line);border-radius: var(--radius-4);color:var(--txt);font-size: var(--fs-12)">${kfModelOptions()}</select>
        <span class="hint" id="kfEst" style="margin-top:0"></span>
      </div>
      ${/* 画面生成的高级设置：与图片工作台同一套形状（折叠 + 摘要 + 按声明显隐的档位）。
           四档一个都没声明、这个型号压根不收参考图、而且「四档之外」那三排也画不出任何一项时，
           整块不出现 —— 摆一个空盒子写着「高级设置」比没有更让人以为有东西可调。
           反过来只声明了顶层开关（如 VGENV 的「平台提示词优化」）的四档全空型号，这块**必须**出现，
           否则同一个平台在视频那一面能勾、在画面生成里连入口都没有。 */
        (['quality', 'aspect_ratio', 'size', 'output_format'].some(x => kp.kinds[x].on) || kfRefCap || kfExtras)
          ? `<div class="adv${AdvParams.closed('sk_kf_adv_closed') ? ' closed' : ''}" id="kfAdvBox" style="margin: 0 0 var(--sp-8)">
        <div class="adv-head" id="kfAdvHead">
          <h2>${icon('gear', 14)} 画面高级设置</h2>
          <span class="sum"><span id="kfAdvSum">${esc(kp.summary)}</span><span class="chev">▼</span></span>
        </div>
        <div class="adv-body" id="kfAdvBody">
          <div class="adv-grid">
            ${advSel(kp.kinds.quality)}
            ${advSel(kp.kinds.aspect_ratio, { first: cfg(sh).ar ? '跟随这一镜（' + cfg(sh).ar + '）' : '' })}
            ${advSel(kp.kinds.size)}
            ${advSel(kp.kinds.output_format)}
          </div>
          ${/* 三排「AdvParams 四档之外」的声明驱动控件：画法与判据都在 gen-forms.js 的 AdvExtras，
               与上面视频那一面、与工作台图像栏都是同一一份。容器常驻，内容由 paintKfAdv 现画。 */ ''}
          <div class="adv-grid" id="kfBoolRows" style="margin-top: var(--sp-8)" hidden></div>
          <div class="adv-grid" id="kfTopBools" style="margin-top: var(--sp-8)" hidden></div>
          <div class="adv-grid" id="kfShapeFields" style="margin-top: var(--sp-8)" hidden></div>
          <div class="hint" style="margin-top: var(--sp-8)">${esc(kfRefLine)}</div>
        </div>
      </div>` : ''}
      ${/* 接上一镜：开着且没有显式首帧时，提交那一刻自动取上一镜的结尾当首帧。
           这颗勾不但是入口，也是「为什么这一镜在等上一镜」的唯一解释。 */ ''}
      <label class="chain-row${chainOn ? ' on' : ''}"${hasPrevShot ? '' : ' title="这是第一个镜头，没有上一镜可接"'}>
        <input type="checkbox" id="chainPrev" ${chainOn ? 'checked' : ''} ${hasPrevShot ? '' : 'disabled'}>
        <span>接上一镜尾帧当首帧</span>
        <em>${chainOn ? (cfg(sh).firstFrame ? '已手动放了首帧，显式首帧优先' : (hasPrevShot ? '生成时自动截取上一镜结尾' : '没有上一镜可接')) : '让相邻两镜的画面连起来'}</em>
      </label>
      <div class="assets-grid">
        ${(ic.first || cfg(sh).firstFrame || chainSlot) ? `<div class="asset-slot${ic.first ? '' : ' stray'}${chainSlot ? ' chain' : ''}${bFirst ? (cfg(sh).firstFrame ? ' conflict' : ' blocked') : ''}"${chainSlot ? '' : slotAttrs('first', ic.first, bFirst, !ic.first && !!cfg(sh).firstFrame, ROLE_ZH.first_frame)}${cfg(sh).firstFrame && !chainSlot ? ' data-view="first"' : ''}>${cfg(sh).firstFrame ? `${Wb.thumbs.mediaHTML(Api.mediaSrc(cfg(sh).firstFrame), { type: 'image' })}<button type="button" class="x iconbtn on-dark" data-k="firstFrame">${icon('close', 11)}</button>` : chainSlot ? `<span class="ic">${icon('link', 16)}</span>接上一镜尾帧<span class="sub">生成时自动截取上一镜结尾</span><span class="chain-ops"><button class="ghost mini" type="button" data-chain="now">现在取帧</button><button class="ghost mini" type="button" data-chain="off">取消接续</button></span>` : `<span class="ic">${icon('image', 16)}</span>开头画面<span class="sub">已有 0 / ${ic.roleMax('first_frame')} 张${ic.slotNote('first_frame') ? ' · ' + esc(ic.slotNote('first_frame')) : ''}</span>`}</div>` : ''}
        ${(ic.last || cfg(sh).lastFrame) ? `<div class="asset-slot${ic.last ? '' : ' stray'}${bLast ? (cfg(sh).lastFrame ? ' conflict' : ' blocked') : ''}"${slotAttrs('last', ic.last, bLast, !ic.last && !!cfg(sh).lastFrame, ROLE_ZH.last_frame)}${cfg(sh).lastFrame ? ' data-view="last"' : ''}>${cfg(sh).lastFrame ? `${Wb.thumbs.mediaHTML(Api.mediaSrc(cfg(sh).lastFrame), { type: 'image' })}<button type="button" class="x iconbtn on-dark" data-k="lastFrame">${icon('close', 11)}</button>` : `<span class="ic">${icon('image', 16)}</span>结尾画面<span class="sub">已有 0 / ${ic.roleMax('last_frame')} 张${ic.slotNote('last_frame') ? ' · ' + esc(ic.slotNote('last_frame')) : ''}</span>`}</div>` : ''}
        ${(cfg(sh).keyframes || []).map((kf, i) => `
          <div class="asset-slot kf"${kf.status === 'done' && kf.assetId ? ` data-view="kf:${i}"` : ''}>
            ${kf.status === 'done' ? `${Wb.thumbs.mediaHTML(Api.assetSrc(kf.assetId), { type: 'image' })}<button type="button" class="x iconbtn on-dark" data-k="keyframes" data-i="${i}">${icon('close', 11)}</button>`
              : kf.status === 'generating' ? `<span class="spin-dot"></span><span class="sub">生成中</span><button type="button" class="x iconbtn on-dark" data-k="keyframes" data-i="${i}" title="停止并删掉这一张">${icon('close', 11)}</button>`
              : kf.status === 'polishing' ? `<span class="spin-dot"></span><span class="sub">润色中</span><button type="button" class="x iconbtn on-dark" data-k="keyframes" data-i="${i}" title="删掉这一张">${icon('close', 11)}</button>`
              : kf.status === 'queued' ? `<span class="spin-dot" style="opacity:.45"></span><span class="sub">排队中</span><button type="button" class="x iconbtn on-dark" data-k="keyframes" data-i="${i}" title="删掉这一张">${icon('close', 11)}</button>`
              : kf.status === 'failed' ? `<span class="sub err" title="${esc(kf.err || '')}">失败</span>`
                + `<button type="button" class="x iconbtn on-dark" data-retry="${i}" title="重试这一张" style="right: var(--sp-24)">${icon('refresh', 12)}</button>`
                + `<button type="button" class="x iconbtn on-dark" data-k="keyframes" data-i="${i}" title="删掉这一张">${icon('close', 11)}</button>`
              : `<span class="ic">${icon('image', 16)}</span><button type="button" class="x iconbtn on-dark" data-k="keyframes" data-i="${i}" title="删掉这一张">${icon('close', 11)}</button>`}
            <span class="cap">画面 ${i + 1} · 第 ${kf.t} 秒</span>
          </div>`).join('')}
        ${(ic.ref || cfg(sh).refImages.length) ? cfg(sh).refImages.map((d2, i) => {
          /* 标签带上「这条参考图是哪来的」：用 @ 从素材库引来的会写 token（refMeta.label，
             挑角色资产时是 `小雅·三视图`），与提示词里那串一一对上；没有来源的（自己传的、
             切片生成的）只写序号。 */
          const lb = (Array.isArray(cfg(sh).refMeta) && cfg(sh).refMeta[i] && cfg(sh).refMeta[i].label) || '';
          const cap = '参考图 ' + (i + 1) + (lb ? ' · ' + lb : '');
          return `<div class="asset-slot" data-view="ref:${i}" title="${esc(cap)}（点开查看）">${Wb.thumbs.mediaHTML(Api.mediaSrc(d2), { type: 'image' })}<button type="button" class="x iconbtn on-dark" data-k="refImages" data-i="${i}">${icon('close', 11)}</button><span class="cap">${esc(cap)}</span></div>`;
        }).join('') : ''}
        ${ic.ref && cfg(sh).refImages.length < ic.maxRef ? `<div class="asset-slot${bRef ? (cfg(sh).refImages.length ? ' conflict' : ' blocked') : ''}" data-slot="ref"${bRef ? ' title="与已选素材互斥，不能同时使用"' : ''}><span class="ic">${icon('image', 16)}</span>参考图<span class="sub">已有 ${cfg(sh).refImages.length} / ${ic.maxRef} 张${(cfg(sh).refParked || []).length ? ' · 暂存 ' + cfg(sh).refParked.length + ' 张（换回收得多的型号会放回）' : ''}${ic.slotNote('reference_image') ? ' · ' + esc(ic.slotNote('reference_image')) : ''}</span></div>` : ''}
      </div>
      ${/* 「没有素材槽」有两种原因，得说清是哪一个：这个型号压根不收参考素材，
           还是这一镜选的这一档本来就不用素材（选了「视频换人」以外不带素材的那一档）。
           把后者说成「模型不支持」是替型号编了一句它没说过的话。 */
        ic.none ? (shotCombo(sh)
          ? `<div class="hint">输入模式「${esc(comboLabel(shotCombo(sh)))}」不用参考素材</div>`
          : '<div class="hint">当前型号不支持参考素材</div>') : ''}
      ${(ic.refVideo || cfg(sh).refVideo) ? `<div class="slot-wide asset-slot${cfg(sh).refVideo ? ' has-media' : ''}${ic.refVideo ? '' : ' stray'}${bRefVideo ? (cfg(sh).refVideo ? ' conflict' : ' blocked') : ''}"${slotAttrs('refvideo', ic.refVideo, bRefVideo, !ic.refVideo && !!cfg(sh).refVideo, ROLE_ZH.reference_video)}${cfg(sh).refVideo ? ` data-view="refvideo" title="${esc(cfg(sh).refVideo.name || '参考视频')}（点开查看 · × 移除；更换先 × 再选）"` : ''}>
        ${cfg(sh).refVideo ? `${refVideoThumbSrc(cfg(sh).refVideo) ? `<span class="rvthumb">${Wb.thumbs.mediaHTML(refVideoThumbSrc(cfg(sh).refVideo))}</span>` : `<span class="ic">${icon('film', 16)}</span>`}<span class="rvmeta"><b>${esc(cfg(sh).refVideo.name || '参考视频')}</b><span>参考视频 · 已上传${cfg(sh).refVideo.duration ? ' · ' + cfg(sh).refVideo.duration + 's' : ''}</span></span><button type="button" class="x iconbtn on-dark" data-k="refVideo">${icon('close', 11)}</button>` : `<span class="ic">${icon('film', 16)}</span>参考视频<span class="sub">已有 0 / ${ic.roleMax('reference_video')} 段${ic.slotNote('reference_video') ? ' · ' + esc(ic.slotNote('reference_video')) : ''}</span>`}
      </div>` : ''}
      ${(ic.refAudio || cfg(sh).refAudio) ? `<div class="slot-wide asset-slot${ic.refAudio ? '' : ' stray'}${bRefAudio ? (cfg(sh).refAudio ? ' conflict' : ' blocked') : ''}"${slotAttrs('refaudio', ic.refAudio, bRefAudio, !ic.refAudio && !!cfg(sh).refAudio, ROLE_ZH.reference_audio)}${cfg(sh).refAudio ? ` data-view="refaudio" title="${esc(cfg(sh).refAudio.name || '参考音频')}（点开查看 · × 移除；更换先 × 再选）"` : ''}>
        ${cfg(sh).refAudio ? `<span>${esc(cfg(sh).refAudio.name)}（已上传）</span><button type="button" class="x iconbtn on-dark" data-k="refAudio">${icon('close', 11)}</button>` : `<span class="ic">${icon('mic', 16)}</span>参考音频<span class="sub">已有 0 / ${ic.roleMax('reference_audio')} 段${ic.slotNote('reference_audio') ? ' · ' + esc(ic.slotNote('reference_audio')) : ''}</span>`}
      </div>` : ''}
      <div class="adv${AdvParams.closed('sk_dir_adv_closed') ? ' closed' : ''}" id="advBox" style="margin-top: var(--sp-16)">
        <div class="adv-head" id="advHead">
          <h2>${icon('gear', 14)} 高级设置</h2>
          <span class="sum"><span id="advSum">${esc(vp.summary)}</span><span class="chev">▼</span></span>
        </div>
        <div class="adv-body" id="edAdvBody">
          <div class="adv-grid">
            <div><label>型号</label><select id="edModel">${modelOptionsFor(sh)}</select></div>
            ${advSel(vk.tier)}
            ${advSel(vk.aspect_ratio)}
            ${advSel(vk.resolution)}
            ${advSel(vk.size)}
            ${advSel(vk.count)}
          </div>
          ${/* 程序为接续换的那一型要写明「不是用户挑的」：不写的话，换镜头回来看到型号变了会以为是页面乱跳。 */ ''}
          ${cfg(sh).modelAuto === 'chain' && !chainModelWhy(sh) ? `<div class="hint">已自动切到 ${esc((resolvedModel(sh) || {}).name || cfg(sh).model)}（${cfg(sh).linkPrev === 'tail' ? '接上一镜尾帧' : '按接续型号拆分长镜头'}）</div>` : ''}
          ${hasDur ? `<label>${esc(vk.duration.label)}（${durMin}–${durMax} 秒，按型号支持范围限制）</label>
          <div class="row">
            <input type="range" class="dur-range" id="durRange" min="${durMin}" max="${durMax}" step="1" value="${cfg(sh).dur}">
            <div class="dur-num">
              <input type="number" id="durNum" min="${durMin}" max="${durMax}" step="1" value="${cfg(sh).dur}">
              <span>秒</span>
            </div>
          </div>` : ''}
          ${/* 三排「AdvParams 那几档之外」的声明驱动控件（型号布尔参数 / 提交体顶层开关 / 提交体顶层非布尔字段）。
               画法与判据都在 gen-forms.js 的 AdvExtras，与工作台是同一一份 ——
               导演台以前整块没有它们，于是同一个平台在工作台能勾「Turbo 加速档」「平台自动润色」，
               在这一镜上连控件都不画、提交体里一个字都不发。容器常驻，内容由 paintShotAdv 现画。 */ ''}
          <div class="adv-grid" id="edBoolRows" style="margin-top: var(--sp-8)" hidden></div>
          <div class="adv-grid" id="edTopBools" style="margin-top: var(--sp-8)" hidden></div>
          <div class="adv-grid" id="edShapeFields" style="margin-top: var(--sp-8)" hidden></div>
        </div>
      </div>
      ${window.RawRequest ? RawRequest.liveHTML('dir:shot:' + sh.id) : ''}
    </div>
    <!-- 动作行在 .ed-body 之外（#edCol 钉底的那一块）：表单再长，「生成这一镜」也悬在右栏底部 -->
    <div class="ed-footer">
      <span class="can ${canGen ? '' : 'no'}" id="edFooterCan"${blockWhy ? ` title="${esc(blockWhy)}"` : ''}>${footerCanText(canGen, blockWhy)}</span>
      <span class="est" id="estTxt">估价中…</span>
      <button type="button" class="pri" id="genOne" ${canGen && !genOneBusy ? '' : 'disabled'}${blockWhy ? ` title="${esc(blockWhy)}"` : ''}>${genOneBusy ? '创建中…' : GenOf().genBtnLabel(sh)}</button>
    </div>`;
  /* keep 要罩住**所有改这一块高度的画法**，不只是 innerHTML：模板里那三排声明驱动的容器
     与关键帧高级设置那一块都是空壳（hidden），拼串时还没有内容；公共件还完视口之后才补画的话，
     补画之前内容比进来时矮一截，靠底部的那一档读数被浏览器夹到新上限 —— 夹掉的那一截
     事后补不回来（scrollTop 已经不在那儿了），用户看见「点一下高级设置里的开关，视角跳到顶上」。 */
  Wb.viewport.keep(col, () => {
    col.innerHTML = edHtml;
    /* 三排声明驱动的额外参数（型号布尔 / 顶层开关 / 顶层非布尔字段）：整块编辑器每次重绘都重建 DOM，
       所以不需要工作台那套指纹守卫，但**画法与判据与工作台是同一份**（AdvExtras）。 */
    paintShotAdv(sh, edModelChanged);
    edModelChanged = false;
    /* 摘要里那句「顶层参数」必须在三排**画完之后**再读：模板串拼的时候 #edAdvBody 还是上一镜的那一份，
       在拼串时读 DOM 等于把 A 镜的开关状态写成 B 镜的摘要。 */
    const advSumEl = $('advSum');
    if (advSumEl) advSumEl.textContent = advSumText(sh);
    paintKfAdv(sh, kfModelChanged);
    kfModelChanged = false;
    const kfSumEl = $('kfAdvSum');
    if (kfSumEl) kfSumEl.textContent = kfAdvSumText(sh);
    /* 润色面板与拆分镜问答面板也在这一次重画里拼回来（两边都没在跑时它们把宿主清空）：
       宿主是 `.ed-body` 的直接子块，留着公共件还完视口之后再画，就等于还位时内容比还完之后矮一整个面板。
       先后次序照旧：润色面板先画（它一看自己没有状态就 clear 宿主），拆分镜面板再按 splitUI 抢回宿主。 */
    renderPolishPanel(sh);
    renderSplitPanel();
    /* 高参那一排下拉交给公共件包装（与图片工作台同一套外观）。包装本身把 28px 的原生 select
       换成 32px 的 `.dd-btn`，是**改高度**的画法，所以必须一起圈在 keep 里：
       放在重画之后，公共件还视口时内容比还完之后的矮一截，靠底部的读数照样被夹掉。 */
    if (window.Dropdowns) { Dropdowns.build(col); Dropdowns.sync(col); }
    /* 放在所有子面板、下拉包装画完之后：晚画出来的控件也必须一起置灰。 */
    applyEditorLock(col, takeLocked);
  });
  /* 面板里的素材缩略图（首帧 / 尾帧 / 关键帧 / 参考图）也接公共缓存：图片按原图渐进显示，
     加载完顺手缩一份进缓存，之后任何页面渲染同一份素材都直接命中（见 workbench.js 的 Wb.thumbs） */
  Wb.thumbs.bindAll(col);
  if (window.RawRequest) RawRequest.bind(col);
  /* 右栏画完立刻算一次「将要发出的请求体」：用户还没点生成就能看到实际会发什么。
     算不出来时 RawRequest 那边保持上一份（不显示空 JSON）。 */
  refreshShotPreview(sh);
  /* 「输入模式」那一排芯片接线（整块编辑器每次重绘都重建这一段，所以每次绑一次，不会越攒越多）。 */
  bindModeChips(sh);
  /* 右栏原来这里有一个「从资产库导入」按钮（把素材一次性塞进参考图 / 参考视频），已按要求去掉：
     素材入口在上面的参考图 / 首帧 / 尾帧 / 参考视频 / 参考音频各槽位上（点开就是同一个选择器），
     不再有一个「全塞进去」的第二入口。 */
  refreshEst();   // 每次重渲染刷新费用预估
  // 事件
  const edArEl = $('edAr'); if (edArEl) edArEl.onchange = e => { cfg(sh).ar = e.target.value; renderMid(); scheduleSave('改画幅'); refreshShotPreview(sh); };
  const edResEl = $('edRes'); if (edResEl) edResEl.onchange = e => { cfg(sh).res = e.target.value; scheduleSave('改分辨率'); refreshShotPreview(sh); };
  /* 尺寸档只有这一家声明了才画出来（advSel 判 `k.on`），所以这里同样是「有节点才接线」。 */
  const edSizeEl = $('edSize'); if (edSizeEl) edSizeEl.onchange = e => { cfg(sh).size = e.target.value; scheduleSave('改尺寸'); refreshShotPreview(sh); };
  /* 条数下拉在「这个型号一次只能出一条」时根本不画（与工作台同一判据，见 AdvParams.plan 的 many），
     所以这里不能像以前那样裸用 `$('edDraw').onchange` —— 那是 TypeError。 */
  const edDrawEl = $('edDraw'); if (edDrawEl) edDrawEl.onchange = e => {
    sh.draw = Math.max(1, parseInt(e.target.value, 10) || 1);
    scheduleSave('改条数');
    refreshShotPreview(sh);   // 「将要发出的请求」跟着条数走（面板的意义就是核对）
    renderEditor();      // 让右下角「生成这一镜（N 条）」按钮同步条数
    updateBanner();      // 横幅提示同步
  };
  const edTierEl = $('edTier'); if (edTierEl) edTierEl.onchange = e => { cfg(sh).tier = e.target.value; scheduleSave('改档位'); refreshShotPreview(sh); };
  /* 分辨率 / 比例 / 尺寸改动后要重算报价（edTier、edDraw 上面各自已有 onchange，这里只管这几个） */
  ['edRes', 'edAr', 'edSize'].forEach(id2 => {
    const el2 = col.querySelector('#' + id2);
    if (el2) el2.addEventListener('change', () => { refreshEst(); updateBanner(); });
  });
  // 生成参数卡片：折叠 / 展开 + 摘要跟随参数（外壳在公共层，摘要文本见上面的 advSumText —— 四档 + 三排同源）
  const updateAdvSum = () => {
    const sum = $('advSum');
    if (sum) sum.textContent = advSumText(sh);
  };
  const advHeadEl = $('advHead'), advBoxEl = $('advBox');
  if (advHeadEl && advBoxEl) {
    AdvParams.fold(advHeadEl, advBoxEl, 'sk_dir_adv_closed');
    ['edAr', 'edRes', 'edSize', 'edDraw', 'edTier', 'edModel'].forEach(id2 => {
      const el2 = $('' + id2);
      if (el2) el2.addEventListener('change', updateAdvSum);
    });
    const dr = $('durRange'), dn = $('durNum');
    if (dr) dr.addEventListener('change', updateAdvSum);
    if (dn) dn.addEventListener('change', updateAdvSum);
  }
  $('edModel').onchange = async e => {
    cfg(sh).model = e.target.value;
    /* 用户手选 = 这一型从今往后由用户负责：接续的自动切换不再覆盖它；
       它不支持首帧时由 `chainModelWhy` 明确拦住，不偷偷换回去。 */
    cfg(sh).modelAuto = '';
    edModelChanged = true;                // 换型号那一次，型号布尔那一排按**新声明**的默认值重画
    /* 每次换模型都回源一次能力接口，再按拿到的最新能力纠正参数 —— 上层把模型
       的分辨率 / 时长 / 张数改了、或加了新的输入槽位，界面跟着变，不用改代码。 */
    setStatus('正在读取型号能力…');
    const caps = await refreshCapsForModel((resolvedModel(sh) || {}).provider);
    if (caps) setStatus(caps.source === 'api' ? '✓ 已按上游接口更新型号能力' : '按平台声明展示型号能力');
    /* 参考图跟着新型号的上限走：多的暂存、少的放回（见 fitRefsToModel）。 */
    const fitNote = fitRefsNote(fitRefsToModel(sh));
    if (fitNote) Toast[/暂存/.test(fitNote) ? 'warn' : 'ok'](fitNote, 7000);
    /* 换模型后「这一档在新模型上不存在」的纠正不在这里做：renderEditor 里的 AdvParams.plan
       就是那份回落（这里以前自己写了一遍 resolutions/tiers/aspect_ratios/durations/max_outputs
       的逐项纠正，写法与下拉画出来那一份、发出去那一份是三套 —— 现在同一判据只走 plan 一次）。 */
    renderEditor(); renderMid(); scheduleSave('换型号'); refreshShotPreview(sh);
  };
  const ta = $('edPrompt');
  ta.oninput = () => {
    const d0 = curDraftCand();
    const hadText = !!promptTextOf(sh).trim();
    /* 只写**当前查看那条候选**的目标（takes.js 的 setTakePrompt）：
       每条候选只管自己那份描述（取消画面层之后没有「改基准」这一说）。
       以前这里把 ta.value 同时盖到好几条候选上 —— 改第二条候选的句子
       会连带改掉第一条与整镜基准。界面（字数 / 按钮 / 左栏卡片）见下面那几行。 */
    const c0 = (sh.candidates || [])[projOf().curCand];
    setTakePrompt(sh, c0, ta.value);
    $('pCnt').textContent = ta.value.trim().length + ' 字';
    edPromptTouched = true;                     // 用户开始动手，之后卡住的原因才实时显示在底部
    /* 按钮与底部那一行走公共判据（`syncGenGate` → `shotBlockReason`），不在这里只问「描述非空」：
       以前这里写成 `!!ta.value.trim()`，于是「视频换人」那一档只要敲完描述，
       「生成这一镜」就自己点亮、底部打勾，点下去才拿到平台那句 422。 */
    syncGenGate(sh);
    // 左栏卡片只在「有/无描述」翻转时才需要重画，不必每敲一个字重建整列
    if (!d0 && hadText !== !!ta.value.trim()) renderScenes();
    scheduleSave('改描述');
    mention.sync();                             // @ 引用素材库的候选浮层
    mention.syncBack();                         // @片段 的高亮镜像层
    /* 「将要发出的请求」跟着改：提示词是请求体里最重要的一项，
       用户改一个字就该看见要发出去的正文也变了（去抖在 RawRequest.schedule 里）。 */
    refreshShotPreview(sh);
  };
  /* @ 候选浮层：方向键 / 回车 / Esc、左右移动光标、悬停小卡与镜像层滚动都在公共件里。 */
  mention.bind(ta);
  $('pClear').onclick = () => {
    /* 只清当前查看那条候选的目标（与打字同一条写入口）：
       清的是当前这条候选自己的描述 —— 另一条不会跟着空掉。 */
    const c = (sh.candidates || [])[projOf().curCand];
    setTakePrompt(sh, c, '');
    setPolishUI(null);                                   // 清空提示词同时也收起润色面板
    renderEditor(); renderScenes(); scheduleSave();
  };
  /* 输入框右上角的 `@ 素材`：打开同一份候选浮层（不打字也能挑）；再点一次收起来 */
  const atBtn = $('atBtn');
  if (atBtn) atBtn.onclick = () => {
    if (mention.state && mention.state.anchor === atBtn) mention.hide();
    else mention.open(atBtn);
  };
  /* 「提到素材」那排芯片：点一下把 @名字 写进提示词（插在光标处），走与手打同一条 input 链 */
  col.querySelectorAll('[data-mat]').forEach(b => b.onclick = e => {
    e.preventDefault();
    const ta0 = $('edPrompt');
    if (!ta0) return;
    const caret = insertToken(ta0, '@' + b.dataset.mat, null);
    window.focusQuiet(ta0);
    try { ta0.setSelectionRange(caret, caret); } catch (e2) { /* 光标位置恢复不了（不是可选文本域）不影响这次输入 */ }
    ta0.dispatchEvent(new Event('input'));
  });
  const clampDur = v => Math.max(durMin, Math.min(durMax, Math.round(parseFloat(v) || durMin)));
  /* 拖时长滑块：每变一个档位就发一次报价请求（注册表里有 4 家声明 pricing.type==='quote'，
     请求超时 15 秒），而 `estimateCost` 的 quote 分支只用 QUOTE_INFLIGHT 做**并发**去重、
     finally 里就 delete —— **没有结果缓存**，同一个取值再拖回来照样重新发包。
     型号典型区间 4~12 秒 → 一次完整拖拽最多 9 个不同取值 = 最多 9 次报价。
     这里只把「报价 + 关键帧估价」加防抖；`scheduleSave()` 自己的 500ms 防抖**有语义**
     （撤销栈基线在里面比），绝不能一起防抖掉，所以它照旧逐档调用。 */
  const estSlide = debounce(() => { refreshEst(); refreshKfEst(); }, 200);
  const durRangeEl = $('durRange'), durNumEl = $('durNum');
  if (durRangeEl) durRangeEl.oninput = e => {
    cfg(sh).dur = clampDur(e.target.value);
    if (durNumEl) durNumEl.value = cfg(sh).dur;
    scheduleSave('改时长'); refreshShotPreview(sh); estSlide(); updateBanner();
  };
  if (durRangeEl) durRangeEl.onchange = () => { renderMid(); };   // 松手后同步时间线（重建播放器）
  /* 模型没声明时长范围（hasDur=false）时这两行控件根本不在 DOM 里：
     以前这里裸用 $('durNum').oninput，$('durNum') 是 null → TypeError →
     renderEditor() 从这里中断，后面的「生成这一镜」、素材槽位、润色按钮全都没绑定，右栏瘫痪。 */
  if (durNumEl) durNumEl.oninput = e => {
    cfg(sh).dur = clampDur(e.target.value);
    if (durRangeEl) durRangeEl.value = cfg(sh).dur;
    scheduleSave('改时长'); refreshShotPreview(sh); estSlide(); updateBanner();
  };
  if (durNumEl) durNumEl.onchange = () => { durNumEl.value = cfg(sh).dur; renderMid(); };
  $('polishBtn').onclick = polishPrompt;
  /* 那颗「按描述生成这一镜的画面」是开关：点开这一排选项，选完由「开始规划」发请求。
     跑着的时候它整颗是禁的（busyOn 画进 disabled），所以这里不必再判一次 kfRun。 */
  $('kfGenBtn').onclick = () => { setKfSplitOpen(!kfSplitOpenOf()); renderEditor(); };
  const ksId = window.SplitPlan.ids('dir');
  const ksGet = id => $(id);
  const ksSel = () => window.SplitPlan.read('dir', ksGet);
  const ksCount = $(ksId.count), ksDim = $(ksId.dim), ksCustom = $(ksId.custom), ksGo = $(ksId.go);
  /* 三个控件都不在 DOM 里时（面板收着）一颗都绑不上：以前这里直接 `$('…').onchange =`，
     面板一收就是 null 赋值抛错，renderEditor 从那一行中断、后面的接线全丢。 */
  if (ksCount) ksCount.onchange = () => { kfSplitSet(ksSel()); refreshKfEst(); };
  if (ksDim) ksDim.onchange = () => {
    window.SplitPlan.syncCustom('dir', ksGet, { focus: window.focusQuiet });
    kfSplitSet(ksSel()); refreshKfEst();
  };
  /* 「自定义…」那格打字只落状态、不刷估价：那一句改的是拆法，张数没动，报价还是同一个数。
     重画会把光标甩掉，所以这里连 renderEditor 都不走（面板不折叠、值就在 DOM 里）。 */
  if (ksCustom) ksCustom.oninput = () => { kfSplitSet(ksSel()); };
  if (ksGo) ksGo.onclick = () => generateKeyframes(sh);
  const clrFailed = $('kfClearFailed');
  if (clrFailed) clrFailed.onclick = () => {
    const keep = [];
    (cfg(sh).keyframes || []).forEach(kf => {
      if (kf.status !== 'failed') { keep.push(kf); return; }
      if (kf.assetId) {
        const src = Api.assetSrc(kf.assetId);
        const ri = (cfg(sh).refImages || []).indexOf(src);
        if (ri >= 0) removeRefImage(sh, ri);
      }
    });
    cfg(sh).keyframes = keep;
    renderEditor(); scheduleSave();
    setStatus('<span class="ok">✓ 已清除失败的画面</span>');
  };
  /* 画面高参的四档：控件按型号声明渲染，**可能整块不在 DOM 里**（这个型号什么都没声明）。
     以前这里裸用 `$('kfQuality').onchange` —— 与上面 durNum 踩过的那个坑同一个：
     控件不在就是 null，TypeError 让 renderEditor 从这一行中断，
     「生成这一镜」、素材槽位、润色按钮一个都绑不上。 */
  [['kfQuality', 'q'], ['kfArOf()', 'ar'], ['kfSizeOf()', 'size'], ['kfFormatOf()', 'fmt']].forEach(pair => {
    const el = $(pair[0]);
    if (!el) return;
    el.onchange = () => {
      if (pair[1] === 'q') setKfQ(el.value);
      else if (pair[1] === 'ar') setKfAr(el.value);
      else if (pair[1] === 'size') setKfSize(el.value);
      else setKfFormat(el.value);
      kfParamsSave();
      refreshKfEst();
      const sum = $('kfAdvSum'); if (sum) sum.textContent = kfAdvSumText(sh);
    };
  });
  /* 折叠状态记住（外壳与键的读写都在公共层，与图片台 `studio_adv_closed` 同一份实现）：
     右栏每次切镜头都重建这一块，不记住的话每次都得重新点开一遍才能看到摘要以外的那几档。 */
  const kfAdvHeadEl = $('kfAdvHead'), kfAdvBoxEl = $('kfAdvBox');
  if (kfAdvHeadEl && kfAdvBoxEl) AdvParams.fold(kfAdvHeadEl, kfAdvBoxEl, 'sk_kf_adv_closed');
  $('kfModel').onchange = async () => {
    setKfModelId($('kfModel').value);
    kfModelChanged = true;                              // 型号布尔那一排按**新声明**的默认值重画
    window.LS.set('sk_kf_model', kfModelIdOf());          // 记住选择，换镜头也保持
    setStatus('正在读取型号能力…');
    await refreshCapsForModel((kfModelOf().prov || {}).id);   // 画面模型同样回源一次能力接口
    /* 四档的取值与默认值不在这里再判一次：renderEditor 重建这些下拉时 kfImgParams 会按新模型的
       声明把每个值校正到有效档位（以前这里又抄了一份兜底表，两处各写 'standard'，改一处漏一处）。 */
    renderEditor();                                   // 重建高参（跟随新模型能力）
    setStatus('画面型号已切换：' + (kfModelOf().model?.name || kfModelIdOf()));
  };
  refreshKfEst();

  $('genOne').onclick = async () => {
    if (genOneBusy) return;                              // 提交窗口期再点直接忽略（见 genOneBusy 的注释）
    /* 按钮已由 shotBlockReason 置灰；这里再拦一次，避免旧 DOM / 脚本触发时
       又偷偷开一条空候选的「新候选镜头」（那正是 cfg(sh) 读到 null 的来源）。
       拦下要说一句 —— 以前静默 return，旧节点上的这一下点起来「点了没反应」。 */
    if (takeHasVideo(cfg(sh))) {
      setStatus('当前这条候选已经出过视频（配置已按生成时的取值冻结）。要再生成一版：点候选条上的「＋」新建一条候选');
      return;
    }
    genOneBusy = true;
    const target = cfg(sh);
    try {
      $('genOne').disabled = true; $('genOne').textContent = '创建中…';
      /* 当前这条没出过视频，就在原候选上重试；失败 / 取消也不另开一条。要比对请点「＋ 候选」。 */
      await generateCandidate(target);
      renderAll(); loadCredits();
    } catch (e) {
      setStatus('<span class="err">创建失败：' + e.message + '</span>');
    } finally {
      genOneBusy = false;
      renderEditor();
    }
  };
  /* 接上一镜：勾上时若当前型号接不了首帧，这一下就替用户换成能接的（用户要的就是「自动切过去」）；
     关掉时只清接续，不动型号与已放的显式首帧。 */
  const chainEl = $('chainPrev');
  if (chainEl) chainEl.onchange = () => {
    cfg(sh).linkPrev = chainEl.checked ? 'tail' : '';
    if (cfg(sh).linkPrev) {
      const cur = chainModelList().find(m => m.id === cfg(sh).model);
      if (cur && !cur.first) cfg(sh).model = '';      // 明确接不了 → 允许 ensureChainModel 重挑
      ensureChainModel(sh, cfg(sh));
    } else {
      cfg(sh).modelAuto = '';
    }
    renderEditor(); scheduleSave(); updateBanner();
  };
  // 只给「当前模型支持且已渲染」的槽位绑事件
  col.querySelectorAll('.asset-slot').forEach(slot => {
    /* 接续占位上的两颗按钮（只有 chainSlot 时才会画出来）：
       「现在取帧」把上一镜结尾当场取成显式首帧；「取消接续」只关接续，不碰别的。 */
    slot.querySelectorAll('[data-chain]').forEach(btn => btn.onclick = async e => {
      e.stopPropagation();
      if (btn.dataset.chain === 'off') {
        cfg(sh).linkPrev = '';
        cfg(sh).modelAuto = '';
        renderEditor(); scheduleSave(); updateBanner();
        return;
      }
      btn.disabled = true;
      try {
        setStatus('正在截取上一镜尾帧…');
        const f = await resolveChainFrame(sh);
        cfg(sh).firstFrame = f.src;
        renderEditor(); scheduleSave();
        setStatus('<span class="ok">✓ 已把' + f.from + '作为开头画面</span>');
      } catch (err) {
        btn.disabled = false;
        setStatus('<span class="err">' + err.message + '</span>');
      }
    });
    const k = slot.dataset.slot;
    // 单张画面重试（失败的画面直接再生成一次）
    slot.querySelectorAll('[data-retry]').forEach(btn => btn.onclick = async e => {
      e.stopPropagation();
      const i = +btn.dataset.retry;
      const kf = (cfg(sh).keyframes || [])[i];
      if (!kf) return;
      const pick = kfModelOf();
      if (!pick.prov || !pick.model) { setStatus('<span class="err">没有可用的图片型号</span>'); return; }
      btn.textContent = '…'; btn.disabled = true;
      kf.status = 'generating'; kf.err = null; renderEditor();
      try {
        const prompt = (kf.imgPrompt || (cfg(sh).prompt + '，第 ' + kf.t + ' 秒的关键画面'));
        const notes = [];
        const refs = await kfRefEntries(sh, t => notes.push(t));
        if (notes.length) setStatus('<span class="err">' + esc(notes.join('；')) + '</span>');
        if (kf.deleted || !(cfg(sh).keyframes || []).includes(kf)) return;
        const aid = await genOneImage(pick.prov, pick.model, prompt, kfGenOpts(sh, { inputEntries: refs, at: kf.t, kf }));
        if (kf.deleted || !(cfg(sh).keyframes || []).includes(kf)) return;
        kf.assetId = aid; kf.status = aid ? 'done' : 'failed';
        setStatus('<span class="ok">✓ 画面 ' + (i + 1) + ' 重新生成成功' + (notes.length ? '（' + esc(notes.join('；')) + '）' : '') + '</span>');
      } catch (e2) { kf.status = 'failed'; kf.err = e2.message; setStatus('<span class="err">重试失败：' + e2.message + '</span>'); }
      renderEditor(); scheduleSave();
    });
    slot.querySelectorAll('.x').forEach(x => {
      if (x.hasAttribute('data-retry')) return;   // 重试按钮不参与删除
      x.onclick = e => {
        e.stopPropagation();
        const kk = x.dataset.k, i = x.dataset.i;
        if (kk === 'refImages') removeRefImage(sh, +i);
        else if (kk === 'refVideo') cfg(sh).refVideo = null;
        else if (kk === 'refAudio') cfg(sh).refAudio = null;
        else if (kk === 'firstFrame') cfg(sh).firstFrame = null;
        else if (kk === 'lastFrame') cfg(sh).lastFrame = null;
        else if (kk === 'keyframes') {
          const kf = (cfg(sh).keyframes || [])[+i];
          if (!kf) return;
          if (kf.assetId) {
            const src = Api.assetSrc(kf.assetId);
            const ri = (cfg(sh).refImages || []).indexOf(src);
            if (ri >= 0) removeRefImage(sh, ri);
          }
          kf.deleted = true;
          const list = cfg(sh).keyframes || [];
          const at = list.indexOf(kf);
          if (at >= 0) list.splice(at, 1);
          if (kfRunOf() && (kf.status === 'generating' || kf.status === 'queued')) {
            setStatus('这一张已删除，后面的不再为它生成');
          }
          renderEditor(); scheduleSave();
        }
        renderEditor(); scheduleSave();
      };
    });
    /* 拖文件 / 站内素材进槽：外部文件走 `isExternalFileDrag`，站内卡片走 AssetRef；
       收下之后由 Ref 域按槽位类型走 applyFrameEntry / pickRefMedia（与点击同一条出口）。
       已填素材的格子也收：首帧 / 尾帧 / 参考视频 / 音频是覆盖，参考图是继续加。 */
    const dk = dropKindOf(slot);
    if (dk) {
      const role = SLOT_ROLE[{ refvideo: 'refVideo', refaudio: 'refAudio' }[dk] || dk];
      const takesDrop = e => {
        const dt = e.dataTransfer;
        return !!dt && ((window.AssetRef && window.AssetRef.isRef(dt)) || window.isExternalFileDrag(e));
      };
      const overSlot = e => {
        if (!takesDrop(e)) return;
        e.preventDefault(); e.stopPropagation();
        try { e.dataTransfer.dropEffect = 'copy'; } catch (err) { /* 设不上就按引擎默认效果走 */ }
        if (!takeLocked && !ic.blockedRoles.has(role)) slot.classList.add('drop-on');
      };
      slot.addEventListener('dragenter', overSlot);
      slot.addEventListener('dragover', overSlot);
      slot.addEventListener('dragleave', e => {
        if (!e.relatedTarget || !slot.contains(e.relatedTarget)) slot.classList.remove('drop-on');
      });
      slot.addEventListener('drop', async e => {
        slot.classList.remove('drop-on');
        if (!takesDrop(e)) return;
        e.preventDefault(); e.stopPropagation();
        if (takeLocked) { setStatus('当前这条候选已经出过视频，配置已冻结；要改先新建一条候选'); return; }
        if (ic.blockedRoles.has(role)) { flashConflict(cNote || '该素材与已选素材互斥，不能同时使用'); return; }
        const dt = e.dataTransfer;
        const ref = window.AssetRef ? window.AssetRef.read(dt) : null;
        if (ref) {
          if (!ref.src && ref.assetId) {
            ref.src = Api.assetSrc(ref.assetId);
            ref.dl = ref.dl || Api.assetDl(ref.assetId);
          }
          await dropSlotItem(sh, dk, ref);
          return;
        }
        const files = [...((dt && dt.files) || [])];
        if (!files.length) return;
        for (const f of (dk === 'ref' ? files : files.slice(0, 1))) {
          await dropSlotItem(sh, dk, { file: f, name: f.name });
        }
      });
    }
    if (!k) {
      /* 已填素材的瓦片没有 data-slot（首帧 / 尾帧 / 画面 / 参考图）：本体点击 = 灯箱看图，删除走 ×。 */
      const v = slot.dataset.view;
      if (v) slot.onclick = e => { if (e.target.closest('.x')) return; viewShotMedia(sh, v); };
      return;
    }
    /* 空格子是 div，不是表单控件：disabled 拦不住它，手动挡住「加素材」这一条路。
       已填素材的看图入口在上面 return 之前绑好，锁住后仍能点开看。 */
    if (takeLocked) { slot.onclick = () => {}; return; }
    // 与已选素材互斥的槽位：点不开选择器（先清空另一组才能加），小 × 仍可删除已放的素材
    // data-slot 是 HTML 属性（全小写），SLOT_ROLE 的键跟 canAddSlot 调用方一致（驼峰）；
    // 以前这里直接拿 dataset 的原值查表，参考视频/参考音频永远查不到 role → 互斥根本拦不住。
    const slotKey = { refvideo: 'refVideo', refaudio: 'refAudio' }[k] || k;
    if (ic.blockedRoles.has(SLOT_ROLE[slotKey])) {
      slot.onclick = () => flashConflict(cNote || '该素材与已选素材互斥，不能同时使用');
      return;
    }
    // 所有槽位都只走同一份选择器（本地文件在它顶部的「本地上传」档位里）；
    // 已放好首帧 / 尾帧的那格本体留给「看灯箱」，换一张先 × 再选。
    if (k === 'first' || k === 'last' || k === 'ref') {
      const filled = (k === 'first' && cfg(sh).firstFrame) || (k === 'last' && cfg(sh).lastFrame);
      slot.onclick = e => {
        if (filled && !e.target.closest('.x')) { viewShotMedia(sh, k); return; }
        openPickDlg(sh, k);
      };
    }
    else slot.onclick = () => pickRefMedia(sh, k);
  });
}

/* 一家能力落定就补画一次右栏（300ms 去抖，把同时落定的几家合成一遍）：
   「将要发出」那一栏不再等所有在用的平台都回来 —— 上游慢的那一家只拖自己那栏。
   兜底的 `.then` 照留：能力全落定后再补最后一遍。
   挂在作用域岛的 winProxy 上（经 index.js 的 add() 转发到真 window）：
   切走后 active 闸不响，离屏的导演台不为后台事件重画。 */
function installCapRepaint() {
  let capReadyT = 0;
  window.addEventListener('wb:cap-ready', () => {
    if (!wsLoadedOf()) return;
    clearTimeout(capReadyT);
    /* 走 renderSoft（['edit']）：正在右栏打字时先不重建（重建会把输入框换掉、
       焦点与光标全丢 —— renderSoft 那道闸就是为这一条立的），失焦再补。
       以前直接调 renderEditor，绕过了那道闸。 */
    capReadyT = setTimeout(() => { try { renderSoft(['edit']); } catch { /* 补画抛错不打断别的 */ } }, 300);
  });
  Capabilities.load(REGOf()).then(() => { try { renderSoft(['edit']); } catch { /* 首屏重画抛错不打断后面的恢复流程 */ } }).catch(() => {});
}
return { footerCanText, syncGenGate, renderEditor, installCapRepaint };
}
