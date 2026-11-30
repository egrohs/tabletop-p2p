# P2P Room Engine

Motor TypeScript independente de UI em `src/network-engine`, com a mesma interface para salas locais e online. O exemplo `GuessNumberAdapter` demonstra um jogo em turnos; não há dependência das regras de Bomb Busters.

## Protótipo de desarme cooperativo

No celular, jogue com o aparelho na horizontal. Cada suporte aparece em uma fileira própria, ordenada do início ao fim. Com dois jogadores, ambos têm dois suportes; com três, o primeiro jogador tem dois; com quatro ou cinco, cada um tem um suporte. O detector exige dois alvos da mesma fileira.
As mãos de todos os colegas ficam visíveis ao mesmo tempo, empilhadas acima da sua, sem abas.
Os fios não resolvidos dos colegas têm campos de notas privadas abaixo deles; o toque longo e o lápis também permitem anotações rápidas. Se as mãos não couberem na altura disponível, a área dos colegas permite rolagem.
Após consumir o detector, a seleção volta automaticamente ao corte normal de um alvo, inclusive quando a tentativa erra.
O histórico identifica quem atingiu um fio vermelho, inclusive bots. Ao terminar, **Reiniciar** abre um novo lobby solo com bot; no online, volta à entrada para criar ou entrar em outra sala.
Durante a partida, o ponteiro usa uma versão de 32 px de `alicate.webp`; fios ocultos usam `wire.webp` como fundo.
As tentativas locais de corte (par, detector ou solo) reproduzem `cutting-wire.mp3`; quando o contador de erros aumenta, a interface reproduz `error.mp3`. Se o corte encerrar a partida em derrota, `bomb.mp3` tem prioridade sobre o som de erro. O navegador pode exigir interação com a página para permitir áudio.

Execute `npm run dev` e abra `/game.html`. A tela React oferece modo solo com bot e salas online; compartilhe o link, marque os clientes como prontos e inicie pelo host. Cada jogador escolhe sua pista inicial; no seu turno, selecione um fio azul ou amarelo próprio e um alvo para tentar um par. O detector permite selecionar dois alvos no mesmo suporte uma vez por jogador; quando necessário, o alvo escolhe qual fio cortar ou indicar. O corte solo exige que todos os fios azuis restantes de um valor estejam na sua mão, em quantidade de dois ou quatro. Para amarelos, é necessário possuir todos os amarelos restantes em jogo, em quantidade par; ter apenas dois não basta se houver outros com os colegas. A GUI e o bot confirmam isso pelo total público de amarelos menos os já cortados, inclusive no sandbox. Missões com quantidade oculta de amarelos ("X de Y") ainda não são suportadas; sem total público, o bot não assume que possui todos. Só é possível revelar vermelhos quando não restam outros fios na mão. As anotações nos suportes dos colegas ficam apenas na memória da própria interface.

Esta é uma **experiência simplificada**, não o jogo comercial completo: o catálogo contém apenas um cenário de demonstração, não as missões oficiais 1–8; faltam os demais equipamentos, as opções parcialmente conhecidas de fios e a configuração oficial do detonador. O limite de erros continua configurado pelo cenário. Os bots usam pistas públicas e a ordenação dos fios para escolher jogadas, mas podem arriscar e perder; não são um solucionador exaustivo. Uma desconexão durante a partida encerra a operação. O layout não utiliza as imagens ou textos do manual.

A mesma ressalva de privacidade da engine se aplica: em salas online, os snapshots para migração incluem o estado completo. Embora a interface oculte os fios dos colegas, participantes podem inspecioná-los no tráfego ou na memória. Use somente entre participantes confiáveis.

## Demonstração

Requer Node.js 22 ou superior. Execute `npm install` e `npm run dev`. Abra o endereço exibido em duas abas do navegador: na primeira, clique em **Criar sala**; na segunda, abra o link de convite ou informe o código e clique em **Entrar**. Marque o segundo jogador como **Pronto**, inicie a partida pelo host e ative a voz nas duas abas. Para solo, use **Solo com bot**. O volume de cada peer aparece quando seu áudio chega.

No celular, use HTTPS: microfone, WebRTC e wake lock precisam de contexto seguro (localhost também é permitido). Permita o microfone e interaja com a página para liberar a reprodução de áudio. Para testar em dispositivos diferentes, publique a aplicação em HTTPS ou use uma origem HTTPS acessível por ambos. `npm run build` gera a aplicação; `npm test` executa os testes.

## Publicação no GitHub Pages

O workflow `.github/workflows/deploy-pages.yml` publica o projeto `egrohs/tabletop-p2p` a cada push para `main` ou `master`, ou manualmente pela aba **Actions**. No repositório, abra **Settings > Pages > Build and deployment > Source** e selecione **GitHub Actions** antes de executar a primeira publicação.

O workflow usa Node.js 22, instala dependências com `npm ci`, executa os testes e gera o site com `npm run build -- --base=/tabletop-p2p/`, sem alterar a configuração do servidor local. Após enviar os arquivos ao GitHub e concluir o deploy, o jogo estará em **https://egrohs.github.io/tabletop-p2p/game.html**. Abra esse endereço no PC ou celular, crie a sala e compartilhe o convite. O site é servido por HTTPS; não é necessário túnel nem manter o servidor Vite ligado.

## Integração

Implemente `GameAdapter<TState, TAction, TView, TConfig>` e crie uma sala com `createRoom(adapter, options)`. A criação é assíncrona; leia `room.status` inicialmente e use `room.on('status', listener)` para atualizações e `room.on('error', listener)` para erros assíncronos. `on` retorna uma função para remover o listener. Use `setReady`, `startGame`, `dispatchAction`, `addBot` e `removeBot`; encerre com `await room.leave()`.

```ts
const room = await createRoom(adapter, {
  mode: 'online', appId: 'seu-aplicativo-v1', roomCode: 'ABCD',
  name: 'Ana', host: true, bot,
});
const unsubscribe = room.on('status', status => render(status));
room.on('error', error => showError(error));
// Depois de configurar o lobby e receber os jogadores:
await room.startGame(config);
// Ao desmontar a UI:
unsubscribe();
await room.leave();
```

Para modo local, use `{ mode: 'local', name, bot }`. Bots recebem somente `TView` e retornam uma ação ou `null`; configure a mesma implementação em **todos** os peers que possam tornar-se host. Slots de bot só podem ser alterados no lobby. O host inicia com 2 a 5 participantes, todos prontos. A engine rejeita entrada após o início e não implementa reconexão de assento: IDs online são efêmeros por aba. O callback opcional `onPlayerLeave(state, playerId)` permite ao adapter ajustar turnos, substituir ou terminar a partida quando alguém sai. Sem esse callback, o estado do jogo não é alterado automaticamente e pode continuar referenciando o jogador desconectado.

Os estados, ações, views e configuração para online devem ser dados JSON serializáveis e compatíveis com `structuredClone`; não use classes, `Map`, `Date`, `BigInt`, ciclos ou valores `undefined` que precisem sobreviver ao transporte. `reduce` deve validar regras e rejeitar jogadas inválidas lançando um erro; não deve mutar recursos externos. No online, `dispatchAction` do cliente solicita o envio, mas não confirma a entrega nem a aceitação: acompanhe `status` e `error`. O processamento do host é serializado; `tick` aumenta quando o estado muda, inclusive no gancho de saída.

`enableVoice()` solicita o microfone; `disableVoice()` interrompe as faixas e `toggleMute()` retorna o novo estado. `setPeerVolume(id, volume)` aceita valores de 0 a 1 após o stream chegar. `remoteStream` e `speaking` são eventos para a UI. O `VoiceManager` já reproduz o áudio remoto; não reproduza o mesmo stream outra vez. A permissão, autoplay e falhas são reportados à UI. A voz continua sendo recebida mesmo com o microfone local desativado.

`generateRoomCode()`, `roomCodeFromUrl()` e `roomUrl()` fornecem o código e o convite `?room=ABCD`. O Trystero 0.27 exporta Nostr no pacote principal `trystero`; a descoberta usa relays públicos e os dados e áudio trafegam por WebRTC. Pode ser necessário fornecer `rtcConfig` com servidores STUN/TURN próprios para redes restritivas. O código de quatro letras tem apenas 456.976 possibilidades: não é uma credencial. Para salas privadas, configure também uma senha forte e compartilhe-a por canal seguro; os dois lados devem informar o mesmo `password`.

## Limites de segurança e continuidade

**A migração foi priorizada sobre o sigilo entre jogadores.** Cada atualização envia a view filtrada individualmente **e uma cópia JSON do estado completo a cada participante**, protegida em trânsito pelo WebRTC, mas legível pelo próprio participante. O snapshot não é cifrado com uma chave inacessível aos clientes. Logo, `getPlayerView` evita exposição na UI normal, mas não impede um jogador de inspecionar segredos, inclusive o número do exemplo. Não use esta configuração para jogos competitivos com informações ocultas; um servidor autoritativo ou outro mecanismo confiável seria necessário.

O host é autoritativo apenas enquanto todos seguem o protocolo: não há autenticação de identidade, prevenção de host malicioso, consenso, proteção contra partição ou moderação. Convites previsíveis e conexões não autorizadas também podem expor voz; uma senha forte é essencial quando a privacidade importa. A capacidade de conexão do Trystero é consultiva, não uma garantia de segurança.

Na saída do host, cada peer elege o menor ID humano conectado e o novo host restaura seu snapshot mais recente. **Não há confirmação distribuída de snapshots nem garantia de zero perda**: uma queda durante transmissão pode perder atualizações, e diferenças na percepção de conectividade podem causar eleições divergentes. A migração exige que os peers remanescentes estejam conectados entre si e tenham recebido um snapshot. Não há recuperação se todos saírem; os dados ficam apenas em memória.

O wake lock de tela é solicitado durante a partida e novamente após retorno à aba, quando suportado; falhas são emitidas como `error`. Nem wake lock nem áudio impedem que o sistema operacional suspenda a aba, o navegador ou a conexão, particularmente em dispositivos móveis.
