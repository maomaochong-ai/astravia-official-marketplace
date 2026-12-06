# GitLab Workbench

GitLab 侧的「待办 + 一件交给 AI」，由 `gh-workbench` 派生。设计与取舍见
[ADR 0001](../../../docs/adr/gitlab-workbench/adr-0001-port-gh-workbench-on-glab.md)。

**没有登记进能力市场**，也没有发布。下面的「现在的进度」决定什么时候才该登记。

## 现在的进度

| 层 | 状态 |
| --- | --- |
| 传输层 `domain/glab-client.ts` | ✅ `glab api`（REST + GraphQL）、`--hostname` 多实例、翻页、错误分类、`glab auth status`、`repo clone`、git 辅助 |
| 实例与路径 `domain/instance.ts` | ✅ host 归一化（含端口语义）、多段命名空间、远端解析、缓存键、`/projects/:id` 编码 |
| 假 GitLab `test/fake-glab.ts` | ✅ 按真实 REST 形状返回：分页、`state`/`scope`/`source_branch` 过滤、404、可注入失败 |
| 收件箱（`/todos`）、MR 列表与详情、流水线、写操作 | ⬜ |
| 工作台页、活动面板、交接、`gitlab_inbox` 工具 | ⬜ |

`activate()` 目前只建立客户端并自检一次登录状态，不注册任何贡献点：一个点开是空的面板比
没有面板更糟。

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
