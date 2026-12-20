import { terms } from "./terms.js";
export const searchCopy = {
  topic: terms.topic,
  lesson: terms.lesson,
  bridge: "Comparison",
  cheatSheet: "Cheat sheet",
  title: "Search",
  description: "Find topics, lessons, comparisons and cheat sheets.",
  inputLabel: "Search",
  placeholder: "Search lessons, topics and words",
  searchResults: "Search results",
  typeAtLeast2Characters: "Type at least 2 characters.",
  searching: "Searching",
  noResults: "No results",
};
export const lessonLabel = (depth: string) => `Lesson · ${depth}`;
