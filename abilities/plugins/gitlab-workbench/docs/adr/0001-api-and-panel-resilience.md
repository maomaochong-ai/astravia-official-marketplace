# ADR 0001：GitLab API 通道与工作区面板容错修复

- 状态：已接受
- 日期：2026-12-23
- 版本：0.28.3

## 背景

用户反馈工作区里合并请求 / Issue 点击后出现 API 错误、详情区空白，操作按钮与菜单也有多处点不开或没有反应。对照 GitLab REST 文档（`/projects/:id/issues`、`/issues/:iid/notes`、`/merge_requests/:iid` 及其 `diffs` / `changes` / `discussions` / `approvals`、`notes` / `approve` / `merge` / `state_event` / `add_labels` / `remove_labels`、`pipelines` / `jobs` 的 `retry` / `cancel`）核对端点本身，写操作路径与文档一致；问题出在传输通道、错误传播与几处界面状态接线。

本机 `glab 1.135.0` 与本地 HTTP mock 实测确认：

1. `glab api --hostname 127.0.0.1:8123` 直接报 `error parsing --hostname: invalid hostname.`，带端口的自建实例在 `--hostname` 通道上全部失败；`GITLAB_HOST=host:port glab api ...` 可用。
2. `apiWithHeaders` 直接调用 `exec(argsFor(...))`，绕过了 `invoke()` 里的 302 跨域名重试与 token 复用；所有列表 / 校验请求因此在一个发生过域名迁移的实例上全部失败。
3. 收件箱 / 看板 / 仓库三处列表吞掉错误并返回空数组，用户只看到空白，看不到真实原因；`itemFromGlobal` 丢了 kind，看板的 Issue 被当成 MR 请求，必然 404；看板加载把每个实例的结果都算到 `hosts[0]` 上。
4. 活动栏 / 对话卡片写入 store 的 `loginHost`、`focusProject`、`focusItem`、`settingsRequested` 没有被工作台页消费，按钮看起来点了没反应。
5. 下拉菜单绝对定位在可滚动容器内被裁剪；预览浮层固定按 MR 拉取，`openPreview` 没有调用入口。

## 决策

1. **统一 API 命令出口**：`apiWithHeaders` 与 `graphql` 改走 `execWithRedirect`（与 `api`/`apiRaw` 同一套 302 重试、`GITLAB_TOKEN` 复用）；带端口的 host 不传 `--hostname`，改由 `GITLAB_HOST` 环境变量指定。
2. **错误不再伪装**：`fetchIssue` 主请求、`fetchIssueNotes`、`fetchMergeRequestDiffs` 的 `/diffs` 返回数组即视为有效（空数组合法），网络 / 权限错误向上抛出；详情栏、预览弹窗、项目面板（`Promise.allSettled` + 错误横幅）展示真实错误，项目面板的统计缓存只在全部成功时写入；`refresh()` 无可用实例时保留网络 / API 错误，不再一律报成「glab 未安装」。
3. **条目身份与实例隔离**：`itemFromGlobal(host, row, kind)` 显式携带 kind 与 `:mr:` / `:issue:` key；看板用 `allSettled` 按索引用各自 host 组装并汇总失败。
4. **接线完整**：工作台页消费 store 的登录、聚焦项目、聚焦条目、设置请求；条目行增加右键菜单（预览、在 GitLab 打开）与 `onPreview` 贯通收件箱 / 看板 / 仓库 / 项目面板；全局 `ProjectPreviewHost` 支持 Issue 与 MR 两种预览。
5. **浮层不被裁剪**：`SelectMenu` 列表改为在自身所在流内展开，设置对话框、筛选浮层等带 `overflow-y-auto` 的容器不会再裁掉菜单；移除筛选工具栏的毛玻璃类。

## 影响

- `apiWithHeaders` 与 `graphql` 现在会触发一次额外 302 请求并在成功后缓存别名，与既有写操作行为一致。
- 详情区在接口失败时显示错误而不是空描述；部分实例失败时看板仍显示其他实例的结果并提示失败原因。
- 新增 `src/test/review-regressions.test.ts` 覆盖端口 host、header 请求 302、Issue 读取与缺失报错、全局条目 kind/key；`fake-glab.ts` 补齐单条 Issue 端点与 `GITLAB_HOST` 解析。

## 0.28.4 补充：列表失败时不再静默消失

用户反馈活动栏与工作区视图的 PR / Issue 条目在下方没有出现。复查两条列表链路后确认：

1. 工作区视图只处理 `not-installed / not-authenticated / token-invalid / command-disabled`，`connection.kind === "error"` 落到普通分支；没有快照时永远停在骨架屏，有旧空快照时显示为空收件箱，`snapshot.failures` 从未渲染。
2. 工作台停止展示上次缓存时没有区分「刷新失败」，用户看不到 `glab` 的真实报错（例如网络 / VPN 下的 `EOF`）与重试入口。
3. 活动栏 `ProjectPanel` 在 `projectRef` 抛出非硬错误（网络 / 403 等）时跳过 `Promise.allSettled`，`overview` 保持 `null`，渲染条件 `!shownOverview && error ? null` 把整个条目列表连同 `RepoPanel` 一起隐藏。
4. `projectRef` 在路径查询遇到非硬错误且搜索失败时直接抛出，即使调用方可以退回编码路径继续请求。

决策：

- `WorkbenchView` 增加连接错误态（真实错误文本 + 重试 + 设置）与缓存提示横幅；`snapshot.failures` 始终以警示条呈现。
- `ProjectPanel` 始终渲染 `repo.items` / `RepoPanel`；概览请求失败仅显示带重试的错误横幅，不再隐藏列表；`projectRef` 失败时退回 `encodeURIComponent(path)`。
- `GlabClient.projectRef` 只在硬错误（登录 / 权限 / CLI / 限流）时抛出，网络类错误退回编码路径，让列表请求本身报告真实原因。
- 回归测试覆盖：无快照报错态、缓存保留并标注刷新失败、概览局部失败仍显示列表；`fake-glab.ts` 增加 `failWhen(path, host)` 注入。

## 0.28.5 补充：活动栏的 PR / Issue 入口不再跳外部浏览器

对照 GitLab 官方 REST 文档与实际 `glab 1.135.0` 请求后确认列表接口参数（`state=opened`、`scope=all`、`order_by=updated_at`、`sort=desc`、`per_page`、`page`，以及 URL 编码的 `projects/:id`）全部合法，请求路径与查询串正确，问题不在接口参数。真正的断层在活动栏统计卡：「打开的 MR / 打开的 Issue / 待你处理」三格点击后调用 `openExternal` 打开 GitLab 网页（宿主未授予 `shell.openExternal` 时直接静默失败），下方列表不会切换类型。另外类型切换只藏在筛选浮层里，切换期间旧列表也没有清空。

决策：

- 统计卡的 MR / Issue / 待你处理三格改为切换下方列表（`kind` / `state=opened` / `assignee=me`），并滚动到事项列表；星标 / 派生 / 成员仍打开 GitLab。当前生效的格子带 `aria-pressed` 与选中环。
- `RepoToolbar` 把「合并请求 / Issue」类型页签与状态页签并排常驻展示，筛选浮层只保留负责人 / 标签 / 排序，不再重复类型与状态。
- `RepoPanel` 切换筛选时先清空旧行再显示骨架，避免「点了 Issue 还看到 MR」。
- 回归测试：`panel-style.test.tsx` 覆盖统计卡切换回调与激活态；`ui.test.tsx` 覆盖点击「打开的 Issue」列出 Issue、再点类型页签切回 MR，且整个过程不调用 `openExternal`。

## 0.28.6 补充：逐个 API 调用审计与分页/兜底修复

对 `domain/` 下全部 GitLab 调用与三个 UI 直接调用点逐一审查，并用真实 `glab 1.135.0` 对本地 TLS mock 验证了 GET / POST / PUT / DELETE 的请求行、请求体（PUT/POST 为 JSON body、DELETE 无 body）与 401 输出流。发现的缺陷与修复：

1. **分页只看正文长度**：`apiAll` 原先按 `chunk.length < per_page` 停止；服务端把单页上限压到 100 以下时只拿第一页。改为优先跟 `X-Next-Page`，缺失时才退回长度判断；`count` 改为读 `X-Total`（1 个条目的页面不再被当成总数）。
2. **只取第一页的端点**：MR `/diffs`（100 文件后丢失）、MR `/discussions`（50 条后丢失）、Issue `/notes`（100 条后丢失）、Pipeline `/jobs`、Commit `/diff`、Repository `/tree`、`/branches`、Labels 全部改为 `apiAll` 翻页取全。
3. **兜底吞掉真实错误**：`/diffs` 只在 404 时回退 `/changes`；commit `/diff` 只在 404/403 时回退 `raw.files`；blob 读取只在 404/403 时回退路径式读取；`listLabels` / `listBranches` 不再内部吞错；`apiAll` 首屏不是数组时直接报错而不是返回空列表。
4. **重复请求**：`GlabClient.projectRef` 增加同 key 并发合并，详情页的详情 / 改动 / 讨论 / 流水线只解析一次项目 id；`DetailPane` 与 `ItemPreviewDialog` 不再额外请求一份原始 MR（`head_pipeline` 已在 `fetchMergeRequestDetail` 中带回）。
5. **全局 Issue 列表**：GitLab.com 实例级 `/issues?scope=all` 按官方文档会 400，`listGlobal` 提前抛出明确错误；自建实例不受影响。
6. **错误分类**：`glab` 的 HTTP 错误同时查看 stderr 与 stdout，避免只写 stdout 的 401/404 被归为普通失败；`graphql` 显式带 `--method POST`。

验证：新增 `src/test/api-pagination.test.ts`（14 项），`fake-glab.ts` 支持 `pageCap` 模拟服务端单页上限、`-i` 分页响应、issue notes / discussions / tree / branches fixture；`npm run check`、`npm test`（31 文件 237 项）通过。

## 0.28.7 补充：登录校验先读 `/user`，不再把匿名空项目列表误报为已登录

用户在工作区输入自建实例地址后，界面显示「已登录 · 可见 0 个项目」，同时页面又提示「实例没有应答」。用真实 `glab 1.135.0` 对 `git.woliuai.com` 复现：

- 未登录时 `glab api "projects" -i --hostname git.woliuai.com --method GET -f membership=true -f per_page=1 -f simple=true` 仍以退出码 0 返回 `HTTP/1.1 200 OK`、`X-Total: 0`、正文 `[]`（该实例允许匿名读取公开项目列表）。
- 同一实例上 `glab api user` 与 `glab api todos -f state=pending` 都返回 401。`glab auth status --hostname git.woliuai.com` 也报告未登录。

旧实现只用 `/projects?membership=true` 的 200 判定登录成功，于是把未登录当成「已登录 · 0 个项目」；随后刷新收件箱请求 `/todos` 得到 401，失败被记成 `not-authenticated` 并由界面显示成「实例没有应答」。

决策：

- `GlabClient.verifyAccess` 先请求 `GET /user`（必须带有效登录态才会 200），确认账号身份后才统计 `/projects` 数量；`/user` 的 401 / `invalid_token` 等错误按既有分类返回，不再被 `readUsername()` 的静默 catch 吞掉。`readUsername()` 仍保留给详情栏显示，不参与登录判定。
- `fake-glab.ts` 新增 `/user` 路由与 `apiAuthenticated` 覆盖位，可复现「`auth status` 说没登录、但 API 凭据有效」与「未登录仍返回 200 空项目列表」两种实例。
- 回归测试：`verify-access.test.ts` 覆盖匿名 200 空列表被判为 `not-authenticated` 且不会继续请求 `/projects`；`access-verification.test.ts` 的 `/user` 与 `/projects` 分别应答；`npm test` 31 文件 238 项通过。

## 0.28.8 补充：活动栏与工作区别名识别、状态化操作与界面排版

实测用户存储（Observed）：`settings.instances` 已是最新登录域名，但 `recentProjects` / `projectPaths` / `lastLoginHost` 仍留着旧域名；活动栏统计卡默认把「打开的 MR」当作选中态显示边框；PR/Issue 操作菜单只根据列表快照的 `state` 判断，且没有「撤销批准」，合并也不判断草稿 / 冲突；列表「加载更多」使用不存在的 `common.loading` 文案键，渲染出原始 key。

决策：

- **配置自愈**：`healSettings` 只保留当前 `instances` 下的最近项目、本地映射与 `lastLoginHost`；同一项目路径在域名与 `IP:端口` 两种地址下按当前实例顺序去重；同一本地文件夹只保留一条映射。`saveSettings` 在写入前先自愈。
- **克隆扫描**：`scanCodeRoots` 先清理旧实例映射；对 remote 仍指向旧域名 / 内网地址的克隆，用项目路径在当前实例 `projectRef` 核验后挂到当前登录域名下，并按文件夹 / 路径去重；设置页点击扫描前先保存文本框里的根目录。
- **工作区 / 活动栏过滤**：工作区只展示配置实例下的收件箱条目、失败提示、仓库候选与默认目标，并清理已选中的旧实例仓库；旧缓存条目不再出现在「需要我」里。
- **状态化操作**：详情面板用重新拉取的 MR / Issue 状态覆盖快照状态；打开状态且有权限时提供「批准 / 撤销批准 / 合并 / 关闭」，已合并 / 已关闭只保留对应可用动作；草稿、冲突、检查中或未满足合并条件时合并菜单禁用并给出原因（`write.mergeDisabled.*`）。未提供审批接口的实例不显示撤销批准。
- **文案键**：「加载更多」加载态改用已存在的 `project.loading`。
- **界面排版**：工作区改为圆角容器 + 统一留白层级，PR/Issue 标题 13.5px、元信息 11.5px、正文 13px/1.7 并启用 `text-wrap: pretty`；`glw-scroll` 仅作用工作区 / 活动栏滚动容器（细滚动条、稳定槽位）；统计卡去掉常驻边框，仅在选中且筛选仍匹配时显示轻微主色底；筛选 / 下拉 / 页签统一为无边框圆角控件。
- **回归测试**：`detail-pane.test.tsx` 覆盖打开态批准、已批准后的撤销批准、已合并隐藏合并/批准、草稿合并禁用且不发请求；`settings-heal.test.ts` 覆盖域名切换清理与域名/IP:端口去重；`workbench.test.ts` 覆盖旧域名克隆扫描迁移到新域名；`workbench-view.test.tsx` 覆盖旧实例缓存条目不展示；`fake-glab.ts` 增加 `approvals` fixture。
