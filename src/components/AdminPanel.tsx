import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Database,
  FileSpreadsheet,
  FileText,
  Lock,
  MapPin,
  Sparkles,
  Trash2,
  UploadCloud,
  Users,
} from 'lucide-react';
import {
  BD_DISTRICTS,
  BD_DIVISIONS,
  getSuggestedUnionsForUpazila,
  STANDARD_WARDS,
} from '../data/bangladeshGeo';
import {
  AuthUser,
  DistrictSummary,
  Gender,
  Language,
  PublishedDataset,
  Voter,
} from '../types/voter';
import {
  deleteAdminDataset,
  fetchAdminDatasets,
  fetchAdminUsers,
  publishAdminDatasetChunked,
} from '../utils/apiClient';
import { runAutoAiPdfRepair } from '../utils/aiVoterRepair';
import {
  parseSpreadsheetFile,
  parseVoterPdfStream,
  PdfStreamProgress,
} from '../utils/voterParser';

interface AdminPanelProps {
  authUser: AuthUser;
  lang: Language;
  onDatasetsChanged: () => void;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  authUser,
  lang,
  onDatasetsChanged,
}) => {
  const [activeTab, setActiveTab] = useState<'upload' | 'datasets' | 'users'>('upload');
  const [datasets, setDatasets] = useState<PublishedDataset[]>([]);
  const [districts, setDistricts] = useState<DistrictSummary[]>([]);
  const [totalVoters, setTotalVoters] = useState(0);
  const [totalUsers, setTotalUsers] = useState(0);
  const [registeredUsers, setRegisteredUsers] = useState<
    Array<{
      id: number;
      username: string;
      displayName: string;
      phone: string;
      role: string;
      createdAt: number;
    }>
  >([]);

  // Default quick target: Dhaka -> Tangail (user can switch to any of the 64 districts)
  const [divisionId, setDivisionId] = useState<string>('dhaka');
  const [districtId, setDistrictId] = useState<string>('tangail');
  const [upazila, setUpazila] = useState<string>('');
  const [unionName, setUnionName] = useState<string>('');
  const [ward, setWard] = useState<string>('');
  const [center, setCenter] = useState<string>('');
  const [datasetTitle, setDatasetTitle] = useState<string>('');
  const [uploadGender, setUploadGender] = useState<Gender | 'mixed'>('male');

  const [stagedVoters, setStagedVoters] = useState<Voter[]>([]);
  const [pdfProgress, setPdfProgress] = useState<PdfStreamProgress | null>(null);
  const [aiWorking, setAiWorking] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishProgress, setPublishProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const pdfAbortRef = useRef<AbortController | null>(null);

  const t = (bn: string, en: string) => (lang === 'bn' ? bn : en);

  const loadAdminOverview = async () => {
    try {
      const [dsRes, uRes] = await Promise.all([fetchAdminDatasets(), fetchAdminUsers()]);
      setDatasets(dsRes.datasets);
      setDistricts(dsRes.districts);
      setTotalVoters(dsRes.totalVoters);
      setTotalUsers(dsRes.totalUsers);
      setRegisteredUsers(uRes.users);
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  useEffect(() => {
    loadAdminOverview();
  }, []);

  const availableDistricts = useMemo(
    () => BD_DISTRICTS.filter((d) => !divisionId || d.divisionId === divisionId),
    [divisionId]
  );

  const selectedDistrict = useMemo(
    () => BD_DISTRICTS.find((d) => d.id === districtId),
    [districtId]
  );

  const selectedDivision = useMemo(
    () => BD_DIVISIONS.find((dv) => dv.id === divisionId),
    [divisionId]
  );

  const suggestedUnions = useMemo(
    () => getSuggestedUnionsForUpazila(selectedDistrict, upazila, stagedVoters),
    [selectedDistrict, upazila, stagedVoters]
  );

  const handleParsePdf = async (file: File | undefined, gender: Gender) => {
    if (!file) return;
    pdfAbortRef.current?.abort();
    const ctrl = new AbortController();
    pdfAbortRef.current = ctrl;
    setErrorMsg('');
    setStatusMsg(t('PDF পড়া হচ্ছে...', 'Parsing PDF...'));
    setUploadGender(gender);
    setPdfProgress({ page: 0, totalPages: 1, votersFound: 0, voterNumbersDetected: 0 });

    try {
      const rawRes = await parseVoterPdfStream(
        file,
        {
          gender,
          center: center.trim(),
          area: unionName.trim(),
          ward: ward.trim(),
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
      if (finalRes.voters.length === 0) {
        setErrorMsg(t('PDF থেকে কোনো ভোটার শনাক্ত করা যায়নি।', 'No voters detected in PDF.'));
        return;
      }

      const detectedCenter = finalRes.detectedMeta.center || center.trim();
      const detectedArea = finalRes.detectedMeta.area || unionName.trim();
      const detectedWard = finalRes.detectedMeta.ward || ward.trim();
      if (!center && detectedCenter) setCenter(detectedCenter);
      if (!unionName && detectedArea) setUnionName(detectedArea);
      if (!ward && detectedWard) setWard(detectedWard);
      if (!datasetTitle) {
        setDatasetTitle(
          [
            selectedDistrict?.bn,
            upazila,
            detectedArea,
            detectedWard ? `ওয়ার্ড ${detectedWard}` : '',
            gender === 'male' ? 'পুরুষ' : 'মহিলা',
          ]
            .filter(Boolean)
            .join(' · ')
        );
      }

      setStagedVoters(finalRes.voters);
      setStatusMsg(
        t(
          `✔ ${finalRes.voters.length} জন ভোটার পড়া হয়েছে। এখন "সার্ভারে পাবলিশ করুন" বাটনে ক্লিক করুন।`,
          `✔ Parsed ${finalRes.voters.length} voters. Click Publish to make searchable for users.`
        )
      );
    } catch (err) {
      setAiWorking(false);
      setPdfProgress(null);
      setErrorMsg((err as Error).message);
    }
  };

  const handleParseExcel = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg('');
    try {
      const parsed = await parseSpreadsheetFile(file);
      const headers = parsed.headers.map((h) => h.toLowerCase());
      const findIdx = (patterns: string[]) =>
        headers.findIndex((h) => patterns.some((p) => h.includes(p)));

      const iSl = findIdx(['sl', 'serial', 'ক্রমিক']);
      const iName = findIdx(['name', 'নাম']);
      const iNo = findIdx(['no', 'nid', 'voter', 'ভোটার']);
      const iFather = findIdx(['father', 'husband', 'পিতা', 'স্বামী']);
      const iMother = findIdx(['mother', 'মাতা']);
      const iDob = findIdx(['dob', 'birth', 'জন্ম']);
      const iAddr = findIdx(['addr', 'address', 'ঠিকানা']);
      const iWard = findIdx(['ward', 'ওয়ার্ড']);
      const iCenter = findIdx(['center', 'কেন্দ্র']);

      const mapped: Voter[] = parsed.rows
        .map((row, idx) => ({
          id: `xl-${Date.now()}-${idx}`,
          sl: iSl >= 0 ? String(row[iSl] || idx + 1) : String(idx + 1),
          name: iName >= 0 ? String(row[iName] || '') : String(row[0] || ''),
          no: iNo >= 0 ? String(row[iNo] || '') : String(row[1] || ''),
          father: iFather >= 0 ? String(row[iFather] || '') : '',
          mother: iMother >= 0 ? String(row[iMother] || '') : '',
          job: '',
          dob: iDob >= 0 ? String(row[iDob] || '') : '',
          addr: iAddr >= 0 ? String(row[iAddr] || '') : '',
          gender: (uploadGender === 'female' ? 'female' : 'male') as Gender,
          ward: (iWard >= 0 ? String(row[iWard] || '') : '') || ward.trim(),
          center: (iCenter >= 0 ? String(row[iCenter] || '') : '') || center.trim(),
          area: unionName.trim(),
          division: selectedDivision?.bn,
          district: selectedDistrict?.bn,
          upazila: upazila || undefined,
          union: unionName.trim() || undefined,
        }))
        .filter((v) => v.name || v.no);

      setStagedVoters(mapped);
      setStatusMsg(
        t(
          `✔ Excel থেকে ${mapped.length} জন ভোটার প্রস্তুত। এখন পাবলিশ করুন।`,
          `✔ Loaded ${mapped.length} voters from spreadsheet.`
        )
      );
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handlePublish = async () => {
    if (!selectedDistrict || stagedVoters.length === 0) {
      setErrorMsg(t('কমপক্ষে জেলা এবং ভোটার তালিকা নির্বাচন করুন।', 'Select a district and voter list first.'));
      return;
    }
    setPublishing(true);
    setErrorMsg('');
    setPublishProgress({ done: 0, total: stagedVoters.length });
    try {
      const res = await publishAdminDatasetChunked(
        {
          title:
            datasetTitle.trim() ||
            [selectedDistrict.bn, upazila, unionName.trim(), ward ? `ওয়ার্ড ${ward}` : '']
              .filter(Boolean)
              .join(' - '),
          division: selectedDivision?.bn || '',
          district: selectedDistrict.bn,
          upazila,
          unionName: unionName.trim(),
          ward: ward.trim(),
          center: center.trim(),
          gender: uploadGender,
        },
        stagedVoters,
        (done, total) => setPublishProgress({ done, total })
      );
      setStatusMsg(
        t(
          `✔ সফলভাবে ${res.totalInserted} জন ভোটার "${selectedDistrict.bn}" জেলায় পাবলিশ হয়েছে! ইউজাররা এখন সাথে সাথে সার্চ করতে পারবেন।`,
          `✔ Published ${res.totalInserted} voters to ${selectedDistrict.bn}. Users can search immediately.`
        )
      );
      setStagedVoters([]);
      setDatasetTitle('');
      setPublishProgress(null);
      await loadAdminOverview();
      onDatasetsChanged();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setPublishing(false);
    }
  };

  const handleDeleteDataset = async (id: string) => {
    try {
      await deleteAdminDataset(id);
      await loadAdminOverview();
      onDatasetsChanged();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  return (
    <div className="space-y-4 max-w-6xl mx-auto">
      {/* Secret Admin Header */}
      <div className="bg-slate-900 text-white rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-sm font-extrabold">
            <Lock className="w-4 h-4 text-emerald-400" />
            {t('গোপন অ্যাডমিন কন্ট্রোল প্যানেল', 'Secret Admin Control Panel')}
          </div>
          <p className="text-xs text-slate-300">
            {t(
              `লগইনকৃত অ্যাডমিন: ${authUser.displayName} (@${authUser.username}) · জেলা অনুযায়ী PDF আপলোড করলে সব ইউজার সার্চ করতে পারবেন`,
              `Signed in as ${authUser.displayName} (@${authUser.username}) · District PDFs published here go live for all users`
            )}
          </p>
        </div>

        <div className="flex items-center gap-5 text-xs">
          <div>
            <div className="text-slate-400">{t('মোট ভোটার', 'Published Voters')}</div>
            <div className="text-lg font-extrabold tabular-nums text-emerald-400">{totalVoters}</div>
          </div>
          <div>
            <div className="text-slate-400">{t('জেলা / তালিকা', 'Datasets')}</div>
            <div className="text-lg font-extrabold tabular-nums">
              {districts.length} / {datasets.length}
            </div>
          </div>
          <div>
            <div className="text-slate-400">{t('এজেন্ট / ইউজার', 'Agents')}</div>
            <div className="text-lg font-extrabold tabular-nums">{totalUsers}</div>
          </div>
        </div>
      </div>

      {/* Admin Sub-Tabs */}
      <div className="grid grid-cols-3 p-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs">
        <button
          onClick={() => setActiveTab('upload')}
          className={`py-2 px-3 rounded-lg font-bold flex items-center justify-center gap-1.5 ${
            activeTab === 'upload'
              ? 'bg-emerald-700 text-white'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <UploadCloud className="w-4 h-4" />
          <span>{t('জেলা PDF আপলোড', 'Upload District PDF')}</span>
        </button>
        <button
          onClick={() => setActiveTab('datasets')}
          className={`py-2 px-3 rounded-lg font-bold flex items-center justify-center gap-1.5 ${
            activeTab === 'datasets'
              ? 'bg-emerald-700 text-white'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <Database className="w-4 h-4" />
          <span>{t(`পাবলিশড তালিকা (${datasets.length})`, `Datasets (${datasets.length})`)}</span>
        </button>
        <button
          onClick={() => setActiveTab('users')}
          className={`py-2 px-3 rounded-lg font-bold flex items-center justify-center gap-1.5 ${
            activeTab === 'users'
              ? 'bg-emerald-700 text-white'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>{t(`ইউজার (${totalUsers})`, `Users (${totalUsers})`)}</span>
        </button>
      </div>

      {/* Tab 1: District-by-District PDF Upload & Publish */}
      {activeTab === 'upload' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {t('১. জেলা ও এলাকা নির্বাচন করে ভোটার PDF আপলোড করুন', '1. Choose District & Area to Publish Voter PDF')}
              </h3>
              <p className="text-xs text-slate-500">
                {t('যেমন: প্রথমে টাঙ্গাইল জেলা নির্বাচন করে উপজেলা/ওয়ার্ড ভিত্তিক PDF আপলোড করুন', 'e.g. Select Tangail district and upload Upazila/Ward PDFs')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setDivisionId('dhaka');
                setDistrictId('tangail');
              }}
              className="px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-bold flex items-center gap-1.5"
            >
              <MapPin className="w-3.5 h-3.5" />
              {t('দ্রুত নির্বাচন: টাঙ্গাইল জেলা', 'Quick Pick: Tangail')}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                {t('বিভাগ', 'Division')}
              </label>
              <select
                value={divisionId}
                onChange={(e) => {
                  setDivisionId(e.target.value);
                  setDistrictId('');
                  setUpazila('');
                }}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">{t('-- সকল বিভাগ --', '-- All Divisions --')}</option>
                {BD_DIVISIONS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.bn} ({d.en})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                {t('জেলা *', 'District *')}
              </label>
              <select
                value={districtId}
                onChange={(e) => {
                  const id = e.target.value;
                  setDistrictId(id);
                  setUpazila('');
                  const dist = BD_DISTRICTS.find((d) => d.id === id);
                  if (dist) setDivisionId(dist.divisionId);
                }}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
              >
                <option value="">{t('-- জেলা বাছুন --', '-- Select District --')}</option>
                {availableDistricts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.bn} ({d.en})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                {t('উপজেলা / থানা', 'Upazila / Thana')}
              </label>
              <select
                value={upazila}
                onChange={(e) => setUpazila(e.target.value)}
                disabled={!selectedDistrict}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-50"
              >
                <option value="">{t('-- সকল উপজেলা --', '-- All Upazilas --')}</option>
                {(selectedDistrict?.upazilas || []).map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                {t('ইউনিয়ন / পৌরসভা', 'Union / Pourashava')}
              </label>
              <input
                type="text"
                list="admin-union-suggestions"
                value={unionName}
                onChange={(e) => setUnionName(e.target.value)}
                placeholder={t('ইউনিয়ন বা এলাকার নাম', 'Union or area name')}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <datalist id="admin-union-suggestions">
                {suggestedUnions.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                {t('ওয়ার্ড নং', 'Ward No')}
              </label>
              <select
                value={ward}
                onChange={(e) => setWard(e.target.value)}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">{t('-- ঐচ্ছিক --', '-- Optional --')}</option>
                {STANDARD_WARDS.map((w) => (
                  <option key={w} value={w}>
                    {t(`ওয়ার্ড ${w}`, `Ward ${w}`)}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                {t('ভোট কেন্দ্রের নাম (যদি PDF-এ না থাকে)', 'Voting Center (Optional)')}
              </label>
              <input
                type="text"
                value={center}
                onChange={(e) => setCenter(e.target.value)}
                placeholder={t('যেমন: টাঙ্গাইল মডেল সরকারি প্রাথমিক বিদ্যালয়', 'Center name (optional)')}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                {t('তালিকার শিরোনাম', 'Dataset Title')}
              </label>
              <input
                type="text"
                value={datasetTitle}
                onChange={(e) => setDatasetTitle(e.target.value)}
                placeholder={t('স্বয়ংক্রিয়ভাবে তৈরি হবে', 'Auto generated if empty')}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          {/* Upload PDF / Excel Buttons */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2.5">
            <label className="flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 border-dashed border-emerald-600/50 hover:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-950/20 cursor-pointer text-xs font-bold text-emerald-900 dark:text-emerald-200">
              <FileText className="w-4 h-4 text-emerald-700" />
              {t('পুরুষ ভোটার PDF আপলোড', 'Upload Male PDF')}
              <input
                type="file"
                accept="application/pdf"
                className="hidden"
                onChange={(e) => {
                  handleParsePdf(e.target.files?.[0], 'male');
                  e.target.value = '';
                }}
              />
            </label>

            <label className="flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 border-dashed border-rose-500/50 hover:border-rose-600 bg-rose-50/40 dark:bg-rose-950/20 cursor-pointer text-xs font-bold text-rose-900 dark:text-rose-200">
              <FileText className="w-4 h-4 text-rose-600" />
              {t('মহিলা ভোটার PDF আপলোড', 'Upload Female PDF')}
              <input
                type="file"
                accept="application/pdf"
                className="hidden"
                onChange={(e) => {
                  handleParsePdf(e.target.files?.[0], 'female');
                  e.target.value = '';
                }}
              />
            </label>

            <label className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer text-xs font-bold">
              <FileSpreadsheet className="w-4 h-4 text-blue-600" />
              {t('Excel / CSV আপলোড', 'Upload Excel / CSV')}
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  handleParseExcel(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          {pdfProgress && (
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="tabular-nums">
                  পৃষ্ঠা {pdfProgress.page}/{pdfProgress.totalPages} · পঠিত {pdfProgress.votersFound} জন
                </span>
                <button
                  onClick={() => pdfAbortRef.current?.abort()}
                  className="text-rose-600 font-bold"
                >
                  {t('বাতিল', 'Cancel')}
                </button>
              </div>
              <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  style={{
                    width: `${Math.round((pdfProgress.page / Math.max(1, pdfProgress.totalPages)) * 100)}%`,
                  }}
                  className="h-full bg-emerald-600"
                />
              </div>
            </div>
          )}

          {aiWorking && (
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded-lg px-3 py-2">
              <Sparkles className="w-4 h-4 animate-pulse" />
              <span>{statusMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {!aiWorking && statusMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
              {statusMsg}
            </div>
          )}

          {/* Staged Preview & Publish Action */}
          {stagedVoters.length > 0 && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs font-bold">
                  {t(
                    `প্রস্তুতকৃত ভোটার: ${stagedVoters.length} জন (${selectedDistrict?.bn || 'জেলা বাছুন'})`,
                    `Ready to publish: ${stagedVoters.length} voters (${selectedDistrict?.en || ''})`
                  )}
                </div>
                <button
                  onClick={handlePublish}
                  disabled={publishing || !selectedDistrict}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {publishing && publishProgress
                    ? t(
                        `পাবলিশ হচ্ছে (${publishProgress.done}/${publishProgress.total})...`,
                        `Publishing (${publishProgress.done}/${publishProgress.total})...`
                      )
                    : t('সার্ভারে পাবলিশ করুন', 'Publish to Public Search')}
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2">ক্রমিক</th>
                      <th className="px-3 py-2">নাম</th>
                      <th className="px-3 py-2">ভোটার নং</th>
                      <th className="px-3 py-2">পিতা/স্বামী</th>
                      <th className="px-3 py-2">ঠিকানা</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {stagedVoters.slice(0, 6).map((v) => (
                      <tr key={v.id}>
                        <td className="px-3 py-2 tabular-nums">{v.sl}</td>
                        <td className="px-3 py-2 font-semibold">{v.name}</td>
                        <td className="px-3 py-2 font-mono-tabular">{v.no}</td>
                        <td className="px-3 py-2">{v.father}</td>
                        <td className="px-3 py-2 truncate max-w-[200px]">{v.addr}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Published Districts & Datasets */}
      {activeTab === 'datasets' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap gap-2">
            {districts.map((d) => (
              <div
                key={d.district}
                className="px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs"
              >
                <span className="font-extrabold text-emerald-900 dark:text-emerald-200">
                  {d.district}
                </span>{' '}
                <span className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                  · {d.voterCount} জন ({d.datasetCount} ফাইল)
                </span>
              </div>
            ))}
          </div>

          {datasets.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {t('এখনো কোনো জেলা পাবলিশ করা হয়নি।', 'No datasets published yet.')}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3 py-2.5">{t('শিরোনাম', 'Title')}</th>
                    <th className="px-3 py-2.5">{t('জেলা / উপজেলা', 'District / Upazila')}</th>
                    <th className="px-3 py-2.5">{t('ওয়ার্ড / কেন্দ্র', 'Ward / Center')}</th>
                    <th className="px-3 py-2.5">{t('ভোটার সংখ্যা', 'Voters')}</th>
                    <th className="px-3 py-2.5 text-right">{t('অ্যাকশন', 'Action')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {datasets.map((ds) => (
                    <tr key={ds.id}>
                      <td className="px-3 py-2.5 font-bold">{ds.title}</td>
                      <td className="px-3 py-2.5">
                        {[ds.district, ds.upazila, ds.unionName].filter(Boolean).join(' › ')}
                      </td>
                      <td className="px-3 py-2.5">
                        {ds.ward ? `ওয়ার্ড ${ds.ward}` : ''} {ds.center ? `· ${ds.center}` : ''}
                      </td>
                      <td className="px-3 py-2.5 font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {ds.voterCount}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          onClick={() => handleDeleteDataset(ds.id)}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950"
                          title={t('মুছুন', 'Delete')}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Registered Users / Agents */}
      {activeTab === 'users' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {registeredUsers.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {t('এখনো কোনো ইউজার/পোলিং এজেন্ট রেজিস্টার করেনি।', 'No registered user accounts yet.')}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3 py-2.5">{t('নাম', 'Name')}</th>
                    <th className="px-3 py-2.5">{t('ইউজারনেম', 'Username')}</th>
                    <th className="px-3 py-2.5">{t('মোবাইল', 'Phone')}</th>
                    <th className="px-3 py-2.5">{t('ধরণ', 'Role')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {registeredUsers.map((u) => (
                    <tr key={u.id}>
                      <td className="px-3 py-2.5 font-bold">{u.displayName}</td>
                      <td className="px-3 py-2.5 font-mono-tabular">@{u.username}</td>
                      <td className="px-3 py-2.5 tabular-nums">{u.phone || '—'}</td>
                      <td className="px-3 py-2.5">{u.role}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
