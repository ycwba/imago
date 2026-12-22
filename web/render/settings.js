/* 生成文件：由 tools/precompile-vue.cjs 从 tools/vue-templates/settings.html 编译，别手改。 */
import { createCommentVNode as _createCommentVNode, createElementVNode as _createElementVNode, openBlock as _openBlock, createElementBlock as _createElementBlock, vModelText as _vModelText, withDirectives as _withDirectives, toDisplayString as _toDisplayString, normalizeClass as _normalizeClass, createTextVNode as _createTextVNode, renderList as _renderList, Fragment as _Fragment, vModelSelect as _vModelSelect, vModelCheckbox as _vModelCheckbox, vShow as _vShow, withKeys as _withKeys, vModelDynamic as _vModelDynamic, createStaticVNode as _createStaticVNode } from "../../vue.runtime.esm-browser.prod.js"

const _hoisted_1 = {
class: "page-main settings-page page-shell",
ref: "rootEl"
}
const _hoisted_2 = { class: "set-rail" }
const _hoisted_3 = { class: "set-rail-top" }
const _hoisted_4 = { class: "ui-search" }
const _hoisted_5 = ["onUpdate:modelValue", "onInput", "onKeydown"]
const _hoisted_6 = ["hidden", "onClick"]
const _hoisted_7 = {
class: "set-rail-scroll",
ref: "setRailEl"
}
const _hoisted_8 = { class: "set-rail-foot" }
const _hoisted_9 = { class: "set-doc" }
const _hoisted_10 = {
class: "set-doc-scroll",
ref: "setDocEl"
}
const _hoisted_11 = {
key: 0,
class: "card card-surface"
}
const _hoisted_12 = { class: "ui-note err" }
const _hoisted_13 = ["onClick"]
const _hoisted_14 = {
class: "set-group",
"data-group": "keys"
}
const _hoisted_15 = {
class: "card card-surface",
"data-nav": "providers"
}
const _hoisted_16 = { class: "card-h" }
const _hoisted_17 = ["innerHTML"]
const _hoisted_18 = {
class: "acct-tools",
ref: "acctToolsEl"
}
const _hoisted_19 = {
class: "acct-grid",
ref: "provListEl"
}
const _hoisted_20 = {
class: "acct-err",
ref: "provErrEl"
}
const _hoisted_21 = {
class: "acct-park",
hidden: "",
ref: "acctParkEl"
}
const _hoisted_22 = {
class: "incard",
id: "asrCard",
ref: "asrFormEl"
}
const _hoisted_23 = { class: "hint sm" }
const _hoisted_24 = {
key: 0,
class: "hint sm"
}
const _hoisted_25 = { class: "krow thin" }
const _hoisted_26 = ["onUpdate:modelValue", "onChange"]
const _hoisted_27 = ["value"]
const _hoisted_28 = { class: "krow thin" }
const _hoisted_29 = ["onUpdate:modelValue", "placeholder"]
const _hoisted_30 = { class: "krow thin" }
const _hoisted_31 = ["onUpdate:modelValue"]
const _hoisted_32 = { class: "krow thin" }
const _hoisted_33 = ["onUpdate:modelValue", "placeholder"]
const _hoisted_34 = ["disabled", "onClick"]
const _hoisted_35 = { class: "krow tight" }
const _hoisted_36 = ["disabled", "onClick"]
const _hoisted_37 = ["disabled", "onClick"]
const _hoisted_38 = {
key: 1,
class: "search-read"
}
const _hoisted_39 = {
class: "incard",
id: "asrLocalCard",
ref: "asrLocalFormEl"
}
const _hoisted_40 = { class: "krow thin" }
const _hoisted_41 = ["onUpdate:modelValue", "onChange"]
const _hoisted_42 = { class: "krow thin" }
const _hoisted_43 = ["onUpdate:modelValue"]
const _hoisted_44 = { class: "krow thin" }
const _hoisted_45 = { class: "sub-line" }
const _hoisted_46 = ["disabled", "onClick"]
const _hoisted_47 = { class: "krow thin" }
const _hoisted_48 = { class: "sub-line" }
const _hoisted_49 = { class: "krow tight" }
const _hoisted_50 = ["onClick"]
const _hoisted_51 = {
key: 0,
class: "search-read"
}
const _hoisted_52 = {
key: 1,
class: "hint sm"
}
const _hoisted_53 = {
class: "incard",
id: "searchCard",
ref: "searchFormEl"
}
const _hoisted_54 = { class: "krow thin" }
const _hoisted_55 = {
class: "crow",
style: {"flex":"1"}
}
const _hoisted_56 = ["onUpdate:modelValue"]
const _hoisted_57 = { class: "hint sm" }
const _hoisted_58 = { class: "krow thin" }
const _hoisted_59 = ["onUpdate:modelValue", "onChange"]
const _hoisted_60 = ["value"]
const _hoisted_61 = ["onUpdate:modelValue"]
const _hoisted_62 = { class: "krow thin" }
const _hoisted_63 = ["onUpdate:modelValue"]
const _hoisted_64 = { class: "hint sm" }
const _hoisted_65 = { class: "krow thin" }
const _hoisted_66 = ["onUpdate:modelValue"]
const _hoisted_67 = { class: "krow thin" }
const _hoisted_68 = ["onUpdate:modelValue"]
const _hoisted_69 = { class: "krow thin" }
const _hoisted_70 = ["onUpdate:modelValue", "onInput", "placeholder"]
const _hoisted_71 = ["disabled", "onClick"]
const _hoisted_72 = { class: "krow tight" }
const _hoisted_73 = ["disabled", "onClick"]
const _hoisted_74 = ["onUpdate:modelValue", "onKeydown"]
const _hoisted_75 = ["disabled", "onClick"]
const _hoisted_76 = {
key: 0,
class: "search-hits"
}
const _hoisted_77 = ["href"]
const _hoisted_78 = { class: "search-dom" }
const _hoisted_79 = { class: "search-snip" }
const _hoisted_80 = ["onClick"]
const _hoisted_81 = {
key: 1,
class: "search-read"
}
const _hoisted_82 = {
key: 2,
class: "search-read"
}
const _hoisted_83 = ["onClick"]
const _hoisted_84 = ["hidden"]
const _hoisted_85 = { class: "krow thin" }
const _hoisted_86 = ["onUpdate:modelValue", "placeholder"]
const _hoisted_87 = { class: "krow thin" }
const _hoisted_88 = ["onUpdate:modelValue"]
const _hoisted_89 = { class: "krow thin" }
const _hoisted_90 = ["type", "onUpdate:modelValue"]
const _hoisted_91 = { class: "acts" }
const _hoisted_92 = ["title", "onClick"]
const _hoisted_93 = ["innerHTML"]
const _hoisted_94 = {
class: "krow thin",
style: {"align-items":"flex-start"}
}
const _hoisted_95 = {
class: "cappick",
ref: "cusCapEl"
}
const _hoisted_96 = {
class: "cus-caps",
ref: "cusCapsBoxEl"
}
const _hoisted_97 = { class: "cus-acts" }
const _hoisted_98 = ["onClick"]
const _hoisted_99 = ["onClick"]
const _hoisted_100 = { class: "hint sm" }
const _hoisted_101 = {
key: 0,
class: "krow thin",
style: {"align-items":"flex-start"}
}
const _hoisted_102 = { class: "cus-mine" }
const _hoisted_103 = { class: "hint sm" }
const _hoisted_104 = { class: "t" }
const _hoisted_105 = { class: "hint sm" }
const _hoisted_106 = ["onClick"]
const _hoisted_107 = ["onClick"]
const _hoisted_108 = {
class: "set-group",
"data-group": "ui"
}
const _hoisted_109 = {
class: "card card-surface",
"data-nav": "network"
}
const _hoisted_110 = { class: "card-h" }
const _hoisted_111 = ["innerHTML"]
const _hoisted_112 = {
class: "kcols",
ref: "netBoxEl"
}
const _hoisted_113 = {
class: "card card-surface",
"data-nav": "paging"
}
const _hoisted_114 = { class: "card-h" }
const _hoisted_115 = ["innerHTML"]
const _hoisted_116 = {
class: "kcols",
ref: "pageBoxEl"
}
const _hoisted_117 = {
class: "card card-surface",
"data-nav": "appearance"
}
const _hoisted_118 = { class: "card-h" }
const _hoisted_119 = ["innerHTML"]
const _hoisted_120 = {
class: "kcols",
ref: "uiPrefsBoxEl"
}
const _hoisted_121 = {
class: "set-group",
"data-group": "gen"
}
const _hoisted_122 = {
class: "card card-surface",
"data-nav": "storage"
}
const _hoisted_123 = { class: "card-h" }
const _hoisted_124 = ["innerHTML"]
const _hoisted_125 = {
class: "kcols",
ref: "storePrefsBoxEl"
}
const _hoisted_126 = {
class: "kcols",
ref: "storeRowsEl"
}
const _hoisted_127 = {
class: "card card-surface",
"data-nav": "chars"
}
const _hoisted_128 = { class: "card-h" }
const _hoisted_129 = ["innerHTML"]
const _hoisted_130 = {
class: "kcols",
ref: "charsBoxEl"
}
const _hoisted_131 = {
class: "card card-surface",
"data-nav": "assistant"
}
const _hoisted_132 = { class: "card-h" }
const _hoisted_133 = ["innerHTML"]
const _hoisted_134 = {
class: "kcols",
ref: "assistantBoxEl"
}
const _hoisted_135 = {
class: "card card-surface",
"data-nav": "polish"
}
const _hoisted_136 = { class: "card-h" }
const _hoisted_137 = ["innerHTML"]
const _hoisted_138 = { class: "polish-block" }
const _hoisted_139 = {
class: "kcols",
ref: "polishBoxEl"
}
const _hoisted_140 = {
class: "card card-surface",
"data-nav": "skill",
id: "skillCard"
}
const _hoisted_141 = { class: "card-h" }
const _hoisted_142 = ["innerHTML"]
const _hoisted_143 = { class: "sk-scenes" }
const _hoisted_144 = { class: "sk-rail" }
const _hoisted_145 = { class: "sk-rail-top" }
const _hoisted_146 = { class: "ui-search sk-search-wrap" }
const _hoisted_147 = ["value", "onInput"]
const _hoisted_148 = ["disabled", "onClick"]
const _hoisted_149 = { class: "sk-groups" }
const _hoisted_150 = { class: "sk-rg-h" }
const _hoisted_151 = { class: "sk-rg-n" }
const _hoisted_152 = { class: "sk-rg-c" }
const _hoisted_153 = ["data-scene", "onClick"]
const _hoisted_154 = { class: "sk-s-l" }
const _hoisted_155 = { class: "sk-s-r" }
const _hoisted_156 = {
key: 0,
class: "empty sm"
}
const _hoisted_157 = { class: "sk-detail" }
const _hoisted_158 = { class: "sk-d-head" }
const _hoisted_159 = { class: "sk-d-l" }
const _hoisted_160 = { class: "sk-d-title" }
const _hoisted_161 = { class: "sk-meta" }
const _hoisted_162 = { class: "sk-code" }
const _hoisted_163 = {
key: 0,
class: "ui-tag is-ok"
}
const _hoisted_164 = { class: "sk-cnt" }
const _hoisted_165 = { class: "sk-acts" }
const _hoisted_166 = ["disabled", "onClick"]
const _hoisted_167 = { class: "sk-sec" }
const _hoisted_168 = {
key: 0,
class: "sk-vlist"
}
const _hoisted_169 = { class: "sk-vk" }
const _hoisted_170 = { class: "sk-vfrom" }
const _hoisted_171 = { class: "sk-vdesc" }
const _hoisted_172 = {
key: 1,
class: "sk-vempty"
}
const _hoisted_173 = {
key: 2,
class: "sk-warn"
}
const _hoisted_174 = { class: "sk-sec" }
const _hoisted_175 = {
key: 0,
class: "sk-vempty"
}
const _hoisted_176 = ["data-skill-id"]
const _hoisted_177 = { class: "sk-i-main" }
const _hoisted_178 = { class: "sk-line1" }
const _hoisted_179 = { class: "sk-name" }
const _hoisted_180 = { class: "sk-id" }
const _hoisted_181 = { class: "sk-desc" }
const _hoisted_182 = { class: "sk-tags" }
const _hoisted_183 = {
key: 0,
class: "ui-tag is-acc"
}
const _hoisted_184 = { class: "ui-tag" }
const _hoisted_185 = { class: "sk-acts" }
const _hoisted_186 = ["data-skill-id", "disabled", "title", "onClick"]
const _hoisted_187 = ["data-skill-id", "disabled", "onClick"]
const _hoisted_188 = ["disabled", "onClick"]
const _hoisted_189 = ["data-skill-id", "disabled", "onClick"]
const _hoisted_190 = ["data-skill-id", "onClick"]
const _hoisted_191 = {
key: 0,
class: "sk-open"
}
const _hoisted_192 = {
key: 0,
class: "sk-files"
}
const _hoisted_193 = ["onClick"]
const _hoisted_194 = { class: "sk-fpath" }
const _hoisted_195 = { class: "sk-sz" }
const _hoisted_196 = { class: "sk-prev" }
const _hoisted_197 = { class: "sk-prev-bar" }
const _hoisted_198 = { class: "sk-fname" }
const _hoisted_199 = { class: "hint" }
const _hoisted_200 = { class: "sk-d-head" }
const _hoisted_201 = { class: "sk-acts" }
const _hoisted_202 = ["onClick"]
const _hoisted_203 = ["disabled", "onClick"]
const _hoisted_204 = { class: "sk-sec" }
const _hoisted_205 = { class: "sk-filters" }
const _hoisted_206 = {
class: "chips",
ref: "skillChipsEl"
}
const _hoisted_207 = { class: "ui-search sk-search-wrap" }
const _hoisted_208 = ["value", "onInput"]
const _hoisted_209 = { class: "sk-cnt" }
const _hoisted_210 = { class: "sk-alllist" }
const _hoisted_211 = ["data-skill-id"]
const _hoisted_212 = { class: "sk-i-main" }
const _hoisted_213 = { class: "sk-line1" }
const _hoisted_214 = { class: "sk-name" }
const _hoisted_215 = { class: "sk-id" }
const _hoisted_216 = { class: "sk-desc" }
const _hoisted_217 = { class: "sk-tags" }
const _hoisted_218 = { class: "ui-tag mono" }
const _hoisted_219 = { class: "ui-tag" }
const _hoisted_220 = { class: "sk-acts" }
const _hoisted_221 = ["data-skill-id", "disabled", "title", "onClick"]
const _hoisted_222 = {
key: 0,
class: "empty sm"
}
const _hoisted_223 = { class: "sk-d-head" }
const _hoisted_224 = { class: "sk-d-l" }
const _hoisted_225 = { class: "sk-d-title" }
const _hoisted_226 = { class: "sk-meta" }
const _hoisted_227 = { class: "sk-code" }
const _hoisted_228 = { class: "sk-acts" }
const _hoisted_229 = ["onClick"]
const _hoisted_230 = ["disabled", "onClick"]
const _hoisted_231 = { class: "sk-sec" }
const _hoisted_232 = { class: "sk-form" }
const _hoisted_233 = { class: "sk-field" }
const _hoisted_234 = ["onUpdate:modelValue", "disabled"]
const _hoisted_235 = { class: "sk-field" }
const _hoisted_236 = ["onUpdate:modelValue"]
const _hoisted_237 = { class: "sk-field" }
const _hoisted_238 = ["onUpdate:modelValue"]
const _hoisted_239 = { class: "sk-field" }
const _hoisted_240 = ["onUpdate:modelValue"]
const _hoisted_241 = { class: "sk-field" }
const _hoisted_242 = { class: "sk-pages" }
const _hoisted_243 = ["value", "onUpdate:modelValue"]
const _hoisted_244 = { class: "sk-field" }
const _hoisted_245 = ["onUpdate:modelValue"]
const _hoisted_246 = ["onChange"]
const _hoisted_247 = {
class: "set-group",
"data-group": "data"
}
const _hoisted_248 = {
class: "card card-surface",
"data-nav": "backup"
}
const _hoisted_249 = { class: "card-h" }
const _hoisted_250 = ["innerHTML"]
const _hoisted_251 = { class: "kcols" }
const _hoisted_252 = { class: "krow" }
const _hoisted_253 = { class: "kicon" }
const _hoisted_254 = ["innerHTML"]
const _hoisted_255 = { class: "dir-name" }
const _hoisted_256 = ["disabled", "onClick"]
const _hoisted_257 = { class: "krow" }
const _hoisted_258 = { class: "kicon" }
const _hoisted_259 = ["innerHTML"]
const _hoisted_260 = ["title"]
const _hoisted_261 = ["disabled", "onClick"]
const _hoisted_262 = ["onClick"]
const _hoisted_263 = { class: "krow" }
const _hoisted_264 = { class: "kicon" }
const _hoisted_265 = ["innerHTML"]
const _hoisted_266 = { class: "dir-name" }
const _hoisted_267 = ["onClick"]
const _hoisted_268 = { class: "krow tight" }
const _hoisted_269 = ["disabled", "onClick"]
const _hoisted_270 = ["disabled", "onClick"]
const _hoisted_271 = ["disabled", "onClick"]
const _hoisted_272 = ["disabled", "onClick"]
const _hoisted_273 = ["onChange"]
const _hoisted_274 = { class: "krow tight" }
const _hoisted_275 = ["disabled", "onClick"]
const _hoisted_276 = ["disabled", "onClick"]
const _hoisted_277 = { ref: "backupListEl" }
const _hoisted_278 = { class: "krow tight" }
const _hoisted_279 = ["onClick"]
const _hoisted_280 = ["onClick"]
const _hoisted_281 = ["onClick"]
const _hoisted_282 = ["onChange"]
const _hoisted_283 = {
class: "card card-surface",
"data-nav": "prompts"
}
const _hoisted_284 = { class: "krow" }
const _hoisted_285 = { class: "kicon" }
const _hoisted_286 = ["innerHTML"]
const _hoisted_287 = ["title"]
const _hoisted_288 = { style: {"flex":"0 0 auto"} }
const _hoisted_289 = { class: "krow tight" }
const _hoisted_290 = ["disabled", "onClick"]
const _hoisted_291 = ["onClick"]
const _hoisted_292 = {
ref: "promptRecentEl",
class: "prompt-recent"
}
const _hoisted_293 = {
class: "set-group foldable",
"data-group": "maint",
"data-fold-key": "set_fold_maint"
}
const _hoisted_294 = { class: "fold-body" }
const _hoisted_295 = {
class: "card card-surface",
"data-nav": "env"
}
const _hoisted_296 = { class: "card-h" }
const _hoisted_297 = ["innerHTML"]
const _hoisted_298 = { ref: "sysRowsEl" }
const _hoisted_299 = { class: "krow tight" }
const _hoisted_300 = ["disabled", "onClick"]
const _hoisted_301 = ["disabled", "onClick", "title"]
const _hoisted_302 = { class: "hint sm" }
const _hoisted_303 = { class: "krow tight" }
const _hoisted_304 = ["disabled", "onClick"]
const _hoisted_305 = {
class: "card card-surface",
"data-nav": "update"
}
const _hoisted_306 = { class: "card-h" }
const _hoisted_307 = ["innerHTML"]
const _hoisted_308 = { ref: "updRowsEl" }
const _hoisted_309 = { class: "krow tight" }
const _hoisted_310 = ["disabled", "onClick"]
const _hoisted_311 = { class: "hint sm" }
const _hoisted_312 = {
class: "card card-surface",
"data-nav": "disk"
}
const _hoisted_313 = { class: "card-h" }
const _hoisted_314 = ["innerHTML"]
const _hoisted_315 = { ref: "usageRowsEl" }
const _hoisted_316 = { class: "krow tight" }
const _hoisted_317 = ["disabled", "onClick"]
const _hoisted_318 = ["disabled", "onClick", "title"]
const _hoisted_319 = { ref: "usageGoSlotEl" }
const _hoisted_320 = { class: "hint sm" }
const _hoisted_321 = {
class: "card card-surface",
"data-nav": "cache"
}
const _hoisted_322 = { class: "card-h" }
const _hoisted_323 = ["innerHTML"]
const _hoisted_324 = { class: "kcols" }
const _hoisted_325 = { class: "krow tight" }
const _hoisted_326 = ["disabled", "onClick"]
const _hoisted_327 = { class: "krow tight" }
const _hoisted_328 = ["disabled", "onClick"]
const _hoisted_329 = { class: "krow tight" }
const _hoisted_330 = ["disabled", "onClick"]
const _hoisted_331 = { class: "krow tight" }
const _hoisted_332 = ["disabled", "onClick"]
const _hoisted_333 = { ref: "histBoxEl" }
const _hoisted_334 = {
class: "hint sm cache-line",
id: "cacheUsage"
}
const _hoisted_335 = { class: "set-status" }
const _hoisted_336 = { class: "set-pos" }

export function render(_ctx, _cache) {
return (_openBlock(), _createElementBlock("div", _hoisted_1, [
_createCommentVNode(" 统一页头（全站唯一一份 .phead）：以前标题在右栏那条连续文档的最上面，\n           往下一滚名字就没了。现在提到通栏顶部钉住；左边的目录轨与右边的文档各滚各的。 "),
_cache[86] || (_cache[86] = _createStaticVNode("<header class=\"phead\"><div class=\"phead-id\"><h1 class=\"phead-h1\">设置</h1><span class=\"phead-sub\"></span></div><div class=\"phead-acts\"></div></header>", 1)),
_createCommentVNode(" 左：目录轨（索引，不是另一套页面）。\n           点哪一行 → 右栏平滑滚到那一栏；右栏滚到哪一栏 → 轨上那一行亮起来。\n           轨上只放栏目标题，不摆当前值（值在右边那张卡里看）。 "),
_createElementVNode("aside", _hoisted_2, [
_cache[2] || (_cache[2] = _createElementVNode("div", { class: "set-rail-h" }, "目录", -1 /* CACHED */)),
_createElementVNode("div", _hoisted_3, [
_createElementVNode("span", _hoisted_4, [
_cache[0] || (_cache[0] = _createElementVNode("svg", {
viewBox: "0 0 24 24",
fill: "none",
stroke: "currentColor",
"stroke-width": "1.7",
"stroke-linecap": "round",
"aria-hidden": "true"
}, [
_createElementVNode("circle", {
cx: "11",
cy: "11",
r: "7"
}),
_createElementVNode("path", { d: "M20 20l-3.5-3.5" })
], -1 /* CACHED */)),
_withDirectives(_createElementVNode("input", {
ref: "setQEl",
type: "search",
"onUpdate:modelValue": $event => ((_ctx.setQ) = $event),
onInput: _ctx.syncNav,
onKeydown: _ctx.onNavKey,
placeholder: "找一项设置",
autocomplete: "off",
spellcheck: "false"
}, null, 40 /* PROPS, NEED_HYDRATION */, _hoisted_5), [
[_vModelText, _ctx.setQ]
])
]),
_createElementVNode("button", {
class: "ghost",
hidden: !_ctx.navHasFilter,
onClick: _ctx.clearNav
}, "清除", 8 /* PROPS */, _hoisted_6)
]),
(_ctx.navSumErr)
? (_openBlock(), _createElementBlock("div", {
key: 0,
class: _normalizeClass(["set-rail-note", { err: _ctx.navSumErr }])
}, _toDisplayString(_ctx.navSum), 3 /* TEXT, CLASS */))
: _createCommentVNode("v-if", true),
_createElementVNode("div", _hoisted_7, null, 512 /* NEED_PATCH */),
_createElementVNode("div", _hoisted_8, [
_cache[1] || (_cache[1] = _createElementVNode("span", { class: "dot" }, null, -1 /* CACHED */)),
_createElementVNode("span", null, _toDisplayString(_ctx.navSumShort), 1 /* TEXT */)
])
]),
_createCommentVNode(" 右：一条**连续的文档**。5 组 15 张卡从上到下排成一条 ——\n           滚到哪一栏就接着滚到下一栏，卡与卡之间没有黑屏、没有跳。\n           组标题钉在顶上，状态行钉在底下，中间那条就是全部设置。 "),
_createElementVNode("div", _hoisted_9, [
_createElementVNode("div", _hoisted_10, [
(_ctx.failed)
? (_openBlock(), _createElementBlock("div", _hoisted_11, [
_createElementVNode("div", _hoisted_12, [
_createTextVNode(_toDisplayString(_ctx.failed) + " ", 1 /* TEXT */),
_createElementVNode("button", {
class: "ghost mini",
onClick: _ctx.retryLoad
}, "重试", 8 /* PROPS */, _hoisted_13)
])
]))
: _createCommentVNode("v-if", true),
_createElementVNode("section", _hoisted_14, [
_cache[30] || (_cache[30] = _createElementVNode("h2", { class: "set-group-h" }, "账户与密钥", -1 /* CACHED */)),
_createElementVNode("div", _hoisted_15, [
_createElementVNode("h2", _hoisted_16, [
_createElementVNode("span", {
class: "card-ic",
innerHTML: _ctx.icKey
}, null, 8 /* PROPS */, _hoisted_17),
_cache[3] || (_cache[3] = _createTextVNode("供应商与密钥", -1 /* CACHED */))
]),
_createCommentVNode(" 芯片（按档筛）+ 摘要条：数字是**账号数**，不是 provider 条数。 "),
_createElementVNode("div", _hoisted_18, null, 512 /* NEED_PATCH */),
_createCommentVNode(" 一条卡片流：账号卡 + 末尾那张「添加供应商」卡（等高竖排，卡内中段可滚）。 "),
_createElementVNode("div", _hoisted_19, null, 512 /* NEED_PATCH */),
_createCommentVNode(" 注册表那一类的报错（旧代理丢了哪几家 / 型号偏好读不出来）：通栏一条，不进卡片网格。 "),
_createElementVNode("div", _hoisted_20, null, 512 /* NEED_PATCH */),
_createCommentVNode(" 语音识别 / 联网搜索的表单停在这里（网格每次整片重画，Vue 节点不能被冲掉）：\n                     画完网格由 placeForms 搬进**声明了这一档的那一家**账号卡里那一行下面。\n                     没有哪家声明这一档时它们留在格子外（hidden），屏幕上没有 —— 不再往\n                     没这项能力的账号卡里硬塞。 "),
_createElementVNode("div", _hoisted_21, [
_createElementVNode("div", _hoisted_22, [
_createElementVNode("div", _hoisted_23, _toDisplayString(_ctx.asrProviderText), 1 /* TEXT */),
(_ctx.asr.route === 'browser' || _ctx.asr.route === 'local')
? (_openBlock(), _createElementBlock("div", _hoisted_24, "走本机 / 浏览器内时这块不生效。"))
: _createCommentVNode("v-if", true),
_createElementVNode("div", _hoisted_25, [
_cache[5] || (_cache[5] = _createElementVNode("span", { class: "kn" }, "在线服务商", -1 /* CACHED */)),
_withDirectives(_createElementVNode("select", {
ref: "asrProvEl",
"onUpdate:modelValue": $event => ((_ctx.asr.service.providerId) = $event),
onChange: _ctx.onAsrProvChange,
style: {"flex":"1 1 260px"}
}, [
_cache[4] || (_cache[4] = _createElementVNode("option", { value: "" }, "自动（第一家已配密钥的）", -1 /* CACHED */)),
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.asrProvOpts, (p) => {
return (_openBlock(), _createElementBlock("option", {
key: p.id,
value: p.id
}, _toDisplayString(p.name), 9 /* TEXT, PROPS */, _hoisted_27))
}), 128 /* KEYED_FRAGMENT */))
], 40 /* PROPS, NEED_HYDRATION */, _hoisted_26), [
[_vModelSelect, _ctx.asr.service.providerId]
])
]),
_createElementVNode("div", _hoisted_28, [
_cache[6] || (_cache[6] = _createElementVNode("span", { class: "kn" }, "型号", -1 /* CACHED */)),
_withDirectives(_createElementVNode("input", {
"onUpdate:modelValue": $event => ((_ctx.asr.service.model) = $event),
placeholder: _ctx.asrModelPh,
style: {"flex":"1"}
}, null, 8 /* PROPS */, _hoisted_29), [
[_vModelText, _ctx.asr.service.model]
])
]),
_createElementVNode("div", _hoisted_30, [
_cache[7] || (_cache[7] = _createElementVNode("span", { class: "kn" }, "接口地址", -1 /* CACHED */)),
_withDirectives(_createElementVNode("input", {
"onUpdate:modelValue": $event => ((_ctx.asr.service.baseUrl) = $event),
placeholder: "留空 = 这一家的默认地址",
style: {"flex":"1"}
}, null, 8 /* PROPS */, _hoisted_31), [
[_vModelText, _ctx.asr.service.baseUrl]
])
]),
_createElementVNode("div", _hoisted_32, [
_cache[8] || (_cache[8] = _createElementVNode("span", { class: "kn" }, "密钥", -1 /* CACHED */)),
_withDirectives(_createElementVNode("input", {
type: "password",
"onUpdate:modelValue": $event => ((_ctx.asrKey) = $event),
placeholder: _ctx.asr.service.hasKey ? '已存，留空不改' : '留空 = 用这家账号的密钥',
style: {"flex":"1"}
}, null, 8 /* PROPS */, _hoisted_33), [
[_vModelText, _ctx.asrKey]
]),
_createElementVNode("button", {
class: "ghost mini",
disabled: _ctx.asrBusy || !_ctx.asr.service.hasKey,
onClick: $event => (_ctx.clearAsrKey($event))
}, "清掉", 8 /* PROPS */, _hoisted_34)
]),
_createElementVNode("div", _hoisted_35, [
_createElementVNode("button", {
class: "tool acc",
disabled: _ctx.asrBusy,
onClick: _ctx.saveAsr
}, _toDisplayString(_ctx.asrBusy ? '处理中…' : '保存'), 9 /* TEXT, PROPS */, _hoisted_36),
_createElementVNode("button", {
class: "ghost",
disabled: _ctx.asrBusy,
onClick: _ctx.testAsr
}, "测试识别", 8 /* PROPS */, _hoisted_37)
]),
(_ctx.asrTestText)
? (_openBlock(), _createElementBlock("pre", _hoisted_38, _toDisplayString(_ctx.asrTestText), 1 /* TEXT */))
: _createCommentVNode("v-if", true)
], 512 /* NEED_PATCH */),
_createCommentVNode(" 本机 / 浏览器内识别那张常驻账号卡的表单：不需要任何云供应商 "),
_createElementVNode("div", _hoisted_39, [
_createElementVNode("div", _hoisted_40, [
_cache[10] || (_cache[10] = _createElementVNode("span", { class: "kn" }, "走哪条路", -1 /* CACHED */)),
_withDirectives(_createElementVNode("select", {
"onUpdate:modelValue": $event => ((_ctx.asr.route) = $event),
onChange: _ctx.onAsrRouteChange,
style: {"flex":"1 1 260px"}
}, [...(_cache[9] || (_cache[9] = [
_createElementVNode("option", { value: "auto" }, "自动", -1 /* CACHED */),
_createElementVNode("option", { value: "browser" }, "浏览器内 Whisper", -1 /* CACHED */),
_createElementVNode("option", { value: "local" }, "本地 whisper.cpp", -1 /* CACHED */),
_createElementVNode("option", { value: "service" }, "在线服务", -1 /* CACHED */)
]))], 40 /* PROPS, NEED_HYDRATION */, _hoisted_41), [
[_vModelSelect, _ctx.asr.route]
])
]),
_createElementVNode("div", _hoisted_42, [
_cache[11] || (_cache[11] = _createElementVNode("span", { class: "kn" }, "语言", -1 /* CACHED */)),
_withDirectives(_createElementVNode("input", {
"onUpdate:modelValue": $event => ((_ctx.asr.language) = $event),
placeholder: "留空 = 自动",
style: {"flex":"1"}
}, null, 8 /* PROPS */, _hoisted_43), [
[_vModelText, _ctx.asr.language]
])
]),
_createElementVNode("div", _hoisted_44, [
_cache[12] || (_cache[12] = _createElementVNode("span", { class: "kn" }, "本机运行包", -1 /* CACHED */)),
_createElementVNode("span", _hoisted_45, _toDisplayString(_ctx.asrLocalText), 1 /* TEXT */),
_createElementVNode("button", {
class: "ghost mini",
disabled: _ctx.asrBusy,
onClick: _ctx.loadAsr
}, "重新检查", 8 /* PROPS */, _hoisted_46)
]),
_createElementVNode("div", _hoisted_47, [
_cache[13] || (_cache[13] = _createElementVNode("span", { class: "kn" }, "浏览器内模型", -1 /* CACHED */)),
_createElementVNode("span", _hoisted_48, _toDisplayString(_ctx.asrBrowserText), 1 /* TEXT */)
]),
_createElementVNode("div", _hoisted_49, [
_createElementVNode("button", {
class: "ghost",
onClick: _ctx.testAsr
}, _toDisplayString(_ctx.asrBusy ? '取消识别' : '测试识别'), 9 /* TEXT, PROPS */, _hoisted_50)
]),
(_ctx.asrTestText)
? (_openBlock(), _createElementBlock("pre", _hoisted_51, _toDisplayString(_ctx.asrTestText), 1 /* TEXT */))
: _createCommentVNode("v-if", true),
((_ctx.asr.route === 'service' || _ctx.asr.route === 'auto') && !_ctx.asrOnlineReady)
? (_openBlock(), _createElementBlock("div", _hoisted_52, "先接一家支持语音识别的供应商。"))
: _createCommentVNode("v-if", true)
], 512 /* NEED_PATCH */),
_createCommentVNode(" 联网搜索：同样只住在声明了搜索接口的那一家的账号卡里 "),
_createElementVNode("div", _hoisted_53, [
_createElementVNode("div", _hoisted_54, [
_createElementVNode("label", _hoisted_55, [
_withDirectives(_createElementVNode("input", {
type: "checkbox",
"onUpdate:modelValue": $event => ((_ctx.search.enabled) = $event)
}, null, 8 /* PROPS */, _hoisted_56), [
[_vModelCheckbox, _ctx.search.enabled]
]),
_cache[14] || (_cache[14] = _createTextVNode(" 启用联网搜索", -1 /* CACHED */))
]),
_createElementVNode("span", _hoisted_57, _toDisplayString(_ctx.searchEngineName), 1 /* TEXT */)
]),
_createElementVNode("div", _hoisted_58, [
_cache[17] || (_cache[17] = _createElementVNode("span", { class: "kn" }, "搜索服务", -1 /* CACHED */)),
_withDirectives(_createElementVNode("select", {
ref: "searchChannelEl",
"onUpdate:modelValue": $event => ((_ctx.search.provider) = $event),
onChange: _ctx.onSearchProvChange,
style: {"flex":"1 1 220px"}
}, [
_cache[15] || (_cache[15] = _createElementVNode("option", { value: "auto" }, "自动（第一家已配密钥的）", -1 /* CACHED */)),
_cache[16] || (_cache[16] = _createElementVNode("option", { value: "tavily" }, "Tavily（独立搜索接口）", -1 /* CACHED */)),
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.searchChannelOpts, (p) => {
return (_openBlock(), _createElementBlock("option", {
key: p.id,
value: p.id
}, _toDisplayString(p.name), 9 /* TEXT, PROPS */, _hoisted_60))
}), 128 /* KEYED_FRAGMENT */))
], 40 /* PROPS, NEED_HYDRATION */, _hoisted_59), [
[_vModelSelect, _ctx.search.provider]
]),
_cache[18] || (_cache[18] = _createElementVNode("span", { class: "kn" }, "结果数", -1 /* CACHED */)),
_withDirectives(_createElementVNode("input", {
type: "number",
"onUpdate:modelValue": $event => ((_ctx.search.maxResults) = $event),
min: "1",
max: "10",
step: "1",
style: {"width":"70px"}
}, null, 8 /* PROPS */, _hoisted_61), [
[
_vModelText,
_ctx.search.maxResults,
void 0,
{ number: true }
]
])
]),
_withDirectives(_createElementVNode("div", _hoisted_62, [
_cache[20] || (_cache[20] = _createElementVNode("span", { class: "kn" }, "密钥来源", -1 /* CACHED */)),
_withDirectives(_createElementVNode("select", {
"onUpdate:modelValue": $event => ((_ctx.search.credentialSource) = $event),
style: {"flex":"1 1 220px"}
}, [...(_cache[19] || (_cache[19] = [
_createElementVNode("option", { value: "channel" }, "用这家账号的密钥", -1 /* CACHED */),
_createElementVNode("option", { value: "manual" }, "单独一把搜索密钥", -1 /* CACHED */)
]))], 8 /* PROPS */, _hoisted_63), [
[_vModelSelect, _ctx.search.credentialSource]
]),
_createElementVNode("span", _hoisted_64, _toDisplayString(_ctx.searchCredText), 1 /* TEXT */)
], 512 /* NEED_PATCH */), [
[_vShow, _ctx.search.provider !== 'tavily']
]),
_withDirectives(_createElementVNode("div", _hoisted_65, [
_cache[21] || (_cache[21] = _createElementVNode("span", { class: "kn" }, "型号", -1 /* CACHED */)),
_withDirectives(_createElementVNode("input", {
"onUpdate:modelValue": $event => ((_ctx.search.model) = $event),
placeholder: "这家联网搜索用的对话型号",
style: {"flex":"1"}
}, null, 8 /* PROPS */, _hoisted_66), [
[_vModelText, _ctx.search.model]
])
], 512 /* NEED_PATCH */), [
[_vShow, _ctx.searchNeedsModel]
]),
_createElementVNode("div", _hoisted_67, [
_cache[22] || (_cache[22] = _createElementVNode("span", { class: "kn" }, "接口地址", -1 /* CACHED */)),
_withDirectives(_createElementVNode("input", {
"onUpdate:modelValue": $event => ((_ctx.search.baseUrl) = $event),
placeholder: "留空 = 这一家的默认地址",
style: {"flex":"1"}
}, null, 8 /* PROPS */, _hoisted_68), [
[_vModelText, _ctx.search.baseUrl]
])
]),
_withDirectives(_createElementVNode("div", _hoisted_69, [
_cache[23] || (_cache[23] = _createElementVNode("span", { class: "kn" }, "密钥", -1 /* CACHED */)),
_withDirectives(_createElementVNode("input", {
type: "password",
"onUpdate:modelValue": $event => ((_ctx.searchKey) = $event),
onInput: _ctx.onSearchKeyInput,
placeholder: _ctx.search.provider === 'tavily' ? 'Tavily 搜索密钥' : (_ctx.search.hasKey ? '已存，留空不改' : '填了就切到「单独一把」'),
style: {"flex":"1"}
}, null, 40 /* PROPS, NEED_HYDRATION */, _hoisted_70), [
[_vModelText, _ctx.searchKey]
]),
_createElementVNode("button", {
class: "ghost",
disabled: _ctx.searchBusy || !_ctx.search.hasKey,
onClick: $event => (_ctx.clearSearchKey($event))
}, "清掉", 8 /* PROPS */, _hoisted_71)
], 512 /* NEED_PATCH */), [
[_vShow, _ctx.search.provider === 'tavily' || _ctx.search.credentialSource === 'manual' || _ctx.search.hasKey]
]),
_createElementVNode("div", _hoisted_72, [
_createElementVNode("button", {
class: "tool acc",
disabled: _ctx.searchBusy,
onClick: _ctx.saveSearch
}, _toDisplayString(_ctx.searchBusy ? '处理中…' : '保存'), 9 /* TEXT, PROPS */, _hoisted_73),
_withDirectives(_createElementVNode("input", {
"onUpdate:modelValue": $event => ((_ctx.searchTestQ) = $event),
placeholder: "试搜一句",
style: {"flex":"1 1 240px"},
onKeydown: _withKeys(_ctx.testSearch, ["enter"])
}, null, 40 /* PROPS, NEED_HYDRATION */, _hoisted_74), [
[_vModelText, _ctx.searchTestQ]
]),
_createElementVNode("button", {
class: "ghost",
disabled: _ctx.searchBusy,
onClick: _ctx.testSearch
}, "测试搜索", 8 /* PROPS */, _hoisted_75)
]),
(_ctx.searchResults.length)
? (_openBlock(), _createElementBlock("div", _hoisted_76, [
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.searchResults, (r) => {
return (_openBlock(), _createElementBlock("div", {
key: r.id,
class: "search-hit"
}, [
_createElementVNode("a", {
href: r.url,
target: "_blank",
rel: "noopener noreferrer"
}, _toDisplayString(r.title), 9 /* TEXT, PROPS */, _hoisted_77),
_createElementVNode("span", _hoisted_78, [
_createTextVNode(_toDisplayString(r.domain), 1 /* TEXT */),
(r.publishedAt)
? (_openBlock(), _createElementBlock(_Fragment, { key: 0 }, [
_createTextVNode(" · " + _toDisplayString(r.publishedAt), 1 /* TEXT */)
], 64 /* STABLE_FRAGMENT */))
: _createCommentVNode("v-if", true)
]),
_createElementVNode("div", _hoisted_79, _toDisplayString(r.snippet), 1 /* TEXT */)
]))
}), 128 /* KEYED_FRAGMENT */)),
_createElementVNode("button", {
class: "ghost mini",
onClick: _ctx.readFirstSearch
}, "读第一条正文", 8 /* PROPS */, _hoisted_80)
]))
: (_ctx.searchTested)
? (_openBlock(), _createElementBlock("pre", _hoisted_81, "没有结果"))
: _createCommentVNode("v-if", true),
(_ctx.searchRead)
? (_openBlock(), _createElementBlock("pre", _hoisted_82, _toDisplayString(_ctx.searchRead.title) + " — " + _toDisplayString(_ctx.searchRead.url) + "\n    " + _toDisplayString(_ctx.searchRead.text), 1 /* TEXT */))
: _createCommentVNode("v-if", true)
], 512 /* NEED_PATCH */)
], 512 /* NEED_PATCH */)
]),
_createCommentVNode(" 「自定义供应商」表单：卡片流末尾那张「添加供应商」卡展开成这一张浮层。\n                   一个条目 = 一张账号卡 + 多档能力；六档（图片 / 视频 / 语音 / 文字 / 识别 / 搜索）\n                   同一层级，每一档各自选接口形状与型号。\n                   顺序：**能力**（可多选）→ 名字 / 地址 / 密钥 → 每一档的配置。 "),
_withDirectives(_createElementVNode("div", {
class: "cus-scrim",
onClick: _ctx.hideCus
}, null, 8 /* PROPS */, _hoisted_83), [
[_vShow, _ctx.cusShown]
]),
_createElementVNode("div", {
class: "cus-form",
ref: "cusCardEl",
hidden: !_ctx.cusShown
}, [
_createCommentVNode(" 浮层自己的标题与「返回预设」：表单盖住了卡片头，关掉要有一扇看得见的门。 "),
_cache[29] || (_cache[29] = _createElementVNode("div", { class: "cus-form-head" }, [
_createElementVNode("span", { class: "t" }, "添加 / 编辑供应商"),
_createElementVNode("span", { class: "sp" }),
_createElementVNode("button", {
class: "ghost mini",
type: "button",
"data-cus-close": "1"
}, "返回预设")
], -1 /* CACHED */)),
_createElementVNode("div", _hoisted_85, [
_cache[24] || (_cache[24] = _createElementVNode("span", { class: "kn" }, "显示名", -1 /* CACHED */)),
_withDirectives(_createElementVNode("input", {
ref: "cusNameEl",
"onUpdate:modelValue": $event => ((_ctx.cusName) = $event),
placeholder: _ctx.cusNamePh
}, null, 8 /* PROPS */, _hoisted_86), [
[_vModelText, _ctx.cusName]
])
]),
_createElementVNode("div", _hoisted_87, [
_cache[25] || (_cache[25] = _createElementVNode("span", { class: "kn" }, "接口地址", -1 /* CACHED */)),
_withDirectives(_createElementVNode("input", {
ref: "cusBaseEl",
"onUpdate:modelValue": $event => ((_ctx.cusBase) = $event),
placeholder: "https://gw.example.com/api/v1"
}, null, 8 /* PROPS */, _hoisted_88), [
[_vModelText, _ctx.cusBase]
])
]),
_createElementVNode("div", _hoisted_89, [
_cache[26] || (_cache[26] = _createElementVNode("span", { class: "kn" }, "密钥", -1 /* CACHED */)),
_withDirectives(_createElementVNode("input", {
ref: "cusKeyEl",
type: _ctx.cusKeyShown ? 'text' : 'password',
"onUpdate:modelValue": $event => ((_ctx.cusKey) = $event),
placeholder: "这一家的密钥"
}, null, 8 /* PROPS */, _hoisted_90), [
[_vModelDynamic, _ctx.cusKey]
]),
_createElementVNode("span", _hoisted_91, [
_createElementVNode("button", {
class: "ghost eye",
type: "button",
title: _ctx.cusKeyShown ? '隐藏密钥' : '显示密钥',
onClick: $event => (_ctx.cusKeyShown = !_ctx.cusKeyShown)
}, [
_createElementVNode("span", {
innerHTML: _ctx.cusKeyShown ? _ctx.icEyeOff : _ctx.icEye
}, null, 8 /* PROPS */, _hoisted_93)
], 8 /* PROPS */, _hoisted_92)
])
]),
_createCommentVNode(" 能力：与卡顶那排能力格同一副图标（.capcell），六档同一层级、可多选。 "),
_createElementVNode("div", _hoisted_94, [
_cache[27] || (_cache[27] = _createElementVNode("span", { class: "kn" }, "能力", -1 /* CACHED */)),
_createElementVNode("div", _hoisted_95, null, 512 /* NEED_PATCH */)
]),
_createCommentVNode(" 每一档的配置块由 paintCusCapBlocks 画（接口形状 / 型号清单 / 文字档输入能力）。 "),
_createElementVNode("div", _hoisted_96, null, 512 /* NEED_PATCH */),
_createElementVNode("div", _hoisted_97, [
_createElementVNode("button", {
class: "tool acc",
onClick: _ctx.addCus
}, _toDisplayString(_ctx.cusAddText), 9 /* TEXT, PROPS */, _hoisted_98),
_withDirectives(_createElementVNode("button", {
class: "ghost",
onClick: _ctx.cancelCus
}, "取消编辑", 8 /* PROPS */, _hoisted_99), [
[_vShow, _ctx.cusCancelShown]
]),
_createElementVNode("span", _hoisted_100, _toDisplayString(_ctx.cusCount), 1 /* TEXT */)
]),
(_ctx.cusMineShown)
? (_openBlock(), _createElementBlock("div", _hoisted_101, [
_cache[28] || (_cache[28] = _createElementVNode("span", { class: "kn" }, "已添加", -1 /* CACHED */)),
_createElementVNode("div", _hoisted_102, [
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.cusMineGroups, (g) => {
return (_openBlock(), _createElementBlock("div", {
class: "cus-mine-g",
key: g.kind
}, [
_createElementVNode("span", _hoisted_103, _toDisplayString(g.zh), 1 /* TEXT */),
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(g.items, (e) => {
return (_openBlock(), _createElementBlock("span", {
class: _normalizeClass(["cus-mine-i", { on: e.id === _ctx.cusEditing }]),
key: e.id
}, [
_createElementVNode("span", _hoisted_104, _toDisplayString(e.name), 1 /* TEXT */),
_createElementVNode("span", _hoisted_105, _toDisplayString(e.capsZh) + " · " + _toDisplayString(e.modelsN) + " 个型号", 1 /* TEXT */),
_createElementVNode("button", {
class: "ghost mini",
onClick: $event => (_ctx.editCus(e.id))
}, "编辑", 8 /* PROPS */, _hoisted_106),
_createElementVNode("button", {
class: "ghost mini danger",
onClick: $event => (_ctx.removeCus(e.id))
}, "删除", 8 /* PROPS */, _hoisted_107)
], 2 /* CLASS */))
}), 128 /* KEYED_FRAGMENT */))
]))
}), 128 /* KEYED_FRAGMENT */))
])
]))
: _createCommentVNode("v-if", true)
], 8 /* PROPS */, _hoisted_84)
]),
_createElementVNode("section", _hoisted_108, [
_cache[34] || (_cache[34] = _createElementVNode("h2", { class: "set-group-h" }, "界面与列表", -1 /* CACHED */)),
_createElementVNode("div", _hoisted_109, [
_createElementVNode("h2", _hoisted_110, [
_createElementVNode("span", {
class: "card-ic",
innerHTML: _ctx.icRefresh
}, null, 8 /* PROPS */, _hoisted_111),
_cache[31] || (_cache[31] = _createTextVNode("网络与刷新", -1 /* CACHED */))
]),
_createCommentVNode(" 这三格的取值区间不写在标记里：min / max 与这一行本身都由 SET_ROWS 声明。 "),
_createElementVNode("div", _hoisted_112, null, 512 /* NEED_PATCH */)
]),
_createElementVNode("div", _hoisted_113, [
_createElementVNode("h2", _hoisted_114, [
_createElementVNode("span", {
class: "card-ic",
innerHTML: _ctx.icList
}, null, 8 /* PROPS */, _hoisted_115),
_cache[32] || (_cache[32] = _createTextVNode("列表分页", -1 /* CACHED */))
]),
_createElementVNode("div", _hoisted_116, null, 512 /* NEED_PATCH */)
]),
_createElementVNode("div", _hoisted_117, [
_createElementVNode("h2", _hoisted_118, [
_createElementVNode("span", {
class: "card-ic",
innerHTML: _ctx.icSun
}, null, 8 /* PROPS */, _hoisted_119),
_cache[33] || (_cache[33] = _createTextVNode("外观与界面", -1 /* CACHED */))
]),
_createElementVNode("div", _hoisted_120, null, 512 /* NEED_PATCH */)
])
]),
_createElementVNode("section", _hoisted_121, [
_cache[58] || (_cache[58] = _createElementVNode("h2", { class: "set-group-h" }, "生成与助手", -1 /* CACHED */)),
_createElementVNode("div", _hoisted_122, [
_createElementVNode("h2", _hoisted_123, [
_createElementVNode("span", {
class: "card-ic",
innerHTML: _ctx.icFolder
}, null, 8 /* PROPS */, _hoisted_124),
_cache[35] || (_cache[35] = _createTextVNode("产物存放", -1 /* CACHED */))
]),
_createElementVNode("div", _hoisted_125, null, 512 /* NEED_PATCH */),
_createCommentVNode(" 自动存档位 + 左栏那两块开关：行本身由 SET_ROWS 声明；库根位置那一格由 renderLocalLib 画。 "),
_createElementVNode("div", _hoisted_126, null, 512 /* NEED_PATCH */)
]),
_createElementVNode("div", _hoisted_127, [
_createElementVNode("h2", _hoisted_128, [
_createElementVNode("span", {
class: "card-ic",
innerHTML: _ctx.icUsers
}, null, 8 /* PROPS */, _hoisted_129),
_cache[36] || (_cache[36] = _createTextVNode("素材库", -1 /* CACHED */))
]),
_createElementVNode("div", _hoisted_130, null, 512 /* NEED_PATCH */)
]),
_createElementVNode("div", _hoisted_131, [
_createElementVNode("h2", _hoisted_132, [
_createElementVNode("span", {
class: "card-ic",
innerHTML: _ctx.icBrain
}, null, 8 /* PROPS */, _hoisted_133),
_cache[37] || (_cache[37] = _createTextVNode("AI 助手", -1 /* CACHED */))
]),
_createCommentVNode(" 四颗开关的行由 SET_ROWS 声明：勾法与写盘的三态都在那一行声明里。 "),
_createElementVNode("div", _hoisted_134, null, 512 /* NEED_PATCH */),
_cache[38] || (_cache[38] = _createElementVNode("details", { class: "ref" }, [
_createElementVNode("summary", null, "通知授权"),
_createElementVNode("div", { class: "ref-body" }, " 被拒后在地址栏「网站设置」里放开。")
], -1 /* CACHED */))
]),
_createElementVNode("div", _hoisted_135, [
_createElementVNode("h2", _hoisted_136, [
_createElementVNode("span", {
class: "card-ic",
innerHTML: _ctx.icPencil
}, null, 8 /* PROPS */, _hoisted_137),
_cache[39] || (_cache[39] = _createTextVNode("润色行为", -1 /* CACHED */))
]),
_createElementVNode("div", _hoisted_138, [
_cache[40] || (_cache[40] = _createElementVNode("div", { class: "pb-head" }, [
_createElementVNode("b", null, "润色前要不要先反问")
], -1 /* CACHED */)),
_createCommentVNode(" 那一格下拉的行由 SET_ROWS 声明。 "),
_createElementVNode("div", _hoisted_139, null, 512 /* NEED_PATCH */)
])
]),
_createElementVNode("div", _hoisted_140, [
_createElementVNode("h2", _hoisted_141, [
_createElementVNode("span", {
class: "card-ic",
innerHTML: _ctx.icBrain
}, null, 8 /* PROPS */, _hoisted_142),
_cache[41] || (_cache[41] = _createTextVNode("Skill", -1 /* CACHED */))
]),
_createElementVNode("div", _hoisted_143, [
_createCommentVNode(" 左：场景轨 —— 一级菜单 = 「在哪儿用」。每一行是一处活儿（= 一个 contract），\n                       行首那枚灯说的是「这个槽现在被谁占着」：紫=我的、灰=内置。\n                       槽里恒有一份（服务端硬约束：停最后一份被拒、卸载最后一份把内置顶回来）。 "),
_createElementVNode("aside", _hoisted_144, [
_createElementVNode("div", _hoisted_145, [
_createElementVNode("span", _hoisted_146, [
_cache[42] || (_cache[42] = _createElementVNode("svg", {
viewBox: "0 0 24 24",
fill: "none",
stroke: "currentColor",
"stroke-width": "1.7",
"stroke-linecap": "round",
"aria-hidden": "true"
}, [
_createElementVNode("circle", {
cx: "11",
cy: "11",
r: "7"
}),
_createElementVNode("path", { d: "M20 20l-3.5-3.5" })
], -1 /* CACHED */)),
_createElementVNode("input", {
type: "search",
class: "search sk-search ui-inp",
value: _ctx.skillQ,
onInput: _ctx.onSkillSearch,
placeholder: "搜场景 / Skill 名 / id"
}, null, 40 /* PROPS, NEED_HYDRATION */, _hoisted_147)
]),
_createElementVNode("button", {
class: "ghost",
id: "skAllBtn",
type: "button",
disabled: _ctx.skillBusy,
onClick: _ctx.openSkillAll
}, "全部 Skill " + _toDisplayString(_ctx.skillItems.length), 9 /* TEXT, PROPS */, _hoisted_148)
]),
_createElementVNode("div", _hoisted_149, [
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.skillTree, (g) => {
return (_openBlock(), _createElementBlock(_Fragment, {
key: g.id
}, [
_createElementVNode("div", _hoisted_150, [
_createElementVNode("span", _hoisted_151, _toDisplayString(g.name), 1 /* TEXT */),
_createElementVNode("span", _hoisted_152, _toDisplayString(g.scenes.length), 1 /* TEXT */)
]),
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(g.scenes, (sc) => {
return (_openBlock(), _createElementBlock("button", {
key: sc.key,
class: _normalizeClass(["sk-srow", { on: _ctx.skillMode === 'scene' && _ctx.skillScene && _ctx.skillScene.key === sc.key }]),
type: "button",
"data-scene": sc.key,
onClick: $event => (_ctx.pickSkillScene(sc))
}, [
_createElementVNode("span", {
class: _normalizeClass(["sk-lamp", 'lit-' + _ctx.skillSceneState(sc).lamp])
}, null, 2 /* CLASS */),
_createElementVNode("span", _hoisted_154, _toDisplayString(sc.label), 1 /* TEXT */),
_createElementVNode("span", _hoisted_155, _toDisplayString(_ctx.skillSceneState(sc).text), 1 /* TEXT */)
], 10 /* CLASS, PROPS */, _hoisted_153))
}), 128 /* KEYED_FRAGMENT */))
], 64 /* STABLE_FRAGMENT */))
}), 128 /* KEYED_FRAGMENT */)),
(!_ctx.skillTree.length)
? (_openBlock(), _createElementBlock("div", _hoisted_156, "没有匹配的场景。"))
: _createCommentVNode("v-if", true)
]),
_cache[43] || (_cache[43] = _createStaticVNode("<div class=\"sk-legend\"><span class=\"sk-lg\"><span class=\"sk-lamp lit-mine\"></span>我的一份在用</span><span class=\"sk-lg\"><span class=\"sk-lamp lit-builtin\"></span>内置的在用</span></div>", 1))
]),
_createCommentVNode(" 右：详情。三个形态：场景详情 / 全部 Skill / 新建（编辑）Skill "),
_createElementVNode("section", _hoisted_157, [
_createCommentVNode(" ① 场景详情 "),
(_ctx.skillMode === 'scene' && _ctx.skillScene)
? (_openBlock(), _createElementBlock(_Fragment, { key: 0 }, [
_createElementVNode("div", _hoisted_158, [
_createElementVNode("div", _hoisted_159, [
_createElementVNode("h3", _hoisted_160, _toDisplayString(_ctx.skillScene.label), 1 /* TEXT */),
_createElementVNode("div", _hoisted_161, [
_createElementVNode("code", _hoisted_162, _toDisplayString(_ctx.skillScene.contract || '（不占固定位）'), 1 /* TEXT */),
(_ctx.skillSceneNow.active)
? (_openBlock(), _createElementBlock("span", _hoisted_163, "正在生效：" + _toDisplayString(_ctx.skillSceneNow.active.name), 1 /* TEXT */))
: _createCommentVNode("v-if", true),
_createElementVNode("span", _hoisted_164, _toDisplayString(_ctx.skillSceneNow.list.length) + " 份 Skill", 1 /* TEXT */)
])
]),
_createElementVNode("div", _hoisted_165, [
_createElementVNode("button", {
class: "pri",
id: "skNewBtn",
type: "button",
disabled: _ctx.skillBusy,
onClick: _ctx.openSkillNew
}, "添加新 Skill", 8 /* PROPS */, _hoisted_166)
])
]),
_createElementVNode("div", _hoisted_167, [
_cache[46] || (_cache[46] = _createElementVNode("div", { class: "sk-sec-h" }, [
_createElementVNode("b", null, "这一步会拿到什么")
], -1 /* CACHED */)),
(_ctx.skillSceneVars.length)
? (_openBlock(), _createElementBlock("div", _hoisted_168, [
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.skillSceneVars, (v) => {
return (_openBlock(), _createElementBlock("div", {
class: "sk-vrow",
key: v.name
}, [
_createElementVNode("code", _hoisted_169, _toDisplayString('{' + v.name + '}'), 1 /* TEXT */),
_createElementVNode("span", _hoisted_170, _toDisplayString(v.from), 1 /* TEXT */),
_createElementVNode("span", _hoisted_171, _toDisplayString(v.desc), 1 /* TEXT */)
]))
}), 128 /* KEYED_FRAGMENT */))
]))
: (_openBlock(), _createElementBlock("div", _hoisted_172, "不需要项目上下文。")),
(_ctx.skillSceneUnknown.length)
? (_openBlock(), _createElementBlock("div", _hoisted_173, [
_cache[45] || (_cache[45] = _createElementVNode("span", null, "!", -1 /* CACHED */)),
_createElementVNode("span", null, [
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.skillSceneUnknown, (n) => {
return (_openBlock(), _createElementBlock("code", { key: n }, _toDisplayString('{' + n + '}'), 1 /* TEXT */))
}), 128 /* KEYED_FRAGMENT */)),
_cache[44] || (_cache[44] = _createTextVNode(" 未登记，不会被填。", -1 /* CACHED */))
])
]))
: _createCommentVNode("v-if", true)
]),
_createElementVNode("div", _hoisted_174, [
_cache[49] || (_cache[49] = _createElementVNode("div", { class: "sk-sec-h" }, [
_createElementVNode("b", null, "这个场景的 Skill")
], -1 /* CACHED */)),
(!_ctx.skillSceneNow.list.length)
? (_openBlock(), _createElementBlock("div", _hoisted_175, "还没有 Skill。"))
: _createCommentVNode("v-if", true),
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.skillSceneNow.list, (s) => {
return (_openBlock(), _createElementBlock("div", {
key: s.id,
class: _normalizeClass(["sk-item", { on: _ctx.isSceneActive(s), off: !s.enabled }]),
"data-skill-id": s.id
}, [
_cache[48] || (_cache[48] = _createElementVNode("span", { class: "sk-bar" }, null, -1 /* CACHED */)),
_createElementVNode("div", _hoisted_177, [
_createElementVNode("div", _hoisted_178, [
_createElementVNode("b", _hoisted_179, _toDisplayString(s.name), 1 /* TEXT */),
_createElementVNode("span", _hoisted_180, _toDisplayString(s.id) + " · v" + _toDisplayString(s.version || 1), 1 /* TEXT */)
]),
_createElementVNode("div", _hoisted_181, _toDisplayString(s.description), 1 /* TEXT */),
_createElementVNode("div", _hoisted_182, [
(_ctx.isSceneActive(s))
? (_openBlock(), _createElementBlock("span", _hoisted_183, "正在生效"))
: _createCommentVNode("v-if", true),
_createElementVNode("span", _hoisted_184, _toDisplayString(s.source === 'builtin' ? '内置（只读）' : '我的 Skill'), 1 /* TEXT */),
_createElementVNode("span", {
class: _normalizeClass(["ui-tag", { ok: s.enabled }])
}, _toDisplayString(s.enabled ? '已启用' : '已停用'), 3 /* TEXT, CLASS */),
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(s.pages, (p) => {
return (_openBlock(), _createElementBlock("span", {
class: "ui-tag mono",
key: p
}, _toDisplayString(p), 1 /* TEXT */))
}), 128 /* KEYED_FRAGMENT */)),
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(s.triggers, (t) => {
return (_openBlock(), _createElementBlock("span", {
class: "ui-tag",
key: t
}, "#" + _toDisplayString(t), 1 /* TEXT */))
}), 128 /* KEYED_FRAGMENT */))
])
]),
_createElementVNode("div", _hoisted_185, [
_createElementVNode("button", {
class: "ghost mini sk-toggle",
type: "button",
"data-skill-id": s.id,
disabled: _ctx.skillBusy || _ctx.isLastEnabled(s),
title: _ctx.isLastEnabled(s) ? '最后一份在用 · 先启用另一份' : null,
onClick: $event => (_ctx.toggleSkillEnabled(s.id))
}, _toDisplayString(s.enabled ? '停用' : '启用'), 9 /* TEXT, PROPS */, _hoisted_186),
(s.source !== 'builtin')
? (_openBlock(), _createElementBlock("button", {
key: 0,
class: "ghost mini sk-edit-btn",
type: "button",
"data-skill-id": s.id,
disabled: _ctx.skillBusy,
onClick: $event => (_ctx.openSkillEdit(s.id))
}, "编辑正文", 8 /* PROPS */, _hoisted_187))
: _createCommentVNode("v-if", true),
(s.source !== 'builtin')
? (_openBlock(), _createElementBlock("button", {
key: 1,
class: "ghost mini",
type: "button",
disabled: _ctx.skillBusy,
onClick: $event => (_ctx.pickSkillFile('update', s.id))
}, "导入同 id 更新", 8 /* PROPS */, _hoisted_188))
: _createCommentVNode("v-if", true),
_createElementVNode("button", {
class: "ghost mini danger sk-remove",
type: "button",
"data-skill-id": s.id,
disabled: _ctx.skillBusy || s.source === 'builtin',
onClick: $event => (_ctx.removeSkill(s.id, $event))
}, "卸载", 8 /* PROPS */, _hoisted_189),
_createElementVNode("button", {
class: "ghost mini sk-open-btn",
type: "button",
"data-skill-id": s.id,
onClick: $event => (_ctx.toggleSkillOpen(s.id))
}, _toDisplayString(_ctx.skillSelId === s.id ? '收起正文' : '查看正文'), 9 /* TEXT, PROPS */, _hoisted_190)
]),
(_ctx.skillSelId === s.id)
? (_openBlock(), _createElementBlock("div", _hoisted_191, [
(_ctx.skillFiles.length)
? (_openBlock(), _createElementBlock("div", _hoisted_192, [
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.skillFiles, (f) => {
return (_openBlock(), _createElementBlock("button", {
key: f.path,
class: _normalizeClass(["sk-file", { on: f.path === _ctx.skillFilePath }]),
type: "button",
onClick: $event => (_ctx.openSkillFile(f.path))
}, [
_createElementVNode("span", _hoisted_194, _toDisplayString(f.path), 1 /* TEXT */),
_createElementVNode("span", _hoisted_195, _toDisplayString(_ctx.fmtSkillSize(f.size)), 1 /* TEXT */)
], 10 /* CLASS, PROPS */, _hoisted_193))
}), 128 /* KEYED_FRAGMENT */))
]))
: _createCommentVNode("v-if", true),
_createElementVNode("div", _hoisted_196, [
_createElementVNode("div", _hoisted_197, [
_createElementVNode("span", _hoisted_198, _toDisplayString(_ctx.skillFilePath || '（选左边文件）'), 1 /* TEXT */),
_cache[47] || (_cache[47] = _createElementVNode("span", { class: "sp" }, null, -1 /* CACHED */)),
_createElementVNode("span", _hoisted_199, _toDisplayString(_ctx.skillFileNote), 1 /* TEXT */)
]),
_createElementVNode("pre", {
class: "sk-pre",
ref_for: true,
ref: _ctx.setSkillPreEl
}, null, 512 /* NEED_PATCH */)
])
]))
: _createCommentVNode("v-if", true)
], 10 /* CLASS, PROPS */, _hoisted_176))
}), 128 /* KEYED_FRAGMENT */))
])
], 64 /* STABLE_FRAGMENT */))
: (_ctx.skillMode === 'all')
? (_openBlock(), _createElementBlock(_Fragment, { key: 1 }, [
_createCommentVNode(" ② 全部 Skill（原来的全量清单退到这里，不再与一级菜单并排） "),
_createElementVNode("div", _hoisted_200, [
_cache[50] || (_cache[50] = _createElementVNode("div", { class: "sk-d-l" }, [
_createElementVNode("h3", { class: "sk-d-title" }, "全部 Skill")
], -1 /* CACHED */)),
_createElementVNode("div", _hoisted_201, [
_createElementVNode("button", {
class: "ghost",
type: "button",
onClick: _ctx.closeSkillAll
}, "返回场景", 8 /* PROPS */, _hoisted_202),
_createElementVNode("button", {
class: "ghost",
type: "button",
disabled: _ctx.skillBusy,
onClick: $event => (_ctx.pickSkillFile('import'))
}, "导入 .md / .zip", 8 /* PROPS */, _hoisted_203)
])
]),
_createElementVNode("div", _hoisted_204, [
_createElementVNode("div", _hoisted_205, [
_createElementVNode("span", _hoisted_206, null, 512 /* NEED_PATCH */),
_createElementVNode("span", _hoisted_207, [
_cache[51] || (_cache[51] = _createElementVNode("svg", {
viewBox: "0 0 24 24",
fill: "none",
stroke: "currentColor",
"stroke-width": "1.7",
"stroke-linecap": "round",
"aria-hidden": "true"
}, [
_createElementVNode("circle", {
cx: "11",
cy: "11",
r: "7"
}),
_createElementVNode("path", { d: "M20 20l-3.5-3.5" })
], -1 /* CACHED */)),
_createElementVNode("input", {
type: "search",
class: "search sk-search ui-inp",
value: _ctx.skillAllQ,
onInput: _ctx.onSkillAllSearch,
placeholder: "名称 / id / 描述 / 触发词"
}, null, 40 /* PROPS, NEED_HYDRATION */, _hoisted_208)
]),
_createElementVNode("span", _hoisted_209, _toDisplayString(_ctx.skillCntText), 1 /* TEXT */)
]),
_createElementVNode("div", _hoisted_210, [
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.skillAllFiltered, (s) => {
return (_openBlock(), _createElementBlock("div", {
key: s.id,
class: "sk-allrow",
"data-skill-id": s.id
}, [
_createElementVNode("div", _hoisted_212, [
_createElementVNode("div", _hoisted_213, [
_createElementVNode("b", _hoisted_214, _toDisplayString(s.name), 1 /* TEXT */),
_createElementVNode("span", _hoisted_215, _toDisplayString(s.id), 1 /* TEXT */)
]),
_createElementVNode("div", _hoisted_216, _toDisplayString(s.description), 1 /* TEXT */)
]),
_createElementVNode("div", _hoisted_217, [
_createElementVNode("span", _hoisted_218, _toDisplayString(_ctx.skillSceneNameOf(s.contract)), 1 /* TEXT */),
_createElementVNode("span", _hoisted_219, _toDisplayString(s.source === 'builtin' ? '内置' : '我的'), 1 /* TEXT */),
_createElementVNode("span", {
class: _normalizeClass(["ui-tag", { ok: s.enabled }])
}, _toDisplayString(s.enabled ? '已启用' : '已停用'), 3 /* TEXT, CLASS */)
]),
_createElementVNode("div", _hoisted_220, [
_createElementVNode("button", {
class: "ghost mini sk-toggle",
type: "button",
"data-skill-id": s.id,
disabled: _ctx.skillBusy || _ctx.isLastEnabled(s),
title: _ctx.isLastEnabled(s) ? '最后一份在用 · 先启用另一份' : null,
onClick: $event => (_ctx.toggleSkillEnabled(s.id))
}, _toDisplayString(s.enabled ? '停用' : '启用'), 9 /* TEXT, PROPS */, _hoisted_221)
])
], 8 /* PROPS */, _hoisted_211))
}), 128 /* KEYED_FRAGMENT */)),
(!_ctx.skillAllFiltered.length)
? (_openBlock(), _createElementBlock("div", _hoisted_222, "没有匹配的 Skill。"))
: _createCommentVNode("v-if", true)
])
])
], 64 /* STABLE_FRAGMENT */))
: (_openBlock(), _createElementBlock(_Fragment, { key: 2 }, [
_createCommentVNode(" ③ 新建 / 编辑：在浏览器里直接写一份 SKILL.md "),
_createElementVNode("div", _hoisted_223, [
_createElementVNode("div", _hoisted_224, [
_createElementVNode("h3", _hoisted_225, _toDisplayString(_ctx.skillForm.mode === 'edit' ? '编辑 Skill' : '添加新 Skill'), 1 /* TEXT */),
_createElementVNode("div", _hoisted_226, [
_createElementVNode("code", _hoisted_227, "contract：" + _toDisplayString(_ctx.skillForm.contract), 1 /* TEXT */)
])
]),
_createElementVNode("div", _hoisted_228, [
_createElementVNode("button", {
class: "ghost",
type: "button",
onClick: _ctx.cancelSkillNew
}, "返回场景", 8 /* PROPS */, _hoisted_229),
_createElementVNode("button", {
class: "pri",
id: "skSaveBtn",
type: "button",
disabled: _ctx.skillBusy,
onClick: _ctx.saveSkillNew
}, "保存", 8 /* PROPS */, _hoisted_230)
])
]),
_createElementVNode("div", _hoisted_231, [
_createElementVNode("div", _hoisted_232, [
_createElementVNode("label", _hoisted_233, [
_cache[52] || (_cache[52] = _createElementVNode("span", { class: "sk-label" }, "id", -1 /* CACHED */)),
_withDirectives(_createElementVNode("input", {
id: "skFId",
class: "sk-input",
"onUpdate:modelValue": $event => ((_ctx.skillForm.id) = $event),
disabled: _ctx.skillForm.mode === 'edit',
placeholder: "小写字母 / 数字 / 连字符"
}, null, 8 /* PROPS */, _hoisted_234), [
[_vModelText, _ctx.skillForm.id]
])
]),
_createElementVNode("label", _hoisted_235, [
_cache[53] || (_cache[53] = _createElementVNode("span", { class: "sk-label" }, "名字", -1 /* CACHED */)),
_withDirectives(_createElementVNode("input", {
id: "skFName",
class: "sk-input",
"onUpdate:modelValue": $event => ((_ctx.skillForm.name) = $event),
placeholder: "给人看的名字"
}, null, 8 /* PROPS */, _hoisted_236), [
[_vModelText, _ctx.skillForm.name]
])
]),
_createElementVNode("label", _hoisted_237, [
_cache[54] || (_cache[54] = _createElementVNode("span", { class: "sk-label" }, "它管什么", -1 /* CACHED */)),
_withDirectives(_createElementVNode("input", {
id: "skFDesc",
class: "sk-input",
"onUpdate:modelValue": $event => ((_ctx.skillForm.description) = $event),
placeholder: "一句话说清"
}, null, 8 /* PROPS */, _hoisted_238), [
[_vModelText, _ctx.skillForm.description]
])
]),
_createElementVNode("label", _hoisted_239, [
_cache[55] || (_cache[55] = _createElementVNode("span", { class: "sk-label" }, "触发词", -1 /* CACHED */)),
_withDirectives(_createElementVNode("input", {
id: "skFTrig",
class: "sk-input",
"onUpdate:modelValue": $event => ((_ctx.skillForm.triggers) = $event),
placeholder: "顿号或逗号隔开"
}, null, 8 /* PROPS */, _hoisted_240), [
[_vModelText, _ctx.skillForm.triggers]
])
]),
_createElementVNode("div", _hoisted_241, [
_cache[56] || (_cache[56] = _createElementVNode("span", { class: "sk-label" }, "页面", -1 /* CACHED */)),
_createElementVNode("div", _hoisted_242, [
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.skillPages, (p) => {
return (_openBlock(), _createElementBlock("label", {
class: "sk-page",
key: p
}, [
_withDirectives(_createElementVNode("input", {
type: "checkbox",
value: p,
"onUpdate:modelValue": $event => ((_ctx.skillForm.pages) = $event)
}, null, 8 /* PROPS */, _hoisted_243), [
[_vModelCheckbox, _ctx.skillForm.pages]
]),
_createElementVNode("span", null, _toDisplayString(p), 1 /* TEXT */)
]))
}), 128 /* KEYED_FRAGMENT */))
])
]),
_createElementVNode("label", _hoisted_244, [
_cache[57] || (_cache[57] = _createElementVNode("span", { class: "sk-label" }, "正文", -1 /* CACHED */)),
_withDirectives(_createElementVNode("textarea", {
id: "skFBody",
class: "sk-textarea",
"onUpdate:modelValue": $event => ((_ctx.skillForm.body) = $event),
rows: "14",
placeholder: "可用 {变量} 占位"
}, null, 8 /* PROPS */, _hoisted_245), [
[_vModelText, _ctx.skillForm.body]
])
])
])
])
], 64 /* STABLE_FRAGMENT */))
])
]),
_createElementVNode("input", {
type: "file",
ref: "skillFileEl",
accept: ".md,.zip,application/zip",
hidden: "",
onChange: _ctx.onImportSkillFile
}, null, 40 /* PROPS, NEED_HYDRATION */, _hoisted_246)
])
]),
_createElementVNode("section", _hoisted_247, [
_cache[70] || (_cache[70] = _createElementVNode("h2", { class: "set-group-h" }, "数据与备份", -1 /* CACHED */)),
_createCommentVNode(" 数据、快照恢复与设置导出收在同一张卡里：\n                  它们共用同一份状态和同一个撤销点，分三张卡只会让人找不到「刚才那份备份」。 "),
_createElementVNode("div", _hoisted_248, [
_createElementVNode("h2", _hoisted_249, [
_createElementVNode("span", {
class: "card-ic",
innerHTML: _ctx.icUpload
}, null, 8 /* PROPS */, _hoisted_250),
_cache[59] || (_cache[59] = _createTextVNode("数据与备份", -1 /* CACHED */))
]),
_createElementVNode("div", _hoisted_251, [
_createElementVNode("div", _hoisted_252, [
_createElementVNode("span", _hoisted_253, [
_createElementVNode("span", { innerHTML: _ctx.icFolderDoc }, null, 8 /* PROPS */, _hoisted_254)
]),
_cache[60] || (_cache[60] = _createElementVNode("span", { class: "kn" }, "备份健康", -1 /* CACHED */)),
_createElementVNode("span", _hoisted_255, _toDisplayString(_ctx.backupInfo), 1 /* TEXT */),
_createElementVNode("button", {
class: "ghost mini wide",
disabled: _ctx.backupBusy.refresh,
onClick: _ctx.refreshBackupCenter
}, "刷新", 8 /* PROPS */, _hoisted_256)
]),
_createElementVNode("div", _hoisted_257, [
_createElementVNode("span", _hoisted_258, [
_createElementVNode("span", { innerHTML: _ctx.icFolder }, null, 8 /* PROPS */, _hoisted_259)
]),
_cache[61] || (_cache[61] = _createElementVNode("span", { class: "kn" }, "数据文件", -1 /* CACHED */)),
_createElementVNode("span", {
class: "dir-name",
title: _ctx.dataInfoTitle
}, _toDisplayString(_ctx.dataInfo), 9 /* TEXT, PROPS */, _hoisted_260),
_createElementVNode("button", {
class: "ghost mini wide",
disabled: _ctx.dataBusy.copy,
onClick: _ctx.copyDataDir
}, "复制路径", 8 /* PROPS */, _hoisted_261),
_createElementVNode("button", {
class: "ghost mini wide",
onClick: _ctx.reloadDataInfo
}, "刷新", 8 /* PROPS */, _hoisted_262)
]),
_createElementVNode("div", _hoisted_263, [
_createElementVNode("span", _hoisted_264, [
_createElementVNode("span", { innerHTML: _ctx.icClock }, null, 8 /* PROPS */, _hoisted_265)
]),
_cache[62] || (_cache[62] = _createElementVNode("span", { class: "kn" }, "浏览器存储", -1 /* CACHED */)),
_createElementVNode("span", _hoisted_266, _toDisplayString(_ctx.persistInfo), 1 /* TEXT */),
_withDirectives(_createElementVNode("button", {
class: "ghost mini wide",
onClick: _ctx.askPersist
}, "申请持久化", 8 /* PROPS */, _hoisted_267), [
[_vShow, !_ctx.persistGranted]
])
])
]),
_createElementVNode("div", _hoisted_268, [
_createElementVNode("button", {
class: "ghost",
disabled: _ctx.dataBusy.push,
onClick: _ctx.pushData
}, "↑ 本机 → 数据文件", 8 /* PROPS */, _hoisted_269),
_createElementVNode("button", {
class: "ghost",
disabled: _ctx.dataBusy.pull,
onClick: _ctx.pullData
}, "↓ 数据文件 → 本机", 8 /* PROPS */, _hoisted_270),
_createElementVNode("button", {
class: "ghost",
disabled: _ctx.dataBusy.exp,
onClick: _ctx.exportAll
}, [...(_cache[63] || (_cache[63] = [
_createElementVNode("span", {
class: "ic",
"data-icon": "download",
"data-size": "13"
}, null, -1 /* CACHED */),
_createTextVNode(" 导出整包备份", -1 /* CACHED */)
]))], 8 /* PROPS */, _hoisted_271),
_createElementVNode("button", {
class: "ghost",
disabled: _ctx.dataBusy.imp,
onClick: _ctx.pickImportAll
}, [...(_cache[64] || (_cache[64] = [
_createElementVNode("span", {
class: "ic",
"data-icon": "upload",
"data-size": "13"
}, null, -1 /* CACHED */),
_createTextVNode(" 导入整包备份", -1 /* CACHED */)
]))], 8 /* PROPS */, _hoisted_272),
_createElementVNode("input", {
type: "file",
ref: "impAllFileEl",
accept: ".json,application/json",
style: {"display":"none"},
onChange: _ctx.onImportAllFile
}, null, 40 /* PROPS, NEED_HYDRATION */, _hoisted_273)
]),
_createElementVNode("div", _hoisted_274, [
_createElementVNode("button", {
class: "ghost",
disabled: _ctx.backupBusy.create,
onClick: _ctx.createBackup
}, "立即留一份快照", 8 /* PROPS */, _hoisted_275),
_createElementVNode("button", {
class: "ghost",
disabled: _ctx.backupBusy.verify,
onClick: _ctx.verifyBackup
}, "校验全部快照", 8 /* PROPS */, _hoisted_276)
]),
_createCommentVNode(" 快照列表来自 /backup/status：预览差异与一键恢复都在这里，不再往下载目录丢 JSON "),
_createElementVNode("div", _hoisted_277, null, 512 /* NEED_PATCH */),
_cache[67] || (_cache[67] = _createElementVNode("label", {
class: "plabel",
style: {"margin-top":"var(--sp-16)"}
}, "设置", -1 /* CACHED */)),
_createElementVNode("div", _hoisted_278, [
_createElementVNode("button", {
class: "ghost",
onClick: _ctx.exportSetup
}, [...(_cache[65] || (_cache[65] = [
_createElementVNode("span", {
class: "ic",
"data-icon": "download",
"data-size": "13"
}, null, -1 /* CACHED */),
_createTextVNode(" 导出设置", -1 /* CACHED */)
]))], 8 /* PROPS */, _hoisted_279),
_createElementVNode("button", {
class: "ghost",
onClick: _ctx.pickImportSetup
}, [...(_cache[66] || (_cache[66] = [
_createElementVNode("span", {
class: "ic",
"data-icon": "upload",
"data-size": "13"
}, null, -1 /* CACHED */),
_createTextVNode(" 导入设置", -1 /* CACHED */)
]))], 8 /* PROPS */, _hoisted_280),
_createElementVNode("button", {
class: "ghost danger",
onClick: _ctx.resetSetup,
title: "清空密钥等全部设置"
}, "恢复默认", 8 /* PROPS */, _hoisted_281),
_createElementVNode("input", {
type: "file",
ref: "impSetFileEl",
accept: ".json,application/json",
style: {"display":"none"},
onChange: _ctx.onImportSetupFile
}, null, 40 /* PROPS, NEED_HYDRATION */, _hoisted_282)
])
]),
_createElementVNode("div", _hoisted_283, [
_cache[68] || (_cache[68] = _createElementVNode("h2", { class: "card-h" }, [
_createElementVNode("span", { class: "card-ic empty" }),
_createTextVNode("提示词归档")
], -1 /* CACHED */)),
_cache[69] || (_cache[69] = _createElementVNode("label", { class: "plabel" }, "归档目录", -1 /* CACHED */)),
_createElementVNode("div", _hoisted_284, [
_createElementVNode("span", _hoisted_285, [
_createElementVNode("span", { innerHTML: _ctx.icFolderDoc }, null, 8 /* PROPS */, _hoisted_286)
]),
_createElementVNode("span", {
class: "set-path",
title: _ctx.promptDir
}, _toDisplayString(_ctx.promptDir), 9 /* TEXT, PROPS */, _hoisted_287),
_createElementVNode("span", _hoisted_288, _toDisplayString(_ctx.promptInfo), 1 /* TEXT */)
]),
_createElementVNode("div", _hoisted_289, [
_createElementVNode("button", {
class: "ghost",
disabled: _ctx.promptOpenBusy,
onClick: _ctx.openPromptDir
}, "打开目录", 8 /* PROPS */, _hoisted_290),
_createElementVNode("button", {
class: "ghost",
onClick: _ctx.promptRefresh
}, "刷新清单", 8 /* PROPS */, _hoisted_291)
]),
_createElementVNode("div", _hoisted_292, null, 512 /* NEED_PATCH */)
])
]),
_createCommentVNode(" 低频那一组默认收着：折叠状态走的是这一页已有的 fold-key 机制，\n                 键没存过 = 收起，所以第一次打开这一页就只有四组摊开。 "),
_createElementVNode("section", _hoisted_293, [
_cache[84] || (_cache[84] = _createElementVNode("h2", { class: "set-group-h" }, [
_createElementVNode("button", {
class: "tool fold-toggle",
type: "button",
"aria-expanded": "false"
}, [
_createElementVNode("span", { class: "fold-title" }, "本机维护"),
_createElementVNode("span", { class: "fold-txt" }, "展开")
])
], -1 /* CACHED */)),
_createElementVNode("div", _hoisted_294, [
_createElementVNode("div", _hoisted_295, [
_createElementVNode("h2", _hoisted_296, [
_createElementVNode("span", {
class: "card-ic",
innerHTML: _ctx.icGear
}, null, 8 /* PROPS */, _hoisted_297),
_cache[71] || (_cache[71] = _createTextVNode("本机环境", -1 /* CACHED */))
]),
_createElementVNode("div", _hoisted_298, [...(_cache[72] || (_cache[72] = [
_createElementVNode("span", { class: "hint sm" }, "体检中…", -1 /* CACHED */)
]))], 512 /* NEED_PATCH */),
_createElementVNode("div", _hoisted_299, [
_createElementVNode("button", {
class: "ghost",
disabled: _ctx.sysBusy,
onClick: _ctx.recheckSys
}, "重新体检", 8 /* PROPS */, _hoisted_300),
_createElementVNode("button", {
class: "ghost",
disabled: _ctx.sysCopyDisabled,
onClick: _ctx.copySys,
title: _ctx.sysCopyDisabled ? '还没读到结果' : ''
}, "复制体检结果", 8 /* PROPS */, _hoisted_301),
_createElementVNode("span", _hoisted_302, _toDisplayString(_ctx.sysInfo), 1 /* TEXT */)
]),
_createElementVNode("div", _hoisted_303, [
_createElementVNode("button", {
class: "ghost",
disabled: _ctx.sessionBusy,
onClick: _ctx.rotateSessionToken,
title: "旧令牌立即失效；当前标签与同浏览器其它标签自动续上"
}, "轮换会话令牌", 8 /* PROPS */, _hoisted_304),
_cache[73] || (_cache[73] = _createElementVNode("span", { class: "hint sm" }, "怀疑令牌被抄走时用：旧令牌立即失效，这个浏览器自动续上，别的浏览器重新打开页面即可。", -1 /* CACHED */))
])
]),
_createElementVNode("div", _hoisted_305, [
_createElementVNode("h2", _hoisted_306, [
_createElementVNode("span", {
class: "card-ic",
innerHTML: _ctx.icRefresh
}, null, 8 /* PROPS */, _hoisted_307),
_cache[74] || (_cache[74] = _createTextVNode("仓库更新", -1 /* CACHED */))
]),
_createElementVNode("div", _hoisted_308, [...(_cache[75] || (_cache[75] = [
_createElementVNode("span", { class: "hint sm" }, "还没检查 · 点下面「检查更新」看看有没有新版本", -1 /* CACHED */)
]))], 512 /* NEED_PATCH */),
_createElementVNode("div", _hoisted_309, [
_createElementVNode("button", {
class: "ghost",
disabled: _ctx.updBusy,
onClick: _ctx.checkUpdate
}, _toDisplayString(_ctx.updBusy ? '检查中…' : '检查更新'), 9 /* TEXT, PROPS */, _hoisted_310),
_createElementVNode("span", _hoisted_311, _toDisplayString(_ctx.updInfo), 1 /* TEXT */)
]),
_cache[76] || (_cache[76] = _createElementVNode("p", { class: "hint sm" }, "只检测本地与远端仓库差了几个提交，不会自动拉取代码；要更新请自己用 git 或你习惯的工具操作。", -1 /* CACHED */))
]),
_createElementVNode("div", _hoisted_312, [
_createElementVNode("h2", _hoisted_313, [
_createElementVNode("span", {
class: "card-ic",
innerHTML: _ctx.icLayers
}, null, 8 /* PROPS */, _hoisted_314),
_cache[77] || (_cache[77] = _createTextVNode("资产库磁盘用量", -1 /* CACHED */))
]),
_createElementVNode("div", _hoisted_315, [...(_cache[78] || (_cache[78] = [
_createElementVNode("span", { class: "hint sm" }, "数盘中…", -1 /* CACHED */)
]))], 512 /* NEED_PATCH */),
_createElementVNode("div", _hoisted_316, [
_createElementVNode("button", {
class: "ghost",
disabled: _ctx.usageBusy,
onClick: _ctx.recountUsage
}, "重新数一遍", 8 /* PROPS */, _hoisted_317),
_createElementVNode("button", {
class: "ghost",
disabled: _ctx.usageCopyDisabled,
onClick: _ctx.copyUsage,
title: _ctx.usageCopyDisabled ? '还没读到结果' : ''
}, "复制这份读数", 8 /* PROPS */, _hoisted_318),
_createElementVNode("span", _hoisted_319, null, 512 /* NEED_PATCH */),
_createElementVNode("span", _hoisted_320, _toDisplayString(_ctx.usageInfo), 1 /* TEXT */)
])
]),
_createElementVNode("div", _hoisted_321, [
_createElementVNode("h2", _hoisted_322, [
_createElementVNode("span", {
class: "card-ic",
innerHTML: _ctx.icTrash
}, null, 8 /* PROPS */, _hoisted_323),
_cache[79] || (_cache[79] = _createTextVNode("清理缓存", -1 /* CACHED */))
]),
_createElementVNode("div", _hoisted_324, [
_createElementVNode("div", _hoisted_325, [
_cache[80] || (_cache[80] = _createElementVNode("span", { class: "kn" }, "平台接口应答", -1 /* CACHED */)),
_createElementVNode("button", {
class: "ghost mini wide",
disabled: _ctx.cacheBusy.api,
onClick: _ctx.clearApiCache
}, _toDisplayString(_ctx.cacheBusy.api ? '清理中…' : '清空'), 9 /* TEXT, PROPS */, _hoisted_326)
]),
_createElementVNode("div", _hoisted_327, [
_cache[81] || (_cache[81] = _createElementVNode("span", { class: "kn" }, "文字 AI 型号能力", -1 /* CACHED */)),
_createElementVNode("button", {
class: "ghost mini wide",
disabled: _ctx.cacheBusy.meta,
onClick: _ctx.clearMetaCache
}, _toDisplayString(_ctx.cacheBusy.meta ? '清理中…' : '清空'), 9 /* TEXT, PROPS */, _hoisted_328)
]),
_createElementVNode("div", _hoisted_329, [
_cache[82] || (_cache[82] = _createElementVNode("span", { class: "kn" }, "缩略图与体积探测", -1 /* CACHED */)),
_createElementVNode("button", {
class: "ghost mini wide",
disabled: _ctx.cacheBusy.thumb,
onClick: _ctx.clearThumbCache
}, _toDisplayString(_ctx.cacheBusy.thumb ? '清理中…' : '清空'), 9 /* TEXT, PROPS */, _hoisted_330)
]),
_createElementVNode("div", _hoisted_331, [
_cache[83] || (_cache[83] = _createElementVNode("span", { class: "kn" }, "「没归档到」标记", -1 /* CACHED */)),
_createElementVNode("button", {
class: "ghost mini wide",
disabled: _ctx.cacheBusy.missed,
onClick: _ctx.clearMissedCache
}, _toDisplayString(_ctx.cacheBusy.missed ? '清理中…' : '清空'), 9 /* TEXT, PROPS */, _hoisted_332)
])
]),
_createElementVNode("div", _hoisted_333, null, 512 /* NEED_PATCH */),
_createElementVNode("div", _hoisted_334, _toDisplayString(_ctx.cacheUsage), 1 /* TEXT */)
])
])
])
], 512 /* NEED_PATCH */),
_createCommentVNode(" 钉在底下的一行：现在在第几项 + 改没改（自动保存的回执只在这一格说话） "),
_createElementVNode("div", _hoisted_335, [
_createElementVNode("span", _hoisted_336, _toDisplayString(_ctx.navPos), 1 /* TEXT */),
_cache[85] || (_cache[85] = _createElementVNode("span", { class: "sp" }, null, -1 /* CACHED */)),
_createElementVNode("span", {
class: _normalizeClass(["set-save", _ctx.saveKind])
}, _toDisplayString(_ctx.saveText), 3 /* TEXT, CLASS */)
])
])
], 512 /* NEED_PATCH */))
}
