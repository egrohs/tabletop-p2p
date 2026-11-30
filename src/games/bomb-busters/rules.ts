import type { BombBustersAction, BombBustersState, PlayerState, Wire } from './types';

function playerById(state: BombBustersState, id: string): PlayerState {
  const player = state.players.find(p => p.id === id);
  if (!player) throw new Error('Jogador não encontrado');
  return player;
}
function wireById(player: PlayerState, id: string): Wire {
  const wire = player.stand.wires.find(w => w.id === id);
  if (!wire || wire.cut || wire.revealed) throw new Error('Fio indisponível');
  return wire;
}
function note(state: BombBustersState, text: string): void {
  state.log = [...state.log, text].slice(-20);
}
function placeClue(wire: Wire): void {
  if (wire.color === 'yellow') wire.clueColor = 'yellow';
  else wire.clue = wire.value;
}
function finishTurn(state: BombBustersState): void {
  if (!state.players.some(p => p.stand.wires.some(w => !w.cut && !w.revealed))) {
    state.phase = 'won';
    state.reason = 'Todos os fios foram resolvidos.';
  } else if (!state.sandbox && state.mistakes >= state.mission.mistakesAllowed) {
    state.phase = 'lost';
    state.reason = 'O limite de erros foi atingido.';
  } else {
    do {
      state.turn = (state.turn + 1) % state.players.length;
    } while (!state.players[state.turn].stand.wires.some(w => !w.cut && !w.revealed));
  }
}

export function reduceGame(original: BombBustersState, playerId: string, action: BombBustersAction): BombBustersState {
  if (original.phase !== 'playing') throw new Error('A partida terminou');
  if (!action || typeof action !== 'object') throw new Error('Ação inválida');
  const state = structuredClone(original);
  if (action.type === 'toggle-sandbox') {
    if (typeof action.enabled !== 'boolean') throw new Error('Modo sandbox inválido');
    state.sandbox = action.enabled;
    note(state, `Modo sandbox ${action.enabled ? 'ativado' : 'desativado'}.`);
    return state;
  }
  if (state.setupTurn !== undefined) {
    const player = state.players[state.setupTurn];
    if (player.id !== playerId || action.type !== 'place-clue') throw new Error('Aguardando pista inicial');
    const wire = wireById(player, action.wireId);
    if (wire.color !== 'blue') throw new Error('A pista inicial deve indicar um fio azul');
    wire.clue = wire.value;
    if (state.setupTurn + 1 === state.players.length) {
      delete state.setupTurn;
      note(state, 'A operação começou.');
    } else state.setupTurn++;
    return state;
  }
  if (state.pending) {
    const pending = state.pending;
    if (playerId !== pending.targetId || action.type !== 'detector-choice' || !pending.candidates.includes(action.wireId)) {
      throw new Error('Aguardando escolha do jogador alvo');
    }
    const targetWire = wireById(playerById(state, playerId), action.wireId);
    if (pending.kind === 'detector-match') {
      targetWire.cut = true;
      wireById(playerById(state, pending.actorId), pending.ownWireId).cut = true;
      note(state, 'Detector: par cortado.');
    } else {
      placeClue(targetWire);
      note(state, 'Detector: pista adicionada.');
    }
    delete state.pending;
    finishTurn(state);
    return state;
  }
  if (original.players[original.turn]?.id !== playerId) throw new Error('Aguarde seu turno');
  const player = playerById(state, playerId);
  if (action.type === 'double' || action.type === 'detector') {
    const own = wireById(player, action.ownWireId);
    if (own.color === 'red') throw new Error('Escolha um fio azul ou amarelo próprio');
    const target = playerById(state, action.targetPlayerId);
    if (target.id === player.id) throw new Error('Escolha outro jogador');
    const ids = action.type === 'double' ? [action.targetWireId] : action.targetWireIds;
    if (!Array.isArray(ids) || (action.type === 'detector' && (ids.length !== 2 || ids[0] === ids[1]))) {
      throw new Error('Selecione dois fios distintos');
    }
    if (action.type === 'detector' && !player.detectorAvailable) throw new Error('Detector já utilizado');
    const candidates = ids.map(id => wireById(target, id));
    if (action.type === 'detector' && candidates[0].standIndex !== candidates[1].standIndex) {
      throw new Error('Os fios do detector devem estar no mesmo suporte');
    }
    if (action.type === 'detector') player.detectorAvailable = false;
    const matches = candidates.filter(w => w.color === own.color && (own.color === 'yellow' || w.value === own.value));
    if (matches.length > 1) {
      state.pending = { kind: 'detector-match', actorId: playerId, targetId: target.id, ownWireId: own.id, candidates: matches.map(w => w.id) };
      return state;
    }
    const match = matches[0];
    if (match) {
      own.cut = true;
      match.cut = true;
      note(state, `${player.name} cortou dois fios ${own.color === 'yellow' ? 'amarelos' : own.value}.`);
    } else {
      const red = candidates.find(w => w.color === 'red');
      if (red && (action.type === 'double' || candidates.every(w => w.color === 'red'))) {
        red.revealed = true;
        state.phase = 'lost';
        state.reason = 'Um fio vermelho foi atingido.';
        note(state, `${player.name} atingiu um fio vermelho de ${target.name}. ${state.reason}`);
      } else {
        state.mistakes++;
        if (state.sandbox || state.mistakes < state.mission.mistakesAllowed) {
          const safe = candidates.filter(w => w.color !== 'red');
          if (safe.length > 1) {
            state.pending = { kind: 'detector-clue', actorId: playerId, targetId: target.id, ownWireId: own.id, candidates: safe.map(w => w.id) };
            return state;
          }
          placeClue(safe[0]);
        }
        note(state, `${player.name} não encontrou ${own.color === 'yellow' ? 'amarelo' : own.value}.`);
      }
    }
  } else if (action.type === 'solo') {
    if (action.value !== 'yellow' && !Number.isInteger(action.value)) throw new Error('Valor inválido');
    const remaining = state.players.flatMap(p => p.stand.wires.map(wire => ({ owner: p.id, wire })))
      .filter(({ wire }) => !wire.cut && (action.value === 'yellow' ? wire.color === 'yellow' : wire.color === 'blue' && wire.value === action.value));
    if (!(action.value === 'yellow' ? remaining.length > 0 && remaining.length % 2 === 0 : [2, 4].includes(remaining.length)) || remaining.some(item => item.owner !== playerId)) {
      throw new Error(action.value === 'yellow'
        ? 'O corte solo exige todos os fios amarelos restantes na sua mão, em quantidade par'
        : 'O corte solo exige 2 ou 4 fios restantes desse valor na sua mão');
    }
    remaining.forEach(({ wire }) => { wire.cut = true; });
    note(state, `${player.name} cortou ${remaining.length} fios ${action.value}.`);
  } else if (action.type === 'reveal-red') {
    const remaining = player.stand.wires.filter(w => !w.cut && !w.revealed);
    if (!remaining.length || remaining.some(w => w.color !== 'red')) throw new Error('Só é possível revelar quando restam apenas fios vermelhos');
    remaining.forEach(w => { w.revealed = true; });
    note(state, `${player.name} revelou seus fios vermelhos.`);
  } else {
    throw new Error('Ação desconhecida');
  }
  if (state.phase === 'playing') finishTurn(state);
  return state;
}
