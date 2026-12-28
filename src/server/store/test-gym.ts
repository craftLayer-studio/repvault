import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { orgs, staff } from "../db/schema";
import { newToken } from "./ids";
import type { Org } from "./org";

/** Test helper: an empty real gym with an owner and a desk person, beside whatever else is in the database. */
export async function realGym(db: Db, id = "org_iron", over: Partial<typeof orgs.$inferInsert> = {}): Promise<{ org: Org; ownerId: string; deskId: string }> {
  await db.insert(orgs).values({ id, name: "Iron Gym", city: "Nagpur", upiVpa: "iron@okbank", whatsapp: "+919800000001", checkinToken: newToken(), trialToken: newToken(), ...over });
  const digits = String([...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1e7, 7)).padStart(7, "0");
  const ownerId = `stf_${id}_owner`;
  const deskId = `stf_${id}_desk`;
  await db.insert(staff).values([
    { id: ownerId, orgId: id, name: "Ravi Owner", phone: `+9170${digits}1`, role: "owner" },
    { id: deskId, orgId: id, name: "Dina Desk", phone: `+9170${digits}2`, role: "desk" },
  ]);
  const [org] = await db.select().from(orgs).where(eq(orgs.id, id));
  return { org, ownerId, deskId };
}
