import type { BombBustersView } from './types';

export function canSoloYellow(view: BombBustersView, playerId: string): boolean {
  const player = view.players.find(p => p.id === playerId);
  const held = player?.wires.filter(wire => !wire.cut && !wire.revealed && wire.color === 'yellow').length ?? 0;
  const progress = view.yellowProgress;
  return held > 0 && held % 2 === 0 && progress !== undefined && progress.total - progress.cut === held;
}
