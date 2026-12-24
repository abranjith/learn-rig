import { useState } from "react";
import { readBuildNotifications, writeBuildNotifications } from "../../lib/storage.js";

export const notificationsSupported = () => typeof window.Notification === "function";

const allowed = () => notificationsSupported() && Notification.permission === "granted";

/** False when notifications are off, or the browser can't show this one. */
export function showNotification({
  title,
  body,
  tag,
  onClick,
}: {
  title: string;
  body: string;
  /** Open tabs with the same tag share one notification. */
  tag: string;
  onClick: () => void;
}): boolean {
  if (!allowed() || !readBuildNotifications()) return false;
  try {
    const notification = new Notification(title, { body, tag });
    notification.onclick = () => {
      window.focus();
      notification.close();
      onClick();
    };
    return true;
  } catch {
    // Some mobile browsers have the API but refuse the constructor.
    return false;
  }
}

/** The switch for notifications. The browser is asked only when the learner turns it on. */
export function useBuildNotifications() {
  const [on, setOn] = useState(() => allowed() && readBuildNotifications());
  const [blocked, setBlocked] = useState(false);
  async function change(next: boolean) {
    setBlocked(false);
    if (next && Notification.permission !== "granted") {
      const answer = await Notification.requestPermission().catch(() => "denied" as const);
      if (answer !== "granted") {
        setBlocked(true);
        return;
      }
    }
    writeBuildNotifications(next);
    setOn(next);
  }
  return { supported: notificationsSupported(), on, blocked, change };
}
