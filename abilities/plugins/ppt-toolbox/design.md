# PPT Toolkit UI 设计规范

> 修改 `src/features/**`、`src/shared/components/**` 或 `src/style.css` 前先读完本文。
> 唯一设计事实来源：**午夜编辑台（Midnight Studio）** 的克制布局 + 宿主自适应主题。历史章节与「暗房灯箱」约定已废止。

---

## 0. 适用范围

- 工作区视图 `deckboard`：`src/features/ppt-toolbox/components/**`、`src/shared/components/**`、`src/style.css`。
- 演示库总览、工作区、AI 改写面板、待生成页面舞台与放映覆盖层。

---

## 1. 设计原则

1. **文档优先，界面退后。** 幻灯片纸面是第一视觉焦点；工具与元数据压低存在感，不抢舞台。
2. **跟随宿主，单一强调。** 工作区外壳使用宿主语义主题令牌，随 `data-mode` 在深色/浅色间切换；幻灯片纸面令牌保持固定。主色 `primary` 只用于逻辑状态：选中、焦点、主操作、当前页；`ai` 复用宿主主色，不额外引入橙色或第二强调色。
3. **不用 AI 味道的装饰。** 禁止渐变、霓虹发光、光斑、毛玻璃、硬投影、`shadow-*`、星形/sparkles 图标、紫蓝渐变、过度胶囊化。层级靠底色台阶、间距与对齐建立。
4. **卡片左侧禁止竖线。** 任何卡片、列表项、选中态、状态标记都不使用 `border-l`、左侧强调条或伪元素竖线；选中态使用底色变化或 `ring`/`outline` 外框。
5. **企业级克制。** 每屏只有一个实心主按钮；普通卡片无 `border`/`ring`（仅舞台纸面、缩略图、输入聚焦、色块与导航/分段容器使用细 `ring`）；不使用 `rounded-3xl` 或任意像素圆角。
6. **可读性。** 最小字号 11px（禁止 10px / 9px）；正文 12.5–13px；面板标题 13px；演示库标题 22–28px；数字使用 `font-mono tabular-nums`。
7. **真实状态。** 不伪造进度或在线状态；错误保留原始原因并给出重试。

---

## 2. 颜色令牌（`src/style.css` `.ppt-root`）

| 用途 | 令牌 | 值 |
| --- | --- | --- |
| 页面底 | `surface` | 宿主 `--background` |
| 舞台底 | `stage` / `desk` | 宿主 `--muted` |
| 面板 | `panel` / `rail` | 宿主 `--card` |
| 内嵌槽 / 次级卡片 | `panel-2` / `well` | 宿主 `--secondary` |
| 浮起 / hover | `panel-3` / `raised` | 宿主 `--accent` |
| 细线 / ring | `line` | 宿主 `--border` |
| 主文字 | `ink` / `foreground` | 宿主 `--foreground` |
| 次文字 | `muted` | 宿主 `--muted-foreground` |
| 弱文字 | `faint` | 宿主 `--muted-foreground` 的 68% 混合 |
| 主强调（逻辑/选中/主操作） | `primary` | 宿主 `--primary` |
| 主强调文字/悬停 | `primary-ink` / `primary-hover` | 宿主 `--primary` 与 `--foreground` 混合 |
| AI 强调（入口/模式/状态） | `ai` | 复用宿主 `--primary` |
| AI 浅底/文字 | `ai-wash` / `ai-ink` | 主色 12% 浅底 / `primary-ink` |
| 成功 / 警告 / 错误 | `success` / `warning` / `danger` | 深/浅色各有可读值；错误用宿主 `--destructive` |
| 幻灯片纸面 | `slide-paper` | `#fbfaf7`（固定，不随主题变化） |

- 外壳颜色只通过 `--ppt-*` 映射宿主 token；组件不得假设当前是深色或浅色。
- 主色底文字一律 `text-primary-foreground`，AI 底文字用 `text-ai-foreground`。
- 禁止在组件里写十六进制色值或 `rgba(...)`；调色板色块等真实数据颜色可保留内联 `backgroundColor`。
- 圆角：控件 `rounded-control`（8px）、卡片 `rounded-card`（10px）、大面板/展墙卡 `rounded-panel`（16px）、胶囊 `rounded-full`。

---

## 3. 字体

- 标题：`font-display`（Archivo Variable）；正文与界面：Inter Variable；数字/路径/时间/尺寸：`font-mono`。
- 标题 13 / 700；页面标题 20 / 700；演示库标题 22–28 / 600；正文 12.5px；辅助 11–12px。
- 行高：正文 1.55–1.75；标题 1.3。

---

## 4. 布局

### 工作区

```
顶栏 52px（品牌 / 演示库 / 项目标题 / 阶段 · 放映 / 导出 / 让 AI 改）
项目侧栏 196px | 幻灯片胶片轨 160px | 舞台（工具条 44px + 纸面 + 底部导航） | 检查器 320px
底部状态栏 32px
```

- 左右栏独立滚动；列之间靠底色台阶和间距分隔，不加竖线。
- 舞台纸面按幻灯片实际画幅比例自适应（默认 16:9），最大宽 860px，缩放 60–140%。纸面允许 `ring-1 ring-line`，不用阴影。
- 选中页：胶片轨选中项 `bg-primary/12`，缩略图 `ring-2 ring-primary ring-offset-2`，页码圆点填充 `primary`。
- 待生成页面（draft）在胶片轨用 AI 橙色小标，卡片使用 `panel-2`，不画左侧竖线。
- 底部状态栏只保留保存/未保存、待处理提醒、选区尺寸与页码；不重复画布、风格、调色板、服务地址。
- 窄宽下使用容器查询/弹性收缩，主操作不得被横向裁切。

### 演示库

- 顶栏 52px + 大标题 + 搜索；3 列展墙卡片（md 2 列 / 默认 1 列），卡片 `rounded-panel bg-panel`，hover 只换底色。
- 卡片信息：状态 pill（已导出/编写中）、序号、标题、相对路径、最新导出文件、页数/待生成/时间/打开。
- 空状态：图标 + 一句标题 + 一句下一步；不使用虚线大边框。

### 检查器

- 备注/摘要切换在顶部 `bg-well` 分段控件；AI 模式顶部为 `bg-ai-wash` 头部与关闭按钮。
- 备注编辑区 `bg-well`，dirty 时 `ring-1 ring-primary/60`，不写内联 shadow。
- 摘要卡片使用 `bg-well`，调色板色块 `ring-line`，导出文件项使用 `bg-panel`。
- AI 面板：目标卡、提示词卡、历史卡均为 `bg-well`，AI 元素用 `ai` / `ai-ink` / `ai-wash`，发送按钮为唯一主按钮。

---

## 5. 图标与组件

- 图标统一 lucide，例如 `icon-[lucide--play]`，尺寸 11–18px；禁止 sparkles 与 AI 味图标。
- 操作按钮统一使用 `src/shared/components/button.tsx`：
  - 变体 `primary | secondary | ghost | bare | selector | aiSelector`；尺寸 `compact | sm | md | icon | iconMd | iconLg | circle | pill | auto`；
  - 禁止用 `!h-` / `!px-` / `!text-` 一类 `!` 覆盖或再叠加尺寸类；卡片式按钮用 `bare + auto` 自行描述布局；
  - 整块卡片点击区域（如项目侧栏卡片）可用原生 `button`，但必须带 `focus-visible:outline-2` 基线；
  - `primary` / `secondary` 为无填充、无边框的 `rounded-card` 文字按钮，仅 hover 换底色；同操作组最多一个 `primary`，纯图标按钮必须带 `aria-label` 与 `title`。
- 可点击项 hover 仅换底色，不改变尺寸；不增加布局跳动。
- 生产 UI `.tsx` 位于 `features/*/components/` 或 `shared/components/`；一个文件一个主组件；根 `index.tsx` 只装配。
- 禁止 `ui.tsx` / `utils.tsx` / `primitives.tsx` 容器文件。

---

## 6. 状态

- Loading：低对比骨架块，不使用大转圈遮挡内容。
- Empty：图标 + 标题 + 下一步说明。
- Error：语义色文案 + 重试；失败路径调用 `notify({ message, error, variant })` 并保留原始错误。
- Live：只展示锁文件中真实存在的服务，不伪造在线。
- 编辑备注：显示未保存，`Cmd/Ctrl+Enter` 或按钮经 `writeSlideNotes` 保存并通知。
- `prefers-reduced-motion: reduce` 时关闭所有动画。

---

## 7. 提交前 Checklist

- [ ] 无硬编码颜色、内联阴影、渐变、光斑、`backdrop-blur`、`shadow-*`。
- [ ] 无卡片左侧竖线（`border-l` / 左侧强调条）。
- [ ] 无低于 11px 的字号、无 `!` 样式覆盖。
- [ ] 每屏只有一个实心主按钮；图标按钮有 `aria-label` / `title`。
- [ ] 默认英文与中文语言包完整；不删改被测试断言依赖的 key。
- [ ] 运行内容改动已通过 `node scripts/marketplace.mjs bump --slug ppt-toolbox --apply` 同步五份身份文件。
- [ ] `npm run check`、`npm test`、`npm run build` 与仓库 `node scripts/marketplace.mjs check`、`node scripts/marketplace.mjs build`、`node --test tests/*.test.mjs` 通过。
