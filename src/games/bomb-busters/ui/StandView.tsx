import { useEffect, useRef, useState } from 'react';
import type { PlayerView, WireView } from '../types';

interface Props {
  player: PlayerView;
  own: boolean;
  selected: string[];
  onSelect: (id: string) => void;
  notes: Record<string, string>;
  onNoteChange: (wireId: string, value: string) => void;
}

interface NotePopover {
  wireId: string;
  top: number;
  left: number;
}

const QUICK_NOTES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '🟡', '🔴?'];

export function StandView({ player, own, selected, onSelect, notes, onNoteChange }: Props) {
  const [popover, setPopover] = useState<NotePopover>();
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const longPressed = useRef(false);

  useEffect(() => {
    if (!popover) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('.note-popover, .note-edit')) {
        setPopover(undefined);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPopover(undefined);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [popover]);

  const openPopover = (wireId: string, element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    const width = Math.min(284, window.innerWidth - 16);
    setPopover({
      wireId,
      top: Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - 190)),
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
    });
  };

  const stands = Array.from(player.wires.reduce((groups, wire) => {
    const index = wire.standIndex ?? 0;
    const wires = groups.get(index) ?? [];
    wires.push(wire);
    groups.set(index, wires);
    return groups;
  }, new Map<number, WireView[]>())).sort(([left], [right]) => left - right);

  return <section className={`stand-section${own ? ' own-section' : ' peer-section'}`} aria-label={`${player.name}${own ? ', sua mão' : ''}`}>
    <h3 className="stand-title">
      {player.name}{own ? ' · Você' : ''}
      {own && <span className="stand-status">{player.detectorAvailable ? 'Detector disponível' : 'Detector usado'}</span>}
    </h3>
    <div className="stand-rows">
      {stands.map(([standIndex, wires]) => <div className="wire-row" key={standIndex} role="group" aria-label={`Suporte ${standIndex + 1}`}>
        {stands.length > 1 && <span className="stand-number" title={`Suporte ${standIndex + 1}`}>{standIndex + 1}</span>}
        {wires.map(wire => {
          const isSelected = selected.includes(wire.id);
          const hidden = !own && wire.color === undefined && !wire.cut && !wire.revealed;
          const note = notes[wire.id];
          return <div className="wire-slot" key={wire.id}>
            <button type="button"
              className={`wire ${wire.color ?? 'hidden'}${isSelected ? ' selected' : ''}${wire.cut ? ' cut' : ''}${wire.revealed ? ' revealed' : ''}`}
              disabled={wire.cut || wire.revealed}
              onPointerDown={event => {
                if (!hidden) return;
                const element = event.currentTarget;
                holdTimer.current = setTimeout(() => {
                  longPressed.current = true;
                  openPopover(wire.id, element);
                }, 450);
              }}
              onPointerUp={() => { if (holdTimer.current) clearTimeout(holdTimer.current); }}
              onPointerLeave={() => { if (holdTimer.current) clearTimeout(holdTimer.current); }}
              onPointerCancel={() => { if (holdTimer.current) clearTimeout(holdTimer.current); }}
              onContextMenu={event => event.preventDefault()}
              onClick={() => {
                if (longPressed.current) {
                  longPressed.current = false;
                  return;
                }
                onSelect(wire.id);
              }}
              aria-label={`Fio ${wire.value ?? wire.clue ?? 'oculto'}${wire.cut ? ', cortado' : ''}${note ? `, nota ${note}` : ''}`}>
              {wire.color === 'red' ? '🔴' : wire.color === 'yellow' || wire.clueColor === 'yellow' ? '🟡' : wire.value ?? wire.clue ?? '?'}
              {note && <span className="wire-note">{note}</span>}
            </button>
            {hidden && isSelected && <button type="button" className="note-edit" aria-label="Editar anotação"
              onClick={event => {
                event.stopPropagation();
                openPopover(wire.id, event.currentTarget);
              }}>✎</button>}
            {wire.clue !== undefined && (wire.clueCount ?? 0) > 1 && <small>{wire.cluePosition}/{wire.clueCount}</small>}
            {!!wire.excluded?.length && <small>≠{wire.excluded.join(',')}</small>}
            {!own && !wire.cut && !wire.revealed && <input className="wire-note-input"
              aria-label="Anotação privada" placeholder="Nota" maxLength={8}
              value={note ?? ''} onChange={event => onNoteChange(wire.id, event.target.value)} />}
          </div>;
        })}
      </div>)}
    </div>
    {popover && <div className="note-popover" style={{ top: popover.top, left: popover.left }} role="dialog" aria-label="Anotação privada">
      <div className="note-options">
        {QUICK_NOTES.map(value => <button type="button" key={value} onClick={() => {
          onNoteChange(popover.wireId, value);
          setPopover(undefined);
        }}>{value}</button>)}
        <button type="button" className="note-clear" onClick={() => {
          onNoteChange(popover.wireId, '');
          setPopover(undefined);
        }}>Limpar</button>
      </div>
    </div>}
  </section>;
}
