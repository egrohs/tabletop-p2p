import { useEffect, useState } from 'react';
import type { RoomSession } from '../../../network-engine';
import type { BombBustersAction, BombBustersView, MissionConfig } from '../types';

type Session = RoomSession<BombBustersAction, BombBustersView, MissionConfig>;

export function VoiceBar({ session, online, onError }: { session: Session; online: boolean; onError: (error: unknown) => void }) {
  const [enabled, setEnabled] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speaking, setSpeaking] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const stopSpeaking = session.on('speaking', ({ playerId, speaking: active }) =>
      setSpeaking(old => ({ ...old, [playerId]: active })));
    return () => { stopSpeaking(); };
  }, [session]);

  if (!online) return null;

  async function toggleMicrophone() {
    try {
      if (!enabled) {
        await session.enableVoice();
        setEnabled(true);
        setMuted(false);
      } else {
        setMuted(await session.toggleMute());
      }
    } catch (error) {
      onError(error);
    }
  }

  const activeSpeaker = Object.values(speaking).some(Boolean);
  return <button type="button" className={`icon-button microphone${activeSpeaker ? ' speaking' : ''}${enabled && !muted ? ' mic-enabled' : ''}`}
    onClick={() => void toggleMicrophone()} aria-label={enabled && !muted ? 'Silenciar microfone' : 'Ativar ou liberar microfone'}
    aria-pressed={enabled && !muted} title={activeSpeaker ? 'Um colega está falando' : enabled && !muted ? 'Microfone ligado' : 'Microfone desligado'}>
    {enabled && muted ? '🔇' : '🎙️'}
    <span className="speaking-indicator" aria-hidden="true" />
  </button>;
}

export function RemoteVolumes({ session, onError }: { session: Session; onError: (error: unknown) => void }) {
  const [streams, setStreams] = useState<string[]>([]);

  useEffect(() => {
    const stopStreams = session.on('remoteStream', ({ playerId }) =>
      setStreams(old => old.includes(playerId) ? old : [...old, playerId]));
    return () => { stopStreams(); };
  }, [session]);

  const players = session.status.players.filter(player => streams.includes(player.id));
  if (!players.length) return null;

  return <details className="volume-settings">
    <summary>Volume dos colegas</summary>
    <div>{players.map(player => <label key={player.id}>
      <span>{player.name}</span>
      <input type="range" min="0" max="1" step="0.1" defaultValue="1"
        aria-label={`Volume de ${player.name}`}
        onChange={event => {
          try { session.setPeerVolume(player.id, Number(event.target.value)); } catch (error) { onError(error); }
        }} />
    </label>)}</div>
  </details>;
}
