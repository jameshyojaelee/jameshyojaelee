import fs from 'node:fs';

interface ContributionDay {
  date: string;
  contributionCount: number;
  contributionLevel: 'NONE' | 'FIRST_QUARTILE' | 'SECOND_QUARTILE' | 'THIRD_QUARTILE' | 'FOURTH_QUARTILE';
}

interface CalendarResponse {
  data?: {
    user?: {
      contributionsCollection?: {
        contributionCalendar?: {
          weeks?: Array<{ contributionDays: ContributionDay[] }>;
        };
      };
    };
  };
}

const LEVEL_MAP: Record<ContributionDay['contributionLevel'], number> = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4,
};

const filePath = process.argv[2];
if (!filePath) {
  console.error('usage: tsx generator/resolve-activity.ts <calendar.json>');
  process.exit(2);
}

const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as CalendarResponse;
const weeks = raw.data?.user?.contributionsCollection?.contributionCalendar?.weeks;
if (!weeks || weeks.length === 0) {
  console.error('missing contributionCalendar.weeks');
  process.exit(1);
}

const days = weeks.flatMap((w) => w.contributionDays);
if (days.length < 14) {
  console.error(`expected at least 14 days, got ${days.length}`);
  process.exit(1);
}

// Anchor to the last active day so quiet days keep a byte-identical banner.
let anchorIdx = days.length - 1;
for (let i = days.length - 1; i >= 0; i--) {
  if (days[i].contributionCount > 0) {
    anchorIdx = i;
    break;
  }
}

const startIdx = Math.max(0, anchorIdx - 13);
const slice = days.slice(startIdx, anchorIdx + 1);
while (slice.length < 14) {
  slice.unshift({ date: '1970-01-01', contributionCount: 0, contributionLevel: 'NONE' });
}

const seed = days[anchorIdx].date.replace(/-/g, '');
const activity = slice.map((d) => LEVEL_MAP[d.contributionLevel] ?? 0).join(',');

console.log(`seed=${seed}`);
console.log(`activity=${activity}`);
