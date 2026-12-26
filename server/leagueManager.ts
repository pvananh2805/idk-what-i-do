import fs from 'node:fs';
import path from 'node:path';
import { actionVectorToModifiers, buildTeamObservation } from '../src/sim/env';
import { SimulationEngine } from '../src/sim/engine';
import { getFormationsForMode } from '../src/sim/formations';
import { SeededRNG } from '../src/sim/rng';
import { getTacticalPreset, TacticalPresetId } from '../src/sim/tactics';
import { ControllerKind, DEFAULT_MATCH_RULES, FormationId, GameMode } from '../src/sim/types';
import { PPOActorCritic } from './ppoNetwork';
import type { LocalStore } from './store';

export type LeagueFormat = 'single' | 'double';

export interface LeagueClub {
  id: string;
  name: string;
  shortName: string;
  color: string;
  formation: FormationId;
  tacticalPreset: TacticalPresetId;
  controller?: ControllerKind;
  modelId?: string | null;
  isCustom?: boolean;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: number;
  points: number;
  form: Array<'W' | 'D' | 'L'>;
  elo: number;
  cleanSheets: number;
  shotsFor: number;
  shotsAgainst: number;
  avgPossession: number;
  passCompletionPct: number;
}

export interface LeagueFixture {
  id: string;
  round: number;
  homeId: string;
  awayId: string;
  played: boolean;
  homeGoals: number | null;
  awayGoals: number | null;
  seed: number;
  statsSummary?: {
    shots: [number, number];
    possession: [number, number];
    fouls: [number, number];
    redCards?: [number, number];
    varChecks: number;
    passAccuracy?: [number, number];
    xG?: [number, number];
  };
}

export interface SeasonRecord {
  season: number;
  mode: GameMode;
  format: LeagueFormat;
  champion: string;
  runnerUp: string;
  clubs: LeagueClub[];
  fixtures: LeagueFixture[];
  completedAt: string;
}

export interface LeagueState {
  competitionName: string;
  season: number;
  mode: GameMode;
  format: LeagueFormat;
  currentRound: number;
  totalRounds: number;
  clubs: LeagueClub[];
  fixtures: LeagueFixture[];
  seasonsHistory: SeasonRecord[];
  lastUpdated: string;
}

export interface LeagueClubInput {
  name: string;
  shortName?: string;
  color?: string;
  formation?: FormationId;
  tacticalPreset?: TacticalPresetId;
  controller?: ControllerKind;
  modelId?: string | null;
}

const DEFAULT_CLUB_TEMPLATES: Array<{
  id: string;
  name: string;
  shortName: string;
  color: string;
  formations: Record<GameMode, FormationId>;
  tacticalPreset: TacticalPresetId;
}> = [
  { id: 'atlas-ai', name: 'Atlas FC', shortName: 'ATL', color: '#2563EB', formations: { '5v5': '1-2-1-1', '7v7': '1-2-3-1', '11v11': '4-3-3' }, tacticalPreset: 'possession' },
  { id: 'nova-utd', name: 'Nova United', shortName: 'NOV', color: '#DC2626', formations: { '5v5': '1-1-2-1', '7v7': '1-3-2-1', '11v11': '4-2-3-1' }, tacticalPreset: 'high_press' },
  { id: 'vertex-city', name: 'Vertex City', shortName: 'VTX', color: '#0891B2', formations: { '5v5': '1-2-2', '7v7': '1-2-1-3', '11v11': '3-4-3' }, tacticalPreset: 'direct_play' },
  { id: 'apex-sc', name: 'Apex SC', shortName: 'APX', color: '#16A34A', formations: { '5v5': '1-3-1', '7v7': '1-3-1-2', '11v11': '5-3-2' }, tacticalPreset: 'counter_attack' },
  { id: 'helix-athletic', name: 'Helix Athletic', shortName: 'HLX', color: '#7C3AED', formations: { '5v5': '1-1-1-2', '7v7': '1-2-2-2', '11v11': '3-5-2' }, tacticalPreset: 'balanced' },
  { id: 'pulse-dynamo', name: 'Pulse Dynamo', shortName: 'PLS', color: '#EA580C', formations: { '5v5': '1-1-2-1', '7v7': '1-2-3-1', '11v11': '4-4-2' }, tacticalPreset: 'high_press' },
  { id: 'vector-rov', name: 'Vector Rovers', shortName: 'VEC', color: '#4F46E5', formations: { '5v5': '1-3-1', '7v7': '1-3-1-2', '11v11': '4-1-4-1' }, tacticalPreset: 'low_block' },
  { id: 'orbit-town', name: 'Orbit Town', shortName: 'ORB', color: '#0D9488', formations: { '5v5': '1-2-1-1', '7v7': '1-2-1-3', '11v11': '4-3-3' }, tacticalPreset: 'counter_attack' },
];

export function generateFixtures(clubIds: string[], season: number, format: LeagueFormat = 'single'): LeagueFixture[] {
  const teams = [...clubIds];
  if (teams.length % 2 !== 0) teams.push('BYE');
  const n = teams.length;
  const roundsSingle = n - 1;
  const half = n / 2;
  const singleFixtures: Array<{ round: number; home: string; away: string; idx: number }> = [];

  const rotTeams = [...teams];
  for (let r = 0; r < roundsSingle; r++) {
    for (let i = 0; i < half; i++) {
      const home = rotTeams[i];
      const away = rotTeams[n - 1 - i];
      if (home === 'BYE' || away === 'BYE') continue;
      const flip = r % 2 === 1 && i === 0;
      const h = flip ? away : home;
      const a = flip ? home : away;
      singleFixtures.push({ round: r + 1, home: h, away: a, idx: i });
    }
    const last = rotTeams.pop()!;
    rotTeams.splice(1, 0, last);
  }

  const fixtures: LeagueFixture[] = [];
  // Single round robin
  for (const f of singleFixtures) {
    fixtures.push({
      id: `s${season}-r${f.round}-${f.home}-v-${f.away}`,
      round: f.round,
      homeId: f.home,
      awayId: f.away,
      played: false,
      homeGoals: null,
      awayGoals: null,
      seed: season * 10000 + f.round * 100 + f.idx * 13 + 7,
    });
  }

  // Double round robin (reverse fixtures in second half)
  if (format === 'double') {
    const doubleFixtures: LeagueFixture[] = [];
    for (const f of singleFixtures) {
      const returnRound = f.round + roundsSingle;
      doubleFixtures.push({
        id: `s${season}-r${returnRound}-${f.away}-v-${f.home}`,
        round: returnRound,
        homeId: f.away,
        awayId: f.home,
        played: false,
        homeGoals: null,
        awayGoals: null,
        seed: season * 10000 + returnRound * 100 + f.idx * 17 + 11,
      });
    }
    fixtures.push(...doubleFixtures);
  }

  return fixtures;
}

export function sortStandings(clubs: LeagueClub[]): LeagueClub[] {
  return [...clubs].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.goalDiff !== a.goalDiff) return b.goalDiff - a.goalDiff;
    if (b.goalsFor !== a.goalsFor) return b.goalsFor - a.goalsFor;
    return b.elo - a.elo;
  });
}

function resetClubStats(club: LeagueClub): LeagueClub {
  return {
    ...club,
    played: 0,
    won: 0,
    drawn: 0,
    lost: 0,
    goalsFor: 0,
    goalsAgainst: 0,
    goalDiff: 0,
    points: 0,
    form: [],
    cleanSheets: 0,
    shotsFor: 0,
    shotsAgainst: 0,
    avgPossession: 50,
    passCompletionPct: 75,
  };
}

export function updateElo(ratingA: number, ratingB: number, scoreA: number, scoreB: number): [number, number] {
  const K = 24 + 4 * Math.abs(scoreA - scoreB);
  const expectedA = 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
  const actualA = scoreA > scoreB ? 1 : scoreA < scoreB ? 0 : 0.5;
  const nextA = Math.round(ratingA + K * (actualA - expectedA));
  const nextB = Math.round(ratingB + K * ((1 - actualA) - (1 - expectedA)));
  return [nextA, nextB];
}

export class LeagueManager {
  private state: LeagueState;
  private readonly store?: LocalStore;
  private readonly filePath: string | null;

  constructor(store?: LocalStore, mode: GameMode = '11v11', dataFilePath?: string | null) {
    this.store = store;
    this.filePath = dataFilePath === null ? null : (dataFilePath ?? path.resolve(process.cwd(), 'data', 'league.json'));
    const loaded = this.loadFromDisk();
    if (loaded) {
      this.state = loaded;
    } else {
      this.state = this.createSeason(1, mode, 'single');
      this.saveToDisk();
    }
  }

  private loadFromDisk(): LeagueState | null {
    if (!this.filePath) return null;
    try {
      if (!fs.existsSync(this.filePath)) return null;
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as Partial<LeagueState>;
      if (!raw || !Array.isArray(raw.clubs) || !Array.isArray(raw.fixtures) || raw.clubs.length < 2) {
        return null;
      }
      const mode: GameMode = raw.mode === '5v5' || raw.mode === '7v7' || raw.mode === '11v11' ? raw.mode : '11v11';
      const format: LeagueFormat = raw.format === 'double' ? 'double' : 'single';
      return {
        competitionName: typeof raw.competitionName === 'string' && raw.competitionName.trim() ? raw.competitionName : 'AI Premier Football League',
        season: Number(raw.season ?? 1),
        mode,
        format,
        currentRound: Number(raw.currentRound ?? 1),
        totalRounds: Number(raw.totalRounds ?? Math.max(1, ...raw.fixtures.map((f) => f.round))),
        clubs: raw.clubs.map((c) => ({
          ...c,
          controller: c.controller === 'ppo' ? 'ppo' : 'scripted',
          modelId: c.modelId ?? null,
          isCustom: Boolean(c.isCustom),
          form: Array.isArray(c.form) ? c.form : [],
          elo: Number(c.elo ?? 1200),
          cleanSheets: Number(c.cleanSheets ?? 0),
          shotsFor: Number(c.shotsFor ?? 0),
          shotsAgainst: Number(c.shotsAgainst ?? 0),
          avgPossession: Number(c.avgPossession ?? 50),
          passCompletionPct: Number(c.passCompletionPct ?? 75),
        })),
        fixtures: raw.fixtures,
        seasonsHistory: Array.isArray(raw.seasonsHistory) ? raw.seasonsHistory : [],
        lastUpdated: typeof raw.lastUpdated === 'string' ? raw.lastUpdated : new Date().toISOString(),
      };
    } catch {
      return null;
    }
  }

  private saveToDisk(): void {
    if (!this.filePath) return;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf-8');
      fs.renameSync(tmp, this.filePath);
    } catch {
      // Ignore write failures in read-only environments
    }
  }

  private defaultFormationForMode(mode: GameMode): FormationId {
    return mode === '5v5' ? '1-2-1-1' : mode === '7v7' ? '1-2-2-2' : '4-3-3';
  }

  private sanitizeFormation(mode: GameMode, raw?: FormationId): FormationId {
    const valid = getFormationsForMode(mode).map((f) => f.id);
    if (raw && valid.includes(raw)) return raw;
    return this.defaultFormationForMode(mode);
  }

  public createSeason(season: number, mode: GameMode, format: LeagueFormat = 'single', existingClubs?: LeagueClub[]): LeagueState {
    const clubs: LeagueClub[] = existingClubs
      ? existingClubs.map((c) => {
          const tpl = DEFAULT_CLUB_TEMPLATES.find((t) => t.id === c.id);
          return resetClubStats({
            ...c,
            formation: tpl ? tpl.formations[mode] : this.sanitizeFormation(mode, c.formation),
            elo: c.elo ?? 1200,
          });
        })
      : DEFAULT_CLUB_TEMPLATES.map((t) => ({
          id: t.id,
          name: t.name,
          shortName: t.shortName,
          color: t.color,
          formation: t.formations[mode],
          tacticalPreset: t.tacticalPreset,
          controller: 'scripted',
          modelId: null,
          isCustom: false,
          played: 0,
          won: 0,
          drawn: 0,
          lost: 0,
          goalsFor: 0,
          goalsAgainst: 0,
          goalDiff: 0,
          points: 0,
          form: [],
          elo: 1200,
          cleanSheets: 0,
          shotsFor: 0,
          shotsAgainst: 0,
          avgPossession: 50,
          passCompletionPct: 75,
        }));
    const fixtures = generateFixtures(clubs.map((c) => c.id), season, format);
    return {
      competitionName: this.state?.competitionName ?? 'AI Premier Football League',
      season,
      mode,
      format,
      currentRound: 1,
      totalRounds: Math.max(1, ...fixtures.map((f) => f.round)),
      clubs,
      fixtures,
      seasonsHistory: this.state?.seasonsHistory ?? [],
      lastUpdated: new Date().toISOString(),
    };
  }

  public getState(): LeagueState {
    return {
      ...this.state,
      clubs: sortStandings(this.state.clubs),
      fixtures: this.state.fixtures.map((f) => ({ ...f })),
    };
  }

  public reset(mode?: GameMode, format?: LeagueFormat): LeagueState {
    const nextMode = mode ?? this.state.mode;
    const nextFormat = format ?? this.state.format;
    const sorted = sortStandings(this.state.clubs);
    const champion = sorted[0]?.name ?? 'None';
    const runnerUp = sorted[1]?.name ?? 'None';

    const seasonRecord: SeasonRecord = {
      season: this.state.season,
      mode: this.state.mode,
      format: this.state.format,
      champion,
      runnerUp,
      clubs: [...this.state.clubs],
      fixtures: [...this.state.fixtures],
      completedAt: new Date().toISOString(),
    };

    const nextHistory = [seasonRecord, ...(this.state.seasonsHistory ?? [])].slice(0, 10);
    this.state = {
      ...this.createSeason(this.state.season + 1, nextMode, nextFormat, this.state.clubs),
      seasonsHistory: nextHistory,
    };
    this.saveToDisk();
    return this.getState();
  }

  public updateConfig(config: { competitionName?: string; format?: LeagueFormat; mode?: GameMode }): LeagueState {
    if (config.competitionName) {
      this.state.competitionName = config.competitionName.trim().slice(0, 64);
    }
    if (config.format && (config.format === 'single' || config.format === 'double') && config.format !== this.state.format) {
      this.state.format = config.format;
      this.state.fixtures = generateFixtures(this.state.clubs.map((c) => c.id), this.state.season, this.state.format);
      this.state.totalRounds = Math.max(1, ...this.state.fixtures.map((f) => f.round));
      this.state.currentRound = 1;
    }
    if (config.mode && (config.mode === '5v5' || config.mode === '7v7' || config.mode === '11v11') && config.mode !== this.state.mode) {
      this.state.mode = config.mode;
      for (const c of this.state.clubs) {
        c.formation = this.defaultFormationForMode(this.state.mode);
      }
      this.state.fixtures = generateFixtures(this.state.clubs.map((c) => c.id), this.state.season, this.state.format);
      this.state.totalRounds = Math.max(1, ...this.state.fixtures.map((f) => f.round));
      this.state.currentRound = 1;
    }
    this.state.lastUpdated = new Date().toISOString();
    this.saveToDisk();
    return this.getState();
  }

  public addClub(input: LeagueClubInput): LeagueState {
    const cleanName = String(input.name ?? '').trim().slice(0, 32);
    if (!cleanName) {
      throw new Error('Club name is required.');
    }
    const cleanShort = String(input.shortName || cleanName.replace(/[^A-Za-z0-9]/g, '').slice(0, 3) || 'CLB')
      .toUpperCase()
      .slice(0, 4);
    const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'club';
    const id = `${slug}-${Date.now().toString(36).slice(-4)}`;
    const color = /^#[0-9A-Fa-f]{6}$/.test(input.color ?? '') ? input.color! : '#2563EB';
    const preset = getTacticalPreset(input.tacticalPreset ?? 'balanced').id;
    const controller: ControllerKind = input.controller === 'ppo' && input.modelId ? 'ppo' : 'scripted';

    const newClub: LeagueClub = {
      id,
      name: cleanName,
      shortName: cleanShort,
      color,
      formation: this.sanitizeFormation(this.state.mode, input.formation),
      tacticalPreset: preset,
      controller,
      modelId: controller === 'ppo' ? input.modelId ?? null : null,
      isCustom: true,
      played: 0,
      won: 0,
      drawn: 0,
      lost: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      goalDiff: 0,
      points: 0,
      form: [],
      elo: 1200,
      cleanSheets: 0,
      shotsFor: 0,
      shotsAgainst: 0,
      avgPossession: 50,
      passCompletionPct: 75,
    };

    const nextClubs = [...this.state.clubs, newClub];
    const fixtures = generateFixtures(nextClubs.map((c) => c.id), this.state.season, this.state.format);
    this.state.clubs = nextClubs;
    this.state.fixtures = fixtures;
    this.state.totalRounds = Math.max(1, ...fixtures.map((f) => f.round));
    this.state.currentRound = 1;
    this.saveToDisk();
    return this.getState();
  }

  public updateClub(id: string, patch: Partial<LeagueClubInput>): LeagueState | null {
    const idx = this.state.clubs.findIndex((c) => c.id === id);
    if (idx === -1) return null;
    const prev = this.state.clubs[idx];
    const nextController: ControllerKind =
      patch.controller !== undefined
        ? (patch.controller === 'ppo' && (patch.modelId ?? prev.modelId) ? 'ppo' : 'scripted')
        : (prev.controller ?? 'scripted');
    const nextModelId = nextController === 'ppo' ? (patch.modelId !== undefined ? patch.modelId : prev.modelId ?? null) : null;

    this.state.clubs[idx] = {
      ...prev,
      name: patch.name !== undefined ? String(patch.name).trim().slice(0, 32) || prev.name : prev.name,
      shortName: patch.shortName !== undefined ? String(patch.shortName).toUpperCase().slice(0, 4) || prev.shortName : prev.shortName,
      color: patch.color && /^#[0-9A-Fa-f]{6}$/.test(patch.color) ? patch.color : prev.color,
      formation: patch.formation ? this.sanitizeFormation(this.state.mode, patch.formation) : prev.formation,
      tacticalPreset: patch.tacticalPreset ? getTacticalPreset(patch.tacticalPreset).id : prev.tacticalPreset,
      controller: nextController,
      modelId: nextModelId,
    };
    this.state.lastUpdated = new Date().toISOString();
    this.saveToDisk();
    return this.getState();
  }

  public deleteClub(id: string): LeagueState | null {
    if (this.state.clubs.length <= 4) {
      throw new Error('League requires at least 4 clubs.');
    }
    const exists = this.state.clubs.some((c) => c.id === id);
    if (!exists) return null;
    const nextClubs = this.state.clubs.filter((c) => c.id !== id);
    const fixtures = generateFixtures(nextClubs.map((c) => c.id), this.state.season, this.state.format);
    this.state.clubs = nextClubs;
    this.state.fixtures = fixtures;
    this.state.totalRounds = Math.max(1, ...fixtures.map((f) => f.round));
    this.state.currentRound = 1;
    this.saveToDisk();
    return this.getState();
  }

  private loadPolicy(club: LeagueClub): PPOActorCritic | null {
    if (!this.store || club.controller !== 'ppo' || !club.modelId || club.modelId === 'scripted-baseline-v2') {
      return null;
    }
    const weights = this.store.getModelWeights(club.modelId);
    return weights ? PPOActorCritic.deserialize(weights) : null;
  }

  private runFixtureSim(fixture: LeagueFixture): void {
    const home = this.state.clubs.find((c) => c.id === fixture.homeId);
    const away = this.state.clubs.find((c) => c.id === fixture.awayId);
    if (!home || !away || fixture.played) return;

    const homePolicy = this.loadPolicy(home);
    const awayPolicy = this.loadPolicy(away);
    const ppoRng = new SeededRNG(fixture.seed + 55);
    const simDuration = this.state.mode === '5v5' ? 90 : this.state.mode === '7v7' ? 110 : 130;

    const sim = new SimulationEngine(
      {
        mode: this.state.mode,
        seed: fixture.seed,
        durationSeconds: simDuration,
        blueFormation: home.formation,
        redFormation: away.formation,
        blueController: homePolicy ? 'ppo' : 'scripted',
        redController: awayPolicy ? 'ppo' : 'scripted',
        blueModelId: homePolicy ? home.modelId ?? null : null,
        redModelId: awayPolicy ? away.modelId ?? null : null,
        blueTacticalPreset: home.tacticalPreset,
        redTacticalPreset: away.tacticalPreset,
        rules: {
          ...DEFAULT_MATCH_RULES,
          varChance: 0.25,
        },
      },
      { recordReplay: false },
    );

    if (!homePolicy) {
      sim.setTeamModifiers('blue', getTacticalPreset(home.tacticalPreset).modifiers);
    }
    if (!awayPolicy) {
      sim.setTeamModifiers('red', getTacticalPreset(away.tacticalPreset).modifiers);
    }

    sim.start();
    let safety = 0;
    const maxTicks = simDuration * 35 + 800;
    while (sim.state !== 'FULL_TIME' && safety < maxTicks) {
      if (sim.tick % 15 === 0) {
        if (homePolicy) {
          const obs = buildTeamObservation(sim, 'blue');
          const { action } = homePolicy.selectAction(obs, ppoRng, true);
          sim.setTeamModifiers('blue', actionVectorToModifiers(action));
        }
        if (awayPolicy) {
          const obs = buildTeamObservation(sim, 'red');
          const { action } = awayPolicy.selectAction(obs, ppoRng, true);
          sim.setTeamModifiers('red', actionVectorToModifiers(action));
        }
      }
      sim.step();
      safety++;
    }
    sim.syncAggregateStats();

    const hg = sim.score.blue;
    const ag = sim.score.red;
    fixture.played = true;
    fixture.homeGoals = hg;
    fixture.awayGoals = ag;

    const blueShots = sim.stats.blue.shots;
    const redShots = sim.stats.red.shots;
    const bluePoss = Math.round(sim.stats.blue.possessionPct);
    const redPoss = Math.round(sim.stats.red.possessionPct);

    fixture.statsSummary = {
      shots: [blueShots, redShots],
      possession: [bluePoss, redPoss],
      fouls: [sim.stats.blue.fouls ?? 0, sim.stats.red.fouls ?? 0],
      redCards: [sim.stats.blue.redCards ?? 0, sim.stats.red.redCards ?? 0],
      varChecks: (sim.stats.blue.varChecks ?? 0) + (sim.stats.red.varChecks ?? 0),
      passAccuracy: [
        Math.round(((sim.stats.blue.passesCompleted ?? 0) / Math.max(1, sim.stats.blue.passesAttempted ?? 1)) * 100),
        Math.round(((sim.stats.red.passesCompleted ?? 0) / Math.max(1, sim.stats.red.passesAttempted ?? 1)) * 100),
      ],
      xG: [Number((sim.stats.blue.xGApprox ?? 0).toFixed(2)), Number((sim.stats.red.xGApprox ?? 0).toFixed(2))],
    };

    home.played++;
    away.played++;
    home.goalsFor += hg;
    home.goalsAgainst += ag;
    away.goalsFor += ag;
    away.goalsAgainst += hg;
    home.goalDiff = home.goalsFor - home.goalsAgainst;
    away.goalDiff = away.goalsFor - away.goalsAgainst;

    home.shotsFor += blueShots;
    home.shotsAgainst += redShots;
    away.shotsFor += redShots;
    away.shotsAgainst += blueShots;

    if (ag === 0) home.cleanSheets++;
    if (hg === 0) away.cleanSheets++;

    home.avgPossession = Math.round((home.avgPossession * (home.played - 1) + bluePoss) / home.played);
    away.avgPossession = Math.round((away.avgPossession * (away.played - 1) + redPoss) / away.played);

    const bluePassAcc = fixture.statsSummary.passAccuracy![0];
    const redPassAcc = fixture.statsSummary.passAccuracy![1];
    home.passCompletionPct = Math.round((home.passCompletionPct * (home.played - 1) + bluePassAcc) / home.played);
    away.passCompletionPct = Math.round((away.passCompletionPct * (away.played - 1) + redPassAcc) / away.played);

    // Elo rating update
    const [nextHomeElo, nextAwayElo] = updateElo(home.elo, away.elo, hg, ag);
    home.elo = nextHomeElo;
    away.elo = nextAwayElo;

    if (hg > ag) {
      home.won++;
      home.points += 3;
      away.lost++;
      home.form = (['W', ...home.form] as Array<'W' | 'D' | 'L'>).slice(0, 5);
      away.form = (['L', ...away.form] as Array<'W' | 'D' | 'L'>).slice(0, 5);
    } else if (hg < ag) {
      away.won++;
      away.points += 3;
      home.lost++;
      away.form = (['W', ...away.form] as Array<'W' | 'D' | 'L'>).slice(0, 5);
      home.form = (['L', ...home.form] as Array<'W' | 'D' | 'L'>).slice(0, 5);
    } else {
      home.drawn++;
      away.drawn++;
      home.points += 1;
      away.points += 1;
      home.form = (['D', ...home.form] as Array<'W' | 'D' | 'L'>).slice(0, 5);
      away.form = (['D', ...away.form] as Array<'W' | 'D' | 'L'>).slice(0, 5);
    }
  }

  public simulateNextRound(): LeagueState {
    const nextUnplayedRound = this.state.fixtures
      .filter((f) => !f.played)
      .sort((a, b) => a.round - b.round)[0]?.round;
    if (!nextUnplayedRound) return this.getState();

    for (const f of this.state.fixtures) {
      if (f.round === nextUnplayedRound && !f.played) {
        this.runFixtureSim(f);
      }
    }
    const remaining = this.state.fixtures.filter((f) => !f.played).map((f) => f.round);
    this.state.currentRound = remaining.length > 0 ? Math.min(...remaining) : this.state.totalRounds;
    this.state.lastUpdated = new Date().toISOString();
    this.saveToDisk();
    return this.getState();
  }

  public simulateFullSeason(): LeagueState {
    for (const f of this.state.fixtures) {
      if (!f.played) this.runFixtureSim(f);
    }
    this.state.currentRound = this.state.totalRounds;
    this.state.lastUpdated = new Date().toISOString();
    this.saveToDisk();
    return this.getState();
  }
}
