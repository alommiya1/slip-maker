import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  Plus,
  Printer,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { CampaignState, Gender, Language, Voter } from '../types/voter';
import { repairExistingVotersWithAi, runAutoAiPdfRepair } from '../utils/aiVoterRepair';
import {
  downloadSampleExcelTemplate,
  exportVotersToExcel,
  generateDemoVoters,
  normalizeSearch,
  parseVoterPdfStream,
  parseVoterText,
  PdfParseResult,
  PdfStreamProgress,
  sanitizeCampaignDefault,
  toBanglaDigits,
} from '../utils/voterParser';

interface VoterDirectoryProps {
  voters: Voter[];
  campaign: CampaignState;
  lang: Language;
  onAddVoters: (newVoters: Voter[], meta?: { center?: string; area?: string; ward?: string }) => void;
  onUpdateVoter: (id: string, patch: Partial<Voter>) => void;
  onDeleteVoter: (id: string) => void;
  onClearAll: () => void;
  onDeduplicate: () => number;
  onBulkReplaceText: (findText: string, replaceText: string) => number;
  onReplaceAllVoters: (updated: Voter[]) => void;
  onPreviewSlip: (idx: number) => void;
  onOpenSpreadsheetImport: (file: File) => void;
  onOpenPrintModal: () => void;
}

export const VoterDirectory: React.FC<VoterDirectoryProps> = ({
  voters,
  campaign,
  lang,
  onAddVoters,
  onUpdateVoter,
  onDeleteVoter,
  onClearAll,
  onDeduplicate,
  onBulkReplaceText,
  onReplaceAllVoters,
  onPreviewSlip,
  onOpenSpreadsheetImport,
  onOpenPrintModal,
}) => {
  const [search, setSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState<'all' | Gender>('all');
  const [wardFilter, setWardFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [statusMsg, setStatusMsg] = useState('');
  const [aiErrorMsg, setAiErrorMsg] = useState('');
  const [aiWorking, setAiWorking] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<PdfStreamProgress | null>(null);
  const [pdfSummary, setPdfSummary] = useState<PdfParseResult | null>(null);
  const pdfAbortRef = useRef<AbortController | null>(null);
  const [pasteBox, setPasteBox] = useState('');
  const [showPaste, setShowPaste] = useState(false);
  const [showBulkFix, setShowBulkFix] = useState(false);
  const [findGlyph, setFindGlyph] = useState('');
  const [replaceGlyph, setReplaceGlyph] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Partial<Voter>>({});
  const [showAddForm, setShowAddForm] = useState(false);
  const [newVoter, setNewVoter] = useState<Omit<Voter, 'id'>>({
    sl: '',
    name: '',
    no: '',
    father: '',
    mother: '',
    job: '',
    dob: '',
    addr: '',
    gender: 'male',
    center: campaign.center,
    area: campaign.area,
    ward: campaign.ward,
  });

  const t = (bn: string, en: string) => (lang === 'bn' ? bn : en);

  const stats = useMemo(() => {
    let male = 0;
    let female = 0;
    const wards = new Set<string>();
    const centers = new Set<string>();
    for (const v of voters) {
      if (v.gender === 'female') female++;
      else male++;
      if (v.ward) wards.add(v.ward);
      if (v.center) centers.add(v.center);
    }
    return {
      total: voters.length,
      male,
      female,
      wards: Array.from(wards),
      centersCount: centers.size,
    };
  }, [voters]);

  const filtered = useMemo(() => {
    const q = search.trim() ? normalizeSearch(search) : '';
    const out: { v: Voter; originalIndex: number }[] = [];
    for (let i = 0; i < voters.length; i++) {
      const v = voters[i];
      if (genderFilter !== 'all' && v.gender !== genderFilter) continue;
      if (wardFilter !== 'all' && (v.ward || '') !== wardFilter) continue;
      if (q) {
        const hay = normalizeSearch(`${v.sl} ${v.name} ${v.no} ${v.father} ${v.mother} ${v.addr}`);
        if (!hay.includes(q)) continue;
      }
      out.push({ v, originalIndex: i });
    }
    return out;
  }, [voters, search, genderFilter, wardFilter]);

  const PAGE_SIZE = 100;
  const totalTablePages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalTablePages);
  const pageRows = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage]
  );

  const handlePdf = async (file: File | undefined, gender: Gender) => {
    if (!file) return;
    pdfAbortRef.current?.abort();
    const ctrl = new AbortController();
    pdfAbortRef.current = ctrl;
    const label = gender === 'male' ? 'পুরুষ তালিকা' : 'মহিলা তালিকা';
    setStatusMsg(`${label} পড়া হচ্ছে...`);
    setAiErrorMsg('');
    setPdfSummary(null);
    setPdfProgress({ page: 0, totalPages: 1, votersFound: 0, voterNumbersDetected: 0 });
    try {
      const rawRes = await parseVoterPdfStream(
        file,
        {
          gender,
          center: sanitizeCampaignDefault(campaign.center, 'center'),
          area: sanitizeCampaignDefault(campaign.area, 'area'),
          ward: campaign.ward,
        },
        {
          signal: ctrl.signal,
          onProgress: (prog) => setPdfProgress(prog),
        }
      );

      let finalRes = rawRes;
      let aiNote = '';

      if (!rawRes.cancelled && rawRes.pages > 0) {
        setAiWorking(true);
        const aiSummary = await runAutoAiPdfRepair({
          file,
          parseResult: rawRes,
          gender,
          signal: ctrl.signal,
          onStage: (msg) => setStatusMsg(msg),
        });
        setAiWorking(false);
        finalRes = aiSummary.result;
        if (aiSummary.aiError) {
          setAiErrorMsg(aiSummary.aiError);
        } else if (aiSummary.aiApplied) {
          const parts: string[] = [];
          if (aiSummary.rowsUpdated > 0) {
            parts.push(`${aiSummary.rowsUpdated}টি তথ্যের ফন্ট সংশোধন`);
          }
          if (aiSummary.votersRecovered > 0) {
            parts.push(`${aiSummary.votersRecovered} জন অপঠিত ভোটার উদ্ধার`);
          }
          aiNote =
            parts.length > 0
              ? ` (AI স্বয়ংক্রিয়ভাবে ${parts.join(' ও ')} সম্পন্ন করেছে)`
              : ' (AI যাচাই সম্পন্ন)';
        }
      }

      setPdfProgress(null);
      setPdfSummary(finalRes);
      if (finalRes.voters.length === 0) {
        setStatusMsg(
          finalRes.cancelled
            ? `${label} বাতিল করা হয়েছে।`
            : `${label} (${finalRes.pages} পৃষ্ঠা): কোনো ভোটার শনাক্ত হয়নি। Paste বা Excel ব্যবহার করুন।`
        );
        return;
      }
      onAddVoters(finalRes.voters, {
        center: finalRes.detectedMeta.center,
        area: finalRes.detectedMeta.area,
        ward: finalRes.detectedMeta.ward,
      });
      setPage(1);
      setStatusMsg(
        finalRes.cancelled
          ? `${label} আংশিক: ${finalRes.voters.length} জন ভোটার যুক্ত হয়েছে।`
          : `✔ ${label} (${finalRes.pages} পৃষ্ঠা) থেকে ${finalRes.voters.length} জন ভোটার সঠিকভাবে পঠিত হয়েছে${aiNote}।`
      );
    } catch (err) {
      setAiWorking(false);
      setPdfProgress(null);
      setStatusMsg(`PDF সমস্যা: ${(err as Error).message}`);
    }
  };

  const handleManualAiRepair = async () => {
    if (voters.length === 0 || aiWorking) return;
    setAiWorking(true);
    setAiErrorMsg('');
    setStatusMsg(t('AI দিয়ে ভোটার তালিকা পরীক্ষা ও সংশোধন করা হচ্ছে...', 'Running AI auto-repair...'));
    try {
      const fixed = await repairExistingVotersWithAi(voters, (msg) => setStatusMsg(msg));
      onReplaceAllVoters(fixed.voters);
      setStatusMsg(
        fixed.rowsUpdated > 0
          ? t(
              `✔ AI স্বয়ংক্রিয়ভাবে ${fixed.rowsUpdated} জন ভোটারের ভুল অক্ষর সংশোধন করেছে।`,
              `✔ AI fixed ${fixed.rowsUpdated} voter records automatically.`
            )
          : t('✔ AI যাচাই সম্পন্ন: আর কোনো ভাঙা অক্ষর পাওয়া যায়নি।', '✔ AI check complete: records look clean.')
      );
    } catch (err) {
      setAiErrorMsg((err as Error).message);
      setStatusMsg('');
    } finally {
      setAiWorking(false);
    }
  };

  const handleSaveManualVoter = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newVoter.name.trim()) return;
    onAddVoters([
      {
        ...newVoter,
        id: `v-man-${Date.now()}`,
        sl: newVoter.sl || toBanglaDigits(voters.length + 1),
      },
    ]);
    setNewVoter({
      sl: '',
      name: '',
      no: '',
      father: '',
      mother: '',
      job: '',
      dob: '',
      addr: '',
      gender: 'male',
      center: campaign.center,
      area: campaign.area,
      ward: campaign.ward,
    });
    setShowAddForm(false);
    setStatusMsg(t('✔ নতুন ভোটার যুক্ত হয়েছে।', '✔ Voter added.'));
  };

  return (
    <div className="space-y-4">
      {/* Top Summary Strip — clean tabular metrics without nested pill clutter */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <div className="text-[11px] font-semibold text-slate-500">
              {t('মোট ভোটার', 'Total Voters')}
            </div>
            <div className="text-2xl font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
              {stats.total}
            </div>
          </div>
          <div className="h-8 w-px bg-slate-200 dark:bg-slate-800" />
          <div>
            <div className="text-[11px] font-semibold text-slate-500">
              {t('পুরুষ ভোটার', 'Male Voters')}
            </div>
            <div className="text-xl font-bold tabular-nums text-slate-800 dark:text-slate-200">
              {stats.male}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-semibold text-slate-500">
              {t('মহিলা ভোটার', 'Female Voters')}
            </div>
            <div className="text-xl font-bold tabular-nums text-slate-800 dark:text-slate-200">
              {stats.female}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-semibold text-slate-500">
              {t('ওয়ার্ড সংখ্যা', 'Wards')}
            </div>
            <div className="text-xl font-bold tabular-nums text-slate-800 dark:text-slate-200">
              {stats.wards.length || (campaign.ward ? 1 : 0)}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowAddForm(!showAddForm)}
            className="flex items-center gap-1.5 py-2 px-3 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold whitespace-nowrap"
          >
            <UserPlus className="w-3.5 h-3.5" />
            {t('একক ভোটার যোগ', 'Add Voter')}
          </button>
          <button
            onClick={() => downloadSampleExcelTemplate()}
            className="flex items-center gap-1.5 py-2 px-3 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            {t('নমুনা Excel ফরম্যাট', 'Sample Excel')}
          </button>
          {voters.length > 0 && (
            <>
              <button
                onClick={() => exportVotersToExcel(voters)}
                className="flex items-center gap-1.5 py-2 px-3 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                {t('Excel ডাউনলোড', 'Export Excel')}
              </button>
              <button
                onClick={onOpenPrintModal}
                className="flex items-center gap-1.5 py-2 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                {t('স্লিপ প্রিন্ট', 'Print Slips')}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Upload Actions Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <label className="flex items-center gap-2.5 p-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-600 cursor-pointer">
            <FileText className="w-5 h-5 text-emerald-700 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-bold truncate">{t('পুরুষ তালিকা (PDF)', 'Male List PDF')}</div>
              <div className="text-[11px] text-slate-500 truncate">{t('EC ফরম্যাট PDF', 'Multi-column EC PDF')}</div>
            </div>
            <input
              type="file"
              accept="application/pdf"
              className="hidden"
              onChange={(e) => {
                handlePdf(e.target.files?.[0], 'male');
                e.target.value = '';
              }}
            />
          </label>

          <label className="flex items-center gap-2.5 p-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-600 cursor-pointer">
            <FileText className="w-5 h-5 text-rose-600 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-bold truncate">{t('মহিলা তালিকা (PDF)', 'Female List PDF')}</div>
              <div className="text-[11px] text-slate-500 truncate">{t('EC ফরম্যাট PDF', 'Multi-column EC PDF')}</div>
            </div>
            <input
              type="file"
              accept="application/pdf"
              className="hidden"
              onChange={(e) => {
                handlePdf(e.target.files?.[0], 'female');
                e.target.value = '';
              }}
            />
          </label>

          <label className="flex items-center gap-2.5 p-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-600 cursor-pointer">
            <FileSpreadsheet className="w-5 h-5 text-blue-600 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-bold truncate">{t('Excel / CSV আপলোড', 'Excel / CSV Upload')}</div>
              <div className="text-[11px] text-slate-500 truncate">.xlsx, .xls, .csv</div>
            </div>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onOpenSpreadsheetImport(f);
                e.target.value = '';
              }}
            />
          </label>

          <button
            onClick={() => setShowPaste(!showPaste)}
            className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-left"
          >
            <Plus className="w-5 h-5 text-slate-600 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-bold truncate">{t('লেখা Paste করে যোগ', 'Paste Voter Text')}</div>
              <div className="text-[11px] text-slate-500 truncate">{t('কপি করা টেক্সট', 'Direct text import')}</div>
            </div>
          </button>

          <button
            onClick={() => {
              const demo = generateDemoVoters();
              onAddVoters(demo, {
                center: demo[0].center,
                area: demo[0].area,
                ward: demo[0].ward,
              });
              setStatusMsg(t(`✔ ২২ জন ডেমো ভোটার লোড হয়েছে।`, `✔ Loaded 22 demo voters.`));
            }}
            className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-left"
          >
            <Edit3 className="w-5 h-5 text-amber-600 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-bold truncate">{t('ডেমো ডাটা লোড', 'Load Demo Data')}</div>
              <div className="text-[11px] text-slate-500 truncate">{t('২২ জন নমুনা ভোটার', '22 sample records')}</div>
            </div>
          </button>
        </div>

        {showPaste && (
          <div className="pt-2 space-y-2 border-t border-slate-200 dark:border-slate-800">
            <textarea
              rows={4}
              value={pasteBox}
              onChange={(e) => setPasteBox(e.target.value)}
              placeholder="১. নাম: মোঃ রফিকুল ইসলাম ভোটার নং: ১৯২৯৫০০০০০১০১ পিতা: আব্দুল করিম মাতা: রহিমা খাতুন পেশা: কৃষক জন্ম তারিখ: ০১/০৮/১৯৮৫ ঠিকানা: বড়কান্দা"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowPaste(false)}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
              >
                {t('বন্ধ করুন', 'Close')}
              </button>
              <button
                onClick={() => {
                  const parsed = parseVoterText(pasteBox, {
                    center: campaign.center,
                    area: campaign.area,
                    ward: campaign.ward,
                  });
                  if (parsed.length === 0) {
                    setStatusMsg(t('কোনো ভোটার তথ্য শনাক্ত হয়নি।', 'No voters parsed.'));
                    return;
                  }
                  onAddVoters(parsed);
                  setStatusMsg(`✔ Paste থেকে ${parsed.length} জন ভোটার যুক্ত হয়েছে।`);
                  setPasteBox('');
                  setShowPaste(false);
                }}
                className="px-4 py-1.5 text-xs font-bold rounded-lg bg-emerald-700 text-white"
              >
                {t('ভোটার ইম্পোর্ট করুন', 'Parse & Add Voters')}
              </button>
            </div>
          </div>
        )}

        {showAddForm && (
          <form
            onSubmit={handleSaveManualVoter}
            className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-2.5"
          >
            <input
              type="text"
              placeholder={t('ক্রমিক (যেমন: ০০১)', 'Serial')}
              value={newVoter.sl}
              onChange={(e) => setNewVoter((p) => ({ ...p, sl: e.target.value }))}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="text"
              required
              placeholder={t('ভোটারের নাম *', 'Voter Name *')}
              value={newVoter.name}
              onChange={(e) => setNewVoter((p) => ({ ...p, name: e.target.value }))}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="text"
              placeholder={t('ভোটার নং', 'Voter No')}
              value={newVoter.no}
              onChange={(e) => setNewVoter((p) => ({ ...p, no: e.target.value }))}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="text"
              placeholder={t('পিতা / স্বামী', 'Father / Husband')}
              value={newVoter.father}
              onChange={(e) => setNewVoter((p) => ({ ...p, father: e.target.value }))}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="text"
              placeholder={t('মাতা', 'Mother')}
              value={newVoter.mother}
              onChange={(e) => setNewVoter((p) => ({ ...p, mother: e.target.value }))}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="text"
              placeholder={t('পেশা', 'Occupation')}
              value={newVoter.job}
              onChange={(e) => setNewVoter((p) => ({ ...p, job: e.target.value }))}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="text"
              placeholder={t('ঠিকানা', 'Address')}
              value={newVoter.addr}
              onChange={(e) => setNewVoter((p) => ({ ...p, addr: e.target.value }))}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <div className="flex gap-1.5">
              <select
                value={newVoter.gender}
                onChange={(e) => setNewVoter((p) => ({ ...p, gender: e.target.value as Gender }))}
                className="flex-1 px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="male">{t('পুরুষ', 'Male')}</option>
                <option value="female">{t('মহিলা', 'Female')}</option>
              </select>
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-bold rounded-lg bg-emerald-700 text-white"
              >
                {t('যোগ', 'Add')}
              </button>
            </div>
          </form>
        )}

        {pdfProgress && (
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="tabular-nums">
                {t(
                  `পৃষ্ঠা ${pdfProgress.page}/${pdfProgress.totalPages} · পঠিত ${pdfProgress.votersFound} জন (শনাক্তকৃত ভোটার নং: ${pdfProgress.voterNumbersDetected})`,
                  `Reading page ${pdfProgress.page}/${pdfProgress.totalPages} · ${pdfProgress.votersFound} parsed (${pdfProgress.voterNumbersDetected} IDs)`
                )}
              </span>
              <button
                onClick={() => pdfAbortRef.current?.abort()}
                className="text-rose-600 hover:underline font-bold"
              >
                {t('বাতিল করুন', 'Cancel')}
              </button>
            </div>
            <div className="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                style={{
                  width: `${Math.round(
                    (pdfProgress.page / Math.max(1, pdfProgress.totalPages)) * 100
                  )}%`,
                }}
                className="h-full bg-emerald-600 transition-all duration-150"
              />
            </div>
          </div>
        )}

        {pdfSummary && pdfSummary.voters.length > 0 && (
          <div className="p-3.5 rounded-lg bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-emerald-900 dark:text-emerald-200">
                {t('PDF অডিট ও শনাক্তকৃত তথ্য', 'PDF Verification & Detected Metadata')}
              </span>
              <span className="text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                {t(`মোট পৃষ্ঠা: ${pdfSummary.pages}`, `Pages: ${pdfSummary.pages}`)} ·{' '}
                {t(`পঠিত ভোটার: ${pdfSummary.voters.length}`, `Parsed: ${pdfSummary.voters.length}`)} ·{' '}
                {t(
                  `মোট ভোটার নম্বর: ${pdfSummary.totalVoterNumbersInPdf}`,
                  `Total Voter IDs: ${pdfSummary.totalVoterNumbersInPdf}`
                )}
                {pdfSummary.statedTotalInPdf
                  ? ` · ${t(`PDF হেডারে উল্লিখিত মোট: ${pdfSummary.statedTotalInPdf}`, `Header Stated Total: ${pdfSummary.statedTotalInPdf}`)}`
                  : ''}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-slate-700 dark:text-slate-300">
              <div>
                <span className="font-semibold text-slate-500">{t('ভোট কেন্দ্র:', 'Center:')}</span>{' '}
                <span className="font-semibold">
                  {pdfSummary.detectedMeta.centers.join(' | ') || campaign.center || '—'}
                </span>
              </div>
              <div>
                <span className="font-semibold text-slate-500">{t('ভোটার এলাকা:', 'Area:')}</span>{' '}
                <span className="font-semibold">
                  {pdfSummary.detectedMeta.areas.join(' | ') || campaign.area || '—'}
                </span>
              </div>
              <div>
                <span className="font-semibold text-slate-500">{t('ওয়ার্ড নং:', 'Ward No:')}</span>{' '}
                <span className="font-semibold tabular-nums">
                  {pdfSummary.detectedMeta.wards.join(', ') || campaign.ward || '—'}
                </span>
              </div>
            </div>
            {(pdfSummary.scannedPagesCount > 0 ||
              pdfSummary.zeroVoterPages.length > 0 ||
              pdfSummary.mismatchPages.length > 0) && (
              <div className="pt-1 border-t border-emerald-200 dark:border-emerald-900 text-[11px] text-amber-800 dark:text-amber-300 space-y-1">
                {pdfSummary.mismatchPages.length > 0 && (
                  <div>
                    {t(
                      `পৃষ্ঠাভিত্তিক পার্থক্য (${pdfSummary.mismatchPages.length}টি পৃষ্ঠা): ${pdfSummary.mismatchPages
                        .slice(0, 8)
                        .map((m) => `পৃ.${m.page} (${m.parsed}/${m.expected})`)
                        .join(', ')}`,
                      `Page mismatches: ${pdfSummary.mismatchPages
                        .slice(0, 8)
                        .map((m) => `P${m.page} (${m.parsed}/${m.expected})`)
                        .join(', ')}`
                    )}
                  </div>
                )}
                {(pdfSummary.scannedPagesCount > 0 || pdfSummary.zeroVoterPages.length > 0) && (
                  <div>
                    {pdfSummary.scannedPagesCount > 0
                      ? t(
                          `নোট: ${pdfSummary.scannedPagesCount}টি পৃষ্ঠায় সিলেক্টেবল টেক্সট পাওয়া যায়নি (স্ক্যান করা ছবি)।`,
                          `Note: ${pdfSummary.scannedPagesCount} pages contain scanned images without selectable text.`
                        )
                      : t(
                          `ভোটারহীন পৃষ্ঠা নং: ${pdfSummary.zeroVoterPages.slice(0, 15).join(', ')}${pdfSummary.zeroVoterPages.length > 15 ? '...' : ''}`,
                          `Pages with 0 voters: ${pdfSummary.zeroVoterPages.slice(0, 15).join(', ')}`
                        )}
                  </div>
                )}
                {pdfSummary.sampleUnparsedText && (
                  <details>
                    <summary className="cursor-pointer font-semibold">
                      {t('অপঠিত পৃষ্ঠার কাঁচা টেক্সট দেখুন', 'Inspect raw text of unparsed page')}
                    </summary>
                    <div className="mt-1 p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-[10px] text-slate-700 dark:text-slate-300 break-all">
                      {pdfSummary.sampleUnparsedText}
                    </div>
                  </details>
                )}
              </div>
            )}
            {pdfSummary.suspiciousTokens && pdfSummary.suspiciousTokens.length > 0 && (
              <div className="pt-1.5 border-t border-emerald-200 dark:border-emerald-900 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-800 dark:text-amber-300">
                  <span>
                    {t(
                      'PDF ফন্টের কারণে কিছু অক্ষর অস্বাভাবিক থাকলে নিচে ক্লিক করে একসাথে ঠিক করুন:',
                      'Font-corrupted tokens detected — click any token to bulk replace:'
                    )}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {pdfSummary.suspiciousTokens.map((tok) => (
                    <button
                      key={tok}
                      onClick={() => {
                        setFindGlyph(tok);
                        setShowBulkFix(true);
                      }}
                      className="px-2 py-0.5 text-[11px] font-mono bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded hover:border-emerald-600"
                    >
                      {tok}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {pdfSummary.pageSamples && pdfSummary.pageSamples.length > 0 && (
              <details className="pt-1 border-t border-emerald-200 dark:border-emerald-900 text-[11px]">
                <summary className="cursor-pointer font-semibold text-slate-700 dark:text-slate-300">
                  {t('পৃষ্ঠা ১–৩ যাচাই (প্রতি পৃষ্ঠায় কয়জন পাওয়া গেছে)', 'Page 1–3 Check (Voters per page)')}
                </summary>
                <div className="mt-1.5 space-y-1.5">
                  {pdfSummary.pageSamples.map((ps) => (
                    <div
                      key={ps.page}
                      className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-[10px]"
                    >
                      <div className="font-bold text-slate-800 dark:text-slate-200 mb-0.5 tabular-nums">
                        {t(`পৃষ্ঠা ${ps.page}: ${ps.voterCount} জন ভোটার`, `Page ${ps.page}: ${ps.voterCount} voters`)}
                      </div>
                      <div className="text-slate-600 dark:text-slate-400 break-all">{ps.text}</div>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
        )}

        {aiWorking && (
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-lg px-3 py-2">
            <Sparkles className="w-4 h-4 shrink-0 animate-pulse text-emerald-600 dark:text-emerald-400" />
            <span>{statusMsg || t('AI স্বয়ংক্রিয়ভাবে তালিকা যাচাই ও সংশোধন করছে...', 'AI is verifying and repairing the list...')}</span>
          </div>
        )}
        {!aiWorking && statusMsg && (
          <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400">{statusMsg}</div>
        )}
        {aiErrorMsg && (
          <div className="text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-lg px-3 py-2">
            {aiErrorMsg}
          </div>
        )}
      </div>

      {/* Voter Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('নাম, ভোটার নং, পিতা বা ঠিকানা দিয়ে খুঁজুন...', 'Search voters...')}
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
              {(
                [
                  ['all', t('সব', 'All')],
                  ['male', t('পুরুষ', 'Male')],
                  ['female', t('মহিলা', 'Female')],
                ] as ['all' | Gender, string][]
              ).map(([g, lbl]) => (
                <button
                  key={g}
                  onClick={() => setGenderFilter(g)}
                  className={`px-2.5 py-1 rounded-md font-semibold ${
                    genderFilter === g ? 'bg-white dark:bg-slate-950 text-emerald-700 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {stats.wards.length > 0 && (
              <select
                value={wardFilter}
                onChange={(e) => setWardFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="all">{t('সকল ওয়ার্ড', 'All Wards')}</option>
                {stats.wards.map((w) => (
                  <option key={w} value={w}>
                    {t(`ওয়ার্ড ${w}`, `Ward ${w}`)}
                  </option>
                ))}
              </select>
            )}
          </div>

          {voters.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={handleManualAiRepair}
                disabled={aiWorking}
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {aiWorking
                  ? t('AI কাজ করছে...', 'AI Repairing...')
                  : t('AI অটো-সমাধান', 'AI Auto-Fix')}
              </button>
              <button
                onClick={() => setShowBulkFix((s) => !s)}
                className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {t('অক্ষর সংশোধন (Replace)', 'Fix Font Text')}
              </button>
              <button
                onClick={() => {
                  const removed = onDeduplicate();
                  setStatusMsg(
                    removed > 0
                      ? t(`✔ ${removed} টি ডুপ্লিকেট ভোটার বাদ দেওয়া হয়েছে।`, `✔ Removed ${removed} duplicates.`)
                      : t('কোনো ডুপ্লিকেট পাওয়া যায়নি।', 'No duplicates found.')
                  );
                }}
                className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {t('ডুপ্লিকেট বাদ দিন', 'Remove Duplicates')}
              </button>
              <button
                onClick={() => {
                  onClearAll();
                  setStatusMsg(t('তালিকা পরিষ্কার করা হয়েছে।', 'Voter list cleared.'));
                }}
                className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:hover:bg-rose-950"
              >
                {t('সব মুছুন', 'Clear All')}
              </button>
            </div>
          )}
        </div>

        {showBulkFix && voters.length > 0 && (
          <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              {t('ভুল শব্দ/অক্ষর একসাথে পরিবর্তন:', 'Bulk Replace Across All Voters:')}
            </span>
            <input
              type="text"
              value={findGlyph}
              onChange={(e) => setFindGlyph(e.target.value)}
              placeholder={t('ভুল লেখা (যেমন: অ¡◌ৃt¡)', 'Find text')}
              className="px-2.5 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 w-40"
            />
            <span className="text-slate-400">→</span>
            <input
              type="text"
              value={replaceGlyph}
              onChange={(e) => setReplaceGlyph(e.target.value)}
              placeholder={t('সঠিক বাংলা লেখা', 'Correct text')}
              className="px-2.5 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 w-40"
            />
            <button
              onClick={() => {
                if (!findGlyph) return;
                const count = onBulkReplaceText(findGlyph, replaceGlyph);
                setStatusMsg(
                  count > 0
                    ? t(
                        `✔ ${count} জন ভোটারের তথ্যে "${findGlyph}" → "${replaceGlyph}" সংশোধন করা হয়েছে।`,
                        `✔ Updated "${findGlyph}" in ${count} voter records.`
                      )
                    : t(`"${findGlyph}" খুঁজে পাওয়া যায়নি।`, `"${findGlyph}" not found.`)
                );
              }}
              className="px-3 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold"
            >
              {t('সব ঠিক করুন', 'Apply All')}
            </button>
          </div>
        )}

        {voters.length === 0 ? (
          <div className="py-14 px-4 text-center space-y-2">
            <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
              {t('এখনো কোনো ভোটার তালিকা যুক্ত হয়নি', 'No voter records uploaded yet')}
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {t(
                'উপরের বাটন থেকে পুরুষ/মহিলা PDF বা Excel ফাইল আপলোড করুন, অথবা সিস্টেম পরীক্ষা করতে ডেমো ডাটা লোড করুন।',
                'Upload Male/Female EC PDFs or an Excel/CSV sheet above, or load demo records to preview slips.'
              )}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2.5 font-semibold w-14">{t('ক্রমিক', 'SL')}</th>
                  <th className="px-3 py-2.5 font-semibold">{t('ভোটারের নাম', 'Name')}</th>
                  <th className="px-3 py-2.5 font-semibold">{t('ভোটার নং', 'Voter No')}</th>
                  <th className="px-3 py-2.5 font-semibold">{t('পিতা / স্বামী', 'Father / Husband')}</th>
                  <th className="px-3 py-2.5 font-semibold">{t('মাতা', 'Mother')}</th>
                  <th className="px-3 py-2.5 font-semibold">{t('ওয়ার্ড / কেন্দ্র', 'Ward / Center')}</th>
                  <th className="px-3 py-2.5 font-semibold">{t('ঠিকানা', 'Address')}</th>
                  <th className="px-3 py-2.5 font-semibold">{t('লিঙ্গ', 'Gender')}</th>
                  <th className="px-3 py-2.5 font-semibold text-right">{t('অ্যাকশন', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {pageRows.map(({ v, originalIndex }) => {
                  const isEditing = editingId === v.id;
                  return (
                    <tr key={v.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-3 py-2 tabular-nums font-medium">
                        {isEditing ? (
                          <input
                            value={editDraft.sl ?? v.sl}
                            onChange={(e) => setEditDraft((d) => ({ ...d, sl: e.target.value }))}
                            className="w-12 px-1 py-0.5 border rounded text-xs bg-white dark:bg-slate-950"
                          />
                        ) : (
                          v.sl
                        )}
                      </td>
                      <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100">
                        {isEditing ? (
                          <input
                            value={editDraft.name ?? v.name}
                            onChange={(e) => setEditDraft((d) => ({ ...d, name: e.target.value }))}
                            className="w-full px-1.5 py-0.5 border rounded text-xs bg-white dark:bg-slate-950"
                          />
                        ) : (
                          v.name
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono-tabular text-slate-700 dark:text-slate-300">
                        {isEditing ? (
                          <input
                            value={editDraft.no ?? v.no}
                            onChange={(e) => setEditDraft((d) => ({ ...d, no: e.target.value }))}
                            className="w-full px-1.5 py-0.5 border rounded text-xs bg-white dark:bg-slate-950"
                          />
                        ) : (
                          v.no
                        )}
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                        {isEditing ? (
                          <input
                            value={editDraft.father ?? v.father}
                            onChange={(e) => setEditDraft((d) => ({ ...d, father: e.target.value }))}
                            className="w-full px-1.5 py-0.5 border rounded text-xs bg-white dark:bg-slate-950"
                          />
                        ) : (
                          v.father
                        )}
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                        {isEditing ? (
                          <input
                            value={editDraft.mother ?? v.mother}
                            onChange={(e) => setEditDraft((d) => ({ ...d, mother: e.target.value }))}
                            className="w-full px-1.5 py-0.5 border rounded text-xs bg-white dark:bg-slate-950"
                          />
                        ) : (
                          v.mother
                        )}
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300 max-w-[160px] truncate">
                        {v.ward ? `${t('ওয়ার্ড', 'W')} ${v.ward}` : ''}
                        {v.ward && v.center ? ' · ' : ''}
                        {v.center || (!v.ward ? '—' : '')}
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300 max-w-[180px] truncate">
                        {isEditing ? (
                          <input
                            value={editDraft.addr ?? v.addr}
                            onChange={(e) => setEditDraft((d) => ({ ...d, addr: e.target.value }))}
                            className="w-full px-1.5 py-0.5 border rounded text-xs bg-white dark:bg-slate-950"
                          />
                        ) : (
                          v.addr
                        )}
                      </td>
                      <td className="px-3 py-2 text-slate-500">
                        {v.gender === 'female' ? t('মহিলা', 'Female') : t('পুরুষ', 'Male')}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap space-x-1.5">
                        {isEditing ? (
                          <>
                            <button
                              onClick={() => {
                                onUpdateVoter(v.id, editDraft);
                                setEditingId(null);
                                setEditDraft({});
                              }}
                              className="text-emerald-700 font-bold hover:underline"
                            >
                              {t('সেভ', 'Save')}
                            </button>
                            <button
                              onClick={() => {
                                setEditingId(null);
                                setEditDraft({});
                              }}
                              className="text-slate-500 hover:underline"
                            >
                              {t('বাতিল', 'Cancel')}
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              onClick={() => onPreviewSlip(originalIndex)}
                              className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline"
                            >
                              {t('স্লিপ দেখুন', 'Preview')}
                            </button>
                            <button
                              onClick={() => {
                                setEditingId(v.id);
                                setEditDraft(v);
                              }}
                              className="text-slate-600 dark:text-slate-400 hover:text-slate-900"
                              title="Edit"
                            >
                              <Edit3 className="w-3.5 h-3.5 inline" />
                            </button>
                            <button
                              onClick={() => onDeleteVoter(v.id)}
                              className="text-rose-600 hover:text-rose-800"
                              title="Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5 inline" />
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filtered.length > PAGE_SIZE && (
              <div className="px-4 py-3 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950">
                <span className="tabular-nums">
                  {t(
                    `দেখানো হচ্ছে ${(safePage - 1) * PAGE_SIZE + 1}–${Math.min(
                      safePage * PAGE_SIZE,
                      filtered.length
                    )} (মোট ${filtered.length} জন)`,
                    `Showing ${(safePage - 1) * PAGE_SIZE + 1}–${Math.min(
                      safePage * PAGE_SIZE,
                      filtered.length
                    )} of ${filtered.length}`
                  )}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 hover:bg-white dark:hover:bg-slate-900"
                  >
                    {t('আগের', 'Prev')}
                  </button>
                  <span className="px-2 tabular-nums font-semibold">
                    {safePage} / {totalTablePages}
                  </span>
                  <button
                    disabled={safePage >= totalTablePages}
                    onClick={() => setPage((p) => Math.min(totalTablePages, p + 1))}
                    className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 hover:bg-white dark:hover:bg-slate-900"
                  >
                    {t('পরের', 'Next')}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
