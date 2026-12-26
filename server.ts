import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { LeagueManager } from './server/leagueManager';
import { MatchManager } from './server/matchManager';
import { ExperimentRecord, LocalStore, ModelStatus } from './server/store';
import { DEFAULT_TRAINING_CONFIG, ParallelPPOTrainer, runDeterministicEvaluation } from './server/trainer';
import { SimulationEngine } from './src/sim/engine';
import { TACTICAL_PRESET_LIST } from './src/sim/tactics';
import { GameMode, SavedReplay } from './src/sim/types';

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT ?? 3000);
  app.use(express.json({ limit: '20mb' }));

  const store = new LocalStore();

  // Seed one authentic scripted baseline replay on first run so Match Replay & Analysis work immediately
  if (store.listReplays().length === 0) {
    const demoEngine = new SimulationEngine(
      {
        mode: '5v5',
        seed: 1024,
        durationSeconds: 90,
        blueFormation: '1-2-1-1',
        redFormation: '1-2-1-1',
        blueController: 'scripted',
        redController: 'scripted',
        blueTacticalPreset: 'balanced',
        redTacticalPreset: 'balanced',
      },
      { recordReplay: true, replaySampleHz: 10 },
    );
    demoEngine.start();
    let safety = 0;
    while (demoEngine.state !== 'FULL_TIME' && safety < 4500) {
      demoEngine.step();
      safety++;
    }
    store.saveReplay(demoEngine.buildSavedReplay('baseline-5v5-seed1024'));
  }

  // SSE client sets
  const matchClients = new Set<express.Response>();
  const trainingClients = new Set<express.Response>();

  const sendSse = (clients: Set<express.Response>, payload: unknown) => {
    const data = `data: ${JSON.stringify(payload)}\n\n`;
    for (const res of clients) {
      try {
        res.write(data);
      } catch {
        clients.delete(res);
      }
    }
  };

  const matchManager = new MatchManager(store, (snap) => {
    if (matchClients.size > 0) sendSse(matchClients, snap);
  });

  const trainer = new ParallelPPOTrainer(store, (snap) => {
    if (trainingClients.size > 0) sendSse(trainingClients, snap);
  });

  const leagueManager = new LeagueManager(store, '11v11');

  // ---- Health & Lab Summary ----
  app.get('/api/summary', (_req, res) => {
    res.json({
      offline: true,
      externalAiRequired: false,
      match: matchManager.getSnapshot(),
      training: trainer.getSnapshot(),
      models: store.listModels(),
      replays: store.listReplays(),
      trainingRuns: store.listTrainingRuns(),
      experiments: store.listExperiments(),
      settings: store.getSettings(),
      storage: store.getStorageSummary(),
    });
  });

  // ---- Tactics Presets ----
  app.get('/api/tactics/presets', (_req, res) => {
    res.json(TACTICAL_PRESET_LIST);
  });

  // ---- Live Match Endpoints ----
  app.get('/api/match/state', (_req, res) => {
    res.json(matchManager.getSnapshot());
  });

  app.get('/api/match/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    matchClients.add(res);
    res.write(`data: ${JSON.stringify(matchManager.getSnapshot())}\n\n`);
    req.on('close', () => {
      matchClients.delete(res);
    });
  });

  app.post('/api/match/configure', (req, res) => {
    try {
      res.json(matchManager.configure(req.body ?? {}));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/match/tactics', (req, res) => {
    const team = req.body?.team === 'red' ? 'red' : 'blue';
    res.json(matchManager.setTeamTactics(team, req.body?.presetId, req.body?.modifiers));
  });

  app.post('/api/match/formation', (req, res) => {
    const team = req.body?.team === 'red' ? 'red' : 'blue';
    if (!req.body?.formation) {
      res.status(400).json({ error: 'Missing formation' });
      return;
    }
    res.json(matchManager.updateFormationLive(team, req.body.formation));
  });

  app.post('/api/match/rules', (req, res) => {
    res.json(matchManager.updateRules(req.body ?? {}));
  });

  app.post('/api/match/substitute', (req, res) => {
    const team = req.body?.team === 'red' ? 'red' : 'blue';
    const playerId = typeof req.body?.playerId === 'string' ? req.body.playerId : undefined;
    res.json(matchManager.substitutePlayer(team, playerId));
  });

  app.post('/api/match/start', (_req, res) => res.json(matchManager.start()));
  app.post('/api/match/pause', (_req, res) => res.json(matchManager.pause()));
  app.post('/api/match/stop', (_req, res) => res.json(matchManager.stop()));
  app.post('/api/match/reset', (req, res) => res.json(matchManager.reset(req.body?.seed)));
  app.post('/api/match/speed', (req, res) => {
    const mult = Number(req.body?.multiplier ?? 1);
    res.json(matchManager.setSpeed(Number.isFinite(mult) ? mult : 1));
  });
  app.post('/api/match/save-replay', (req, res) => {
    const summary = matchManager.saveCurrentReplay(req.body?.id);
    res.json(summary);
  });
  app.get('/api/match/replay-live', (_req, res) => {
    res.json(matchManager.getLiveReplay());
  });

  // ---- AI Football League (Demo) Endpoints ----
  app.get('/api/league/state', (_req, res) => {
    res.json(leagueManager.getState());
  });

  app.post('/api/league/simulate-round', (_req, res) => {
    res.json(leagueManager.simulateNextRound());
  });

  app.post('/api/league/simulate-season', (_req, res) => {
    res.json(leagueManager.simulateFullSeason());
  });

  app.post('/api/league/reset', (req, res) => {
    const mode = req.body?.mode === '5v5' || req.body?.mode === '7v7' || req.body?.mode === '11v11' ? req.body.mode : undefined;
    const format = req.body?.format === 'single' || req.body?.format === 'double' ? req.body.format : undefined;
    res.json(leagueManager.reset(mode, format));
  });

  app.post('/api/league/config', (req, res) => {
    res.json(leagueManager.updateConfig(req.body ?? {}));
  });

  app.post('/api/league/clubs', (req, res) => {
    try {
      res.json(leagueManager.addClub(req.body ?? {}));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.patch('/api/league/clubs/:id', (req, res) => {
    try {
      const updated = leagueManager.updateClub(req.params.id, req.body ?? {});
      if (!updated) {
        res.status(404).json({ error: 'Club not found' });
        return;
      }
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete('/api/league/clubs/:id', (req, res) => {
    try {
      const updated = leagueManager.deleteClub(req.params.id);
      if (!updated) {
        res.status(404).json({ error: 'Club not found' });
        return;
      }
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ---- Tactical Analysis Endpoints ----
  app.get('/api/analysis/live', (_req, res) => {
    res.json(matchManager.getLiveAnalysis());
  });

  app.get('/api/analysis/replay/:id', (req, res) => {
    const replay = store.getReplay(req.params.id);
    if (!replay) {
      res.status(404).json({ error: 'Replay not found' });
      return;
    }
    res.json({
      id: replay.id,
      mode: replay.mode,
      seed: replay.seed,
      durationSeconds: replay.durationSeconds,
      pitch: replay.pitch,
      finalScore: replay.finalScore,
      stats: replay.stats,
      blueTacticalPreset: replay.blueTacticalPreset,
      redTacticalPreset: replay.redTacticalPreset,
      frames: replay.frames,
      passRecords: replay.passRecords ?? [],
      shotRecords: replay.shotRecords ?? [],
      decisionLogs: replay.decisionLogs ?? [],
      events: replay.events ?? [],
      momentumSeries: replay.momentumSeries ?? [],
    });
  });

  // ---- Training Lab Endpoints ----
  app.get('/api/training/state', (_req, res) => {
    res.json(trainer.getSnapshot());
  });

  app.get('/api/training/runs', (_req, res) => {
    res.json(store.listTrainingRuns());
  });

  app.get('/api/training/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    trainingClients.add(res);
    res.write(`data: ${JSON.stringify(trainer.getSnapshot())}\n\n`);
    req.on('close', () => {
      trainingClients.delete(res);
    });
  });

  app.post('/api/training/start', async (req, res) => {
    try {
      const snap = await trainer.start(req.body ?? {});
      res.json(snap);
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/training/pause', (_req, res) => res.json(trainer.pause()));
  app.post('/api/training/resume', (_req, res) => res.json(trainer.resume()));
  app.post('/api/training/stop', async (_req, res) => res.json(await trainer.stop()));
  app.post('/api/training/save-checkpoint', (req, res) => {
    const id = trainer.saveCheckpointNow(req.body?.name);
    if (!id) {
      res.status(400).json({ error: 'No active policy model available to save.' });
      return;
    }
    res.json({ id, model: store.getModel(id) });
  });

  // ---- ModelStore Endpoints ----
  app.get('/api/models', (_req, res) => {
    res.json(store.listModels());
  });

  app.get('/api/models/:id/export', (req, res) => {
    const record = store.getModel(req.params.id);
    if (!record) {
      res.status(404).json({ error: 'Model not found' });
      return;
    }
    const weights = record.isBaseline ? null : store.getModelWeights(req.params.id);
    res.setHeader('Content-Disposition', `attachment; filename="${record.id}.json"`);
    res.json({ metadata: record, weights });
  });

  app.patch('/api/models/:id', (req, res) => {
    const allowedStatuses: ModelStatus[] = ['trained', 'evaluated', 'candidate', 'champion', 'archived'];
    const status = allowedStatuses.includes(req.body?.status) ? (req.body.status as ModelStatus) : undefined;
    const updated = store.updateModelMeta(req.params.id, {
      displayLabel: typeof req.body?.displayLabel === 'string' ? req.body.displayLabel : undefined,
      status,
    });
    if (!updated) {
      res.status(404).json({ error: 'Model not found' });
      return;
    }
    res.json(updated);
  });

  app.post('/api/models/:id/promote', (req, res) => {
    const updated = store.promoteChampion(req.params.id);
    if (!updated) {
      res.status(400).json({ error: 'Cannot promote baseline or unknown model.' });
      return;
    }
    res.json({ champion: updated, models: store.listModels() });
  });

  app.post('/api/models/import', (req, res) => {
    try {
      const weights = req.body?.weights;
      if (
        !weights ||
        typeof weights !== 'object' ||
        typeof weights.obsDim !== 'number' ||
        typeof weights.hiddenDim !== 'number' ||
        typeof weights.actionDim !== 'number' ||
        !Array.isArray(weights.w1) ||
        !Array.isArray(weights.wMu)
      ) {
        res.status(400).json({ error: 'Invalid model checkpoint JSON: missing PPO weights payload.' });
        return;
      }
      const record = store.importModel(req.body?.metadata ?? {}, weights);
      res.json(record);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/models/:id/evaluate', (req, res) => {
    const record = store.getModel(req.params.id);
    if (!record) {
      res.status(404).json({ error: 'Model not found' });
      return;
    }
    const matches = Math.max(2, Math.min(20, Number(req.body?.matches ?? 6)));
    const seed = Number(req.body?.seed ?? 3001);
    const mode: GameMode = (req.body?.mode as GameMode) ?? record.mode;
    const weights = record.isBaseline ? null : store.getModelWeights(record.id);

    let oppName = 'Scripted Tactical Baseline';
    let oppWeights = null;
    if (req.body?.opponent === 'champion') {
      const champ = store.getChampionModel(mode);
      if (champ && champ.id !== record.id) {
        oppWeights = store.getModelWeights(champ.id);
        if (oppWeights) oppName = `Champion: ${champ.displayLabel ?? champ.name}`;
      }
    }

    const evalRes = runDeterministicEvaluation(weights, mode, matches, seed, oppName, oppWeights);
    const updated = store.recordEvaluation(record.id, evalRes);
    res.json({ model: updated, evaluation: evalRes });
  });

  app.delete('/api/models/:id', (req, res) => {
    const ok = store.deleteModel(req.params.id);
    if (!ok) {
      res.status(400).json({ error: 'Cannot delete baseline or unknown model.' });
      return;
    }
    res.json({ ok: true });
  });

  // ---- Experiment Center Endpoints ----
  app.get('/api/experiments', (_req, res) => {
    res.json(store.listExperiments());
  });

  app.post('/api/experiments', (req, res) => {
    const now = new Date().toISOString();
    const rawCfg = req.body?.config ?? {};
    const exp: ExperimentRecord = {
      id: `exp-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      name: String(req.body?.name ?? `Experiment ${store.listExperiments().length + 1}`).trim().slice(0, 80),
      description: String(req.body?.description ?? '').slice(0, 300),
      createdAt: now,
      updatedAt: now,
      status: 'draft',
      config: {
        mode: rawCfg.mode === '7v7' || rawCfg.mode === '11v11' ? rawCfg.mode : '5v5',
        numWorkers: [1, 2, 4, 6].includes(Number(rawCfg.numWorkers)) ? (Number(rawCfg.numWorkers) as 1 | 2 | 4 | 6) : DEFAULT_TRAINING_CONFIG.numWorkers,
        totalTimesteps: Math.max(128, Math.min(200000, Number(rawCfg.totalTimesteps ?? DEFAULT_TRAINING_CONFIG.totalTimesteps))),
        stepsPerRollout: Math.max(16, Math.min(512, Number(rawCfg.stepsPerRollout ?? DEFAULT_TRAINING_CONFIG.stepsPerRollout))),
        minibatchSize: Math.max(8, Math.min(256, Number(rawCfg.minibatchSize ?? DEFAULT_TRAINING_CONFIG.minibatchSize))),
        ppoEpochs: Math.max(1, Math.min(12, Number(rawCfg.ppoEpochs ?? DEFAULT_TRAINING_CONFIG.ppoEpochs))),
        learningRate: Number(rawCfg.learningRate ?? DEFAULT_TRAINING_CONFIG.learningRate),
        gamma: Number(rawCfg.gamma ?? DEFAULT_TRAINING_CONFIG.gamma),
        gaeLambda: Number(rawCfg.gaeLambda ?? DEFAULT_TRAINING_CONFIG.gaeLambda),
        clipRange: Number(rawCfg.clipRange ?? DEFAULT_TRAINING_CONFIG.clipRange),
        entropyCoef: Number(rawCfg.entropyCoef ?? DEFAULT_TRAINING_CONFIG.entropyCoef),
        evalFrequencyRollouts: Math.max(1, Math.min(50, Number(rawCfg.evalFrequencyRollouts ?? DEFAULT_TRAINING_CONFIG.evalFrequencyRollouts))),
        evalMatches: Math.max(2, Math.min(20, Number(rawCfg.evalMatches ?? DEFAULT_TRAINING_CONFIG.evalMatches))),
        checkpointFrequencyRollouts: Math.max(1, Math.min(50, Number(rawCfg.checkpointFrequencyRollouts ?? DEFAULT_TRAINING_CONFIG.checkpointFrequencyRollouts))),
        baseSeed: Math.round(Number(rawCfg.baseSeed ?? DEFAULT_TRAINING_CONFIG.baseSeed)),
        opponentMode: rawCfg.opponentMode === 'self-play' ? 'self-play' : 'scripted',
        stage: Math.max(1, Math.min(6, Math.round(Number(rawCfg.stage ?? DEFAULT_TRAINING_CONFIG.stage)))) as 1 | 2 | 3 | 4 | 5 | 6,
      },
      modelId: null,
      runId: null,
      evalMetrics: null,
      runSummary: null,
      notes: String(req.body?.notes ?? '').slice(0, 500),
    };
    res.json(store.saveExperiment(exp));
  });

  app.post('/api/experiments/:id/duplicate', (req, res) => {
    const copy = store.duplicateExperiment(req.params.id);
    if (!copy) {
      res.status(404).json({ error: 'Experiment not found' });
      return;
    }
    res.json(copy);
  });

  app.post('/api/experiments/:id/start', async (req, res) => {
    const exp = store.getExperiment(req.params.id);
    if (!exp) {
      res.status(404).json({ error: 'Experiment not found' });
      return;
    }
    try {
      store.saveExperiment({ ...exp, status: 'running' });
      const snap = await trainer.start({ ...exp.config, experimentId: exp.id });
      res.json({ experiment: store.getExperiment(exp.id), training: snap });
    } catch (err) {
      store.saveExperiment({ ...exp, status: 'failed' });
      res.status(409).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/experiments/:id/stop', async (req, res) => {
    const exp = store.getExperiment(req.params.id);
    if (exp && exp.status === 'running') {
      store.saveExperiment({ ...exp, status: 'draft' });
    }
    const snap = await trainer.stop();
    res.json({ experiment: exp ? store.getExperiment(exp.id) : null, training: snap });
  });

  app.get('/api/experiments/:id/export', (req, res) => {
    const exp = store.getExperiment(req.params.id);
    if (!exp) {
      res.status(404).json({ error: 'Experiment not found' });
      return;
    }
    res.setHeader('Content-Disposition', `attachment; filename="${exp.id}.json"`);
    res.json(exp);
  });

  app.delete('/api/experiments/:id', (req, res) => {
    const ok = store.deleteExperiment(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Experiment not found' });
      return;
    }
    res.json({ ok: true });
  });

  // ---- Match Replay Endpoints ----
  app.get('/api/replays', (_req, res) => {
    res.json(store.listReplays());
  });

  app.get('/api/replays/:id', (req, res) => {
    const replay = store.getReplay(req.params.id);
    if (!replay) {
      res.status(404).json({ error: 'Replay not found' });
      return;
    }
    res.json(replay);
  });

  app.get('/api/replays/:id/export', (req, res) => {
    const replay = store.getReplay(req.params.id);
    if (!replay) {
      res.status(404).json({ error: 'Replay not found' });
      return;
    }
    res.setHeader('Content-Disposition', `attachment; filename="${replay.id}.json"`);
    res.json(replay);
  });

  app.post('/api/replays/import', (req, res) => {
    const body = req.body as Partial<SavedReplay>;
    if (!body || !Array.isArray(body.frames) || !body.pitch) {
      res.status(400).json({ error: 'Invalid replay JSON: missing frames or pitch metadata.' });
      return;
    }
    const id = typeof body.id === 'string' && body.id.trim()
      ? `${body.id.replace(/[^a-zA-Z0-9_-]/g, '')}-imp-${Date.now().toString().slice(-4)}`
      : `replay-imp-${Date.now()}`;
    const saved = store.saveReplay({
      ...(body as SavedReplay),
      id,
      createdAt: body.createdAt ?? new Date().toISOString(),
    });
    res.json(saved);
  });

  app.delete('/api/replays/:id', (req, res) => {
    const ok = store.deleteReplay(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Replay not found' });
      return;
    }
    res.json({ ok: true });
  });

  // ---- Settings & Storage Endpoints ----
  app.get('/api/settings', (_req, res) => {
    res.json(store.getSettings());
  });

  app.put('/api/settings', (req, res) => {
    res.json(store.saveSettings(req.body ?? {}));
  });

  app.get('/api/settings/storage', (_req, res) => {
    res.json(store.getStorageSummary());
  });

  // ---- Saved Option Preset Bundles ----
  app.get('/api/presets', (_req, res) => {
    res.json(store.listOptionPresets());
  });

  app.post('/api/presets', (req, res) => {
    const body = req.body ?? {};
    if (!body.name || typeof body.name !== 'string') {
      res.status(400).json({ error: 'Preset name is required' });
      return;
    }
    const saved = store.saveOptionPreset({
      id: typeof body.id === 'string' ? body.id : undefined,
      name: body.name,
      mode: body.mode === '7v7' || body.mode === '11v11' ? body.mode : '5v5',
      durationSeconds: Number.isFinite(Number(body.durationSeconds)) ? Number(body.durationSeconds) : 180,
      seed: Number.isFinite(Number(body.seed)) ? Number(body.seed) : undefined,
      blueFormation: body.blueFormation ?? '1-2-1-1',
      redFormation: body.redFormation ?? '1-2-1-1',
      blueTacticalPreset: typeof body.blueTacticalPreset === 'string' ? body.blueTacticalPreset : 'balanced',
      redTacticalPreset: typeof body.redTacticalPreset === 'string' ? body.redTacticalPreset : 'balanced',
      blueModifiers: body.blueModifiers && typeof body.blueModifiers === 'object' ? body.blueModifiers : undefined,
      redModifiers: body.redModifiers && typeof body.redModifiers === 'object' ? body.redModifiers : undefined,
      rules: body.rules && typeof body.rules === 'object' ? body.rules : {},
      overlays: body.overlays && typeof body.overlays === 'object' ? body.overlays : {},
      roleNotation: body.roleNotation && typeof body.roleNotation === 'object' ? body.roleNotation : undefined,
      language: body.language === 'vi' || body.language === 'en' ? body.language : undefined,
    });
    res.json(saved);
  });

  app.delete('/api/presets/:id', (req, res) => {
    const ok = store.deleteOptionPreset(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Preset not found or built-in' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/settings/backup', (_req, res) => {
    res.setHeader('Content-Disposition', 'attachment; filename="football-ai-lab-backup.json"');
    res.json({
      exportedAt: new Date().toISOString(),
      version: '3.0',
      settings: store.getSettings(),
      optionPresets: store.listOptionPresets(),
      models: store.listModels(),
      trainingRuns: store.listTrainingRuns(),
      experiments: store.listExperiments(),
      replays: store.listReplays(),
      storage: store.getStorageSummary(),
    });
  });

  // ---- Vite Dev Middleware / Static Production Assets ----
  const distPath = path.resolve(process.cwd(), 'dist');
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Football AI Lab 2D running locally at http://localhost:${PORT}`);
  });

  const gracefulShutdown = async () => {
    matchManager.dispose();
    await trainer.stop();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', () => void gracefulShutdown());
  process.on('SIGTERM', () => void gracefulShutdown());
}

void startServer();
