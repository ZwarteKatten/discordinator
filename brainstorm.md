# discordMCP — Brainstorm & Design Doc

> A localhost panel that logs into Discord with your user token, lets you pick
> servers/channels/DMs, and has an AI (Claude or a Silk Compute model) reply as
> you. Mostly for the bit. The core tension: it has to be funny and fast to set
> up, while not getting the account nuked or leaking the token.
>
> This doc is a living record. Nothing gets deleted — ideas move between
> sections as decisions get made. Add a date when you move something.

Last updated: 2026-11-30

---

## 0. The Core Framing (read this first)

You run `npm start`, a dark animated panel opens on localhost. Paste token →
see your servers as a Discord-style rail → click channels to "watch" them →
pick Anthropic or Silk Compute, paste a key → press play. When a trigger fires
(ping, any message, or the ⚡ button), the app pulls recent messages, hands them
to the model with a "you are {username}" prompt, and either drafts the reply
for you to approve or sends it straight away.

It's technically a **self-bot** (automating a user account). That breaks
Discord's ToS; the risk is a ban on whichever account you use. Everything
below is designed around "local only, never leak the token, don't spam."

The folder is called `discordMCP`, but v0 is **not** an MCP server; see 4.1.

---

## 1. Accepted Decisions

### 1.1 Whole app in TypeScript, zero-dep server
**Decision: Node server written in TS and run directly with Node's built-in
type stripping (Node 22.18+/24), no build step for the server. No runtime
dependencies on the server side.**
- Node 22+ has `fetch` and `WebSocket` built in, so Discord REST + gateway
  need no libraries.
- Server code is "erasable TS only" (no enums / parameter properties) so
  Node can run it as-is. `tsc --noEmit` is for type checking only.
- Rejected: `discord.js-selfbot-v13` and similar (see 3).

### 1.2 Talk to Discord directly (REST + gateway)
**Decision: Hand-written minimal client in `server/discord.ts`.**
- REST for listing guilds/channels/DMs, fetching context, sending, typing.
- Gateway (v10, JSON, no compression) for live `MESSAGE_CREATE`, with
  heartbeat, zombie detection, resume, and reconnect.
- On watch, sends gateway op 14 (lazy guild subscribe) so big servers still
  stream events.
- 429s are retried using `retry_after`.

### 1.3 Providers: Anthropic + Silk Compute
**Decision: Two providers, picked in the panel. Each has its own saved key.**
- Anthropic: `POST /v1/messages`, `x-api-key`, `anthropic-version: 2023-06-01`.
  Default model `claude-haiku-5-5` (fast/cheap is right for chat replies).
- Silk Compute (2026-11-30, added at Super's request mid-build): checked their
  docs. It's OpenAI-compatible at `https://api.silkcompute.com`
  (`/chat/completions`, `/models`, Bearer auth). It also serves the Anthropic
  format at `/v1/messages`, but the OpenAI path is their documented default, so
  we use that. Default model `deepseek-v4.1-flash-1017-uncensored`.
- "load list" pulls `/models` from either provider; the model field is free
  text with suggestions so new models work without a code change.

### 1.4 Prompt shape: one system + one user message
**Decision: The chat log goes in a single user message as a `<chat>`
transcript (`[Name (you)]: text`), plus a system prompt with placeholders.**
- Avoids Anthropic's strict user/assistant alternation, which a real group
  chat would break constantly (multiple people in a row, you in a row).
- Same shape works for both providers.
- Model can answer `SKIP` to stay quiet. Output is tidied: strips an echoed
  `Name:` prefix, wrapping quotes and code fences; capped at Discord's 2000 chars.

### 1.5 Triggers, pacing, and send modes
**Decision: Trigger = Pinged (default) / Anything / Manual. Send mode = Draft
first (default) / Auto send. Plus per-channel cooldown, reply-chance dice,
context size, max tokens, fake typing, send-as-reply, ignore bots.**
- "Pinged" = @mention, reply to your message, or any DM.
- One generation per channel at a time (no pile-ups).
- Never replies to your own messages (infinite-loop guard).
- Draft is the default so the first run can't embarrass anyone; flip to
  auto when you're confident in the prompt.

### 1.6 Safety rails
**Decision:**
- Server binds `127.0.0.1` only; rejects requests whose Host/Origin isn't
  localhost, and POSTs need an `X-DMCP: 1` header (forces a CORS preflight
  nobody answers). Stops random websites from driving your account.
- Secrets (token, API keys) stay in memory unless "Remember" is on; never sent
  to the browser (UI only sees "saved: yes/no").
- `allowed_mentions: { parse: [] }` on every send, so the AI can't
  `@everyone`, `@here`, or role-ping. Replies still ping the person replied to.
- Optional `aiTag` suffix (e.g. 🤖), off by default — see 4.3.
- All server/channel/user names are rendered as text in React (no HTML
  injection from hostile server names).

### 1.7 Panel: React + Vite + Motion
**Decision (2026-11-30): React 19 + Vite + `motion` + `lucide-react`.
`npm start` builds the panel then serves it from the Node server;
`npm run dev` runs Vite (5173) + API (7171) with hot reload.**
- Started as a single vanilla `index.html`; Super asked for the whole app in
  TS with React and animations, so it was swapped before shipping (see 3).
- Look: dark glass cards, drifting gradient blobs, Discord-style server rail
  with an animated active indicator, spring toggles, segmented controls with a
  sliding pill, staggered channel lists, pulsing play button when live,
  drafts that slide in/out, live activity log over SSE.
- Live updates go over Server-Sent Events (`/api/events`), not polling.
- Types shared between server and panel live in `shared/types.ts`.

### 1.6a Output filter (n-word + custom blocked words)
**Decision (2026-11-30): Filter on by default, toggle in a "Filter" card.**
- Prompted by someone in the server baiting it with a "what did Randy Marsh
  say on Wheel of Fortune" question; the Silk models are uncensored, so a
  prompt alone isn't enough.
- Two layers: a hard rule appended to the system prompt, plus a check on the
  model's output before it's drafted or sent. Caught → retry once with a
  nudge → still caught → dropped, nothing sent.
- Matching normalizes first (lowercase, strip accents and zero-width chars,
  map Cyrillic/Greek lookalikes and leetspeak) and allows up to 2 separator
  chars between letters, so "n i g g a" and "n.i.g.g.e.r" are caught. It requires
  no letter right before the "n", so "trigger"/"bigger"/"snigger" pass, and
  single-g "niger"/"nigeria" pass. Tested on 28 should-catch/should-pass strings.
- Logs mask caught words (█) so they don't sit in the activity log.
- User-defined extra blocked words (one per line), same behaviour.
- Only AI output is filtered; text you type into a draft yourself is yours.

### 1.8 Config storage
**Decision: `config.json` next to the app (gitignored).** Non-secret settings
always saved; secrets only with "Remember". Env vars `DISCORD_TOKEN`,
`ANTHROPIC_API_KEY`, `SILK_API_KEY` override and are never written.

---

## 2. Under Consideration

- **Style cloning** — pull your own recent messages from the channel and feed
  them to the model as voice examples so it actually sounds like you. Probably
  the single biggest "funny" upgrade.
- **Per-channel personas** — different system prompt / model per watched
  channel (unhinged in #memes, normal in DMs).
- **Image understanding** — send attached images to the model (both providers
  support vision on some models).
- **Reactions** — let the model react with an emoji instead of (or as well
  as) replying.
- **Packaging** — single-exe via Node SEA or a Tauri wrapper so it runs
  without `npm install`.
- **Channel permission filtering** — hide channels you can't read (needs
  computing overwrites from roles); right now they show, and fail on use.
- **Threads & forum posts** — currently only text, voice-text, announcement,
  DMs and group DMs.

---

## 3. Rejected Ideas

- **`discord.js-selfbot-v13` / other self-bot libraries.** Heavy, often
  unmaintained, and they hide what's being sent. The raw client is ~250 lines
  and does exactly what we need. See 1.2.
- **A real bot account (bot token).** Can't speak as you, which is the whole
  joke.
- **Multi-turn chat history for Anthropic.** Breaks on group chats because of
  role alternation. See 1.4.
- **Vanilla single-file HTML panel.** (2026-11-30) First pass; replaced by
  React + Motion at Super's request for a nicer, animated UI. See 1.7.
- **Mimicking the Discord client's fingerprint (super-properties headers,
  etc.).** That's detection evasion and not worth maintaining; we send a normal
  browser UA and that's it.

---

## 4. Open Questions

- **4.1 Name / MCP.** Folder is `discordMCP`, but this isn't an MCP server.
  Rename it, or also expose an MCP server (read channels, send messages) so
  Claude Desktop/Code can drive Discord directly?
- **4.2 Style cloning?** Build it next (see 2)?
- **4.3 AI tag default.** Off right now. Keep off, or default to 🤖 so friends
  can tell?
- **4.4 Account.** Main or alt? Affects how aggressive defaults should be.
- **4.5 License / sharing.** Keep private, or publish on GitHub (and under
  which license)? Self-bot repos are common, but it's still a ToS-breaking tool.

---

## 5. Change Log

- **2026-11-30**: Added the output filter (1.6a). Better logging: incoming
  messages marked "← pinged you" / "← replied to you", a warning when you're
  pinged while the AI is stopped, and API errors in the activity log. (First
  real run "didn't reply" because ▶ was never pressed.)
- **2026-11-30**: Doc created. v0 built: TS server (Discord REST + gateway,
  Anthropic + Silk Compute providers, trigger/draft engine, localhost-only
  API), React + Motion panel. Tested end to end against a mocked Discord +
  Anthropic (ping → draft → send, auto mode, tag suffix, CSRF guard, no
  secrets leaked to browser or disk). Not yet tested against real Discord.
