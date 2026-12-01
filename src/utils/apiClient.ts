import { AuthUser, DistrictSummary, PublishedDataset, Voter } from '../types/voter';

let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null) {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

async function apiJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }

  const res = await fetch(url, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function fetchAuthStatus(): Promise<{
  adminConfigured: boolean;
  hasEnvAdmin: boolean;
}> {
  return apiJson('/api/auth/status');
}

export async function loginAccount(
  username: string,
  password: string
): Promise<{ token: string; user: AuthUser }> {
  const res = await apiJson<{ token: string; user: AuthUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  setAuthToken(res.token);
  return res;
}

export async function registerUserAccount(params: {
  username: string;
  password: string;
  displayName: string;
  phone?: string;
}): Promise<{ token: string; user: AuthUser }> {
  const res = await apiJson<{ token: string; user: AuthUser }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  setAuthToken(res.token);
  return res;
}

export async function claimFirstRunAdmin(params: {
  username: string;
  password: string;
  displayName?: string;
}): Promise<{ token: string; user: AuthUser }> {
  const res = await apiJson<{ token: string; user: AuthUser }>('/api/auth/setup-admin', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  setAuthToken(res.token);
  return res;
}

export async function fetchPublishedDistricts(): Promise<{
  totalVoters: number;
  districts: DistrictSummary[];
}> {
  return apiJson('/api/voters/districts');
}

export async function searchServerVoters(params: {
  q?: string;
  district?: string;
  upazila?: string;
  union?: string;
  ward?: string;
  datasetId?: string;
  limit?: number;
  offset?: number;
}): Promise<{ total: number; voters: Voter[] }> {
  const qs = new URLSearchParams();
  if (params.q) qs.set('q', params.q);
  if (params.district) qs.set('district', params.district);
  if (params.upazila) qs.set('upazila', params.upazila);
  if (params.union) qs.set('union', params.union);
  if (params.ward) qs.set('ward', params.ward);
  if (params.datasetId) qs.set('datasetId', params.datasetId);
  if (params.limit !== undefined) qs.set('limit', String(params.limit));
  if (params.offset !== undefined) qs.set('offset', String(params.offset));
  return apiJson(`/api/voters/search?${qs.toString()}`);
}

export async function fetchAdminDatasets(): Promise<{
  datasets: PublishedDataset[];
  districts: DistrictSummary[];
  totalUsers: number;
  totalVoters: number;
}> {
  return apiJson('/api/admin/datasets');
}

export async function publishAdminDatasetChunked(
  meta: {
    title: string;
    division: string;
    district: string;
    upazila: string;
    unionName: string;
    ward: string;
    center: string;
    gender: string;
  },
  voters: Voter[],
  onProgress?: (uploaded: number, total: number) => void
): Promise<{ datasetId: string; totalInserted: number }> {
  const CHUNK_SIZE = 800;
  const firstBatch = voters.slice(0, CHUNK_SIZE);
  const firstRes = await apiJson<{ datasetId: string; inserted: number }>('/api/admin/datasets', {
    method: 'POST',
    body: JSON.stringify({ ...meta, voters: firstBatch }),
  });

  let totalInserted = firstRes.inserted;
  onProgress?.(Math.min(voters.length, CHUNK_SIZE), voters.length);

  for (let i = CHUNK_SIZE; i < voters.length; i += CHUNK_SIZE) {
    const chunk = voters.slice(i, i + CHUNK_SIZE);
    const appendRes = await apiJson<{ datasetId: string; inserted: number }>(
      `/api/admin/datasets/${encodeURIComponent(firstRes.datasetId)}/append`,
      {
        method: 'POST',
        body: JSON.stringify({ voters: chunk }),
      }
    );
    totalInserted += appendRes.inserted;
    onProgress?.(Math.min(voters.length, i + chunk.length), voters.length);
  }

  return { datasetId: firstRes.datasetId, totalInserted };
}

export async function deleteAdminDataset(datasetId: string): Promise<void> {
  await apiJson(`/api/admin/datasets/${encodeURIComponent(datasetId)}`, {
    method: 'DELETE',
  });
}

export async function fetchAdminUsers(): Promise<{
  users: Array<{
    id: number;
    username: string;
    displayName: string;
    phone: string;
    role: string;
    createdAt: number;
  }>;
}> {
  return apiJson('/api/admin/users');
}
