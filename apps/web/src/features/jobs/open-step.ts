import { useCallback, useRef } from "react";
import { useSearchParams } from "react-router";

/** The stage the address had when the page opened, and a way to keep the address up to date. */
export function useOpenStep() {
  const [search, setSearch] = useSearchParams();
  const first = useRef(search.get("step") ?? undefined);
  const setStep = useCallback(
    (id: string, open: boolean) =>
      setSearch(
        (current) => {
          const next = new URLSearchParams(current);
          if (open) next.set("step", id);
          else if (next.get("step") === id) next.delete("step");
          return next;
        },
        { replace: true, preventScrollReset: true },
      ),
    [setSearch],
  );
  return { step: first.current, setStep };
}
