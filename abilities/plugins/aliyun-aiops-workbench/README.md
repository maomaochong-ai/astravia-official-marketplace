# Alibaba Cloud AIOps

Current version: `1.0.7`.

Astravia plugin package for the official [Alibaba Cloud AIOps skills](https://github.com/aliyun/alibabacloud-aiops-skills) collection plus one unified read-only Alibaba Cloud workbench driven by the local Aliyun CLI.

## What it contains

- **One activity-panel tab** (`workbench`, registered with `initiallyVisible: false`) that hosts the whole experience:
  - **Browser OAuth login (primary)** — signs in with an Alibaba Cloud main account or RAM sub-account through the official Aliyun CLI v3 browser authorization flow:
    - Runs `aliyun configure --mode OAuth --profile <profile> --oauth-site-type CN|INTL` through `ctx.command.spawn` (the host spawns with stdin ignored, so the CLI does not block on interactive prompts). The CLI listens on `127.0.0.1:12345-12349/callback`, opens the system browser and writes the profile/token into `~/.aliyun/config.json`; the plugin never reads or displays `config.json` or tokens.
    - Polls `handle.status().recentOutput` about every 800ms to discover the authorization URL (`SignIn url:` or a sign-in/OAuth URL) and calls `ctx.ui.openExternal(url)` as a fallback. The waiting panel shows the clickable/copyable link, a "reopen authorization link" button, a "Sign in with another account" button (opens `https://signin.aliyun.com/logout`, waits ~1.2s and reopens the same state/PKCE authorization link), a 5-minute countdown and a cancel button that stops the CLI process.
    - After a successful exit it runs `aliyun configure set --profile <profile> --region <region> --language <en|zh>` (does not trigger login) and verifies the identity with `aliyun sts GetCallerIdentity --profile <profile>` (PascalCase response fields `AccountId` / `Arn` / `IdentityType` / `UserId` are parsed safely). Do not pass `--output json`: Aliyun CLI 3.x already defaults to JSON and rejects `--output json` with `bad flag format --output with field cols= required`.
    - Stores only non-sensitive session metadata `{profile, region, accountId, identityType, siteType, lastLoginAt}` in plugin storage (`ctx.storage`).
    - Requires Aliyun CLI **3.3.0+**; when the CLI is missing or older, the status card shows install/upgrade commands with copy and re-check controls and disables OAuth login.
    - RAM sub-account prerequisite: an administrator must install `official-cli` in the RAM console and add the identity to "allowed identities". Error messages distinguish unauthorized identity, port occupation (`12345-12349`), phone-number sign-in failure, timeout and CLI version issues. ANSI colour escapes are stripped from every CLI message.
  - **Existing local CLI profile (highlighted first)** — when `aliyun configure list --language en` reports a valid profile, the login page expands the "Continue with a local authorized profile" card by default and shows each profile's region plus a safe credential-type label (`AK` / `OAuth` / `STS` …). The credential column itself is always dropped; only the whitelisted type prefix is retained, so keys and secrets never reach the UI. One click validates with `sts GetCallerIdentity --profile <profile>` and enters the workspace.
  - **Session restore & sign-out** — on mount reads the saved session from storage and auto-enters the workspace only if `aliyun configure list --language en` still reports that profile as valid. Signing out clears only the plugin session and its storage entry; it never calls `aliyun configure delete` and leaves the user's CLI configuration/tokens untouched.
  - **Always-dark Night Telemetry console** — the whole `.acw-root` overrides host semantic tokens with the finalized dark palette (`#0b0d10` background, `#11151a` / `#161c24` layered panels, hairline `rgba(255,255,255,0.08)` borders, `#e8edf4` text, `#8c96a5` secondary text, `#080a0d` code surfaces; Alibaba Cloud orange `#ff6a00` is reserved for signal/focus and status uses emerald / amber / rose / cyan) and does not depend on the host light/dark mode. The login page (split hero + OAuth card + local profile list), the 208px-sidebar workspace shell, the overview (facts strip, 3×2 product cards, AI task cards + session card) and the product consoles follow the finalized design; narrow panels collapse through container queries into a usable single-column layout with a compact top navigation.
  - **Enterprise workspace** — top bar shows login method, profile, region, AccountId and IdentityType with switch-account/sign-out controls; product navigation contains an overview and six read-only product consoles:
    - **DMS (featured)** — active tenant and database search via DMS Enterprise CLI, plus read-only SQL (`SELECT` / `SHOW` / `DESC` / `DESCRIBE` / `EXPLAIN` / `WITH`; write and DDL statements are blocked client-side) executed through the **DMS Agent Data Gateway** HTTP endpoint (`POST https://agentic-onequery-<region>.proxy.dms.aliyuncs.com/service/http`). Its collapsible configuration panel takes AgentId, AccessToken (password input, never echoed), Catalog and optional default database; the AccessToken is stored only in `ctx.secrets`, while AgentId/Catalog/database live in `ctx.storage` with a memory-only fallback when permissions are missing. DMS no longer calls `aliyun dms-enterprise execute-script`. Adds SQL templates (SELECT * LIMIT 20, SHOW TABLES, SHOW CREATE TABLE, EXPLAIN), a monospace line-numbered editor with Cmd/Ctrl+Enter execution, copy SQL, a current-database detail card with copy database ID, the last 10 executions as clickable history with success/failure and duration, execution timing, multi-result-set tabs, CSV/JSON result copy to the clipboard, and clearer loading/empty/failure states.
    - **OSS** — list buckets, read bucket statistics and list objects under a prefix.
    - **ECS** — list/filter instances, inspect instance details and status, and view attached disks.
    - **RDS** — list instances and inspect capacity/configuration attributes.
    - **SLS** — list projects/logstores and query logs through `get-logs-v2`.
    - **RAM** — session profile, STS caller identity, diagnostic message decoding and policies attached to a RAM user.
  - **AI collaboration (host conversation)** — there is no separate in-plugin AI writing page; the host already provides the conversation surface. A shared AI adapter (permission `agent.session.write`) lets every page turn context into a prompt for Astravia and either fill it into the chat input (`ctx.conversation.insertText`) or send it (`ctx.conversation.sendPrompt`), and the top-bar **Ask Astravia** button fills a context-aware prompt directly into the host conversation. When no conversation is active or sending fails it falls back to filling the input and shows a toast. The overview offers three context-aware suggestions (inspect ECS, analyze RDS slow queries, inventory OSS objects); each product adds its own action: DMS AI optimize SQL / explain results / generate inspection SQL (with selected database, SQL and result summary), OSS bucket storage analysis, ECS instance health inspection, RDS capacity and slow-query assessment, SLS last-hour error analysis and RAM least-privilege diagnosis. All copy is localized in `locales/en.json` and `locales/zh.json`, and every click reports success or failure.
- **365 top-level agent skills** in `agent/skills/` under their upstream domain folders; skills load on demand and are available to the agent on their own.
- No workspace view and no skill-catalog panel.

Every product action is read-only and runs `aliyun` on the user's machine through `ctx.command.run`, with the active profile appended automatically. The plugin does not bundle the Aliyun CLI, ossutil, Python SDK or credentials. OSS requires the CLI's `ossutil` plugin (`aliyun ossutil update` if missing).

## Credential handling

- Browser OAuth tokens and CLI profile credentials live entirely in the local Aliyun CLI configuration (`~/.aliyun/config.json`); the plugin never reads, stores or displays that file or any token.
- The plugin does not collect AccessKey IDs, secrets or STS tokens.
- Plugin storage only keeps non-sensitive session metadata (profile, region, accountId, identityType, siteType, lastLoginAt).
- All CLI output and error text passes through ANSI escape stripping, sanitization (redacting `LTAI…`, `STS.…`, bearer tokens and key/token assignments) and truncation before it reaches the UI or a toast.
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
- `agent.session.write` — fill the chat input and send context-aware prompts to the active Astravia conversation.
- `agent.command.run` — run the declared `aliyun` CLI command; `commands: ["aliyun"]`.
- `agent.command.spawn` — run `aliyun configure --mode OAuth ...` for browser authorization.
- `shell.openExternal` — open the authorization URL in the system browser fallback.
- `storage.read` / `storage.write` — save and restore non-sensitive session metadata and DMS gateway non-secret settings in plugin storage.
- `network.fetch` — call the DMS Agent Data Gateway HTTP endpoint; `network.allowedHosts` is limited to `*.proxy.dms.aliyuncs.com`.
- `secrets.read` / `secrets.write` — store the DMS Agent Gateway AccessToken in the host's encrypted secret vault. It is never written to plugin storage, logs, notifications or error messages.

No filesystem permissions are requested by the plugin itself.
