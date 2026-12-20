import type { MasteryState } from "../features/map/map-model.js";
export const mastery = {
  unseen: "New",
  studied: "Read",
  checked: "Answered",
  retained: "Remembered",
  applied: "Mastered",
} satisfies Record<MasteryState, string>;
