import { createRoom, generateRoomCode, roomCodeFromUrl, roomUrl, type RoomSession, type Bot } from '../network-engine';
import { GuessNumberAdapter, type GuessAction, type GuessConfig, type GuessView } from './GuessNumberAdapter';

const get = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element ${id}`);
  return element as T;
};
const name = get<HTMLInputElement>('name');
const code = get<HTMLInputElement>('code');
const error = get<HTMLElement>('error');
const status = get<HTMLElement>('status');
const volumes = get<HTMLElement>('volumes');
let session: RoomSession<GuessAction, GuessView, GuessConfig> | undefined;
const bot: Bot<GuessView, GuessAction> = (view, id) => view.turn === id ? { guess: Math.ceil(Math.random() * 10) } : null;
code.value = roomCodeFromUrl() ?? '';

function showError(value: unknown): void { error.textContent = value instanceof Error ? value.message : String(value); }
function button(id: string, handler: () => Promise<void>): void {
  get<HTMLButtonElement>(id).onclick = () => { error.textContent = ''; void handler().catch(showError); };
}
function requireSession(): RoomSession<GuessAction, GuessView, GuessConfig> {
  if (!session) throw new Error('Entre em uma sala primeiro');
  return session;
}
async function open(mode: 'host' | 'join' | 'local'): Promise<void> {
  if (session) throw new Error('Saia da sala atual primeiro');
  const roomCode = mode === 'host' ? generateRoomCode() : code.value.toUpperCase();
  const options = mode === 'local'
    ? { mode: 'local' as const, name: name.value, bot }
    : { mode: 'online' as const, appId: 'p2p-room-engine-guess-demo-v1', name: name.value, roomCode, host: mode === 'host', bot };
  session = await createRoom(new GuessNumberAdapter(), options);
  code.value = roomCode;
  get<HTMLElement>('room').hidden = false;
  get<HTMLElement>('link').textContent = mode === 'local' ? '' : `Convite: ${roomUrl(roomCode)}`;
  session.on('status', value => {
    status.textContent = JSON.stringify(value, null, 2);
    for (const control of Array.from(volumes.children)) {
      if (!value.players.some(player => player.id === (control as HTMLElement).dataset.peer)) control.remove();
    }
  });
  session.on('error', showError);
  session.on('speaking', ({ playerId, speaking }) => {
    const label = volumes.querySelector<HTMLElement>(`[data-peer="${CSS.escape(playerId)}"] span`);
    if (label) label.textContent = `${playerId}: ${speaking ? 'falando' : 'silêncio'}`;
  });
  session.on('remoteStream', ({ playerId }) => {
    if (Array.from(volumes.children).some(child => (child as HTMLElement).dataset.peer === playerId)) return;
    const row = document.createElement('label');
    row.dataset.peer = playerId;
    const label = document.createElement('span');
    label.textContent = `${playerId}: silêncio`;
    const slider = document.createElement('input');
    slider.type = 'range'; slider.min = '0'; slider.max = '1'; slider.step = '0.1'; slider.value = '1';
    slider.oninput = () => requireSession().setPeerVolume(playerId, Number(slider.value));
    row.append(label, slider);
    volumes.append(row);
  });
  status.textContent = JSON.stringify(session.status, null, 2);
  if (mode === 'local') await session.addBot('Bot');
}
button('host', () => open('host'));
button('join', () => open('join'));
button('local', () => open('local'));
button('ready', async () => {
  const room = requireSession();
  const self = room.status.players.find(p => p.id === room.status.localPlayerId);
  if (!self) throw new Error('Aguardando host');
  await room.setReady(!self.isReady);
});
button('add-bot', async () => { await requireSession().addBot('Bot'); });
button('start', async () => { await requireSession().startGame({ target: Math.ceil(Math.random() * 10) }); });
button('send', async () => { await requireSession().dispatchAction({ guess: Number(get<HTMLInputElement>('guess').value) }); });
button('voice', async () => { await requireSession().enableVoice(); });
button('voice-off', async () => { await requireSession().disableVoice(); });
button('mute', async () => { await requireSession().toggleMute(); });
button('leave', async () => {
  const room = requireSession();
  await room.leave();
  session = undefined;
  volumes.replaceChildren();
  get<HTMLElement>('room').hidden = true;
});
