import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export type FamilySharePayload = {
  createdAt: number;
  expiresAt: number;
  locale?: string;
  appName?: string;
  title?: string;
  score: number;
  tag: string;
  line: string;
  disclaimer?: string;
};

type Stored = Record<string, FamilySharePayload>;

const dataDir = path.join(process.cwd(), 'data');
const dataFile = path.join(dataDir, 'family_shares.json');

function ensureDir() {
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
}

function readAll(): Stored {
  try {
    if (!fs.existsSync(dataFile)) return {};
    const txt = fs.readFileSync(dataFile, 'utf8');
    const parsed = JSON.parse(txt) as Stored;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeAll(all: Stored) {
  ensureDir();
  fs.writeFileSync(dataFile, JSON.stringify(all, null, 2), 'utf8');
}

export function createFamilyShare(payload: Omit<FamilySharePayload, 'createdAt' | 'expiresAt'> & { ttlMs?: number }) {
  const ttl = payload.ttlMs ?? 1000 * 60 * 60 * 24 * 14; // 14 days
  const now = Date.now();
  const token = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const all = readAll();
  all[token] = {
    createdAt: now,
    expiresAt: now + ttl,
    locale: payload.locale,
    appName: payload.appName,
    title: payload.title,
    score: payload.score,
    tag: payload.tag,
    line: payload.line,
    disclaimer: payload.disclaimer,
  };
  writeAll(all);
  return token;
}

export function getFamilyShare(token: string): FamilySharePayload | null {
  const all = readAll();
  const v = all[token];
  if (!v) return null;
  if (v.expiresAt && v.expiresAt < Date.now()) {
    delete all[token];
    writeAll(all);
    return null;
  }
  return v;
}

export function pruneExpiredShares() {
  const all = readAll();
  const now = Date.now();
  let changed = false;
  for (const [k, v] of Object.entries(all)) {
    if (v.expiresAt && v.expiresAt < now) {
      delete all[k];
      changed = true;
    }
  }
  if (changed) writeAll(all);
}

