#!/usr/bin/env node
/**
 * Make the editor's one visible "Published" choice real.
 *
 * WHY THIS EXISTS
 * The products / case-studies / articles collections shipped `draft`,
 * `reviewStatus`, `productionReady` and `robots` as `widget: hidden` with
 * `draft: true` baked in. The rule behind that is right (AGENTS.md: content is a
 * draft until a human approves it) but on a deployed site it was unsatisfiable:
 * the fields were invisible, so every record saved from /admin/ stayed
 * `draft: true` for ever and NOTHING could be published. The approval gate did
 * its job; the UI gave the editor no way to say "I have approved this".
 *
 * The collections now show one control, `publishedState`, and this script turns
 * it into the fields Hugo and the gate actually read:
 *
 *   publishedState: "yes" -> draft: false, reviewStatus: approved,
 *                            productionReady: true, robots: index,follow
 *   anything else / absent -> draft: true,  reviewStatus: pending-review,
 *                            productionReady: false, robots: noindex,nofollow
 *
 * WHY A BUILD-TIME PASS RATHER THAN A CMS HOOK
 * Sveltia's `preSave` hook receives an Immutable Map and its return value has to
 * round-trip back through the bundle's own serialiser; getting that wrong
 * silently corrupts the record. Doing it here instead means the derivation is a
 * plain text transform that can be unit-tested, that self-heals on every build
 * (a record written by an older config is normalised on the next one), and that
 * behaves identically on the workstation and on the server.
 *
 * WHY IT RUNS BEFORE THE APPROVAL GATE
 * The gate must judge the DERIVED state, not the raw one: "Published = yes" is
 * the human approval, so by the time the gate looks at the record it should
 * already read `reviewStatus: approved`.
 *
 * Idempotent: a record whose derived fields already match is not rewritten, so
 * this adds no diff noise.
 *
 * Run: node scripts/sync-publish-state.mjs [--check]
 *   --check  report what would change and exit 1 if anything would (CI use)
 *
 * Publish provenance (used by scripts/deploy.ps1 and deploy/remote-build.sh):
 *   --write-attestation <file> --site-url <url>
 *       After a publish preflight and a production build, bind the generated
 *       public/ tree and the approved content/ tree into a small JSON receipt.
 *   --verify-attestation <file> --site-url <url>
 *       Read-only check used by `-SkipBuild` / `--skip-build`: the receipt must
 *       match the current public/, content/ and HEAD, and the requested origin.
 *       It never rewrites content, so refusing an unverified build cannot leave
 *       derived state behind in the checkout.
 */

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

const ROOT = process.cwd();
const CONTENT = join(ROOT, "content");

const ATTESTATION_VERSION = 1;
const ATTESTATION_GATE = "publish:preflight";

const argv = process.argv.slice(2);

function hasOption(flag) {
  return argv.includes(flag) || argv.some((arg) => arg.startsWith(`${flag}=`));
}

function optionValue(flag) {
  const equals = argv.find((arg) => arg.startsWith(`${flag}=`));
  if (equals) return equals.slice(flag.length + 1);
  const index = argv.indexOf(flag);
  if (index < 0) return null;
  const value = argv[index + 1];
  if (!value || value.startsWith("--")) {
    console.error(`${flag} needs a value`);
    process.exit(2);
  }
  return value;
}

const WRITE_ATTESTATION = hasOption("--write-attestation");
const VERIFY_ATTESTATION = hasOption("--verify-attestation");
const ATTESTATION_FILE =
  optionValue("--write-attestation") ?? optionValue("--verify-attestation");
const ATTESTATION_SITE_URL =
  optionValue("--site-url") ?? process.env.DOOR_SITE_URL ?? null;

if (WRITE_ATTESTATION && VERIFY_ATTESTATION) {
  console.error("--write-attestation and --verify-attestation cannot be combined");
  process.exit(2);
}

/** Deterministic digest of a directory tree: path, kind and bytes all matter. */
function hashTree(root, label) {
  let info;
  try {
    info = statSync(root);
  } catch {
    throw new Error(`${label} directory does not exist: ${root}`);
  }
  if (!info.isDirectory()) throw new Error(`${label} is not a directory: ${root}`);

  const hash = createHash("sha256");
  const visit = (dir) => {
    const names = readdirSync(dir).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const name of names) {
      const full = join(dir, name);
      const relPath = relative(root, full).split(sep).join("/");
      const entry = lstatSync(full);
      if (entry.isDirectory()) {
        hash.update(`D\0${relPath}\0`);
        visit(full);
      } else if (entry.isSymbolicLink()) {
        hash.update(`L\0${relPath}\0${readlinkSync(full)}\0`);
      } else if (entry.isFile()) {
        const bytes = readFileSync(full);
        hash.update(`F\0${relPath}\0${bytes.length}\0`);
        hash.update(bytes);
      } else {
        throw new Error(`${label} contains an unsupported entry: ${relPath}`);
      }
    }
  };
  visit(root);
  return hash.digest("hex");
}

function gitHead() {
  try {
    return (
      execFileSync("git", ["rev-parse", "HEAD"], {
        cwd: ROOT,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim() || null
    );
  } catch {
    return null;
  }
}

function requireSiteUrl() {
  if (!ATTESTATION_SITE_URL) {
    console.error("--site-url is required for publish attestations");
    process.exit(2);
  }
  return ATTESTATION_SITE_URL;
}

function rejectAttestation(message) {
  console.error(`publish attestation rejected: ${message}`);
  process.exit(1);
}

function writeAttestation(file) {
  const siteUrl = requireSiteUrl();
  if (!existsSync(join(ROOT, "public", "index.html"))) {
    rejectAttestation("public/index.html is missing — build before attesting");
  }
  let artifactSha256;
  let contentSha256;
  try {
    artifactSha256 = hashTree(join(ROOT, "public"), "public");
    contentSha256 = hashTree(join(ROOT, "content"), "content");
  } catch (error) {
    rejectAttestation(error.message);
  }
  const record = {
    version: ATTESTATION_VERSION,
    gate: ATTESTATION_GATE,
    siteUrl,
    artifactSha256,
    contentSha256,
    sourceCommit: gitHead(),
    createdAt: new Date().toISOString(),
  };
  const target = resolve(ROOT, file);
  const temporary = `${target}.${process.pid}.tmp`;
  try {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`, "utf8");
    renameSync(temporary, target);
  } catch (error) {
    rmSync(temporary, { force: true });
    rejectAttestation(`could not write ${file}: ${error.message}`);
  }
  console.log(
    `publish attestation written — public ${artifactSha256.slice(0, 12)}… ` +
      `for ${siteUrl}`,
  );
}

function verifyAttestation(file) {
  const siteUrl = requireSiteUrl();
  const target = resolve(ROOT, file);
  let record;
  try {
    record = JSON.parse(readFileSync(target, "utf8"));
  } catch (error) {
    rejectAttestation(
      `cannot read ${file}: ${error.message}. Run a normal publish ` +
        "(preflight + production build) before using skip-build.",
    );
  }
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    rejectAttestation(`${file} is not a publish attestation object`);
  }
  if (record.version !== ATTESTATION_VERSION || record.gate !== ATTESTATION_GATE) {
    rejectAttestation(
      `${file} was not produced after gate ${ATTESTATION_GATE} ` +
        `(version=${String(record.version)}, gate=${String(record.gate)})`,
    );
  }
  if (record.siteUrl !== siteUrl) {
    rejectAttestation(
      `the build was attested for ${JSON.stringify(record.siteUrl)}, not ${JSON.stringify(siteUrl)}`,
    );
  }
  let artifactSha256;
  let contentSha256;
  try {
    artifactSha256 = hashTree(join(ROOT, "public"), "public");
    contentSha256 = hashTree(join(ROOT, "content"), "content");
  } catch (error) {
    rejectAttestation(error.message);
  }
  if (record.artifactSha256 !== artifactSha256) {
    rejectAttestation(
      "public/ no longer matches the attested build artifact — it was modified or " +
        "rebuilt after the gate; run a normal publish instead of skip-build",
    );
  }
  if (record.contentSha256 !== contentSha256) {
    rejectAttestation(
      "content/ changed after the preflight and build — the attested artifact is stale",
    );
  }
  const head = gitHead();
  if ((record.sourceCommit ?? null) !== head) {
    rejectAttestation(
      `HEAD moved since the build (${String(record.sourceCommit)} -> ${String(head)}) — rebuild before publishing`,
    );
  }
  console.log(
    `publish attestation ok — public ${artifactSha256.slice(0, 12)}… ` +
      `for ${siteUrl} at ${record.sourceCommit ?? "no-git"}`,
  );
}

if (VERIFY_ATTESTATION) {
  verifyAttestation(ATTESTATION_FILE);
  process.exit(0);
}
if (WRITE_ATTESTATION) {
  writeAttestation(ATTESTATION_FILE);
  process.exit(0);
}

// Only these sections carry the approval contract (matched by directory).
const APPROVAL_SECTIONS = new Set(["products", "case-studies", "articles"]);

const CHECK_ONLY = argv.includes("--check");
const rel = (p) => relative(ROOT, p).split(sep).join("/");

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (entry.endsWith(".md")) out.push(full);
  }
  return out;
}

/** Split `---\n…\n---\n body` into its three parts without a YAML dependency. */
function splitFrontMatter(text) {
  const match = /^(---\r?\n)([\s\S]*?)(\r?\n---\r?\n)([\s\S]*)$/.exec(text);
  if (!match) return null;
  return { open: match[1], front: match[2], close: match[3], body: match[4] };
}

/** Replace a top-level scalar, or append it when absent. Keeps key order stable. */
function setScalar(front, key, value) {
  const pattern = new RegExp(`^${key}:[ \\t]*.*$`, "m");
  const line = `${key}: ${value}`;
  if (pattern.test(front)) return front.replace(pattern, line);
  // Insert before the first nested block (`ops:`) so the flat keys stay together.
  const opsAt = front.search(/^ops:[ \t]*$/m);
  if (opsAt >= 0) return `${front.slice(0, opsAt)}${line}\n${front.slice(opsAt)}`;
  return `${front}\n${line}`;
}

function removeScalar(front, key) {
  return front.replace(new RegExp(`^${key}:[ \\t]*.*\\r?\\n?`, "m"), "");
}

function readScalar(front, key) {
  const match = new RegExp(`^${key}:[ \\t]*(.*)$`, "m").exec(front);
  return match ? match[1].trim().replace(/^["']|["']$/g, "") : null;
}

const changed = [];
const skipped = [];

for (const file of walk(CONTENT)) {
  const parts = rel(file).split("/");
  // rel() is content/<section>/<slug>.md
  const section = parts[1];
  if (!APPROVAL_SECTIONS.has(section)) continue;
  if (file.endsWith(`${sep}_index.md`)) continue;

  const raw = readFileSync(file, "utf8");
  const split = splitFrontMatter(raw);
  if (!split) {
    skipped.push(`${rel(file)}: no YAML front matter`);
    continue;
  }

  let front = split.front;
  const state = readScalar(front, "publishedState");

  // A record written before the control existed has no `publishedState`. Leave
  // it completely alone: its existing draft/review fields are the historical
  // record of a real decision (most of them are the four placeholder products
  // that must stay drafts), and inventing a state for them would either publish
  // placeholder copy or silently flip an approval someone made by hand.
  if (state === null) continue;

  const publish = state.toLowerCase() === "yes";

  front = setScalar(front, "draft", publish ? "false" : "true");
  front = setScalar(front, "reviewStatus", publish ? "approved" : "pending-review");
  front = setScalar(front, "productionReady", publish ? "true" : "false");
  front = setScalar(front, "robots", publish ? "index,follow" : "noindex,nofollow");

  if (publish) {
    if (!readScalar(front, "publishedAt")) {
      front = setScalar(front, "publishedAt", new Date().toISOString().replace(/\.\d{3}Z$/, "Z"));
    }
  } else if (readScalar(front, "publishedAt")) {
    // A draft has not been published, so a publication date on it is a lie.
    front = removeScalar(front, "publishedAt");
  }

  const next = `${split.open}${front}${split.close}${split.body}`;
  if (next === raw) continue;

  changed.push(`${rel(file)}: publishedState=${state} -> draft:${publish ? "false" : "true"}`);
  if (!CHECK_ONLY) writeFileSync(file, next, "utf8");
}

if (changed.length) {
  const verb = CHECK_ONLY ? "would change" : "updated";
  console.log(`${verb} ${changed.length} record(s):`);
  for (const line of changed) console.log(`  - ${line}`);
} else {
  console.log("ok — every publishedState is already in sync");
}
if (skipped.length) {
  for (const line of skipped) console.log(`  note: ${line}`);
}

if (CHECK_ONLY && changed.length) process.exit(1);
