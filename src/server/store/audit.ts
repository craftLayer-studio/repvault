import type { Db, Tx } from "../db/client";
import { auditLog } from "../db/schema";
import { newId } from "./ids";

export type AuditAction = "discount_over_limit" | "write_off" | "write_off_undone";

export interface AuditEntry {
  staffId?: string;
  action: AuditAction;
  entity: "membership";
  entityId: string;
  /** Ids, dates and amounts only: no names or phones, so the log can stay when a person is erased. */
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  reason: string;
}

/** Add one line to the log. There is no function that changes or removes a line. */
export async function logAudit(tx: Db | Tx, orgId: string, entry: AuditEntry, now: Date): Promise<void> {
  await tx.insert(auditLog).values({ id: newId("aud"), orgId, createdAt: now, ...entry });
}
