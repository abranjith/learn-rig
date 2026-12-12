import { describe, expect, it } from "vitest";
import { createSanitizer, sanitizeLines } from "../../scripts/sanitize-fixture.js";

/** A made-up account name, kept out of literal paths so the personal-paths check stays meaningful. */
const USER = "someone-real";

const WIN = {
  paths: [
    {
      path: `C:\\Users\\${USER}\\AppData\\Local\\Temp\\lr-live-x\\ws`,
      placeholder: "<WORKSPACE>",
    },
    {
      path: `C:\\Users\\${USER}\\AppData\\Local\\Temp\\learn-rig-run-y`,
      placeholder: "<RUNDIR>",
    },
    {
      path: `C:\\Users\\${USER}\\AppData\\Local\\Temp\\lr-live-x\\canary`,
      placeholder: "<CANARY>",
    },
  ],
  home: `C:\\Users\\${USER}`,
};

function recording(sessionId: string, tool: string) {
  return [
    JSON.stringify({
      type: "system",
      subtype: "init",
      cwd: `C:\\Users\\${USER}\\AppData\\Local\\Temp\\lr-live-x\\ws`,
      session_id: sessionId,
      uuid: sessionId,
      additional_directories: [`C:/Users/${USER}/AppData/Local/Temp/lr-live-x/ws`],
      capabilities: { a: 1 },
      startup_timing: { b: 2 },
      analytics_disabled: true,
      powershell_path: `C:\\Users\\${USER}\\bin\\pwsh.exe`,
    }),
    JSON.stringify({
      type: "assistant",
      message: {
        id: "msg_011ChwJL9W17Bx6frpyKhgmW",
        content: [
          { type: "thinking", thinking: "secret plan", signature: "abc" },
          {
            type: "tool_use",
            id: tool,
            name: "Read",
            input: {
              file_path: `C:\\Users\\${USER}\\AppData\\Local\\Temp\\lr-live-x\\canary\\c.txt`,
            },
          },
        ],
      },
      session_id: sessionId,
      request_id: "req_011ChwJL9SXUzeNuBNNncNGu",
      timestamp: "2026-12-12T05:43:42.769Z",
    }),
    JSON.stringify({
      type: "rate_limit_event",
      rate_limit_info: {
        status: "allowed",
        resetsAt: 1797069000,
        unifiedWindows: { five_hour: { utilization: 0.18 } },
      },
    }),
    JSON.stringify({
      type: "result",
      total_cost_usd: 0.00054,
      modelUsage: { m: { costUSD: 0.00054 } },
      credential_expires_at: "2026-12-29T13:41:41.059Z",
      result: `read C:\\\\Users\\\\${USER}\\\\x`,
    }),
  ];
}

describe("sanitizeLines", () => {
  const a = sanitizeLines(
    recording("9dc26003-0588-44d1-9092-5ccb83413014", "toolu_01ExxbBCynm7eCwYgJmjLZmt"),
    WIN,
  );
  const text = a.join("\n");

  it("replaces Windows home, workspace and planted canary paths in every spelling", () => {
    expect(text).not.toContain(USER);
    expect(JSON.parse(a[0] ?? "").cwd).toBe("<WORKSPACE>");
    expect(JSON.parse(a[0] ?? "").additional_directories).toEqual(["<WORKSPACE>"]);
    expect(JSON.parse(a[0] ?? "").powershell_path).toBe("<HOME>\\bin\\pwsh.exe");
    expect(text).toContain("<CANARY>\\\\c.txt");
  });

  it("replaces a POSIX home path", () => {
    const [line] = sanitizeLines([`{"cwd":"/home/${USER}/work/ws","x":"/home/${USER}/.claude"}`], {
      paths: [{ path: `/home/${USER}/work/ws`, placeholder: "<WORKSPACE>" }],
      home: `/home/${USER}`,
    });
    expect(JSON.parse(line ?? "")).toEqual({ cwd: "<WORKSPACE>", x: "<HOME>/.claude" });
  });

  it("drops capabilities, timings, signatures, credential expiry and thinking text", () => {
    expect(text).not.toContain("capabilities");
    expect(text).not.toContain("startup_timing");
    expect(text).not.toContain("signature");
    expect(text).not.toContain("credential_expires_at");
    expect(text).not.toContain("secret plan");
  });

  it("fixes analytics, utilization, resets, timestamps and costs", () => {
    expect(JSON.parse(a[0] ?? "").analytics_disabled).toBe(false);
    const rate = JSON.parse(a[2] ?? "").rate_limit_info;
    expect(rate.resetsAt).toBe(1767225600);
    expect(rate.unifiedWindows.five_hour.utilization).toBe(0.5);
    expect(JSON.parse(a[1] ?? "").timestamp).toBe("2026-01-01T00:00:00.000Z");
    const result = JSON.parse(a[3] ?? "");
    expect(result.total_cost_usd).toBe(0.001);
    expect(result.modelUsage.m.costUSD).toBe(0.001);
  });

  it("gives ids stable placeholders, the same across two recordings", () => {
    const b = sanitizeLines(
      recording("11111111-2222-4333-8444-555555555555", "toolu_99OtherId"),
      WIN,
    );
    expect(b).toEqual(a);
    expect(JSON.parse(a[0] ?? "").session_id).toBe("00000000-0000-4000-8000-000000000001");
    expect(JSON.parse(a[1] ?? "").message.id).toBe("msg_0001");
    expect(JSON.parse(a[1] ?? "").request_id).toBe("req_0001");
    expect(JSON.parse(a[1] ?? "").message.content[1].id).toBe("toolu_0001");
  });

  it("cleans text that is not JSON", () => {
    expect(createSanitizer(WIN).line(`C:\\Users\\${USER}\\x not json`)).toBe("<HOME>\\x not json");
  });
});
