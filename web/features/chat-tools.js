/* ============================================================================
   AiChatTools —— 助手的工具循环与动作目录
   ---------------------------------------------------------------------------
   从 chat.js 拆出（TOOLS / ACTS / schema / 会话 / 看护 / UI 原先挤在一个闭包里）。
   这一份只放「模型能查什么、能做什么」：TOOLS（只读查询）、ACTS（写入动作）、
   TOOL_INPUT / ACTION_META 两份形状表、写动作注册表的装配，以及生成 / 素材 / 时间线 /
   字幕这些动作的校验与执行。外壳、会话、渲染与发送循环仍在 chat.js。
   搬过来的代码逐字未改；唯一的差别是外部依赖从 build(C) 取 —— 闭包从一个变成两个，
   调用点仍是 window.AiChat.TOOLS / .ACTS / .ACT_META / .visibleActs。
   加载顺序：chat-tools.js → chat.js（见 boot-assistant.js）。
   ========================================================================== */
/* 实现按域拆在 web/features/chat-tools/（query-lib/query-page 只读查询表两半 /
   gen 生成动作 / acts-char 素材动作 / acts-ui UI 原语 / acts-director 导演台动作 /
   acts 写入动作表 / meta 作用域与形状表 / registry 注册表装配），本文件只剩
   build(C) 装配门面：对外接口与键序不变，调用方零改动。跨域件经 S 传递
   （C 的共享函数先入 S），装配顺序即原文件顺序，晚绑引用走 S 现取。
   本文件是 ESM：静态 import 域文件，routes.js 的补载器按 module 挂载，
   域文件字节由 boot-assistant 空闲预取（modulepreload 只取字节不执行）。 */
import { createChatToolsQueryLib } from './chat-tools/query-lib.js';
import { createChatToolsQueryPage } from './chat-tools/query-page.js';
import { createChatToolsGen } from './chat-tools/gen.js';
import { createChatToolsActsChar } from './chat-tools/acts-char.js';
import { createChatToolsActsUi } from './chat-tools/acts-ui.js';
import { createChatToolsActsDirector } from './chat-tools/acts-director.js';
import { createChatToolsActs } from './chat-tools/acts.js';
import { createChatToolsMeta } from './chat-tools/meta.js';
import { createChatToolsRegistry } from './chat-tools/registry.js';

window.AiChatTools = {
  build(C) {
    const S = { ...C };
    const putTools = o => Object.defineProperties(S, Object.getOwnPropertyDescriptors(o));
    putTools(createChatToolsQueryLib(S));
    /* 只读查询表拆成两半装配，合并后键序与原表一致。 */
    S.TOOLS = { ...S.TOOLS, ...createChatToolsQueryPage(S).TOOLS };
    putTools(createChatToolsGen(S));
    putTools(createChatToolsActsChar(S));
    putTools(createChatToolsActsUi(S));
    putTools(createChatToolsActsDirector(S));
    putTools(createChatToolsActs(S));
    putTools(createChatToolsMeta(S));
    putTools(createChatToolsRegistry(S));
    const { TOOLS, ACTS, ACTION_META, TOOL_INPUT, visibleActs, visibleTools, regClosed,
      TOOL_ROUTE, actMeta, actRoute, actUndo, stampWrite, toolZh, toolCap } = S;
    return {
      TOOLS, ACTS, ACTION_META, TOOL_INPUT, visibleActs, visibleTools, regClosed,
      TOOL_ROUTE, actMeta, actRoute, actUndo, stampWrite, toolZh, toolCap,
      registry: () => S.actionReg, regError: () => S.actionRegErr, ready: () => S.actionRegReady,
    };
  },
};
