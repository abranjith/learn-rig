import pino from "pino";

const levels = new Set(["trace", "debug", "info", "warn", "error", "fatal", "silent"]);

export function createLogger(level = process.env.RIG_LOG_LEVEL) {
  return pino(
    {
      level: level && levels.has(level) ? level : "warn",
      redact: ["token", "authorization", "*.authorization", "*.headers"],
    },
    pino.destination(2),
  );
}

export type ServerLogger = Pick<pino.Logger, "debug" | "warn" | "error">;
