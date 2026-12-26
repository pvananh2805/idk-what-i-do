import type {
  MatchEvent,
  MatchPhase,
  PassRecord,
  PitchConfig,
  ReplayFrame,
  ShotRecord,
  TacticalDecisionRecord,
  TeamMatchStats,
  TeamSide,
} from './types';

export type HighlightCategory = 'goal' | 'save' | 'shot' | 'var_card';

export interface HighlightClip {
  id: string;
  eventId: number;
  category: HighlightCategory;
  team: TeamSide | null;
  tick: number;
  timeSeconds: number;
  label: string;
  description: string;
  startFrameIdx: number;
  eventFrameIdx: number;
  endFrameIdx: number;
  xG?: number;
  isLongShot?: boolean;
}

export interface ZoneControlStats {
  blueFinalThirdPct: number;
  midfieldPct: number;
  redFinalThirdPct: number;
  blueFieldTiltPct: number;
}

export interface PhaseBreakdown {
  attackingPct: number;
  attackTransitionPct: number;
  defendTransitionPct: number;
  defendingPct: number;
  setPiecePct: number;
}

export interface PlayerPerformanceRow {
  id: string;
  team: TeamSide;
  jerseyNumber: number;
  role: string;
  group: string;
  distanceTraveled: number;
  touches: number;
  passesAttempted: number;
  passesCompleted: number;
  passAccPct: number;
  progressivePasses: number;
  shotsAttempted: number;
  goals: number;
  xG: number;
  interceptions: number;
  tackles: number;
  saves: number;
  recoveryCount: number;
  rating: number;
}

export interface ShotAnalyticsSummary {
  total: number;
  goals: number;
  saved: number;
  offTarget: number;
  disallowed: number;
  longShots: number;
  curvedShots: number;
  bigChances: number;
  totalXg: number;
  avgXg: number;
}

export interface ComputedMatchAnalytics {
  territory: ZoneControlStats;
  phases: { blue: PhaseBreakdown; red: PhaseBreakdown };
  shots: ShotRecord[];
  shotSummary: { blue: ShotAnalyticsSummary; red: ShotAnalyticsSummary };
  playerRows: PlayerPerformanceRow[];
}

export function extractMatchHighlights(
  events: MatchEvent[],
  frames: ReplayFrame[],
  sampleRateHz: number,
  shotRecords: ShotRecord[] = [],
): HighlightClip[] {
  if (!frames.length || !events.length) return [];

  const hz = Math.max(1, sampleRateHz || 10);
  const preSeconds = 4.2;
  const postSeconds = 2.2;
  const clips: HighlightClip[] = [];

  const findNearestFrame = (tick: number) => {
    const idx = frames.findIndex((f) => f.tick >= tick);
    return idx >= 0 ? idx : frames.length - 1;
  };

  for (const ev of events) {
    let category: HighlightCategory | null = null;
    if (ev.type === 'GOAL') category = 'goal';
    else if (ev.type === 'VAR_DECISION' || ev.type === 'PENALTY_KICK' || ev.type === 'RED_CARD') category = 'var_card';
    else if (ev.type === 'GK_PARRY' || ev.type === 'GK_CATCH' || ev.type === 'SAVE') category = 'save';
    else if (ev.type === 'LONG_SHOT' || ev.type === 'SHOT_ATTEMPTED') category = 'shot';

    if (!category) continue;

    // Avoid duplicating a SAVE that happened within 1s right after a GOAL/SHOT if too dense,
    // but keep all Goals, VAR, Saves, and Shots cleanly tagged
    const eventFrameIdx = findNearestFrame(ev.tick);
    const leadFrames = Math.round((category === 'goal' ? 4.8 : preSeconds) * hz);
    const tailFrames = Math.round((category === 'goal' ? 2.6 : postSeconds) * hz);
    const startFrameIdx = Math.max(0, eventFrameIdx - leadFrames);
    const endFrameIdx = Math.min(frames.length - 1, eventFrameIdx + tailFrames);

    const matchedShot = shotRecords.find((s) => Math.abs(s.tick - ev.tick) <= 6);
    const teamTag = ev.team === 'blue' ? 'BLUE' : ev.team === 'red' ? 'RED' : '';
    const label =
      category === 'goal'
        ? `GOAL ${teamTag}`.trim()
        : category === 'save'
          ? `SAVE ${teamTag}`.trim()
          : category === 'var_card'
            ? ev.type.replace(/_/g, ' ')
            : ev.type === 'LONG_SHOT'
              ? `LONG SHOT ${teamTag}`.trim()
              : `SHOT ${teamTag}`.trim();

    clips.push({
      id: `hl-${ev.id}-${ev.tick}`,
      eventId: ev.id,
      category,
      team: ev.team,
      tick: ev.tick,
      timeSeconds: ev.timeSeconds,
      label,
      description: ev.description,
      startFrameIdx,
      eventFrameIdx,
      endFrameIdx,
      xG: matchedShot?.xG,
      isLongShot: ev.type === 'LONG_SHOT' || matchedShot?.isLongShot,
    });
  }

  return clips;
}

function emptyPhaseBreakdown(): PhaseBreakdown {
  return {
    attackingPct: 0,
    attackTransitionPct: 0,
    defendTransitionPct: 0,
    defendingPct: 0,
    setPiecePct: 0,
  };
}

function computeShotSummary(shots: ShotRecord[]): ShotAnalyticsSummary {
  const total = shots.length;
  const goals = shots.filter((s) => s.outcome === 'goal').length;
  const saved = shots.filter((s) => s.outcome === 'saved').length;
  const disallowed = shots.filter((s) => s.outcome === 'disallowed').length;
  const offTarget = Math.max(0, total - goals - saved - disallowed);
  const longShots = shots.filter((s) => s.isLongShot).length;
  const curvedShots = shots.filter((s) => s.curved).length;
  const bigChances = shots.filter((s) => s.xG >= 0.30).length;
  const totalXg = shots.reduce((sum, s) => sum + s.xG, 0);
  return {
    total,
    goals,
    saved,
    offTarget,
    disallowed,
    longShots,
    curvedShots,
    bigChances,
    totalXg,
    avgXg: total > 0 ? totalXg / total : 0,
  };
}

export function computeMatchAnalytics(input: {
  pitch: PitchConfig;
  frames: ReplayFrame[];
  passRecords: PassRecord[];
  shotRecords?: ShotRecord[];
  decisionLogs: TacticalDecisionRecord[];
  events: MatchEvent[];
  stats: { blue: TeamMatchStats; red: TeamMatchStats };
  players?: Array<{
    id: string;
    team: TeamSide;
    jerseyNumber: number;
    role: string;
    group: string;
    distanceTraveled: number;
    touches: number;
    passesAttempted: number;
    passesCompleted: number;
    shotsAttempted: number;
    interceptions: number;
    tackles: number;
    recoveryCount: number;
  }>;
}): ComputedMatchAnalytics {
  const { pitch, frames, passRecords, decisionLogs, events } = input;
  const hw = Math.max(1, pitch.halfWidth);

  // 1. Territory & Phase Breakdown across sampled frames
  let blueFinal = 0;
  let midZone = 0;
  let redFinal = 0;
  const counts: Record<TeamSide, Record<string, number>> = {
    blue: {
      ATTACKING: 0,
      ATTACKING_TRANSITION: 0,
      DEFENDING_TRANSITION: 0,
      DEFENDING: 0,
      SET_PIECE: 0,
    },
    red: {
      ATTACKING: 0,
      ATTACKING_TRANSITION: 0,
      DEFENDING_TRANSITION: 0,
      DEFENDING: 0,
      SET_PIECE: 0,
    },
  };

  for (const f of frames) {
    const bx = f.ball.x;
    if (bx > hw * 0.333) blueFinal++; // Blue attacks +X -> Red defensive third = Blue final third
    else if (bx < -hw * 0.333) redFinal++; // Red attacks -X -> Blue defensive third = Red final third
    else midZone++;

    counts.blue[f.phases.blue] = (counts.blue[f.phases.blue] ?? 0) + 1;
    counts.red[f.phases.red] = (counts.red[f.phases.red] ?? 0) + 1;
  }

  const totalFrames = Math.max(1, frames.length);
  const finalTotal = Math.max(1, blueFinal + redFinal);
  const territory: ZoneControlStats = {
    blueFinalThirdPct: (blueFinal / totalFrames) * 100,
    midfieldPct: (midZone / totalFrames) * 100,
    redFinalThirdPct: (redFinal / totalFrames) * 100,
    blueFieldTiltPct: (blueFinal / finalTotal) * 100,
  };

  const toPhaseBreakdown = (c: Record<string, number>): PhaseBreakdown => {
    if (frames.length === 0) return emptyPhaseBreakdown();
    return {
      attackingPct: ((c.ATTACKING ?? 0) / totalFrames) * 100,
      attackTransitionPct: ((c.ATTACKING_TRANSITION ?? 0) / totalFrames) * 100,
      defendTransitionPct: ((c.DEFENDING_TRANSITION ?? 0) / totalFrames) * 100,
      defendingPct: ((c.DEFENDING ?? 0) / totalFrames) * 100,
      setPiecePct: ((c.SET_PIECE ?? 0) / totalFrames) * 100,
    };
  };

  // 2. Shots (use shotRecords when present; reconstruct fallback from events for older saved replays)
  let shots: ShotRecord[] = input.shotRecords ? [...input.shotRecords] : [];
  if (shots.length === 0) {
    const goalEvents = events.filter((e) => e.type === 'GOAL');
    const saveEvents = events.filter((e) => e.type === 'GK_CATCH' || e.type === 'GK_PARRY' || e.type === 'SAVE');
    const shotEvs = events.filter((e) => e.type === 'SHOT_ATTEMPTED' || e.type === 'LONG_SHOT');
    shots = shotEvs.map((ev, i) => {
      const side: TeamSide = ev.team ?? (ev.x >= 0 ? 'blue' : 'red');
      const goalX = (side === 'blue' ? 1 : -1) * pitch.halfWidth;
      const xgMatch = ev.description.match(/xG\s+([0-9.]+)/i);
      const xG = xgMatch ? Number(xgMatch[1]) : 0.14;
      const isGoal = goalEvents.some((g) => g.team === side && g.tick >= ev.tick && g.tick - ev.tick <= 75);
      const isSaved = !isGoal && saveEvents.some((s) => s.team !== side && s.tick >= ev.tick && s.tick - ev.tick <= 45);
      return {
        id: i + 1,
        tick: ev.tick,
        timeSeconds: ev.timeSeconds,
        team: side,
        shooterId: ev.playerId ?? `${side}-shooter`,
        shooterJersey: Number(ev.description.match(/#(\d+)/)?.[1] ?? 9),
        shooterRole: 'ST',
        x: ev.x,
        y: ev.y,
        targetX: goalX,
        targetY: 0,
        xG,
        isLongShot: ev.type === 'LONG_SHOT',
        curved: ev.type === 'LONG_SHOT',
        outcome: isGoal ? 'goal' : isSaved ? 'saved' : 'off_target',
      };
    });
  }

  const shotSummary = {
    blue: computeShotSummary(shots.filter((s) => s.team === 'blue')),
    red: computeShotSummary(shots.filter((s) => s.team === 'red')),
  };

  // 3. Individual Player Match Ratings & Extended Stats
  const basePlayers =
    input.players && input.players.length > 0
      ? input.players
      : (frames[0]?.players ?? []).map((p) => {
          const sent = passRecords.filter((r) => r.fromId === p.id);
          return {
            id: p.id,
            team: p.team,
            jerseyNumber: p.jerseyNumber,
            role: p.role,
            group: p.group,
            distanceTraveled: 0,
            touches: sent.length,
            passesAttempted: sent.length,
            passesCompleted: sent.filter((r) => r.outcome === 'completed').length,
            shotsAttempted: decisionLogs.filter((d) => d.playerId === p.id && d.action === 'SHOT').length,
            interceptions: 0,
            tackles: 0,
            recoveryCount: decisionLogs.filter((d) => d.playerId === p.id && d.action === 'RECOVERY').length,
          };
        });

  const playerRows: PlayerPerformanceRow[] = basePlayers
    .map((p) => {
      const playerShots = shots.filter((s) => s.shooterId === p.id);
      const goals = events.filter((e) => e.type === 'GOAL' && e.playerId === p.id).length;
      const xG = playerShots.reduce((acc, s) => acc + s.xG, 0);
      const progressivePasses = passRecords.filter((r) => r.fromId === p.id && r.progressive && r.outcome === 'completed').length;
      const saves = events.filter(
        (e) => (e.type === 'GK_CATCH' || e.type === 'GK_PARRY' || e.type === 'SAVE') && e.playerId === p.id,
      ).length;
      const passAccPct = p.passesAttempted > 0 ? (p.passesCompleted / p.passesAttempted) * 100 : 0;

      // Balanced 6.0 baseline rating rewarded by goals, saves, progressive passes, interceptions, & shot quality
      const rawRating =
        6.0 +
        goals * 1.15 +
        saves * 0.42 +
        Math.min(1.1, xG * 1.35) +
        Math.min(0.85, progressivePasses * 0.16) +
        Math.min(0.8, p.interceptions * 0.20 + p.tackles * 0.18) +
        (p.passesAttempted >= 4 ? ((passAccPct - 62) / 100) * 0.9 : 0) -
        Math.min(0.6, p.recoveryCount * 0.15);

      return {
        ...p,
        passAccPct,
        progressivePasses,
        goals,
        xG,
        saves,
        rating: Math.max(4.5, Math.min(9.9, Number(rawRating.toFixed(1)))),
      };
    })
    .sort((a, b) => b.rating - a.rating);

  return {
    territory,
    phases: {
      blue: toPhaseBreakdown(counts.blue),
      red: toPhaseBreakdown(counts.red),
    },
    shots,
    shotSummary,
    playerRows,
  };
}
