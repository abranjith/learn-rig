import { Toast } from "@learn-rig/ui";
import { createContext, type ReactNode, useCallback, useContext, useState } from "react";
import type { ToastRequest } from "../search/actions.js";

const TOAST_DURATION = 6000;
const ShowToast = createContext<(toast: ToastRequest) => void>(() => {});

/**
 * One shell-wide toast, so a message outlives the dialog or page that showed it. It stays mounted
 * so its live region is already in the page when a message arrives.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastRequest>();
  const show = useCallback((request: ToastRequest) => setToast({ ...request }), []);
  return (
    <ShowToast.Provider value={show}>
      {children}
      <Toast
        open={toast !== undefined}
        onOpenChange={(open) => {
          if (!open) setToast(undefined);
        }}
        duration={TOAST_DURATION}
        message={toast?.message ?? ""}
        action={toast?.action}
        actionHint={toast?.actionHint}
      />
    </ShowToast.Provider>
  );
}

export function useShowToast() {
  return useContext(ShowToast);
}
