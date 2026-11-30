import { EventHub } from './EventHub';
import { WakeLock } from './WakeLock';
import type { Bot, GameAdapter, PlayerInfo, RoomEvents, RoomSession, RoomStatus } from './types';

export class LocalRoomSession<TState, TAction, TView, TConfig> implements RoomSession<TAction, TView, TConfig> {
  private readonly events = new EventHub<TView>();
  private readonly wakeLock = new WakeLock(error => this.events.emit('error', error));
  private state?: TState;
  private ended = false;
  private botGeneration = 0;
  private queue: Promise<void> = Promise.resolve();
  private current: RoomStatus<TView>;

  constructor(
    private readonly adapter: GameAdapter<TState, TAction, TView, TConfig>,
    name: string,
    private readonly bot?: Bot<TView, TAction>,
  ) {
    const id = crypto.randomUUID();
    this.current = {
      localPlayerId: id, hostId: id, phase: 'lobby', tick: 0,
      players: [{ id, name, isHost: true, isReady: true, isMuted: false, isBot: false }],
    };
  }

  get status(): RoomStatus<TView> { return structuredClone(this.current); }
  on<K extends keyof RoomEvents<TView>>(event: K, listener: (value: RoomEvents<TView>[K]) => void): () => void {
    return this.events.on(event, listener);
  }
  private publish(): void { this.events.emit('status', this.status); }
  private execute<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(() => {
      if (this.ended) throw new Error('Room is closed');
      return work();
    });
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }
  private ensureLobby(): void {
    if (this.ended || this.current.phase !== 'lobby') throw new Error('Room is not in the lobby');
  }

  async setReady(ready: boolean): Promise<void> {
    this.ensureLobby();
    this.current.players[0].isReady = ready;
    this.publish();
  }
  async addBot(name: string): Promise<string> {
    this.ensureLobby();
    if (!this.bot) throw new Error('Configure a bot before adding bot slots');
    if (this.current.players.length >= 5) throw new Error('Room is full');
    const id = crypto.randomUUID();
    this.current.players.push({ id, name, isHost: false, isReady: true, isMuted: true, isBot: true });
    this.publish();
    return id;
  }
  async removeBot(playerId: string): Promise<void> {
    this.ensureLobby();
    const index = this.current.players.findIndex(player => player.id === playerId && player.isBot);
    if (index < 0) throw new Error('Bot not found');
    this.current.players.splice(index, 1);
    this.publish();
  }
  async startGame(config: TConfig): Promise<void> {
    return this.execute(async () => {
      this.ensureLobby();
      if (this.current.players.length < 2 || !this.current.players.every(p => p.isReady)) {
        throw new Error('At least two ready players are required');
      }
      this.state = this.adapter.createInitialState(structuredClone(this.current.players), config);
      this.current.phase = 'playing';
      await this.update();
    });
  }
  async dispatchAction(action: TAction): Promise<void> {
    await this.execute(() => this.apply(this.current.localPlayerId, action));
  }
  private async apply(playerId: string, action: TAction): Promise<void> {
    if (this.ended || this.current.phase !== 'playing' || this.state === undefined) throw new Error('Game is not active');
    this.state = this.adapter.reduce(structuredClone(this.state), playerId, action);
    this.current.tick++;
    await this.update();
  }
  private async update(): Promise<void> {
    if (this.state === undefined) throw new Error('Missing game state');
    const result = this.adapter.isGameOver(structuredClone(this.state));
    this.current.view = this.adapter.getPlayerView(structuredClone(this.state), this.current.localPlayerId);
    this.current.result = result;
    if (result.finished) {
      this.current.phase = 'finished';
      await this.wakeLock.stop();
    } else {
      await this.wakeLock.start();
    }
    this.publish();
    this.runBots();
  }
  private runBots(): void {
    if (!this.bot || this.current.phase !== 'playing' || this.state === undefined) return;
    const generation = ++this.botGeneration;
    const state = structuredClone(this.state);
    const bot = this.bot;
    void (async () => {
      for (const player of this.current.players.filter(p => p.isBot)) {
        const action = await bot(this.adapter.getPlayerView(structuredClone(state), player.id), player.id);
        if (action !== null) {
          if (this.ended) return;
          await this.execute(async () => {
            if (generation === this.botGeneration) await this.apply(player.id, action);
          });
          return;
        }
        if (generation !== this.botGeneration || this.ended) return;
      }
    })().catch(error => this.events.emit('error', error instanceof Error ? error : new Error(String(error))));
  }
  async enableVoice(): Promise<void> { throw new Error('Voice is unavailable in a local room'); }
  async disableVoice(): Promise<void> {}
  async toggleMute(): Promise<boolean> { throw new Error('Voice is unavailable in a local room'); }
  setPeerVolume(): void { throw new Error('Voice is unavailable in a local room'); }
  async leave(): Promise<void> {
    this.ended = true;
    this.botGeneration++;
    await this.wakeLock.stop();
  }
}
