import type { GameAdapter, GameResult, PlayerInfo } from '../../network-engine';
import { setupGame } from './setup';
import { reduceGame } from './rules';
import type { BombBustersAction, BombBustersState, BombBustersView, MissionConfig } from './types';

export class BombBustersAdapter implements GameAdapter<BombBustersState, BombBustersAction, BombBustersView, MissionConfig> {
  createInitialState(players: PlayerInfo[], config: MissionConfig): BombBustersState {
    return setupGame(players, config);
  }
  reduce(state: BombBustersState, playerId: string, action: BombBustersAction): BombBustersState {
    return reduceGame(state, playerId, action);
  }
  getPlayerView(state: BombBustersState, playerId: string): BombBustersView {
    if (!state.players.some(p => p.id === playerId)) throw new Error('Jogador não está na partida');
    return {
      mission: { ...state.mission }, localPlayerId: playerId, turnPlayerId: state.players[state.turn].id,
      mistakes: state.mistakes, sandbox: state.sandbox, phase: state.phase, reason: state.reason, log: [...state.log],
      setupPlayerId: state.setupTurn === undefined ? undefined : state.players[state.setupTurn].id,
      redMarkers: state.redMarkers ? [...state.redMarkers] : undefined,
      yellowMarkers: state.yellowMarkers ? [...state.yellowMarkers] : undefined,
      yellowProgress: { total: state.mission.yellowWires ?? 0, cut: state.players.flatMap(p => p.stand.wires).filter(w => w.color === 'yellow' && w.cut).length },
      pending: state.pending ? {
        kind: state.pending.kind, targetId: state.pending.targetId,
        ...(state.pending.targetId === playerId ? { candidates: [...state.pending.candidates] } : {}),
      } : undefined,
      players: state.players.map(player => ({
        id: player.id, name: player.name, detectorAvailable: player.detectorAvailable,
        wires: player.stand.wires.map(wire => ({
          id: wire.id, standIndex: wire.standIndex, cut: wire.cut, revealed: wire.revealed, clue: wire.clue, clueColor: wire.clueColor, cluePosition: wire.cluePosition, clueCount: wire.clueCount,
          excluded: wire.excluded ? [...wire.excluded] : undefined,
          ...(player.id === playerId || wire.cut || wire.revealed ? { color: wire.color, value: wire.value } : {}),
        })),
      })),
      progress: Array.from({ length: state.mission.values }, (_, i) => ({
        value: i + 1, total: state.mission.copiesPerValue,
        cut: state.players.flatMap(p => p.stand.wires).filter(w => w.color === 'blue' && w.value === i + 1 && w.cut).length,
      })),
    };
  }
  isGameOver(state: BombBustersState): GameResult {
    if (state.phase === 'playing') return { finished: false };
    return { finished: true, reason: state.reason, ...(state.phase === 'won' ? { winnerIds: state.players.map(p => p.id) } : {}) };
  }
  onPlayerLeave(state: BombBustersState, playerId: string): BombBustersState {
    return { ...state, phase: 'lost', reason: `Jogador ${playerId} desconectou.` };
  }
}
