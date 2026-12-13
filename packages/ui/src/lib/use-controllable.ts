import { useCallback, useRef, useState } from "react";

/**
 * State that a parent may control (`value` given) or leave to the component (`defaultValue`).
 * `onChange` fires on every change either way.
 */
export function useControllable<T>(
  value: T | undefined,
  defaultValue: T,
  onChange?: (next: T) => void,
): [T, (next: T) => void] {
  const [inner, setInner] = useState(defaultValue);
  const controlled = value !== undefined;
  const current = controlled ? value : inner;
  const callback = useRef(onChange);
  callback.current = onChange;
  const set = useCallback(
    (next: T) => {
      if (!controlled) {
        setInner(next);
      }
      callback.current?.(next);
    },
    [controlled],
  );
  return [current, set];
}
