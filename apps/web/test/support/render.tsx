import { render } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { App } from "../../src/app.js";
import { routes } from "../../src/router.js";

export function renderShell(path = "/") {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return { ...render(<App router={router} />), router };
}
