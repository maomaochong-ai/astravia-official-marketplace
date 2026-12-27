# Alibaba Cloud AIOps Workbench

Current version: `1.0.3`.

Astravia plugin package for the official [Alibaba Cloud AIOps skills](https://github.com/aliyun/alibabacloud-aiops-skills) collection plus one unified read-only Alibaba Cloud workbench driven by the local Aliyun CLI.

## What it contains

- **One activity-panel tab** (`workbench`, registered with `initiallyVisible: false`) that hosts the whole experience:
  - **Browser OAuth login (primary)** — signs in with an Alibaba Cloud main account or RAM sub-account through the official Aliyun CLI v3 browser authorization flow:
    - Runs `aliyun configure --mode OAuth --profile <profile> --oauth-site-type CN|INTL` through `ctx.command.spawn` (the host spawns with stdin ignored, so the CLI does not block on interactive prompts). The CLI listens on `127.0.0.1:12345-12349/callback`, opens the system browser and writes the profile/token into `~/.aliyun/config.json`; the plugin never reads or displays `config.json` or tokens.
    - Polls `handle.status().recentOutput` about every 800ms to discover the authorization URL (`SignIn url:` or a sign-in/OAuth URL) and calls `ctx.ui.openExternal(url)` as a fallback. The waiting panel shows the clickable/copyable link, a "reopen authorization link" button, a 5-minute countdown and a cancel button that stops the CLI process.
    - After a successful exit it runs `aliyun configure set --profile <profile> --region <region> --language <en|zh>` (does not trigger login) and verifies the identity with `aliyun sts GetCallerIdentity --profile <profile> --output json` (PascalCase response fields `AccountId` / `Arn` / `IdentityType` / `UserId` are parsed safely).
    - Stores only non-sensitive session metadata `{profile, region, accountId, identityType, siteType, lastLoginAt}` in plugin storage (`ctx.storage`).
    - Requires Aliyun CLI **3.3.0+**; when the CLI is missing or older, the status card shows install/upgrade commands with copy and re-check controls and disables OAuth login.
    - RAM sub-account prerequisite: an administrator must install `official-cli` in the RAM console and add the identity to "allowed identities". Error messages distinguish unauthorized identity, port occupation (`12345-12349`), timeout and CLI version issues.
  - **Existing local CLI profile (secondary)** — lists valid profiles parsed from `aliyun configure list --language en` (the credential column is dropped), lets the user choose a region and validates with `sts GetCallerIdentity --profile <profile> --output json`.
  - **Session restore & sign-out** — on mount reads the saved session from storage and auto-enters the workspace only if `aliyun configure list --language en` still reports that profile as valid. Signing out clears only the plugin session and its storage entry; it never calls `aliyun configure delete` and leaves the user's CLI configuration/tokens untouched.
  - **Enterprise workspace** — top bar shows login method, profile, region, AccountId and IdentityType with switch-account/sign-out controls; product navigation contains an overview and six read-only product consoles:
    - **DMS** — active tenant, database search and read-only SQL (`SELECT` / `SHOW` / `DESC` / `DESCRIBE` / `EXPLAIN` / `WITH`; write and DDL statements are blocked client-side).
    - **OSS** — list buckets, read bucket statistics and list objects under a prefix.
    - **ECS** — list/filter instances, inspect instance details and status, and view attached disks.
    - **RDS** — list instances and inspect capacity/configuration attributes.
    - **SLS** — list projects/logstores and query logs through `get-logs-v2`.
    - **RAM** — session profile, STS caller identity, diagnostic message decoding and policies attached to a RAM user.
- **365 top-level agent skills** in `agent/skills/` under their upstream domain folders; skills load on demand and are available to the agent on their own.
- No workspace view and no skill-catalog panel.

Every product action is read-only and runs `aliyun` on the user's machine through `ctx.command.run`, with the active profile appended automatically. The plugin does not bundle the Aliyun CLI, ossutil, Python SDK or credentials. OSS requires the CLI's `ossutil` plugin (`aliyun ossutil update` if missing).

## Credential handling

- Browser OAuth tokens and CLI profile credentials live entirely in the local Aliyun CLI configuration (`~/.aliyun/config.json`); the plugin never reads, stores or displays that file or any token.
- The plugin does not collect AccessKey IDs, secrets or STS tokens.
- Plugin storage only keeps non-sensitive session metadata (profile, region, accountId, identityType, siteType, lastLoginAt).
- All CLI output and error text passes through sanitization (redacting `LTAI…`, `STS.…`, bearer tokens and key/token assignments) and truncation before it reaches the UI or a toast.
- Write operations, uploads/downloads and presigned URL probing are intentionally out of scope.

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

- `ui.slot.activity-tab` — register the single `workbench` activity tab.
- `agent.skills.control` — contribute `agent/skills` to the agent.
- `agent.command.run` — run the declared `aliyun` CLI command; `commands: ["aliyun"]`.
- `agent.command.spawn` — run `aliyun configure --mode OAuth ...` for browser authorization.
- `shell.openExternal` — open the authorization URL in the system browser fallback.
- `storage.read` / `storage.write` — save and restore non-sensitive session metadata in plugin storage.

No network, filesystem or secret-vault permissions are requested by the plugin itself.
