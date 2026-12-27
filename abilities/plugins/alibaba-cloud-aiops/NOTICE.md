# NOTICE

This plugin bundles skills from:

- Repository: https://github.com/aliyun/alibabacloud-aiops-skills
- Commit: e3d5c7710e37b8e622f6559178baa450490c3309
- Repository license: Apache-2.0
- Upstream legal notice: skill content is provided under the MIT License per the upstream README; review the upstream legal terms before use.

Local integration changes are documented in `README.md`:
- nested `references/**/SKILL.md` are excluded from skill discovery via `agent/skills/.ignore`;
- the duplicate `alibabacloud-cms-alert-rule-create` in `migrationom/solutions` was renamed to `alibabacloud-cms-alert-rule-create-solution`;
- four malformed YAML frontmatter descriptions were converted to block scalars.

The six product workbenches (DMS, OSS, ECS, RDS, SLS, RAM) are original local UI code. They invoke the
user's own Aliyun CLI (`aliyun`) for read-only queries; the plugin does not bundle the CLI, ossutil,
SDKs or any credentials, and does not collect or display AccessKey IDs, secrets or STS tokens.

Icon source: Alibaba Cloud official product page favicon
(https://img.alicdn.com/tfs/TB1ugg7M9zqK1RjSZPxXXc4tVXa-32-32.png), upscaled to 256×256 PNG.
See `BRAND-ASSET.md`.
