import type { BombBustersAction, BombBustersState, PlayerState, Wire } from './types';

function playerById(state: BombBustersState, id: string): PlayerState {
  const player = state.players.find(p => p.id === id);
  if (!player) throw new Error('Jogador não encontrado');
  return player;
}
function wireById(player: PlayerState, id: string): Wire {
  const wire = player.stand.wires.find(w => w.id === id);
  if (!wire || wire.cut) throw new Error('Fio indisponível');
  return wire;
}
function note(state: BombBustersState, text: string): void {
  state.log = [...state.log, text].slice(-20);
}
function finishTurn(state: BombBustersState): void {
  if (!state.players.some(p => p.stand.wires.some(w => w.color === 'blue' && !w.cut))) {
    state.phase = 'won';
    state.reason = 'Todos os fios azuis foram cortados.';
  } else if (state.mistakes >= state.mission.mistakesAllowed) {
    state.phase = 'lost';
    state.reason = 'O limite de erros foi atingido.';
  } else {
    do {
      state.turn = (state.turn + 1) % state.players.length;
    } while (!state.players[state.turn].stand.wires.some(w => w.color === 'blue' && !w.cut));
  }
}

export function reduceGame(original: BombBustersState, playerId: string, action: BombBustersAction): BombBustersState {
  if (original.phase !== 'playing') throw new Error('A partida terminou');
  if (original.players[original.turn]?.id !== playerId) throw new Error('Aguarde seu turno');
  if (!action || typeof action !== 'object') throw new Error('Ação inválida');
  const state = structuredClone(original);
  const player = playerById(state, playerId);
  if (action.type === 'double' || action.type === 'detector') {
    const own = wireById(player, action.ownWireId);
    if (own.color !== 'blue') throw new Error('Escolha um fio azul próprio');
    const target = playerById(state, action.targetPlayerId);
    if (target.id === player.id) throw new Error('Escolha outro jogador');
    const ids = action.type === 'double' ? [action.targetWireId] : action.targetWireIds;
    if (!Array.isArray(ids) || (action.type === 'detector' && (ids.length !== 2 || ids[0] === ids[1]))) {
      throw new Error('Selecione dois fios distintos');
    }
    if (action.type === 'detector' && !player.detectorAvailable) throw new Error('Detector já utilizado');
    const candidates = ids.map(id => wireById(target, id));
    if (action.type === 'detector') player.detectorAvailable = false;
    const match = candidates.find(w => w.color === 'blue' && w.value === own.value);
    if (match) {
      own.cut = true;
      match.cut = true;
      note(state, `${player.name} cortou dois fios ${own.value}.`);
    } else {
      const red = candidates.find(w => w.color === 'red');
      if (red) {
        red.revealed = true;
        state.phase = 'lost';
        state.reason = 'Um fio vermelho foi atingido.';
      } else {
        for (const candidate of candidates) candidate.excluded = [...new Set([...(candidate.excluded ?? []), own.value])];
        state.mistakes++;
        note(state, `${player.name} não encontrou o valor ${own.value}.`);
      }
    }
  } else if (action.type === 'solo') {
    if (!Number.isInteger(action.value)) throw new Error('Valor inválido');
    const remaining = state.players.flatMap(p => p.stand.wires.map(wire => ({ owner: p.id, wire })))
      .filter(({ wire }) => wire.color === 'blue' && !wire.cut && wire.value === action.value);
    if (!remaining.length || remaining.some(item => item.owner !== playerId)) {
      throw new Error('O corte solo exige todos os fios restantes desse valor no seu suporte');
    }
    remaining.forEach(({ wire }) => { wire.cut = true; });
    note(state, `${player.name} cortou ${remaining.length} fios ${action.value}.`);
  } else if (action.type === 'reveal-red') {
    const remaining = player.stand.wires.filter(w => !w.cut && !w.revealed && w.color === 'red');
    if (!remaining.length) throw new Error('Não há fios vermelhos ocultos no seu suporte');
    remaining.forEach(w => { w.revealed = true; });
    note(state, `${player.name} revelou seus fios vermelhos.`);
  } else {
    throw new Error('Ação desconhecida');
  }
  if (state.phase === 'playing') finishTurn(state);
  return state;
}
