#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const repoRoot = path.resolve(path.dirname(__filename), "..");
// Uploads live under assets/, not static/. Static files are published verbatim,
// so a 2.4-4.4 MB CMS original under static/ was shipped byte-for-byte next to
// its own optimized derivatives. assets/ keeps them as source material only.
const defaultMediaFolder = "assets/uploads/sveltia-content-desk";
const defaultPublicFolder = "/uploads/sveltia-content-desk";
const defaultContentDirs = ["content/products", "content/case-studies", "content/articles"];

function parseArgs(argv) {
  const args = {
    json: false,
    mediaFolder: defaultMediaFolder,
    publicFolder: defaultPublicFolder,
    contentDirs: [...defaultContentDirs],
    help: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") {
      args.json = true;
    } else if (arg === "--help" || arg === "-h") {
      args.help = true;
    } else if (arg === "--media-folder") {
      args.mediaFolder = argv[i + 1] || "";
      i += 1;
    } else if (arg.startsWith("--media-folder=")) {
      args.mediaFolder = arg.slice("--media-folder=".length);
    } else if (arg === "--public-folder") {
      args.publicFolder = argv[i + 1] || "";
      i += 1;
    } else if (arg.startsWith("--public-folder=")) {
      args.publicFolder = arg.slice("--public-folder=".length);
    } else if (arg === "--content-dir") {
      args.contentDirs.push(argv[i + 1] || "");
      i += 1;
    } else if (arg.startsWith("--content-dir=")) {
      args.contentDirs.push(arg.slice("--content-dir=".length));
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }

  args.mediaFolder = args.mediaFolder || defaultMediaFolder;
  args.publicFolder = args.publicFolder || defaultPublicFolder;
  args.contentDirs = args.contentDirs.filter(Boolean);
  return args;
}

function printHelp() {
  console.log(`Usage: node scripts/check-sveltia-upload-filenames.mjs [options]

Options:
  --json                         Print machine-readable JSON.
  --media-folder <path>          Upload folder relative to repo root.
                                 Default: ${defaultMediaFolder}
  --public-folder <path>         Public URL prefix for uploaded files.
                                 Default: ${defaultPublicFolder}
  --content-dir <path>           Extra Markdown content dir relative to repo root.
  -h, --help                     Show this help.
`);
}

function toPosix(value) {
  return value.replace(/\\/g, "/");
}

function normalizePublicPath(value) {
  const normalized = toPosix(value).replace(/\/{2,}/g, "/");
  return normalized.startsWith("/") ? normalized : `/${normalized}`;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function walkFiles(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function safeDecodeUri(value) {
  try {
    return { decoded: decodeURI(value), ok: true };
  } catch {
    return { decoded: value, ok: false };
  }
}

function hasNonAscii(value) {
  return [...value].some((char) => {
    const codePoint = char.codePointAt(0);
    return typeof codePoint === "number" && codePoint > 127;
  });
}

function suspiciousMojibake(value) {
  return /[\uFFFD]/u.test(value) ||
    /(?:脙|脗|芒鈧|忙鈥|忙碌|莽|盲|氓|茅隆|閺|娑|閳|閿|閵)/u.test(value);
}

function pathSegments(value) {
  return toPosix(value).split("/").filter(Boolean);
}

function relToRepo(filePath) {
  return toPosix(path.relative(repoRoot, filePath));
}

function relPublicPath(filePath, uploadRoot, publicFolder) {
  const publicRoot = normalizePublicPath(publicFolder).replace(/\/+$/, "");
  const rel = toPosix(path.relative(uploadRoot, filePath));
  return normalizePublicPath(`${publicRoot}/${rel}`);
}

function extractUploadRefs(markdown, publicFolder) {
  const prefix = normalizePublicPath(publicFolder).replace(/\/+$/, "");
  const refs = new Set();
  const pattern = new RegExp(`${escapeRegex(prefix)}/[^"'\\r\\n<>]*`, "gu");

  for (const match of markdown.matchAll(pattern)) {
    const ref = match[0]
      .trim()
      .replace(/[,\]}]+$/u, "")
      .replace(/(\.(?:avif|gif|jpe?g|pdf|png|svg|webp|zip))\)+$/iu, "$1");
    if (ref) refs.add(ref);
  }

  return [...refs];
}

function worstStatus(checks) {
  if (checks.some((check) => check.status === "error")) return "error";
  if (checks.some((check) => check.status === "warning")) return "warning";
  return "passed";
}

function audit(args) {
  const mediaFolder = toPosix(args.mediaFolder).replace(/^\/+/, "");
  const publicFolder = normalizePublicPath(args.publicFolder);
  const uploadRoot = path.join(repoRoot, mediaFolder);
  const checks = [];

  checks.push({ name: "site-root", status: "passed", message: `${repoRoot} present` });

  const uploadFiles = walkFiles(uploadRoot);
  if (!existsSync(uploadRoot)) {
    checks.push({
      name: "upload-root",
      status: "warning",
      message: `${mediaFolder} not found`
    });
  } else {
    checks.push({
      name: "upload-root",
      status: "passed",
      message: `${uploadFiles.length} upload file(s) found`
    });
  }

  const nonAsciiFiles = uploadFiles
    .map((filePath) => path.relative(uploadRoot, filePath))
    .filter(hasNonAscii);
  checks.push({
    name: "filename-ascii",
    status: nonAsciiFiles.length ? "error" : "passed",
    message: nonAsciiFiles.length
      ? `${nonAsciiFiles.length} upload filename(s) contain non-ASCII characters`
      : "all upload filename segments are ASCII",
    evidence: nonAsciiFiles.slice(0, 20).map(toPosix)
  });

  const nonNfc = uploadFiles
    .map((filePath) => path.relative(uploadRoot, filePath))
    .filter((rel) => pathSegments(rel).some((segment) => segment !== segment.normalize("NFC")));
  checks.push({
    name: "filename-nfc",
    status: nonNfc.length ? "warning" : "passed",
    message: nonNfc.length
      ? `${nonNfc.length} filename segment(s) are not NFC-normalized`
      : "all upload filename segments are NFC-normalized",
    evidence: nonNfc.slice(0, 20).map(toPosix)
  });

  const suspiciousFiles = uploadFiles
    .map((filePath) => path.relative(uploadRoot, filePath))
    .filter(suspiciousMojibake);
  checks.push({
    name: "filename-mojibake",
    status: suspiciousFiles.length ? "warning" : "passed",
    message: suspiciousFiles.length
      ? `${suspiciousFiles.length} upload filename(s) look suspicious`
      : "no suspicious upload filename mojibake patterns found",
    evidence: suspiciousFiles.slice(0, 20).map(toPosix)
  });

  const publicPaths = new Map();
  for (const filePath of uploadFiles) {
    publicPaths.set(relPublicPath(filePath, uploadRoot, publicFolder), filePath);
  }

  const contentFiles = args.contentDirs
    .map((contentDir) => path.join(repoRoot, contentDir))
    .flatMap(walkFiles)
    .filter((filePath) => filePath.endsWith(".md"));

  const refs = [];
  for (const filePath of contentFiles) {
    const raw = readFileSync(filePath, "utf8");
    for (const ref of extractUploadRefs(raw, publicFolder)) {
      const decoded = safeDecodeUri(ref);
      refs.push({
        file: relToRepo(filePath),
        ref,
        decoded: normalizePublicPath(decoded.decoded),
        decodeOk: decoded.ok
      });
    }
  }

  const badDecode = refs.filter((item) => !item.decodeOk);
  checks.push({
    name: "reference-url-decode",
    status: badDecode.length ? "error" : "passed",
    message: badDecode.length
      ? `${badDecode.length} upload reference(s) cannot be decoded`
      : "all upload references decode as URI paths",
    evidence: badDecode.slice(0, 20)
  });

  const missing = refs.filter((item) => !publicPaths.has(item.decoded));
  checks.push({
    name: "reference-file-exists",
    status: missing.length ? "error" : "passed",
    message: missing.length
      ? `${missing.length} upload reference(s) do not match files on disk`
      : "all upload references match files on disk",
    evidence: missing.slice(0, 20)
  });

  const nonAsciiRefs = refs.filter((item) => hasNonAscii(item.decoded));
  checks.push({
    name: "reference-ascii",
    status: nonAsciiRefs.length ? "error" : "passed",
    message: nonAsciiRefs.length
      ? `${nonAsciiRefs.length} upload reference(s) contain non-ASCII characters`
      : "all upload references are ASCII after URL decoding",
    evidence: nonAsciiRefs.slice(0, 20)
  });

  const suspiciousRefs = refs.filter((item) => suspiciousMojibake(item.ref) || suspiciousMojibake(item.decoded));
  checks.push({
    name: "reference-mojibake",
    status: suspiciousRefs.length ? "warning" : "passed",
    message: suspiciousRefs.length
      ? `${suspiciousRefs.length} upload reference(s) look suspicious`
      : "no suspicious upload reference mojibake patterns found",
    evidence: suspiciousRefs.slice(0, 20)
  });

  const status = worstStatus(checks);
  return {
    siteId: path.basename(repoRoot),
    status,
    mediaFolder,
    publicFolder,
    files: uploadFiles.length,
    references: refs.length,
    checks,
    uploadBytes: uploadFiles.reduce((total, filePath) => total + statSync(filePath).size, 0)
  };
}

let args;
try {
  args = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
}

if (args.help) {
  printHelp();
  process.exit(0);
}

const result = audit(args);
const payload = {
  schema: "idwebsite.sveltia.upload-filename-check.v1",
  generatedAt: new Date().toISOString(),
  status: result.status,
  result
};

if (args.json) {
  console.log(JSON.stringify(payload, null, 2));
} else {
  console.log(`${result.status} sveltia upload filename check`);
  console.log(`site=${result.siteId} files=${result.files} references=${result.references}`);
  for (const check of result.checks) {
    console.log(`  ${check.status} ${check.name}: ${check.message}`);
    if (Array.isArray(check.evidence) && check.evidence.length > 0) {
      console.log(`    evidence=${JSON.stringify(check.evidence)}`);
    }
  }
}

process.exit(result.status === "error" ? 1 : 0);
