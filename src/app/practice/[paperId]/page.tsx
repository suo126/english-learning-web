import { notFound } from "next/navigation";
import { PracticePaperClient } from "@/components/practice/PracticePaperClient";
import {
  listVisibleManifestEntries,
  readSanitizedSessionPaper,
} from "@/lib/papers/manifest";
import { getManifestEntryById } from "@/lib/papers/manifest";
import { readTranslationForPaper } from "@/lib/papers/translations";
import { mergeTranslationIntoPaper } from "@/lib/papers/translation-merge";

// Pre-rendered at build time: 38 published practice pages.
export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return listVisibleManifestEntries().map((paper) => ({ paperId: paper.id }));
}

/**
 * The static first paint carries the sanitized paper plus its offline reading translation
 * (same sidecar /api/papers merges), so 「译」/「双语对照」 work before the client refetch
 * lands and no "本卷暂未提供内置译文" flash appears on papers that do ship translations.
 */
function withTranslation(paperId: string, clientPaper: ReturnType<typeof readSanitizedSessionPaper>) {
  if (!clientPaper) return clientPaper;
  const entry = getManifestEntryById(paperId);
  const result = readTranslationForPaper(paperId, entry?.contentHash ?? clientPaper.contentHash);
  if (result.status !== "ok") return clientPaper;
  return mergeTranslationIntoPaper(clientPaper, result.translation);
}

export default async function PracticePaperPage({
  params,
}: {
  params: Promise<{ paperId: string }>;
}) {
  const { paperId } = await params;
  const basePaper = readSanitizedSessionPaper(paperId);
  if (!basePaper) {
    notFound();
  }
  const manifestEntry = getManifestEntryById(paperId);
  const clientPaper = withTranslation(paperId, basePaper) ?? basePaper;
  const paperVersion =
    manifestEntry?.version ?? basePaper.version ?? basePaper.contentHash;

  return (
    <PracticePaperClient
      paperId={paperId}
      initialPaper={clientPaper}
      version={paperVersion}
      missingAudioUnits={manifestEntry?.missingAudioUnits}
    />
  );
}
