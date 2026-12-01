import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  FileSpreadsheet,
  FileText,
  MapPin,
  Printer,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
} from 'lucide-react';
import {
  BD_DISTRICTS,
  BD_DIVISIONS,
  getSuggestedUnionsForUpazila,
  matchVoterToGeoFilter,
  normalizeGeoToken,
  STANDARD_WARDS,
} from '../data/bangladeshGeo';
import { CampaignState, Gender, Language, Voter } from '../types/voter';
import { runAutoAiPdfRepair } from '../utils/aiVoterRepair';
import {
  parseVoterPdfStream,
  PdfParseResult,
  PdfStreamProgress,
  sanitizeCampaignDefault,
} from '../utils/voterParser';

export interface GeoDefaults {
  division?: string;
  district?: string;
  upazila?: string;
  union?: string;
  ward?: string;
}

interface AreaExplorerProps {
  voters: Voter[];
  campaign: CampaignState;
  lang: Language;
  onAddVoters: (newVoters: Voter[], meta?: { center?: string; area?: string; ward?: string }) => void;
  onTagVotersGeo: (voterIds: Set<string> | 'all', geo: GeoDefaults) => number;
  onApplyAreaToCampaign: (patch: { area?: string; ward?: string; center?: string }) => void;
  onPreviewSlip: (originalIndex: number) => void;
  onPrintFiltered: (filteredVoters: Voter[], label: string) => void;
  onOpenSpreadsheetImport: (file: File, geoDefaults?: GeoDefaults) => void;
}

export const AreaExplorer: React.FC<AreaExplorerProps> = ({
  voters,
  campaign,
  lang,
  onAddVoters,
  onTagVotersGeo,
  onApplyAreaToCampaign,
  onPreviewSlip,
  onPrintFiltered,
  onOpenSpreadsheetImport,
}) => {
  const [divisionId, setDivisionId] = useState<string>('');
  const [districtId, setDistrictId] = useState<string>('');
  const [districtSearch, setDistrictSearch] = useState<string>('');
  const [upazila, setUpazila] = useState<string>('');
  const [unionName, setUnionName] = useState<string>('');
  const [ward, setWard] = useState<string>('');
  const [centerInput, setCenterInput] = useState<string>(campaign.center || '');
  const [query, setQuery] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [aiWorking, setAiWorking] = useState<boolean>(false);
  const [pdfProgress, setPdfProgress] = useState<PdfStreamProgress | null>(null);
  const [, setPdfSummary] = useState<PdfParseResult | null>(null);
  const pdfAbortRef = useRef<AbortController | null>(null);

  const t = (bn: string, en: string) => (lang === 'bn' ? bn : en);

  const availableDistricts = useMemo(() => {
    const q = normalizeGeoToken(districtSearch);
    return BD_DISTRICTS.filter((d) => {
      if (divisionId && d.divisionId !== divisionId) return false;
      if (q) {
        return normalizeGeoToken(d.bn).includes(q) || normalizeGeoToken(d.en).includes(q);
      }
      return true;
    });
  }, [divisionId, districtSearch]);

  const selectedDistrict = useMemo(
    () => BD_DISTRICTS.find((d) => d.id === districtId),
    [districtId]
  );

  const selectedDivision = useMemo(
    () => BD_DIVISIONS.find((dv) => dv.id === divisionId),
    [divisionId]
  );

  const availableUpazilas = useMemo(() => {
    if (!selectedDistrict) return [];
    return selectedDistrict.upazilas;
  }, [selectedDistrict]);

  const suggestedUnions = useMemo(
    () => getSuggestedUnionsForUpazila(selectedDistrict, upazila, voters),
    [selectedDistrict, upazila, voters]
  );

  const availableWards = useMemo(() => {
    const set = new Set<string>(STANDARD_WARDS);
    voters.forEach((v) => {
      if (v.ward && v.ward.trim()) set.add(v.ward.trim());
    });
    return Array.from(set);
  }, [voters]);

  const activeGeoDefaults: GeoDefaults = useMemo(
    () => ({
      division: selectedDivision?.bn,
      district: selectedDistrict?.bn,
      upazila: upazila || undefined,
      union: unionName.trim() || undefined,
      ward: ward.trim() || undefined,
    }),
    [selectedDivision, selectedDistrict, upazila, unionName, ward]
  );

  const filteredRows = useMemo(() => {
    const out: { v: Voter; originalIndex: number }[] = [];
    for (let i = 0; i < voters.length; i++) {
      const v = voters[i];
      if (
        matchVoterToGeoFilter(v, {
          divisionId: divisionId || undefined,
          districtId: districtId || undefined,
          upazila: upazila || undefined,
          union: unionName || undefined,
          ward: ward || undefined,
          query: query || undefined,
        })
      ) {
        out.push({ v, originalIndex: i });
      }
    }
    return out;
  }, [voters, divisionId, districtId, upazila, unionName, ward, query]);

  const PAGE_SIZE = 100;
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = useMemo(
    () => filteredRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredRows, safePage]
  );

  const selectedLocationSummary = [
    selectedDivision?.bn,
    selectedDistrict?.bn,
    upazila,
    unionName.trim(),
    ward.trim() ? `ওয়ার্ড: ${ward.trim()}` : '',
  ]
    .filter(Boolean)
    .join(' › ');

  const hasGeoSelection = Boolean(divisionId || districtId || upazila || unionName.trim() || ward.trim());

  const handleDistrictChange = (newDistrictId: string) => {
    setDistrictId(newDistrictId);
    setUpazila('');
    setUnionName('');
    setPage(1);
    const dist = BD_DISTRICTS.find((d) => d.id === newDistrictId);
    if (dist) {
      setDivisionId(dist.divisionId);
    }
  };

  const handleDivisionChange = (newDivId: string) => {
    setDivisionId(newDivId);
    setDistrictId('');
    setUpazila('');
    setUnionName('');
    setPage(1);
  };

  const handleResetFilters = () => {
    setDivisionId('');
    setDistrictId('');
    setDistrictSearch('');
    setUpazila('');
    setUnionName('');
    setWard('');
    setQuery('');
    setPage(1);
    setStatusMsg('');
  };

  const handlePdfUploadForArea = async (file: File | undefined, gender: Gender) => {
    if (!file) return;
    pdfAbortRef.current?.abort();
    const ctrl = new AbortController();
    pdfAbortRef.current = ctrl;
    const label = gender === 'male' ? 'পুরুষ তালিকা' : 'মহিলা তালিকা';
    setStatusMsg(`${label} (${selectedDistrict?.bn || 'সকল এলাকা'}) প্রসেস হচ্ছে...`);
    setPdfSummary(null);
    setPdfProgress({ page: 0, totalPages: 1, votersFound: 0, voterNumbersDetected: 0 });
    try {
      const rawRes = await parseVoterPdfStream(
        file,
        {
          gender,
          center: centerInput.trim() || sanitizeCampaignDefault(campaign.center, 'center'),
          area: unionName.trim() || sanitizeCampaignDefault(campaign.area, 'area'),
          ward: ward.trim() || campaign.ward,
          division: selectedDivision?.bn,
          district: selectedDistrict?.bn,
          upazila: upazila || undefined,
          union: unionName.trim() || undefined,
        },
        {
          signal: ctrl.signal,
          onProgress: (prog) => setPdfProgress(prog),
        }
      );

      let finalRes = rawRes;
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
      }

      setPdfProgress(null);
      setPdfSummary(finalRes);
      if (finalRes.voters.length === 0) {
        setStatusMsg(t('PDF থেকে ভোটার শনাক্ত হয়নি।', 'No voters found in PDF.'));
        return;
      }

      const tagged = finalRes.voters.map((v) => ({
        ...v,
        division: v.division || selectedDivision?.bn,
        district: v.district || selectedDistrict?.bn,
        upazila: v.upazila || upazila || undefined,
        union: v.union || unionName.trim() || undefined,
        ward: v.ward || ward.trim() || undefined,
        center: v.center || centerInput.trim() || undefined,
      }));

      onAddVoters(tagged, {
        center: finalRes.detectedMeta.center || centerInput.trim() || undefined,
        area: finalRes.detectedMeta.area || unionName.trim() || undefined,
        ward: finalRes.detectedMeta.ward || ward.trim() || undefined,
      });
      setPage(1);
      setStatusMsg(
        `✔ ${tagged.length} জন ভোটার "${selectedLocationSummary || 'নির্বাচিত এলাকা'}"-এ যুক্ত হয়েছে।`
      );
    } catch (err) {
      setAiWorking(false);
      setPdfProgress(null);
      setStatusMsg(`PDF ত্রুটি: ${(err as Error).message}`);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Summary Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
            <MapPin className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            {t(
              'সারা বাংলাদেশ এলাকাভিত্তিক ভোটার অনুসন্ধান ও ব্যবস্থাপনা',
              'All-Bangladesh Area Voter Search & Filtering'
            )}
          </div>
          <p className="text-xs text-slate-500">
            {t(
              '৮টি বিভাগ · ৬৪টি জেলা · ৪৯৫+ উপজেলা/থানা · ইউনিয়ন/পৌরসভা ও ওয়ার্ড অনুযায়ী ভোটার খুঁজুন এবং স্লিপ প্রিন্ট করুন',
              'Filter & organize voters across 8 Divisions, 64 Districts, Upazilas, Unions & Wards'
            )}
          </p>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="text-[11px] font-semibold text-slate-500">
              {t('পাওয়া ভোটার', 'Matching Voters')}
            </div>
            <div className="text-xl font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
              {filteredRows.length} <span className="text-xs font-medium text-slate-400">/ {voters.length}</span>
            </div>
          </div>

          <button
            onClick={() =>
              onPrintFiltered(
                filteredRows.map((r) => r.v),
                selectedLocationSummary || t('সকল এলাকা', 'All Areas')
              )
            }
            disabled={filteredRows.length === 0}
            className="flex items-center gap-1.5 py-2 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-bold whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            {t(
              `ফিল্টার করা স্লিপ প্রিন্ট (${filteredRows.length})`,
              `Print Filtered (${filteredRows.length})`
            )}
          </button>
        </div>
      </div>

      {/* Cascading Bangladesh Geo Filter Grid */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
            {t('১. বিভাগ, জেলা, উপজেলা, ইউনিয়ন ও ওয়ার্ড নির্বাচন করুন', '1. Select Division, District, Upazila, Union & Ward')}
          </div>
          <div className="flex items-center gap-2">
            {hasGeoSelection && (
              <button
                onClick={handleResetFilters}
                className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <RotateCcw className="w-3 h-3" />
                {t('ফিল্টার রিসেট', 'Reset Filters')}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* Division */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {t('বিভাগ (৮টি)', 'Division (8)')}
            </label>
            <select
              value={divisionId}
              onChange={(e) => handleDivisionChange(e.target.value)}
              className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">{t('-- সকল বিভাগ --', '-- All Divisions --')}</option>
              {BD_DIVISIONS.map((d) => (
                <option key={d.id} value={d.id}>
                  {lang === 'bn' ? d.bn : d.en}
                </option>
              ))}
            </select>
          </div>

          {/* District (All 64) */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                {t(`জেলা (${availableDistricts.length}টি)`, `District (${availableDistricts.length})`)}
              </label>
              <input
                type="text"
                value={districtSearch}
                onChange={(e) => setDistrictSearch(e.target.value)}
                placeholder={t('জেলা খুঁজুন', 'Find...')}
                className="w-20 px-1.5 py-0.5 text-[10px] rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <select
              value={districtId}
              onChange={(e) => handleDistrictChange(e.target.value)}
              className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">{t('-- সকল জেলা (৬৪টি) --', '-- All 64 Districts --')}</option>
              {availableDistricts.map((d) => (
                <option key={d.id} value={d.id}>
                  {lang === 'bn' ? `${d.bn} (${d.en})` : `${d.en} (${d.bn})`}
                </option>
              ))}
            </select>
          </div>

          {/* Upazila / Thana */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {t('উপজেলা / থানা', 'Upazila / Thana')}
            </label>
            <select
              value={upazila}
              onChange={(e) => {
                setUpazila(e.target.value);
                setUnionName('');
                setPage(1);
              }}
              disabled={!selectedDistrict}
              className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-50"
            >
              <option value="">
                {selectedDistrict
                  ? t(`-- সকল উপজেলা (${availableUpazilas.length}টি) --`, '-- All Upazilas --')
                  : t('আগে জেলা বাছুন', 'Select District first')}
              </option>
              {availableUpazilas.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>

          {/* Union / Pourashava */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {t('ইউনিয়ন / পৌরসভা', 'Union / Pourashava')}
            </label>
            <input
              type="text"
              list="bd-union-suggestions"
              value={unionName}
              onChange={(e) => {
                setUnionName(e.target.value);
                setPage(1);
              }}
              placeholder={t('ইউনিয়ন বা পৌরসভার নাম লিখুন/বাছুন', 'Type or choose union...')}
              className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <datalist id="bd-union-suggestions">
              {suggestedUnions.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </div>

          {/* Ward No */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {t('ওয়ার্ড নং', 'Ward No')}
            </label>
            <select
              value={ward}
              onChange={(e) => {
                setWard(e.target.value);
                setPage(1);
              }}
              className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">{t('-- সকল ওয়ার্ড --', '-- All Wards --')}</option>
              {availableWards.map((w) => (
                <option key={w} value={w}>
                  {t(`ওয়ার্ড ${w}`, `Ward ${w}`)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Row 2: Voter Search + Voting Center + Area Tagging & Direct Import */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-4">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {t('নাম / ভোটার নং / গ্রাম / কেন্দ্র দিয়ে খুঁজুন', 'Search Voter / NID / Village / Center')}
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
                placeholder={t('নাম, ভোটার নং বা ঠিকানা লিখুন...', 'Search name, NID, address...')}
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="lg:col-span-4">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {t('ভোট কেন্দ্রের নাম (স্লিপের জন্য ঐচ্ছিক)', 'Voting Center Name (Optional)')}
            </label>
            <input
              type="text"
              value={centerInput}
              onChange={(e) => setCenterInput(e.target.value)}
              placeholder={t('খালি রাখলে স্লিপেও খালি থাকবে', 'Blank unless set or in voter list')}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="lg:col-span-4 flex flex-wrap gap-2">
            <button
              onClick={() => {
                onApplyAreaToCampaign({
                  area: unionName.trim() || upazila || selectedDistrict?.bn || '',
                  ward: ward.trim(),
                  center: centerInput.trim(),
                });
                setStatusMsg(t('✔ এলাকার তথ্য ও কেন্দ্র স্লিপে প্রয়োগ করা হয়েছে।', '✔ Applied to slip settings.'));
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5 text-emerald-700" />
              {t('স্লিপে সেট করুন', 'Apply to Slip')}
            </button>

            {voters.length > 0 && hasGeoSelection && (
              <button
                onClick={() => {
                  const targetIds =
                    filteredRows.length > 0
                      ? new Set(filteredRows.map((r) => r.v.id))
                      : 'all';
                  const count = onTagVotersGeo(targetIds, activeGeoDefaults);
                  setStatusMsg(
                    t(
                      `✔ ${count} জন ভোটারকে "${selectedLocationSummary}" এলাকায় ট্যাগ করা হয়েছে।`,
                      `✔ Tagged ${count} voters with ${selectedLocationSummary}.`
                    )
                  );
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap"
              >
                <Tag className="w-3.5 h-3.5" />
                {filteredRows.length > 0
                  ? t(`ম্যাচ করা ${filteredRows.length} ভোটার ট্যাগ`, `Tag ${filteredRows.length} Voters`)
                  : t(`সব ${voters.length} ভোটার ট্যাগ`, `Tag All ${voters.length} Voters`)}
              </button>
            )}
          </div>
        </div>

        {/* Direct Area-Tagged PDF / Excel Import */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] text-slate-600 dark:text-slate-400">
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {t('নির্বাচিত এলাকায় সরাসরি তালিকা আপলোড:', 'Import Voter List Directly for Selected Area:')}
            </span>{' '}
            <span>{selectedLocationSummary || t('সারা বাংলাদেশ (সব এলাকা)', 'All Bangladesh')}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-600 cursor-pointer text-xs font-semibold">
              <FileText className="w-3.5 h-3.5 text-emerald-700" />
              {t('পুরুষ PDF', 'Male PDF')}
              <input
                type="file"
                accept="application/pdf"
                className="hidden"
                onChange={(e) => {
                  handlePdfUploadForArea(e.target.files?.[0], 'male');
                  e.target.value = '';
                }}
              />
            </label>
            <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-600 cursor-pointer text-xs font-semibold">
              <FileText className="w-3.5 h-3.5 text-rose-600" />
              {t('মহিলা PDF', 'Female PDF')}
              <input
                type="file"
                accept="application/pdf"
                className="hidden"
                onChange={(e) => {
                  handlePdfUploadForArea(e.target.files?.[0], 'female');
                  e.target.value = '';
                }}
              />
            </label>
            <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer text-xs font-semibold">
              <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600" />
              {t('Excel / CSV', 'Excel / CSV')}
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onOpenSpreadsheetImport(f, activeGeoDefaults);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </div>

        {pdfProgress && (
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="tabular-nums">
                পৃষ্ঠা {pdfProgress.page}/{pdfProgress.totalPages} · পঠিত {pdfProgress.votersFound} জন
              </span>
              <button
                onClick={() => pdfAbortRef.current?.abort()}
                className="text-rose-600 hover:underline font-bold"
              >
                {t('বাতিল', 'Cancel')}
              </button>
            </div>
            <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                style={{
                  width: `${Math.round((pdfProgress.page / Math.max(1, pdfProgress.totalPages)) * 100)}%`,
                }}
                className="h-full bg-emerald-600 transition-all duration-150"
              />
            </div>
          </div>
        )}

        {aiWorking && (
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-lg px-3 py-2">
            <Sparkles className="w-4 h-4 shrink-0 animate-pulse text-emerald-600" />
            <span>{statusMsg}</span>
          </div>
        )}

        {!aiWorking && statusMsg && (
          <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400">{statusMsg}</div>
        )}
      </div>

      {/* Matching Voter Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {voters.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2">
            <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
              {t('এখনো কোনো ভোটার তালিকা আপলোড করা হয়নি', 'No voters loaded yet')}
            </div>
            <p className="text-xs text-slate-500 max-w-lg mx-auto">
              {t(
                'উপরে বিভাগ, জেলা, উপজেলা ও ইউনিয়ন বেছে নিয়ে পুরুষ/মহিলা PDF বা Excel আপলোড করুন — অথবা ভোটার তালিকা ট্যাব থেকে তালিকা লোড করে এখানে এলাকা অনুযায়ী খুঁজুন।',
                'Select a Division, District, Upazila & Union above and upload a PDF/Excel list, or load voters first to search by area.'
              )}
            </p>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2">
            <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
              {t('এই এলাকা বা ওয়ার্ডে কোনো ভোটার খুঁজে পাওয়া যায়নি', 'No voters match this area filter')}
            </div>
            <p className="text-xs text-slate-500 max-w-lg mx-auto">
              {t(
                'আপনার লোড করা তালিকায় জেলা/উপজেলা/ইউনিয়ন উল্লেখ না থাকলে "সব ভোটার ট্যাগ" বাটনে ক্লিক করে বর্তমান এলাকার সাথে যুক্ত করতে পারেন অথবা ফিল্টার রিসেট করুন।',
                'If your imported voter list does not explicitly contain district/upazila names, click Reset Filters or tag your voters with the selected area.'
              )}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2.5 font-semibold w-14">{t('ক্রমিক', 'SL')}</th>
                  <th className="px-3 py-2.5 font-semibold">{t('ভোটারের নাম', 'Name')}</th>
                  <th className="px-3 py-2.5 font-semibold">{t('ভোটার নং', 'Voter No')}</th>
                  <th className="px-3 py-2.5 font-semibold">{t('পিতা / স্বামী', 'Father / Husband')}</th>
                  <th className="px-3 py-2.5 font-semibold">{t('জেলা / উপজেলা / ইউনিয়ন', 'District / Upazila / Union')}</th>
                  <th className="px-3 py-2.5 font-semibold">{t('ওয়ার্ড / কেন্দ্র', 'Ward / Center')}</th>
                  <th className="px-3 py-2.5 font-semibold">{t('ঠিকানা', 'Address')}</th>
                  <th className="px-3 py-2.5 font-semibold text-right">{t('স্লিপ', 'Slip')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {pageRows.map(({ v, originalIndex }) => {
                  const geoLabel = [v.district, v.upazila, v.union || v.area].filter(Boolean).join(', ');
                  return (
                    <tr key={v.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-3 py-2 tabular-nums font-medium">{v.sl}</td>
                      <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100">{v.name}</td>
                      <td className="px-3 py-2 font-mono-tabular">{v.no}</td>
                      <td className="px-3 py-2">{v.father}</td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                        {geoLabel || '—'}
                      </td>
                      <td className="px-3 py-2">
                        <div className="tabular-nums font-semibold">{v.ward ? `ওয়ার্ড ${v.ward}` : ''}</div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[160px]">{v.center || ''}</div>
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-400 max-w-[200px] truncate">
                        {v.addr}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          onClick={() => onPreviewSlip(originalIndex)}
                          className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-emerald-50 hover:border-emerald-600 text-[11px] font-semibold whitespace-nowrap"
                        >
                          {t('স্লিপ দেখুন', 'Preview')}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="text-slate-500 tabular-nums">
              {t(`পৃষ্ঠা ${safePage} / ${totalPages}`, `Page ${safePage} / ${totalPages}`)}
            </span>
            <div className="flex gap-1.5">
              <button
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                {t('আগে', 'Prev')}
              </button>
              <button
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                {t('পরে', 'Next')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
