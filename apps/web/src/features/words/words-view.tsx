import { Heading, Input, Label, Text } from "@learn-rig/ui";
import { useId, useState } from "react";
import { type GlossaryEntry, glossary } from "../../copy/glossary.js";
import { wordsCopy as copy } from "../../copy/words.js";

/** Words that have the text in their name, meaning, other names or command. */
export function matchWords(entries: readonly GlossaryEntry[], text: string) {
  const wanted = text.trim().toLowerCase();
  return entries.filter(({ term, meaning, cli, aliases = [] }) =>
    [term, meaning, cli ?? "", ...aliases].some((value) => value.toLowerCase().includes(wanted)),
  );
}

const CELL = "block sm:table-cell sm:py-3 sm:pr-6 sm:align-top";

/** `/words`: every word of the app in a table that can be narrowed down. */
export function WordsView() {
  const id = useId();
  const [text, setText] = useState("");
  const found = matchWords(glossary, text);
  return (
    <section className="space-y-6">
      <div className="space-y-2">
        <Heading level={1}>{copy.title}</Heading>
        <Text tone="muted">{copy.intro}</Text>
      </div>
      <div className="max-w-sm space-y-2">
        <Label htmlFor={id}>{copy.filter}</Label>
        <Input
          id={id}
          type="search"
          autoComplete="off"
          className="h-11"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <Text role="status" size="sm" tone="muted">
          {found.length === 0 ? copy.none : copy.count(found.length)}
        </Text>
      </div>
      {found.length > 0 && (
        <table className="block w-full text-left sm:table">
          <thead className="sr-only sm:not-sr-only sm:table-header-group">
            <tr className="border-b border-border-strong text-sm text-fg-muted">
              <th scope="col" className="py-2 pr-6 font-medium">
                {copy.word}
              </th>
              <th scope="col" className="py-2 pr-6 font-medium">
                {copy.meaning}
              </th>
              <th scope="col" className="py-2 font-medium">
                {copy.command}
              </th>
            </tr>
          </thead>
          <tbody className="block divide-y divide-border sm:table-row-group">
            {found.map(({ id: word, term, meaning, cli }) => (
              <tr key={word} className="block py-3 sm:table-row sm:py-0">
                <th scope="row" className={`${CELL} font-semibold`}>
                  {term}
                </th>
                <td className={CELL}>{meaning}</td>
                <td className={CELL}>
                  {cli && (
                    <>
                      {/* A phone stacks the cells and has no column headings. */}
                      <span className="text-sm text-fg-muted sm:hidden">{copy.command}: </span>
                      <code>{cli}</code>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
