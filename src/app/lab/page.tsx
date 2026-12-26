import type { Metadata } from "next";
import { LabWorkspaceClient } from "@/components/lab/LabWorkspaceClient";
import { isLabEnabled, verifyLabRequest } from "@/lib/lab/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "实验精学舱 · CET-4 Studio",
  description: "私人语境精学与 CompoundOS 复利联调实验区",
  referrer: "no-referrer",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function LabPage() {
  const enabled = isLabEnabled();
  const session = enabled ? await verifyLabRequest() : null;

  return (
    <LabWorkspaceClient
      initialEnabled={enabled}
      initialAuthenticated={session !== null}
      initialExpiresAt={
        session ? new Date(session.expiresAtMs).toISOString() : null
      }
    />
  );
}
