import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { QuestAnnouncer } from "../../../src/features/game/quest-announcer.js";
import { today } from "../../support/fake-api.js";

it("announces only completion transitions", () => {
  const view = (done: boolean) => (
    <QuestAnnouncer
      today={{
        ...today,
        quests: [{ kind: "read", key: "read:1", xp: 15, progress: 1, target: 1, done }],
      }}
    />
  );
  const { rerender } = render(view(true));
  expect(screen.queryByText(/Quest complete/)).toBeNull();
  rerender(view(false));
  rerender(view(true));
  expect(screen.getByText("Quest complete: Read a layer · +15 XP")).toBeTruthy();
});
