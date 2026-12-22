# 成像 · AI 创作工作台

本地优先的 AI 创作工作台：七个页面（路由表 `web/core/routes.js` 共 7 条：导演台 / 工作台 / 素材库 /
收藏 / 资产库 / 用量 / 设置）由 Vue 3 SPA 统一承载，生成任务与数据全部经本机 Node
代理转发与落盘。当前版本 **0.12.0**（见 `package.json` 与 `CHANGELOG.md`）。

- **本机优先**：密钥、任务、素材、成片默认只留在本机；整包备份不含密钥，手动下载是可选项。
- **运行时零构建**：浏览器直接加载静态文件，严格 CSP（运行时没有模板编译器，模板在开发期预编译成 render 函数）。
- **页面切换不刷新**：KeepAlive 页面池保留筛选、滚动、多选与剪辑状态。
- **日夜与配色**：浅色 / 深色 / 跟随系统三档（设置页「外观与界面」或左下角主题按钮），四套配色（海洋 / 青碧 / 莓果 / 琥珀）只换强调色。
- **一个供应商 = 一张账号卡**：添加一家平台只填一次地址与密钥，图片 / 视频 / 语音合成 / 文字 AI /
  语音识别 / 联网搜索六档能力按需勾选，代理自动继承能力、上传与端点形状。

## 界面预览

### 导演台 —— 分镜剪辑与成片导出

拆分镜、逐镜生成候选、时间线剪辑配音，一键导出成片或 FCPXML 工程：

![导演台](docs/images/page_director.png)

### 工作台 —— 视频 / 图像 / 语音三合一生成

按 `?t=video|image|audio` 切类型，同一套结果列表、筛选与分页逻辑三端共用；原始请求可展开核对
实际发给供应商的内容：

![工作台](docs/images/page_studio.png)

### 素材库 —— 角色、场景与道具管理

角色 / 场景 / 道具三类素材的目录树、语义检索与批量操作，供导演台与工作台 `@` 引用：

![素材库](docs/images/page_chars.png)

### 收藏 —— 跨平台收藏与复用

把看中的候选跨平台收进同一个收藏夹，按类型筛选、紧凑或列表两种视图切换：

![收藏](docs/images/page_favorites.png)

### 资产库 —— 本机与云端产物统一管理

本机已存 / 云端在途的全部产物一张列表管混，支持任务状态筛选、分页与批量下载落盘：

![资产库](docs/images/page_assets.png)

### 用量与余额 —— 一屏看完所有供应商

账户余额卡先出现、后台到一家就更新一家（不等最慢的那家卡住整屏）；下方账单与 AI 调用统计
同样流式渲染：

![用量与余额](docs/images/page_usage.png)

### 设置 —— 供应商、密钥与本机环境

一个供应商一张账号卡，六档能力（图片 / 视频 / 语音合成 / 文字 AI / 语音识别 / 联网搜索）独立
勾选与配置；本机环境体检、仓库更新检查、磁盘用量、缓存清理都在这一页：

![设置](docs/images/page_settings.png)

### 深色主题 —— 导演台 / 工作台 / 用量 / 设置

深色由浅色基色推导（安静深色：近黑底、中性灰阶、单一靛蓝强调，不写第二份色值）；
主题三档与四套配色在设置页「外观与界面」切换：

![导演台（深色）](docs/images/dark_director.png)

![工作台（深色）](docs/images/dark_studio.png)

![用量（深色）](docs/images/dark_usage.png)

![设置（深色）](docs/images/dark_settings.png)

## 快速开始

```bash
# 1. 安装并启动（Windows）
双击 启动.bat

# 2. 或者直接跑代理
node proxy.js
```

首次开发需要安装模板编译器（运行时不需要）：

```bash
npm install
```

打开启动器后点「启动」，浏览器会打开 `http://localhost:5175/shell.html`。
端口会按系统环境变量 `PORT`、`.env` 的 `PORT`、5175 的顺序自动挑一个真能 bind 的号；
启动器的「服务日志」里会写实际端口与来源。

双击 `启动.bat` 会先做一次环境自检（约 0.3 秒）再打开图形启动器；窗口里可以
启动 / 停止 / 重启服务、打开页面、复制访问地址、打开日志与项目目录。

`启动.bat` 也可以带命令使用：

| 命令 | 作用 |
| --- | --- |
| `启动.bat menu` | 功能菜单：自检、日志、目录、页面、启动器自检、清缓存、重装依赖 |
| `启动.bat check` | 环境详细自检（依赖、配置、语法、日志） |
| `启动.bat log` | 看 `proxy.log` 末尾 25 行 |
| `启动.bat dir` / `page` | 打开项目目录 / 打开工作台页面 |
| `启动.bat selftest` / `clean` / `help` | 启动器自检 / 清解析缓存 / 帮助 |
| `启动.bat theme day\|night\|system` | 控制台主题写回 `.env` 的 `WB_THEME` |

开关：`WB_LAUNCHER_DRYRUN=1` 只检查不启动，`WB_NOCOLOR=1` 关掉彩色输出。

仓库本身要不要更新（有没有新提交），在设置页「本机环境」旁边的「仓库更新」卡里点
「检查更新」看——只检测，不自动拉取代码，真要更新用 git 或你习惯的工具操作。

## 页面

按侧栏顺序（设置不进侧栏）：

| 页面 | 作用 |
| --- | --- |
| 导演台 | 分镜、候选生成、时间线剪辑、配音、成片导出、FCPXML（单文件 / 媒体包 / 工程目录）、项目文件导出 / 导入（完整工程） |
| 工作台 | 视频 / 图像 / 语音三合一，按 `?t=video|image|audio` 切栏 |
| 素材库 | 角色 / 场景 / 道具，体检、批量、身份锚点、使用关系、语义检索 |
| 收藏 | 跨平台收藏、备注、复用 |
| 资产库 | 本机 / 云端产物、筛选、分页、批量下载与存回本机 |
| 用量 | 任务与花费统计、余额 |
| 设置 | 供应商与密钥（一家账号一张卡，六档能力平级：图片 / 视频 / 语音 / 文字 / 语音识别 / 联网搜索）、逐型号的输入能力、存放目录、数据与备份、Skill 管理 |

## 主题与配色

- **三档**：浅色 / 深色 / 跟随系统（缺省跟随系统），设置页「外观与界面」或侧栏左下角主题按钮切换；
  解析只有一处（`web/shell-boot.js`），选择存本机、刷新不闪错色。
- **四套配色**：海洋 / 青碧 / 莓果 / 琥珀（缺省海洋），只换强调色，不动布局与语义色；
  与三档互相独立、任意组合。

## 必要快捷键

只保留下面这份清单；每个动作都有可见的按钮或菜单出口，快捷键只是第二入口。
输入框聚焦时编辑键与撤销归输入框自身，不劫持。

| 场景 | 键 | 动作 |
| --- | --- | --- |
| 导演台 | Ctrl/⌘+Z | 撤销 |
| 导演台 | Ctrl/⌘+Shift+Z、Ctrl/⌘+Y | 重做 |
| 导演台剪辑态 | 空格 | 播放 / 暂停 |
| 导演台剪辑态 | ← / →（Shift 一秒，否则一帧） | 移播放头 |
| 导演台剪辑态 | Delete / Backspace | 删选中片段 |
| 批注灯箱 | Ctrl/⌘+Z、Ctrl/⌘+Shift+Z / Ctrl/⌘+Y、Delete / Backspace | 撤销、重做、删选中批注 |
| 润色 / 问答面板 | Ctrl/⌘+Enter | 提交 |
| 助手 | Enter、Shift+Enter | 发送、换行 |

Esc 关闭浮层、列表方向键导航等编辑与无障碍操作照旧。

## 生成与导出要点

- **原始请求**：生成按钮旁的「原始请求」折叠条展示实际发给供应商的请求体（同源代理路径 + 脱敏 body，
  不含 headers / 密钥；只存在页面会话内，完整提示词仍由 `PromptLog` 归档）。
- **接续拆分镜**：AI 拆分后，只有**没有任何型号能覆盖整段时长**时才拆成接续片段；第二段起自动切到
  支持首帧的型号，并取上一镜尾帧当首帧（用户显式放了首帧时以显式为准）。
- **生成全部分镜**：按依赖提交 —— 接续镜等上一镜出画面后才开始；生成前用同一份计划报价，
  缺金额 / 只报最低消费 / 多币种都照实标注，不合计、绝不当 0。
- **素材命名**：本机素材名与 FCPXML 媒体包名同源（场景 + 镜头 + 候选 / 配音），只留一个扩展名；
  重名在写盘前就报错，不静默改名。旧素材保持原样。
- **FCPXML 三档**：单文件 `.fcpxml` 直接指向本机素材；媒体包 zip 与「导出工程目录」另带 `media/`、
  `subtitles.srt`、`missing.txt`。工程目录摊开留在本机资产库下的 `FCPXML工程/`（与「存回本机」的素材同根，
  回路径、可打开文件夹），不再额外写一份 `bundle.zip` 把素材存两遍；要发给别人就点「导出媒体包」。
  时间线保留镜头顺序、入出点、倍速、转场（按 FCPXML 语义写成居中重叠的 Cross Dissolve）、配音与字幕样式；
  缺的素材逐条列在文件头与 `missing.txt`。导入到 Final Cut Pro 或其他支持 FCPXML 的软件由用户自己完成，
  这里不启动、也不假装能替用户点导入。
- **项目文件（完整工程）**：页头短片名那颗下拉的底部有一行默认折叠的「项目文件 · 导入 / 导出」，摊开后整组缩进在一条竖线里：上面是一颗导出拆分按钮（主键「导出当前短片」、尾键摊开「导出当前项目组短片 / 导出全部短片」），下面一行「导入项目文件」。
  导出的是作品本身 —— 每一镜的全部候选（含没选用、失败、草稿）、提示词与台词、参考图与首尾帧、
  选用 / 裁剪 / 锁定、成片轨（画面 / 配音 / 字幕 / 标记 / 轨道状态）、画幅与项目组名；
  只认当前一版并带校验和，文件没下完整或被人改过会拒绝且一个字节都不写。导入一律追加为新短片，
  不覆盖现有作品；撞 id 换一枚、撞名字按「（导入）」→「（导入 2）」往后编号（同一个包导两次也不会重名）、
  在途生成标成可重试。项目组跟着包一起回来但只认组名：本机没有同名组就新建，已有同名组会先问你
  「并入那个组 / 给导入的组改名」。内容与本机某部完全一致的短片也会先问「跳过 / 照导并重命名」，
  选跳过就一个字都不写（比对的是作品内容，名字与 id 不算，导出那台机器的组 id 也不会跟着走）。
  视频字节不进包：换机器时把视频文件（或「导出媒体包」里的 `media\`）放进本机资产库，
  再导入项目文件就会按包里的素材线索认回旧号，不用重新导入一遍。
- **本机素材只认一个目录**：设置页「本机资产库」选的那个库根（默认 `下载\成像`）下面按类型分
  `图片\` `视频\` `音频\`。资产库索引、磁盘对账、导演台导入项目都只在**这个目录**里找文件，
  不会去桌面、下载夹或机器上其它地方翻；账里指到库根外面的旧落点一律按「不在这里」处理。
  换机器时把「导出媒体包」里的 `media\` 挪进这个目录，再导入项目文件即可 —— 文件名带着
  `__la_xxx` 可移植尾标（没有尾标的按内容签名 + 字节数认），代理会把它认回原来那一枚本机号，
  不用重新导入素材；盘上已有同一份字节时也只补索引，不再下载 / 再存一份。
  导演台生成的产物一律自动存这个目录（开关只管历史产物要不要补齐；工作台的产物仍听这个开关）；
  收藏页「上传本地文件」是浏览器
  自己的一份收藏库（IndexedDB），不写库根 —— 只有在工作台 / 导演台真正用到它时才转存成本机资产。

## 数据与密钥边界

- **无云同步**：数据只在本机（`.data/` 状态仓 + 本机资产库根），没有账号体系、不向任何云端同步；
  换机器靠整包备份 / 项目文件手动搬运。
- **导出不含密钥**：整包备份与设置导出一律剥掉全部密钥（标注 `containsSecrets: false`），
  导入旧包时忽略其中的密钥部分、不覆盖本机已填密钥；本机自动快照 `backup.json` 含密钥、只留在本机，
  恢复时不用重填。
- **令牌轮换**：设置页「轮换会话令牌」一颗按钮（`POST /session/rotate`），旧令牌立即失效；
  当前浏览器自动续上，别的浏览器重新打开页面领新令牌。
- 密钥只经本机代理转发给对应供应商，不进页面日志、不进原始请求预览（脱敏展示）。

## 本机优先

- 产物身份只有一份判据：`AssetLocal` 的 `rowOfEntry`（查的是代理现给的别名表：`/local-assets/aliases` + `/local-assets/locate`）。
- 本机 / 云端状态只有 `AssetLocal.stateOf(entry)`。
- 自动镜像由 `wb:asset-done` 事件触发，字节由代理流式落盘进**本机资产库根**的类型子目录
  （默认 `下载\成像\图片|视频|音频|其他\`，设置页可改；一条产物只有一份本体，文件名按「场景+镜头+候选」规范名，撞名加 `-2`）。
- 索引与本体分家：账在 `.data\local-assets\`（快照 + 追加日志），本体在库里。
  每条账带**两个身份**——`fid`（设备+inode，改名认得）与采样内容签名（字节数 + 首尾各 1MB 的哈希，挪盘认得），
  所以手动改名、整目录搬到另一块盘，下一轮磁盘对账还能把账认回来；同一任务重复下载只出一张卡。
- 过期签名外链由 `Api.mediaExpired` / `Api.healMedia` / `Api.mediaSrc` 统一处理。
- 导演台导出始终优先本机副本；预览是否优先本机由设置项 `sk_media_prefer` 控制。
- 「存回本机」四颗按钮共用 `AssetLocal.pullMany`；工作台 / 资产库 / 收藏那一颗在**多选条**里，
  多选之后才出现，存的是**勾选的那几条**。

## 添加一家平台

只改 `server/registry-data.js` 的 `REGISTRY.providers`（relay / base / keyEnv / endpoints / modelDocs /
create / inputRoles / inputTemplates / uploadFields / pricing），页面不改。
注册表结构变化时把 `REGISTRY.version` +1；资产存储换平台改顶层 `REGISTRY.assetStore`。

用户自己的中转走设置页「添加 / 编辑供应商」：先填地址与密钥，再**多选六档能力**（图片生成 /
视频生成 / 语音合成 / 文字 AI / 语音识别 / 联网搜索），每一档各自选接口形状与型号；
文字型号可以逐条声明 图 / 音 / 视 输入能力。一个供应商 = 一张账号卡，代理按档各建一条 provider、
共用同一把密钥，自动继承能力、上传与端点。不需要改代码。

## 目录结构

大文件已按域拆分：门面只装配，实现在同名子目录，跨域件经共享对象传递。

```text
proxy.js               薄入口，require server/app.js
server/
  app.js               组合根：只装配依赖、接线
  app/                 配置 / 日志 / 会话 / 护栏 / 体检 / 服务器 / 启动收尾
  registry-*.js        供应商注册表：声明数据 / 自定义接口 / 型号偏好 / 装配
  data-hub.js          唯一数据层组合根；实现按域在 data-hub/
  local-assets-store.js 本机资产组合根；实现按域在 local-assets/
  routes/              路由分发表与各域路由（唯一 JSON 回包口径）
  static.js / security.js / outbound.js   静态文件与 CSP / 同源与出站护栏
shell.html             SPA 外壳（CSP、启动脚本、公共模块）
web/
  app.js               Vue 外壳：hash 路由 + KeepAlive 页面池
  shell-boot.js        主题三档与配色的唯一解析口
  core/                路由表 / 页面样式 / 桥接 / 活动与动作
  pages/               七页；成块逻辑进 pages/<页>/<块>.js（studio/、settings/ 等）
  director/            导演台：engine.js 装配，engine/gen/ 生成域、engine/panel/ 右栏
  domain/              接口层 / 素材库 / 文字 AI / 收藏等领域件（大件同名子目录拆分）
  features/chat/       助手（chat-tools/ 工具循环）
  ui/                  令牌与组件：ui-pure / ui / forms/ / workbench/ / 侧栏 / 提示
  render/              预编译 render 函数（工具生成，不手改）
tools/vue-templates/   模板源（改后跑 npm run build 重生成 render/）
tests/                 判据：registry.cjs 一张登记表，e2e/ 浏览器档与隔离探针 harness
docs/                  设计规范、任务文档（archive/ 已完成归档）、images/ 界面截图
```

## 开发与验证

| 命令 | 作用 |
| --- | --- |
| `npm run start` | 直接起代理（等价 `node proxy.js`） |
| `npm run build` | 改了 `tools/vue-templates/*.html` 后重生成 `web/render/*.js` 并同步 Skill 正文副本 |
| `npm run build:check` | 只比对模板与生成物，不写盘 |
| `npm run check` | 每次保存后：`build:check` + 语法判据 |
| `npm run static` | 动了样式 / 令牌后：裸值体检、令牌引用、静态与文档契约 |
| `npm run test` | 合并 / 提交与推送前：常驻判据全量 |
| `npm run test:fast` | 按 `tests/map.cjs` 的映射挑改动相关的判据 |
| `npm run test:all` | 常驻判据 + 浏览器冒烟 6 条 |
| `npm run test:director` | 改剪辑核时的纯件与一次装配冒烟 |
| `npm run test:e2e` | 浏览器全量（按需手动跑，不是提交前置） |
| `npm run test:watch` | 连续改码时前台观察，800ms 防抖 |
| `npm run ci` | `check` + `static` + `test`，本地与 GitHub Actions 共用这一条 |

```bash
npm run build:check
npm run test
```

改完跑这两条就够（模板一致 + 常驻判据全量）；动了样式 / 令牌再加 `npm run static`，合并前跑 `npm run ci`。
浏览器档（`npm run test:e2e`）**不是提交与推送的前置条件**，要跑再手动跑：

```bash
npm run test:e2e
```

`--e2e` 包括视觉回归（七条路由（含设置页）、工作台按三型分档，加上先喂状态才画得出来的字幕编辑区与助手来源卡片，
共 11 档 × 1024/1440 × 浅/深主题 = 44 个画面）、
语音识别与联网搜索（含助手回答下面的来源编号与引用卡片）、
FCPXML 媒体包与工程目录、本机资产一条链（落点 / 双身份 / 改名挪目录认回 / 重复下载并卡 / 删一张卡带走整组），
以及导演台性能预算与「切片解码失败之后自己补得回来」；
有意改版后更新基线：

```bash
UI_VISUAL_WRITE=1 node tests/e2e/ui-visual.cjs
```

已有基线且差异超阈值时，WRITE 会先打印差异并要求再带 `UI_VISUAL_CONFIRM=1` 二次确认。
判据登记只有 `tests/registry.cjs` 一张表（常驻 + 浏览器档）；浏览器冒烟、视觉回归与启动器自检
由 CI 慢车道（`.github/workflows/slow-lane.yml`，每周 + 手工）跑，失败只通知、不挡合并。

写入型验证必须起隔离实例：

```bash
PORT=6300 DATA_DIR=.data-probe ASSETS_DIR=.assets-probe \
  RENDER_DIR=.renders-probe SKILLS_DIR=.skills-probe AUTOSAVE_DIR=.downloads-probe node proxy.js
```

`ASSETS_DIR` 指的是**库根**（默认在 `下载\成像`，仓库外）；手动起探针时还要 `AUTOSAVE_DIR`
（把整个「下载」基座指走，`server/user-dirs.js` 读它），否则提示词归档会往用户真成品目录里写。
判据自己起的实例由 `tests/e2e/harness.cjs` 的 `startProxy` 统一带上这一枚，不用每条判据各写一遍。

`node tests/data-snapshot.cjs` 用来确认真实 `.data`、`.renders` 与库根本体没有被测试改动。
测试细节、公共层唯一实现清单、平台事实与编码规范都在 `AGENTS.md`；设计规范（令牌 / 主题 / 组件 / 文案）
在 `docs/设计规范.md`；已完成任务文档归档在 `docs/archive/`（索引 `docs/archive/README.md`）。

## 编码

- 源码与文档：UTF-8。
- `启动.bat`：UTF-8 + `chcp 65001`。
- `launcher.ps1`：UTF-8 带 BOM + CRLF（PowerShell 5.1 的要求）。
- 提交范围只认 `.gitignore`：`.env`、`.data/`、`.renders/`、`.skills/`、`node_modules/` 不进库；
  库根被指回项目内时，顶层 `成像/` 与根下的 `图片/` `视频/` `音频/` `其他/` `提示词/`
  （含历史名 `.assets/` `文件/` `prompts/`）也一律挡住 —— 里面是用户作品。
  判据 `tests/git-scope.cjs` 盯着这一节。
- 产物本体默认在系统下载文件夹的 `成像\` 下，不在仓库里；仓库里的 `.data\local-assets\` 只是账。

## 第三方与参考项目

### Vendored 运行时依赖

运行时零构建，第三方库全部本地 vendored、按需加载（首屏不带）：

| 库 | 版本 | 许可证 | 落点与用途 |
| --- | --- | --- | --- |
| Vue | 3.5.44 | MIT（`vue.LICENSE.txt`） | `vue.runtime.esm-browser.prod.js`，runtime-only 无编译器 |
| mediabunny（含 AAC 编码器） | 1.62.0 | MPL-2.0（`web/vendor/*.LICENSE.txt`） | `web/vendor/mediabunny*`，浏览器内媒体解码 / 取帧 / 导出 |
| @huggingface/transformers | 3.8.1 | Apache-2.0 | `web/vendor/asr/`，浏览器内语音识别 |
| ONNX Runtime Web | 1.22.0-dev | MIT | `web/vendor/asr/`，Whisper 推理的 WASM 后端 |

开发依赖（不进运行时）：`@vue/compiler-dom`（模板预编译）、`@babel/parser`（语法判据）、
`pngjs`（视觉指纹）。

### 参考项目

设计与算法参考了以下开源项目（MIT）。代码按本项目的架构（零构建 Vue SPA +
命令式剪辑引擎 + 本机 Node 代理）重写，不是整份拷贝；具体参考点在对应源码的注释里逐处点名：

- [MartinDelophy/ai-video-editor](https://github.com/MartinDelophy/ai-video-editor) ——
  本地优先、创作者与 AI 助手共编一条真实时间线的浏览器视频编辑器。
  **导演台与浏览器媒体管线**参考了它：时间轴比例尺与缩放语义（`web/director/tl-scale.js`）、
  切点 roll 刀法与转场预设、离线导出管线形状（`web/media-export.js` 照其 `offlineVideoExport.js`：
  帧计划 → 逐帧合成 → 混音 → 编码）、WSOLA 变速不变调（照其 `pitchPreservingTimeStretch.js`），
  以及取帧的两处坑与解法（`web/media-backend.js`：远程稀疏关键帧不做定点 seek、首 GOP 黑帧补拍）。
</content>
