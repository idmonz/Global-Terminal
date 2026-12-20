import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { personalData } from "@/lib/personal-data";
import Workspace from "@/components/next/Workspace";
import "@/components/next/next.css";
import "@/components/next/home-tokens.css";
export const metadata = { title: "ORBIT · Personal research", robots: { index: false } };
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (
    !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test((await headers()).get("host") ?? "") ||
    (await searchParams).mode !== "fixture"
  )
    notFound();
  return <Workspace data={await personalData()} account={(await cookies()).has("gt_session")} />;
}
