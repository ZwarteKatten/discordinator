# discordMCP

A localhost control panel that lets **Claude** (Anthropic API), a **Silk Compute** model, or a model running locally in **LM Studio** reply in Discord as you. Paste your token, click the channels you want it to watch, pick a brain, hit play.

Everything is TypeScript: a zero-dependency Node server (`server/`) plus a React + Motion panel (`web/`).

> ⚠️ Automating a user account (a "self-bot") breaks Discord's Terms of Service and can get the account banned. Use an alt if you care about your main.

---

## Quick start (Windows)

Needs **Node 22.18+** (Node 24 recommended; it runs `.ts` files directly).

```powershell
cd C:\Users\thesupersupersigma\Desktop\project5\discordMCP
npm install
npm start
```

`npm start` builds the panel and opens http://localhost:7171.

1. Paste your Discord token and hit **Connect**.
2. Pick a server on the left rail and click a channel (the eye lights up green = watched). DMs are under the 💬 button.
3. In **Brain**, pick Anthropic, Silk Compute or LM Studio, paste the API key (LM Studio needs none by default), and hit **Test it**.
4. Hit the big ▶ button.

### Getting your token
Open Discord in a browser → `F12` → **Network** tab → click any channel → pick any request to `discord.com/api` → copy the `Authorization` request header. Treat it like a password: anyone with it is logged in as you.

---

## How it behaves

| Setting | What it does |
|---|---|
| **Reply when: Pinged** | Replies when someone @'s you, replies to one of your messages, or DMs you |
| **Reply when: Anything** | Replies to every message in watched channels (pair with cooldown + reply chance) |
| **Reply when: Manual** | Never on its own; use the ⚡ button on a watched channel |
| **Draft first** | AI writes a draft in the panel, you edit/send/toss it |
| **Send it** | AI sends straight away |
| **Cooldown** | Min seconds between AI messages per channel |
| **Reply chance** | Dice roll per trigger, so it doesn't answer *everything* |
| **Context messages** | How many recent messages the model sees |
| **Tag on AI messages** | Optional suffix like `🤖` on every AI message |
| **Put tag on its own line** | Puts the tag on a new line, so line-start formatting like `-# sent by ai` (small grey text) works |
| **Fake typing** | Shows "is typing…" for a beat first |
| **Send as a reply** | Uses Discord's reply arrow on the triggering message |

| **Block the n-word** | On by default. Tells the model not to, and checks every AI reply (spacing, leetspeak, lookalike letters). A caught reply is retried once, then dropped. Toggle it in the **Filter** card |
| **Extra blocked words** | Your own list; same retry-then-drop behaviour |

The model can answer `SKIP` to stay quiet. It never replies to your own messages (no infinite loops) and `@everyone`/`@here`/role pings are always suppressed.

System prompt placeholders: `{username}`, `{where}`, `{channel}`, `{server}`.

### Providers
- **Anthropic** — `https://api.anthropic.com/v1/messages`, key from console.anthropic.com. Default model `claude-haiku-5-5` (fast and cheap).
- **Silk Compute** — OpenAI-compatible `https://api.silkcompute.com/chat/completions`, key from silkcompute.com. Default model `deepseek-v4.1-flash-1017-uncensored`.
- **LM Studio** — a model running on your own machine, via LM Studio's OpenAI-compatible server at `http://127.0.0.1:1234/v1`. No API key needed (only if you enabled auth in LM Studio). Set **Server URL** in the panel if you changed the port.

Hit **load list** next to Model to pull the provider's model list.

### Running a local model with LM Studio
1. In LM Studio, load a chat model, then open the **Developer** tab and switch on **Start server** (port 1234 by default).
2. In the panel's **Brain** card, pick **LM Studio**. Leave the API key empty unless you turned on authentication in LM Studio's server settings.
3. Hit **load list**, pick the model identifier LM Studio shows (e.g. `qwen2.5-7b-instruct`), then **Test it**.

Keep the server URL pointed at the machine running this app; the request is made by the Node server, not the browser, so `127.0.0.1` works even though the panel is a web page. Small local models are noticeably worse at the `SKIP` instruction and at staying in character, so pair them with **Draft first**.

---

## Commands & flags

```powershell
npm start                    # build panel + run on :7171 and open the browser
npm start -- --port 8080     # different port
npm start -- --no-open       # don't open the browser
npm run serve                # run without rebuilding the panel
npm run dev                  # hot-reload: API on :7171 + Vite on :5173
npm run typecheck            # tsc on server + web
```

Optional env vars (override config.json, never written to disk): `DISCORD_TOKEN`, `ANTHROPIC_API_KEY`, `SILK_API_KEY`, `LMSTUDIO_API_KEY`, `LMSTUDIO_BASE_URL`, `PORT`.

### Secrets
By default your token and API keys live **in memory only** and are forgotten when the server stops. Turn on **Remember token & keys** to save them in `config.json` (gitignored). Non-secret settings (prompt, sliders, watched channels) are always saved there.

The server binds to `127.0.0.1` only and rejects requests from other origins/hosts, so random websites can't drive your account through it.

---

## Layout

```
server/
  server.ts    HTTP API + SSE + static panel, CLI flags
  discord.ts   Discord REST + gateway client (no deps; Node's built-in fetch/WebSocket)
  bot.ts       auto-reply engine: triggers, cooldowns, prompt building, drafts
  ai.ts        Anthropic + Silk Compute + LM Studio providers
  filter.ts    n-word / blocked-word output filter
  config.ts    load/save/validate config.json
shared/
  types.ts     types shared by server + panel
web/
  src/         React panel (App, components/, styles.css)
brainstorm.md  design doc / decision log
```

License: not chosen yet (see brainstorm.md). © thesupersupersigma
