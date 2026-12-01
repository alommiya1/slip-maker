import React, { useState } from 'react';
import { X } from 'lucide-react';
import { Gender, Language, Voter } from '../types/voter';
import { mapSpreadsheetRowsToVoters, ParsedSpreadsheet } from '../utils/voterParser';

interface SpreadsheetModalProps {
  parsed: ParsedSpreadsheet;
  lang: Language;
  defaultCenter: string;
  defaultArea: string;
  defaultWard: string;
  geoDefaults?: {
    division?: string;
    district?: string;
    upazila?: string;
    union?: string;
    ward?: string;
  };
  onClose: () => void;
  onImport: (voters: Voter[]) => void;
}

const MAPPABLE_FIELDS: { key: keyof Voter; bn: string; en: string }[] = [
  { key: 'sl', bn: 'ক্রমিক নং', en: 'Serial No' },
  { key: 'name', bn: 'ভোটারের নাম *', en: 'Voter Name *' },
  { key: 'no', bn: 'ভোটার নং / NID *', en: 'Voter No / NID *' },
  { key: 'father', bn: 'পিতা / স্বামী', en: 'Father / Husband' },
  { key: 'mother', bn: 'মাতা', en: 'Mother' },
  { key: 'job', bn: 'পেশা', en: 'Occupation' },
  { key: 'dob', bn: 'জন্ম তারিখ', en: 'Date of Birth' },
  { key: 'addr', bn: 'ঠিকানা', en: 'Address' },
  { key: 'gender', bn: 'লিঙ্গ (পুরুষ/মহিলা)', en: 'Gender' },
  { key: 'center', bn: 'ভোট কেন্দ্র', en: 'Center' },
  { key: 'ward', bn: 'ওয়ার্ড নং', en: 'Ward' },
];

export const SpreadsheetModal: React.FC<SpreadsheetModalProps> = ({
  parsed,
  lang,
  defaultCenter,
  defaultArea,
  defaultWard,
  geoDefaults,
  onClose,
  onImport,
}) => {
  const [mapping, setMapping] = useState<Partial<Record<keyof Voter, string>>>(
    parsed.suggestedMapping
  );
  const [defaultGender, setDefaultGender] = useState<Gender>('male');

  const t = (bn: string, en: string) => (lang === 'bn' ? bn : en);

  const handleConfirm = () => {
    const imported = mapSpreadsheetRowsToVoters(parsed.rows, mapping, {
      gender: defaultGender,
      center: defaultCenter,
      area: geoDefaults?.union || defaultArea,
      ward: geoDefaults?.ward || defaultWard,
      division: geoDefaults?.division,
      district: geoDefaults?.district,
      upazila: geoDefaults?.upazila,
      union: geoDefaults?.union,
    });
    onImport(imported);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {t('Excel / CSV কলাম ম্যাচিং', 'Map Excel / CSV Columns')}
            </h3>
            <p className="text-xs text-slate-500 tabular-nums">
              {t(`মোট ${parsed.rows.length} টি সারি পাওয়া গেছে`, `${parsed.rows.length} rows detected`)}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {MAPPABLE_FIELDS.map((f) => (
              <div key={f.key}>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  {lang === 'bn' ? f.bn : f.en}
                </label>
                <select
                  value={mapping[f.key] || ''}
                  onChange={(e) =>
                    setMapping((prev) => ({
                      ...prev,
                      [f.key]: e.target.value || undefined,
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">{t('-- বাদ দিন --', '-- Skip --')}</option>
                  {parsed.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {t('লিঙ্গ কলাম না থাকলে ডিফল্ট ধরন', 'Default Gender (if unmapped)')}
            </label>
            <div className="flex gap-2">
              {(['male', 'female'] as const).map((g) => (
                <button
                  key={g}
                  onClick={() => setDefaultGender(g)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border ${
                    defaultGender === g
                      ? 'border-emerald-700 bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                      : 'border-slate-300 dark:border-slate-700 text-slate-600'
                  }`}
                >
                  {g === 'male' ? t('পুরুষ', 'Male') : t('মহিলা', 'Female')}
                </button>
              ))}
            </div>
          </div>

          {parsed.rows.length > 0 && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                {t('প্রথম ২টি সারির প্রিভিউ', 'Preview (First 2 Rows)')}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900">
                    <tr>
                      <th className="text-left px-3 py-1.5 font-semibold">নাম</th>
                      <th className="text-left px-3 py-1.5 font-semibold">ভোটার নং</th>
                      <th className="text-left px-3 py-1.5 font-semibold">পিতা</th>
                      <th className="text-left px-3 py-1.5 font-semibold">ঠিকানা</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {parsed.rows.slice(0, 2).map((row, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-1.5">{mapping.name ? row[mapping.name] : '—'}</td>
                        <td className="px-3 py-1.5 font-mono-tabular">
                          {mapping.no ? row[mapping.no] : '—'}
                        </td>
                        <td className="px-3 py-1.5">{mapping.father ? row[mapping.father] : '—'}</td>
                        <td className="px-3 py-1.5">{mapping.addr ? row[mapping.addr] : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {t('বাতিল', 'Cancel')}
          </button>
          <button
            onClick={handleConfirm}
            className="px-4 py-2 text-xs font-bold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white"
          >
            {t(`${parsed.rows.length} জন ভোটার ইম্পোর্ট করুন`, `Import ${parsed.rows.length} Voters`)}
          </button>
        </div>
      </div>
    </div>
  );
};
