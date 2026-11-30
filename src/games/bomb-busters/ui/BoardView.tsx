import type { BombBustersView } from '../types';

export function BoardView({ view }: { view: BombBustersView }) {
  const progressByValue = new Map(view.progress.map(item => [item.value, item]));

  return <section className="board-zone" aria-label="Progresso da missão">
    {Array.from({ length: 12 }, (_, index) => {
      const value = index + 1;
      const progress = progressByValue.get(value);
      const redMarker = view.redMarkers?.includes(value + 0.5);
      const yellowMarker = view.yellowMarkers?.some(marker => Math.floor(marker) === value);
      const complete = !!progress && progress.cut === progress.total;

      return <div className={`board-cell${complete ? ' complete' : ''}`} key={value}>
        <strong>{value}</strong>
        <span>{complete ? '✓' : progress ? `${progress.cut}/${progress.total}` : '—'}</span>
        <span className="board-markers" aria-label={[
          redMarker && 'marcador vermelho',
          yellowMarker && 'marcador amarelo',
        ].filter(Boolean).join(', ')}>
          {redMarker && <i className="marker red-marker" />}
          {yellowMarker && <i className="marker yellow-marker" />}
        </span>
      </div>;
    })}
  </section>;
}
