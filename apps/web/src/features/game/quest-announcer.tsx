import type { Today } from "@learn-rig/contract";
import { useEffect, useRef, useState } from "react";
import { goalComplete } from "../../copy/game.js";
import { questTitle } from "./quest-titles.js";
export function QuestAnnouncer({ today }: { today: Today }) {
  const last = useRef(today);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const previous = last.current;
    last.current = today;
    if (today.localDay !== previous.localDay) {
      setMessage("");
      return;
    }
    const done = today.quests.filter(
      (q) => q.done && previous.quests.some((p) => p.key === q.key && !p.done),
    );
    if (done.length) setMessage(done.map((q) => goalComplete(questTitle(q), q.xp)).join(" "));
  }, [today]);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 4000);
    return () => clearTimeout(timer);
  }, [message]);
  return <span aria-live="polite">{message}</span>;
}
