import { joinRoom, type Room } from 'trystero';
import { EventHub } from './EventHub';
import { VoiceManager } from './VoiceManager';
import { WakeLock } from './WakeLock';
import type { Bot, GameAdapter, GameResult, PlayerInfo, RoomEvents, RoomPhase, RoomSession, RoomStatus } from './types';

type Message =
  | { kind: 'hello'; name: string }
  | { kind: 'ready'; ready: boolean }
  | { kind: 'mute'; muted: boolean }
  | { kind: 'action'; action: unknown }
  | { kind: 'rejected'; reason: string }
  | { kind: 'sync'; hostId: string; players: PlayerInfo[]; phase: RoomPhase; tick: number;
      revision: number; snapshot?: string; view?: unknown; result?: GameResult };

export interface OnlineOptions<TView, TAction> {
  appId: string;
  roomCode: string;
  name: string;
  host: boolean;
  password?: string;
  bot?: Bot<TView, TAction>;
  rtcConfig?: RTCConfiguration;
}

export class P2PRoomSession<TState, TAction, TView, TConfig> implements RoomSession<TAction, TView, TConfig> {
  private readonly events = new EventHub<TView>();
  private readonly wakeLock = new WakeLock(error => this.events.emit('error', error));
  private readonly channel;
  private readonly voice: VoiceManager;
  private readonly subscriptions: (() => void)[] = [];
  private state?: TState;
  private snapshot?: string;
  private revision = 0;
  private botGeneration = 0;
  private closed = false;
  private queue: Promise<void> = Promise.resolve();
  private current: RoomStatus<TView>;

  private constructor(
    private readonly room: Room,
    private readonly adapter: GameAdapter<TState, TAction, TView, TConfig>,
    private readonly options: OnlineOptions<TView, TAction>,
    id: string,
  ) {
    const self: PlayerInfo = { id, name: options.name, isHost: options.host, isReady: options.host, isMuted: false, isBot: false };
    this.current = { localPlayerId: id, hostId: options.host ? id : '', players: options.host ? [self] : [], phase: 'lobby', tick: 0 };
    this.channel = room.makeAction<string>('room-engine-v1');
    this.voice = new VoiceManager(
      room,
      (playerId, stream) => this.events.emit('remoteStream', { playerId, stream }),
      (playerId, speaking) => this.events.emit('speaking', { playerId, speaking }),
      error => this.events.emit('error', error),
    );
    this.subscriptions.push(
      this.channel.onMessage((data, { peerId }) => this.enqueue(() => this.receive(data, peerId))),
      room.onPeerJoin(({ peerId }) => {
        this.send({ kind: 'hello', name: options.name }, peerId);
      }, { replay: true }),
      room.onPeerLeave(({ peerId }) => this.enqueue(() => this.peerLeft(peerId))),
      room.onError(error => this.report(new Error(`${error.code}: ${error.message}`))),
    );
  }

  static async create<TState, TAction, TView, TConfig>(
    adapter: GameAdapter<TState, TAction, TView, TConfig>,
    options: OnlineOptions<TView, TAction>,
  ): Promise<P2PRoomSession<TState, TAction, TView, TConfig>> {
    if (!/^[A-Z]{4}$/.test(options.roomCode)) throw new Error('Room code must contain four uppercase letters');
    const room = joinRoom({
      appId: options.appId, identity: 'none', maxUsers: 5,
      ...(options.password ? { password: options.password } : {}),
      ...(options.rtcConfig ? { rtcConfig: options.rtcConfig } : {}),
    }, options.roomCode);
    try {
      const { peerId } = await room.getSelf();
      return new P2PRoomSession(room, adapter, options, peerId);
    } catch (error) {
      await room.leave();
      throw error;
    }
  }

  get status(): RoomStatus<TView> { return structuredClone(this.current); }
  on<K extends keyof RoomEvents<TView>>(event: K, listener: (value: RoomEvents<TView>[K]) => void): () => void {
    return this.events.on(event, listener);
  }
  private publish(): void { this.events.emit('status', this.status); }
  private report(error: unknown): void {
    this.events.emit('error', error instanceof Error ? error : new Error(String(error)));
  }
  private enqueue(work: () => Promise<void>): void {
    void this.execute(work).catch(error => this.report(error));
  }
  private execute<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(() => {
      if (this.closed) throw new Error('Room is closed');
      return work();
    });
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }
  private send(message: Message, target?: string): void {
    void this.channel.send(JSON.stringify(message), target ? { target } : undefined).catch(error => this.report(error));
  }
  private get isHost(): boolean { return this.current.hostId === this.current.localPlayerId; }
  private requireHostLobby(): void {
    if (this.closed || !this.isHost || this.current.phase !== 'lobby') throw new Error('Only the host can change the lobby');
  }
  private async receive(data: string, peerId: string): Promise<void> {
    let message: Message;
    try {
      message = JSON.parse(data) as Message;
      if (!message || typeof message !== 'object' || typeof message.kind !== 'string') throw new Error('Invalid message');
    } catch {
      throw new Error(`Invalid message from ${peerId}`);
    }
    if (message.kind === 'hello') {
      if (!this.isHost) return;
      if (typeof message.name !== 'string' || !message.name.trim() || message.name.length > 80) throw new Error('Invalid player name');
      if (!this.current.players.some(p => p.id === peerId)) {
        if (this.current.phase !== 'lobby' || this.current.players.length >= 5) {
          this.send({ kind: 'rejected', reason: 'Room is full or the game has already started' }, peerId);
          return;
        }
        this.current.players.push({ id: peerId, name: message.name, isHost: false, isReady: false, isMuted: false, isBot: false });
        await this.broadcast();
      } else {
        this.sendSync(peerId);
      }
      return;
    }
    if (message.kind === 'rejected') {
      if (!this.current.hostId || peerId === this.current.hostId) this.report(new Error(message.reason));
      return;
    }
    if (message.kind === 'sync') {
      if (this.isHost || peerId !== message.hostId || (this.current.hostId && peerId !== this.current.hostId)) return;
      if (!Number.isSafeInteger(message.tick) || !Number.isSafeInteger(message.revision) || message.revision < this.revision ||
          !Array.isArray(message.players) || !message.players.some(p => p.id === this.current.localPlayerId) ||
          !['lobby', 'playing', 'finished'].includes(message.phase)) throw new Error('Invalid room snapshot');
      if (message.phase !== 'lobby' && typeof message.snapshot !== 'string') throw new Error('Missing migration snapshot');
      this.revision = message.revision;
      this.snapshot = message.snapshot;
      this.current = {
        localPlayerId: this.current.localPlayerId, hostId: message.hostId, players: message.players,
        phase: message.phase, tick: message.tick, view: message.view as TView | undefined, result: message.result,
      };
      if (message.phase === 'playing') await this.wakeLock.start();
      else await this.wakeLock.stop();
      this.publish();
      return;
    }
    if (!this.isHost) return;
    const player = this.current.players.find(p => p.id === peerId && !p.isBot);
    if (!player) return;
    if (message.kind === 'ready') {
      if (this.current.phase !== 'lobby' || typeof message.ready !== 'boolean') return;
      player.isReady = message.ready;
      await this.broadcast();
    } else if (message.kind === 'mute') {
      if (typeof message.muted !== 'boolean') return;
      player.isMuted = message.muted;
      await this.broadcast();
    } else if (message.kind === 'action') {
      try {
        await this.apply(peerId, message.action as TAction);
      } catch (error) {
        this.send({ kind: 'rejected', reason: error instanceof Error ? error.message : String(error) }, peerId);
        this.report(error);
      }
    }
  }
  private async peerLeft(peerId: string): Promise<void> {
    if (!this.current.players.some(p => p.id === peerId)) return;
    this.current.players = this.current.players.filter(p => p.id !== peerId);
    if (peerId !== this.current.hostId) {
      if (this.isHost && this.state !== undefined && this.current.phase === 'playing' && this.adapter.onPlayerLeave) {
        this.applyDeparture(peerId);
        await this.update();
      } else if (this.isHost) await this.broadcast();
      else this.publish();
      return;
    }
    const connected = new Set([this.current.localPlayerId, ...Object.keys(this.room.getPeers())]);
    const next = this.current.players.filter(p => !p.isBot && connected.has(p.id)).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)[0];
    if (!next) throw new Error('No eligible host remains');
    this.current.hostId = next.id;
    this.current.players.forEach(p => { p.isHost = p.id === next.id; });
    if (this.isHost) {
      if (this.current.players.some(p => p.isBot) && !this.options.bot) {
        this.report(new Error('The new host has no bot implementation'));
      }
      if (this.current.phase !== 'lobby') {
        if (!this.snapshot) throw new Error('Cannot migrate: no state snapshot was received');
        this.state = JSON.parse(this.snapshot) as TState;
      }
      if (this.state !== undefined && this.current.phase === 'playing' && this.adapter.onPlayerLeave) {
        this.applyDeparture(peerId);
        await this.update();
      } else {
        await this.broadcast();
        this.runBots();
      }
    } else {
      this.publish();
      this.send({ kind: 'hello', name: this.options.name }, next.id);
    }
  }
  private applyDeparture(playerId: string): void {
    if (this.state === undefined || !this.adapter.onPlayerLeave) throw new Error('Cannot apply player departure');
    const next = this.adapter.onPlayerLeave(structuredClone(this.state), playerId);
    if (JSON.stringify(next) === undefined) throw new Error('Game state must be JSON serializable');
    this.state = next;
    this.current.tick++;
  }

  private sendSync(peerId: string): void {
    const view = this.state === undefined ? undefined : this.adapter.getPlayerView(structuredClone(this.state), peerId);
    this.send({
      kind: 'sync', hostId: this.current.hostId, players: structuredClone(this.current.players),
      phase: this.current.phase, tick: this.current.tick, revision: this.revision,
      snapshot: this.snapshot, view, result: this.current.result,
    }, peerId);
  }
  private async broadcast(): Promise<void> {
    this.revision++;
    if (this.state !== undefined) {
      const snapshot = JSON.stringify(this.state);
      if (snapshot === undefined) throw new Error('Game state must be JSON serializable');
      this.snapshot = snapshot;
      this.current.view = this.adapter.getPlayerView(structuredClone(this.state), this.current.localPlayerId);
    }
    this.publish();
    for (const player of this.current.players) {
      if (!player.isBot && player.id !== this.current.localPlayerId) this.sendSync(player.id);
    }
  }
  async setReady(ready: boolean): Promise<void> {
    return this.execute(async () => {
      if (this.closed || this.current.phase !== 'lobby') throw new Error('Room is not in the lobby');
      if (!this.current.hostId) throw new Error('Host has not been discovered');
      if (!this.isHost) { this.send({ kind: 'ready', ready }, this.current.hostId); return; }
      const self = this.current.players.find(p => p.id === this.current.localPlayerId);
      if (!self) throw new Error('Local player not found');
      self.isReady = ready;
      await this.broadcast();
    });
  }
  async addBot(name: string): Promise<string> {
    return this.execute(async () => {
      this.requireHostLobby();
      if (!this.options.bot) throw new Error('Configure a bot on every peer before adding bot slots');
      if (this.current.players.length >= 5) throw new Error('Room is full');
      const id = crypto.randomUUID();
      this.current.players.push({ id, name, isHost: false, isReady: true, isMuted: true, isBot: true });
      await this.broadcast();
      return id;
    });
  }
  async removeBot(playerId: string): Promise<void> {
    return this.execute(async () => {
      this.requireHostLobby();
      const index = this.current.players.findIndex(p => p.id === playerId && p.isBot);
      if (index < 0) throw new Error('Bot not found');
      this.current.players.splice(index, 1);
      await this.broadcast();
    });
  }
  async startGame(config: TConfig): Promise<void> {
    return this.execute(async () => {
      this.requireHostLobby();
      if (this.current.players.length < 2 || !this.current.players.every(p => p.isReady)) throw new Error('At least two ready players are required');
      const initial = this.adapter.createInitialState(structuredClone(this.current.players), config);
      if (JSON.stringify(initial) === undefined) throw new Error('Game state must be JSON serializable');
      this.state = initial;
      this.current.phase = 'playing';
      await this.update();
    });
  }
  async dispatchAction(action: TAction): Promise<void> {
    return this.execute(async () => {
      if (this.closed || this.current.phase !== 'playing') throw new Error('Game is not active');
      if (!this.isHost) {
        if (!this.current.hostId) throw new Error('Host has not been discovered');
        this.send({ kind: 'action', action }, this.current.hostId);
        return;
      }
      await this.apply(this.current.localPlayerId, action);
    });
  }
  private async apply(playerId: string, action: TAction): Promise<void> {
    if (this.closed || !this.isHost || this.current.phase !== 'playing' || this.state === undefined) throw new Error('Game is not active on this host');
    const next = this.adapter.reduce(structuredClone(this.state), playerId, action);
    if (JSON.stringify(next) === undefined) throw new Error('Game state must be JSON serializable');
    this.state = next;
    this.current.tick++;
    await this.update();
  }
  private async update(): Promise<void> {
    if (this.state === undefined) throw new Error('Missing game state');
    const result = this.adapter.isGameOver(structuredClone(this.state));
    this.current.result = result;
    if (result.finished) {
      this.current.phase = 'finished';
      await this.wakeLock.stop();
    } else {
      await this.wakeLock.start();
    }
    await this.broadcast();
    this.runBots();
  }
  private runBots(): void {
    if (!this.isHost || !this.options.bot || this.current.phase !== 'playing' || this.state === undefined) return;
    const generation = ++this.botGeneration;
    const state = structuredClone(this.state);
    const bot = this.options.bot;
    void (async () => {
      for (const player of this.current.players.filter(p => p.isBot)) {
        const action = await bot(this.adapter.getPlayerView(structuredClone(state), player.id), player.id);
        if (action !== null) {
          if (this.closed) return;
          await this.execute(async () => {
            if (generation === this.botGeneration && this.isHost) await this.apply(player.id, action);
          });
          return;
        }
        if (generation !== this.botGeneration || this.closed || !this.isHost) return;
      }
    })().catch(error => this.report(error));
  }
  async enableVoice(): Promise<void> { await this.voice.enableVoice(); }
  async disableVoice(): Promise<void> { await this.voice.disableVoice(); }
  async toggleMute(): Promise<boolean> {
    return this.execute(async () => {
      const muted = this.voice.toggleMute();
      if (this.isHost) {
        const self = this.current.players.find(p => p.id === this.current.localPlayerId);
        if (self) { self.isMuted = muted; await this.broadcast(); }
      } else if (this.current.hostId) this.send({ kind: 'mute', muted }, this.current.hostId);
      return muted;
    });
  }
  setPeerVolume(playerId: string, volume: number): void { this.voice.setPeerVolume(playerId, volume); }
  async leave(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.botGeneration++;
    this.subscriptions.forEach(unsubscribe => unsubscribe());
    try {
      await this.voice.close();
    } finally {
      try { await this.wakeLock.stop(); } finally { await this.room.leave(); }
    }
  }
}
