import { useEffect, useState } from 'react';
import type { RoomSession } from '../../../network-engine';
import type { BombBustersAction, BombBustersView, MissionConfig } from '../types';

type Session = RoomSession<BombBustersAction, BombBustersView, MissionConfig>;
export function VoiceBar({ session, online, onError }: { session: Session; online: boolean; onError: (error: unknown) => void }) {
  const [enabled, setEnabled] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speaking, setSpeaking] = useState<Record<string, boolean>>({});
  const [streams, setStreams] = useState<string[]>([]);
  useEffect(() => {
    const stopSpeaking = session.on('speaking', ({ playerId, speaking: active }) => setSpeaking(old => ({ ...old, [playerId]: active })));
    const stopStreams = session.on('remoteStream', ({ playerId }) => setStreams(old => old.includes(playerId) ? old : [...old, playerId]));
    return () => { stopSpeaking(); stopStreams(); };
  }, [session]);
  if (!online) return null;
  return <section className="panel">
    <h2>Voz</h2>
    <button onClick={() => void (enabled ? session.disableVoice() : session.enableVoice())
      .then(() => setEnabled(!enabled)).catch(onError)}>{enabled ? 'Desativar microfone' : 'Ativar microfone'}</button>
    <button onClick={() => void session.toggleMute().then(setMuted).catch(onError)}>{muted ? 'Desmutar' : 'Mutar'}</button>
    {streams.filter(id => session.status.players.some(p => p.id === id)).map(id => <label key={id}>
      {session.status.players.find(p => p.id === id)?.name ?? id} {speaking[id] ? '🔊 falando' : ''}
      <input type="range" min="0" max="1" step="0.1" defaultValue="1"
        onChange={event => { try { session.setPeerVolume(id, Number(event.target.value)); } catch (error) { onError(error); } }} />
    </label>)}
  </section>;
}
