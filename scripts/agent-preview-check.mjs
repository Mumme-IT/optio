import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

export const PREVIEW_REF = "refs/heads/test/opencode-v2-agent-image";
export const PREVIEW_REMOTE = "https://github.com/Mumme-IT/optio.git";
const BASE = "06a61853417ac8e3d500f59988a65aba05762950";
const PATHS = new Set([
  ".github/workflows/mumme-it-opencode-v2-pod-smoke.yml",
  ".husky/pre-commit",
  ".husky/pre-push",
  "docs/opencode-v2-agent-pod-test.md",
  "images/base.Dockerfile",
  "scripts/agent-preview-check.mjs",
  "scripts/agent-preview-check.test.mjs",
  "scripts/install-opencode-v2.sh",
  "scripts/smoke-opencode-v2-pod.py",
  "scripts/smoke-opencode-v2-pod.sh",
]);

export function previewUpdate(remoteName, remoteUrl, stdin, head) {
  const lines = stdin.trim().split("\n");
  if (remoteName !== "origin" || remoteUrl !== PREVIEW_REMOTE || lines.length !== 1) return null;
  const [localRef, commit, dest, old, extra] = lines[0].trim().split(/\s+/);
  if (!localRef || extra || !/^[0-9a-f]{40}$/.test(old ?? "")) return null;
  if (dest !== PREVIEW_REF || commit !== head || !/^[0-9a-f]{40}$/.test(head)) return null;
  return old;
}

export function previewPaths(paths) {
  return paths.length > 0 && paths.every((path) => PATHS.has(path));
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

function checkHistory() {
  git("merge-base", "--is-ancestor", BASE, "HEAD");
  const range = `${BASE}..HEAD`;
  if (git("rev-list", "--min-parents=2", range)) throw new Error("Preview history must be linear.");
  const commits = git("rev-list", "--max-count=101", range).split("\n").filter(Boolean);
  if (!commits.length || commits.length > 100) throw new Error("Invalid preview revision range.");
  for (const commit of commits) {
    const paths = git(
      "diff-tree",
      "--no-commit-id",
      "--name-only",
      "--no-renames",
      "-r",
      "-z",
      commit,
    )
      .split("\0")
      .filter(Boolean);
    if (!previewPaths(paths))
      throw new Error("Preview accepts only the agent image and its test files.");
  }
}

function checkScope() {
  checkHistory();
  if (git("status", "--porcelain"))
    throw new Error("Commit changes before publishing the preview.");
}

function localChecks() {
  const run = (command, ...args) => execFileSync(command, args, { stdio: "inherit" });
  run(process.execPath, "--test", "scripts/agent-preview-check.test.mjs");
  run("sh", "-n", "scripts/install-opencode-v2.sh");
  run("bash", "-n", "scripts/smoke-opencode-v2-pod.sh");
  run(
    "python3",
    "-c",
    'from pathlib import Path; p = Path("scripts/smoke-opencode-v2-pod.py"); compile(p.read_bytes(), str(p), "exec")',
  );
}

function main() {
  const [mode, remoteName, remoteUrl] = process.argv.slice(2);
  const head = git("rev-parse", "HEAD");
  if (mode === "--staged") {
    if (git("branch", "--show-current") !== PREVIEW_REF.slice("refs/heads/".length)) return 2;
    if (git("remote", "get-url", "origin") !== PREVIEW_REMOTE) return 2;
    checkHistory();
    const staged = git("diff", "--cached", "--name-only", "--no-renames", "-z")
      .split("\0")
      .filter(Boolean);
    if (!previewPaths(staged)) return 2;
    localChecks();
    return 0;
  }
  if (mode === "--ci") {
    const { GITHUB_ACTIONS, GITHUB_REPOSITORY, GITHUB_REF, GITHUB_SHA } = process.env;
    if (
      GITHUB_ACTIONS !== "true" ||
      GITHUB_REPOSITORY !== "Mumme-IT/optio" ||
      GITHUB_REF !== PREVIEW_REF ||
      GITHUB_SHA !== head
    ) {
      throw new Error("Not the authorized preview workflow.");
    }
  } else if (mode === "--local") {
    const old = previewUpdate(remoteName, remoteUrl, readFileSync(0, "utf8"), head);
    if (!old) return 2; // The hook must run its ordinary full verification.
    if (!/^0+$/.test(old)) git("merge-base", "--is-ancestor", old, head);
  } else {
    throw new Error("Expected --local, --ci or --staged.");
  }

  checkScope();
  localChecks();
  console.log("Agent preview checks passed. This is not a full release check.");
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
