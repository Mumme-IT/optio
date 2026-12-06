import assert from "node:assert/strict";
import test from "node:test";
import {
  PREVIEW_REF,
  PREVIEW_REMOTE,
  previewPaths,
  previewUpdate,
} from "./agent-preview-check.mjs";

const head = "a".repeat(40);
const old = "b".repeat(40);
const line = (dest = PREVIEW_REF, sha = head, prev = old) => `HEAD ${sha} ${dest} ${prev}\n`;

test("accepts only a single exact preview ref from the checked-out commit", () => {
  assert.equal(previewUpdate("origin", PREVIEW_REMOTE, line(), head), old);
  assert.equal(
    previewUpdate("origin", PREVIEW_REMOTE, line(PREVIEW_REF, head, "0".repeat(40)), head),
    "0".repeat(40),
  );
  for (const dest of ["refs/heads/main", "refs/heads/build/opencode-v2-api", "refs/tags/v1"]) {
    assert.equal(previewUpdate("origin", PREVIEW_REMOTE, line(dest), head), null);
  }
  assert.equal(
    previewUpdate("origin", PREVIEW_REMOTE, line() + line("refs/heads/main"), head),
    null,
  );
  assert.equal(previewUpdate("origin", PREVIEW_REMOTE, line(PREVIEW_REF, old), head), null);
  assert.equal(
    previewUpdate("origin", PREVIEW_REMOTE, line(PREVIEW_REF, "0".repeat(40)), head),
    null,
  );
  assert.equal(previewUpdate("upstream", PREVIEW_REMOTE, line(), head), null);
  assert.equal(previewUpdate("origin", "https://github.com/else/optio.git", line(), head), null);
});

test("rejects product code, release workflows and production configuration", () => {
  assert.equal(previewPaths(["images/base.Dockerfile", "scripts/install-opencode-v2.sh"]), true);
  assert.equal(previewPaths([]), false);
  for (const path of [
    "apps/api/src/main.ts",
    ".github/workflows/release.yml",
    "Dockerfile.api",
    "helm/optio/values.yaml",
    "pnpm-lock.yaml",
  ]) {
    assert.equal(previewPaths(["images/base.Dockerfile", path]), false);
  }
});
