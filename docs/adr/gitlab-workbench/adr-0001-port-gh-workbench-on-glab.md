# ADR 0001：GitLab 工作台从 gh-workbench 派生，传输层走 `glab`

- **状态：** 提议
- **日期：** 2026-12-06
- **背景：** `abilities/plugins/gh-workbench` 0.0.6（94 个源文件 / 8,617 行，实测）；宿主 0.6.41
- **关联：** 能力市场条目 `gh-workbench`；插件工程规范 `docs/plugin-project-structure.md`

## 现状

`gh-workbench` 把 GitHub 做成「待办 + 一键交给 AI」：侧栏一个工作台页、活动面板一个仓库页、
一个 `github_inbox` Agent 工具，全部凭用户自己的 `gh` 登录读数据，插件不存 token。

GitLab 侧要的是同一件事。本 ADR 回答两个问题：**要不要克隆别人的仓库来改**，以及
**GitLab 的接口差异落在哪几层**。

## 调研：能不能克隆一个现成的来改造

按「是否已经是某个宿主的插件」和「GitLab 接口层是否可摘出来」两条标准筛了 6 个公开项目：

| 项目 | 许可 | 形态 | 对本次的价值 | 结论 |
| --- | --- | --- | --- | --- |
| [lunnlew/dsh-gitlab-workbench](https://github.com/lunnlew/dsh-gitlab-workbench) | MIT | DeepSeek Harness 插件，Node 半边持 token + 浏览器半边渲染；多自建实例、REST v4、流水线为主 | **接口层可读**：REST v4 客户端、实例/凭据模型、状态词表、**自带 mock GitLab 服务**（`test/mock-gitlab.js`） | 参考，不克隆 |
| [samanhappy/dsh-workbench](https://github.com/samanhappy/dsh-workbench) | MIT | DSH 插件，完全由本机已登录的 CLI 驱动；含 GitLab MR/Issue | **证明 `glab` 路线可行**，功能面与我们要做的重合度最高 | 参考，不克隆 |
| [lucianodiisouza/gitlab-desktop](https://github.com/lucianodiisouza/gitlab-desktop) | — | Electron + React + TS，GitLab Desktop 克隆 | 独立应用：IPC 层、窗口管理、更新器全是我们不要的 | 否 |
| [AzaWoodyy/WorkBridge](https://github.com/AzaWoodyy/WorkBridge) | MIT | Electron + React + TS，macOS 本地优先收件箱 | 同样是完整应用；SQLite 与多源（ClickUp/Rocket.Chat）耦合 | 否 |
| [tisrop/MergeBeacon](https://github.com/tisrop/MergeBeacon) | Apache-2.0 | Tauri 2 + Vue 3 + Rust | 技术栈不兼容（Rust/Vue），且 Apache-2.0 与本仓 MIT 授权组合要额外处理 | 否 |
| [GitWorkbench/workbench](https://github.com/GitWorkbench/workbench) | — | 多平台 PR 提供方（含自建 GitLab，每实例一个 PAT） | 只是 PR 提交器，没有待办/MR 详情 | 否 |

**结论（Observed）**：没有可以直接克隆成 Astravia 插件的仓库。两个 DSH 插件最有价值，但它们
的宿主桥、模块加载、样式注入与本仓完全不同；把它们改成 Astravia 插件，等于保留 10% 的接口层、
重写 90% 的宿主对接。而 `gh-workbench` 那 90% 是现成的、被测过的、踩过坑的（macOS git 阻断、
探测缓存过期、dialog 出 CSS scope）。**方向反过来：以 `gh-workbench` 为基线，只重写接口层。**

## 决定

**新建 `abilities/plugins/gitlab-workbench`，从 `gh-workbench` 派生；传输层用 `glab` CLI，
不存 token；不改动 `gh-workbench` 本身。**

2026-12-06 确认的三项范围：

1. **数据通道：`glab` CLI。** 凭据留在 CLI 配置里，插件存储不落明文 token；代价是用户要装
   `glab` 并 `glab auth login --hostname <host>`。
2. **实例：多实例。** `gitlab.com` 与自建主机可同时配置、切换；所有缓存键与请求都带 host 前缀。
3. **第一版范围：待办 + MR，且流水线做到可用。** 除 MR 的 CI 红/绿外，还要 stage 时间线、
   job 列表、失败 job 日志尾部、重试与取消（端点见下表）。

理由：

1. **宿主对接全部复用。** 工作台页（`ui.slot.workspace-view`）、活动面板（`ui.slot.activity-tab`）、
   全局预览弹层（`ui.slot.global`）、交接会话（`agent.session.write`）、Markdown、写操作确认框、
   设置持久化——与 GitHub 无关，逐文件照搬。
2. **存量坑不再踩一遍。** 0.0.4→0.0.6 修的三件事（macOS 上 git 被宿主拦、`.git/config` 回退、
   探测结论过期重查）全部与平台有关而非与 GitHub 有关，派生即继承。
3. **`glab` 与 `gh` 同构。** 官方 CLI、用户自己登录、按实例记 host、`glab api` 能打 REST v4
   与 GraphQL，语义与 `gh api graphql` 对得上；「插件不持有 token」这条安全性质原样成立。
4. **两个插件互不影响。** 同一台机器上有人只用 GitHub，有人只用 GitLab；派生而非改造成双后端，
   避免一个仓库里两套接口互相污染，也避免把 `gh-workbench` 的发布节奏绑死。

## 术语

- **实例（instance）**：一个 GitLab 部署，`https://gitlab.com` 或自建主机名。所有数据按实例隔离。
- **项目路径（project path）**：`group/subgroup/project`，GitLab 的仓库标识（对应 `owner/name`）。
  注意 GitLab 允许两层以上命名空间，整除式解析不能沿用 GitHub 的「只切一刀」。
- **MR（merge request）**：GitLab 的 PR，标识用项目内 `iid`（不是全局 `id`）。
- **收件箱（inbox）**：GitLab 原生 To-Do 列表，`GET /todos?state=pending`。

## 接口映射（已核实）

| gh-workbench 能力 | GitHub 实现 | GitLab 对应 | 证据 |
| --- | --- | --- | --- |
| 待办收件箱 | 单个 GraphQL 查询（review / mine / mentions / assigned / board） | `GET /todos?state=pending`；评论提及、指派、评审请求都在这份原生列表里 | GitLab To-Do API 文档（Observed） |
| 指派给我 | `assigned:@me` | `GET /merge_requests?scope=assigned_to_me&state=opened` | MR API 文档列出 `scope=assigned_to_me`（Observed） |
| 等我评审 | `review-requested:@me` | `GET /merge_requests?scope=reviews_for_me` | 同上（Observed） |
| 我创建的 | `author:@me` | `scope=created_by_me`（默认值） | 同上（Observed） |
| 仓库列表 / 搜索 | `search(query:…)` 全局 | `GET /projects?search=`、`GET /groups/:id/projects`；MR 搜索用 `search=` + `in=title` | MR API 文档（Observed）；跨实例全局搜索不可依赖（Inferred，见下） |
| 仓库统计 | `stargazerCount` / `forkCount` / `openIssues` / `latestRelease` | `GET /projects/:id`（`star_count`、`forks_count`、`open_issues_count`、`default_branch`、`last_activity_at`）；**MR 计数**用 GraphQL `mergeRequests.count` | 项目字段（Observed）；计数走 GraphQL 是为绕开 REST 的 `X-Total` 头 |
| 分支的 PR | `branchPr(head:)` | `GET /merge_requests?source_branch=<b>&state=opened` | MR API（Observed） |
| CI 状态 | `statusCheckRollup` | `GET /merge_requests/:iid/pipelines` → `GET /pipelines/:id/jobs` | 语义差异，见「三个硬差异」 |
| 评审意见 | `reviews` | `GET /merge_requests/:iid/discussions` + `/approvals` | 同上 |
| 变更文件 | `files` | `GET /merge_requests/:iid/diffs` | — |
| 写操作 | `gh api graphql` mutation | `glab api -X PUT/POST projects/:id/merge_requests/:iid/…` | `glab api` 文档：默认 GET/POST，`--method` 覆盖（Observed） |
| 克隆 | `gh repo clone` | `glab repo clone <path> --hostname <host>` | `glab` CLI 文档 |

### 流水线（第一版就做深）

| 能力 | GitLab 端点 |
| --- | --- |
| 分支 / 提交的流水线列表 | `GET /projects/:id/pipelines?ref=<branch>` |
| 流水线详情（stage 与状态） | `GET /projects/:id/pipelines/:pipeline_id` |
| 流水线下的 job | `GET /projects/:id/pipelines/:pipeline_id/jobs` |
| 单个 job | `GET /projects/:id/jobs/:job_id` |
| 失败 job 的日志尾部 | `GET /projects/:id/jobs/:job_id/trace`（**纯文本，不是 JSON**） |
| 重试 / 取消流水线 | `POST /projects/:id/pipelines/:pipeline_id/retry` 与 `/cancel` |
| 重试 / 取消 job | `POST /projects/:id/jobs/:job_id/retry` 与 `/cancel` |

两个实现上的钩子：`trace` 返回文本，`GlabClient.api()` 不能直接用（要一条纯文本通道）；
重试与取消是写操作，必须走 `gh-workbench` 已有的「先展示具体命令、用户确认再执行」流程，
不能因为「只是重一条流水线」就绕开。

`glab api` 已核实的用法（来自官方 `docs.gitlab.com/cli/api`）：`--hostname` 指定实例、
`--paginate` 翻页、`-f`/`-F` 传参、`graphql` 端点直连 GraphQL。

## 三个硬差异与对策

1. **没有 `statusCheckRollup`。** GitHub 把一条 MR 的 CI 压成一个状态；GitLab 是
   「MR → 最新 pipeline → stage → job」三层。**对策**：`local-branch` 与 `checks-list` 改成
   pipeline 视图——顶行给 pipeline 总状态与「哪一段红了」，展开看 job 名与失败摘要；
   交接提示词里写 pipeline URL 与首个失败 job，而不是「failing checks 列表」。
2. **审批分档。** 免费档能调的是「批准 / 取消批准 / 重置 / 查批准状态」四个端点，
   其余（审批规则 `approval_rules`）都是 Premium 及以上（Observed，来自 approvals API 文档的
   「All other endpoints require Premium or Ultimate」）。**对策**：能力探测——拿得到规则就展示
   「还需 N 个批准」，拿不到就只说「已批准 / 未批准」。这条必须在 UI 上区分，否则 Free 用户
   会以为功能坏了。
3. **搜索范围。** GitHub 的 `search` 是实例级；GitLab 的全局搜索在自建 Free 上常常没开
   （管理员开关 `elasticsearch` / 高级搜索）。**对策**：把「范围（scope）」的语义从
   `owner` / `owner/name` 改成 **`group` / `group/project`**，所有列表都按 group/project 取，
   并提供一个「跨组搜索」开关，在 401/403 时降级为「只能在组内搜」并说明原因。

## 模块改造清单

派生后按「改什么」分三档。下面规模是实测（`src` 下 `.ts`/`.tsx`，不含 `node_modules`）：

| 目录 | 文件 | 行 | 提到 GitHub 的文件 |
| --- | --- | --- | --- |
| `domain/` | 16 | 1,944 | 14 |
| `features/` | 44 | 3,863 | 33 |
| `shared/` | 23 | 747 | 8 |
| `tools/` | 1 | 84 | 1 |
| `test/` | 10 | 1,979 | 8 |
| **合计** | **94** | **8,617** | **64** |

「提到」是上界：`features/` 里大多数命中只是文案或 `GitHub` 这个词（`repo.notRepo.body`、空态图标），
真正要改逻辑的是 `domain/` 那 16 个文件。

**A. 原样复制（28 个文件 / 975 行）** — 一处都不提 GitHub：
`shared/components/*`（`octicon`、`empty-state`、`markdown-*` 等）、`shared/formatters/*`、
`shared/state/{platform,use-store-state,plugin-scope,workbench-deps}.ts`、
`features/handoff/{components,hooks}`、`features/current-repo/{components,hooks}`、
`features/current-repo/services/{repo-probe-cache,repo-tab-presence}.ts`（`.git/config` 回退同样是 GitLab 的救星）。

**B. 重写接口层（`domain/` 16 个中的 14 个）** — 全部 GitLab 语义都在这一层：
`gh-client.ts` → `glab-client.ts`（`glab api`、`-F` 传参、`--hostname`、错误分类）；
`github-queries.ts` → `gitlab-queries.ts`（REST 路径 + GraphQL 计数）；
`github-types.ts` → `gitlab-types.ts`（MR / pipeline / todo 形状）；
`{inbox,repo-items,repo-search,item-detail,write-actions,local-branch}.ts` 逐个换端点；
`repo-locator.ts` 里的 `parseGithubRemote` 换成支持任意 host + 多段命名空间；
`tools/github-inbox.ts` → `gitlab-inbox.ts`。

**C. 新增** — `domain/instance.ts`（实例列表、当前实例、host → 凭据归属）与设置页的实例表单。

**D. 测试** — `fake-github.ts`（262 行）必须换成 `fake-gitlab.ts`（REST 路由 + 分页 + 429），
它是整轮改造里最值得先写的东西：没有它，14 个接口文件的改动无法验证。
参考实现 `dsh-gitlab-workbench/test/mock-gitlab.js`（MIT）可直接借结构。

**复用比例（实测 8,617 行）**：11% 可原样搬（975 行）；66% 要改（其中 22%/1,944 行是 `domain/` 接口层真正重写，
其余多为文案、命名与端点调用）；23% 是测试资产（需按 GitLab 重做）。
换句话说：**UI 与宿主对接那 3,863 行基本留着，工作集中在 `domain/` 的 1,944 行里。**

## 不做什么

- **不做 GitHub + GitLab 双后端插件。** 两套接口塞进一个工程会让 `domain/` 变成条件分支的泥潭，
  也让两个插件的发布互相牵制。
- **不从第三个插件里搬 UI。** `gh-workbench` 的观感已经和宿主一致，换一套没有收益。
- **不存 token。** 凭据只留在 `glab` 自己的配置里；缺 `glab` 时提示安装，不在插件存储里落明文。
- **不在 Free 版上假装有审批规则。** 拿不到就是拿不到，UI 里说清楚。
- **不把「git 探测」推倒重来。** 0.0.6 的 `.git/config` 回退与结论过期机制与平台相关，
  GitLab 版直接继承。

## 代价

- 两份约 8,600 行的插件长期并存，同名组件（`branch-card`、`item-row`…）会在两个目录里各有一份。
  可接受：它们改的是不同接口，真正的共性（Markdown、弹层、交接）不共享也不会漂移太快。
- GitLab 的 API 表面比 GitHub 宽（同一件事 REST 有多种过滤组合），`domain/` 的方言层需要测试兜住，
  否则「某个 scope 忘了传」会静默返回全量。
- 多实例支持是 GitLab 特有的复杂度（自建 + gitlab.com 并存），设置页要能切实例，
  这意味着所有缓存键都要带 host 前缀。

## 落地顺序

1. **`fake-gitlab.ts` + `glab-client.ts`**：先有可测的传输层，端点按需加。**✅ 已交付**：
   `test/fake-glab.ts`（分页 / `scope` / `state` / `source_branch` / 404 / 可注入失败）、
   `domain/glab-client.ts`（REST + GraphQL + 多实例 + 错误分类）、
   `domain/instance.ts`（host 与多段路径），32 个用例全绿。
2. **实例设置与探测**：`glab auth status --hostname`、`git remote -v` / `.git/config` 得到 host + 项目路径，
   活动面板先跑通「当前项目 → 项目统计」。**探测层已交付**（`domain/project-locator.ts` +
   `ProjectProbeCache`），剩下的实例设置页与面板界面待做。
3. **收件箱**：`/todos` 一条链路打通，工作台页第一栏可用。**取数与分组已交付**
   （`domain/inbox.ts` / `inbox-queries.ts`），工作台页未做。
4. **MR 详情、pipeline、写操作**：逐条替换 `domain/*`，每替换一个补一组 `fake-gitlab` 用例。
5. **交接与 Agent 工具**：`gitlab_inbox`，提示词里的「PR / checks / review」换成 GitLab 词表。
6. **打包发布**：`gitlab-workbench` 0.1.0，`minAppVersion` 与 `gh-workbench` 对齐（0.5.59）。

## 待核实（NOT RUN）

本机没有 `glab`（`glab not installed on this machine`），以下需要通过一次真实调用确认：

```bash
glab auth status --hostname gitlab.example.com      # 实例登录状态与默认 host
glab api --hostname gitlab.com "projects/:id/merge_requests?state=opened&per_page=1" -i | head -30
                                                    # -i 是否返回 X-Total 头（决定计数是否需要 GraphQL）
glab api graphql -f query='{ project(fullPath:"g/p"){ mergeRequests(state:opened){ count } } }'
                                                    # GraphQL count 在目标实例上是否可用
```

三条命令的结果决定两件事：MR 计数走 REST 头还是 GraphQL，以及 `--hostname` 是否在多实例下
必然需要传参（影响 `glab-client` 的签名）。
