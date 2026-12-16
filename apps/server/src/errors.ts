import type { ApiErrorBody } from "@learn-rig/contract";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { z } from "zod";

export class ApiError extends Error {
  readonly status: ContentfulStatusCode;
  readonly code: string;
  readonly issues: ApiErrorBody["error"]["issues"];

  constructor(
    status: ContentfulStatusCode,
    code: string,
    message: string,
    issues?: ApiErrorBody["error"]["issues"],
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.issues = issues;
  }

  response(c: Context): Response {
    return c.json<ApiErrorBody>(
      {
        error: {
          code: this.code,
          message: this.message,
          ...(this.issues ? { issues: this.issues } : {}),
        },
      },
      this.status,
    );
  }
}

export function validate<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new ApiError(
      422,
      "invalid_request",
      "Request validation failed",
      parsed.error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        message: issue.message,
      })),
    );
  }
  return parsed.data;
}

export async function jsonBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new ApiError(422, "invalid_request", "Expected a valid JSON body");
  }
  return validate(schema, body);
}
