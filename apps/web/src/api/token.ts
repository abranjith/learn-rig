const KEY = "learn-rig.session-token";

export { SESSION_EXPIRED } from "../copy/shell.js";

export function readSessionToken(): string | undefined {
  const params = new URLSearchParams(window.location.hash.slice(1));
  if (!params.has("token")) return window.sessionStorage.getItem(KEY) ?? undefined;
  const token = params.get("token");
  window.history.replaceState(
    window.history.state,
    "",
    window.location.pathname + window.location.search,
  );
  if (token) window.sessionStorage.setItem(KEY, token);
  else window.sessionStorage.removeItem(KEY);
  return token || undefined;
}
