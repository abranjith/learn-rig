import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_ICON_SET,
  ICON_NAMES,
  ICON_SIZES,
  Icon,
  type IconComponent,
  IconSetProvider,
} from "../src/index.ts";

afterEach(cleanup);

const svgOf = (container: HTMLElement) => container.querySelector("svg") as SVGSVGElement;

const Square: IconComponent = ({ size, strokeWidth: _strokeWidth, ...rest }) => (
  <svg width={size} height={size} data-custom="square" {...rest} />
);

const Circle: IconComponent = ({ size, strokeWidth: _strokeWidth, ...rest }) => (
  <svg width={size} height={size} data-custom="circle" {...rest} />
);

describe("icon registry", () => {
  it("has unique names, each mapped in the default set", () => {
    expect(new Set(ICON_NAMES).size).toBe(ICON_NAMES.length);
    expect(Object.keys(DEFAULT_ICON_SET).sort()).toEqual([...ICON_NAMES].sort());
  });

  it.each(ICON_NAMES)("renders %s as an svg", (name) => {
    const { container } = render(<Icon name={name} />);
    const svg = svgOf(container);
    expect(svg).not.toBeNull();
    expect(svg.getAttribute("data-icon")).toBe(name);
  });
});

describe("Icon", () => {
  it("is decorative by default", () => {
    const { container } = render(<Icon name="streak" />);
    const svg = svgOf(container);
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.getAttribute("role")).toBeNull();
    expect(svg.getAttribute("focusable")).toBe("false");
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("has an accessible name when labeled", () => {
    render(<Icon name="flag" label="Report a problem" />);
    const img = screen.getByRole("img", { name: "Report a problem" });
    expect(img.getAttribute("aria-hidden")).toBe("false");
  });

  it.each(Object.entries(ICON_SIZES))("size %s is %s px", (size, pixels) => {
    const { container } = render(<Icon name="xp" size={size as keyof typeof ICON_SIZES} />);
    expect(svgOf(container).getAttribute("width")).toBe(String(pixels));
    expect(svgOf(container).getAttribute("height")).toBe(String(pixels));
  });

  it("defaults to md and appends the caller class", () => {
    const { container } = render(<Icon name="xp" className="text-xp" />);
    expect(svgOf(container).getAttribute("width")).toBe("20");
    expect(svgOf(container).getAttribute("class")).toContain("text-xp");
    expect(svgOf(container).getAttribute("class")).toContain("shrink-0");
  });
});

describe("IconSetProvider", () => {
  it("replaces one icon and keeps the others", () => {
    const { container } = render(
      <IconSetProvider icons={{ streak: Square }}>
        <Icon name="streak" />
        <Icon name="xp" />
      </IconSetProvider>,
    );
    const svgs = container.querySelectorAll("svg");
    expect(svgs[0]?.getAttribute("data-custom")).toBe("square");
    expect(svgs[0]?.getAttribute("width")).toBe("20");
    expect(svgs[0]?.getAttribute("aria-hidden")).toBe("true");
    expect(svgs[1]?.getAttribute("data-custom")).toBeNull();
    expect(svgs[1]?.getAttribute("data-icon")).toBe("xp");
  });

  it("nests, with the inner provider winning", () => {
    const { container } = render(
      <IconSetProvider icons={{ streak: Square, xp: Square }}>
        <IconSetProvider icons={{ streak: Circle }}>
          <Icon name="streak" />
          <Icon name="xp" />
        </IconSetProvider>
      </IconSetProvider>,
    );
    const svgs = container.querySelectorAll("svg");
    expect(svgs[0]?.getAttribute("data-custom")).toBe("circle");
    expect(svgs[1]?.getAttribute("data-custom")).toBe("square");
  });
});
