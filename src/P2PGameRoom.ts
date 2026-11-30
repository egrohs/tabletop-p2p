// p2p-room-engine/RoomEngine.ts
import { joinRoom, Room } from 'trystero/nostr'; // Zero backend: usa relays públicos gratuitos

export interface GameAdapter<TState, TAction, TView> {
    createInitialState(playerIds: string[]): TState;
    reduce(state: TState, playerId: string, action: TAction): TState;
    getPlayerView(state: TState, playerId: string): TView;
}

export class P2PGameRoom<TState, TAction, TView> {
    private room: Room;
    private isHost: boolean;
    private state!: TState;
    private localStream?: MediaStream;

    constructor(
        appId: string,
        roomCode: string,
        isHost: boolean,
        private adapter: GameAdapter<TState, TAction, TView>,
        private onViewUpdate: (view: TView) => void,
        private onRemoteAudio: (peerId: string, stream: MediaStream) => void
    ) {
        this.isHost = isHost;
        this.room = joinRoom({ appId }, roomCode);
        this.setupDataChannels();
    }

    // 1. Liga a voz dentro do jogo (mantém a conexão P2P viva no celular/PC)
    async enableVoiceChat() {
        this.localStream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
            video: false,
        });

        this.room.addStream(this.localStream);
        this.room.onPeerStream((stream, peerId) => {
            this.onRemoteAudio(peerId, stream); // Basta plugar num <audio autoPlay />
        });
    }

    toggleMute(muted: boolean) {
        this.localStream?.getAudioTracks().forEach((track) => (track.enabled = !muted));
    }

    // 2. Canal de Dados (Ações do Cliente -> Host -> Estado Filtrado)
    private setupDataChannels() {
        const [sendAction, onAction] = this.room.makeAction<TAction>('game_action');
        const [sendView, onView] = this.room.makeAction<TView>('state_view');

        // Cliente recebe apenas a sua visão filtrada (ex: fios ocultos mascarados)
        onView((view) => this.onViewUpdate(view));

        // Host processa a jogada e distribui a visão individual de cada jogador
        if (this.isHost) {
            onAction((action, senderId) => {
                this.state = this.adapter.reduce(this.state, senderId, action);
                this.broadcastViews(sendView);
            });
        }

        this.dispatchAction = (action: TAction) => {
            if (this.isHost) {
                this.state = this.adapter.reduce(this.state, 'HOST', action);
                this.broadcastViews(sendView);
            } else {
                sendAction(action);
            }
        };
    }

    public dispatchAction!: (action: TAction) => void;

    public startGame(playerIds: string[]) {
        if (!this.isHost) return;
        this.state = this.adapter.createInitialState(playerIds);
        const [sendView] = this.room.makeAction<TView>('state_view');
        this.broadcastViews(sendView);
    }

    private broadcastViews(sendView: (view: TView, peerId?: string) => void) {
        // Atualiza a tela do próprio Host
        this.onViewUpdate(this.adapter.getPlayerView(this.state, 'HOST'));

        // Envia para cada cliente APENAS o que ele tem permissão para ver
        Object.keys(this.room.getPeers()).forEach((peerId) => {
            const filteredView = this.adapter.getPlayerView(this.state, peerId);
            sendView(filteredView, peerId);
        });
    }
}