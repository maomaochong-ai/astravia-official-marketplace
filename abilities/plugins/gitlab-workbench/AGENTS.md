# GitLab Workbench

Astravia 桌面插件工程（插件 id：`gitlab-workbench`），由 `gh-workbench` 派生。

**本文件不讲规则，只告诉你去哪读。** 规则在手册里，手册随 SDK 升级。

## 先读这两份

1. `README.md` —— 现在的进度与「为什么这么设计」；没有进度表的改动等于没做完。
2. `../../..//docs/adr/gitlab-workbench/adr-0001-port-gh-workbench-on-glab.md` ——
   派生依据、接口映射表（GitHub → GitLab）、三个硬差异、落地顺序。

再按顺序读 SDK 手册（`npx astravia-plugin-cli docs` 给出绝对路径）：

| 顺序 | 文件 | 何时读 |
| --- | --- | --- |
| 1 | `README.md` | 总是先读：能力矩阵、信任模型、红线 |
| 2 | `getting-started.md` | 首次写代码、构建、安装调试 |
| 3 | `manifest.md` | 写/改 `plugin.json` |
| 4 | `permissions.md` | 选定权限列表之前 |
| 5 | 按扩展点选读 | `ui-slots.md` / `conversation-and-agent.md` / `styling-and-pitfalls.md` |

## 常用命令

```bash
npm run check     # tsc --noEmit
npm run test      # vitest
npm run build     # vite build
```

本目录的 `node_modules` 是指向 `../gh-workbench/node_modules` 的 junction（同一套依赖）。

## 改接口层之前

`domain/` 是唯一对 GitLab 方言负责的地方。改端点之前先用 `test/fake-glab.ts` 把真实的响应形状
写进测试——没有它，分页与 `scope` 过滤这类错误会一路静默到用户面前。

## 不做什么

- 不把 GitHub 与 GitLab 塞进同一个插件。
- 不在插件存储里落 token。
- 不在未完成面板之前登记到能力市场。
