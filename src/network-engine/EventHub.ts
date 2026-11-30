import type { RoomEvents } from './types';

export class EventHub<TView> {
  private listeners: { [K in keyof RoomEvents<TView>]: Set<(value: RoomEvents<TView>[K]) => void> } = {
    status: new Set(), error: new Set(), remoteStream: new Set(), speaking: new Set(),
  };

  on<K extends keyof RoomEvents<TView>>(event: K, listener: (value: RoomEvents<TView>[K]) => void): () => void {
    const set = this.listeners[event];
    set.add(listener);
    return () => set.delete(listener);
  }

  emit<K extends keyof RoomEvents<TView>>(event: K, value: RoomEvents<TView>[K]): void {
    this.listeners[event].forEach(listener => listener(value));
  }
}
