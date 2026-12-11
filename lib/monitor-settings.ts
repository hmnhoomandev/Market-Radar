import type { Connection } from './data/db';
import type { EmailSection } from './metrics/pulse-message';
import type { Frequency } from './metrics/pulse-calendar';

export type PulseSettings = { frequencies: Frequency[]; recipients: string[]; paused: boolean; sections?: EmailSection[] };
export type PolicyRules = { include: string[]; exclude: string[]; priority: string[] };

export const defaultPolicy: PolicyRules = { include: [], exclude: [], priority: [] };
export const defaultPulse: PulseSettings = { frequencies: ['weekly'], recipients: [], paused: true };
export const emailPattern = /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/;

export async function monitorSettings<T>(db: Connection, key: string, fallback: T): Promise<T> {
  return (await db.query<{ settings: T }>('SELECT settings FROM radar_monitor_settings WHERE key = $1', [key]))
    .rows[0]?.settings ?? fallback;
}

export async function saveMonitorSettings(db: Connection, key: string, settings: PulseSettings | PolicyRules) {
  await db.query(`INSERT INTO radar_monitor_settings(key, settings) VALUES ($1, $2::jsonb)
    ON CONFLICT (key) DO UPDATE SET settings = excluded.settings, updated_at = now()`, [key, JSON.stringify(settings)]);
}
