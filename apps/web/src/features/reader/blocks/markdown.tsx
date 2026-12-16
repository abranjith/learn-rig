import { Prose, Text } from "@learn-rig/ui";
import type { ElementContent, RootContent } from "hast";
import { toJsxRuntime } from "hast-util-to-jsx-runtime";
import type { Nodes } from "mdast";
import { toHast } from "mdast-util-to-hast";
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import { ContentLink } from "./links.js";

const tags = new Set([
  "a",
  "blockquote",
  "br",
  "code",
  "del",
  "div",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "img",
  "li",
  "ol",
  "p",
  "pre",
  "span",
  "strong",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "ul",
]);

/** Only standard prose and the few attributes needed for it reach React. */
function safeNodes(nodes: RootContent[]): ElementContent[] {
  return nodes.flatMap((node): ElementContent[] => {
    if (node.type === "text") return [node];
    if (node.type !== "element") return [];
    const children = safeNodes(node.children);
    if (!tags.has(node.tagName)) return children;
    if (node.tagName === "img") return [{ type: "text", value: String(node.properties.alt ?? "") }];
    const { href, start } = node.properties;
    return [
      {
        type: "element",
        tagName: node.tagName,
        children,
        properties:
          node.tagName === "a" && typeof href === "string"
            ? { href }
            : node.tagName === "ol" && typeof start === "number"
              ? { start }
              : {},
      },
    ];
  });
}

export function Markdown({ node, rig }: { node: { type: string }; rig: string }) {
  const tree = toHast(node as Nodes, { allowDangerousHtml: false });
  if (!tree) return null;
  const children = safeNodes(tree.type === "root" ? tree.children : [tree]);
  if (!children.length) return null;
  return (
    <Prose>
      {toJsxRuntime(
        { type: "root", children },
        {
          Fragment,
          jsx,
          jsxs,
          components: {
            a: ({ href, children }) => (
              <ContentLink rig={rig} href={href}>
                {children}
              </ContentLink>
            ),
            p: ({ children }) => <Text>{children}</Text>,
            h1: ({ children }) => <h3>{children}</h3>,
            h2: ({ children }) => <h3>{children}</h3>,
          },
        },
      )}
    </Prose>
  );
}
