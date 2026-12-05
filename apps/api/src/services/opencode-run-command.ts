import { OPENCODE_AUTO_APPROVE_FLAG, opencodeHeadlessEnabled } from "@optio/agent-adapters";
import { shellQuote } from "@optio/shared";
import { EXPORT_OPENCODE_CONFIG, EXPORT_OPENCODE_V2_BASE_URL } from "../utils/harness-config.js";

export const OPENCODE_V2_RUN_START = "[optio] Starting OpenCode v2 with a private server";

/** One pod command for Repo Tasks, reviews, Jobs and persistent-agent turns. */
export function opencodeRunCommand(
  env: Record<string, string>,
  resumeSessionId?: string,
): string[] {
  const model = env.OPTIO_OPENCODE_MODEL;
  const agent = env.OPTIO_OPENCODE_AGENT;
  const flags = [
    ...(model ? ["--model", shellQuote(model)] : []),
    ...(agent ? ["--agent", shellQuote(agent)] : []),
    ...(resumeSessionId ? ["--session", shellQuote(resumeSessionId)] : []),
  ].join(" ");
  const headless = opencodeHeadlessEnabled();
  return [
    ...EXPORT_OPENCODE_CONFIG,
    // Inspect the installed executable inside the agent container, not the API.
    // v2 needs a private server so it cannot reuse a background service with
    // another run's provider environment or MCP config.
    'case "$(opencode --version </dev/null 2>/dev/null || true)" in',
    '  2.*|v2.*|"opencode v2."*|"opencode 2."*)',
    `printf '%s\\n' '${OPENCODE_V2_RUN_START}'`,
    EXPORT_OPENCODE_V2_BASE_URL,
    `opencode --standalone run --format json${headless ? " --auto" : ""}${flags ? ` ${flags}` : ""} -- "$OPTIO_PROMPT" </dev/null`,
    "    ;;",
    "  *)",
    `opencode run --format json${headless ? ` ${OPENCODE_AUTO_APPROVE_FLAG}` : ""}${flags ? ` ${flags}` : ""} "$OPTIO_PROMPT" </dev/null`,
    "    ;;",
    "esac",
  ];
}
