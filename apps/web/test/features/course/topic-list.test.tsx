import { screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { detail, fakeApi, mastery, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";
import { required } from "./fixture.js";

it.each(["track", "chapter"])(
  "scrolls from a %s link and lists only learner content",
  async (prefix) => {
    const scroll = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: scroll,
    });
    const track = required(detail.curriculum.tracks[0]);
    const topic = required(track.nodes[0]);
    const rig = {
      ...detail,
      curriculum: {
        ...detail.curriculum,
        tracks: [
          {
            ...track,
            nodes: [
              ...track.nodes,
              { ...topic, id: "blank", title: "Blank" },
              { ...topic, id: "secret", title: "Secret", summary: "Spoiler" },
              { ...topic, id: "exam", title: "Exam", role: "boss" },
            ],
          },
        ],
      },
    };
    fakeApi(
      (u) =>
        Response.json(
          u.pathname.endsWith("settings")
            ? settings
            : u.pathname.endsWith("mastery")
              ? { ...mastery, revealed: { secret: false } }
              : rig,
        ),
      { progress: false },
    );
    renderShell(`/courses/${detail.uuid}#${prefix}-track-one`);
    await waitFor(() =>
      expect(scroll.mock.contexts).toContain(document.getElementById("chapter-track-one")),
    );
    const chapter = required(document.getElementById("chapter-track-one"));
    expect([...chapter.querySelectorAll("strong")].map((e) => e.textContent)).toEqual([
      "First topic",
      "Blank",
      "Hidden topic",
      "Challenge: Exam",
    ]);
    expect(chapter.textContent).not.toMatch(/Secret|Spoiler|Checked by a person|Not checked yet/);
    expect(screen.getByText("Blank").closest("a")).toBeNull();
    expect(screen.getByText("First topic").closest("a")?.href).toContain("/first-topic/0");
    expect(screen.getByText("Challenge: Exam").closest("a")?.href).toContain(
      "/challenges?boss=exam",
    );
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  },
);
