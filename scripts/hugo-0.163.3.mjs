#!/usr/bin/env node

import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import https from "node:https";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const HUGO_VERSION = "0.163.3";
const DEFAULT_RELEASE_BASE = `https://github.com/gohugoio/hugo/releases/download/v${HUGO_VERSION}`;
const RELEASE_BASE = (process.env.HUGO_RELEASE_BASE_URL || DEFAULT_RELEASE_BASE).replace(/\/$/, "");
const CHECKSUMS_NAME = `hugo_${HUGO_VERSION}_checksums.txt`;
const DOWNLOAD_TIMEOUT_MS = Number(process.env.HUGO_DOWNLOAD_TIMEOUT_MS || 90000);

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "..");
const cacheRoot = path.join(repoRoot, ".cache", "hugo", `v${HUGO_VERSION}`);

const assetByPlatform = {
  "linux-x64": `hugo_extended_${HUGO_VERSION}_linux-amd64.tar.gz`,
  "linux-arm64": `hugo_extended_${HUGO_VERSION}_linux-arm64.tar.gz`,
  "win32-x64": `hugo_extended_${HUGO_VERSION}_windows-amd64.zip`,
};

function currentPlatformKey() {
  return `${process.platform}-${process.arch}`;
}

function platformAssetName() {
  const assetName = assetByPlatform[currentPlatformKey()];

  if (!assetName) {
    throw new Error(
      `No pinned Hugo Extended ${HUGO_VERSION} asset configured for ${currentPlatformKey()}. ` +
        "Set HUGO_BINARY to a Hugo Extended 0.163.3 binary if this platform needs local builds.",
    );
  }

  return assetName;
}

function curlCommand() {
  return process.platform === "win32" ? "curl.exe" : "curl";
}

function powerShellQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function hugoBinaryName() {
  return process.platform === "win32" ? "hugo.exe" : "hugo";
}

function runVersion(binaryPath) {
  return spawnSync(binaryPath, ["version"], {
    cwd: repoRoot,
    encoding: "utf8",
    windowsHide: true,
  });
}

function assertExpectedVersion(binaryPath) {
  const result = runVersion(binaryPath);
  const output = `${result.stdout || ""}${result.stderr || ""}`;

  if (result.status !== 0 || !output.includes(`v${HUGO_VERSION}`)) {
    throw new Error(
      `Expected Hugo ${HUGO_VERSION}, but ${binaryPath} returned: ${output.trim() || "no output"}`,
    );
  }
}

async function binaryExists(binaryPath) {
  try {
    await fs.access(binaryPath);
    assertExpectedVersion(binaryPath);
    return true;
  } catch {
    return false;
  }
}

async function downloadWithCurl(url, destinationPath) {
  await fs.mkdir(path.dirname(destinationPath), { recursive: true });
  const tempPath = `${destinationPath}.tmp`;
  await fs.rm(tempPath, { force: true });

  const result = spawnSync(
    curlCommand(),
    [
      "--location",
      "--fail",
      "--silent",
      "--show-error",
      "--retry",
      "3",
      "--connect-timeout",
      "30",
      "--max-time",
      String(Math.ceil(DOWNLOAD_TIMEOUT_MS / 1000)),
      "--output",
      tempPath,
      url,
    ],
    {
      cwd: repoRoot,
      stdio: "inherit",
      windowsHide: true,
    },
  );

  if (result.error) {
    if (result.error.code === "ENOENT") {
      return false;
    }

    throw result.error;
  }

  if (result.status !== 0) {
    await fs.rm(tempPath, { force: true });
    throw new Error(`curl exited with status ${result.status} while downloading ${url}`);
  }

  await fs.rename(tempPath, destinationPath);
  return true;
}

async function downloadWithNode(url, destinationPath, redirectsLeft = 5) {
  await fs.mkdir(path.dirname(destinationPath), { recursive: true });
  const tempPath = `${destinationPath}.tmp`;

  await new Promise((resolve, reject) => {
    let settled = false;
    const fail = async (error) => {
      if (settled) {
        return;
      }

      settled = true;
      try {
        await fs.rm(tempPath, { force: true });
      } catch {
        // Best effort cleanup only.
      }

      reject(error);
    };

    const request = https.get(
      url,
      {
        headers: {
          "User-Agent": "idwebsite-door-hugo-version-pin",
        },
      },
      async (response) => {
        const statusCode = response.statusCode || 0;
        response.setTimeout(DOWNLOAD_TIMEOUT_MS, () => {
          response.destroy(new Error(`Download timed out after ${DOWNLOAD_TIMEOUT_MS}ms: ${url}`));
        });

        if (statusCode >= 300 && statusCode < 400 && response.headers.location) {
          response.resume();

          if (redirectsLeft <= 0) {
            reject(new Error(`Too many redirects while downloading ${url}`));
            return;
          }

          try {
            await download(new URL(response.headers.location, url).toString(), destinationPath, redirectsLeft - 1);
            if (!settled) {
              settled = true;
              resolve();
            }
          } catch (error) {
            await fail(error);
          }

          return;
        }

        if (statusCode !== 200) {
          response.resume();
          await fail(new Error(`Download failed with HTTP ${statusCode}: ${url}`));
          return;
        }

        try {
          await pipeline(response, createWriteStream(tempPath));
          await fs.rename(tempPath, destinationPath);
          if (!settled) {
            settled = true;
            resolve();
          }
        } catch (error) {
          await fail(error);
        }
      },
    );

    request.on("error", fail);
    request.setTimeout(DOWNLOAD_TIMEOUT_MS, () => {
      request.destroy(new Error(`Download timed out after ${DOWNLOAD_TIMEOUT_MS}ms: ${url}`));
    });
  });
}

async function download(url, destinationPath) {
  if (await downloadWithCurl(url, destinationPath)) {
    return;
  }

  await downloadWithNode(url, destinationPath);
}

async function sha256(filePath) {
  const hash = createHash("sha256");

  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
  }

  return hash.digest("hex");
}

async function verifyChecksum(archivePath, assetName) {
  const checksumsPath = path.join(cacheRoot, CHECKSUMS_NAME);

  try {
    await fs.access(checksumsPath);
  } catch {
    await download(`${RELEASE_BASE}/${CHECKSUMS_NAME}`, checksumsPath);
  }

  const checksums = await fs.readFile(checksumsPath, "utf8");
  const checksumLine = checksums
    .split(/\r?\n/)
    .find((line) => line.endsWith(`  ${assetName}`) || line.endsWith(` *${assetName}`));

  if (!checksumLine) {
    throw new Error(`No checksum entry found for ${assetName}`);
  }

  const expectedHash = checksumLine.trim().split(/\s+/)[0];
  const actualHash = await sha256(archivePath);

  if (actualHash !== expectedHash) {
    throw new Error(`Checksum mismatch for ${assetName}`);
  }
}

function runCommand(command, args) {
  const result = spawnSync(command, args, {
    cwd: repoRoot,
    stdio: "inherit",
    windowsHide: true,
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    throw new Error(`${command} exited with status ${result.status}`);
  }
}

async function extractArchive(archivePath, extractDir) {
  await fs.rm(extractDir, { recursive: true, force: true });
  await fs.mkdir(extractDir, { recursive: true });

  if (archivePath.endsWith(".zip")) {
    runCommand("powershell.exe", [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-Command",
      `Expand-Archive -LiteralPath ${powerShellQuote(archivePath)} -DestinationPath ${powerShellQuote(extractDir)} -Force`,
    ]);
    return;
  }

  if (archivePath.endsWith(".tar.gz")) {
    runCommand("tar", ["-xzf", archivePath, "-C", extractDir]);
    return;
  }

  throw new Error(`Unsupported Hugo archive type: ${archivePath}`);
}

async function ensurePinnedHugo() {
  if (process.env.HUGO_BINARY) {
    const binaryPath = path.resolve(process.env.HUGO_BINARY);
    assertExpectedVersion(binaryPath);
    return binaryPath;
  }

  const platformKey = currentPlatformKey();
  const assetName = platformAssetName();
  const installDir = path.join(cacheRoot, platformKey);
  const binaryPath = path.join(installDir, hugoBinaryName());

  if (await binaryExists(binaryPath)) {
    return binaryPath;
  }

  const archivePath = path.join(cacheRoot, assetName);

  try {
    await fs.access(archivePath);
  } catch {
    console.error(`Downloading Hugo Extended ${HUGO_VERSION} for ${platformKey}...`);
    await download(`${RELEASE_BASE}/${assetName}`, archivePath);
  }

  await verifyChecksum(archivePath, assetName);
  await extractArchive(archivePath, installDir);

  if (process.platform !== "win32") {
    await fs.chmod(binaryPath, 0o755);
  }

  assertExpectedVersion(binaryPath);
  return binaryPath;
}

async function main() {
  const binaryPath = await ensurePinnedHugo();
  const args = process.argv.slice(2);
  const child = spawn(binaryPath, args.length ? args : ["version"], {
    cwd: repoRoot,
    env: process.env,
    stdio: "inherit",
    windowsHide: true,
  });

  child.on("error", (error) => {
    console.error(error.message);
    process.exit(1);
  });

  child.on("exit", (code, signal) => {
    if (signal) {
      console.error(`Hugo terminated by signal ${signal}`);
      process.exit(1);
    }

    process.exit(code ?? 0);
  });
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
