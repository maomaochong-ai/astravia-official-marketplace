# Reply Enhancement — 开发说明

最新一轮回复下方的一行：估算的生成速度（tok/s）与本轮来源，点开是详情面板。

本目录来自 `vetta-official-marketplace` 的同名插件，**不是逐字移植**：上游依赖宿主侧
`useGenerationMetrics`（插件 API `2.12`）上报真实 token 与 250ms 采样，而本产品宿主
（SDK `0.3.13`、装机包 `0.6.29`）没有这套 API。所以读数改成从会话事件推导，
所有推定值带 `estimated: true`，界面上以 `≈` 呈现。

## 硬约束（改之前先读）

- **不许编数字。** 没有宿主上报就是没有；`call.usage` 恒为 `null`，UI 在那一块写明
  「当前宿主不返回 token 明细」。把估算值伪装成精确值比不显示更糟。
- **token 由字符折算。** `CHARS_PER_TOKEN = 4`，只有 `message-updated` 的 delta 长度可用。
- **生成时间靠采样。** 事件不带耗时，`sampleGenerationMetrics` 在生成相位内累加两帧之间的时长；
  工具执行与等首字不计入分母。改采样节奏会直接改「本轮平均」。
- **模型调用次数是推断。** 首次出字记 1 次，此后每次 `tool-call-end` 之后再出字记为新的一次。
  事件流里没有 provider 的真实调用边界。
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
