/** The paths for a level's inputs and outputs inside the staging folder. */
export interface AuthorPaths {
  readonly layer: string;
  readonly questions: string;
  readonly bridgeQuestions: string;
  readonly currentQuestions: string;
  readonly currentBridgeQuestions: string;
  readonly existingLayer: string;
}

export function authorPaths(level: string, grouped: boolean): AuthorPaths {
  const prefix = grouped ? `${level}.` : "";
  return {
    layer: `out/${level}.md`,
    questions: `out/${prefix}questions.yaml`,
    bridgeQuestions: `out/${prefix}bridge-questions.yaml`,
    currentQuestions: `current/${prefix}questions.yaml`,
    currentBridgeQuestions: `current/${prefix}bridge-questions.yaml`,
    existingLayer: grouped ? `context/layers/${level}.md` : "context/layer.md",
  };
}
