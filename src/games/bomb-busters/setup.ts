import type { PlayerInfo } from '../../network-engine';
import type { BombBustersState, MissionConfig, Wire } from './types';

function randomBelow(max: number): number {
  const limit = Math.floor(0x100000000 / max) * max;
  const bytes = new Uint32Array(1);
  do { crypto.getRandomValues(bytes); } while (bytes[0] >= limit);
  return bytes[0] % max;
}

export function setupGame(players: PlayerInfo[], mission: MissionConfig): BombBustersState {
  if (players.length < 2 || players.length > 5 || new Set(players.map(p => p.id)).size !== players.length) {
    throw new Error('A partida precisa de 2 a 5 jogadores distintos');
  }
  if (!Number.isInteger(mission.values) || mission.values < 1 || mission.values > 12 ||
      !Number.isInteger(mission.copiesPerValue) || mission.copiesPerValue < 2 || mission.copiesPerValue > 8 ||
      !Number.isInteger(mission.redWires) || mission.redWires < 0 || mission.redWires > 10 ||
      !Number.isInteger(mission.mistakesAllowed) || mission.mistakesAllowed < 1 || mission.mistakesAllowed > 10) {
    throw new Error('Configuração de missão inválida');
  }
  const wires: Wire[] = [];
  for (let value = 1; value <= mission.values; value++) {
    for (let copy = 0; copy < mission.copiesPerValue; copy++) {
      wires.push({ id: crypto.randomUUID(), color: 'blue', value, cut: false, revealed: false });
    }
  }
  for (let i = 0; i < mission.redWires; i++) {
    wires.push({ id: crypto.randomUUID(), color: 'red', value: randomBelow(mission.values) + 1, cut: false, revealed: false });
  }
  for (let i = wires.length - 1; i > 0; i--) {
    const j = randomBelow(i + 1);
    [wires[i], wires[j]] = [wires[j], wires[i]];
  }
  const result = players.map(p => ({
    id: p.id, name: p.name, detectorAvailable: true,
    stand: { playerId: p.id, wires: [] as Wire[] },
  }));
  wires.forEach((wire, i) => result[i % players.length].stand.wires.push(wire));
  for (const player of result) {
    player.stand.wires.sort((a, b) => a.value - b.value || a.color.localeCompare(b.color));
    const clue = player.stand.wires.find(wire => wire.color === 'blue');
    if (clue) {
      clue.clue = clue.value;
      const matching = player.stand.wires.filter(wire => wire.color === 'blue' && wire.value === clue.value);
      clue.cluePosition = matching.indexOf(clue) + 1;
      clue.clueCount = matching.length;
    }
  }
  const turn = result.findIndex(player => player.stand.wires.some(wire => wire.color === 'blue'));
  return { mission: { ...mission }, players: result, turn, mistakes: 0, phase: 'playing', log: ['A operação começou.'] };
}
