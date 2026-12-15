export interface LearnerFlag {
  node: string;
  level?: string;
  bridge?: string;
  count: number;
}

export type FlagResult =
  | { available: false; reason: string }
  | { available: true; flags: readonly LearnerFlag[] };

/** Read-only flag lookup. The learner database will supply an implementation. */
export interface FlagSource {
  open(rigUuid: string): Promise<FlagResult>;
}

export function unavailableFlags(): FlagSource {
  return {
    async open() {
      return {
        available: false,
        reason:
          "learner flags are not available yet: they are recorded by the shell, which needs the learn-rig database (`rig serve`)",
      };
    },
  };
}
