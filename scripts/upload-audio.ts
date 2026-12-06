import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  getAudioBaseUrl,
  joinAudioUrl,
  readAudioManifest,
  writeAudioManifest,
} from "../src/lib/papers/audio";

export interface FfprobeAudioResult {
  codecName: string;
  durationSec: number;
  sampleRate?: number;
  channels?: number;
}

export interface FaststartCheckResult {
  faststart: boolean;
  moovOffset: number | null;
  mdatOffset: number | null;
}

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  endpoint: string;
}

interface CliOptions {
  paperId: string;
  filePath: string;
  key: string;
  dryRun: boolean;
}

const SAFE_ID_RE = /^[a-z0-9-]+$/;

function printUsage(): void {
  console.log(`Usage:
  tsx scripts/upload-audio.ts --paper <paperId> --file <path> [--key <r2Key>] [--dry-run]

Checks & pipeline:
  1. ffprobe check: verifies audio stream codec is AAC and reads durationSec
  2. MP4 faststart check: verifies 'moov' atom precedes 'mdat' atom
  3. PUT to Cloudflare R2 with Content-Type: audio/mp4
  4. HEAD verify: checks audio/mp4, content-length, and accept-ranges: bytes
  5. Range verify: sends Range: bytes=0-1 and asserts HTTP 206 Partial Content
  6. Appends/updates entry in content/audio-manifest.json
`);
}

function parseArgs(argv: string[]): CliOptions {
  let paperId = "";
  let filePath = "";
  let key = "";
  let dryRun = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      printUsage();
      process.exit(0);
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--paper" && i + 1 < argv.length) {
      paperId = argv[++i].trim();
    } else if (arg === "--file" && i + 1 < argv.length) {
      filePath = argv[++i].trim();
    } else if (arg === "--key" && i + 1 < argv.length) {
      key = argv[++i].trim();
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }

  if (!paperId || !SAFE_ID_RE.test(paperId)) {
    throw new Error(
      `Invalid or missing --paper "${paperId}". Expected kebab-case id matching /^[a-z0-9-]+$/.`
    );
  }
  if (!filePath) {
    throw new Error("Missing required --file <path> argument.");
  }

  const resolvedFile = path.resolve(filePath);
  if (!fs.existsSync(resolvedFile)) {
    throw new Error(`Audio file not found: ${resolvedFile}`);
  }

  const resolvedKey =
    key.replace(/^\/+/, "") ||
    `cet4/${paperId}/${path.basename(resolvedFile)}`;

  return {
    paperId,
    filePath: resolvedFile,
    key: resolvedKey,
    dryRun,
  };
}

/**
 * Verifies with ffprobe that the file contains an AAC audio stream and returns durationSec.
 */
export function probeAudioWithFfprobe(filePath: string): FfprobeAudioResult {
  const rawOut = execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration,format_name:stream=codec_type,codec_name,sample_rate,channels",
      "-of",
      "json",
      filePath,
    ],
    { encoding: "utf8" }
  );

  const parsed = JSON.parse(rawOut) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      sample_rate?: string;
      channels?: number;
    }>;
  };

  const audioStream = parsed.streams?.find((s) => s.codec_type === "audio");
  if (!audioStream) {
    throw new Error(`ffprobe found no audio stream in ${filePath}`);
  }
  if (audioStream.codec_name !== "aac") {
    throw new Error(
      `Expected AAC audio codec, got "${audioStream.codec_name ?? "unknown"}". Convert with: ffmpeg -i input -c:a aac -b:a 96k -movflags +faststart out.m4a`
    );
  }

  const durationNum = Number(parsed.format?.duration);
  if (!Number.isFinite(durationNum) || durationNum <= 0) {
    throw new Error(`Invalid duration reported by ffprobe: ${parsed.format?.duration}`);
  }

  return {
    codecName: audioStream.codec_name,
    durationSec: Number(durationNum.toFixed(3)),
    sampleRate: audioStream.sample_rate
      ? Number(audioStream.sample_rate)
      : undefined,
    channels: audioStream.channels,
  };
}

/**
 * Parses top-level MP4 ISO BMFF boxes and checks whether 'moov' precedes 'mdat'.
 */
export function checkMp4Faststart(filePath: string): FaststartCheckResult {
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const fd = fs.openSync(filePath, "r");

  let offset = 0;
  let moovOffset: number | null = null;
  let mdatOffset: number | null = null;
  const headerBuf = Buffer.alloc(16);

  try {
    while (offset + 8 <= fileSize) {
      const bytesRead = fs.readSync(fd, headerBuf, 0, 16, offset);
      if (bytesRead < 8) break;

      const size32 = headerBuf.readUInt32BE(0);
      const boxType = headerBuf.toString("ascii", 4, 8);
      let boxSize = size32;

      if (size32 === 1) {
        if (bytesRead < 16) break;
        const size64 = headerBuf.readBigUInt64BE(8);
        boxSize = Number(size64);
      } else if (size32 === 0) {
        boxSize = fileSize - offset;
      }

      if (!Number.isFinite(boxSize) || boxSize < 8) {
        throw new Error(
          `Corrupt MP4 box "${boxType}" at offset ${offset} (size=${boxSize})`
        );
      }

      if (boxType === "moov" && moovOffset === null) {
        moovOffset = offset;
      } else if (boxType === "mdat" && mdatOffset === null) {
        mdatOffset = offset;
      }

      offset += boxSize;
    }
  } finally {
    fs.closeSync(fd);
  }

  if (moovOffset === null || mdatOffset === null) {
    throw new Error(
      `MP4 faststart check failed: missing required boxes (moov=${moovOffset}, mdat=${mdatOffset})`
    );
  }

  const faststart = moovOffset < mdatOffset;
  if (!faststart) {
    throw new Error(
      `MP4 faststart check failed: moov (${moovOffset}) appears after mdat (${mdatOffset}). Re-mux with -movflags +faststart.`
    );
  }

  return { faststart, moovOffset, mdatOffset };
}

function loadR2Config(): R2Config {
  const accountId = process.env.R2_ACCOUNT_ID?.trim() ?? "";
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim() ?? "";
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim() ?? "";
  const bucket = process.env.R2_BUCKET?.trim() ?? "";
  const explicitEndpoint = process.env.R2_ENDPOINT?.trim().replace(/\/+$/, "") ?? "";

  const missing: string[] = [];
  if (!accountId && !explicitEndpoint) missing.push("R2_ACCOUNT_ID");
  if (!accessKeyId) missing.push("R2_ACCESS_KEY_ID");
  if (!secretAccessKey) missing.push("R2_SECRET_ACCESS_KEY");
  if (!bucket) missing.push("R2_BUCKET");

  if (missing.length > 0) {
    throw new Error(
      `Missing required R2 environment variable(s): ${missing.join(", ")}`
    );
  }

  const endpoint =
    explicitEndpoint || `https://${accountId}.r2.cloudflarestorage.com`;

  return { accountId, accessKeyId, secretAccessKey, bucket, endpoint };
}

function hmacSha256(key: crypto.BinaryLike, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data, "utf8").digest();
}

function sha256Hex(data: crypto.BinaryLike): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function encodeRfc3986Path(rawPath: string): string {
  return rawPath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

/**
 * Generates AWS Signature Version 4 headers for S3-compatible Cloudflare R2 requests.
 */
export function signS3Request(params: {
  method: "PUT" | "HEAD" | "GET";
  url: URL;
  payloadSha256: string;
  headers?: Record<string, string>;
  config: R2Config;
  now?: Date;
}): Record<string, string> {
  const { method, url, payloadSha256, config } = params;
  const now = params.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const region = "auto";
  const service = "s3";

  const baseHeaders: Record<string, string> = {
    host: url.host,
    "x-amz-content-sha256": payloadSha256,
    "x-amz-date": amzDate,
  };
  for (const [k, v] of Object.entries(params.headers ?? {})) {
    baseHeaders[k.toLowerCase()] = v.trim();
  }

  const sortedHeaderKeys = Object.keys(baseHeaders).sort();
  const canonicalHeaders = sortedHeaderKeys
    .map((k) => `${k}:${baseHeaders[k]}\n`)
    .join("");
  const signedHeaders = sortedHeaderKeys.join(";");

  const canonicalUri = encodeRfc3986Path(url.pathname);
  const canonicalQuerystring = "";
  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQuerystring,
    canonicalHeaders,
    signedHeaders,
    payloadSha256,
  ].join("\n");

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${config.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = crypto
    .createHmac("sha256", kSigning)
    .update(stringToSign, "utf8")
    .digest("hex");

  return {
    ...baseHeaders,
    Authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

async function verifyUploadedAudio(params: {
  r2Url: URL;
  publicUrl: string | null;
  expectedBytes: number;
  config: R2Config;
}): Promise<void> {
  const { r2Url, publicUrl, expectedBytes, config } = params;
  const emptyPayloadHash = sha256Hex("");

  const verifyHead = async (targetUrl: URL, signed: boolean) => {
    const headers = signed
      ? signS3Request({
          method: "HEAD",
          url: targetUrl,
          payloadSha256: emptyPayloadHash,
          config,
        })
      : {};
    const res = await fetch(targetUrl, { method: "HEAD", headers });
    if (!res.ok) {
      throw new Error(`HEAD ${targetUrl.href} failed with HTTP ${res.status}`);
    }
    const contentType = res.headers.get("content-type")?.toLowerCase() ?? "";
    const contentLength = res.headers.get("content-length") ?? "";
    const acceptRanges = res.headers.get("accept-ranges")?.toLowerCase() ?? "";

    if (!contentType.includes("audio/mp4")) {
      throw new Error(
        `HEAD ${targetUrl.href} expected content-type audio/mp4, got "${contentType}"`
      );
    }
    if (contentLength !== String(expectedBytes)) {
      throw new Error(
        `HEAD ${targetUrl.href} expected content-length ${expectedBytes}, got "${contentLength}"`
      );
    }
    if (acceptRanges !== "bytes") {
      throw new Error(
        `HEAD ${targetUrl.href} expected accept-ranges "bytes", got "${acceptRanges}"`
      );
    }
  };

  const verifyRange = async (targetUrl: URL, signed: boolean) => {
    const extraHeaders = { Range: "bytes=0-1" };
    const headers = signed
      ? signS3Request({
          method: "GET",
          url: targetUrl,
          payloadSha256: emptyPayloadHash,
          headers: extraHeaders,
          config,
        })
      : extraHeaders;
    const res = await fetch(targetUrl, { method: "GET", headers });
    if (res.status !== 206) {
      throw new Error(
        `Range GET bytes=0-1 on ${targetUrl.href} must return HTTP 206, got HTTP ${res.status}`
      );
    }
    const buf = await res.arrayBuffer();
    if (buf.byteLength !== 2) {
      throw new Error(
        `Range GET bytes=0-1 on ${targetUrl.href} expected 2 bytes, got ${buf.byteLength}`
      );
    }
  };

  if (publicUrl) {
    const pub = new URL(publicUrl);
    await verifyHead(pub, false);
    await verifyRange(pub, false);
  } else {
    await verifyHead(r2Url, true);
    await verifyRange(r2Url, true);
  }
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const buffer = fs.readFileSync(opts.filePath);
  const bytes = buffer.length;
  const sha256 = sha256Hex(buffer);

  console.log(`[upload-audio] Probing AAC codec via ffprobe: ${opts.filePath}`);
  const probe = probeAudioWithFfprobe(opts.filePath);

  console.log(`[upload-audio] Checking MP4 moov/faststart atom order...`);
  const faststartCheck = checkMp4Faststart(opts.filePath);

  const entry = {
    key: opts.key,
    bytes,
    sha256,
    durationSec: probe.durationSec,
    faststart: faststartCheck.faststart,
  };

  if (opts.dryRun) {
    console.log("[upload-audio] Dry-run succeeded. Manifest entry preview:");
    console.log(JSON.stringify({ [opts.paperId]: entry }, null, 2));
    return;
  }

  const config = loadR2Config();
  const r2Url = new URL(`${config.endpoint}/${config.bucket}/${opts.key}`);

  console.log(`[upload-audio] Uploading ${bytes} bytes to ${r2Url.href}...`);
  const putHeaders = signS3Request({
    method: "PUT",
    url: r2Url,
    payloadSha256: sha256,
    headers: {
      "Content-Type": "audio/mp4",
      "Content-Length": String(bytes),
      "Cache-Control": "public, max-age=31536000, immutable",
    },
    config,
  });

  const putRes = await fetch(r2Url, {
    method: "PUT",
    headers: putHeaders,
    body: buffer,
  });
  if (!putRes.ok) {
    const errText = await putRes.text().catch(() => "");
    throw new Error(`R2 PUT failed with HTTP ${putRes.status}: ${errText}`);
  }

  const audioBaseUrl = getAudioBaseUrl();
  const publicUrl = audioBaseUrl ? joinAudioUrl(audioBaseUrl, opts.key) : null;

  console.log(
    `[upload-audio] Verifying HEAD & Range bytes=0-1 against ${publicUrl ?? r2Url.href}...`
  );
  await verifyUploadedAudio({
    r2Url,
    publicUrl,
    expectedBytes: bytes,
    config,
  });

  const manifest = readAudioManifest();
  manifest.papers[opts.paperId] = entry;
  writeAudioManifest(manifest);

  console.log(
    `[upload-audio] Verified and updated content/audio-manifest.json for "${opts.paperId}".`
  );
}

const isEntrypoint =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  main().catch((err) => {
    console.error("[upload-audio] Error:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
