import { motion } from "motion/react";
import { AtSign, Bot, Brain, Cpu, ShieldCheck, FlaskConical, Hand, MessagesSquare, PencilLine, RefreshCw, Send, SlidersHorizontal, Sparkles, Theater } from "lucide-react";
import { useEffect, useState } from "react";
import type { AppState, ProviderId, SendMode, TriggerMode } from "../../../shared/types.ts";
import { api } from "../api.ts";
import { Button, Card, Field, SecretInput, Segmented, Slider, Switch, useToast } from "./ui.tsx";

export function SettingsPanel({ state, onState }: { state: AppState; onState: (s: AppState) => void }) {
  const c = state.config;
  const toast = useToast();
  const set = async (patch: Record<string, unknown>) => {
    try {
      onState(await api.config(patch));
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const [prompt, setPrompt] = useState(c.systemPrompt);
  const [model, setModel] = useState(c.model);
  const [baseUrl, setBaseUrl] = useState(c.lmBaseUrl);
  const [tag, setTag] = useState(c.aiTag);
  const [blocked, setBlocked] = useState(c.blockedWords);
  const [models, setModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [testing, setTesting] = useState(false);
  useEffect(() => setPrompt(c.systemPrompt), [c.systemPrompt]);
  useEffect(() => setModel(c.model), [c.model]);
  useEffect(() => setBaseUrl(c.lmBaseUrl), [c.lmBaseUrl]);
  useEffect(() => setTag(c.aiTag), [c.aiTag]);
  useEffect(() => setBlocked(c.blockedWords), [c.blockedWords]);
  useEffect(() => setModels([]), [c.provider]);

  const provider = state.providers[c.provider];
  const keySaved = c.has[provider.keyField];
  const keyOptional = provider.needsKey === false;
  const keyPlaceholder =
    c.provider === "silk" ? "sk-… from silkcompute.com" : c.provider === "lmstudio" ? "not needed unless LM Studio asks for one" : "sk-ant-…";

  const loadModels = async () => {
    setLoadingModels(true);
    try {
      const list = await api.models();
      setModels(list);
      toast(`${list.length} models loaded`, "ok");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setLoadingModels(false);
    }
  };

  const test = async () => {
    setTesting(true);
    try {
      const { text } = await api.testAi();
      toast(`🤖 ${text}`, "ok");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="settings">
      <Card title="Brain" icon={<Brain size={18} />} delay={0.05}>
        <Segmented<ProviderId>
          id="provider"
          value={c.provider}
          onChange={(v) => set({ provider: v })}
          options={[
            { value: "anthropic", label: "Anthropic", icon: <Sparkles size={14} /> },
            { value: "silk", label: "Silk Compute", icon: <Bot size={14} /> },
            { value: "lmstudio", label: "LM Studio", icon: <Cpu size={14} /> },
          ]}
        />
        <motion.div key={c.provider} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="stack">
          <Field label={`${provider.label} API key`} hint={keyOptional ? "Optional: only needed if you turned on authentication in LM Studio's server settings." : undefined}>
            <SecretInput saved={keySaved} placeholder={keyPlaceholder} onSave={(v) => set({ [provider.keyField]: v })} />
          </Field>
          {c.provider === "lmstudio" && (
            <Field label="Server URL" hint={<>Where LM Studio's local server listens. Start it in LM Studio's <b>Developer</b> tab and keep <code>/v1</code> on the end.</>}>
              <input
                value={baseUrl}
                placeholder="http://127.0.0.1:1234/v1"
                spellCheck={false}
                onChange={(e) => setBaseUrl(e.target.value)}
                onBlur={() => baseUrl !== c.lmBaseUrl && set({ lmBaseUrl: baseUrl })}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              />
            </Field>
          )}
          <Field
            label="Model"
            right={
              <span className="inline-actions">
                <button className="link" onClick={loadModels} disabled={(!keySaved && !keyOptional) || loadingModels}>
                  <RefreshCw size={13} className={loadingModels ? "spin" : ""} /> load list
                </button>
              </span>
            }
          >
            <input
              list="model-list"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              onBlur={() => model !== c.model && set({ model })}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              placeholder={provider.defaultModel}
              spellCheck={false}
            />
            <datalist id="model-list">
              {models.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </Field>
          <Button onClick={test} loading={testing} disabled={!keySaved && !keyOptional}>
            <FlaskConical size={16} /> Test it
          </Button>
        </motion.div>
      </Card>

      <Card title="Personality" icon={<Theater size={18} />} delay={0.1}>
        <Field label="System prompt" hint={<>Placeholders: <code>{"{username}"}</code> <code>{"{where}"}</code> <code>{"{channel}"}</code> <code>{"{server}"}</code>. The model can answer <code>SKIP</code> to stay quiet.</>}>
          <textarea rows={7} value={prompt} onChange={(e) => setPrompt(e.target.value)} onBlur={() => prompt !== c.systemPrompt && set({ systemPrompt: prompt })} />
        </Field>
        <Field label="Tag on AI messages" hint="Optional. e.g. “🤖” gets appended to everything the AI sends.">
          <input value={tag} placeholder="(none)" onChange={(e) => setTag(e.target.value)} onBlur={() => tag !== c.aiTag && set({ aiTag: tag })} />
        </Field>
        <Switch
          checked={c.aiTagNewline}
          onChange={(v) => set({ aiTagNewline: v })}
          label="Put tag on its own line"
          hint={<>Needed for Discord formatting that only works at the start of a line, like <code>-# sent by ai</code> (small grey text).</>}
        />
        {tag && (
          <div className="tag-preview">
            <span className="hint">Preview</span>
            <div className="tag-preview-msg">
              lmao no way{c.aiTagNewline ? <br /> : " "}
              <TagPreview tag={tag} ownLine={c.aiTagNewline} />
            </div>
          </div>
        )}
      </Card>

      <Card title="Filter" icon={<ShieldCheck size={18} />} delay={0.125}>
        <Switch
          checked={c.slurFilter}
          onChange={(v) => set({ slurFilter: v })}
          label="Block the n-word"
          hint="Tells the model not to, and checks every reply (catches spacing, leetspeak and lookalike letters). A caught reply is retried once, then dropped."
        />
        <Field label="Extra blocked words" hint="One per line or comma-separated. Any AI reply containing one gets retried, then dropped.">
          <textarea rows={2} value={blocked} placeholder="(none)" onChange={(e) => setBlocked(e.target.value)} onBlur={() => blocked !== c.blockedWords && set({ blockedWords: blocked })} />
        </Field>
      </Card>

      <Card title="Behaviour" icon={<SlidersHorizontal size={18} />} delay={0.15}>
        <Field label="Reply when…">
          <Segmented<TriggerMode>
            id="trigger"
            value={c.trigger}
            onChange={(v) => set({ trigger: v })}
            options={[
              { value: "mention", label: "Pinged", icon: <AtSign size={14} /> },
              { value: "all", label: "Anything", icon: <MessagesSquare size={14} /> },
              { value: "manual", label: "Manual", icon: <Hand size={14} /> },
            ]}
          />
        </Field>
        <Field label="Then…">
          <Segmented<SendMode>
            id="sendmode"
            value={c.sendMode}
            onChange={(v) => set({ sendMode: v })}
            options={[
              { value: "draft", label: "Draft first", icon: <PencilLine size={14} /> },
              { value: "auto", label: "Send it", icon: <Send size={14} /> },
            ]}
          />
        </Field>
        <Slider label="Cooldown per channel" value={c.cooldownSec} min={0} max={300} unit="s" onCommit={(v) => set({ cooldownSec: v })} />
        <Slider label="Reply chance" value={c.replyChance} min={0} max={100} unit="%" onCommit={(v) => set({ replyChance: v })} />
        <Slider label="Context messages" value={c.contextMessages} min={5} max={100} onCommit={(v) => set({ contextMessages: v })} />
        <Slider label="Max reply tokens" value={c.maxTokens} min={50} max={1500} step={10} onCommit={(v) => set({ maxTokens: v })} />
        <div className="toggles">
          <Switch checked={c.typingSim} onChange={(v) => set({ typingSim: v })} label="Fake typing" hint="Shows “is typing…” for a beat before sending." />
          <Switch checked={c.replyAsReply} onChange={(v) => set({ replyAsReply: v })} label="Send as a reply" hint="Uses Discord's reply arrow on the message that triggered it." />
          <Switch checked={c.ignoreBots} onChange={(v) => set({ ignoreBots: v })} label="Ignore bots" />
          <Switch checked={c.saveSecrets} onChange={(v) => set({ saveSecrets: v })} label="Remember token & keys" hint="Saved to config.json on this PC." />
        </div>
      </Card>
    </div>
  );
}

/** Rough Discord rendering of the tag: "-# " subtext, "# "/"## "/"### " headers only work at the start of a line. */
function TagPreview({ tag, ownLine }: { tag: string; ownLine: boolean }) {
  const m = tag.match(/^(-#|#{1,3})\s+(.*)$/);
  if (!m || !ownLine) return <span>{tag}</span>;
  const cls = m[1] === "-#" ? "tp-sub" : `tp-h${m[1].length}`;
  return <span className={cls}>{m[2]}</span>;
}
