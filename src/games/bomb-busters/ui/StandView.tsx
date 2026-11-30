import { useState } from 'react';
import type { PlayerView } from '../types';

interface Props {
  player: PlayerView;
  own: boolean;
  selected: string[];
  onSelect: (id: string) => void;
}
export function StandView({ player, own, selected, onSelect }: Props) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const orderedWires = [...player.wires].sort((a, b) => (a.value ?? a.clue ?? Number.MAX_SAFE_INTEGER) - (b.value ?? b.clue ?? Number.MAX_SAFE_INTEGER)
    || (a.standIndex ?? 0) - (b.standIndex ?? 0));
  return <section className="panel">
    <h3>{player.name} {own ? '(você)' : ''}</h3>
    <div className="wires">
      {orderedWires.map(wire => <div className="wire-slot" key={wire.id}>
        <button type="button" className={`wire ${wire.color ?? 'hidden'} ${selected.includes(wire.id) ? 'selected' : ''}`}
          disabled={wire.cut || wire.revealed} onClick={() => onSelect(wire.id)}
          aria-label={`Fio ${wire.value ?? wire.clue ?? 'oculto'}${wire.cut ? ', cortado' : ''}`}>
          {wire.cut ? '✂' : wire.color === 'red' ? '🔴' : wire.color === 'yellow' || wire.clueColor === 'yellow' ? '🟡' : wire.value ?? wire.clue ?? '?'}
        </button>
        {wire.clue !== undefined && (wire.clueCount ?? 0) > 1 && <small>{wire.cluePosition} de {wire.clueCount}</small>}
        {!!wire.excluded?.length && <small>≠ {wire.excluded.join(', ')}</small>}
        {!own && !wire.cut && <input aria-label="Anotação privada" placeholder="Nota" maxLength={8}
          value={notes[wire.id] ?? ''} onChange={event => setNotes({ ...notes, [wire.id]: event.target.value })} />}
      </div>)}
    </div>
  </section>;
}
