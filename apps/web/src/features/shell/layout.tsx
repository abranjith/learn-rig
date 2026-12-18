import { Button, Icon, Kbd } from "@learn-rig/ui";
import { lazy, Suspense, useCallback, useRef, useState } from "react";
import { Link, NavLink, Outlet, ScrollRestoration } from "react-router";
import { useSearchShortcut } from "../search/use-search-shortcut.js";
import { ProgressHeader } from "./progress-header.js";

const SearchDialog = lazy(async () => ({
  default: (await import("../search/search-dialog.js")).SearchDialog,
}));

export function Layout() {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchMounted, setSearchMounted] = useState(false);
  const trigger = useRef<HTMLElement | null>(null);
  const setOpen = useCallback((open: boolean) => {
    if (open) {
      trigger.current = document.activeElement as HTMLElement | null;
      setSearchMounted(true);
    }
    setSearchOpen(open);
  }, []);
  useSearchShortcut(searchOpen, setOpen);
  return (
    <div className="min-h-screen bg-surface text-fg">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3">
          <Link className="font-display text-xl font-bold" to="/">
            learn-rig
          </Link>
          <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-4">
            <NavLink to="/" end>
              Library
            </NavLink>
            <ProgressHeader />
            <NavLink to="/jobs" className="inline-flex items-center gap-1.5">
              <Icon name="jobs" size="sm" /> Jobs
            </NavLink>
            <NavLink to="/settings">Settings</NavLink>
            <Button variant="outline" onClick={() => setOpen(true)} aria-haspopup="dialog">
              <Icon name="search" size="sm" />
              Search <Kbd aria-hidden="true">Ctrl K</Kbd>
            </Button>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl bg-surface px-4 py-8">
        <Outlet />
      </main>
      <ScrollRestoration getKey={(location) => location.key} />
      {searchMounted && (
        <Suspense fallback={null}>
          <SearchDialog
            open={searchOpen}
            onOpenChange={setOpen}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (trigger.current?.isConnected) trigger.current.focus();
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
