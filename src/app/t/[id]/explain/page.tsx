import type { Metadata } from "next";
import { ExplainView } from "@/components/ExplainView";

export const metadata: Metadata = { title: "Explain" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ExplainView topicId={id} />;
}
