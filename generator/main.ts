import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
import { DEFAULT_ACTIVITY, paceOf, parseActivity, type Activity } from './activity.js';
import { encodeGif } from './gif.js';
import {
  buildWorld,
  createRenderer,
  DEFAULT_FPS,
  DEFAULT_SECONDS,
  OUT_HEIGHT,
  OUT_WIDTH,
} from './render.js';

const USAGE =
  'usage: npm run render -- [--seed YYYYMMDD] [--fps N] [--seconds N] ' +
  '[--out FILE.gif] [--contact-sheet FILE.png] [--activity l1,...,l14]';

function die(msg: string): never {
  console.error(`render: ${msg}`);
  console.error(USAGE);
  process.exit(2);
}

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const v = process.argv[i + 1];
  if (v === undefined || v.startsWith('--')) die(`--${name} needs a value`);
  return v;
}

function intArg(name: string, fallback: number): number {
  const raw = arg(name, String(fallback))!;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) die(`--${name} must be a positive integer, got ${JSON.stringify(raw)}`);
  return n;
}

const seed = intArg('seed', 20261212);
const fps = intArg('fps', DEFAULT_FPS);
const seconds = intArg('seconds', DEFAULT_SECONDS);
const out = arg('out', 'banner.gif')!;
const sheet = arg('contact-sheet');

let activity: Activity = DEFAULT_ACTIVITY;
const activityText = arg('activity');
if (activityText !== undefined) {
  try {
    activity = parseActivity(activityText);
  } catch (e) {
    die(`${(e as Error).message} (from --activity ${JSON.stringify(activityText)})`);
  }
}

const totalFrames = fps * seconds;
const t0 = Date.now();
const world = buildWorld(seed, totalFrames, activity);
const render = createRenderer(world);

const frames: Uint8ClampedArray[] = [];
for (let f = 0; f < totalFrames; f++) {
  frames.push(render(f));
}

const bytes = encodeGif(frames, OUT_WIDTH, OUT_HEIGHT, fps);
fs.writeFileSync(out, bytes);

console.log(
  `${out}: ${(bytes.length / 1024 / 1024).toFixed(2)} MiB (${(bytes.length / 1e6).toFixed(2)} MB), ` +
    `${OUT_WIDTH}x${OUT_HEIGHT}, ${totalFrames} frames @ ${fps}fps ` +
    `(seed ${seed}, pace ${paceOf(activity)}) — ${((Date.now() - t0) / 1000).toFixed(1)}s`,
);

if (sheet) {
  const cols = 3;
  const rows = 2;
  const scale = 0.35;
  const sw = Math.round(OUT_WIDTH * scale);
  const sh = Math.round(OUT_HEIGHT * scale);
  const sc = createCanvas(sw * cols, sh * rows);
  const sctx = sc.getContext('2d');
  const tmp = createCanvas(OUT_WIDTH, OUT_HEIGHT);
  const tctx = tmp.getContext('2d');

  for (let i = 0; i < cols * rows; i++) {
    const f = Math.floor((i * totalFrames) / (cols * rows));
    const img = tctx.createImageData(OUT_WIDTH, OUT_HEIGHT);
    img.data.set(frames[f]);
    tctx.putImageData(img, 0, 0);
    sctx.drawImage(tmp, (i % cols) * sw, Math.floor(i / cols) * sh, sw, sh);
  }
  fs.writeFileSync(sheet, sc.toBuffer('image/png'));
  console.log(`contact sheet: ${sheet}`);
}
