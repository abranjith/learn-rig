import { useState } from "react";
import { Badge } from "../components/badge.tsx";
import { Button } from "../components/button.tsx";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../components/collapsible.tsx";
import { Icon } from "../icons/icon.tsx";

export interface DiffFile {
  path: string;
  oldPath: string | null;
  change: "added" | "modified" | "deleted" | "renamed";
  binary: boolean;
  additions: number;
  deletions: number;
  hunks: readonly {
    header: string;
    oldStart: number;
    newStart: number;
    lines: readonly { kind: "context" | "add" | "del" | "note"; text: string }[];
  }[];
  truncated: boolean;
}

const defaultLabels = {
  added: "Added",
  modified: "Modified",
  deleted: "Deleted",
  renamed: "Renamed from",
  binary: "Binary file",
  truncated: "Diff too large to show",
  expand: "Expand all",
  collapse: "Collapse all",
  oldLine: "Old line",
  newLine: "New line",
  text: "Diff",
  table: (path: string) => `Changes to ${path}`,
};

const lineStyles = {
  context: "text-fg-muted",
  note: "text-fg-muted",
  add: "bg-diff-add-bg text-diff-add-fg",
  del: "bg-diff-del-bg text-diff-del-fg",
};

function DiffTable({ file, labels }: { file: DiffFile; labels: typeof defaultLabels }) {
  return (
    <div className="overflow-x-auto">
      <table
        aria-label={labels.table(file.path)}
        className="w-full border-collapse font-mono text-xs"
      >
        <thead className="sr-only">
          <tr>
            <th scope="col">{labels.oldLine}</th>
            <th scope="col">{labels.newLine}</th>
            <th scope="col">{labels.text}</th>
          </tr>
        </thead>
        {file.hunks.map((hunk) => {
          let oldLine = hunk.oldStart;
          let newLine = hunk.newStart;
          return (
            <tbody key={hunk.header}>
              <tr className="bg-surface text-fg-muted">
                <td colSpan={3} className="whitespace-pre px-3 py-1">
                  {hunk.header}
                </td>
              </tr>
              {hunk.lines.map(({ kind, text }, index) => {
                const old = kind === "context" || kind === "del" ? oldLine++ : null;
                const next = kind === "context" || kind === "add" ? newLine++ : null;
                const marker = kind === "add" ? "+" : kind === "del" ? "−" : " ";
                return (
                  <tr
                    key={`${old ?? ""}:${next ?? ""}:${kind === "note" ? index : ""}`}
                    className={lineStyles[kind]}
                  >
                    <td className="w-px px-2 text-right tabular-nums">{old}</td>
                    <td className="w-px px-2 text-right tabular-nums">{next}</td>
                    <td className="whitespace-pre px-2">
                      {marker} {text}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}

export function DiffView({
  files,
  labels: overrides,
}: {
  files: readonly DiffFile[];
  labels?: Partial<typeof defaultLabels>;
}) {
  const labels = { ...defaultLabels, ...overrides };
  const [expanded, setExpanded] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const setAll = (open: boolean) => setExpanded(new Map(files.map(({ path }) => [path, open])));
  if (!files.length) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => setAll(true)}>
          {labels.expand}
        </Button>
        <Button variant="outline" size="sm" onClick={() => setAll(false)}>
          {labels.collapse}
        </Button>
      </div>
      {files.map((file) => {
        const open =
          expanded.get(file.path) ??
          file.hunks.reduce((total, hunk) => total + hunk.lines.length, 0) <= 400;
        return (
          <Collapsible
            key={file.path}
            open={open}
            onOpenChange={(value) =>
              setExpanded((current) => new Map(current).set(file.path, value))
            }
            className="rounded-md border border-border"
          >
            <CollapsibleTrigger asChild>
              <Button
                variant="ghost"
                className="h-auto w-full flex-wrap justify-start whitespace-normal px-3 py-2 text-start"
              >
                <Icon name="chevron-right" size="sm" className={open ? "rotate-90" : ""} />
                <span className="break-all font-mono">{file.path}</span>
                <Badge>
                  {labels[file.change]}
                  {file.change === "renamed" && ` ${file.oldPath ?? ""}`}
                </Badge>
                <span className="tabular-nums">
                  +{file.additions} −{file.deletions}
                </span>
                {file.binary && <span className="text-fg-muted">{labels.binary}</span>}
                {file.truncated && <span className="text-fg-muted">{labels.truncated}</span>}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              {!!file.hunks.length && <DiffTable file={file} labels={labels} />}
            </CollapsibleContent>
          </Collapsible>
        );
      })}
    </div>
  );
}
