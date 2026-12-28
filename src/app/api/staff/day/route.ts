import { getDb } from "@/server/db/client";
import { assertSameOrigin, BadRequest, handle, int, optDay, optStr, readBody } from "@/server/http";
import { requireStaff } from "@/server/session";
import { closeDay } from "@/server/store/day-close";

const MAX_PAISE = 1_000_000_000;

/** Close the signed-in person's own day with the cash they counted. */
export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const s = await requireStaff(["owner", "desk"]);
    const body = await readBody(request);
    const day = optDay(body, "day");
    if (day === undefined) throw new BadRequest("Pick the day to close");
    return closeDay(await getDb(), {
      orgId: s.orgId,
      staffId: s.staffId,
      day,
      openingPaise: int(body, "openingPaise", 0, MAX_PAISE),
      countedPaise: int(body, "countedPaise", 0, MAX_PAISE),
      handedOverPaise: int(body, "handedOverPaise", 0, MAX_PAISE),
      note: optStr(body, "note", 200)?.trim(),
      shownExpectedPaise: int(body, "shownExpectedPaise", -MAX_PAISE, MAX_PAISE),
    });
  });
}
