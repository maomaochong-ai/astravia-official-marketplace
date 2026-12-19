# 爆款选题 UI 设计规范

> 本文是修改 `src/features/**`、`src/shared/components/**`、`src/style.css`、`workspace-header.tsx` 等任何 UI 代码前必读的规范。
> 单一事实源：宿主主题 token + `src/style.css` 中 `.vt-root` 的语义变量。
> 工作区视图（workspace view）与活动栏 tab（activity tab）共用同一套组件、同一套 token、同一套间距，不允许各自维护一套配色或布局。

---

## 0. 触发场景

修改或新增以下任意内容前，先读完本文：

- `src/features/workbench/components/**/*.tsx`
- `src/shared/components/**/*.tsx`
- `src/style.css`
- `src/features/workbench/components/workspace-header.tsx`
- 任何包含 `className=` 的 React 文件

---

## 1. 设计体系总则

### 1.1 跟随宿主，而不是自造主题

插件运行在 Astravia Desktop 中，颜色、圆角、字体、阴影、明暗、主题（default / mono / sand / forest / bee / mint / parchment 等）全部由宿主决定：

- 宿主在根节点写 `[data-theme]`、`[data-mode="dark|light"]` 和语义 CSS 变量。
- 插件不得维护独立的蓝色主色、独立明暗公式或 `light-dark(...)` 自造色板。
- 插件样式只消费宿主语义 token：`--background`、`--foreground`、`--card`、`--popover`、`--primary`、`--primary-foreground`、`--secondary`、`--muted`、`--muted-foreground`、`--accent`、`--accent-foreground`、`--destructive`、`--border`、`--input`、`--ring`、`--chart-1..5`、`--radius`、`--shadow-*`。
- 宿主切换主题/明暗时，插件不需要重新计算颜色：所有 class 与 `--vt-*` 变量直接引用宿主 token，自动跟随变化。

### 1.2 复用宿主 UI 包

- 按钮：`src/shared/components/button.tsx` 基于 `@astravia-org/ui` 的 `Button` 包装，保留插件语义 `data-variant="primary|secondary|ghost|soft|dark"`，视觉颜色由 `.vt-root` 下的语义规则覆盖到宿主 token。
- 输入框：`TextInput` 基于 `@astravia-org/ui` 的 `Input`，再用 `.vt-field` 统一内嵌槽皮肤。
- class 合并优先使用 `cn`（来自 `@astravia-org/ui`）。
- 禁止在插件中复制宿主已实现的按钮/输入框/弹层基础样式；组件库缺少的东西在 `src/shared/components/` 建包装，而不是分叉一套独立皮肤。

### 1.3 两种视图作用域

| 视图 | 顶部栏 | 外边距 | 说明 |
| --- | --- | --- | --- |
| 工作区视图 `vt-workspace-view` | 通过 `ui.setWorkspaceViewHeader` 注册进宿主页头（组件挂载 effect 注册、卸载归还；左插槽在宿主侧栏伸缩按钮之后，右插槽在窗口控件之前） | 主体 `4px 8px 8px`；宿主侧栏在位时左 `8px` | 宿主根 `[data-sidebar-visible="true"]` 是权威信号；所有按钮/输入必须 `no-drag` |
| 活动栏 tab `vt-compact` | 插件内联 `vt-masthead` | 顶栏左右 `8px`；主体左右/底 `8px` | 与工作区共用 `WorkbenchTopbar`、相同 Logo（24px）、相同标题字号（13px） |

禁止把工作区视图的规则泄漏到活动栏，也禁止在活动栏单独改配色；两者只允许在「顶部栏挂载位置」与「外边距作用域」上有差异。

---

## 2. 颜色令牌

### 2.1 唯一合法来源

定义在 `src/style.css` 的 `.vt-root`，全部从宿主 token 派生：

| 用途 | 令牌 | 来源 |
| --- | --- | --- |
| 工作区画布 | `--vt-canvas` | `var(--background)` |
| 主纸面 / 面板 | `--vt-surface` | `var(--card)` |
| 抬起的卡片 / 侧栏 | `--vt-raised` | `color-mix(card 94%, foreground 6%)` |
| 内嵌槽 / 输入框 | `--vt-inset` | `color-mix(card 88%, background)` |
| 侧栏底槽 / 标签槽 | `--vt-well` | `color-mix(card 92%, background)` |
| 悬停水痕 | `--vt-wash` / `--vt-wash-strong` | `foreground` 6% / 10% |
| 主文字 / 次文字 / 弱文字 | `--vt-ink` / `--vt-ink-soft` / `--vt-ink-faint` | `foreground` / mix / `muted-foreground` |
| 细线 / 必要线 / 强调线 | `--vt-line-soft` / `--vt-line` / `--vt-line-strong` | 由 `--border` 派生 |
| 主强调色 | `--vt-accent` / `--vt-accent-strong` / `--vt-accent-ink` | `var(--primary)` |
| 强调底色 | `--vt-accent-soft` | `color-mix(primary 12%, card)` |
| 装饰辅助色 | `--vt-accent-warm` / `--vt-accent-pink` / `--vt-accent-violet` | `chart-1` / `chart-5` / `chart-2` |
| 阴影 | `--vt-shadow-raise` / `--vt-shadow-pop` / `--vt-shadow-sheet` | `shadow-sm` / `shadow-lg` / `shadow-md` |

Tailwind 语义类直接使用宿主映射：`bg-background`、`bg-card`、`bg-primary`、`text-primary`、`text-primary-foreground`、`bg-primary/10`、`text-foreground`、`text-muted-foreground`、`bg-muted/xx`、`border-border`、`border-primary`、`ring-ring/xx`、`accent-[var(--primary)]`。

### 2.2 严禁

- 任何 `backdrop-filter` / `backdrop-blur` / 毛玻璃。
- 自创主色 hex（如 `#1638ff`、`#2f55ff`、`#8fa2ff`、`#eef1ff`、`#161d45`）；新增颜色必须先加语义令牌并写进本节表格。
- 使用 `light-dark()` 自定义配色；明暗与主题切换交给宿主 token。
- 平台品牌色用于大面积背景：平台色只用于平台图标/平台名（`platform-icon.tsx`、`intro-hero` 平台徽章）。
- 用户生成的图文画布内容色、模板预览示意色、平台图标品牌色例外；它们属于内容，不是界面主题。

### 2.3 语义色白名单

| 语义 | 写法 |
| --- | --- |
| 成功/运行 | `emerald-500/12`、`text-emerald-600 dark:text-emerald-400` |
| 警告/收藏 | `amber-500/15`、`text-amber-700 dark:text-amber-400` |
| 错误 | `red-500/10` + `red-500/30` + `text-red-600 dark:text-red-400` 或 `destructive` |

---

## 3. 卡片、层次与阴影

- **无边框小圆角**：卡片默认无边框，靠 `--vt-raised` 底色 + `--vt-shadow-raise` 分层；`bg-card` 容器统一无边框。
- **五级明度**：`canvas` → `inset` → `surface` → `raised` → `well`，全部来自宿主 token 的混色，不写死明度。
- **弹层 / 弹窗**：使用 `--vt-shadow-pop` 或宿主 `shadow-lg/2xl`，Portal 挂到 `document.body` 时必须保留 `[data-astravia-plugin-root]` 外层 + `.vt-root` 内层的双层结构，保证 `@scope` 业务样式生效。
- **禁止**：`border-2/4`、装饰性 `ring-2`、`rounded-3xl`、大面积 `gradient`、`hover:border-*`/`hover:ring-*` 自定义阴影。主按钮纯色。
- **输入框**：`.vt-field` 使用 `--vt-inset` 底、透明边；hover 显示 `--vt-line`，focus 使用 `--vt-accent` 边 + `ring-ring/20`。

### 阴影表

| 场景 | 取值 |
| --- | --- |
| 普通卡片 / 侧栏 | `--vt-shadow-raise` |
| 弹层 / 弹窗 | `--vt-shadow-pop` |
| 主纸面 | `--vt-shadow-sheet` |

---

## 4. 圆角

| 元素 | 圆角 |
| --- | --- |
| 主纸面 `.vt-sheet` | `8px`（`--vt-radius-sheet`） |
| 普通卡片 / 面板 / 侧栏 / 弹层 | `8px`（`--vt-radius-panel`） |
| 输入框 / 按钮 / 小控件 | `6px`（`--vt-radius-control`） |
| 小徽章 / 小图标容器 | `4px`（`--vt-radius-tile`） |
| chip / 胶囊按钮 / 开关 | `999px` |
| 根容器 / 宿主面板四角 | 不设置圆角 |

Tailwind 的 `rounded-3xl/2xl/xl` 在 `.vt-root` 内统一落到 `8px`，`rounded-lg/md` 落到 `6px`，`rounded` 落到 `4px`。

---

## 5. 间距与密度

| 容器 | 间距 |
| --- | --- |
| 工作台主体 `.vt-workbench-body`（工作区 & 活动栏统一） | `padding: 4px 8px 8px 8px`，`gap: 6px` |
| 工作区视图 + 宿主侧栏在位 | 左内边距 `8px`（与活动栏一致） |
| 活动栏紧凑顶栏 `.vt-compact .vt-masthead` | 左右 `8px` |
| 工作区宿主页头品牌 | 宿主页头 12px 左内边距；侧栏在位时 `margin-left:-4px` 视觉对齐 8px |
| 标准卡片 | `p-4` 或 `px-3.5 py-3` |
| 紧凑列表项 | `px-3 py-2` |
| 侧栏卡片 | `px-4 py-4`，底部槽 `px-4 py-3` |
| 弹层菜单项 | `px-2.5 py-1.5` |

间距阶梯：`4 / 8 / 12 / 16 / 20 / 24px`；默认主节奏是 **8px**。自适应网格用 `grid-cols-[repeat(auto-fit,minmax(min(100%,Npx),1fr))]` 或 `flex flex-wrap`。侧栏宽度 272px 默认，可拖拽 232–440px。

---

## 6. 字体与字号

| 用途 | 字号 / 字重 |
| --- | --- |
| 顶栏标题 | 13px / 700（副标题 11px / 400 `--vt-ink-faint`） |
| 页面标题 | 20–22px / 800 |
| 分区标题 | 14–15px / 700 |
| 正文 | 12.5–13px / 400 |
| 辅助说明 | 11–12px / 400 `muted-foreground` |
| 数字/KPI | 等宽或 700，使用 `font-mono` 时仅用于编号/数值 |

字体族跟随宿主 `--font-sans` / `--font-mono` 回退链，不引入第三套字体。

---

## 7. 图标与 Logo

- 顶栏 Logo：`24px`（`size-6`），圆角 `5px`，与右侧操作图标比例协调，四周保留 8px 外边距体系。
- 顶栏操作图标：16px（`size-4`），按钮高度 28px。
- 彩色 Solar 图标仅用于语义动作；错误/成功/警告使用语义色白名单。
- 弹窗图标固定在标题左侧，20px（`size-5`）；关闭按钮用标准 icon button。
- 图标不得贴边：顶栏、卡片、弹窗统一使用 8px 边距体系。

---

## 8. 布局与响应式

- 工作区视图：
  - 顶栏通过 `WorkspaceHeaderBridge` 在组件挂载时 `setWorkspaceViewHeader` 注册，卸载时传 `null` 撤销；禁止在 `activate` 一次性注册。
  - 左插槽（`WorkspaceHeaderBrand`）由宿主排在侧栏伸缩按钮之后；宿主侧栏展开/收起/窄屏时自动腾出或填补槽位。
  - 右插槽（`WorkspaceHeaderActions`）位于窗口控件之前。
  - 插槽根节点与内部按钮/输入必须带 `no-drag`（`-webkit-app-region: no-drag`），否则文字/按钮会被窗口拖拽吃掉点击。
- 活动栏 tab：
  - 内联 `WorkbenchTopbar`，`initiallyVisible: false`，只入池不上栏。
  - `containerWidth` 不小于 620 才显示按钮文字；更窄时 icon-only，操作区可横向滚动。
- 弹层：
  - 历史记录/模型设置浮层：Portal 到 body，按触发按钮 `getBoundingClientRect()` 计算 fixed 位置，自动夹在视口内、超过剩余高度时内部滚动；窗口 resize 关闭。
  - 教程/模板规范/素材预览/封面预览：Portal 到 body，`z-index: 2147000000`，容器保留插件作用域。
- 视口 `< 700px` 时教程流程改为 2 列，避免文字在小弹窗里溢出。

---

## 9. 组件使用纪律

- `Button`：统一使用 `src/shared/components/button.tsx`；不允许直接写裸 `<button>` 来实现主要操作（纯文本链接式按钮除外）。
- `TextInput` / `TextArea` / `SelectInput` / `Switch` / `Field`：统一从 `shared/components/field.tsx` 使用。
- 弹窗：统一 `role="dialog" aria-modal="true"`，Portal + 作用域包装；关闭按钮带 `aria-label`。
- 图标按钮必须有 `title` 与 `aria-label`。
- 禁止：`ui.tsx` / `utils.tsx` 这类职责混杂的容器文件；组件按 feature/shared 目录归类，一个文件一个主组件。

---

## 10. 状态与错误处理

- 外部输入与持久化数据在领域层校验；UI 不假设可选字段存在。
- 异步操作显式展示 loading / error / 成功 toast；失败不得伪造成功结果。
- 不隐藏或吞掉关键错误；调试日志只在开发阶段保留。

---

## 11. 提交前 Checklist

- [ ] 没有新增 `#` 硬编码界面主色；颜色来自宿主 token 或白名单语义色
- [ ] 没有 `light-dark()` 自造色板；切 dark/light 与主题后颜色自动跟随
- [ ] 按钮/输入框复用 `@astravia-org/ui` 或 `shared/components` 包装
- [ ] 工作区视图与活动栏 tab 使用同一套顶栏组件与 8px 间距体系
- [ ] 工作区页头插槽组件挂载时注册、卸载时归还；所有按钮/输入 `no-drag`
- [ ] 所有 Portal 弹窗保留 `[data-astravia-plugin-root]` + `.vt-root` 双层结构
- [ ] 窄宽度（活动栏最小宽度）下弹层不溢出、不贴底、文字不溢出容器
- [ ] 宿主侧栏展开/收起时工作区间距正确；活动栏左右边距一致
- [ ] 圆角符合 8/6/4px 体系；没有 `rounded-3xl`/大圆角
- [ ] `npm run check`、`npm test`、`node scripts/marketplace.mjs check` 与构建通过

---

## 12. 已知例外

- `src/domain/carousel.ts` 中的图文画布预设配色是用户内容的主题模板，不属于界面主题。
- `src/features/workbench/components/template-cover.tsx` 的模板示意色与 `platform-icon.tsx` 的平台品牌色属于内容/品牌标识。
- 导出 HTML（`src/reference/generic-template-html.generated.ts`）里的配色是交付模板自身设计，不随宿主主题切换。
