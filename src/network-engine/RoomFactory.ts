import { LocalRoomSession } from './LocalRoomSession';
import { P2PRoomSession, type OnlineOptions } from './P2PRoomSession';
import type { Bot, GameAdapter, RoomSession } from './types';

export type RoomOptions<TView, TAction> =
  | { mode: 'local'; name: string; bot?: Bot<TView, TAction> }
  | ({ mode: 'online' } & OnlineOptions<TView, TAction>);

export async function createRoom<TState, TAction, TView, TConfig>(
  adapter: GameAdapter<TState, TAction, TView, TConfig>,
  options: RoomOptions<TView, TAction>,
): Promise<RoomSession<TAction, TView, TConfig>> {
  if (!options.name.trim() || options.name.length > 80) throw new Error('Name must contain 1 to 80 characters');
  if (options.mode === 'local') return new LocalRoomSession(adapter, options.name, options.bot);
  return P2PRoomSession.create(adapter, options);
}

export function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let code = '';
  const bytes = new Uint8Array(8);
  while (code.length < 4) {
    crypto.getRandomValues(bytes);
    for (const byte of bytes) {
      if (byte < 234) code += alphabet[byte % 26];
      if (code.length === 4) break;
    }
  }
  return code;
}

export function roomCodeFromUrl(url: string | URL = window.location.href): string | null {
  const code = new URL(url).searchParams.get('room');
  if (code === null) return null;
  if (!/^[A-Z]{4}$/.test(code)) throw new Error('Invalid room code in URL');
  return code;
}

export function roomUrl(code: string, url: string | URL = window.location.href): string {
  if (!/^[A-Z]{4}$/.test(code)) throw new Error('Invalid room code');
  const result = new URL(url);
  result.searchParams.set('room', code);
  return result.toString();
}
