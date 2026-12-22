/* TextAI — 文字 AI（OpenAI 兼容）统一入口：供应商、型号、基址、对话 / 流式、润色与追问。
   从 web/domain/assetlib.js 拆出；netFetch / respBody 是 api.js 顶层的全局函数。
   实现按域拆在 web/domain/text-ai/（def 内置默认与词汇表 / prompts 分类与契约表 /
   prov 供应商与型号 / media 多模态 / chat 对话与流式 / polish 反问与润色 /
   balance 余额与验钥；contracts.js 是机器契约表），本文件只装配 TextAI 门面：
   对外接口、键序与加载契约（脚本 load 完 TextAI 即完整）不变，调用方零改动。
   各域是同一对象的分片（方法里的 this 仍是 TextAI），按原顺序 assign。
   本文件是 ESM：静态 import 域文件，routes.js 的补载器按 module 挂载，
   域文件字节由路由表 chunk / boot-assistant 预取（modulepreload 只取字节不执行）。 */
import { createTextAiDef } from './text-ai/def.js';
import { createTextAiPrompts } from './text-ai/prompts.js';
import { createTextAiProv } from './text-ai/prov.js';
import { createTextAiMedia } from './text-ai/media.js';
import { createTextAiChat } from './text-ai/chat.js';
import { createTextAiPolish } from './text-ai/polish.js';
import { createTextAiBalance } from './text-ai/balance.js';

window.TextAI = Object.assign({},
  createTextAiDef(), createTextAiPrompts(), createTextAiProv(),
  createTextAiMedia(), createTextAiChat(), createTextAiPolish());
createTextAiBalance();
