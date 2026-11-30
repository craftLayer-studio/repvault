import Landing, { type LandingProps } from "@/components/Landing";
import { appUrl } from "@/server/config";
import { getDb } from "@/server/db/client";
import { qrDataUri } from "@/server/qr";
import { demoLinks } from "@/server/store/demo";

export const dynamic = "force-dynamic";

async function demoData(): Promise<LandingProps["demo"]> {
  try {
    const links = await demoLinks(await getDb());
    if (!links) return null;
    return {
      gym: links.gym,
      city: links.city,
      checkin: { path: links.checkinPath, qr: await qrDataUri(appUrl() + links.checkinPath) },
      trial: { path: links.trialPath, qr: await qrDataUri(appUrl() + links.trialPath) },
      showcase: links.showcase,
      today: links.today,
    };
  } catch (e) {
    // The page still sells without the demo database; the demo buttons then explain on /demo.
    console.error("[repvault] landing demo data", e);
    return null;
  }
}

export default async function Home() {
  return <Landing demo={await demoData()} />;
}
