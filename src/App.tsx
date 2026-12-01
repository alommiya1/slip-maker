import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FolderKanban,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  Moon,
  Palette,
  Printer,
  Search,
  Sun,
  Users,
} from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { AgentQuickSlip } from './components/AgentQuickSlip';
import { AreaExplorer, GeoDefaults } from './components/AreaExplorer';
import { AuthModal } from './components/AuthModal';
import { CampaignManager } from './components/CampaignManager';
import { DesignStudio } from './components/DesignStudio';
import { PosThermalSlip } from './components/PosThermalSlip';
import { PrintSheetModal } from './components/PrintSheetModal';
import { SAMPLE_VOTER, SlipRenderer } from './components/SlipRenderer';
import { SpreadsheetModal } from './components/SpreadsheetModal';
import { VoterDirectory } from './components/VoterDirectory';
import { createInitialCampaign, TEMPLATES } from './data/templates';
import { AppView, AuthUser, CampaignState, Language, Voter } from './types/voter';
import { setAuthToken } from './utils/apiClient';
import {
  loadActiveCampaignId,
  loadCampaignsFromStorage,
  loadVotersFromStorage,
  saveActiveCampaignId,
  saveCampaignsToStorage,
  saveVotersToStorage,
} from './utils/storage';
import {
  DEMO_DEFAULT_AREA,
  DEMO_DEFAULT_CENTER,
  ParsedSpreadsheet,
  parseSpreadsheetFile,
} from './utils/voterParser';

interface PrintJob {
  items: Voter[];
  mode: 'slips' | 'roster' | 'pos58' | 'pos80';
}

export default function App() {
  const [view, setView] = useState<AppView>('agent');
  const [lang, setLang] = useState<Language>('bn');
  const [dark, setDark] = useState(false);

  // Unified auth state (in-memory only)
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [publishedRefreshKey, setPublishedRefreshKey] = useState(0);

  const [campaigns, setCampaigns] = useState<CampaignState[]>(() => [createInitialCampaign(1)]);
  const [activeCampaignId, setActiveCampaignId] = useState<string>('default-campaign');
  const [voters, setVoters] = useState<Voter[]>([]);
  const [activeVoterIdx, setActiveVoterIdx] = useState(0);
  const [loadedStorage, setLoadedStorage] = useState(false);

  // Undo / Redo stacks for active campaign
  const [past, setPast] = useState<CampaignState[]>([]);
  const [future, setFuture] = useState<CampaignState[]>([]);
  const lastCommittedRef = useRef<CampaignState | null>(null);

  // Modals & Print state
  const [spreadsheetData, setSpreadsheetData] = useState<ParsedSpreadsheet | null>(null);
  const [spreadsheetGeoDefaults, setSpreadsheetGeoDefaults] = useState<GeoDefaults | undefined>(
    undefined
  );
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [printModalMode, setPrintModalMode] = useState<'slips' | 'roster'>('slips');
  const [printScopeVoters, setPrintScopeVoters] = useState<Voter[] | null>(null);
  const [printScopeLabel, setPrintScopeLabel] = useState<string>('');
  const [activePrintJob, setActivePrintJob] = useState<PrintJob | null>(null);

  const t = (bn: string, en: string) => (lang === 'bn' ? bn : en);

  // Hydrate from IndexedDB on mount
  useEffect(() => {
    let mounted = true;
    Promise.all([loadCampaignsFromStorage(), loadActiveCampaignId(), loadVotersFromStorage()]).then(
      ([savedCampaigns, savedId, savedVoters]) => {
        if (!mounted) return;
        if (savedCampaigns.length > 0) {
          setCampaigns(savedCampaigns);
          const validId =
            savedId && savedCampaigns.some((c) => c.id === savedId)
              ? savedId
              : savedCampaigns[0].id;
          setActiveCampaignId(validId);
        }
        if (savedVoters.length > 0) {
          setVoters(savedVoters);
        }
        setLoadedStorage(true);
      }
    );
    return () => {
      mounted = false;
    };
  }, []);

  // Persist changes
  useEffect(() => {
    if (!loadedStorage) return;
    saveCampaignsToStorage(campaigns);
  }, [campaigns, loadedStorage]);

  useEffect(() => {
    if (!loadedStorage) return;
    saveActiveCampaignId(activeCampaignId);
  }, [activeCampaignId, loadedStorage]);

  useEffect(() => {
    if (!loadedStorage) return;
    const timer = setTimeout(() => {
      saveVotersToStorage(voters);
    }, 500);
    return () => clearTimeout(timer);
  }, [voters, loadedStorage]);

  // Dark mode root class sync
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  const activeCampaign =
    campaigns.find((c) => c.id === activeCampaignId) || campaigns[0] || createInitialCampaign(1);

  useEffect(() => {
    if (!lastCommittedRef.current || lastCommittedRef.current.id !== activeCampaign.id) {
      lastCommittedRef.current = activeCampaign;
      setPast([]);
      setFuture([]);
    }
  }, [activeCampaign]);

  const updateActiveCampaign = useCallback(
    (updater: (prev: CampaignState) => CampaignState, commitHistory = false) => {
      setCampaigns((prevList) =>
        prevList.map((c) => {
          if (c.id !== activeCampaignId) return c;
          const updated = { ...updater(c), updatedAt: Date.now() };
          if (commitHistory && lastCommittedRef.current) {
            const snap = lastCommittedRef.current;
            setPast((p) => [...p.slice(-29), snap]);
            setFuture([]);
            lastCommittedRef.current = updated;
          }
          return updated;
        })
      );
    },
    [activeCampaignId]
  );

  const commitHistory = useCallback(() => {
    if (!lastCommittedRef.current) return;
    const current = campaigns.find((c) => c.id === activeCampaignId);
    if (!current || current === lastCommittedRef.current) return;
    setPast((p) => [...p.slice(-29), lastCommittedRef.current!]);
    setFuture([]);
    lastCommittedRef.current = current;
  }, [campaigns, activeCampaignId]);

  const handleUndo = () => {
    if (past.length === 0) return;
    const prevSnapshot = past[past.length - 1];
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [activeCampaign, ...f]);
    lastCommittedRef.current = prevSnapshot;
    setCampaigns((list) => list.map((c) => (c.id === prevSnapshot.id ? prevSnapshot : c)));
  };

  const handleRedo = () => {
    if (future.length === 0) return;
    const nextSnapshot = future[0];
    setFuture((f) => f.slice(1));
    setPast((p) => [...p, activeCampaign]);
    lastCommittedRef.current = nextSnapshot;
    setCampaigns((list) => list.map((c) => (c.id === nextSnapshot.id ? nextSnapshot : c)));
  };

  const handleSelectTemplate = (tplId: number) => {
    const tpl = TEMPLATES[tplId];
    if (!tpl) return;
    updateActiveCampaign(
      (prev) => ({
        ...prev,
        tpl: tpl.id,
        ar: tpl.ar,
        ac: tpl.ac,
        bwMode: tpl.bwMode,
        frameStyle: tpl.frameStyle,
        ns: tpl.ns,
        sh: tpl.sh,
        is: tpl.is,
        placement: { ...tpl.placement },
        layout: JSON.parse(JSON.stringify(tpl.L)),
        fz: {
          ...prev.fz,
          ...(tpl.fz || {}),
          name: tpl.nf,
          info: tpl.fi,
        },
        elStyles: {},
      }),
      true
    );
  };

  const handleResetTemplate = () => {
    handleSelectTemplate(activeCampaign.tpl);
  };

  const handleAddVoters = (
    newVoters: Voter[],
    meta?: { center?: string; area?: string; ward?: string }
  ) => {
    const isIncomingDemo = newVoters.length > 0 && newVoters[0].id.startsWith('demo-');
    const wasOnlyDemo = voters.length > 0 && voters.every((v) => v.id.startsWith('demo-'));
    setVoters((prev) => {
      const onlyDemoPresent = prev.length > 0 && prev.every((v) => v.id.startsWith('demo-'));
      if (!isIncomingDemo && onlyDemoPresent) {
        return [...newVoters];
      }
      return [...prev, ...newVoters];
    });
    if (!isIncomingDemo) {
      updateActiveCampaign((prev) => {
        const cleanDemoCenter = prev.center === DEMO_DEFAULT_CENTER ? '' : prev.center;
        const cleanDemoArea = prev.area === DEMO_DEFAULT_AREA ? '' : prev.area;
        return {
          ...prev,
          center: meta?.center || cleanDemoCenter || '',
          area: meta?.area || cleanDemoArea || '',
          ward: meta?.ward || (wasOnlyDemo ? '' : prev.ward) || '',
        };
      });
    } else if (meta && (meta.center || meta.area || meta.ward)) {
      updateActiveCampaign((prev) => ({
        ...prev,
        center: meta.center || prev.center || '',
        area: meta.area || prev.area || '',
        ward: meta.ward || prev.ward || '',
      }));
    }
  };

  const handleBulkReplaceVoterText = (findText: string, replaceText: string): number => {
    if (!findText) return 0;
    let changedCount = 0;
    const fields: (keyof Voter)[] = [
      'name',
      'father',
      'mother',
      'job',
      'addr',
      'center',
      'area',
    ];
    setVoters((prev) =>
      prev.map((v) => {
        let modified = false;
        const copy = { ...v };
        for (const f of fields) {
          const curVal = copy[f];
          if (typeof curVal === 'string' && curVal.includes(findText)) {
            (copy[f] as string) = curVal.split(findText).join(replaceText);
            modified = true;
          }
        }
        if (modified) changedCount++;
        return modified ? copy : v;
      })
    );
    return changedCount;
  };

  const handleOpenSpreadsheetImport = async (file: File, geoDefaults?: GeoDefaults) => {
    try {
      const parsed = await parseSpreadsheetFile(file);
      setSpreadsheetGeoDefaults(geoDefaults);
      setSpreadsheetData(parsed);
    } catch {
      // Ignore malformed file
    }
  };

  const handleTagVotersGeo = (voterIds: Set<string> | 'all', geo: GeoDefaults): number => {
    let updated = 0;
    setVoters((prev) =>
      prev.map((v) => {
        if (voterIds !== 'all' && !voterIds.has(v.id)) return v;
        updated++;
        return {
          ...v,
          division: geo.division || v.division,
          district: geo.district || v.district,
          upazila: geo.upazila || v.upazila,
          union: geo.union || v.union,
          ward: geo.ward || v.ward,
        };
      })
    );
    return updated;
  };

  const handleDeduplicate = (): number => {
    let removed = 0;
    setVoters((prev) => {
      const seen = new Set<string>();
      const out: Voter[] = [];
      for (const v of prev) {
        const key = (v.no || `${v.name}-${v.father}`).trim();
        if (key && seen.has(key)) {
          removed++;
          continue;
        }
        if (key) seen.add(key);
        out.push(v);
      }
      return out;
    });
    return removed;
  };

  const executePrint = (items: Voter[], mode: 'slips' | 'roster' | 'pos58' | 'pos80') => {
    setActivePrintJob({ items: items.length > 0 ? items : [SAMPLE_VOTER], mode });
    setTimeout(() => {
      window.print();
    }, 350);
  };

  // Print calculations for #print-root
  const printOrientation = activePrintJob?.mode === 'roster' ? 'portrait' : activeCampaign.print.ori;
  const isLand = printOrientation === 'landscape';
  const pageW = isLand ? 297 : 210;
  const pageH = isLand ? 210 : 297;
  const n = activeCampaign.print.perPage;
  const cols = isLand ? Math.ceil(n / 2) : 2;
  const rows = Math.ceil(n / cols);
  const margin = activeCampaign.print.marginMm;
  const gap = activeCampaign.print.gapMm;
  const cellW = (pageW - margin * 2 - gap * (cols - 1)) / cols;
  const cellH = (pageH - margin * 2 - gap * (rows - 1)) / rows;
  const slipW = Math.min(cellW, cellH * activeCampaign.ar);
  const slipH = slipW / activeCampaign.ar;

  return (
    <>
      <div id="app-shell" className="min-h-screen flex flex-col bg-[#F4F5F7] dark:bg-slate-950">
        {/* Strictly adheres to 3-Zone Top Bar Contract */}
        <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Brand Wordmark */}
          <a
            href="#agent"
            onClick={(e) => {
              e.preventDefault();
              setView('agent');
            }}
            className="text-base font-extrabold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            {t('ভোটার স্লিপ স্টুডিও', 'Voter Slip Studio')}
          </a>

          {/* Zone 2: Concise Nav Links (5 max) */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {(
              [
                ['agent', t('দ্রুত স্লিপ', 'Quick Slip')],
                ['studio', t('ডিজাইন স্টুডিও', 'Design Studio')],
                ['voters', t('ভোটার তালিকা', 'Voter List')],
                ['areas', t('এলাকা অনুসন্ধান', 'Area Search')],
                ['print', t('ব্যাচ প্রিন্ট', 'Batch Print')],
              ] as [AppView, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setView(id)}
                className={`whitespace-nowrap shrink-0 pb-0.5 border-b-2 transition-colors ${
                  view === id
                    ? 'border-emerald-700 text-emerald-800 dark:border-emerald-400 dark:text-emerald-300 font-bold'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="flex items-center shrink-0">
            <button
              onClick={() => {
                setPrintScopeVoters(null);
                setPrintScopeLabel('');
                setPrintModalMode('slips');
                setPrintModalOpen(true);
              }}
              className="flex items-center gap-1.5 px-3.5 sm:px-4 py-2 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              {t('প্রিন্ট / PDF', 'Print / PDF')}
            </button>
          </div>
        </header>

        {/* Secondary Workspace Toolbar (Active Campaign + Secret Admin Unlock + Account + Language + Theme) */}
        <div className="bg-white/70 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400 min-w-0">
            <button
              onClick={() => setView('campaigns')}
              className="font-semibold text-slate-900 dark:text-slate-100 hover:text-emerald-700 truncate max-w-[160px] sm:max-w-none flex items-center gap-1"
              title={t('প্রচারণা প্রোফাইল পরিবর্তন করুন', 'Switch campaign profile')}
            >
              <FolderKanban className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span className="truncate">{activeCampaign.profileName}</span>
            </button>
            <span className="hidden sm:inline" aria-hidden="true">·</span>
            <span className="hidden sm:inline tabular-nums">
              {voters.length > 0
                ? t(`${voters.length} জন ভোটার (ডিভাইস)`, `${voters.length} local voters`)
                : t('সার্ভার ও ডিভাইস মোড', 'Server & Device Mode')}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 ml-auto">
            {authUser?.role === 'admin' && (
              <button
                onClick={() => setView('admin')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                  view === 'admin'
                    ? 'bg-slate-900 text-white'
                    : 'bg-emerald-700 text-white hover:bg-emerald-800'
                }`}
              >
                <Lock className="w-3 h-3" />
                {t('অ্যাডমিন প্যানেল', 'Admin Panel')}
              </button>
            )}

            {authUser ? (
              <div className="flex items-center gap-1.5 px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px]">
                <span className="font-bold text-emerald-800 dark:text-emerald-300 truncate max-w-[90px]">
                  @{authUser.username}
                </span>
                <button
                  onClick={() => {
                    setAuthToken(null);
                    setAuthUser(null);
                    if (view === 'admin') setView('agent');
                  }}
                  title={t('লগআউট', 'Logout')}
                  className="text-slate-500 hover:text-rose-600"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setAuthModalOpen(true)}
                className="flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <LogIn className="w-3 h-3 text-emerald-700 dark:text-emerald-400" />
                {t('লগইন', 'Login')}
              </button>
            )}

            <button
              onClick={() => setLang((l) => (l === 'bn' ? 'en' : 'bn'))}
              className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {lang === 'bn' ? 'EN' : 'বাংলা'}
            </button>
            <button
              onClick={() => setDark((d) => !d)}
              aria-label="Toggle theme"
              className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {dark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Main Workspace Container (extra bottom padding on mobile for sticky bottom nav) */}
        <main className="flex-1 max-w-[1440px] w-full mx-auto p-3 sm:p-5 pb-24 md:pb-6">
          {view === 'agent' && (
            <AgentQuickSlip
              key={publishedRefreshKey}
              campaign={activeCampaign}
              localVoters={voters}
              lang={lang}
              onOpenDesignStudio={() => setView('studio')}
              onUpdateCenter={(centerVal) =>
                updateActiveCampaign((p) => ({ ...p, center: centerVal }), true)
              }
              onPrintPos={(voter, widthMm) =>
                executePrint([voter], widthMm === 58 ? 'pos58' : 'pos80')
              }
              onPrintA4Single={(voter) => executePrint([voter], 'slips')}
            />
          )}

          {view === 'admin' && authUser?.role === 'admin' && (
            <AdminPanel
              authUser={authUser}
              lang={lang}
              onDatasetsChanged={() => setPublishedRefreshKey((k) => k + 1)}
            />
          )}
          {view === 'studio' && (
            <DesignStudio
              campaign={activeCampaign}
              voters={voters}
              lang={lang}
              activeIndex={activeVoterIdx}
              canUndo={past.length > 0}
              canRedo={future.length > 0}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onChangeCampaign={updateActiveCampaign}
              onCommitHistory={commitHistory}
              onSelectTemplate={handleSelectTemplate}
              onResetTemplate={handleResetTemplate}
              onSaveCampaign={() => saveCampaignsToStorage(campaigns)}
              onAddVoters={handleAddVoters}
              onSetActiveIndex={setActiveVoterIdx}
              onOpenVotersView={() => setView('voters')}
              onOpenPrintModal={() => {
                setPrintScopeVoters(null);
                setPrintScopeLabel('');
                setPrintModalMode('slips');
                setPrintModalOpen(true);
              }}
              onOpenSpreadsheetImport={(f) => handleOpenSpreadsheetImport(f)}
            />
          )}

          {view === 'areas' && (
            <AreaExplorer
              voters={voters}
              campaign={activeCampaign}
              lang={lang}
              onAddVoters={handleAddVoters}
              onTagVotersGeo={handleTagVotersGeo}
              onApplyAreaToCampaign={(patch) =>
                updateActiveCampaign(
                  (p) => ({
                    ...p,
                    area: patch.area !== undefined ? patch.area : p.area,
                    ward: patch.ward !== undefined ? patch.ward : p.ward,
                    center: patch.center !== undefined ? patch.center : p.center,
                  }),
                  true
                )
              }
              onPreviewSlip={(idx) => {
                setActiveVoterIdx(idx);
                setView('studio');
              }}
              onPrintFiltered={(filtered, label) => {
                setPrintScopeVoters(filtered);
                setPrintScopeLabel(label);
                setPrintModalMode('slips');
                setPrintModalOpen(true);
              }}
              onOpenSpreadsheetImport={(f, geo) => handleOpenSpreadsheetImport(f, geo)}
            />
          )}

          {view === 'voters' && (
            <VoterDirectory
              voters={voters}
              campaign={activeCampaign}
              lang={lang}
              onAddVoters={handleAddVoters}
              onUpdateVoter={(id, patch) =>
                setVoters((prev) => prev.map((v) => (v.id === id ? { ...v, ...patch } : v)))
              }
              onDeleteVoter={(id) =>
                setVoters((prev) => prev.filter((v) => v.id !== id))
              }
              onClearAll={() => {
                setVoters([]);
                setActiveVoterIdx(0);
                updateActiveCampaign((prev) => ({
                  ...prev,
                  center: prev.center === DEMO_DEFAULT_CENTER ? '' : prev.center,
                  area: prev.area === DEMO_DEFAULT_AREA ? '' : prev.area,
                }));
              }}
              onDeduplicate={handleDeduplicate}
              onBulkReplaceText={handleBulkReplaceVoterText}
              onReplaceAllVoters={setVoters}
              onPreviewSlip={(idx) => {
                setActiveVoterIdx(idx);
                setView('studio');
              }}
              onOpenSpreadsheetImport={(f) => handleOpenSpreadsheetImport(f)}
              onOpenPrintModal={() => {
                setPrintScopeVoters(null);
                setPrintScopeLabel('');
                setPrintModalMode('slips');
                setPrintModalOpen(true);
              }}
            />
          )}

          {view === 'campaigns' && (
            <CampaignManager
              campaigns={campaigns}
              activeCampaign={activeCampaign}
              voters={voters}
              lang={lang}
              onSwitchCampaign={(id) => {
                setActiveCampaignId(id);
                setView('studio');
              }}
              onCreateCampaign={(name) => {
                const created = {
                  ...createInitialCampaign(1),
                  id: `camp-${Date.now()}`,
                  profileName: name,
                };
                setCampaigns((prev) => [...prev, created]);
                setActiveCampaignId(created.id);
              }}
              onDuplicateCampaign={(c) => {
                const copy: CampaignState = {
                  ...JSON.parse(JSON.stringify(c)),
                  id: `camp-${Date.now()}`,
                  profileName: `${c.profileName} (কপি)`,
                  updatedAt: Date.now(),
                };
                setCampaigns((prev) => [...prev, copy]);
                setActiveCampaignId(copy.id);
              }}
              onDeleteCampaign={(id) => {
                setCampaigns((prev) => {
                  const next = prev.filter((c) => c.id !== id);
                  if (activeCampaignId === id && next[0]) {
                    setActiveCampaignId(next[0].id);
                  }
                  return next;
                });
              }}
              onRenameCampaign={(id, name) =>
                setCampaigns((prev) =>
                  prev.map((c) => (c.id === id ? { ...c, profileName: name } : c))
                )
              }
              onImportBundle={(bundle) => {
                if (Array.isArray(bundle.campaigns) && bundle.campaigns.length > 0) {
                  setCampaigns(bundle.campaigns);
                  setActiveCampaignId(bundle.campaigns[0].id);
                }
                if (Array.isArray(bundle.voters)) {
                  setVoters(bundle.voters);
                }
              }}
              onPrintRoster={() => {
                setPrintModalMode('roster');
                setPrintModalOpen(true);
              }}
            />
          )}

          {view === 'print' && (
            <PrintSheetModal
              campaign={activeCampaign}
              voters={voters}
              lang={lang}
              initialMode="slips"
              isStandaloneView
              onExecutePrint={executePrint}
              onToggleBwMode={(bw) => updateActiveCampaign((p) => ({ ...p, bwMode: bw }), true)}
            />
          )}
        </main>

        {/* Mobile App-Style Sticky Bottom Navigation */}
        <nav className="fixed bottom-0 inset-x-0 z-40 md:hidden bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 grid grid-flow-col auto-cols-fr">
          {(
            [
              ['agent', t('দ্রুত স্লিপ', 'Slip'), Search],
              ['studio', t('ডিজাইন', 'Design'), Palette],
              ['voters', t('ভোটার', 'Voters'), Users],
              ['areas', t('এলাকা', 'Areas'), MapPin],
              ['print', t('প্রিন্ট', 'Print'), Printer],
              ...(authUser?.role === 'admin'
                ? [['admin', t('অ্যাডমিন', 'Admin'), Lock] as [AppView, string, typeof Search]]
                : []),
            ] as [AppView, string, typeof Search][]
          ).map(([id, label, Icon]) => {
            const active = view === id;
            return (
              <button
                key={id}
                onClick={() => setView(id)}
                className={`py-2 px-1 flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors ${
                  active
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Unified Login / Secret Admin Unlock Modal */}
      {authModalOpen && (
        <AuthModal
          lang={lang}
          onClose={() => setAuthModalOpen(false)}
          onSuccess={(user) => {
            setAuthUser(user);
            setAuthModalOpen(false);
            if (user.role === 'admin') {
              setView('admin');
            }
          }}
        />
      )}

      {/* Spreadsheet Column Mapper Modal */}
      {spreadsheetData && (
        <SpreadsheetModal
          parsed={spreadsheetData}
          lang={lang}
          defaultCenter={activeCampaign.center}
          defaultArea={activeCampaign.area}
          defaultWard={activeCampaign.ward}
          geoDefaults={spreadsheetGeoDefaults}
          onClose={() => {
            setSpreadsheetData(null);
            setSpreadsheetGeoDefaults(undefined);
          }}
          onImport={(imported) => {
            handleAddVoters(imported);
            if (!spreadsheetGeoDefaults) setView('voters');
          }}
        />
      )}

      {/* Batch Print Modal */}
      {printModalOpen && (
        <PrintSheetModal
          campaign={activeCampaign}
          voters={printScopeVoters ?? voters}
          lang={lang}
          initialMode={printModalMode}
          scopeLabel={printScopeLabel}
          onClose={() => {
            setPrintModalOpen(false);
            setPrintScopeVoters(null);
            setPrintScopeLabel('');
          }}
          onExecutePrint={executePrint}
          onToggleBwMode={(bw) => updateActiveCampaign((p) => ({ ...p, bwMode: bw }), true)}
        />
      )}

      {/* Dynamic @page orientation CSS (Supports A4 & 58mm / 80mm POS thermal printers) */}
      <style>{
        activePrintJob?.mode === 'pos58'
          ? `@page { size: 58mm auto; margin: 1.5mm; }`
          : activePrintJob?.mode === 'pos80'
          ? `@page { size: 80mm auto; margin: 2mm; }`
          : `@page { size: A4 ${printOrientation}; margin: 0; }`
      }</style>

      {/* Hidden A4 / POS Thermal Print Output DOM */}
      <div id="print-root">
        {(activePrintJob?.mode === 'pos58' || activePrintJob?.mode === 'pos80') &&
          activePrintJob.items.map((voter, idx) => (
            <div key={`${voter.id}-${idx}`} className="pos-print-page bg-white">
              <PosThermalSlip
                campaign={activeCampaign}
                voter={voter}
                widthMm={activePrintJob.mode === 'pos58' ? 58 : 80}
              />
            </div>
          ))}

        {activePrintJob?.mode === 'slips' &&
          Array.from({ length: Math.ceil(activePrintJob.items.length / n) }).map((_, sheetIdx) => {
            const slice = activePrintJob.items.slice(sheetIdx * n, (sheetIdx + 1) * n);
            return (
              <div
                key={sheetIdx}
                className="print-sheet bg-white grid overflow-hidden"
                style={{
                  width: `${pageW}mm`,
                  height: `${pageH}mm`,
                  padding: `${margin}mm`,
                  gap: `${gap}mm`,
                  gridTemplateColumns: `repeat(${cols}, 1fr)`,
                  gridTemplateRows: `repeat(${rows}, 1fr)`,
                }}
              >
                {slice.map((voter, i) => (
                  <div
                    key={`${voter.id}-${i}`}
                    style={{
                      width: `${slipW}mm`,
                      height: `${slipH}mm`,
                      placeSelf: 'center',
                      position: 'relative',
                    }}
                  >
                    {activeCampaign.print.cutMarks && (
                      <div
                        style={{
                          position: 'absolute',
                          inset: '-1mm',
                          border: '0.25mm dashed #94a3b8',
                          pointerEvents: 'none',
                        }}
                      />
                    )}
                    <SlipRenderer
                      campaign={activeCampaign}
                      voter={voter}
                      unitValue={`${slipW / 100}mm`}
                      editable={false}
                      showSlipBorder={activeCampaign.print.slipBorder}
                    />
                  </div>
                ))}
              </div>
            );
          })}

        {activePrintJob?.mode === 'roster' &&
          Array.from({ length: Math.ceil(activePrintJob.items.length / 30) }).map((_, pageIdx) => {
            const rowsSlice = activePrintJob.items.slice(pageIdx * 30, (pageIdx + 1) * 30);
            return (
              <div
                key={pageIdx}
                className="print-roster-page bg-white text-black"
                style={{
                  width: '210mm',
                  minHeight: '297mm',
                  padding: '10mm 12mm',
                  fontFamily: "'Noto Sans Bengali', sans-serif",
                }}
              >
                <div className="border-b-2 border-black pb-2 mb-3 flex items-center justify-between">
                  <div>
                    <div className="text-base font-extrabold">{activeCampaign.txt.name}</div>
                    <div className="text-xs">
                      {activeCampaign.txt.pos} · কেন্দ্র: {activeCampaign.center || 'সকল'} ·
                      ওয়ার্ড: {activeCampaign.ward || 'সকল'}
                    </div>
                  </div>
                  <div className="text-right text-xs font-bold tabular-nums">
                    কর্মী ও পোলিং এজেন্ট রেজিস্টার · পৃষ্ঠা {pageIdx + 1}
                  </div>
                </div>
                <table className="w-full text-[11px] border-collapse border border-slate-500">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-500 px-2 py-1 text-left w-12">ক্রমিক</th>
                      <th className="border border-slate-500 px-2 py-1 text-left">ভোটারের নাম</th>
                      <th className="border border-slate-500 px-2 py-1 text-left">ভোটার নং</th>
                      <th className="border border-slate-500 px-2 py-1 text-left">পিতা / স্বামী</th>
                      <th className="border border-slate-500 px-2 py-1 text-center w-16">স্লিপ</th>
                      <th className="border border-slate-500 px-2 py-1 text-center w-16">ভোট</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rowsSlice.map((v, idx) => (
                      <tr key={`${v.id}-${idx}`}>
                        <td className="border border-slate-400 px-2 py-1 tabular-nums">{v.sl}</td>
                        <td className="border border-slate-400 px-2 py-1 font-semibold">{v.name}</td>
                        <td className="border border-slate-400 px-2 py-1 font-mono-tabular">
                          {v.no}
                        </td>
                        <td className="border border-slate-400 px-2 py-1">{v.father}</td>
                        <td className="border border-slate-400 px-2 py-1 text-center">☐</td>
                        <td className="border border-slate-400 px-2 py-1 text-center">☐</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })}
      </div>
    </>
  );
}
