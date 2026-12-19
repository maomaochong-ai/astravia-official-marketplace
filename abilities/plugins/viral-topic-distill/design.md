# 爆款选题工作台 · 高端设计体系（Design System v2）

> 插件：`viral-topic-distill`（爆款选题工作台）  
> 定位：把多平台爆款素材沉淀为可执行选题、封面、可编辑图文与复刻视频的「内容作战工作台」。  
> 本文档是产品、设计、前端与后端（插件状态层）共同遵守的唯一视觉与交互契约。所有界面迭代先改文档中的决策，再落到 `src/style.css` 与组件。

---

## 1. 设计哲学

1. **编辑台，而不是仪表盘堆料**：界面像一张安静的编辑纸面，让内容（标题、数据、封面、脚本）成为绝对主角；容器退后，信息前置。
2. **纸面分层而非玻璃拟态**：不使用任何 `backdrop-filter` 或半透明毛玻璃。层级来自五级纸面明度差、1px 抬起投影与留白，而不是描边和模糊。
3. **无边框小圆角卡片**：卡片去掉描边，统一 `12px` 圆角（控件 9px、主纸面 14px、胶囊 999px）；阴影只表达「纸比纸高 1px」。
4. **克制的色彩，品牌的温度**：主色使用蓝色承载操作与数据；辅助色从 Popost 官方 Logo 渐变（珊瑚橙 `#FF7454` → 品红 `#FF2B83` → 紫 `#D900DE`）提取，用于主按钮渐变、进度流光、KPI 点缀与强调标签；平台色只表达平台身份。
5. **一屏之内有主次**：每张卡片只允许一个视觉焦点（标题或主操作）；次要说明降低对比度，不使用多余边框、分割线和装饰图标。
6. **真实状态**：加载、空态、错误、取消、重试全部可见可操作；进度必须来自真实任务（`FlowProgress`），禁止黑盒「生成中…」。

---

## 2. 布局系统（Shell）

```
┌──────────────────────────────────────────────────────────────────────┐
│ 透明报头 .vt-masthead（48px，无背景卡片、无底边线）                   │
│ [Logo] 标题 / 副标题                Solar 彩色导航 + 使用教程         │
├───────────────┬──┬───────────────────────────────────────────────────┤
│ 左侧窄栏       │⋮ │ 右侧主纸面 .vt-sheet                              │
│ 默认 272px     │拖 │ surface 底、14px 圆角、轻阴影                    │
│ 可拖拽 232–440 │拽 │ 内部独立滚动，内容区 px-6 py-5                    │
│ 透明底 + 纸卡  │  │                                                   │
└───────────────┴──┴───────────────────────────────────────────────────┘
   画布底色 --vt-canvas；外侧托底 2/12/12/8px；不改变根容器四角圆角
```

- **报头**：48px 高，透明底；左侧 Logo（32px）+「爆款选题工作台」+ 副标题；右侧导航按钮为透明扁平按钮，图标统一 Solar Bold Duotone 彩色图标（首页蓝、收藏琥珀、图文紫、历史青、模型珊瑚、教程绿、模板库品红），hover 为 5% 墨水水痕；不使用毛玻璃胶囊。
- **左侧窄栏**：`SidebarForm` 本身是一张 `--vt-raised` 纸卡（12px 圆角 + 抬起阴影），底部操作区为 `--vt-well` 内嵌槽；默认 272px，支持 10px 分隔条拖拽调宽（232–440px），宽度写入 `localStorage: vt-sidebar-width`；禁止横向滚动，标签/说明允许换行，任何宽度下不得遮挡输入内容。
- **右侧主纸面**：独立圆角纸面（14px），自带极淡的 Logo 粉/紫顶部光晕；滚动只发生在纸面内部，内容统一 `px-6 py-5`。
- **响应式**：容器 ≥860px 使用「窄栏 + 纸面」；<860px 改为上下堆叠（侧栏折叠卡 + 纸面），不出现页面级横向滚动。禁止使用 Tailwind `@container`（宿主 `@scope` 下失效）。
- **工作区页头**：工作区视图通过 `setWorkspaceViewHeader(id, { hideTitle: true })` 隐藏宿主默认标题，并在旧宿主上以仅视图挂载期间生效的 `<style>` 兜底隐藏整行，离开视图自动恢复。

---

## 3. 色彩系统

所有颜色由宿主语义变量通过 `light-dark()` 派生，自动适配亮/暗主题，不写死米黄或纯白。

### 3.1 纸面五级（从低到高）

| 令牌 | 亮色公式 | 暗色公式 | 用途 |
| --- | --- | --- | --- |
| `--vt-canvas` | `card 92% + fg 8%` | `background 86% + black 14%` | 工作区最底画布 |
| `--vt-inset` | `card 93% + fg 7%` | `background 78% + card 22%` | 输入框、内嵌槽、折叠区 |
| `--vt-surface` | `background 100%` | `card 95% + background 5%` | 右侧主纸面 |
| `--vt-raised` | `background 100%` | `card 82% + foreground 18%` | 抬起的卡片（`bg-card`、侧栏、弹层） |
| `--vt-well` | `card 96% + fg 4%` | `background 88% + fg 12%` | 侧栏底部、标签槽、按压区 |

### 3.2 墨色与线条

| 令牌 | 语义 |
| --- | --- |
| `--vt-ink` | 主文字、标题、数值 |
| `--vt-ink-soft` | 字段标签、次级信息（标签与输入保持可感知层级） |
| `--vt-ink-faint` | 占位符（30% 墨色）、辅助计数、空态说明 |
| `--vt-line-soft` / `--vt-line` / `--vt-line-strong` | 仅用于必须存在的细线；默认几乎不出现整条分割线 |

### 3.3 品牌强调色与辅助色

| 令牌 | 亮色 | 暗色 | 用途 |
| --- | --- | --- | --- |
| `--vt-accent` | `#2544f5` | `#8fa2ff` | 焦点环、选中文本、链接 |
| `--vt-accent-strong` | `#1638ff` | `#3f5dff` | 主操作底色、关键数字 |
| `--vt-accent-soft` | accent 14% 混纸面 | 同左 | 淡强调底、轻标签、激活项 |
| `--vt-accent-warm` | `#f25a3c` | `#ff8766` | Logo 珊瑚橙：KPI 点缀、提醒徽章 |
| `--vt-accent-pink` | `#e02a7a` | `#ff62a4` | Logo 品红：进度流光、主按钮渐变末端 |
| `--vt-accent-violet` | `#8b3df5` | `#b388ff` | Logo 紫：主按钮渐变中段、KPI 层次 |

- **主按钮**：`linear-gradient(135deg, #2f50ff 0%, #6a46f5 56%, var(--vt-accent-pink) 100%)`，白字，hover `brightness(1.07)`；这是唯一允许使用 Logo 多色渐变的常规控件。
- **进度流光**：蓝 → 紫 → 品红；`vt-flow-card` 使用 8% 强调色底与细边，不使用玻璃模糊。
- **语义色**：成功 emerald、警告 amber、错误 red；仅用于状态与平台身份，不做装饰。

### 3.4 对比度与可读性

- 正文（`--vt-ink`）在 `surface / raised` 上对比度 ≥ 7:1；次级说明 ≥ 4.5:1；占位符允许 ~3:1，但必须明显弱于已填内容。
- 彩色平台名仅用于标签/标题内部，不将平台色用作大面积背景。

---

## 4. 排版系统

- 字体栈：`Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`；数据与编号使用 `font-mono`。
- 字阶：

| 角色 | 字号 / 行高 | 字重 | 示例 |
| --- | --- | --- | --- |
| Page Title | 18px / 1.2 | 800 | 示例：AI 视频赛道 |
| Section Title | 14–15px / 1.35 | 700–800 | 赛道洞察、生成结果 |
| Card Title | 13–14.5px / 1.35 | 600–700 | 选题标题、模板名称 |
| Body | 12.5–13.5px / 1.6 | 400–500 | 描述、说明、表单 |
| Caption | 11–11.5px / 1.5 | 500–700 | 标签、计数、行内提示 |
| Overline | 10.5–11px / 1.3 | 700，字距 0.06em | 分区眉标 |

- 标题 `letter-spacing: -0.01 ~ -0.025em`；卡片内正文最多 3–4 行，超出使用 `line-clamp` 或收起。
- 数字指标使用 `font-mono` 加粗并适当放大（16–22px），单位与指标名缩小降低对比。

---

## 5. 空间、圆角与阴影

- 间距阶梯：`4 / 8 / 12 / 16 / 20 / 24px`；组件内边距 8–12px，卡片内边距 12–16px，纸面 `px-6 py-5`。
- 圆角：tile 6px、control 9px、panel 12px、sheet 14px、pill 999px；根容器与宿主面板四角不设圆角。
- 阴影：
  - `--vt-shadow-raise`：`inset 0 1px 0 fg/6%` + 1px 近影 + 8px 远影（卡片抬起）。
  - `--vt-shadow-pop`：14px/34px 浮层投影（弹层、hover 卡片）。
  - `--vt-shadow-sheet`：主纸面专用 18px/46px 投影。
- **无边框原则**：`bg-card` 容器一律 `border-color: transparent`，用底色 + 投影区分层级；仅输入框聚焦、必须分隔的列表使用极淡线条 `--vt-line-soft`。
- **禁止**顶栏底边线、标签栏下划线、侧栏上下横线、列表行整条 `border-t`。

---

## 6. 组件规范

### 6.1 按钮（`Button`）
- 圆角 9px（胶囊 `.vt-pill` 999px）；高度 sm 28px / md 40px / icon 28px。
- `primary`：Logo 蓝紫粉渐变；`secondary`：raised 纸底 + 细边；`ghost`：透明 + wash hover；`soft`：淡强调底；`dark` 备用。
- 所有按钮默认 `data-variant`，支持 busy 加载态与 disabled；纯图标按钮必须有 `aria-label` 或 `title`。
- 顶栏按钮：透明底、无边框、Solar 彩色图标；选中项用 `--vt-accent-soft` 淡底 + 强调色文字。

### 6.2 表单（`Field / TextInput / TextArea / SelectInput / Switch`）
- 输入框 `.vt-field`：`--vt-inset` 底、透明边、9px 圆角、高度 32px； hover 出现 `--vt-line`，focus 使用 `--vt-accent` 边框 + 2px 光圈。
- 标签 `.vt-field-label`：11.5px，`--vt-ink-soft`，字重 600；占位符 30% 墨色。
- 开关 `Switch`：40×22 胶囊，开启品牌蓝、关闭 `bg-muted/60`，16px 白色圆点，`role="switch"` + `aria-checked`；禁止方形 checkbox。
- 侧栏表单：单列网格，`overflow-x: hidden`；TikTok 时间与开关采用可换行 flex 底对齐，窄宽度自动折行且不遮挡。

### 6.3 标签页
- 无下划线分段：外层 `--vt-well` 内凹槽 + 4px 内边距；选中项 `--vt-raised` 纸片 + 抬起投影 + 强调色文字；不画底线。

### 6.4 卡片与列表
- 卡片：无边框、12px 圆角、`--vt-raised`、`--vt-shadow-raise`；hover 上移 1px + `--vt-shadow-pop`（仅模板卡）。
- 选题行：独立淡底圆角行（`bg-muted/15`，收藏态淡琥珀底），无行间横线；展开的「做图文 / 出封面」面板移到行下方**全宽铺满**卡片。
- 平台指标卡：独立 `.vt-platform-stat` 卡片，`flex-wrap + gap 8px`，不共边、不粘连；激活项强调色描边 + 渐变底；数值用等宽粗体。
- KPI 卡片：`.vt-kpi` 12px 圆角，三色轮换极淡渐变（蓝 / 珊瑚 / 紫），间距 12px。
- 空态：虚线淡底 + 居中说明 + 明确下一步操作。

### 6.5 顶栏与弹层
- 历史记录 / 模型弹层：`bg-card` 纸面、12px 圆角、浮层阴影，`z-40`；点击外部只关闭当前弹层，**忽略 portal 内的 ModelPicker 菜单**（`role=listbox/option/menu/combobox`）。
- **模型弹窗**：标题行内放「刷新模型」按钮（不单独占行）；文本 / 图片 / 视频三个模型都使用同一 `.vt-model-card` 卡片（label + 说明 + 控件，控件在卡片内无边框透明底），保证同一套视觉样式；展示宿主模型读取数量与错误提示。
- **使用教程弹窗**：`role=dialog aria-modal`，固定遮罩，Esc/点遮罩关闭；内容覆盖搜集、选题封面、可编辑图文、复刻、模型与数据说明。
- 素材预览弹窗：点击列表行或卡片封面/标题打开；大图、标题、摘要、标签、指标与三个操作（原平台打开 / 复刻同款 / 复制标题链接）；外部链接通过宿主 `openExternal`。

### 6.6 进度与取消
- `FlowProgress`：阶段、百分比、已用时、进度条；支持 `onRetry` 与 `onCancel`。
- 封面生成：`generateCover` 支持 per-topic 取消标志，轮询检查 `shouldCancel` 后调用 `media.cancel`；取消进入 `cancelled` 状态而非错误，不写入 `error`。
- 图文/视频任务：真实 `ctx.jobs.get` 轮询、超时保护、取消接口；批量任务显示队列进度。

### 6.7 图像
- `SmartImage`：先渲染本地占位封面（`data-placeholder=true`），后台加载真实图（直连 → 宿主代理 base64），成功后无缝替换，失败保留占位；避免任何破图图标。
- 图片/视频结果卡片按原始比例自适应，竖屏视频不强制 16:9 黑边；提示词最多两行截断。
- 封面缩略图点击全屏灯箱：纯色深遮罩、Esc/点遮罩关闭、原图/下载按钮。

---

## 7. 文案与内容

- 界面文案中文优先，简洁、动作导向：「开始搜集」「出选题」「生成封面（宿主图片模型）」「停止生成」。
- 错误提示必须包含原因 + 下一步（如「媒体模型读取失败：…（请到 设置 → 能力 → 插件 里重新授权）」）。
- 不编造数据；无数据时明确空态与示例入口；模型失败时降级到内置草稿并告知用户。
- 图标按钮必须有 `title` 与 `aria-label`；状态徽章文字简短（≤6 字）。

---

## 8. 动效与可访问性

- 过渡 120–180ms ease；hover 上移 1px；按压无多余弹跳；流光仅用于运行中任务。
- `prefers-reduced-motion: reduce` 关闭动画/过渡。
- 焦点可见：1px `--vt-line-strong` outline 或 `ring-2 ring-[#1638ff]/40`；弹窗焦点与 Esc 关闭；遮罩点击关闭。
- 滚动条 8px 半透明圆角；侧栏与页面禁止横向滚动条（除代码/长文本横向容器外）。

---

## 9. 前后端 / 状态架构契约

- **分层**：`domain/`（纯数据模型、解析、版式与提示词）→ `services/`（collectors / ai / media / store / exporter / plugin-deps）→ `features/`（工作台组件）→ `shared/`（Button / Field / SmartImage / Icon / PlatformIcon）。UI 不得直接调用宿主 SDK，统一经 `AppDeps` 与 `WorkbenchStore`。
- **状态**：单一外部 store（`subscribe / getState / set`），所有写操作不可变更新并持久化（settings / history / favorites / remakes / carousel / tasks）；工作区视图与活动栏 tab 共享同一 store。
- **任务模型**：媒体任务必须有 `submit → poll/get → cancel → persist` 完整生命周期；失败可重试、可取消、有超时；持久队列 `tasks.json` 支持中断恢复（运行中恢复为可重试错误）。
- **宿主模型**：文本走 `ctx.ai.complete`（`ModelPicker` 选择宿主模型，未选时交给宿主默认模型）；图片/视频走 `ctx.media`，不保存任何 API Key；无模型时禁用入口并给出配置指引。
- **数据抓取**：只抓公开页面/公开接口，逐源记录日志（成功条数 / 失败原因）；空结果判定失败；瞬时错误重试；提供浏览器快照、B 站搜索、Bing 视频号索引与 JSON 导入降级。
- **安全与隐私**：不存密钥，不接入 Popost 账号/云同步；远程图片经宿主代理，外部链接只通过 `openExternal` 打开；HTML 预览写入工作区 `.viral-topic-distill/previews/` 后由系统默认应用打开。
- **性能**：重计算/长列表采用懒加载与分批展示；定时器与轮询在组件卸载时清理；避免在渲染中做深层克隆。
- **可测试性**：核心解析、store 流程、UI 关键交互均有 vitest 覆盖；发版前必须过 `npm run check`、`npm test`、`npm run build` 与仓库 marketplace 校验。

---

## 10. 画布与导出例外

- 图文画布页（`[data-carousel-page]`）使用用户选择的背景色与内联样式，不继承工作台纸面令牌；编辑器外壳遵守本文档。
- 导出 PNG/JPG/HTML/PDF/ZIP/SVG 与剪映草稿/SRT/分镜脚本必须与画布内容一致，不受 UI 样式影响。

---

## 11. 验收清单（改动前自查）

- [ ] 无任何 `backdrop-filter` / 毛玻璃类；无顶栏/标签/侧栏/列表硬分割线。
- [ ] 卡片为无边框 12px 小圆角 + 抬起阴影；根容器与宿主面板四角未被修改。
- [ ] 颜色全部使用令牌；主按钮使用 Logo 蓝紫粉渐变；辅助色未泛滥。
- [ ] 侧栏拖拽后文字换行不遮挡、无横向滚动；占位文字弱于已填内容。
- [ ] 顶栏图标均为 Solar 彩色图标；模型弹窗三类模型同一卡片样式，刷新按钮在标题行。
- [ ] 弹窗支持 Esc/遮罩关闭；按钮/开关/图标有可访问名。
- [ ] 新功能具备加载、空态、错误、取消、重试与 UI 入口；状态真实，无黑盒。
- [ ] `npm run check && npm test` 通过；发版同步 5 份版本文件并更新 `marketplace.source.json`。
