import { z } from "zod";
import { contentIdSchema } from "../ids.js";

/** Front matter of a kind proposal (`proposals/<id>.md`). */
export const proposalFrontMatterSchema = z.strictObject({
  id: contentIdSchema,
  title: z.string().min(1).max(200),
  category: z.enum(["block", "practice"]),
  status: z.enum(["proposed", "accepted", "declined"]),
  created: z.iso.date(),
});
export type ProposalFrontMatter = z.infer<typeof proposalFrontMatterSchema>;

/** Headings every proposal body must contain. */
export const PROPOSAL_SECTIONS = ["Need", "Example", "Why existing kinds fall short"] as const;
