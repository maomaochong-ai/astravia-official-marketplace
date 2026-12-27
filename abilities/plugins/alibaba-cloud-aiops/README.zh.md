# 阿里云智能运维工作台

当前版本：`1.0.1`。

把阿里云官方 [Alibaba Cloud AIOps Skills](https://github.com/aliyun/alibabacloud-aiops-skills) 合集与本机 Aliyun CLI 驱动的六个只读产品工作台打包成 Astravia 插件。

## 包含内容

- **六个活动栏标签页** —— 每个核心产品一个只读工作台，全部 `initiallyVisible: false`，用户在活动面板的「+」菜单按需添加：
  - **DMS** —— 自动获取当前租户、关键词搜索数据库，并执行只读 SQL（`SELECT` / `SHOW` / `DESC` / `DESCRIBE` / `EXPLAIN` / `WITH`，写操作与 DDL 在前端直接拦截）。
  - **对象存储 OSS** —— 列出 Bucket、查看 Bucket 统计、按前缀列出对象。
  - **云服务器 ECS** —— 加载并本地筛选实例，查看实例详情、状态与挂载磁盘。
  - **云数据库 RDS** —— 加载实例并查看规格、容量与配置属性。
  - **日志服务 SLS** —— 列出 Project / Logstore 并通过 `get-logs-v2` 查询日志。
  - **访问控制 RAM** —— 查看当前 CLI profile、STS 调用身份、解码诊断消息、查询 RAM 用户策略。
- **365 个顶层智能体技能**，按上游分类放在 `agent/skills/`，按需加载，不需要工作台调用。
- **不提供工作区视图，也不做技能浏览器/目录中心**；工作台由技能包涉及的核心产品反推而来。

所有工作台操作均为只读，通过 `ctx.command.run` 调用用户本机的 `aliyun` 命令。插件不内置阿里云 CLI、ossutil、Python SDK 或凭据；当前 profile、地域与可访问资源来自 `aliyun configure`。OSS 依赖 CLI 的 `ossutil` 插件，缺失时可执行 `aliyun ossutil update`。

## 凭据处理

- 插件不会收集、保存或展示 AccessKey、Secret、STS Token 等凭据原文。
- `aliyun configure list` 只解析 profile、地域与有效性，凭据列直接丢弃。
- 所有 CLI 输出与错误文本在进入界面或 toast 前都会脱敏（隐藏 `LTAI…`、`STS.…`、Bearer token 以及 key/token 赋值）并截断。
- 首版不包含写入、上传下载与预签名探测等操作。

## 上游整合说明

- 上游仓库：`https://github.com/aliyun/alibabacloud-aiops-skills`，固定提交 `e3d5c7710e37b8e622f6559178baa450490c3309`。
- `agent/skills/.ignore` 让 Astravia 的递归技能发现不把 `references/**/SKILL.md` 里的嵌套文档当成独立技能，同时保留这些文件供父技能引用。
- 上游有两个同名技能 `alibabacloud-cms-alert-rule-create`。内容更完整的 `middleware/cms` 保留原名，`migrationom/solutions` 那份改名为 `alibabacloud-cms-alert-rule-create-solution`。
- 4 个上游 `SKILL.md` 的 `description` 含有未加引号的 `: `，严格 YAML 解析会失败，已改成块标量 `description: |`。

## 开发

在本目录执行：

```bash
npm install
npm run check     # tsc --noEmit
npm test          # vitest（领域解析、运行时与 jsdom 交互测试）
npm run build     # 生成 dist/mf-manifest.json 与 dist/style.css（不提交）
```

## 权限

- `ui.slot.activity-tab` —— 注册六个产品工作台标签页。
- `agent.skills.control` —— 向智能体提供 `agent/skills`。
- `agent.command.run` —— 执行已声明的 `aliyun` 命令完成只读查询；对应 `commands: ["aliyun"]`。

插件本身不申请网络、文件系统或存储权限。
