import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PaperPage } from "@/components/PaperPage";
import { getDb } from "@/server/db/client";
import { documentPage } from "@/server/store/documents";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Receipt", robots: { index: false } };

export default async function ReceiptPage({ params }: PageProps<"/r/[token]">) {
  const { token } = await params;
  const paper = await documentPage(await getDb(), token);
  if (!paper) notFound();
  return <PaperPage paper={paper} />;
}
