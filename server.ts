import 'dotenv/config';
import express, { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  AuthedRequest,
  claimInitialAdmin,
  getEnvAdminUsername,
  getStoredAdminCredentials,
  hasEnvAdminPasscode,
  hashPassword,
  isAdminConfigured,
  requireAdmin,
  requireAuth,
  signSessionToken,
  verifyAdminLogin,
  verifyPassword,
} from './server/auth';
import {
  appendVotersToDataset,
  db,
  DbVoterInput,
  getPublishedDistrictSummaries,
  insertDatasetAndVoters,
  searchPublishedVoters,
} from './server/db';

const PORT = Number(process.env.PORT || 3000);
const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';

let primaryCooldownUntil = 0;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    const err = new Error(
      'GEMINI_API_KEY সেট করা নেই। অনুগ্রহ করে Settings > Secrets প্যানেলে GEMINI_API_KEY যোগ করুন।'
    ) as Error & { statusCode?: number };
    err.statusCode = 500;
    throw err;
  }
  return new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getHttpStatus(err: unknown): number {
  const rec = err as { status?: number; statusCode?: number; message?: string };
  if (typeof rec?.statusCode === 'number') return rec.statusCode;
  if (typeof rec?.status === 'number') return rec.status;
  const msg = String(rec?.message || '');
  if (msg.includes('"code":429') || msg.includes('RESOURCE_EXHAUSTED')) return 429;
  if (msg.includes('"code":403') || msg.includes('PERMISSION_DENIED')) return 403;
  if (msg.includes('"code":400') || msg.includes('API_KEY_INVALID')) return 400;
  return 500;
}

function isQuotaError(err: unknown): boolean {
  if (getHttpStatus(err) === 429) return true;
  const msg = String((err as Error)?.message || '');
  return msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota') || msg.includes('rate limit');
}

function extractRetryHint(err: unknown): string {
  const msg = String((err as Error)?.message || '');
  const m = msg.match(/retry(?:\s+in|\s*Delay["']?\s*[:=]\s*["']?)\s*([0-9]+m)?([0-9]+(?:\.[0-9]+)?s)/i);
  if (m) {
    return `${m[1] || ''}${m[2]}`;
  }
  const secMatch = msg.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (secMatch) {
    const totalSec = Number(secMatch[1]);
    if (Number.isFinite(totalSec) && totalSec > 0) {
      const mins = Math.ceil(totalSec / 60);
      return mins > 1 ? `প্রায় ${mins} মিনিট` : `${totalSec} সেকেন্ড`;
    }
  }
  return '';
}

async function generateWithSmartFallback(
  ai: GoogleGenAI,
  params: {
    contents: Parameters<GoogleGenAI['models']['generateContent']>[0]['contents'];
    systemInstruction?: string;
    responseSchema: NonNullable<
      NonNullable<Parameters<GoogleGenAI['models']['generateContent']>[0]['config']>['responseSchema']
    >;
  }
) {
  const now = Date.now();
  const modelsToTry =
    now < primaryCooldownUntil ? [FALLBACK_MODEL] : [PRIMARY_MODEL, FALLBACK_MODEL];

  let lastErr: unknown;

  for (const model of modelsToTry) {
    const config: Record<string, unknown> = {
      responseMimeType: 'application/json',
      responseSchema: params.responseSchema,
    };
    if (params.systemInstruction) {
      config.systemInstruction = params.systemInstruction;
    }
    if (model === PRIMARY_MODEL) {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
    }

    for (let attempt = 0; attempt <= 1; attempt++) {
      try {
        return await ai.models.generateContent({
          model,
          contents: params.contents,
          config,
        });
      } catch (err: unknown) {
        lastErr = err;
        const status = getHttpStatus(err);

        // Immediately switch to fallback model on 429 without wasting retries on exhausted model
        if (status === 429 || isQuotaError(err)) {
          if (model === PRIMARY_MODEL) {
            primaryCooldownUntil = Date.now() + 10 * 60 * 1000;
          }
          break;
        }

        if (status === 400 || status === 401 || status === 403 || status === 404) {
          throw err;
        }

        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 650));
        }
      }
    }
  }

  throw lastErr;
}

function sendGeminiError(res: Response, err: unknown) {
  const status = getHttpStatus(err);
  if (status === 429 || isQuotaError(err)) {
    const hint = extractRetryHint(err);
    res.status(429).json({
      error:
        `AI ফ্রি-টিয়ারের দৈনিক অনুরোধ সীমা (Quota) পূর্ণ হয়েছে। ${
          hint ? `${hint} পর আবার চেষ্টা করুন, অথবা ` : ''
        }বেশি কোটার জন্য Settings > Secrets প্যানেলে বিলিং-সক্রিয় (Paid) Gemini API key সেট করুন। (আপনার PDF-এর স্থানীয়ভাবে পঠিত সব ভোটার তথ্য অক্ষত রয়েছে।)`,
    });
    return;
  }

  if (status === 403 || status === 400) {
    const rawMsg = err instanceof Error ? err.message : String(err || '');
    if (rawMsg.includes('API_KEY') || rawMsg.includes('PERMISSION_DENIED')) {
      res.status(status).json({
        error: 'API Key সঠিক নয় বা অনুমতি নেই। অনুগ্রহ করে Settings > Secrets প্যানেলে GEMINI_API_KEY যাচাই করুন।',
      });
      return;
    }
  }

  const msg = err instanceof Error ? err.message : String(err || 'AI service error');
  const httpStatus = status >= 400 && status < 600 ? status : 500;
  res.status(httpStatus).json({ error: msg });
}

interface IncomingPageImage {
  page: number;
  mimeType: string;
  dataBase64: string;
}

function validateImageParts(images: unknown): IncomingPageImage[] {
  if (!Array.isArray(images)) return [];
  const valid: IncomingPageImage[] = [];
  for (const img of images.slice(0, 4)) {
    if (!img || typeof img !== 'object') continue;
    const rec = img as Record<string, unknown>;
    const mimeType =
      rec.mimeType === 'image/png' ? 'image/png' : rec.mimeType === 'image/jpeg' ? 'image/jpeg' : null;
    const dataBase64 = typeof rec.dataBase64 === 'string' ? rec.dataBase64.trim() : '';
    const page = typeof rec.page === 'number' ? rec.page : 1;
    if (!mimeType || !dataBase64 || dataBase64.length > 8_000_000) continue;
    valid.push({ page, mimeType, dataBase64 });
  }
  return valid;
}

const app = express();
app.use(express.json({ limit: '25mb' }));

/**
 * 1. Consolidated 1-call audit: analyzes corrupted tokens + full unique vocabulary + cipher page images
 *    and returns global find->replace mappings + header metadata.
 */
app.post('/api/ai/solve-font-glitches', async (req: Request, res: Response) => {
  try {
    const body = (req.body || {}) as {
      suspiciousTokens?: unknown;
      vocabularyWords?: unknown;
      sampleRecords?: unknown;
      pageImages?: unknown;
      currentMeta?: { center?: string; area?: string; ward?: string };
    };

    const suspiciousTokens = Array.isArray(body.suspiciousTokens)
      ? body.suspiciousTokens.filter((t): t is string => typeof t === 'string' && t.length > 0).slice(0, 150)
      : [];
    const vocabularyWords = Array.isArray(body.vocabularyWords)
      ? body.vocabularyWords.filter((t): t is string => typeof t === 'string' && t.length >= 2).slice(0, 1500)
      : [];
    const sampleRecords = Array.isArray(body.sampleRecords) ? body.sampleRecords.slice(0, 45) : [];
    const pageImages = validateImageParts(body.pageImages);

    if (
      suspiciousTokens.length === 0 &&
      vocabularyWords.length === 0 &&
      sampleRecords.length === 0 &&
      pageImages.length === 0
    ) {
      res.status(400).json({ error: 'কোনো সমস্যাযুক্ত তথ্য বা পৃষ্ঠা পাওয়া যায়নি।' });
      return;
    }

    const ai = getGeminiClient();

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    for (const img of pageImages) {
      parts.push({ text: `PDF Page ${img.page} (Visual Ground Truth Image):` });
      parts.push({
        inlineData: {
          mimeType: img.mimeType,
          data: img.dataBase64,
        },
      });
    }

    const promptText = [
      'You are an expert Bangladesh Election Commission (EC) Bengali voter list verifier and font-repair specialist.',
      'The PDF text extractor produced corrupted words due to legacy/subset PDF font /ToUnicode encoding bugs.',
      pageImages.length > 0
        ? 'Use the PDF page images above as the visual font-cipher ground truth, and audit EVERY word in suspiciousTokens, vocabularyWords, and sampleRecords.'
        : 'Audit EVERY word in suspiciousTokens, vocabularyWords, and sampleRecords using Bangladesh Bengali names, villages, and occupation context.',
      '',
      'Fix BOTH types of errors:',
      'A) Obvious broken glyphs (Latin/digits/symbols inside Bengali words like B¤lজ্জামান, B\'lõামান, ৮রাতুৌছা, আতিBর, \'বেল, ব◌া, অৃtৃ).',
      'B) Subtle pure-Bengali font glitches where a wrong Bengali letter or swapped/dropped vowel sign occurred (e.g., হোসন->হোসেন, আহেমদ->আহমেদ, মোসেলমা->মোসলেমা, তোরক->তারেক, দেলায়ার->দেলোয়ার, ঢফিয়া->সুফিয়া, চলাল->দুলাল, তোফাঠল->তোফায়েল, শোহনা->শাহেনা, রাবিনা->রুবিনা, ইয়ালিদ->ওয়ালিদ, আতিরুর->আতিকুর, বগেম->বেগম, খাতন->খাতুন, মজা->মজনু only if clearly corrupted).',
      '',
      'Rules:',
      '1. Return exact pairs { "find": "...", "replace": "..." }.',
      '2. Every "find" MUST appear verbatim in suspiciousTokens, vocabularyWords, or sampleRecords.',
      '3. Skip already-correct Bangladeshi names, spellings, or valid dialectal name variants — ONLY return genuine PDF extraction/font corruptions.',
      '4. Never map a single standalone Bengali character; always provide the full corrupted word.',
      '5. If Voting Center (ভোট কেন্দ্র), Voter Area (ভোটার এলাকা), or Ward No (ওয়ার্ড নং) is visible in the PDF page image headers and missing/corrupted in currentMeta, include it in detectedMeta.',
      '',
      `currentMeta: ${JSON.stringify(body.currentMeta || {})}`,
      `suspiciousTokens: ${JSON.stringify(suspiciousTokens)}`,
      `vocabularyWords: ${JSON.stringify(vocabularyWords)}`,
      `sampleRecords: ${JSON.stringify(sampleRecords)}`,
    ].join('\n');

    parts.push({ text: promptText });

    const response = await generateWithSmartFallback(ai, {
      contents: { parts },
      systemInstruction:
        'Always output valid JSON matching the schema. Preserve exact "find" strings from the input and provide clean, accurate Unicode Bengali in "replace".',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          replacements: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                find: { type: Type.STRING, description: 'Exact corrupted token or phrase from the extracted text.' },
                replace: { type: Type.STRING, description: 'Correct Unicode Bengali word or phrase.' },
              },
              required: ['find', 'replace'],
            },
          },
          detectedMeta: {
            type: Type.OBJECT,
            properties: {
              center: { type: Type.STRING },
              area: { type: Type.STRING },
              ward: { type: Type.STRING },
            },
          },
        },
        required: ['replacements'],
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim() || '{}');
    const replacements = Array.isArray(parsed.replacements)
      ? parsed.replacements.filter(
          (r: unknown): r is { find: string; replace: string } =>
            Boolean(r) &&
            typeof (r as { find?: unknown }).find === 'string' &&
            typeof (r as { replace?: unknown }).replace === 'string' &&
            (r as { find: string }).find.length >= 2 &&
            (r as { find: string }).find !== (r as { replace: string }).replace
        )
      : [];

    res.json({
      replacements,
      detectedMeta: parsed.detectedMeta || undefined,
    });
  } catch (err) {
    sendGeminiError(res, err);
  }
});

/**
 * 2. Vision-based voter extractor for scanned/unparsed or mismatched PDF pages.
 */
app.post('/api/ai/extract-page-voters', async (req: Request, res: Response) => {
  try {
    const body = (req.body || {}) as {
      pages?: Array<{ page: number; mimeType: string; dataBase64: string; rawTextHint?: string }>;
      defaultGender?: 'male' | 'female';
    };

    const incomingPages = Array.isArray(body.pages) ? body.pages.slice(0, 3) : [];
    const validPages = incomingPages.filter(
      (p) =>
        p &&
        typeof p.page === 'number' &&
        (p.mimeType === 'image/jpeg' || p.mimeType === 'image/png') &&
        typeof p.dataBase64 === 'string' &&
        p.dataBase64.length > 0 &&
        p.dataBase64.length <= 8_000_000
    );

    if (validPages.length === 0) {
      res.status(400).json({ error: 'পৃষ্ঠার ছবি পাওয়া যায়নি।' });
      return;
    }

    const ai = getGeminiClient();
    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

    for (const pg of validPages) {
      parts.push({
        text: `PDF Page ${pg.page}${pg.rawTextHint ? ` (partial text hint: ${pg.rawTextHint.slice(0, 350)})` : ''}:`,
      });
      parts.push({
        inlineData: {
          mimeType: pg.mimeType,
          data: pg.dataBase64,
        },
      });
    }

    parts.push({
      text: [
        'Extract EVERY voter entry visible on each PDF page image above, across ALL columns (left, middle, right), in ascending serial number order.',
        'Read all Bengali text directly from the image accurately in clean Unicode Bengali with Bengali digits (০-৯).',
        'For each page, also extract header metadata if shown: center (ভোট কেন্দ্র), area (ভোটার এলাকা), ward (ওয়ার্ড নং).',
        'Fields per voter: sl (ক্রমিক নং), name (নাম), no (ভোটার নং), father (পিতা/স্বামী), mother (মাতা), job (পেশা), dob (জন্ম তারিখ), addr (ঠিকানা). Leave missing optional fields as empty string "".',
      ].join('\n'),
    });

    const response = await generateWithSmartFallback(ai, {
      contents: { parts },
      systemInstruction:
        'Extract 100% of voter cards from the provided Bangladesh EC voter list page images without skipping any column or row. Output valid JSON only.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          pages: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                page: { type: Type.INTEGER },
                center: { type: Type.STRING },
                area: { type: Type.STRING },
                ward: { type: Type.STRING },
                voters: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      sl: { type: Type.STRING },
                      name: { type: Type.STRING },
                      no: { type: Type.STRING },
                      father: { type: Type.STRING },
                      mother: { type: Type.STRING },
                      job: { type: Type.STRING },
                      dob: { type: Type.STRING },
                      addr: { type: Type.STRING },
                    },
                    required: ['sl', 'name', 'no'],
                  },
                },
              },
              required: ['page', 'voters'],
            },
          },
        },
        required: ['pages'],
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim() || '{}');
    res.json({
      pages: Array.isArray(parsed.pages) ? parsed.pages : [],
      defaultGender: body.defaultGender === 'female' ? 'female' : 'male',
    });
  } catch (err) {
    sendGeminiError(res, err);
  }
});

/**
 * 3. Single-call text audit for already-loaded/pasted voters when user clicks "AI অটো-সমাধান".
 */
app.post('/api/ai/repair-voters-batch', async (req: Request, res: Response) => {
  try {
    const body = (req.body || {}) as {
      suspiciousTokens?: unknown;
      vocabularyWords?: unknown;
      records?: unknown;
    };

    const suspiciousTokens = Array.isArray(body.suspiciousTokens)
      ? body.suspiciousTokens.filter((t): t is string => typeof t === 'string' && t.length > 0).slice(0, 150)
      : [];
    const vocabularyWords = Array.isArray(body.vocabularyWords)
      ? body.vocabularyWords.filter((t): t is string => typeof t === 'string' && t.length >= 2).slice(0, 1500)
      : [];
    const records = Array.isArray(body.records) ? body.records.slice(0, 50) : [];

    if (suspiciousTokens.length === 0 && vocabularyWords.length === 0 && records.length === 0) {
      res.status(400).json({ error: 'সংশোধনের জন্য কোনো ভোটার তথ্য পাওয়া যায়নি।' });
      return;
    }

    const ai = getGeminiClient();
    const response = await generateWithSmartFallback(ai, {
      contents: [
        'You are an expert in Bangladesh Election Commission Bengali voter list text correction.',
        'Audit EVERY word in suspiciousTokens, vocabularyWords, and sampleRecords and return exact { "find": "...", "replace": "..." } fixes for:',
        '1) Broken/mixed font glyphs (Latin letters, digits, symbols inside Bengali words).',
        '2) Subtle pure-Bengali PDF extraction glitches (dropped/swapped ে/ো/ি/ী vowel signs or mis-mapped consonants like হোসন->হোসেন, আহেমদ->আহমেদ, মোসেলমা->মোসলেমা, তোরক->তারেক, দেলায়ার->দেলোয়ার, ঢফিয়া->সুফিয়া, চলাল->দুলাল, তোফাঠল->তোফায়েল, আতিরুর->আতিকুর, বগেম->বেগম, খাতন->খাতুন).',
        'ONLY fix genuine PDF corruptions; do NOT alter already-valid Bengali words, and keep exact verbatim "find" strings from the input.',
        `suspiciousTokens: ${JSON.stringify(suspiciousTokens)}`,
        `vocabularyWords: ${JSON.stringify(vocabularyWords)}`,
        `sampleRecords: ${JSON.stringify(records)}`,
      ].join('\n'),
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          replacements: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                find: { type: Type.STRING },
                replace: { type: Type.STRING },
              },
              required: ['find', 'replace'],
            },
          },
        },
        required: ['replacements'],
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim() || '{}');
    const replacements = Array.isArray(parsed.replacements)
      ? parsed.replacements.filter(
          (r: unknown): r is { find: string; replace: string } =>
            Boolean(r) &&
            typeof (r as { find?: unknown }).find === 'string' &&
            typeof (r as { replace?: unknown }).replace === 'string' &&
            (r as { find: string }).find.length >= 2 &&
            (r as { find: string }).find !== (r as { replace: string }).replace
        )
      : [];

    res.json({ replacements });
  } catch (err) {
    sendGeminiError(res, err);
  }
});

/**
 * 4. Unified Authentication & Secret Admin Unlock
 */
app.get('/api/auth/status', (_req: Request, res: Response) => {
  res.json({
    adminConfigured: isAdminConfigured(),
    hasEnvAdmin: hasEnvAdminPasscode(),
  });
});

app.post('/api/auth/setup-admin', (req: Request, res: Response) => {
  const body = (req.body || {}) as {
    username?: unknown;
    password?: unknown;
    displayName?: unknown;
  };
  const username = typeof body.username === 'string' ? body.username : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const displayName = typeof body.displayName === 'string' ? body.displayName : undefined;

  const result = claimInitialAdmin(username, password, displayName);
  if (result.ok === false) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  const token = signSessionToken(result.user);
  res.status(201).json({ token, user: result.user });
});

app.post('/api/auth/register', (req: Request, res: Response) => {
  const body = (req.body || {}) as {
    username?: unknown;
    password?: unknown;
    displayName?: unknown;
    phone?: unknown;
  };
  const rawUser = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const displayName =
    typeof body.displayName === 'string' && body.displayName.trim()
      ? body.displayName.trim().slice(0, 60)
      : rawUser;
  const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 24) : '';

  if (!/^[a-z0-9._-]{3,32}$/.test(rawUser)) {
    res.status(400).json({ error: 'ইউজারনেম ৩–৩২ অক্ষরের ইংরেজি অক্ষর বা সংখ্যা হতে হবে।' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
    return;
  }

  const storedAdmin = getStoredAdminCredentials();
  if (rawUser === getEnvAdminUsername() || (storedAdmin && rawUser === storedAdmin.username)) {
    res.status(409).json({ error: 'এই ইউজারনেমটি সংরক্ষিত আছে। অন্য ইউজারনেম দিন।' });
    return;
  }

  const existing = db.prepare(`SELECT id FROM users WHERE username = ?`).get(rawUser);
  if (existing) {
    res.status(409).json({ error: 'এই ইউজারনেমটি ইতিমধ্যেই ব্যবহৃত হচ্ছে।' });
    return;
  }

  const passwordHash = hashPassword(password);
  const now = Date.now();
  const insertRes = db
    .prepare(
      `INSERT INTO users (username, display_name, phone, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'user', ?)`
    )
    .run(rawUser, displayName, phone, passwordHash, now);

  const user = {
    id: Number(insertRes.lastInsertRowid),
    username: rawUser,
    displayName,
    phone,
    role: 'user' as const,
  };
  const token = signSessionToken(user);
  res.status(201).json({ token, user });
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const body = (req.body || {}) as { username?: unknown; password?: unknown };
  const rawUser = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!rawUser || !password) {
    res.status(400).json({ error: 'ইউজারনেম এবং পাসওয়ার্ড উভয়ই দিন।' });
    return;
  }

  // Check secret Admin login inside the same login route
  const adminUser = verifyAdminLogin(rawUser, password);
  if (adminUser) {
    const token = signSessionToken(adminUser);
    res.json({ token, user: adminUser });
    return;
  }

  // Otherwise check regular User / Polling Agent accounts
  const row = db
    .prepare(`SELECT id, username, display_name, phone, password_hash, role FROM users WHERE username = ?`)
    .get(rawUser) as
    | {
        id: number;
        username: string;
        display_name: string;
        phone: string;
        password_hash: string;
        role: string;
      }
    | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) {
    res.status(401).json({ error: 'ইউজারনেম বা পাসওয়ার্ড সঠিক নয়।' });
    return;
  }

  const user = {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    phone: row.phone,
    role: row.role === 'admin' ? ('admin' as const) : ('user' as const),
  };
  const token = signSessionToken(user);
  res.json({ token, user });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({ user: req.authUser });
});

/**
 * 5. Public / User Published District Voter Search Endpoints
 */
app.get('/api/voters/districts', (_req: Request, res: Response) => {
  const districts = getPublishedDistrictSummaries();
  const totalVoters = districts.reduce((sum, d) => sum + d.voterCount, 0);
  res.json({ totalVoters, districts });
});

app.get('/api/voters/search', (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const district = typeof req.query.district === 'string' ? req.query.district : '';
  const upazila = typeof req.query.upazila === 'string' ? req.query.upazila : '';
  const union = typeof req.query.union === 'string' ? req.query.union : '';
  const ward = typeof req.query.ward === 'string' ? req.query.ward : '';
  const datasetId = typeof req.query.datasetId === 'string' ? req.query.datasetId : '';
  const limit = Number(req.query.limit || 50);
  const offset = Number(req.query.offset || 0);

  const result = searchPublishedVoters({
    q,
    district,
    upazila,
    union,
    ward,
    datasetId,
    limit: Number.isFinite(limit) ? limit : 50,
    offset: Number.isFinite(offset) ? offset : 0,
  });
  res.json(result);
});

/**
 * 6. Secret Admin Endpoints (Protected by requireAdmin)
 */
app.get('/api/admin/datasets', requireAdmin, (_req: AuthedRequest, res: Response) => {
  const datasets = db
    .prepare(
      `
      SELECT id, title, division, district, upazila, union_name as unionName,
             ward, center, gender, voter_count as voterCount, uploaded_by as uploadedBy, created_at as createdAt
      FROM datasets
      ORDER BY created_at DESC
    `
    )
    .all();

  const usersCountRow = db.prepare(`SELECT COUNT(*) as total FROM users`).get() as { total: number };
  const totalVotersRow = db.prepare(`SELECT COUNT(*) as total FROM voters`).get() as { total: number };
  res.json({
    datasets,
    districts: getPublishedDistrictSummaries(),
    totalUsers: Number(usersCountRow?.total || 0),
    totalVoters: Number(totalVotersRow?.total || 0),
  });
});

app.post('/api/admin/datasets', requireAdmin, (req: AuthedRequest, res: Response) => {
  const body = (req.body || {}) as {
    title?: unknown;
    division?: unknown;
    district?: unknown;
    upazila?: unknown;
    unionName?: unknown;
    ward?: unknown;
    center?: unknown;
    gender?: unknown;
    voters?: unknown;
  };

  const district = typeof body.district === 'string' ? body.district.trim().slice(0, 60) : '';
  if (!district) {
    res.status(400).json({ error: 'কমপক্ষে জেলার নাম নির্বাচন করুন (যেমন: টাঙ্গাইল)।' });
    return;
  }
  const voters = Array.isArray(body.voters) ? (body.voters as DbVoterInput[]).slice(0, 3000) : [];
  if (voters.length === 0) {
    res.status(400).json({ error: 'পাবলিশ করার জন্য কমপক্ষে ১ জন ভোটার থাকতে হবে।' });
    return;
  }

  const datasetId = `ds-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const title =
    typeof body.title === 'string' && body.title.trim()
      ? body.title.trim().slice(0, 120)
      : `${district}${typeof body.upazila === 'string' && body.upazila ? ` - ${body.upazila}` : ''}`;

  const inserted = insertDatasetAndVoters(
    {
      id: datasetId,
      title,
      division: typeof body.division === 'string' ? body.division.trim().slice(0, 60) : '',
      district,
      upazila: typeof body.upazila === 'string' ? body.upazila.trim().slice(0, 80) : '',
      unionName: typeof body.unionName === 'string' ? body.unionName.trim().slice(0, 80) : '',
      ward: typeof body.ward === 'string' ? body.ward.trim().slice(0, 24) : '',
      center: typeof body.center === 'string' ? body.center.trim().slice(0, 160) : '',
      gender: body.gender === 'female' ? 'female' : body.gender === 'male' ? 'male' : 'mixed',
      uploadedBy: req.authUser?.username || 'admin',
    },
    voters
  );

  res.status(201).json({ datasetId, inserted });
});

app.post('/api/admin/datasets/:id/append', requireAdmin, (req: AuthedRequest, res: Response) => {
  const id = String(req.params.id || '').trim();
  const body = (req.body || {}) as { voters?: unknown };
  const voters = Array.isArray(body.voters) ? (body.voters as DbVoterInput[]).slice(0, 3000) : [];
  if (!id || voters.length === 0) {
    res.status(400).json({ error: 'ডাটাবেজে যুক্ত করার জন্য বৈধ ভোটার তথ্য দিন।' });
    return;
  }
  try {
    const inserted = appendVotersToDataset(id, voters);
    res.json({ datasetId: id, inserted });
  } catch (err) {
    res.status(404).json({ error: (err as Error).message });
  }
});

app.delete('/api/admin/datasets/:id', requireAdmin, (req: AuthedRequest, res: Response) => {
  const id = String(req.params.id || '').trim();
  if (!id) {
    res.status(400).json({ error: 'Invalid dataset ID' });
    return;
  }
  db.prepare(`DELETE FROM voters WHERE dataset_id = ?`).run(id);
  const del = db.prepare(`DELETE FROM datasets WHERE id = ?`).run(id);
  if (Number(del.changes || 0) === 0) {
    res.status(404).json({ error: 'তালিকাটি পাওয়া যায়নি।' });
    return;
  }
  res.json({ ok: true });
});

app.get('/api/admin/users', requireAdmin, (_req: AuthedRequest, res: Response) => {
  const users = db
    .prepare(
      `SELECT id, username, display_name as displayName, phone, role, created_at as createdAt FROM users ORDER BY created_at DESC LIMIT 200`
    )
    .all();
  res.json({ users });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get(/.*/, (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('App build not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
