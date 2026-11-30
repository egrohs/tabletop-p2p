import { describe, expect, it } from 'vitest';
import { BombBustersAdapter } from '../src/games/bomb-busters/adapter';
import { bombBustersBot } from '../src/games/bomb-busters/botAI';
import { reduceGame } from '../src/games/bomb-busters/rules';
import { setupGame } from '../src/games/bomb-busters/setup';
import { canSoloYellow } from '../src/games/bomb-busters/solo';
import type { BombBustersState, MissionConfig, Wire } from '../src/games/bomb-busters/types';
import type { PlayerInfo } from '../src/network-engine';

const mission: MissionConfig = { id: 'test', name: 'Teste', values: 2, copiesPerValue: 4, redWires: 1, mistakesAllowed: 2 };
const players: PlayerInfo[] = ['a', 'b', 'c'].map((id, i) => ({
  id, name: id, isHost: i === 0, isBot: false, isReady: true, isMuted: false,
}));
function wire(id: string, value: number, color: 'blue' | 'red' | 'yellow' = 'blue', clue?: number): Wire {
  return { id, value, color, cut: false, revealed: false, clue };
}
function fixture(): BombBustersState {
  return {
    mission: { ...mission }, turn: 0, mistakes: 0, sandbox: false, phase: 'playing', log: [],
    players: [
      { id: 'a', name: 'a', detectorAvailable: true, stand: { playerId: 'a', wires: [wire('a1', 1), wire('a2', 2)] } },
      { id: 'b', name: 'b', detectorAvailable: true, stand: { playerId: 'b', wires: [wire('b1', 1, 'blue', 1), wire('b2', 2), wire('br', 2, 'red')] } },
    ],
  };
}
const adapter = new BombBustersAdapter();

describe('original cooperative prototype', () => {
  it('creates independently ordered stands and collects initial clues in order', () => {
    const state = setupGame(players, mission);
    const wires = state.players.flatMap(p => p.stand.wires);
    expect(wires).toHaveLength(9);
    expect(wires.filter(w => w.color === 'red')).toHaveLength(1);
    for (const value of [1, 2]) expect(wires.filter(w => w.color === 'blue' && w.value === value)).toHaveLength(4);
    expect(new Set(state.players[0].stand.wires.map(w => w.standIndex))).toEqual(new Set([0, 1]));
    let prepared = state;
    for (const player of state.players) {
      for (const stand of new Set(player.stand.wires.map(w => w.standIndex))) {
        const values = player.stand.wires.filter(w => w.standIndex === stand).map(w => w.value);
        expect(values).toEqual([...values].sort((a, b) => a - b));
      }
      const selected = player.stand.wires.find(w => w.color === 'blue')!;
      prepared = reduceGame(prepared, player.id, { type: 'place-clue', wireId: selected.id });
    }
    expect(prepared.setupTurn).toBeUndefined();
    expect(prepared.players.every(p => p.stand.wires.filter(w => w.clue !== undefined).length === 1)).toBe(true);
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
    expect(failed.players[1].stand.wires[1].clue).toBe(2);
    const limit = reduceGame({ ...state, mistakes: 1 }, 'a', { type: 'double', ownWireId: 'a1', targetPlayerId: 'b', targetWireId: 'b2' });
    expect(limit.phase).toBe('lost');
    const red = reduceGame(state, 'a', { type: 'double', ownWireId: 'a1', targetPlayerId: 'b', targetWireId: 'br' });
    expect(red.phase).toBe('lost');
    expect(red.players[1].stand.wires[2].revealed).toBe(true);
    expect(red.log.at(-1)).toBe('a atingiu um fio vermelho de b. Um fio vermelho foi atingido.');
  });
  it('records a red-wire loss after a successful cut on the previous turn', () => {
    const state = fixture();
    state.players[0].stand.wires.push(wire('ar', 1.5, 'red'));
    const cut = reduceGame(state, 'a', { type: 'double', ownWireId: 'a1', targetPlayerId: 'b', targetWireId: 'b1' });
    expect(cut.phase).toBe('playing');
    const lost = reduceGame(cut, 'b', { type: 'double', ownWireId: 'b2', targetPlayerId: 'a', targetWireId: 'ar' });
    expect(lost.phase).toBe('lost');
    expect(lost.log).toEqual([
      'a cortou dois fios 1.',
      'b atingiu um fio vermelho de a. Um fio vermelho foi atingido.',
    ]);
  });
  it('continues after reaching the error limit when sandbox mode is enabled', () => {
    const state = fixture();
    const toggled = reduceGame(state, 'a', { type: 'toggle-sandbox', enabled: true });
    const afterMiss = reduceGame({ ...toggled, mistakes: 1 }, 'a', { type: 'double', ownWireId: 'a1', targetPlayerId: 'b', targetWireId: 'b2' });
    expect(afterMiss.mistakes).toBe(2);
    expect(afterMiss.phase).toBe('playing');
    expect(afterMiss.reason).toBeUndefined();
  });
  it('requires distinct detector targets and consumes the detector', () => {
    const state = fixture();
    expect(() => reduceGame(state, 'a', { type: 'detector', ownWireId: 'a1', targetPlayerId: 'b', targetWireIds: ['b1', 'b1'] })).toThrow();
    const next = reduceGame(state, 'a', { type: 'detector', ownWireId: 'a1', targetPlayerId: 'b', targetWireIds: ['b2', 'b1'] });
    expect(next.players[0].detectorAvailable).toBe(false);
    expect(next.players[1].stand.wires[0].cut).toBe(true);
  });
  it('only reveals red when no other wires remain and passes the turn', () => {
    const state = fixture();
    state.turn = 1;
    expect(() => reduceGame(state, 'b', { type: 'reveal-red' })).toThrow();
    state.players[1].stand.wires[0].cut = true;
    state.players[1].stand.wires[1].cut = true;
    const next = reduceGame(state, 'b', { type: 'reveal-red' });
    expect(next.players[1].stand.wires[2].revealed).toBe(true);
    expect(next.turn).toBe(0);
    expect(() => reduceGame(fixture(), 'a', { type: 'reveal-red' })).toThrow();
  });
  it('enforces solo ownership and permitted counts and requires red to be revealed', () => {
    const state = fixture();
    expect(() => reduceGame(state, 'a', { type: 'solo', value: 1 })).toThrow();
    state.players[1].stand.wires[0].cut = true;
    expect(() => reduceGame(state, 'a', { type: 'solo', value: 1 })).toThrow();
    state.players[0].stand.wires.push(wire('a3', 1));
    state.players[0].stand.wires[1].cut = true;
    state.players[1].stand.wires[1].cut = true;
    const next = reduceGame(state, 'a', { type: 'solo', value: 1 });
    expect(next.phase).toBe('playing');
    expect(next.turn).toBe(1);
    const end = reduceGame(next, 'b', { type: 'reveal-red' });
    expect(end.phase).toBe('won');
    expect(adapter.isGameOver(end).winnerIds).toEqual(['a', 'b']);
  });
  it('resolves a failed detector with one red without exploding and exposes one clue', () => {
    const state = fixture();
    const next = reduceGame(state, 'a', { type: 'detector', ownWireId: 'a1', targetPlayerId: 'b', targetWireIds: ['b2', 'br'] });
    expect(next.phase).toBe('playing');
    expect(next.mistakes).toBe(1);
    expect(next.players[1].stand.wires[1].clue).toBe(2);
    expect(next.players[1].stand.wires[2].revealed).toBe(false);
  });
  it('does not allow targeting an already revealed red wire', () => {
    const state = fixture();
    state.players[1].stand.wires[2].revealed = true;
    expect(() => reduceGame(state, 'a', { type: 'double', ownWireId: 'a1', targetPlayerId: 'b', targetWireId: 'br' })).toThrow('indisponível');
  });
  it('lets the target choose among two matching detector wires without exposing options to the actor', () => {
    const state = fixture();
    state.players[1].stand.wires[1].value = 1;
    const pending = reduceGame(state, 'a', { type: 'detector', ownWireId: 'a1', targetPlayerId: 'b', targetWireIds: ['b1', 'b2'] });
    expect(adapter.getPlayerView(pending, 'a').pending?.candidates).toBeUndefined();
    expect(() => reduceGame(pending, 'a', { type: 'detector-choice', wireId: 'b1' })).toThrow();
    const next = reduceGame(pending, 'b', { type: 'detector-choice', wireId: 'b2' });
    expect(next.players[1].stand.wires[1].cut).toBe(true);
    expect(next.players[1].stand.wires[0].cut).toBe(false);
  });
  it('lets the target choose which safe wire receives a clue after a detector miss', () => {
    const state = fixture();
    state.players[1].stand.wires.push(wire('b3', 2));
    const pending = reduceGame(state, 'a', { type: 'detector', ownWireId: 'a1', targetPlayerId: 'b', targetWireIds: ['b2', 'b3'] });
    expect(pending.mistakes).toBe(1);
    expect(pending.pending?.kind).toBe('detector-clue');
    const resolved = reduceGame(pending, 'b', { type: 'detector-choice', wireId: 'b3' });
    expect(resolved.players[1].stand.wires.find(w => w.id === 'b3')?.clue).toBe(2);
    expect(resolved.players[1].stand.wires.find(w => w.id === 'b2')?.clue).toBeUndefined();
  });
  it('handles yellow wires as equal for cuts, clues and victory', () => {
    const state = fixture();
    state.players[0].stand.wires.push(wire('ay', 1.1, 'yellow'));
    state.players[1].stand.wires.push(wire('by', 7.1, 'yellow'));
    const mismatch = reduceGame(state, 'a', { type: 'double', ownWireId: 'a1', targetPlayerId: 'b', targetWireId: 'by' });
    expect(mismatch.players[1].stand.wires.find(w => w.id === 'by')?.clueColor).toBe('yellow');
    const success = reduceGame(state, 'a', { type: 'double', ownWireId: 'ay', targetPlayerId: 'b', targetWireId: 'by' });
    expect(success.players[0].stand.wires.find(w => w.id === 'ay')?.cut).toBe(true);
    expect(success.players[1].stand.wires.find(w => w.id === 'by')?.cut).toBe(true);
  });
  it.each([2, 4, 6])('allows solo cuts with all %i remaining yellow wires in one hand, including in sandbox', count => {
    for (const sandbox of [false, true]) {
      const state = fixture();
      state.sandbox = sandbox;
      state.mission.yellowWires = count;
      state.players[0].stand.wires.push(...Array.from({ length: count }, (_, i) => wire(`ay${i}`, i + 1.1, 'yellow')));
      const before = structuredClone(state);
      expect(canSoloYellow(adapter.getPlayerView(state, 'a'), 'a')).toBe(true);
      const next = reduceGame(state, 'a', { type: 'solo', value: 'yellow' });
      expect(next.players[0].stand.wires.filter(w => w.color === 'yellow').every(w => w.cut)).toBe(true);
      expect(next.phase).toBe('playing');
      expect(state).toEqual(before);
    }
  });
  it('lets the bot solo its pair when the public total proves it holds all remaining yellows', async () => {
    const state = fixture();
    state.mission.yellowWires = 2;
    state.players[0].stand.wires.push(wire('ay1', 1.1, 'yellow'), wire('ay2', 4.1, 'yellow'));
    const action = await bombBustersBot(adapter.getPlayerView(state, 'a'), 'a');
    expect(action).toEqual({ type: 'solo', value: 'yellow' });
    const next = reduceGame(state, 'a', action!);
    expect(next.players[0].stand.wires.filter(w => w.color === 'yellow').every(w => w.cut)).toBe(true);
  });
  it('rejects a yellow solo when another player still holds yellow wires', async () => {
    const state = fixture();
    state.mission.yellowWires = 4;
    state.players[0].stand.wires.push(wire('ay1', 1.1, 'yellow'), wire('ay2', 4.1, 'yellow'));
    state.players[1].stand.wires.push(wire('by1', 2.1, 'yellow'), wire('by2', 5.1, 'yellow'));
    const view = adapter.getPlayerView(state, 'a');
    expect(canSoloYellow(view, 'a')).toBe(false);
    expect(await bombBustersBot(view, 'a')).toEqual({ type: 'double', ownWireId: 'a1', targetPlayerId: 'b', targetWireId: 'b1' });
    expect(() => reduceGame(state, 'a', { type: 'solo', value: 'yellow' })).toThrow('todos os fios amarelos restantes');
  });
  it('finishes with the last pair of yellows after other yellow wires have been cut', async () => {
    const state = fixture();
    state.mission.yellowWires = 4;
    state.players.forEach(p => p.stand.wires.forEach(w => { w.cut = true; }));
    state.players[0].stand.wires.push(wire('ay1', 1.1, 'yellow'), wire('ay2', 4.1, 'yellow'));
    state.players[1].stand.wires.push(
      { ...wire('by1', 2.1, 'yellow'), cut: true },
      { ...wire('by2', 5.1, 'yellow'), cut: true },
    );
    const view = adapter.getPlayerView(state, 'a');
    expect(canSoloYellow(view, 'a')).toBe(true);
    expect(await bombBustersBot(view, 'a')).toEqual({ type: 'solo', value: 'yellow' });
    expect(reduceGame(state, 'a', { type: 'solo', value: 'yellow' }).phase).toBe('won');
  });
  it('does not infer yellow solo eligibility without a public yellow total', async () => {
    const state = fixture();
    state.mission.yellowWires = 2;
    state.players[0].stand.wires.push(wire('ay1', 1.1, 'yellow'), wire('ay2', 4.1, 'yellow'));
    const view = adapter.getPlayerView(state, 'a');
    delete view.yellowProgress;
    expect(canSoloYellow(view, 'a')).toBe(false);
    expect(await bombBustersBot(view, 'a')).toEqual({ type: 'double', ownWireId: 'a1', targetPlayerId: 'b', targetWireId: 'b1' });
  });
  it('chooses unique colored markers and limits detector candidates to a single stand', () => {
    const state = setupGame(players, { ...mission, yellowWires: 2, redWires: 3 });
    expect(state.redMarkers).toHaveLength(3);
    expect(new Set(state.redMarkers).size).toBe(3);
    expect(state.yellowMarkers).toHaveLength(2);
    const f = fixture();
    f.players[1].stand.wires[0].standIndex = 0;
    f.players[1].stand.wires[1].standIndex = 1;
    expect(() => reduceGame(f, 'a', { type: 'detector', ownWireId: 'a1', targetPlayerId: 'b', targetWireIds: ['b1', 'b2'] })).toThrow('mesmo suporte');
  });
  it('provides a view-only bot that chooses a visible match', async () => {
    const action = await bombBustersBot(adapter.getPlayerView(fixture(), 'a'), 'a');
    expect(action).toEqual({ type: 'double', ownWireId: 'a1', targetPlayerId: 'b', targetWireId: 'b1' });
    expect(await bombBustersBot(adapter.getPlayerView(fixture(), 'b'), 'b')).toBeNull();
  });
});
