import { type Activity, activityEnergy, paceOf, type PaceLabel } from './activity.js';
import { createRng } from './rng.js';

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface Cluster {
  id: number;
  name: string;
  shortName: string;
  x: number;
  y: number;
  rx: number;
  ry: number;
  angle: number;
  color: RGB;
  hex: string;
}

export interface PerturbationEvent {
  index: number;
  fromCluster: number;
  toCluster: number;
  targetName: string;
  guideSeq: string;
  locusFrac: number;
  startU: number;
  durationU: number;
  ctrlX: number;
  ctrlY: number;
}

export interface ResidentCell {
  clusterId: number;
  baseDx: number;
  baseDy: number;
  ampX: number;
  ampY: number;
  freqX: number;
  freqY: number;
  phaseX: number;
  phaseY: number;
  radius: number;
  alpha: number;
}

export interface TransportCell {
  eventIndex: number;
  fromCluster: number;
  toCluster: number;
  // Local offset & harmonic motion in source cluster and target cluster
  // (matched across the cycle so u=1 is an exact permutation of u=0)
  srcSlot: { dx: number; dy: number; ampX: number; ampY: number; phaseX: number; phaseY: number };
  dstSlot: { dx: number; dy: number; ampX: number; ampY: number; phaseX: number; phaseY: number };
  laneOffset: number;
  delayFrac: number;
  radius: number;
  alpha: number;
}

export interface CellSample {
  x: number;
  y: number;
  r: number;
  g: number;
  b: number;
  radius: number;
  alpha: number;
  migrating: boolean;
  progress: number;
  trail: Array<{ x: number; y: number }>;
}

export interface World {
  seed: number;
  totalFrames: number;
  activity: Activity;
  energy: number;
  pace: PaceLabel;
  plot: { x: number; y: number; w: number; h: number };
  clusters: Cluster[];
  events: PerturbationEvent[];
  residents: ResidentCell[];
  transports: TransportCell[];
  w2Curve: number[];
}

export const WIDTH = 900;
export const HEIGHT = 340;
export const RENDER_SCALE = 1.6;
export const OUT_WIDTH = Math.round(WIDTH * RENDER_SCALE);   // 1440
export const OUT_HEIGHT = Math.round(HEIGHT * RENDER_SCALE); // 544
export const SIDEBAR_X = 616;

const PERTURBATION_POOL = [
  'IFNG-ACT',
  'MYC-KD',
  'TP53-KO',
  'STAT1-KO',
  'FOXP3-ON',
  'KRAS-OE',
  'PDL1-KO',
  'SOX2-ACT',
  'IRF1-KO',
  'CD274-KD',
  'BCL2-OE',
  'NFKB-ACT',
] as const;

const CLUSTER_DEFS: Array<{
  name: string;
  shortName: string;
  hex: string;
  color: RGB;
  anchorX: number;
  anchorY: number;
}> = [
  {
    name: 'NAIVE',
    shortName: 'NAIVE',
    hex: '#38bdf8',
    color: { r: 56, g: 189, b: 248 },
    anchorX: 168,
    anchorY: 224,
  },
  {
    name: 'IMMUNE',
    shortName: 'IMMUNE',
    hex: '#00ff88',
    color: { r: 0, g: 255, b: 136 },
    anchorX: 280,
    anchorY: 122,
  },
  {
    name: 'PERTURBED',
    shortName: 'PERTURB',
    hex: '#ff2e93',
    color: { r: 255, g: 46, b: 147 },
    anchorX: 480,
    anchorY: 134,
  },
  {
    name: 'FATE',
    shortName: 'FATE',
    hex: '#f59e0b',
    color: { r: 245, g: 158, b: 11 },
    anchorX: 446,
    anchorY: 246,
  },
];

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function quadBezier(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  t: number,
): { x: number; y: number } {
  const mt = 1 - t;
  return {
    x: mt * mt * x0 + 2 * mt * t * cx + t * t * x1,
    y: mt * mt * y0 + 2 * mt * t * cy + t * t * y1,
  };
}

export function buildWorld(seed: number, totalFrames: number, activity: Activity): World {
  const rng = createRng(seed);
  const energy = activityEnergy(activity);
  const pace = paceOf(activity);

  const plot = { x: 24, y: 58, w: SIDEBAR_X - 36, h: HEIGHT - 82 };

  // Seeded attractor positions with gentle daily variation while preserving balance
  const clusters: Cluster[] = CLUSTER_DEFS.map((def, id) => ({
    id,
    name: def.name,
    shortName: def.shortName,
    hex: def.hex,
    color: def.color,
    x: def.anchorX + rng.range(-18, 18),
    y: def.anchorY + rng.range(-12, 12),
    rx: rng.range(46, 58),
    ry: rng.range(30, 38),
    angle: rng.range(-0.45, 0.45),
  }));

  const targets = rng.shuffle(PERTURBATION_POOL).slice(0, 4);
  const bases = ['A', 'C', 'G', 'U'] as const;
  const makeGuide = (): string =>
    Array.from({ length: 20 }, () => rng.pick(bases)).join('');

  // 4 cyclic CRISPR perturbation events spaced evenly across u in [0, 1)
  const events: PerturbationEvent[] = [0, 1, 2, 3].map((idx) => {
    const fromCluster = idx;
    const toCluster = (idx + 1) % 4;
    const a = clusters[fromCluster];
    const b = clusters[toCluster];
    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    // Curve gently outward from the center of the manifold
    const nx = -dy / len;
    const ny = dx / len;
    const bow = rng.range(24, 42) * (idx % 2 === 0 ? -1 : 1);

    return {
      index: idx,
      fromCluster,
      toCluster,
      targetName: targets[idx],
      guideSeq: makeGuide(),
      locusFrac: 0.18 + idx * 0.21,
      startU: idx * 0.25 + 0.02,
      durationU: 0.21,
      ctrlX: midX + nx * bow,
      ctrlY: midY + ny * bow,
    };
  });

  // Resident cells: 24 per cluster (96 total)
  const residents: ResidentCell[] = [];
  for (let c = 0; c < 4; c++) {
    const cl = clusters[c];
    for (let i = 0; i < 24; i++) {
      const angle = rng.range(0, Math.PI * 2);
      const dist = Math.sqrt(rng.next()) * 0.88;
      const lx = Math.cos(angle) * cl.rx * dist;
      const ly = Math.sin(angle) * cl.ry * dist;
      const cosA = Math.cos(cl.angle);
      const sinA = Math.sin(cl.angle);
      residents.push({
        clusterId: c,
        baseDx: lx * cosA - ly * sinA,
        baseDy: lx * sinA + ly * cosA,
        ampX: rng.range(2.2, 5.2) * (0.85 + 0.35 * energy),
        ampY: rng.range(2.0, 4.6) * (0.85 + 0.35 * energy),
        freqX: rng.pick([1, 2]),
        freqY: rng.pick([1, 2]),
        phaseX: rng.range(0, Math.PI * 2),
        phaseY: rng.range(0, Math.PI * 2),
        radius: rng.range(1.7, 3.1),
        alpha: rng.range(0.55, 0.95),
      });
    }
  }

  // Transport cells: 12 per cyclic transition (48 total).
  // Pre-generate 12 slots per cluster so dstSlot of cluster c->(c+1) equals srcSlot of (c+1)->(c+2),
  // guaranteeing mathematically seamless loop wrap from u=1 back to u=0.
  const cohortSize = 12;
  const slotsPerCluster = [0, 1, 2, 3].map((c) => {
    const cl = clusters[c];
    const cosA = Math.cos(cl.angle);
    const sinA = Math.sin(cl.angle);
    return Array.from({ length: cohortSize }, () => {
      const angle = rng.range(0, Math.PI * 2);
      const dist = Math.sqrt(rng.next()) * 0.72;
      const lx = Math.cos(angle) * cl.rx * dist;
      const ly = Math.sin(angle) * cl.ry * dist;
      return {
        dx: lx * cosA - ly * sinA,
        dy: lx * sinA + ly * cosA,
        ampX: rng.range(2.0, 4.0),
        ampY: rng.range(2.0, 3.6),
        phaseX: rng.range(0, Math.PI * 2),
        phaseY: rng.range(0, Math.PI * 2),
      };
    });
  });

  const transports: TransportCell[] = [];
  for (let e = 0; e < 4; e++) {
    const fromC = e;
    const toC = (e + 1) % 4;
    for (let i = 0; i < cohortSize; i++) {
      transports.push({
        eventIndex: e,
        fromCluster: fromC,
        toCluster: toC,
        srcSlot: slotsPerCluster[fromC][i],
        dstSlot: slotsPerCluster[toC][i],
        laneOffset: (i / (cohortSize - 1) - 0.5) * 34 + rng.range(-4, 4),
        delayFrac: (i / cohortSize) * 0.28 + rng.range(0, 0.04),
        radius: rng.range(2.2, 3.3),
        alpha: rng.range(0.8, 1.0),
      });
    }
  }

  // Precompute continuous Wasserstein-2 (W2) transport energy curve across all frames
  const w2Curve: number[] = [];
  for (let f = 0; f < totalFrames; f++) {
    const u = f / totalFrames;
    let w2 = 0.08 + 0.03 * Math.sin(u * Math.PI * 8);
    for (const ev of events) {
      const local = (u - ev.startU) / ev.durationU;
      if (local >= 0 && local <= 1) {
        // Smooth asymmetric spike: sharp CRISPR onset, graceful settling tail
        const env = Math.sin(Math.PI * Math.pow(local, 0.75));
        w2 += (0.58 + 0.22 * energy) * env * env;
      }
    }
    w2Curve.push(Math.min(0.98, w2));
  }

  return {
    seed,
    totalFrames,
    activity,
    energy,
    pace,
    plot,
    clusters,
    events,
    residents,
    transports,
    w2Curve,
  };
}

function slotPos(
  cl: Cluster,
  slot: { dx: number; dy: number; ampX: number; ampY: number; phaseX: number; phaseY: number },
  u: number,
): { x: number; y: number } {
  const theta = u * Math.PI * 2;
  return {
    x: cl.x + slot.dx + Math.cos(theta + slot.phaseX) * slot.ampX,
    y: cl.y + slot.dy + Math.sin(theta + slot.phaseY) * slot.ampY,
  };
}

function transportPosition(
  world: World,
  cell: TransportCell,
  u: number,
): { x: number; y: number; progress: number; migrating: boolean } {
  const ev = world.events[cell.eventIndex];
  const srcCl = world.clusters[cell.fromCluster];
  const dstCl = world.clusters[cell.toCluster];

  const srcP = slotPos(srcCl, cell.srcSlot, u);
  const dstP = slotPos(dstCl, cell.dstSlot, u);

  const cellStart = ev.startU + cell.delayFrac * ev.durationU;
  const cellDur = ev.durationU * (1 - 0.34);

  if (u <= cellStart) {
    return { x: srcP.x, y: srcP.y, progress: 0, migrating: false };
  }
  if (u >= cellStart + cellDur) {
    return { x: dstP.x, y: dstP.y, progress: 1, migrating: false };
  }

  const rawP = (u - cellStart) / cellDur;
  const p = easeInOutCubic(rawP);

  // Perpendicular offset for smooth optimal-transport ribbon spread
  const dx = dstCl.x - srcCl.x;
  const dy = dstCl.y - srcCl.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const cx = ev.ctrlX + nx * cell.laneOffset;
  const cy = ev.ctrlY + ny * cell.laneOffset;

  const pt = quadBezier(srcP.x, srcP.y, cx, cy, dstP.x, dstP.y, p);
  return { x: pt.x, y: pt.y, progress: p, migrating: true };
}

export function sampleCells(world: World, frame: number): {
  cells: CellSample[];
  counts: [number, number, number, number];
  activeEvent: PerturbationEvent | null;
  activeEventProgress: number;
} {
  const u = frame / world.totalFrames;
  const theta = u * Math.PI * 2;
  const cells: CellSample[] = [];
  const counts: [number, number, number, number] = [0, 0, 0, 0];

  for (const res of world.residents) {
    const cl = world.clusters[res.clusterId];
    const x = cl.x + res.baseDx + Math.cos(theta * res.freqX + res.phaseX) * res.ampX;
    const y = cl.y + res.baseDy + Math.sin(theta * res.freqY + res.phaseY) * res.ampY;
    counts[res.clusterId] += 1;
    cells.push({
      x,
      y,
      r: cl.color.r,
      g: cl.color.g,
      b: cl.color.b,
      radius: res.radius,
      alpha: res.alpha,
      migrating: false,
      progress: 0,
      trail: [],
    });
  }

  for (const tc of world.transports) {
    const pos = transportPosition(world, tc, u);
    const srcC = world.clusters[tc.fromCluster].color;
    const dstC = world.clusters[tc.toCluster].color;

    const r = Math.round(lerp(srcC.r, dstC.r, pos.progress));
    const g = Math.round(lerp(srcC.g, dstC.g, pos.progress));
    const b = Math.round(lerp(srcC.b, dstC.b, pos.progress));

    // Fractional cluster attribution for smooth state-distribution bars
    counts[tc.fromCluster] += 1 - pos.progress;
    counts[tc.toCluster] += pos.progress;

    const trail: Array<{ x: number; y: number }> = [];
    if (pos.migrating) {
      const steps = 6;
      const dt = 0.0045;
      for (let s = 1; s <= steps; s++) {
        const prevU = (u - s * dt + 1) % 1;
        const prev = transportPosition(world, tc, prevU);
        trail.push({ x: prev.x, y: prev.y });
      }
    }

    cells.push({
      x: pos.x,
      y: pos.y,
      r,
      g,
      b,
      radius: pos.migrating ? tc.radius * 1.15 : tc.radius,
      alpha: pos.migrating ? 1 : tc.alpha,
      migrating: pos.migrating,
      progress: pos.progress,
      trail,
    });
  }

  // Determine currently active perturbation event
  let activeEvent: PerturbationEvent | null = null;
  let activeEventProgress = 0;
  for (const ev of world.events) {
    const local = (u - ev.startU) / ev.durationU;
    if (local >= 0 && local <= 1) {
      activeEvent = ev;
      activeEventProgress = local;
      break;
    }
  }

  return { cells, counts, activeEvent, activeEventProgress };
}
