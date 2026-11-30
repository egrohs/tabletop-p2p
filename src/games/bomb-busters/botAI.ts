import type { Bot } from '../../network-engine';
import type { BombBustersAction, BombBustersView, PlayerView, WireView } from './types';

function possible(wires: WireView[], index: number, value: number): boolean {
  const wire = wires[index];
  if (wire.cut || wire.revealed || wire.color === 'red' || wire.color === 'yellow' || wire.clueColor === 'yellow' || wire.excluded?.includes(value)) return false;
  const known = wire.clue ?? wire.value;
  if (known !== undefined) return known === value;
  for (let i = 0; i < wires.length; i++) {
    if (wires[i].standIndex !== wire.standIndex) continue;
    const boundary = wires[i].clue ?? wires[i].value;
    if (boundary !== undefined && ((i < index && boundary > value) || (i > index && boundary < value))) return false;
  }
  return true;
}

export const bombBustersBot: Bot<BombBustersView, BombBustersAction> = (view, playerId) => {
  if (view.setupPlayerId) {
    if (view.setupPlayerId !== playerId) return null;
    const wire = view.players.find(p => p.id === playerId)?.wires.find(w => w.color === 'blue');
    if (!wire) throw new Error('Bot sem fio para pista inicial');
    return { type: 'place-clue', wireId: wire.id };
  }
  if (view.pending) {
    if (view.pending.targetId !== playerId) return null;
    const wireId = view.pending.candidates?.[0];
    if (!wireId) throw new Error('Escolha do detector indisponível');
    return { type: 'detector-choice', wireId };
  }
  if (view.phase !== 'playing' || view.turnPlayerId !== playerId) return null;
  const self = view.players.find(p => p.id === playerId);
  if (!self) throw new Error('Bot não encontrado');
  const active = self.wires.filter(w => !w.cut && !w.revealed);
  if (active.length && active.every(w => w.color === 'red')) return { type: 'reveal-red' };
  const own = self.wires.filter(w => !w.cut && w.color === 'blue' && w.value !== undefined);
  const yellow = self.wires.filter(w => !w.cut && w.color === 'yellow');
  if (yellow.length && view.yellowProgress && view.yellowProgress.total - view.yellowProgress.cut === yellow.length) {
    return { type: 'solo', value: 'yellow' };
  }
  for (const wire of own) {
    const count = own.filter(w => w.value === wire.value).length;
    const remaining = view.progress.find(p => p.value === wire.value);
    if (remaining && [2, 4].includes(count) && remaining.total - remaining.cut === count) return { type: 'solo', value: wire.value! };
  }
  const choices: { own: WireView; target: PlayerView; wire: WireView; score: number }[] = [];
  for (const wire of own) {
    const value = wire.value!;
    const held = own.filter(w => w.value === value).length;
    const remaining = view.progress.find(p => p.value === value);
    const others = (remaining?.total ?? 0) - (remaining?.cut ?? 0) - held;
    if (others <= 0) continue;
    for (const target of view.players.filter(p => p.id !== playerId)) {
      target.wires.forEach((candidate, index) => {
        if (!possible(target.wires, index, value)) return;
        const score = candidate.clue === value || candidate.value === value ? 1000 : others;
        choices.push({ own: wire, target, wire: candidate, score });
      });
    }
  }
  choices.sort((a, b) => b.score - a.score);
  const best = choices[0];
  if (!best) {
    const target = view.players.filter(p => p.id !== playerId)
      .flatMap(p => p.wires.filter(w => !w.cut && !w.revealed && !w.clue && (w.color === undefined || w.color === 'yellow'))
        .map(w => ({ player: p, wire: w })))
      .sort((a, b) => Number(b.wire.clueColor === 'yellow') - Number(a.wire.clueColor === 'yellow'))[0];
    return yellow[0] && target ? { type: 'double', ownWireId: yellow[0].id, targetPlayerId: target.player.id, targetWireId: target.wire.id } : null;
  }
  return { type: 'double', ownWireId: best.own.id, targetPlayerId: best.target.id, targetWireId: best.wire.id };
};
