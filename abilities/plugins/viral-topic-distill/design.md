# 爆款选题工作台（viral-topic-distill）设计体系

本文件位于插件根目录，是插件 UI 的设计基线。整体参考 **mahua-writing-team** 的纸面工作台布局与卡片设计：
**不使用任何毛玻璃 / backdrop-filter**；左侧透明窄栏 + 右侧一张圆角纸面；卡片为无边框、小圆角、轻投影。

## 1. 布局（参考 mahua StudioShell）

- **报头** `.vt-masthead`：高 48px、透明底，不放卡片背景和底边线；左侧 Logo + 标题 + 说明，右侧图标统一使用 Solar Bold Duotone 彩色图标 + 透明扁平按钮（hover 水痕底），含「使用教程」入口弹窗；原侧栏底部的数据说明移入该弹窗。
- **工作区** `.vt-workbench-body`：底色为 `--vt-canvas`，横向为「窄栏 + 纸面」，间距 8px，左右/底部留 8–12px 托底；窄屏时纵向排列。
- **左侧窄栏**：默认宽度 272px（可拖动 10px 分隔条在 232–440px 间调整并记忆到 localStorage），无横向滚动条；`SidebarForm` 自身是 `--vt-raised` 纸卡（圆角 12px + 抬起投影），文字与标签自动换行不遮挡，底部操作区为 `--vt-well` 内嵌槽；栏外透明。
- **右侧主区** `.vt-sheet`：`--vt-surface` 圆角纸面（圆角 14px + 1px 投影），内容区统一 `px-6 py-5`，滚动只发生在纸面内部。
- **面板四角**：`.vt-root` 根容器不设置圆角，插件宿主面板四角保持默认。

## 2. 纸面层级令牌（全部从宿主 token 派生）

| 令牌 | 语义 |
| --- | --- |
| `--vt-canvas` | 最底层画布沟底（工作区背景） |
| `--vt-inset` | 输入框、内嵌槽 |
| `--vt-surface` | 主纸面（右侧 sheet） |
| `--vt-raised` | 抬起的卡片（bg-card、侧栏、弹层） |
| `--vt-well` | 侧栏底部/按压槽 |
| `--vt-wash` / `--vt-wash-strong` | 悬停水痕（前景 5% / 9%） |
| `--vt-ink` / `--vt-ink-soft` / `--vt-ink-faint` | 三级墨色 |
| `--vt-line-soft` / `--vt-line` / `--vt-line-strong` | 三级线条（默认几乎不出现） |
| `--vt-accent` / `--vt-accent-strong` / `--vt-accent-soft` / `--vt-accent-ink` | 蓝色主强调色 |
| `--vt-accent-warm` / `--vt-accent-pink` / `--vt-accent-violet` | 取自 Popost Logo 的珊瑚橙 / 品红 / 紫辅助色（主按钮渐变、进度条、卡片色调） |
| `--vt-shadow-raise` / `--vt-shadow-pop` / `--vt-shadow-sheet` | 1px 抬起 / 浮层 / 弹窗投影 |

圆角：tile 6px、control 9px、panel 12px、sheet 14px、pill 999px。
所有取值使用 `light-dark()` 按宿主 `color-scheme` 自动切换，不写死米黄或纯白纸色。

## 3. 组件规范

### 3.1 卡片与线条
- `bg-card` 容器（非表单控件）：无边框、`--vt-raised` 底、12px 圆角、`--vt-shadow-raise`；禁止玻璃模糊、禁止大圆角、禁止生硬描边。
- 模板卡 hover：`--vt-shadow-pop` + 上移 1px。
- 不使用横贯顶栏/侧栏/标签栏/列表行的硬分割线；分组靠间距、`--vt-well` 槽底与卡片实现。必须保留的线统一使用 `--vt-line-soft`。
- 折叠记录（`details`）使用 `--vt-inset` 无投影底。

### 3.2 按钮（`src/shared/components/button.tsx`）
- `primary`：`--vt-accent-strong` 实底 + 白字 + 轻投影（不做渐变、不做毛玻璃）。
- `secondary`：`--vt-raised` 底 + 细线 + 抬起投影。
- `ghost`：透明底，hover 用 `--vt-wash`。
- `soft`：`--vt-accent-soft` 底 + `--vt-accent-ink` 字。
- 报头右侧导航按钮（`.vt-masthead-actions`）：透明扁平按钮，hover water wash；激活项用 `--vt-accent-soft`。
- 模版库操作按钮使用 `.vt-pill` 胶囊圆角（延续既有需求），其余按钮圆角 9px。

### 3.3 表单（`src/shared/components/field.tsx`）
- 输入框 `.vt-field`：`--vt-inset` 内嵌底、透明边、9px 圆角；hover 显示 `--vt-line`；focus 用强调色边 + 2px 光圈。
- 胶囊开关 `Switch`：轨道 40×22、圆角 999px；开启品牌强调蓝，关闭 `bg-muted/60`；滑块 16px 白点；使用 `role="switch"` / `aria-checked` / `aria-label`；不使用可见 checkbox/radio。
- 侧栏 TikTok 时间与开关在同一行底对齐，开关行 `h-8`，文案不换行。

### 3.4 标签页
- 无下划线的淡底圆角分段：外层 `bg-muted/30` + 内边距 4px；选中项 `bg-card` 抬起纸片 + 轻投影；不画底线。

### 3.5 平台徽章与图标
- `PlatformIcon` 覆盖 YouTube / TikTok / Reddit / X / 小红书 / 抖音 / B 站 / 微信视频号。
- 首页平台徽章自动换行，不使用横向滚动条。
- 平台色仅用于图标与平台名：YouTube `#ff0033`、TikTok `#00c2c7`、Reddit `#ff4500`、小红书 `#ff2442`、抖音 `#e5197e`、B 站 `#00a1d6`、视频号 `#fa8c16`。

### 3.6 图文画布与编辑器
- 画布保留自身配色与内联样式；编辑器顶栏沿用扁平透明/纸面风格，不用毛玻璃。
- 胶片栏底部纯图标单行操作条，宽度不足时收纳进「三个粗圆点」菜单。
- 选中整页显示品牌蓝轮廓与 AI 修改面板；点击元素为局部选择。

### 3.7 图像与结果
- `SmartImage`：本地占位封面立即显示 → 真实图加载后无缝替换。
- 结果卡片（图片/视频）按原始比例展示，不强制裁切竖屏；说明文字两行截断。
- 封面缩略图点击打开全屏预览遮罩（纯色深遮罩，不用模糊玻璃），Esc / 点遮罩关闭。

## 4. 排版与间距

- 字体：`Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`。
- 正文 12–13.5px，行高 1.5–1.6；标题 14–18px，字重 700–800；主纸面内边距 `px-6 py-5`。
- 间距阶梯：4 / 8 / 12 / 16 / 20 / 24px；数字指标使用 `font-mono`。

## 5. 动效与可访问性

- 交互过渡 120–180ms；卡片 hover 上移 1px；进度流光 `vt-flow`。
- 支持 `prefers-reduced-motion: reduce`。
- 焦点可见：1px `--vt-line-strong` outline；灯箱 `role="dialog" aria-modal="true"`；纯图标按钮/菜单/开关带可读标签。

## 6. 实现约束

- 所有样式限定在 `.vt-root` 作用域内，写入 `src/style.css`；不污染宿主，不设置 `.vt-root` 圆角。
- 禁止引入 `backdrop-filter` / 毛玻璃类样式。
- 不使用 Tailwind `@container`（宿主 `@scope` 下失效）；自适应使用 ResizeObserver、内联 Grid/Flex、`repeat(auto-fit, minmax(...))`。
- 新界面必须处理空态、加载态、错误态与重试，带真实进度（`FlowProgress`），并提供 UI 入口。
- 修改后执行：`npm run check`、`npm test`；发版前同步版本并跑仓库 `node scripts/marketplace.mjs check`、`build`、`node --test tests/*.test.mjs`。
