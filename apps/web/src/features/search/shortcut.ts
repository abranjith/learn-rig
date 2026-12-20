/** True on Apple platforms, where the shortcut is ⌘ K. */
export function isApplePlatform(nav: Navigator | undefined = globalThis.navigator) {
  const platform =
    (nav as (Navigator & { userAgentData?: { platform?: string } }) | undefined)?.userAgentData
      ?.platform ??
    nav?.platform ??
    "";
  return /mac|iphone|ipad|ipod/i.test(platform);
}

/** The shortcut text for this platform. */
export function shortcutLabel() {
  return isApplePlatform() ? "⌘ K" : "Ctrl K";
}
