import type { BombBustersView } from '../types';

export function BoardView({ view }: { view: BombBustersView }) {
  return <section className="panel">
    <h2>Painel</h2>
    <p>Erros: <strong>{view.mistakes} / {view.mission.mistakesAllowed}</strong> · Sandbox: <strong>{view.sandbox ? 'ligado' : 'desligado'}</strong> · {view.phase === 'playing' ? 'Operação em andamento' : view.reason}</p>
    {!!view.redMarkers?.length && <p>Marcadores vermelhos: {view.redMarkers.join(', ')}</p>}
    {!!view.yellowMarkers?.length && <p>Marcadores amarelos: {view.yellowMarkers.join(', ')} · Cortados: {view.yellowProgress?.cut}/{view.yellowProgress?.total}</p>}
    <div className="board">{view.progress.map(item =>
      <div key={item.value} className={item.cut === item.total ? 'complete' : ''}>
        <strong>{item.value}</strong><span>{item.cut}/{item.total}</span>
      </div>)}</div>
    <details><summary>Histórico</summary><ol>{view.log.map((entry, index) => <li key={index}>{entry}</li>)}</ol></details>
  </section>;
}
