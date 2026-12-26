# AI Football League Architecture & Design

## 1. Overview
The AI Football League is a deterministic, cloud-hosted football league management and simulation workbench built on top of Football AI Lab 2D. Every match is executed by the 30 Hz physics engine (`SimulationEngine`) driven by independent centralized Team Agents (Scripted Tactical AI or PPO Neural Network policies) with zero external LLM API dependencies.

## 2. Core Components
- **League Manager (`server/leagueManager.ts`)**: Manages competition metadata, seasons, club registries, fixtures (Single & Double Round Robin), live standings, Elo power ratings, and match result processing.
- **Match Execution**: Leverages the shared deterministic simulation engine and recorded telemetry to ensure zero fabricated scores.
- **Power Rankings (Elo Model)**: Computes dynamic club strength ratings based on actual match results against opponents, accounting for goal margins and prior rating differentials.
- **Statistics Center**: Aggregates team-level and player-level telemetry across the season (goals, shots, possession, pass completion, clean sheets).
- **Season History**: Archives completed seasons immutably so users can inspect past champions and historical club performance.
- **Persistent Storage**: Serializes league state to `./data/league.json` and integrates with the local store (`server/store.ts`).
