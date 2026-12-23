import type { Metadata } from "next";
import { SessionView } from "@/components/SessionView";

export const metadata: Metadata = { title: "Check" };

export default async function Page({ params }: { params: Promise<{ id: string; sid: string }> }) {
  const { id, sid } = await params;
  return <SessionView topicId={id} sessionId={sid} />;
}
