import express from 'express';
import cors from 'cors';
import { z } from 'zod';
import { ENV } from './env';
import { verifyAppleSubscription } from './appleVerify';
import { verifyGooglePlaySubscription } from './googleVerify';
import { generateAiSuggestions } from './aiSuggestions';
import { createFamilyShare, getFamilyShare, pruneExpiredShares } from './familyShareStore';

const app = express();
app.use(cors({ origin: ENV.CORS_ORIGIN === '*' ? true : ENV.CORS_ORIGIN }));
app.use(express.json({ limit: '2mb' }));

const VerifyBodySchema = z.union([
  z.object({
    platform: z.literal('ios'),
    receipt: z.string().min(10),
    bundleId: z.string().min(3),
    productIds: z.array(z.string().min(3)).min(1),
  }),
  z.object({
    platform: z.literal('android'),
    purchaseToken: z.string().min(10),
    packageName: z.string().min(3),
    productIds: z.array(z.string().min(3)).min(1),
  }),
]);

app.post('/v1/iap/verify', async (req, res) => {
  const parsed = VerifyBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, message: 'Bad request' });
    return;
  }
  try {
    if (parsed.data.platform === 'ios') {
      const r = await verifyAppleSubscription(parsed.data);
      res.json({ ok: true, entitlement: { ...r, source: 'app_store' as const } });
      return;
    }
    const r = await verifyGooglePlaySubscription(parsed.data);
    res.json({ ok: true, entitlement: { ...r, source: 'play' as const } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    res.status(500).json({ ok: false, message: msg });
  }
});

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

app.post('/v1/ai/suggestions', async (req, res) => {
  try {
    const suggestions = await generateAiSuggestions(req.body);
    res.json({ ok: true, suggestions });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    res.status(400).json({ ok: false, message: msg });
  }
});

const FamilyShareSchema = z.object({
  locale: z.string().optional(),
  appName: z.string().optional(),
  title: z.string().optional(),
  score: z.number().min(0).max(100),
  tag: z.string().min(1).max(80),
  line: z.string().min(1).max(240),
  disclaimer: z.string().optional(),
});

app.post('/v1/family/share', async (req, res) => {
  const parsed = FamilyShareSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, message: 'Bad request' });
    return;
  }
  try {
    pruneExpiredShares();
    const token = createFamilyShare(parsed.data);
    const base = (ENV.FAMILY_SHARE_BASE_URL || '').replace(/\/+$/, '');
    const url = base ? `${base}/f/${token}` : `/f/${token}`;
    res.json({ ok: true, token, url });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    res.status(500).json({ ok: false, message: msg });
  }
});

app.get('/f/:token', (req, res) => {
  const token = String(req.params.token ?? '').trim();
  if (!/^[a-zA-Z0-9]{8,64}$/.test(token)) {
    res.status(404).send('Not found');
    return;
  }
  const payload = getFamilyShare(token);
  if (!payload) {
    res.status(404).send('Link expired');
    return;
  }
  const title = payload.title ?? 'Today summary';
  const appName = payload.appName ?? 'Today Energy Check';
  const disclaimer = payload.disclaimer ?? '';
  const html = `<!doctype html>
<html lang="${payload.locale ?? 'en'}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(appName)} — ${escapeHtml(title)}</title>
  <style>
    :root{color-scheme:dark;--bg:#0b1220;--card:#121c31;--text:#e9eefb;--muted:#9fb0d0;--accent:#52b6ff;--border:rgba(255,255,255,0.10)}
    body{margin:0;background:var(--bg);font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:var(--text)}
    .wrap{max-width:520px;margin:0 auto;padding:24px 16px 28px}
    .brand{opacity:.85;font-size:13px;color:var(--muted);margin-bottom:14px}
    .card{background:var(--card);border:1px solid var(--border);border-radius:18px;padding:18px 16px;text-align:center}
    .top{display:flex;align-items:flex-end;justify-content:center;gap:10px}
    .today{font-weight:600;color:var(--muted);font-size:18px;margin-bottom:6px}
    .score{font-size:66px;font-weight:800;line-height:1}
    .sub{color:var(--muted);margin-top:-2px}
    .tag{margin-top:14px;font-weight:800;letter-spacing:.6px;color:var(--accent)}
    .line{margin-top:10px;font-size:16px;font-weight:700;line-height:22px}
    .disc{margin-top:16px;color:var(--muted);font-size:12.5px;line-height:18px}
    .meta{margin-top:16px;color:var(--muted);font-size:12px;opacity:.9}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="brand">${escapeHtml(appName)}</div>
    <div class="card">
      <div class="top">
        <div class="today">Today</div>
        <div class="score">${payload.score}</div>
        <div style="width:22px"></div>
      </div>
      <div class="sub">/ 100</div>
      <div class="tag">${escapeHtml(payload.tag)}</div>
      <div class="line">${escapeHtml(payload.line)}</div>
      ${disclaimer ? `<div class="disc">${escapeHtml(disclaimer)}</div>` : ''}
    </div>
    <div class="meta">This link may expire.</div>
  </div>
</body>
</html>`;
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.send(html);
});

app.listen(ENV.PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`IAP server listening on :${ENV.PORT}`);
});

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
