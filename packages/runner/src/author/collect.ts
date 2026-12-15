import {
  type AuthorArgs,
  buildLayerBody,
  buildOverlayBody,
  type Diagnostic,
  error,
  type Generated,
  overlayFrontMatterSchema,
  parseMarkdown,
  ROOT_FIELD,
  splitFrontMatter,
} from "@learn-rig/contract";
import { parseDocument, stringify } from "yaml";
import { z } from "zod";
import { reconcilePracticeItems } from "../ids/reconcile.js";
import type { IdAssignment } from "../ids/reserve.js";
import type { OpContext, StagingResult, TaskOutput, TaskPlan } from "../ops/types.js";
import { generatedFor } from "../pipeline/generated.js";
import { type ProposedSourceRecord, proposedSourceRecordSchema } from "../sources/types.js";
import type { AuthorTaskData } from "./plan.js";
import { bridgeQuestionFileSchema, parseQuestions, questionFileSchema } from "./questions.js";

const sourceList = z.array(proposedSourceRecordSchema);

function readProposals(
  text: string | undefined,
  diagnostics: Diagnostic[],
): ProposedSourceRecord[] {
  if (text === undefined) return [];
  try {
    const parsed = sourceList.safeParse(JSON.parse(text));
    if (parsed.success) return parsed.data;
    diagnostics.push(
      error("author.sources.invalid", "sources.json", ROOT_FIELD, parsed.error.message),
    );
  } catch (cause) {
    diagnostics.push(error("author.sources.invalid", "sources.json", ROOT_FIELD, String(cause)));
  }
  return [];
}

function draftDocument(
  body: string,
  generated: Generated,
  ids: readonly string[],
  aliases?: string[],
): string {
  const meta = {
    status: "draft",
    generated,
    sources: [...new Set(ids)],
    ...(aliases === undefined ? {} : { aliases }),
  };
  return `---\n${stringify(meta)}---\n\n${body.trim()}\n`;
}

function buildOverlay(
  raw: string,
  file: string,
  generated: Generated,
  diagnostics: Diagnostic[],
): string {
  const { frontMatter, body, unterminated } = splitFrontMatter(raw);
  const document = parseDocument(frontMatter ?? "{}");
  const data: unknown = document.errors.length === 0 ? document.toJS() : undefined;
  const aliases = overlayFrontMatterSchema.shape.aliases.safeParse(
    data !== null && typeof data === "object" && "aliases" in data ? data.aliases : undefined,
  );
  if (unterminated || document.errors.length > 0 || !aliases.success) {
    diagnostics.push(
      error(
        "author.overlay.invalid",
        file,
        "aliases",
        "use optional front matter with an aliases list",
      ),
    );
  }
  const parsed = buildOverlayBody(parseMarkdown(body), {
    file,
    source: body,
    lineOffset: 0,
    diagnostics: [],
  });
  return draftDocument(
    body,
    generated,
    parsed.mappings.flatMap(({ rows }) => rows.flatMap((row) => row.cite)),
    aliases.success ? aliases.data : [],
  );
}

export async function collectAuthor(
  ctx: OpContext<AuthorArgs>,
  task: TaskPlan,
  staging: StagingResult,
  op: { name: string; version: string },
): Promise<TaskOutput> {
  const { node, level, writeLayer, bridges } = task.data as AuthorTaskData;
  const folder = `nodes/${node}`;
  const layerPath = `${folder}/${level}.md`;
  const practicePath = `${folder}/practice.yaml`;
  const generated = generatedFor(ctx, op);
  const diagnostics: Diagnostic[] = [];
  const writes: Record<string, string> = {};
  if (writeLayer) {
    const rawLayer = await staging.read(`out/${level}.md`);
    if (rawLayer === undefined) {
      diagnostics.push(
        error("author.layer.missing", layerPath, ROOT_FIELD, `write out/${level}.md`),
      );
    } else {
      const { body } = splitFrontMatter(rawLayer);
      const parsed = buildLayerBody(parseMarkdown(body), {
        file: layerPath,
        source: body,
        lineOffset: 0,
        diagnostics: [],
      });
      const sources = [
        ...parsed.beats.flatMap((beat) => beat.cite),
        ...parsed.cheatsheets.flatMap((sheet) => sheet.rows.flatMap((row) => row.cite)),
      ];
      writes[layerPath] = draftDocument(body, generated, sources);
    }
  }
  for (const { id } of ctx.head?.manifest.bridges ?? []) {
    const output = await staging.read(`out/bridges/${id}.md`);
    const file = `${folder}/bridges/${id}.md`;
    const planned = bridges.find((bridge) => bridge.id === id);
    if (planned?.writeOverlay === true) {
      if (output === undefined) {
        diagnostics.push(
          error("author.bridge.overlay.missing", file, ROOT_FIELD, `write out/bridges/${id}.md`),
        );
      } else {
        writes[file] = buildOverlay(output, file, generated, diagnostics);
      }
    } else if (output !== undefined && output !== (await ctx.readHead(file))) {
      diagnostics.push(
        error(
          "author.overlay.unchanged",
          file,
          ROOT_FIELD,
          "keep the existing overlay byte for byte",
        ),
      );
    }
  }
  const questions = writeLayer
    ? parseQuestions(
        await staging.read("out/questions.yaml"),
        questionFileSchema,
        practicePath,
        diagnostics,
      )
    : [];
  const bridgeQuestions = parseQuestions(
    await staging.read("out/bridge-questions.yaml"),
    bridgeQuestionFileSchema,
    practicePath,
    diagnostics,
  );
  for (const [index, question] of bridgeQuestions.entries()) {
    if (!bridges.some(({ id }) => id === question.bridge)) {
      diagnostics.push(
        error(
          "author.bridge.unexpected",
          practicePath,
          `items[${index}].bridge`,
          `bridge "${question.bridge}" is outside this task`,
        ),
      );
    }
  }
  const proposedSources = readProposals(await staging.read("sources.json"), diagnostics);
  const practiceIds = {
    kept: [] as string[],
    retired: [] as string[],
    added: [] as IdAssignment[],
  };
  if (diagnostics.length === 0) {
    const role = "follow_up" as const;
    let practice = await ctx.readHead(practicePath);
    const pools = [
      ...(writeLayer ? [{ scope: { role, level }, items: questions }] : []),
      ...bridges.map(({ id: bridge }) => ({
        scope: { role, level, bridge },
        items: bridgeQuestions.filter((question) => question.bridge === bridge),
      })),
    ];
    for (const { scope, items } of pools) {
      const reconciled = await reconcilePracticeItems(
        practice,
        items.map((item) => ({ ...item, ...scope })),
        scope,
        staging.reservations,
        staging.taskId,
      );
      practice = reconciled.text;
      practiceIds.kept.push(...reconciled.kept);
      practiceIds.retired.push(...reconciled.retired);
      practiceIds.added.push(...reconciled.added);
    }
    if (practice !== undefined) writes[practicePath] = practice;
  }
  return {
    writes,
    diagnostics,
    proposedSources: { [node]: proposedSources },
    practiceIds,
    message: `${node} ${level}${writeLayer ? "" : " bridges"}`,
    notes: [
      ...(writeLayer ? [`read ${layerPath}`] : []),
      ...bridges
        .filter(({ writeOverlay }) => writeOverlay)
        .map(({ id }) => `read ${folder}/bridges/${id}.md`),
      ...(ctx.args.regenerate
        ? [
            `${node} ${level} questions: kept ${practiceIds.kept.join(", ") || "none"}; retired ${practiceIds.retired.join(", ") || "none"}; new ${practiceIds.added.map(({ assigned }) => assigned).join(", ") || "none"}`,
          ]
        : []),
    ],
  };
}
