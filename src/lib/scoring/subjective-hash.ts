import crypto from "node:crypto";

export function computeSubjectiveTextHash(
  paperId: string,
  kind: "writing" | "translation",
  text: string
): string {
  const normalized = text.trim().replace(/\s+/g, " ");
  return crypto
    .createHash("sha256")
    .update(`${paperId}::${kind}::${normalized}`)
    .digest("hex")
    .slice(0, 32);
}
