export type ActivityLevel = 0 | 1 | 2 | 3 | 4;
export type Activity = readonly ActivityLevel[];

export const DEFAULT_ACTIVITY: Activity = [1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 2, 1, 1, 1];

export type PaceLabel = 'CALM' | 'STEADY' | 'ACTIVE' | 'SURGE';

export function parseActivity(raw: string): Activity {
  const parts = raw.split(',').map((s) => s.trim());
  if (parts.length !== 14) {
    throw new Error(`expected 14 comma-separated levels, got ${parts.length}`);
  }
  const levels: ActivityLevel[] = parts.map((p) => {
    const n = Number(p);
    if (!Number.isInteger(n) || n < 0 || n > 4) {
      throw new Error(`activity level must be 0..4, got ${JSON.stringify(p)}`);
    }
    return n as ActivityLevel;
  });
  return levels;
}

export function activityEnergy(activity: Activity): number {
  const sum = activity.reduce<number>((acc, v) => acc + v, 0);
  // Normalize to [0, 1], with a gentle floor so calm weeks still feel alive
  return Math.min(1, sum / 36);
}

export function paceOf(activity: Activity): PaceLabel {
  const sum = activity.reduce<number>((acc, v) => acc + v, 0);
  if (sum <= 8) return 'CALM';
  if (sum <= 18) return 'STEADY';
  if (sum <= 30) return 'ACTIVE';
  return 'SURGE';
}

export function formatRevDate(seed: number): string {
  const s = String(seed);
  if (!/^\d{8}$/.test(s)) {
    throw new Error(`seed must be YYYYMMDD, got ${seed}`);
  }
  return `${s.slice(0, 4)}.${s.slice(4, 6)}.${s.slice(6, 8)}`;
}
