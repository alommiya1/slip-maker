import { CampaignState, Voter } from '../types/voter';

const DB_NAME = 'VoterSlipStudioDB';
const DB_VERSION = 1;
const STORE_NAME = 'app_data';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function idbSet<T>(key: string, val: T): Promise<void> {
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(val, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Fallback ignored
  }
}

export async function loadVotersFromStorage(): Promise<Voter[]> {
  return (await idbGet<Voter[]>('voters')) || [];
}

export async function saveVotersToStorage(voters: Voter[]): Promise<void> {
  await idbSet('voters', voters);
}

export async function loadCampaignsFromStorage(): Promise<CampaignState[]> {
  return (await idbGet<CampaignState[]>('campaigns')) || [];
}

export async function saveCampaignsToStorage(campaigns: CampaignState[]): Promise<void> {
  await idbSet('campaigns', campaigns);
}

export async function loadActiveCampaignId(): Promise<string | null> {
  return await idbGet<string>('activeCampaignId');
}

export async function saveActiveCampaignId(id: string): Promise<void> {
  await idbSet('activeCampaignId', id);
}
