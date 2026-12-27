#!/usr/bin/env bun
/**
 * Single zero-drift sync script for `urim-search`:
 *   1. Builds release `urim-wasm`, `urim-ffi`, and `urim-cli`.
 *   2. Copies `urim_wasm.wasm`, `urim-bundle.urim.gz`, `search-pack.json.br`,
 *      `LICENSE`, and `THIRD_PARTY_NOTICES.md` into `packages/js` and `packages/python`.
 *   3. Verifies lockstep version alignment across Cargo.toml, packages/js/package.json,
 *      and packages/python/pyproject.toml.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

function sha256File(p) {
  return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
}

function copyFile(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

const cargoToml = fs.readFileSync(path.join(ROOT, "Cargo.toml"), "utf8");
const verMatch = cargoToml.match(/\[workspace\.package\][\s\S]*?version\s*=\s*"([^"]+)"/);
if (!verMatch) throw new Error("Could not parse workspace version from Cargo.toml");
const version = verMatch[1];

// 1. Build native + WASM artifacts
run("cargo", ["build", "--release", "--target", "wasm32-unknown-unknown", "-p", "urim-wasm"]);
run("cargo", ["build", "--release", "-p", "urim-ffi", "-p", "urim-cli"]);

// 2. Sync mirrors into packages/js and packages/python
const wasmSrc = path.join(ROOT, "target/wasm32-unknown-unknown/release/urim_wasm.wasm");
const bundleGz = path.join(ROOT, "data/urim-bundle.urim.gz");
const packBr = path.join(ROOT, "data/search-pack.json.br");

copyFile(wasmSrc, path.join(ROOT, "packages/js/urim_wasm.wasm"));
fs.chmodSync(path.join(ROOT, "packages/js/urim_wasm.wasm"), 0o644);
copyFile(bundleGz, path.join(ROOT, "packages/js/urim-bundle.urim.gz"));
copyFile(packBr, path.join(ROOT, "packages/js/search-pack.json.br"));
copyFile(path.join(ROOT, "LICENSE"), path.join(ROOT, "packages/js/LICENSE"));
copyFile(path.join(ROOT, "THIRD_PARTY_NOTICES.md"), path.join(ROOT, "packages/js/THIRD_PARTY_NOTICES.md"));

copyFile(path.join(ROOT, "LICENSE"), path.join(ROOT, "packages/python/LICENSE"));
copyFile(path.join(ROOT, "THIRD_PARTY_NOTICES.md"), path.join(ROOT, "packages/python/THIRD_PARTY_NOTICES.md"));

// 3. Generate llms-full.txt & .well-known/agent-skills/index.json (zero-drift agent discovery)
const llmsSections = [
  "README.md",
  "docs/architecture.md",
  "docs/pack-format.md",
  "docs/distillation.md",
  "docs/benchmarks.md",
  "docs/integration.md",
  "pipeline/README.md",
  "bench/README.md",
];
const llmsFull =
  `# Urim Search — Complete Single-Read Documentation (v${version})\n\n` +
  llmsSections
    .map((rel) => `<!-- source: ${rel} -->\n\n${fs.readFileSync(path.join(ROOT, rel), "utf8").trim()}`)
    .join("\n\n---\n\n") +
  "\n";
fs.writeFileSync(path.join(ROOT, "llms-full.txt"), llmsFull, "utf8");

const skillPath = path.join(ROOT, "skills/urim-search/SKILL.md");
const skillSha = sha256File(skillPath);
const wellKnownDir = path.join(ROOT, ".well-known/agent-skills");
fs.mkdirSync(wellKnownDir, { recursive: true });
const agentSkillsIndex = {
  $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
  skills: [
    {
      name: "urim-search",
      type: "skill-md",
      description:
        "Integrate, query, debug (explain), and extend urim-search — an offline, portable, zero-ML deterministic Scripture search engine across Rust, WASM/JS, Python, C-FFI, Blood, CLI, and offline stdio MCP.",
      url: "/skills/urim-search/SKILL.md",
      digest: `sha256:${skillSha}`,
    },
  ],
};
fs.writeFileSync(
  path.join(wellKnownDir, "index.json"),
  JSON.stringify(agentSkillsIndex, null, 2) + "\n",
  "utf8"
);

// 4. Assert lockstep version across all package manifests
const jsPkg = JSON.parse(fs.readFileSync(path.join(ROOT, "packages/js/package.json"), "utf8"));
const pyToml = fs.readFileSync(path.join(ROOT, "packages/python/pyproject.toml"), "utf8");
const pyVer = (pyToml.match(/^version\s*=\s*"([^"]+)"/m) || [])[1];
const mcpSrv = JSON.parse(fs.readFileSync(path.join(ROOT, "server.json"), "utf8"));
if (jsPkg.version !== version || pyVer !== version || mcpSrv.version !== version) {
  throw new Error(
    `Version drift: Cargo=${version}, packages/js=${jsPkg.version}, packages/python=${pyVer}, server.json=${mcpSrv.version}`
  );
}
for (const bloodPkg of ["package.blood", "blood/cabi/package.blood"]) {
  const bp = path.join(ROOT, bloodPkg);
  if (fs.existsSync(bp)) {
    const bv = (fs.readFileSync(bp, "utf8").match(/version:\s*"([^"]+)"/) || [])[1];
    if (bv !== version) throw new Error(`Version drift: Cargo=${version}, ${bloodPkg}=${bv}`);
  }
}

console.log(`Synced urim-search v${version}:`);
console.log(`  urim_wasm.wasm      : ${(fs.statSync(wasmSrc).size / 1024).toFixed(1)} KB (sha256=${sha256File(wasmSrc).slice(0, 12)})`);
console.log(`  urim-bundle.urim.gz : ${(fs.statSync(bundleGz).size / 1024).toFixed(1)} KB (sha256=${sha256File(bundleGz).slice(0, 12)})`);
console.log(`  search-pack.json.br : ${(fs.statSync(packBr).size / 1024).toFixed(1)} KB (sha256=${sha256File(packBr).slice(0, 12)})`);
console.log(`  llms-full.txt       : ${(llmsFull.length / 1024).toFixed(1)} KB | SKILL.md sha256=${skillSha.slice(0, 12)}`);
