// How learning works here: the first-run walkthrough on Home (FEAT-017 TASK-007).
// Three guided steps match the static list beside it. Rendered at development time with the
// vendored visual-explainer skill; the shell only serves the committed static output.
export const meta = {
  format: "anime-gen/3",
  id: "how-it-works",
  title: "How learning works here",
  subtitle: "Pick a course, read and check yourself, then come back to review.",
  stageLabel: "How a course, a lesson and review fit together",
  about: {
    audience: "People opening the app for the first time.",
    misconception: "Reading a lesson once is enough to remember it.",
    assumptions: [
      "Any subject works the same way: courses hold chapters, chapters hold topics.",
      "Review timing comes from your own answers, so the gaps shown here are examples.",
    ],
    sources: [
      { title: "Spaced repetition", url: "https://en.wikipedia.org/wiki/Spaced_repetition" },
      { title: "Testing effect", url: "https://en.wikipedia.org/wiki/Testing_effect" },
    ],
  },
  terms: [
    { id: "topic", name: "topic", def: "One idea you can explore at different depths." },
    { id: "review", name: "review", def: "Questions you answered before, asked again later." },
  ],
  layouts: { wide: { view: [0, 0, 720, 300] }, narrow: { view: [0, 0, 360, 560], below: 880 } },
  scenarios: [{ id: "guided", label: "Guided", question: "What happens after you pick a course?" }],
};

const LAYOUTS = ["wide", "narrow"];

function chip(id, box, text, value, tone, on, label) {
  return {
    id,
    type: "chip",
    ...box,
    text,
    value,
    tone,
    on,
    tab: true,
    label,
    enter: { y: box.y + 24 },
  };
}

/** Step 1: a course is a set of chapters, and each chapter is a set of topics. */
function course(stage, layout) {
  const wide = layout === "wide";
  const on = stage.card({
    title: "A course",
    rows: [
      ["Holds", "Chapters"],
      ["Each chapter holds", "Topics"],
    ],
    blocks: [{ type: "p", text: "Open a [[topic]] to start its first lesson." }],
  });
  const shapes = [
    chip(
      "course",
      wide ? { x: 16, y: 16, w: 688, h: 60 } : { x: 16, y: 16, w: 328, h: 60 },
      "Course",
      "A set of chapters",
      "violet",
      on,
      "Inspect the course",
    ),
  ];
  for (const [i, name] of ["Chapter 1", "Chapter 2"].entries()) {
    const box = wide
      ? { x: 16 + i * 352, y: 100, w: 336, h: 56 }
      : { x: 16, y: 100 + i * 200, w: 328, h: 56 };
    shapes.push(chip(`chapter-${i}`, box, name, "A set of topics", "blue", on, `Inspect ${name}`));
    for (const j of [0, 1, 2]) {
      const topic = wide
        ? { x: 16 + i * 352 + j * 114, y: 176, w: 108, h: 52 }
        : { x: 16, y: 172 + i * 200 + j * 40, w: 328, h: 34 };
      shapes.push({
        id: `topic-${i}-${j}`,
        type: "rect",
        ...topic,
        style: "soft",
        tone: "teal",
        legend: "Topic",
        enter: { y: topic.y + 16 },
      });
    }
  }
  return shapes;
}

/** Step 2: a quick guess, a short lesson, then two questions. */
function lesson(stage, layout) {
  const wide = layout === "wide";
  const parts = [
    ["guess", "Quick guess", "Just for you, never graded", "amber"],
    ["read", "Short lesson", "A few steps to read", "blue"],
    ["check", "Check yourself", "Two questions", "green"],
  ];
  const shapes = [];
  for (const [i, [id, text, value, tone]] of parts.entries()) {
    const box = wide
      ? { x: 16 + i * 236, y: 110, w: 216, h: 72 }
      : { x: 16, y: 60 + i * 150, w: 328, h: 72 };
    const on = stage.card({
      title: text,
      rows: [["Order", `Part ${i + 1} of 3`]],
      blocks: [{ type: "p", text: value }],
    });
    shapes.push(chip(`part-${id}`, box, text, value, tone, on, `Inspect ${text}`));
    if (i < 2) {
      const line = wide
        ? { x1: box.x + box.w + 2, y1: box.y + 36, x2: box.x + box.w + 18, y2: box.y + 36 }
        : { x1: 180, y1: box.y + box.h + 6, x2: 180, y2: box.y + 144 };
      shapes.push({ id: `flow-${i}`, type: "line", ...line, w: 3, tone: "grey", draw: true });
    }
  }
  return shapes;
}

/** Step 3: questions come back just before you would forget them. */
function review(stage, layout) {
  const wide = layout === "wide";
  const days = [1, 3, 7, 16];
  const on = stage.card({
    title: "Review",
    rows: days.map((day, i) => [`Return ${i + 1}`, `Day ${day}`]),
    blocks: [
      {
        type: "p",
        text: "Each right answer makes the next gap longer. These days are only an example.",
      },
    ],
  });
  const span = wide ? 640 : 300;
  const y = wide ? 150 : 280;
  const shapes = [
    {
      id: "timeline",
      type: "line",
      x1: 30,
      y1: y,
      x2: 30 + span,
      y2: y,
      w: 3,
      tone: "grey",
      draw: true,
    },
    {
      id: "timeline-label",
      type: "text",
      x: 30,
      y: y - 70,
      text: "Days after you read",
      size: 14,
      tone: "ink",
    },
  ];
  for (const [i, day] of days.entries()) {
    const x = 30 + (day / 16) * span;
    shapes.push({
      id: `return-${i}`,
      type: "circle",
      cx: x,
      cy: y,
      r: 12,
      tone: "green",
      style: "solid",
      on,
      tab: true,
      label: `Inspect return on day ${day}`,
      enter: { cy: y - 30 },
    });
    shapes.push({
      id: `return-label-${i}`,
      type: "text",
      x,
      y: y + 36,
      text: `Day ${day}`,
      size: 13,
      tone: "muted",
      anchor: "middle",
    });
  }
  return shapes;
}

const STEPS = [
  {
    id: "pick",
    short: "Pick a course",
    caption:
      "**Pick a course.** A course is a set of chapters, and each chapter is a set of topics.",
    why: "Start anywhere: every topic opens at its first depth.",
    picture: course,
  },
  {
    id: "read",
    short: "Read and check",
    caption: "**Read, then check yourself:** a quick guess, a short lesson, then two questions.",
    why: "Guessing first makes the lesson easier to remember.",
    picture: lesson,
  },
  {
    id: "review",
    short: "Come back",
    caption: "**Come back to review.** Questions return just before you would forget them.",
    why: "Short, well-timed reviews keep what you read.",
    picture: review,
  },
];

export default function build({ stage }) {
  return {
    steps: STEPS.map(({ picture, ...step }) => ({
      ...step,
      frame: Object.fromEntries(LAYOUTS.map((layout) => [layout, picture(stage, layout)])),
    })),
  };
}
