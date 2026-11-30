import { describe, expect, it } from 'vitest';
import { BombBustersAdapter } from '../src/games/bomb-busters/adapter';
import { bombBustersBot } from '../src/games/bomb-busters/botAI';
import { reduceGame } from '../src/games/bomb-busters/rules';
import { setupGame } from '../src/games/bomb-busters/setup';
import type { BombBustersState, MissionConfig, Wire } from '../src/games/bomb-busters/types';
import type { PlayerInfo } from '../src/network-engine';

const mission: MissionConfig = { id: 'test', name: 'Teste', values: 2, copiesPerValue: 4, redWires: 1, mistakesAllowed: 2 };
const players: PlayerInfo[] = ['a', 'b', 'c'].map((id, i) => ({
  id, name: id, isHost: i === 0, isBot: false, isReady: true, isMuted: false,
}));
function wire(id: string, value: number, color: 'blue' | 'red' = 'blue', clue?: number): Wire {
  return { id, value, color, cut: false, revealed: false, clue };
}
function fixture(): BombBustersState {
  return {
    mission: { ...mission }, turn: 0, mistakes: 0, phase: 'playing', log: [],
    players: [
      { id: 'a', name: 'a', detectorAvailable: true, stand: { playerId: 'a', wires: [wire('a1', 1), wire('a2', 2)] } },
      { id: 'b', name: 'b', detectorAvailable: true, stand: { playerId: 'b', wires: [wire('b1', 1, 'blue', 1), wire('b2', 2), wire('br', 2, 'red')] } },
    ],
  };
}
const adapter = new BombBustersAdapter();

describe('original cooperative prototype', () => {
  it('creates ordered stands with the requested inventory and one public clue each', () => {
    const state = setupGame(players, mission);
    const wires = state.players.flatMap(p => p.stand.wires);
    expect(wires).toHaveLength(9);
    expect(wires.filter(w => w.color === 'red')).toHaveLength(1);
    for (const value of [1, 2]) expect(wires.filter(w => w.color === 'blue' && w.value === value)).toHaveLength(4);
    for (const player of state.players) {
      expect(player.stand.wires.filter(w => w.clue !== undefined)).toHaveLength(1);
      expect(player.stand.wires.map(w => w.value)).toEqual([...player.stand.wires.map(w => w.value)].sort((a, b) => a - b));
    }
    expect(() => setupGame(players, { ...mission, values: 0 })).toThrow();
  });
  it('filters hidden colors and values while exposing own wires and public clues', () => {
    const view = adapter.getPlayerView(fixture(), 'a');
    expect(view.players[0].wires[0]).toMatchObject({ value: 1, color: 'blue' });
    expect(view.players[1].wires[0]).toMatchObject({ clue: 1 });
    expect(view.players[1].wires[1]).not.toHaveProperty('value');
    expect(view.players[1].wires[2]).not.toHaveProperty('color');
    expect(() => adapter.getPlayerView(fixture(), 'unknown')).toThrow();
  });
  it('validates turns and cuts matching wires without mutating its input', () => {
    const state = fixture();
    const action = { type: 'double' as const, ownWireId: 'a1', targetPlayerId: 'b', targetWireId: 'b1' };
    expect(() => reduceGame(state, 'b', action)).toThrow('turno');
    const next = reduceGame(state, 'a', action);
    expect(next.players[0].stand.wires[0].cut).toBe(true);
    expect(next.players[1].stand.wires[0].cut).toBe(true);
    expect(state.players[0].stand.wires[0].cut).toBe(false);
    expect(next.turn).toBe(1);
  });
  it('records failed guesses, ends on the error limit, and detonates red wires', () => {
    const state = fixture();
    const failed = reduceGame(state, 'a', { type: 'double', ownWireId: 'a1', targetPlayerId: 'b', targetWireId: 'b2' });
    expect(failed.mistakes).toBe(1);
    expect(failed.players[1].stand.wires[1].excluded).toEqual([1]);
    const limit = reduceGame({ ...state, mistakes: 1 }, 'a', { type: 'double', ownWireId: 'a1', targetPlayerId: 'b', targetWireId: 'b2' });
    expect(limit.phase).toBe('lost');
    const red = reduceGame(state, 'a', { type: 'double', ownWireId: 'a1', targetPlayerId: 'b', targetWireId: 'br' });
    expect(red.phase).toBe('lost');
    expect(red.players[1].stand.wires[2].revealed).toBe(true);
  });
  it('requires distinct detector targets and consumes the detector', () => {
    const state = fixture();
    expect(() => reduceGame(state, 'a', { type: 'detector', ownWireId: 'a1', targetPlayerId: 'b', targetWireIds: ['b1', 'b1'] })).toThrow();
    const next = reduceGame(state, 'a', { type: 'detector', ownWireId: 'a1', targetPlayerId: 'b', targetWireIds: ['b2', 'b1'] });
    expect(next.players[0].detectorAvailable).toBe(false);
    expect(next.players[1].stand.wires[0].cut).toBe(true);
  });
  it('reveals only the acting player’s red wires and passes the turn', () => {
    const state = fixture();
    state.turn = 1;
    const next = reduceGame(state, 'b', { type: 'reveal-red' });
    expect(next.players[1].stand.wires[2].revealed).toBe(true);
    expect(next.players[1].stand.wires[1].revealed).toBe(false);
    expect(next.turn).toBe(0);
    expect(() => reduceGame(fixture(), 'a', { type: 'reveal-red' })).toThrow();
  });
  it('enforces solo ownership and finishes once every blue wire is cut', () => {
    const state = fixture();
    expect(() => reduceGame(state, 'a', { type: 'solo', value: 1 })).toThrow();
    state.players[1].stand.wires[0].cut = true;
    state.players[1].stand.wires[1].cut = true;
    const next = reduceGame(state, 'a', { type: 'solo', value: 1 });
    const end = reduceGame(next, 'a', { type: 'solo', value: 2 });
    expect(end.phase).toBe('won');
    expect(adapter.isGameOver(end).winnerIds).toEqual(['a', 'b']);
  });
  it('provides a view-only bot that chooses a visible match', async () => {
    const action = await bombBustersBot(adapter.getPlayerView(fixture(), 'a'), 'a');
    expect(action).toEqual({ type: 'double', ownWireId: 'a1', targetPlayerId: 'b', targetWireId: 'b1' });
    expect(await bombBustersBot(adapter.getPlayerView(fixture(), 'b'), 'b')).toBeNull();
  });
});
