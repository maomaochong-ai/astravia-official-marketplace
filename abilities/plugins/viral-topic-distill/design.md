# 爆款选题 UI 设计规范

> 本文件是改动 `src/features/**`、`src/shared/components/**`、`src/style.css` 中任何 UI 时的必读规范，不是参考手册。
> 单一事实源：`src/style.css` 中 `.vt-root` 的 CSS 变量与组件样式。
> 任何与本文件冲突的现存代码 = 待清理的债，不要当作范例复制。

---

## 0. 触发场景

修改/新增以下任何内容时，先把本文件读完：

- `src/features/workbench/components/**/*.tsx`
- `src/shared/components/**/*.tsx`
- `src/style.css`
- 任何包含 `className=` 的 React 文件

---

## 1. 颜色：使用 token，不写死新色

### 1.1 唯一合法来源

颜色全部从宿主语义变量通过 `light-dark()` 派生，定义在 `src/style.css` 的 `.vt-root`：

| 用途 | 令牌 |
| --- | --- |
| 工作区画布 | `--vt-canvas` |
| 主纸面（右侧 sheet） | `--vt-surface` |
| 抬起的卡片 / 侧栏 / 弹层 | `--vt-raised` |
| 内嵌槽 / 输入框 / 折叠区 | `--vt-inset` |
| 侧栏底槽 / 标签槽 | `--vt-well` |
| 悬停水痕 | `--vt-wash`、`--vt-wash-strong` |
| 主文字 / 标签 / 占位 | `--vt-ink`、`--vt-ink-soft`、`--vt-ink-faint` |
| 必要细线 | `--vt-line-soft`、`--vt-line`、`--vt-line-strong` |
| 主强调色 | `--vt-accent`、`--vt-accent-strong`、`--vt-accent-soft`、`--vt-accent-ink` |
| Logo 辅助色 | `--vt-accent-warm`（珊瑚橙）、`--vt-accent-pink`（品红）、`--vt-accent-violet`（紫） |
| 阴影 | `--vt-shadow-raise`、`--vt-shadow-pop`、`--vt-shadow-sheet` |

Tailwind 语义类仍可使用：`bg-card`、`text-foreground`、`text-muted-foreground`、`bg-muted/xx`、`border-border`；但 `.vt-root [class~="bg-card"]` 会被统一改写为 `--vt-raised` 无边框卡片。

### 1.2 严禁

- **任何 `backdrop-filter` / `backdrop-blur` / 毛玻璃效果**。
- 大面积自创 hex 色；新增颜色必须先加令牌并写进本节表格。
- 平台品牌色用于大面积背景（平台色只用于图标与平台名）。
- 红色文字用 `red-*` 之外的原色表达错误；错误统一用 red 语义或 `--destructive`。

### 1.3 语义色白名单

| 语义 | 写法 | 触发条件 |
| --- | --- | --- |
| 成功/运行 | `emerald-500/12`、`text-emerald-600 dark:text-emerald-400` | 已启用、成功、数量正常 |
| 警告/收藏 | `amber-500/15`、`text-amber-700 dark:text-amber-400` | 收藏、受限、注意 |
| 错误 | `red-500/10` 底 + `red-500/30` 边 + `red-600 dark:text-red-400` | 失败、删除、错误 |

平台色（仅图标/名称）：YouTube `#ff0033`、TikTok `#00c2c7`、Reddit `#ff4500`、小红书 `#ff2442`、抖音 `#e5197e`、B 站 `#00a1d6`、视频号 `#fa8c16`。

---

## 2. 卡片与层次：无边框小圆角，靠底色与投影分层

### 2.1 卡片基线

- **无边框**：`bg-card` 容器（非 button/input/select/textarea/label）统一 `border-color: transparent`。
- **小圆角**：`rounded-2xl / rounded-xl` 统一为 12px；`rounded-lg` 为 10px；pill 为 999px。
- **分层**：`canvas` → `inset` → `surface` → `raised` → `well` 五级；卡片不靠描边，靠 `--vt-raised` 底色 + `--vt-shadow-raise`（1px 内高光 + 近影 + 远影）。
- **交互卡片**：模板卡 hover 上移 1px 并切换 `--vt-shadow-pop`；其他列表项 hover 只用 `--vt-wash` 或 `bg-muted/40`，不改变描边。
- **禁止**：`border-2/4`、`ring-2`、`rounded-3xl`、`rounded-[Npx]`（固定小圆角除外）、`hover:border-*`、`hover:ring-*`、自定义 `shadow-[...]`。
- **禁止卡片/按钮渐变**：主按钮、KPI 卡、平台指标卡、主纸面、进度卡一律使用纯色（可用 `color-mix` 做纯色淡染）；仅 Hero 插图上的阅读遮罩允许 `linear-gradient`。
- **输入框**：`.vt-field` 使用 `--vt-inset`、透明边、9px 圆角；hover 显示 `--vt-line`，focus 使用 `--vt-accent` 边 + 2px 光圈。

### 2.2 阴影表

| 场景 | 允许 |
| --- | --- |
| 普通卡片 / 列表项 | `--vt-shadow-raise` |
| 弹层 / 下拉 / 弹窗 | `shadow-2xl` 或 `--vt-shadow-pop` |
| 主纸面 | `--vt-shadow-sheet` |
| 按钮 hover | 不加阴影（主按钮仅 `filter: brightness(1.07)`） |

### 2.3 分割线

- 禁止顶栏底边线、侧栏上下横线、标签栏下划线、列表行整条 `border-t`。
- 分组使用间距、`--vt-well` 槽底、独立卡片；必须存在的线统一 `--vt-line-soft`（`border-border` 已映射），纵横交接同色同宽。
- 例外：表格/日志/弹窗列表内部可保留 1px 分隔线。

---

## 3. 圆角

| 元素 | 圆角 |
| --- | --- |
| 画布外主纸面 | `14px`（`.vt-sheet`） |
| 普通卡片 / 面板 / 内嵌面板 | `12px` |
| 输入框 / 按钮 / 小控件 / 弹层菜单项 | `9–10px` |
| chip / 标签 / 胶囊按钮 / 开关 | `999px` |
| 根容器、宿主面板四角 | **不设置圆角**（保持宿主默认） |

---

## 4. 间距与密度

| 容器 | padding |
| --- | --- |
| 主纸面内容区 | `px-6 py-5` |
| 标准卡片 | `p-4` 或 `px-3.5 py-3` |
| 紧凑列表项 | `px-3 py-2` |
| 侧栏卡片 | `px-4 py-4`，底部槽 `px-4 py-3` |
| 弹层菜单项 | `px-2.5 py-1.5` |

- 间距阶梯：`4 / 8 / 12 / 16 / 20 / 24px`。
- 间距：卡片网格 `gap-3`；紧凑指标/标签 `gap-2`；侧栏栏位 `gap-4`。
- 自适应网格使用 `grid-cols-[repeat(auto-fit,minmax(min(100%,Npx),1fr))]` 或 `flex flex-wrap`；禁止写死三列。
- 侧栏宽度默认 272px，可拖拽 232–440px；内容禁止横向滚动条，标签/提示允许换行。

---

## 5. 字号梯度

| 角色 | 字号 |
| --- | --- |
| 页面标题 / KPI | 18–22px（统计数字可到 22px） |
| 区块标题 | 14–15px |
| 卡片标题 / 正文强调 | 13–14.5px |
| 正文 / 表单 | 12–13.5px |
| 辅助说明 / 标签 | 11–12px |
| 眉标 / 计数 | 10.5–11px |

- 仅使用 `text-[10px] / [10.5px] / [11px] / [11.5px] / [12px] / [12.5px] / [13px] / [13.5px] / [14px] / [14.5px] / [15px] / [18px]+`。
- 字体：`Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`；数字/编号 `font-mono`。
- 标题 700–800 字重；正文 400–500；字段标签 500–600，颜色 `--vt-ink-soft`；占位符 30% 墨色，弱于已填内容。

---

## 6. 动画

- 交互过渡 120–180ms；hover 只反馈；卡片最多上移 1px；禁止 `transition-all`（用 `transition-colors` 或指定属性）。
- 流光进度 `vt-flow`（仅运行中任务）与 `vt-pulse-dot` 允许 infinite；其他装饰性旋转/弹跳禁止。
- 支持 `prefers-reduced-motion: reduce`，关闭全部动画与过渡。

---

## 7. 图标

- 顶栏导航统一使用 **Solar Bold Duotone 彩色图标**（`src/shared/components/solar-icons.tsx`，来源 Iconify 官方 SVG），按功能着色并用 `style={{ color }}` 传入语义色。
- 其他界面图标统一使用 `Icon`（线性风格）或 `PlatformIcon`（平台品牌色）；禁止引入第三方图标库。
- 尺寸：按钮内 `size-4`（16px）；行内/平台统计 `size-3.5`；弹窗标题 `size-5`。
- 纯图标按钮必须有 `aria-label` 或 `title`；按钮内图标通过 `aria-hidden` 隐藏。

---

## 8. 布局与响应式

- 根容器 `.vt-root.vt-workbench`：透明画布底；内部 `vt-masthead`（48px 透明报头）+ `vt-workbench-body`。
- 宽屏（容器 ≥860px）：`sidebarWidth | 10px 拖拽条 | 1fr` 三列；窄屏：上下堆叠。
- 右侧 `.vt-sheet` 独立滚动；侧栏 `SidebarForm` 自身是 `.vt-rail-card` 纸卡，底部 `.vt-rail-foot` 为 `--vt-well` 槽。
- 首页平台徽章使用 `flex-wrap`，禁止横向滚动条；Hero 高度 144/176/192px（`h-36 sm:h-44 md:h-48`），中等圆角 `rounded-[18px]`。
- **工作区视图全局顶栏（硬规则）**：通过 `setWorkspaceViewHeader(viewId, { hideTitle: true, left: <WorkspaceHeaderBrand/>, right: <WorkspaceHeaderActions/> })` 把「圆角 Logo + 爆款选题」和导航操作直接注册进宿主页头。宿主页头是唯一全局顶栏（GitHub 式单行：红绿灯 / 侧栏伸缩按钮 → 品牌 → 操作 → 窗口按钮），插件侧栏与主纸面整体位于其下方；工作区视图内容区不再重复渲染第二条报头，也不额外制造顶部空白。仅在老宿主不支持该 API 时，内容区才回退显示内联报头，且只允许隐藏宿主 `h1`，绝不隐藏整条宿主页头。
- **不要自建侧栏伸缩按钮**：宿主页头自带侧栏收起/展开按钮（`setSidebarCollapsed` 由宿主管理）；插件不得再添加第二个切换按钮，也不依赖 `ui.sidebar.control` 权限。
- **活动栏 Tab 模式**：`compact=true` 时继续在插件内容顶部渲染内联报头，功能与工作区视图一致。
- 禁止 Tailwind `@container`（宿主 `@scope` 下失效）；自适应布局用 ResizeObserver、内联 Grid/Flex 或 auto-fit 网格。

---

## 9. 组件使用纪律

- **按钮**：必须使用 `src/shared/components/button.tsx` 的 `<Button>` + `variant`（primary / secondary / ghost / soft / dark），禁止手写按钮样式。主按钮使用纯色 `--vt-accent-strong` + 白字 + 轻投影，**不使用渐变**；模板库操作使用 `.vt-pill` 胶囊；报头按钮为透明扁平按钮（`.vt-masthead-actions` 覆盖）。
- **表单**：使用 `Field / TextInput / TextArea / SelectInput / Switch`；勾选逻辑一律使用胶囊 `Switch`（`role="switch"`），禁止可见 checkbox/radio。
- **弹层**：`role="dialog" aria-modal="true"`、固定遮罩、点击遮罩与 Esc 关闭；关闭事件监听在卸载时清理。
- **模型弹窗**：文本/图片/视频统一使用 `.vt-model-card` 卡片；刷新按钮是弹窗标题行右上角的纯图标卡片按钮，hover 显示「重新获取宿主模型」，不单独占行；点击外部关闭时忽略 portal 中的 ModelPicker 菜单节点。
- **宿主 AI 协作**：各面板的「交给 AI」为首选，通过 `ctx.conversation.sendPrompt` 发送并在 `onConversationEvent` 中订阅 `turn-start / message-added / message-updated / turn-end`；`store.finalizeHostTask` 解析宿主回复并渲染到对应面板（选题→TopicPane、素材→MaterialPane、复刻→RemakePane、模板→图文画布或 HostResultCard）。同时保留「插件内生成」直接调用宿主模型；需要 `agent.session.read` 权限。
- **标签页**：无下划线分段，外层 `--vt-well` 槽，选中项 `bg-card` 抬起 + `--vt-accent-strong` 文字。
- **平台指标卡**：独立 `.vt-platform-stat` 卡片 + `flex-wrap gap-2`，不共边不粘连；激活项 `data-active="true"` 纯色淡强调底 + 强调色内环。
- **KPI 卡**：`.vt-kpi` 12px 圆角，纯色底按 nth-child 淡染蓝 / 珊瑚 / 紫 / 品红；间距 `gap-3`。
- **模板库**：搜索 + 平台 + 分类筛选；「查看完整模板规范」必须以弹窗预览（`role=dialog`，Esc/遮罩关闭），不在卡片下方展开；「在外部浏览器预览原版 HTML」写入前必须经过 `decorateExternalHtml`，注入响应式缩放、`height:auto; overflow:visible` 与 `overflow-wrap:anywhere` 修复文字溢出，标签页说明「图文画布」是生成后打开的全屏编辑器。
- **展开面板**：选题的「做图文 / 出封面」展开区放在行下方全宽区块，不塞在左侧内容列。
- **封面生成**：必须有真实进度、取消（`stopCover`）与失败重试；取消进入 `cancelled` 状态不写入 error。
- **图片**：统一 `SmartImage`（本地占位立即显示 → 真实图无缝替换）；素材卡片/列表点击打开素材预览弹窗，外部打开走 `store.openExternal`。
- **封面灯箱**：纯色深遮罩，点击缩略图打开，Esc/遮罩关闭，提供原图与下载。

---

## 10. 前后端与状态契约

- 分层：`domain/`（模型、解析、版式、提示词）→ `services/`（collectors/ai/media/store/exporter/plugin-deps）→ `features/`（组件）→ `shared/`（基础件）。UI 不直接调用宿主 SDK，统一经 `AppDeps` 与 `WorkbenchStore`。
- Store：单一外部 store，不可变状态更新并持久化（settings/history/favorites/remakes/carousel/tasks）；两个界面入口共享同一 store。
- 媒体任务：`submit → poll/get → cancel → persist` 全生命周期；支持超时、取消、重试；持久任务队列 `tasks.json` 中断恢复为可重试状态。
- 模型：文本走 `ctx.ai.complete` + 宿主 `ModelPicker`；图片/视频走 `ctx.media`；不保存任何 Key；无模型时禁用入口并提示配置路径。
- 数据抓取：只抓公开页面/接口；逐源记录日志；空结果判失败；瞬时错误重试；B 站搜索、浏览器快照、Bing 视频号索引与 JSON 导入为降级路径。
- 安全：不接入 Popost 账号/云同步；外部链接只通过 `openExternal`；生成的 HTML 预览写到工作区 `.viral-topic-distill/previews/` 后由系统默认应用打开。
- 性能：长列表分批/懒加载；轮询与定时器卸载时清理；避免渲染期深拷贝。
- 画布例外：`[data-carousel-page]` 内使用用户背景与内联样式，不继承工作台令牌；导出结果必须与画布一致。

---

## 11. Lint checklist（提交前自查）

- [ ] 无 `backdrop-filter` / `backdrop-blur` / 毛玻璃样式
- [ ] 卡片无边框、小圆角（12px/10px）；根容器与宿主面板四角未被修改
- [ ] 无顶栏/侧栏/标签栏/列表行硬分割线
- [ ] 新颜色只使用/新增令牌；平台色未用于大面积背景
- [ ] 按钮使用 `<Button>`；开关使用 `Switch`；无可见 checkbox/radio
- [ ] 所有线条 1px；无 `rounded-3xl` / `border-2` / `ring-2` / 自定义 `shadow-[...]`
- [ ] 图标：顶栏 Solar 彩色；其余统一 `Icon`/`PlatformIcon`；纯图标有可读标签
- [ ] 弹窗支持 Esc/遮罩关闭；外部点击关闭时忽略 portal 菜单
- [ ] 侧栏拖拽后无横向滚动、文字不遮挡（含 232px 最小宽度）；占位文字弱于正文
- [ ] 工作区视图通过宿主页头的 left/right 插槽渲染品牌与操作（单一全局顶栏）；内容区无重复报头、无额外顶部空白；不添加自建侧栏伸缩按钮；老宿主回退只隐藏 h1
- [ ] 无卡片/按钮渐变（Hero 遮罩除外）；无 `backdrop-filter`；模型弹窗刷新为图标按钮；模板规范为弹窗
- [ ] 新功能有加载/空态/错误/取消/重试与 UI 入口
- [ ] `npm run check && npm test` 通过；发版同步 5 份版本文件与 `marketplace.source.json`

---

## 12. 已知存量与清理计划

- 部分旧组件仍使用 `#1638ff` / `#eef1ff` / `#161d45` 直接类名，功能正常但应逐步迁移到 `--vt-accent-*` 令牌。
- 新增权限：`agent.session.read`（接收宿主会话事件渲染结果）；若宿主未自动热更新需在插件设置重新授权。
- `remake-pane.tsx`、`material-pane.tsx` 等旧布局仍带有 `border border-border` 等冗余类，因全局卡片规则已去描边，后续改动相关区域时顺手删除。
- 当前不包含 Popost 云端同步/计费账户与原生 TTS（见 ADR 0001），不要补写相关 UI。
