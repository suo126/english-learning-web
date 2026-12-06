import { notFound } from "next/navigation";
import { PracticePaperClient } from "@/components/practice/PracticePaperClient";
import {
  listVisibleManifestEntries,
  readSanitizedSessionPaper,
} from "@/lib/papers/manifest";

// Pre-rendered at build time: 38 published practice pages.
export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return listVisibleManifestEntries().map((paper) => ({ paperId: paper.id }));
}

export default async function PracticePaperPage({
  params,
}: {
  params: Promise<{ paperId: string }>;
}) {
  const { paperId } = await params;
  const clientPaper = readSanitizedSessionPaper(paperId);
  if (!clientPaper) {
    notFound();
  }

  return (
    <PracticePaperClient paperId={paperId} initialPaper={clientPaper} />
  );
}
