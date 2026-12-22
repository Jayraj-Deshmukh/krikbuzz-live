import { generateGeminiText, isGeminiConfigured } from '../../config/gemini.js';

const BLOCKED_PATTERNS = [
  /\b(fuck|fucking|shithead|asshole|bitch|bastard|cunt|motherfucker)\b/i,
  /\b(kill yourself|kys|i will kill you|die you)\b/i,
  /\b(nigger|faggot|retard)\b/i,
  /(.)\1{14,}/, // excessive repeated character spam
];

const FLAGGED_PATTERNS = [
  /\b(idiot|stupid|trash|scam|loser|moron)\b/i,
  /\b(buy now|free money|crypto giveaway|telegram\.me)\b/i,
];

export function runLocalModeration(message) {
  const text = String(message || '').trim();
  if (!text) {
    return { status: 'blocked', reason: 'Empty message', source: 'local' };
  }

  const linkCount = (text.match(/https?:\/\/\S+/gi) || []).length;
  if (linkCount >= 3) {
    return {
      status: 'blocked',
      reason: 'Message blocked due to excessive promotional links (spam).',
      source: 'local',
    };
  }

  for (const regex of BLOCKED_PATTERNS) {
    if (regex.test(text)) {
      return {
        status: 'blocked',
        reason: 'Message violates community guidelines (abusive language or spam).',
        source: 'local',
      };
    }
  }

  for (const regex of FLAGGED_PATTERNS) {
    if (regex.test(text)) {
      return {
        status: 'flagged',
        reason: 'Mildly disrespectful or promotional phrasing detected.',
        source: 'local',
      };
    }
  }

  return { status: 'approved', reason: null, source: 'local' };
}

function parseGeminiModerationJson(raw) {
  if (!raw) return null;
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const obj = JSON.parse(cleaned);
    if (!['approved', 'flagged', 'blocked'].includes(obj.status)) return null;
    return {
      status: obj.status,
      reason: obj.reason ? String(obj.reason).slice(0, 200) : null,
      source: 'gemini',
    };
  } catch {
    return null;
  }
}

export async function moderateChatMessage(
  body,
  { generateTextFn = generateGeminiText, isConfiguredFn = isGeminiConfigured } = {}
) {
  const local = runLocalModeration(body);
  if (local.status === 'blocked') {
    return local;
  }

  if (!isConfiguredFn()) {
    return local;
  }

  try {
    const raw = await generateTextFn({
      prompt: `Classify this live cricket fan chat message for moderation.\nMessage: ${JSON.stringify(body)}`,
      systemInstruction:
        'You are a strict, fair sports chat moderator. Friendly cricket banter and team rivalry are APPROVED. Harassment, hate speech, threats, slurs, profanity, or spam/scams are BLOCKED. Borderline insults or promo links are FLAGGED. Return ONLY valid JSON: {"status":"approved"|"flagged"|"blocked","reason":"short explanation or null"}',
      temperature: 0,
      maxOutputTokens: 80,
    });

    const parsed = parseGeminiModerationJson(raw);
    if (parsed) return parsed;
    return local;
  } catch {
    // Graceful safe fallback when Gemini is unavailable
    return local;
  }
}
