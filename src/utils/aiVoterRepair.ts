import { Gender, Voter } from '../types/voter';
import {
  applyTextReplacementsToVoters,
  collectSuspiciousTokens,
  collectUniqueVocabularyWords,
  findSuspiciousWordsInVoter,
  PdfParseResult,
  renderPdfPagesToImages,
  toBanglaDigits,
  toEnglishDigits,
} from './voterParser';

export interface AiRepairSummary {
  result: PdfParseResult;
  aiApplied: boolean;
  replacementsApplied: number;
  rowsUpdated: number;
  pagesRecovered: number;
  votersRecovered: number;
  aiError?: string;
}

function buildSampleRecords(
  voters: Voter[],
  suspiciousSampleRecords: PdfParseResult['suspiciousSampleRecords']
) {
  const seen = new Set<string>();
  const combined: Array<{
    sl: string;
    name: string;
    father: string;
    mother: string;
    job: string;
    addr: string;
    page?: number;
  }> = [];

  for (const r of suspiciousSampleRecords) {
    const key = `${r.sl}|${r.name}`;
    if (!seen.has(key)) {
      seen.add(key);
      combined.push(r);
    }
    if (combined.length >= 25) break;
  }

  for (let i = 0; i < Math.min(12, voters.length) && combined.length < 40; i++) {
    const v = voters[i];
    const key = `${v.sl}|${v.name}`;
    if (!seen.has(key)) {
      seen.add(key);
      combined.push({
        sl: v.sl,
        name: v.name,
        father: v.father,
        mother: v.mother,
        job: v.job,
        addr: v.addr,
        page: 1,
      });
    }
  }

  return combined;
}

/**
 * Single-request AI Self-Healing PDF pipeline (1 call for vocabulary+font audit,
 * plus at most 1 optional call only when unparsed/scanned pages exist):
 * - Minimizes quota usage (1-2 API calls total even for 125+ page, 2,194+ voter PDFs)
 * - Finishes in ~5-12 seconds
 */
export async function runAutoAiPdfRepair(params: {
  file: File;
  parseResult: PdfParseResult;
  gender: Gender;
  onStage?: (message: string) => void;
  signal?: AbortSignal;
}): Promise<AiRepairSummary> {
  const { file, parseResult, gender, onStage, signal } = params;
  let currentVoters = [...parseResult.voters];
  let currentMeta = { ...parseResult.detectedMeta };
  let replacementsApplied = 0;
  let rowsUpdated = 0;
  let pagesRecovered = 0;
  let votersRecovered = 0;
  let aiApplied = false;
  let aiError: string | undefined;

  if (parseResult.cancelled || signal?.aborted) {
    return {
      result: parseResult,
      aiApplied: false,
      replacementsApplied: 0,
      rowsUpdated: 0,
      pagesRecovered: 0,
      votersRecovered: 0,
    };
  }

  onStage?.('AI পুরো তালিকার শব্দ, ফন্ট ও হেডার তথ্য একসাথে যাচাই করছে...');

  const allSuspicious = collectSuspiciousTokens(currentVoters, 150);
  const allVocab = collectUniqueVocabularyWords(currentVoters, 1450);
  const sampleRecords = buildSampleRecords(currentVoters, parseResult.suspiciousSampleRecords);

  // Only invoke Vision recovery for genuinely empty/scanned pages or pages missing >=2 rows
  const pagesNeedingRecovery = Array.from(
    new Set([
      ...parseResult.zeroVoterPages,
      ...parseResult.mismatchPages.filter((m) => m.expected - m.parsed >= 2).map((m) => m.page),
    ])
  )
    .filter((p) => p >= 1 && p <= parseResult.pages)
    .sort((a, b) => a - b)
    .slice(0, 3);

  const cipherPages = Array.from(
    new Set([1, ...parseResult.suspiciousPageNumbers.slice(0, 1)])
  ).filter((p) => p >= 1 && p <= parseResult.pages);

  const allRenderPages = Array.from(new Set([...cipherPages, ...pagesNeedingRecovery]));
  const renderedMap = new Map<number, { page: number; mimeType: 'image/jpeg'; dataBase64: string }>();

  if (allRenderPages.length > 0 && !signal?.aborted) {
    try {
      const imgs = await renderPdfPagesToImages(file, allRenderPages, {
        scale: 1.38,
        quality: 0.78,
      });
      for (const img of imgs) {
        renderedMap.set(img.page, img);
      }
    } catch {
      // Proceed with text audit if canvas rendering fails
    }
  }

  const cipherImages = cipherPages
    .map((p) => renderedMap.get(p))
    .filter((x): x is { page: number; mimeType: 'image/jpeg'; dataBase64: string } => Boolean(x));

  const recoveryImages = pagesNeedingRecovery
    .map((p) => renderedMap.get(p))
    .filter((x): x is { page: number; mimeType: 'image/jpeg'; dataBase64: string } => Boolean(x));

  try {
    const vocabPromise = fetch('/api/ai/solve-font-glitches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        suspiciousTokens: allSuspicious,
        vocabularyWords: allVocab,
        sampleRecords,
        pageImages: cipherImages,
        currentMeta: {
          center: currentMeta.center,
          area: currentMeta.area,
          ward: currentMeta.ward,
        },
      }),
    }).then(async (resp) => {
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error || `AI সার্ভার ত্রুটি (${resp.status})`);
      }
      return data;
    });

    const recoveryPromise =
      recoveryImages.length > 0
        ? fetch('/api/ai/extract-page-voters', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal,
            body: JSON.stringify({
              pages: recoveryImages,
              defaultGender: gender,
            }),
          }).then(async (resp) => {
            const data = await resp.json().catch(() => ({}));
            if (!resp.ok) {
              throw new Error(data?.error || `AI পৃষ্ঠা উদ্ধার ত্রুটি (${resp.status})`);
            }
            return data;
          })
        : Promise.resolve({ pages: [] });

    const [vocabData, recoveryData] = await Promise.all([vocabPromise, recoveryPromise]);

    aiApplied = true;

    const collectedReplacements: Array<{ find: string; replace: string }> = [];
    if (Array.isArray(vocabData.replacements)) {
      for (const r of vocabData.replacements) {
        if (r && typeof r.find === 'string' && typeof r.replace === 'string') {
          collectedReplacements.push({ find: r.find, replace: r.replace });
        }
      }
    }

    if (vocabData.detectedMeta && typeof vocabData.detectedMeta === 'object') {
      const aiCenter = typeof vocabData.detectedMeta.center === 'string' ? vocabData.detectedMeta.center.trim() : '';
      const aiArea = typeof vocabData.detectedMeta.area === 'string' ? vocabData.detectedMeta.area.trim() : '';
      const aiWard = typeof vocabData.detectedMeta.ward === 'string' ? vocabData.detectedMeta.ward.trim() : '';

      if (aiCenter && !currentMeta.center) {
        currentMeta.center = aiCenter;
        if (!currentMeta.centers.includes(aiCenter)) currentMeta.centers.push(aiCenter);
        currentVoters = currentVoters.map((v) => (v.center ? v : { ...v, center: aiCenter }));
      }
      if (aiArea && !currentMeta.area) {
        currentMeta.area = aiArea;
        if (!currentMeta.areas.includes(aiArea)) currentMeta.areas.push(aiArea);
        currentVoters = currentVoters.map((v) => (v.area ? v : { ...v, area: aiArea }));
      }
      if (aiWard && !currentMeta.ward) {
        const bnWard = toBanglaDigits(aiWard);
        currentMeta.ward = bnWard;
        if (!currentMeta.wards.includes(bnWard)) currentMeta.wards.push(bnWard);
        currentVoters = currentVoters.map((v) => (v.ward ? v : { ...v, ward: bnWard }));
      }
    }

    if (collectedReplacements.length > 0) {
      const applied = applyTextReplacementsToVoters(currentVoters, collectedReplacements);
      currentVoters = applied.voters;
      rowsUpdated += applied.changedRows;
      replacementsApplied += collectedReplacements.length;
    }

    const pageList = Array.isArray(recoveryData?.pages) ? recoveryData.pages : [];
    if (pageList.length > 0) {
      const seenNos = new Set(
        currentVoters
          .map((v) => toEnglishDigits(v.no || '').replace(/\s+/g, ''))
          .filter((n) => n.length >= 6)
      );
      const seenSlName = new Set(
        currentVoters.map((v) => `${toEnglishDigits(v.sl)}|${v.name.trim()}`)
      );

      for (const pgObj of pageList) {
        const pgVoters = Array.isArray(pgObj?.voters) ? pgObj.voters : [];
        if (pgVoters.length > 0) pagesRecovered++;

        const pgCenter =
          (typeof pgObj.center === 'string' && pgObj.center.trim()) || currentMeta.center;
        const pgArea =
          (typeof pgObj.area === 'string' && pgObj.area.trim()) || currentMeta.area;
        const pgWard =
          (typeof pgObj.ward === 'string' && pgObj.ward.trim() && toBanglaDigits(pgObj.ward.trim())) ||
          currentMeta.ward;

        for (let k = 0; k < pgVoters.length; k++) {
          const raw = pgVoters[k];
          const no = String(raw.no || '').trim();
          const sl = String(raw.sl || '').trim();
          const name = String(raw.name || '').trim();
          if (!name && !no) continue;

          const normNo = toEnglishDigits(no).replace(/\s+/g, '');
          const slNameKey = `${toEnglishDigits(sl)}|${name}`;
          if ((normNo.length >= 6 && seenNos.has(normNo)) || seenSlName.has(slNameKey)) {
            continue;
          }
          if (normNo.length >= 6) seenNos.add(normNo);
          seenSlName.add(slNameKey);

          currentVoters.push({
            id: `v-ai-${pgObj.page || 'p'}-${Date.now()}-${votersRecovered}`,
            sl: sl || toBanglaDigits(currentVoters.length + 1),
            name: name || '—',
            no,
            father: String(raw.father || '').trim(),
            mother: String(raw.mother || '').trim(),
            job: String(raw.job || '').trim(),
            dob: String(raw.dob || '').trim(),
            addr: String(raw.addr || '').trim(),
            gender,
            center: pgCenter,
            area: pgArea,
            ward: pgWard,
          });
          votersRecovered++;
        }
      }

      if (votersRecovered > 0) {
        const withSl = currentVoters.map((v, idx) => {
          const n = Number(toEnglishDigits(v.sl).replace(/[^0-9]/g, ''));
          return { v, n: Number.isFinite(n) && n > 0 ? n : NaN, idx };
        });
        const validSlCount = withSl.filter((x) => !Number.isNaN(x.n)).length;
        if (validSlCount >= Math.ceil(currentVoters.length * 0.8)) {
          withSl.sort((a, b) => {
            if (!Number.isNaN(a.n) && !Number.isNaN(b.n)) return a.n - b.n || a.idx - b.idx;
            if (!Number.isNaN(a.n)) return -1;
            if (!Number.isNaN(b.n)) return 1;
            return a.idx - b.idx;
          });
          currentVoters = withSl.map((x) => x.v);
        }
      }
    }
  } catch (err) {
    if ((err as Error)?.name !== 'AbortError') {
      aiError = (err as Error).message || 'AI স্বয়ংক্রিয় সংশোধন ব্যর্থ হয়েছে।';
    }
  }

  const remainingSuspicious = collectSuspiciousTokens(currentVoters, 40);
  const updatedResult: PdfParseResult = {
    ...parseResult,
    voters: currentVoters,
    suspiciousTokens: remainingSuspicious,
    detectedMeta: currentMeta,
  };

  return {
    result: updatedResult,
    aiApplied,
    replacementsApplied,
    rowsUpdated,
    pagesRecovered,
    votersRecovered,
    aiError,
  };
}

/**
 * Single-request full-vocabulary AI auto-repair for already-loaded/pasted voters (~4-8s, 1 API call).
 */
export async function repairExistingVotersWithAi(
  voters: Voter[],
  onStage?: (msg: string) => void
): Promise<{
  voters: Voter[];
  replacementsApplied: number;
  rowsUpdated: number;
}> {
  if (voters.length === 0) {
    return { voters, replacementsApplied: 0, rowsUpdated: 0 };
  }

  onStage?.('AI একসাথে পুরো তালিকার সব শব্দ যাচাই ও সংশোধন করছে...');

  const allSuspicious = collectSuspiciousTokens(voters, 150);
  const allVocab = collectUniqueVocabularyWords(voters, 1450);

  const sampleRows: Array<{
    sl: string;
    name: string;
    father: string;
    mother: string;
    job: string;
    addr: string;
  }> = [];

  for (const v of voters) {
    if (findSuspiciousWordsInVoter(v).length > 0) {
      sampleRows.push({
        sl: v.sl,
        name: v.name,
        father: v.father,
        mother: v.mother,
        job: v.job,
        addr: v.addr,
      });
      if (sampleRows.length >= 35) break;
    }
  }

  if (sampleRows.length === 0) {
    for (let i = 0; i < Math.min(25, voters.length); i++) {
      const v = voters[i];
      sampleRows.push({
        sl: v.sl,
        name: v.name,
        father: v.father,
        mother: v.mother,
        job: v.job,
        addr: v.addr,
      });
    }
  }

  const resp = await fetch('/api/ai/repair-voters-batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      suspiciousTokens: allSuspicious,
      vocabularyWords: allVocab,
      records: sampleRows,
    }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || `AI সার্ভার ত্রুটি (${resp.status})`);
  }

  const allReplacements = Array.isArray(data.replacements) ? data.replacements : [];
  const applied = applyTextReplacementsToVoters(voters, allReplacements);

  return {
    voters: applied.voters,
    replacementsApplied: allReplacements.length,
    rowsUpdated: applied.changedRows,
  };
}
