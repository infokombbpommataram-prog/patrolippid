import {
  DriveClient,
  ServiceAccountCredentials,
  SheetsClient,
  SheetsPpidRepository,
  DatabaseBundle
} from '@ppid/data';
import { Env } from './env';

const CACHE_TTL_MS = 30_000;
const cache = new Map<string, { at: number; db: DatabaseBundle }>();

export function createRepo(env: Env): {
  repo: SheetsPpidRepository;
  drive: DriveClient;
} {
  if (!env.GOOGLE_SERVICE_ACCOUNT_JSON || !env.SHEET_ID) {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON dan SHEET_ID wajib diatur');
  }
  const creds = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON) as ServiceAccountCredentials;
  const sheets = new SheetsClient(creds, env.SHEET_ID);
  return { repo: new SheetsPpidRepository(sheets), drive: new DriveClient(creds) };
}

export async function loadDatabase(env: Env, force = false): Promise<DatabaseBundle> {
  const key = env.SHEET_ID || 'default';
  const cached = cache.get(key);
  if (!force && cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.db;
  }
  const { repo } = createRepo(env);
  const db = await repo.loadAll();
  cache.set(key, { at: Date.now(), db });
  return db;
}

export function invalidateDatabase(env: Env): void {
  cache.delete(env.SHEET_ID || 'default');
}
