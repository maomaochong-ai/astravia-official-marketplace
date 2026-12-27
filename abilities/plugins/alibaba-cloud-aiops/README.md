# Alibaba Cloud AIOps Workbench

Current version: `1.0.1`.

Astravia plugin package for the official [Alibaba Cloud AIOps skills](https://github.com/aliyun/alibabacloud-aiops-skills) collection plus six read-only product workbenches backed by the local Aliyun CLI.

## What it contains

- **Six activity-panel tabs** — one dedicated readonly workbench per product, all registered with `initiallyVisible: false` so users add only the products they need from the panel's `+` menu:
  - **DMS** — active tenant, database search and read-only SQL (`SELECT` / `SHOW` / `DESC` / `DESCRIBE` / `EXPLAIN` / `WITH`; write and DDL statements are blocked client-side).
  - **OSS** — list buckets, read bucket statistics and list objects under a prefix.
  - **ECS** — list/filter instances, inspect instance details and status, and view attached disks.
  - **RDS** — list instances and inspect capacity/configuration attributes.
  - **SLS** — list projects/logstores and query logs through `get-logs-v2`.
  - **RAM** — current CLI profile, STS caller identity, diagnostic message decoding and policies attached to a RAM user.
- **365 top-level agent skills** in `agent/skills/` under their upstream domain folders; skills load on demand and are available to the agent on their own.
- No workspace view. No skill-catalog panel — the workbenches are derived from the products covered by the bundled skills.

Every workbench action is read-only and runs `aliyun` on the user's machine through `ctx.command.run`. The plugin does not bundle the Aliyun CLI, ossutil, Python SDK or credentials. The active profile, region and resources come from `aliyun configure`; OSS requires the CLI's `ossutil` plugin (`aliyun ossutil update` if missing).

## Credential handling

- The plugin never collects, stores or displays AccessKey IDs, secrets, STS tokens or other credential material.
- `aliyun configure list` is parsed only for profile, region and validity; the credential column is dropped.
- All CLI output and error text passes through sanitization (redacting `LTAI…`, `STS.…`, bearer tokens and key/token assignments) and truncation before it reaches the UI or a toast.
- Write operations, uploads/downloads and presigned URL probing are intentionally out of scope in this version.

## Upstream integration notes

- Upstream: `https://github.com/aliyun/alibabacloud-aiops-skills`, pinned at commit `e3d5c7710e37b8e622f6559178baa450490c3309`.
- `agent/skills/.ignore` prevents Astravia's recursive skill discovery from treating nested `references/**/SKILL.md` documents as separate skills. They stay in the package because parent skills link to them.
- Two upstream skills share the name `alibabacloud-cms-alert-rule-create`. The richer `middleware/cms` copy keeps the original name; the `migrationom/solutions` copy was renamed to `alibabacloud-cms-alert-rule-create-solution`.
- Four upstream `SKILL.md` files used a plain YAML scalar containing `: `, which strict parsers reject. Their descriptions were converted to block scalars (`description: |`).

## Development

Run these commands inside this directory:

```bash
npm install
npm run check     # tsc --noEmit
npm test          # vitest (domain parsers, runtime and jsdom interaction tests)
npm run build     # writes dist/mf-manifest.json and dist/style.css (not committed)
```

## Permissions

- `ui.slot.activity-tab` — register the six product workbench tabs.
- `agent.skills.control` — contribute `agent/skills` to the agent.
- `agent.command.run` — run the declared `aliyun` CLI command for read-only queries; `commands: ["aliyun"]`.

No network, filesystem or storage permissions are requested by the plugin itself.
