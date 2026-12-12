# Wake and Mistake ☕

A minimalist, dark-mode, ChatGPT-style chat app with three personas:

| Persona | Voice |
|---|---|
| **Sara** | Sharp, witty sarcasm and dry humour, but still answers properly |
| **Preetum** | Clear, helpful, well-structured, high-quality answers |
| **Gayrathe** | Simple, playful explanations a child would understand (ELI5) |

- **Frontend:** plain HTML + ES modules + Tailwind (CDN), served as-is by GitHub Pages. No build step.
- **Auth:** Firebase Email/Password, sign-ups disabled, single allowed account.
- **Backend:** a Cloudflare Worker that verifies the Firebase ID token, checks the allowed email, adds the hidden persona prompt and streams the reply from the AI model.
- **Storage:** chat history lives only in the browser's `localStorage`.

```
.
├── index.html          UI (login gate + chat)
├── app.js              Auth, chat history, Markdown, streaming
├── firebase-config.js  Public Firebase config + Worker URL
├── manifest.webmanifest, sw.js, icons/   PWA install support
├── _config.yml         Keeps worker/ and README off the Pages site
└── worker/
    ├── index.js        Cloudflare Worker
    ├── prompts.example.md  Template for prompts.md (the real file is git-ignored)
    └── wrangler.toml   Worker config (vars, .md import rule)
```

---

## How it stays locked down

1. Public sign-ups are disabled in Firebase, so only the account you create can sign in.
2. After sign-in the page checks the email is `reception@cowgatehostel.co.uk`; any other account is signed out immediately with "Unauthorized account".
3. Every request to the Worker carries `Authorization: Bearer <Firebase ID token>`. The Worker verifies the RS256 signature against Google's published keys, plus issuer, audience, expiry and issued-at, then checks the email. Failures get `401` or `403` and never reach the AI model.
4. The AI API key is a Worker secret. The browser only sends a persona id (`sara`, `preetum`, `gayrathe`); the prompt text is added server-side, so it can't be changed from the page.

> The real persona prompts (`worker/prompts.md`) are kept out of this repository (it's in `.gitignore`). `worker/prompts.example.md` shows the format.

---

## Setup

All commands are for **Windows PowerShell**. You need [Node.js](https://nodejs.org) 18+ and [Git](https://git-scm.com).

### 1. Firebase: create the single user and disable sign-ups

1. Open the [Firebase console](https://console.firebase.google.com/) and pick the **wake-mistake** project.
2. **Build → Authentication → Sign-in method**: enable **Email/Password** (leave "Email link" off).
3. **Authentication → Users → Add user**: enter `reception@cowgatehostel.co.uk` and a strong password.
4. **Authentication → Settings → User actions**: untick **Enable create (sign-up)** (and optionally **Enable deletion**), then **Save**. Now nobody can register from the client.
5. **Authentication → Settings → Authorized domains**: add `kieranpatton01.github.io` (and your custom domain later). `localhost` is there by default.

The values in `firebase-config.js` are the project's public web config; they are meant to be in the browser.

### 2. AI API key

Create a free API key in your AI provider's console. Keep it handy for step 3. Never commit it.

### 3. Deploy the Cloudflare Worker

First create the prompts file from the template (skip this if you already have your own `worker/prompts.md`):

```powershell
copy worker\prompts.example.md worker\prompts.md
```

Then:

```powershell
cd worker
npx wrangler login
```

```powershell
npx wrangler secret put GEMINI_API_KEY
```

(paste the key when prompted; if the Worker doesn't exist yet Wrangler offers to create it, answer **Y**)

```powershell
npx wrangler deploy
```

`wrangler deploy` prints the Worker URL, e.g. `https://wake-and-mistake.<your-subdomain>.workers.dev`.
Put it in `firebase-config.js`:

```js
export const WORKER_URL = "https://wake-and-mistake.<your-subdomain>.workers.dev";
```

Settings live in `worker/wrangler.toml` under `[vars]`:

| Var | Purpose |
|---|---|
| `ALLOWED_ORIGINS` | Comma-separated sites allowed to call the Worker. Add your custom domain here, then `npx wrangler deploy`. Localhost is not allowed in production; for local testing set `ALLOWED_ORIGINS` in `worker/.dev.vars`. |
| `ALLOWED_EMAIL` | The one account the Worker accepts. |
| `FIREBASE_PROJECT_ID` | Firebase project whose tokens are accepted. |
| `GEMINI_MODEL` | Model id (default is a fast free-tier model, about 0.5s to the first word). |
| `GEMINI_THINKING_LEVEL` | `minimal`, `low`, `medium` or `high` (not every model supports every level). `minimal` is fastest. Leave empty for the model default. |

### 4. Publish on GitHub Pages

Create an empty public repo called `wakenmistake` at <https://github.com/new>, then from the project folder (one level above `worker`):

```powershell
git init -b main
```

```powershell
git add .
```

```powershell
git commit -m "Wake and Mistake"
```

```powershell
git remote add origin https://github.com/KieranPatton01/wakenmistake.git
```

```powershell
git push -u origin main
```

Then on GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` / `(root)` → Save**.
After a minute the app is live at <https://kieranpatton01.github.io/wakenmistake/>.

---

## Editing the personas

Edit `worker/prompts.md`. Each `## Name` heading is one persona; the heading must match the id (`Sara`, `Preetum`, `Gayrathe`, case-insensitive). Then:

```powershell
cd worker
npx wrangler deploy
```

An unknown persona id falls back to Preetum.

## Running locally

Terminal 1, the Worker on port 8787 (put `GEMINI_API_KEY=your-key` and `ALLOWED_ORIGINS="http://localhost:5500"` in `worker/.dev.vars`, which is git-ignored, and add `http://localhost:8787` to the page's Content-Security-Policy `connect-src` while testing):

```powershell
cd worker
npx wrangler dev
```

Terminal 2, the page (any static server and port works):

```powershell
npx serve . -l 5500
```

Open <http://localhost:5500>. On localhost the page uses the deployed Worker; add `?worker=local` to the URL to use the `wrangler dev` one instead.

## Installing as an app (PWA)

Open the site in Edge or Chrome and click the **Install** icon in the address bar (or menu → Apps → Install Wake and Mistake). Then right-click its taskbar icon → **Pin to taskbar**.

Browsers only offer install on `https://` sites or `http://localhost`. A LAN address like `http://192.168.x.x:5500` won't offer it, so install from GitHub Pages (or localhost) instead.

## Using a custom domain later

1. Add the domain in GitHub **Settings → Pages → Custom domain**.
2. Add it to Firebase **Authentication → Settings → Authorized domains**.
3. Add `https://your-domain` to `ALLOWED_ORIGINS` in `worker/wrangler.toml` and run `npx wrangler deploy`.

## Notes

- Chats are stored per browser. Clearing site data or using another device starts fresh.
- Replies stream token by token; press the square button to stop a reply.
- The free tier has rate limits. If you hit one, the error is shown in the chat.

## License

MIT
