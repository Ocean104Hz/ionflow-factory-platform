import { PreviewPage } from "@/src/features/factory-preview/page";
export const instant = false;
export default function Page({
  params,
}: {
  params: Promise<{ factoryId: string }>;
}) {
  return <PreviewPage params={params} masters />;
}
