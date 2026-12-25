import type { Metadata } from "next";
import { DemoView } from "@/components/DemoView";

export const metadata: Metadata = { title: "Demo check" };

export default function Page() {
  return <DemoView />;
}
