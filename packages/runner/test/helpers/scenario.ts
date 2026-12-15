export function scenario(id: string, title: string) {
  return {
    id,
    payload: {
      title,
      prompt: "Plan an approach and explain the choices.",
      template: [
        { id: "plan", label: "Plan", guidance: "Describe the approach." },
        { id: "check", label: "Checks", guidance: "Explain how to check the result." },
      ],
      rubric: {
        dimensions: [
          {
            id: "approach",
            label: "Approach",
            properties: [
              { id: "order", text: "It lists the steps in order.", points: 1 },
              { id: "reason", text: "It gives a reason for the order.", points: 1 },
            ],
          },
          {
            id: "verification",
            label: "Verification",
            properties: [
              { id: "outcome", text: "It states the expected outcome.", points: 1 },
              { id: "repeat", text: "It explains what may need repeating.", points: 1 },
            ],
          },
        ],
        passPoints: 3,
      },
      reference:
        "Start with the simple case, check the expected outcome, and repeat if it differs.",
    },
  };
}
