import { TopicView } from "@/components/TopicView";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TopicView topicId={id} />;
}
