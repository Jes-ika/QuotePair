import type { Metadata } from "next";
import { NewTopicView } from "@/components/NewTopicView";

export const metadata: Metadata = { title: "Add a topic" };

export default function Page() {
  return <NewTopicView />;
}
