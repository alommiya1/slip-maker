import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'voter_studio.db');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL,
    phone TEXT DEFAULT '',
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS datasets (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    division TEXT DEFAULT '',
    district TEXT NOT NULL,
    upazila TEXT DEFAULT '',
    union_name TEXT DEFAULT '',
    ward TEXT DEFAULT '',
    center TEXT DEFAULT '',
    gender TEXT DEFAULT 'mixed',
    voter_count INTEGER NOT NULL DEFAULT 0,
    uploaded_by TEXT DEFAULT '',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS voters (
    id TEXT PRIMARY KEY,
    dataset_id TEXT NOT NULL,
    sl TEXT DEFAULT '',
    name TEXT NOT NULL,
    voter_no TEXT NOT NULL,
    father TEXT DEFAULT '',
    mother TEXT DEFAULT '',
    job TEXT DEFAULT '',
    dob TEXT DEFAULT '',
    addr TEXT DEFAULT '',
    gender TEXT DEFAULT 'male',
    center TEXT DEFAULT '',
    area TEXT DEFAULT '',
    ward TEXT DEFAULT '',
    division TEXT DEFAULT '',
    district TEXT DEFAULT '',
    upazila TEXT DEFAULT '',
    union_name TEXT DEFAULT '',
    search_norm TEXT DEFAULT '',
    created_at INTEGER NOT NULL,
    FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_voters_dataset ON voters(dataset_id);
  CREATE INDEX IF NOT EXISTS idx_voters_geo ON voters(district, upazila, ward);
  CREATE INDEX IF NOT EXISTS idx_voters_no ON voters(voter_no);
`);

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';

export function normalizeDigitsAndText(input: string): string {
  return (input || '')
    .replace(/[০-৯]/g, (ch) => {
      const idx = BN_DIGITS.indexOf(ch);
      return idx >= 0 ? String(idx) : ch;
    })
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (m) => `\\${m}`);
}

export interface DbVoterInput {
  id?: string;
  sl?: string;
  name: string;
  no: string;
  father?: string;
  mother?: string;
  job?: string;
  dob?: string;
  addr?: string;
  gender?: string;
  center?: string;
  area?: string;
  ward?: string;
  division?: string;
  district?: string;
  upazila?: string;
  union?: string;
}

export interface DatasetCreateInput {
  id: string;
  title: string;
  division: string;
  district: string;
  upazila: string;
  unionName: string;
  ward: string;
  center: string;
  gender: string;
  uploadedBy: string;
}

export function insertDatasetAndVoters(dataset: DatasetCreateInput, voters: DbVoterInput[]): number {
  const now = Date.now();
  const insertDatasetStmt = db.prepare(`
    INSERT INTO datasets (
      id, title, division, district, upazila, union_name, ward, center, gender, voter_count, uploaded_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN');
  try {
    insertDatasetStmt.run(
      dataset.id,
      dataset.title,
      dataset.division,
      dataset.district,
      dataset.upazila,
      dataset.unionName,
      dataset.ward,
      dataset.center,
      dataset.gender,
      0,
      dataset.uploadedBy,
      now
    );
    const inserted = insertVotersBatchInternal(dataset.id, dataset, voters, now);
    db.prepare(`UPDATE datasets SET voter_count = ? WHERE id = ?`).run(inserted, dataset.id);
    db.exec('COMMIT');
    return inserted;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function appendVotersToDataset(datasetId: string, voters: DbVoterInput[]): number {
  const row = db
    .prepare(`SELECT id, division, district, upazila, union_name, ward, center FROM datasets WHERE id = ?`)
    .get(datasetId) as
    | {
        id: string;
        division: string;
        district: string;
        upazila: string;
        union_name: string;
        ward: string;
        center: string;
      }
    | undefined;

  if (!row) {
    throw new Error('Dataset not found');
  }

  const now = Date.now();
  db.exec('BEGIN');
  try {
    const inserted = insertVotersBatchInternal(
      datasetId,
      {
        division: row.division,
        district: row.district,
        upazila: row.upazila,
        unionName: row.union_name,
        ward: row.ward,
        center: row.center,
      },
      voters,
      now
    );
    db.prepare(`UPDATE datasets SET voter_count = voter_count + ? WHERE id = ?`).run(inserted, datasetId);
    db.exec('COMMIT');
    return inserted;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function insertVotersBatchInternal(
  datasetId: string,
  meta: {
    division: string;
    district: string;
    upazila: string;
    unionName: string;
    ward: string;
    center: string;
  },
  voters: DbVoterInput[],
  now: number
): number {
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO voters (
      id, dataset_id, sl, name, voter_no, father, mother, job, dob, addr, gender,
      center, area, ward, division, district, upazila, union_name, search_norm, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let count = 0;
  for (let i = 0; i < voters.length; i++) {
    const v = voters[i];
    const name = String(v.name || '').trim().slice(0, 140);
    const voterNo = String(v.no || '').trim().slice(0, 40);
    if (!name && !voterNo) continue;

    const sl = String(v.sl || '').trim().slice(0, 20);
    const father = String(v.father || '').trim().slice(0, 140);
    const mother = String(v.mother || '').trim().slice(0, 140);
    const job = String(v.job || '').trim().slice(0, 80);
    const dob = String(v.dob || '').trim().slice(0, 30);
    const addr = String(v.addr || '').trim().slice(0, 240);
    const gender = v.gender === 'female' ? 'female' : v.gender === 'other' ? 'other' : 'male';
    const center = String(v.center || meta.center || '').trim().slice(0, 160);
    const area = String(v.area || v.union || meta.unionName || '').trim().slice(0, 120);
    const ward = String(v.ward || meta.ward || '').trim().slice(0, 24);
    const division = String(v.division || meta.division || '').trim().slice(0, 60);
    const district = String(v.district || meta.district || '').trim().slice(0, 60);
    const upazila = String(v.upazila || meta.upazila || '').trim().slice(0, 80);
    const unionName = String(v.union || meta.unionName || '').trim().slice(0, 80);
    const rowId = `${datasetId}-${count}-${voterNo || i}-${Math.random().toString(36).slice(2, 7)}`;

    const searchNorm = normalizeDigitsAndText(
      `${sl} ${name} ${voterNo} ${father} ${mother} ${addr} ${center} ${area} ${ward} ${upazila} ${district}`
    );

    stmt.run(
      rowId,
      datasetId,
      sl,
      name,
      voterNo,
      father,
      mother,
      job,
      dob,
      addr,
      gender,
      center,
      area,
      ward,
      division,
      district,
      upazila,
      unionName,
      searchNorm,
      now
    );
    count++;
  }
  return count;
}

export function getPublishedDistrictSummaries() {
  const rows = db
    .prepare(
      `
      SELECT district, division, upazila, COUNT(*) as dataset_count, COALESCE(SUM(voter_count), 0) as voter_count
      FROM datasets
      GROUP BY district, division, upazila
      ORDER BY voter_count DESC
    `
    )
    .all() as Array<{
    district: string;
    division: string;
    upazila: string;
    dataset_count: number;
    voter_count: number;
  }>;

  const map = new Map<
    string,
    {
      district: string;
      division: string;
      datasetCount: number;
      voterCount: number;
      upazilas: string[];
    }
  >();

  for (const r of rows) {
    const key = r.district || 'অনির্ধারিত';
    const existing = map.get(key) || {
      district: key,
      division: r.division || '',
      datasetCount: 0,
      voterCount: 0,
      upazilas: [],
    };
    existing.datasetCount += Number(r.dataset_count || 0);
    existing.voterCount += Number(r.voter_count || 0);
    if (r.upazila && !existing.upazilas.includes(r.upazila)) {
      existing.upazilas.push(r.upazila);
    }
    if (!existing.division && r.division) existing.division = r.division;
    map.set(key, existing);
  }

  return Array.from(map.values());
}

export function searchPublishedVoters(params: {
  district?: string;
  upazila?: string;
  union?: string;
  ward?: string;
  datasetId?: string;
  q?: string;
  limit?: number;
  offset?: number;
}) {
  const clauses: string[] = [];
  const bindings: Array<string | number> = [];

  if (params.datasetId && params.datasetId.trim()) {
    clauses.push('dataset_id = ?');
    bindings.push(params.datasetId.trim());
  }
  if (params.district && params.district.trim()) {
    clauses.push('district = ?');
    bindings.push(params.district.trim());
  }
  if (params.upazila && params.upazila.trim()) {
    clauses.push('upazila = ?');
    bindings.push(params.upazila.trim());
  }
  if (params.union && params.union.trim()) {
    const uLike = `%${escapeLike(params.union.trim().toLowerCase())}%`;
    clauses.push(`(LOWER(union_name) LIKE ? ESCAPE '\\' OR LOWER(area) LIKE ? ESCAPE '\\')`);
    bindings.push(uLike, uLike);
  }
  if (params.ward && params.ward.trim()) {
    const rawWard = params.ward.trim();
    const asciiWard = normalizeDigitsAndText(rawWard);
    clauses.push(`(ward = ? OR REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(ward,'০','0'),'১','1'),'২','2'),'৩','3'),'৪','4'),'৫','5'),'৬','6'),'৭','7'),'৮','8'),'৯','9') = ?)`);
    bindings.push(rawWard, asciiWard);
  }
  if (params.q && params.q.trim()) {
    const tokens = normalizeDigitsAndText(params.q)
      .split(' ')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 5);
    for (const tok of tokens) {
      clauses.push(`search_norm LIKE ? ESCAPE '\\'`);
      bindings.push(`%${escapeLike(tok)}%`);
    }
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(100, Math.max(1, Number(params.limit || 50)));
  const offset = Math.max(0, Number(params.offset || 0));

  const countRow = db
    .prepare(`SELECT COUNT(*) as total FROM voters ${whereSql}`)
    .get(...bindings) as { total: number };

  const rows = db
    .prepare(
      `
      SELECT id, sl, name, voter_no as no, father, mother, job, dob, addr, gender,
             center, area, ward, division, district, upazila, union_name as "union"
      FROM voters
      ${whereSql}
      ORDER BY created_at DESC, sl ASC
      LIMIT ? OFFSET ?
    `
    )
    .all(...bindings, limit, offset);

  return {
    total: Number(countRow?.total || 0),
    voters: rows,
  };
}
