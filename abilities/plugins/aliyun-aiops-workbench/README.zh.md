# 阿里云AIOps 工作台

当前版本：`1.0.8`。

把阿里云官方 [Alibaba Cloud AIOps Skills](https://github.com/aliyun/alibabacloud-aiops-skills) 合集与本机 Aliyun CLI 驱动的统一只读阿里云工作台打包成 Astravia 插件。

## 包含内容

- **一个活动栏标签页**（`workbench`，`initiallyVisible: false`，默认不上栏）承载完整体验：
  - **浏览器 OAuth 授权登录（主路径）** —— 通过阿里云 CLI v3 浏览器授权流程，使用阿里云主账号或 RAM 子账号登录：
    - 通过 `ctx.command.spawn` 执行 `aliyun configure --mode OAuth --profile <profile> --oauth-site-type CN|INTL`（宿主 spawn 的 stdin 为 ignore，不会卡在交互输入）。CLI 自行监听 `127.0.0.1:12345-12349/callback`、打开系统浏览器，并把 profile/token 写入 `~/.aliyun/config.json`；插件绝不读取或展示 config.json 与 token。
    - 约每 800ms 轮询 `handle.status().recentOutput`，解析授权链接（`SignIn url:` 或登录/OAuth URL），并用 `ctx.ui.openExternal(url)` 作为兜底打开。等待态展示可点击/复制的授权链接、「重新打开授权链接」按钮、「使用其他账号登录」按钮（先打开 `https://signin.aliyun.com/logout`，约 1.2 秒后重新打开同一 state/PKCE 授权链接）、5 分钟倒计时与「取消」按钮（调用 `handle.stop()` 停止 CLI 进程）。
    - 授权成功退出后执行 `aliyun configure set --profile <profile> --region <region> --language <en|zh>`（不触发登录），再用 `aliyun sts GetCallerIdentity --profile <profile>` 校验身份（解析 PascalCase 字段 `AccountId` / `Arn` / `IdentityType` / `UserId`）。不要传 `--output json`：阿里云 CLI 3.x 默认输出 JSON，并会以 `bad flag format --output with field cols= required` 拒绝该参数。
    - 只在插件 storage（`ctx.storage`）保存非敏感会话元数据 `{profile, region, accountId, identityType, siteType, lastLoginAt}`。
    - 需要阿里云 CLI **3.3.0 及以上**；未安装或版本不足时状态卡展示安装/升级命令与复制、重新检测按钮，并禁用 OAuth 登录。
    - RAM 子账号前置条件：管理员需先在 RAM 控制台安装 `official-cli` 并加入「允许访问的身份」。错误提示区分未授权身份、端口占用（`12345-12349`）、手机号登录失败、超时与 CLI 版本不足；所有 CLI 消息都会剥离 ANSI 颜色控制字符。
  - **使用本机已有 CLI 配置（优先展示）** —— 当 `aliyun configure list --language en` 检测到有效 profile 时，登录页默认展开并突出「继续使用本机已授权配置」卡片，展示 profile、地域与安全的凭据类型标签（AK / OAuth / STS 等）；凭据列本身始终丢弃，只保留白名单类型前缀，密钥不会进入界面。点击即可通过 `sts GetCallerIdentity --profile <profile>` 一键校验并进入工作区。
  - **会话恢复与退出** —— 挂载时从 storage 读取已保存会话，仅当 `aliyun configure list --language en` 仍显示该 profile 有效时才自动进入工作区；退出登录只清除本插件会话与 storage，不调用 `aliyun configure delete`，不改动用户全局 CLI 配置与令牌。
  - **整体默认深色 Night Telemetry 控制台** —— `.acw-root` 内强制覆盖宿主语义 token，对齐定稿深色设计（`#0b0d10` 背景、`#11151a` / `#161c24` 分层深色面板、`rgba(255,255,255,0.08)` 发丝边框、`#e8edf4` 正文、`#8c96a5` 次要文字、`#080a0d` 代码面板；阿里云橙 `#ff6a00` 只做信号与焦点，状态色用 emerald / amber / rose / cyan），不依赖宿主明暗模式。登录页（左品牌 hero + 右 OAuth 卡片与本机 profile 列表）、208px 侧边栏工作区壳层、概览（事实条、3×2 产品卡片、AI 任务卡与会话卡）与各产品工作台均按设计稿实现；窄面板通过容器查询折叠为可用的单栏布局和顶部紧凑导航。
  - **企业级工作区** —— 顶栏展示登录方式、Profile、地域、AccountId、IdentityType 以及切换账号/退出按钮；产品导航包含概览与六个只读产品控制台：
    - **DMS（重点功能）** —— 通过 DMS 企业版 CLI 获取租户与搜索数据库；只读 SQL（`SELECT` / `SHOW` / `DESC` / `DESCRIBE` / `EXPLAIN` / `WITH`，写操作与 DDL 在前端拦截）改由 **DMS Agent 数据网关** HTTP 接口执行（`POST https://agentic-onequery-<region>.proxy.dms.aliyuncs.com/service/http`）。可折叠的配置面板包含 AgentId、AccessToken（password 输入，不回显）、Catalog 与可选默认数据库；AccessToken 仅写入 `ctx.secrets`，AgentId/Catalog/数据库写入 `ctx.storage`，权限不足时退化为仅内存并提示。不再调用 `aliyun dms-enterprise execute-script`。保留 SQL 模板（SELECT * LIMIT 20、SHOW TABLES、SHOW CREATE TABLE、EXPLAIN）、带行号的等宽 SQL 编辑器（Cmd/Ctrl+Enter 执行）、复制 SQL、当前数据库详情卡（Schema / DatabaseId / DbType / Host:Port 与复制 ID）、最近 10 条可点击回填的执行历史（含成功/失败与耗时）、执行耗时统计、多结果集标签切换、结果复制为 CSV / JSON，以及更清晰的加载 / 空 / 失败状态。
    - **对象存储 OSS** —— 列出 Bucket、查看 Bucket 统计、按前缀列出对象。
    - **云服务器 ECS** —— 加载并本地筛选实例，查看实例详情、状态与挂载磁盘。
    - **云数据库 RDS** —— 加载实例并查看规格、容量与配置属性。
    - **日志服务 SLS** —— 列出 Project / Logstore 并通过 `get-logs-v2` 查询日志。
    - **访问控制 RAM** —— 查看当前会话 Profile、STS 调用身份、解码诊断消息、查询 RAM 用户策略。
  - **AI 协作（复用宿主对话框）** —— 插件侧不再提供独立的 AI 写作页面（宿主已有对话框）。共享 AI 适配层（权限 `agent.session.write`）把页面上下文整理成提示词交给 Astravia：可「填入对话」（`ctx.conversation.insertText`）或「发送给 Astravia」（`ctx.conversation.sendPrompt`）；无活跃会话或发送失败时自动回退为填入输入框并弹 toast 提示。概览页提供 3 条上下文感知建议（巡检 ECS、分析 RDS 慢查询、盘点 OSS 对象）；各产品工作台也有对应动作：DMS「AI 优化 SQL」「AI 解释结果」「AI 生成巡检 SQL」（带当前数据库、SQL 与结果摘要）、OSS 分析 Bucket 存储与对象分布、ECS 巡检实例健康状态、RDS 评估容量与慢查询、SLS 分析最近 1 小时错误日志、RAM 诊断身份权限并给出最小权限建议。顶栏「让 Astravia 处理」按钮会直接把带当前会话上下文的提示词填入宿主对话框。全部文案在 `locales/en.json` / `locales/zh.json`，点击均有成功/失败反馈。
- **365 个顶层智能体技能**，按上游分类放在 `agent/skills/`，按需加载，不需要工作台调用。
- 不提供工作区视图，也不做技能浏览器/目录中心。

所有产品操作均为只读，通过 `ctx.command.run` 调用用户本机的 `aliyun` 命令，并自动追加当前会话的 `--profile`。插件不内置阿里云 CLI、ossutil、Python SDK 或凭据。OSS 依赖 CLI 的 `ossutil` 插件，缺失时可执行 `aliyun ossutil update`。

## 凭据处理

- 浏览器 OAuth 令牌与 CLI profile 凭据完全保存在本机 Aliyun CLI 配置（`~/.aliyun/config.json`）中；插件绝不读取、保存或展示该文件与任何令牌。
- 插件不采集 AccessKey ID、Secret 或 STS Token。
- 插件 storage 只保存非敏感会话元数据（profile、region、accountId、identityType、siteType、lastLoginAt）。
- 所有 CLI 输出与错误文本在进入界面或 toast 前都会先剥离 ANSI 颜色控制字符，再脱敏（隐藏 `LTAI…`、`STS.…`、Bearer token 以及 key/token 赋值）并截断。
- 不包含写入、上传下载与预签名探测等操作。

## 上游整合说明

- 上游仓库：`https://github.com/aliyun/alibabacloud-aiops-skills`，固定提交 `e3d5c7710e37b8e622f6559178baa450490c3309`。
- `agent/skills/.ignore` 让 Astravia 的递归技能发现不把 `references/**/SKILL.md` 里的嵌套文档当成独立技能，同时保留这些文件供父技能引用。
- 上游有两个同名技能 `alibabacloud-cms-alert-rule-create`。内容更完整的 `middleware/cms` 保留原名，`migrationom/solutions` 那份改名为 `alibabacloud-cms-alert-rule-create-solution`。
- 4 个上游 `SKILL.md` 的 `description` 含有未加引号的 `: `，严格 YAML 解析会失败，已改成块标量 `description: |`。

## 开发

在本目录执行：

```bash
npm install
npm run check     # tsc --noEmit
npm test          # vitest（领域解析、运行时与 jsdom 交互测试）
npm run build     # 生成 dist/mf-manifest.json 与 dist/style.css（不提交）
```

## 权限

- `ui.slot.activity-tab` —— 注册唯一的 `workbench` 活动栏标签页。
- `agent.skills.control` —— 向智能体提供 `agent/skills`。
- `agent.session.write` —— 把提示词填入对话输入框，或发送到当前 Astravia 对话。
- `agent.command.run` —— 执行已声明的 `aliyun` 命令；对应 `commands: ["aliyun"]`。
- `agent.command.spawn` —— 执行 `aliyun configure --mode OAuth ...` 浏览器授权流程。
- `shell.openExternal` —— 作为兜底在系统浏览器中打开授权链接。
- `storage.read` / `storage.write` —— 在插件 storage 中读写非敏感会话元数据与 DMS 网关非密钥配置。
- `network.fetch` —— 调用 DMS Agent 数据网关 HTTP 接口；`network.allowedHosts` 仅限 `*.proxy.dms.aliyuncs.com`。
- `secrets.read` / `secrets.write` —— 把 DMS Agent 数据网关的 AccessToken 存入宿主加密密钥库，绝不写入插件 storage、日志、通知或错误文案。

插件本身不申请文件系统权限。
