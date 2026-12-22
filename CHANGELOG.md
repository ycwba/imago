# 变更记录

版本号以 `package.json` 的 `version` 为唯一真相；本文件按批次记「改了什么 / 影响什么 / 要不要重打基线」。
提交历史里的 C / S / F / B / G 是批次代号，不是版本号。

## 0.12.0 — 2026-12-22（全面修复与主题重构：后端 / 导演台 / 前端 / 测试工具 / 安静深色）

按 2026-12-22 全面审查结论分批修复（立项与逐批记录见
`docs/已完成-全面修复与主题重构-2026-12-22.md`）：12 个 P0 全修，P1 全修，
P2 安全子集修复、其余逐条登记遗留。不全量重写，技术栈不动。
0.11.0 之后未升版期间的提交（README 截图换日间模式等）一并归入本版。

- **后端**：转发单飞两条放弃出口统一 flush 等待者；`absInRoot` 拒跨盘 / UNC，
  发字节与删文件过 realpath 包含校验、走树不跟符号链接；状态仓 copy-on-write
  （落盘成功才提交内存），degraded 恢复成为唯一允许的校验后原子替换，坏 backup
  隔离保留原字节后重建；整包导入上限放宽到 192MiB 与导出体量匹配；
  自定义供应商 id 拒撞内置 id / keyId（借密钥闸）；Skill 重复 SKILL.md 直接拒绝；
  索引 journal append + fsync
  成功才提交、seq 代次重放不复活已删条目；出站护栏、出站缓存键含密钥哈希、会话令牌原子写 0600。
- **导演台**：播放舞台唯一驱动 `applyStage`（跨段画面与导出一致）；助手桥 check/run 绑定
  规范参数指纹 + 状态指纹 + 过期，前台判定 fail-closed；撤销日志改 parentId 祖先链；
  非当前工程修改必落盘（工作区修订号脏判定）；写 film 只走 `commit` / `patchFilm`，
  转场 live 拖动先开撤销窗；计费异步身份统一小件 `op-identity`
  （代次 / in-flight 防重 / 规范指纹），生成 / 配音 / 拆分 / 导出 / 导入全覆盖；
  导出捕获快照防切工程串写、取消链与 FCPXML 时长（含 sourceStart）修复。
- **删除快捷键与命令面板**：命令面板与全站命令式快捷键删除，每个动作都有按钮 / 菜单出口，
  copy-guard 登记防回归；保留 Esc、回车提交、列表导航、Tab 焦点序等无障碍与编辑键。
- **前端**：弹窗统一 `DialogSettle` 兑现（切页 / Esc / 按钮同一出口）；注入转义成簇修复，
  链接放行只有 `safeHref` 一份，账单 CSV 公式注入中和；用量等异步吃代次号，
  旧响应不盖新一轮；设置 / 素材库 / 型号偏好保存回真值，不再假成功；
  Net 超时罩到正文读完、重试策略按幂等收紧；轮询并发池 + 看门狗、Blob 回收、
  预取分档（空闲只 prefetch、hover 意图才执行）。
- **测试 / 工具 / 启动器**：判据登记数据化——`tests/registry.cjs` 唯一登记表
  （常驻 86 + 浏览器 70），两条未登记 e2e 接回，`registry-check` 常驻守登记完整性；
  CI 慢车道（每周 + 手工跑浏览器冒烟 6 条 + 视觉 44 档 + 启动器自检，不挡合并）；
  启动器变量死代码、单引号路径插值、端口校验修复；删一次性迁移工具，
  未定义令牌判据并入 static-guards（G15）。
- **主题重构（安静深色）**：令牌换中性灰阶基色、单一靛蓝强调，状态墨取同族深档保对比度
  （四配色 × 深浅逐对 ≥ 4.5）；悬浮 = 中性、选中 = 强调全站收口，新增静态判据
  G26（hover 不引用强调令牌）与 G27（`--pri` 不当文字墨）；覆盖层样式表消灭，
  规则回归属文件；tag / hint / chip 同义组件合并为唯一命名（`.ui-tag.is-*` / `.hint` / `.chip`），
  五态画法全站一份；配色色块预览、冷启动不闪、跨标签同步、页面样式等加载。
  视觉回归基线待真机 Chrome 重打（未伪造更新）。
- **主题真重做（对照 demo 逐组件）**：上一版只挪基色、与旧版几乎无区别，用户指出后重做——
  深色仍由浅色基色 oklch 推导（不写第二份色值），亮度梯子 + 彩度系数实测落 BTC2 区间
  （bg #09090a / panel #0f0f10 / line #202023 / txt #f4f5f6 / acc #7688ff）；
  浅色侧栏灰底拉开层次，卡片圆角 12 + 轻阴影，控件圆角 7 / 高 36，次按钮灰底强描边，
  输入灰底强描边，分段白底选中，标签圆角 6，勾选实心，滑杆与空态按 demo 形态；
  新增 line2 / side / faint 语义令牌，四配色文字/实心两值，对比度全表 ≥ 4.5。
- **前端按 demo 完全重构**（用户 2026-12-22 16:14 决定，立项见
  `docs/进行中-前端按demo完全重构-2026-12-22.md`）：外壳（侧栏 208 白底 / 品牌砖 /
  「页面」分组 / 设置入导航 / 余额小卡 / 主题三档图标分段 / 内容限宽居中 / 页头 72
  毛玻璃）、组件层（按钮 / 标签 / 输入 / 分段 / 开关 / 步进 / 搜索壳 / 卡片 / KPI /
  柱状图 / 表格 / 浮层按 demo 数值，唯一实现 + gallery 同步）、七页拼装
  （`.page-box` 容器、分镜行卡与时间线、工作台左表单右大卡、素材树与大图卡、
  收藏 / 资产紧凑档、用量三 KPI 与每日柱状、设置 rail 与外观卡）三批次落地，
  功能 / 数据 / 接口不动；深色仍由浅色基色 oklch 推导。README 截图换新版实拍
  （七页浅色 + 四页深色）。同步电脑 / 推送等用户确认截图后再做。
- **删除云同步 + 整包去密钥**（用户决定）：WebDAV 同步整族删除（服务端域、`/cloud/*`
  路由、设置页 UI、`.env` 的 `CLOUD_WEBDAV_*`、提示词归档随同步）；存量 `__cloud_*` /
  `sk_cloud_*` 键读到静默清理、旧包兼容读入；整包导出不含密钥（`sk_key_*` 与
  asr / search 手动密钥剥除，标注 `containsSecrets: false`），导入旧包忽略密钥部分、
  本机密钥不被覆盖；本机快照机制不动。copy-guard 登记防回归。
- **完善项（批次 10）**：设置导出取消「含密钥」档（一律不含密钥，导入旧文件凭据键跳过）；
  设置页新增「轮换会话令牌」（旧令牌立即失效，本浏览器自动续上）；大列表 more 模式
  DOM 窗口封顶 12 页、资产库筛选同轮缓存、设置卡片同 HTML 不重建；WSOLA 变速移
  worker（唯一实现主线程/worker 共用，失败回退）+ 字幕布局缓存；启动器端口/主题
  委托 launcher.ps1 无界面口子收敛；z 标尺入令牌、滚动条与卡片皮肤统一。
- **规范与文档**：设计规范收口为 `docs/设计规范.md` 单一真相（AGENTS 只留指针），
  异步身份 / 写入口唯一 / 测试登记 / 文档状态 / 防重复实现规范补齐；
  已完成文档 40 篇归档 `docs/archive/` 并留索引；README 漂移修正；本文件恢复记录、版本升 0.12.0。
- 判据：常驻 86 项、静态存量 247 处登记内只减不增；`npm run ci` 全绿。
  浏览器 e2e 与视觉基线靠慢车道 / 真机验证，不挡合并。

## 0.11.0 — 2026-11-22（生成全部分镜：统一设置重排 + 统一型号多选与按型号自动匹配）

「生成全部分镜」弹窗的顶部「统一配置」与每镜「单独设置」各自成段：统一配置是一块卡（型号池 → 模式 → 声明型配置条 → 一句按型号分布的报数），逐镜的型号 / 模式 / 时长收进折叠，镜头行直接显示生效值。统一型号从单选下拉改成**型号池**（可多选）：池子里的型号是「这一批允许用的型号」，每镜按自己的素材自动匹配出收得下它的那一型，参考模式（输入模式）与首尾帧随匹配到的型号自动落位。
（`docs/archive/已完成-生成全部分镜统一配置-2026-11-22.md`）

- **型号池与自动匹配**：顶部统一型号可多选；每镜按用到的输入 role（首帧 / 尾帧 / 参考图 / 接续上一镜）在池子里挑一型 —— 这一镜自己的型号优先，其次按勾选先后。池里一型都收不下时只拦这一镜（「所选型号都不收开头画面」），其余镜照跑。判据只有 `shot-cfg.js` 的 `matchModelOf` 一份。
- **模式跨型号按 role 签名解析**：各平台 combo id 不通用，统一模式先按 id 命中、再按「这一档收哪些 role」命中，都没有就按该镜的素材让该型号自己回落（`fallbackCombo`）并在报数里记一笔。
- **统一配置项取并集**：同一格在池子里哪几型都有就并成一项（记着哪几型认领它）；值只认用户真填过的（空 = 不统一），不拿声明默认值冒充已统一。某型不认领的那一格在那镜上按它回落并报数。
- **布局重排**：统一配置自成一段（型号池芯片 + 就地展开的按平台分组型号表 + 统一模式 + 整行宽的配置条 + 一句报数）；「按这句改配置」改成底部悬浮的一条；每镜的「单独设置」收进折叠（折叠头写明「跟随统一配置」还是「已单独设置」，镜头行显示生效的型号 / 模式 / 秒数）；**去掉「统一时长（秒）」**（时长只由逐镜自己定）。
- **型号键落盘**：候选上除了裸型号 id 还落 `modelKey`（平台/型号），`resolvedModel` 先认它 —— 两家同名型号不再认到别家去。
- **接续挑型号收进池子**：批量期间接续镜重挑型号只在池子里挑（判据仍是 `chain.js` 的 `pickChainModel` 一份，只把候选集收窄）。
- 判据：`director-shot-cfg` 补型号池那几组（匹配顺序 / 落选原因 / 模式跨型号解析 / 并集与稀疏取值 / 型号键落盘）；`director-genall-takes` e2e 补「多选 → 逐镜匹配 → 报价与提交同源」与「配不上的只拦那一镜」。e2e 顺带修了一处**既有红**：探针把时长声明成离散三档，而时长档只认「区间」声明（公共层那一族不在本次范围内）。

## 0.10.0 — 2026-11-22（生成全部视频：按批 / 按镜设置全部配置）

「生成全部分镜」弹窗现在能像拆分镜审查弹窗那样设置型号与全部配置：顶部「统一配置」一直可见，
每个镜头可展开单独调（默认收起）；弹窗里能一句话改一批，侧栏助手也能批量改并一次撤销全退。
配置仍**只认声明**——选项 / 取值 / 高级三排全从 `Capabilities` / `AdvParams` / `AdvExtras` 现读，
不写第二份配置名清单。（`docs/archive/已完成-批量生成视频配置-2026-11-22.md`）

- **配置条收成一份**：`forms.js` 抽出 `window.CfgStrip`（画 / 接 / 重画各一份，支持 `model:false` / `sparse`），拆分镜审查弹窗与批量弹窗共用；`apply.js` 的适配器缩成转发 `shot-cfg.js` 纯件，`Dropdowns.buildOne` 跳过 `data-native` 紧凑控件。
- **编排层扩面**：`shot-cfg.js` 新增 `applyChoice` / `rebaseToModel` / `writeParam` / `advHtmlOf` / `readAdvOf` / `toggleTopBoolOf` / `copyCfgTo` / `cfgStampOf` / `quoteKeyOfTake` / `changeSpecOf`；`quoteKeyOf` 改从 `AdvParams.SPEC` 取标准字段（`quality` 进报价键）；`quoteArgsOf` 按声明把形状字段的 DOM 字符串折回数值。
- **批量数据链**：`genAllPlan(choices, selection, uni)` 稀疏合并顶部与逐镜配置（`params` 逐键合并，逐镜优先，空值 = 清除）；`cloneTakeOf` 单独深拷贝 `opts/adv`，`applyToTake` 换型号按新声明剪旧键。指纹挪到 `shotBlockReason` / `ensureShotCombo` 读回之后，执行前复核走同一道读回（此前空模式回落会让指纹对不上，两镜只提交一镜）。离散秒数清单里用户点过的时长在批量规划里照旧带着，只带回该型号真收的秒数。
- **报价与提交同源**：删 `chain.js` 的第二份 `takeQuoteKeyOf`，报价走 `quoteKeyOfTake`；提交体补 `quality / format`；填不进型号认领键的统一配置按镜计数并说明跳过，不再用 notes 条数冒充报数。
- **AI 两处入口**：新 Skill `shot-config`（`shot_config.json` 契约，八处登记）负责弹窗内一句话改配置；新纯件 `shot-config-ai.js` 把 AI 回的规格摊进逐镜覆盖。侧栏新增 `configure_shots` 工具与桥 `shots` op，`check` 逐镜预览、`run` 在一个撤销窗口里整批写入。两处都只写规格，不碰提示词 / 镜头名 / 顺序 / 接续 / 参考图。
- **撤销也要落镜像**：`restoreSnap` 以前只写 IndexedDB，`.data/workspace.json` 停在退之前那一版——助手批量写入在本地退干净了，刷新或从数据文件恢复时旧配置又回来；现在撤销 / 重做与保存走同一条 `DataSync.mirrorWs` 出口（并补上快照里原先漏掉的 `groups`）。
- 判据：`director-takes` / `director-shot-cfg` / `director-chain` / `director-genall` / 新 `director-shot-config-ai` / `director-split-ask`；`director-genall-takes` e2e 覆盖统一配置 / 逐镜覆盖 / 高级三排 / 报价与提交同源 / 弹窗 AI / 助手批量写入与一次撤销；拆分镜落地 e2e 回归。基线：`dup-guard` 靠重命名局部短名守住「零新增重复」，未动基线；`metrics` 在每个批次收口重打（距上次基线横跨多个批次，总行数 +5.2%）；首屏预算未动（实跑 949040 字节，新增件都不在常驻脚本里）。

## 0.9.1 — 2026-11-22（拆分镜：平台声明全部动态可见）

修复 0.9.0 的一处断链：`shotModels()` 只把平台组裁成 6 个键、把 `create` 丢了，`shot-cfg.js` 读不到
`create.shapeFields` / `create.topBools` —— 用户让拆分镜「统一随机种子」，AI 回了 `params.seed` 也会被
当成「这个型号没有这一项」丢掉；同时 `{models}` 从不列这三排，AI 连 `seed` 的名字都看不到。
（`docs/archive/已完成-拆分镜全部配置动态可见-2026-11-22.md`）

- **平台组保留整份声明**：`web/director/engine/panel.js` 的 `shotModels()` 改为 `...g.p`，只把 `models`
  换成这一镜筛过的那份。`create` / `pricing` / `inputTemplates` 等平台级声明从入口起就在，
  `entry.group` 不再是一份被裁过的壳。
- **三排声明收成一份**：`web/director/shot-cfg.js` 新增 `extraDeclsOf`（型号布尔 / `create.topBools` /
  `create.shapeFields` 的可见声明 + 取值文本）。`modelsText` / `summaryOf` / `advDeclsOf` 三处共用；
  被 `only` / `need` / `from:'caps.*'` 藏掉的项仍然不列、不发。
- **`{models}` 补满**：拾帧的 `seed 0–4294967295`、`steps 1–12`、`voice_text`（仅 h3_ref2v）、
  `platform_voice 开/关` 等现在会写进型号那一行；VGENV 的 `seed` / `prompt_optimization` 同理。
  平台再声明一格，目录文本自动多出来，不改代码。
- **strict 可用键补三排**：`normalize` 的「这个型号可用的键」现在包含型号布尔 / 顶层开关 / 形状字段，
  助手 `configure_shot` 被拒时能看见 `seed` / `steps`，不再只看到标准字段。
- **Skill**：`split-script` / `split-follow` 各 +1 版，新增「用户要求全片统一的参数每一镜都要写进 `params`」；
  `npm run build` 重生成 12 份正文副本。
- 判据：`tests/director-shot-cfg.mjs` 加 seed 进目录 / 归一 / 摘要 / 高级区与 strict 可用键；
  `tests/director-board.mjs` 加 seed 落候选；`tests/director-chain.mjs` 加拆段继承 seed；
  `tests/e2e/director-split-landing.cjs` 的桩方案每镜写 `params.seed`，断言系统提示含 `seed 0–4294967295`、
  高级区有 `[data-sf="seed"]`、落盘后三镜 seed 一致。

## 0.9.0 — 2026-11-22（拆分镜按镜头选型号与配置）

拆分镜的 AI 在出方案时能**按镜头选视频型号、读取并填写该型号声明的全部配置**，审查弹窗里每行可以
直接改型号与配置，AI 助手也能读型号目录、改某一镜的配置。核心是「**只认声明，不写死配置名清单**」：
型号声明里任何数组型、非结构键都自动成为配置项 —— 平台新增一格配置，`{models}` 文本、审查弹窗、
助手目录、提交体与报价体一起出现，不改代码。（`docs/archive/已完成-拆分镜型号与配置-2026-11-22.md`）

- **公共层先动态化**：`AdvParams.plan({dynamic})` 扫声明里的通用配置（`STRUCT_KEYS` 只排声明结构，不是配置白名单），
  返回 `extra`（真发出去的那一份）与 `dynamic`（配置项清单）；不传 `dynamic` 时行为逐字不变。
  `Capabilities.scopedOptions` 改为「凡是这个型号声明过的键都跟随模式覆盖」；`AssetLib.estimateCost`
  的报价体加泛型 `params` 通道（与 `Api.createBody` 同一立场，空值不发、已映射的键不重复写）。
- **唯一编排层 `web/director/shot-cfg.js`**：`catalogOf` / `modelsText` / `fieldsOf` / `normalize` /
  `summaryOf` / `applyToTake` / `quoteArgsOf` / `quoteKeyOf` / `advDeclsOf` / `advCtxOf`。
  它不维护任何配置名清单，选项与校验仍只走 `Capabilities` / `AdvParams` / `AdvExtras`。
- **型号与配置的持有者是候选**：`take.opts` 存通用配置，`take.adv` 存三处高级开关；标准字段落点仍由
  `AdvParams.SPEC` 决定。拆分镜只写 `defaultTakeOf(sh)`，`cfg = null` = 不动这一镜。
- **Skill 契约**：`split-script` / `split-follow` 各 +1 版，新增 `{models}` 段与 `model` / `params` 字段；
  `params` 是开放对象（键与取值照 `{models}` 抄），时长只写顶层 `duration`，条数由用户控制。
  `board-vars.js` 与 `TextAI.SKILL_VARS` 补 `models`；`npm run build` 重生成 DEF 与契约副本。
- **链路**：`board.js` 收 `model` / `params` 并在清单正文里印「型号：…」；`apply.js` 先归一
  （`normalizeItems`）再拆长镜头，落盘只写带 `cfg` 的行；`chain.js` 按**所选型号**的上限拆段、段继承整份配置、
  不收首帧的型号按「第 1 段保留 / 整条接续镜回落」处理；`estimate.js` 的整批估价改成按 `quoteKeyOf` 分组
  （文案「按各行所选规格估算」）；`gen.js` 把 `take.opts` 并入提交体的 `params`。
- **审查弹窗**：`forms.js` 的 `openBoard` 接受可选适配器 `o.cfg`（只有导演台传），每行正文下面画一条
  压缩配置行（型号按平台分组 + 声明里每一项 + 「高级 (N)」），改型号只重画这一行的配置条；
  `snapshot()` 带 `cfg` / `base`，`estSig` 把型号与配置算进指纹（改配置就重问价）。
- **助手**：只读 `shot_models`（与 Skill 的 `{models}` 同一份文本）；写 `configure_shot`
  （`ACTION_META` = write / DIRECTOR / undo_edit，`params` 是开放对象）；桥新增 `shot` op
  （strict 校验 → 撤销窗 → `applyToTake` → 重画 → 落盘），`context()` 的当前镜补「当前配置」。
- 判断据：新增 `tests/director-shot-cfg.mjs`（装真 `gen-forms.js`，用虚构的 `looks` 键证明零改码流转）；
  `tests/director-board.mjs` 补快照带配置 / 解析原样 / 落盘只写带 cfg 的行；`tests/director-chain.mjs`
  补「按所选型号上限拆 / 段继承 / 首帧回落」；`tests/assetlib-cache.cjs` 补报价与提交两条泛型参数通道。
  `tests/spa.cjs` 首屏字节登记 +17.1KB（原因已写）；`tests/all.cjs` 登记新判据。

## 0.8.0 — 2026-11-22（拆分镜素材范围：默认不新建素材）

导演台「拆分镜」的**素材范围**多一档「不新建素材（不碰素材库）」，并把它设为默认落点 ——
这一趟不往素材库建新档，也不再问 AI「哪些主体要新建」（省一次文字 AI 调用）。
选了别的档位时另给一颗「不新建素材」勾选框：默认不勾（= 允许新建 = 旧行为），勾上则这一趟不建新档。
（`docs/archive/已完成-拆分镜素材范围不新建-2026-11-22.md`）

- **两轴分开**：导入哪几个已有素材（整个库 / 分组 / 不导入）与建不建新素材是两件事。档位与勾选框的判据只有 `web/director/split-assets.js` 一份（`NO_NEW` / `scopes` / `resolve` / `last` / `lastNoNew` / `noNewOf`），库为空时这一行照样画。
- **不建新档时那一段整段跳过**：不问 AI「哪些要新建」（`board_assets` 那一次调用不发生）、审查弹窗不画「待建素材」块、不建档、不写 `@待建:` 占位符（接线在 `web/director/engine/apply.js`）。
- **旧默认迁一次**：旧版自动存下的 'none'（不导入但 AI 自己起名 → 会建新档）在首读时迁成新默认，旗标 `dir_asset_scope_migr` 只记一次；之后用户自己挑的档位照旧生效。
- **公共表单加「勾选框」字段类型**：`web/ui/forms.js` 的 `values()` 与确定取值都读 `.checked`（不是 `.value`），弹窗内那一行的样式在 `web/styles/ui.css`（令牌化，勾选框不进输入框那档满宽规则）。
- 判断据：`tests/director-split-assets.mjs` 补新档位 / 默认落点 / 空库两档 / 旧默认迁移 / 勾选框语义 / 不喂素材六组断言；`tests/e2e/director-split-landing.cjs` 改为显式写档位（免得被迁移走），并加一段「新默认下没有待建素材块、不问 AI、素材库一条不多」的断言。

## 0.7.0 — 2026-11-21（润色双稿与双语提示词存显）

AI 润色对齐拾帧「H3 规范优化」：一次调用输出「主稿（填入提示词）+ 对照稿（对照阅读）」，两稿随任务归档落本地，任务卡与详情默认显示中文、可切英文（`docs/archive/已完成-润色双稿与双语存显-2026-11-21.md`）。

- **切分器唯一实现 `web/domain/polish-bi.cjs`**（UMD 双模式）：约定主稿结束后单独一行 `【对照稿】`，流式只把主稿上屏（半截标记不上屏、对照稿阶段提示「对照稿生成中…」）；找不到标记 / 主稿为空 / 中途停止 → 整份回主稿，单稿 Skill（纯朗读稿）零改动兼容。`TextAI.splitBi` / `biStream` 只转发，`AiStream.bi` 是切分与面板落点的唯一组装（工作台三档 / 导演台单镜 / 配音行 / 润色全部文案四条链共用）。
- **四份 Skill 正文两段式**：video-prompt v3（英文主稿 + 原话语言对照，台词与画面文字保留原语言）、image-prompt v3（中文主稿不变 + 英文对照）、voice-script v2（条件双稿：纯朗读正文单稿原语言；带风格 / 背景描述才双稿，对照稿里说话部分逐字照抄不翻译）、follow-edit v2（按 `refLang` 跟随两段式，没配对照稿明说不要标记行）。
- **两稿都落本地**：归档 md 新增 `## 对照稿` 段与 `lang` / `alt_lang` front matter，`_index.json` 行带 `pl` / `pa` / `pal`；工作台润色与「H3 规范优化」采用后对照稿进提示词草稿（`studio_promptalt_<type>`），提交时随任务归档（`api.js` create 归档透传）；导演台候选（单镜润色与润色全部文案写入经 `setTakePrompt`）与 `submitCandidate` 归档同样带双稿。归档形状不迁移：旧文件没有对照稿段 = 单稿，天然兼容。
- **显示默认中文可切英文**：公共口径 `Wb.promptViews` 一份 —— 任务卡 `.tprompt` 与详情 `.det-prompt`（含回源）在双稿时出「看英文稿 / 看中文稿」切换钮，复制跟随当前那份；资产库卡、收藏标题、灯箱详情同口径。对照稿从归档缓存回源补显示（`Api.promptAltFor` / `promptAltFullFor`，PromptLog 的另一半缓存）。
- 判断据：`tests/polish-bi.mjs` 19 条（切分 / 单稿回退 / 流式 / reasoning 直通）；`tests/spa.cjs` 首屏字节登记 +8.8KB（AiStream.bi / 参照块 setRef / 对照稿缓存，原因已写）；A5 登记 workbench→Api 补一条门面读法。

## 0.6.0 — 2026-11-21（拾帧接口全量接入：catalog / ledger / assistant / 配音 / steps）

「这家没有开放的型号列表接口」那句兜底提示就此消失：拾帧文档接口表里剩下的四个能力全部按声明接入
（`docs/archive/已完成-拾帧接口全量接入-2026-11-21.md`），对外仍只走 `endpoints.*` 声明与 relay。

- **型号能力来自 `GET /v1/catalog`**：三家拾帧 provider 声明 `endpoints.models` +
  `modelsShape:'shizhenCatalog'`（quality_tiers / duration → 档位与默认值），`modelsGrow:false`
  让上游清单里 18 个没声明过的型号（film_assemble / krea2_* / `*_base` 变体…）不进下拉；
  `routes/capabilities.js` 按同一判据只回声明内型号（回包 152KB → 12 行）。
- **消费明细进用量页**：`endpoints.ledger` + `ledger` 声明块（字段读法全在声明里），
  余额卡下新增「平台消费明细」面板——本月默认、日期范围、汇总、明细表（金额正负分色、任务号进 title）、
  「导出 CSV」按 `&format=csv` 拿平台原文落文件。
- **H3 规范优化进工作台**：新公共件 `web/domain/prompt-tools.js`（`promptTools.optimize` 声明驱动：
  建单 → 按 `retry_after_seconds` 轮询 → `draft_en`/`draft_text`，幂等键进体、免费）；视频台 H3 型号
  出「H3 规范优化」，英文稿替换提示词（走手打同一条链）、中文稿进 `InlinePolish.show` 新增的
  可展开参照稿块（`o.title` / `o.reference`，与 AI 润色同一块面板）。
- **h3_ref2v 平台配音**：`options.bools.platform_voice`（BOOL_ZH「平台配音」）+「声音原话」字段
  （`only.when.model` 门控，工作台与导演台的 adv 上下文都带 model）；`create.voiceDub` 声明让
  `createBody` 折算出 `params.voice_audio:[1..N]` 与 `params.voice_texts`，裸界面字段一律不发。
- **catalog 披露的新参数**：h3 视频高级设置新增「生成质量」`params.steps`（1–12，平台默认 6）；
  图片侧 zimage / qwen / firered 三个自由宽高型号补 `negative_prompt` / `steps`(1–100) / `cfg`(0–30)，
  `whenMatches` 扩成数组任一命中（门控一处、声明驱动）。
- 判断据：`tests/providers-validate.cjs` 补 modelsShape / modelsGrow / ledger / promptTools / voiceDub
  合法与非法 fixture；`tests/assetlib-cache.cjs` 补 voiceDub 折算三条（真 api.js 看实际体）；
  `tests/spa.cjs` 首屏字节登记 +1.7KB（capabilities 归一化 + 润色面板扩展，原因已写）。
  `REGISTRY.version` 26 → 27；数据基线无变化。
- 真跑验收（用户确认金额，实扣 ¥0.34）：`zimage_first_frame` 出图（PNG）、`tts_voice_design` 音色卡（WAV）、
  `h3_ref2v` 配音单 480p/5s（`params.steps:8` + `voice_audio:[1]` + `voice_texts` 平台全收，实扣 ¥0.20 + ¥0.02 配音费，
  产物 MP4）；`ledger` lines 与面板字段逐条对上。两处只有真跑/真开页面才暴露的缺陷：
  `paintAiBtns` 漏登记 `R.h3PolishBtn`（工作台接线 null 崩、整段初始化断链）与 `needs` 补载缺
  `NEED_GLOBAL` 登记（脚本根本不发，`PromptTools` 永远缺席）。
- 未做（有意）：`GET /healthz`（不在文档接口表）；catalog 里 `width/height` 自由画幅（与
  quality × aspect_ratio 体系重叠，语义未实测）。

## 0.5.0 — 2026-11-21（后端热点优化：四个批次，技术栈不动）

四个真实瓶颈逐批落地（`docs/archive/已完成-Node后端热点优化-2026-11-21.md`），对外接口 / 路由 / 数据形状一个都没变。

- **盘对账走树挪进 worker 线程**：新增 `server/scan-worker.js`（走树与 fid 算法唯一实现），
  大库每 30 秒一次的 100~300ms 主线程阻塞归零，一批落空只翻一趟整库（epoch 单飞）；
  `localSigOf` 改异步读头尾。读取路径（`localFileFromEntry` / `localAdopt` / `localAliases` 等十余枚）异步化，
  调用面逐处补 await；`/getv` `/fetch` 的本机命中改请求开头预取一次。
- **FCPXML 打包流式化**：`zip.js` 新增 `createZipToFile`（旁挂临时文件两段式，deflate 走 libuv 池），
  media 只拷盘不进堆；`handleBundle` 响应改从盘上流式回。导出大包不再冻结整个代理，
  内存峰值从「整包」降到「管道几块 chunk」，产物与旧实现逐字节一致。
- **state.json 写路径减负**：逐键序列化碎片缓存（每次写只重转义变更键，输出与 `JSON.stringify`
  逐字节一致，checksum 兼容旧格式与云同步指纹）；同内容写跳过整包落盘、不顶新 mtime。
- **relay 大请求体流式直通**：超 2MB 的 POST/PUT 请求体 req → 上游管道，128MB 级上传的堆峰值归零；
  上游提前回话停泵、响应发出后不受请求体断流影响；GET 与小体保持缓冲路径（重试要重放整份）。
- 零散：静态预热并发 4→5（预算仍 4 秒）；会话比对改 `crypto.timingSafeEqual`。
- 判断据：新增 `tests/scan-worker.cjs`（签名两把尺子逐字一致 / worker 往返）、`tests/relay-stream.cjs`
  （直通 / 断开 / 提前回话）；`zip.cjs` 加流式与字节对照、`data-hub.cjs` 加序列化对照与跳写判据；
  `npm run check` + `npm run test` 每批全绿。数据基线无变化，不用重打。

## 0.4.0 — 2026-11-20（接入拾帧：视频 / 图片 / 音频三档）

三张 provider 共用一把 `SHIZHEN_API_KEY`（`keyId:'shizhen'`，各一段独立 relay）：视频 4 型号、
图片 5 型号、音频 3 型号，覆盖上传 → 下单 → 轮询 → `pickup_url` → 落本机的全链路。

- 公共层按声明扩展（别家零改动）：幂等键进请求体（`create.idempotencyBody`）、原始字节上传
  （`create.upload.style:'raw'` + relay 读体上限）、`retrieve.taskFallback` 与只在 done 换地址、
  报价金额字段（元）/ 尺寸预设换算 / 素材种类排序、`balance.style:'field'`。
- 语音工作台新增两种「音频方式」（背景音乐、分句配音）与异步音频通道，全部由 `tts.modes` /
  `tts.async` 声明驱动；没声明这些的平台（MiMo/MiniMax）界面与行为一字不变。
- 无任务列表接口，历史由本机资产库承担；REGISTRY v25 → v26，`PROXY_VERSION_MIN` 同步。
- 判断据：`node tests/providers-validate.cjs`、`npm run check`、`npm run static`、`npm run test:fast`
  全绿。首屏字节判据按惯例追加两段登记（S1 +7.2KB / S4 +6.8KB，实跑 911555 / 上限 913000）。

## 0.4.0 — 2026-11-20（跟随系统图标换监视器）

左下角那颗主题按钮的「跟随系统」档换了图标：半边实的圆（◐）换成**一台显示器、
屏幕右半暗** —— 「由这台机器定日夜」比半圆更好认，与日 / 月同一笔画家族。

- 图标只改 `web/ui/ui.js` 图标表的 `auto` 一处（侧栏主题按钮与设置页共用那一份）。
- 基线重打：图标出现在每一页左下角 → `UI_VISUAL_WRITE=1 node tests/e2e/ui-visual.cjs`
  重打全部 44 档；`theme-modes` 判据只锁三档图标互异、不锁形状，无需改判据。

## 0.4.0 — 2026-11-19（素材库三栏重构批次）

素材库整页交互模型推倒重来：从「两栏 + 浮动检查器 + 整屏详情层」改为**三栏主从**——
目录轨 + 卡片网格 + 右侧常驻素材面板，点卡即选中、选中即编辑。「看一条素材」
从三个入口、两层跳转收敛成一个地方。

- **三栏主从**：点一张卡 = 选中，右栏面板立即载入这条素材的完整档案就地编辑
  （资料 / 画面 / 角色资产 / 声音 / 使用关系分区单列，各自可折叠，生成跑进来时对应
  分区自动展开）；面板收起时网格回两栏。≤1100 面板改从右侧盖上来（带 scrim），
  ≤900 目录轨仍是抽屉，「只出声」的角色不画画面与资产两区、场景没有资产与声音。
- **新建也在面板里**：「＋新建素材」开草稿态（建档前不写库），建档后自动选中这条新的。
- **卡面增强**：悬停浮出快捷动作条（出图 / 试听 / 删除，删除与面板脚部共用同一套
  两段确认）；状态徽标补候选张数与声音来路（`Cast.voiceTag` 那一份）；点卡本体 =
  选中，**再点同一张 = 收起面板**；缩略图点开灯箱；拖卡仍是引用载荷。旧的卡底
  常驻「编辑 / 删除」动作行撤掉；卡面圆角收到 `--radius-6`，卡宽固定（`--sz-card`
  整档轨道，面板开合只改变列数、卡面大小不变）。
- **编辑顺手修的两处**：字段落库后卡面跟着刷（旧页详情里改字卡面不跟）；分组输入框
  接上真 datalist（旧的那份没有 id，从没被引用过）。
- **数据与跨页契约一件没动**：`char_lib` 形状、`Chars.Pipe / Cast` 签名与 data-act 名字、
  批量五件事、`char_pending` 任务认领、改名回填、`wb:char-pic`、拖拽载荷、生成位
  「当场挑不落本机」全部照旧；导演台 / 工作台 / 助手对素材库的读法零改动。
- **判据**：`tests/selfcheck.cjs` §8 重写（新增「看一条素材只有一个地方」——
  mat-insp / md-layer / createDetail / toggleInsp / paintInsp 不许回来）；
  `tests/e2e/viewport-clicks.cjs` 素材库探针改点卡直达面板量还位；
  `web/core/page-context.js` 快照改面板在选状态。
- **基线重打**：素材库页面重画 → `UI_VISUAL_WRITE=1 UI_VISUAL_PAGES=chars` 重打 4 档
  （总档数仍 44）；metrics 严档复核总行数 0.0%，基线不动。

## 0.4.0 — 2026-11-19（左栏主题三挡）

左下角那颗亮暗按钮多一个「跟随系统」挡位 —— 点一下换一档，三档轮着来；与设置页
「外观与界面 → 日间 / 夜间」同一个键、同一套三档、同一个解析口。

- **左下角**：那颗按钮从「亮 / 暗」两档变成三档（浅色 → 深色 → 跟随系统 → 浅色），
  点一下换一档。按钮上写着当前那一档的名字（浅色 / 深色 / 跟随系统），图标跟着换
  （日 / 月 / 半边实的圆 —— 新加 `auto` 这枚）；窄形态只留图标，悬停出那一档的名字。
- **解析口径不动**：主题两根轴仍只有 `web/shell-boot.js` 的 `__themeApply` 一处（跟随系统在那里
  解成 light / dark，`data-theme` 里永远不出现 system）；侧栏只负责把**偏好那一档**画出来，
  钩子 `__sbThemeIcon` 改名 `__sbThemePaint`（它画的已经不是一颗日 / 月图标，而是当前那一档）。
- **判据**：`tests/e2e/theme-modes.cjs` 的 ⑤ 那一段改成三档轮换（点一下换一档、名字与图标跟着走、
  跟回系统、坏值回落写回缺省档），并加一条「设置页改完，左下角那颗按钮跟着变」。
- **基线重打**：左下角变了 → `UI_VISUAL_WRITE=1 node tests/e2e/ui-visual.cjs` 重打 44 档
  （`tests/fixtures/visual/fingerprints.json`）。

## 0.4.0 — 2026-11-18（删除建模台批次）

整个建模台下线，产品从 8 个页面降为 7 个（侧栏 6 + 设置）。**只删代码，不删用户数据**：
`下载\成像\白膜\`（模型 / 场景文件）、`.data/model-index/`（索引）、本机资产账与密钥全部原样保留；
历史方案文档（`docs/`）与本文件的历史条目不动。

- **删除范围**：路由页 `model.html`（`web/pages/model.js` + `dock.js`、`web/render/model.js`、
  `tools/vue-templates/model.html`、`web/styles/spa-model.css`）；三维运行时 `web/model3d/`（19 个模块）；
  three.js vendored 依赖（`web/vendor/three/`、`three.LICENSE.txt`、`tools/vendor-three.cjs`）；
  `/model3d` 本机路由（`server/routes/model3d.js` 与 `server/app.js` 装配）；
  助手建模动作与写入桥（`chat-tools.js` 的页面能力声明生成机制、`bridges.js` 的 `declare`、
  `text-ai.js` 的 `DEF.model3d` / `model3d.json` 契约、`skills/model3d/`、`data-hub.js` 的 `CONTRACTS`）；
  工作台 / 导演台的「建模」回传入口（`toModelBtn`、`modelhandoff.js`、`Model3D.handoffTo` /
  `consumeModelHandoff` / `__directorModelHandoff`）；素材选择器的「3D 白膜」来源与快速弹窗
  （`asset-picker.js` 的 `want3d`、`.mq-*` 样式与 `--sz-mq-*` 五枚令牌）；设置页「建模台」卡
  （`sk_model_vframes` / `sk_model_vframe_n` / `sk_model3d_` 键族，旧键进 `LEGACY_KEYS` 精确清理）；
  `media-export.js` 只被建模出图调用的 `exportCanvas`；一次性迁移 `tools/migrate-model.cjs`。
- **数量变化**：视觉回归 48 → 44 个画面（`UI_VISUAL_WRITE=1 node tests/e2e/ui-visual.cjs` 重打
  `tests/fixtures/visual/fingerprints.json`）；e2e 判据 68 → 66 个 `.cjs`；Skill 契约 13 → 12 份；
  `metrics-baseline.json` 与 `dup-baseline.json` 已随删码重打。
- **vendored 依赖**只剩三类：Vue / mediabunny（含 AAC 编码器）/ ASR（transformers + ONNX Runtime）。
- 参考项目一节删掉 agentic-3d-director（只被建模台参考）。

## 0.4.0 — 2026-11-19（文案硬约束）

「尽可能减少文案，让组件本身体现功能」写入硬约束，不再靠自觉（范围 = 所有文案所有组件）：

- **新判据 `tests/copy-guard.mjs`**（常驻池，npm run test）四条：① 已删的组件外说明行（「这一档收：」
  「放哪一批素材就是哪一种请求」「换模式只改」）与 `comboScopeNote` / `modeHead` 标识符全项目
  不回归；② 点按指引不进文案（「点这里」「点击选择」已删，可点击性由光标 / hover 表达）；
  ③ 磁贴数量句两头写死（`已有 3 / 9` 字面量对）即红 —— N 现算、max 现读能力声明；
  ④ 磁贴渲染层（panel.js / studio.js）非注释行不得把「≤ … MB」写进字符串 —— 大小只有
  `ruleText` / `fmtBytes` 一份出处。
- **本轮修复**：候选占位卡的「点这里新增」删掉（加号 + 「还没有候选」就是全部说明）、
  润色停止按钮 title 去掉「点这里停下」。
- **AGENTS.md 文案节**写入规矩（直说，不做防御性描述）：「组件本身应该体现功能；文案只补
  组件表达不了的。」附判据指针 `tests/copy-guard.mjs`；条目本身也不许做防御性描述
  （判据第 ⑤ 条守着）。
- **全项目巡检**：UI 层字符串零写死大小、零写死数量对；保留项均为组件表达不了的功能语义
  （icon-only 按钮的 title、阶段状态句、对话框后果说明、多步流程说明）。

## 0.4.0 — 2026-11-19（磁贴限量全量与样式同源）

- **全部素材磁贴显示大小与数量限制，数值全部来自 API 声明**（`Capabilities.rule` / `ruleText` /
  `inputTemplate`，不写死）：导演台参考图加号磁贴补上大小说明，开头画面 / 结尾画面空槽改
  「已有 0 / 1 张 · 图片 / 视频，≤ 10 MB」；参考视频 / 参考音频上一批已改「已有 0 / N 段 · …」。
- **工作台三栏对齐同一句式**：磁贴数量空槽也写（以前只在已有素材时才写），并带单位
  （图片族「张」、视频 / 音频「段」）。
- **样式同源核对**：`.adv` / `.asset-slot` / `.slot-wide` / `.assets-grid` 只定义在 ui.css 一份，
  导演台右栏（画面高级设置 / 高级设置两块）与工作台三栏共用，无页面级重复定义。

## 0.4.0 — 2026-11-19（文案收纳进组件）

- **删「输入模式」说明行**：「这一档收：结尾画面 ≤1 · … · 放哪一批素材就是哪一种请求」整行
  从导演台与工作台摘除（`comboScopeNote` 与芯片行尾的「换模式只改…」说明句一起删，
  `audio_guide` 这类未翻译角色名不再漏进界面）——素材槽磁贴自己写着「已有 N / max」，
  组件本身就是说明。
- **磁贴自带限量**：参考视频 / 参考音频空槽改「已有 0 / N 段 · MP4 · ≤ 200 MB · 需含音频轨」
  （上限现读能力声明 `caps.roleMax`，与提交拦截同一把尺）；开头画面槽缩短为「首帧 · 点击选择」
  （选视频取尾帧的说明在挑选器里）；画面高级设置的参考图说明精简。
- 工作台素材槽本来就是「已有 N / max」，不受影响；`ui-visual` 48 画面过，基线不用重打。

## 0.4.0 — 2026-11-19（导演台范围分层与弹层修复）

- **灯箱在模态表单里看不见**：showModal 的 `<dialog>` 在浏览器 top layer，body 下的灯箱永远被表单盖住
  （拆分镜点随附素材预览就是这一幕）。打开时屏上有模态对话框就把灯箱节点搬进那张对话框（同一节点
  搬移，img / video 不重载），关掉搬回 body；Esc 只关灯箱，不把借宿的表单一起关掉。
- **「生成全部分镜」范围弹窗两级**（与润色范围弹窗同构）：镜头行管名下所有候选（头上的勾一键
  全开 / 全关，半选有半选态），候选一条一行逐条勾，「按张数补建 N 条」整行开关；
  按勾选重建 takes / fresh / counts 三份账再报价与提交，依赖级联照旧。
- **顺序条展开钮**：chevron 改为描述内容去向 —— 这一栏钉在栏底、展开是往上长，收起态画朝上、
  展开态画朝下；展开钮从叠在卡片上改成兄弟列（收起 / 展开都不压卡、不误触）。
- **候选条按钮簇**：右侧「展开 / 上一条 / 下一条」的容器从胶囊（椭圆）改圆润方（--radius-6）。
- **判据**：`split-pics-form.cjs` 加灯箱借宿模态与 Esc 一档；受影响 e2e（genall-takes / chain-auto /
  ui-shared / ui-visual）全过，基线不用重打。

## 0.4.0 — 2026-11-19（拆分镜统一格式批次）

拆分镜不再分「接着往下拆 / 修改现有分镜」两档：**一份输入、一份输出、一条落盘链**。

- **统一格式**：AI 拿到带 `ref` 编号（s场-镜）的现有分镜清单 + 用户输入，回**一份完整方案** ——
  改哪一镜就带它的 `ref` 原地改（写完整新提示词），新镜头不带 ref 按场景名归并追加；
  没被提到的现有镜头**原样保留**（统一格式不做删除，AI 漏抄不会误删已生成内容）。
  `board_edit` 契约与 `boardPlanOf` / `applyBoardPlan` 两条 changes 链删除（连同 Skill、
  服务端 contract 白名单、设置页条目一起摘干净）；`boardFullItemsOf` / `applyBoardFull`
  是新的解析与唯一落盘点（`web/director/board.js`）。
- **拆分镜不再产出台词 / 说话人**：契约、解析、审查弹窗（`lineEditable` 一组控件）、落盘全部摘除；
  产品里 `sh.line` / `sh.lineWho` 本身保留（右栏配音那族不受影响）。快照与清单正文不再喂台词。
- **自动命名三件**：短片还是「未命名短片」这一族 → 取 AI 回的 `title`；首场还叫「场景 1」→
  改成方案首行的场名（场景图与 sceneLibId 跟着归并走）；没动过的占位首镜（`isUntouchedShot`）
  被拆分结果覆盖。判据在 `board.js` 纯函数 + `tests/e2e/director-split-landing.cjs`。
- **随附素材收图片 / 视频 / 音频**：逐件过 `TextAI.prepareMedia` 能力闸（型号不支持的照实报
  「没带」，不给 AI 看）；可挂镜的只有图片（图 N 按 mediaLegend 的序号）；表单缩略点开走公共灯箱，
  审查行上的随附图缩略同样可点开。PromptForm 的 pics 字段加 `kinds` / `view`（公共层，ui.css 同步）。
- **@挂图修复**：`bind` 的认名改**最长前缀匹配** —— `@小雅，撑伞` 的标点尾巴、`@小雅（角色）` 的注记、
  `@小雅丽` 与 `@小雅` 的长短名都分得清（以前整段 token 当名字查库，查不到就静默丢）。
  选中清单之外的名字回退全库认领；二级资产名只认 `@名字·资产名` 中点写法。
- **素材出图 / 手动传图后自动补参考图**：`wb:char-pic` 监听从「还有 @待建: 占位的镜头」扩成
  **占位 ∪ 按名引用**（`SplitAssets.shotsReferencing`）—— 拆分时挂不上图的引用、后来才出图 /
  手动传图的素材，这一刻自动补挂（去重，重复安全）。
- **批量三入口重构**：左栏改两颗同宽通栏按钮（生成主钮实底 / 润色副钮描边，分裂按钮浮层删除）；
  「生成全部分镜」先出**范围弹窗**（芯片筛选 + 逐镜勾选，bad 置灰带原因，依赖级联收窄），
  勾完才报价与确认；「润色全部文案」范围弹窗加「发给 AI 的备注」，范围确认后先走一轮**整体问答**
  （听设置的问答开关 + AI 决定要不要问，回答对整批生效，润色契约补了这一条）。
- **接续等待提示**：生成全部分镜里挂着接续的镜头在左栏行、顺序条、候选占位、中栏空态
  都显示「等待上一镜生成中（等「上一镜名」出画面再接尾帧）」；上一镜出画面后自动取尾帧提交
  （调度链原有，`director-chain-auto.cjs` 钉着）。
- **生成期性能**：左栏轮询改 `renderScenesLive`（结构签名没变只就地改进度条，不再每 3 秒整列重建）；
  顺序条与左栏同一把签名尺；progress-only 的轮询轮次改 10s 慢保存（不再每轮整份工作区序列化 +
  镜像 POST）；`chainModelList` 加 5s TTL 记忆（wb:cap-ready 失效）；「生成全部分镜」按钮去抖 600ms → 1.5s。
- **判据**：`tests/director-board.mjs` 重写（ref 快照 / 统一格式解析与落盘 / 命名判据）、
  `tests/director-split-assets.mjs` 扩认名八例、`tests/director-split-ask.mjs` 摘 board_edit 断言；
  `tests/e2e/director-split-landing.cjs` 新增，`split-follow-live` / `split-follow` / `split-pics-form` /
  `director-genall-takes` / `director-chain-auto` / `director-polish-all` 按新链与新界面同步。
  视觉基线不用重打（导演台那一档的画面不进基线 crop）。

## 0.4.0 — 2026-11-17（导演台候选镜头批次）

导演台的「画面」层退役了：**一镜 = 一组候选镜头**，每条候选自带描述与拍摄配置。

- **「画面」层退役**：`sh.prompt`（画面基准）与「候选沿用画面」那种 `c.prompt == null` 的回落一起去掉。
  镜头只留公共信息（名字 / 台词 / 说明 / 张数 / 候选表 / 选用）；描述与拍摄配置（型号 / 档位 / 画幅 /
  时长 / 参考文件 / 关键帧 / 接续标记）全部住在候选身上。`c.dur` 是**请求**时长，`c.duration` 是产物时长 ——
  以前占位把请求时长塞进 `duration`，那处混用拆开了。旧工程由 `sanitize.js` **一次性**转形状
  （描述与配置下沉到每条候选、旧的「沿用画面」冻结成当时那一句、缺默认候选就补一条）；
  已生成的画面、状态、选用、裁剪一个字节都不动。
- **「生成全部分镜」就地更新已有候选**：那一镜已有的待生成候选**就地**从「草稿」改成「创建中」，
  不再另建一张 auto 占位卡；张数不够（这一镜设的条数大于已有草稿数）才**补建克隆**
  （克隆自默认候选，带全套配置，不是替代品）。报价 / 确认 / 执行共用同一份计划快照。
- **＋候选 = 克隆当前那条**：提示词与全套配置一起复制，新增的是一条完整的候选镜头。
- **切候选整栏换**：右栏那一栏的**作用域是当前候选**（型号 / 档位 / 画幅 / 时长 / 参考文件 / 关键帧），
  切候选不再只换提示词框。
- **接续链按候选**：接续标记在候选上；上一镜的尾帧取它的「参考候选」（选中的那条 → 最早创建的成功候选 →
  最早创建的那条），确定规则，不随候选数组排序漂。
- **拆分镜文案闸门放宽**：两档（拆一份新的 / 接着往下拆）都**只挡空** —— 以前共用一条 20 字下限，
  「再加一个特写」这种短要求根本发不出去。判据在公共层 `web/director/split-form.js`。
- **剧本稿与项目包换格式**：剧本稿逐条候选（不再有「画面：」那一行），**旧稿不再解析**；
  项目文件升 v2（每条候选带一份完整配置），**v1 包不再导入**。
- **收尾**：右栏参数回写（`put`）与画面生成（关键帧 / 参考图 / 时长）都改读候选配置，提交与发送前
  预览也按**被提交的那条候选**取编号与素材；旧镜头级配置在 `sanitize.js` 一次性下沉后不再读，
  也不再替平台先编 `fast` / `768p` / `16:9` 这类默认档（空着由型号声明补齐，补齐才算「程序填的」）。
  工作台切类型（整栏内容换掉）走 `Wb.viewport.keep` 的新 `opts.absolute`，按像素位还原而不是按锚点；
  侧栏导航的矮窗断点从 780 提到 820，并在 ≤720 再收一档行高（661 那种刚过余额压缩线的高度也放得下）。
- **判据**：`tests/director-takes.mjs` 重写（候选语义 / 克隆 / 批量口径 / 旧形状转换）、
  `tests/director-split-form.mjs` 新增、`tests/e2e/director-genall-takes.cjs` 新增（批量就地更新、
  不新建卡）、`tests/director-chain.mjs` / `director-board.mjs` / `director-board-assets.mjs` /
  `director-split-assets.mjs` / `director-script.mjs` / `director-project-pack.mjs` 按新形状同步；
  开机静默 / 装配窗口两条 e2e 改读候选配置与 `state.json`，项目文件与 Skill 判据按当前文案同步。
## 0.4.0 — 2026-11-17（资产列表批次）

视频那一批「永远生成中」修掉了。根因不是任务还在跑，而是**产物地址被平台收走了**（VGENV 实测
`status:succeeded` + `progress:100`，但 `output` 整段是 `null`）：列表层以前把「成功却没有任何产物字段」
一律当接口竞态写成「生成中」，于是这批任务永远转圈、刷新也不自愈。

- **列表层分三档**（`web/domain/assetlib.js` 的 `normalizeRaw`）：① 本机账里有这条任务**唯一一份**视频 →
  当场当本机资产、卡片直接播本地文件（本机号当唯一身份，mirror 记着账里的格式 / 规范名 / 字节 / 落点）；
  ② 超过 30 分钟宽限期 → `expired`（已过期，详情里说得出原因）；③ 刚完成 → 仍按「生成中」等一轮（真竞态）。
  「按任务号认本机副本」只对视频走 —— 多图任务镜像一张不能代表整条任务。
- **同一份东西只留一张卡**（`mergeEntries`）：本机镜像行的平台任务号在 `taskId` 上（`genId` 是本机号
  `la_xxx`），以前两边对不上 → 同一份东西同时留着一张「生成中」任务卡和一张本机视频卡。
- **轮询那一路同尺**（`web/pages/studio.js` 的 `itemFromPoll`）：「成功但没地址」不再做成一张没有 `media`
  的空卡；过了宽限期写「已过期」，没过的继续等。排队 / 在跑 / 失败照平台原话 —— 别把失败说成生成中，
  那会让它一直轮询下去。
- **「不显示云端任务」把已结束的也藏掉**（`web/domain/local.js` 的 `hideAsCloud`）：「已取消 / 已过期 /
  无效」这一族本机没有字节、又不是刚点了生成，留在列表里只是占位置；**失败仍保留** —— 卡片上那句失败
  原因是唯一的凭据。
- **判据**：`tests/local-first.cjs` 补 12 条（三档各一条 + 合卡 + 藏与不藏各一），并补 `fileExtOf` /
  `isAudioType` 两个桩（本 VM 不装 `ui.js`，照那一份抄同样的算法）。

影响：不改任何落盘数据、不改索引格式，刷新页面即生效，无需迁移。首屏常驻件字节 +4.4KB
（`assetlib.js` / `local.js`），`tests/spa.cjs` 的首屏预算按惯例重新登记（30 枚 / 892248 字节，
上限 893000）。不改产品版本号。

## 0.4.0 — 2026-11-17（导演台批次）

导演台：候选镜头有了**自己的描述**。`sh.prompt` 只当这一镜的**画面基准**，候选的 `prompt == null` 表示沿用画面（基准改了它跟着变），字符串（含空串）才是它自己的句子；`origin`（`auto` / `manual` / `imported`）决定编辑落点 —— 改默认候选就是改基准，改用户加的 / 导入的候选只改它自己。三条链路（拆分镜 / 生成全部分镜 / 润色全部文案）与剧本视图都按这一份语义走。

- **新纯模块 `web/director/takes.js`**：`basePromptOf` / `takePromptOf` / `setTakePrompt` / `promptTextsOf` / `anyPromptOf` / `draftTakesOf` / `shotHasVideo` / `shotVideoDone` / `takeStatusZh` / `sanitizeTakes`。旧工程进内存时一次性收紧（第一条沿用基准的草稿归 `auto` 并清掉句子，其余草稿归 `manual`，成品归 `imported`）；`shotHasVideo` / `shotVideoDone` 从 `gen.js` 迁入，不再两份。
- **描述隔离**：右栏 `ta.oninput` 与「清空」改走 `setTakePrompt`（不再把候选的句子写进 `sh.prompt`）；`promptTextOf` / `candTitle` / 空态 / `shotStatusOf` / `refreshShotPreview` 都读 `takePromptOf`；单镜润色开始时记下目标候选，写回也只动它。以前「改第二条候选，第一条（画面基准）跟着变」不会再出现。
- **生成全部分镜识别候选**：草稿候选里任意一条有自有描述、或草稿数 > 1 时按候选逐条提交（每条带自己的句子）；否则仍按基准 × `draw` 建 `auto` 占位。报价 / 确认 / 执行共用同一份 `counts` / `takes` 快照；执行时数量对不上（刚删过 / 刚改过）这一镜不提交并报原因，不退回基准乱发。
- **接续链等待文案**：点「生成全部分镜」后，计划里等上一镜出画面的镜头在中栏预览显示「等待上一镜…（等尾帧）」而不是「这条候选还没有描述」；上一镜落定后立刻换回。等待集合按点击那一刻的计划快照定，之后新加的镜头不会出现等待文案。
- **润色全部文案 = 「生成全部分镜」的分裂按钮尾项**：`.gen-split` 尾钮摊开菜单（`#genAllMenu`，`fixed` 定位，点外部 / Esc / 滚轮关）；范围弹窗按「全部 / 视频已生成 / 还没视频」筛镜头、逐镜逐目标勾选（勾选集合跨芯片保留）；4 路并发、流式回显、固定不反问；「停止」只掐在途请求、弹窗不关；有部分结果时同一只弹窗就地转成审阅清单，确认后按目标写回（画面 → `sh.prompt`，候选 → `setTakePrompt`，已删候选跳过）；一条都没润出来时明说「文案没有动」。
- **剧本显示候选**：每镜在「画面：…」下面逐行列出「候选 N（状态）：…」（沿用画面的候选写「沿用画面」、不带冒号）；写回按打开那一刻的 vid 顺序表落，`auto` 候选行只读（改写计入跳过数），沿用画面的行不改该候选。拆分镜的 AI 快照附带候选摘要（只读），既有候选描述不会被拆分镜 / 改稿覆盖。
- **判据**：新增 `tests/director-takes.mjs`；`tests/director-script.mjs` 补候选行 / 解析 / 写回隔离；`tests/e2e/director-polish-all.cjs` 重写（分裂菜单 → 范围芯片与逐条勾选 → 并发峰值 → 审阅写回隔离 → 停止转审阅 → 全失败 → 取消）；`tests/e2e/director-chain-auto.cjs` 补等待文案三档断言。

影响：导演台画面重打了视觉基线（`tests/fixtures/visual/fingerprints.json` 的 `director` / `director-sub` 8 个画面，其余页面未动）；`AGENTS.md` 补「候选与描述」一节与 `takes.js` 公共层一行。不改产品版本号，数据形状只多两枚可选字段（`origin` / `prompt`），旧工程打开时自动补齐。

## 0.4.0 — 2026-11-08

建模台 P8：白模库从「一组模型」升成**多库 + 场景工作区**。库里的模型是模板，场景是唯一工作区；把库模型放进场景即成一件可编辑实体（深拷贝 + 重发 id），存回库时根 transform 归零。数据形状升到 **v3**（`kind:'model'|'scene'`），轨道用 `of:{kind:'node'|'cam',id}` 统一驱动节点与机位，AI 改成**只有一个入口**（没选中就交整棵树新建，选中就交带 scope 的 `ops` 修改）。这一版的取舍是：**不设人为数量上限**——节点、机位、轨道、关键帧、环、轮廓点、多边形点、群众人数、出片条目一律照收，只留数学 / 物理约束。

- **多库布局，旧的整体迁一次**：库根下按 `白膜\<库>\模型\<组>\<名>.json`（+ 同名 `.png` 缩略图）存模板、`白膜\<库>\场景\<场景组>\<场景>.json` 存场景、`白膜\<库>\_模型文件\` 存导入的 3D 文件。旧布局首次扫描时整体迁进 `默认库\`，旧组路径原样保留，迁完不重复迁。服务端 `server/routes/model3d.js` 跟着重写：库 / 模型 / 场景 / 场景组 / 3D 文件各自的端点、组的新建 / 改名 / 删除（删组只把文件退回未分组，不删文件）、请求体按流写临时文件（3D 文件不设字节上限）。
- **库模型 ↔ 场景实体**：新增 `web/model3d/entities.js`（`remapTree` / `subtreeIds` / `entityFromModel` / `modelFromEntity`）。从库放进场景 = 深拷贝并重发 id，根 group 直接复用；存回库时根 transform 归零、节点状态与轨道保留；摆件的跨库 `lib` 在落回目标库时去掉。
- **v3 文档形状**：`web/model3d/schema.js` 的 `normalizeDoc` 做 v1 → v2 → v3 单向迁移（`kind` / 多机位 / 统一轨道 / `fromModel` / `color`），`applyDocOps` 在克隆上逐条应用，坏 op 跳过并计数，**scope 外的增删改直接跳过**。
- **统一轨道（节点与机位同一套采样）**：`web/model3d/anim.js` 的 `sampleKeys` / `samplePath` / `sampleTrack` / `sampleAnim` / `sampleCams` / `advanceTime`；机位键多 `target` / `fov`，轨道带 `enabled` / `interp`（`smooth` / `linear` / `hold`）/ `color`；`anim.loop` 控回卷还是停住。机位轨道有 `target` 关键帧时 `follow` 让位（关键帧优先）。
- **时间轴坞唯一化**：新增 `web/pages/model/dock.js`——播放时钟、轨道行、播放头都归它，`view` 只收 `setTime(t)`，页面只调 `dock.renderDock()` 与 `dock.pause()`。出图 / 出片在抓帧那一刻按当前时间取帧，不再是绑定姿势。
- **视口**：多机位（`scene.cams[]` + `scene.active`）、机位可拖；变换手柄同时给移动箭头与旋转环（选中实体或机位后出现，不用先切模式），一次只让命中的那套手柄接管指针，不会边平移边旋转；导演视角工具条分「转动 / 平移」，右键 / 中键拖动也能平移，滚轮缩放；手柄拖到画布外松手由 window 级收尾释放 orbit。
- **颜色**：节点可带 `color:'#rrggbb'`（3 / 6 位都收），颜色沿父子树继承——给实体根 group 上色整件换色；不写就是白模灰阶（灰阶仍只在 `palette.js` 一处）。
- **AI 只有一个入口**（`web/model3d/ai.js` / `web/domain/text-ai.js` / `skills/model3d/SKILL.md` 同步改，Skill 版本 1 → 3）：没选中实体 → 交整份 `model` 新增一件；选中后用户要改它 → 交带 scope 的 `ops`（`add` / `update` / `remove` / `move` / `group` / `ungroup` / `cam` / `track` / `anim`），scope 外的增删改一律跳过。AI 可用 `anim` 决定时长 / fps / 循环，轨道 op 只能动选中子树里的节点。右栏「AI 可调用的白模库」可多选，清单按 `库名 :: 模型id` 列出，复用沿同一格式认回库；新建实体必须给顶层 `name`；模型里带多机位 / `of.kind:'cam'` 运镜时，机位与相机轨道一起并进场景。
- **左栏实体树**：根层是实体、缩进一层是组件（行内改名 / 复制 / 删除，悬停出显隐 / 锁定）；场景列表按场景组分组，组头与场景行都行内改名 / 移组 / 就地二次确认删除；`＋ 场景` 先自动保存上一个场景（空场景也存）再起不重名的新场景。
- **出图 / 出片落本机资产库**：每条都自动进资产库，条上另有单条「存资产库 / 已存资产库」；出片条可单独选接收页面（工作台 / 导演台），没有 handoff 来源时也能回传。跨页回传改成传**资产数组**：工作台与导演台据此把图片当参考图、视频当参考视频一起收下（以前只接一条）。
- **上限闸放开**：建模台的数据 / 渲染 / AI / UI 不设人为数量上限（节点、children、机位、轨道、关键帧、环、轮廓点、多边形点、群众人数、骨骼数、出片条目都照收），只保留有限数、正尺寸、`fov ∈ (0,180)`、引用防环、路径不越出库根与文件系统真实长度这类数学 / 物理约束。出片的 fps / duration / 分辨率同样放开（短边下限从 240 降到 2）。
- **判据**：新增 `tests/model3d-entities.mjs`（库模型 ↔ 场景实体的深拷贝 / id 重发 / 根 transform 归零 / 跨库 lib 清理），登记进 `tests/all.cjs`；`model3d-schema` / `model3d-anim` / `model3d-dsl` / `model3d-crowd` / `model3d-rig` / `model3d-scene` / `model3d-vault` / `model3d-clip` 同步补 v3 用例；服务端路由判据跟着改成多库布局。

**明确不做（写明理由，避免以后被接回来）**：

- **DCC 级建模**：布尔运算 / 修改器 / 雕刻。白膜的定位是「排布 + 走位 + 出参考图」，不是造型工具；做一半的 DCC 比不做更糟（半吊子布尔会在出图时炸，而用户要的是能直接改数字的灰模）。
- **真 `SkinnedMesh` 蒙皮 / 骨骼编辑 UI / clip 重定向 / IK / 物理 / 布料**：沿用 0.3.0 的取舍，白膜是 720p 灰阶参考图，刚性断裂在这个尺度下几乎不可见，而代价是「直接改数字」这条核心竞争力崩掉。
- **服务端转码 / ffmpeg**：出片仍是浏览器内 mediabunny 直出，代理侧不装 ffmpeg。
- **白膜库的云同步**：库仍是本机目录（云同步只管状态仓里的业务键）。

影响：白膜库落点整体改到 `白膜\<库>\` 三层（旧布局已迁进 `默认库\`），数据形状升到 v3（旧文件单向迁移后照常打开）；重打了数据基线（`tests/data-baseline.json`，库根 / `.data` / `.renders` 三块的计数与聚合哈希），因为迁移改动了真实用户目录的形状；`AGENTS.md` 补白模库 / 场景 / 实体 / 时间轴坞四处口径与三行公共层清单，README 同步白模库与目录树。

## 0.3.0 — 2026-11-08

建模台 P7：把驱动层从「程序化关节角」扩成**标准骨骼通道**——人台关节由 `Group` 换成 `Bone`（结构级骨骼化，仍刚性绑定、不做蒙皮），导入的 FBX / GLB 保留自带 `animations` 并用 `AnimationMixer` 播出，任意节点获得**子关节轨道**，AI 提示词能写 `动画=` / `关节=` 并在生成时注入「库里有动画的摆件清单」。

- **人台骨骼化，视觉零变化**：`scene.js` 的 `makeJoint` 由 `new THREE.Group()` 换成 `new THREE.Bone()`，肢体网格仍是关节的硬绑定子节点（权重恒 1，没有 `Skeleton`、没有蒙皮）。`Bone` 与 `Group` 都是不渲染的 `Object3D`，渲染器只投影 `isMesh/isLine/isPoints/isSprite`，人台渲染路径里没有一处读 `.isBone`——所以这一换逐像素不变。关节自己记住 `baseRot`（基座角度）/ `baseAt`（基座位移）/ `limitDeg`（限位），子关节轨道与姿势写回都从这三个值起步。
- **写回只有一处**：新增 `web/model3d/rig.js`，角度（度）→ 关节四元数的换算只在 `quatOfDegrees` 一处；`applyPose` 每次先把每个关节复位到 base 再叠加这一轮的角度 / 位移并按限位夹取，子关节轨道不会把上一帧的增量攒起来。`jointsOf(content,id)` 返回的 Map 同时认路径（`torso/leftShoulder`）与关节名（`leftShoulder`），`registerJoint` 把两种键落到同一个 Bone。姿势 / 步态算法一行没改（正弦相位那套保留，比 clip 更省内存且参数可调），`mannequin.js` 只算角度。
- **导入件 clip 播放**：`loader.parseBytes` 保留 `gltf.animations` / `fbx.animations`（OBJ 恒空），缓存从 `Object3D` 改成 `{ proto, clips, bones, note }`；克隆一律走 `SkeletonUtils.clone`（普通 `clone(true)` 会共享同一个 `Skeleton`，两个实例互相覆盖骨骼矩阵）。新增 `web/model3d/clip.js`：`clipOf` / `clipNamesOf` / `loopOf` / `compileGait` / `mixerFor` / `bindClip` / `applyClip`。**只 `mixer.setTime(at)`、不 `mixer.update(dt)`**——按 dt 累加会与墙钟漂移；`local=(max(0,t)+offset)*speed`，循环取 `local % dur`，`once` / `hold` 夹到 `min(dur, local)`，播完按 `local >= dur` 判（不靠 `finished` 事件，出片不跑事件循环）。`setTime` 之后必须 `group.updateMatrixWorld(true)`，否则画出来的是上一帧的骨骼。
- **唯一时间源**：白膜时间轴（`doc.anim.duration` / `fps`）是唯一时间源，人台关节表与导入 clip 共用同一条 `playT`、同一个播放循环（`view.js` 的 `tick`）。`applyTime` 顺序：节点位姿 → 子关节（`rig.applyJoints`）→ 导入 clip（`mixer.setTime`），最后刷世界矩阵。`rebuild` 后重绑 mixer 并复位到 `playT`（不重绑每帧跳回绑定姿势）；`grab()` 出图 / 出片渲前同步 `setTime`，每一帧都是「这一刻」。
- **子关节轨道**：`anim.tracks[]` 新增可选 `joint` 字段（子节点路径，如 `torso/leftShoulder`，最多 6 段）；空 = 驱动整个节点（现状），写路径时只转那一个关节，`motion` / `path` 对它无效。`jointPathOf` 下钻上限 6 层、防环，找不到就 `dropped.anim += 1` 跳过。一个 track 一个 joint（不做多关节批量），轨道总数上限 60 不变。
- **数据契约（全部可选，向后兼容）**：asset 节点新增 `clip`（string≤40，空 = 停在绑定姿势）/ `clipSpeed`（0.1–4，默认 1）/ `clipLoop`（`loop` / `once` / `hold`，默认 loop）/ `clipOffset`（0–60 秒，默认 0，让同一模型的两份错开演）；`normalizeDoc` 缺省 `''/1/'loop'/0`，**不动文件版本号**，旧 `.json` 直接打开就是静态摆件，行为与改前完全一致。
- **上限闸**：同时播 clip 的导入件上限 **16**（`LIMITS.riggedAssets`），第 17 个降级为静态并记一笔「带骨骼的摆件超过 16 个，后面这些只按静态显示」落到状态行；`SkeletonUtils.clone` 成本跟骨骼数线性相关，超限不硬撑。`disposeContent` 只 dispose mixer 与自建几何，不碰共享 `Skeleton` / 骨骼几何（随手 dispose 第二次重建就黑屏）。
- **界面**：摆件卡给 clip 下拉（文件自带 clip 名 + 「无」）/ 速度数字 / 循环三选 / 偏移数字；文件没动画时显示一行灰字「这个文件里没有动画」而不是把下拉藏起来（藏起来用户会以为坏了）。时间线给 clip 轨道画一条色带（宽度 = clip 时长 / 时间轴时长，循环满带、once 按播完点截断）；对象树带动画的摆件加一枚小喇叭图标（`clip` 非空才显示）；`once` 播完状态行写「「…」的动画已播完（N 秒）」，不弹窗。
- **AI 契约**：`TextAI.DEF.model3d` 加 `动画=` / `速度=` / `循环=` / `偏移=` / `关节=` 语法段 + 约束（`clip` 只填清单里列出的名、`joint` 只填人台真有的关节路径，清单里没有的不要编）；`skills/model3d/SKILL.md` 同步，逐字节一致（`smoke.cjs` 守）。生成前把「库里有动画的摆件」拼进提示词（按文件名 + clip 名，**≤20 条、单条 ≤60 字符**，只从这次会话已解析过的文件来、不在生成前扫盘），清单为空时整段不出现（不占 token）。
- **判据**：新增 `tests/model3d-rig.mjs`（关节表双键 / 角度→四元数 / 限位夹取 / 子关节叠加）与 `tests/model3d-clip.mjs`（clip 清单 / 步态编译 / mixer setTime 采样后骨骼矩阵变化 / `SkeletonUtils.clone` 后两实例骨骼互不影响），登记进 `tests/all.cjs`；`model3d-schema` / `model3d-anim` / `model3d-dsl` 补 clip 四字段与 joint 通道用例。
- **vendor 前置说明**：`tools/vendor-three.cjs` 给 `SkeletonUtils.js` 补一行「已收」注释（0.187 的 GLTFLoader 本就要它，`loader.js` 直接 import 做蒙皮原型克隆）——它是 P7 的前置，不是新增依赖；首屏一个字节都不加（文件都已在 vendor 里，只在 heavy 页按需加载）。

**明确不做（写明理由，避免以后被接回来）**：

- **真 `SkinnedMesh` 蒙皮 / 自动权重**：白膜是 720p 灰阶参考图，胶囊关节处的刚性断裂在这个尺度上几乎不可见；代价却是「直接改数字」这条核心竞争力崩掉（改身高 / 肩宽要把尺寸烘焙进网格并重算权重，秒级重建从毫秒变「重新生成网格」），且 AI 写不出顶点权重。留到白膜升级成彩色 / 写实渲染那一期再说。
- **骨骼编辑 UI**（增删骨 / 改层级 / 改 bind pose）：那是 DCC 的活，建模台定位是「排布 + 走位」，不是绑骨工具。
- **clip 重定向**：不同骨架共用一套 clip 需要标准骨架（如 Mixamo 命名），本期只播原文件自带的 clip。
- **IK / 物理 / 布料**：超出白膜参考的范围。
- **服务端转码**：出片仍是浏览器内 mediabunny 直出。

影响：新增四个可选字段与一个可选 `joint`，不动文件版本号、不需要重打数据基线（旧 `.json` 缺省即静态摆件）；`AGENTS.md`「不支持骨骼」改口径为「参数化骨架 + 导入 clip 播放」、公共层清单加 `rig.js` / `clip.js`，`README` 目录树补两个新文件。

浏览器实测（headless Chrome + SwiftShader，隔离探针实例；临时把 `scene.js` 的 `Bone` 换回 `Group` 跑对比，跑完按原字节还原、sha 复核一致）：

- **人台视觉零变化（硬标准）**：Bone 基线五帧前景像素 64032 / 62443 / 76726 / 89307 / 85628（人台真的画出来了），Bone↔Group 五帧（0 / 0.7 / 1.4 / 2.1 / 2.8 秒）逐像素最大通道差 **0**（阈值 ≤1）。
- **导入件播放**：UI 导入带两条 clip（swing / turn）的 `.glb` → 下拉列出 `["","swing","turn"]`、色带 100% → 选 swing 拖动差异 2.41% / 播放差异 1.80%（骨骼真的动）。
- **两份互不串**：同一文件两份、只换右边那份的 clip → 左半差异 0.000% / 右半差异 4.512%（`SkeletonUtils.clone` 隔离）。
- **倍速**：0.5 / 1 / 2 三档色带均 100%、相邻帧差异 1.08% / 1.59%、质心 x 625 / 613 / 599（同一时刻速度越大越接近末帧）。
- **once 停末帧**：clip 2 秒 / 时间轴 4 秒 → 色带 50%，拖到 t=3 状态行「「a4」的动画已播完（2.0 秒）」，末帧之后（t=3↔t=4）差异 0.000%。
- **子关节轨道**：给 `torso/leftShoulder` 打两帧 → 整体差异 1.42% / 下半屏（腿）差异 0.000%（只有那条胳膊动）。
- **出图 / 出片是「这一刻」**：静帧 t0↔t1.5 差异 2.57%；3 秒 MP4 视频帧 0.05↔1.5 差异 2.55%，视频 @1.5 与静帧 @1.5 IoU **0.993**（不是绑定姿势）。
- **老文件 / 超限**：老 `.json` 打开动画徽标 0 / clip 行数 0 / 播放 700ms 差异 0.000%（静态如常）；塞 17 个带骨骼摆件 → 第 17 个降级静态、状态行「带骨骼的摆件超过 16 个，后面这些只按静态显示」。

## 0.2.5 — 2026-11-08

相机标识加开关。

- **工具条多一颗「相机标识」toggle**（摄像机图标，在描边右边）：关掉就整个视锥不画，`aria-pressed` 跟着变，状态行回一句「相机标识：显示 / 隐藏」。
- **它是编辑辅助，所以不进模型文件**：开关存在页面偏好（`localStorage: sk_model_rig`），导出的 `.json` 里没有这个字段，别人打开你的模型不会被你的显示习惯影响。这一点与「网格 / 地面 / 描边」不同——那三个是构图的一部分，`doc.scene.view` 里本来就有。
- **可见性 = 开关 && 导演视角**：`view.js` 新增 `syncRig()`，`setDoc` / `setViewMode` 都走它；机位视角下即便开关是开的也不画（那套线正好糊在画面中央），出图 / 出片仍由 `grab()` 强制摘掉。
- 浏览器实测：导演视角 152 个「紫蓝线」采样点 → 关掉 0（`aria-pressed=false`、`localStorage=0`）→ 刷新页面仍是关（记住）→ 再开回 152 → 切机位视角 0。

## 0.2.4 — 2026-11-08

建模台：导演视角里画出了**机位相机**（视锥标识）。

- **能看见了**：`scene.js` 的 `createStage` 现在一并建出机位相机 `camC` 与视锥标识 `rig`（`THREE.CameraHelper`）。以前 `camC` 只当渲染相机用、从没进场景，所以「机位在哪、朝哪、画幅多大」只能切到机位视角凭感觉，或读面板里那六个数字。
- **锥体用影子相机画**：`rigCam` 与真机位同步位置/朝向/fov/画幅，但近远平面压到 **0.3 / 2.2 米**。按真机位那台（0.1~100）画会拉出一百米长的线；5 米也横穿主体。`updateCameraRig(stage, cam, aspect)` 是唯一同步入口，`applyCamera`（改机位）、`setAspect`（换画幅）都走它。
- **配色**：`CameraHelper` 默认是橙/红/蓝的霓虹线，白膜里统一改成调色板的 `SELECT` 强调色、不透明度 0.55 —— 看得见但不抢戏。
- **三条隐藏规则**：机位视角里不画（`setViewMode` 与 `setDoc` 都按 `mode` 设 `rig.visible`）；**出图 / 出片时临时摘掉**（`grab()` 里连选中框一起隐藏，渲完还原，否则交付物里会多一个线框）；卸载时释放 helper 的几何与材质。
- 浏览器实测：导演视角画布里「紫蓝线」采样 131 点 → 切机位视角 0 → 切回 131；出图 PNG 里 0（交付物干净）。

影响：不动数据形状、不动契约、不需要重打基线；`scene.js` 的 `createStage` 返回值多了 `camC / rig / rigCam / rigHelper` 四个字段（只有 `view.js` 用）。

## 0.2.3 — 2026-11-08

建模台：工具条补齐取景与地面开关；「角色」这个概念换成**实体**，任意实体都能隐藏 / 锁定。

- **工具条**：在「网格 / 描边」旁补了**地面**开关（`view.ground`，以前只能在 `doc` 里写），并新增**取景**三档 —— 近景（对上半身，不切头）/ 中景（整体装进画面）/ 全景（再退一档）。实现是 `view.js` 新增的 `frameTo(kind)`：与 `fit()` 同一套包围盒，只是「看哪里」与「退多远」不同，按一颗键就在三种常用景别之间跳，不用自己拖到合适为止。
- **实体化**：右栏「对象树」改叫**实体**，每行给中文类别徽标（组 / 图元 / 人台 / 群像 / 摆件 / 引用）——人台不再被当成特殊品类叫「角色」，一切进场景的东西都是实体。
- **隐藏 / 锁定对任意实体一视同仁**：树里每行两枚小按钮（眼睛 / 锁），属性面板顶部也有「显示」「锁定」两个开关。
  · **隐藏**只影响渲染（`scene.js` 早就认 `visible === false`，只是一直没有入口），实体还留在树里、面板里改回来即可；
  · **锁定**只影响交互：视口拾取跳过它（`view.js` 的 raycast 按 `findNode` 查锁）、选中时不挂变换手柄、数值框只读；
  · 隐藏的行在树里压暗、锁定的行锁钮高亮，不用点开面板就知道状态。
- **命名不再打架**：工具条那三档是「取景」（改导演相机），属性面板里那组是「机位预设」（改 `doc.scene.camera`，机位视角用的那台）——原来两边都叫「近景/中景/全景」，现在工具条带「取景」小标签、面板改叫「机位预设」。
- **判据**：`tests/model3d-scene.mjs` 加一组（43 → 48 项）：隐藏的实体建出来不可见但仍留在场景树里、`locked` 原样保留且不影响外观。顺带把 `view.frame` 改名 `frameTo`（与 `server/app.js` 的 `frame` 撞名，dup-guard 抓到了）。

影响：不改任何数据形状（`visible` / `locked` 本来就在 schema 里，缺的只是入口），不需要重打基线。浏览器实测：隐藏「立柱」后画布非背景像素 253 → 190、行变暗、眼睛变闭眼；锁定「主角」后点选到它、`at.0` 输入框 `disabled`；取景近景/全景的非背景像素 561 / 136（同一画面）。

## 0.2.2 — 2026-11-08

建模台生成时**看得见 AI 正在写什么**。

- **流式回显**：`web/model3d/ai.js` 的流式回调多交一份原文（`onText(buf, nodeCount)`，每个 chunk 一次），右栏 AI 面板里因此多了一块：AI 说的那一句（`say`，逐字长出来、带闪块光标）+ 一行进度（`已收 N 个零件 · x KB`）+ 原文尾巴（等宽、低对比、只留最后 480 字并自动滚到底 —— 看的是「在动」，不是读 JSON）。收完把这句话留在面板上作「上一轮：…」。
- **只刷新这一块**：`paintStream()` 只改那三行字，且 60ms 合一次 —— 整块 `paintSide()` 重画会把输入框重建掉，用户正补一句话时焦点会跳走。切页 / 卸载时把定时器停掉。
- **顺带修掉两处旧账**：`st.aiText` 原来是个从没被赋值的死字段（面板里那段 `st.aiText ? …` 永远不生效），现在收的是上一轮的 `say`；`onSay` 原先写 `st.note` 并整块重画右栏，改成只更流式块，底部状态行改由 `note('正在生成…')` / 收尾时的 `note('建了 N 个零件')` 负责。

影响：不动数据形状、不动契约、不需要重打基线；样式全走令牌（`--panel2` / `--txt` / `--font-mono` / `--dur-800` / `--dur-280`）。浏览器实测（stub 掉 `chatStream`，10 字/45ms 推）：`say` 依次为「正在想…」→「先摆一个方台，再立一根柱」→「…柱子」，进度 0→1→2 个零件、原文长度 0→20→40→…单调增长，收尾面板留「上一轮：…」，视口里方台与立柱随节点到位出现。

## 0.2.1 — 2026-11-08

建模台两处「改了不生效」的修补。

- **置脏必须连着一帧**：`web/model3d/view.js` 的 `markDirty()` 原来只把 `dirty` 立起来、不排 rAF，而 `setDoc / rebuild / applyCamera / setSelection / setAspect` 全都只调它 —— 于是导入摆件、换画幅、选中之后画布停在旧帧，直到用户碰一下视口才更新。表现就是「导入的 OBJ 明明画了却看不见」：`renderer.info` 的三角形数确实涨了（draw 已发），但逐像素比对整张画布零差异，因为读到的一直是重绘前的旧帧。现在 `markDirty()` 顺手 `kick()`（kick 自带「已在排 / 已卸 / 不可见」三重闸，闲时零帧的性质不变），`resize()` 里那句多余的 kick 一并去掉。
- **出图结果区没有宿主**：`paintResult()` 找 `[data-r="mmResult"]`，模板里从来没有这一格，于是「刚出的这一份：下载 / 回传工作台 / 回传导演台」三颗按钮从未渲染过，`handBack` 也就无从点起。模板在轨道坞下面补了 `.mm-result` 宿主，空着时不占高度（`.mm-result:empty { display: none }`），出过东西才让出一条；样式只用令牌。

影响：不动任何数据形状，不需要重打基线；模板改了，`npm run build` 要重跑一次（生成物已同步）。浏览器实测：导入 `.obj` 后静置 1.5 秒，墙自己出现在画布上（1901 个墙色采样点）；出图 182,949 字节落库；出片 3.00 秒 avc1 MP4（88 KB）；工作台 → 建模提示词原样带入，建模 → 回传工作台走到 `refIntoSlot`；全景图画幅内像素由天空色变橙、清空后复原。

## 0.2.0 — 2026-11-08

第八页「建模台」：一句话让文字 AI 直接写出一棵**参数化零件树**（不是 text-to-3D 服务），流式接收、边收边在 three 视口里长出来；模型存成库根下的真文件、按组管理；随时把当前机位渲成白膜图片或白膜动画 mp4，落进本机资产库；并能从工作台「润色」旁那颗「建模」带提示词进来、出图后回传给工作台 / 导演台当参考素材。

- **three 落地走脚本、不走手抄**：`tools/vendor-three.cjs`（幂等，`--force` 重取）从 5 个入口（`OrbitControls` / `TransformControls` / `GLTFLoader` / `OBJLoader` / `FBXLoader`）递归解析 import 链，把 `from 'three'` 改写成 `./three.module.js`、其余相对路径压平，连同 `build/{three.module.js,three.core.js}` 落到 `web/vendor/three/`（12 个文件 · 2.6 MB）；MIT 许可随包为 `three.LICENSE.txt`。上游加一个依赖，重跑脚本就跟着走。没有 import map（CSP 拦 inline script），所以裸说明符必须在落地时改写 —— 这是 vendor 这一步的唯一理由。
- **首屏一个字节都不加**：three 只在建模台的 ESM 图里；路由表给这一页加了 `heavy: true`，开机那串空闲预取跳过它（把 2 MB 拖进后台预取会把「资源静默窗口」一路推后，TTI 从 2.2 秒涨到 3.65 秒 —— 实测），悬停侧栏 / 真点进来时照常提前取。`tests/perf/boot.cjs --strict` 守这条：首屏脚本 529.5KB（+16.8KB，主要是 `TextAI.DEF.model3d` 的契约正文）、TTI 2200ms 不变。
- **模型文件是本体，不另立账**：`<库根>\白膜\<组>\<名>.json`（+ 同名 `.png` 缩略图），导入的 3D 文件在 `<库根>\白膜\_模型文件\`（下划线开头的组名保留给这一层）。`server/routes/model3d.js` 七条端点（list / file / thumb / asset 读 / asset 写 / save / delete）进 `LOCAL_ONLY`；`id` 是「组/名」，解码后必须仍在 `白膜` 根内，写盘全走 `atomicWrite`，改名 / 移组走 `renameWithRetry`（Windows 上被占用会报具体原因）。
- **DSL 与拾取**：`kind` 六种（group / prim / mannequin / crowd / asset / ref），`prim` 十种形状（含 `loft` 放样 / `lathe` 旋转体 / `extrude` 拉伸），`mirror` 与 `repeat` 在进场景前展开；`ref` 深度上限 4、同链防环；节点 400、深 8 层、三角 6 万是硬上限。小人 8 体型 × 20 姿势 + 步态正弦，群众走 `InstancedMesh`（按灰阶合批，400 人只剩几笔绘制），拾取按 `instanceId` 反查。
- **本地 3D 文件导入**：`.fbx` / `.obj` / `.glb` / 内嵌 `.gltf` 四种，`web/model3d/loader.js` 按扩展名分派、按文件缓存原型、高度归一成 1 米且脚底落在 y=0、文件里的灯与相机剔掉；`clay` 开关按**节点**决定（白膜化是每个摆件自己的事）。Draco / KTX2 压缩、OBJ 的 MTL 与贴图外链、`.gltf` 的外链 `.bin`、骨骼动画都不支持，界面上直接说清是哪一种（不是静默失败）。
- **AI 契约 `model3d.json`**：正文在 `skills/model3d/SKILL.md`，与 `TextAI.DEF.model3d` 同源（`tests/e2e/smoke.cjs` 逐字节比）。输出只有一份 JSON：`{say, reuse:{id,mode,why}|null, model:{scene,anim}}`；`reuse.mode = as-is` 直接加载目标模型，`base` 交出改完的整棵树（不搞 op 补丁，解析与撤销都简单）。流式按括号配平从 `"nodes":[` 里抓**已完整的节点对象**，每收全一个就重建一次场景 —— 模型是一个零件一个零件长出来的。
- **出图 / 出片**：`web/media-export.js` 新增 `exportCanvas({canvas,width,height,fps,duration,draw,…})`，与 `exportFilm` 共用 `pickCodec` / `framePlan` / `MB.Output`，逐帧 `draw(t)` 必须同步画完（中间再 await 会出黑帧）；静帧走 `view.shot(w,h)` 的离屏 RenderTarget 读回。两条都只经 `Api.saveLocalAsset` 落库，`meta.model = '3D白膜'` 带上提示词与时长。
- **入口与回传**：工作台「润色」右边那颗「建模」（音频栏收起）、导演台同一位置那颗、`AssetPicker` 的「3D 白膜」来源（只在收图片 / 视频时出现）。跨页只经 `web/model3d/bridge.js`（`window.Model3D`，几十行、按需 import）写一枚一次性口袋（`model3d_handoff`，10 分钟有效，不进云同步）；目标页在 `onActivated` 消费 —— 页面池常驻，第二次回来时 `setup` 不会再跑。落槽仍走唯一出口：工作台 `refIntoSlot`、导演台 `addRefImage` / `pickRefMedia(sh,'refvideo', preset)`。
- **判据**：新增 `tests/model3d-{schema,dsl,mannequin,crowd,scene,loader,anim}.mjs` 与 `tests/model3d-vault.cjs`（隔离库根，不碰用户目录），八条都登记进 `tests/all.cjs`；`tests/metrics.cjs` 的 `EXCLUDE_DIRS` 加 `vendor`（第三方不是我们的代码，这条清单原本就是这个口径，只是以前只排了单文件）；`tests/command-palette.cjs` 的命令面板切片会一直读到 `ui.css` 末尾，新加的白膜弹窗样式因此收进独立分节并改用令牌（`--sz-mq-*`）。

影响：新增库根目录 `白膜\`（跟着 `sk_local_dir` 走），不改任何既有数据形状，不需要重打 `tests/data-baseline.json`；新增路由 `/model3d*`（进 `LOCAL_ONLY`，同源 + 会话 Cookie 双闸）；`tests/metrics-baseline.json` 与 `tests/fixtures/dup-baseline.json` 按新体量重打一次（总行数 +584，`vendor` 已排除）。「首屏不带大件」与「页面级按需加载」两条没有放宽。

## 0.1.0 — 2026-11-06

首次纳入语义化版本管理与自动化门禁。

- **本机素材只认库根 · 换机器不用重新导入**：落盘名带可移植尾标 `<规范名>__la_xxx.<ext>`，账丢了 / 换机器时 `localAdopt` 与 `/asset/<旧号>` 按名认回**同一枚** `la_` 号；项目文件导出时附带每条本机素材的旧号 / 落点 / 字节数（`media` 段，独立校验和），导入时走新增的 `POST /local-assets/rebind` 批量重绑，老文件、改过名、只有媒体包 `media\` 的情况都能认回。`/local-assets/from-url` 与 `POST /local-assets`（base64）在落字节前先认盘：前者按规范名 + 可移植尾标，后者按内容签名（`sampleSigOfBuffer`，与磁盘对账同一把尺子），认准就只补索引，零下载零写入。新增 `absInRoot` 闸门：账里指到库根外面的落点按「不在这里」处理，索引 / 对账 / 播放都只在设置页选的那一个目录里找（`dirScan` 本来就只扫库根，跳过 `提示词\` / `FCPXML工程\` / `.trash\`），设置页把这条口径写在「本机资产库」卡上。
- **导演台生成产物不受开关影响**：只有导演台「刚出结果」的候选与关键帧带 `mustSave`（`gen-forms` 只透传调用方给的标记），`sk_media_local` 关掉也照存；开机 / 导入后的历史补扫 `announceDoneCandidates` **不带**这个标记，不再因为打开老工程就强制下载一批旧候选；工作台不传，仍听开关。设置页两行文案随之改为「历史产物自动存本机 / 历史产物补存哪一档」。
- **导演台短片菜单收整**：项目文件的导入 / 导出在页头短片下拉底部默认折叠，摊开后导出收成一颗拆分按钮（主钮「导出当前短片」、尾钮「导出全部短片」），导入仍是一行；删掉菜单里「全部候选 / 提示词 / 剪辑状态」与「视频字节不在包里…」两段说明（导出回执与导入确认框里的说明保留）。同一项目组下连点「＋ 新建短片」不再得到一排同名作品：默认名按组内序号排（`未命名短片 1/2/…`），序号**同组内连续**、不同组允许同名（菜单按组画成树，组名已经区分），不会再出现「甲组 1、2，乙组占掉 3，甲组下一部成 4」的空洞。判据在 `web/director/groups.js` 的 `nextProjectName`。`tests/director-groups.mjs` 与两条真浏览器 e2e 同步覆盖折叠、拆分按钮、导出全部与序号。
- **本机素材链路的几处修补**：同来源账行还在、文件却被删时，`/local-assets/from-url` 重下一份并**沿用原号**（不再回 `reused` 假成功、让前端拿到 404）；`rebind` 整批共用一份表与一份快照、最后一次落盘，`total` 报请求条数、`omitted` 报没处理的尾巴；按号补建只剩 `adoptBodyByHint` 一份判据（`localAssetRepair` 只留负缓存），命中已被别的账登记的文件时只挂别名、不补第二条账，同号旧行补建时保留 `upstream/detail`；`from-url` 下载后的「裸行认回」与「内容指纹命中」合成一次查表；999 个同名后的兜底文件名把时间戳插在可移植尾标**前面**（号不再丢）；项目文件的素材线索校验失败改为只丢线索、作品照常导入，导出回执与确认框统一成「把视频文件放进库根即可认回」；「投过了」标记改存内存 WeakSet，不再随工作区 / 项目文件漂到新机器让历史补扫整批跳过。
- **数据保存与备份收敛**：服务端 `data-store / cloud-store / prompts-store / fs-atomic / asr-store / search-store / skills-store` 七份合成 `server/data-hub.js` 一份，磁盘上的业务数据从一堆 `<key>.json` / `.bak.json` / `.cloud-*.json` 收成 `.data/state.json` 与 `.data/backup.json` 两份。旧文件一次性迁移：`state.json` 写齐后回读逐键比对校验和与正文，全通过才把旧文件挪进暂存目录逐个删除；不做旧格式兼容层。`server/local-root.js` / `registry-config.js` / 资产索引 / FCPXML / 本机资产路由改从状态仓读键，原子写原语也只留 `data-hub.js` 这一份。
- **统一备份中心**：新增 `/backup/{status,export,verify,create,preview,restore,import}`。快照轮转 5 份、带 sha256，覆盖 / 删除 / 云端拉取 / 恢复前自动留一份；删除 / 云端覆盖 / 迁移 / 恢复前 / 手动这几类撤销点强制新增，普通覆写 10 分钟内去重。`state.json` 校验和不通过时拒绝写入并由 `/backup/status` 报出 degraded（两份文件都得健康才算 `ok`）；旧 `/cloud/backups` 与 `/cloud/restore` 删除。
- **导演台项目文件（导出 / 导入完整工程）**：页头短片下拉底部新增「导出当前短片 / 导出全部短片 / 导入项目文件」三颗入口。包里带每一镜的全部候选（含未选用 / 失败 / 草稿）、提示词与台词、参考图与首尾帧、选用 / 裁剪 / 锁定、成片轨、画幅与项目组名；与页头那四档「只带选中画面」的导出互不替代。格式闸门 / 校验和 / 清洗 / 导入归一化收在新建的 `web/director/project-pack.js` 一份纯件里：只认 v1，旧版 / 高版本 / 校验和对不上一律零写入拒绝；导出只清 `blob:` 临时地址与视口游标并报数；导入追加为新短片，撞 id 换一枚、撞名加后缀、在途生成标成可重试，绝不覆盖现有作品。视频字节不进包；换机器时把视频文件（媒体包的 `media\` 也行）放进本机资产库，导入会按随包的素材线索认回旧号。新增 `tests/director-project-pack.mjs`（111 项）与 `tests/e2e/director-project-pack.cjs`（59 项，真浏览器点按钮、导出读字节、导入、坏包零写入）。
- **整包备份 v2**：`web/ui/datasync.js` 的 `PACK_VERSION` 升到 2，包里恒带 `/backup/export` 出的服务端快照（业务键 / 资产索引 / 提示词归档 / 云同步状态与基线）。导入先让代理校验 checksum，对不上就一项都不写；提示词归档不再从 `PromptLog` 导第二份。设置页把数据、快照、设置导出与云同步收成一张「数据与备份」卡，覆盖前不再往下载目录丢 JSON，改留一份可在界面上直接恢复的快照。新增 `tests/data-hub.cjs`（迁移 / 降级 / 逻辑视图 / 轮转 / 恢复 / 端点，70 项）并登记进 `tests/all.cjs`。
- 新增 `npm run ci`（`check` + `static` + `test`）与 `.github/workflows/ci.yml`：push / PR 在 Windows + Node 22 上跑秒级判据；浏览器 e2e 仍不作提交前置。
- `/sys-status` 增加独立的「产品版本」字段，设置页「本机环境」与复制文本同时显示；`代理.版本` 仍是供应商注册表版本，语义不变。
- `tests/doc-contract.cjs` 增加三条契约：README 的页面数 = 路由表条数、README 的 scripts 清单 = `package.json` 的 scripts、CHANGELOG 的最新版本 = `package.json` 的 version。
- README 修正页面数、e2e 命令口径，补全 scripts 清单。
- 整包备份导入加格式闸门：只认当前一版（现为 v2），旧版 / 未来版本 / 无版本 / 缺服务端快照一律拒绝且零写入；确认框在导入前显示差异摘要（覆盖哪些、保留哪些、归档同名不覆盖）；写入失败的项在回执里报数，不再静默吞掉。新增 `tests/data-pack.cjs` 并登记进 `tests/all.cjs`。
- 新增全局命令面板 `web/ui/command.js`（Ctrl/Cmd+K 唤起）：候选页只从 `WB_ROUTES.pages` 现取、跳页只走 `GoPage.go`；全局只占一个唤起键，↑↓ / Enter / Esc 在面板内消化并截断，避让导演台键盘作用域岛；输入框与输入法合成中不抢键。新增 `tests/command-palette.cjs`，`tests/spa.cjs` 首屏脚本预算按「为什么不能按需」记账 +1 枚。
- 设置页只留标签与状态：删掉页面副标题、每张卡的说明行、`.pb-tip` 提示条、缓存逐项说明、Skill 区的解释文案、目录轨的组说明，以及账号卡上「不经过云供应商 / 转发到某地址」那几句；界面偏好与产物存放那几段长说明收成短句，账号摘要、同步状态与存档位说明一并压短。
- 设置项右侧的说明文字一并删掉：界面偏好的三句（产物自动存本机 / 优先用本机文件 / 不显示云端任务）、素材库那五项（音色方式、默认生图型号、默认语音型号、出几张候选、出几条语音）、失败重试的「填 0 = 不重试」、反问档位的「也管导演台的拆分镜 / 改分镜」。`Chars.SET` 与 `UI_PREFS` 里对应的 `hint` 字段一并去掉，渲染处不再有 hint 分支（不留「声明了但没人读」的字段）。`tests/director-split-ask.mjs` 那一条从「文案里写清它也管拆分镜」改为守接线（设置页的键名 = `TextAI.askMode` 读的键）。
- 设置页左栏目录轨不再摆「值速记」：每行只剩图标 + 栏目标题（原来每行右边压着一列「5 家 · 图 1 / 视…」「300 秒 · 重试 1…」这类短字，长一点就被截成省略号）。`NAV_VALUE` / `navValueOf` / `uiPrefLabel` 与样式里的 `.set-rail-lead` / `.set-rail-v` 一并删掉，不留死代码；`tests/e2e/settings-nav.cjs` 的「值速记填满」断言随之去掉，组标题上的条数保留。
- 设置页的紧凑勾选行（`.krow.tight`：侧栏默认展开 / 操作成功也给一声提示 / 各项开关）底色从 `--panel2` 的灰底改成卡片面（浅色档纯白），与供应商卡同一口径。
- 设置页卡内那一族「白面」组件（供应商卡 / 汇总条 / 润色块 / 云同步面板 / 搜索结果正文 / Skill 变量空态）底色统一到卡片面：浅色档是纯白（原来是 `--panel2` 的灰蓝），供应商卡改由发丝描边分层（原来描边透明，白底上会看不见）；深色档与卡面同色、同样靠描边分层。强调色不动。
- 设置页剩下的块级灰底一并收进同一口径：数据行（`.krow`：数据文件 / 浏览器存储 / 云同步 / 备份）、供应商卡里的能力子块（`.incard` / `.capform-text`）、型号清单面板（`.mpanel`）、Skill 预览与筛选条都改成卡片面。灰只留给小控件与状态牌（按钮 / 芯片 / 输入框 / 停用态）。
- 新增控件阴影 `--shadow-ctl`（按钮 `.ghost` / `.pri` / `.tool`、下拉 `.dd-btn`、输入框与 `.ui-pill` 统一读它）：贴边 1px 的描边影 + 底边硬投影 + 一圈小光晕，上下左右四边都有边界；原来这些控件只带 `--shadow-1`（1px 2px 的小偏移），落在白卡上只剩底边一条、看着是平的。深色档换成浅描边影 + 黑投影（深底上黑描边看不见，控件会与卡片连成一片）。
- 导演台「高级设置」里那颗时长数字框也改用 `--shadow-ctl`（描边让位给影，补 hover / focus 态），与同一张卡里的下拉、开关同一层厚度。
- 提示词归档不再单独选位置：默认目录改成**库根下的 `提示词\`**（`server/data-hub.js` 的默认值由注入的 `localRoot` 现算，白名单放行用户挑的库根），设置页那一格从输入框改成只读路径；`prompt_dir` 本地键与 `PromptLog.dir` / `setDir` 一并删除，云同步与整包导出不再传 `promptDir`，`user-dirs.promptsRoot` 随之删掉。`tests/local-root.cjs` 增加三条判据（与库根同根、换根跟着换、库根在下载目录之外也合法）。
- 「打开目录」统一到 `server/open-dir.js`（提示词归档与 FCPXML 工程共用）：Windows 上先起 explorer，再用 `AttachThreadInput` + `SetForegroundWindow` 把那个窗口拽到应用前面。以前由后台代理拉起的资源管理器会被前台锁压在应用窗口后面 —— 点了「已导出 FCPXML 工程目录」，文件夹其实开了，用户只看见自己的窗口没动。前台锚定的 P/Invoke 片段抽到 `server/win-fg.js`，与设置页「选择文件夹」共用一份。
- 任务卡动作区不再钉死两行（`ui.css` 去掉 `grid-template-rows: repeat(2, --sz-ctl)`，改 `grid-auto-rows`）：只有「展开详情 / 下载」两颗的完成卡，第二行原来整行空着，卡片底部多出 36px 空洞。等高仍成立 —— 同一排由更高的那张 stretch 定行高，多出的空间被 `.acts` 的 `margin-top:auto` 收在正文下方，按钮始终贴着卡片底边。资产库紧凑档与收藏页的 `card-acts` 同吃这一条。
- 卡面「下载」从 10% 淡紫底改成 `--sel-bg` 淡紫底 + `--acc-line-32` 描边 + 强调色加粗 + 轻投影（实心 `--pri` 试过，用户回「过于深」，一屏六张卡各压一块深紫太重）；hover 只抬阴影，不加深填充。
- 工作台右栏任务卡加「收藏」那颗星：与资产库同一份公共件 `Wb.favBtnHTML` / `Wb.bindFavBtn`（`web/ui/workbench.js`），条目归一 `Wb.favEntryOf`（资产库 `src/type/duration`、工作台 `raw/mtype/durationSec` 只在这一处对），资产库原来私有的一份删掉。ui 层不读 domain 的收藏表：按钮只按 `on` 画，收 / 拿由页面把 `isOn / toggle` 两句接进去（分层方向判据 U5 从 87 处降到 85 处）。没有产物号的任务不画星；`cardSig` 带收藏位，别的页收 / 拿之后回来会重画；`fav-change` 在挂载时订阅、卸载时摘掉。`tests/e2e/task-cards.cjs` 加三条判据（有字节的卡都画星 / 没字节的不画 / 点一下真的进收藏）。
- 动态加载档的跳页改成「按每页条数取回 + 落位」：落点算式收进公共件 `Wb.viewport.revealPage(cards, pageNo, pageSize)`（工作台右栏与资产库共用），输入第 N 页后除了把前面几页取回来，还会把第 N 页的头一条滚进视野（不够就落到最后一条）。以前只取不落，画面停在第一条，看着像没跳。工作台那颗按钮文案也从「取到第 N 页」改回「跳页」，title 写明每页多少条；`tests/e2e/pager-row.cjs` 加一条落点判据（第 20 页落到第 39 张、超出页数落到最后一张、容器真的滚了）。
- 工作台左栏改成「正文一段滚 + 生成区钉在栏底」两段（`.wb .col-left > .wb-body` / `.wb-dock`，与导演台右栏 `ed-body` / `ed-footer` 同一副）：以前整栏是一只滚动容器、生成按钮跟在内容最末 —— 提示词长或参考素材多时要一路滚到底才够得着按钮，窗口高而内容短时按钮又浮在半空、下面留一大片空白。现在左栏自己不滚，估价 · 生成按钮 · 不可用原因 · 状态行 · 余额 / 重复提交提示钉在栏底（`margin-top:auto`，内容没占满也贴底）；「原始请求」那块能展开整份 JSON 的归正文，放钉底里一展开就把按钮挤走。≤1100px 单列时整块 `.layout` 在滚，钉底段改 `position:sticky;bottom:0` 贴住视口底。`Wb.viewport.host` 会自己爬进 `.wb-body`，重画还位那三处调用点不用改。`.wb #status` / `#goWhy` 两条样式原来写的是 id（Vue 版这两只元素只有 `data-r`、从不写 id），从迁到 SPA 起就没命中过，这次按 `data-r` 选。新增 `tests/e2e/studio-dock.cjs`（高窗贴底 / 矮窗正文滚而按钮不动 / 换类型不丢 / 单列 sticky），`tests/all.cjs` 与判据条数同步。

影响：只动文案与配色，不改数据形状，不需要重打 `tests/data-baseline.json`；`tests/e2e/settings-nav.cjs` 的「每组一句说明」与「回车必滚动」两条断言按新口径调整（筛选后只剩含命中的卡，落点已在首屏时不再硬滚）。

影响：工作台左栏那一条不改数据形状；视觉回归里 `settings` 与 `chat-src` 那 6 档基线按上一批设置页改版后的实际画面重拍（改版当时没跑 `ui-visual`，基线还停在旧外观），工作台四档不变。

影响：归档位置只剩库根一处（换台机器不会带着路径走）。以前填过 `prompt_dir` 的机器，那一格会被旧键清理带走，归档回到「库根\提示词」；老目录里的 .md 不自动搬（与换库根不搬产物同一口径），要找回来把整个目录挪进新位置即可。

影响：三批都不改数据形状，不需要重打 `tests/data-baseline.json`；命令面板是新增外壳级浮层，默认隐藏，不进视觉回归画面。

影响：只动文档、判据与一个只读状态字段，不改数据形状，不需要重打 `tests/data-baseline.json`。

- WebDAV 默认云端文件夹名跟仓库名对齐：`ai-workbench` → `imago`（`web/pages/settings.js` 的 `CLOUD_DEFAULT_URL`；设置页输入框的 placeholder 由模板绑到同一份常量，不再两处各写一遍地址）。

影响：只改默认地址，不改数据形状、不需要重打 `tests/data-baseline.json`。浏览器里已存过 `sk_cloud_url` 的机器不受影响（旧地址原样保留），要用新目录得在设置页自己改；云端旧目录里的文件不会自动搬。

- 云同步修两处「`.env` 填了却像没生效」：`/cloud/status` 的 `envConfigured` 改按 `CLOUD_WEBDAV_USER` + `CLOUD_WEBDAV_PASS` 判定（地址常由设置页给，不该要求 `CLOUD_WEBDAV_URL` 也非空）；组合根给云同步 store 补注入 `writeKey`，此前同步状态与基线写不进 `state.json`（日志报 `writeKey is not a function`），设置页一直显示「还没有同步过」。设置页状态行改成「凭据在代理侧（账号密码留空即用）」，说清 `.env` 的账号密码不会回显。`tests/data-hub.cjs` 加 6 条判据（来源判定 / 页面覆盖 / 状态落盘 / 凭据回退）。

影响：不改数据形状、不需要重打 `tests/data-baseline.json`；`.env` 里已配账号密码的机器，重开设置页就能在状态行看到凭据来源。

- 设置页与 `.env` 的口径统一成「页面留空 = 用 `.env`，页面填了 = 以页面为准」：云同步地址栏不再把空串顶回默认地址（`initCloud` 只在本机从没存过这个键时给示例值），三格 placeholder 都点明留空用 `.env`；服务端 `cloudCfg` 原本就是这套优先级，这次给 URL 那一格补上回退/覆盖判据。`.env.example` 补上口径说明，并修正提示词归档目录那段过时注释（现在跟着库根走，设置页只读）。`tests/data-hub.cjs` 加 2 条、`tests/settings-schema.cjs` 加 3 条判据。

影响：不改数据形状、不需要重打 `tests/data-baseline.json`；本机存过地址的老配置不会被自动清空，想改用 `.env` 的地址要自己在设置页清空地址栏（并在 `.env` 里填好 `CLOUD_WEBDAV_URL`）。

- WebDAV 地址补最后一档内置默认 `https://dav.jianguoyun.com/dav/imago/`（文件夹名跟仓库名一致），三格口径收敛为「页面填了 > `.env` > 内置默认（只有地址有）」。默认地址只定义在 `server/data-hub.js` 的 `CLOUD_DEFAULT_URL`，经 `/cloud/status` 的 `defaultUrl` 下发给设置页做输入提示；设置页不再把默认地址预填进输入框（预填等于「页面填了」，会把 `.env` 写的地址压掉），账号与应用密码仍没有默认值。`server/app.js` / `.env.example` / `AGENTS.md` 同步口径，`tests/data-hub.cjs` 加 4 条（默认回退 / 空白视为留空 / 状态下发 / store 暴露）、`tests/settings-schema.cjs` 加 2 条改 1 条判据。

影响：不改数据形状、不需要重打 `tests/data-baseline.json`；`.env` 里 `CLOUD_WEBDAV_URL` 留空、账号密码已配的机器，不用再补地址就能测试连接与同步（页面地址栏保持空），页面里已存过地址的本机仍以存的值为准。

- 导演台短片菜单里三颗项目文件入口收成**同一层级**：`导出当前短片` / `导出全部短片` / `导入项目文件` 统一用 `.pm-io` 行（同样的图标位与右对齐 hint），删掉「导出拆分按钮 + 尾钮缩进子级」那套结构 —— 以前导出是带边框的按钮、导入是一行，导入看起来低了一级。`pmIOSplitOpen` 状态与 `.pm-io-split` / `.pm-io-sub` 样式一并删除；三行补上 `role="button"` 与 Enter / 空格键盘可达。`tests/e2e/director-project-pack.cjs` 改为守「三颗同级、顺序固定、没有拆分与子级」，`tests/all.cjs` 注释同步。

影响：只动导演台短片菜单的结构与样式，不改工作区 / 项目包数据形状，不需要重打 `tests/data-baseline.json`；菜单默认折叠，页面级视觉基线不用重拍。

- 导演台「项目文件」恢复**导出拆分按钮**并补第三档范围：左半「导出当前短片」直接导出，行尾 chevron 是单独一格热区（撑满整行高、竖细线分隔），摊开「导出全部短片」与新增的「导出当前项目组短片」（同组全部，hint 带组名与部数）；「导入项目文件」仍是并排同级的一行，不与导出分主次。当前短片没归组时按组导出那格标为不可用（`.pm-io-off` + `aria-disabled`），点一下把原因写进状态栏。`exportProjectPack(scope)` 由布尔改成 `'current' | 'all' | 'group'`（`true` 仍兼容为全部），按组导出的文件名带组名；`clearProjMenuStates` 一并复位尾钮。`tests/e2e/director-project-pack.cjs` 重写为 34 条（两颗同级入口 / 尾钮两种范围 / 三部短片分档：当前 1 · 全部 3 · 本组 2 / 未归组不可用 / 收起再摊开不残留次级），`tests/all.cjs` 注释同步。

影响：只动导演台短片菜单的结构、样式与导出入口，不改工作区 / 项目包数据形状，不需要重打 `tests/data-baseline.json`；菜单默认折叠，页面级视觉基线不用重拍。

- 导演台项目文件：导出尾钮里「导出当前项目组短片」挪到「导出全部短片」**之上**（窄范围在前、全量在后），组名与部数的 hint 不变。项目组随包往返改为**只认组名**：导出时把 `groupId` 抹掉（组 id 是导出那台机器的工作区身份，跨机器要么指空、要么撞进本地另一拨同 id 的组），只带 `groupName`；导入时本机有同名组就并进那个组、没有就按名字现建一个，同一份包导两次不会得到两个「默认组」。确认框先说明「本机没有同名组就新建、已有同名组就并进那个组」，导入回执分别报「新建 N 个项目组（组名）」与「N 个项目组并入了现有同名组」，导出回执加上组数。老包 / 手改过的包里若还留着 `groupId`，导入归一化会一并抹掉。`tests/director-project-pack.mjs` 加 8 条（组 id 不随包走 / 带 groupId 的老包要抹掉 / 组数统计 / 确认框说明），`tests/e2e/director-project-pack.cjs` 扩到 44 条（顺序 / 组名认领 / 同名并入现有组 / 无同名组现建 / 回执措辞），`tests/all.cjs` 注释与 `AGENTS.md` 同步。

影响：只动导演台项目文件的导出顺序与组归位口径，不改工作区数据结构、不需要重打 `tests/data-baseline.json`；项目包仍是 v1（组名本来就在 `projects` 的校验和里），旧包照常能导，只是导入后不会再带着导出那台机器的组 id。菜单默认折叠，页面级视觉基线不用重拍。

- 导演台项目文件导入：撞名后缀不再只判一次，改成往后连续编号 —— 第一次「X（导入）」、再撞「X（导入 2）」/「X（导入 3）」……。判定同时看**本机已有短片**与**这一批里刚分出去的名字**：同一个包连导两次（本机还留着原片和上一份「（导入）」）以前会得到两部都叫「X（导入）」的短片，包里本来就带两部同名短片时也一样，现在都能分开。实现在 `web/director/project-pack.js` 的 `pickProjectName`（`prepareProjectPackImport` 内），导入回执改成「N 部短片因重名加了「（导入）」后缀」。`tests/director-project-pack.mjs` 加 7 条（第二次 / 第三次导入接着编号、同一批同名当场分开、没撞名不改名），`tests/e2e/director-project-pack.cjs` 扩到 46 条（同一份包连导三次后组内与全菜单都不存在同名短片）。

影响：只动导入归一化的命名规则，不改项目包格式（仍是 v1）、不改工作区数据结构，不需要重打 `tests/data-baseline.json`；已经导进来的重名短片不会被自动改名，只影响之后的导入。菜单默认折叠，页面级视觉基线不用重拍。

- 导演台项目文件：导入前把两处「要不要动你的东西」的问句交回给用户，不再替人决定。① **项目组重名**：本机已有同名组时先问「并入现有同名组 / 给导入的组改名」——选改名就给导入的那一组加「（导入）」后缀（本机连这个名字也有就接着编 2、3…），同一个组里的几部只改一次名，本机原有的组与短片一个字节都不动；本机没有同名组时照旧直接新建，不问。② **内容完全一致**：按作品内容算指纹（`projPackFingerprint`，id / 名字 / 组 / 面板补的 `combo`·`adv`·`duration` / 空默认值都不进指纹，成片轨照比），包里的短片与本机某部一模一样时先问「跳过这些 / 照导并重命名」；选跳过就一部都不写、也不再问组名与确认框，回执直接说明「N 部与本机一致，一部都没重复导入」。两问都取消 = 整次导入放弃，工作区不动。实现：`web/director/project-pack.js` 新增 `scanProjectPackConflicts`（只报事实）与 `projPackFingerprint`，`prepareProjectPackImport` 接 `groupPolicy` / `groupTaken` / `skipIndexes` 三个口子并回报 `skipped` / `renamedGroups`；`web/director/engine.js` 串起两问与回执。
- 导演台项目文件菜单：摊开后的入口不再用强调色（蓝色），改成正文色 —— 它们只是菜单里的一段，不该比短片行更抢眼；同时整组缩进进 `.pm-io-body` 的一条竖线里，一眼看得出是长在「项目文件 · 导入 / 导出」那一行下面，而不是与上面的短片行同级。
- 判据：`tests/director-project-pack.mjs` 加 13 条（指纹只认内容 / 面板默认值不算 / 成片轨时长照比 / 组名撞车扫描 / 合并与改名两种策略 / 同组只改一次名 / 跳过不入列表），`tests/e2e/director-project-pack.cjs` 扩到 59 条（多窗导入的走法、改名后本机原组一部不少、全跳过时行数不变且不再弹确认框、入口缩进与配色），`tests/all.cjs` 注释、`AGENTS.md`、`README.md` 同步。顺带把「素材线索校验和对不上」那条判据改成现在代码的语义：只丢线索、作品照常导入。

影响：只动导演台项目文件的导入交互与菜单观感，不改项目包格式（仍是 v1）、不改工作区数据结构，不需要重打 `tests/data-baseline.json`；本机已有的短片与组不会被改名或合并（改名只发生在**导入的那一份**上）。菜单默认折叠，页面级视觉基线不用重拍。
