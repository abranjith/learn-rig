import { Button, Label, Skeleton, Switch, Text } from "@learn-rig/ui";
import { Suspense, useCallback, useId, useRef, useState } from "react";
import { activityCopy } from "../../copy/activity.js";
import { stripAnsi } from "./strip-ansi.js";
import { type TerminalHandle, XtermTerminal } from "./terminal/index.js";

const maxOutputBytes = 1024 * 1024;
/** How the command line ends a question. An answer goes behind it, so then it no longer is the end. */
const QUESTION = /\([Yy]\/[Nn]\)\s*$/;
const QUESTION_CHARS = 2000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function useJobOutput() {
  const buffer = useRef("");
  const bytes = useRef(0);
  const currentTerminal = useRef<TerminalHandle | null>(null);
  const [showText, setShowText] = useState(false);
  const [text, setText] = useState("");
  const [asks, setAsks] = useState(false);
  const readingText = useRef(false);

  const onOutput = useCallback((output: string) => {
    bytes.current += encoder.encode(output).byteLength;
    buffer.current += output;
    if (bytes.current > maxOutputBytes) {
      const encoded = encoder.encode(buffer.current);
      let offset = Math.max(0, encoded.length - maxOutputBytes);
      while ((Number(encoded[offset]) & 0xc0) === 0x80) offset++;
      buffer.current = decoder.decode(encoded.subarray(offset));
      bytes.current = encoded.length - offset;
    }
    setAsks(QUESTION.test(stripAnsi(buffer.current.slice(-QUESTION_CHARS))));
    currentTerminal.current?.write(output);
    if (readingText.current) setText(stripAnsi(buffer.current));
  }, []);

  const onReset = useCallback(() => {
    buffer.current = "";
    bytes.current = 0;
    currentTerminal.current?.reset();
    setText("");
    setAsks(false);
  }, []);

  const terminalRef = useCallback((terminal: TerminalHandle | null) => {
    currentTerminal.current = terminal;
    if (terminal && buffer.current) terminal.write(buffer.current);
  }, []);

  function toggle(value: boolean) {
    readingText.current = value;
    setShowText(value);
    if (value) setText(stripAnsi(buffer.current));
  }

  return { onOutput, onReset, terminalRef, toggle, showText, text, asks };
}

export function JobOutput({
  output,
  inputEnabled,
  onInput,
  onResize,
}: {
  output: ReturnType<typeof useJobOutput>;
  inputEnabled: boolean;
  onInput: (data: string) => void;
  onResize: (cols: number, rows: number) => void;
}) {
  const id = useId();
  const [feedback, setFeedback] = useState("");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Switch id={id} checked={output.showText} onCheckedChange={output.toggle} />
        <Label htmlFor={id}>{activityCopy.showAsText}</Label>
        {output.showText && (
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={!output.text}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(output.text);
                  setFeedback(activityCopy.outputCopied);
                } catch {
                  setFeedback(activityCopy.copyFailed);
                }
              }}
            >
              {activityCopy.copy}
            </Button>
            <span role="status" className="text-sm text-fg-muted">
              {feedback}
            </span>
          </>
        )}
      </div>
      {output.showText ? (
        <section
          data-terminal=""
          aria-label={activityCopy.output}
          className="max-h-80 overflow-auto rounded-md bg-surface-sunken p-3"
        >
          <pre className="whitespace-pre-wrap break-words font-mono text-sm">{output.text}</pre>
        </section>
      ) : (
        <Suspense
          fallback={<Skeleton className="h-80" aria-label={activityCopy.loadingTerminal} />}
        >
          <XtermTerminal
            ref={output.terminalRef}
            inputEnabled={inputEnabled}
            onInput={onInput}
            onResize={onResize}
          />
        </Suspense>
      )}
      {inputEnabled && !output.showText && (
        <Text size="sm" className="text-fg-muted">
          {activityCopy.terminalHelp}
        </Text>
      )}
    </div>
  );
}
