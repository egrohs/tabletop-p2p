import type { Room } from 'trystero';

export class VoiceManager {
  private stream?: MediaStream;
  private context?: AudioContext;
  private readonly remotes = new Map<string, { audio: HTMLAudioElement; source: MediaStreamAudioSourceNode; timer: number }>();
  private muted = false;
  private closed = false;
  private generation = 0;
  private readonly unsubscribe: (() => void)[];

  constructor(
    private readonly room: Room,
    private readonly emitStream: (peerId: string, stream: MediaStream) => void,
    private readonly emitSpeaking: (peerId: string, speaking: boolean) => void,
    private readonly onError: (error: Error) => void,
  ) {
    this.unsubscribe = [
      room.onPeerStream((stream, { peerId }) => this.receive(peerId, stream)),
      room.onPeerJoin(({ peerId }) => {
        if (this.stream) void this.room.addStream(this.stream, { target: peerId }).catch(e => this.report(e));
      }),
      room.onPeerLeave(({ peerId }) => this.removePeer(peerId)),
    ];
  }

  private report(error: unknown): void {
    this.onError(error instanceof Error ? error : new Error(String(error)));
  }

  async enableVoice(): Promise<void> {
    if (this.closed) throw new Error('Voice manager is closed');
    if (this.stream) return;
    const generation = ++this.generation;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: false,
    });
    if (this.closed || generation !== this.generation) {
      stream.getTracks().forEach(track => track.stop());
      throw new Error('Voice activation was cancelled');
    }
    this.stream = stream;
    stream.getAudioTracks().forEach(track => { track.enabled = !this.muted; });
    try {
      await this.room.addStream(stream);
    } catch (error) {
      this.stream = undefined;
      stream.getTracks().forEach(track => track.stop());
      throw error;
    }
  }

  async disableVoice(): Promise<void> {
    ++this.generation;
    if (!this.stream) return;
    const stream = this.stream;
    this.stream = undefined;
    try {
      this.room.removeStream(stream);
    } finally {
      stream.getTracks().forEach(track => track.stop());
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.stream?.getAudioTracks().forEach(track => { track.enabled = !this.muted; });
    return this.muted;
  }

  setPeerVolume(peerId: string, volume: number): void {
    if (!Number.isFinite(volume) || volume < 0 || volume > 1) throw new RangeError('Volume must be between 0 and 1');
    const remote = this.remotes.get(peerId);
    if (!remote) throw new Error('No remote stream for player');
    remote.audio.volume = volume;
  }

  private receive(peerId: string, stream: MediaStream): void {
    this.removePeer(peerId);
    try {
      const audio = new Audio();
      audio.srcObject = stream;
      audio.autoplay = true;
      void audio.play().catch(e => this.report(e));
      this.context ??= new AudioContext();
      void this.context.resume().catch(e => this.report(e));
      const source = this.context.createMediaStreamSource(stream);
      const analyser = this.context.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      let speaking = false;
      const timer = window.setInterval(() => {
        analyser.getByteTimeDomainData(samples);
        const rms = Math.sqrt(samples.reduce((sum, n) => sum + ((n - 128) / 128) ** 2, 0) / samples.length);
        const next = rms > 0.035;
        if (next !== speaking) {
          speaking = next;
          this.emitSpeaking(peerId, next);
        }
      }, 200);
      this.remotes.set(peerId, { audio, source, timer });
      this.emitStream(peerId, stream);
    } catch (error) {
      this.report(error);
    }
  }

  private removePeer(peerId: string): void {
    const remote = this.remotes.get(peerId);
    if (!remote) return;
    window.clearInterval(remote.timer);
    remote.source.disconnect();
    remote.audio.pause();
    remote.audio.srcObject = null;
    this.remotes.delete(peerId);
    this.emitSpeaking(peerId, false);
  }

  async close(): Promise<void> {
    this.closed = true;
    this.unsubscribe.forEach(unsubscribe => unsubscribe());
    try {
      await this.disableVoice();
    } finally {
      [...this.remotes.keys()].forEach(peerId => this.removePeer(peerId));
      if (this.context) await this.context.close();
    }
  }
}
