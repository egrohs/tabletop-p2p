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
      !Number.isInteger(mission.redWires) || mission.redWires < 0 || mission.redWires > 11 ||
      !Number.isInteger(mission.yellowWires ?? 0) || (mission.yellowWires ?? 0) < 0 ||
      (mission.yellowWires ?? 0) > 10 || (mission.yellowWires ?? 0) % 2 !== 0 ||
      !Number.isInteger(mission.mistakesAllowed) || mission.mistakesAllowed < 1 || mission.mistakesAllowed > 10) {
    throw new Error('Configuração de missão inválida');
  }
  const wires: Wire[] = [];
  for (let value = 1; value <= mission.values; value++) {
    for (let copy = 0; copy < mission.copiesPerValue; copy++) {
      wires.push({ id: crypto.randomUUID(), color: 'blue', value, cut: false, revealed: false });
    }
  }
  const redValues = Array.from({ length: 11 }, (_, i) => i + 1.5);
  for (let i = redValues.length - 1; i > 0; i--) {
    const j = randomBelow(i + 1);
    [redValues[i], redValues[j]] = [redValues[j], redValues[i]];
  }
  const redMarkers = redValues.slice(0, mission.redWires).sort((a, b) => a - b);
  for (const value of redMarkers) {
    wires.push({ id: crypto.randomUUID(), color: 'red', value, cut: false, revealed: false });
  }
  const yellowValues = Array.from({ length: 11 }, (_, i) => i + 1.1);
  for (let i = yellowValues.length - 1; i > 0; i--) {
    const j = randomBelow(i + 1);
    [yellowValues[i], yellowValues[j]] = [yellowValues[j], yellowValues[i]];
  }
  const yellowMarkers = yellowValues.slice(0, mission.yellowWires ?? 0).sort((a, b) => a - b);
  for (const value of yellowMarkers) {
    wires.push({ id: crypto.randomUUID(), color: 'yellow', value, cut: false, revealed: false });
  }
  for (let i = wires.length - 1; i > 0; i--) {
    const j = randomBelow(i + 1);
    [wires[i], wires[j]] = [wires[j], wires[i]];
  }
  const result = players.map(p => ({
    id: p.id, name: p.name, detectorAvailable: true,
    stand: { playerId: p.id, wires: [] as Wire[] },
  }));
  const slots = result.flatMap((player, index) =>
    Array.from({ length: players.length === 2 || (players.length === 3 && index === 0) ? 2 : 1 },
      (_, standIndex) => ({ player, standIndex })));
  wires.forEach((wire, i) => {
    const slot = slots[i % slots.length];
    wire.standIndex = slot.standIndex;
    slot.player.stand.wires.push(wire);
  });
  for (const player of result) {
    player.stand.wires.sort((a, b) => a.value - b.value || (a.standIndex ?? 0) - (b.standIndex ?? 0));
  }
  if (result.some(player => !player.stand.wires.some(wire => wire.color === 'blue'))) {
    throw new Error('Distribuição sem fio azul para pista inicial; tente novamente');
  }
  return {
    mission: { ...mission }, players: result, turn: 0, setupTurn: 0, redMarkers, yellowMarkers,
    mistakes: 0, sandbox: false, phase: 'playing', log: ['Escolham suas pistas iniciais.'],
  };
}
