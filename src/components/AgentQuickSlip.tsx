import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import {
  Check,
  Database,
  Download,
  FileText,
  MapPin,
  Palette,
  Printer,
  Receipt,
  Search,
  Share2,
  SlidersHorizontal,
  Smartphone,
  X,
} from 'lucide-react';
import {
  BD_DISTRICTS,
  matchVoterToGeoFilter,
  STANDARD_WARDS,
} from '../data/bangladeshGeo';
import { CampaignState, DistrictSummary, Language, Voter } from '../types/voter';
import { fetchPublishedDistricts, searchServerVoters } from '../utils/apiClient';
import { normalizeSearch } from '../utils/voterParser';
import { PosThermalSlip } from './PosThermalSlip';
import { SlipRenderer } from './SlipRenderer';

interface AgentQuickSlipProps {
  campaign: CampaignState;
  localVoters: Voter[];
  lang: Language;
  onOpenDesignStudio: () => void;
  onUpdateCenter: (center: string) => void;
  onPrintPos: (voter: Voter, widthMm: 58 | 80) => void;
  onPrintA4Single: (voter: Voter) => void;
}

export const AgentQuickSlip: React.FC<AgentQuickSlipProps> = ({
  campaign,
  localVoters,
  lang,
  onOpenDesignStudio,
  onUpdateCenter,
  onPrintPos,
  onPrintA4Single,
}) => {
  const [sourceMode, setSourceMode] = useState<'cloud' | 'local'>('cloud');
  const [districts, setDistricts] = useState<DistrictSummary[]>([]);
  const [cloudTotal, setCloudTotal] = useState(0);
  const [loadingDistricts, setLoadingDistricts] = useState(true);

  const [selectedDistrict, setSelectedDistrict] = useState<string>('');
  const [selectedUpazila, setSelectedUpazila] = useState<string>('');
  const [selectedUnion, setSelectedUnion] = useState<string>('');
  const [selectedWard, setSelectedWard] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showFilters, setShowFilters] = useState<boolean>(false);

  const [cloudResults, setCloudResults] = useState<Voter[]>([]);
  const [cloudMatchTotal, setCloudMatchTotal] = useState<number>(0);
  const [searching, setSearching] = useState<boolean>(false);

  const [selectedVoter, setSelectedVoter] = useState<Voter | null>(null);
  const [slipPreviewMode, setSlipPreviewMode] = useState<'card' | 'pos'>('card');
  const [posWidth, setPosWidth] = useState<58 | 80>(58);
  const [savingImage, setSavingImage] = useState(false);
  const [actionToast, setActionToast] = useState('');
  const [centerDraft, setCenterDraft] = useState(campaign.center || '');

  const slipExportRef = useRef<HTMLDivElement>(null);
  const t = (bn: string, en: string) => (lang === 'bn' ? bn : en);

  useEffect(() => {
    setCenterDraft(campaign.center || '');
  }, [campaign.center]);

  // Load published districts from backend
  useEffect(() => {
    let mounted = true;
    setLoadingDistricts(true);
    fetchPublishedDistricts()
      .then((res) => {
        if (!mounted) return;
        setDistricts(res.districts);
        setCloudTotal(res.totalVoters);
        if (res.totalVoters === 0 && localVoters.length > 0) {
          setSourceMode('local');
        } else if (res.districts.length === 1 && !selectedDistrict) {
          setSelectedDistrict(res.districts[0].district);
        }
      })
      .catch(() => {
        if (mounted && localVoters.length > 0) {
          setSourceMode('local');
        }
      })
      .finally(() => {
        if (mounted) setLoadingDistricts(false);
      });
    return () => {
      mounted = false;
    };
  }, [localVoters.length]);

  // Server search with debounce when in cloud mode
  useEffect(() => {
    if (sourceMode !== 'cloud') return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setSearching(true);
      searchServerVoters({
        q: searchQuery.trim(),
        district: selectedDistrict,
        upazila: selectedUpazila,
        union: selectedUnion.trim(),
        ward: selectedWard,
        limit: 50,
        offset: 0,
      })
        .then((res) => {
          if (cancelled) return;
          setCloudResults(res.voters);
          setCloudMatchTotal(res.total);
        })
        .catch(() => {
          if (!cancelled) {
            setCloudResults([]);
            setCloudMatchTotal(0);
          }
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [sourceMode, searchQuery, selectedDistrict, selectedUpazila, selectedUnion, selectedWard]);

  const districtConfig = useMemo(
    () => BD_DISTRICTS.find((d) => d.bn === selectedDistrict || d.en === selectedDistrict),
    [selectedDistrict]
  );

  const availableUpazilas = useMemo(() => {
    const publishedMatch = districts.find((d) => d.district === selectedDistrict);
    if (publishedMatch && publishedMatch.upazilas.length > 0) {
      return publishedMatch.upazilas;
    }
    return districtConfig?.upazilas || [];
  }, [districts, selectedDistrict, districtConfig]);

  const localResults = useMemo(() => {
    if (sourceMode !== 'local') return [];
    const q = normalizeSearch(searchQuery);
    const matches: Voter[] = [];
    for (let i = 0; i < localVoters.length && matches.length < 60; i++) {
      const v = localVoters[i];
      if (
        selectedDistrict ||
        selectedUpazila ||
        selectedUnion.trim() ||
        selectedWard
      ) {
        if (
          !matchVoterToGeoFilter(v, {
            districtId: districtConfig?.id,
            upazila: selectedUpazila || undefined,
            union: selectedUnion || undefined,
            ward: selectedWard || undefined,
          })
        ) {
          continue;
        }
      }
      if (q) {
        const hay = normalizeSearch(
          `${v.sl} ${v.name} ${v.no} ${v.father} ${v.mother} ${v.addr} ${v.center || ''}`
        );
        if (!hay.includes(q)) continue;
      }
      matches.push(v);
    }
    return matches;
  }, [
    sourceMode,
    localVoters,
    searchQuery,
    selectedDistrict,
    districtConfig,
    selectedUpazila,
    selectedUnion,
    selectedWard,
  ]);

  const displayedVoters = sourceMode === 'cloud' ? cloudResults : localResults;
  const totalCountDisplay =
    sourceMode === 'cloud' ? cloudMatchTotal : localResults.length;

  const handleSaveSlipImage = async (shareAfter = false) => {
    if (!slipExportRef.current || !selectedVoter) return;
    setSavingImage(true);
    setActionToast('');
    try {
      const dataUrl = await toPng(slipExportRef.current, {
        pixelRatio: 3,
        backgroundColor: '#ffffff',
        cacheBust: true,
      });
      const fileName = `slip-${selectedVoter.sl || selectedVoter.no || 'voter'}.png`;

      if (shareAfter && typeof navigator !== 'undefined' && 'share' in navigator) {
        const blob = await (await fetch(dataUrl)).blob();
        const file = new File([blob], fileName, { type: 'image/png' });
        const nav = navigator as Navigator & {
          canShare?: (data: ShareData) => boolean;
        };
        if (!nav.canShare || nav.canShare({ files: [file] })) {
          await navigator.share({
            title: `${selectedVoter.name} - ভোটার স্লিপ`,
            text: `${campaign.txt.name} (${campaign.txt.pos}) — ভোটার নং: ${selectedVoter.no}`,
            files: [file],
          });
          setActionToast(t('✔ শেয়ার সম্পন্ন হয়েছে।', '✔ Shared successfully.'));
          return;
        }
      }

      const link = document.createElement('a');
      link.download = fileName;
      link.href = dataUrl;
      link.click();
      setActionToast(t('✔ স্লিপের ছবি ফোনে সেভ হয়েছে।', '✔ Slip image saved to device.'));
    } catch {
      setActionToast(t('ছবি সেভ করা যায়নি, প্রিন্ট বাটন ব্যবহার করুন।', 'Could not export image.'));
    } finally {
      setSavingImage(false);
    }
  };

  return (
    <div className="space-y-3.5 max-w-4xl mx-auto">
      {/* Compact Candidate Branding Bar (Always shows active branding applied to slips) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {campaign.img.photo ? (
            <img
              src={campaign.img.photo}
              alt={campaign.txt.name}
              className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 grid place-items-center shrink-0">
              <Smartphone className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
            </div>
          )}
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate">
              {campaign.txt.name}
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              {campaign.txt.pos} · {campaign.txt.slogan}
            </div>
          </div>
          {campaign.img.symbol && (
            <img
              src={campaign.img.symbol}
              alt={campaign.symbolName}
              className="w-8 h-8 object-contain shrink-0 ml-1"
            />
          )}
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="flex-1 sm:w-48 flex items-center gap-1">
            <input
              type="text"
              value={centerDraft}
              onChange={(e) => setCenterDraft(e.target.value)}
              onBlur={() => {
                if (centerDraft.trim() !== campaign.center) {
                  onUpdateCenter(centerDraft.trim());
                }
              }}
              placeholder={t('ভোট কেন্দ্রের নাম (ঐচ্ছিক)', 'Voting center (optional)')}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
            {centerDraft.trim() !== campaign.center && (
              <button
                onClick={() => onUpdateCenter(centerDraft.trim())}
                className="p-1.5 rounded-lg bg-emerald-700 text-white shrink-0"
                title={t('কেন্দ্র সেভ করুন', 'Save center')}
              >
                <Check className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            onClick={onOpenDesignStudio}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold shrink-0"
          >
            <Palette className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            <span className="hidden xs:inline">{t('ব্র্যান্ডিং / ডিজাইন', 'Branding')}</span>
            <span className="xs:hidden">{t('ডিজাইন', 'Edit')}</span>
          </button>
        </div>
      </div>

      {/* Mobile-First Search & Published District Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
            <Search className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            {t('ভোটারের নাম / ভোটার নং দিয়ে দ্রুত স্লিপ খুঁজুন', 'Fast Voter Slip Search (Mobile & POS)')}
          </div>

          <div className="grid grid-cols-2 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-[11px]">
            <button
              onClick={() => setSourceMode('cloud')}
              className={`px-2.5 py-1 rounded-md font-bold flex items-center gap-1 ${
                sourceMode === 'cloud'
                  ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Database className="w-3 h-3" />
              {t(`পাবলিশড (${cloudTotal})`, `Server (${cloudTotal})`)}
            </button>
            <button
              onClick={() => setSourceMode('local')}
              className={`px-2.5 py-1 rounded-md font-bold flex items-center gap-1 ${
                sourceMode === 'local'
                  ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <FileText className="w-3 h-3" />
              {t(`ডিভাইস (${localVoters.length})`, `Local (${localVoters.length})`)}
            </button>
          </div>
        </div>

        {/* Published District Quick Chips */}
        {sourceMode === 'cloud' && districts.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              onClick={() => {
                setSelectedDistrict('');
                setSelectedUpazila('');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap border transition-colors ${
                !selectedDistrict
                  ? 'bg-emerald-700 border-emerald-700 text-white'
                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              {t(`সকল জেলা (${cloudTotal})`, `All Districts (${cloudTotal})`)}
            </button>
            {districts.map((d) => (
              <button
                key={d.district}
                onClick={() => {
                  setSelectedDistrict(d.district);
                  setSelectedUpazila('');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap border transition-colors flex items-center gap-1.5 ${
                  selectedDistrict === d.district
                    ? 'bg-emerald-700 border-emerald-700 text-white'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                <MapPin className="w-3 h-3" />
                {d.district} ({d.voterCount})
              </button>
            ))}
          </div>
        )}

        {/* Search Box + Filter Toggle */}
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t(
                'ভোটারের নাম, ভোটার নং, পিতার নাম বা ক্রমিক লিখুন...',
                'Type voter name, NID/voter no, father, or serial...'
              )}
              className="w-full pl-10 pr-3 py-3 text-sm rounded-xl border-2 border-slate-200 dark:border-slate-700 focus:border-emerald-600 focus:outline-hidden bg-white dark:bg-slate-950 font-medium"
            />
          </div>
          <button
            onClick={() => setShowFilters((s) => !s)}
            className={`px-3.5 rounded-xl border flex items-center gap-1.5 text-xs font-bold shrink-0 ${
              showFilters || selectedUpazila || selectedWard || selectedUnion
                ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span className="hidden sm:inline">{t('উপজেলা / ওয়ার্ড', 'Filter')}</span>
          </button>
        </div>

        {/* Collapsible Upazila / Union / Ward Filters */}
        {showFilters && (
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <select
              value={selectedDistrict}
              onChange={(e) => {
                setSelectedDistrict(e.target.value);
                setSelectedUpazila('');
              }}
              className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">{t('-- সকল জেলা (৬৪টি) --', '-- All Districts --')}</option>
              {BD_DISTRICTS.map((d) => (
                <option key={d.id} value={d.bn}>
                  {d.bn} ({d.en})
                </option>
              ))}
            </select>

            <select
              value={selectedUpazila}
              onChange={(e) => setSelectedUpazila(e.target.value)}
              disabled={!selectedDistrict}
              className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-50"
            >
              <option value="">{t('-- সকল উপজেলা --', '-- All Upazilas --')}</option>
              {availableUpazilas.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>

            <input
              type="text"
              value={selectedUnion}
              onChange={(e) => setSelectedUnion(e.target.value)}
              placeholder={t('ইউনিয়ন / গ্রাম', 'Union / Area')}
              className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />

            <select
              value={selectedWard}
              onChange={(e) => setSelectedWard(e.target.value)}
              className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">{t('-- সকল ওয়ার্ড --', '-- All Wards --')}</option>
              {STANDARD_WARDS.map((w) => (
                <option key={w} value={w}>
                  {t(`ওয়ার্ড ${w}`, `Ward ${w}`)}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Results Header */}
      <div className="flex items-center justify-between px-1 text-xs text-slate-600 dark:text-slate-400">
        <span className="font-semibold tabular-nums">
          {searching
            ? t('খোঁজা হচ্ছে...', 'Searching...')
            : t(`ফলাফল: ${totalCountDisplay} জন ভোটার`, `Found: ${totalCountDisplay} voters`)}
        </span>
        {totalCountDisplay > displayedVoters.length && (
          <span>{t(`প্রথম ${displayedVoters.length}টি দেখানো হচ্ছে`, `Showing first ${displayedVoters.length}`)}</span>
        )}
      </div>

      {/* Mobile-Friendly Voter Cards List */}
      {loadingDistricts && sourceMode === 'cloud' && displayedVoters.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-xs text-slate-500">
          {t('জেলাভিত্তিক ভোটার ডাটা লোড হচ্ছে...', 'Loading published district data...')}
        </div>
      ) : displayedVoters.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-2">
          <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
            {sourceMode === 'cloud' && cloudTotal === 0
              ? t('সার্ভারে এখনো কোনো জেলার ভোটার তালিকা পাবলিশ করা হয়নি', 'No published district voter data yet')
              : t('কোনো ভোটার পাওয়া যায়নি', 'No matching voters found')}
          </div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {sourceMode === 'cloud' && cloudTotal === 0
              ? t(
                  'অ্যাডমিন জেলা অনুযায়ী PDF আপলোড করলে এখানে সাথে সাথে সব ভোটার সার্চ করা যাবে, অথবা "ডিভাইস" ট্যাবে আপনার নিজস্ব PDF আপলোড করে ব্যবহার করুন।',
                  'Once an Admin publishes district PDFs they appear here immediately for search, or switch to Local tab to import your own PDF.'
                )
              : t('অন্য নাম, ভোটার নং বা ওয়ার্ড দিয়ে চেষ্টা করুন।', 'Try another name, voter number, or ward filter.')}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {displayedVoters.map((voter) => {
            const locText = [voter.district, voter.upazila, voter.union || voter.area]
              .filter(Boolean)
              .join(', ');
            return (
              <div
                key={voter.id}
                onClick={() => setSelectedVoter(voter)}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-600 rounded-xl p-3.5 cursor-pointer transition-colors flex flex-col justify-between gap-2.5 shadow-2xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      {voter.sl && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-extrabold tabular-nums text-slate-700 dark:text-slate-300">
                          #{voter.sl}
                        </span>
                      )}
                      <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                        {voter.name}
                      </h4>
                    </div>
                    <div className="text-xs font-mono-tabular font-bold text-emerald-800 dark:text-emerald-400">
                      {t('ভোটার নং:', 'ID:')} {voter.no}
                    </div>
                  </div>

                  {voter.ward && (
                    <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold shrink-0">
                      {t(`ওয়ার্ড ${voter.ward}`, `Ward ${voter.ward}`)}
                    </span>
                  )}
                </div>

                <div className="text-xs text-slate-600 dark:text-slate-400 space-y-0.5">
                  {voter.father && (
                    <div className="truncate">
                      <span className="font-semibold">{t('পিতা/স্বামী:', 'Father:')}</span> {voter.father}
                    </div>
                  )}
                  {(voter.center || campaign.center) && (
                    <div className="truncate text-slate-700 dark:text-slate-300">
                      <span className="font-semibold">{t('কেন্দ্র:', 'Center:')}</span>{' '}
                      {voter.center || campaign.center}
                    </div>
                  )}
                  {locText && <div className="text-[11px] text-slate-500 truncate">{locText}</div>}
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400 truncate">
                    {voter.addr || t('ঠিকানা উল্লেখ নেই', 'No address')}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedVoter(voter);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shrink-0"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    {t('স্লিপ ও প্রিন্ট', 'Slip & Print')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Selected Voter Instant Slip Action Modal (Save PNG / Share / POS 58mm-80mm / A4 Print) */}
      {selectedVoter && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-xl max-h-[94vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                  {selectedVoter.name}
                </h3>
                <p className="text-[11px] font-mono-tabular text-slate-500">
                  {t('ভোটার নং:', 'ID:')} {selectedVoter.no}
                </p>
              </div>
              <button
                onClick={() => {
                  setSelectedVoter(null);
                  setActionToast('');
                }}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Preview Switch: Standard Slip vs POS Thermal Receipt */}
            <div className="px-4 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="grid grid-cols-2 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-lg text-xs">
                <button
                  onClick={() => setSlipPreviewMode('card')}
                  className={`px-3 py-1 rounded-md font-bold ${
                    slipPreviewMode === 'card'
                      ? 'bg-white dark:bg-slate-950 text-emerald-800 dark:text-emerald-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t('কার্ড স্লিপ প্রিভিউ', 'Card Slip')}
                </button>
                <button
                  onClick={() => setSlipPreviewMode('pos')}
                  className={`px-3 py-1 rounded-md font-bold flex items-center gap-1 ${
                    slipPreviewMode === 'pos'
                      ? 'bg-white dark:bg-slate-950 text-emerald-800 dark:text-emerald-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Receipt className="w-3.5 h-3.5" />
                  {t('POS থার্মাল প্রিভিউ', 'POS Thermal')}
                </button>
              </div>

              <div className="flex items-center gap-1 text-xs">
                <button
                  onClick={() => setPosWidth(58)}
                  className={`px-2 py-1 rounded font-bold border ${
                    posWidth === 58
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  58mm
                </button>
                <button
                  onClick={() => setPosWidth(80)}
                  className={`px-2 py-1 rounded font-bold border ${
                    posWidth === 80
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  80mm
                </button>
              </div>
            </div>

            {/* Live Slip Preview Stage */}
            <div className="flex-1 overflow-y-auto p-4 bg-[#ECEEF2] dark:bg-slate-950 flex flex-col items-center justify-center">
              <div
                ref={slipExportRef}
                className="bg-white shadow-lg border border-slate-200 overflow-hidden"
                style={
                  slipPreviewMode === 'card'
                    ? {
                        width: '100%',
                        maxWidth: campaign.ar >= 1 ? '440px' : '320px',
                        aspectRatio: `${campaign.ar}`,
                      }
                    : undefined
                }
              >
                {slipPreviewMode === 'card' ? (
                  <div className="w-full h-full">
                    <SlipRenderer
                      campaign={campaign}
                      voter={selectedVoter}
                      unitValue={
                        campaign.ar >= 1
                          ? 'min(4.4px, 0.92vw)'
                          : 'min(3.2px, 0.72vw)'
                      }
                      widthStyle="100%"
                      heightStyle="100%"
                      editable={false}
                      showSlipBorder={true}
                    />
                  </div>
                ) : (
                  <div className="p-2 bg-white">
                    <PosThermalSlip
                      campaign={campaign}
                      voter={selectedVoter}
                      widthMm={posWidth}
                    />
                  </div>
                )}
              </div>

              {actionToast && (
                <div className="mt-3 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                  {actionToast}
                </div>
              )}
            </div>

            {/* Mobile Action Bar (POS Print, Save PNG, Share, A4 Print) */}
            <div className="p-3.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                onClick={() => onPrintPos(selectedVoter, posWidth)}
                className="col-span-2 sm:col-span-1 flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-bold"
              >
                <Receipt className="w-4 h-4" />
                {t(`POS প্রিন্ট (${posWidth}mm)`, `POS Print (${posWidth}mm)`)}
              </button>

              <button
                onClick={() => handleSaveSlipImage(false)}
                disabled={savingImage}
                className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold"
              >
                <Download className="w-4 h-4" />
                {savingImage ? t('সেভ হচ্ছে...', 'Saving...') : t('ছবি সেভ (PNG)', 'Save PNG')}
              </button>

              <button
                onClick={() => handleSaveSlipImage(true)}
                disabled={savingImage}
                className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold"
              >
                <Share2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                {t('শেয়ার করুন', 'Share')}
              </button>

              <button
                onClick={() => onPrintA4Single(selectedVoter)}
                className="col-span-2 sm:col-span-1 flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold"
              >
                <Printer className="w-4 h-4" />
                {t('A4 / PDF প্রিন্ট', 'A4 / PDF')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
