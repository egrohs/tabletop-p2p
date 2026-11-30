export interface PlayerInfo {
  id: string;
  name: string;
  isHost: boolean;
  isReady: boolean;
  isMuted: boolean;
  isBot: boolean;
}

export interface GameResult {
  finished: boolean;
  winnerIds?: string[];
  reason?: string;
}

export interface GameAdapter<TState, TAction, TView, TConfig> {
  createInitialState(players: PlayerInfo[], config: TConfig): TState;
  reduce(state: TState, playerId: string, action: TAction): TState;
  getPlayerView(state: TState, playerId: string): TView;
  isGameOver(state: TState): GameResult;
  onPlayerLeave?(state: TState, playerId: string): TState;
}

export type Bot<TView, TAction> = (view: TView, playerId: string) =>
  TAction | null | Promise<TAction | null>;

export type RoomPhase = 'lobby' | 'playing' | 'finished';
export interface RoomStatus<TView> {
  localPlayerId: string;
  hostId: string;
  players: PlayerInfo[];
  phase: RoomPhase;
  tick: number;
  view?: TView;
  result?: GameResult;
}

export interface RoomEvents<TView> {
  status: RoomStatus<TView>;
  error: Error;
  remoteStream: { playerId: string; stream: MediaStream };
  speaking: { playerId: string; speaking: boolean };
}

export interface RoomSession<TAction, TView, TConfig> {
  readonly status: RoomStatus<TView>;
  on<K extends keyof RoomEvents<TView>>(event: K, listener: (value: RoomEvents<TView>[K]) => void): () => void;
  setReady(ready: boolean): Promise<void>;
  addBot(name: string): Promise<string>;
  removeBot(playerId: string): Promise<void>;
  startGame(config: TConfig): Promise<void>;
  dispatchAction(action: TAction): Promise<void>;
  enableVoice(): Promise<void>;
  disableVoice(): Promise<void>;
  toggleMute(): Promise<boolean>;
  setPeerVolume(playerId: string, volume: number): void;
  leave(): Promise<void>;
}
