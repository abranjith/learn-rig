import type { LayerResponse } from "@learn-rig/contract";
import { Analogy, Callout, type CalloutType, Text } from "@learn-rig/ui";
import type { ReactNode } from "react";
import { lessonCopy } from "../../../copy/lesson.js";
import { Markdown } from "./markdown.js";
import { MermaidDiagram } from "./mermaid-diagram.js";

export type Block = LayerResponse["body"]["beats"][number]["blocks"][number];
type RenderContext = { rig: string };

function calloutType(type: string | undefined): CalloutType {
  return type === "tip" || type === "warning" ? type : "note";
}

function renderBlock(block: Block, ctx: RenderContext): ReactNode {
  switch (block.kind) {
    case "prose":
      return <Markdown node={block.node} rig={ctx.rig} />;
    case "compare":
      return <ProseTable columns={block.columns} rows={block.rows} />;
    case "callout":
      return <Callout type={calloutType(block.type)}>{renderBlocks(block.blocks, ctx)}</Callout>;
    case "analogy":
      return (
        <Analogy
          familiar={block.familiar ?? lessonCopy.familiarIdea}
          concept={block.concept ?? lessonCopy.concept}
          rows={[]}
          whereItBreaks={block.breaks || lessonCopy.notStated}
        >
          {renderBlocks(block.blocks, ctx)}
        </Analogy>
      );
    case "diagram":
      return <MermaidDiagram code={block.code} />;
    default:
      // biome-ignore lint/suspicious/noConsole: Development-only warning for an unsupported kind.
      if (import.meta.env.DEV) console.warn("Unsupported learn-rig content block kind");
      return <Text tone="muted">{lessonCopy.unsupported}</Text>;
  }
}

function ProseTable({ columns, rows }: { columns: string[]; rows: string[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">{columns[0] || lessonCopy.comparison}</caption>
        <thead>
          <tr>
            {columns.map((column, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: Comparison cells use fixed column positions.
              <th key={index} scope="col" className="border border-border bg-surface-sunken p-2">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: Comparison rows do not retain state.
            <tr key={index}>
              {row.map((cell, column) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: Comparison cells use fixed column positions.
                <td key={column} className="border border-border p-2">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function renderBlocks(blocks: readonly Block[], ctx: RenderContext) {
  return blocks.map((block, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: Blocks use their fixed source position and line.
    <div key={`${index}-${block.line ?? ""}`}>{renderBlock(block, ctx)}</div>
  ));
}
