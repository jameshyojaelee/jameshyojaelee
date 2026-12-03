import { createCanvas, GlobalFonts, type SKRSContext2D } from '@napi-rs/canvas';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatRevDate } from './activity.js';
import {
  HEIGHT,
  SIDEBAR_X,
  WIDTH,
  quadBezier,
  sampleCells,
  type World,
} from './simulation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FONT_PATH = path.resolve(__dirname, '../assets/fonts/GeistMono.ttf');

let fontRegistered = false;
function ensureFont(): void {
  if (fontRegistered) return;
  GlobalFonts.registerFromPath(FONT_PATH, 'GeistMono');
  fontRegistered = true;
}

const FONT = 'GeistMono, monospace';

const BASE_COLORS: Record<string, { r: number; g: number; b: number }> = {
  A: { r: 56, g: 189, b: 248 },   // cyan
  C: { r: 0, g: 255, b: 136 },    // emerald
  G: { r: 255, g: 46, b: 147 },   // rose
  U: { r: 245, g: 158, b: 11 },   // amber
};

const COMPLEMENT: Record<string, string> = {
  A: 'U',
  U: 'A',
  C: 'G',
  G: 'C',
};

function drawHelixTrack(
  ctx: SKRSContext2D,
  theta: number,
  guideSeq: string,
  activeLocusFrac: number | null,
  activeProgress: number,
  activeColor: { r: number; g: number; b: number } | null,
): void {
  const hx = 48;
  const topY = 76;
  const botY = 290;
  const amp = 13.5;
  const turns = 2.5;
  const spin = theta * 2; // 2 seamless full rotations per loop

  // Whisper 5' / 3' strand markers
  ctx.font = `400 8px ${FONT}`;
  ctx.fillStyle = '#484850';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText("5'", hx, topY - 12);
  ctx.fillText("3'", hx, botY + 12);

  // Subtle base-pair rungs (drawn first so backbones sit cleanly over endpoints)
  const rungCount = 20;
  for (let i = 0; i < rungCount; i++) {
    const frac = (i + 0.5) / rungCount;
    const y = topY + frac * (botY - topY);
    const phase = frac * turns * Math.PI * 2 - spin;
    const sinP = Math.sin(phase);
    const cosP = Math.cos(phase); // depth proxy (-1 back .. +1 front)

    const x1 = hx + sinP * amp;
    const x2 = hx - sinP * amp;
    const midX = (x1 + x2) * 0.5;

    const base = guideSeq[i % guideSeq.length] ?? 'A';
    const comp = COMPLEMENT[base] ?? 'U';
    const c1 = BASE_COLORS[base];
    const c2 = BASE_COLORS[comp];

    // Boost rung glow near active CRISPR edit locus
    let locusGlow = 0;
    if (activeLocusFrac !== null) {
      const dist = Math.abs(frac - activeLocusFrac);
      const env = Math.sin(activeProgress * Math.PI);
      locusGlow = Math.exp(-Math.pow(dist / 0.08, 2)) * env;
    }

    const depthAlpha = 0.20 + 0.24 * (0.5 + 0.5 * Math.abs(sinP)) + locusGlow * 0.55;
    const lw = 1.0 + locusGlow * 1.1;

    // Left half-rung
    ctx.strokeStyle = `rgba(${c1.r}, ${c1.g}, ${c1.b}, ${Math.min(0.95, depthAlpha).toFixed(3)})`;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(x1, y);
    ctx.lineTo(midX, y);
    ctx.stroke();

    // Right half-rung
    ctx.strokeStyle = `rgba(${c2.r}, ${c2.g}, ${c2.b}, ${Math.min(0.95, depthAlpha).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(midX, y);
    ctx.lineTo(x2, y);
    ctx.stroke();

    // Subtle phosphate/nucleotide beads at strand joints
    const nodeAlpha1 = Math.min(0.95, (cosP > 0 ? 0.52 : 0.22) + locusGlow * 0.45);
    const nodeAlpha2 = Math.min(0.95, (cosP < 0 ? 0.52 : 0.22) + locusGlow * 0.45);
    ctx.fillStyle = `rgba(${c1.r}, ${c1.g}, ${c1.b}, ${nodeAlpha1.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(x1, y, 1.35 + locusGlow * 0.9, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `rgba(${c2.r}, ${c2.g}, ${c2.b}, ${nodeAlpha2.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(x2, y, 1.35 + locusGlow * 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  // Draw two continuous sugar-phosphate backbone ribbons with smooth 3D depth shading
  const steps = 90;
  for (let strand = 0; strand < 2; strand++) {
    const sign = strand === 0 ? 1 : -1;
    for (let s = 0; s < steps; s++) {
      const f0 = s / steps;
      const f1 = (s + 1) / steps;
      const y0 = topY + f0 * (botY - topY);
      const y1 = topY + f1 * (botY - topY);
      const p0 = f0 * turns * Math.PI * 2 - spin;
      const p1 = f1 * turns * Math.PI * 2 - spin;
      const x0 = hx + sign * Math.sin(p0) * amp;
      const x1 = hx + sign * Math.sin(p1) * amp;
      const depth = 0.5 + 0.5 * (sign * Math.cos((p0 + p1) * 0.5)); // 0 back .. 1 front

      const alpha = 0.14 + depth * 0.34;
      ctx.strokeStyle =
        strand === 0
          ? `rgba(215, 225, 235, ${alpha.toFixed(3)})`
          : `rgba(148, 163, 184, ${(alpha * 0.85).toFixed(3)})`;
      ctx.lineWidth = 0.85 + depth * 0.7;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
  }

  // Subtle CRISPR target-locus glow ring when perturbation fires
  if (activeLocusFrac !== null && activeColor) {
    const ly = topY + activeLocusFrac * (botY - topY);
    const env = Math.sin(activeProgress * Math.PI);
    const grad = ctx.createRadialGradient(hx, ly, 2, hx, ly, 24);
    grad.addColorStop(0, `rgba(${activeColor.r}, ${activeColor.g}, ${activeColor.b}, ${(0.34 * env).toFixed(3)})`);
    grad.addColorStop(1, `rgba(${activeColor.r}, ${activeColor.g}, ${activeColor.b}, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(hx, ly, 24, 0, Math.PI * 2);
    ctx.fill();

    // Tiny bracket ticks marking the edit locus
    ctx.strokeStyle = `rgba(${activeColor.r}, ${activeColor.g}, ${activeColor.b}, ${(0.72 * env).toFixed(3)})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(hx - amp - 5, ly - 5);
    ctx.lineTo(hx - amp - 5, ly + 5);
    ctx.moveTo(hx + amp + 5, ly - 5);
    ctx.lineTo(hx + amp + 5, ly + 5);
    ctx.stroke();
  }
}

function roundRect(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawCrosshair(ctx: SKRSContext2D, x: number, y: number, size: number, color: string): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x - size, y);
  ctx.lineTo(x + size, y);
  ctx.moveTo(x, y - size);
  ctx.lineTo(x, y + size);
  ctx.stroke();
}

export function createRenderer(world: World): (frame: number) => Uint8ClampedArray {
  ensureFont();
  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext('2d');
  const revDate = formatRevDate(world.seed);
  const totalCells = world.residents.length + world.transports.length;

  return (frame: number): Uint8ClampedArray => {
    const u = frame / world.totalFrames;
    const theta = u * Math.PI * 2;
    const { cells, counts, activeEvent, activeEventProgress } = sampleCells(world, frame);

    // 1. Obsidian base canvas (matches jameshyojaelee.github.io #0a0a0a)
    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // Subtle static ambient fluorescence washes (echoing personal site CSS;
    // kept static so GIF delta-compression stays ultra-compact and flicker-free)
    const g1 = ctx.createRadialGradient(170, 110, 10, 170, 110, 280);
    g1.addColorStop(0, 'rgba(0, 255, 136, 0.085)');
    g1.addColorStop(1, 'rgba(0, 255, 136, 0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    const g2 = ctx.createRadialGradient(490, 150, 10, 490, 150, 260);
    g2.addColorStop(0, 'rgba(255, 0, 128, 0.075)');
    g2.addColorStop(1, 'rgba(255, 0, 128, 0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    const g3 = ctx.createRadialGradient(260, 260, 10, 260, 260, 250);
    g3.addColorStop(0, 'rgba(0, 128, 255, 0.075)');
    g3.addColorStop(1, 'rgba(0, 128, 255, 0)');
    ctx.fillStyle = g3;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // 2. Outer lab-instrument chassis
    const pad = 10;
    const headerY = 44;
    roundRect(ctx, pad, pad, WIDTH - pad * 2, HEIGHT - pad * 2, 8);
    ctx.strokeStyle = '#242424';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Header separator & sidebar vertical separator
    ctx.strokeStyle = '#1c1c1c';
    ctx.beginPath();
    ctx.moveTo(pad, headerY);
    ctx.lineTo(WIDTH - pad, headerY);
    ctx.moveTo(SIDEBAR_X, headerY);
    ctx.lineTo(SIDEBAR_X, HEIGHT - pad);
    ctx.stroke();

    // Corner registration ticks inside main plot
    drawCrosshair(ctx, pad + 10, headerY + 10, 3.5, '#333333');
    drawCrosshair(ctx, SIDEBAR_X - 10, headerY + 10, 3.5, '#333333');
    drawCrosshair(ctx, pad + 10, HEIGHT - pad - 10, 3.5, '#333333');
    drawCrosshair(ctx, SIDEBAR_X - 10, HEIGHT - pad - 10, 3.5, '#333333');

    // 3. Header bar
    const pulseDot = 0.65 + 0.35 * Math.sin(theta * 4);
    ctx.fillStyle = `rgba(0, 255, 136, ${pulseDot.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(26, 27, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = `600 11.5px ${FONT}`;
    ctx.fillStyle = '#ededed';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText('JAMES LEE', 37, 27.5);

    ctx.font = `400 10px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#6f6f6f';
    ctx.fillText(`NYGC · COLUMBIA  ·  ${revDate}`, WIDTH - 22, 27.5);

    // 4. Main Manifold Stage: coordinate grid & axes
    ctx.save();
    ctx.beginPath();
    ctx.rect(pad + 1, headerY + 1, SIDEBAR_X - pad - 2, HEIGHT - pad - headerY - 2);
    ctx.clip();

    // Subtle dot/line latent grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.032)';
    ctx.lineWidth = 1;
    for (let gx = 64; gx < SIDEBAR_X - 10; gx += 48) {
      ctx.beginPath();
      ctx.moveTo(gx, headerY + 6);
      ctx.lineTo(gx, HEIGHT - pad - 6);
      ctx.stroke();
    }
    for (let gy = headerY + 34; gy < HEIGHT - pad - 10; gy += 48) {
      ctx.beginPath();
      ctx.moveTo(pad + 6, gy);
      ctx.lineTo(SIDEBAR_X - 6, gy);
      ctx.stroke();
    }

    // Axis micro-labels
    ctx.font = `400 9px ${FONT}`;
    ctx.fillStyle = '#4a4a4a';
    ctx.textAlign = 'left';
    ctx.fillText('z₂ ↑', pad + 74, headerY + 16);
    ctx.textAlign = 'right';
    ctx.fillText('z₁ →', SIDEBAR_X - 18, HEIGHT - pad - 16);

    // Subtle vertical DNA/RNA double-helix track along left spine
    const displayEv = activeEvent ?? world.events[Math.floor(u * 4) % 4];
    const activeDstColor = activeEvent ? world.clusters[activeEvent.toCluster].color : null;
    drawHelixTrack(
      ctx,
      theta,
      displayEv.guideSeq,
      activeEvent ? activeEvent.locusFrac : null,
      activeEventProgress,
      activeDstColor,
    );

    // Whisper-thin dashed signal tether from helix edit locus to source cluster during onset
    if (activeEvent && activeEventProgress < 0.55) {
      const src = world.clusters[activeEvent.fromCluster];
      const dst = world.clusters[activeEvent.toCluster];
      const ly = 76 + activeEvent.locusFrac * (290 - 76);
      const tetherAlpha = Math.sin((activeEventProgress / 0.55) * Math.PI) * 0.34;
      ctx.save();
      ctx.setLineDash([2, 5]);
      ctx.strokeStyle = `rgba(${dst.color.r}, ${dst.color.g}, ${dst.color.b}, ${tetherAlpha.toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(66, ly);
      ctx.quadraticCurveTo((66 + src.x) * 0.5, (ly + src.y) * 0.5 - 12, src.x, src.y);
      ctx.stroke();
      ctx.restore();
    }

    // 5. Optimal-transport geodesic streamlines between attractors
    for (const ev of world.events) {
      const a = world.clusters[ev.fromCluster];
      const b = world.clusters[ev.toCluster];
      const isActive = activeEvent?.index === ev.index;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(ev.ctrlX, ev.ctrlY, b.x, b.y);
      ctx.setLineDash([4, 6]);
      ctx.lineDashOffset = -u * 120;
      ctx.strokeStyle = isActive
        ? `rgba(${b.color.r}, ${b.color.g}, ${b.color.b}, 0.34)`
        : 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = isActive ? 1.4 : 1;
      ctx.stroke();
      ctx.restore();

      // Subtle directional flow chevron at midpoint
      const mid = quadBezier(a.x, a.y, ev.ctrlX, ev.ctrlY, b.x, b.y, 0.5);
      const midNext = quadBezier(a.x, a.y, ev.ctrlX, ev.ctrlY, b.x, b.y, 0.53);
      const ang = Math.atan2(midNext.y - mid.y, midNext.x - mid.x);
      ctx.save();
      ctx.translate(mid.x, mid.y);
      ctx.rotate(ang);
      ctx.strokeStyle = isActive
        ? `rgba(${b.color.r}, ${b.color.g}, ${b.color.b}, 0.55)`
        : 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-4, -3);
      ctx.lineTo(1, 0);
      ctx.lineTo(-4, 3);
      ctx.stroke();
      ctx.restore();
    }

    // 6. Attractor KDE density contours & labels
    for (const cl of world.clusters) {
      const { r, g, b } = cl.color;
      const isSource = activeEvent?.fromCluster === cl.id;
      const isTarget = activeEvent?.toCluster === cl.id;
      const boost = isSource || isTarget ? 1.35 : 1.0;

      // Soft basin glow
      const basinGrad = ctx.createRadialGradient(cl.x, cl.y, 4, cl.x, cl.y, cl.rx * 1.25);
      basinGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${(0.12 * boost).toFixed(3)})`);
      basinGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
      ctx.fillStyle = basinGrad;
      ctx.beginPath();
      ctx.arc(cl.x, cl.y, cl.rx * 1.25, 0, Math.PI * 2);
      ctx.fill();

      // Outer dashed contour
      ctx.save();
      ctx.translate(cl.x, cl.y);
      ctx.rotate(cl.angle);
      ctx.beginPath();
      ctx.ellipse(0, 0, cl.rx * 1.06, cl.ry * 1.06, 0, 0, Math.PI * 2);
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(0.22 * boost).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Inner solid contour
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.ellipse(0, 0, cl.rx * 0.62, cl.ry * 0.62, 0, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(0.15 * boost).toFixed(3)})`;
      ctx.stroke();
      ctx.restore();

      // Cluster label
      ctx.font = `500 9px ${FONT}`;
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.78)`;
      ctx.textAlign = 'center';
      const labelY = cl.y < 180 ? cl.y - cl.ry - 10 : cl.y + cl.ry + 14;
      ctx.fillText(cl.name, cl.x, labelY);
    }

    // 7. Active CRISPR perturbation shockwave & targeting reticle
    if (activeEvent) {
      const src = world.clusters[activeEvent.fromCluster];
      const dst = world.clusters[activeEvent.toCluster];
      const p = activeEventProgress;

      // Shockwave ring expands smoothly over first 65% of the event
      if (p < 0.75) {
        const rp = p / 0.75;
        const radius = 10 + rp * 74;
        const alpha = (1 - rp) * 0.65;
        ctx.beginPath();
        ctx.arc(src.x, src.y, radius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${dst.color.r}, ${dst.color.g}, ${dst.color.b}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Crisp targeting brackets on source cluster during onset
        if (p < 0.45) {
          const bAlpha = Math.sin((p / 0.45) * Math.PI) * 0.8;
          const s = 14;
          ctx.strokeStyle = `rgba(237, 237, 237, ${bAlpha.toFixed(3)})`;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          // Top-left bracket
          ctx.moveTo(src.x - s, src.y - s + 5);
          ctx.lineTo(src.x - s, src.y - s);
          ctx.lineTo(src.x - s + 5, src.y - s);
          // Top-right
          ctx.moveTo(src.x + s - 5, src.y - s);
          ctx.lineTo(src.x + s, src.y - s);
          ctx.lineTo(src.x + s, src.y - s + 5);
          // Bottom-left
          ctx.moveTo(src.x - s, src.y + s - 5);
          ctx.lineTo(src.x - s, src.y + s);
          ctx.lineTo(src.x - s + 5, src.y + s);
          // Bottom-right
          ctx.moveTo(src.x + s - 5, src.y + s);
          ctx.lineTo(src.x + s, src.y + s);
          ctx.lineTo(src.x + s, src.y + s - 5);
          ctx.stroke();
        }
      }

      // Floating CRISPR pulse badge in top-right of plot area
      const badgeAlpha = Math.min(1, Math.sin(p * Math.PI) * 2.2);
      const badgeText = `sgRNA ${activeEvent.targetName}  ·  ${src.shortName} → ${dst.shortName}`;
      ctx.font = `500 9.5px ${FONT}`;
      const tw = ctx.measureText(badgeText).width;
      const bx = SIDEBAR_X - tw - 40;
      const by = headerY + 12;

      roundRect(ctx, bx, by, tw + 26, 20, 4);
      ctx.fillStyle = `rgba(16, 16, 16, ${(0.88 * badgeAlpha).toFixed(3)})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(${dst.color.r}, ${dst.color.g}, ${dst.color.b}, ${(0.58 * badgeAlpha).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Glowing pulse dot inside badge
      ctx.fillStyle = `rgba(${dst.color.r}, ${dst.color.g}, ${dst.color.b}, ${(0.95 * badgeAlpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(bx + 10, by + 10, 2.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = `rgba(237, 237, 237, ${(0.95 * badgeAlpha).toFixed(3)})`;
      ctx.textAlign = 'left';
      ctx.fillText(badgeText, bx + 18, by + 10.5);
    }

    // 8. Single cells + optimal-transport comet trails
    for (const c of cells) {
      if (c.migrating && c.trail.length > 0) {
        for (let i = 0; i < c.trail.length; i++) {
          const prev = i === 0 ? { x: c.x, y: c.y } : c.trail[i - 1];
          const curr = c.trail[i];
          const fade = (1 - (i + 1) / (c.trail.length + 1)) * 0.55;
          ctx.strokeStyle = `rgba(${c.r}, ${c.g}, ${c.b}, ${fade.toFixed(3)})`;
          ctx.lineWidth = Math.max(0.8, c.radius * (1 - i / c.trail.length));
          ctx.beginPath();
          ctx.moveTo(prev.x, prev.y);
          ctx.lineTo(curr.x, curr.y);
          ctx.stroke();
        }
      }

      // Soft outer fluorescence halo
      ctx.fillStyle = `rgba(${c.r}, ${c.g}, ${c.b}, ${(c.alpha * (c.migrating ? 0.34 : 0.16)).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.radius * (c.migrating ? 2.5 : 1.9), 0, Math.PI * 2);
      ctx.fill();

      // Core cell body
      ctx.fillStyle = `rgba(${c.r}, ${c.g}, ${c.b}, ${c.alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.radius, 0, Math.PI * 2);
      ctx.fill();

      // Specular bright center for migrating cells
      if (c.migrating) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.radius * 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Bottom-left subtle sample count + color-coded 20-nt guide RNA readout
    ctx.font = `400 9px ${FONT}`;
    ctx.fillStyle = '#555555';
    ctx.textAlign = 'left';
    ctx.fillText(`n = ${totalCells}`, pad + 74, HEIGHT - pad - 16);

    const seq = displayEv.guideSeq;
    const seqX = pad + 132;
    const seqY = HEIGHT - pad - 16;
    ctx.font = `400 8.5px ${FONT}`;
    ctx.fillStyle = '#4a4a52';
    ctx.fillText("5'-", seqX, seqY);

    const charW = 6.2;
    const scanPos = activeEvent ? activeEventProgress * seq.length : -10;
    for (let i = 0; i < seq.length; i++) {
      const ch = seq[i];
      const bc = BASE_COLORS[ch];
      const highlight = activeEvent ? Math.exp(-Math.pow((i - scanPos) / 2.2, 2)) : 0;
      const alpha = 0.34 + highlight * 0.62;
      ctx.fillStyle = `rgba(${bc.r}, ${bc.g}, ${bc.b}, ${alpha.toFixed(3)})`;
      ctx.fillText(ch, seqX + 18 + i * charW, seqY);
    }
    ctx.fillStyle = '#4a4a52';
    ctx.fillText("-3'", seqX + 18 + seq.length * charW + 1, seqY);

    ctx.restore(); // end plot clip

    // =========================================================================
    // 9. RIGHT TELEMETRY SIDEBAR (x: 616..890)
    // =========================================================================
    const sx = SIDEBAR_X + 14;
    const sw = WIDTH - pad - SIDEBAR_X - 28;

    // --- Module 1: TRANSPORT ENERGY (W2 sparkline) ---
    const m1Top = headerY + 12;
    ctx.font = `500 9.5px ${FONT}`;
    ctx.fillStyle = '#8a8a8a';
    ctx.textAlign = 'left';
    ctx.fillText('TRANSPORT', sx, m1Top + 4);

    const w2Val = world.w2Curve[frame];
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ededed';
    ctx.fillText(`W₂ ${w2Val.toFixed(2)}`, sx + sw, m1Top + 4);

    // Sparkline chart box
    const spX = sx;
    const spY = m1Top + 16;
    const spW = sw;
    const spH = 44;

    roundRect(ctx, spX, spY, spW, spH, 4);
    ctx.fillStyle = '#0f0f0f';
    ctx.fill();
    ctx.strokeStyle = '#1e1e1e';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Baseline guide
    ctx.strokeStyle = '#191919';
    ctx.beginPath();
    ctx.moveTo(spX + 4, spY + spH * 0.5);
    ctx.lineTo(spX + spW - 4, spY + spH * 0.5);
    ctx.stroke();

    // Plot full W2 curve
    const pts = world.w2Curve.length;
    ctx.beginPath();
    for (let i = 0; i < pts; i++) {
      const px = spX + 4 + (i / (pts - 1)) * (spW - 8);
      const py = spY + spH - 5 - world.w2Curve[i] * (spH - 12);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = 'rgba(0, 255, 136, 0.48)';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Area fill under curve up to current frame
    ctx.beginPath();
    for (let i = 0; i <= frame; i++) {
      const px = spX + 4 + (i / (pts - 1)) * (spW - 8);
      const py = spY + spH - 5 - world.w2Curve[i] * (spH - 12);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    const curPx = spX + 4 + (frame / (pts - 1)) * (spW - 8);
    const curPy = spY + spH - 5 - w2Val * (spH - 12);
    ctx.lineTo(curPx, spY + spH - 2);
    ctx.lineTo(spX + 4, spY + spH - 2);
    ctx.closePath();
    ctx.fillStyle = 'rgba(0, 255, 136, 0.12)';
    ctx.fill();

    // Playhead dot
    ctx.fillStyle = 'rgba(0, 255, 136, 0.35)';
    ctx.beginPath();
    ctx.arc(curPx, curPy, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#00ff88';
    ctx.beginPath();
    ctx.arc(curPx, curPy, 2.3, 0, Math.PI * 2);
    ctx.fill();

    // Divider 1
    const div1Y = headerY + 86;
    ctx.strokeStyle = '#1c1c1c';
    ctx.beginPath();
    ctx.moveTo(SIDEBAR_X, div1Y);
    ctx.lineTo(WIDTH - pad, div1Y);
    ctx.stroke();

    // --- Module 2: STATES ---
    const m2Top = div1Y + 12;
    ctx.font = `500 9.5px ${FONT}`;
    ctx.fillStyle = '#8a8a8a';
    ctx.textAlign = 'left';
    ctx.fillText('STATES', sx, m2Top + 4);

    const barStartY = m2Top + 19;
    const rowH = 16;
    for (let c = 0; c < 4; c++) {
      const cl = world.clusters[c];
      const ry = barStartY + c * rowH;
      const frac = counts[c] / totalCells;
      const pct = Math.round(frac * 100);

      // Colored dot
      ctx.fillStyle = cl.hex;
      ctx.beginPath();
      ctx.arc(sx + 3.5, ry + 4, 2.6, 0, Math.PI * 2);
      ctx.fill();

      // Label
      ctx.font = `400 9px ${FONT}`;
      ctx.fillStyle = '#c8c8c8';
      ctx.textAlign = 'left';
      ctx.fillText(cl.shortName, sx + 12, ry + 4.5);

      // Track
      const trackX = sx + 66;
      const trackW = sw - 98;
      roundRect(ctx, trackX, ry + 1.5, trackW, 5, 2.5);
      ctx.fillStyle = '#181818';
      ctx.fill();

      // Fill
      const fillW = Math.max(4, Math.min(trackW, trackW * (frac * 2.4)));
      roundRect(ctx, trackX, ry + 1.5, fillW, 5, 2.5);
      ctx.fillStyle = cl.hex;
      ctx.fill();

      // Percentage
      ctx.textAlign = 'right';
      ctx.fillStyle = '#8a8a8a';
      ctx.fillText(`${pct}%`, sx + sw, ry + 4.5);
    }

    // Divider 2
    const div2Y = div1Y + 94;
    ctx.strokeStyle = '#1c1c1c';
    ctx.beginPath();
    ctx.moveTo(SIDEBAR_X, div2Y);
    ctx.lineTo(WIDTH - pad, div2Y);
    ctx.stroke();

    // --- Module 3: 14D ACTIVITY OSCILLOSCOPE (GitHub Contributions) ---
    const m3Top = div2Y + 12;
    ctx.font = `500 9.5px ${FONT}`;
    ctx.fillStyle = '#8a8a8a';
    ctx.textAlign = 'left';
    ctx.fillText('14D ACTIVITY', sx, m3Top + 4);

    // Pace pill
    const paceColor =
      world.pace === 'SURGE'
        ? '#ff2e93'
        : world.pace === 'ACTIVE'
          ? '#00ff88'
          : world.pace === 'STEADY'
            ? '#38bdf8'
            : '#8a8a8a';
    ctx.textAlign = 'right';
    ctx.fillStyle = paceColor;
    ctx.fillText(`● ${world.pace}`, sx + sw, m3Top + 4);

    // Oscilloscope frame
    const oscX = sx;
    const oscY = m3Top + 15;
    const oscW = sw;
    const oscH = 48;

    roundRect(ctx, oscX, oscY, oscW, oscH, 4);
    ctx.fillStyle = '#0f0f0f';
    ctx.fill();
    ctx.strokeStyle = '#1e1e1e';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 14 discrete LED level bars + smooth oscilloscope waveform
    const days = world.activity.length;
    const innerPad = 10;
    const stepX = (oscW - innerPad * 2) / (days - 1);
    const scanIdx = u * days;

    // Draw subtle vertical bars for each day
    for (let d = 0; d < days; d++) {
      const level = world.activity[d];
      const bx = oscX + innerPad + d * stepX;
      const barH = 4 + (level / 4) * (oscH - 20);
      const distToScan = Math.min(
        Math.abs(d - scanIdx),
        Math.abs(d - scanIdx + days),
        Math.abs(d - scanIdx - days),
      );
      const scanBoost = Math.max(0, 1 - distToScan / 2.2);

      const alpha = level === 0 ? 0.16 + scanBoost * 0.25 : 0.28 + (level / 4) * 0.42 + scanBoost * 0.3;
      ctx.fillStyle = `rgba(0, 255, 136, ${Math.min(1, alpha).toFixed(3)})`;
      roundRect(ctx, bx - 3, oscY + oscH - 6 - barH, 6, barH, 1.5);
      ctx.fill();
    }

    // Smooth glowing oscilloscope trace across the 14 days
    ctx.beginPath();
    for (let d = 0; d < days; d++) {
      const level = world.activity[d];
      const px = oscX + innerPad + d * stepX;
      const wobble = Math.sin(theta * 2 + d * 0.7) * 1.4;
      const py = oscY + oscH - 10 - (level / 4) * (oscH - 22) + wobble;
      if (d === 0) ctx.moveTo(px, py);
      else {
        const prevLevel = world.activity[d - 1];
        const prevX = oscX + innerPad + (d - 1) * stepX;
        const prevWobble = Math.sin(theta * 2 + (d - 1) * 0.7) * 1.4;
        const prevY = oscY + oscH - 10 - (prevLevel / 4) * (oscH - 22) + prevWobble;
        const midX = (prevX + px) / 2;
        ctx.bezierCurveTo(midX, prevY, midX, py, px, py);
      }
    }
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.78)';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // Sweeping scanhead line
    const scanX = oscX + innerPad + (u * (oscW - innerPad * 2));
    ctx.strokeStyle = 'rgba(237, 237, 237, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(scanX, oscY + 3);
    ctx.lineTo(scanX, oscY + oscH - 3);
    ctx.stroke();

    // Micro footer labels under oscilloscope
    ctx.font = `400 8.5px ${FONT}`;
    ctx.fillStyle = '#525252';
    ctx.textAlign = 'left';
    ctx.fillText('-14D', oscX, oscY + oscH + 11);
    ctx.textAlign = 'right';
    ctx.fillText('LAST ACTIVE', oscX + oscW, oscY + oscH + 11);

    const imgData = ctx.getImageData(0, 0, WIDTH, HEIGHT);
    return imgData.data;
  };
}
