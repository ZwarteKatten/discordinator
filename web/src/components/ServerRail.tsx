import { motion } from "motion/react";
import { MessageCircle } from "lucide-react";
import type { GuildInfo, WatchedChannel } from "../../../shared/types.ts";
import { initials } from "../api.ts";

export const DMS = "@dms";

export function ServerRail({
  guilds,
  selected,
  watched,
  onSelect,
}: {
  guilds: GuildInfo[] | null;
  selected: string;
  watched: WatchedChannel[];
  onSelect: (id: string) => void;
}) {
  const watchedGuilds = new Set(watched.map((w) => w.guildId ?? DMS));
  const item = (id: string, title: string, body: React.ReactNode, i: number) => (
    <motion.button
      key={id}
      className={`rail-item ${selected === id ? "active" : ""}`}
      title={title}
      onClick={() => onSelect(id)}
      initial={{ opacity: 0, x: -16 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: Math.min(i * 0.025, 0.6) }}
      whileHover={{ borderRadius: 16 }}
      whileTap={{ scale: 0.92 }}
    >
      {selected === id && <motion.span layoutId="rail-indicator" className="rail-indicator" />}
      {watchedGuilds.has(id) && <span className="rail-live" />}
      {body}
    </motion.button>
  );

  return (
    <nav className="rail">
      {item(DMS, "Direct messages", <MessageCircle size={22} />, 0)}
      <div className="rail-sep" />
      {guilds === null
        ? Array.from({ length: 6 }, (_, i) => <div key={i} className="rail-item skeleton" />)
        : guilds.map((g, i) => item(g.id, g.name, g.icon ? <img src={g.icon} alt="" /> : <span className="rail-initials">{initials(g.name)}</span>, i + 1))}
    </nav>
  );
}
