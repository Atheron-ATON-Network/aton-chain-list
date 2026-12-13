// The builder's image (zero-downtime 22:01Z: atheron/chain-list-builder, node 24 slim, task.mjs as the entrypoint, no shell needed):
// the base pinned by digest, production dependencies only, a non-root user, only the code and the entries copied in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const D = readFileSync(new URL("../Dockerfile", import.meta.url), "utf8");
const lines = D.split("\n").filter((l) => l.trim() && !l.trim().startsWith("#"));

test("node 24 slim, pinned by digest", () => {
  assert.match(lines[0], /^FROM node:24-slim@sha256:[0-9a-f]{64}$/);
  assert.equal(lines.filter((l) => l.startsWith("FROM")).length, 1);
});
test("production dependencies from the lock only, then a non-root user, exec-form entrypoint on task.mjs", () => {
  assert.ok(lines.includes("RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund"));
  assert.ok(lines.includes("USER node"));
  assert.equal(lines.at(-1), 'ENTRYPOINT ["node", "scripts/task.mjs"]');
  assert.ok(lines.indexOf("USER node") < lines.length - 1);
});
test("copies only the lock, the scripts and the entries; the image ignores the rest", () => {
  const copies = lines.filter((l) => l.startsWith("COPY")).map((l) => l.replace(/\s+/g, " "));
  assert.deepEqual(copies, ["COPY package.json package-lock.json ./", "COPY scripts/ scripts/", "COPY chains/ chains/"]);
  const ignore = readFileSync(new URL("../.dockerignore", import.meta.url), "utf8");
  for (const p of [".git", "node_modules", "test", ".github"]) assert.match(ignore, new RegExp(`^${p.replace(".", "\\.")}$`, "m"));
});
