import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.ts';
import { type Db, openDb } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';

export interface ApiResponse {
  status: number;
  // Tests assert on the shape, so the body is deliberately untyped
  body: any;
}

export type ApiCall = (path: string, init?: RequestInit) => Promise<ApiResponse>;

export interface TestApp {
  /** Direct database access, for checking what was really stored */
  db: Db;
  /** Calls the API: `api('/dishes')`, `api('/dishes', { method: 'POST', body: JSON.stringify(...) })` */
  api: ApiCall;
  close: () => void;
}

/**
 * Starts the real Express app on a random port, backed by its own in-memory
 * database, so every test file (or test) is isolated from the others and from
 * the development database.
 *
 * `seed: false` starts with empty tables.
 */
export async function startTestApp({ seed = true }: { seed?: boolean } = {}): Promise<TestApp> {
  const db = openDb(':memory:');
  if (seed) seedDatabase(db);

  const server = createApp(db).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://localhost:${(server.address() as AddressInfo).port}/api`;

  return {
    db,
    api: async (path, init) => {
      const res = await fetch(baseUrl + path, { ...init, headers: { 'Content-Type': 'application/json', ...init?.headers } });
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null };
    },
    close: () => {
      server.close();
      db.close();
    },
  };
}

/** Runs `run` against a freshly seeded app and shuts it down afterwards. */
export async function withFreshApi(run: (call: ApiCall, db: Db) => Promise<void>, options?: { seed?: boolean }): Promise<void> {
  const app = await startTestApp(options);
  try {
    await run(app.api, app.db);
  } finally {
    app.close();
  }
}

/** Like withFreshApi, but hands over a shortcut for the menu suggestions query string. */
export async function withFreshApp(run: (menu: (query: string) => Promise<ApiResponse>) => Promise<void>): Promise<void> {
  await withFreshApi((call) => run((query) => call(`/menu/suggestions?${query}`)));
}

export const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });
export const put = (body: unknown): RequestInit => ({ method: 'PUT', body: JSON.stringify(body) });
export const patch = (body: unknown): RequestInit => ({ method: 'PATCH', body: JSON.stringify(body) });

/** Menu option names, e.g. ["Curd Rice + Cucumber Raita", "Dal Tadka with Rice"]. */
export const names = (options: any[]): string[] => options.map((option) => option.dishes.map((dish: any) => dish.name).join(' + '));
