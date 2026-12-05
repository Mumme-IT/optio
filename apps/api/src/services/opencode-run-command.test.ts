import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildAgentCommand } from "../workers/task-worker.js";
import { OPENCODE_V2_RUN_START } from "./opencode-run-command.js";
import { buildPooledAgentCommand } from "./pooled-agent-command.js";

const prompt = "--literal prompt with 'quotes' and spaces";
const model = "openai/gpt-6.2-sol#high";
const agent = "custom agent";
const config = "/optio/test run/opencode.json";
const resume = "ses_123";
const env = { OPTIO_OPENCODE_MODEL: model, OPTIO_OPENCODE_AGENT: agent };

const fakeCli = `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '%s\\n' "$CLI_VERSION"
  exit 0
fi
printf '%s\\n' "$OPENCODE_CONFIG"
printf '%s\\n' "$@"
cat
exit 17
`;

function run(script: string[], version: string) {
  const temp = mkdtempSync(join(tmpdir(), "optio-opencode-launch-"));
  try {
    writeFileSync(join(temp, "opencode"), fakeCli, { mode: 0o700 });
    const result = spawnSync("/bin/sh", ["-c", script.join("\n")], {
      env: {
        PATH: `${temp}:/usr/bin:/bin`,
        CLI_VERSION: version,
        OPTIO_OPENCODE_CONFIG: config,
        OPTIO_PROMPT: prompt,
      },
      input: "stdin must not reach OpenCode",
      encoding: "utf8",
    });
    expect(result.error).toBeUndefined();
    expect(result.stderr).toBe("");
    expect(result.status).toBe(17);
    return result.stdout.trimEnd().split("\n").slice(1);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

afterEach(() => vi.unstubAllEnvs());

describe("OpenCode pod launch", () => {
  it.each(["opencode v2.4.4", "2.4.4"])(
    "starts v2 (%s) with a private service and literal repo task args",
    (version) => {
      vi.stubEnv("OPTIO_OPENCODE_HEADLESS", "false");
      const lines = buildAgentCommand("opencode", env, { resumeSessionId: resume });
      expect(run(lines, version)).toEqual([
        OPENCODE_V2_RUN_START,
        config,
        "--standalone",
        "run",
        "--format",
        "json",
        "--model",
        model,
        "--agent",
        agent,
        "--session",
        resume,
        "--",
        prompt,
      ]);
    },
  );

  it("uses v2 --auto for pooled jobs only when the existing headless rules are enabled", () => {
    vi.stubEnv("OPTIO_OPENCODE_HEADLESS", "true");
    const lines = buildPooledAgentCommand("opencode", env, { maxTurns: 10, label: "job" });
    expect(run(lines, "opencode v2.4.4")).toEqual([
      OPENCODE_V2_RUN_START,
      config,
      "--standalone",
      "run",
      "--format",
      "json",
      "--auto",
      "--model",
      model,
      "--agent",
      agent,
      "--",
      prompt,
    ]);
  });

  it("keeps the existing v1 launcher and headless flag", () => {
    vi.stubEnv("OPTIO_OPENCODE_HEADLESS", "true");
    const lines = buildPooledAgentCommand("opencode", env, { maxTurns: 10, label: "job" });
    expect(run(lines, "1.14.20")).toEqual([
      config,
      "run",
      "--format",
      "json",
      "--dangerously-skip-permissions",
      "--model",
      model,
      "--agent",
      agent,
      prompt,
    ]);
  });
});
