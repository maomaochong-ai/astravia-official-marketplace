# Billion Context UI 设计规范

> 修改 `src/features/**`、`src/shared/components/**`、`src/style.css` 前必读。
> 单一事实源：宿主主题 token + `src/style.css` 中 `.bc-root` 的语义变量。
> 本插件有四个界面：工作区概览（workspace view）、完整面板（`dashboard` 工作区视图，从概览或 turn 卡打开）、
> 能力详情页状态条（ability detail slot）、对话底部 turn 卡（turn card）。四者共用同一套 token、组件、间距与图标。

---

## 0. 触发场景

- 修改 `src/features/workspace/**`、`src/features/dashboard/**`、`src/features/service/**`、`src/features/activity/**`、
  `src/features/providers/**`、`src/features/conversation/**`、`src/shared/**`、`src/style.css`
- 修改任何含 `className=` 的 TSX
- 修改代理配置与对话可见性（`compress.visibilityMarkers`、turn card）

---

## 1. 总则

### 1.1 跟随宿主，不自造主题

插件运行在 Astravia Desktop 中，颜色、字体、圆角、明暗、主题（default / mono / sand / forest 等）
全部由宿主决定。插件只消费宿主语义 token：`--background`、`--foreground`、`--card`、`--popover`、
`--primary`、`--primary-foreground`、`--muted-foreground`、`--destructive`、`--border`、`--radius`、`--font-*`。

- 中性层级用 `light-dark(color-mix(card, foreground))` 从宿主 token 派生，不写任何 hex。
- 主色/状态色直接引用宿主 token（`--primary`、`--destructive`）或语义色白名单。
- 不维护独立明暗色板；切主题时所有界面自动跟随。

### 1.2 视图作用域

所有界面根节点带 `.bc-root`，令牌定义在 `.bc-root` 下，由宿主 `@scope ([data-astravia-plugin-root="astravia-billion-context"])` 隔离。
Tailwind 只导入 `theme` + `utilities`，**不导入 preflight**，避免污染宿主。

### 1.3 对话界面的边界（重要）

宿主对话里的 `📦 [ACP] Compressed …` 是 billion-context 代理以 assistant 文本流注入的可见性标记，
宿主不解析它、也没有消息级渲染槽。插件能做到且只做两件事：

1. 在生成的代理配置中写 `compress.visibilityMarkers: false`，让代理不再把原始标记文本注入对话；
2. 注册 `turn card`（`registerTurnCard`，作用域 `conversation` / `project`），在消息列表底部用一张
   卡片呈现压缩状态、累计节省与净节省 / 请求次数 / 缓存命中三个事实胶囊，作为对话里的唯一压缩界面。
   卡片铺满宿主底部容器内容宽度（不自己加 `px-*` 或 `max-w-*`），左右边缘与对话消息列对齐。

不要在文档、文案或 UI 里承诺「重绘了那条文本」——原始标记已不存在。

---

## 2. 颜色令牌

定义在 `src/style.css` 的 `.bc-root`，全部派生自宿主 token：

| 用途 | 令牌 | 来源 |
| --- | --- | --- |
| 画布底 | `--bc-canvas` | `var(--background)` |
| 纸面（面板卡片） | `--bc-surface` | `var(--card)` |
| 抬升卡片 / KPI 瓦片 | `--bc-raised` | 浅 `color-mix(card 95%, foreground 5%)`；暗 `color-mix(card 92%, foreground 8%)` |
| 内嵌槽 / 状态胶囊 / 输入轨 | `--bc-inset` | 浅 `color-mix(card 90%, foreground 10%)`；暗 `color-mix(card 85%, foreground 15%)` |
| 深槽 / 进度轨道 | `--bc-well` | 浅 `color-mix(card 86%, foreground 14%)`；暗 `color-mix(card 78%, foreground 22%)` |
| 浮层 | `--bc-popover` | 浅 `var(--popover)`；暗 `var(--bc-raised)` |
| 悬停水痕 | `--bc-wash` | `color-mix(foreground 6%, transparent)` |
| 主文字 / 弱文字 | `--bc-ink` / `--bc-ink-faint` | `var(--foreground)` / `var(--muted-foreground)` |
| 细线 | `--bc-line-soft` | `color-mix(border 58%, transparent)` |
| 主强调色 | `--bc-accent` | `var(--primary)` |
| 强调底 | `--bc-accent-soft` | `color-mix(primary 12%, card)` |
| 圆角 | `--bc-radius-panel` / `--bc-radius-control` / `--bc-radius-tile` | `10px` / `6px` / `4px` |
| 阴影 | `--bc-shadow-pop` | `var(--shadow-xl)`（仅弹层） |

### 2.1 严禁

- `backdrop-filter` / 毛玻璃 / 大面积渐变。
- 硬编码 hex 主色；需要新颜色先在此表登记。
- 卡片/按钮使用 `shadow-*` 工具类或 `border` 装饰；层级靠底色台阶。
- 装饰性 `ring-2`、`border-2`、`rounded-3xl`、任意像素圆角。
- 字号小于 `11px`（`text-[10px]`、`text-[10.5px]` 违例）。

### 2.2 语义色白名单

| 语义 | 文字 | 底 |
| --- | --- | --- |
| 运行/成功 | `text-emerald-600 dark:text-emerald-400` | `bg-emerald-500/12` |
| 警告/直连 | `text-amber-600 dark:text-amber-400` | `bg-amber-500/12` |
| 失败/错误 | `text-red-600 dark:text-red-400` 或 `text-destructive` | `bg-red-500/10` |

主色底文字一律 `text-primary-foreground`，不写 `text-white`。

### 2.3 业务 class（`src/style.css` 的 `@layer utilities`，声明带 `!important`）

| class | 作用 |
| --- | --- |
| `.bc-root` | 根作用域与全部语义变量 |
| `.bc-panel` | 纸面面板：`--bc-surface` 底 + `10px` 圆角 + `--bc-line-soft` 细线 |
| `.bc-tile` | 抬升瓦片：`--bc-raised` 底 + `10px` 圆角 |
| `.bc-inset` | 内嵌槽：`--bc-inset` 底 + `6px` 圆角 |
| `.bc-stripes` | 会话条中已压缩部分的斜纹填充 |
| `.bc-focus` | 统一 `:focus-visible` 1px 强调色轮廓 |
| `.bc-link` | 行内链接：强调色 + hover 下划线 |

---

## 3. 层次与卡片

- 纯底色分层，无投影：`canvas` → `surface`（面板 `.bc-panel`）→ `raised`（瓦片 `.bc-tile` / 统计块）→ `inset`（胶囊、内嵌槽）→ `well`（进度轨道）。
- 同阶不嵌套：`--bc-inset` 内不再放 inset 底色控件；面板用 `--bc-surface`，内部瓦片用 `--bc-raised`，瓦片内控件用 `--bc-inset`。
- 一屏一个焦点：概览活动统计与完整面板顶部摘要里「已节省 Token」是唯一的强调位置（强调色大数字），其余数字退后一档。完整面板顶部的三枚事实胶囊（净节省 / 压缩次数 / 平均每次）放右侧，宽度固定 `sm:w-[430px]`，不放大会截断数值。
- 唯一阴影：弹层/toast 才用 `--bc-shadow-pop`。

---

## 4. 圆角

| 元素 | 圆角 |
| --- | --- |
| 面板 / 卡片 / 对话 turn 卡 | 10px（`rounded-xl` → `--bc-radius-panel`） |
| 按钮 / 瓦片内小控件 / 会话条目 | 6px（`rounded-lg` / `rounded-md`） |
| 图标底块 / 徽章色块 | 4px（`rounded`） |
| 开关 / 状态胶囊 / 进度条 | `rounded-full` |

---

## 5. 间距与密度

- 页面容器：`max-w-5xl mx-auto px-6 py-8 space-y-6`；面板内 `p-5`；瓦片 `p-3.5`。
- 列表行：`px-3 py-3`，行间 `space-y-1`，hover 用 `--bc-wash`。
- 间距阶梯：4 / 8 / 12 / 16 / 20 / 24px，主节奏 8px。
- 响应式：宽屏 `lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]` 左右分栏，窄屏堆叠；网格用 `minmax(0,1fr)` 防溢出。

---

## 6. 字体与字号

- 跟随宿主 `--font-sans` / `--font-mono`，不引入第三套字体。
- 页面标题 15px / 600；分区标题 14px / 600；正文 12.5px / 400；辅助 11–12px；数字用 `tabular-nums`（KPI 可用 `font-semibold`）。
- 最小字号 11px；KPI 主数字 26px / 700，次数字 20px / 600。

---

## 7. 图标

- 全部使用 Solar 线性图标（`@iconify/tailwind4` + `@iconify-json/solar`，`icon-[solar--*-linear]`），
  集中封装在 `src/shared/components/icon.tsx` 的 `Icon` 组件，业务组件不写裸 class。
- 尺寸：按钮内 14px，列表/标题前 16px，空态/区块图标 20px。
- 图标只作语义提示，不放装饰性插画；同屏同类图标风格一致。

---

## 8. 组件与交互纪律

- 按钮统一使用 `src/shared/components/button.tsx`：`primary | secondary | ghost`，`icon` 为方形图标按钮；
  同屏只允许一个 `primary`。图标按钮必须带 `aria-label` 与 `title`。
- 开关统一使用 `src/shared/components/toggle.tsx`（`role="switch"`）。
- 列表行 hover 必须换一档底色或水痕，不改变尺寸；disabled 用 `opacity-50` + `cursor-not-allowed`。
- 所有交互控件有 `:focus-visible` 轮廓（`.bc-focus`）。
- 对话 turn 卡：`.bc-panel` 横条（图标块 + 标题行与右对齐「打开」按钮 + 摘要行 + 事实胶囊行）；不属于压缩状态时返回 `null`，不占位。

---

## 9. 状态与错误

- 服务状态用 `StatusDot`（good / warning / bad / idle，过渡态为旋转器）+ 文字，不只靠颜色。
- 服务失败、加载失败、切换失败一律用 `role="alert"` + 错误文案（语义色白名单）。
- 空状态用内嵌槽 `.bc-inset` + 一句说明 + 引导，不画假数据。

---

## 10. 提交前检查

- [ ] 无 `#` 硬编码主色；语义色带 dark 变体
- [ ] 无 `shadow-*` / `border` 卡片；层级来自底色台阶
- [ ] 圆角只用 10/6/4px 或 `rounded-full`
- [ ] 字号 ≥ 11px；数字 `tabular-nums`
- [ ] 图标全部从 `Icon`（Solar）取
- [ ] 界面根节点带 `.bc-root`
- [ ] `compress.visibilityMarkers: false` 生效；turn card 仅在压缩进行中显示
- [ ] `npm run check`、`npm test`、`node scripts/marketplace.mjs check` 通过

---

## 11. 变更记录

- v1（2026-12-21）：首版。确立宿主 token 派生体系、纯底色层级、Solar 图标封装、对话可见性策略（关闭原始标记 + turn card）。
- v2（2026-12-21）：「打开完整面板」改为插件内 `dashboard` 工作区视图（`sidebar: false`，不改浏览器外开上游页面）：页头返回概览 / 刷新与时间、摘要焦点块、8 项统计瓦片、按协议分布 + 服务信息、全部对话列表（含上下文双段进度条与压缩细节）。turn card 铺满对话列并补充事实胶囊。
