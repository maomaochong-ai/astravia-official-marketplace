# GitLab Workbench

GitLab 侧的「待办 + 一件交给 AI」，由 `gh-workbench` 派生。设计与取舍见
[ADR 0001](../../../docs/adr/gitlab-workbench/adr-0001-port-gh-workbench-on-glab.md)。

**没有登记进能力市场**，也没有发布。下面的「现在的进度」决定什么时候才该登记。

## 现在的进度

| 层 | 状态 |
| --- | --- |
| 传输层 `domain/glab-client.ts` | ✅ `glab api`（REST + GraphQL）、`--hostname` 多实例、翻页、错误分类、`glab auth status`、`repo clone`、git 辅助 |
| 实例与路径 `domain/instance.ts` | ✅ host 归一化（含端口语义）、多段命名空间、远端解析、缓存键、`/projects/:id` 编码 |
| 项目定位 `domain/project-locator.ts` | ✅ `git remote -v` → `.git/config` 回退（向上查找 / worktree / 子模块）；未配实例时只认默认实例 |
| 探测缓存 `features/current-project/services/project-probe-cache.ts` | ✅ 结论过期（项目 5min / 非项目 20s / git 不可用 10s）+ 原地重探 + `recheck` |
| 收件箱 `domain/inbox.ts` / `inbox-queries.ts` | ✅ `/todos` 多实例并行、按动作分组、同一 MR 合并为一行 |
| 流水线类型与状态 `domain/gitlab-types.ts` | ✅ MR / pipeline / job 形状；`manual`/`skipped` 不画成绿色 |
| 假 GitLab `test/fake-glab.ts` | ✅ 分页、`state`/`scope`/`source_branch` 过滤、按实例失败、404、可注入失败 |
| 实例设置页、工作台页、活动面板、MR 详情、流水线界面 | ⬜ |
| 写操作、交接、`gitlab_inbox` 工具 | ⬜ |

`activate()` 现在只建立客户端、探测一次默认实例的登录状态，不注册任何贡献点：一个点开是空的面板比
没有面板更糟。所以本插件**仍未**登记进能力市场；`detail.json` / `detail.zh.json` / `ability.json`
是登记时用的草案，现在不参与发布。

## 为什么走 `glab` 而不是存 token

`gh-workbench` 的安全立场是「插件不持有凭据」：登录由 CLI 自己完成。GitLab 沿用这条——
`glab auth login --hostname <host>` 之后，插件只拼命令行。代价是用户要装 `glab`，收益是
插件存储里没有明文密钥，自建实例也能按 host 各自登录。

## 多实例

`glab` 不传 `--hostname` 时会按当前目录的 `git remote` 猜实例；猜错就会把 A 实例的响应读成
B 实例的数据。所以**每一次调用都显式带 `--hostname`**，缓存键也一律带 host 前缀
（`projectKey(host, path)`）。

端口的语义单独处理：`https://host:8443/…` 的 8443 是网站端口，属于实例标识；
`ssh://git@host:2222/…` 的 2222 是 SSH 端口，网站仍在 `https://host`——当标识会把一台服务器
裂成两个实例。

## 开发

```bash
npm install
npm run check    # tsc --noEmit
npm run test     # vitest
npm run build    # vite build（本阶段还没有可发布的面板，仅验证构建链）
```

依赖以 junction 指向 `gh-workbench/node_modules`（同一套依赖），正式构建由 CI 的 `npm ci` 完成。
