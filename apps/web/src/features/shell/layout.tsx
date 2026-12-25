import { Icon, type IconName, SearchField } from "@learn-rig/ui";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Link, NavLink, Outlet, ScrollRestoration } from "react-router";
import { useToday } from "../../api/queries.js";
import { searchCopy } from "../../copy/search.js";
import { shellCopy } from "../../copy/shell.js";
import * as paths from "../../routes/paths.js";
import { BuildAlerts } from "../build/build-alerts.js";
import { BuildChip } from "../build/build-chip.js";
import { LevelUpProvider } from "../game/level-up-hold.js";
import { LevelUpWatcher } from "../game/level-up-watcher.js";
import { shortcutLabel } from "../search/shortcut.js";
import { useSearchShortcut } from "../search/use-search-shortcut.js";
import { JourneyChip } from "./journey-chip.js";
import { SettingsMenu } from "./settings-menu.js";
import { ToastProvider } from "./toast-provider.js";

const loadSearchDialog = () => import("../search/search-dialog.js");
const SearchDialog = lazy(async () => ({ default: (await loadSearchDialog()).SearchDialog }));

/**
 * Fetches the search dialog's code once the page is idle, so the first shortcut opens it at once
 * and no typed character is lost while it loads.
 */
function usePreloadSearch() {
  useEffect(() => {
    const preload = () => void loadSearchDialog();
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(preload, { timeout: 2000 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = window.setTimeout(preload, 500);
    return () => window.clearTimeout(timer);
  }, []);
}

/** The icon always shows. A phone has no room for the word, which then stays in the name. */
function NavText({ icon, children }: { icon: IconName; children: string }) {
  return (
    <>
      <Icon name={icon} size="sm" />
      <span className="sr-only @md:not-sr-only">{children}</span>
    </>
  );
}

const navLink = ({ isActive }: { isActive: boolean }) =>
  `inline-flex h-11 items-center gap-2 rounded-lg px-3 font-semibold outline-none motion-fast transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-ring ${isActive ? "bg-surface-sunken text-fg" : "text-fg-muted"}`;

function ReviewLink() {
  const due = useToday().data?.due.total ?? 0;
  return (
    <NavLink
      to={paths.review()}
      className={navLink}
      aria-label={due > 0 ? shellCopy.reviewDue(due) : undefined}
    >
      <NavText icon="review">{shellCopy.review}</NavText>
      {due > 0 && (
        <span className="rounded-full bg-hl-sky-soft px-2 text-[13px] text-fg">{due}</span>
      )}
    </NavLink>
  );
}

/** The shell: a three-part header (navigation, search, journey and settings) and the page. */
export function Layout() {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchMounted, setSearchMounted] = useState(false);
  const setOpen = useCallback((open: boolean) => {
    if (open) setSearchMounted(true);
    setSearchOpen(open);
  }, []);
  useSearchShortcut(searchOpen, setOpen);
  usePreloadSearch();
  return (
    <ToastProvider>
      <LevelUpProvider>
        <div className="min-h-screen bg-bg text-fg">
          <header className="@container border-b border-border bg-surface">
            <div className="group/bar mx-auto grid max-w-6xl grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-4 py-3 @3xl:grid-cols-[auto_minmax(0,1fr)_auto]">
              <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-4">
                <Link
                  className="rounded-md font-display text-xl font-bold outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  to={paths.home()}
                >
                  {shellCopy.learnRig}
                </Link>
                <nav aria-label={shellCopy.mainNavigation} className="flex items-center gap-1">
                  <NavLink to={paths.home()} end className={navLink}>
                    <NavText icon="home">{shellCopy.home}</NavText>
                  </NavLink>
                  <ReviewLink />
                  {/* On a narrow window, Activity is only in Settings and more. */}
                  <div className="hidden @3xl:block">
                    <NavLink to={paths.activity()} className={navLink}>
                      <NavText icon="jobs">{shellCopy.activity}</NavText>
                    </NavLink>
                  </div>
                </nav>
              </div>
              <div className="col-span-2 row-start-2 group-has-data-[slot=build-chip]/bar:col-span-1 @3xl:col-span-1 @3xl:col-start-2 @3xl:row-start-1 @3xl:w-full @3xl:max-w-[560px] @3xl:justify-self-center">
                <SearchField
                  label={searchCopy.field}
                  shortcut={shortcutLabel()}
                  onOpen={() => setOpen(true)}
                />
              </div>
              {/* The first row is full on a phone, so the build chip goes beside the search there. */}
              <div className="contents @3xl:col-start-3 @3xl:row-start-1 @3xl:flex @3xl:items-center @3xl:justify-end @3xl:gap-2">
                <BuildChip className="col-start-2 row-start-2 justify-self-end" />
                <div className="col-start-2 row-start-1 flex items-center justify-end gap-2">
                  <JourneyChip />
                  <SettingsMenu />
                </div>
              </div>
            </div>
          </header>
          <main className="mx-auto max-w-6xl px-4 py-8">
            <Outlet />
          </main>
          <ScrollRestoration getKey={(location) => location.key} />
          {searchMounted && (
            <Suspense fallback={null}>
              <SearchDialog open={searchOpen} onOpenChange={setOpen} />
            </Suspense>
          )}
        </div>
        <LevelUpWatcher />
        <BuildAlerts />
      </LevelUpProvider>
    </ToastProvider>
  );
}
