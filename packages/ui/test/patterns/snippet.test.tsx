import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { Snippet } from "../../src/index.ts";

it("merges adjacent and overlapping ranges, clamps offsets and preserves Unicode", () => {
  const text = "A📖b café";
  const { container, rerender } = render(
    <Snippet
      text={text}
      highlights={[
        [4, 30],
        [2, 4],
        [-2, 3],
        [7, 1],
        [40, 80],
      ]}
    />,
  );
  expect(container.textContent).toBe(text);
  expect([...container.querySelectorAll("mark")].map((mark) => mark.textContent)).toEqual([text]);
  rerender(
    <Snippet
      text={text}
      highlights={[
        [1, 3],
        [5, 9],
      ]}
    />,
  );
  expect([...container.querySelectorAll("mark")].map((mark) => mark.textContent)).toEqual([
    "📖",
    "café",
  ]);
  rerender(<Snippet text={text} highlights={[]} />);
  expect(container.querySelector("mark")).toBeNull();
  expect(container.textContent).toBe(text);
});
