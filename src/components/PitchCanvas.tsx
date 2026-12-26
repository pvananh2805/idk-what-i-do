import React, { useEffect, useRef } from 'react';
import type {
  BallEntity,
  MatchPhase,
  PassingLaneDebug,
  PitchConfig,
  PlayerState,
  SetPieceState,
  VarReviewState,
} from '../sim/types';

import { formatPlayerRoleLabel, type RoleNotationConfig } from '../sim/roleLabels';
import { localizeIntent, localizePhase, localizeSetPieceKind, localizeVarReason, type AppLanguage } from '../utils/i18n';

export type CircleDisplayMode = 'jersey' | 'symbol';

export interface DebugOverlayConfig {
  jerseyNumbers: boolean;
  circleDisplayMode: CircleDisplayMode;
  lineLinks: boolean;
  velocityVectors: boolean;
  ballTrajectory: boolean;
  targetPositions: boolean;
  formationAnchors: boolean;
  playerRoles: boolean;
  tacticalPhase: boolean;
  passingLanes: boolean;
  pressingAssignments: boolean;
  movementIntentions: boolean;
  ballPossession: boolean;
  stuckWarnings: boolean;
  staminaBars: boolean;
}

export const DEFAULT_OVERLAYS: DebugOverlayConfig = {
  jerseyNumbers: true,
  circleDisplayMode: 'jersey',
  lineLinks: false,
  velocityVectors: false,
  ballTrajectory: false,
  targetPositions: false,
  formationAnchors: false,
  playerRoles: true,
  tacticalPhase: false,
  passingLanes: false,
  pressingAssignments: false,
  movementIntentions: false,
  ballPossession: false,
  stuckWarnings: false,
  staminaBars: false,
};

interface PitchCanvasProps {
  pitch: PitchConfig;
  players: PlayerState[];
  ball: BallEntity;
  phases: { blue: MatchPhase; red: MatchPhase };
  setPiece?: SetPieceState | null;
  varReview?: VarReviewState | null;
  passingLanes?: PassingLaneDebug[];
  overlays: DebugOverlayConfig;
  roleNotation?: RoleNotationConfig;
  language?: AppLanguage;
  selectedPlayerId: string | null;
  hoveredPlayerId: string | null;
  onSelectPlayer?: (id: string | null) => void;
  onHoverPlayer?: (id: string | null) => void;
  zoom?: number;
  className?: string;
}

function getWorldTransform(
  canvasW: number,
  canvasH: number,
  pitch: PitchConfig,
  zoom = 1,
  focusX = 0,
  focusY = 0,
) {
  const padX = 28;
  const padY = 26;
  const scaleX = (canvasW - padX * 2) / (pitch.width + pitch.goalDepth * 2);
  const scaleY = (canvasH - padY * 2) / pitch.height;
  const baseScale = Math.max(2, Math.min(scaleX, scaleY));
  const clampedZoom = Math.max(1, Math.min(2.4, zoom));
  const scale = baseScale * clampedZoom;
  // Blend camera focus smoothly toward ball when zoomed in
  const panFactor = clampedZoom > 1.01 ? (clampedZoom - 1) / clampedZoom : 0;
  const maxPanX = pitch.halfWidth * 0.72 * panFactor;
  const maxPanY = pitch.halfHeight * 0.65 * panFactor;
  const camX = Math.max(-maxPanX, Math.min(maxPanX, focusX * panFactor));
  const camY = Math.max(-maxPanY, Math.min(maxPanY, focusY * panFactor));
  const cx = canvasW / 2 - camX * scale;
  const cy = canvasH / 2 - camY * scale;
  return {
    scale,
    cx,
    cy,
    toX: (wx: number) => cx + wx * scale,
    toY: (wy: number) => cy + wy * scale,
    toWorld: (px: number, py: number) => ({
      x: (px - cx) / scale,
      y: (py - cy) / scale,
    }),
  };
}

function drawPitchMarkings(
  ctx: CanvasRenderingContext2D,
  pitch: PitchConfig,
  t: ReturnType<typeof getWorldTransform>,
  language: AppLanguage = 'en',
) {
  const { scale, toX, toY } = t;
  const left = toX(-pitch.halfWidth);
  const right = toX(pitch.halfWidth);
  const top = toY(-pitch.halfHeight);
  const bottom = toY(pitch.halfHeight);
  const w = right - left;
  const h = bottom - top;

  const cw = ctx.canvas.width / (window.devicePixelRatio || 1);
  const ch = ctx.canvas.height / (window.devicePixelRatio || 1);

  // Deep stadium surround with subtle radial depth
  const surroundGrad = ctx.createRadialGradient(
    cw * 0.5,
    ch * 0.5,
    Math.min(w, h) * 0.35,
    cw * 0.5,
    ch * 0.5,
    Math.max(cw, ch) * 0.72,
  );
  surroundGrad.addColorStop(0, '#0D1C17');
  surroundGrad.addColorStop(0.55, '#091118');
  surroundGrad.addColorStop(1, '#060A0F');
  ctx.fillStyle = surroundGrad;
  ctx.fillRect(0, 0, cw, ch);

  // Technical turf apron outside touchlines
  const apron = Math.max(8, Math.min(18, scale * 1.4));
  ctx.fillStyle = '#0D261A';
  ctx.fillRect(left - apron, top - apron, w + apron * 2, h + apron * 2);
  ctx.strokeStyle = 'rgba(20, 62, 42, 0.55)';
  ctx.lineWidth = 1;
  ctx.strokeRect(left - apron, top - apron, w + apron * 2, h + apron * 2);

  // Turf base + crisp alternating mowed grass stripes
  ctx.fillStyle = '#124029';
  ctx.fillRect(left, top, w, h);

  const stripeCount = pitch.mode === '5v5' ? 8 : pitch.mode === '7v7' ? 10 : 14;
  const stripeW = w / stripeCount;
  ctx.fillStyle = '#164A30';
  for (let i = 0; i < stripeCount; i += 2) {
    ctx.fillRect(left + i * stripeW, top, stripeW, h);
  }

  // Subtle horizontal mower grain bands
  const hBands = 4;
  const hBandH = h / hBands;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.018)';
  for (let i = 0; i < hBands; i += 2) {
    ctx.fillRect(left, top + i * hBandH, w, hBandH);
  }

  // Overhead stadium floodlight glow centered on pitch
  const lightGrad = ctx.createRadialGradient(
    left + w * 0.5,
    top + h * 0.5,
    Math.min(w, h) * 0.06,
    left + w * 0.5,
    top + h * 0.5,
    Math.max(w, h) * 0.62,
  );
  lightGrad.addColorStop(0, 'rgba(190, 255, 215, 0.085)');
  lightGrad.addColorStop(0.55, 'rgba(22, 74, 48, 0.0)');
  lightGrad.addColorStop(1, 'rgba(3, 12, 8, 0.34)');
  ctx.fillStyle = lightGrad;
  ctx.fillRect(left, top, w, h);

  // Subtle box tint inside penalty areas for clearer spatial reading
  if (pitch.mode !== '5v5') {
    const penD = pitch.penaltyAreaDepth * scale;
    const penH = pitch.penaltyAreaWidth * scale;
    const penTop = toY(-pitch.penaltyAreaWidth / 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
    ctx.fillRect(left, penTop, penD, penH);
    ctx.fillRect(right - penD, penTop, penD, penH);
  }

  // Crisp chalk-white pitch markings
  const line = 'rgba(235, 246, 239, 0.80)';
  ctx.strokeStyle = line;
  ctx.lineWidth = 1.65;

  // Touchlines & goal lines
  ctx.strokeRect(left, top, w, h);

  // Halfway line
  ctx.beginPath();
  ctx.moveTo(toX(0), top);
  ctx.lineTo(toX(0), bottom);
  ctx.stroke();

  // Center circle & spot
  ctx.beginPath();
  ctx.arc(toX(0), toY(0), pitch.centerCircleRadius * scale, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = line;
  ctx.beginPath();
  ctx.arc(toX(0), toY(0), 2.8, 0, Math.PI * 2);
  ctx.fill();

  // Left & right penalty areas:
  // - 5v5 Futsal: official semicircular/rounded D-shaped penalty area + 6m/10m spots!
  // - 7v7 & 11v11: official rectangular penalty area + six-yard box + penalty spot + D-arc!
  if (pitch.mode === '5v5') {
    const R = pitch.penaltyAreaDepth * scale;
    const halfPost = Math.max(0.5, pitch.goalHalfWidth * 0.72) * scale;
    const cyMid = toY(0);

    // Subtle D-box tint + crisp outline (Left)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.beginPath();
    ctx.arc(left, cyMid - halfPost, R, -Math.PI * 0.5, 0);
    ctx.lineTo(left + R, cyMid + halfPost);
    ctx.arc(left, cyMid + halfPost, R, 0, Math.PI * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Right D-shape (Red defending)
    ctx.beginPath();
    ctx.arc(right, cyMid - halfPost, R, -Math.PI * 0.5, Math.PI, true);
    ctx.lineTo(right - R, cyMid + halfPost);
    ctx.arc(right, cyMid + halfPost, R, Math.PI, Math.PI * 0.5, true);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Futsal 6m penalty mark & 10m second penalty spot
    ctx.fillStyle = line;
    for (const sx of [left + R, right - R, left + 10 * scale, right - 10 * scale]) {
      ctx.beginPath();
      ctx.arc(sx, cyMid, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    const penD = pitch.penaltyAreaDepth * scale;
    const penH = pitch.penaltyAreaWidth * scale;
    const penTop = toY(-pitch.penaltyAreaWidth / 2);

    ctx.strokeRect(left, penTop, penD, penH);
    ctx.strokeRect(right - penD, penTop, penD, penH);

    // Six-yard boxes (inner goal box)
    const sixD = pitch.penaltyAreaDepth * 0.36 * scale;
    const sixH = pitch.goalWidth * 1.48 * scale;
    const sixTop = toY(-(pitch.goalWidth * 1.48) / 2);
    ctx.strokeRect(left, sixTop, sixD, sixH);
    ctx.strokeRect(right - sixD, sixTop, sixD, sixH);

    // Penalty spots & outer D arcs
    const penSpotDist = (pitch.mode === '7v7' ? 8.5 : 11.0) * scale;
    const arcR = (pitch.mode === '7v7' ? 6.0 : 9.15) * scale;
    const arcAngle = Math.acos(Math.min(0.95, Math.max(-0.95, (penD - penSpotDist) / arcR)));
    ctx.fillStyle = line;
    ctx.beginPath(); ctx.arc(left + penSpotDist, toY(0), 2.7, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(right - penSpotDist, toY(0), 2.7, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(left + penSpotDist, toY(0), arcR, -arcAngle, arcAngle); ctx.stroke();
    ctx.beginPath(); ctx.arc(right - penSpotDist, toY(0), arcR, Math.PI - arcAngle, Math.PI + arcAngle); ctx.stroke();
  }

  // Corner arcs
  const cr = Math.max(5, scale * 1.15);
  ctx.beginPath(); ctx.arc(left, top, cr, 0, Math.PI * 0.5); ctx.stroke();
  ctx.beginPath(); ctx.arc(right, top, cr, Math.PI * 0.5, Math.PI); ctx.stroke();
  ctx.beginPath(); ctx.arc(right, bottom, cr, Math.PI, Math.PI * 1.5); ctx.stroke();
  ctx.beginPath(); ctx.arc(left, bottom, cr, Math.PI * 1.5, Math.PI * 2); ctx.stroke();

  // Recessed 3D-feel goals with woven net grid & metallic goalposts
  const goalW = pitch.goalWidth * scale;
  const goalD = pitch.goalDepth * scale;
  const goalTop = toY(-pitch.goalHalfWidth);

  const drawGoal = (gx: number) => {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.fillRect(gx, goalTop, goalD, goalW);

    // Subtle woven net grid
    ctx.save();
    ctx.beginPath();
    ctx.rect(gx, goalTop, goalD, goalW);
    ctx.clip();
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.24)';
    ctx.lineWidth = 0.7;
    const meshStep = Math.max(5, goalD * 0.32);
    for (let x = gx; x <= gx + goalD; x += meshStep) {
      ctx.beginPath();
      ctx.moveTo(x, goalTop);
      ctx.lineTo(x, goalTop + goalW);
      ctx.stroke();
    }
    for (let y = goalTop; y <= goalTop + goalW; y += meshStep) {
      ctx.beginPath();
      ctx.moveTo(gx, y);
      ctx.lineTo(gx + goalD, y);
      ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = 'rgba(248, 250, 252, 0.92)';
    ctx.lineWidth = 2.0;
    ctx.strokeRect(gx, goalTop, goalD, goalW);
  };
  drawGoal(left - goalD);
  drawGoal(right);

  // Bright goalposts on goal line
  ctx.fillStyle = '#FFFFFF';
  for (const [px, py] of [
    [left, goalTop],
    [left, goalTop + goalW],
    [right, goalTop],
    [right, goalTop + goalW],
  ]) {
    ctx.beginPath();
    ctx.arc(px, py, 2.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Goal direction chevrons outside touchline
  ctx.font = '600 9.5px ui-monospace, monospace';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(96, 165, 250, 0.9)';
  ctx.textAlign = 'left';
  ctx.fillText(language === 'vi' ? 'HƯỚNG TẤN CÔNG BLUE →' : 'BLUE ATTACK →', left, top - 11);

  ctx.fillStyle = 'rgba(248, 113, 113, 0.9)';
  ctx.textAlign = 'right';
  ctx.fillText(language === 'vi' ? '← HƯỚNG TẤN CÔNG RED' : '← RED ATTACK', right, top - 11);
}

export const PitchCanvas: React.FC<PitchCanvasProps> = ({
  pitch,
  players,
  ball,
  phases,
  setPiece = null,
  varReview = null,
  passingLanes = [],
  overlays,
  roleNotation,
  language = 'en',
  selectedPlayerId,
  hoveredPlayerId,
  onSelectPlayer,
  onHoverPlayer,
  zoom = 1,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scheduleDrawRef = useRef<() => void>(() => {});

  // Store latest props in refs so canvas draw executes cleanly without thrashing React
  const latestRef = useRef({
    pitch,
    players,
    ball,
    phases,
    setPiece,
    varReview,
    passingLanes,
    overlays,
    roleNotation,
    language,
    selectedPlayerId,
    hoveredPlayerId,
    zoom,
  });
  latestRef.current = {
    pitch,
    players,
    ball,
    phases,
    setPiece,
    varReview,
    passingLanes,
    overlays,
    roleNotation,
    language,
    selectedPlayerId,
    hoveredPlayerId,
    zoom,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    let rafId = 0;
    const scheduleDraw = () => {
      if (rafId !== 0) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        draw();
      });
    };
    scheduleDrawRef.current = scheduleDraw;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(300, Math.floor(rect.width));
      const h = Math.max(200, Math.floor(rect.height));
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      scheduleDraw();
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const draw = () => {
      const state = latestRef.current;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const dpr = window.devicePixelRatio || 1;
        const cw = canvas.width / dpr;
        const ch = canvas.height / dpr;
        ctx.save();
        ctx.scale(dpr, dpr);

        const t = getWorldTransform(cw, ch, state.pitch, state.zoom, state.ball.x, state.ball.y);
        drawPitchMarkings(ctx, state.pitch, t, state.language);

        const { toX, toY, scale } = t;

        // Tactical Phase banner along bottom edge
        if (state.overlays.tacticalPhase) {
          const bottomY = toY(state.pitch.halfHeight) + 12;
          ctx.font = '600 9.5px ui-monospace, monospace';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = 'rgba(147, 197, 253, 0.88)';
          ctx.textAlign = 'left';
          ctx.fillText(`BLUE: ${localizePhase(state.phases.blue, state.language)}`, toX(-state.pitch.halfWidth), bottomY);

          ctx.fillStyle = 'rgba(252, 165, 165, 0.88)';
          ctx.textAlign = 'right';
          ctx.fillText(`RED: ${localizePhase(state.phases.red, state.language)}`, toX(state.pitch.halfWidth), bottomY);
        }

        // Formation rank connector lines ("từng hàng cấp nối lại"):
        // Connects active outfield teammates within the same rank (DEF, MID, FWD), sorted by lateral Y.
        if (state.overlays.lineLinks) {
          const ranks: Array<'DEF' | 'MID' | 'FWD'> = ['DEF', 'MID', 'FWD'];
          const teams: Array<'blue' | 'red'> = ['blue', 'red'];
          for (const team of teams) {
            ctx.strokeStyle = team === 'blue' ? 'rgba(96, 165, 250, 0.52)' : 'rgba(248, 113, 113, 0.52)';
            ctx.lineWidth = 1.6;
            ctx.setLineDash([5, 4]);
            for (const rank of ranks) {
              const members = state.players
                .filter((p) => p.team === team && p.group === rank && !p.sentOff && p.subWalkPhase !== 'WALKING_OFF')
                .sort((a, b) => a.y - b.y);
              if (members.length < 2) continue;
              ctx.beginPath();
              ctx.moveTo(toX(members[0].x), toY(members[0].y));
              for (let i = 1; i < members.length; i++) {
                ctx.lineTo(toX(members[i].x), toY(members[i].y));
              }
              ctx.stroke();
            }
          }
          ctx.setLineDash([]);
        }

        // Formation anchors overlay (hollow diamonds + faint tether lines)
        if (state.overlays.formationAnchors) {
          for (const p of state.players) {
            const ax = toX(p.anchorX);
            const ay = toY(p.anchorY);
            const px = toX(p.x);
            const py = toY(p.y);
            ctx.strokeStyle = p.team === 'blue' ? 'rgba(96, 165, 250, 0.28)' : 'rgba(248, 113, 113, 0.28)';
            ctx.lineWidth = 1;
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(ax, ay);
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.fillStyle = p.team === 'blue' ? 'rgba(59, 130, 246, 0.32)' : 'rgba(239, 68, 68, 0.32)';
            ctx.beginPath();
            ctx.moveTo(ax, ay - 5);
            ctx.lineTo(ax + 5, ay);
            ctx.lineTo(ax, ay + 5);
            ctx.lineTo(ax - 5, ay);
            ctx.closePath();
            ctx.fill();
          }
        }

        // Passing lanes overlay
        if (state.overlays.passingLanes && state.passingLanes.length > 0) {
          const pMap = new Map(state.players.map((pl) => [pl.id, pl]));
          for (const lane of state.passingLanes) {
            const from = pMap.get(lane.fromId);
            const to = pMap.get(lane.toId);
            if (!from || !to) continue;
            ctx.strokeStyle = lane.blocked
              ? 'rgba(248, 113, 113, 0.42)'
              : lane.score > 1.2
                ? 'rgba(56, 189, 248, 0.65)'
                : 'rgba(148, 163, 184, 0.35)';
            ctx.lineWidth = lane.score > 1.2 && !lane.blocked ? 1.8 : 1.1;
            ctx.setLineDash(lane.blocked ? [4, 4] : []);
            ctx.beginPath();
            ctx.moveTo(toX(from.x), toY(from.y));
            ctx.lineTo(toX(to.x), toY(to.y));
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }

        // Target positions overlay
        if (state.overlays.targetPositions) {
          for (const p of state.players) {
            const px = toX(p.x);
            const py = toY(p.y);
            const tx = toX(p.targetX);
            const ty = toY(p.targetY);
            if (Math.hypot(tx - px, ty - py) < 5) continue;

            ctx.strokeStyle =
              p.id === state.selectedPlayerId
                ? 'rgba(56, 189, 248, 0.92)'
                : p.team === 'blue'
                  ? 'rgba(96, 165, 250, 0.42)'
                  : 'rgba(248, 113, 113, 0.42)';
            ctx.lineWidth = p.id === state.selectedPlayerId ? 1.6 : 1.0;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(tx, ty);
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.fillStyle = p.team === 'blue' ? 'rgba(96, 165, 250, 0.7)' : 'rgba(248, 113, 113, 0.7)';
            ctx.beginPath();
            ctx.arc(tx, ty, 2.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Ball trajectory comet trail (brighter glow on shots)
        if (state.overlays.ballTrajectory && state.ball.trail.length > 1) {
          const isShot = state.ball.state === 'SHOOTING';
          for (let i = 1; i < state.ball.trail.length; i++) {
            const a = state.ball.trail[i - 1];
            const b = state.ball.trail[i];
            const frac = i / state.ball.trail.length;
            const alpha = frac * (isShot ? 0.85 : 0.56);
            ctx.strokeStyle = isShot
              ? `rgba(250, 204, 21, ${alpha.toFixed(2)})`
              : `rgba(248, 250, 252, ${alpha.toFixed(2)})`;
            ctx.lineWidth = (isShot ? 3.2 : 1.9) * (0.4 + 0.6 * frac);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(toX(a.x), toY(a.y));
            ctx.lineTo(toX(b.x), toY(b.y));
            ctx.stroke();
          }
          ctx.lineCap = 'butt';
        }

        // Velocity vectors
        if (state.overlays.velocityVectors) {
          for (const p of state.players) {
            const spd = Math.hypot(p.vx, p.vy);
            if (spd < 0.3) continue;
            const px = toX(p.x);
            const py = toY(p.y);
            const vx = toX(p.x + p.vx * 0.45);
            const vy = toY(p.y + p.vy * 0.45);
            ctx.strokeStyle = '#38BDF8';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(vx, vy);
            ctx.stroke();
          }
        }

        // Draw circular players (STRICTLY circles with centered jersey numbers!)
        for (const p of state.players) {
          const px = toX(p.x);
          const py = toY(p.y);
          const r = Math.max(8, p.radius * scale);

          if (p.sentOff) {
            ctx.save();
            ctx.globalAlpha = 0.42;
            ctx.fillStyle = p.team === 'blue' ? '#1E3A8A' : '#7F1D1D';
            ctx.beginPath();
            ctx.arc(px, py, r * 0.78, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.font = `700 ${Math.max(7, Math.round(r * 0.75))}px ui-monospace, monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(p.jerseyNumber), px, py + 0.5);
            // Tiny red card icon
            ctx.globalAlpha = 1;
            ctx.fillStyle = '#EF4444';
            ctx.fillRect(px + r * 0.45, py - r * 0.85, 5, 7);
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = 0.6;
            ctx.strokeRect(px + r * 0.45, py - r * 0.85, 5, 7);
            ctx.restore();
            continue;
          }

          if (p.subWalkPhase === 'WALKING_OFF') {
            ctx.save();
            ctx.globalAlpha = 0.65;
          }

          // Ground shadow
          ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
          ctx.beginPath();
          ctx.arc(px + 1, py + 2, r, 0, Math.PI * 2);
          ctx.fill();

          const ringR = r + 3.0;
          // Full solid circular outer ring around active ball-controlling player ("vòng ngoài tròn hẳn")
          if (state.overlays.ballPossession && p.hasBall) {
            ctx.strokeStyle = 'rgba(250, 204, 21, 0.32)';
            ctx.lineWidth = 4.6;
            ctx.beginPath();
            ctx.arc(px, py, ringR, 0, Math.PI * 2);
            ctx.stroke();

            ctx.strokeStyle = '#FACC15';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.arc(px, py, ringR, 0, Math.PI * 2);
            ctx.stroke();
          } else if (state.overlays.pressingAssignments && (p.isPressing || p.isCover)) {
            ctx.strokeStyle = p.isPressing ? '#FBBF24' : 'rgba(251, 191, 36, 0.48)';
            ctx.lineWidth = p.isPressing ? 1.8 : 1.4;
            ctx.setLineDash(p.isPressing ? [] : [3, 2]);
            ctx.beginPath();
            ctx.arc(px, py, ringR, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
          }

          // Vertical right-side stamina bar ("vuông góc bên phải") when enabled
          if (state.overlays.staminaBars) {
            const stam = Math.max(0, Math.min(1, p.stamina ?? 1));
            const barW = Math.max(2.6, Math.min(4.0, r * 0.25));
            const barH = r * 1.72;
            const barX = px + r + 5.2;
            const barTop = py - barH * 0.5;
            ctx.fillStyle = 'rgba(11, 18, 24, 0.88)';
            ctx.fillRect(barX, barTop, barW, barH);
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
            ctx.lineWidth = 0.7;
            ctx.strokeRect(barX, barTop, barW, barH);
            if (stam > 0.01) {
              const fillH = barH * stam;
              ctx.fillStyle = stam > 0.65 ? '#22C55E' : stam > 0.4 ? '#FBBF24' : '#EF4444';
              ctx.fillRect(barX + 0.4, barTop + (barH - fillH) + 0.3, Math.max(1.5, barW - 0.8), Math.max(1, fillH - 0.6));
            }
          }

          // Stuck-player warning ring
          if (state.overlays.stuckWarnings && p.isStuck) {
            ctx.strokeStyle = '#F97316';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(px, py, r + 6.5, 0, Math.PI * 2);
            ctx.stroke();
          }

          // Selection / hover ring
          if (p.id === state.selectedPlayerId || p.id === state.hoveredPlayerId) {
            ctx.strokeStyle = p.id === state.selectedPlayerId ? '#38BDF8' : 'rgba(56, 189, 248, 0.55)';
            ctx.lineWidth = p.id === state.selectedPlayerId ? 2.4 : 1.6;
            ctx.beginPath();
            ctx.arc(px, py, r + 5.5, 0, Math.PI * 2);
            ctx.stroke();
          }

          // Main circular body with subtle tactile highlight: GK = amber, Blue = blue, Red = red
          if (p.group === 'GK') {
            const gkGrad = ctx.createRadialGradient(px - r * 0.28, py - r * 0.3, r * 0.1, px, py, r);
            gkGrad.addColorStop(0, '#FCD34D');
            gkGrad.addColorStop(0.75, '#F59E0B');
            gkGrad.addColorStop(1, '#B45309');
            ctx.fillStyle = gkGrad;
            ctx.beginPath();
            ctx.arc(px, py, r, 0, Math.PI * 2);
            ctx.fill();
            // Subtle team-colored rim so Blue GK vs Red GK stays unambiguous
            ctx.strokeStyle = p.team === 'blue' ? '#3B82F6' : '#EF4444';
            ctx.lineWidth = 2.4;
            ctx.stroke();

            // Crisp visual ring when GK is actively holding the ball in hands
            if (p.gkHoldingBall) {
              ctx.strokeStyle = '#38BDF8';
              ctx.lineWidth = 2.4;
              ctx.beginPath();
              ctx.arc(px, py, r + 5.5, 0, Math.PI * 2);
              ctx.stroke();
            } else if ((p.gkParryCooldownTicks ?? 0) > 0) {
              ctx.strokeStyle = 'rgba(249, 115, 22, 0.85)';
              ctx.setLineDash([2, 2]);
              ctx.lineWidth = 1.8;
              ctx.beginPath();
              ctx.arc(px, py, r + 4.5, 0, Math.PI * 2);
              ctx.stroke();
              ctx.setLineDash([]);
            }
          } else {
            const bodyGrad = ctx.createRadialGradient(px - r * 0.3, py - r * 0.32, r * 0.1, px, py, r);
            if (p.team === 'blue') {
              bodyGrad.addColorStop(0, '#60A5FA');
              bodyGrad.addColorStop(0.55, '#2563EB');
              bodyGrad.addColorStop(1, '#1E3A8A');
            } else {
              bodyGrad.addColorStop(0, '#F87171');
              bodyGrad.addColorStop(0.55, '#DC2626');
              bodyGrad.addColorStop(1, '#7F1D1D');
            }
            ctx.fillStyle = bodyGrad;
            ctx.beginPath();
            ctx.arc(px, py, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = p.team === 'blue' ? '#BFDBFE' : '#FECACA';
            ctx.lineWidth = 1.35;
            ctx.stroke();
          }

          // Centered jersey number or role symbol ("dựng, kí hiệu cầu thủ thay chữ số", e.g. VN:VH ; EN:CB)
          const showSymbolInside = state.overlays.circleDisplayMode === 'symbol';
          const roleSymbol = formatPlayerRoleLabel(p, state.roleNotation);
          if (state.overlays.jerseyNumbers) {
            const insideText = showSymbolInside ? roleSymbol : String(p.jerseyNumber);
            const len = insideText.length;
            const fontScale = showSymbolInside
              ? len <= 2
                ? 0.72
                : len === 3
                  ? 0.56
                  : 0.44
              : 0.92;
            ctx.fillStyle = p.group === 'GK' ? '#111827' : '#FFFFFF';
            ctx.font = `700 ${Math.max(7, Math.round(r * fontScale))}px ui-monospace, monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(insideText, px, py + 0.5);
          }

          // Walk-off / walk-on substitution indicator badge
          if (p.subWalkPhase) {
            const isOff = p.subWalkPhase === 'WALKING_OFF';
            ctx.fillStyle = isOff ? '#F97316' : '#22C55E';
            ctx.font = '700 8px ui-monospace, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            ctx.fillText(
              isOff ? (state.language === 'vi' ? '↓ RA' : '↓ OUT') : state.language === 'vi' ? '↑ VÀO' : '↑ IN',
              px,
              py + r + 5.5,
            );
          }

          // Yellow card badge (top-left so it never overlaps the right-side stamina bar)
          if ((p.yellowCards ?? 0) === 1 && !p.redCard) {
            ctx.fillStyle = '#FACC15';
            ctx.fillRect(px - r * 0.95, py - r * 0.92, 4.5, 6.5);
            ctx.strokeStyle = '#0F172A';
            ctx.lineWidth = 0.6;
            ctx.strokeRect(px - r * 0.95, py - r * 0.92, 4.5, 6.5);
          }

          // Optional compact label above player with crisp dark halo for legibility over lines/tokens
          if (state.overlays.playerRoles) {
            const labelTxt = showSymbolInside ? `#${p.jerseyNumber}` : roleSymbol;
            ctx.font = '700 9px ui-monospace, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.lineJoin = 'round';
            ctx.lineWidth = 3.2;
            ctx.strokeStyle = 'rgba(5, 10, 16, 0.88)';
            ctx.strokeText(labelTxt, px, py - r - 4.2);
            ctx.fillStyle = 'rgba(241, 245, 249, 0.96)';
            ctx.fillText(labelTxt, px, py - r - 4.2);
          }

          // Optional movement intention label below player
          if (state.overlays.movementIntentions && !p.subWalkPhase) {
            const intentTxt = localizeIntent(p.intent, state.language);
            ctx.font = '600 8px ui-monospace, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            ctx.lineJoin = 'round';
            ctx.lineWidth = 2.8;
            ctx.strokeStyle = 'rgba(5, 10, 16, 0.84)';
            ctx.strokeText(intentTxt, px, py + r + 5.5);
            ctx.fillStyle = '#BAE6FD';
            ctx.fillText(intentTxt, px, py + r + 5.5);
          }

          if (p.subWalkPhase === 'WALKING_OFF') {
            ctx.restore();
          }
        }

        // Dead-ball set piece marker ring & compact label
        if (state.setPiece) {
          const sx = toX(state.setPiece.x);
          const sy = toY(state.setPiece.y);
          ctx.strokeStyle = state.setPiece.team === 'blue' ? '#60A5FA' : '#F87171';
          ctx.lineWidth = 2.0;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.arc(sx, sy, 16, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          const spText = `${localizeSetPieceKind(state.setPiece.kind, state.language)} · ${state.setPiece.team.toUpperCase()}`;
          ctx.font = '700 10px ui-monospace, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const tw = ctx.measureText(spText).width + 12;
          const bxLabel = Math.max(tw / 2 + 8, Math.min(cw - tw / 2 - 8, sx));
          const byLabel = state.setPiece.y < 0 ? Math.min(sy + 26, ch - 18) : Math.max(sy - 26, 18);
          ctx.fillStyle = 'rgba(11, 18, 24, 0.90)';
          ctx.fillRect(bxLabel - tw / 2, byLabel - 9, tw, 18);
          ctx.strokeStyle = state.setPiece.team === 'blue' ? '#3B82F6' : '#EF4444';
          ctx.lineWidth = 1.0;
          ctx.strokeRect(bxLabel - tw / 2, byLabel - 9, tw, 18);
          ctx.fillStyle = '#F8FAFC';
          ctx.fillText(spText, bxLabel, byLabel + 0.5);
        }

        // VAR Review line & broadcast check banner
        if (state.varReview) {
          if (state.varReview.lineX !== undefined) {
            const lx = toX(state.varReview.lineX);
            ctx.strokeStyle = '#38BDF8';
            ctx.lineWidth = 2.2;
            ctx.setLineDash([6, 4]);
            ctx.beginPath();
            ctx.moveTo(lx, toY(-state.pitch.halfHeight));
            ctx.lineTo(lx, toY(state.pitch.halfHeight));
            ctx.stroke();
            ctx.setLineDash([]);
          }
          const rx = toX(state.varReview.eventX);
          const ry = toY(state.varReview.eventY);
          ctx.strokeStyle = '#FACC15';
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.arc(rx, ry, 20, 0, Math.PI * 2);
          ctx.stroke();

          const vText = `VAR · ${localizeVarReason(state.varReview.reason, state.language)}`;
          ctx.font = '700 12px ui-monospace, monospace';
          const vw = ctx.measureText(vText).width + 28;
          ctx.fillStyle = 'rgba(11, 16, 23, 0.92)';
          ctx.fillRect(cw / 2 - vw / 2, 16, vw, 28);
          ctx.strokeStyle = '#FACC15';
          ctx.lineWidth = 1.8;
          ctx.strokeRect(cw / 2 - vw / 2, 16, vw, 28);
          ctx.fillStyle = '#FACC15';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(vText, cw / 2, 30.5);
        }

        // Draw ball with subtle 3D loft height cue for crosses/corners/goal kicks
        const bx = toX(state.ball.x);
        const by = toY(state.ball.y);
        const zHeight = Math.max(0, state.ball.z ?? 0);
        const loftScale = 1 + Math.min(0.65, zHeight * 0.14);
        const brGround = Math.max(4.6, state.ball.radius * scale * 1.15);
        const br = brGround * loftScale;
        const shadowOffsetX = 1.2 + zHeight * 1.8;
        const shadowOffsetY = 1.6 + zHeight * 2.2;
        const liftY = zHeight * 2.4;

        ctx.fillStyle = `rgba(0, 0, 0, ${Math.max(0.18, 0.42 - zHeight * 0.05).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(bx + shadowOffsetX, by + shadowOffsetY, brGround * Math.max(0.75, 1 - zHeight * 0.06), 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#F8FAFC';
        ctx.beginPath();
        ctx.arc(bx, by - liftY, br, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#1E293B';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.arc(bx, by - liftY, br * 0.36, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      }
    };

    scheduleDraw();
    return () => {
      if (rafId !== 0) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  useEffect(() => {
    scheduleDrawRef.current();
  }, [
    pitch,
    players,
    ball,
    phases,
    setPiece,
    varReview,
    passingLanes,
    overlays,
    roleNotation,
    language,
    selectedPlayerId,
    hoveredPlayerId,
    zoom,
  ]);

  const pickPlayer = (e: React.MouseEvent<HTMLCanvasElement>): string | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const t = getWorldTransform(rect.width, rect.height, pitch, zoom, ball.x, ball.y);
    const w = t.toWorld(px, py);

    let closestId: string | null = null;
    let bestD = Infinity;
    for (const p of players) {
      const d = Math.hypot(p.x - w.x, p.y - w.y);
      const hitRadius = Math.max(1.8, p.radius * 1.65);
      if (d <= hitRadius && d < bestD) {
        bestD = d;
        closestId = p.id;
      }
    }
    return closestId;
  };

  return (
    <div ref={containerRef} className={`relative w-full h-full select-none overflow-hidden rounded-lg border border-[#1B2635] bg-[#070B10] shadow-[inset_0_0_40px_rgba(0,0,0,0.45)] ${className}`}>
      <canvas
        ref={canvasRef}
        data-testid="football-pitch-canvas"
        className="block w-full h-full cursor-crosshair"
        onClick={(e) => onSelectPlayer?.(pickPlayer(e))}
        onMouseMove={(e) => onHoverPlayer?.(pickPlayer(e))}
        onMouseLeave={() => onHoverPlayer?.(null)}
      />
    </div>
  );
};
