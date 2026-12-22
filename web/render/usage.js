/* 生成文件：由 tools/precompile-vue.cjs 从 tools/vue-templates/usage.html 编译，别手改。 */
import { createCommentVNode as _createCommentVNode, createElementVNode as _createElementVNode, toDisplayString as _toDisplayString, normalizeClass as _normalizeClass, createTextVNode as _createTextVNode, openBlock as _openBlock, createElementBlock as _createElementBlock, renderList as _renderList, Fragment as _Fragment, vModelSelect as _vModelSelect, withDirectives as _withDirectives, vModelText as _vModelText } from "../../vue.runtime.esm-browser.prod.js"

const _hoisted_1 = {
class: "page-main usage-page page-shell",
ref: "rootEl"
}
const _hoisted_2 = { class: "phead" }
const _hoisted_3 = { class: "phead-id" }
const _hoisted_4 = {
class: "phead-sub",
id: "upd"
}
const _hoisted_5 = { class: "phead-acts" }
const _hoisted_6 = {
class: "ui-seg",
role: "group",
"aria-label": "时间范围"
}
const _hoisted_7 = ["onClick"]
const _hoisted_8 = ["onClick"]
const _hoisted_9 = ["onClick"]
const _hoisted_10 = ["disabled", "onClick"]
const _hoisted_11 = ["innerHTML"]
const _hoisted_12 = { class: "page-box" }
const _hoisted_13 = {
key: 0,
class: "empty"
}
const _hoisted_14 = ["onClick"]
const _hoisted_15 = { class: "ub-kpis" }
const _hoisted_16 = { class: "k" }
const _hoisted_17 = { class: "v" }
const _hoisted_18 = { class: "d" }
const _hoisted_19 = { class: "ub-layout" }
const _hoisted_20 = { class: "ub-left" }
const _hoisted_21 = { class: "cards" }
const _hoisted_22 = {
key: 0,
class: "empty"
}
const _hoisted_23 = ["title"]
const _hoisted_24 = { class: "hd" }
const _hoisted_25 = ["innerHTML"]
const _hoisted_26 = { class: "v" }
const _hoisted_27 = { key: 0 }
const _hoisted_28 = {
key: 0,
class: "md"
}
const _hoisted_29 = { class: "ex" }
const _hoisted_30 = {
key: 0,
class: "panel"
}
const _hoisted_31 = { class: "filters" }
const _hoisted_32 = { class: "ddwrap" }
const _hoisted_33 = ["onUpdate:modelValue", "onChange"]
const _hoisted_34 = ["value"]
const _hoisted_35 = ["value", "onChange"]
const _hoisted_36 = ["value", "onChange"]
const _hoisted_37 = ["onClick", "disabled"]
const _hoisted_38 = ["onClick", "disabled"]
const _hoisted_39 = {
class: "upd",
style: {"margin-bottom":"var(--sp-8)"}
}
const _hoisted_40 = {
key: 0,
class: "empty"
}
const _hoisted_41 = {
key: 1,
class: "empty"
}
const _hoisted_42 = {
key: 2,
class: "empty"
}
const _hoisted_43 = { key: 3 }
const _hoisted_44 = ["title"]
const _hoisted_45 = { class: "t" }
const _hoisted_46 = { class: "w" }
const _hoisted_47 = { class: "num" }
const _hoisted_48 = { class: "panel" }
const _hoisted_49 = {
class: "chart-units",
ref: "chartUnitsEl"
}
const _hoisted_50 = ["innerHTML"]
const _hoisted_51 = { class: "panel" }
const _hoisted_52 = { class: "stat" }
const _hoisted_53 = {
key: 1,
class: "empty"
}
const _hoisted_54 = { key: 0 }
const _hoisted_55 = { class: "num" }
const _hoisted_56 = { key: 0 }
const _hoisted_57 = ["title"]
const _hoisted_58 = { class: "t" }
const _hoisted_59 = { class: "w t-sub" }
const _hoisted_60 = { class: "num" }
const _hoisted_61 = { class: "panel" }
const _hoisted_62 = {
class: "stat",
id: "aiStat"
}
const _hoisted_63 = {
class: "hint",
id: "aiPriceNote",
style: {"margin":"var(--sp-2) 0 var(--sp-12)"}
}
const _hoisted_64 = { key: 0 }
const _hoisted_65 = { class: "num" }
const _hoisted_66 = {
key: 1,
class: "empty"
}
const _hoisted_67 = { key: 0 }
const _hoisted_68 = { class: "t" }
const _hoisted_69 = { class: "num" }
const _hoisted_70 = {
key: 1,
class: "empty"
}
const _hoisted_71 = { class: "ub-right" }
const _hoisted_72 = { class: "panel bills-panel" }
const _hoisted_73 = { class: "filters" }
const _hoisted_74 = { class: "ddwrap" }
const _hoisted_75 = ["onUpdate:modelValue", "onChange"]
const _hoisted_76 = ["value"]
const _hoisted_77 = ["onUpdate:modelValue", "onInput"]
const _hoisted_78 = ["onClick"]
const _hoisted_79 = {
class: "upd",
id: "billCnt",
style: {"margin-bottom":"var(--sp-8)"}
}
const _hoisted_80 = { id: "bills" }
const _hoisted_81 = ["innerHTML"]
const _hoisted_82 = {
key: 1,
class: "empty"
}
const _hoisted_83 = {
key: 2,
class: "empty"
}
const _hoisted_84 = {
key: 3,
class: "ui-tbl-wrap"
}
const _hoisted_85 = ["title"]
const _hoisted_86 = { class: "t" }
const _hoisted_87 = { class: "p" }
const _hoisted_88 = { class: "w t-sub" }
const _hoisted_89 = {
key: 1,
style: {"font-size":"var(--fs-11)"}
}
const _hoisted_90 = {
key: 2,
class: "t-err"
}
const _hoisted_91 = { class: "num" }
const _hoisted_92 = {
key: 1,
title: "平台这次没返回价格，不是 0"
}

export function render(_ctx, _cache) {
return (_openBlock(), _createElementBlock("div", _hoisted_1, [
_createCommentVNode(" 统一页头（全站唯一一份 .phead）：身份 + 说明。动作与上下文这一页用不上，就不留空位。 "),
_createElementVNode("header", _hoisted_2, [
_createElementVNode("div", _hoisted_3, [
_cache[0] || (_cache[0] = _createElementVNode("h1", { class: "phead-h1" }, "用量", -1 /* CACHED */)),
_createElementVNode("span", _hoisted_4, _toDisplayString(_ctx.upd), 1 /* TEXT */)
]),
_createElementVNode("div", _hoisted_5, [
_createElementVNode("div", _hoisted_6, [
_createElementVNode("button", {
type: "button",
class: _normalizeClass({ on: _ctx.fRange === '7' }),
onClick: $event => (_ctx.onRangeChange('7'))
}, "7 天", 10 /* CLASS, PROPS */, _hoisted_7),
_createElementVNode("button", {
type: "button",
class: _normalizeClass({ on: _ctx.fRange === '30' }),
onClick: $event => (_ctx.onRangeChange('30'))
}, "30 天", 10 /* CLASS, PROPS */, _hoisted_8),
_createElementVNode("button", {
type: "button",
class: _normalizeClass({ on: _ctx.fRange === '90' }),
onClick: $event => (_ctx.onRangeChange('90'))
}, "90 天", 10 /* CLASS, PROPS */, _hoisted_9)
]),
_createElementVNode("button", {
class: "ghost",
id: "reload",
disabled: _ctx.reloading,
onClick: _ctx.reloadAll
}, [
_createElementVNode("span", { innerHTML: _ctx.refreshIcon }, null, 8 /* PROPS */, _hoisted_11),
_cache[1] || (_cache[1] = _createTextVNode(" 刷新", -1 /* CACHED */))
], 8 /* PROPS */, _hoisted_10)
])
]),
_createElementVNode("div", _hoisted_12, [
(_ctx.failed)
? (_openBlock(), _createElementBlock("div", _hoisted_13, [
_createTextVNode(_toDisplayString(_ctx.failed) + " ", 1 /* TEXT */),
_createElementVNode("button", {
class: "ghost mini",
onClick: _ctx.retryLoad
}, "重试", 8 /* PROPS */, _hoisted_14)
]))
: _createCommentVNode("v-if", true),
_createElementVNode("div", _hoisted_15, [
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.kpiRows, (k) => {
return (_openBlock(), _createElementBlock("div", {
key: k.k,
class: "ui-kpi"
}, [
_createElementVNode("div", _hoisted_16, _toDisplayString(k.k), 1 /* TEXT */),
_createElementVNode("div", _hoisted_17, _toDisplayString(k.v), 1 /* TEXT */),
_createElementVNode("div", _hoisted_18, _toDisplayString(k.d), 1 /* TEXT */)
]))
}), 128 /* KEYED_FRAGMENT */))
]),
_createElementVNode("div", _hoisted_19, [
_createElementVNode("div", _hoisted_20, [
_createElementVNode("div", _hoisted_21, [
(_ctx.balanceLoading)
? (_openBlock(), _createElementBlock("div", _hoisted_22, "加载中…"))
: (_ctx.balanceTip)
? (_openBlock(), _createElementBlock("div", {
key: 1,
class: _normalizeClass(["empty", { 't-warn': _ctx.balanceTip.kind !== 'none' }]),
title: _ctx.balanceTip.why || ''
}, [
(_ctx.balanceTip.kind === 'proxy' || _ctx.balanceTip.kind === 'warn')
? (_openBlock(), _createElementBlock(_Fragment, { key: 0 }, [
_createTextVNode("代理未启动，跑启动.bat 再刷新。")
], 64 /* STABLE_FRAGMENT */))
: (_openBlock(), _createElementBlock(_Fragment, { key: 1 }, [
_createTextVNode("还没有配置密钥")
], 64 /* STABLE_FRAGMENT */))
], 10 /* CLASS, PROPS */, _hoisted_23))
: _createCommentVNode("v-if", true),
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.balanceCards, (b) => {
return (_openBlock(), _createElementBlock("div", {
key: b.kid || b.name,
class: "bal"
}, [
_createElementVNode("div", _hoisted_24, [
_createElementVNode("span", {
class: "ic",
innerHTML: b.ic
}, null, 8 /* PROPS */, _hoisted_25),
_createElementVNode("span", null, _toDisplayString(b.name), 1 /* TEXT */)
]),
_createElementVNode("div", _hoisted_26, [
_createTextVNode(_toDisplayString(b.val), 1 /* TEXT */),
(b.unit)
? (_openBlock(), _createElementBlock("small", _hoisted_27, _toDisplayString(b.unit), 1 /* TEXT */))
: _createCommentVNode("v-if", true)
]),
(b.model && b.val !== '—')
? (_openBlock(), _createElementBlock("div", _hoisted_28, _toDisplayString(b.model), 1 /* TEXT */))
: _createCommentVNode("v-if", true),
_createElementVNode("div", _hoisted_29, _toDisplayString(b.ex || ''), 1 /* TEXT */)
]))
}), 128 /* KEYED_FRAGMENT */))
]),
(_ctx.ledProvs.length)
? (_openBlock(), _createElementBlock("div", _hoisted_30, [
_cache[4] || (_cache[4] = _createElementVNode("h2", null, "平台消费明细", -1 /* CACHED */)),
_createElementVNode("div", _hoisted_31, [
_createElementVNode("div", _hoisted_32, [
_withDirectives(_createElementVNode("select", {
"aria-label": "平台",
"onUpdate:modelValue": $event => ((_ctx.ledKid) = $event),
onChange: _ctx.onLedKidChange
}, [
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.ledProvs, (p) => {
return (_openBlock(), _createElementBlock("option", {
key: p.kid,
value: p.kid
}, _toDisplayString(p.name), 9 /* TEXT, PROPS */, _hoisted_34))
}), 128 /* KEYED_FRAGMENT */))
], 40 /* PROPS, NEED_HYDRATION */, _hoisted_33), [
[_vModelSelect, _ctx.ledKid]
])
]),
_createElementVNode("input", {
class: "ui-inp",
type: "date",
"aria-label": "起始日期",
value: _ctx.ledFrom,
onChange: _ctx.onLedFrom
}, null, 40 /* PROPS, NEED_HYDRATION */, _hoisted_35),
_createElementVNode("input", {
class: "ui-inp",
type: "date",
"aria-label": "结束日期",
value: _ctx.ledTo,
onChange: _ctx.onLedTo
}, null, 40 /* PROPS, NEED_HYDRATION */, _hoisted_36),
_createElementVNode("button", {
class: "ghost",
onClick: _ctx.loadLedger,
disabled: _ctx.ledLoading
}, "查询", 8 /* PROPS */, _hoisted_37),
_createElementVNode("button", {
class: "ghost",
onClick: _ctx.exportLedger,
disabled: _ctx.ledLoading || !_ctx.ledView.length
}, [...(_cache[2] || (_cache[2] = [
_createElementVNode("span", {
class: "ic",
"data-icon": "download",
"data-size": "13"
}, null, -1 /* CACHED */),
_createTextVNode(" 导出 CSV", -1 /* CACHED */)
]))], 8 /* PROPS */, _hoisted_38)
]),
_createElementVNode("div", _hoisted_39, _toDisplayString(_ctx.ledAt ? '更新于 ' + _ctx.ledAt : '') + _toDisplayString(_ctx.ledTotalsText ? (_ctx.ledAt ? ' · ' : '') + _ctx.ledTotalsText : ''), 1 /* TEXT */),
(_ctx.ledErr)
? (_openBlock(), _createElementBlock("div", _hoisted_40, _toDisplayString(_ctx.ledErr), 1 /* TEXT */))
: (_ctx.ledLoading)
? (_openBlock(), _createElementBlock("div", _hoisted_41, "加载中…"))
: (!_ctx.ledView.length)
? (_openBlock(), _createElementBlock("div", _hoisted_42, "这段时间没有消费记录"))
: (_openBlock(), _createElementBlock("table", _hoisted_43, [
_cache[3] || (_cache[3] = _createElementVNode("thead", null, [
_createElementVNode("tr", null, [
_createElementVNode("th", null, "时间"),
_createElementVNode("th", { class: "w" }, "明细"),
_createElementVNode("th", { class: "num" }, "金额"),
_createElementVNode("th", { class: "num" }, "余额")
])
], -1 /* CACHED */)),
_createElementVNode("tbody", null, [
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.ledView, (r, i) => {
return (_openBlock(), _createElementBlock("tr", {
key: i,
title: r.title
}, [
_createElementVNode("td", _hoisted_45, _toDisplayString(r.time || '—'), 1 /* TEXT */),
_createElementVNode("td", _hoisted_46, _toDisplayString(r.desc || '—'), 1 /* TEXT */),
_createElementVNode("td", {
class: _normalizeClass(["num", { 't-ok': !r.neg }])
}, _toDisplayString(r.amt), 3 /* TEXT, CLASS */),
_createElementVNode("td", _hoisted_47, _toDisplayString(r.bal || '—'), 1 /* TEXT */)
], 8 /* PROPS */, _hoisted_44))
}), 128 /* KEYED_FRAGMENT */))
])
]))
]))
: _createCommentVNode("v-if", true),
_createElementVNode("div", _hoisted_48, [
_cache[5] || (_cache[5] = _createElementVNode("h2", null, "每日消费", -1 /* CACHED */)),
_createElementVNode("div", _hoisted_49, null, 512 /* NEED_PATCH */),
_createElementVNode("div", {
id: "chart",
innerHTML: _ctx.chartHtml
}, null, 8 /* PROPS */, _hoisted_50)
]),
_createElementVNode("div", _hoisted_51, [
_cache[14] || (_cache[14] = _createElementVNode("h2", null, "语音用量", -1 /* CACHED */)),
_createElementVNode("div", _hoisted_52, [
(_ctx.voiceStat)
? (_openBlock(), _createElementBlock(_Fragment, { key: 0 }, [
_createElementVNode("div", null, [
_cache[6] || (_cache[6] = _createTextVNode("调用次数", -1 /* CACHED */)),
_createElementVNode("b", null, _toDisplayString(_ctx.voiceStat.count), 1 /* TEXT */)
]),
_createElementVNode("div", null, [
_cache[7] || (_cache[7] = _createTextVNode("累计字数", -1 /* CACHED */)),
_createElementVNode("b", null, _toDisplayString(_ctx.voiceStat.chars.toLocaleString()), 1 /* TEXT */)
]),
_createElementVNode("div", null, [
_cache[8] || (_cache[8] = _createTextVNode("累计 tokens", -1 /* CACHED */)),
_createElementVNode("b", null, _toDisplayString(_ctx.voiceStat.tokens ? _ctx.voiceStat.tokens.toLocaleString() : '—'), 1 /* TEXT */)
]),
_createElementVNode("div", null, [
_cache[9] || (_cache[9] = _createTextVNode("累计时长", -1 /* CACHED */)),
_createElementVNode("b", null, _toDisplayString(_ctx.voiceStat.secs ? _ctx.voiceStat.secs.toFixed(1) + 's' : '—'), 1 /* TEXT */)
]),
_createElementVNode("div", null, [
_cache[10] || (_cache[10] = _createTextVNode("平均时长", -1 /* CACHED */)),
_createElementVNode("b", null, _toDisplayString(_ctx.voiceStat.secs && _ctx.voiceStat.count ? (_ctx.voiceStat.secs / _ctx.voiceStat.count).toFixed(1) + 's' : '—'), 1 /* TEXT */)
]),
_createElementVNode("div", null, [
_cache[11] || (_cache[11] = _createTextVNode("费用", -1 /* CACHED */)),
_createElementVNode("b", null, _toDisplayString(_ctx.voiceStat.hasCost ? '见账单明细' : '平台未提供价格'), 1 /* TEXT */)
])
], 64 /* STABLE_FRAGMENT */))
: (_ctx.voiceEmpty)
? (_openBlock(), _createElementBlock("div", _hoisted_53, _toDisplayString(_ctx.voiceEmpty), 1 /* TEXT */))
: _createCommentVNode("v-if", true)
]),
_createElementVNode("div", null, [
(_ctx.voiceModelRows.length)
? (_openBlock(), _createElementBlock("table", _hoisted_54, [
_cache[12] || (_cache[12] = _createElementVNode("thead", null, [
_createElementVNode("tr", null, [
_createElementVNode("th", null, "型号 / 音色"),
_createElementVNode("th", null, "次数"),
_createElementVNode("th", null, "字数"),
_createElementVNode("th", null, "tokens"),
_createElementVNode("th", { class: "num" }, "时长")
])
], -1 /* CACHED */)),
_createElementVNode("tbody", null, [
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.voiceModelRows, (v, i) => {
return (_openBlock(), _createElementBlock("tr", { key: i }, [
_createElementVNode("td", null, _toDisplayString(v.name), 1 /* TEXT */),
_createElementVNode("td", null, _toDisplayString(v.cnt), 1 /* TEXT */),
_createElementVNode("td", null, _toDisplayString(v.chars.toLocaleString()), 1 /* TEXT */),
_createElementVNode("td", null, _toDisplayString(v.tokens ? v.tokens.toLocaleString() : '—'), 1 /* TEXT */),
_createElementVNode("td", _hoisted_55, _toDisplayString(v.secs ? v.secs.toFixed(1) + 's' : '—'), 1 /* TEXT */)
]))
}), 128 /* KEYED_FRAGMENT */))
])
]))
: _createCommentVNode("v-if", true)
]),
_cache[15] || (_cache[15] = _createElementVNode("h2", { class: "sect-mini" }, "最近生成", -1 /* CACHED */)),
_createElementVNode("div", null, [
(_ctx.voiceRecentRows.length)
? (_openBlock(), _createElementBlock("table", _hoisted_56, [
_cache[13] || (_cache[13] = _createElementVNode("thead", null, [
_createElementVNode("tr", null, [
_createElementVNode("th", null, "时间"),
_createElementVNode("th", { class: "w" }, "内容"),
_createElementVNode("th", null, "时长"),
_createElementVNode("th", { class: "num" }, "tokens")
])
], -1 /* CACHED */)),
_createElementVNode("tbody", null, [
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.voiceRecentRows, (r, i) => {
return (_openBlock(), _createElementBlock("tr", {
key: i,
title: r.desc || ''
}, [
_createElementVNode("td", _hoisted_58, _toDisplayString(_ctx.fmtWhen(r.ts) || '—'), 1 /* TEXT */),
_createElementVNode("td", _hoisted_59, _toDisplayString(r.platform || '') + " · " + _toDisplayString((r.desc || '').slice(0, 70)), 1 /* TEXT */),
_createElementVNode("td", null, _toDisplayString(r.duration ? r.duration + 's' : '—'), 1 /* TEXT */),
_createElementVNode("td", _hoisted_60, _toDisplayString(r.tokens ? Number(r.tokens).toLocaleString() : '—'), 1 /* TEXT */)
], 8 /* PROPS */, _hoisted_57))
}), 128 /* KEYED_FRAGMENT */))
])
]))
: _createCommentVNode("v-if", true)
])
]),
_createElementVNode("div", _hoisted_61, [
_cache[23] || (_cache[23] = _createElementVNode("h2", null, "文字 AI 用量", -1 /* CACHED */)),
_createElementVNode("div", _hoisted_62, [
(_ctx.aiStat)
? (_openBlock(), _createElementBlock(_Fragment, { key: 0 }, [
_createElementVNode("div", null, [
_cache[16] || (_cache[16] = _createTextVNode("今日调用", -1 /* CACHED */)),
_createElementVNode("b", null, _toDisplayString(_ctx.aiStat.todayCalls), 1 /* TEXT */)
]),
_createElementVNode("div", null, [
_cache[17] || (_cache[17] = _createTextVNode("今日 tokens", -1 /* CACHED */)),
_createElementVNode("b", null, _toDisplayString(_ctx.aiStat.todayTokens.toLocaleString()), 1 /* TEXT */)
]),
_createElementVNode("div", null, [
_cache[18] || (_cache[18] = _createTextVNode("累计调用", -1 /* CACHED */)),
_createElementVNode("b", null, _toDisplayString(_ctx.aiStat.totalCalls), 1 /* TEXT */)
]),
_createElementVNode("div", null, [
_cache[19] || (_cache[19] = _createTextVNode("累计 tokens", -1 /* CACHED */)),
_createElementVNode("b", null, _toDisplayString(_ctx.aiStat.totalTokens.toLocaleString()), 1 /* TEXT */)
]),
_createElementVNode("div", null, [
_cache[20] || (_cache[20] = _createTextVNode("累计输入 / 输出", -1 /* CACHED */)),
_createElementVNode("b", null, _toDisplayString(_ctx.aiStat.pt.toLocaleString()) + " / " + _toDisplayString(_ctx.aiStat.ct.toLocaleString()), 1 /* TEXT */)
])
], 64 /* STABLE_FRAGMENT */))
: _createCommentVNode("v-if", true)
]),
_createElementVNode("div", _hoisted_63, _toDisplayString(_ctx.aiPriceNote), 1 /* TEXT */),
_createElementVNode("div", null, [
(_ctx.aiModelRows.length)
? (_openBlock(), _createElementBlock("table", _hoisted_64, [
_cache[21] || (_cache[21] = _createElementVNode("thead", null, [
_createElementVNode("tr", null, [
_createElementVNode("th", null, "型号"),
_createElementVNode("th", null, "次数"),
_createElementVNode("th", null, "输入 tokens"),
_createElementVNode("th", null, "输出 tokens"),
_createElementVNode("th", { class: "num" }, "合计 tokens")
])
], -1 /* CACHED */)),
_createElementVNode("tbody", null, [
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.aiModelRows, (v, i) => {
return (_openBlock(), _createElementBlock("tr", { key: i }, [
_createElementVNode("td", null, _toDisplayString(v.model), 1 /* TEXT */),
_createElementVNode("td", null, _toDisplayString(v.calls), 1 /* TEXT */),
_createElementVNode("td", null, _toDisplayString(v.pt.toLocaleString()), 1 /* TEXT */),
_createElementVNode("td", null, _toDisplayString(v.ct.toLocaleString()), 1 /* TEXT */),
_createElementVNode("td", _hoisted_65, _toDisplayString((v.pt + v.ct).toLocaleString()), 1 /* TEXT */)
]))
}), 128 /* KEYED_FRAGMENT */))
])
]))
: (_ctx.aiLoaded)
? (_openBlock(), _createElementBlock("div", _hoisted_66, "还没有用量"))
: _createCommentVNode("v-if", true)
]),
_cache[24] || (_cache[24] = _createElementVNode("h2", { class: "sect-mini" }, "按日用量", -1 /* CACHED */)),
_createElementVNode("div", null, [
(_ctx.aiDailyRows.length)
? (_openBlock(), _createElementBlock("table", _hoisted_67, [
_cache[22] || (_cache[22] = _createElementVNode("thead", null, [
_createElementVNode("tr", null, [
_createElementVNode("th", null, "日期"),
_createElementVNode("th", null, "调用次数"),
_createElementVNode("th", { class: "num" }, "tokens")
])
], -1 /* CACHED */)),
_createElementVNode("tbody", null, [
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.aiDailyRows, (d, i) => {
return (_openBlock(), _createElementBlock("tr", { key: i }, [
_createElementVNode("td", _hoisted_68, _toDisplayString(d.day), 1 /* TEXT */),
_createElementVNode("td", null, _toDisplayString(d.calls), 1 /* TEXT */),
_createElementVNode("td", _hoisted_69, _toDisplayString(d.tokens.toLocaleString()), 1 /* TEXT */)
]))
}), 128 /* KEYED_FRAGMENT */))
])
]))
: (_ctx.aiLoaded)
? (_openBlock(), _createElementBlock("div", _hoisted_70, "还没有调用记录"))
: _createCommentVNode("v-if", true)
])
])
]),
_createElementVNode("aside", _hoisted_71, [
_createElementVNode("div", _hoisted_72, [
_cache[28] || (_cache[28] = _createElementVNode("h2", null, "账单明细", -1 /* CACHED */)),
_createElementVNode("div", _hoisted_73, [
_createElementVNode("div", _hoisted_74, [
_withDirectives(_createElementVNode("select", {
id: "fPlatform",
ref: "fPlatformEl",
"onUpdate:modelValue": $event => ((_ctx.fPlatform) = $event),
onChange: _ctx.onPlatformChange
}, [
_cache[25] || (_cache[25] = _createElementVNode("option", { value: "" }, "全部平台", -1 /* CACHED */)),
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.platformOptions, (p) => {
return (_openBlock(), _createElementBlock("option", {
key: p,
value: p
}, _toDisplayString(p), 9 /* TEXT, PROPS */, _hoisted_76))
}), 128 /* KEYED_FRAGMENT */))
], 40 /* PROPS, NEED_HYDRATION */, _hoisted_75), [
[_vModelSelect, _ctx.fPlatform]
])
]),
_withDirectives(_createElementVNode("input", {
id: "fQ",
class: "ui-inp",
"onUpdate:modelValue": $event => ((_ctx.fQ) = $event),
onInput: _ctx.onQInput,
placeholder: "搜索提示词 / 型号 / ID…"
}, null, 40 /* PROPS, NEED_HYDRATION */, _hoisted_77), [
[_vModelText, _ctx.fQ]
])
]),
_createElementVNode("button", {
class: "ghost",
onClick: _ctx.exportBills
}, [...(_cache[26] || (_cache[26] = [
_createElementVNode("span", {
class: "ic",
"data-icon": "download",
"data-size": "13"
}, null, -1 /* CACHED */),
_createTextVNode(" 导出 CSV", -1 /* CACHED */)
]))], 8 /* PROPS */, _hoisted_78),
_createElementVNode("div", _hoisted_79, _toDisplayString(_ctx.billCntText), 1 /* TEXT */),
_createElementVNode("div", _hoisted_80, [
(_ctx.billDownHtml)
? (_openBlock(), _createElementBlock("div", {
key: 0,
innerHTML: _ctx.billDownHtml
}, null, 8 /* PROPS */, _hoisted_81))
: (_ctx.billLoading)
? (_openBlock(), _createElementBlock("div", _hoisted_82, "加载中…"))
: (!_ctx.billRows.length)
? (_openBlock(), _createElementBlock("div", _hoisted_83, "没有账单"))
: (_openBlock(), _createElementBlock("div", _hoisted_84, [
_createElementVNode("table", null, [
_cache[27] || (_cache[27] = _createElementVNode("thead", null, [
_createElementVNode("tr", null, [
_createElementVNode("th", null, "时间"),
_createElementVNode("th", null, "平台"),
_createElementVNode("th", { class: "w" }, "明细"),
_createElementVNode("th", { class: "num" }, "花费 / 用量")
])
], -1 /* CACHED */)),
_createElementVNode("tbody", null, [
(_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.billRows, (b, i) => {
return (_openBlock(), _createElementBlock("tr", {
key: i,
title: _ctx.billRowTitle(b)
}, [
_createElementVNode("td", _hoisted_86, _toDisplayString(_ctx.fmtWhen(b.ts) || '—'), 1 /* TEXT */),
_createElementVNode("td", _hoisted_87, _toDisplayString(b.platform || ''), 1 /* TEXT */),
_createElementVNode("td", _hoisted_88, [
_createTextVNode(_toDisplayString(b.what), 1 /* TEXT */),
(b.desc)
? (_openBlock(), _createElementBlock(_Fragment, { key: 0 }, [
_createTextVNode(" · " + _toDisplayString(b.descShort), 1 /* TEXT */)
], 64 /* STABLE_FRAGMENT */))
: _createCommentVNode("v-if", true),
(b.genId)
? (_openBlock(), _createElementBlock("code", _hoisted_89, _toDisplayString(b.genShort), 1 /* TEXT */))
: _createCommentVNode("v-if", true),
(b.status && b.status !== 'succeeded')
? (_openBlock(), _createElementBlock("span", _hoisted_90, _toDisplayString(b.status), 1 /* TEXT */))
: _createCommentVNode("v-if", true)
]),
_createElementVNode("td", _hoisted_91, [
(b.tokens != null)
? (_openBlock(), _createElementBlock(_Fragment, { key: 0 }, [
_createTextVNode(_toDisplayString(b.tokens.toLocaleString()) + " tokens", 1 /* TEXT */)
], 64 /* STABLE_FRAGMENT */))
: (b.cost == null)
? (_openBlock(), _createElementBlock("span", _hoisted_92, "平台未提供价格"))
: (b.unit === '元')
? (_openBlock(), _createElementBlock(_Fragment, { key: 2 }, [
_createTextVNode("¥" + _toDisplayString(Number(b.cost).toFixed(4)), 1 /* TEXT */)
], 64 /* STABLE_FRAGMENT */))
: (_openBlock(), _createElementBlock(_Fragment, { key: 3 }, [
_createTextVNode(_toDisplayString(b.cost) + " " + _toDisplayString(b.unit), 1 /* TEXT */)
], 64 /* STABLE_FRAGMENT */))
])
], 8 /* PROPS */, _hoisted_85))
}), 128 /* KEYED_FRAGMENT */))
])
])
]))
])
])
])
])
])
], 512 /* NEED_PATCH */))
}
