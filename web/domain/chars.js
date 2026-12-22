/* ============================================================================
   chars.js —— 素材库（公共模块，全站唯一实现）
   ----------------------------------------------------------------------------
   一条素材 = 一个角色 / 一个场景 / 一件道具：预览图、描述、声音、角色资产，跨页面复用
   （导演台的参考图候选、素材库页、AI 助手的查询都读这一份）。

   2026-10 之前本模块叫 drama.js、挂 window.Drama，是「拍短剧」页的后端。
   拍短剧页删除后，拆剧本 / 字幕轨 / 拍摄循环 / 成片渲染 / 剧集增删改那一整套
   （Subs / Shots / 剧集存储 / 成片 EDL）已整块删除，模块改名并收窄成素材库的后端。
   留下的都是**幸存页面仍在调用**的：出图（drawPreview / drawCharAsset）、
   配音（autoVoice / voiceCands / cloneFromCands）与角色卡公共标记（Cast）。

     Chars.lib    素材库：类型 / 预览图 / 描述 / 分组 / 读写与新建表单
     Chars.cast   角色卡上「声音 / 资产」那几块（只产标记，点击动作由页面自己绑）
     Chars.pipe   出图与配音两条流水线（拆剧本与拍摄已删）

   2026-10 由 `drama_chars` 改名成 `char_lib`：拍短剧页删掉之后 drama_ 前缀名不副实。
   旧名到新名的搬运由 `ui.js` 的 `migrateRenamedKeys()` 一次性做完（连 `.data/` 里那份镜像一起）。
   ========================================================================== */
/* 实现按域拆在 web/domain/chars/（base 键与设置 / kinds 类型与库读写 / lib Lib 接口 /
   draw 出图 / voice 配音型号与参考音频 / synth 定声音与合成 / cast 资产与角色卡 /
   rename 改名刷引用），本文件只装配 Chars 门面：对外接口、键序与加载契约
   （脚本 load 完 Chars 即完整）不变，调用方零改动。跨域件经 S 传递，
   装配顺序即原文件顺序，后建域的晚绑引用走 S 现取。
   本文件是 ESM：静态 import 域文件，routes.js 的补载器按 module 挂载，
   域文件字节由路由表 chunk / boot-assistant 预取（modulepreload 只取字节不执行）。 */
import { createCharsBase } from './chars/base.js';
import { createCharsKinds } from './chars/kinds.js';
import { createCharsLib } from './chars/lib.js';
import { createCharsDraw } from './chars/draw.js';
import { createCharsVoice } from './chars/voice.js';
import { createCharsSynth } from './chars/synth.js';
import { createCharsCast } from './chars/cast.js';
import { createCharsRename } from './chars/rename.js';

const S = {};
const putChars = o => Object.defineProperties(S, Object.getOwnPropertyDescriptors(o));
putChars(createCharsBase(S));
putChars(createCharsKinds(S));
putChars(createCharsLib(S));
putChars(createCharsDraw(S));
putChars(createCharsVoice(S));
putChars(createCharsSynth(S));
putChars(createCharsCast(S));
putChars(createCharsRename(S));
const { SET, setting, candN, voiceN, candCount, previewCap, FACE_CAP, uid, esc, LIB_KINDS, libKindOf, libKindZh, voiceOnlyOf, isPropItem, isSceneItem, picOf, refPicOf, setPic, descOf, newChar, newScene, newProp, Lib, drawPreview, drawCharAsset, modelSelectHTML, pickProvModel, runPool, provModels, voices, ttsWays, ttsOf, ttsWayOfChosen, voiceMode, setVoiceWay, assignVoices, autoVoice, cloneFromCands, voiceCands, cloneFromLibEntry, libVoiceEntries, refAudioMiss, voicePrefillOf, voicePlanOf, saveVoiceNote, saveRefAudio, clearRefAudio, ASSET_KINDS, SCENE_ASSET_KINDS, assetLabel, assetTplsOf, assetName, assetsOf, assetsSave, assetsOfTpl, assetById, addAsset, removeAsset, setAssetName, dropFaceCand, setAssetProps, mergeAssetLists, isVoiced, timeOptsHTML, WAVE, assetNames, voiceName, voiceChips, voiceBoxHTML, voiceRowHTML, voiceTag, refAudioRule, voiceReady, preview, playAsset, wayLabel, voiceWaySeg, waitHTML, picCandsHTML, voiceCandsHTML, toEpisodeChar, renameShotRefs } = S;

window.Chars = {
    /* ---- 设置项：设置页照 SET 这张表渲染控件，页面读 setting / candN / candCount ---- */
    SET, setting, candN, voiceN, candCount, previewCap,
    /* 一份素材身上最多留几张候选图：页面在「认领切页前没等完的出图」时要把新图并进 faces，
       上限必须与 drawPreview 用的**同一个数**，所以把它导出去（页面别自己写一个 8）。 */
    FACE_CAP,
    uid, esc,
    /* ---- 素材库的「类型 / 预览图 / 描述」三件套：字段名只在这几个函数里换（库 face/look ↔ 剧侧 img/desc），
       页面自己判 kind === 'scene' 就会和数据层走岔。 ---- */
    LIB_KINDS, libKindOf, libKindZh, voiceOnlyOf, isPropItem, isSceneItem, picOf, refPicOf, setPic, descOf,
    newChar, newScene, newProp,
    Lib,
    /* ---- 出图与配音两条流水线。拆剧本 / 拍摄 / 成片那一族 2026-10 随拍短剧页一并删除 ---- */
    Pipe: { drawPreview, drawCharAsset, modelSelectHTML, pickProvModel, runPool,
      /* 语音那三档（哪家在用 / 有哪些可选音色 / 这一家能怎么定声音）的判据在这里，不在页面里：
         导演台剪辑的声音轨要画同一套下拉，若它自己读 `model.options.voices`，
         「型号声明 → 平台级兜底」那个顺序就会有两份、漂开只是时间问题。 */
      provModels, voices, ttsWays, ttsOf,
      /* 「选中型号 → 这一句按哪种方式定音色」的判据（含「请求体放得不下」那句原因），
         导出去给导演台声音栏用 —— 页面自己按平台排优先级就会和工作台两套说法。 */
      ttsWayOfChosen,
      voiceMode, setVoiceWay, assignVoices, autoVoice, cloneFromCands, voiceCands,
      /* 「拿素材库里另一位的参考音频来克隆」：与 cloneFromCands 同一落点，只是源换了。 */
      cloneFromLibEntry,
      /* 「素材库里有哪几位能拿来定声音」那份名单（统一选择器第四个来源读它）：
         库里那一列叫什么只有这一层知道，页面与选择器都不认字段名。 */
      libVoiceEntries, refAudioMiss, voicePrefillOf, voicePlanOf,
      /* 把一段音色描述写回素材库那一位（导演台声音栏「存回素材库」）。 */
      saveVoiceNote,
      saveRefAudio, clearRefAudio },
    /* ---- 角色卡上「声音 / 资产」那几块。素材库页与导演台共用一份，
       这一层**只产字符串**：点击动作仍由页面自己绑（data-act 的名字两边一致），
       因为「画完之后要不要写进哪一处」是页面自己的事。 ---- */
    Cast: { ASSET_KINDS, SCENE_ASSET_KINDS, assetLabel, assetTplsOf, assetName,
      /* 角色资产的读写**只有这一套**（`assets` 是扁平列表：任意种类、不限张数、
         每张一个名字 + 一组关联道具）。页面不要再写 `c.assets[kind]` —— 那是旧字典形状的读法，
         在列表形状下恒为 undefined，表现是「界面永远显示没有资产」。 */
      assetsOf, assetsSave, assetsOfTpl, assetById, addAsset, removeAsset, setAssetName, dropFaceCand,
      setAssetProps, mergeAssetLists,
      isVoiced, timeOptsHTML, WAVE, assetNames, voiceName, voiceChips, voiceBoxHTML, voiceRowHTML, voiceTag, refAudioRule, voiceReady, preview, playAsset, wayLabel, voiceWaySeg,
      /* 候选那一排的公共标记（样式在 ui.css 的 .ui-cands / .ui-wait）：
         页面只提供「绑哪个动作」和「这一格正在出第几张」，不要再各写一套占位与格子。 */
      waitHTML, picCandsHTML, voiceCandsHTML },
    /* 库里那一条 → 剧侧角色对象。**唯一一份**：素材库页「新建时就让 AI 定音色」走它 ——
       `assignVoices` 要的是「一集的角色」，而那一集是现搭的壳，
       壳里那一位必须是这条素材按同一套映射转出来的对象，否则两边字段对不上
       （voiceMode / refAudio 这些只在转的时候拷）。页面不要自己拼那一个壳里的字段。 */
    toEpisodeChar,
    /* 素材改名 → 工程里 @旧名 与 refMeta.label 刷成新名（唯一改写规则；落盘归调用方）。 */
    renameShotRefs,
};
