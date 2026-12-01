import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileJson,
  FolderPlus,
  Printer,
  Trash2,
  Upload,
} from 'lucide-react';
import { ELECTION_PRESETS } from '../data/templates';
import { CampaignState, Language, Voter } from '../types/voter';

interface CampaignManagerProps {
  campaigns: CampaignState[];
  activeCampaign: CampaignState;
  voters: Voter[];
  lang: Language;
  onSwitchCampaign: (id: string) => void;
  onCreateCampaign: (name: string) => void;
  onDuplicateCampaign: (campaign: CampaignState) => void;
  onDeleteCampaign: (id: string) => void;
  onRenameCampaign: (id: string, name: string) => void;
  onImportBundle: (bundle: { campaigns?: CampaignState[]; voters?: Voter[] }) => void;
  onPrintRoster: () => void;
}

export const CampaignManager: React.FC<CampaignManagerProps> = ({
  campaigns,
  activeCampaign,
  voters,
  lang,
  onSwitchCampaign,
  onCreateCampaign,
  onDuplicateCampaign,
  onDeleteCampaign,
  onRenameCampaign,
  onImportBundle,
  onPrintRoster,
}) => {
  const [newName, setNewName] = useState('');
  const [editingNameId, setEditingNameId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [bundleMsg, setBundleMsg] = useState('');

  const t = (bn: string, en: string) => (lang === 'bn' ? bn : en);

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      campaigns,
      voters,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `election-campaign-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBundleMsg(t('✔ সম্পূর্ণ প্রজেক্ট ব্যাকআপ ডাউনলোড হয়েছে।', '✔ Project backup exported.'));
  };

  const handleImportJson = async (file?: File) => {
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      onImportBundle(data);
      setBundleMsg(t('✔ ব্যাকআপ ফাইল সফলভাবে লোড হয়েছে।', '✔ Backup restored successfully.'));
    } catch {
      setBundleMsg(t('সঠিক JSON ব্যাকআপ ফাইল নির্বাচন করুন।', 'Invalid JSON backup file.'));
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
      {/* Left 2 cols: Candidate Profiles */}
      <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {t('প্রার্থী ও প্রচারণা প্রোফাইলসমূহ', 'Candidate & Campaign Profiles')}
            </h2>
            <p className="text-xs text-slate-500">
              {t(
                'একই ভোটার তালিকা ব্যবহার করে চেয়ারম্যান, মেম্বার বা ওয়ার্ড ভিত্তিক আলাদা প্রচারণা ডিজাইন সংরক্ষণ করুন।',
                'Maintain separate candidate designs for Chairman, Member, or Ward campaigns using the same voter list.'
              )}
            </p>
          </div>
        </div>

        {/* New Campaign Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newName.trim()) return;
            onCreateCampaign(newName.trim());
            setNewName('');
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={t(
              'নতুন প্রোফাইলের নাম (যেমন: ৩নং ওয়ার্ড মেম্বার প্রচারণা)',
              'New profile name (e.g. Ward 3 Member)'
            )}
            className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <button
            type="submit"
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white whitespace-nowrap"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            {t('নতুন প্রোফাইল', 'Create Profile')}
          </button>
        </form>

        {/* Profiles List */}
        <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          {campaigns.map((c) => {
            const isActive = c.id === activeCampaign.id;
            const isRenaming = editingNameId === c.id;
            return (
              <div
                key={c.id}
                className={`p-3.5 flex flex-wrap items-center justify-between gap-3 ${
                  isActive ? 'bg-emerald-50/50 dark:bg-emerald-950/20' : 'bg-white dark:bg-slate-900'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-10 h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 overflow-hidden shrink-0 flex items-center justify-center">
                    {c.img.photo ? (
                      <img src={c.img.photo} alt={c.txt.name} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-xs font-bold text-slate-400">#{c.tpl}</span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    {isRenaming ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          value={draftName}
                          onChange={(e) => setDraftName(e.target.value)}
                          className="px-2 py-1 text-xs border rounded bg-white dark:bg-slate-950"
                        />
                        <button
                          onClick={() => {
                            if (draftName.trim()) onRenameCampaign(c.id, draftName.trim());
                            setEditingNameId(null);
                          }}
                          className="text-xs font-bold text-emerald-700"
                        >
                          {t('সেভ', 'Save')}
                        </button>
                      </div>
                    ) : (
                      <div
                        onDoubleClick={() => {
                          setEditingNameId(c.id);
                          setDraftName(c.profileName);
                        }}
                        className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate cursor-pointer"
                        title={t('নাম বদলাতে ডাবল ক্লিক করুন', 'Double click to rename')}
                      >
                        {c.profileName}
                      </div>
                    )}
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                      <span>{ELECTION_PRESETS[c.electionType]?.label || c.electionType}</span>
                      <span>·</span>
                      <span className="truncate max-w-[180px]">{c.txt.name}</span>
                      {c.ward && (
                        <>
                          <span>·</span>
                          <span>{t(`ওয়ার্ড ${c.ward}`, `Ward ${c.ward}`)}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => onSwitchCampaign(c.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 ${
                      isActive
                        ? 'bg-emerald-700 text-white'
                        : 'border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {isActive && <Check className="w-3.5 h-3.5" />}
                    {isActive ? t('সক্রিয়', 'Active') : t('ব্যবহার করুন', 'Load')}
                  </button>
                  <button
                    onClick={() => onDuplicateCampaign(c)}
                    title={t('ডুপ্লিকেট করুন', 'Duplicate')}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  {campaigns.length > 1 && (
                    <button
                      onClick={() => onDeleteCampaign(c.id)}
                      title={t('মুছে ফেলুন', 'Delete')}
                      className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right Column: Worker Register & Project Backup */}
      <div className="space-y-4">
        {/* Polling Agent / Door-to-Door Worker Roster */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {t('পোলিং এজেন্ট ও কর্মী রেজিস্টার প্রিন্ট', 'Polling Agent & Worker Register')}
          </h3>
          <p className="text-xs text-slate-500 leading-relaxed">
            {t(
              'বাড়ি বাড়ি প্রচারণা এবং ভোটকেন্দ্রের পোলিং এজেন্টদের জন্য ভোটার তালিকাভিত্তিক চেকলিস্ট (টিক চিহ্ন দেওয়ার ঘরসহ) A4 পেজে প্রিন্ট করুন।',
              'Print an A4 voter checklist with check-off columns for door-to-door outreach and polling center agents.'
            )}
          </p>
          <button
            onClick={onPrintRoster}
            disabled={voters.length === 0}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-40 text-xs font-bold"
          >
            <Printer className="w-4 h-4" />
            {voters.length > 0
              ? t(`কর্মী রেজিস্টার প্রিন্ট (${voters.length} জন)`, `Print Worker Register (${voters.length})`)
              : t('আগে ভোটার তালিকা যোগ করুন', 'Add voters first')}
          </button>
        </div>

        {/* Backup / Share Bundle */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <FileJson className="w-4 h-4 text-emerald-700" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {t('প্রজেক্ট ব্যাকআপ ও শেয়ার', 'Project Backup & Transfer')}
            </h3>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            {t(
              'সব প্রার্থী ডিজাইন ও ভোটার ডাটা একসাথে ফাইল হিসেবে সেভ করে অন্য কম্পিউটার বা প্রিন্টিং প্রেসে পাঠান।',
              'Export all candidate designs and voter records into one file for backup or printing press transfer.'
            )}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={handleExportJson}
              className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              {t('ব্যাকআপ সেভ', 'Export JSON')}
            </button>
            <label className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              {t('ব্যাকআপ লোড', 'Import JSON')}
              <input
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  handleImportJson(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          {bundleMsg && <p className="text-xs font-medium text-emerald-700">{bundleMsg}</p>}
        </div>
      </div>
    </div>
  );
};
