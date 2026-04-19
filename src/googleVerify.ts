import { google } from 'googleapis';
import { z } from 'zod';
import { ENV } from './env';

type GoogleEntitlement = { active: boolean; expiresAt?: number; productId?: string };

const ServiceAccountSchema = z.object({
  client_email: z.string(),
  private_key: z.string(),
});

function authClient() {
  if (!ENV.GOOGLE_SERVICE_ACCOUNT_JSON) {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON missing on server');
  }
  const parsed = ServiceAccountSchema.parse(JSON.parse(ENV.GOOGLE_SERVICE_ACCOUNT_JSON));
  return new google.auth.JWT({
    email: parsed.client_email,
    key: parsed.private_key,
    scopes: ['https://www.googleapis.com/auth/androidpublisher'],
  });
}

export async function verifyGooglePlaySubscription(params: {
  packageName: string;
  purchaseToken: string;
  productIds: string[];
}): Promise<GoogleEntitlement> {
  const auth = authClient();
  const androidpublisher = google.androidpublisher({ version: 'v3', auth });

  // We don't know which subscriptionId the token belongs to; try all candidate productIds.
  let best: { expiresAt?: number; productId?: string; active?: boolean } = {};
  for (const subscriptionId of params.productIds) {
    try {
      const res = await androidpublisher.purchases.subscriptions.get({
        packageName: params.packageName,
        subscriptionId,
        token: params.purchaseToken,
      });
      const data = res.data as unknown as { expiryTimeMillis?: string; cancelReason?: number; paymentState?: number };
      const expiresAt = data.expiryTimeMillis ? Number(data.expiryTimeMillis) : undefined;
      const now = Date.now();
      const cancelled = typeof data.cancelReason === 'number' && data.cancelReason !== 0;
      const active = !!expiresAt && expiresAt > now && !cancelled;
      if (!best.expiresAt || (expiresAt && expiresAt > best.expiresAt)) {
        best = { expiresAt, productId: subscriptionId, active };
      }
    } catch {
      // try next subscriptionId
    }
  }
  return { active: !!best.active, expiresAt: best.expiresAt, productId: best.productId };
}

