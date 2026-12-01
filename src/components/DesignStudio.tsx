import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Download,
  FileSpreadsheet,
  FileText,
  Grid,
  Image as ImageIcon,
  Layers,
  Move,
  Palette,
  Printer,
  QrCode,
  Redo2,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Type,
  Undo2,
  Upload,
  Users,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  BUILT_IN_SYMBOLS,
  DEFAULT_BOXES,
  ELECTION_PRESETS,
  ELEMENT_LABELS,
  TEMPLATES,
  THUMB_COLORS,
} from '../data/templates';
import {
  CampaignState,
  ElectionType,
  ElementBox,
  FrameStyle,
  InfoStyle,
  Language,
  LayoutPlacementPrefs,
  NameStyle,
  Orientation,
  PhotoShape,
  PhotoSideOption,
  SlipElementKey,
  SlipTexts,
  SymbolPosOption,
  TextAlignOption,
  VerticalPosOption,
  Voter,
} from '../types/voter';
import {
  composeBanglaSlipLayout,
  inferPlacementFromCampaign,
  moveBoxByDirection,
} from '../utils/layoutComposer';
import {
  generateDemoVoters,
  normalizeSearch,
  parseVoterPdfStream,
  parseVoterText,
  PdfParseResult,
  PdfStreamProgress,
  sanitizeCampaignDefault,
} from '../utils/voterParser';
import { runAutoAiPdfRepair } from '../utils/aiVoterRepair';
import { SAMPLE_VOTER, SlipRenderer } from './SlipRenderer';

interface DesignStudioProps {
  campaign: CampaignState;
  voters: Voter[];
  lang: Language;
  activeIndex: number;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onChangeCampaign: (updater: (prev: CampaignState) => CampaignState, commitHistory?: boolean) => void;
  onCommitHistory: () => void;
  onSelectTemplate: (tplId: number) => void;
  onResetTemplate: () => void;
  onSaveCampaign: () => void;
  onAddVoters: (newVoters: Voter[], meta?: { center?: string; area?: string; ward?: string }) => void;
  onSetActiveIndex: (idx: number) => void;
  onOpenVotersView: () => void;
  onOpenPrintModal: () => void;
  onOpenSpreadsheetImport: (file: File) => void;
}

type StudioTab = 'templates' | 'text' | 'design' | 'voters' | 'page';

export const DesignStudio: React.FC<DesignStudioProps> = ({
  campaign,
  voters,
  lang,
  activeIndex,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onChangeCampaign,
  onCommitHistory,
  onSelectTemplate,
  onResetTemplate,
  onSaveCampaign,
  onAddVoters,
  onSetActiveIndex,
  onOpenVotersView,
  onOpenPrintModal,
  onOpenSpreadsheetImport,
}) => {
  const [tab, setTab] = useState<StudioTab>('templates');
  const [selectedKey, setSelectedKey] = useState<SlipElementKey | null>(null);
  const [manualDrag, setManualDrag] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [saveToast, setSaveToast] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [uploadStatus, setUploadStatus] = useState('');
  const [pdfProgress, setPdfProgress] = useState<PdfStreamProgress | null>(null);
  const [pdfSummary, setPdfSummary] = useState<PdfParseResult | null>(null);
  const [aiWorking, setAiWorking] = useState(false);
  const pdfAbortRef = useRef<AbortController | null>(null);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [showSymbolPicker, setShowSymbolPicker] = useState(false);

  const exportRef = useRef<HTMLDivElement>(null);
  const stageContainerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState<number>(640);

  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => setContainerWidth(el.clientWidth || 640);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const currentVoter = voters[activeIndex] || SAMPLE_VOTER;
  const isBw = campaign.bwMode ?? true;
  const currentPlacement = useMemo(() => inferPlacementFromCampaign(campaign), [campaign]);
  const totalTemplatesCount = Object.keys(TEMPLATES).length;
  const baseWidth = campaign.ar >= 1 ? 560 : Math.round(600 * campaign.ar);
  const rawStageWidth = Math.round(baseWidth * zoom);
  const stageWidth = Math.min(rawStageWidth, Math.max(260, containerWidth - 24));
  const stageHeight = Math.round(stageWidth / campaign.ar);

  const t = (bn: string, en: string) => (lang === 'bn' ? bn : en);

  const searchResults = useMemo(() => {
    const q = normalizeSearch(searchQuery);
    if (!q || voters.length === 0) return [];
    const hits: { idx: number; voter: Voter }[] = [];
    for (let i = 0; i < voters.length && hits.length < 35; i++) {
      const v = voters[i];
      const hay = normalizeSearch(`${v.sl} ${v.name} ${v.no} ${v.father} ${v.mother} ${v.addr}`);
      if (hay.includes(q)) hits.push({ idx: i, voter: v });
    }
    return hits;
  }, [searchQuery, voters]);

  const handleImageFile = (field: 'photo' | 'symbol' | 'name', file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      onChangeCampaign(
        (prev) => ({
          ...prev,
          img: { ...prev.img, [field]: res },
        }),
        true
      );
    };
    reader.readAsDataURL(file);
  };

  const handlePdfUpload = async (file: File | undefined, gender: 'male' | 'female') => {
    if (!file) return;
    pdfAbortRef.current?.abort();
    const ctrl = new AbortController();
    pdfAbortRef.current = ctrl;
    const label = gender === 'male' ? 'পুরুষ তালিকা' : 'মহিলা তালিকা';
    setUploadStatus(`${label} প্রসেস হচ্ছে...`);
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
          onStage: (msg) => setUploadStatus(msg),
        });
        setAiWorking(false);
        finalRes = aiSummary.result;
        if (aiSummary.aiError) {
          aiNote = ` (AI নোট: ${aiSummary.aiError})`;
        } else if (aiSummary.aiApplied) {
          const parts: string[] = [];
          if (aiSummary.rowsUpdated > 0) parts.push(`${aiSummary.rowsUpdated}টি সংশোধন`);
          if (aiSummary.votersRecovered > 0) parts.push(`${aiSummary.votersRecovered} জন উদ্ধার`);
          aiNote = parts.length > 0 ? ` (AI: ${parts.join(', ')})` : ' (AI যাচাইকৃত)';
        }
      }

      setPdfProgress(null);
      setPdfSummary(finalRes);
      if (finalRes.voters.length === 0) {
        setUploadStatus(
          finalRes.cancelled
            ? `${label} বাতিল করা হয়েছে।`
            : `${label} (${finalRes.pages} পৃষ্ঠা): কোনো ভোটার তথ্য শনাক্ত হয়নি। লেখা Paste বা Excel আপলোড ব্যবহার করুন।`
        );
        return;
      }
      onAddVoters(finalRes.voters, {
        center: finalRes.detectedMeta.center,
        area: finalRes.detectedMeta.area,
        ward: finalRes.detectedMeta.ward,
      });
      onSetActiveIndex(0);
      setUploadStatus(
        finalRes.cancelled
          ? `${label} আংশিক: ${finalRes.voters.length} জন ভোটার যুক্ত হয়েছে।`
          : `✔ ${label} (${finalRes.pages} পৃষ্ঠা): ${finalRes.voters.length} জন ভোটার পঠিত হয়েছে${aiNote}।`
      );
    } catch (err) {
      setAiWorking(false);
      setPdfProgress(null);
      setUploadStatus(`PDF পড়তে সমস্যা: ${(err as Error).message}`);
    }
  };

  const handleDownloadPng = async () => {
    if (!exportRef.current) return;
    setIsExportingPng(true);
    try {
      let dataUrl: string;
      try {
        dataUrl = await toPng(exportRef.current, {
          pixelRatio: 3,
          backgroundColor: '#ffffff',
        });
      } catch {
        dataUrl = await toPng(exportRef.current, {
          pixelRatio: 3,
          backgroundColor: '#ffffff',
          skipFonts: true,
        });
      }
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `voter-slip-${currentVoter.sl || 'sample'}-${currentVoter.no || 'preview'}.png`;
      a.click();
    } catch (err) {
      setUploadStatus(`PNG ডাউনলোড ত্রুটি: ${(err as Error).message}`);
    } finally {
      setIsExportingPng(false);
    }
  };

  const applyPlacementPatch = (patch: Partial<LayoutPlacementPrefs>) => {
    onChangeCampaign((prev) => {
      const basePrefs = inferPlacementFromCampaign(prev);
      const nextPrefs: LayoutPlacementPrefs = { ...basePrefs, ...patch };
      const composed = composeBanglaSlipLayout(prev, nextPrefs);
      return {
        ...prev,
        placement: nextPrefs,
        layout: composed.layout,
        elStyles: composed.elStyles,
        frameStyle: composed.frameStyle,
      };
    }, true);
  };

  const nudgeSelected = (dir: 'left' | 'right' | 'up' | 'down' | 'center-x' | 'full-w') => {
    if (!selectedKey) return;
    onChangeCampaign((prev) => {
      const curBox = prev.layout[selectedKey];
      if (!curBox) return prev;
      return {
        ...prev,
        layout: {
          ...prev.layout,
          [selectedKey]: moveBoxByDirection(curBox, dir),
        },
      };
    }, true);
  };

  const handleElectionPreset = (type: ElectionType) => {
    const preset = ELECTION_PRESETS[type];
    onChangeCampaign(
      (prev) => ({
        ...prev,
        electionType: type,
        txt: {
          ...prev.txt,
          ...preset.texts,
        },
      }),
      true
    );
  };

  const selectedStyle = selectedKey ? campaign.elStyles[selectedKey] || {} : {};

  return (
    <div className="flex flex-col lg:flex-row gap-4 items-start">
      {/* Left Studio Inspector Panel */}
      <aside className="w-full lg:w-[372px] shrink-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {/* Inspector Tabs */}
        <div className="grid grid-cols-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
          {(
            [
              ['templates', t('টেমপ্লেট', 'Templates')],
              ['text', t('প্রার্থী', 'Candidate')],
              ['design', t('ডিজাইন', 'Design')],
              ['voters', t('ভোটার', 'Voters')],
              ['page', t('পেজ', 'Page')],
            ] as [StudioTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`py-2.5 px-1 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap truncate ${
                tab === id
                  ? 'border-emerald-700 text-emerald-800 dark:border-emerald-400 dark:text-emerald-300 bg-white dark:bg-slate-950'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="p-4 max-h-[calc(100vh-140px)] overflow-y-auto space-y-4">
          {/* TAB 1: TEMPLATES */}
          {tab === 'templates' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  {t(
                    `নির্বাচনী প্রেস টেমপ্লেট (${totalTemplatesCount}টি লেআউট)`,
                    `Election Press Templates (${totalTemplatesCount} Layouts)`
                  )}
                </h3>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  #{campaign.tpl} / {totalTemplatesCount}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {Object.values(TEMPLATES).map((tpl) => {
                  const active = campaign.tpl === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      onClick={() => onSelectTemplate(tpl.id)}
                      className={`text-left p-2 rounded-lg border transition-colors ${
                        active
                          ? 'border-emerald-700 bg-emerald-50/60 dark:border-emerald-400 dark:bg-emerald-950/30'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-950'
                      }`}
                    >
                      <div
                        style={{ aspectRatio: String(tpl.ar) }}
                        className="relative w-full bg-white border border-slate-400 rounded-sm mb-1.5 overflow-hidden"
                      >
                        {(tpl.frameStyle === 'curved-right' || tpl.frameStyle === 'curved-left') && (
                          <div
                            style={{
                              left: tpl.frameStyle === 'curved-right' ? '70%' : '0%',
                              width: '30%',
                            }}
                            className="absolute inset-y-0 bg-slate-200 border-slate-500"
                          />
                        )}
                        {tpl.frameStyle === 'side-spine' && (
                          <div className="absolute left-0 top-0 bottom-0 w-[3%] bg-slate-900" />
                        )}
                        {tpl.frameStyle === 'double' && (
                          <div className="absolute inset-[2px] border border-slate-600 pointer-events-none" />
                        )}
                        {tpl.frameStyle === 'ornate-corners' && (
                          <>
                            <span className="absolute top-[1px] left-[1px] w-2 h-2 border-t-2 border-l-2 border-slate-900" />
                            <span className="absolute top-[1px] right-[1px] w-2 h-2 border-t-2 border-r-2 border-slate-900" />
                            <span className="absolute bottom-[1px] left-[1px] w-2 h-2 border-b-2 border-l-2 border-slate-900" />
                            <span className="absolute bottom-[1px] right-[1px] w-2 h-2 border-b-2 border-r-2 border-slate-900" />
                          </>
                        )}
                        {tpl.frameStyle === 'diagonal-accent' && (
                          <>
                            <span
                              style={{ clipPath: 'polygon(0 0, 100% 0, 0 100%)' }}
                              className="absolute top-0 left-0 w-3.5 h-3.5 bg-slate-900"
                            />
                            <span
                              style={{ clipPath: 'polygon(100% 0, 100% 100%, 0 100%)' }}
                              className="absolute bottom-0 right-0 w-3.5 h-3.5 bg-slate-900"
                            />
                          </>
                        )}
                        {(Object.entries(tpl.L) as [SlipElementKey, ElementBox][]).map(([k, a]) => (
                          <span
                            key={k}
                            style={{
                              left: `${a[0]}%`,
                              top: `${a[1]}%`,
                              width: `${a[2]}%`,
                              height: `${a[3]}%`,
                              backgroundColor: k === 'name' ? '#111827' : THUMB_COLORS[k],
                              borderRadius: k === 'name' && tpl.ns === 'pill' ? '999px' : '1px',
                            }}
                            className="absolute opacity-85"
                          />
                        ))}
                      </div>
                      <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {tpl.id}. {lang === 'bn' ? tpl.name : tpl.nameEn}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  onClick={() => {
                    onSaveCampaign();
                    setSaveToast(true);
                    setTimeout(() => setSaveToast(false), 1800);
                  }}
                  className="flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  {saveToast ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Save className="w-3.5 h-3.5" />}
                  {saveToast ? t('সেভ হয়েছে', 'Saved') : t('প্রোফাইল সেভ', 'Save Profile')}
                </button>
                <button
                  onClick={onResetTemplate}
                  className="flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {t('লেআউট রিসেট', 'Reset Layout')}
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: CANDIDATE & COPY */}
          {tab === 'text' && (
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  {t('নির্বাচনের ধরন (প্রিসেট)', 'Election Type Preset')}
                </label>
                <select
                  value={campaign.electionType}
                  onChange={(e) => handleElectionPreset(e.target.value as ElectionType)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {(Object.keys(ELECTION_PRESETS) as ElectionType[]).map((et) => (
                    <option key={et} value={et}>
                      {lang === 'bn' ? ELECTION_PRESETS[et].label : ELECTION_PRESETS[et].labelEn}
                    </option>
                  ))}
                </select>
              </div>

              {(
                [
                  ['hdr', t('উপরের লেখা', 'Top Header'), 1],
                  ['elec', t('নির্বাচনী প্রচার লাইন', 'Campaign Line'), 2],
                  ['pos', t('পদবী (যেমন: চেয়ারম্যান পদপ্রার্থী)', 'Candidate Position'), 1],
                  ['name', t('প্রার্থীর নাম', 'Candidate Name'), 1],
                  ['slogan', t('ভোটের আবেদন / স্লোগান', 'Vote Appeal / Slogan'), 2],
                  ['foot', t('নিচের ফুটার / নির্বাচনের তারিখ', 'Footer / Election Date'), 1],
                ] as [keyof SlipTexts, string, number][]
              ).map(([field, label, rows]) => (
                <div key={field}>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {label}
                  </label>
                  <textarea
                    rows={rows}
                    value={campaign.txt[field]}
                    onChange={(e) =>
                      onChangeCampaign((prev) => ({
                        ...prev,
                        txt: { ...prev.txt, [field]: e.target.value },
                      }))
                    }
                    onBlur={onCommitHistory}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 resize-none focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
                  />
                </div>
              ))}
              <p className="text-[11px] text-slate-500">
                {t('নতুন লাইনের জন্য Enter চাপুন।', 'Press Enter for multi-line text.')}
              </p>

              {/* Candidate-editable Voting Center, Area & Ward */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('ভোট কেন্দ্রের নাম (প্রার্থীর অপশন)', 'Voting Center Name (Candidate Option)')}
                  </label>
                  <input
                    type="text"
                    placeholder={t('খালি রাখলে স্লিপে খালি থাকবে (তালিকায় থাকলে অটো বসবে)', 'Leave blank or enter center name')}
                    value={campaign.center}
                    onChange={(e) => onChangeCampaign((p) => ({ ...p, center: e.target.value }))}
                    onBlur={onCommitHistory}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <p className="text-[10px] text-slate-500 mt-1 leading-relaxed">
                    {t(
                      'ভোটার তালিকায় কেন্দ্রের নাম থাকলে তা অটোমেটিক বসবে; নতুবা এখানে লিখলে সেটি বসবে এবং খালি রাখলে স্লিপেও খালি থাকবে।',
                      'Auto-filled from voter list if present; otherwise uses this field (stays blank if left empty).'
                    )}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {t('ভোটার এলাকা', 'Voter Area')}
                    </label>
                    <input
                      type="text"
                      placeholder={t('খালি রাখলে খালি থাকবে', 'Area (optional)')}
                      value={campaign.area}
                      onChange={(e) => onChangeCampaign((p) => ({ ...p, area: e.target.value }))}
                      onBlur={onCommitHistory}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {t('ওয়ার্ড নং', 'Ward No')}
                    </label>
                    <input
                      type="text"
                      placeholder={t('যেমন: ০২', 'e.g. 02')}
                      value={campaign.ward}
                      onChange={(e) => onChangeCampaign((p) => ({ ...p, ward: e.target.value }))}
                      onBlur={onCommitHistory}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: DESIGN, DIRECTIONAL LAYOUT & ELEMENTS */}
          {tab === 'design' && (
            <div className="space-y-4">
              {/* Print Ink Mode: Low-Cost B&W vs Color */}
              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    {t('প্রিন্ট কালার মোড', 'Print Color Mode')}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {isBw ? t('কম খরচে প্রেস প্রিন্ট', 'Low-cost B&W ink') : t('রঙিন ডিজিটাল প্রিন্ট', 'Full color')}
                  </span>
                </div>
                <div className="grid grid-cols-2 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-lg text-[11px]">
                  <button
                    onClick={() => onChangeCampaign((p) => ({ ...p, bwMode: true }), true)}
                    className={`py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap ${
                      isBw
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {t('সাদাকালো (লো-কস্ট)', 'Black & White')}
                  </button>
                  <button
                    onClick={() =>
                      onChangeCampaign(
                        (p) => ({
                          ...p,
                          bwMode: false,
                          ac: p.ac === '#111111' ? '#0f766e' : p.ac,
                        }),
                        true
                      )
                    }
                    className={`py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap ${
                      !isBw
                        ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {t('রঙিন (Color)', 'Color Mode')}
                  </button>
                </div>

                {!isBw && (
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      {t('রঙ নির্বাচন করুন', 'Accent Color')}
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={campaign.ac}
                        onChange={(e) => onChangeCampaign((p) => ({ ...p, ac: e.target.value }))}
                        onBlur={onCommitHistory}
                        className="w-8 h-6 p-0 border border-slate-300 dark:border-slate-700 rounded cursor-pointer bg-transparent"
                      />
                      <span className="text-[11px] font-mono-tabular text-slate-600 dark:text-slate-400 uppercase">
                        {campaign.ac}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Directional Position Controls (No Drag Needed) */}
              <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    {t('সহজ পজিশন কন্ট্রোল (বাম / ডান / উপর / নিচ)', 'Quick Position Controls')}
                  </span>
                </div>

                {/* Photo Side */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {t('ছবির অবস্থান', 'Photo Position')}
                  </label>
                  <div className="grid grid-cols-4 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-[11px]">
                    {(
                      [
                        ['left', t('বামে', 'Left')],
                        ['right', t('ডানে', 'Right')],
                        ['top', t('উপরে', 'Top')],
                        ['none', t('লুকান', 'Hide')],
                      ] as [PhotoSideOption, string][]
                    ).map(([v, lbl]) => (
                      <button
                        key={v}
                        onClick={() => applyPlacementPatch({ photoSide: v })}
                        className={`py-1 rounded-md font-medium whitespace-nowrap ${
                          currentPlacement.photoSide === v
                            ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-300 shadow-xs font-bold'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Symbol Position */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {t('মার্কা / প্রতীকের অবস্থান', 'Symbol Position')}
                  </label>
                  <div className="grid grid-cols-5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-[10px]">
                    {(
                      [
                        ['left', t('বামে', 'Left')],
                        ['right', t('ডানে', 'Right')],
                        ['bottom-left', t('নিচ-বাম', 'Bot-L')],
                        ['bottom-right', t('নিচ-ডান', 'Bot-R')],
                        ['none', t('লুকান', 'Hide')],
                      ] as [SymbolPosOption, string][]
                    ).map(([v, lbl]) => (
                      <button
                        key={v}
                        onClick={() => applyPlacementPatch({ symbolPos: v })}
                        className={`py-1 rounded-md font-medium whitespace-nowrap ${
                          currentPlacement.symbolPos === v
                            ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-300 shadow-xs font-bold'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Top Header & Text Alignment */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {t('উপরের লেখা', 'Top Header')}
                    </label>
                    <div className="grid grid-cols-4 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-[10px]">
                      {(
                        [
                          ['left', t('বাম', 'L')],
                          ['center', t('মাঝ', 'C')],
                          ['right', t('ডান', 'R')],
                          ['none', t('না', 'Off')],
                        ] as [LayoutPlacementPrefs['hdrPos'], string][]
                      ).map(([v, lbl]) => (
                        <button
                          key={v}
                          onClick={() => applyPlacementPatch({ hdrPos: v })}
                          className={`py-1 rounded-md font-medium whitespace-nowrap ${
                            currentPlacement.hdrPos === v
                              ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-300 shadow-xs font-bold'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {t('লেখা অ্যালাইন', 'Text Align')}
                    </label>
                    <div className="grid grid-cols-3 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-[10px]">
                      {(
                        [
                          ['left', t('বামে', 'Left')],
                          ['center', t('মাঝে', 'Center')],
                          ['right', t('ডানে', 'Right')],
                        ] as [TextAlignOption, string][]
                      ).map(([v, lbl]) => (
                        <button
                          key={v}
                          onClick={() => applyPlacementPatch({ textAlign: v })}
                          className={`py-1 rounded-md font-medium whitespace-nowrap ${
                            currentPlacement.textAlign === v
                              ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-300 shadow-xs font-bold'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Slogan & Footer Position */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {t('স্লোগান অবস্থান', 'Slogan Position')}
                    </label>
                    <div className="grid grid-cols-3 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-[10px]">
                      {(
                        [
                          ['middle', t('মাঝে', 'Mid')],
                          ['bottom', t('নিচে', 'Bot')],
                          ['none', t('লুকান', 'Hide')],
                        ] as [VerticalPosOption, string][]
                      ).map(([v, lbl]) => (
                        <button
                          key={v}
                          onClick={() => applyPlacementPatch({ sloganPos: v })}
                          className={`py-1 rounded-md font-medium whitespace-nowrap ${
                            currentPlacement.sloganPos === v
                              ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-300 shadow-xs font-bold'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {t('নিচের ফুটার', 'Footer Bar')}
                    </label>
                    <div className="grid grid-cols-2 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-[10px]">
                      {(
                        [
                          ['bottom', t('দেখান', 'Show')],
                          ['none', t('লুকান', 'Hide')],
                        ] as ['bottom' | 'none', string][]
                      ).map(([v, lbl]) => (
                        <button
                          key={v}
                          onClick={() => applyPlacementPatch({ footPos: v })}
                          className={`py-1 rounded-md font-medium whitespace-nowrap ${
                            currentPlacement.footPos === v
                              ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-300 shadow-xs font-bold'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Images Upload */}
              <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {t('প্রার্থীর ছবি', 'Candidate Photo')}
                  </label>
                  <div className="flex items-center gap-2">
                    <label className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      {campaign.img.photo ? t('ছবি পরিবর্তন', 'Change Photo') : t('ছবি আপলোড', 'Upload Photo')}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handleImageFile('photo', e.target.files?.[0])}
                      />
                    </label>
                    {campaign.img.photo && (
                      <button
                        onClick={() =>
                          onChangeCampaign((p) => ({ ...p, img: { ...p.img, photo: undefined } }), true)
                        }
                        className="py-1.5 px-2.5 text-xs text-rose-600 border border-rose-200 dark:border-rose-900 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950"
                      >
                        {t('মুছুন', 'Clear')}
                      </button>
                    )}
                  </div>
                  {campaign.img.photo && (
                    <div className="mt-1.5">
                      <div className="flex justify-between text-[10px] text-slate-500 mb-0.5">
                        <span>{t('ছবির ফোকাল পজিশন (উপর-নিচ)', 'Photo Vertical Focus')}</span>
                        <span className="tabular-nums">{campaign.elStyles.photo?.photoPosY ?? 18}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={campaign.elStyles.photo?.photoPosY ?? 18}
                        onChange={(e) =>
                          onChangeCampaign((p) => ({
                            ...p,
                            elStyles: {
                              ...p.elStyles,
                              photo: { ...p.elStyles.photo, photoPosY: Number(e.target.value) },
                            },
                          }))
                        }
                        className="w-full accent-emerald-700"
                      />
                    </div>
                  )}
                </div>

                {/* Election Symbol */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      {t('মার্কা / নির্বাচনী প্রতীক', 'Election Symbol')}
                    </label>
                    <button
                      onClick={() => setShowSymbolPicker(!showSymbolPicker)}
                      className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline flex items-center gap-1"
                    >
                      <Sparkles className="w-3 h-3" />
                      {showSymbolPicker ? t('বন্ধ করুন', 'Close Gallery') : t('রেডিমেড মার্কা', 'Built-in Symbols')}
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                      <ImageIcon className="w-3.5 h-3.5" />
                      {campaign.img.symbol ? t('মার্কা পরিবর্তন', 'Change Symbol') : t('মার্কা আপলোড', 'Upload Symbol')}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handleImageFile('symbol', e.target.files?.[0])}
                      />
                    </label>
                    {campaign.img.symbol && (
                      <button
                        onClick={() =>
                          onChangeCampaign((p) => ({ ...p, img: { ...p.img, symbol: undefined } }), true)
                        }
                        className="py-1.5 px-2.5 text-xs text-rose-600 border border-rose-200 dark:border-rose-900 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950"
                      >
                        {t('মুছুন', 'Clear')}
                      </button>
                    )}
                  </div>

                  {showSymbolPicker && (
                    <div className="mt-2 p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 grid grid-cols-4 gap-1.5">
                      {BUILT_IN_SYMBOLS.map((sym) => (
                        <button
                          key={sym.id}
                          onClick={() => {
                            onChangeCampaign(
                              (p) => ({
                                ...p,
                                symbolName: sym.name,
                                img: { ...p.img, symbol: sym.svg },
                              }),
                              true
                            );
                            setShowSymbolPicker(false);
                          }}
                          className="flex flex-col items-center p-1.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-600 transition-colors"
                        >
                          <img src={sym.svg} alt={sym.name} className="w-8 h-8 object-contain" />
                          <span className="text-[10px] mt-0.5 text-slate-700 dark:text-slate-300 truncate w-full text-center">
                            {sym.name}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Calligraphic Name Image */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {t('নামের ক্যালিগ্রাফি ইমেজ (ঐচ্ছিক)', 'Name Calligraphy Image (Optional)')}
                  </label>
                  <div className="flex items-center gap-2">
                    <label className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                      <Type className="w-3.5 h-3.5" />
                      {campaign.img.name ? t('ইমেজ পরিবর্তন', 'Change Image') : t('ইমেজ দিন', 'Upload PNG')}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handleImageFile('name', e.target.files?.[0])}
                      />
                    </label>
                    {campaign.img.name && (
                      <button
                        onClick={() =>
                          onChangeCampaign((p) => ({ ...p, img: { ...p.img, name: undefined } }), true)
                        }
                        className="py-1.5 px-2.5 text-xs text-rose-600 border border-rose-200 dark:border-rose-900 rounded-lg"
                      >
                        {t('মুছুন', 'Clear')}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Press Visual Styles */}
              <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {t('ফ্রেম ও ডিজাইন ধরন', 'Frame & Split Style')}
                  </label>
                  <div className="grid grid-cols-4 gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-[10px]">
                    {(
                      [
                        ['standard', t('ক্লাসিক', 'Std')],
                        ['double', t('ডাবল', 'Double')],
                        ['ornate-corners', t('কর্নার', 'Corners')],
                        ['diagonal-accent', t('কৌণিক', 'Diagonal')],
                        ['side-spine', t('সাইড বার', 'Spine')],
                        ['curved-right', t('কার্ভ ডান', 'Curve-R')],
                        ['curved-left', t('কার্ভ বাম', 'Curve-L')],
                        ['bottom-strip', t('বটম বার', 'Strip')],
                      ] as [FrameStyle, string][]
                    ).map(([v, lbl]) => (
                      <button
                        key={v}
                        onClick={() => onChangeCampaign((p) => ({ ...p, frameStyle: v }), true)}
                        className={`py-1 rounded-md font-medium whitespace-nowrap ${
                          (campaign.frameStyle || 'standard') === v
                            ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-300 shadow-xs font-bold'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {t('ছবির আকার', 'Photo Shape')}
                    </label>
                    <div className="grid grid-cols-3 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-[10px]">
                      {(
                        [
                          ['rect', t('চৌকো', 'Box')],
                          ['rounded', t('রাউন্ড', 'Soft')],
                          ['circle', t('গোল', 'Circle')],
                        ] as [PhotoShape, string][]
                      ).map(([v, lbl]) => (
                        <button
                          key={v}
                          onClick={() => onChangeCampaign((p) => ({ ...p, sh: v }), true)}
                          className={`py-1 rounded-md font-medium ${
                            campaign.sh === v
                              ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-300 shadow-xs font-bold'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {t('নামের স্টাইল', 'Name Style')}
                    </label>
                    <div className="grid grid-cols-4 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-[10px]">
                      {(
                        [
                          ['pill', t('পিল', 'Pill')],
                          ['bar', t('বার', 'Bar')],
                          ['plain', t('প্লেইন', 'Plain')],
                          ['gradient', t('গ্রেড', 'Grad')],
                        ] as [NameStyle, string][]
                      ).map(([v, lbl]) => (
                        <button
                          key={v}
                          onClick={() => onChangeCampaign((p) => ({ ...p, ns: v }), true)}
                          className={`py-1 rounded-md font-medium ${
                            campaign.ns === v
                              ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-300 shadow-xs font-bold'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {t('ভোটার তথ্যের কার্ড স্টাইল', 'Voter Info Box Style')}
                  </label>
                  <div className="grid grid-cols-3 gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-[10px]">
                    {(
                      [
                        ['press-box', t('প্রেস বক্স', 'Press Box')],
                        ['rounded-press', t('রাউন্ড কার্ড', 'Rounded')],
                        ['table-press', t('টেবিল বক্স', 'Table Box')],
                        ['lines', t('ক্লাসিক লাইন', 'Lines')],
                        ['rows', t('রো স্ট্রাইপ', 'Rows')],
                        ['compact', t('কম্প্যাক্ট', 'Compact')],
                      ] as [InfoStyle, string][]
                    ).map(([v, lbl]) => (
                      <button
                        key={v}
                        onClick={() => onChangeCampaign((p) => ({ ...p, is: v }), true)}
                        className={`py-1 rounded-md font-medium whitespace-nowrap ${
                          campaign.is === v
                            ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-300 shadow-xs font-bold'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* QR Code Toggle */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <QrCode className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    {t('ডিজিটাল QR কোড দেখান', 'Show Digital QR Code')}
                  </span>
                  <input
                    type="checkbox"
                    checked={campaign.qrEnabled !== false}
                    onChange={(e) => {
                      const enabled = e.target.checked;
                      onChangeCampaign(
                        (p) => ({
                          ...p,
                          qrEnabled: enabled,
                        }),
                        true
                      );
                    }}
                    className="accent-emerald-700 w-4 h-4"
                  />
                </label>

                {campaign.qrEnabled !== false && (
                  <div className="space-y-1.5">
                    <div className="grid grid-cols-2 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-[11px]">
                      <button
                        onClick={() => onChangeCampaign((p) => ({ ...p, qrMode: 'voter' }), true)}
                        className={`py-1 rounded-md font-medium ${
                          campaign.qrMode === 'voter' ? 'bg-white dark:bg-slate-950 shadow-xs' : ''
                        }`}
                      >
                        {t('ভোটার তথ্য QR', 'Voter Info QR')}
                      </button>
                      <button
                        onClick={() => onChangeCampaign((p) => ({ ...p, qrMode: 'custom' }), true)}
                        className={`py-1 rounded-md font-medium ${
                          campaign.qrMode === 'custom' ? 'bg-white dark:bg-slate-950 shadow-xs' : ''
                        }`}
                      >
                        {t('কাস্টম লিংক/URL', 'Custom URL')}
                      </button>
                    </div>
                    {campaign.qrMode === 'custom' && (
                      <input
                        type="text"
                        placeholder="https://facebook.com/..."
                        value={campaign.qrValue}
                        onChange={(e) => onChangeCampaign((p) => ({ ...p, qrValue: e.target.value }))}
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    )}
                  </div>
                )}
              </div>

              {/* Layers Visibility */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-2">
                  <Layers className="w-3.5 h-3.5" />
                  {t('স্লিপের উপাদান (টিক = দেখাবে)', 'Visible Slip Layers')}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(Object.keys(ELEMENT_LABELS) as SlipElementKey[]).map((k) => {
                    const checked =
                      k === 'qr'
                        ? campaign.qrEnabled !== false
                        : Boolean(campaign.layout[k]);
                    return (
                      <label
                        key={k}
                        className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const on = e.target.checked;
                            onChangeCampaign((p) => {
                              const nextLayout = { ...p.layout };
                              if (k === 'qr') {
                                if (!on) delete nextLayout.qr;
                                return {
                                  ...p,
                                  qrEnabled: on,
                                  layout: nextLayout,
                                };
                              }
                              if (on) {
                                nextLayout[k] = DEFAULT_BOXES[k].slice() as ElementBox;
                              } else {
                                delete nextLayout[k];
                              }
                              return {
                                ...p,
                                layout: nextLayout,
                              };
                            }, true);
                            if (!on && selectedKey === k) setSelectedKey(null);
                          }}
                          className="accent-emerald-700"
                        />
                        <span className="truncate">{ELEMENT_LABELS[k][lang]}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Selected Element Inspector + Directional Nudge */}
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    {t('যেকোনো অংশ সরান বা সাইজ ঠিক করুন', 'Adjust Element Size & Position')}
                  </span>
                </div>

                {/* Direct Element Picker */}
                <div className="flex flex-wrap gap-1">
                  {(Object.keys(ELEMENT_LABELS) as SlipElementKey[])
                    .filter((k) => (k === 'qr' ? campaign.qrEnabled : Boolean(campaign.layout[k])))
                    .map((k) => (
                      <button
                        key={k}
                        onClick={() => setSelectedKey(k)}
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition-colors whitespace-nowrap ${
                          selectedKey === k
                            ? 'bg-emerald-700 text-white border-emerald-700'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                        }`}
                      >
                        {ELEMENT_LABELS[k][lang]}
                      </button>
                    ))}
                </div>

                {selectedKey && (
                  <>
                    {/* Directional Nudge Controls */}
                    <div className="grid grid-cols-6 gap-1">
                      <button
                        onClick={() => nudgeSelected('left')}
                        title={t('বামে সরান', 'Move Left')}
                        className="flex items-center justify-center py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 text-[10px] font-semibold"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => nudgeSelected('right')}
                        title={t('ডানে সরান', 'Move Right')}
                        className="flex items-center justify-center py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 text-[10px] font-semibold"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => nudgeSelected('up')}
                        title={t('উপরে সরান', 'Move Up')}
                        className="flex items-center justify-center py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 text-[10px] font-semibold"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => nudgeSelected('down')}
                        title={t('নিচে সরান', 'Move Down')}
                        className="flex items-center justify-center py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 text-[10px] font-semibold"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => nudgeSelected('center-x')}
                        className="py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 text-[10px] font-semibold"
                      >
                        {t('মাঝ', 'Mid')}
                      </button>
                      <button
                        onClick={() => nudgeSelected('full-w')}
                        className="py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 text-[10px] font-semibold"
                      >
                        {t('ফুল', 'Full')}
                      </button>
                    </div>

                    {selectedKey !== 'photo' && selectedKey !== 'symbol' && selectedKey !== 'qr' && (
                      <div>
                        <div className="flex justify-between text-[11px] text-slate-500 mb-1">
                          <span>{t('ফন্ট সাইজ', 'Font Size')}</span>
                          <span className="tabular-nums">{(campaign.fz[selectedKey] || 3).toFixed(1)}u</span>
                        </div>
                        <input
                          type="range"
                          min={1.0}
                          max={14}
                          step={0.1}
                          value={campaign.fz[selectedKey] || 3}
                          onChange={(e) =>
                            onChangeCampaign((p) => ({
                              ...p,
                              fz: { ...p.fz, [selectedKey]: Number(e.target.value) },
                            }))
                          }
                          onMouseUp={onCommitHistory}
                          className="w-full accent-emerald-700"
                        />
                      </div>
                    )}

                    {selectedKey !== 'photo' &&
                      selectedKey !== 'symbol' &&
                      selectedKey !== 'qr' &&
                      selectedKey !== 'info' && (
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-0.5">
                            {(['left', 'center', 'right'] as const).map((al) => {
                              const effectiveAlign =
                                selectedStyle.align ||
                                (selectedKey === 'hdr'
                                  ? currentPlacement.hdrPos !== 'none'
                                    ? currentPlacement.hdrPos
                                    : 'center'
                                  : currentPlacement.textAlign) ||
                                'center';
                              return (
                                <button
                                  key={al}
                                  onClick={() =>
                                    onChangeCampaign(
                                      (p) => ({
                                        ...p,
                                        elStyles: {
                                          ...p.elStyles,
                                          [selectedKey]: { ...p.elStyles[selectedKey], align: al },
                                        },
                                      }),
                                      true
                                    )
                                  }
                                  className={`p-1 rounded ${
                                    effectiveAlign === al
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200'
                                      : 'text-slate-500'
                                  }`}
                                >
                                  {al === 'left' ? (
                                    <AlignLeft className="w-3.5 h-3.5" />
                                  ) : al === 'center' ? (
                                    <AlignCenter className="w-3.5 h-3.5" />
                                  ) : (
                                    <AlignRight className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              );
                            })}
                          </div>

                          <div className="flex items-center gap-1.5 text-[11px]">
                            {!isBw && (
                              <label className="flex items-center gap-1">
                                <span>{t('লেখা', 'Text')}</span>
                                <input
                                  type="color"
                                  value={selectedStyle.textColor || '#111827'}
                                  onChange={(e) =>
                                    onChangeCampaign((p) => ({
                                      ...p,
                                      elStyles: {
                                        ...p.elStyles,
                                        [selectedKey]: {
                                          ...p.elStyles[selectedKey],
                                          textColor: e.target.value,
                                        },
                                      },
                                    }))
                                  }
                                  className="w-6 h-6 border-0 bg-transparent cursor-pointer"
                                />
                              </label>
                            )}
                            <button
                              onClick={() =>
                                onChangeCampaign(
                                  (p) => {
                                    const copy = { ...p.elStyles };
                                    delete copy[selectedKey];
                                    return { ...p, elStyles: copy };
                                  },
                                  true
                                )
                              }
                              className="text-[10px] text-slate-500 hover:text-slate-800 underline"
                            >
                              {t('রিসেট', 'Reset')}
                            </button>
                          </div>
                        </div>
                      )}
                  </>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: QUICK VOTER & CENTER SETUP */}
          {tab === 'voters' && (
            <div className="space-y-3">
              <div className="space-y-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {t('ভোট কেন্দ্র (ডিফল্ট)', 'Default Voting Center')}
                  </label>
                  <input
                    type="text"
                    placeholder={t('যেমন: বড়কান্দা সরকারি প্রাথমিক বিদ্যালয়', 'Center name')}
                    value={campaign.center}
                    onChange={(e) => onChangeCampaign((p) => ({ ...p, center: e.target.value }))}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {t('ভোটার এলাকা', 'Voter Area')}
                    </label>
                    <input
                      type="text"
                      placeholder={t('এলাকার নাম', 'Area')}
                      value={campaign.area}
                      onChange={(e) => onChangeCampaign((p) => ({ ...p, area: e.target.value }))}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {t('ওয়ার্ড নং', 'Ward No')}
                    </label>
                    <input
                      type="text"
                      placeholder="০২"
                      value={campaign.ward}
                      onChange={(e) => onChangeCampaign((p) => ({ ...p, ward: e.target.value }))}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col items-center justify-center p-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-600 cursor-pointer text-center">
                    <FileText className="w-4 h-4 text-emerald-700 dark:text-emerald-400 mb-1" />
                    <span className="text-[11px] font-semibold">{t('পুরুষ তালিকা (PDF)', 'Male PDF')}</span>
                    <input
                      type="file"
                      accept="application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        handlePdfUpload(e.target.files?.[0], 'male');
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <label className="flex flex-col items-center justify-center p-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-600 cursor-pointer text-center">
                    <FileText className="w-4 h-4 text-rose-600 dark:text-rose-400 mb-1" />
                    <span className="text-[11px] font-semibold">{t('মহিলা তালিকা (PDF)', 'Female PDF')}</span>
                    <input
                      type="file"
                      accept="application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        handlePdfUpload(e.target.files?.[0], 'female');
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>

                <label className="flex items-center justify-center gap-2 p-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer text-xs font-semibold">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                  {t('Excel / CSV ফাইল আপলোড (.xlsx, .csv)', 'Upload Excel / CSV')}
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

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {t('PDF না পড়লে ভোটার তালিকা Paste করুন', 'Paste Voter List Text')}
                  </label>
                  <textarea
                    rows={3}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder="১. নাম: মোঃ করিম ভোটার নং: ১৯২৯৫... পিতা: ... মাতা: ... পেশা: ... জন্ম তারিখ: ... ঠিকানা: ..."
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <div className="grid grid-cols-2 gap-2 mt-1.5">
                    <button
                      onClick={() => {
                        const parsed = parseVoterText(pasteText, {
                          center: campaign.center,
                          area: campaign.area,
                          ward: campaign.ward,
                        });
                        if (parsed.length === 0) {
                          setUploadStatus(t('কোনো ভোটার তথ্য শনাক্ত হয়নি।', 'No voters recognized.'));
                          return;
                        }
                        onAddVoters(parsed);
                        setUploadStatus(`✔ Paste থেকে ${parsed.length} জন ভোটার যুক্ত হয়েছে।`);
                        setPasteText('');
                      }}
                      className="py-1.5 px-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      {t('Paste থেকে যোগ', 'Import Pasted')}
                    </button>
                    <button
                      onClick={() => {
                        const demo = generateDemoVoters();
                        onAddVoters(demo, {
                          center: demo[0].center,
                          area: demo[0].area,
                          ward: demo[0].ward,
                        });
                        setUploadStatus(`✔ ডেমো ডাটা থেকে ${demo.length} জন ভোটার লোড হয়েছে।`);
                      }}
                      className="py-1.5 px-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      {t('ডেমো ডাটা (২২ জন)', 'Load 22 Demo')}
                    </button>
                  </div>
                </div>

                <label className="flex items-center gap-2 pt-1 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={campaign.blank}
                    onChange={(e) => onChangeCampaign((p) => ({ ...p, blank: e.target.checked }), true)}
                    className="accent-emerald-700"
                  />
                  {t('ভোটারের তথ্য খালি রাখুন (হাতে লেখার স্লিপ)', 'Blank voter fields (hand-write mode)')}
                </label>

                {pdfProgress && (
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-semibold">
                      <span className="tabular-nums">
                        {t(
                          `পৃষ্ঠা ${pdfProgress.page}/${pdfProgress.totalPages} · পঠিত ${pdfProgress.votersFound} (ভোটার নং ${pdfProgress.voterNumbersDetected})`,
                          `Page ${pdfProgress.page}/${pdfProgress.totalPages} · ${pdfProgress.votersFound} parsed`
                        )}
                      </span>
                      <button
                        onClick={() => pdfAbortRef.current?.abort()}
                        className="text-rose-600 hover:underline"
                      >
                        {t('বাতিল', 'Cancel')}
                      </button>
                    </div>
                    <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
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
                  <div className="p-2.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 space-y-1 text-[11px]">
                    <div className="font-bold text-emerald-900 dark:text-emerald-200">
                      {t('PDF অডিট ও তথ্য সারাংশ', 'PDF Verification Summary')}
                    </div>
                    <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-slate-700 dark:text-slate-300 tabular-nums">
                      <span>{t('মোট পৃষ্ঠা:', 'Pages:')} <b>{pdfSummary.pages}</b></span>
                      <span>
                        {t('পঠিত ভোটার:', 'Parsed:')} <b>{pdfSummary.voters.length}</b>
                      </span>
                      <span>
                        {t('ভোটার নম্বর:', 'Voter IDs:')} <b>{pdfSummary.totalVoterNumbersInPdf}</b>
                      </span>
                      {pdfSummary.statedTotalInPdf && (
                        <span>
                          {t('PDF মোট:', 'Stated Total:')} <b>{pdfSummary.statedTotalInPdf}</b>
                        </span>
                      )}
                    </div>
                    {pdfSummary.detectedMeta.centers.length > 0 && (
                      <div className="text-slate-700 dark:text-slate-300 truncate">
                        <b>{t('কেন্দ্র:', 'Center:')}</b> {pdfSummary.detectedMeta.centers.join(', ')}
                      </div>
                    )}
                    {pdfSummary.detectedMeta.wards.length > 0 && (
                      <div className="text-slate-700 dark:text-slate-300">
                        <b>{t('ওয়ার্ড:', 'Ward:')}</b> {pdfSummary.detectedMeta.wards.join(', ')}
                      </div>
                    )}
                    {pdfSummary.mismatchPages.length > 0 && (
                      <div className="text-amber-700 dark:text-amber-300 font-medium tabular-nums">
                        {t(
                          `পার্থক্য (${pdfSummary.mismatchPages.length} পৃষ্ঠা): ${pdfSummary.mismatchPages
                            .slice(0, 4)
                            .map((m) => `পৃ.${m.page} (${m.parsed}/${m.expected})`)
                            .join(', ')}`,
                          `Mismatches: ${pdfSummary.mismatchPages
                            .slice(0, 4)
                            .map((m) => `P${m.page} (${m.parsed}/${m.expected})`)
                            .join(', ')}`
                        )}
                      </div>
                    )}
                    {pdfSummary.scannedPagesCount > 0 && (
                      <div className="text-amber-700 dark:text-amber-300 font-medium">
                        {t(
                          `নোট: ${pdfSummary.scannedPagesCount}টি পৃষ্ঠায় টেক্সট নেই (স্ক্যান ছবি)।`,
                          `Note: ${pdfSummary.scannedPagesCount} pages are scanned images without text.`
                        )}
                      </div>
                    )}
                    {pdfSummary.sampleUnparsedText && (
                      <details className="pt-1">
                        <summary className="cursor-pointer text-amber-700 dark:text-amber-300 font-semibold">
                          {t('পঠিত না হওয়া পৃষ্ঠার নমুনা দেখুন', 'View unparsed page sample')}
                        </summary>
                        <div className="mt-1 p-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-[10px] break-all">
                          {pdfSummary.sampleUnparsedText}
                        </div>
                      </details>
                    )}
                  </div>
                )}

                {aiWorking && (
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-lg px-2.5 py-1.5">
                    <Sparkles className="w-3.5 h-3.5 shrink-0 animate-pulse text-emerald-600 dark:text-emerald-400" />
                    <span>{uploadStatus || t('AI যাচাই ও সংশোধন চলছে...', 'AI verification running...')}</span>
                  </div>
                )}

                {!aiWorking && uploadStatus && (
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                    {uploadStatus}
                  </p>
                )}

                <button
                  onClick={onOpenVotersView}
                  className="w-full flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 transition-colors"
                >
                  <Users className="w-3.5 h-3.5" />
                  {t(`সম্পূর্ণ ভোটার তালিকা দেখুন (${voters.length} জন)`, `Manage Voter Directory (${voters.length})`)}
                </button>
              </div>
            </div>
          )}

          {/* TAB 5: PAGE & PRINT LAYOUT */}
          {tab === 'page' && (
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  {t('A4 পেজ ওরিয়েন্টেশন', 'A4 Page Orientation')}
                </label>
                <div className="grid grid-cols-2 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
                  {(
                    [
                      ['portrait', 'Portrait (লম্বালম্বি)'],
                      ['landscape', 'Landscape (আড়াআড়ি)'],
                    ] as [Orientation, string][]
                  ).map(([v, lbl]) => (
                    <button
                      key={v}
                      onClick={() =>
                        onChangeCampaign((p) => ({ ...p, print: { ...p.print, ori: v } }), true)
                      }
                      className={`py-1.5 rounded-md font-semibold ${
                        campaign.print.ori === v ? 'bg-white dark:bg-slate-950 shadow-xs text-emerald-700' : ''
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  {t('প্রতি A4 পেজে স্লিপ সংখ্যা', 'Slips Per A4 Page')}
                </label>
                <div className="grid grid-cols-6 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
                  {([2, 4, 6, 8, 10, 12] as const).map((n) => (
                    <button
                      key={n}
                      onClick={() =>
                        onChangeCampaign((p) => ({ ...p, print: { ...p.print, perPage: n } }), true)
                      }
                      className={`py-1.5 rounded-md font-bold tabular-nums ${
                        campaign.print.perPage === n
                          ? 'bg-white dark:bg-slate-950 shadow-xs text-emerald-700'
                          : ''
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  <span>{t('স্লিপের অনুপাত (চওড়া ÷ লম্বা)', 'Slip Aspect Ratio (W ÷ H)')}</span>
                  <span className="tabular-nums">{campaign.ar.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.6}
                  max={2.2}
                  step={0.01}
                  value={campaign.ar}
                  onChange={(e) => onChangeCampaign((p) => ({ ...p, ar: Number(e.target.value) }))}
                  onMouseUp={onCommitHistory}
                  className="w-full accent-emerald-700"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="flex justify-between text-[11px] text-slate-500 mb-1">
                    <span>{t('পেজ মার্জিন (mm)', 'Margin (mm)')}</span>
                    <span className="tabular-nums">{campaign.print.marginMm}</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={15}
                    value={campaign.print.marginMm}
                    onChange={(e) =>
                      onChangeCampaign((p) => ({
                        ...p,
                        print: { ...p.print, marginMm: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-emerald-700"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] text-slate-500 mb-1">
                    <span>{t('স্লিপের ফাঁকা (mm)', 'Gap (mm)')}</span>
                    <span className="tabular-nums">{campaign.print.gapMm}</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    value={campaign.print.gapMm}
                    onChange={(e) =>
                      onChangeCampaign((p) => ({
                        ...p,
                        print: { ...p.print, gapMm: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-emerald-700"
                  />
                </div>
              </div>

              <div className="space-y-1.5 pt-1">
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={campaign.print.cutMarks}
                    onChange={(e) =>
                      onChangeCampaign((p) => ({
                        ...p,
                        print: { ...p.print, cutMarks: e.target.checked },
                      }))
                    }
                    className="accent-emerald-700"
                  />
                  {t('কাটার দাগ / ক্রপ মার্ক দেখান', 'Show Crop / Cut Marks')}
                </label>
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={campaign.print.slipBorder}
                    onChange={(e) =>
                      onChangeCampaign((p) => ({
                        ...p,
                        print: { ...p.print, slipBorder: e.target.checked },
                      }))
                    }
                    className="accent-emerald-700"
                  />
                  {t('স্লিপের চারপাশে বর্ডার দেখান', 'Show Slip Outer Border')}
                </label>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Right Main Canvas & Slip Browser */}
      <div className="flex-1 min-w-0 w-full space-y-4">
        {/* Interactive Canvas Card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {/* Canvas Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-bold text-slate-800 dark:text-slate-100">
                {t('লাইভ প্রেস প্রিভিউ', 'Live Press Preview')}
              </span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-500">
                {manualDrag
                  ? t('টেনে সরান, কোণা টেনে সাইজ করুন', 'Drag to move, corner to resize')
                  : t('ডিজাইন ট্যাব থেকে বাম/ডান/উপর/নিচ সেট করুন', 'Use Design tab controls to place left/right/top/bottom')}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={onUndo}
                disabled={!canUndo}
                title="Undo"
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-35"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={onRedo}
                disabled={!canRedo}
                title="Redo"
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-35"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>

              <button
                onClick={() => onChangeCampaign((p) => ({ ...p, bwMode: !(p.bwMode ?? true) }), true)}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-semibold whitespace-nowrap ${
                  isBw
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-emerald-600 text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300'
                }`}
              >
                <Palette className="w-3 h-3" />
                {isBw ? t('সাদাকালো প্রিন্ট', 'B&W Print') : t('রঙিন', 'Color')}
              </button>

              <button
                onClick={() => setManualDrag((d) => !d)}
                className={`flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-semibold whitespace-nowrap ${
                  manualDrag
                    ? 'border-indigo-600 text-indigo-700 bg-indigo-50 dark:bg-indigo-950/40 dark:text-indigo-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <Move className="w-3 h-3" />
                {t('ম্যানুয়াল ড্র্যাগ', 'Manual Drag')}
              </button>

              {manualDrag && (
                <button
                  onClick={() => setSnapEnabled(!snapEnabled)}
                  title="Snap to Grid"
                  className={`flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-semibold whitespace-nowrap ${
                    snapEnabled
                      ? 'border-emerald-600 text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-500'
                  }`}
                >
                  <Grid className="w-3 h-3" />
                  {t('স্ন্যাপ', 'Snap')}
                </button>
              )}

              <div className="flex items-center border border-slate-200 dark:border-slate-700 rounded-md overflow-hidden">
                <button
                  onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.1).toFixed(2))))}
                  className="p-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 text-[11px] font-mono-tabular">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  onClick={() => setZoom((z) => Math.min(1.4, Number((z + 0.1).toFixed(2))))}
                  className="p-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Stage Area */}
          <div
            ref={stageContainerRef}
            className="stage-checkerboard p-3 sm:p-5 overflow-x-auto flex justify-center"
          >
            <div
              style={{ width: `${stageWidth}px`, height: `${stageHeight}px` }}
              className="shadow-lg shrink-0"
            >
              <SlipRenderer
                campaign={campaign}
                voter={currentVoter}
                unitValue={`${stageWidth / 100}px`}
                editable={manualDrag}
                selectedKey={selectedKey}
                snapEnabled={snapEnabled}
                onSelect={setSelectedKey}
                onUpdateBox={(k, box) =>
                  onChangeCampaign((p) => ({
                    ...p,
                    layout: { ...p.layout, [k]: box },
                  }))
                }
                onCommitLayout={onCommitHistory}
                showSlipBorder={campaign.print.slipBorder}
              />
            </div>
          </div>

          {/* Hidden Clean Node for crisp PNG export without editor outlines */}
          <div className="fixed -left-[9999px] top-0 pointer-events-none" aria-hidden="true">
            <div
              ref={exportRef}
              style={{
                width: `${baseWidth}px`,
                height: `${Math.round(baseWidth / campaign.ar)}px`,
              }}
            >
              <SlipRenderer
                campaign={campaign}
                voter={currentVoter}
                unitValue={`${baseWidth / 100}px`}
                editable={false}
                showSlipBorder={campaign.print.slipBorder}
              />
            </div>
          </div>
        </div>

        {/* Slip Browser & Batch Actions */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {t('স্লিপ প্রিভিউ ও ব্রাউজার', 'Slip Preview & Browser')}
              </h3>
              <span className="text-xs text-slate-500 tabular-nums">
                {voters.length > 0
                  ? `${activeIndex + 1} / ${voters.length} ${t('জন ভোটার', 'voters')}`
                  : t('নমুনা প্রিভিউ (ভোটার তালিকা আপলোড করুন)', 'Sample preview (upload voter list)')}
              </span>
            </div>

            {voters.length > 0 && (
              <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                <span className="truncate max-w-[220px]">{currentVoter.name}</span>
                <span>·</span>
                <span className="font-mono-tabular">{currentVoter.no}</span>
              </div>
            )}
          </div>

          {/* Slider & Navigation */}
          <div className="flex items-center gap-2">
            <button
              disabled={voters.length === 0 || activeIndex <= 0}
              onClick={() => onSetActiveIndex(Math.max(0, activeIndex - 1))}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              ‹
            </button>
            <input
              type="range"
              min={1}
              max={Math.max(1, voters.length)}
              value={voters.length > 0 ? activeIndex + 1 : 1}
              disabled={voters.length === 0}
              onChange={(e) => onSetActiveIndex(Number(e.target.value) - 1)}
              className="flex-1 accent-emerald-700"
            />
            <button
              disabled={voters.length === 0 || activeIndex >= voters.length - 1}
              onClick={() => onSetActiveIndex(Math.min(voters.length - 1, activeIndex + 1))}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              ›
            </button>
            <input
              type="number"
              min={1}
              max={Math.max(1, voters.length)}
              disabled={voters.length === 0}
              value={voters.length > 0 ? activeIndex + 1 : 1}
              onChange={(e) => {
                const v = Math.min(voters.length, Math.max(1, Number(e.target.value) || 1));
                onSetActiveIndex(v - 1);
              }}
              className="w-20 px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-center tabular-nums"
            />
          </div>

          {/* Instant Voter Search */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              disabled={voters.length === 0}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
              }}
              placeholder={
                voters.length > 0
                  ? t('নাম / ভোটার নং / পিতার নাম / ক্রমিক দিয়ে খুঁজুন...', 'Search by name, voter no, father, serial...')
                  : t('সার্চ করতে আগে ভোটার তালিকা আপলোড করুন', 'Upload voter list to search')
              }
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-50"
            />
            {searchOpen && searchQuery.trim() && (
              <div className="absolute left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg z-30 divide-y divide-slate-100 dark:divide-slate-800">
                {searchResults.length > 0 ? (
                  searchResults.map(({ idx, voter }) => (
                    <button
                      key={voter.id}
                      onClick={() => {
                        onSetActiveIndex(idx);
                        setSearchOpen(false);
                        setSearchQuery('');
                      }}
                      className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2"
                    >
                      <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {voter.sl}. {voter.name} · পিতা: {voter.father}
                      </span>
                      <span className="text-[11px] font-mono-tabular text-slate-500 shrink-0">
                        {voter.no}
                      </span>
                    </button>
                  ))
                ) : (
                  <div className="px-3 py-2.5 text-xs text-slate-500">
                    {t('কোনো ভোটার পাওয়া যায়নি', 'No matching voter found')}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Primary Export & Print Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <button
              onClick={handleDownloadPng}
              disabled={isExportingPng}
              className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              {isExportingPng
                ? t('ডাউনলোড হচ্ছে...', 'Exporting PNG...')
                : t('এই স্লিপ ডাউনলোড (PNG)', 'Download This Slip (PNG)')}
            </button>
            <button
              onClick={onOpenPrintModal}
              className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-colors whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              {voters.length > 0
                ? t(`সব স্লিপ Print / PDF (${voters.length} টি)`, `Batch Print / PDF (${voters.length})`)
                : t('নমুনা স্লিপ Print / PDF', 'Print Sample Slip')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
