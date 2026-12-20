import { createContext, type ReactNode, useContext, useLayoutEffect, useState } from "react";

const Hold = createContext({ held: false, setHeld: (_active: boolean) => {} });
export function LevelUpProvider({ children }: { children: ReactNode }) {
  const [held, setHeld] = useState(false);
  return <Hold.Provider value={{ held, setHeld }}>{children}</Hold.Provider>;
}
export function useLevelUpHeld() {
  return useContext(Hold).held;
}
/** A routed review or replay releases its hold on the result screen or on navigation. */
export function useLevelUpHold(active: boolean) {
  const { setHeld } = useContext(Hold);
  useLayoutEffect(() => {
    if (!active) return;
    setHeld(true);
    return () => setHeld(false);
  }, [active, setHeld]);
}
