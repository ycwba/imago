  /* 判据登记表（唯一一份）：all.cjs 按它排队、map.cjs 直接读它、doc-contract 数它。
   新增判据 = 加文件 + 在这里加一行；漏登记由 tests/registry-check.cjs 在常驻池里当场报红。
   tier: resident 常驻池 / browser 按需浏览器档；fast 冒烟档；solo 全量时独跑（读数型）；
   director 剪辑核档（npm run test:director）；args 额外命令行参数；serial 写入型串行（不进并发池）。 */
'use strict';

const ENTRIES = [
  /* ---------- 常驻（进并发池；写入型标 serial） ---------- */
  { file: 'tests/syntax.cjs', tier: 'resident' },
  /* selfcheck 不再同步代跑 spa.cjs —— 那条 spawnSync 是它的慢点本体。
  spa.cjs 由此成为下面这条独立判据，登记不变、判据项一条不减（map.cjs 的 DELEGATED 同步清空）。 */
  { file: 'tests/selfcheck.cjs', tier: 'resident' },
  { file: 'tests/spa.cjs', tier: 'resident' },
  { file: 'tests/editing.cjs', tier: 'resident' },
  { file: 'tests/local-first.cjs', tier: 'resident' },
  /* 列表结果级短缓存：同参数 30 秒内第二次调用 0 次上游请求；续拉 / 数总数 / noCache 不吃缓存。 */
  { file: 'tests/assetlib-cache.cjs', tier: 'resident' },
  { file: 'tests/capabilities-cache.mjs', tier: 'resident' },
  /* 本机条目删除路由与归属显示：localSelf 行直连 /local-assets（provider 注记 'local'/'本机' 不再当平台 id 查）；
  解析不到平台的本机行显示「本机」（字幕残留 PNG 那一族「删不掉 / 挂语音平台名」的回归）。 */
  { file: 'tests/asset-remove.cjs', tier: 'resident' },
  { file: 'tests/pull-scope.mjs', tier: 'resident' },
  { file: 'tests/relay-retry.cjs', tier: 'resident' },
  /* 出站 keep-alive：复用只发生在同 host:port 的池里，建连仍过内网闸 —— 不通过就不启用。 */
  { file: 'tests/outbound-keepalive.cjs', tier: 'resident' },
  /* CONNECT 隧道（系统/环境代理）：假代理 + 本地 TLS 目标，离线跑。抓「2xx 之后的 close
  被当成提前关闭」那道竞态 —— 命中它时走系统代理的出站条条失败。 */
  { file: 'tests/proxy-tunnel.cjs', tier: 'resident' },
  { file: 'tests/index-store.cjs', tier: 'resident' },
  /* 库根那一条算法：盘上那一格（.data/sk_local_dir.json，正文就是 localStorage 原值）必须真被读出来，
  否则现象是「设置页改了位置、产物还往老地方写」，而且一句错都不报。 */
  { file: 'tests/local-root.cjs', tier: 'resident' },
  { file: 'tests/fs-atomic.cjs', tier: 'resident' },
  /* 本机有一份、云端没了：地址层要退回本机副本（按账里的来源地址 / 平台产物号认，不靠浏览器会话里的别名表）。
  治的是「卡片写着本机+云端，画面却是一张破图」—— 平台把资产清掉 / 签名过期之后本机那份照样要看得见。 */
  { file: 'tests/local-fallback.cjs', tier: 'resident' },
  /* 磁盘对账补的裸行没有来源地址也没有平台号，按平台产物号查不到 → 字节在盘上、卡片却加载不出来。
  「存回本机」取回的字节签名对上时，把身份补写到已有那一行：不重落字节、不新开账、不抢别人那张卡的身份。 */
  { file: 'tests/local-byte-reclaim.cjs', tier: 'resident' },
  /* 走树在 worker 线程：dirScan 的 readdir+stat 不按住主线程（跳档名单与行形状要对）；
  采样签名两把尺子（盘上读头尾 / 内存字节）同一量；主线程兜底用同一枚 walkTree。 */
  { file: 'tests/scan-worker.cjs', tier: 'resident' },
  { file: 'tests/read-cache.cjs', tier: 'resident' },
  { file: 'tests/core.mjs', tier: 'resident' },
  { file: 'tests/ui-catalog.cjs', tier: 'resident' },
  /* 文字 AI 的多模态：图片 / 声音 / 视频三类能力判定（设置 > 接口 > 声明）、
  content part 形状、编号说明、润色提示与 prepareMedia 的逐条放行 / 拒绝。 */
  { file: 'tests/text-ai-media.mjs', tier: 'resident' },
  /* 全站文字 AI 流式收口：有流式接口时逐片回调并攒全文，无宿主也不退回整包。 */
  { file: 'tests/aistream-text.mjs', tier: 'resident' },
  /* 型号偏好里的「这个型号能收哪些输入」：按型号记、auto 删覆盖、不抹掉 typed/off/got。 */
  { file: 'tests/model-prefs.mjs', tier: 'resident' },
  /* 提示词 @素材的纯件（工作台与导演台共用）：@ 判定、插入位置、素材 token、同一条的图册。 */
  { file: 'tests/asset-mention.mjs', tier: 'resident' },
  /* Skill 正文副本构建期生成：16 份 DEF == skills/<id>/SKILL.md；导演台共用 {glossary}。 */
  { file: 'tests/skill-sync.cjs', tier: 'resident' },
  { file: 'tests/editor-media.mjs', tier: 'resident' },
  { file: 'tests/local-edit.cjs', tier: 'resident' },
  { file: 'tests/fcpxml-client.mjs', tier: 'resident' },
  { file: 'tests/director-util.mjs', tier: 'resident' },
  { file: 'tests/director-board.mjs', tier: 'resident' },
  /* 素材计划：编号与发送顺序同源 / 上限只夹参考图 / 切片去重 / @ 标记与平台引用语法。 */
  { file: 'tests/director-ref-plan.mjs', tier: 'resident' },
  { file: 'tests/director-split-assets.mjs', tier: 'resident' },
  /* 拆分镜的「新素材」：重复出现才建 / 名字对不上不建 / 占位符词法 / 建档落点。 */
  { file: 'tests/director-board-assets.mjs', tier: 'resident' },
  /* 拆分镜 / 改分镜的「AI 反问」：Skill 与 DEF 逐字一致（快档）/ 回答是硬约束的契约 /
  NO_ASK 不破 / askPolish 的 focus 拼装 / splitUI → renderSplitPanel 四处接线。 */
  { file: 'tests/director-split-ask.mjs', tier: 'resident' },
  /* 「拆成几张 / 按什么拆」那一排选项的公共件：两家的表与 id / 那两行的口径 /
  「自动」那句与契约兜底同一把尺子 / 导演台的值存模块变量并落盘 / story 两份正文 / 样式一份。 */
  { file: 'tests/split-plan.mjs', tier: 'resident' },
  /* 项目组：老工程零迁移 / 建组 / 归组 / 删组 / 改名 / 树 / 组名即素材组名。 */
  { file: 'tests/director-groups.mjs', tier: 'resident' },
  /* 项目文件（导出 / 导入完整工程）：全部候选与提示词 / 剪辑状态往返、格式闸门与校验和、
  零写入、导入时撞 id / 撞名 / 在途任务 / 临时地址归一化。 */
  { file: 'tests/director-project-pack.mjs', tier: 'resident' },
  /* 素材改名回填：@旧名 → @新名 的 token 边界（整名 / 资产 token 只换名段 / 更长的另一位不动）。 */
  { file: 'tests/chars-rename.mjs', tier: 'resident' },
  /* 发送前预览（dry-run）：预览与实发同源 / 不发网络请求 / 占位符 / 展示形状。 */
  { file: 'tests/raw-preview.mjs', tier: 'resident' },
  /* 项目引用规则：Skill 正文里的变量占位符（{cast} {what} …）按项目填料。 */
  { file: 'tests/skill-refvars.mjs', tier: 'resident' },
  /* 接续拆分镜的纯算法：顺序 / 依赖原因码 / 选型 / 拆分守恒 / 报价键与合计。 */
  { file: 'tests/director-chain.mjs', tier: 'resident' },
  /* 拆分镜的型号与配置编排：目录 / 目录文本 / 声明型配置零改码 / 归一与 strict / 唯一写入口 / 报价键。 */
  { file: 'tests/director-shot-cfg.mjs', tier: 'resident' },
  { file: 'tests/director-shot-config-ai.mjs', tier: 'resident' },
  /* 依赖式批量调度：等上一镜、失败级联、等待不占提交名额。 */
  { file: 'tests/director-genall.mjs', tier: 'resident' },
  /* 场景镜头命名：本机素材名与 FCPXML 包内名同源（补零 / 截断 / 单扩展名 / 去重）。 */
  { file: 'tests/director-naming.mjs', tier: 'resident' },
  { file: 'tests/director-slice.mjs', tier: 'resident', director: true },
  /* 成片模型 proj.film（新剪辑核）：顺序唯一真相 / 折算 / 转场窗 / 行规划 / 派生时间线。 */
  { file: 'tests/director-film.mjs', tier: 'resident', director: true },
  /* 胶片条计划（显示层）：格宽档位 / 采样时刻 / 图片平铺 / 就近顶上。 */
  { file: 'tests/director-strip.mjs', tier: 'resident', director: true },
  /* 时间线编辑纯件：切刀融合 / 裁剪滑移滑动 / 波纹 / 重排跨行 / 吸附 / 波形 / 刻度像素换算。 */
  { file: 'tests/director-tl-edit.mjs', tier: 'resident', director: true },
  /* fileSafe 双份的边界：Windows 保留设备名两份同解除 / 各自文档化行为不漂。 */
  { file: 'tests/file-safe.mjs', tier: 'resident' },
  /* 切片持久格式：写与读同一张排布表（错位时盘上有二十张、读出来两张，且写入一路 200）。 */
  { file: 'tests/director-slice-pack.mjs', tier: 'resident' },
  /* 模板样式的挂根：每条选择器加零权重 `:where(.director-page)` 前缀（@scope 会被强制夜间扩展整块跳过），
  分组规则递归、关键帧不碰；真实模板整份转一遍。 */
  { file: 'tests/director-style-scope.mjs', tier: 'resident' },
  /* 拖素材的引用载荷：字段白名单、两个 MIME、标签拼装；老载荷与本机号都只按号走。 */
  { file: 'tests/asset-ref.mjs', tier: 'resident' },
  /* 润色双稿切分：标记约定（主稿 → 【对照稿】）、单稿回退、流式不漏半截标记；单稿 Skill 靠回退零改动兼容。 */
  { file: 'tests/polish-bi.mjs', tier: 'resident' },
  /* 任务详情：号反查 / 六种原因码 / 批量共用一轮；平台用桩替，不发一个真请求。 */
  { file: 'tests/task-detail.mjs', tier: 'resident' },
  /* 候选镜头语义：一镜 = 一组候选镜头，每条自带描述与拍摄配置；克隆、批量口径与旧形状的一次性转换。 */
  { file: 'tests/director-takes.mjs', tier: 'resident' },
  /* 导演台批次 2 回归：异步身份 / 转场溢出重复 id / 克隆 modelKey / SRT / 项目包限额。 */
  { file: 'tests/director-batch2.mjs', tier: 'resident' },
  /* 前端批次 3 回归：链接放行 / 弹窗兑现 / 网络真值 / 缓存回退 / 迁移 / 注入扫描。 */
  { file: 'tests/frontend-batch3.mjs', tier: 'resident' },
  /* 拆分镜那一档的文案闸门：两档都只挡空（短要求也是有效要求）。 */
  { file: 'tests/director-split-form.mjs', tier: 'resident' },
  /* 剧本视图：分镜现算成稿、改稿只写回镜头上的画面（台词不在稿子里，也不跟着画面动）。 */
  { file: 'tests/director-script.mjs', tier: 'resident' },
  /* 导出格式只有一张表：页头按钮 / engine 分派 / 助手枚举都从它派生。 */
  { file: 'tests/export-formats.cjs', tier: 'resident' },
  { file: 'tests/providers-validate.cjs', tier: 'resident' },
  { file: 'tests/asr-settings.mjs', tier: 'resident' },
  /* 浏览器内 ASR 的纯算法面（worker 与判据共用）：WAV 拆 PCM / 词级成段 / 中文转写清理；
  静态档顺带盯住 vendor 四件在场与 worker 的同源约束（模型与 wasm 从 CDN 直取在 CSP 下必死）。 */
  { file: 'tests/director-asr-text.mjs', tier: 'resident' },
  /* 设置键一张账：界面偏好只由 ui.js 的 UI_PREFS 决定，
  同步 / 导出 / 恢复默认三份名单从它现取；新加一项设置没登记就在这里红。 */
  { file: 'tests/settings-schema.cjs', tier: 'resident' },
  { file: 'tests/skill-hub.mjs', tier: 'resident' },
  { file: 'tests/zip.cjs', tier: 'resident' },
  /* relay 大请求体流式直通：超阈值 POST 走 req → 上游管道（不过整份缓冲）、客户端断开上游跟着掐、
  上游提前回话停泵请求体且不掐已发出的响应；小体与 GET 保持缓冲路径。 */
  { file: 'tests/relay-stream.cjs', tier: 'resident' },
  /* 生成前校验一致性：页面与助手对同一组 fixture 必须给同一个结论。
  写好了没登记就等于没跑过 —— 这一条与下面两条同批登记（「孤儿判据」那一类）。 */
  { file: 'tests/gen-rules.mjs', tier: 'resident' },
  /* 路由工厂的 ctx 注入 + 每条端点走一遍假 req/res：
  pick-dir 那一类「函数体用了没解构的变量 / 少注入一个 key」的坏法，只有真调一次才会红。 */
  { file: 'tests/routes-smoke.cjs', tier: 'resident' },
  { file: 'tests/static-guards.cjs', tier: 'resident' },
  /* 界面统一：页面样式不重写公共胶囊 / 弹窗圆角 / 禁用态，样例页覆盖公共组件。 */
  { file: 'tests/ui-guards.cjs', tier: 'resident' },
  { file: 'tests/doc-contract.cjs', tier: 'resident' },
  { file: 'tests/git-scope.cjs', tier: 'resident' },
  { file: 'tests/data-pack.cjs', tier: 'resident' },
  /* 集中状态仓与快照仓：一次性迁移、校验和拒写、逻辑视图、轮转 / 校验 / 恢复、/backup/* 端点。
  整份在 os.tmpdir 的探针目录里跑，不写共享 .data。 */
  { file: 'tests/data-hub.cjs', tier: 'resident' },
  { file: 'tests/server-hardening.cjs', tier: 'resident' },
  { file: 'tests/static-encoding.cjs', tier: 'resident' },
  /* 作用域判据：引用了解析不到的裸名字（`node --check` 看不见，跑到那一行才 ReferenceError）。
  搬函数与「helper 只留一份」这两条路最容易留这种疤，本轮抓到过四处。 */
  { file: 'tests/scope-guards.cjs', tier: 'resident' },
  /* 按域搬线那一层的名单纪律：域模块顶上 `const { … } = E` 点名的每一位，engine.js 那只接线对象里必须真有的。
  漏一位不是报错，是那条分支解构出 undefined 才炸（抓到过：预览轴那一位漏 → 悬停取帧整条静默失效）。 */
  { file: 'tests/director-e-deps.cjs', tier: 'resident', director: true },
  /* 同一实现别写第二份（唯一实现清单）：跨 web/server/tools 数定义点，新增同名重复直接红。 */
  { file: 'tests/dup-guard.mjs', tier: 'resident' },
  /* 文案硬约束（组件自述）：已删的组件外说明行不回归、磁贴数量不写死、磁贴渲染层不写死大小文案。 */
  { file: 'tests/copy-guard.mjs', tier: 'resident' },
  { file: 'tests/architecture.cjs', tier: 'resident' },
  /* 登记完整性：磁盘判据与本表、映射表点名、fast/solo 标记互相对齐（漏登记当场红）。 */
  { file: 'tests/registry-check.cjs', tier: 'resident' },
  /* metrics：--strict 恒开。管的是总量基线（M1 基线可读、M2 总行数/代码行不超基线 +5%）；
  单文件行数只打印不判红。本地跑也按同一把尺子量。 */
  { file: 'tests/metrics.cjs', tier: 'resident', args: ['--strict'] },

  /* ---------- 浏览器（按需；--e2e 全量 / --e2e:fast 只跑 fast 标记的 6 条） ---------- */
  { file: 'tests/e2e/smoke.cjs', tier: 'browser', fast: true },
  { file: 'tests/e2e/ui-visual.cjs', tier: 'browser', solo: true },
  { file: 'tests/e2e/proxy.cjs', tier: 'browser' },
  /* RefView 灯箱：fitCanvas 时序（P0-1 回归闸：打开即画布按图片真实尺寸）/ Esc 丢弃确认 / 完成 PNG。 */
  { file: 'tests/e2e/ref-view.cjs', tier: 'browser' },
  /* 静态预压缩的线上那一半（同一份判据文件，`--live` 才起隔离实例）：响应头与三档体积真的到了线上。 */
  { file: 'tests/static-encoding.cjs', tier: 'browser', args: ['--live'] },
  { file: 'tests/e2e/cloud-sync.cjs', tier: 'browser' },
  /* 本机资产一条链：落点/双身份（fid + 采样签名）/改名挪目录认回/重复下载并成一张卡/删一张卡带走 altPaths
   /磁盘对账只补一次。两条都不开 Chrome，只起隔离实例。 */
  { file: 'tests/e2e/local-chain.cjs', tier: 'browser' },
  /* 启动收尾那三段（清扫 / 重建 / 磁盘对账）：有请求在途就让路、让路有 3 秒上限、三段都真跑了。
   计时判据，独跑（见 E2E_SOLO）。它不开 Chrome，只起一份隔离实例并自己掌握第一笔请求。 */
  { file: 'tests/e2e/boot-heavy.cjs', tier: 'browser', solo: true },
  { file: 'tests/e2e/asr.cjs', tier: 'browser' },
  { file: 'tests/e2e/search.cjs', tier: 'browser' },
  /* Net 层停止传播：正文读到一半按停止 2 秒内断流（AbortError）、响应头前取消不重试 ——
   全站 AI 停止按钮的根因回归位（Net.fetch 返回 Response 后外部 signal 监听必须保留）。 */
  { file: 'tests/e2e/net-abort.cjs', tier: 'browser' },
  /* 剪辑态胶片格：不拖动也要出图（用户点名的「后半段要拖一下才出现」的守卫档）——
   进剪辑态 6 秒内全部格子非斜纹、缩放一档后同样；容差合一 + busy 看门狗的回归闸。 */
  { file: 'tests/e2e/director-strip-paint.cjs', tier: 'browser' },
  /* 缩略图首帧共用：导演台回填后任务卡直接命中，不再开第二只解码器。 */
  { file: 'tests/e2e/thumbs-backfill.cjs', tier: 'browser' },
  { file: 'tests/e2e/chat-actions.cjs', tier: 'browser' },
  /* 流式节流：300 片连灌时画面等于整篇渲染、渲染次数远低于片数、无 >100ms 长任务、最长帧 <400ms；
   InlinePolish.live 收尾 / 失败都同步拿到最后一屏。 */
  { file: 'tests/e2e/stream-smooth.cjs', tier: 'browser' },
  /* 接续链逐级自动生成：镜 1 出画面后接上一镜尾帧的镜 2 才提交、镜 2 成了镜 3 跟上；
   提交体带上一镜尾帧（dataURL）；上一镜失败 → 级联不发且收尾说清「另有几镜没提交」。 */
  { file: 'tests/e2e/director-chain-auto.cjs', tier: 'browser' },
  /* 润色全部文案：批量入口的编排（确认弹窗 / 固定不反问 / 每镜一次 / 审阅清单写回 / 取消不动）。 */
  { file: 'tests/e2e/director-polish-all.cjs', tier: 'browser' },
  /* 「按这句再改」的真实链（打桩文字 AI 走 aiBoardSplit 全链）：流式面板就地出现且可见、
   current 带弹窗此刻那份（含手改）、清单被返回值换新；「拆一份新的」档已删的守卫。 */
  { file: 'tests/e2e/split-follow-live.cjs', tier: 'browser' },
  /* 拆分镜图片栏：粘贴 / 拖入同走 onFile（压缩钩子）、占位插入、× 摘、表单与审阅两处缩略同 44px。 */
  { file: 'tests/e2e/split-pics-form.cjs', tier: 'browser' },
  /* 剪辑后导出成片用新剪的那一版：裁边 commit → 指纹失效 → 重合成时长变短 → 同内容快捷命中。 */
  { file: 'tests/e2e/director-export-after-edit.cjs', tier: 'browser' },
  { file: 'tests/e2e/chat-receipt.cjs', tier: 'browser' },
  { file: 'tests/e2e/assistant-dock.cjs', tier: 'browser' },
  /* 拖素材卡到球 = 引用（真实拖放：载荷有号、输入框高亮、外部文件仍走上传、球不动）。 */
  { file: 'tests/e2e/assistant-ref-drop.cjs', tier: 'browser' },
  /* 凭号取图：正文清单同下标、asset_open 真的取到本机字节、取不到照实说、悬停/弹层/×。 */
  { file: 'tests/e2e/assistant-ref-open.cjs', tier: 'browser' },
  { file: 'tests/e2e/drag-guard.cjs', tier: 'browser' },
  { file: 'tests/e2e/actions.cjs', tier: 'browser' },
  { file: 'tests/e2e/actions-feedback.cjs', tier: 'browser' },
  { file: 'tests/e2e/chat-context.cjs', tier: 'browser' },
  { file: 'tests/e2e/chat-search-cite.cjs', tier: 'browser' },
  { file: 'tests/e2e/director-perf.cjs', tier: 'browser', fast: true, solo: true },
  /* 「生成全部分镜」就地更新已有候选：一镜已有的候选状态自己跑起来，不新建第二张卡。 */
  { file: 'tests/e2e/director-genall-takes.cjs', tier: 'browser' },
  /* ＋候选不被轮询误杀 / 切镜游标跟人 / 提交失败原地上标 / 原地重试不另开候选。 */
  { file: 'tests/e2e/director-cand-add.cjs', tier: 'browser' },
  /* 右栏首帧 / 尾帧的 ×：清的是候选配置（cfg），界面与落盘都不能再留着那两帧。 */
  { file: 'tests/e2e/director-frame-slots.cjs', tier: 'browser' },
  /* 拆分镜统一格式落地链：自动命名（短片 / 首场）+ 占位首镜覆盖 + 新场景归并 + 接续落候选。 */
  { file: 'tests/e2e/director-split-landing.cjs', tier: 'browser' },
  /* 剪辑核冒烟（一次装配）：板 / 切一刀 / 撤销 / 转场 / 标记 / 字幕 / 缩放 / 就地刷 / 历史。
   日常验证走 `npm run test:director`（纯件 4 条 + 这一条，约 35 秒）；重交互仍靠 director-edit。 */
  { file: 'tests/e2e/director-core.cjs', tier: 'browser', fast: true, director: true },
  /* 冷启动基线：FCP/TTI/首屏脚本字节/JS 解析时间 + 堆用量；--soak 另做驻留对比。 */
  { file: 'tests/perf/boot.cjs', tier: 'browser', solo: true },
  { file: 'tests/e2e/skills.cjs', tier: 'browser' },
  { file: 'tests/e2e/skill-hub.cjs', tier: 'browser' },
  { file: 'tests/e2e/fcpxml.cjs', tier: 'browser' },
  { file: 'tests/e2e/editing-assets.cjs', tier: 'browser' },
  /* 审阅弹窗「按这句再改」（PromptReview.onFollow）：行随 onFollow 出现、snapshot 带手改、
   就地流式 / 换清单 / 对话记录 / 失败退回、「重新规划」让路、平铺审阅同套。 */
  { file: 'tests/e2e/split-follow.cjs', tier: 'browser' },
  /* 剪辑态左栏「历史编辑记录」：描述精确（哪一镜的哪一段 · 几秒 · 调到多少）· 非线性分支不丢 · 点历史即回退 · 撤销重做同一条路。 */
  { file: 'tests/e2e/director-history.cjs', tier: 'browser' },
  { file: 'tests/e2e/director-edit.cjs', tier: 'browser' },
  /* 播放核：seek 落在成片秒 / 转场窗口内出层出效果 / 字幕按起止进出 / 播放推进时画面与配音随主时钟对齐 /
   暂停冻住 / 到片尾停住 / 切页回来同一个预览面与播放头与剪辑态。 */
  { file: 'tests/e2e/director-playback.cjs', tier: 'browser', solo: true },
  /* 导演台装配窗口里的关标签保存：没装配完不许把工作区写成空的（IndexedDB 与 .data/workspace.json 两份）。 */
  { file: 'tests/e2e/director-boot-flush.cjs', tier: 'browser' },
  /* 导演台开机结算：按声明补齐参数 = 静默落盘（不占撤销、不推进修订号），
   把存过的非法值收正 = 一次真编辑（撤销 + 标签 + 修订号 + 状态行那句「可撤销退回」）。 */
  { file: 'tests/e2e/director-boot-quiet.cjs', tier: 'browser' },
  /* 原始请求折叠条：脱敏 / 默认收起 / 导演台重画后仍展开 / 工作台三型标签。 */
  { file: 'tests/e2e/raw-request.cjs', tier: 'browser' },
  /* 发送前预览：不用点生成就能看到将要发出的请求体 / 改提示词跟着变 / 预览不发请求。 */
  { file: 'tests/e2e/raw-preview.cjs', tier: 'browser' },
  /* 导演台项目组：分树 / 新建 / 老工程零迁移 / 删组不删短片。 */
  { file: 'tests/e2e/director-groups.cjs', tier: 'browser' },
  { file: 'tests/e2e/director-project-pack.cjs', tier: 'browser' },
  { file: 'tests/e2e/editing-assistant.cjs', tier: 'browser' },
  { file: 'tests/e2e/ui-contract.cjs', tier: 'browser', fast: true },
  { file: 'tests/e2e/ui-shared.cjs', tier: 'browser', fast: true },
  /* 页头组件：各页面共用那一条 .phead（全站唯一一份）。写好了没登记 = 全量档永远跑不到它。
   导演台正在重构，暂不在这一条里（接回来时 page-head.cjs 的 PAGES 补一行）。 */
  { file: 'tests/e2e/page-head.cjs', tier: 'browser' },
  /* 工作台左右两栏可拖：把手在本页 .layout（不是文档级选择器命中别的页）·
  拖得动且跟手 · **拖动全程页面左右两端的空白不变**（两栏块不许按内容定宽）· 落盘 · 复位 · 切页不丢。 */
  { file: 'tests/e2e/wb-split.cjs', tier: 'browser' },
  { file: 'tests/e2e/studio-dock.cjs', tier: 'browser' },
  /* 文件类型筛选（图片 / 视频 / 音频）：收藏 / 工作台 / 资产库共用公共件 Wb.kindFilter
   （分段 + 每档计数 · 点一下换档 · 空档不画）。用户点名：这几页该用工作台那一副。 */
  { file: 'tests/e2e/kind-filter.cjs', tier: 'browser' },
  /* 资产库筛选 / 翻页链：平台下拉生效 · 改条件回第 1 页 · 搜索重画每档条数 ·
   翻页滚回列表顶（Wb.pageHead.scrollToList）· 多选条粘顶时贴着页头下缘。 */
  { file: 'tests/e2e/assets-filters.cjs', tier: 'browser' },
  /* 本机账的平台归属：provider 注记缺失按 upstream 域名 + 媒体档认平台（拾帧三档共用一个 base、地址带非默认端口）。 */
  { file: 'tests/e2e/local-attrib.cjs', tier: 'browser' },
  { file: 'tests/e2e/favorites-pager.cjs', tier: 'browser' },
  { file: 'tests/e2e/pager-row.cjs', tier: 'browser' },
  { file: 'tests/e2e/viewport-keep.cjs', tier: 'browser' },
  { file: 'tests/e2e/viewport-clicks.cjs', tier: 'browser' },
  { file: 'tests/e2e/proxy-stdout.cjs', tier: 'browser' },
  { file: 'tests/e2e/pull-selected.cjs', tier: 'browser' },
  { file: 'tests/e2e/asset-requests.cjs', tier: 'browser' },
  /* 设置页找项这条路（含滚动唯一出口）：组锚点、行级命中、回车落点、Esc 清空、1024 溢出。 */
  { file: 'tests/e2e/settings-nav.cjs', tier: 'browser' },
  /* 主题两根轴：4 套配色 × 浅/深、跟随系统（CDP 模拟系统深色）、侧栏那颗日/夜按钮、
   坏值回落。深色由浅色现算 —— 判的是算完以后真的变了（亮度上去了、强调色跟着配色走）。 */
  { file: 'tests/e2e/theme-modes.cjs', tier: 'browser' },
  /* 左栏余额与导航这一列（含「余额区滚动条 = 0」）：六家全开 + 传输中，
   480–1100 共 8 档 × 展开/收起都不许出现内滚动条，收起态点开走公共弹窗。 */
  { file: 'tests/e2e/sidebar-balance.cjs', tier: 'browser' },
  { file: 'tests/e2e/task-cards.cjs', tier: 'browser' },
  { file: 'tests/e2e/lock.cjs', tier: 'browser', fast: true },
];

const idOf = file => String(file).replace(/^tests\/(?:e2e\/|perf\/)?/, '').replace(/\.(?:cjs|mjs)$/, '');
module.exports = { ENTRIES, idOf };
