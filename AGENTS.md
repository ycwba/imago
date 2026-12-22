# AGENTS.md —— 硬约束与结构

> 唯一约定清单。只写：必须遵守什么、唯一实现在哪、怎么验证。
> 产品说明见 `README.md`，版本与批次见 `CHANGELOG.md`，设计规范见 `docs/设计规范.md`（唯一真相）。
> 与代码冲突时以代码为准，并同步对应文档。

## 工作方式

- **大任务先立项**：跨多文件 / 多批次的改造，动工前在 `docs/` 新建 `进行中-<主题>-YYYY-MM-DD.md`（名称前方是任务状态、日期在尾），写明目标、范围、步骤计划、验收命令。
- **计划四态**：计划项标 `[ ]` 未开始 / `[~]` 进行中 / `[⏸]` 停手中 / `[✓]` 已完成。**动工任何一项的第一步永远是先把该项标成 `[~]`**——先改状态、再做事情，顺序不许反；不标 `[~]` 就写码一律算违规。做完立刻改成 `[✓]`；中途停手（等验证 / 等确认 / 换批次）改成 `[⏸]` 并注明在等什么，回来动工时改回 `[~]`；停手不许退回 `[ ]`。
- **边做边记（每个小任务都要立刻回写，不许攒到批次末尾）**：**每完成一个小任务（一个 plan 勾选框、一处改动 + 一次验证），当场就回写文档**——把对应项从 `[~]` 改成 `[✓]`，并在「完成记录」最上面加一条（新记录永远在最上）。记录里写清：时间 `YYYY-MM-DD HH:MM`（精确到分钟）、做了什么、跑了什么验证、结果、遗留。绝不允许「代码全做完 / 全批提交前才集中补状态」——那样文档中途一直停在旧状态，与实现脱节，正是要禁止的。任务结束前文档必须与最终实现一致，计划项不得遗留 `[~]` 或 `[⏸]`。
- **完成状态在文档最前方**：「完成记录」一节永远放在文档**最前面**（标题之下、目标之前），打开第一眼就是最新进展；新记录加在最上面，不写到文档尾部。
- **完成即改名**：任务收尾时把文档改名为 `已完成-<主题>-YYYY-MM-DD.md`（状态换成「已完成」前缀、日期留在尾部），再随该批次提交。
- **文档状态命名**：`docs/` 下任务文档只有两种状态前缀——`进行中-<主题>-YYYY-MM-DD.md` 与
  `已完成-<主题>-YYYY-MM-DD.md`，日期是立项日、留在尾部不随完成改。`docs/设计规范.md` 是常驻规范，
  不带状态前缀。已完成文档归档在 `docs/archive/`（索引 `docs/archive/README.md`），内容不删；
  引用归档文档写全路径 `docs/archive/已完成-…`。进行中的文档不进 archive。
- **完成记录格式**：每条一行起头 `- YYYY-MM-DD HH:MM <批次/小项>：<做了什么>。验证：<命令与结果>。遗留：<没有就写无/见遗留区>。`
  时间精确到分钟（本地时区）；新记录加在「完成记录」最上方；遗留逐条进「遗留」区，不埋在记录里。
- 小改动（单文件、一两处）不必立文档。
- 一个批次一次提交；提交前跑 `npm run check` + `npm run test`。

## 项目定位

- 本地优先的 AI 创作工作台：Vue 3 SPA + 本地 Node 代理（`proxy.js` → `server/app.js`，默认 `http://localhost:5175`）。
- 页面只与同源地址通信；平台密钥只保存在代理侧；数据默认留本机。
- 业务数据只有两份文件：`.data/state.json`（设置、密钥、ASR / 搜索 / Skill 状态）与 `.data/backup.json`（最多 5 份带 sha256 的快照）。
- 另有本机资产账 `.data/local-assets/`、模型缓存 `.data/models/`、用户 Skill `.skills/`。
- 用户产物落在库根 `下载\成像\`：`图片/` `视频/` `音频/` `其他/`，提示词归档 `提示词/`。库根算法只有 `server/local-root.js`：`ASSETS_DIR` > `sk_local_dir` > `下载\成像`。
- 七个页面（侧栏 6 + 设置）：导演台、工作台、素材库、收藏、资产库、用量、设置。路由表只有 `web/core/routes.js`。

## 目录结构

```text
proxy.js                  薄入口：默认 UV_THREADPOOL_SIZE=8，require server/app.js
server/
  app.js                  组合根：只按顺序装配依赖、接线
  app/                    config 配置 / log 日志 / http 小件 / session 会话 /
                          guard 护栏 / sys-status 体检 / server-host 服务器 / boot 启动收尾
  registry-config.js      注册表装配与对外接口（allProviders 合并入口）
  registry-data.js        供应商注册表 REGISTRY 声明数据（纯数据）
  registry-custom.js / registry-prefs.js  本机覆盖：自定义接口 / 型号清单偏好
  relay-gate.js           按平台的在途转发闸与退避重试
  local-root.js           库根（本体住在哪）的唯一算法
  local-assets-store.js   本机资产组合根：装配各域、对外接口（调用方只认这一处）
  local-assets/           identity 身份与落点 / scan 磁盘扫描 / ledger 账 /
                          adopt 对账认回 / actions 动作
  scan-worker.js          库根走树（worker 线程）：dirScan 的走树与 fid 算法唯一实现，主线程兜底共用
  file-safe.js            Node 侧文件名实现（与 web/ui/ui-pure.js 同算法的登记例外）
  index-store.js          本机资产索引 journal（串行 update 队列）
  media-src.js            素材地址解析与下载
  user-dirs.js / open-dir.js / win-fg.js   用户目录、打开目录、前台锚定
  data-hub.js             唯一数据层组合根：装配各域、对外接口（调用方只认这一处）
  data-hub/               fs-atomic 原子写 / state 状态仓 / backup 快照 / asr / search /
                          skills / prompts 归档
  channel-cred.js         识别 / 搜索两条通道共用取数件
  static.js               静态文件（ETag / brotli / gzip / CSP / warmStatic）
  security.js / outbound.js   同源、Cookie、出站护栏 / 出站 HTTP
  health.js / lock.js / zip.js
  providers/validate.js   供应商声明校验
  routes/                 dispatch 路由装配与分发表 / system / static / capabilities / registry /
                          relay / outbound / local-assets / usage / cache / skills / fcpxml /
                          pick-dir / asr / models / search / http（唯一 JSON 回包口径 sendJson / fail）
shell.html                SPA 外壳（CSP、启动脚本、公共模块）
web/
  app.js                  Vue 外壳：hash 路由 + KeepAlive + 页面预取
  shell-boot.js           主题解析与「在外壳里」旗标
  boot-assistant.js       首屏后空闲加载助手
  core/                   routes / page-css / bridges / page-context / hooks / activity / actions / report
  pages/                  各页面；成块逻辑进 pages/<页>/<块>.js
  pages/studio.js         工作台装配（Vue 组件 + runPage 逐域装配）：实现按域在
                          pages/studio/（state 跨域状态 / core / models / slots / params /
                          polish / submit / history-data / history-cards / history-tools /
                          boot / cross-col / split / videofill），chunk 预取域文件
  pages/settings.js       设置页装配（Vue 组件 + 逐域装配）：实现按卡片域与保存管线在
                          pages/settings/（state 跨域状态 / custom / models / channels /
                          accounts / save / prefs / transfer / data / system / skills /
                          nav），chunk 预取域文件
  media-backend.js        浏览器内媒体后端（info / frame / thumbs）
  media-export.js         浏览器内离线导出（合成 / 混音 / 编码）
  media-stretch.js        WSOLA 变速不变调唯一实现（主线程回退与 worker 共用）
  media-stretch-worker.js WSOLA worker（importScripts 同一份实现）
  director/               index + template.html + engine.js + engine/<域>.js + 纯算法模块 / worker
  director/engine/gen.js  生成域门面（只装配）：实现按域在 engine/gen/（chain-wait / poll /
                          submit / plan / dialog / polish / run / recover），跨域件经 S 传递
  director/engine/panel.js 右栏门面（只装配）：实现按域在 engine/panel/（model / adv /
                          gate / refs / lines / editor），跨域件经 S 传递、renderEditor 晚绑
  render/                 预编译 render 函数（工具生成，不手改）
  ui/                     ui-pure（无状态层：转义/图标/格式化/文件名/媒体类型）/ ui（有状态层：
                          Dropdowns/Chips/PickSel/偏好/LS）/ forms / net / store / kv / toast /
                          datasync / skills / workbench / sidebar / badge-state / raw-request /
                          asset-mention / index
  ui/forms.js             表单族门面（ESM，只装配）：实现按面在 ui/forms/（base keepBodyScroll /
                          inline-polish / cfg-strip / prompt-review / confirm / ui-dialog /
                          prompt-form / date-picker / split-plan），每面自己的 IIFE 只经 window
                          面互调，shell.html 以 module 挂载（经典脚本后、app.js 前）
  ui/workbench.js         Wb 门面（ESM，只装配）：实现按域在 ui/workbench/（base / history /
                          filter / viewport / vframe / thumbs / detail / actions / cards /
                          poller / pager / split / lightbox），needs 补载一枚、chunk 预取域文件
  domain/                 api / assetlib / gen-forms / asset-transfer / export-dir / export-formats /
                          local / capabilities / text-ai / gen-rules / fav / prompt-log / asset-picker /
                          ai-find / chars / ident / asset-ref / identity / semantic / asr / search /
                          zip-read / chat/text-util / text-ai/contracts
  domain/text-ai.js       文字 AI 门面（ESM，只装配）：实现按域在 domain/text-ai/（def 内置默认
                          与词汇表 / prompts 分类与契约表 / prov 供应商与型号 / media 多模态 /
                          chat 对话与流式 / polish 反问与润色 / balance 余额与验钥 /
                          contracts 机器契约表），同一对象分片按原顺序 assign，chunk 预取域文件
  domain/api.js           接口层门面（经典脚本）：顶层取数函数（mediaKey / netFetch / respBody 等
                          全站裸调的全局面）+ Api 装配；实现按域在 domain/api/（core 注册表状态
                          与错误文案 / registry 注册表与请求 / create 创建体拼装 / tasks 落盘
                          缓存与轮询 / balance 余额与列表来源），域文件是经典脚本、排在门面
                          之前只定义工厂（assetlib 求值期裸读 LIST_LIMIT_DEF，顺序硬约束）
  domain/chars.js         素材库门面（ESM，只装配）：实现按域在 domain/chars/（base 键与设置 /
                          kinds 类型与库读写 / lib Lib 接口 / draw 出图 / voice 配音型号与参考音频 /
                          synth 定声音与合成 / cast 资产与角色卡 / rename 改名刷引用），
                          跨域件经 S 传递、晚绑走 S 现取，chunk 预取域文件
  features/chat.js        助手外壳门面（ESM，只装配）：实现按域在 features/chat/（state 跨域
                          状态 / page / prompt / session / files / refs / render / watch /
                          cards / send / shell / mount），boot-assistant 空闲预取域文件
  features/chat-tools.js  工具循环与动作目录门面（ESM，build(C) 只装配）：实现按域在
                          features/chat-tools/（query-lib/query-page 只读查询表两半 / gen 生成 /
                          acts-char 素材 / acts-ui UI 原语 / acts-director 导演台 / acts 动作表 /
                          meta 形状表 / registry 注册表），boot-assistant 空闲预取域文件
  styles/                 tokens / ui / wb / sidebar / chat / spa-*.css
tools/                    precompile-vue / tokenize-css / token-lib /
                          sync-skill-contracts / vue-templates/
skills/<id>/SKILL.md      内置 Skill
tests/                    常驻判据、单元、e2e、fixtures、数据基线
启动.bat / launcher.ps1
```

## 构建与运行时

### 零构建与预编译
- 运行时零构建：Vue 3.5.44 runtime-only，`shell.html` 原生 ESM 引 `web/app.js`，页面按需 `import()`。
- 模板源只在 `tools/vue-templates/*.html`；改模板跑 `npm run build`（模板 → `web/render/*.js` + Skill 契约副本）。
- `npm run build:check` 必须绿；生成物不手改。页面组件统一 `render: SomeRender`。
- vendored 依赖只有 `vue.runtime.esm-browser.prod.js`、`web/vendor/mediabunny*`、`web/vendor/asr/`；必须留在库里，不许被忽略。

### 严格 CSP
`shell.html` meta 与 `server/static.js` 响应头同发：

```text
default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self';
font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self';
frame-ancestors 'none'; worker-src 'self' blob:
```

- 不许 `eval` / `new Function`；脚本与事件处理器只从同源外部文件加载。
- `connect-src` 不含 `data:` / `blob:`：dataURL 一律就地解码（`TextAI._blob`），不许 fetch 它。

### 启动器
- `启动.bat` 只做环境检查并拉起 `launcher.ps1`。
- `启动.bat` 的预解析按 `launcher.ps1` 内容哈希缓存；`launcher.ps1` 语法用 PowerShell Parser 检查（`node --check` 看不见）。
- `launcher.ps1` 内嵌 C# 按源码 SHA256 缓存 DLL；失败回退现编。
- 控制台主题 `.env` 的 `WB_THEME=system|day|night`；`启动.bat theme` 委托 `launcher.ps1 -SetTheme` 写回（唯一实现，保留行尾）。
- 端口展示同样委托 `launcher.ps1 -PrintPort`（口径只有 `Get-DesiredPort` 一份）；bat 不用 `for /f` 读 `.env`（中文注释吃行）。`.env` 键读法只有 ps1 的 `Get-EnvRawValue` 一份。

## 设计规范

设计规范的唯一真相是 `docs/设计规范.md`（令牌分层 / 名=值 / 终表、两轴主题、对比度下限 4.5 与核对法、
配色新增流程、悬浮中性与选中强调四画法、五态、组件唯一命名 tag/hint/chip、布局外壳与页头、文案规范、
G26/G27 等判据都在那一份）。本文件不再复述设计条文；改设计先改那份，判据 `tests/doc-contract.cjs`
按它核对可数陈述。取值唯一出处 `web/styles/tokens.css`，公共组件 `web/styles/ui.css`，
样例页 `web/ui-gallery.html` 与真实组件同源。

## 异步身份

长操作（生成 / 配音 / 拆分 / 导出 / 导入 / 拉取）回来写回之前，必须先核对「还是不是我这一趟、
目标还在不在」；对不上丢弃结果，不写回、不报成功。身份三件套，按场景组合：

- **代次（opId）**：每次开新一趟领一枚递增序号，await 回来先查序号仍是当前趟。
  导演台用 `web/director/op-identity.js` 的 `createOpSeq`（`next / isCurrent / invalidate`）；
  前端各页同口径：开新一轮先把代次号 +1 并快照参数，旧响应回来代次对不上直接丢
  （用量页账单 / 余额、联网搜图等都吃这一套，不许旧响应盖新一轮）。
- **in-flight 防重**：计费与不可重入入口同一目标同时只跑一趟，重复触发拿到同一份 Promise，
  不重复计费。导演台用 `createInFlight`，键由调用方按目标身份拼（工程 / 镜头 / 候选 / 台词指纹），
  不拼键等于没挡。无任务号 / 结果未知时按「结果未知」处理，不自动重发（见已知平台事实的幂等条）。
- **指纹绑定**：批准类两段式（先 check 预览、后 run 执行）必须绑定规范参数指纹 + 状态指纹，
  run 时重解析并核对，对不上当场拒；指纹有过期（如助手桥 10 分钟）。规范序列化与指纹只有
  `op-identity.js` 的 `canonicalOf / fingerprintOf / hashOf` 一份，不许各处自己 `JSON.stringify` 后比字符串。
- 导出 / 渲染捕获工程与成片快照再跑，取消按 owner id 认领，晚到的终态不覆盖已取消 / 已完成的终态。
- 缓存类状态有界：`createBoundedMap`（有界 LRU）或等价上限，不裸用无界 Map 攒会话级数据；
  内存预算按 UTF-8 字节算（`utf8Bytes`），不按 UTF-16 码元。

## 写入口唯一与事务

同一份状态只有一个写入口；绕过入口直接改数据 = 撤销 / 落盘 / 索引迟早对不上。

- **导演台 film**：写 `proj.film` 只有 `web/director/engine/edit.js` 的 `commit` / `patchFilm`
  （都经 `beginEdit` 压快照）；转场拖动、标记、轨道眼睛 / 锁同样走它，live 拖动先开撤销窗再改。
  工具条动作全走 `Edit.toolAction`。撤销 = 只追加日志 + 当前指针（parentId 祖先链，
  撤销不穿越已放弃分支），上限 30 条 / 24 MB。
- **服务端 state**：`server/data-hub/state.js` 状态仓 copy-on-write——候选表先拼好、落盘成功才提交
  内存与修订号并通知订阅者；写失败不被下一次成功写带上。逐项 schema 校验，坏形状判 degraded
  并拒绝写入；恢复是降级下唯一允许的校验后原子替换。子 store（ASR / search / skills）订阅
  状态仓变更失效缓存，自写不自失效。备份快照同口径：copy-on-write 落盘才提交。
- **本机资产索引**：`server/index-store.js` 串行 update 队列唯一入口；journal 改 append + fsync
  成功才提交 persisted / touched / cache（失败下次可补写）；快照带 seq、journal 行带 seq + 位置，
  重放只认 seq 大于快照的记录（崩溃窗口不复活已删条目）；compact 失败不算 flush 失败。
- **整包去密钥闸**：整包导出不含密钥——服务端 `stripSecretsFromPackBody`
  （`server/data-hub/backup.js`：剥 `sk_key_*`、清空 asr `service.key` 与 search `key`）与
  前端 `DataSync.exportAll`（滤 `UI_PREFS.secretOf`）两半同口径，标注 `containsSecrets: false`；
  导入旧包先按原样验 checksum 再忽略密钥部分。设置导出同样一律不含密钥（无「含密钥」档，
  `settings/transfer.js` 恒滤 `secretOf`，导入旧设置文件里的凭据键跳过）。新增 secret 类键必须同步登记这几处。
  本机 `backup.json` 快照不走这道闸（含密钥，恢复不用重填）。
- **前端保存真值**：保存类函数回真值（ok / skipped / failed 三态或 `{ok, why}`），
  调用方按真值计数与提示，不许假成功；草稿只清真落盘的。弹窗关闭走 `DialogSettle` 同一出口兑现 Promise。
- 任务号一落盘就等于已付的钱：拿到 `taskId` 就写盘；删 / 放弃前先看是否还在跑。
  异步长任务只碰自己那一份（`const mine = …`）。装配完成之后才落盘（先问 `wsLoaded`）。

## 必要快捷键清单（唯一口径）

命令面板已删除、不恢复；命令式快捷键只恢复下面这份必要清单（用户 2026-12-22 14:56 修正），
清单之外不许新增。每个动作仍必须有可见的按钮或菜单出口，快捷键只是第二入口；
相关按钮 title 标注键名（如「撤销（Ctrl/⌘+Z）」）。
防回归：`tests/copy-guard.mjs` 的 BANNED 含 `CommandPalette` / 「命令面板」与已删项键名，命中即红。

**恢复清单（只有这些）：**

- 导演台：Ctrl/⌘+Z 撤销、Ctrl/⌘+Shift+Z 与 Ctrl/⌘+Y 重做（生成态左栏有撤销按钮、剪辑态走时间线工具条）；
  空格播放/暂停、←/→ 移播放头（Shift 一秒、否则一帧）、Delete/Backspace 删选中片段。
- 批注灯箱：Ctrl/⌘+Z 撤销、Ctrl/⌘+Shift+Z 与 Ctrl/⌘+Y 重做、Delete/Backspace 删选中批注。
- 润色/问答面板：Ctrl/⌘+Enter 提交。助手：Enter 发送、Shift+Enter 换行。

**不恢复清单：** 命令面板、Ctrl/⌘+K、侧栏 Ctrl/⌘+\、助手 Ctrl/⌘+/、
导演台工具单键（M/[/]/+/-、Ctrl/⌘+B/D/M 等）、历史行 Delete/Backspace 删会话。

**输入聚焦不劫持：** 输入框 / 文本域 / 下拉 / contentEditable 聚焦时，
编辑键与撤销归输入框自身（润色/问答面板的 Ctrl/⌘+Enter 提交与助手 Enter 发送是面板内提交键，不在此列）；
按钮聚焦时空格归按钮激活。

**无障碍与编辑键照旧保留：** Esc 关闭 / 取消 / 退层（弹窗、下拉、灯箱、抽屉、拖拽、浮层）；
输入框回车提交与编辑键；列表导航（@素材浮层 ↑↓/Enter/Tab/Esc、灯箱 ←/→ 翻页）；
`role=button/checkbox` 的 Enter / 空格激活；Tab 焦点序。
鼠标修饰手势（Shift/Ctrl+点选、Ctrl+滚轮缩放）不是快捷键，保留。
新功能若「只能靠快捷键触发」，先补按钮出口，不许以加键代替。

## 防重复实现流程

- **新代码先查唯一实现清单**：动手前查「公共层唯一实现清单」与 `docs/设计规范.md` 第 3 节组件表；
  已有实现就复用 / 扩展它，不造第二份。清单没有的新能力，做成公共件并在清单登记一行。
- **命名查重**：新增函数名 / 类名 / 组件名前先全仓 grep 同名（含 tests 与模板）：
  `grep -rn "<名字>" web server tools tests`。同名不同域要改名消歧（`tests/dup-guard.mjs` 守），
  同义异名（同一能力两个叫法）收敛成一个词，文案侧登记 copy-guard、样式侧登记 static-guards。
- **提交前 grep 本批新增名**：每批提交前把本批新增的函数名 / 类名逐个 grep 查重；
  既有重复能安全合并的合并，不能的登记遗留（立项文档遗留区），不悄悄留第二份。
- 登记例外只有两类且必须写明：跨运行时同算法各一份（如 `fileSafe` 浏览器与 Node 各一份）、
  语义分工不同不合并（如卡片族）。例外写进清单对应行，不口头约定。

## 路由与安全边界

### 页面只与同源地址通信
- 外部请求只打同源相对路径：`/registry`、relay 前缀、`/custom/<id>/*`、`/asset/<id>`、`LOCAL_ONLY` 路由。
- 平台接口只走 `Api.request` / `Api.create` / `Api.createBody`；URL 只用 `prov.relay + prov.endpoints.*`。
- 媒体地址只用 `Api.mediaSrc()`；缩略图缓存键用 `Api.mediaKey()` / `Wb.thumbs.keyOf()`。
- 允许的非外部地址：同源相对路径、`data:`、`blob:`。

### 本机路由与会话
- `LOCAL_ONLY`：`/data` `/prompts` `/backup` `/capabilities` `/skills` `/local-assets` `/assets-usage` `/pick-dir` `/env-status` `/sys-status` `/clear-cache` `/repo-update-check` `/cache/*` `/fcpxml` `/models` `/getv` `/getfile` `/fetch` `/s3put` `/custom` `/session/rotate`。
- 会话 Cookie `wb_session`（HttpOnly + SameSite=Strict）跨重启不变，落在 `<数据目录>/.session`；本机路由除同源外还要求它。
- 令牌轮换只有设置页「轮换会话令牌」一颗按钮 → `POST /session/rotate`（LOCAL_ONLY + POST-only）：先落盘成功才换现行值，旧令牌立即失效；响应带新 Set-Cookie，当前标签与同浏览器其它标签（共用 Cookie 罐）自动续上，别的浏览器/配置重新打开页面领新令牌。内部请求现取令牌（`tokenOf`），不许捕获启动时那一枚。
- 新探针先 `GET /` 收 `Set-Cookie` 再打本机路由。
- relay 前缀与 `/asset/<id>` 只接受同源；同一段前缀只允许完全等价的声明共用（`server/providers/validate.js`）。

### 出站护栏
- 代理取字节前必须过 `guardOutboundUrl`（异步，含 DNS）或 `safeOutboundUrl`（同步字面量）：只放行公网 https。
- 代理链：`.env` 的 `PROXY_OFF=1` > 环境变量 > Windows 系统代理；CONNECT 隧道下本地 DNS 校验跳过，`198.18.0.0/15` 仍拦截。
- `/getfile` `/s3put` `/fetch` `/getv` 统一走 `takeOutboundUrl`；4xx/5xx 一律 no-store。

### 本机写盘
- 产物落点由服务端算：`POST /local-assets` 与 `/from-url` 只问存储层（`server/local-assets-store.js` 装配）的 `bodyDirOf` / `newBodyPlace`；请求体的 `dir` 不参与。
- `/from-url` 先按地址或名字的扩展名判类型：文档类（srt/vtt/ass/txt/json…）400 拒收。
- `POST /pick-dir` 必须异步 spawn；返回路径只在 `LOCAL_ONLY` 里。
- 写盘前问余量 `whyNoSpace`；量不到一律放行。

## 能力驱动与供应商
- 模型能力只来自 `Capabilities` / `REGISTRY`：`specs` / `modelsFor` / `blockedRoles` / `illegalPairs` / `inputTemplate` / `rule` / `combos` / `shapeState`。
- 张数、上限、默认值、选项由声明提供；平台没声明的不画、不发。
- 接口怪癖声明化：`pollVia` / `cancelMethod` / `noPromptField` / `idempotencyKey` / `topBools` / `shapeFields` / `template`。
- 文字 AI 三类输入按型号判：`ModelPrefs.mediaOf` > 账号级旧开关 > `/models` 字段 > 注册表 > 不支持。设置入口在账号卡 → 型号面板 → 「这个型号能收的输入」。
- 新平台只改 `server/registry-data.js` 的 `REGISTRY.providers`；结构变了 `REGISTRY.version` +1。
- 提示词素材引用语法由 provider 的 `refSyntax` 声明；资产存储由顶层 `REGISTRY.assetStore` 声明；型号数组字段由 `REGISTRY.modelList.fields` 声明。
- 自定义供应商：一张账号卡 + 一组能力（`sk_custom` 的 `caps[]`），六档平级；密钥存 `sk_key_<条目 id>`。
- 账号卡流归并按 `keyId`；型号偏好按 `<keyId>:<kind>` 分槽；余额取数只有 `sidebar.js` 的 `balRowOf` 一份。
- 识别 / 搜索是两档真能力：在线块住在声明了它的账号卡里；本机 / 浏览器内识别是常驻卡 `__local_asr__`。
- 转发闸按 `keyId || id`：`RELAY_MAX_INFLIGHT` / `RELAY_QUEUE_MAX` / `RELAY_RETRY_MAX` / `RELAY_WAIT_MAX_MS`。排满回 429 并写明「没有扣费」；退避重试只给 GET。
- 有 `cancel` 端点才有取消按钮；没有 `credits` 端点不显示余额但保留勾选框（压暗 + title）。
- 「＋ 添加能力」只给自定义账号；默认平台不再提供补档入口，旧数据已补的那一档仍显示、可撤。

## 数据与用户文件

### 提交边界与用户数据
进库的只有：源码与模板（`web/` `server/` `tools/vue-templates/`）、预编译产物（`web/render/`）、vendored 依赖（`web/vendor/`）、内置 Skill 与判据基线（`skills/` `tests/`）。

- `.env`、`.data/`、`.renders/`、`.skills/`、`node_modules/` 一律不进库。
- 库根指回项目内时，以下一律挡在提交之外：`成像/`（顶层）、`图片/`、`视频/`、`音频/`、`其他/`、`提示词/`，以及历史默认名 `.assets/`、`文件/`、`prompts/`。
- 凭据只认根级：`/*.pem` `/*.key` `/*.p12` `/*.pfx` `/.env`；`tests/fixtures/pki/` 里的自签证书必须留在库里。
- 编辑器与系统垃圾不进库：`.vscode/` `.idea/` `*.swp` `*~` `*.orig` `*.rej` `*.bak` `.DS_Store` `Thumbs.db` `desktop.ini`。
- 仓库根不许散落媒体与归档（`/*.mp4` `/*.png` `/*.zip` 这一族）；交付物只落库根或 `.renders/`。
- 被 `.gitignore` 挡着的文件不许还在库里；`web/vendor/` 不许被忽略。
- 用户的工作区、历史、归档、素材是用户数据，清理前先确认是测试残留。
- 判据：`tests/git-scope.cjs`。

### 写入可靠性
- 覆盖 / 删除 / 恢复前，`server/data-hub/backup.js` 统一向 `.data/backup.json` 留快照（最多 5 份、带 sha256、同内容不留）。
- `state.json` 的 `checksum` 覆盖全部键；对不上判 degraded，**拒绝任何写入**，由 `/backup/status` 报给设置页。
- 写入口与事务口径见「写入口唯一与事务」（copy-on-write、index journal、整包去密钥闸、保存真值）。
- 关标签前注册 flush / dirty：`window.__spaRegister(flush, dirty)`；导演台另写同步救生包。

### 本机资产身份
- 「同一份产物」只有 `web/domain/local.js` 的 `rowOfEntry` 一处：产物号优先，其次任务号且整条只出一份，再次本机号与来源地址（剥签名）。
- 双身份：`fid` = `<dev>:<ino>`（bigint）+ 采样签名 `sig` = `<字节数>:<头尾各 1MB 的 sha1 前 16 位>`。
- 落盘名带可移植尾标 `<规范名>__la_xxx.<ext>`：账丢了 / 换机器按名认回同一枚 `la_` 号。
- 落字节前先 `adoptBodyByHint` 认盘（`from-url` 按规范名 + 字节数 + 尾标，base64 按 `sampleSigOfBuffer`）；认准只补索引、零写入。项目文件导入走 `POST /local-assets/rebind` 批量重绑；同来源账行在但文件没了时重下并沿用原号。
- 三级认回：相对路径 → `fid` → `sig`；认一次落一次；全落空才报「文件不在了」。
- 磁盘对账共用 `dirScan`（30 秒 TTL）；只扫当前库根，跳过 `提示词/` `FCPXML工程/` `.trash/`；盘上有账里没有的由 `localAdopt` 补建一次；同内容并成一条账（`altPaths`）。
- 重复下载并成一张卡：按同一上游产物号或同一 `sig`；删一张卡 = 收掉背后每条账与每份字节。
- 本机资产账是多家共用的一条列表（`local:/local-assets`，按端点去重、由注册表第一家读）：卡片平台归属只认账行 `provider` 注记；
  缺失 / `'local'` / `'本机'` 时按条目 `upstream` 域名认平台（`Api.providerByUpstream`，同域多档按条目媒体档挑那一家——
  拾帧三档共用一个 base；比对只看 hostname，拾帧取产物地址带 :9443 端口），认不出显示「本机」——不挂给读表第一家。
- 云端说成功却没有产物地址：宽限期 30 分钟内按「生成中」，过期判 `expired`；本机有唯一一份视频时当场当本机资产。
- 自动镜像由 `wb:asset-done` 触发；字节经 `POST /local-assets/from-url` 流式落盘。导演台候选 / 关键帧是 `mustSave`，不看 `sk_media_local`；历史补扫不带 `mustSave`。
- 浏览器只留当前会话别名表；账以代理为准（`/local-assets/aliases` / `/local-assets/locate`）。
- 云端取不到时由代理按 `localUpKey` / 平台产物号退回本机那一份（`/getv` `/fetch` `/asset`）。
- 「已丢失」角标按图自己的盒子定位；媒体槽必须 `position: relative`。

### 备份与整包
- 备份走 `/backup/*`（status / export / verify / create / preview / restore / import）；
  整包导出不含密钥（见「整包去密钥闸」），导入旧包忽略密钥部分、本机密钥不被覆盖。
- 已删除的远端同步不恢复：存量键判据只有 `server/data-hub/state.js` 的 `isLegacyCloudKey`
  一份（旧 state / 旧文件 / 旧包读到静默清理或忽略，不报错不降级），前端存量配置走
  `web/ui/ui.js` 的 `LEGACY_KEYS` 清理；copy-guard 登记防回归。

### Git 提交
- 一个批次一次提交 = 一个主题；不相干改动不混。
- 提交前必跑 `npm run check` + `npm run test`（浏览器 e2e 不是前置）。
- 主题一行 + 空行 + 要点列表；批次代号沿用既有字母族，不新造。
- UTF-8 无 BOM；行尾由 `.gitattributes` 定。
- 新增超过 1 MB 的非 vendored 文件先想清楚。

### Git 远端与推送
- 远端唯一：`https://github.com/ycwba/imago.git`；命令按跟踪关系写（`main` 跟踪谁就裸 `git push` / `git pull`）。
- `archive/snapshot-gh` 是无共同祖先的孤儿快照，别合、别当基线。
- 推完核对：`git ls-remote origin refs/heads/main` 与 `git rev-parse HEAD` 一致。
- TLS 握手失败多半是本机代理链：可临时 `git -c http.proxy= -c https.proxy= push`，别改仓库配置。

## 公共层：唯一实现清单

| 能力 | 唯一实现 |
| --- | --- |
| 下拉 / 浮层 | `web/ui/ui.js` 的 `Dropdowns` |
| 网络 | `web/ui/net.js` 的 `Net` |
| 本地存储 / IndexedDB | `Store` / `Kv.at(登记名)` |
| 提示 / 弹窗 / 确认 | `Toast` / `UiDialog` / `Confirm.ask` / `Confirm.arm` / `Confirm.choose` |
| 分段 / 芯片 | `ui-seg` / `Chips.render` / `AiChip.paint` |
| AI 挑几条 / 润色 / 提示词表单 | `AiFind.run` / `InlinePolish` / `PromptForm` |
| 提示词 @素材 | `createAssetMention` / `insertToken` / `mentionAt` / `libraryPicChoices` / `libraryTokenOf` / `libraryRefSrcOf` |
| 拆分片段选项 | `SplitPlan` |
| AI 动作按钮外壳 | `aiBtnHTML` / `aiBtnState`（名字在 `InlinePolish` / `AiFind` 各自家族） |
| 页面尺寸 / 跳页 | `pageModeOf` / `pageSizeOf` / `PAGE_TARGETS`；`GoPage.go` |
| 样式表挂载 / 预取 | `ensureCss` / `preloadModule` |
| 侧栏路由表 | `WB_ROUTES.pages` |
| 可拖动分栏 | `Wb.split.enable` |
| 批量下载 / 多选 | `Wb.downloadList` / `Wb.multi` |
| 媒体地址 | `Api.mediaSrc` / `mediaKey` / `mediaExpired` / `healMedia` |
| 接口取数 | `Api`（`request` / `create` / `createBody` / `pollTask` / `list` / 余额） |
| 资产 | `AssetLib` / `AssetLocal` / `AssetTransfer` / `AssetPicker` |
| 多选点选 | `PickSel` |
| 本机 / 云端徽标 | `badgeOf` / `badgeHTML` + `AssetLocal.stateOf` |
| 素材身份 | `web/domain/ident.cjs` 的 `upKeyOf` / `innerMedia` |
| 拖素材载荷 | `web/domain/asset-ref.cjs` 的 `set` / `read` / `isRef` / `label` |
| 任务 / 卡片 / 分页 | `Wb.poller` / `History` / `detail` / `cards` / `pager` / `viewToggle` |
| 卡片展开 / 锚定 | `Wb.expand` / `close` / `closeAll` / `anchor` |
| 缩略图 / 灯箱 / 下载 | `Wb.thumbs` / `Wb.lightbox` / `Wb.save` |
| 媒体取帧 / 浏览器导出 | `MediaBackend` / `MediaExport`；WSOLA 只有 `web/media-stretch.js` 一份，worker 与主线程回退共用 |
| 导出目录 | `ExportDir` |
| 成片模型 / 时间线纯件 | `web/director/film.js`；`tl-cut` / `tl-resize` / `tl-ripple` / `tl-reorder` / `tl-snap` / `tl-scale` / `tl-peaks` / `tl-markers` / `tl-autoscroll` |
| 胶片条与取帧 | `tl-filmstrip.js` / `slice.js` / `engine/frames.js` |
| 切片打包 | `slice-pack.js` + `slice-worker.js` |
| 拆分镜 / 请求预览 / 候选地址 | `board.js` / `split-assets.js` / `board-preview.js` / `media.js` / `util.js` |
| 拆分镜素材范围 / 新建策略 | `split-assets.js` 的 `scopes` / `resolve` / `last` / `noNewOf`（档位 `NO_NEW` = 不新建素材） |
| FCPXML / 项目文件 | `fcpxml.js` / `project-pack.js` |
| 浏览器内 ASR | `asr-worker.js` + `asr-text.js` |
| 用户目录 / 库根 | `server/user-dirs.js` / `server/local-root.js` |
| 盘对账走树 / fid | `server/scan-worker.js`（worker 线程与主线程兜底共用同一枚） |
| 本机资产落点 / 身份 | `server/local-assets-store.js` 组合根 + `server/local-assets/` 各域 |
| 本机产物镜像 | `web/domain/local.js` 的 `wantSave` / `offer` / `pullPlan` |
| 缩略图 / 切片缓存 | `/cache/{thumbs,slices}` |
| 能力声明 | `Capabilities` |
| ASR 路线 / 文案 | `pickRoute` / `stageText` / `routeLabel` |
| ASR 模型代下载 | `server/routes/models.js` |
| 文字 AI | `TextAI` |
| 润色双稿切分（主稿 + 【对照稿】） | `web/domain/polish-bi.cjs`（`TextAI.splitBi` / `biStream` 与 `AiStream.bi` 只转发组装） |
| 文字型号输入能力 | `ModelPrefs.mediaOf` / `setMedia` |
| 提示词归档 / 收藏 | `PromptLog` / `Fav` + `Wb.favBtnHTML` / `bindFavBtn` / `favEntryOf` |
| 素材库 | `Chars`（`Lib` / `Pipe` / `SET`） |
| 语义检索 | `SemanticSearch.rank` |
| 导演台台词 / 导出格式 | `film.js` 的 `speakerOf` / `lineTimeOf` / `lineRowHTML`；`export-formats.js` |
| 字幕 / 剧本 / 候选语义 | `srt.js` / `script.js` / `takes.js` |
| 拆分镜文案闸门 / 接续调度 | `split-form.js` / `chain.js` |
| 拆分镜 / 批量生成的型号与配置（目录 / 归一 / 写入口 / 报价键 / 配置条） | `shot-cfg.js` + `window.CfgStrip`（选项与校验仍只走 `Capabilities` / `AdvParams` / `AdvExtras`） |
| 场景镜头命名 / 项目组 / 拆分素材 | `naming.js` / `groups.js` / `board-assets.js` |
| 一镜素材编号 | `ref-plan.js` 的 `shotRefPlanOf` / `tokenizeRefPrompt` / `applyProviderRefSyntax` |
| 请求预览 / 原始请求 | `Api.buildBody` / `Api.preview`；`RawRequest` |
| 模板变量 / 导演台填料 | `window.TplVars` / `board-vars.js` |
| Skill / 场景 | `WbSkills` / `SKILL_SCENES` / `SKILL_SCENE_GROUPS` |
| 设置页目录轨 / 账号卡流 | `settings/nav.js` 的 `groupEls` / `cardsOf` / `navTitleOf`；`settings/accounts.js` |
| 中文名 / 文件类型 | `provKindZh` / `mediaKindOf` / `fileExtOf` / `mediaKindTabs` |
| 字数闸 / 配音设置 | `CharLimits` / `TtsAdv` / `AdvExtras` |
| 音色说明 / 克隆 / 写回 | `VoiceNote.run` / `runClone`；`Chars.Pipe.saveVoiceNote` / `cloneFromCands` / `cloneFromLibEntry` |
| 格式化 / 文件名 / 设置项 | `Wb.fmtSec` 一族 / `fileSafe`（浏览器与 Node 各一份，登记例外）/ `UI_PREFS` |
| 主题解析 / 侧栏主题档 | `__themeApply` / `__sbThemePaint` |
| 余额取数 / 生成规则 | `balRowOf` + `SbBalance` / `GenRules` |
| 客户端错误 | `PageReport` |
| 视口滚动位 / 页头几何 | `Wb.viewport` / `Wb.pageHead` |
| 程序性 focus | `window.focusQuiet` |
| 文件类型筛选 / 筛选工具条 | `Wb.kindFilter` / `Wb.filterBar` |
| 业务数据 / 原子写 / 索引写入口 | `server/data-hub.js` 组合根 + `server/data-hub/` 各域 / `server/data-hub/fs-atomic.js` 的 `atomicWrite` 一族 / `server/index-store.js` |
| 素材身份键 | `AssetLib.entryKey` / `Wb.taskKey` |
| 整包备份 | `PACK_VERSION` / `assertPack` / `describePack` |
| 异步身份（代次 / in-flight / 指纹） | `web/director/op-identity.js` 的 `createOpSeq` / `createInFlight` / `canonicalOf` / `fingerprintOf`；前端各页同口径用代次号 |
| 弹窗兑现 / 链接放行 | `DialogSettle` / `window.safeHref`（`web/ui/ui-pure.js`） |
| 判据登记 | `tests/registry.cjs`（唯一登记表） |

## Vue SPA
- `web/app.js` 是唯一外壳：hash 路由 + `<KeepAlive>` 页面池；切页只离屏、不销毁。
- `WB_ROUTES` 是唯一路由表：页面文件 / id / 侧栏名 / 图标 / `src` / `css` / `root` / `needs` / `chunk` / `nav` / 别名。新增页面只改这一处。
- 每页加载链只在 `app.js` loader 拼一次：`preloadModule` + `chunk` 先发，`needs` 与 `import(src)` 并行。
- 预取：`window.__spaPrefetch(file)`；`load` 后按 250ms 一页（当前页除外）+ 侧栏 hover / focus。
- 切页可见性走 `spa:page` / `window.__spaActivity.visible()`。
- `window.__*` 是跨脚本唯一钩子面；页面自己挂的钩子在卸载时清掉（G8）。
- 助手读当前页快照走 `page-context.js` 的 `__acPageCtx`。

## 导演台

### 边界
- `index.js`（Vue 壳 + 作用域岛）、`template.html`（真实 DOM 模板 + 内嵌 `<style>`）、`engine.js`（命令式热路径）。
- 模板内嵌样式由 `style-scope.js` 的 `scopeCss` 加 `:where(.director-page)` 前缀后注入；取值走令牌。
- 页头同样走 `.phead` 四槽；整页不滚；横向留白取 `--shell-px`。
- engine 按域拆到 `web/director/engine/*.js`：`gen`（门面，域文件在 `engine/gen/`）/ `shots` / `frames` / `timeline` / `strip` / `edit` / `play` / `caption` / `voice` / `render` / `mid` / `panel`（门面，域文件在 `engine/panel/`）/ `script` / `split` / `apply` / `estimate` / `api` / `import` / `ref` / `media` / `export` / `shell` / `toolbar` / `projectfile` / `exportwire` / `sanitize` / `boot` / `bridge`。
- engine 新增依赖名必须与模块顶部解构逐名对齐（`tests/director-e-deps.cjs`，含 `engine/gen/` 与 `engine/panel/` 子域对门面 E 的逐名核对）。
- 纯算法按域拆模块；engine 只调用。改算法先改模块。

### 时间线
- 数据真相只有 `proj.film`：顺序 clips（总长 = Σ duration）、定时配音、成片秒字幕、成片秒标记、行列眼睛与锁。
- 成片秒与源秒的折算只走 `film.js` 的 `rateOf` / `srcHeadOf` / `srcUsedOf` / `srcLenOf`。
- 台词只有 `sh.line` / `sh.lineWho` 一份。
- 写 film 只有 `engine/edit.js` 的 `commit` / `patchFilm`（都经 `beginEdit` 压快照）。
- 撤销 = 只追加日志 + 当前指针；上限 30 条 / 24 MB。
- 转场挂在连接点 `clip.transition`；窗 = `[末 − dur, 末)`，`dur ≤ min(2 秒, 两段各一半)`；预览与导出同一道夹算。
- 主画面只有一轨；轨道水平跨度只有 `navSpanOf` 一处（= `tlNavTotal(成片 + 尾垫)`）。
- 工具条动作全走 `Edit.toolAction`；拖播放头针跟手、画面 ~40ms 一档追、松手精确 seek。
- 轨道坞下限 48px；`.tl-board[data-split-fixed]` 必须 `min-height: 0`。
- 候选条展开只换行，卡片尺寸不变；触控板横滑 = 横向滚动，Ctrl + wheel 才缩放。
- 吸附点与阈值只有 `tl-snap.js`（`TL_SNAP_PX`）；波纹只有 `tl-ripple.js`；标记四类五色只有 `tl-markers.js`。
- 取帧分两层：数据层 `slice.js`，显示层 `tl-filmstrip.js`；退避与缓存 `engine/frames.js`。
- 播放不渲染；导出才逐帧合成；预览遵守 `sk_media_prefer`，导出始终本机优先。
- 导出组表只有 `buildRenderPlan()` 一份；三档 XML 共用 `buildFCPXML`；字幕样式默认常量只在 `fcpxml.js`。
- 片段之间可留空（`clip.gap`），空里 `rowAtTime` 为 `null`；黑场只有「删掉」（`off`）一种。

### 候选与描述
- 「画面」层已退役：一镜 = 一组候选；配置与描述都在候选上，`cfg(x)` 读配置，镜头只留身份。
- ＋候选 = 克隆当前那条；「生成全部分镜」就地更新已有待生成候选，不够才补建克隆（`takeBatchOf`）。
- 接续链按候选：`linkPrev` 在候选上；上一镜尾帧取参考候选（`tailCandOf`）。
- 剧本视图按分镜现算，候选各一行；旧工程由 `sanitizeTakes` 一次性转形状。

### 拆分镜的素材范围与新建策略
- **导入哪几个已有素材**只有 `split-assets.js` 的 `scopes` / `resolve` 一份；档位 `NO_NEW`（不新建素材，不碰素材库）是默认落点，这一行空库时也照样画。
- **建不建新素材**是另一轴：档位 `NO_NEW` 一律不建；别的档位看那颗「不新建素材」勾选框（**默认不勾** = 允许新建 = 旧行为）。
- 不建新档时：不问 AI「哪些要新建」（`board_assets` 那一次文字 AI 调用跳过）、审查弹窗不画「待建素材」块、不建档、不写 `@待建:` 占位符。
- 范围与勾选框只存本机（`dir_asset_scope` / `dir_asset_no_new`）；旧默认 'none' 首读迁一次（`dir_asset_scope_migr` 记一次），之后用户自选的档位照旧。

### 拆分镜的型号与配置
- **只认声明，不写死配置名**：型号有哪些配置、各能取什么值、默认是什么，全问 `Capabilities` / `AdvParams` / `AdvExtras`。
- 唯一编排层 `web/director/shot-cfg.js`：`catalogOf` / `modelsText` / `fieldsOf` / `normalize` / `applyToTake` / `quoteArgsOf` / `quoteKeyOf` / `advDeclsOf` / `extraDeclsOf`（三排可见声明的唯一摊平处）。
- `shotModels()` 的平台组必须保留**整份平台声明**（`create` / `pricing` / `inputTemplates` …），只把 `models` 换成这一镜筛过的那份；只带 `id / name / displayName / keyId / models / options` 会把 `create.shapeFields` / `create.topBools` 丢掉，seed / steps / turbo / upscale 就会被判成「这个型号没有这一项」。
- 声明里任何「数组型、非结构键、元素是标量」的键自动成为配置项（`AdvParams.dynamicOf`）；型号布尔、平台 `create.topBools`、`create.shapeFields` 也按声明进 `{models}` 与审查弹窗「高级」；平台新增一格配置，`{models}` 文本、审查弹窗、助手目录、提交体与报价体一起出现，不改代码。
- 型号与配置的持有者是**候选**；拆分镜只写 `defaultTakeOf(sh)`，`cfg = null` 表示「不动这一镜」。
- 标准字段的落点只由 `AdvParams.SPEC` 决定；通用配置存 `take.opts`，提交并入 `params`（`Api.createBody` 泛型通道），报价走同一条 `params`（`AssetLib.estimateCost` 泛型通道）。
- 时长只认顶层 `duration`；条数由用户控制，`params.count` 不接受。
- 审查弹窗的配置条通过 `o.cfg` 适配器注入：`forms/prompt-review.js` 不认识型号目录与任何配置键。

### 批量生成的型号与配置
- 配置条只有 `window.CfgStrip` 一份（`forms/cfg-strip.js`）：拆分镜审查弹窗与「生成全部视频」弹窗共用同一份画 / 接 / 重画逻辑，批量那侧只递薄适配器。
- **统一型号是一个「型号池」**（可多选）：池子里的型号是「这一批允许用的型号」，每一镜仍然只有一个生效型号 —— 逐镜点名的 > 池子自动匹配的 > 沿用候选原型号。
- 池子自动匹配只有一份判据（`shot-cfg.js` 的 `matchModelOf`）：按这一镜用到的输入 role（首帧 / 尾帧 / 参考图 / 接续上一镜）筛，**这一镜自己的型号优先**，其次按勾选先后；池里一型都收不下 → 这一镜单独被拦（「所选型号都不收 X」），其余镜照常生成。
- 统一「模式」跨型号按 **role 签名**解析（各平台 combo id 不通用）：先按 id 命中 → 再按「这一档收哪些 role」命中 → 都没有就按该镜的素材让该型号自己回落，回落要报数（`comboForShotOf`）。
- 统一配置项取**池子的并集**（`poolFieldsOf`），值只认用户真填过的（`sparseFieldsOf`：空 = 不统一，不拿声明默认冒充已统一）；某型不认领的那一格，在那镜上按它回落。
- 顶部「统一配置」常显、**一行装完**（型号池 · 模式 · 声明型配置条，窄窗才换行）；逐镜覆盖默认收起（折叠头写明「跟随统一配置」还是「已单独设置」），镜头行直接显示生效的型号 / 模式 / 秒数；逐镜稀疏模型 `{model, combo, params, dur}`，逐镜优先、`params` 逐键合并，空值 = 清除 / 不统一；不写顶部 `uni`。
- 「按这句改配置」那一行住在**页脚**里（挨着取消 / 仅保存配置 / 开始生成）：它不占正文的位置，列表滚到哪儿都在手边。
- 型号的落盘带**型号键**（平台/型号）：只落裸 id 时两家同名会认到别家去（`applyToTake` 落 `modelKey`，`resolvedModel` 先认它）。
- 规划唯一入口 `genAllPlan(choices, selection, uni)`：取指纹必须在 `shotBlockReason` / `ensureShotCombo` 读回**之后**（空模式会回落到实际可用档，早取一秒就成了两份规格）；执行前复核走同一道读回。
- 报价键与提交体同源，都从 `ShotCfg` 出（`quoteKeyOfTake` / `quoteArgsOf`），形状字段按声明折回数值；不另写第二份报价键表。
- AI 两处入口只写逐镜覆盖：弹窗内 `shot_config` Skill → `shot-config-ai.js`，侧栏助手 `configure_shots` → 桥 `shots`；都不碰提示词 / 顺序 / 接续 / 参考图。
- 撤销 / 重做也是一次落盘：`restoreSnap` 除了 IndexedDB 还要走 `DataSync.mirrorWs`，否则 `.data/workspace.json` 停在退之前那一版，刷新后配置又回来。

### 助手写入桥
- 唯一写入桥 `WBBridge.director`（`engine/bridge.js`）：`check` 纯读 + 记身份，`run` 按同一参数重解析；对不上当场拒。
- 只有导演台在前台可用；op 只有 `select` / `cut` / `set` / `shot` / `shots` / `undo`。
- 写入前由 `Edit.openUndoWindow` 压快照，收尾统一重画；批量 `timeline_apply` 每条 op 各占一个撤销条目，`shots` 整批只占一个（一次撤销全退）。
- `shot` 是「改某一镜的型号与配置」：校验走 `shot-cfg.js` 的 `normalize({ strict: true })`，写只走 `applyToTake`（默认候选；`take` 点名时按第几条）。
- `shotModels` 是只读面：返回 `modelsText(catalog)`，与拆分镜 Skill 的 `{models}` 同一份文本。

## AI 助手与 Skill
- UI 外壳 `features/chat.js`（ESM 门面，只装配）：实现按域在 `features/chat/`（state 跨域状态 / page / prompt / session / files / refs / render / watch / cards / send / shell / mount），boot-assistant 空闲预取域文件字节、补载器按 module 挂门面；工具循环与动作目录 `features/chat-tools.js`（ESM 门面，`TOOLS` / `ACTS` / `TOOL_INPUT` / `ACTION_META` 实现按域在 `features/chat-tools/`），经 `window.AiChatTools.build(C)` 取共享函数（C 先入 S、域函数经 S 转发）。
- 联网搜索是 `TextAI` 的工具循环，不是预注入；结果只回灌模型，不画来源卡片。
- 所有文字 AI 调用默认带工具；纯协议调用（反问 JSON / 看图说明 / 起标题 / 设置探针）传 `noTools: true`。
- 正文生成一律流式；短 JSON 判定与后台步骤可一次性。
- 润色每一轮都重新准备随附素材（图片缩到 1024，音视频按 `prepareMedia` 能力闸）。
- 助手抽屉浮窗贴球；拖标题栏挪球；`ai_chat_w` / `ai_chat_h` / `ai_chat_dock` 记本机。
- 拖素材到球 = 引用：载荷只经 `AssetRef`，队列 `ai_chat_refs` 上限 20。
- 只读工具 `task_detail`。
- 写动作只经 `ActionRegistry`；`inject` 不提供；内容写动作必须有 `undo` 或显式 `irreversible`；花钱动作声明 `cancel`。
- Skill：`skills/<id>/SKILL.md`，按页面 + 触发词自动加载（最多 2 个）；内置正文退回副本由 `sync-skill-contracts` 生成，别手抄。
- 项目引用规则 = `{cast}` `{what}` `{board}` `{assets}` `{dur}` `{models}` 等占位符，由 `TplVars.fill` 填；`@素材` 是另一件事。
- 「素材范围优先」读 `WbSkills.refRule`。
- contract 白名单在 `server/data-hub/skills.js` 的 `CONTRACTS`，页面侧 `TextAI.SKILL_CONTRACT` 同步。
- 占同一 contract 的 Skill 恰好一份启用（服务端硬约束）；停最后一份被拒；卸载自动顶回内置。
- 设置页 Skill 卡一级菜单 = 使用场景；新建 / 编辑 Skill 在浏览器里做。
- 查询结果按 `estimateTokens` 预算；发出前 `redactSecrets`。
- 助手可改的设置只有 `UI_PREFS.assistSpecs()` + `assistDynamic` 门控；`sk_key_*` / `sk_base_*` 硬拒绝。

## 素材库、资产库、工作台
- 素材库身份锚点只有 `newChar/newScene/newProp` 的 `anchor` 与 `Chars.refPicOf`。
- 默认值归设置页：`Chars.SET` 的 `imgModel` / `ttsModel` / `candN` / `voiceN`；现场选择按次、不落本机。
- 型号清单后到：页面自己拉能力并监听 `wb:cap-ready` 补画。
- 工作台三类型共用一页（`?t=video|image|audio`）；型号与提示词分类型记住；历史三类型合并按 `assetId` 去重。
- 参考素材区整块接拖放，最后都进 `refIntoSlot`。
- `@素材` 与导演台同一份浮层；候选由页面按当前栏给。
- 「送进图像栏」/「送进视频栏」只在页面拼载荷，写入沿用既有落点；能力闸在 `setType('video')` 之后现读。
- 右栏 AI 搜索与素材库 / 收藏 / 资产库同一份 `AiFind.run`。
- 历史不按时间裁；筛子只有搜索、类型档与分页。
- 输入模式只有 `Capabilities.combos` 一份。
- 「存回本机」四颗只走 `AssetLocal.pullMany`；工作台 / 资产库 / 收藏存勾选，素材库存当前档整批。
- 「不显示云端任务」由 `AssetLocal.hideAsCloud` 控制；失败与在跑的不藏。
- 卡片徽标只有 `badge-state.js` 一份。
- 选择器来源档位只有 `AssetPicker.inView`。

### 侧栏
- 侧栏是外壳层经典脚本；两个形态：满 232px / 窄 56px；开关只有左上角品牌砖；消费方只读 `--sbw` / `--sbw-full`，不写像素。
- 窄形态导航项带两字短标签（`short`）；`aria-label` 用全名。
- 高度分配：`nav` 拿 `flex:1 + overflow-y:auto`，底部卡片钉死；矮窗（≤660px）压缩块。
- 余额卡全量、卡列表定高三张、滚动条藏掉；刷新 = 点「账户余额」抬头。
- 收起态 / 矮窗压缩块点开气泡；气泡在右边、开时刷一轮。
- 余额行两行（名字 + 金额 / 冻结 + 单位），每家一个状态点；本机产物行明细常驻、无开关。

## 服务端与路由
- `server/app.js` 是组合根（只装配接线，配置/日志/护栏/启动收尾在 `server/app/`）；路由装配与分发表在 `server/routes/dispatch.js`，每个路由只在自己的 `server/routes/*.js` 里实现。
- 路由层 JSON 回包口径只有 `routes/http.js` 的 `sendJson` / `fail` / `noStore`（默认 no-store）。
- 静态资源只放行根级单文件与 `web/` 子树；HTML 带 CSP、nosniff、Referrer-Policy；文本响应 brotli > gzip > 原文，ETag 末位带表示名。
- brotli 在 listen 后预热（`warmStatic`，预算 4 秒、并发 4）；`proxy.js` 默认 `UV_THREADPOOL_SIZE=8`。
- `/data` 写入原子写 + `.bak`；清单不含 `.bak`。
- `/prompts` 写文件 + 索引；`/prompts/find` 按 id 返回全部归档。
- `/fcpxml/bundle` 只写 `RENDER_DIR/fcpxml-<stamp>/`；`/fcpxml/project` 写库根下 `FCPXML工程/<id>/`；两条出口只留最近 20 个自造目录；不启动外部软件。
- 转码与合成全在浏览器；代理只取数与落盘；`Api.exportCaps()` 现探能力。
- 浏览器内 ASR 模型只由代理代下载（`/models/`，`.part` 原子改名、单飞、出站护栏）。
- `route:'browser'` 只在页面 worker 里跑；`/asr/transcribe` 收到 browser 当场 400。
- 代理健康账四类；只报不自杀。
- stdout 断了就把这条路封掉（`writeLog`），日志照旧落盘。

## 测试与验证

### 分档
| 档 | 命令 | 场景 |
| --- | --- | --- |
| 秒级 | `npm run check` | 每次保存后 |
| 样式秒级 | `npm run static` | 动了样式 / 令牌后 |
| 迭代 | `npm run test:fast` | 日常改码后 |
| 合并 | `npm run test` | 批末 / 提交前 |
| 全量 | `npm run test:all` | 连浏览器冒烟（按需） |
| 剪辑核 | `npm run test:director` | 改剪辑核时 |
| 浏览器 | `npm run test:e2e` | 按需手动；不是提交前置 |
| 观察 | `npm run test:watch` | 连续改码时 |

- CI 合并闸只跑 `npm run ci`（= check + static + test）；浏览器 e2e 不挡合并，慢车道（`.github/workflows/slow-lane.yml`，每周 + 手工）跑冒烟 6 条 + 视觉 + 启动器自检，失败只通知。
- 产品版本唯一真相是 `package.json` 的 `version`；CHANGELOG 最新条目与 `/sys-status` 从它派生。
- **判据登记只有 `tests/registry.cjs` 一张表**：新增判据 = 加文件 + 在登记表加一行
  （`tier` resident/browser、`fast` 冒烟、`solo` 独跑、`director` 剪辑核、`args`、`serial` 写入型串行），
  注释写清这条守什么。`all.cjs` 按表排队、`map.cjs` 直接读表、`doc-contract` 数浏览器档条数；
  漏登记 / 登记了文件不存在 / e2e 新增固定 sleep，由常驻判据 `registry-check` 当场报红。
  不许在 `all.cjs` 或别处再维护第二份判据名单。`map.cjs` 是快反馈不是合并闸（反查会漏选），合并前仍跑 `npm run test`。
- **慢车道**：`.github/workflows/slow-lane.yml` 每周 + 手工触发（windows runner），
  跑浏览器冒烟 6 条（`test:all`）+ 视觉回归 44 档 + `launcher.ps1 -SelfTest`，`if: always()` 全跑完、
  失败只通知不挡合并。浏览器 e2e 不是提交前置，但新 e2e 必须登记进浏览器档——登记了才会被慢车道跑到，
  没登记等于从来没人跑。e2e 等待用条件等待（harness 的 `waitUntil`），不新增固定 sleep。
- 单条 e2e 红先独立重跑再定性；满载池子有假红先例。

### 写入隔离
- 判据实例一律由 `tests/e2e/harness.cjs` 的 `startProxy` 现建临时目录（`imago-probe-*`），收尾整组删除。
- `startProxy` 默认给 `AUTOSAVE_DIR`；手动 spawn 必须自己给这枚，否则会写进用户真实库根。
- 手动探针用 `.data-probe` 一族（`.gitignore` 收着），跑完清理目录与孤儿进程；排障用的源码副本别塞进探针数据目录，落系统临时目录。
- 会写共享目录或库根本体的判据在登记表标 `serial`。

### 数据基线
- `node tests/data-snapshot.cjs` 比对 `.data` / `.renders` / 库根与 `tests/data-baseline.json`。
- 基线只记标签与计数 / 聚合哈希，不记绝对路径。
- 迁移类改动后才 `DATA_SNAPSHOT_WRITE=1 … --write` 重打基线。

### 浏览器
- 只跑 headless；测试脚本自己起隔离代理与 Chrome；必须检查控制台错误。
- 启动 / 取 Cookie / 打开页面的唯一入口是 `tests/e2e/harness.cjs`。

## 编码与新增功能

### 编码与注释
- `.js/.mjs/.cjs/.html/.css/.md` UTF-8；`.bat` UTF-8 无 BOM + CRLF + chcp 65001；`.ps1` UTF-8 带 BOM + CRLF。
- 行尾由 `.gitattributes` 钉：文本 LF，`.ps1/.bat/.cmd` CRLF，二进制不换算。
- 注释只解释功能本身：不写文档引用 / 任务号 / 缺陷号 / 提交号（G23）。
- `web/package.json` 是 `{"type":"module"}`；Node 也要 require 的双模式件必须是 `.cjs`（`ident.cjs` / `asset-ref.cjs`）。
- 不可见分隔符写 `\u0001`；日志不打印密钥 / Cookie / 本机隐私。
- 命名和结构优先于注释。

### 新增页面
1. `web/pages/<id>.js` + `tools/vue-templates/<id>.html`，跑 `npm run build`。
2. `web/core/routes.js` 加一条；`page-context.js` 点名（助手快照）。
3. 私有样式 `web/styles/spa-<id>.css`，差异挂在该页根类下。
4. 接 `spa:page` 与 `__spaRegister`。

### 新增供应商 / 动作 / 格式
- 供应商：只改 `server/registry-data.js`；结构变了 `REGISTRY.version` +1。
- 助手动作：`ACTS` + `ACTION_META`（`effect` / `route` 必填；`undo` 有意不给 = 真退不掉）；`TOOL_INPUT` 补形状；执行外壳 `ActionRegistry`。
- 导入导出格式：导演台表 `web/domain/export-formats.js` 一行 + engine 一个 builder；纯拼装在 `web/director/*` 或 `web/domain/*`；缺失素材报数。
- 项目文件与导出四档分开：项目文件带全部候选与剪辑状态，视频字节不进包。

### 扩展边界
- 扩展只走四类落点：平台声明、页面、动作、Skill。
- 助手动作只经 `ActionRegistry`；页面池只有 hash 路由 + KeepAlive 一种。
- 被替换 / 撤销的实现连同旧键、旧字段、旧端点、旧路径、旧默认值一起删干净；只保留两处用户数据兼容（落盘搬迁工具、`LEGACY_KEYS` 清盘）。
- 注释与文档只写当前事实，不写变更史。

### 文件落点
| 功能类型 | 落点 | 必须一起改 |
| --- | --- | --- |
| 新页面 | `web/pages/<id>.js` + 模板源 + `spa-<id>.css` | 路由表 + `npm run build` |
| 共享 Vue 组件 | `web/ui/<name>.js` + `web/ui/index.js` | 样式只进 `ui.css` / `tokens.css` |
| 共享纯逻辑 | `web/domain/<domain>.js` | 只暴露最小方法 |
| 外壳 / 路由 / 生命周期 | `web/core/*.js` / `web/app.js` | 跨页桥走 `WBBridge` |
| 新服务端路由 | `server/routes/<name>.js` | app.js 装配 + `LOCAL_ONLY` + e2e |
| 新数据 / 存储 | `data-hub/state.js` 状态仓；独立账本才用 `index-store.js` | 原子重写 + sha256 + 快照 + 基线 |
| 新供应商 | `server/registry-data.js` | `validate.js` + 判据 |
| 新导演台纯算法 | `web/director/<domain>.js` | engine 只调用 + `tests/director-<domain>.mjs` |
| 新助手动作 | `chat-tools/acts.js` 的 `ACTS` + `chat-tools/meta.js` 的 `ACTION_META` | `TOOL_INPUT` + e2e |
| 新 Skill | `skills/<id>/SKILL.md` | frontmatter，内置正文与 `TextAI.DEF` 同源 |
| 新测试 | `tests/<name>.mjs|cjs`；浏览器 `tests/e2e/<name>.cjs` | 登记到 `tests/registry.cjs` |
| 新视觉基线 | `tests/fixtures/visual/` | `UI_VISUAL_WRITE=1` 更新，差异超阈值还要 `UI_VISUAL_CONFIRM=1` |

- 文件名 kebab-case；经典脚本挂 `window.<Name>`，ESM 用 `export`；公共层只向下依赖。

## 已知平台事实
- VGENV：列表 / 详情不返回 `prompt`；上传 camelCase 拒未知字段；报价接口拒收创建才认的动态布尔（`generate_audio` 等，回 400 `property X should not exist`）——报价体按 400 点名自动摘除重试一次并记会话（QUOTE_REJECT），后续报价先摘再发；参考素材 `{asset_id}`；首尾帧 `frame_images` + `frame_type`；详情 404 空壳，`pollVia:'list'`。
- SparkCine：上传下划线字段 + `sha256` 必填；详情 `outputs[].asset_id`；创建要求 `Idempotency-Key`；润色是顶层 `optimize_prompt`。
- MiMo：文字与 TTS 共用 `MIMO_API_KEY`；`/v1/models` 同时列 TTS，文字档用 `modelsExclude:'-tts'`；TTS 同步、`hex` 返回按十六进制解码。
- MiniMax：`t2a_v2` 的 `data.audio` 是十六进制；字数区间见 `tts.minChars/maxChars`。
- 拾帧（shizhenvideo.com）：视频下单 `POST /web-api/jobs`（顶层 `duration_seconds`/`quality`/`aspect_ratio`），图片/音频 `POST /v1/jobs`（`tier:'A'`）；幂等键在**请求体** `idempotency_key`；素材 `/v1/uploads` 原始字节上传（文件名走 ASCII 头）；取产物 `/v1/jobs/{id}/result` 的 `pickup_url`（排队中 `ready:false` 无地址，只在 done 时换）；无任务列表接口，历史走本机资产库；报价 `estimated_cost_cny`（元）、余额 `balance_cny`；型号与参数 `GET /v1/catalog`（能力清单来源：`modelsShape:'shizhenCatalog'` 归一化，`modelsGrow:false` 只认声明内 12 个，上游多出的型号不进下拉）；消费明细 `GET /v1/account/ledger?from&to`（`&format=csv` 导出，`ledger` 声明驱动用量页面板）；提示词规范优化 `POST /v1/assistant/script`（免费，202 + `poll_url`，`draft_en` 下单用 / `draft_text` 对照，`promptTools` 声明 + 工作台「H3 规范优化」）；`h3_ref2v` 平台配音 `params.voice_audio:[1..N]` / `voice_texts`（`create.voiceDub` 折算，界面开关 + 声音原话）；h3 视频 `params.steps` 生成质量 1–12、zimage/qwen/firered 收 `negative_prompt`/`steps`(1–100)/`cfg`（shapeFields 门控）；三档共用 `SHIZHEN_API_KEY`。
- 幂等：没有幂等键的 POST 不自动重试；`PROMPT_COMPILER_UPSTREAM_ERROR` 可安全重试。
- 缩略图缓存键先剥签名。

## 已决定的架构取舍
- 导演台编辑器内部保持命令式；`engine.js` 仍是最大文件，新能力往纯模块与 `engine/<域>.js` 放。
- `index.js` 的 document / window 代理保留（作用域岛边界）。
- 镜像队列只有 `AssetLocal` 现有队列；跨刷新待办 `sk_local_pending`；「哪条产物在本机」每次向代理别名表现问。
- 会话历史仍存 localStorage（要跟整包备份走）。
- 撤销仍是项目快照栈。
- 样式层靠四把尺子守：体检 / 引用完整性 / 静态判据 / 视觉回归；档位已收敛到终表。
