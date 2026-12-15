#!/usr/bin/env node
/**
 * Mirrors the runtime content JSON into the private R2 bucket bound to the Worker as
 * `CONTENT` (see src/lib/content/store.ts).
 *
 * Usage:
 *   R2_ACCOUNT_ID=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... \
 *   node scripts/upload-content.mjs [--bucket cet4-content] [--dry-run]
 *
 * Uploads:
 *   content/papers/<id>/paper.json   -> papers/<id>/paper.json
 *   content/reviews/<id>.json        -> reviews/<id>.json
 *   content/translations/<id>.json   -> translations/<id>.json
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const accountId = process.env.R2_ACCOUNT_ID?.trim();
const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
const bucket = (process.argv.find((a) => a.startsWith("--bucket="))?.split("=")[1] ?? "cet4-content").trim();
const dryRun = process.argv.includes("--dry-run");

if (!accountId || !accessKeyId || !secretAccessKey) {
  console.error("Missing R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY");
  process.exit(1);
}

const HOST = `${accountId}.r2.cloudflarestorage.com`;
const REGION = "auto";
const SERVICE = "s3";

const sha256Hex = (data) => crypto.createHash("sha256").update(data).digest("hex");
const hmac = (key, data) => crypto.createHmac("sha256", key).update(data).digest();

function signingKey(dateStamp) {
  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, REGION);
  const kService = hmac(kRegion, SERVICE);
  return hmac(kService, "aws4_request");
}

function encodePath(key) {
  return "/" + key.split("/").map(encodeURIComponent).join("/");
}

async function putObject(key, body, contentType) {
  const bodyHash = sha256Hex(body);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const canonicalUri = encodePath(`${bucket}/${key}`);
  const canonicalHeaders =
    `host:${HOST}\n` + `x-amz-content-sha256:${bodyHash}\n` + `x-amz-date:${amzDate}\n`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = [
    "PUT",
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    bodyHash,
  ].join("\n");

  const scope = `${dateStamp}/${REGION}/${SERVICE}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");
  const signature = crypto
    .createHmac("sha256", signingKey(dateStamp))
    .update(stringToSign)
    .digest("hex");

  const res = await fetch(`https://${HOST}${canonicalUri}`, {
    method: "PUT",
    headers: {
      Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
      "x-amz-content-sha256": bodyHash,
      "x-amz-date": amzDate,
      "Content-Type": contentType,
      "Content-Length": String(body.length),
    },
    body,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`PUT ${key} failed: ${res.status} ${text.slice(0, 300)}`);
  }
}

function collectFiles() {
  const root = process.cwd();
  const files = [];

  const papersDir = path.join(root, "content", "papers");
  for (const id of fs.readdirSync(papersDir).sort()) {
    const file = path.join(papersDir, id, "paper.json");
    if (fs.existsSync(file)) files.push({ key: `papers/${id}/paper.json`, file });
  }

  const reviewsDir = path.join(root, "content", "reviews");
  if (fs.existsSync(reviewsDir)) {
    for (const name of fs.readdirSync(reviewsDir).sort()) {
      if (!name.endsWith(".json")) continue;
      files.push({ key: `reviews/${name}`, file: path.join(reviewsDir, name) });
    }
  }

  const translationsDir = path.join(root, "content", "translations");
  if (fs.existsSync(translationsDir)) {
    for (const name of fs.readdirSync(translationsDir).sort()) {
      if (!name.endsWith(".json")) continue;
      files.push({ key: `translations/${name}`, file: path.join(translationsDir, name) });
    }
  }

  const readingAnalysisDir = path.join(root, "content", "reading-analysis");
  if (fs.existsSync(readingAnalysisDir)) {
    for (const name of fs.readdirSync(readingAnalysisDir).sort()) {
      if (!name.endsWith(".json")) continue;
      files.push({
        key: `reading-analysis/${name}`,
        file: path.join(readingAnalysisDir, name),
      });
    }
  }
  return files;
}

const files = collectFiles();
console.log(`[upload-content] ${files.length} objects -> r2://${bucket}${dryRun ? " (dry run)" : ""}`);

let done = 0;
for (const { key, file } of files) {
  const body = fs.readFileSync(file);
  if (!dryRun) await putObject(key, body, "application/json; charset=utf-8");
  done += 1;
  if (done % 20 === 0) console.log(`  ... ${done}/${files.length}`);
}
console.log(`[upload-content] done: ${done} objects`);
