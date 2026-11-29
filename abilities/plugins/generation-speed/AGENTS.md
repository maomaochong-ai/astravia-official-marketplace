# Reply Enhancement — 开发说明

最新一轮回复下方的一行：生成速度（tok/s）与本轮来源，点开是详情面板。

本目录来自 `vetta-official-marketplace` 的同名插件。上游读宿主侧 `useGenerationMetrics`
（插件 API `2.12`），本产品没有这套插件 API——但**数据在**：宿主自己的会话事件流
（`window.astravia.session.subscribe`）里有 `usage.update`（真实 input/output/cacheRead/cacheWrite）、
`model.request.started`（turnId + modelCallIndex）、`conversation.turn.*`、`tool.end`。
`src/domain/session-feed.ts` 直接订阅这条流，所以数字与上游一致；估算只做兼容后备。

## 硬约束（改之前先读）

- **数字分两档，不许混。** 拿到 `usage.update` 就是真实值，`estimated: false`、界面不带 `≈`；
  拿不到才用字符折算（`CHARS_PER_TOKEN = 4`），并且必须标 `≈`。编一个看起来精确的 token 数
  比不显示更糟。
- **token 估算只在没有真实用量时使用。** 有 `usage.update` 时输出 token 用宿主报的数，
  字符折算只用于流式中的实时速度（`recentTokensPerSecond`）。
- **生成时间靠采样。** 事件不带耗时，`sampleGenerationMetrics` 在生成相位内累加两帧之间的时长；
  工具执行与等首字不计入分母。改采样节奏会直接改「本轮平均」。
- **模型调用次数优先用宿主的 `modelCallIndex`**；只有 SDK 事件时才退化为「首次出字 1 次 +
  每次工具后续写」。
- **三条来源的优先级是 `usage` > `delta` > `rendered-reply`。** `state.source` 就是这条闸门：
  切到 delta 时会把按整段正文算过的估算清零，否则两套估算会叠加。
- **`turn-start` 不是必需前提。** 0.1.0 把它当硬前置，结果宿主不发这个事件时每帧 delta 都被
  丢掉，卡片永远返回 null（“装了看不到那一行”）。现在 `ensureTurn()` 在第一帧 delta 或
  第一个工具事件时补开一轮；改事件处理时不得重新引入这个前置。
- **`initiallyVisible` 之类的标签规则不适用于这里**：本插件只注册 `ui.slot.turn-card`，
  不注册活动面板标签，所以不涉及仓里的「只入池不上栏」约定。

## 结构

| 路径 | 职责 |
| --- | --- |
| `src/index.tsx` | 装配：注册 turn card，把会话事件灌给两个 store |
| `src/domain/generation-metrics.ts` | 纯 reducer：事件 + 时钟 → 快照 |
| `src/domain/generation-metrics-store.ts` | 模块级 store，只在有轮次时开 250ms 时钟 |
| `src/features/turn-summary/` | HUD 行、速度历史 hook |
| `src/features/speed-details/` | 对话框的「速度」页 |
| `src/features/turn-sources/` | 来源行、来源列表、favicon 解析 |
| `src/features/hud-details/` | 对话框外壳（用宿主 `@astravia-org/ui`） |

文件名表达职责；`components/` 下除 `index.tsx` 外的 UI 文件一个文件一件事。

## 测试要点

- `src/test/generation-metrics.test.ts`：给定事件序列断言读数（相位、估算 token、首字延迟、
  工具时间不计入平均、换会话清零）。这是本插件唯一真正需要推理的部分。
- `src/test/detail-showcase.test.ts`：**演示对话气泡不许被圆角容器裁切**。宿主的
  `ability-showcase-chat-over-canvas` 是 `h-44` + `overflow-hidden` 的舞台，气泡 `line-clamp-2`；
  正文换行成两段就会被切掉半句。测试钉住单行长度（提问 ≤48 字符、回复 ≤64 字符）。
- `src/test/reply-hud-card.test.tsx`：mock 本地 hook 而不是 SDK —— 读数不是宿主给的。

## 命令

```bash
npm install
npm run check     # tsc --noEmit
npm run test      # vitest
npm run build     # vite build → release/*.astraviapkg（CI 产出正式包）
```
