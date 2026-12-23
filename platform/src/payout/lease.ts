import type { QueryClient } from "./service.js";

export interface BatchLeaseContext {
  readonly kind: "daily_batch";
  readonly batchId: string;
  readonly attemptId: string;
  readonly workerId: string;
  /** PostgreSQL bigint is transported as a decimal string, never a JS number. */
  readonly fencingToken: string;
  readonly runDate: string;
  readonly heartbeatIntervalMs: number;
}

export interface BatchLeaseHeartbeat {
  status: "running";
  batchId: string;
  attemptId: string;
  fencingToken: string;
  leaseExpiresAt: string;
  heartbeatIntervalMs: number;
}

export class BatchLeaseControlError extends Error {
  readonly causeValue: unknown;

  constructor(message: string, causeValue?: unknown) {
    super(message);
    this.name = "BatchLeaseControlError";
    this.causeValue = causeValue;
  }
}

export class BatchLeaseLost extends BatchLeaseControlError {
  constructor(causeValue?: unknown) {
    super("payout batch lease lost; stale worker must stop immediately", causeValue);
    this.name = "BatchLeaseLost";
  }
}

function isRawLeaseLost(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { code?: unknown; message?: unknown };
  return candidate.code === "P0001" && candidate.message === "PAYOUT_LEASE_LOST";
}

export function isBatchLeaseLost(error: unknown): boolean {
  return error instanceof BatchLeaseLost || isRawLeaseLost(error);
}

export function isBatchLeaseControlError(error: unknown): boolean {
  return error instanceof BatchLeaseControlError || isRawLeaseLost(error);
}

function validateLease(lease: BatchLeaseContext): void {
  if (lease.kind !== "daily_batch"
      || !lease.batchId
      || !lease.attemptId
      || !lease.workerId.trim()
      || lease.workerId.length > 128
      || !/^(0|[1-9][0-9]*)$/.test(lease.fencingToken)
      || !/^\\d{4}-\\d{2}-\\d{2}$/.test(lease.runDate)
      || !Number.isSafeInteger(lease.heartbeatIntervalMs)
      || lease.heartbeatIntervalMs <= 0) {
    throw new BatchLeaseControlError("invalid payout batch lease context");
  }
}

/** Assert the exact worker/attempt/token inside the same transaction as a write. */
export async function assertBatchLease(
  client: QueryClient,
  lease: BatchLeaseContext,
): Promise<void> {
  try {
    validateLease(lease);
    await client.query(
      "SELECT private.assert_payout_batch_fence_v11($1,$2::uuid,$3::uuid,$4,$5::bigint)",
      [lease.kind, lease.batchId, lease.attemptId, lease.workerId, lease.fencingToken],
    );
  } catch (error) {
    if (isBatchLeaseLost(error)) throw new BatchLeaseLost(error);
    if (error instanceof BatchLeaseControlError) throw error;
    throw new BatchLeaseControlError("payout batch lease assertion failed; abort the write", error);
  }
}

/**
 * Renew only a still-live lease. The database reads its configured TTL and
 * heartbeat interval; callers cannot supply or silently change either value.
 */
export async function heartbeatBatchLease(
  client: QueryClient,
  lease: BatchLeaseContext,
): Promise<BatchLeaseHeartbeat> {
  try {
    validateLease(lease);
    const r = await client.query<{ result: BatchLeaseHeartbeat }>(
      "SELECT private.heartbeat_payout_batch_v11($1,$2::uuid,$3::uuid,$4,$5::bigint) AS result",
      [lease.kind, lease.batchId, lease.attemptId, lease.workerId, lease.fencingToken],
    );
    const result = r.rows[0]?.result;
    if (!result
        || result.status !== "running"
        || result.batchId !== lease.batchId
        || result.attemptId !== lease.attemptId
        || result.fencingToken !== lease.fencingToken
        || !Number.isSafeInteger(result.heartbeatIntervalMs)
        || result.heartbeatIntervalMs !== lease.heartbeatIntervalMs
        || typeof result.leaseExpiresAt !== "string") {
      throw new BatchLeaseControlError("database returned an inconsistent heartbeat response");
    }
    return result;
  } catch (error) {
    if (isBatchLeaseLost(error)) throw new BatchLeaseLost(error);
    if (error instanceof BatchLeaseControlError) throw error;
    throw new BatchLeaseControlError("payout batch heartbeat failed; stop the worker", error);
  }
}
