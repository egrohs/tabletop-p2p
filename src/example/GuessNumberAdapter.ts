import type { GameAdapter, PlayerInfo } from '../network-engine';

export interface GuessState { target: number; players: string[]; turn: number; winner?: string; }
export interface GuessAction { guess: number; }
export interface GuessView { turn: string; winner?: string; }
export interface GuessConfig { target: number; }

export class GuessNumberAdapter implements GameAdapter<GuessState, GuessAction, GuessView, GuessConfig> {
  createInitialState(players: PlayerInfo[], config: GuessConfig): GuessState {
    if (!Number.isInteger(config.target) || config.target < 1 || config.target > 10) throw new Error('Target must be 1–10');
    return { target: config.target, players: players.map(p => p.id), turn: 0 };
  }
  reduce(state: GuessState, playerId: string, action: GuessAction): GuessState {
    if (state.winner || state.players[state.turn] !== playerId) throw new Error('Not your turn');
    if (!Number.isInteger(action?.guess) || action.guess < 1 || action.guess > 10) throw new Error('Guess must be 1–10');
    return action.guess === state.target
      ? { ...state, winner: playerId }
      : { ...state, turn: (state.turn + 1) % state.players.length };
  }
  getPlayerView(state: GuessState): GuessView {
    return { turn: state.players[state.turn], winner: state.winner };
  }
  onPlayerLeave(state: GuessState, playerId: string): GuessState {
    const index = state.players.indexOf(playerId);
    if (index < 0) return state;
    const players = state.players.filter(id => id !== playerId);
    return { ...state, players, turn: (state.turn - (index < state.turn ? 1 : 0)) % players.length };
  }
  isGameOver(state: GuessState) {
    return state.winner ? { finished: true, winnerIds: [state.winner] } : { finished: false };
  }
}
