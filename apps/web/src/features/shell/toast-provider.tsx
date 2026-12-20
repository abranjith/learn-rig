import { Toast } from "@learn-rig/ui";
import { createContext, type ReactNode, useCallback, useContext, useState } from "react";
import type { ToastRequest } from "../search/actions.js";

const TOAST_DURATION = 6000;
const ShowToast = createContext<(toast: ToastRequest) => void>(() => {});

/** One shell-wide toast, so a message outlives the dialog or page that showed it. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<(ToastRequest & { id: number }) | undefined>();
  const show = useCallback(
    (request: ToastRequest) => setToast((current) => ({ ...request, id: (current?.id ?? 0) + 1 })),
    [],
  );
  return (
    <ShowToast.Provider value={show}>
      {children}
      {toast && (
        <Toast
          key={toast.id}
          open
          onOpenChange={(open) => {
            if (!open) setToast(undefined);
          }}
          duration={TOAST_DURATION}
          message={toast.message}
          action={toast.action}
        />
      )}
    </ShowToast.Provider>
  );
}

export function useShowToast() {
  return useContext(ShowToast);
}
