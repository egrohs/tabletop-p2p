import { useEffect, useRef, useState } from 'react';
import { createRoom, generateRoomCode, roomCodeFromUrl, roomUrl, type RoomSession, type RoomStatus } from '../../../network-engine';
import { BombBustersAdapter } from '../adapter';
import { bombBustersBot } from '../botAI';
import { MISSIONS } from '../missions';
import { canSoloYellow } from '../solo';
import type { BombBustersAction, BombBustersView, MissionConfig } from '../types';
import { BoardView } from './BoardView';
import { StandView } from './StandView';
import { RemoteVolumes, VoiceBar } from './VoiceBar';
import './game.css';

type Session = RoomSession<BombBustersAction, BombBustersView, MissionConfig>;

export function BombBustersGame() {
  const [name, setName] = useState('Jogador');
  const [code, setCode] = useState(() => {
    try { return roomCodeFromUrl() ?? ''; } catch { return ''; }
  });
  const [session, setSession] = useState<Session>();
  const [online, setOnline] = useState(false);
  const [status, setStatus] = useState<RoomStatus<BombBustersView>>();
  const [error, setError] = useState('');
  const [own, setOwn] = useState<string[]>([]);
  const [targetPlayer, setTargetPlayer] = useState('');
  const [targets, setTargets] = useState<string[]>([]);
  const [detector, setDetector] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const bombAudio = useRef<HTMLAudioElement | null>(null);
  const cuttingAudio = useRef<HTMLAudioElement | null>(null);
  const errorAudio = useRef<HTMLAudioElement | null>(null);
  const previousMistakes = useRef<number | undefined>(undefined);

  const errorTimeout = useRef<number | undefined>(undefined);
  const showError = (value: unknown) => {
    window.clearTimeout(errorTimeout.current);
    setError(value instanceof Error ? value.message : String(value));
    errorTimeout.current = window.setTimeout(() => setError(''), 5000);
  };

  useEffect(() => () => window.clearTimeout(errorTimeout.current), []);

  useEffect(() => {
    const bomb = new Audio(new URL('../assets/sounds/bomb.mp3', import.meta.url).href);
    const cutting = new Audio(new URL('../assets/sounds/cutting-wire.mp3', import.meta.url).href);
    const wrongCut = new Audio(new URL('../assets/sounds/error.mp3', import.meta.url).href);
    bomb.preload = 'auto';
    cutting.preload = 'auto';
    wrongCut.preload = 'auto';
    bombAudio.current = bomb;
    cuttingAudio.current = cutting;
    errorAudio.current = wrongCut;
    return () => {
      bomb.pause();
      cutting.pause();
      wrongCut.pause();
      bombAudio.current = null;
      cuttingAudio.current = null;
      errorAudio.current = null;
    };
  }, []);

  useEffect(() => {
    if (!session) return;
    setStatus(session.status);
    const offStatus = session.on('status', setStatus);
    const offError = session.on('error', showError);
    return () => { offStatus(); offError(); };
  }, [session]);

  useEffect(() => {
    if (!session) return;
    const onPageHide = () => { void session.leave().catch(showError); };
    window.addEventListener('pagehide', onPageHide);
    return () => window.removeEventListener('pagehide', onPageHide);
  }, [session]);

  const view = status?.view;

  useEffect(() => {
    const previous = previousMistakes.current;
    previousMistakes.current = view?.mistakes;
    if (previous === undefined || view === undefined || view.mistakes <= previous || view.phase === 'lost') return;
    cuttingAudio.current?.pause();
    const audio = errorAudio.current;
    if (audio) {
      audio.currentTime = 0;
      void audio.play().catch(err => showError(`Não foi possível reproduzir o som de erro: ${err instanceof Error ? err.message : String(err)}`));
    }
  }, [view?.mistakes, view?.phase]);

  useEffect(() => {
    if (view?.phase !== 'lost') return;
    cuttingAudio.current?.pause();
    errorAudio.current?.pause();
    const audio = bombAudio.current;
    if (audio) {
      audio.currentTime = 0;
      void audio.play().catch(err => showError(`Não foi possível reproduzir o som da bomba: ${err instanceof Error ? err.message : String(err)}`));
    }
  }, [view?.phase]);

  const self = view?.players.find(player => player.id === view.localPlayerId);
  useEffect(() => {
    if (self?.detectorAvailable) return;
    setDetector(false);
    setTargets([]);
  }, [self?.detectorAvailable]);

  const selectedWires = self?.wires.filter(wire => own.includes(wire.id)) ?? [];
  const selectedWire = selectedWires[0];
  const myTurn = view?.turnPlayerId === status?.localPlayerId && view?.phase === 'playing' && !view?.pending && !view?.setupPlayerId;
  const choosingDetector = view?.pending?.targetId === status?.localPlayerId;
  const choosingClue = view?.setupPlayerId === status?.localPlayerId;
  const peers = view?.players.filter(player => player.id !== view.localPlayerId) ?? [];
  const outcome = view?.phase === 'won' ? 'Operação concluída' : view?.phase === 'lost' ? 'Operação encerrada' : '';

  useEffect(() => {
    if (peers.length && !peers.some(player => player.id === targetPlayer)) {
      setTargetPlayer(peers[0].id);
      setTargets([]);
    }
  }, [peers, targetPlayer]);

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    window.clearTimeout(errorTimeout.current);
    setError('');
    try { await work(); } catch (err) { showError(err); } finally { setBusy(false); }
  }

  async function open(mode: 'local' | 'host' | 'join') {
    const roomCode = mode === 'host' ? generateRoomCode() : code.trim().toUpperCase();
    const room = await createRoom(new BombBustersAdapter(), mode === 'local'
      ? { mode: 'local', name, bot: bombBustersBot }
      : { mode: 'online', appId: 'original-bomb-coop-prototype-v1', roomCode, name, host: mode === 'host', bot: bombBustersBot });
    setOnline(mode !== 'local');
    setCode(roomCode);
    setSession(room);
    if (mode === 'local') await room.addBot('Bot');
    setStatus(room.status);
  }

  const selectTarget = (playerId: string, wireId: string) => {
    if (targetPlayer !== playerId) {
      setTargetPlayer(playerId);
      setTargets([wireId]);
      return;
    }
    const limit = detector ? 2 : 1;
    setTargets(previous => previous.includes(wireId)
      ? previous.filter(id => id !== wireId)
      : [...previous.slice(Math.max(0, previous.length - limit + 1)), wireId]);
  };

  async function send(action: BombBustersAction) {
    if (!session) return;
    if (action.type === 'double' || action.type === 'detector' || action.type === 'solo') {
      const audio = cuttingAudio.current;
      if (audio) {
        audio.currentTime = 0;
        void audio.play().catch(err => showError(`Não foi possível reproduzir o som do corte: ${err instanceof Error ? err.message : String(err)}`));
      }
    }
    await session.dispatchAction(action);
    if (action.type === 'detector') setDetector(false);
    setOwn([]);
    setTargets([]);
  }

  const availableOwnWires = self?.wires.filter(wire => !wire.cut && !wire.revealed) ?? [];
  const soloBlueWires = selectedWire?.color === 'blue'
    ? view?.players.flatMap(player => player.wires)
      .filter(wire => !wire.cut && wire.color === 'blue' && wire.value === selectedWire.value) ?? []
    : [];
  const soloYellowWires = view?.players.flatMap(player => player.wires)
    .filter(wire => !wire.cut && wire.color === 'yellow') ?? [];
  const canSoloBlue = [2, 4].includes(selectedWires.length) &&
    selectedWires.every(wire => wire.color === 'blue' && wire.value === selectedWire?.value) &&
    soloBlueWires.length === selectedWires.length &&
    soloBlueWires.every(wire => wire.id && self?.wires.some(ownWire => ownWire.id === wire.id));
  const yellowSoloReady = !!view && !!self && selectedWires.length > 0 &&
    selectedWires.every(wire => wire.color === 'yellow') &&
    selectedWires.length === soloYellowWires.length &&
    soloYellowWires.every(wire => self.wires.some(ownWire => ownWire.id === wire.id)) &&
    canSoloYellow(view, view.localPlayerId);
  const revealReady = availableOwnWires.length > 0 && availableOwnWires.every(wire => wire.color === 'red');
  const clueReady = selectedWires.length === 1 && selectedWire?.color === 'blue';
  const doubleReady = !!selectedWire && selectedWires.length === 1 &&
    (selectedWire.color === 'blue' || selectedWire.color === 'yellow') &&
    targets.length === (detector ? 2 : 1);
  const soloValue = yellowSoloReady ? 'yellow' : canSoloBlue ? selectedWire?.value : undefined;
  const canChoosePair = !!selectedWire && selectedWires.length === 1 &&
    (selectedWire.color === 'blue' || selectedWire.color === 'yellow');

  function selectWire(playerId: string, wireId: string) {
    if (choosingDetector && playerId === view?.localPlayerId && view.pending?.candidates?.includes(wireId)) {
      void run(() => send({ type: 'detector-choice', wireId }));
      return;
    }
    if (view?.setupPlayerId || view?.pending) {
      if (choosingClue && playerId === view.localPlayerId) {
        setOwn(previous => previous.includes(wireId) ? [] : [wireId]);
      }
      return;
    }
    if (playerId === view?.localPlayerId) {
      setOwn(previous => previous.includes(wireId)
        ? previous.filter(id => id !== wireId)
        : previous.length && previous.every(id => {
          const selected = self?.wires.find(wire => wire.id === id);
          const next = self?.wires.find(wire => wire.id === wireId);
          return selected?.color === next?.color && selected?.value === next?.value;
        }) ? [...previous, wireId] : [wireId]);
    } else {
      selectTarget(playerId, wireId);
    }
  }

  async function copyInvite() {
    try {
      const invite = roomUrl(code);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(invite);
      } else {
        const input = document.createElement('textarea');
        input.value = invite;
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.append(input);
        input.select();
        const copied = document.execCommand('copy');
        input.remove();
        if (!copied) throw new Error('Não foi possível copiar o convite.');
      }
      setToast('Copiado!');
      window.setTimeout(() => setToast(''), 1600);
    } catch (err) {
      showError(err);
    }
  }

  async function leave() {
    if (!session) return;
    await session.leave();
    setSession(undefined);
    setStatus(undefined);
    setHistoryOpen(false);
    setOwn([]);
    setTargets([]);
    setDetector(false);
    setTargetPlayer('');
    setNotes({});
  }

  async function restart() {
    await leave();
    if (!online) await open('local');
  }

  if (!session || !status) {
    return <main className="app lobby-app">
      <header className="lobby-heading"><span className="lobby-logo">💣</span><div><h1>Operação Piloto</h1><p>Desarme cooperativo online</p></div></header>
      {error && <p className="error" role="alert">{error}</p>}
      <section className="lobby-card">
        <label>Seu nome<input value={name} maxLength={80} onChange={event => setName(event.target.value)} /></label>
        <label>Código da sala<input value={code} maxLength={4} placeholder="ABCD" onChange={event => setCode(event.target.value.toUpperCase())} /></label>
        <div className="lobby-actions">
          <button disabled={busy} onClick={() => void run(() => open('host'))}>Criar sala</button>
          <button disabled={busy || code.trim().length !== 4} onClick={() => void run(() => open('join'))}>Entrar</button>
          <button className="secondary-button" disabled={busy} onClick={() => void run(() => open('local'))}>Solo com bot</button>
        </div>
      </section>
    </main>;
  }

  if (!view) {
    const localPlayer = status.players.find(player => player.id === status.localPlayerId);
    return <main className="app lobby-app">
      <header className="lobby-heading"><span className="lobby-logo">💣</span><div><h1>Sala {online ? code : 'Local'}</h1><p>{status.players.length} de 5 jogadores</p></div>
        {online && <button className="icon-button" onClick={() => void copyInvite()} aria-label="Copiar convite">📋</button>}
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      <section className="lobby-card">
        <h2>Jogadores</h2>
        <ul className="player-list">{status.players.map(player =>
          <li key={player.id}><span>{player.name}{player.isHost ? ' · Host' : ''}{player.isBot ? ' · Bot' : ''}</span><strong>{player.isReady ? 'Pronto' : 'Aguardando'}</strong></li>)}</ul>
        <div className="lobby-actions">
          <button disabled={busy || !localPlayer} onClick={() => void run(async () => {
            if (localPlayer) await session.setReady(!localPlayer.isReady);
          })}>{localPlayer?.isReady ? 'Cancelar pronto' : 'Estou pronto'}</button>
          {status.hostId === status.localPlayerId && <>
            <button disabled={busy || status.players.length >= 5} onClick={() => void run(async () => { await session.addBot(`Bot ${status.players.length}`); })}>Adicionar bot</button>
            {status.players.filter(player => player.isBot).map(bot =>
              <button className="secondary-button" key={bot.id} disabled={busy} onClick={() => void run(() => session.removeBot(bot.id))}>Remover {bot.name}</button>)}
            <button disabled={busy || status.players.length < 2 || !status.players.every(player => player.isReady)}
              onClick={() => void run(() => session.startGame(MISSIONS[0]))}>Iniciar partida</button>
          </>}
          <button className="secondary-button" disabled={busy} onClick={() => void run(leave)}>Sair</button>
        </div>
      </section>
    </main>;
  }

  return <main className="app game-app">
    <aside className="rotate-notice" role="note">
      <strong>Gire o celular para jogar</strong>
      <p>Use a tela na horizontal para visualizar os fios de cada suporte em uma fileira.</p>
    </aside>
    <header className="top-bar">
      <button type="button" className="room-badge" onClick={() => { if (online) void copyInvite(); }}
        aria-label={online ? 'Copiar link de convite' : 'Partida local'}>
        {online ? code : 'LOCAL'}{online && <span aria-hidden="true"> 📋</span>}
      </button>
      <div className="top-indicators" aria-label="Status do detonador">
        <span title="Erros">💀 {view.mistakes}/{view.mission.mistakesAllowed}</span>
        <span title="Fios amarelos cortados">🟡 {view.yellowProgress?.cut ?? 0}/{view.yellowProgress?.total ?? 0}</span>
      </div>
      <div className="top-actions">
        <VoiceBar session={session} online={online} onError={showError} />
        <button type="button" className="icon-button" onClick={() => setHistoryOpen(true)} aria-label="Histórico de jogadas" title="Histórico">📜</button>
        <button type="button" className="icon-button exit-button" onClick={() => void run(leave)} aria-label="Sair da partida" title="Sair">🚪</button>
      </div>
    </header>

    <BoardView view={view} />

    <section className="peer-area" aria-label="Suportes dos colegas">
      {peers.length
        ? peers.map(player => <StandView key={player.id} player={player} own={false} selected={player.id === targetPlayer ? targets : []}
          notes={notes} onNoteChange={(wireId, value) => setNotes(previous => ({ ...previous, [wireId]: value }))}
          onSelect={wireId => selectWire(player.id, wireId)} />)
        : <div className="peer-placeholder">Aguardando colegas</div>}
    </section>

    <section className="action-bar" aria-live="polite">
      {outcome
        ? <div className="action-pair">
          <span className="action-message" title={view.reason}>{outcome}{view.reason ? ` · ${view.reason}` : ''}</span>
          <button className="primary-action restart-button" disabled={busy} onClick={() => void run(restart)}>Reiniciar</button>
        </div>
        : choosingClue
          ? <button className="primary-action" disabled={busy || !clueReady}
            onClick={() => void run(() => send({ type: 'place-clue', wireId: selectedWire!.id }))}>Confirmar Pista Inicial</button>
          : view.setupPlayerId
            ? <span className="action-message">Aguardando pista inicial de {view.players.find(player => player.id === view.setupPlayerId)?.name ?? 'colega'}</span>
          : choosingDetector
            ? <span className="action-message">Toque em um fio candidato para resolver o detector</span>
            : myTurn && (canSoloBlue || yellowSoloReady)
              ? <button className="primary-action" disabled={busy} onClick={() => void run(() => send({ type: 'solo', value: soloValue! }))}>
                ✂️ Corte Solo ({soloValue === 'yellow' ? '🟡' : soloValue})
              </button>
              : myTurn && revealReady
                ? <button className="primary-action" disabled={busy} onClick={() => void run(() => send({ type: 'reveal-red' }))}>🔴 Revelar Vermelhos</button>
                : myTurn && canChoosePair
                  ? <div className="action-pair">
                      <button className="primary-action" disabled={busy || !doubleReady} onClick={() => void run(() => send(detector
                      ? { type: 'detector', ownWireId: selectedWire!.id, targetPlayerId: targetPlayer, targetWireIds: [targets[0], targets[1]] }
                      : { type: 'double', ownWireId: selectedWire!.id, targetPlayerId: targetPlayer, targetWireId: targets[0] }))}>
                        {doubleReady ? `✂️ Cortar como ${selectedWire?.color === 'yellow' ? '🟡' : selectedWire?.value}` : 'Selecione alvo'}
                    </button>
                    <button type="button" className={`detector-toggle${detector ? ' active' : ''}`}
                      disabled={busy || !self?.detectorAvailable}
                      aria-pressed={detector}
                      onClick={() => { setDetector(value => !value); setTargets([]); }}>×2 Detector</button>
                  </div>
                  : myTurn
                    ? <span className="action-message">Toque num fio seu e num do colega</span>
                    : <span className="action-message">{view.turnPlayerId === view.localPlayerId ? 'Aguardando ação…' : `Aguardando ${view.players.find(player => player.id === view.turnPlayerId)?.name ?? 'colega'}`}</span>}
    </section>

    <StandView player={self!} own selected={choosingDetector ? (view.pending?.candidates ?? []) : own}
      notes={notes} onNoteChange={(wireId, value) => setNotes(previous => ({ ...previous, [wireId]: value }))}
      onSelect={wireId => selectWire(view.localPlayerId, wireId)} />

    {error && <p className="error toast-error" role="alert">{error}</p>}
    {toast && <div className="copy-toast" role="status">{toast}</div>}
    {historyOpen && <div className="modal-backdrop" onMouseDown={event => {
      if (event.target === event.currentTarget) setHistoryOpen(false);
    }}>
      <section className="history-modal" role="dialog" aria-modal="true" aria-labelledby="history-title">
        <header><h2 id="history-title">Histórico</h2><button className="icon-button" onClick={() => setHistoryOpen(false)} aria-label="Fechar histórico">✕</button></header>
        <ol>{view.log.slice().reverse().map((entry, index) => <li key={`${entry}-${index}`}>{entry}</li>)}</ol>
        {online && <RemoteVolumes session={session} onError={showError} />}
        {status.hostId === status.localPlayerId && view.phase === 'playing' &&
          <button className="sandbox-toggle" disabled={busy} onClick={() => void run(() => send({ type: 'toggle-sandbox', enabled: !view.sandbox }))}>
            Sandbox: {view.sandbox ? 'ligado' : 'desligado'}
          </button>}
      </section>
    </div>}
  </main>;
}
