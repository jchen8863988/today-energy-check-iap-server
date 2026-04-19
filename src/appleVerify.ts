import { z } from 'zod';
import { ENV } from './env';

const AppleVerifyResponseSchema = z.object({
  status: z.number(),
  environment: z.string().optional(),
  latest_receipt_info: z.array(z.any()).optional(),
  receipt: z.any().optional(),
  // Apple's response is loosely typed; we only need key fields.
});

type AppleEntitlement = { active: boolean; expiresAt?: number; productId?: string; environment?: 'production' | 'sandbox' };

function endpoint(isSandbox: boolean): string {
  return isSandbox ? 'https://sandbox.itunes.apple.com/verifyReceipt' : 'https://buy.itunes.apple.com/verifyReceipt';
}

async function postVerify(url: string, body: unknown): Promise<unknown> {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return await r.json();
}

function pickLatestActive(info: unknown[], productIds: Set<string>): { expiresAt?: number; productId?: string; cancelled?: boolean } {
  let best: { expiresAt?: number; productId?: string; cancelled?: boolean } = {};
  for (const it of info) {
    const any = it as Record<string, unknown>;
    const pid = typeof any.product_id === 'string' ? any.product_id : undefined;
    if (!pid || !productIds.has(pid)) continue;
    const expMsStr = typeof any.expires_date_ms === 'string' ? any.expires_date_ms : undefined;
    const expMsNum = typeof any.expires_date_ms === 'number' ? any.expires_date_ms : undefined;
    const expiresAt = expMsStr ? Number(expMsStr) : expMsNum;
    if (!expiresAt || Number.isNaN(expiresAt)) continue;
    const cancelled = typeof any.cancellation_date_ms === 'string' || typeof any.cancellation_date === 'string';
    if (!best.expiresAt || expiresAt > best.expiresAt) {
      best = { expiresAt, productId: pid, cancelled };
    }
  }
  return best;
}

export async function verifyAppleSubscription(params: {
  receipt: string;
  bundleId: string;
  productIds: string[];
}): Promise<AppleEntitlement> {
  if (!ENV.APPLE_SHARED_SECRET) {
    throw new Error('APPLE_SHARED_SECRET missing on server');
  }
  const productIds = new Set(params.productIds);
  const payload = {
    'receipt-data': params.receipt,
    password: ENV.APPLE_SHARED_SECRET,
    'exclude-old-transactions': true,
  };

  const primary = ENV.APPLE_USE_PRODUCTION_FIRST ? endpoint(false) : endpoint(true);
  const fallback = ENV.APPLE_USE_PRODUCTION_FIRST ? endpoint(true) : endpoint(false);

  const first = AppleVerifyResponseSchema.parse(await postVerify(primary, payload));
  // 21007: sandbox receipt sent to production; 21008: production receipt sent to sandbox
  const needFallback = first.status === 21007 || first.status === 21008;
  const resp = needFallback ? AppleVerifyResponseSchema.parse(await postVerify(fallback, payload)) : first;

  if (resp.status !== 0) {
    return { active: false, environment: resp.environment === 'Sandbox' ? 'sandbox' : 'production' };
  }
  const latest = Array.isArray(resp.latest_receipt_info) ? resp.latest_receipt_info : [];
  const picked = pickLatestActive(latest, productIds);
  const now = Date.now();
  const active = !!picked.expiresAt && picked.expiresAt > now && !picked.cancelled;
  return {
    active,
    expiresAt: picked.expiresAt,
    productId: picked.productId,
    environment: resp.environment === 'Sandbox' ? 'sandbox' : 'production',
  };
}

