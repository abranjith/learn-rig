import { mermaidThemeVariables, Skeleton, Text, useThemeTokens } from "@learn-rig/ui";
import { useEffect, useRef, useState } from "react";

type DiagramTheme = ReturnType<typeof mermaidThemeVariables>;
let renderQueue: Promise<unknown> = Promise.resolve();
let initializedTheme: string | undefined;
let diagramCount = 0;

function renderDiagram(code: string, theme: DiagramTheme, current: () => boolean) {
  // Mermaid's configuration is global. Keep initialization and rendering together.
  const render = renderQueue.then(async () => {
    const { default: mermaid } = await import("mermaid");
    if (!current()) return;
    const key = JSON.stringify(theme);
    if (initializedTheme !== key) {
      mermaid.initialize({
        ...theme,
        startOnLoad: false,
        securityLevel: "strict",
        htmlLabels: false,
        suppressErrorRendering: true,
        secure: [
          "secure",
          "securityLevel",
          "startOnLoad",
          "htmlLabels",
          "maxTextSize",
          "maxEdges",
          "suppressErrorRendering",
          "theme",
          "themeVariables",
          "themeCSS",
        ],
      });
      initializedTheme = key;
    }
    const { svg } = await mermaid.render(`learn-rig-diagram-${++diagramCount}`, code);
    const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
    const element = parsed.documentElement;
    if (
      element.localName !== "svg" ||
      element.namespaceURI !== "http://www.w3.org/2000/svg" ||
      element.querySelector("parsererror")
    ) {
      throw new Error("Invalid SVG");
    }
    return element;
  });
  renderQueue = render.catch(() => {});
  return render;
}

export function MermaidDiagram({ code }: { code: string }) {
  const tokens = useThemeTokens();
  const output = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "shown" | "failed">("loading");
  useEffect(() => {
    let active = true;
    setStatus("loading");
    void renderDiagram(code, mermaidThemeVariables(tokens), () => active).then(
      (element) => {
        if (!active || !element) return;
        output.current?.replaceChildren(element);
        setStatus("shown");
      },
      () => {
        if (active) setStatus("failed");
      },
    );
    return () => {
      active = false;
    };
  }, [code, tokens]);
  const title =
    code
      .split(/\r?\n/)
      .find((line) => line.trim())
      ?.trim() || "Diagram";
  return (
    <div className="space-y-2">
      <div
        ref={output}
        role="img"
        aria-label={title}
        hidden={status !== "shown"}
        className="overflow-x-auto"
      />
      {status === "loading" && <Skeleton className="h-48" aria-label="Drawing diagram" />}
      {status === "failed" ? (
        <div>
          <Text>This diagram could not be drawn.</Text>
          <pre className="overflow-x-auto">{code}</pre>
        </div>
      ) : (
        <details>
          <summary className="cursor-pointer text-sm">Show source</summary>
          <pre className="overflow-x-auto">{code}</pre>
        </details>
      )}
    </div>
  );
}
