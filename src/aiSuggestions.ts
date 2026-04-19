import { z } from 'zod';
import { ENV } from './env';

const AiPayloadSchema = z.object({
  app: z.literal('today_energy_check'),
  locale: z.string().optional(),
  today: z.string().min(8),
  todayCheckin: z.object({
    dialysisYesterday: z.boolean(),
    fatigue: z.number().min(0).max(2),
    nausea: z.number().min(0).max(2),
    dizziness: z.number().min(0).max(2),
  }),
  recentDays: z
    .array(
      z.object({
        date: z.string().min(8),
        dialysisYesterday: z.boolean(),
        fatigue: z.number().min(0).max(2),
        nausea: z.number().min(0).max(2),
        dizziness: z.number().min(0).max(2),
      })
    )
    .max(30),
});

type AiPayload = z.infer<typeof AiPayloadSchema>;

function systemPrompt(): string {
  return [
    'You are a supportive wellness planning assistant for dialysis patients.',
    'You MUST NOT provide medical diagnosis, treatment instructions, or emergency advice.',
    'You MUST NOT instruct medication changes. Avoid clinical claims.',
    'Focus on pacing, rest planning, hydration/food only as generic non-medical wellness habits, and communicating with care team when appropriate.',
    'Output 3–5 short bullet suggestions (plain language).',
    'No mention of being an AI model. No mention of policies.',
  ].join('\n');
}

function userPrompt(p: AiPayload): string {
  const lines: string[] = [];
  lines.push(`Today: ${p.today}`);
  lines.push(
    `Today check-in: dialysisYesterday=${p.todayCheckin.dialysisYesterday}, fatigue=${p.todayCheckin.fatigue}, nausea=${p.todayCheckin.nausea}, dizziness=${p.todayCheckin.dizziness}`
  );
  if (p.recentDays.length > 0) {
    lines.push('Recent days (most recent first):');
    for (const d of p.recentDays.slice(0, 10)) {
      lines.push(
        `- ${d.date}: dialysisYesterday=${d.dialysisYesterday}, fatigue=${d.fatigue}, nausea=${d.nausea}, dizziness=${d.dizziness}`
      );
    }
  }
  lines.push('Please give 3–5 suggestions for pacing and daily planning.');
  return lines.join('\n');
}

async function callOpenAI(p: AiPayload): Promise<string> {
  if (!ENV.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY missing on server');
  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${ENV.OPENAI_API_KEY}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: ENV.OPENAI_MODEL,
      temperature: 0.4,
      messages: [
        { role: 'system', content: systemPrompt() },
        { role: 'user', content: userPrompt(p) },
      ],
    }),
  });
  const data = (await r.json()) as any;
  if (!r.ok) {
    const msg = data?.error?.message ? String(data.error.message) : 'OpenAI request failed';
    throw new Error(msg);
  }
  const text = data?.choices?.[0]?.message?.content ? String(data.choices[0].message.content) : '';
  return text;
}

function extractBullets(text: string): string[] {
  const raw = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const bullets = raw
    .map((l) => l.replace(/^[-•\d\.\)\s]+/, '').trim())
    .filter((l) => l.length > 2)
    .slice(0, 5);
  // If model returned a paragraph, fall back to first 3 sentences.
  if (bullets.length === 0) {
    const sentences = text
      .split(/[.!?]\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 8)
      .slice(0, 3);
    return sentences;
  }
  return bullets;
}

export async function generateAiSuggestions(body: unknown): Promise<string[]> {
  const p = AiPayloadSchema.parse(body);
  const text = await callOpenAI(p);
  return extractBullets(text);
}

