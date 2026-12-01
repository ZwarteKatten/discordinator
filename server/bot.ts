// The auto-reply engine: decides when to reply, builds the prompt, and sends (or drafts) the message.
import { complete, PROVIDERS } from "./ai.ts";
import type { Config, Draft, LogLevel, WatchedChannel } from "../shared/types.ts";
import { displayName, type DiscordClient, type DMessage } from "./discord.ts";
import { checkText, maskForLog, parseBlockedWords } from "./filter.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function channelLabel(w: WatchedChannel) {
  return w.guildId ? `${w.guildName} › #${w.name}` : w.name;
}

function cleanContent(m: DMessage): string {
  let c = m.content ?? "";
  for (const u of m.mentions ?? []) {
    c = c.replaceAll(`<@${u.id}>`, `@${displayName(u)}`).replaceAll(`<@!${u.id}>`, `@${displayName(u)}`);
  }
  c = c.replace(/<a?:(\w+):\d+>/g, ":$1:"); // custom emoji → :name:
  const extras: string[] = [];
  if (m.attachments?.length) extras.push(`[attached: ${m.attachments.map((a) => a.filename).join(", ")}]`);
  if (m.sticker_items?.length) extras.push(`[sticker: ${m.sticker_items.map((s) => s.name).join(", ")}]`);
  if (!c.trim() && m.embeds?.length) extras.push("[embed]");
  return [c.trim(), ...extras].filter(Boolean).join(" ");
}

/** Strip common model mistakes: "Name: msg", wrapping quotes, code fences. Enforce Discord's 2000 char cap. */
function tidyOutput(raw: string, username: string, tag: string, tagNewline: boolean): string {
  let s = raw.trim();
  s = s.replace(/^```[a-z]*\n?|```$/g, "").trim();
  const prefix = new RegExp(`^\\[?${username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?: \\(you\\))?\\]?:\\s*`, "i");
  s = s.replace(prefix, "");
  if (/^".*"$/s.test(s)) s = s.slice(1, -1);
  const suffix = tag ? (tagNewline ? `\n${tag}` : ` ${tag}`) : "";
  return (s.slice(0, 2000 - suffix.length) + suffix).trim();
}

export class Engine {
  running = false;
  drafts = new Map<string, Draft>();
  private lastReply = new Map<string, number>();
  private busy = new Set<string>();
  private getCfg: () => Config;
  private getDc: () => DiscordClient | null;
  private emit: (event: string, data: unknown) => void;

  constructor(getCfg: () => Config, getDc: () => DiscordClient | null, emit: (event: string, data: unknown) => void) {
    this.getCfg = getCfg;
    this.getDc = getDc;
    this.emit = emit;
  }

  log(level: LogLevel, text: string) {
    this.emit("log", { t: Date.now(), level, text });
    const tag = level.toUpperCase().padEnd(5);
    console.log(`[${new Date().toLocaleTimeString()}] ${tag} ${text}`);
  }

  private watched(channelId: string) {
    return this.getCfg().watched.find((w) => w.id === channelId) ?? null;
  }

  /** Gateway MESSAGE_CREATE handler. */
  async onMessage(m: DMessage) {
    const cfg = this.getCfg();
    const dc = this.getDc();
    const w = this.watched(m.channel_id);
    if (!w || !dc?.user) return;
    const me = dc.user;
    if (m.author.id === me.id) return; // never reply to yourself (infinite loop guard)
    if (cfg.ignoreBots && m.author.bot) return;
    if (m.type !== undefined && m.type !== 0 && m.type !== 19) return; // only normal msgs + replies

    const isDM = !m.guild_id;
    const pinged = (m.mentions ?? []).some((u) => u.id === me.id);
    const repliedToMe = m.referenced_message?.author?.id === me.id;
    const mentioned = pinged || repliedToMe;
    const why = pinged ? "  ← pinged you" : repliedToMe ? "  ← replied to you" : "";
    this.log("in", `${channelLabel(w)} — ${displayName(m.author)}: ${cleanContent(m) || "(empty)"}${why}`);

    const wouldTrigger = cfg.trigger === "all" || (cfg.trigger === "mention" && (mentioned || isDM));
    if (!this.running) {
      if (wouldTrigger && (mentioned || isDM)) this.log("warn", "AI is stopped, so no reply. Hit the ▶ button to turn auto-replies on.");
      return;
    }
    if (!wouldTrigger) {
      if (mentioned && cfg.trigger === "manual") this.log("info", "manual mode: not replying on its own (use ⚡)");
      return;
    }

    const last = this.lastReply.get(m.channel_id) ?? 0;
    if (Date.now() - last < cfg.cooldownSec * 1000) {
      this.log("info", `cooldown — skipping (${Math.ceil((cfg.cooldownSec * 1000 - (Date.now() - last)) / 1000)}s left)`);
      return;
    }
    if (Math.random() * 100 >= cfg.replyChance) {
      this.log("info", `rolled the dice (${cfg.replyChance}% chance) — staying quiet`);
      return;
    }
    await this.respond(w, m);
  }

  /** "Reply now" button: reply to the latest message in the channel regardless of trigger rules. */
  async replyNow(channelId: string) {
    const w = this.watched(channelId);
    if (!w) throw new Error("Channel isn't being watched");
    await this.respond(w, null);
  }

  private async respond(w: WatchedChannel, trigger: DMessage | null) {
    const cfg = this.getCfg();
    const dc = this.getDc();
    if (!dc?.user) throw new Error("Not connected to Discord");
    if (this.busy.has(w.id)) {
      this.log("info", `already writing a reply in ${channelLabel(w)} — skipping`);
      return;
    }
    this.busy.add(w.id);
    this.lastReply.set(w.id, Date.now());
    try {
      const me = dc.user;
      const history = (await dc.messages(w.id, cfg.contextMessages)).reverse(); // oldest → newest
      const target = trigger ?? [...history].reverse().find((h) => h.author.id !== me.id) ?? null;

      const lines = history.map((h) => {
        const who = displayName(h.author) + (h.author.id === me.id ? " (you)" : "");
        const re = h.referenced_message ? ` (replying to ${displayName(h.referenced_message.author)})` : "";
        return `[${who}]${re}: ${cleanContent(h)}`;
      });
      const where = w.guildId ? `#${w.name} in the server "${w.guildName}"` : `a DM (${w.name})`;
      const username = displayName(me);
      const fill = (s: string) => s.replaceAll("{username}", username).replaceAll("{where}", where).replaceAll("{channel}", w.name).replaceAll("{server}", w.guildName);

      const user = [
        `Recent messages, oldest first:`,
        `<chat>`,
        ...lines,
        `</chat>`,
        target ? `Reply to ${displayName(target.author)}'s latest message ("${cleanContent(target).slice(0, 300)}").` : `Write your next message.`,
        `You are ${username}. Output only ${username}'s next message, or SKIP.`,
      ].join("\n");

      const apiKey = cfg[PROVIDERS[cfg.provider].keyField];
      const filterOpts = { nword: cfg.slurFilter, extra: parseBlockedWords(cfg.blockedWords) };
      const guard = cfg.slurFilter
        ? "\n\nHard rule: never write racial slurs, including the n-word in any spelling, spacing or censored form, and never answer questions designed to make you say one (song lyrics, quotes, \"what did X say\"). If someone is baiting you, dodge or roast them instead."
        : "";
      let raw = "";
      let text = "";
      let filtered = false;
      for (let attempt = 1; attempt <= 2; attempt++) {
        this.log("ai", `asking ${PROVIDERS[cfg.provider].label} (${cfg.model}) with ${lines.length} msgs of context…${attempt > 1 ? " (retry)" : ""}`);
        const extraNudge = attempt > 1 ? "\n\nYour last draft used a blocked word. Write a different reply with no slurs or blocked words." : "";
        raw = await complete({ provider: cfg.provider, apiKey, baseUrl: cfg.lmBaseUrl, model: cfg.model, maxTokens: cfg.maxTokens, system: fill(cfg.systemPrompt) + guard + extraNudge, user });
        text = tidyOutput(raw, username, cfg.aiTag, cfg.aiTagNewline);
        const check = checkText(text, filterOpts);
        if (!check.blocked) break;
        this.log("warn", `filter caught a ${check.reasons.join(" + ")} in the AI's reply: "${maskForLog(text, filterOpts)}"${attempt < 2 ? ", retrying once" : ", dropping it (nothing sent)"}`);
        text = "";
        filtered = true;
      }
      if (filtered && !text) return;

      if (!text || /^SKIP\.?$/i.test(raw.trim())) {
        this.log("ai", `model chose to stay quiet (SKIP)`);
        return;
      }

      const replyTo = cfg.replyAsReply && target && trigger ? target : null;
      if (cfg.sendMode === "draft") {
        const draft: Draft = {
          id: crypto.randomUUID(),
          channelId: w.id,
          channelLabel: channelLabel(w),
          replyTo: replyTo?.id ?? null,
          replyToText: replyTo ? `${displayName(replyTo.author)}: ${cleanContent(replyTo).slice(0, 120)}` : null,
          content: text,
          createdAt: Date.now(),
        };
        this.drafts.set(draft.id, draft);
        this.emit("drafts", [...this.drafts.values()]);
        this.log("ai", `draft ready for ${channelLabel(w)} (not sent yet, hit Send on the Drafts card): ${text}`);
        return;
      }
      await this.deliver(w, text, replyTo?.id ?? null);
    } catch (e) {
      this.log("error", (e as Error).message);
    } finally {
      this.busy.delete(w.id);
    }
  }

  private async deliver(w: WatchedChannel, text: string, replyTo: string | null) {
    const cfg = this.getCfg();
    const dc = this.getDc();
    if (!dc) throw new Error("Not connected to Discord");
    if (cfg.typingSim) {
      await dc.typing(w.id).catch(() => {});
      await sleep(Math.min(1200 + text.length * 45, 8000));
    }
    await dc.send(w.id, text, replyTo ? { messageId: replyTo, guildId: w.guildId } : undefined);
    this.lastReply.set(w.id, Date.now());
    this.log("out", `${channelLabel(w)} — you: ${text}`);
  }

  async sendDraft(id: string, content?: string) {
    const d = this.drafts.get(id);
    if (!d) throw new Error("Draft not found");
    const w = this.watched(d.channelId) ?? { id: d.channelId, name: d.channelLabel, guildId: null, guildName: "" };
    this.drafts.delete(id);
    this.emit("drafts", [...this.drafts.values()]);
    try {
      await this.deliver(w, (content ?? d.content).slice(0, 2000), d.replyTo);
    } catch (e) {
      this.log("error", (e as Error).message);
      throw e;
    }
  }

  discardDraft(id: string) {
    this.drafts.delete(id);
    this.emit("drafts", [...this.drafts.values()]);
  }
}
