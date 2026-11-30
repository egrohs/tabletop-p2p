import { useEffect, useState } from 'react';
import { createRoom, generateRoomCode, roomCodeFromUrl, roomUrl, type RoomSession, type RoomStatus } from '../../../network-engine';
import { BombBustersAdapter } from '../adapter';
import { bombBustersBot } from '../botAI';
import { MISSIONS } from '../missions';
import { canSoloYellow } from '../solo';
import type { BombBustersAction, BombBustersView, MissionConfig } from '../types';
import { BoardView } from './BoardView';
import { StandView } from './StandView';
import { VoiceBar } from './VoiceBar';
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
  const [own, setOwn] = useState('');
  const [targetPlayer, setTargetPlayer] = useState('');
  const [targets, setTargets] = useState<string[]>([]);
  const [detector, setDetector] = useState(false);
  const [busy, setBusy] = useState(false);
  const showError = (value: unknown) => setError(value instanceof Error ? value.message : String(value));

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

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError('');
    try { await work(); } catch (err) { showError(err); } finally { setBusy(false); }
  }
  async function open(mode: 'local' | 'host' | 'join') {
    const roomCode = mode === 'host' ? generateRoomCode() : code.trim().toUpperCase();
    const room = await createRoom(new BombBustersAdapter(), mode === 'local'
      ? { mode: 'local', name, bot: bombBustersBot }
      : { mode: 'online', appId: 'original-bomb-coop-prototype-v1', roomCode, name, host: mode === 'host', bot: bombBustersBot });
    setOnline(mode !== 'local'); setCode(roomCode); setSession(room);
    if (mode === 'local') await room.addBot('Bot');
    setStatus(room.status);
  }
  const view = status?.view;
  const self = view?.players.find(p => p.id === view.localPlayerId);
  const selectedWire = self?.wires.find(w => w.id === own);
  const myTurn = view?.turnPlayerId === status?.localPlayerId && view?.phase === 'playing' && !view?.pending && !view?.setupPlayerId;
  const choosingDetector = view?.pending?.targetId === status?.localPlayerId;
  const choosingClue = view?.setupPlayerId === status?.localPlayerId;
  const selectTarget = (playerId: string, wireId: string) => {
    if (targetPlayer !== playerId) { setTargetPlayer(playerId); setTargets([wireId]); return; }
    setTargets(previous => previous.includes(wireId) ? previous.filter(id => id !== wireId)
      : [...previous.slice(detector ? -1 : previous.length), wireId]);
  };
  async function send(action: BombBustersAction) {
    if (!session) return;
    await session.dispatchAction(action);
    setOwn(''); setTargets([]);
  }

  return <main className="app">
    <h1>Operação piloto</h1>
    <p>Protótipo original de desarme cooperativo · não é uma reprodução das missões oficiais.</p>
    {error && <p className="error" role="alert">{error}</p>}
    {!session && <section className="panel">
      <label>Nome <input value={name} maxLength={80} onChange={e => setName(e.target.value)} /></label>
      <label>Código <input value={code} maxLength={4} onChange={e => setCode(e.target.value.toUpperCase())} /></label>
      <div className="actions">
        <button disabled={busy} onClick={() => void run(() => open('local'))}>Solo com bot</button>
        <button disabled={busy} onClick={() => void run(() => open('host'))}>Criar sala</button>
        <button disabled={busy} onClick={() => void run(() => open('join'))}>Entrar</button>
      </div>
    </section>}
    {session && status && <>
      <section className="panel">
        <h2>Sala {online && code}</h2>
        {online && <p>Convite: <a href={roomUrl(code)}>{roomUrl(code)}</a></p>}
        <ul>{status.players.map(p => <li key={p.id}>{p.name} {p.isHost && '(host)'} {p.isBot && '(bot)'} — {p.isReady ? 'pronto' : 'aguardando'}</li>)}</ul>
        {status.phase === 'lobby' && <div className="actions">
          <button disabled={busy || !status.players.some(p => p.id === status.localPlayerId)} onClick={() => void run(async () => {
            const player = status.players.find(p => p.id === status.localPlayerId);
            if (player) await session.setReady(!player.isReady);
          })}>Alternar pronto</button>
          {status.hostId === status.localPlayerId && <>
            <button disabled={busy || status.players.length >= 5} onClick={() => void run(async () => { await session.addBot(`Bot ${status.players.length}`); })}>Adicionar bot</button>
            {status.players.filter(p => p.isBot).map(bot => <button key={bot.id} disabled={busy} onClick={() => void run(() => session.removeBot(bot.id))}>Remover {bot.name}</button>)}
            <button disabled={busy} onClick={() => void run(() => session.startGame(MISSIONS[0]))}>Iniciar</button>
          </>}
        </div>}
        <button disabled={busy} onClick={() => void run(async () => { await session.leave(); setSession(undefined); setStatus(undefined); })}>Sair</button>
      </section>
      <VoiceBar session={session} online={online} onError={showError} />
      {view && <>
        <BoardView view={view} />
        <section className="panel">
          <h2>{view.setupPlayerId ? 'Pistas iniciais' : view.pending ? 'Aguardando escolha do detector' : myTurn ? 'Seu turno' : `Turno de ${view.players.find(p => p.id === view.turnPlayerId)?.name ?? '—'}`}</h2>
          <div className="actions">
            <button disabled={busy || status.hostId !== status.localPlayerId}
              onClick={() => void run(() => send({ type: 'toggle-sandbox', enabled: !view.sandbox }))}>
              Sandbox: {view.sandbox ? 'desativar' : 'ativar'}
            </button>
          </div>
          {view.setupPlayerId && <p>{choosingClue ? 'Selecione um fio azul seu para dar uma pista.' : 'Aguardando a escolha da pista inicial.'}</p>}
          {choosingDetector && <p>Selecione um dos fios permitidos no seu suporte para resolver o detector.</p>}
          <p>Selecione um fio azul ou amarelo seu e um fio de outro jogador.</p>
          <label><input type="checkbox" checked={detector} disabled={!self?.detectorAvailable}
            onChange={e => { setDetector(e.target.checked); setTargets([]); }} /> Usar detector: selecionar dois alvos (uma vez)</label>
          <div className="actions">
            <button disabled={!myTurn || !own || targets.length !== (detector ? 2 : 1) || busy}
              onClick={() => void run(() => send(detector
                ? { type: 'detector', ownWireId: own, targetPlayerId: targetPlayer, targetWireIds: [targets[0], targets[1]] }
                : { type: 'double', ownWireId: own, targetPlayerId: targetPlayer, targetWireId: targets[0] }))}>Cortar</button>
            <button disabled={!myTurn || !selectedWire || selectedWire.cut || selectedWire.revealed ||
              !(selectedWire.color === 'blue' && selectedWire.value !== undefined || selectedWire.color === 'yellow' && canSoloYellow(view, view.localPlayerId)) || busy}
              onClick={() => void run(() => send({ type: 'solo', value: selectedWire!.color === 'yellow' ? 'yellow' : selectedWire!.value! }))}>Corte solo do valor selecionado</button>
            <button disabled={!myTurn || busy} onClick={() => void run(() => send({ type: 'reveal-red' }))}>Revelar seus vermelhos</button>
          </div>
        </section>
        {view.players.map(player => <StandView key={player.id} player={player} own={player.id === view.localPlayerId}
          selected={choosingDetector && player.id === view.localPlayerId ? (view.pending?.candidates ?? []) : player.id === view.localPlayerId ? [own] : player.id === targetPlayer ? targets : []}
          onSelect={id => {
            if (choosingClue && player.id === view.localPlayerId) {
              void run(() => send({ type: 'place-clue', wireId: id }));
            } else if (choosingDetector && player.id === view.localPlayerId && view.pending?.candidates?.includes(id)) {
              void run(() => send({ type: 'detector-choice', wireId: id }));
            } else if (!view.pending && !view.setupPlayerId) {
              if (player.id === view.localPlayerId) setOwn(id);
              else selectTarget(player.id, id);
            }
          }} />)}
      </>}
    </>}
  </main>;
}
