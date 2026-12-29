# Google Drive

Search and read Google Drive from Astravia, and create new documents and sheets there. Every user brings their own Google credentials: Astravia runs no Google app, no server and no shared quota.

> **Early version.** The sign-in flow (pasting the redirect address back from the browser) and uploads have been tested against a local host double, not yet against a real Google account. See "To confirm with a real account".

## Setting up

1. Open Google Drive in the Astravia workspace and click "Open Google". This is Google's [Personal mode](https://support.google.com/cloud/answer/15544987#personal-mode-onboarding) page with everything preselected: it creates a project, switches on the Workspace APIs and creates a **Desktop app** client. Agree, click Continue, then **Download JSON**.
2. Choose that file in Astravia. It is stored in the host's encrypted secret store and can be deleted afterwards.
3. Click "Continue with Google" and sign in with the same Google account, leaving every permission ticked.
4. Google redirects the browser to `http://127.0.0.1:8765/…`. Nothing listens there, so the page cannot load — that is expected. Copy the whole address from the browser bar and paste it into the field on the Google Drive page, then click "Finish sign in". A bare authorization code also works.

Personal mode needs no review, shows no "unverified app" warning and does not expire after seven days. It works only for the account that created it.

| Problem | Cause |
| --- | --- |
| `client_user_mismatch` in the browser | Another Google account was chosen. Use the one that created the credentials. |
| No permission to create a project | The organization forbids it. Use a personal account or ask the administrator. |
| Only files made by Astravia appear | The permission to view files was unticked while signing in. Sign in again. |
| "Service is not switched on" | Enable Google Drive API and Google Sheets API in the project. |
| Redirect address rejected | The credentials file is not a Desktop app client, or the redirect address was truncated when copied. |

## How it works

- The plugin runs installed-app OAuth itself (`src/domain/google-auth.ts`): it opens Google's consent page for a loopback redirect (`http://127.0.0.1:8765/`) via `ctx.ui.openExternal`, remembers a random `state`, and exchanges the pasted callback's `code` at `https://oauth2.googleapis.com/token` through `ctx.network.request`.
- The user's Desktop app client and the tokens are stored in `ctx.secrets` (`google.oauth.client`, `google.oauth.tokens`), so they stay encrypted in the host. Access tokens are refreshed on demand when they are about to expire, or once after a 401.
- Scopes: `drive.readonly` to see files, `drive.file` to create new ones. Existing files cannot be changed even by mistake.
- Network hosts: `oauth2.googleapis.com`, `www.googleapis.com`, `sheets.googleapis.com`, `*.googleusercontent.com` (declared in `plugin.json`).
- Tools: `drive_files`, `drive_read`, `drive_download`, `drive_create`.

### To confirm with a real account

1. A Personal mode desktop client is accepted by the Drive and Sheets REST APIs with these two scopes.
2. Uploads as `multipart/form-data`. The guide describes `multipart/related`, which the host cannot send.
3. The token endpoint expects `application/x-www-form-urlencoded`, while the plugin network API only sends JSON or multipart bodies. The plugin therefore sends the form fields inside a JSON string with neutral padding pairs and an explicit form content type; confirm Google's token endpoint tolerates the two extra `pad=pad` pairs.
4. Automatic refresh of an expired access token (`invalid_grant` / `invalid_client` transitions to `needsReauth`) has not been verified against a real Google account; a session may expire and require signing in again.

## Development

```bash
npm install
npm run check && npm test && npm run build
```
