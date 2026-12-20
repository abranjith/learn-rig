import { mastery } from "./mastery.js";
export const masteryLegend = Object.values(mastery).join(" · ");
export const hiddenLabel = "Hidden topic. Explore to reveal.";
export const topicLabel = (title: string, state: string) => `${title}, ${state}`;
export const mapCopy = {
  noActiveTopics: "No active topics.",
  layingOutTheMap: "Laying out the map",
  conceptMap: "Concept map",
  revealHint: "Read a chapter overview to reveal hidden topics.",
};
