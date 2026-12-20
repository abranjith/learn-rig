import { cleanup, configure } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { installThemeCss } from "../../../../packages/ui/test/support/dom-theme.js";
import "../../../../packages/ui/test/setup.js";
import { installDialogPolyfill } from "./dialog.js";

installDialogPolyfill();

configure({ asyncUtilTimeout: 3000 });

let removeTheme: () => void;
beforeEach(() => {
  removeTheme = installThemeCss();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  removeTheme();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});
