# 插件激活成本与图标解析：一次实测清单

这份记录回答两个问题，都只写可复现的观测，不写推测：

1. 能力页里插件的图标为什么有时是「默认立方体」；
2. 哪些插件在宿主启动 / 每轮对话上真的花钱。

复现方式：仓库根执行下面的脚本即可重跑（脚本本身是临时的，结论见文末表格）。

## 一、图标：`plugin.json#icon` 的三条解析路径

宿主 `main/plugins/plugin-package.ts#resolvePluginIcon` 对 `plugin.json#icon` 只做一件事：

```text
isPluginPassthroughIconRef(icon) ? icon : toUrl(icon)
```

而 `isPluginPassthroughIconRef`（`packages/plugins/plugin-sdk/src/manifest.ts:491`）只放行
`http(s)://` 与 `namespace:name`（形如 `solar:bicycling-bold`）。于是：

| `plugin.json#icon` | 解析结果 | 能力页显示 |
| --- | --- | --- |
| `assets/icon.png` / `assets/icon.svg` | 包内文件 URL | 正常图片 |
| `https://…` | 原样 | 正常图片 |
| `solar:xxx` | 原样传字符串 | **只有进白名单才显示** |

`solar:xxx` 交给 `packages/theme-ui/src/skills/skill-icon.tsx#SkillTypeIcon` 处理，它查的是
一份 **30 项的硬编码白名单** `SOLAR_SKILL_ICON_CLASS`；不在表里的一律 `SkillDefaultIcon`
（默认立方体）。也就是说 **写任意 Solar 名字 ≠ 显示那个图标**。

另外能力页对「已安装插件」优先用 `installedPlugin.iconUrl`（= `plugin.json#icon` 的解析结果），
只有没装时才用市场条目 `ability.json#icon`。两者不一致时，市场卡片与已装页面会显示两个图标。

### 当时的问题与修法

| 插件 | 之前 | 结果 | 现在 |
| --- | --- | --- | --- |
| astravia-tihu | `solar:bicycling-bold` | 不在白名单 → 默认立方体 | `assets/icon.svg` |
| feishu | 无 `icon` | 无图标 → 类型默认图 | `assets/icon.png` |
| shimo-reader | 无 `icon` | 同上 | `assets/icon.png` |
| cli-proxy-api | `assets/nav-icon.png` | 与市场卡片（`assets/icon.png`）不一致 | `assets/icon.png` |
| web-element-picker | `assets/icon.svg` | 与市场卡片（`assets/icon.png`）不一致 | `assets/icon.png` |

## 二、激活成本：谁在启动时花钱

判定口径（全部静态可查，脚本按源码扫描）：

- 插件包体（`release/*.astraviapkg`）与 `dist/` 体积——每个插件都要被 Module Federation 取一次；
- 激活期的 `setInterval` / `fs.watch` / 子进程 / 服务拉起；
- `agent.skillPaths` 数量——技能正文按场景注入，直接算进每轮 token。

| 插件 | 观测到的成本 | 处理 |
| --- | --- | --- |
| dbx-pro | `activate()` 里 `ensureEngineStarted(ctx)`：拉起数据库引擎服务（包内三个平台二进制共 ~100 MB） | **未改**：面板与三个 Agent 工具都依赖它已就绪，宿主又没有「按需启动」的插件侧等价物；改动属于独立设计（见下） |
| video-downloader / xiaohongshu | `await ensureServiceStarted(context)`：激活被服务就绪阻塞 | **未改**：注释写明宿主在激活后立刻快照 Agent MCP 工具，改成就地返回会与那次快照抢跑 |
| cli-proxy-api / strix | `void ensureServiceStarted(...)` / `void runtime.ensureReady()` | 已经是非阻塞，无需改 |
| feishu | `window.setInterval` 只在登录流程进行时存在，卸载即清 | 正常 |
| astravia-generative-ui | Chart.js 走 `import()` 动态加载（`domain/sandbox/lib-loaders.ts`） | 已经是懒加载 |
| hanshuang-pojia | 装 26 个历史版本共 190 MB（宿主不回收旧版本）+ 1.6 MB 文档 gzip | 磁盘占用，不是运行时开销；旧版本回收属于宿主行为 |
| generation-speed | `observe()` 在宿主每次重渲染（每个 delta）都跑一遍 reducer 与字符串拼接 | **已改**：同一份消息数组重复传入时直接返回（`generation-metrics-store.ts`），并用测试钉住「20 次重复调用 0 次通知」 |

### 为什么 dbx 的引擎启动没有顺手改

要做对，得同时满足三件事，缺一个就会让「点了面板没反应」：

1. 面板挂载时再启动（`DatabaseWorkspace` 的 mount effect）；
2. 三个 Agent 工具在执行前各自确认引擎就绪——它们的 handler 现在直接走
   `getServices()`，没有「先启动」这一步；
3. 启动失败的通知改在第一次使用时出现，而不是激活时。

这属于一次独立改动（要动 `register-tools.ts` 的三个工厂与工作台入口），不适合混在图标修复里。
留作后续 issue 比夹带更安全。
