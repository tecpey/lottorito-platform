import type { QueryClient } from "./service.js";

export interface BatchLeaseContext {
  batchId: string;
  attemptId: string;
  workerId: string;
  fencingToken: string;
}

export interface BatchLeaseRuntimeOptions {
  workerId: string;
  leaseTtlMs: number;
}

export class BatchLeaseLost extends Error {
  constructor() {
    super("payout batch lease lost; stale worker must stop");
    this.name = "BatchLeaseLost";
  }
}

export function isBatchLeaseLost(error: unknown): boolean {
  if (error instanceof BatchLeaseLost) return true;
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { code?: unknown; message?: unknown };
  return candidate.code === "55000" && candidate.message === "LOT_BATCH_LEASE_LOST";
}

export async function assertBatchLease(
  client: QueryClient,
  lease: BatchLeaseContext,
): Promise<void> {
  try {
    await client.query(
      "SELECT private.assert_payout_batch_lease($1::uuid, $2::uuid, $3, $4::bigint)",
      [lease.batchId, lease.attemptId, lease.workerId, lease.fencingToken],
    );
  } catch (error) {
    if (isBatchLeaseLost(error)) throw new BatchLeaseLost();
    throw error;
  }
}

export async function heartbeatBatchLease(
  client: QueryClient,
  lease: BatchLeaseContext,
  leaseTtlMs: number,
): Promise<void> {
  try {
    await client.query(
      "SELECT private.heartbeat_payout_batch($1::uuid, $2::uuid, $3, $4::bigint, $5::integer)",
      [lease.batchId, lease.attemptId, lease.workerId, lease.fencingToken, leaseTtlMs],
    );
  } catch (error) {
    if (isBatchLeaseLost(error)) throw new BatchLeaseLost();
    throw error;
  }
}
