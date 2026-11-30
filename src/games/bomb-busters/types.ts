export type WireColor = 'blue' | 'red';
export interface Wire {
  id: string;
  color: WireColor;
  value: number;
  cut: boolean;
  revealed: boolean;
  clue?: number;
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
  mistakesAllowed: number;
}
export interface BombBustersState {
  mission: MissionConfig;
  players: PlayerState[];
  turn: number;
  mistakes: number;
  phase: 'playing' | 'won' | 'lost';
  reason?: string;
  log: string[];
}
export type BombBustersAction =
  | { type: 'double'; ownWireId: string; targetPlayerId: string; targetWireId: string }
  | { type: 'detector'; ownWireId: string; targetPlayerId: string; targetWireIds: [string, string] }
  | { type: 'solo'; value: number }
  | { type: 'reveal-red' };
export interface WireView {
  id: string;
  cut: boolean;
  color?: WireColor;
  value?: number;
  clue?: number;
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
  phase: BombBustersState['phase'];
  reason?: string;
  log: string[];
  progress: { value: number; cut: number; total: number }[];
}
