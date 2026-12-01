import React, { useMemo, useState } from 'react';
import { Printer, X } from 'lucide-react';
import { CampaignState, Gender, Language, Voter } from '../types/voter';
import { SAMPLE_VOTER, SlipRenderer } from './SlipRenderer';

interface PrintSheetModalProps {
  campaign: CampaignState;
  voters: Voter[];
  lang: Language;
  initialMode?: 'slips' | 'roster';
  scopeLabel?: string;
  onClose?: () => void;
  isStandaloneView?: boolean;
  onExecutePrint: (items: Voter[], mode: 'slips' | 'roster') => void;
  onToggleBwMode?: (bw: boolean) => void;
}

export const PrintSheetModal: React.FC<PrintSheetModalProps> = ({
  campaign,
  voters,
  lang,
  initialMode = 'slips',
  scopeLabel,
  onClose,
  isStandaloneView = false,
  onExecutePrint,
  onToggleBwMode,
}) => {
  const [mode, setMode] = useState<'slips' | 'roster'>(initialMode);
  const [genderFilter, setGenderFilter] = useState<'all' | Gender>('all');
  const [wardFilter, setWardFilter] = useState('all');
  const [batchIndex, setBatchIndex] = useState(0);
  const [batchSize, setBatchSize] = useState(campaign.print.batchSize || 400);

  const t = (bn: string, en: string) => (lang === 'bn' ? bn : en);

  const wards = useMemo(() => {
    const s = new Set<string>();
    voters.forEach((v) => {
      if (v.ward) s.add(v.ward);
    });
    return Array.from(s);
  }, [voters]);

  const filteredVoters = useMemo(() => {
    if (voters.length === 0) return [SAMPLE_VOTER];
    return voters.filter((v) => {
      if (genderFilter !== 'all' && v.gender !== genderFilter) return false;
      if (wardFilter !== 'all' && (v.ward || '') !== wardFilter) return false;
      return true;
    });
  }, [voters, genderFilter, wardFilter]);

  const totalBatches = Math.max(1, Math.ceil(filteredVoters.length / batchSize));
  const safeBatchIdx = Math.min(batchIndex, totalBatches - 1);
  const currentBatch = filteredVoters.slice(
    safeBatchIdx * batchSize,
    (safeBatchIdx + 1) * batchSize
  );

  // Page layout calculations for A4 preview
  const isLand = campaign.print.ori === 'landscape';
  const pageW = isLand ? 297 : 210;
  const pageH = isLand ? 210 : 297;
  const n = campaign.print.perPage;
  const cols = isLand ? Math.ceil(n / 2) : 2;
  const rows = Math.ceil(n / cols);
  const margin = campaign.print.marginMm;
  const gap = campaign.print.gapMm;

  const cellW = (pageW - margin * 2 - gap * (cols - 1)) / cols;
  const cellH = (pageH - margin * 2 - gap * (rows - 1)) / rows;
  const slipW = Math.min(cellW, cellH * campaign.ar);
  const slipH = slipW / campaign.ar;

  const previewScale = isLand ? 1.85 : 2.15; // px per mm for crisp modal preview
  const previewSlips = currentBatch.slice(0, n);
  const totalPages = Math.ceil(currentBatch.length / n);

  const content = (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {t('A4 প্রিন্ট ও PDF প্রিভিউ স্টুডিও', 'A4 Print & PDF Preview Studio')}
          </h3>
          <p className="text-xs text-slate-500 tabular-nums">
            {scopeLabel ? `${scopeLabel} · ` : ''}
            {t(
              `মোট ${filteredVoters.length} জন ভোটার · প্রতি পেজে ${n}টি করে ${totalPages} পেজ (বর্তমান ব্যাচ: ${currentBatch.length} জন)`,
              `${filteredVoters.length} voters · ${totalPages} pages (${n}/page)`
            )}
          </p>
        </div>

        {onClose && (
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-3 gap-5 items-start bg-[#F4F5F7] dark:bg-slate-950">
        {/* Controls Column */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {t('প্রিন্ট মোড', 'Print Mode')}
            </label>
            <div className="grid grid-cols-2 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
              <button
                onClick={() => setMode('slips')}
                className={`py-1.5 rounded-md font-semibold ${
                  mode === 'slips' ? 'bg-white dark:bg-slate-950 text-emerald-700 shadow-xs' : ''
                }`}
              >
                {t('ভোটার স্লিপ', 'Voter Slips')}
              </button>
              <button
                onClick={() => setMode('roster')}
                className={`py-1.5 rounded-md font-semibold ${
                  mode === 'roster' ? 'bg-white dark:bg-slate-950 text-emerald-700 shadow-xs' : ''
                }`}
              >
                {t('কর্মী রেজিস্টার', 'Worker Register')}
              </button>
            </div>
          </div>

          {onToggleBwMode && (
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                {t('প্রিন্ট কালার (খরচ সাশ্রয়ী)', 'Print Ink Mode')}
              </label>
              <div className="grid grid-cols-2 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
                <button
                  onClick={() => onToggleBwMode(true)}
                  className={`py-1.5 rounded-md font-semibold whitespace-nowrap ${
                    (campaign.bwMode ?? true) ? 'bg-slate-900 text-white shadow-xs' : ''
                  }`}
                >
                  {t('সাদাকালো (লো-কস্ট)', 'B&W Press')}
                </button>
                <button
                  onClick={() => onToggleBwMode(false)}
                  className={`py-1.5 rounded-md font-semibold whitespace-nowrap ${
                    !(campaign.bwMode ?? true) ? 'bg-white dark:bg-slate-950 text-emerald-700 shadow-xs' : ''
                  }`}
                >
                  {t('রঙিন (Color)', 'Color')}
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                {t('লিঙ্গ ফিল্টার', 'Gender Filter')}
              </label>
              <select
                value={genderFilter}
                onChange={(e) => {
                  setGenderFilter(e.target.value as 'all' | Gender);
                  setBatchIndex(0);
                }}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="all">{t('সকল ভোটার', 'All Voters')}</option>
                <option value="male">{t('শুধু পুরুষ', 'Male Only')}</option>
                <option value="female">{t('শুধু মহিলা', 'Female Only')}</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                {t('ওয়ার্ড ফিল্টার', 'Ward Filter')}
              </label>
              <select
                value={wardFilter}
                onChange={(e) => {
                  setWardFilter(e.target.value);
                  setBatchIndex(0);
                }}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="all">{t('সকল ওয়ার্ড', 'All Wards')}</option>
                {wards.map((w) => (
                  <option key={w} value={w}>
                    {t(`ওয়ার্ড ${w}`, `Ward ${w}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {t('ব্যাচ সাইজ (বড় তালিকা দ্রুত প্রিন্টের জন্য)', 'Batch Size (For fast PDF export)')}
            </label>
            <select
              value={batchSize}
              onChange={(e) => {
                setBatchSize(Number(e.target.value));
                setBatchIndex(0);
              }}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
            >
              <option value={200}>২০০ জন / ব্যাচ</option>
              <option value={400}>৪০০ জন / ব্যাচ (প্রস্তাবিত)</option>
              <option value={800}>৮০০ জন / ব্যাচ</option>
              <option value={2000}>২০০০ জন / ব্যাচ</option>
            </select>
          </div>

          {totalBatches > 1 && (
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                {t('কোন ব্যাচ প্রিন্ট করবেন?', 'Select Batch to Print')}
              </label>
              <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto">
                {Array.from({ length: totalBatches }).map((_, i) => {
                  const start = i * batchSize + 1;
                  const end = Math.min(filteredVoters.length, (i + 1) * batchSize);
                  return (
                    <button
                      key={i}
                      onClick={() => setBatchIndex(i)}
                      className={`py-1.5 px-2 text-[11px] font-semibold rounded-lg border tabular-nums ${
                        safeBatchIdx === i
                          ? 'border-emerald-700 bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {start} — {end}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs text-slate-600 dark:text-slate-400">
            <div className="flex justify-between">
              <span>{t('কাগজের মাপ', 'Paper Size')}</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                A4 {isLand ? 'Landscape' : 'Portrait'}
              </span>
            </div>
            <div className="flex justify-between">
              <span>{t('প্রতি স্লিপের মাপ', 'Single Slip Size')}</span>
              <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">
                {slipW.toFixed(1)} × {slipH.toFixed(1)} mm
              </span>
            </div>
          </div>

          <button
            onClick={() => onExecutePrint(currentBatch, mode)}
            className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
          >
            <Printer className="w-4 h-4" />
            {mode === 'slips'
              ? t(`প্রিন্ট / PDF সেভ (${currentBatch.length} স্লিপ)`, `Print / Save PDF (${currentBatch.length} Slips)`)
              : t(`কর্মী রেজিস্টার প্রিন্ট (${currentBatch.length} জন)`, `Print Register (${currentBatch.length})`)}
          </button>
          <p className="text-[11px] text-slate-500 leading-relaxed">
            {t(
              'টিপস: প্রিন্ট ডায়ালগে "Save as PDF" বেছে নিয়ে Margins = None এবং Background graphics অন রাখুন।',
              'Tip: In the print dialog, choose "Save as PDF", set Margins to None, and enable Background graphics.'
            )}
          </p>
        </div>

        {/* Live A4 Sheet Preview */}
        <div className="lg:col-span-2 flex flex-col items-center justify-center overflow-x-auto py-2">
          {mode === 'slips' ? (
            <div
              style={{
                width: `${pageW * previewScale}px`,
                height: `${pageH * previewScale}px`,
                padding: `${margin * previewScale}px`,
                gap: `${gap * previewScale}px`,
                gridTemplateColumns: `repeat(${cols}, 1fr)`,
                gridTemplateRows: `repeat(${rows}, 1fr)`,
              }}
              className="bg-white shadow-md border border-slate-300 grid shrink-0"
            >
              {previewSlips.map((v, idx) => (
                <div
                  key={`${v.id}-${idx}`}
                  style={{
                    width: `${slipW * previewScale}px`,
                    height: `${slipH * previewScale}px`,
                    placeSelf: 'center',
                  }}
                  className="relative"
                >
                  {campaign.print.cutMarks && (
                    <div className="absolute -inset-1 border border-dashed border-slate-300 pointer-events-none" />
                  )}
                  <SlipRenderer
                    campaign={campaign}
                    voter={v}
                    unitValue={`${(slipW * previewScale) / 100}px`}
                    editable={false}
                    showSlipBorder={campaign.print.slipBorder}
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="w-full max-w-2xl bg-white text-black border border-slate-300 shadow-md p-6 space-y-3">
              <div className="border-b-2 border-black pb-2 flex items-center justify-between">
                <div>
                  <div className="text-base font-extrabold">{campaign.txt.name}</div>
                  <div className="text-xs">
                    {campaign.txt.pos} · কেন্দ্র: {campaign.center || 'সকল'} · ওয়ার্ড:{' '}
                    {campaign.ward || 'সকল'}
                  </div>
                </div>
                <div className="text-right text-xs font-bold">
                  কর্মী ও পোলিং এজেন্ট রেজিস্টার
                </div>
              </div>
              <table className="w-full text-[11px] border-collapse border border-slate-400">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-slate-400 px-2 py-1 text-left">ক্রমিক</th>
                    <th className="border border-slate-400 px-2 py-1 text-left">ভোটারের নাম</th>
                    <th className="border border-slate-400 px-2 py-1 text-left">ভোটার নং</th>
                    <th className="border border-slate-400 px-2 py-1 text-left">পিতা / স্বামী</th>
                    <th className="border border-slate-400 px-2 py-1 text-center w-16">স্লিপ বিতরণ</th>
                    <th className="border border-slate-400 px-2 py-1 text-center w-16">ভোট প্রদান</th>
                  </tr>
                </thead>
                <tbody>
                  {currentBatch.slice(0, 14).map((v, idx) => (
                    <tr key={`${v.id}-${idx}`}>
                      <td className="border border-slate-400 px-2 py-1 tabular-nums">{v.sl}</td>
                      <td className="border border-slate-400 px-2 py-1 font-semibold">{v.name}</td>
                      <td className="border border-slate-400 px-2 py-1 font-mono-tabular">{v.no}</td>
                      <td className="border border-slate-400 px-2 py-1">{v.father}</td>
                      <td className="border border-slate-400 px-2 py-1 text-center">☐</td>
                      <td className="border border-slate-400 px-2 py-1 text-center">☐</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {currentBatch.length > 14 && (
                <div className="text-[11px] text-slate-500 text-center">
                  প্রিভিউতে প্রথম ১৪টি সারি দেখানো হচ্ছে — প্রিন্ট করলে সব {currentBatch.length}টি সারি প্রিন্ট হবে।
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (isStandaloneView) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {content}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-6xl h-[90vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden">
        {content}
      </div>
    </div>
  );
};
