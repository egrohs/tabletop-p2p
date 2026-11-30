export type WireColor = 'blue' | 'red' | 'yellow';
export interface Wire {
  id: string;
  standIndex?: number;
  color: WireColor;
  value: number;
  cut: boolean;
  revealed: boolean;
  clue?: number;
  clueColor?: 'yellow';
  cluePosition?: number;
  clueCount?: number;
  excluded?: number[];
}
export interface Stand { playerId: string; wires: Wire[]; }
export interface PlayerState { id: string; name: string; stand: Stand; detectorAvailable: boolean; }
export interface MissionConfig {
  id: string;
  name: string;
  values: number;
  copiesPerValue: number;
  redWires: number;
  yellowWires?: number;
  mistakesAllowed: number;
}
export interface BombBustersState {
  mission: MissionConfig;
  players: PlayerState[];
  turn: number;
  mistakes: number;
  sandbox: boolean;
  phase: 'playing' | 'won' | 'lost';
  reason?: string;
  log: string[];
  setupTurn?: number;
  redMarkers?: number[];
  yellowMarkers?: number[];
  pending?: { kind: 'detector-match' | 'detector-clue'; actorId: string; targetId: string; ownWireId: string; candidates: string[] };
}
export type BombBustersAction =
  | { type: 'double'; ownWireId: string; targetPlayerId: string; targetWireId: string }
  | { type: 'detector'; ownWireId: string; targetPlayerId: string; targetWireIds: [string, string] }
  | { type: 'solo'; value: number | 'yellow' }
  | { type: 'detector-choice'; wireId: string }
  | { type: 'place-clue'; wireId: string }
  | { type: 'reveal-red' }
  | { type: 'toggle-sandbox'; enabled: boolean };
export interface WireView {
  id: string;
  standIndex?: number;
  cut: boolean;
  revealed?: boolean;
  color?: WireColor;
  value?: number;
  clue?: number;
  clueColor?: 'yellow';
  cluePosition?: number;
  clueCount?: number;
  excluded?: number[];
}
export interface PlayerView {
  id: string;
  name: string;
  wires: WireView[];
  detectorAvailable: boolean;
}
export interface BombBustersView {
  mission: MissionConfig;
  players: PlayerView[];
  localPlayerId: string;
  turnPlayerId: string;
  mistakes: number;
  sandbox: boolean;
  phase: BombBustersState['phase'];
  reason?: string;
  log: string[];
  setupPlayerId?: string;
  redMarkers?: number[];
  yellowMarkers?: number[];
  yellowProgress?: { cut: number; total: number };
  pending?: { kind: 'detector-match' | 'detector-clue'; targetId: string; candidates?: string[] };
  progress: { value: number; cut: number; total: number }[];
}
