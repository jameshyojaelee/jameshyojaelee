import { createCanvas, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';
import { activityEnergy, type Activity } from './activity.js';
import { createRng } from './rng.js';

// ---------------------------------------------------------------------------
// Configuration & Constants (1800x680 true 2x Retina, default 156 frames @ 13fps = 12s)
// Strictly ZERO text — pure visual Three-Act Story:
//   Act I   (RNA-FM):    Sculptural 3D Coaxial Three-Way Junction Satin RNA Fold
//   Act II  (ModFormer): Lush Cathedral Observatory Harp (Attention + Stem Arcs + Pearls)
//   Act III (CHRONA):    Crystal-Clear Central-Dogma Lifecycle (Nuclear Pore Export ->
//                        Cytoplasmic Ribosome Polysome Protein Budding -> mRNA Decay + Synced Curves)
// ---------------------------------------------------------------------------

export const LOGICAL_WIDTH = 900;
export const LOGICAL_HEIGHT = 340;
export const RENDER_SCALE = 2;
export const OUT_WIDTH = LOGICAL_WIDTH * RENDER_SCALE;   // 1800
export const OUT_HEIGHT = LOGICAL_HEIGHT * RENDER_SCALE; // 680

export const DEFAULT_FPS = 13;
export const DEFAULT_SECONDS = 12;

// Shared Editorial Dark Palette (strictly ZERO neon)
const BG_HEX = '#09090b';

interface RGB {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

const PALETTE = {
  obsidian: { r: 9, g: 9, b: 11 } as RGB,       // #09090b
  ivory: { r: 232, g: 228, b: 220 } as RGB,     // #e8e4dc
  parchment: { r: 184, g: 180, b: 171 } as RGB, // #b8b4ab
  champagne: { r: 214, g: 182, b: 125 } as RGB, // #d6b67d
  copper: { r: 200, g: 132, b: 99 } as RGB,     // #c88463
  glacial: { r: 141, g: 169, b: 196 } as RGB,   // #8da9c4
  slate: { r: 124, g: 152, b: 179 } as RGB,     // #7c98b3
  celadon: { r: 138, g: 176, b: 161 } as RGB,   // #8ab0a1
  rosewood: { r: 184, g: 122, b: 122 } as RGB,  // #b87a7a
  stone: { r: 94, g: 96, b: 102 } as RGB,       // #5e6066
  slateDark: { r: 44, g: 48, b: 56 } as RGB,    // #2c3038
  graphite: { r: 28, g: 30, b: 36 } as RGB,     // #1c1e24
  shadow: { r: 17, g: 18, b: 22 } as RGB,       // #111216
} as const;

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

// ---------------------------------------------------------------------------
// Math & Color Helpers
// ---------------------------------------------------------------------------

function v3(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

function add3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function scale3(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function len3(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}

function norm3(a: Vec3): Vec3 {
  const l = len3(a);
  return l > 1e-8 ? { x: a.x / l, y: a.y / l, z: a.z / l } : { x: 0, y: 0, z: 1 };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function smootherstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function mixRgb(a: RGB, b: RGB, t: number): RGB {
  const k = clamp(t, 0, 1);
  return {
    r: a.r + (b.r - a.r) * k,
    g: a.g + (b.g - a.g) * k,
    b: a.b + (b.b - a.b) * k,
  };
}

function rgba(c: RGB, alpha = 1): string {
  const r = Math.round(clamp(c.r, 0, 255));
  const g = Math.round(clamp(c.g, 0, 255));
  const b = Math.round(clamp(c.b, 0, 255));
  if (alpha >= 0.999) return `rgb(${r},${g},${b})`;
  return `rgba(${r},${g},${b},${clamp(alpha, 0, 1).toFixed(3)})`;
}

function wrapDist(a: number, b: number): number {
  let d = Math.abs(a - b) % 1;
  if (d > 0.5) d = 1 - d;
  return d;
}

/**
 * Serene Apple-Keynote-smooth periodic act envelope on S^1:
 *   - ~2.85s pure hero dwell plateau (d <= 0.118)
 *   - ~1.15s silky C2 crossfade overlap (d in [0.118, 0.214])
 *   - Strictly 0 beyond 0.214, 100% periodic wrap at u = 1 -> 0!
 */
function actEnvelope(u: number, center: number): number {
  const d = wrapDist(u, center);
  if (d <= 0.118) return 1.0;
  if (d >= 0.214) return 0.0;
  return smootherstep(0.214, 0.118, d);
}

function compactCosineWindow(d: number, radius: number): number {
  const ad = Math.abs(d);
  if (ad >= radius) return 0;
  const c = 0.5 + 0.5 * Math.cos((Math.PI * ad) / radius);
  return c * c;
}

function hermite3(p0: Vec3, m0: Vec3, p1: Vec3, m1: Vec3, t: number): Vec3 {
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;
  return {
    x: h00 * p0.x + h10 * m0.x + h01 * p1.x + h11 * m1.x,
    y: h00 * p0.y + h10 * m0.y + h01 * p1.y + h11 * m1.y,
    z: h00 * p0.z + h10 * m0.z + h01 * p1.z + h11 * m1.z,
  };
}

function cubicBezier3(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec3 {
  const it = 1 - t;
  const it2 = it * it;
  const it3 = it2 * it;
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x: it3 * p0.x + 3 * it2 * t * p1.x + 3 * it * t2 * p2.x + t3 * p3.x,
    y: it3 * p0.y + 3 * it2 * t * p1.y + 3 * it * t2 * p2.y + t3 * p3.y,
    z: it3 * p0.z + 3 * it2 * t * p1.z + 3 * it * t2 * p2.z + t3 * p3.z,
  };
}

function rotatePoint(p: Vec3, yaw: number, pitch: number, roll: number): Vec3 {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const x1 = p.x * cy + p.z * sy;
  const y1 = p.y;
  const z1 = -p.x * sy + p.z * cy;

  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const x2 = x1;
  const y2 = y1 * cp - z1 * sp;
  const z2 = y1 * sp + z1 * cp;

  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  return {
    x: x2 * cr - y2 * sr,
    y: x2 * sr + y2 * cr,
    z: z2,
  };
}

function buildOrthonormalFrame(axis: Vec3, upHint: Vec3): { u: Vec3; v: Vec3; w: Vec3 } {
  const w = norm3(axis);
  let u = cross3(upHint, w);
  if (len3(u) < 1e-4) u = cross3(v3(0, 1, 0), w);
  u = norm3(u);
  const v = norm3(cross3(w, u));
  return { u, v, w };
}

// ---------------------------------------------------------------------------
// Shared World Data across All 3 Acts
// ---------------------------------------------------------------------------

// Act II ModFormer coordinate system
const MOD_X0 = 58;
const MOD_X1 = 842;
const MOD_SPAN = MOD_X1 - MOD_X0; // 784
const MOD_BASE_Y = 198;
function modX(u: number): number {
  return MOD_X0 + u * MOD_SPAN;
}

// Act III CHRONA Central-Dogma Lifecycle coordinate system
const LIFE_X0 = 64;
const LIFE_X1 = 838;
const LIFE_SPAN = LIFE_X1 - LIFE_X0;
const PORE_X = 288;         // Nuclear envelope pore aperture center
const DECAY_X = 626;        // Polysome -> mRNA turnover / decay transition
const MRNA_Y = 148;         // Cytoplasmic mRNA axis threading through pore & ribosomes
const KINETIC_BASE_Y = 304; // Analytical compartment curve baseline

interface ModPearl {
  readonly u: number;
  readonly x: number;
  readonly color: RGB;
  readonly importance: number;
}

interface UpperChord {
  readonly u1: number;
  readonly u2: number;
  readonly cx: number;
  readonly rx: number;
  readonly ry: number;
  readonly tier: 1 | 2 | 3;
  readonly color: RGB;
  readonly baseAlpha: number;
  readonly baseWidth: number;
  readonly hasComet: boolean;
  readonly cometDir: 1 | -1;
  readonly cometOffset: number;
}

interface LowerStemArc {
  readonly u1: number;
  readonly u2: number;
  readonly cx: number;
  readonly rx: number;
  readonly ry: number;
  readonly color: RGB;
  readonly baseAlpha: number;
  readonly baseWidth: number;
  readonly hasComet: boolean;
  readonly cometOffset: number;
  readonly cometDir: 1 | -1;
}

interface LatentDust {
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  readonly rx: number;
  readonly ry: number;
  readonly rz: number;
  readonly phaseX: number;
  readonly phaseY: number;
  readonly phaseZ: number;
  readonly size: number;
  readonly color: RGB;
}

interface DecayFleck {
  readonly phase0: number;
  readonly laneY: number;
  readonly driftX: number;
  readonly driftY: number;
  readonly size: number;
  readonly tone: 'copper' | 'rosewood' | 'champagne';
}

interface KineticCurveSpec {
  readonly id: 'nuclear' | 'cyto' | 'protein';
  readonly color: RGB;
  readonly fillAlpha: number;
  readonly strokeAlpha: number;
  readonly lineWidth: number;
  readonly peakHeight: number;
  readonly tracerPhase: number;
  readonly evalBase: (u: number) => number;
}

export interface WorldData {
  readonly seed: number;
  readonly totalFrames: number;
  readonly activity: Activity;
  readonly energy: number;
  readonly pairTypes: ReadonlyArray<2 | 3>;
  readonly contourSeeds: readonly number[];
  readonly dust: readonly LatentDust[];
  readonly pearls: readonly ModPearl[];
  readonly upperChords: readonly UpperChord[];
  readonly lowerArcs: readonly LowerStemArc[];
  readonly decayFlecks: readonly DecayFleck[];
  readonly kineticCurves: readonly KineticCurveSpec[];
}

function upperRy(rx: number): number {
  const maxH = 152;
  return maxH * Math.tanh((rx * 0.64) / maxH);
}

function lowerRy(rx: number): number {
  const maxH = 88;
  return maxH * Math.tanh((rx * 0.56) / maxH);
}

function makeLifecycleCurves(): KineticCurveSpec[] {
  const normCurve = (fn: (u: number) => number): ((u: number) => number) => {
    let mx = 1e-6;
    for (let i = 0; i <= 200; i++) {
      const v = fn(i / 200);
      if (v > mx) mx = v;
    }
    return (u: number) => Math.max(0, fn(u) / mx);
  };

  // 1) Nuclear pre-mRNA rise & export across the nuclear pore (slate-blue)
  const cNuclear = normCurve((u) => {
    const t = u * 4.8;
    return (1 - Math.exp(-8.5 * t)) * Math.exp(-2.1 * t);
  });

  // 2) Cytoplasmic translating mRNA plateau peaking across ribosomes & decaying right (soft celadon)
  const cCyto = normCurve((u) => {
    const t = Math.max(0, (u - 0.14) * 4.5);
    const rise = 1 - Math.exp(-3.4 * t);
    const decay = Math.exp(-0.92 * t);
    return rise * decay * smoothstep(0.14, 0.29, u);
  });

  // 3) Nascent protein synthesis accumulation & gentle relaxation (warm champagne brass)
  const cProtein = normCurve((u) => {
    const t = Math.max(0, (u - 0.26) * 4.0);
    const build = 1 - Math.exp(-2.1 * t);
    const relax = 0.42 + 0.58 * Math.exp(-0.48 * t);
    return build * relax * smoothstep(0.26, 0.42, u);
  });

  // Calibrated phases so at Act III hero midpoint (uLoop = 5/6), each glowing tracer sits on its active crest
  return [
    {
      id: 'nuclear',
      color: PALETTE.slate,
      fillAlpha: 0.11,
      strokeAlpha: 0.84,
      lineWidth: 1.15,
      peakHeight: 62,
      tracerPhase: 0.45,
      evalBase: cNuclear,
    },
    {
      id: 'cyto',
      color: PALETTE.celadon,
      fillAlpha: 0.105,
      strokeAlpha: 0.86,
      lineWidth: 1.18,
      peakHeight: 56,
      tracerPhase: 0.74,
      evalBase: cCyto,
    },
    {
      id: 'protein',
      color: PALETTE.champagne,
      fillAlpha: 0.11,
      strokeAlpha: 0.88,
      lineWidth: 1.22,
      peakHeight: 48,
      tracerPhase: 0.98,
      evalBase: cProtein,
    },
  ];
}

export function buildWorld(seed: number, totalFrames: number, activity: Activity): WorldData {
  const rng = createRng(seed);
  const energy = activityEnergy(activity);

  const pairTypes: Array<2 | 3> = [];
  for (let i = 0; i < 64; i++) {
    pairTypes.push(rng.next() < 0.57 ? 3 : 2);
  }

  const contourSeeds: number[] = [];
  for (let i = 0; i < 14; i++) {
    contourSeeds.push(rng.range(0, Math.PI * 2));
  }

  // Quiet 3D ambient latent dust around Act I RNA fold
  const dust: LatentDust[] = [];
  for (let i = 0; i < 14; i++) {
    const roll = rng.next();
    const color =
      roll < 0.36
        ? PALETTE.stone
        : roll < 0.68
          ? PALETTE.ivory
          : roll < 0.86
            ? PALETTE.celadon
            : PALETTE.champagne;
    dust.push({
      cx: rng.range(-310, 310),
      cy: rng.range(-108, 86),
      cz: rng.range(-65, 65),
      rx: rng.range(7, 16),
      ry: rng.range(5, 12),
      rz: rng.range(9, 22),
      phaseX: rng.range(0, Math.PI * 2),
      phaseY: rng.range(0, Math.PI * 2),
      phaseZ: rng.range(0, Math.PI * 2),
      size: rng.range(0.95, 1.8),
      color,
    });
  }

  // Act II: 15 luminous unlabeled modification pearls (copper, ivory, glacial slate-blue, champagne)
  const pearlSpecs: Array<[number, RGB, number]> = [
    [0.055, PALETTE.glacial, 0.90],
    [0.115, PALETTE.ivory, 0.74],
    [0.172, PALETTE.copper, 0.98],
    [0.232, PALETTE.champagne, 0.78],
    [0.292, PALETTE.glacial, 0.82],
    [0.352, PALETTE.ivory, 0.86],
    [0.412, PALETTE.copper, 1.00],
    [0.472, PALETTE.champagne, 0.88],
    [0.530, PALETTE.glacial, 0.88],
    [0.590, PALETTE.celadon, 0.84],
    [0.648, PALETTE.champagne, 0.94],
    [0.728, PALETTE.copper, 1.00],
    [0.798, PALETTE.glacial, 0.86],
    [0.875, PALETTE.copper, 0.94],
    [0.942, PALETTE.ivory, 0.80],
  ];
  const pearls: ModPearl[] = pearlSpecs.map(([uRaw, color, importance]) => {
    const u = clamp(uRaw + rng.range(-0.004, 0.004), 0.03, 0.97);
    return { u, x: modX(u), color, importance };
  });

  // Act II: 30 soaring upper transformer attention chords across 3 cathedral tiers
  const upperChords: UpperChord[] = [];
  const addUpper = (
    u1Raw: number,
    u2Raw: number,
    tier: 1 | 2 | 3,
    color: RGB,
    hasComet: boolean,
  ): void => {
    const u1 = Math.min(u1Raw, u2Raw);
    const u2 = Math.max(u1Raw, u2Raw);
    const x1 = modX(u1);
    const x2 = modX(u2);
    const rx = (x2 - x1) * 0.5;
    if (rx < 14) return;
    upperChords.push({
      u1,
      u2,
      cx: (x1 + x2) * 0.5,
      rx,
      ry: upperRy(rx),
      tier,
      color,
      baseAlpha: tier === 1 ? 0.34 : tier === 2 ? 0.22 : 0.13,
      baseWidth: tier === 1 ? 0.90 : tier === 2 ? 0.64 : 0.46,
      hasComet,
      cometDir: rng.next() > 0.45 ? 1 : -1,
      cometOffset: rng.next(),
    });
  };

  const t1: Array<[number, number, RGB, boolean]> = [
    [0, 11, PALETTE.glacial, true],
    [2, 11, PALETTE.copper, true],
    [0, 14, PALETTE.parchment, false],
    [6, 11, PALETTE.copper, true],
    [6, 13, PALETTE.champagne, true],
    [2, 13, PALETTE.copper, false],
    [3, 10, PALETTE.champagne, false],
    [5, 12, PALETTE.glacial, false],
    [1, 10, PALETTE.ivory, false],
  ];
  for (const [a, b, col, comet] of t1) addUpper(pearls[a].u, pearls[b].u, 1, col, comet);

  const t2: Array<[number, number, RGB, boolean]> = [
    [0, 6, PALETTE.glacial, false],
    [2, 6, PALETTE.copper, false],
    [2, 8, PALETTE.glacial, false],
    [4, 10, PALETTE.champagne, false],
    [5, 9, PALETTE.ivory, false],
    [6, 10, PALETTE.copper, false],
    [7, 11, PALETTE.champagne, false],
    [8, 12, PALETTE.glacial, false],
    [8, 13, PALETTE.glacial, false],
    [9, 14, PALETTE.celadon, false],
    [10, 13, PALETTE.champagne, false],
    [11, 14, PALETTE.copper, false],
  ];
  for (const [a, b, col, comet] of t2) addUpper(pearls[a].u, pearls[b].u, 2, col, comet);

  const t3: Array<[number, number, RGB]> = [
    [0.035, 0.27, PALETTE.stone],
    [0.09, 0.40, PALETTE.glacial],
    [0.15, 0.54, PALETTE.stone],
    [0.22, 0.66, PALETTE.stone],
    [0.30, 0.74, PALETTE.glacial],
    [0.38, 0.84, PALETTE.stone],
    [0.48, 0.91, PALETTE.stone],
    [0.58, 0.95, PALETTE.glacial],
    [0.14, 0.88, PALETTE.stone],
  ];
  for (const [u1, u2, col] of t3) addUpper(u1, u2, 3, col, false);
  upperChords.sort((a, b) => b.tier - a.tier);

  // Act II: 21 nested lower RNA secondary-structure stem arcs
  const lowerArcs: LowerStemArc[] = [];
  const addLowerStem = (
    outerU1: number,
    outerU2: number,
    rungs: number,
    stepU: number,
    colA: RGB,
    colB: RGB,
    baseAlpha: number,
    allowComet: boolean,
    dir: 1 | -1,
  ): void => {
    for (let r = 0; r < rungs; r++) {
      const u1 = outerU1 + r * stepU;
      const u2 = outerU2 - r * stepU;
      const x1 = modX(u1);
      const x2 = modX(u2);
      const rx = (x2 - x1) * 0.5;
      if (rx < 9) continue;
      const t = rungs > 1 ? r / (rungs - 1) : 0;
      lowerArcs.push({
        u1,
        u2,
        cx: (x1 + x2) * 0.5,
        rx,
        ry: lowerRy(rx),
        color: mixRgb(colA, colB, t * 0.45),
        baseAlpha: baseAlpha * (0.78 + 0.22 * (1 - t)),
        baseWidth: r === 0 ? 0.82 : 0.58,
        hasComet: allowComet && r === 0,
        cometOffset: rng.next(),
        cometDir: dir,
      });
    }
  };

  addLowerStem(0.055, 0.225, 4, 0.012, PALETTE.glacial, PALETTE.parchment, 0.32, false, 1);
  addLowerStem(0.255, 0.555, 5, 0.011, PALETTE.glacial, PALETTE.ivory, 0.30, true, 1);
  addLowerStem(0.325, 0.425, 3, 0.010, PALETTE.copper, PALETTE.champagne, 0.28, false, -1);
  addLowerStem(0.405, 0.845, 5, 0.012, PALETTE.champagne, PALETTE.glacial, 0.26, false, -1);
  addLowerStem(0.625, 0.930, 4, 0.012, PALETTE.glacial, PALETTE.copper, 0.30, false, 1);

  // Act III: 18 dispersing warm-copper / rosewood mRNA turnover flecks in the right third
  const decayFlecks: DecayFleck[] = [];
  for (let i = 0; i < 18; i++) {
    const roll = rng.next();
    decayFlecks.push({
      phase0: i / 18 + rng.range(-0.02, 0.02),
      laneY: rng.range(-10, 10),
      driftX: rng.range(115, 195),
      driftY: rng.range(-48, 46),
      size: rng.range(0.95, 2.05),
      tone: roll < 0.52 ? 'copper' : roll < 0.82 ? 'rosewood' : 'champagne',
    });
  }

  return {
    seed,
    totalFrames,
    activity,
    energy,
    pairTypes,
    contourSeeds,
    dust,
    pearls,
    upperChords,
    lowerArcs,
    decayFlecks,
    kineticCurves: makeLifecycleCurves(),
  };
}

// ---------------------------------------------------------------------------
// ACT I — Sculptural 3D Coaxial Three-Way Junction RNA Fold
// ---------------------------------------------------------------------------

interface StemSpec {
  readonly id: number;
  readonly base: Vec3;
  readonly tip: Vec3;
  readonly radius: number;
  readonly turns: number;
  readonly tipPhase: number;
  readonly pairAngle: number;
  readonly loopReach: number;
  readonly pairCount: number;
  readonly breathPhase: number;
  readonly breathAxis: Vec3;
  readonly internalBulge?: {
    readonly centerT: number;
    readonly width: number;
    readonly amp: number;
    readonly strand: 'asc' | 'desc';
  };
}

interface BackboneSample {
  pos: Vec3;
  s: number;
  stemWidthFactor: number;
  domainTint: number;
  radialHint: Vec3;
}

interface BasePairLink {
  idxA: number;
  idxB: number;
  bonds: 2 | 3;
  stemId: number;
}

interface TertiaryLink {
  idxA: number;
  idxB: number;
  archOut: Vec3;
}

interface CoaxialFoldGeometry {
  samples: BackboneSample[];
  basePairs: BasePairLink[];
  tertiaryLinks: TertiaryLink[];
  junctionCenter: Vec3;
}

function evaluateStemStrand(
  spec: StemSpec,
  t: number,
  isDescending: boolean,
  theta: number,
  energy: number,
): { pos: Vec3; tangent: Vec3; radial: Vec3 } {
  const breathAmp = 0.026 + energy * 0.012;
  const breath = Math.sin(theta + spec.breathPhase) * breathAmp;

  const tip = add3(spec.tip, scale3(spec.breathAxis, breath * 76));
  const axisVec = sub3(tip, spec.base);
  const axisLen = len3(axisVec);
  const { u, v, w } = buildOrthonormalFrame(axisVec, v3(0, 0, 1));

  let radiusMod = 1 + Math.sin(theta * 2 + spec.breathPhase) * 0.025;
  if (spec.internalBulge) {
    const matchesStrand =
      (spec.internalBulge.strand === 'asc' && !isDescending) ||
      (spec.internalBulge.strand === 'desc' && isDescending);
    if (matchesStrand) {
      const d = (t - spec.internalBulge.centerT) / spec.internalBulge.width;
      radiusMod += spec.internalBulge.amp * Math.exp(-d * d);
    }
  }
  const r = spec.radius * radiusMod;

  const twistTotal = spec.turns * Math.PI * 2 + Math.sin(theta + spec.breathPhase) * 0.10;
  const phase0 = spec.tipPhase - twistTotal;
  const angleOffset = isDescending ? spec.pairAngle : 0;
  const phi = phase0 + twistTotal * t + angleOffset;

  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);
  const radial = norm3(add3(scale3(u, cosP), scale3(v, sinP)));
  const center = lerp3(spec.base, tip, t);
  const pos = add3(center, scale3(radial, r));

  const dRadial = add3(scale3(u, -sinP * twistTotal), scale3(v, cosP * twistTotal));
  let tangent = add3(scale3(w, axisLen), scale3(dRadial, r));
  if (isDescending) tangent = scale3(tangent, -1);

  return { pos, tangent, radial };
}

function buildCoaxialRnaFold(theta: number, world: WorldData): CoaxialFoldGeometry {
  const e = world.energy;

  const stems: StemSpec[] = [
    {
      id: 0,
      base: v3(-284, 28, 12),
      tip: v3(-88, 6, -4),
      radius: 19.0,
      turns: 1.28,
      tipPhase: -0.22,
      pairAngle: 2.66,
      loopReach: 0,
      pairCount: 11,
      breathPhase: 0.0,
      breathAxis: v3(-0.2, 0.72, 0.66),
    },
    {
      id: 1,
      base: v3(-38, -6, -8),
      tip: v3(32, -106, -20),
      radius: 18.0,
      turns: 1.02,
      tipPhase: 0.24,
      pairAngle: 2.68,
      loopReach: 32,
      pairCount: 10,
      breathPhase: (Math.PI * 2) / 3,
      breathAxis: v3(0.42, -0.76, -0.49),
      internalBulge: { centerT: 0.5, width: 0.16, amp: 0.18, strand: 'asc' },
    },
    {
      id: 2,
      base: v3(64, 22, 10),
      tip: v3(268, -24, 20),
      radius: 19.0,
      turns: 1.34,
      tipPhase: 0.22,
      pairAngle: 2.66,
      loopReach: 33,
      pairCount: 12,
      breathPhase: (Math.PI * 4) / 3,
      breathAxis: v3(0.55, -0.58, 0.6),
      internalBulge: { centerT: 0.46, width: 0.15, amp: 0.24, strand: 'desc' },
    },
  ];

  const rawSamples: BackboneSample[] = [];
  const basePairs: BasePairLink[] = [];

  const pushSample = (
    pos: Vec3,
    stemWidthFactor: number,
    domainTint: number,
    radialHint: Vec3,
  ): number => {
    rawSamples.push({ pos, s: 0, stemWidthFactor, domainTint, radialHint });
    return rawSamples.length - 1;
  };

  const stemEnds = stems.map((spec) => ({
    ascStart: evaluateStemStrand(spec, 0, false, theta, e),
    ascEnd: evaluateStemStrand(spec, 1, false, theta, e),
    descStart: evaluateStemStrand(spec, 1, true, theta, e),
    descEnd: evaluateStemStrand(spec, 0, true, theta, e),
  }));

  let pairCursor = 0;
  const stem1AscPairIdx: number[] = [];
  const stem1DescPairIdx: number[] = [];
  let stem1MidAscIdx = 0;
  let loop2ApexIdx = 0;
  let loop2RightIdx = 0;
  let stem2MidDescIdx = 0;
  let loop3ApexIdx = 0;
  let stem3BulgeIdx = 0;

  // 1) Calligraphic 5' entry tail
  const s1Start = stemEnds[0].ascStart;
  const tail5Pos = v3(
    -342 + Math.sin(theta) * 3,
    s1Start.pos.y - 12 + Math.cos(theta) * 2.5,
    s1Start.pos.z + 10,
  );
  for (let i = 0; i < 18; i++) {
    const t = i / 18;
    const pos = hermite3(
      tail5Pos,
      v3(56, 2, -4),
      s1Start.pos,
      scale3(norm3(s1Start.tangent), 52),
      t,
    );
    pushSample(pos, 0.46 + smoothstep(0.05, 1.0, t) * 0.54, -0.55, s1Start.radial);
  }

  // 2) Stem I ascending
  {
    const spec = stems[0];
    const steps = spec.pairCount * 4;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const ev = evaluateStemStrand(spec, t, false, theta, e);
      const idx = pushSample(ev.pos, 0.96 + Math.sin(t * Math.PI) * 0.12, -0.5, ev.radial);
      if (i > 0 && i < steps && i % 4 === 2) stem1AscPairIdx.push(idx);
      if (i === Math.floor(steps * 0.58)) stem1MidAscIdx = idx;
    }
  }

  // 3) Junction J12
  {
    const from = stemEnds[0].ascEnd;
    const to = stemEnds[1].ascStart;
    const m0 = scale3(norm3(from.tangent), 44);
    const m1 = scale3(norm3(to.tangent), 44);
    for (let i = 1; i < 16; i++) {
      const t = i / 16;
      const pos = hermite3(from.pos, m0, to.pos, m1, t);
      pushSample(
        pos,
        0.94 - Math.sin(t * Math.PI) * 0.26,
        -0.35 + t * 0.25,
        norm3(lerp3(from.radial, to.radial, t)),
      );
    }
  }

  const appendHairpin = (
    stemIdx: 1 | 2,
    domainTint: number,
  ): { apexIdx: number; loopExitIdx: number; midDescIdx: number } => {
    const spec = stems[stemIdx];
    const ends = stemEnds[stemIdx];
    const steps = spec.pairCount * 4;
    const ascPairs: number[] = [];
    const descPairs: number[] = [];
    let apexIdx = 0;
    let loopExitIdx = 0;
    let midDescIdx = 0;

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const ev = evaluateStemStrand(spec, t, false, theta, e);
      const idx = pushSample(ev.pos, 0.96 + Math.sin(t * Math.PI) * 0.12, domainTint, ev.radial);
      if (i > 0 && i < steps && i % 4 === 2) ascPairs.push(idx);
    }

    const breathAmp = 0.026 + e * 0.012;
    const breath = Math.sin(theta + spec.breathPhase) * breathAmp;
    const tip = add3(spec.tip, scale3(spec.breathAxis, breath * 76));
    const axisDir = norm3(sub3(tip, spec.base));

    const p0 = ends.ascEnd.pos;
    const p3 = ends.descStart.pos;
    const tOut0 = norm3(ends.ascEnd.tangent);
    const tOut3 = norm3(scale3(ends.descStart.tangent, -1));
    const chord = sub3(p3, p0);
    const outDist = spec.loopReach * 1.15;
    const p1 = add3(
      add3(p0, scale3(tOut0, spec.radius * 1.22)),
      add3(scale3(axisDir, outDist * 0.72), scale3(chord, -0.18)),
    );
    const p2 = add3(
      add3(p3, scale3(tOut3, spec.radius * 1.22)),
      add3(scale3(axisDir, outDist * 0.72), scale3(chord, 0.18)),
    );

    const loopSteps = 24;
    for (let i = 1; i < loopSteps; i++) {
      const t = i / loopSteps;
      const pos = cubicBezier3(p0, p1, p2, p3, t);
      const radHint = norm3(add3(axisDir, scale3(v3(0, 0, 1), 0.35)));
      const idx = pushSample(
        pos,
        0.95 - Math.sin(t * Math.PI) * 0.30,
        domainTint * 0.8,
        radHint,
      );
      if (i === Math.floor(loopSteps * 0.5)) apexIdx = idx;
      if (i === Math.floor(loopSteps * 0.7)) loopExitIdx = idx;
    }

    for (let i = 0; i <= steps; i++) {
      const t = 1 - i / steps;
      const ev = evaluateStemStrand(spec, t, true, theta, e);
      const idx = pushSample(ev.pos, 0.96 + Math.sin(t * Math.PI) * 0.12, domainTint, ev.radial);
      const mirrorI = steps - i;
      if (mirrorI > 0 && mirrorI < steps && mirrorI % 4 === 2) descPairs.push(idx);
      if (i === Math.floor(steps * 0.52)) midDescIdx = idx;
    }

    descPairs.reverse();
    const nPairs = Math.min(ascPairs.length, descPairs.length);
    for (let k = 0; k < nPairs; k++) {
      basePairs.push({
        idxA: ascPairs[k],
        idxB: descPairs[k],
        bonds: world.pairTypes[pairCursor++ % world.pairTypes.length],
        stemId: stemIdx,
      });
    }
    return { apexIdx, loopExitIdx, midDescIdx };
  };

  // 4) Stem II
  {
    const r2 = appendHairpin(1, -0.08);
    loop2ApexIdx = r2.apexIdx;
    loop2RightIdx = r2.loopExitIdx;
    stem2MidDescIdx = r2.midDescIdx;
  }

  // 5) Junction J23
  {
    const from = stemEnds[1].descEnd;
    const to = stemEnds[2].ascStart;
    const m0 = scale3(norm3(from.tangent), 56);
    const m1 = scale3(norm3(to.tangent), 56);
    for (let i = 1; i < 20; i++) {
      const t = i / 20;
      const bell = Math.sin(t * Math.PI);
      const pos = add3(hermite3(from.pos, m0, to.pos, m1, t), scale3(v3(2, 12, 6), bell * bell));
      pushSample(pos, 0.92 - bell * 0.28, -0.05 + t * 0.6, norm3(lerp3(from.radial, to.radial, t)));
    }
  }

  // 6) Stem III
  {
    const r3 = appendHairpin(2, 0.62);
    loop3ApexIdx = r3.apexIdx;
    stem3BulgeIdx = r3.midDescIdx;
  }

  // 7) Junction J31
  {
    const from = stemEnds[2].descEnd;
    const to = stemEnds[0].descStart;
    const m0 = scale3(norm3(from.tangent), 56);
    const m1 = scale3(norm3(to.tangent), 48);
    for (let i = 1; i < 24; i++) {
      const t = i / 24;
      const bell = Math.sin(t * Math.PI);
      const pos = add3(
        hermite3(from.pos, m0, to.pos, m1, t),
        scale3(v3(0, 30 + Math.sin(theta + 1.1) * 2.8, 12), bell * bell),
      );
      pushSample(
        pos,
        0.92 - bell * 0.26,
        0.55 - t * 1.05,
        norm3(lerp3(from.radial, to.radial, t)),
      );
    }
  }

  // 8) Stem I descending return
  {
    const spec = stems[0];
    const steps = spec.pairCount * 4;
    for (let i = 0; i <= steps; i++) {
      const t = 1 - i / steps;
      const ev = evaluateStemStrand(spec, t, true, theta, e);
      const idx = pushSample(ev.pos, 0.96 + Math.sin(t * Math.PI) * 0.12, -0.5, ev.radial);
      const mirrorI = steps - i;
      if (mirrorI > 0 && mirrorI < steps && mirrorI % 4 === 2) stem1DescPairIdx.push(idx);
    }

    stem1DescPairIdx.reverse();
    const nPairs = Math.min(stem1AscPairIdx.length, stem1DescPairIdx.length);
    for (let k = 0; k < nPairs; k++) {
      basePairs.push({
        idxA: stem1AscPairIdx[k],
        idxB: stem1DescPairIdx[k],
        bonds: world.pairTypes[pairCursor++ % world.pairTypes.length],
        stemId: 0,
      });
    }
  }

  // 9) Calligraphic 3' exit tail
  const s1End = stemEnds[0].descEnd;
  const tail3Pos = v3(
    -338 + Math.cos(theta) * 3,
    s1End.pos.y + 18 + Math.sin(theta) * 2.5,
    s1End.pos.z - 12,
  );
  for (let i = 1; i <= 18; i++) {
    const t = i / 18;
    const pos = hermite3(
      s1End.pos,
      scale3(norm3(s1End.tangent), 52),
      tail3Pos,
      v3(-56, 6, -8),
      t,
    );
    pushSample(pos, 1.0 - smoothstep(0.0, 0.92, t) * 0.56, -0.45, s1End.radial);
  }

  // 3-pass gentle Laplacian smoothing for velvet C2 continuity
  for (let pass = 0; pass < 3; pass++) {
    const nextPos = rawSamples.map((s) => ({ ...s.pos }));
    const nextRad = rawSamples.map((s) => ({ ...s.radialHint }));
    for (let i = 1; i < rawSamples.length - 1; i++) {
      const prev = rawSamples[i - 1].pos;
      const cur = rawSamples[i].pos;
      const next = rawSamples[i + 1].pos;
      nextPos[i] = {
        x: cur.x * 0.68 + (prev.x + next.x) * 0.16,
        y: cur.y * 0.68 + (prev.y + next.y) * 0.16,
        z: cur.z * 0.68 + (prev.z + next.z) * 0.16,
      };
      nextRad[i] = norm3(
        add3(
          scale3(rawSamples[i].radialHint, 0.64),
          scale3(add3(rawSamples[i - 1].radialHint, rawSamples[i + 1].radialHint), 0.18),
        ),
      );
    }
    for (let i = 1; i < rawSamples.length - 1; i++) {
      rawSamples[i].pos = nextPos[i];
      rawSamples[i].radialHint = nextRad[i];
    }
  }

  let totalLen = 0;
  const cumLen = new Float64Array(rawSamples.length);
  for (let i = 1; i < rawSamples.length; i++) {
    totalLen += len3(sub3(rawSamples[i].pos, rawSamples[i - 1].pos));
    cumLen[i] = totalLen;
  }
  const invLen = totalLen > 1e-6 ? 1 / totalLen : 1;
  for (let i = 0; i < rawSamples.length; i++) {
    rawSamples[i].s = cumLen[i] * invLen;
  }

  const tertiaryLinks: TertiaryLink[] = [
    { idxA: loop2ApexIdx, idxB: loop3ApexIdx, archOut: v3(18, -32, 16) },
    { idxA: loop2RightIdx, idxB: stem3BulgeIdx, archOut: v3(14, -14, -18) },
    { idxA: stem1MidAscIdx, idxB: stem2MidDescIdx, archOut: v3(-26, -24, 18) },
  ];

  const junctionCenter = v3(-8 + Math.sin(theta) * 2.5, 18 + Math.cos(theta) * 2.5, 2);
  return { samples: rawSamples, basePairs, tertiaryLinks, junctionCenter };
}

interface Projected2D {
  x: number;
  y: number;
  z: number;
  scale: number;
}

const CAMERA_DIST = 940;
const FOLD_CX = LOGICAL_WIDTH * 0.51;
const FOLD_CY = LOGICAL_HEIGHT * 0.54;

function projectFold3D(p: Vec3, yaw: number, pitch: number, roll: number): Projected2D {
  const r = rotatePoint(p, yaw, pitch, roll);
  const depth = CAMERA_DIST - r.z;
  const scale = CAMERA_DIST / Math.max(240, depth);
  return {
    x: FOLD_CX + r.x * scale,
    y: FOLD_CY + r.y * scale,
    z: r.z,
    scale,
  };
}

function topoElevation(x: number, baseY: number, vFrac: number, seedPhase: number): number {
  const u = (x - 42) / (LOGICAL_WIDTH - 84);
  const env = Math.pow(Math.sin(clamp(u, 0, 1) * Math.PI), 0.9);
  const basins = [
    { cx: 265, cy: 205, sx: 118, sy: 62, amp: -17.0 },
    { cx: 465, cy: 175, sx: 132, sy: 76, amp: -24.0 },
    { cx: 668, cy: 196, sx: 114, sy: 64, amp: -18.0 },
    { cx: 452, cy: 252, sx: 88, sy: 44, amp: 10.5 },
  ];
  let pot = 0;
  for (const b of basins) {
    const dx = (x - b.cx) / b.sx;
    const dy = (baseY - b.cy) / b.sy;
    pot += b.amp * Math.exp(-(dx * dx + dy * dy));
  }
  const wave =
    Math.sin(u * Math.PI * 3.0 + vFrac * 2.4 + seedPhase * 0.15) * 4.0 +
    Math.cos(u * Math.PI * 5.5 - vFrac * 3.1) * 1.4;
  return (pot + wave) * env;
}

interface DrawCmd {
  z: number;
  draw: (ctx: SKRSContext2D) => void;
}

const LIGHT_KEY = norm3(v3(-0.36, -0.70, 0.62));

function drawActRnaFm(
  ctx: SKRSContext2D,
  world: WorldData,
  uLoop: number,
  theta: number,
  wFold: number,
  topoCanvas: Canvas,
): void {
  if (wFold < 0.015) return;

  const bgStep = Math.round(wFold * 5) / 5;
  if (bgStep > 0.04) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = bgStep;
    ctx.drawImage(topoCanvas, 0, 0);
    ctx.restore();
  }

  const yaw = 0.095 * Math.sin(theta) + 0.015 * Math.sin(2 * theta);
  const pitch = 0.048 * Math.cos(theta) - 0.012;
  const roll = 0.010 * Math.sin(theta - 0.65);

  const fold = buildCoaxialRnaFold(theta, world);
  const samples = fold.samples;
  const n = samples.length;

  const proj: Projected2D[] = new Array(n);
  const camRad: Vec3[] = new Array(n);
  for (let i = 0; i < n; i++) {
    proj[i] = projectFold3D(samples[i].pos, yaw, pitch, roll);
    camRad[i] = norm3(rotatePoint(samples[i].radialHint, yaw, pitch, roll));
  }

  const perpX = new Float64Array(n);
  const perpY = new Float64Array(n);
  const tanX = new Float64Array(n);
  const tanY = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = proj[Math.max(0, i - 1)];
    const b = proj[Math.min(n - 1, i + 1)];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    tanX[i] = dx / l;
    tanY[i] = dy / l;
    perpX[i] = -tanY[i];
    perpY[i] = tanX[i];
  }

  const edgeAX = new Float64Array(n);
  const edgeAY = new Float64Array(n);
  const edgeBX = new Float64Array(n);
  const edgeBY = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const twistMod = 0.72 + 0.28 * Math.cos(samples[i].s * Math.PI * 10 + 0.5);
    const hw = 3.25 * samples[i].stemWidthFactor * twistMod * proj[i].scale;
    edgeAX[i] = proj[i].x + perpX[i] * hw;
    edgeAY[i] = proj[i].y + perpY[i] * hw;
    edgeBX[i] = proj[i].x - perpX[i] * hw;
    edgeBY[i] = proj[i].y - perpY[i] * hw;
  }

  const drawList: DrawCmd[] = [];
  const attnWave = (s: number): number => {
    const d1 = wrapDist(s, (uLoop * 2) % 1);
    const d2 = wrapDist(s, (uLoop * 2 + 0.5) % 1);
    return clamp(
      Math.exp(-(d1 * d1) / (0.068 * 0.068)) + 0.36 * Math.exp(-(d2 * d2) / (0.055 * 0.055)),
      0,
      1,
    );
  };

  for (let i = 0; i < n - 1; i++) {
    const sMid = (samples[i].s + samples[i + 1].s) * 0.5;
    const zMid = (proj[i].z + proj[i + 1].z) * 0.5;
    const depth01 = clamp((zMid + 115) / 230, 0, 1);

    const ox = tanX[i + 1] * 0.55;
    const oy = tanY[i + 1] * 0.55;
    const x0a = edgeAX[i];
    const y0a = edgeAY[i];
    const x0b = edgeBX[i];
    const y0b = edgeBY[i];
    const x1a = edgeAX[i + 1] + ox;
    const y1a = edgeAY[i + 1] + oy;
    const x1b = edgeBX[i + 1] + ox;
    const y1b = edgeBY[i + 1] + oy;

    const n3 = norm3(add3(add3(camRad[i], camRad[i + 1]), v3(0, 0, 0.85)));
    const halfLambert = Math.pow(0.5 * dot3(n3, LIGHT_KEY) + 0.5, 1.55);
    const spec = Math.pow(clamp(dot3(n3, norm3(add3(LIGHT_KEY, v3(0, 0, 1)))), 0, 1), 10);
    const attn = attnWave(sMid);
    const shade = clamp(0.14 + halfLambert * 0.70 + spec * 0.25, 0, 1);
    const depthShade = shade * (0.44 + depth01 * 0.60);

    let col =
      depthShade < 0.44
        ? mixRgb(PALETTE.shadow, PALETTE.stone, depthShade / 0.44)
        : mixRgb(PALETTE.stone, PALETTE.ivory, (depthShade - 0.44) / 0.56);

    const tint = (samples[i].domainTint + samples[i + 1].domainTint) * 0.5;
    if (tint > 0) {
      col = mixRgb(col, PALETTE.celadon, tint * 0.26 * (0.42 + depth01 * 0.58));
    } else {
      col = mixRgb(col, PALETTE.champagne, -tint * 0.14 * (0.42 + depth01 * 0.58));
    }
    if (attn > 0.04) {
      col = mixRgb(col, PALETTE.champagne, attn * 0.50 * (0.52 + depth01 * 0.48));
    }

    const qCol: RGB = {
      r: Math.round(col.r / 16) * 16,
      g: Math.round(col.g / 16) * 16,
      b: Math.round(col.b / 16) * 16,
    };
    const railRaw = mixRgb(
      qCol,
      attn > 0.28 ? PALETTE.champagne : PALETTE.ivory,
      0.52 + depth01 * 0.24,
    );
    const qRail: RGB = {
      r: Math.round(railRaw.r / 16) * 16,
      g: Math.round(railRaw.g / 16) * 16,
      b: Math.round(railRaw.b / 16) * 16,
    };

    drawList.push({
      z: zMid,
      draw: (c) => {
        c.fillStyle = rgba(qCol, wFold);
        c.beginPath();
        c.moveTo(x0a, y0a);
        c.lineTo(x1a, y1a);
        c.lineTo(x1b, y1b);
        c.lineTo(x0b, y0b);
        c.closePath();
        c.fill();

        c.strokeStyle = rgba(qRail, 0.76 * wFold);
        c.lineWidth = 0.72;
        c.beginPath();
        c.moveTo(x0a, y0a);
        c.lineTo(x1a, y1a);
        c.stroke();
      },
    });
  }

  // Authentic 2-dash (A-U) & 3-dash (G-C) hydrogen bonds
  const hBondVis = smootherstep(0.18, 0.85, wFold);
  if (hBondVis > 0.02) {
    for (const bp of fold.basePairs) {
      const a = proj[bp.idxA];
      const b = proj[bp.idxB];
      const attn = Math.max(attnWave(samples[bp.idxA].s), attnWave(samples[bp.idxB].s));
      const zMid = (a.z + b.z) * 0.5 - 1.2;
      const depth01 = clamp((zMid + 115) / 230, 0, 1);

      const baseCol =
        bp.stemId === 2
          ? mixRgb(PALETTE.parchment, PALETTE.celadon, 0.48 + attn * 0.34)
          : mixRgb(PALETTE.parchment, PALETTE.champagne, 0.24 + attn * 0.62);
      const alpha = hBondVis * (0.48 + depth01 * 0.36) * (0.82 + attn * 0.34);

      drawList.push({
        z: zMid,
        draw: (c) => {
          c.strokeStyle = rgba(baseCol, alpha);
          c.lineWidth = 0.95 + attn * 0.38;
          c.lineCap = 'round';
          const inset = 0.16;
          const span = 1 - inset * 2;
          const slot = span / bp.bonds;
          const dashFrac = 0.58;
          for (let d = 0; d < bp.bonds; d++) {
            const t0 = inset + d * slot + slot * (1 - dashFrac) * 0.5;
            const t1 = t0 + slot * dashFrac;
            c.beginPath();
            c.moveTo(a.x + (b.x - a.x) * t0, a.y + (b.y - a.y) * t0);
            c.lineTo(a.x + (b.x - a.x) * t1, a.y + (b.y - a.y) * t1);
            c.stroke();
          }

          c.fillStyle = rgba(mixRgb(PALETTE.ivory, baseCol, 0.5), alpha * 0.95);
          c.beginPath();
          c.arc(a.x + (b.x - a.x) * 0.10, a.y + (b.y - a.y) * 0.10, 1.0, 0, Math.PI * 2);
          c.arc(b.x + (a.x - b.x) * 0.10, b.y + (a.y - b.y) * 0.10, 1.0, 0, Math.PI * 2);
          c.fill();
        },
      });
    }
  }

  // Delicate rosewood kissing-loop tertiary dashes
  const tertVis = smootherstep(0.28, 0.92, wFold);
  if (tertVis > 0.02) {
    for (const tc of fold.tertiaryLinks) {
      const pA = samples[tc.idxA].pos;
      const pB = samples[tc.idxB].pos;
      const mid = add3(lerp3(pA, pB, 0.5), tc.archOut);
      const attn = Math.max(attnWave(samples[tc.idxA].s), attnWave(samples[tc.idxB].s));
      const pulse = 0.65 + 0.35 * attn;

      const segs = 26;
      for (let k = 0; k < segs; k++) {
        if (k % 2 === 1) continue;
        const t0 = k / segs;
        const t1 = (k + 0.58) / segs;
        const evalQ = (t: number): Vec3 => {
          const it = 1 - t;
          return {
            x: it * it * pA.x + 2 * it * t * mid.x + t * t * pB.x,
            y: it * it * pA.y + 2 * it * t * mid.y + t * t * pB.y,
            z: it * it * pA.z + 2 * it * t * mid.z + t * t * pB.z,
          };
        };
        const q0 = projectFold3D(evalQ(t0), yaw, pitch, roll);
        const q1 = projectFold3D(evalQ(t1), yaw, pitch, roll);
        const zMid = (q0.z + q1.z) * 0.5;
        const depth01 = clamp((zMid + 115) / 230, 0, 1);

        drawList.push({
          z: zMid,
          draw: (c) => {
            c.strokeStyle = rgba(
              mixRgb(PALETTE.rosewood, PALETTE.champagne, attn * 0.32),
              tertVis * (0.36 + depth01 * 0.36) * pulse,
            );
            c.lineWidth = 0.85 + attn * 0.28;
            c.lineCap = 'round';
            c.beginPath();
            c.moveTo(q0.x, q0.y);
            c.lineTo(q1.x, q1.y);
            c.stroke();
          },
        });
      }

      for (const endIdx of [tc.idxA, tc.idxB]) {
        const ep = proj[endIdx];
        drawList.push({
          z: ep.z + 2.5,
          draw: (c) => {
            c.strokeStyle = rgba(PALETTE.rosewood, tertVis * 0.76 * pulse);
            c.lineWidth = 0.88;
            c.beginPath();
            c.arc(ep.x, ep.y, 2.7, 0, Math.PI * 2);
            c.stroke();
          },
        });
      }
    }
  }

  // Central 3-way junction latent attractor ring
  {
    const jc = projectFold3D(fold.junctionCenter, yaw, pitch, roll);
    const ringBreath = 1 + 0.12 * Math.sin(theta * 2);
    drawList.push({
      z: jc.z - 6,
      draw: (c) => {
        c.strokeStyle = rgba(PALETTE.celadon, 0.28 * wFold);
        c.lineWidth = 0.7;
        c.beginPath();
        c.arc(jc.x, jc.y, 11.2 * ringBreath * jc.scale, 0, Math.PI * 2);
        c.stroke();

        c.fillStyle = rgba(PALETTE.champagne, 0.66 * wFold);
        c.beginPath();
        c.arc(jc.x, jc.y, 1.6 * jc.scale, 0, Math.PI * 2);
        c.fill();
      },
    });
  }

  // Quiet orbiting 3D latent dust
  for (const sp of world.dust) {
    const p3 = v3(
      sp.cx + Math.cos(theta + sp.phaseX) * sp.rx,
      sp.cy + Math.sin(theta + sp.phaseY) * sp.ry,
      sp.cz + Math.sin(theta + sp.phaseZ) * sp.rz,
    );
    const pr = projectFold3D(p3, yaw, pitch, roll);
    const depth01 = clamp((pr.z + 120) / 240, 0, 1);
    const rad = sp.size * (0.65 + depth01 * 0.50) * pr.scale;
    const alpha = wFold * (0.24 + depth01 * 0.56);

    drawList.push({
      z: pr.z,
      draw: (c) => {
        c.fillStyle = rgba(sp.color, alpha);
        c.beginPath();
        c.arc(pr.x, pr.y, rad, 0, Math.PI * 2);
        c.fill();
      },
    });
  }

  drawList.sort((a, b) => a.z - b.z);
  for (let i = 0; i < drawList.length; i++) drawList[i].draw(ctx);

  // Subtle terminus jewel dots (zero text!)
  const p5 = proj[0];
  const p3 = proj[n - 1];
  ctx.fillStyle = rgba(PALETTE.champagne, 0.90 * wFold);
  ctx.beginPath();
  ctx.arc(p5.x, p5.y, 2.3, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = rgba(PALETTE.celadon, 0.90 * wFold);
  ctx.beginPath();
  ctx.arc(p3.x, p3.y, 2.3, 0, Math.PI * 2);
  ctx.fill();
}

// ---------------------------------------------------------------------------
// ACT II — ModFormer Cathedral Observatory Harp (Zero Text!)
// ---------------------------------------------------------------------------

function drawArcComet(
  ctx: SKRSContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  isUpper: boolean,
  progress: number,
  dir: 1 | -1,
  color: RGB,
  strength: number,
): void {
  const t = dir === 1 ? progress : 1 - progress;
  const env = Math.sin(Math.PI * progress);
  const s = strength * Math.pow(env, 0.75);
  if (s < 0.05) return;

  const angleOf = (p: number): number =>
    isUpper ? Math.PI + p * Math.PI : Math.PI - p * Math.PI;

  const tailSpan = Math.min(0.13, 36 / Math.max(60, rx * Math.PI));
  const segs = 4;

  ctx.lineCap = 'round';
  for (let k = 0; k < segs; k++) {
    const f0 = k / segs;
    const f1 = (k + 1) / segs;
    const p0 = clamp(t - dir * tailSpan * (1 - f0), 0, 1);
    const p1 = clamp(t - dir * tailSpan * (1 - f1), 0, 1);
    if (Math.abs(p1 - p0) < 0.001) continue;

    const a0 = angleOf(p0);
    const a1 = angleOf(p1);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, a0, a1, a1 < a0);
    ctx.strokeStyle = rgba(mixRgb(color, PALETTE.ivory, f1 * 0.56), s * (0.20 + 0.74 * f1 * f1));
    ctx.lineWidth = 0.65 + 1.18 * f1;
    ctx.stroke();
  }

  const headA = angleOf(t);
  const hx = cx + rx * Math.cos(headA);
  const hy = cy + ry * Math.sin(headA);

  ctx.beginPath();
  ctx.arc(hx, hy, 2.6, 0, Math.PI * 2);
  ctx.fillStyle = rgba(color, s * 0.34);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(hx, hy, 1.35, 0, Math.PI * 2);
  ctx.fillStyle = rgba(PALETTE.ivory, clamp(s * 0.96, 0, 1));
  ctx.fill();
}

function drawStaticModFormerBase(ctx: SKRSContext2D, world: WorldData): void {
  for (const stem of world.lowerArcs) {
    ctx.beginPath();
    ctx.ellipse(stem.cx, MOD_BASE_Y, stem.rx, stem.ry, 0, 0, Math.PI, false);
    ctx.strokeStyle = rgba(stem.color, stem.baseAlpha * 0.92);
    ctx.lineWidth = stem.baseWidth;
    ctx.stroke();
  }

  for (const arc of world.upperChords) {
    ctx.beginPath();
    ctx.ellipse(arc.cx, MOD_BASE_Y, arc.rx, arc.ry, 0, Math.PI, Math.PI * 2, false);
    ctx.strokeStyle = rgba(arc.color, arc.baseAlpha * 0.90);
    ctx.lineWidth = arc.baseWidth;
    ctx.stroke();
  }

  ctx.strokeStyle = rgba(PALETTE.parchment, 0.72);
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  ctx.moveTo(MOD_X0, MOD_BASE_Y);
  ctx.lineTo(MOD_X1, MOD_BASE_Y);
  ctx.stroke();

  const tickCount = 140;
  for (let i = 0; i <= tickCount; i++) {
    const u = i / tickCount;
    const x = modX(u);
    const major = i % 10 === 0;
    const h = major ? 4.2 : 1.9;
    ctx.strokeStyle = rgba(PALETTE.stone, major ? 0.52 : 0.28);
    ctx.lineWidth = major ? 0.7 : 0.5;
    ctx.beginPath();
    ctx.moveTo(x, MOD_BASE_Y - h);
    ctx.lineTo(x, MOD_BASE_Y + h);
    ctx.stroke();
  }

  ctx.fillStyle = rgba(PALETTE.champagne, 0.88);
  ctx.beginPath();
  ctx.arc(MOD_X0, MOD_BASE_Y, 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = rgba(PALETTE.celadon, 0.88);
  ctx.beginPath();
  ctx.arc(MOD_X1, MOD_BASE_Y, 2.2, 0, Math.PI * 2);
  ctx.fill();

  for (const pearl of world.pearls) {
    const rCore = 1.7 + pearl.importance * 0.65;
    ctx.beginPath();
    ctx.arc(pearl.x, MOD_BASE_Y, rCore + 1.5, 0, Math.PI * 2);
    ctx.fillStyle = BG_HEX;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(pearl.x, MOD_BASE_Y, rCore, 0, Math.PI * 2);
    ctx.fillStyle = rgba(pearl.color, 0.84);
    ctx.fill();
  }
}

function drawActModFormer(
  ctx: SKRSContext2D,
  world: WorldData,
  uLoop: number,
  theta: number,
  wMod: number,
  modBaseCanvas: Canvas,
): void {
  if (wMod < 0.015) return;

  const baseStep = Math.round(wMod * 5) / 5;
  if (baseStep > 0.04) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = baseStep;
    ctx.drawImage(modBaseCanvas, 0, 0);
    ctx.restore();
  }

  const headU = 0.5 + 0.42 * Math.sin(theta * 2 - Math.PI * 0.5);
  const headX = modX(headU);

  for (const stem of world.lowerArcs) {
    const attend = Math.max(
      compactCosineWindow(headU - stem.u1, 0.095),
      compactCosineWindow(headU - stem.u2, 0.095),
    );
    if (attend > 0.12) {
      ctx.beginPath();
      ctx.ellipse(stem.cx, MOD_BASE_Y, stem.rx, stem.ry, 0, 0, Math.PI, false);
      ctx.strokeStyle = rgba(mixRgb(stem.color, PALETTE.ivory, attend * 0.46), wMod * attend * 0.56);
      ctx.lineWidth = stem.baseWidth + attend * 0.62;
      ctx.stroke();
    }
    if (stem.hasComet && wMod > 0.20) {
      drawArcComet(
        ctx,
        stem.cx,
        MOD_BASE_Y,
        stem.rx,
        stem.ry,
        false,
        (uLoop * 2 + stem.cometOffset) % 1,
        stem.cometDir,
        stem.color,
        wMod * (0.62 + attend * 0.34),
      );
    }
  }

  for (const arc of world.upperChords) {
    const attend = Math.max(
      compactCosineWindow(headU - arc.u1, 0.10),
      compactCosineWindow(headU - arc.u2, 0.10),
    );
    if (attend > 0.12) {
      ctx.beginPath();
      ctx.ellipse(arc.cx, MOD_BASE_Y, arc.rx, arc.ry, 0, Math.PI, Math.PI * 2, false);
      ctx.strokeStyle = rgba(mixRgb(arc.color, PALETTE.ivory, attend * 0.52), wMod * attend * 0.62);
      ctx.lineWidth = arc.baseWidth + attend * 0.68;
      ctx.stroke();
    }
    if (arc.hasComet && wMod > 0.18) {
      drawArcComet(
        ctx,
        arc.cx,
        MOD_BASE_Y,
        arc.rx,
        arc.ry,
        true,
        (uLoop * 2 + arc.cometOffset) % 1,
        arc.cometDir,
        arc.color,
        wMod * (0.68 + attend * 0.32),
      );
    }
  }

  const reticleR = 5.6 + 1.4 * Math.sin(theta * 3);
  ctx.beginPath();
  ctx.arc(headX, MOD_BASE_Y, reticleR, 0, Math.PI * 2);
  ctx.strokeStyle = rgba(PALETTE.champagne, wMod * 0.60);
  ctx.lineWidth = 0.8;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(headX, MOD_BASE_Y - 14);
  ctx.lineTo(headX, MOD_BASE_Y + 14);
  ctx.strokeStyle = rgba(PALETTE.ivory, wMod * 0.36);
  ctx.lineWidth = 0.65;
  ctx.stroke();

  for (const pearl of world.pearls) {
    const excite = compactCosineWindow(headU - pearl.u, 0.14);
    if (excite < 0.10) continue;

    ctx.beginPath();
    ctx.arc(pearl.x, MOD_BASE_Y, 4.4 + excite * 4.5, 0, Math.PI * 2);
    ctx.strokeStyle = rgba(pearl.color, wMod * excite * 0.60);
    ctx.lineWidth = 0.75;
    ctx.stroke();

    const rCore = (1.7 + pearl.importance * 0.65) + excite * 0.7;
    ctx.beginPath();
    ctx.arc(pearl.x, MOD_BASE_Y, rCore, 0, Math.PI * 2);
    ctx.fillStyle = rgba(mixRgb(pearl.color, PALETTE.ivory, excite * 0.55), wMod * 0.96);
    ctx.fill();

    if (excite > 0.30) {
      ctx.beginPath();
      ctx.arc(pearl.x, MOD_BASE_Y, rCore * 0.44, 0, Math.PI * 2);
      ctx.fillStyle = rgba(PALETTE.ivory, wMod * excite * 0.95);
      ctx.fill();
    }
  }
}

// ---------------------------------------------------------------------------
// ACT III — Crystal-Clear Visual Central-Dogma Lifecycle (Zero Text!)
// ---------------------------------------------------------------------------

const RIBOSOME_XS = [346, 424, 502, 580] as const;

function mRnaCenterY(x: number): number {
  const u = clamp((x - PORE_X) / (DECAY_X - PORE_X), 0, 1);
  return MRNA_Y + 3.2 * Math.sin(u * Math.PI * 2.0);
}

function drawRibosomeSilhouette(ctx: SKRSContext2D, rx: number, my: number): void {
  ctx.save();
  // Upper 60S large subunit with top nascent-peptide exit notch
  ctx.beginPath();
  ctx.moveTo(rx - 15.5, my - 3.2);
  ctx.bezierCurveTo(rx - 16.5, my - 15.5, rx - 7.5, my - 21.0, rx - 2.0, my - 19.2);
  ctx.quadraticCurveTo(rx, my - 17.5, rx + 2.0, my - 19.2);
  ctx.bezierCurveTo(rx + 8.5, my - 21.0, rx + 16.5, my - 15.0, rx + 15.5, my - 3.2);
  ctx.quadraticCurveTo(rx, my - 1.6, rx - 15.5, my - 3.2);
  ctx.closePath();

  ctx.fillStyle = 'rgba(25, 29, 36, 0.92)';
  ctx.fill();
  ctx.strokeStyle = rgba(PALETTE.parchment, 0.58);
  ctx.lineWidth = 0.9;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(rx - 12.0, my - 6.5);
  ctx.bezierCurveTo(rx - 11.5, my - 14.0, rx - 6.0, my - 17.0, rx - 2.2, my - 16.5);
  ctx.strokeStyle = rgba(PALETTE.ivory, 0.24);
  ctx.lineWidth = 0.65;
  ctx.stroke();

  // Lower 40S small subunit cradled below the mRNA channel
  ctx.beginPath();
  ctx.moveTo(rx - 11.8, my + 3.4);
  ctx.quadraticCurveTo(rx, my + 2.0, rx + 11.8, my + 3.4);
  ctx.bezierCurveTo(rx + 12.2, my + 11.8, rx + 5.5, my + 13.8, rx, my + 13.6);
  ctx.bezierCurveTo(rx - 5.5, my + 13.8, rx - 12.2, my + 11.8, rx - 11.8, my + 3.4);
  ctx.closePath();

  ctx.fillStyle = 'rgba(21, 24, 30, 0.92)';
  ctx.fill();
  ctx.strokeStyle = rgba(PALETTE.slate, 0.56);
  ctx.lineWidth = 0.82;
  ctx.stroke();
  ctx.restore();
}

function drawStaticLifecycleBase(ctx: SKRSContext2D, world: WorldData): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1) Nuclear Envelope Double-Membrane Arc dissolving softly into obsidian + Pore Aperture
  const nucCx = -36;
  const nucCy = MRNA_Y;
  const rOuter = PORE_X - nucCx; // 324
  const rInner = rOuter - 6.5;

  const drawBilayerArc = (startA: number, endA: number, yTop: number, yBot: number): void => {
    const outerGrad = ctx.createLinearGradient(0, yTop, 0, yBot);
    outerGrad.addColorStop(0.0, 'rgba(124,152,179,0.00)');
    outerGrad.addColorStop(0.28, 'rgba(124,152,179,0.62)');
    outerGrad.addColorStop(0.72, 'rgba(124,152,179,0.62)');
    outerGrad.addColorStop(1.0, 'rgba(124,152,179,0.00)');

    ctx.strokeStyle = outerGrad;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(nucCx, nucCy, rOuter, startA, endA, false);
    ctx.stroke();

    const innerGrad = ctx.createLinearGradient(0, yTop, 0, yBot);
    innerGrad.addColorStop(0.0, 'rgba(124,152,179,0.00)');
    innerGrad.addColorStop(0.28, 'rgba(124,152,179,0.36)');
    innerGrad.addColorStop(0.72, 'rgba(124,152,179,0.36)');
    innerGrad.addColorStop(1.0, 'rgba(124,152,179,0.00)');

    ctx.strokeStyle = innerGrad;
    ctx.lineWidth = 0.78;
    ctx.beginPath();
    ctx.arc(nucCx, nucCy, rInner, startA, endA, false);
    ctx.stroke();
  };

  drawBilayerArc(-0.34, -0.048, 36, 152);
  drawBilayerArc(0.048, 0.27, 144, 236);

  // Nuclear pore complex (NPC) rim collars
  for (const sign of [-1, 1] as const) {
    const aLip = sign * 0.048;
    const ox = nucCx + rOuter * Math.cos(aLip);
    const oy = nucCy + rOuter * Math.sin(aLip);
    const ix = nucCx + rInner * Math.cos(aLip);
    const iy = nucCy + rInner * Math.sin(aLip);

    ctx.strokeStyle = rgba(PALETTE.parchment, 0.72);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(ix - 2.5, iy);
    ctx.lineTo(ox + 2.5, oy);
    ctx.stroke();

    ctx.fillStyle = rgba(PALETTE.glacial, 0.85);
    ctx.beginPath();
    ctx.arc(ox + 2.5, oy, 1.8, 0, Math.PI * 2);
    ctx.arc(ix - 2.5, iy, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle chromatin transcription template arcs inside nucleus
  const chromPaths: Array<[number, number, number, number, number, number]> = [
    [92, 92, 134, 118, 174, 112],
    [82, 148, 132, 138, 180, 152],
    [96, 196, 142, 174, 186, 182],
  ];
  for (const [x0, y0, cx, cy, x1, y1] of chromPaths) {
    ctx.strokeStyle = rgba(PALETTE.slate, 0.24);
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x1, y1);
    ctx.stroke();

    ctx.fillStyle = rgba(PALETTE.glacial, 0.65);
    ctx.beginPath();
    ctx.arc(x0 + 18, lerp(y0, cy, 0.45), 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2) Cytoplasmic mRNA Backbone Track + 4 Two-Subunit Ribosomes
  ctx.strokeStyle = rgba(PALETTE.celadon, 0.42);
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  for (let i = 0; i <= 64; i++) {
    const x = lerp(PORE_X - 8, DECAY_X, i / 64);
    const y = mRnaCenterY(x);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  for (const rx of RIBOSOME_XS) {
    drawRibosomeSilhouette(ctx, rx, mRnaCenterY(rx));
  }

  // 3) Open Copper Exosome Ring at start of Turnover Zone
  {
    const ex = 654;
    const ey = mRnaCenterY(DECAY_X);
    ctx.strokeStyle = rgba(PALETTE.copper, 0.42);
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.arc(ex, ey, 9.5, 0.42, Math.PI * 2 - 0.42, false);
    ctx.stroke();

    ctx.strokeStyle = rgba(PALETTE.rosewood, 0.26);
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.arc(ex, ey, 13.0, 0.65, Math.PI * 2 - 0.65, false);
    ctx.stroke();
  }

  // 4) Synchronized Analytical Compartment Curves (Lower Band)
  const baseGrad = ctx.createLinearGradient(LIFE_X0, 0, LIFE_X1, 0);
  baseGrad.addColorStop(0.0, 'rgba(94,96,102,0.00)');
  baseGrad.addColorStop(0.08, 'rgba(94,96,102,0.28)');
  baseGrad.addColorStop(0.92, 'rgba(94,96,102,0.28)');
  baseGrad.addColorStop(1.0, 'rgba(94,96,102,0.00)');
  ctx.strokeStyle = baseGrad;
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  ctx.moveTo(LIFE_X0, KINETIC_BASE_Y);
  ctx.lineTo(LIFE_X1, KINETIC_BASE_Y);
  ctx.stroke();

  for (const vx of [PORE_X, DECAY_X]) {
    ctx.strokeStyle = rgba(PALETTE.stone, 0.16);
    ctx.lineWidth = 0.55;
    ctx.setLineDash([2.5, 4.0]);
    ctx.beginPath();
    ctx.moveTo(vx, 224);
    ctx.lineTo(vx, KINETIC_BASE_Y + 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const steps = 96;
  for (const curve of world.kineticCurves) {
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const x = LIFE_X0 + u * LIFE_SPAN;
      const y = KINETIC_BASE_Y - curve.evalBase(u) * curve.peakHeight;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let i = steps; i >= 0; i--) {
      const u = i / steps;
      const x = LIFE_X0 + u * LIFE_SPAN;
      const y = Math.min(KINETIC_BASE_Y, KINETIC_BASE_Y - curve.evalBase(u) * curve.peakHeight + 13);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = rgba(curve.color, curve.fillAlpha);
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const x = LIFE_X0 + u * LIFE_SPAN;
      const y = KINETIC_BASE_Y - curve.evalBase(u) * curve.peakHeight;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = rgba(curve.color, curve.strokeAlpha);
    ctx.lineWidth = curve.lineWidth;
    ctx.stroke();
  }
}

function drawActLifecycle(
  ctx: SKRSContext2D,
  world: WorldData,
  uLoop: number,
  theta: number,
  wChrona: number,
  lifeBaseCanvas: Canvas,
): void {
  if (wChrona < 0.015) return;

  const baseStep = Math.round(wChrona * 5) / 5;
  if (baseStep > 0.04) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = baseStep;
    ctx.drawImage(lifeBaseCanvas, 0, 0);
    ctx.restore();
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Nuclear Synthesis & Export Filaments Converging Through Nuclear Pore
  const nuclearStreams: Array<{ y0: number; cy: number; phase: number; speed: 1 | 2 }> = [
    { y0: 98, cy: 112, phase: 0.00, speed: 2 },
    { y0: 122, cy: 132, phase: 0.33, speed: 2 },
    { y0: 148, cy: 148, phase: 0.16, speed: 2 },
    { y0: 174, cy: 164, phase: 0.66, speed: 2 },
    { y0: 192, cy: 178, phase: 0.50, speed: 2 },
  ];

  for (const ns of nuclearStreams) {
    const p = (uLoop * ns.speed + ns.phase) % 1;
    const edgeA = smoothstep(0.0, 0.16, p) * (1 - smoothstep(0.84, 1.0, p));
    if (edgeA < 0.04) continue;

    const evalPos = (t: number): { x: number; y: number } => {
      const x = lerp(112, PORE_X + 24, t);
      const funnel = smootherstep(0.0, 0.88, t);
      const y = lerp(ns.y0, MRNA_Y, funnel) + Math.sin(t * Math.PI * 2 - theta) * 2.8 * (1 - funnel);
      return { x, y };
    };

    const tailLen = 0.24;
    const segs = 6;
    for (let s = 0; s < segs; s++) {
      const f0 = s / segs;
      const f1 = (s + 1) / segs;
      const t0 = clamp(p - tailLen * (1 - f0), 0, 1);
      const t1 = clamp(p - tailLen * (1 - f1), 0, 1);
      if (t1 <= t0 + 0.002) continue;

      const q0 = evalPos(t0);
      const q1 = evalPos(t1);
      const col = mixRgb(PALETTE.glacial, PALETTE.celadon, smoothstep(0.65, 0.96, t1));
      ctx.strokeStyle = rgba(col, wChrona * edgeA * (0.16 + 0.78 * f1 * f1));
      ctx.lineWidth = 0.85 + 0.85 * f1;
      ctx.beginPath();
      ctx.moveTo(q0.x, q0.y);
      ctx.lineTo(q1.x, q1.y);
      ctx.stroke();
    }

    const head = evalPos(p);
    ctx.fillStyle = rgba(PALETTE.ivory, wChrona * edgeA * 0.92);
    ctx.beginPath();
    ctx.arc(head.x, head.y, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle splicing lariat micro-ring inside nucleus
  {
    const sp = (uLoop * 2 + 0.2) % 1;
    const sAlpha = Math.sin(sp * Math.PI) * wChrona * 0.48;
    if (sAlpha > 0.04) {
      const sx = 232 + sp * 14;
      const sy = 132 - sp * 28;
      ctx.strokeStyle = rgba(PALETTE.slate, sAlpha);
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.arc(sx, sy, 4.2 + sp * 2.2, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Flowing cytoplasmic mRNA codon micro-beads
  const codonCount = 12;
  for (let i = 0; i < codonCount; i++) {
    const frac = (i / codonCount + uLoop * 3) % 1;
    const x = lerp(PORE_X - 4, DECAY_X + 6, frac);
    const y = mRnaCenterY(x);
    const edgeA = smoothstep(0.0, 0.08, frac) * (1 - smoothstep(0.92, 1.0, frac));
    const col = mixRgb(PALETTE.celadon, PALETTE.ivory, 0.45);

    ctx.fillStyle = rgba(col, wChrona * edgeA * 0.82);
    ctx.beginPath();
    ctx.arc(x, y, 1.55, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4 Ribosomes budding progressively longer golden protein pearl chains upward (3 -> 5 -> 7 -> 9)
  const chainLengths = [3, 5, 7, 9] as const;
  for (let ri = 0; ri < RIBOSOME_XS.length; ri++) {
    const rx = RIBOSOME_XS[ri];
    const my = mRnaCenterY(rx);
    const pearlCount = chainLengths[ri];
    const baseY = my - 19.5;

    const sway = Math.sin(theta * 2 - ri * 0.85) * 2.4;
    const pulseHead = (uLoop * 3 - ri * 0.16 + 1) % 1;

    const pts: Array<{ x: number; y: number }> = [];
    for (let k = 0; k < pearlCount; k++) {
      const f = (k + 0.5) / pearlCount;
      const rise = 7.2 + k * 7.8;
      const coil = k >= 4 ? Math.sin((k - 3) * 1.15 + theta) * (3.6 + (k - 4) * 0.85) : 0;
      const px = rx + f * (10 + ri * 4.5) + sway * f + coil;
      const py = baseY - rise;
      pts.push({ x: px, y: py });
    }

    ctx.strokeStyle = rgba(PALETTE.champagne, wChrona * 0.58);
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(rx, baseY + 1.5);
    for (const pt of pts) ctx.lineTo(pt.x, pt.y);
    ctx.stroke();

    for (let k = 0; k < pts.length; k++) {
      const pt = pts[k];
      const f = k / Math.max(1, pts.length - 1);
      const dPulse = wrapDist(f, pulseHead);
      const glow = Math.exp(-(dPulse * dPulse) / (0.16 * 0.16));
      const pCol = mixRgb(PALETTE.champagne, PALETTE.ivory, 0.18 + glow * 0.55);
      const rPearl = 1.9 + glow * 0.55 + (k === pts.length - 1 ? 0.35 : 0);

      if (glow > 0.45) {
        ctx.fillStyle = rgba(PALETTE.champagne, wChrona * glow * 0.28);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, rPearl + 2.0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = rgba(pCol, wChrona * (0.82 + glow * 0.18));
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, rPearl, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Newly released folded golden protein cluster detaching from Ribosome 4
  {
    const rel = (uLoop * 2) % 1;
    const relAlpha = smoothstep(0.0, 0.18, rel) * (1 - smoothstep(0.72, 1.0, rel)) * wChrona;
    if (relAlpha > 0.04) {
      const cx = 612 + rel * 46;
      const cy = 62 - rel * 16 + Math.sin(rel * Math.PI * 2) * 3.5;
      const clusterOffsets: Array<[number, number]> = [
        [-4.2, -2.0],
        [0.0, -4.6],
        [4.4, -1.6],
        [2.6, 3.2],
        [-2.8, 3.0],
      ];
      ctx.strokeStyle = rgba(PALETTE.champagne, relAlpha * 0.52);
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      for (let i = 0; i < clusterOffsets.length; i++) {
        const [ox, oy] = clusterOffsets[i];
        if (i === 0) ctx.moveTo(cx + ox, cy + oy);
        else ctx.lineTo(cx + ox, cy + oy);
      }
      ctx.closePath();
      ctx.stroke();

      for (const [ox, oy] of clusterOffsets) {
        ctx.fillStyle = rgba(mixRgb(PALETTE.champagne, PALETTE.ivory, 0.32), relAlpha * 0.90);
        ctx.beginPath();
        ctx.arc(cx + ox, cy + oy, 2.0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Fragmenting mRNA & dispersing warm-copper / rosewood turnover flecks
  const fragCount = 6;
  for (let i = 0; i < fragCount; i++) {
    const f = (i / fragCount + uLoop * 2) % 1;
    const x0 = DECAY_X + f * 124;
    const segLen = lerp(16, 3.5, f);
    const y0 = mRnaCenterY(DECAY_X) + Math.sin(f * Math.PI * 3 + i) * (2.5 + f * 7.5);
    const fade = smoothstep(0.0, 0.12, f) * (1 - smoothstep(0.68, 1.0, f));
    if (fade < 0.04) continue;

    const col = mixRgb(PALETTE.celadon, PALETTE.copper, smoothstep(0.05, 0.55, f));
    ctx.strokeStyle = rgba(col, wChrona * fade * 0.76);
    ctx.lineWidth = lerp(1.15, 0.65, f);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + segLen, y0 + (i % 2 === 0 ? 1.5 : -1.5));
    ctx.stroke();
  }

  for (const fl of world.decayFlecks) {
    const p = (uLoop * 2 + fl.phase0 + 1) % 1;
    const fade = smoothstep(0.0, 0.14, p) * (1 - smoothstep(0.58, 1.0, p));
    if (fade < 0.04) continue;

    const ease = Math.pow(p, 0.85);
    const fx = DECAY_X + 26 + ease * fl.driftX;
    const fy = mRnaCenterY(DECAY_X) + fl.laneY * (1 - ease * 0.4) + ease * fl.driftY;
    const col =
      fl.tone === 'copper'
        ? PALETTE.copper
        : fl.tone === 'rosewood'
          ? PALETTE.rosewood
          : PALETTE.champagne;

    ctx.fillStyle = rgba(col, wChrona * fade * 0.80);
    ctx.beginPath();
    ctx.arc(fx, fy, fl.size * (1 - p * 0.35), 0, Math.PI * 2);
    ctx.fill();
  }

  // Synchronized glowing kinetic curve tracer pearls
  for (const curve of world.kineticCurves) {
    const tracerU = ((uLoop * 2 + curve.tracerPhase) % 1 + 1) % 1;
    const edgeFade = smoothstep(0.02, 0.10, tracerU) * (1 - smoothstep(0.88, 0.99, tracerU));
    if (edgeFade < 0.04) continue;

    const px = LIFE_X0 + tracerU * LIFE_SPAN;
    const py = KINETIC_BASE_Y - curve.evalBase(tracerU) * curve.peakHeight;

    ctx.strokeStyle = rgba(curve.color, wChrona * edgeFade * 0.28);
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(px, py + 2.5);
    ctx.lineTo(px, KINETIC_BASE_Y);
    ctx.stroke();

    ctx.fillStyle = rgba(curve.color, wChrona * edgeFade * 0.36);
    ctx.beginPath();
    ctx.arc(px, py, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = rgba(PALETTE.ivory, wChrona * edgeFade * 0.96);
    ctx.beginPath();
    ctx.arc(px, py, 1.55, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ---------------------------------------------------------------------------
// Static Matte Obsidian Base + Discreet Unlabeled 14-Day Activity Ticks
// ---------------------------------------------------------------------------

function drawObsidianAndActivityTicks(ctx: SKRSContext2D, activity: Activity): void {
  ctx.fillStyle = BG_HEX;
  ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

  const barStep = 6.2;
  const barW = 2.0;
  const totalW = (activity.length - 1) * barStep + barW;
  const x0 = LOGICAL_WIDTH - 28 - totalW;
  const baseY = LOGICAL_HEIGHT - 18;

  ctx.strokeStyle = rgba(PALETTE.graphite, 0.90);
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(x0 - 3, baseY + 1.5);
  ctx.lineTo(x0 + totalW + 2, baseY + 1.5);
  ctx.stroke();

  const heights = [2.0, 4.8, 7.6, 10.6, 13.4];
  const colors: RGB[] = [
    PALETTE.graphite,
    PALETTE.stone,
    PALETTE.celadon,
    PALETTE.champagne,
    PALETTE.ivory,
  ];
  const alphas = [0.65, 0.72, 0.80, 0.88, 0.94];

  for (let i = 0; i < activity.length; i++) {
    const lvl = activity[i];
    const h = heights[lvl];
    ctx.fillStyle = rgba(colors[lvl], alphas[lvl]);
    ctx.fillRect(x0 + i * barStep, baseY - h, barW, h);
  }
}

function buildTopoCanvas(world: WorldData): Canvas {
  const c = createCanvas(OUT_WIDTH, OUT_HEIGHT);
  const ctx = c.getContext('2d');
  ctx.scale(RENDER_SCALE, RENDER_SCALE);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const rows = 9;
  for (let row = 0; row < rows; row++) {
    const vFrac = row / (rows - 1);
    const baseY = 114 + vFrac * 176;
    const bell = Math.sin(vFrac * Math.PI);
    const isCrest = row === 3 || row === 4 || row === 5;
    const col = isCrest
      ? mixRgb(PALETTE.slateDark, PALETTE.celadon, 0.24 * bell)
      : mixRgb(PALETTE.graphite, PALETTE.slateDark, 0.40 + bell * 0.44);

    ctx.beginPath();
    for (let i = 0; i <= 110; i++) {
      const u = i / 110;
      const x = 42 + u * (LOGICAL_WIDTH - 84);
      const y = baseY + topoElevation(x, baseY, vFrac, world.contourSeeds[row] ?? 0);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = rgba(col, 0.22 + bell * 0.34);
    ctx.lineWidth = isCrest ? 0.78 : 0.58;
    ctx.stroke();
  }
  return c;
}

// ---------------------------------------------------------------------------
// Exported Frame Renderer Factory
// ---------------------------------------------------------------------------

export function createRenderer(world: WorldData): (frame: number) => Uint8ClampedArray {
  const bgCanvas = createCanvas(OUT_WIDTH, OUT_HEIGHT);
  const bgCtx = bgCanvas.getContext('2d');
  bgCtx.scale(RENDER_SCALE, RENDER_SCALE);
  drawObsidianAndActivityTicks(bgCtx, world.activity);

  const topoCanvas = buildTopoCanvas(world);

  const modBaseCanvas = createCanvas(OUT_WIDTH, OUT_HEIGHT);
  const modCtx = modBaseCanvas.getContext('2d');
  modCtx.scale(RENDER_SCALE, RENDER_SCALE);
  drawStaticModFormerBase(modCtx, world);

  const lifeBaseCanvas = createCanvas(OUT_WIDTH, OUT_HEIGHT);
  const lifeCtx = lifeBaseCanvas.getContext('2d');
  lifeCtx.scale(RENDER_SCALE, RENDER_SCALE);
  drawStaticLifecycleBase(lifeCtx, world);

  const canvas = createCanvas(OUT_WIDTH, OUT_HEIGHT);
  const ctx = canvas.getContext('2d');

  return function renderFrame(frame: number): Uint8ClampedArray {
    const uLoop = frame / world.totalFrames;
    const theta = uLoop * Math.PI * 2;

    const wFold = actEnvelope(uLoop, 1 / 6);
    const wMod = actEnvelope(uLoop, 3 / 6);
    const wChrona = actEnvelope(uLoop, 5 / 6);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(bgCanvas, 0, 0);
    ctx.scale(RENDER_SCALE, RENDER_SCALE);

    drawActLifecycle(ctx, world, uLoop, theta, wChrona, lifeBaseCanvas);
    drawActModFormer(ctx, world, uLoop, theta, wMod, modBaseCanvas);
    drawActRnaFm(ctx, world, uLoop, theta, wFold, topoCanvas);

    return ctx.getImageData(0, 0, OUT_WIDTH, OUT_HEIGHT).data;
  };
}
