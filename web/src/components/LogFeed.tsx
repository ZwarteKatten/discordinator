import { AnimatePresence, motion } from "motion/react";
import { Eraser, Terminal } from "lucide-react";
import { useEffect, useRef } from "react";
import type { LogItem } from "../api.ts";

const TAG: Record<string, string> = { info: "info", warn: "warn", error: "err", in: "msg", out: "sent", ai: "ai" };

export function LogFeed({ logs, onClear }: { logs: LogItem[]; onClear: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  useEffect(() => {
    const el = box.current;
    if (el && stick.current) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [logs]);

  return (
    <section className="card log">
      <header className="card-head">
        <h2>
          <Terminal size={18} /> Activity
        </h2>
        <button className="link" onClick={onClear}>
          <Eraser size={13} /> clear
        </button>
      </header>
      <div
        className="log-scroll"
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {logs.length === 0 && <div className="empty">quiet so far…</div>}
        <AnimatePresence initial={false}>
          {logs.map((l) => (
            <motion.div key={l.id} className={`log-line lvl-${l.level}`} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2 }}>
              <span className="log-time">{new Date(l.t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>
              <span className="log-tag">{TAG[l.level] ?? l.level}</span>
              <span className="log-text">{l.text}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </section>
  );
}
