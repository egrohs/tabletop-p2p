import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalRoomSession } from '../src/network-engine/LocalRoomSession';
import { GuessNumberAdapter } from '../src/example/GuessNumberAdapter';
import { generateRoomCode, roomCodeFromUrl, roomUrl } from '../src/network-engine/RoomFactory';

type PeerContext = { peerId: string; userId: string; roles: string[] };
type MessageHandler = (data: string, context: PeerContext) => void;
class FakeRoom {
  peers = new Map<string, FakeRoom>();
  joinListeners: ((context: PeerContext) => void)[] = [];
  leaveListeners: ((context: PeerContext) => void)[] = [];
  handler?: MessageHandler;
  constructor(readonly id: string) {}
  getSelf() { return Promise.resolve({ peerId: this.id }); }
  getPeers() { return Object.fromEntries([...this.peers].map(([id]) => [id, {}])); }
  makeAction() {
    return {
      onMessage: (handler: MessageHandler) => { this.handler = handler; return () => {}; },
      send: async (data: string, options?: { target?: string }) => {
        const recipients = options?.target ? [this.peers.get(options.target)] : [...this.peers.values()];
        for (const recipient of recipients) {
          if (!recipient) throw new Error('disconnected');
          const target = recipient;
          queueMicrotask(() => target.handler?.(data, this.context()));
        }
      },
    };
  }
  context(): PeerContext { return { peerId: this.id, userId: this.id, roles: [] }; }
  onPeerJoin(handler: (context: PeerContext) => void) { this.joinListeners.push(handler); return () => {}; }
  onPeerLeave(handler: (context: PeerContext) => void) { this.leaveListeners.push(handler); return () => {}; }
  onPeerStream() { return () => {}; }
  onError() { return () => {}; }
  async addStream() {}
  removeStream() {}
  async leave() {
    for (const peer of this.peers.values()) {
      peer.peers.delete(this.id);
      peer.leaveListeners.forEach(listener => listener(this.context()));
    }
    this.peers.clear();
  }
}
const transport = vi.hoisted(() => ({ rooms: [] as FakeRoom[] }));
vi.mock('trystero', () => ({
  joinRoom: () => {
    const room = new FakeRoom(`peer-${transport.rooms.length + 1}`);
    transport.rooms.push(room);
    return room;
  },
}));
import { P2PRoomSession } from '../src/network-engine/P2PRoomSession';

function connect(a: FakeRoom, b: FakeRoom): void {
  a.peers.set(b.id, b);
  b.peers.set(a.id, a);
  a.joinListeners.forEach(listener => listener(b.context()));
  b.joinListeners.forEach(listener => listener(a.context()));
}

beforeEach(() => { transport.rooms = []; });

describe('room engine', () => {
  it('runs the same adapter locally, rejects invalid moves, and isolates views', async () => {
    const room = new LocalRoomSession(new GuessNumberAdapter(), 'Alice', () => null);
    await room.addBot('Bot');
    await room.startGame({ target: 7 });
    expect(room.status.view).toEqual({ turn: room.status.localPlayerId, winner: undefined });
    await expect(room.dispatchAction({ guess: 11 })).rejects.toThrow('Guess must');
    expect(room.status.tick).toBe(0);
    await room.dispatchAction({ guess: 7 });
    expect(room.status.result?.winnerIds).toEqual([room.status.localPlayerId]);
    expect(room.status.phase).toBe('finished');
    await room.leave();
  });

  it('lets a bot act using only its view', async () => {
    const bot = vi.fn((view: { turn: string }, id: string) => view.turn === id ? { guess: 7 } : null);
    const room = new LocalRoomSession(new GuessNumberAdapter(), 'Alice', bot);
    const botId = await room.addBot('Bot');
    await room.startGame({ target: 7 });
    await room.dispatchAction({ guess: 1 });
    await vi.waitFor(() => expect(room.status.phase).toBe('finished'));
    expect(room.status.result?.winnerIds).toEqual([botId]);
    expect(bot.mock.calls.some(([view]) => 'target' in view)).toBe(false);
    await room.leave();
  });

  it('synchronizes peers, validates turns, and migrates from a received snapshot', async () => {
    const adapter = new GuessNumberAdapter();
    const options = { appId: 'test', roomCode: 'ABCD', name: 'player', host: false };
    const host = await P2PRoomSession.create(adapter, { ...options, host: true });
    const one = await P2PRoomSession.create(adapter, options);
    const two = await P2PRoomSession.create(adapter, options);
    connect(transport.rooms[0], transport.rooms[1]);
    connect(transport.rooms[0], transport.rooms[2]);
    connect(transport.rooms[1], transport.rooms[2]);
    await vi.waitFor(() => {
      expect(one.status.players).toHaveLength(3);
      expect(two.status.players).toHaveLength(3);
    });
    await Promise.all([one.setReady(true), two.setReady(true)]);
    await vi.waitFor(() => expect(host.status.players.every(p => p.isReady)).toBe(true));
    await host.startGame({ target: 9 });
    await vi.waitFor(() => expect(one.status.phase).toBe('playing'));
    expect(one.status.view).not.toHaveProperty('target');
    const errors: string[] = [];
    one.on('error', error => errors.push(error.message));
    await one.dispatchAction({ guess: 9 });
    await vi.waitFor(() => expect(errors).toContain('Not your turn'));
    expect(host.status.tick).toBe(0);
    await host.dispatchAction({ guess: 1 });
    await vi.waitFor(() => {
      expect(one.status.tick).toBe(1);
      expect(two.status.tick).toBe(1);
    });
    await host.leave();
    await vi.waitFor(() => {
      expect(one.status.hostId).toBe('peer-2');
      expect(two.status.hostId).toBe('peer-2');
    });
    await one.dispatchAction({ guess: 9 });
    await vi.waitFor(() => expect(two.status.phase).toBe('finished'));
    expect(two.status.tick).toBe(3);
    expect(two.status.result?.winnerIds).toEqual(['peer-2']);
    await one.leave();
    await two.leave();
  });

  it('generates and parses four-letter invite codes', () => {
    for (let i = 0; i < 100; i++) expect(generateRoomCode()).toMatch(/^[A-Z]{4}$/);
    const url = roomUrl('ABCD', 'https://example.test/game?x=1');
    expect(roomCodeFromUrl(url)).toBe('ABCD');
    expect(roomCodeFromUrl('https://example.test/')).toBeNull();
    expect(() => roomCodeFromUrl('https://example.test/?room=abc')).toThrow();
  });
});
