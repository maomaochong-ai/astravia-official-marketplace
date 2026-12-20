# PPT Toolkit（PPT工具箱）

面向 AI 的可运行 PowerPoint 工具链。插件本身是 Skill 载体：生成/编辑/动画/渲染逻辑全部在
`agent/skills/ppt-authoring/` 的 Python 脚本与速查文档里，AI 通过 `SKILL_DIR` 直接调用，
不再受固定 JSON 版式限制。

## 能力（`agent/skills/ppt-authoring/scripts/`）

| 脚本 | 用途 |
| --- | --- |
| `ppt_doctor.py` | 检查 `python-pptx`、`lxml`、`Pillow`、LibreOffice、`pdftoppm`/`mutool`；`--install` 安装 Python 依赖 |
| `ppt_reader.py` | 只读大纲或指定单页、备注、图片/表格数量、切换/动画标记 |
| `ppt_unpack.py` / `ppt_pack.py` | 解包 / 重新打包 `.pptx`（路径安全、原子写） |
| `ppt_validate.py` | ZIP/XML、关系可达、幻灯片元素顺序、形状 id、timing 目标校验 |
| `ppt_render.py` | LibreOffice 转 PDF → PNG，供 AI/人工看图验收 |
| `ppt_animations.py` | 注入/清除切换动画（fade/push/wipe/dissolve/cut/cover）与基础入场动画（fade/appear/wipe-up） |
| `ppt_lib.py` | python-pptx 辅助库：图片 cover/contain 适配/透明度/圆角/altText、形状、线条/箭头/阴影、富文本 runs、表格、图表、备注、删/移页 |
| `ppt_run.py` | 运行 `from ppt_lib import *` 的构建脚本 |

`references/` 提供 `create.md`、`editing.md`、`animations.md`、`validate-and-render.md`、`troubleshooting.md`。

## 随包能力

- **`ppt-master` Skill**（`agent/skills/ppt-master/`）：完整设计优先工作流——浏览器两阶段确认页（`scripts/confirm_ui/server.py`，默认 5050/5051）、视觉系统与模板、SVG 幻灯片、实时预览、动画、导出可编辑 PPTX。
- **Preview Studio**（`agent/preview_studio/`）：零依赖 Node 预览/演示服务（默认 5050，自动顺延端口）——监听 `svg_output/` 实时刷新，自动内嵌 `data-icon` 图标与项目图片；提供缩略图栏、全览网格（G）、演讲者备注（N）、缩放/平移、搜索、演示模式（F，含进度条与计时）、深浅主题与 SSE 实时刷新。
  ```bash
  node "$SKILL_DIR/../../preview_studio/server.mjs" <project_dir> [--port 5050] [--no-browser]
  ```
  健康检查 `GET /api/health`；`POST /api/exit` 或在页面点 Exit 停止服务。
脑图/动画未封装的能力可在脚本中直接使用 python-pptx 或 raw OOXML（`unpack`/`pack`）扩展。

## 插件入口

`src/index.tsx` 只保留空的 `definePlugin` 激活入口（清单要求模块化插件必须有入口）；旧版 JS
`ppt_create / ppt_read / ppt_edit`、固定 Deck JSON 标准与工作区视图已移除，避免限制 AI、减少包体与混淆。

## 权限

| 权限 | 用途 |
| --- | --- |
| `agent.skills.control` | 加载随包提供的 `ppt-authoring` Skill |

## 开发

```bash
npm install
npm run check      # tsc --noEmit
npm test           # manifest 回归测试
npm run build      # Module Federation 入口产物（dist/ 不提交）
```

Python 工具链的运行依赖由 `ppt_doctor.py --install` 在用户机器上安装；渲染验收需要 LibreOffice + poppler。
