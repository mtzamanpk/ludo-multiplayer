// party/index.js — PartyKit server
// Handles all Ludo game rooms. Each room = one game session.

export default {
  // Called when a WebSocket connection is established
  onConnect(ws, room) {
    const state = room.storage;

    // Send current game state to the newly connected player
    state.get("game").then((game) => {
      if (game) {
        ws.send(JSON.stringify({ type: "sync", game }));
      } else {
        ws.send(JSON.stringify({ type: "waiting" }));
      }
    });
  },

  // Called when a message is received from any client
  async onMessage(message, ws, room) {
    const msg = JSON.parse(message);
    const state = room.storage;

    switch (msg.type) {
      case "create": {
        // Host creates a new game
        const game = createGame(msg.playerName, msg.numPlayers);
        await state.put("game", game);
        await state.put("hostId", ws.id);
        room.broadcast(JSON.stringify({ type: "sync", game }));
        ws.send(JSON.stringify({ type: "joined", color: game.order[0], game }));
        break;
      }

      case "join": {
        // A new player joins
        let game = await state.get("game");
        if (!game) {
          ws.send(JSON.stringify({ type: "error", msg: "Room not found. Check the code and try again." }));
          return;
        }
        if (game.started) {
          ws.send(JSON.stringify({ type: "error", msg: "Game already started." }));
          return;
        }
        const taken = game.players.map(p => p.wsId);
        if (taken.includes(ws.id)) {
          // Reconnect
          const player = game.players.find(p => p.wsId === ws.id);
          ws.send(JSON.stringify({ type: "joined", color: player.color, game }));
          return;
        }
        const nextSlot = game.players.find(p => !p.wsId);
        if (!nextSlot) {
          ws.send(JSON.stringify({ type: "error", msg: "Room is full." }));
          return;
        }
        nextSlot.wsId = ws.id;
        nextSlot.name = msg.playerName;
        await state.put("game", game);
        room.broadcast(JSON.stringify({ type: "sync", game }));
        ws.send(JSON.stringify({ type: "joined", color: nextSlot.color, game }));
        break;
      }

      case "start": {
        let game = await state.get("game");
        if (!game) return;
        const filledSlots = game.players.filter(p => p.wsId);
        if (filledSlots.length < 2) {
          ws.send(JSON.stringify({ type: "error", msg: "Need at least 2 players to start." }));
          return;
        }
        // Remove empty slots and re-order
        game.order = filledSlots.map(p => p.color);
        game.players = filledSlots;
        game.started = true;
        game.cur = 0;
        game.phase = "roll";
        await state.put("game", game);
        room.broadcast(JSON.stringify({ type: "sync", game }));
        break;
      }

      case "roll": {
        let game = await state.get("game");
        if (!game || !game.started) return;
        const curPlayer = game.players[game.cur];
        if (curPlayer.wsId !== ws.id) return; // not your turn
        if (game.phase !== "roll") return;

        const val = Math.ceil(Math.random() * 6);
        game.dice = val;
        const movable = getMovable(game, curPlayer.color, val);
        game.movable = movable.map(p => p.id);
        game.lastAction = `${curPlayer.name} rolled ${val}`;

        if (!movable.length) {
          if (val === 6) {
            game.sixRun = (game.sixRun || 0) + 1;
            if (game.sixRun >= 3) {
              game.lastAction = `${curPlayer.name} rolled three 6s — turn lost!`;
              game.sixRun = 0;
              game = advanceTurn(game);
            }
          } else {
            game.sixRun = 0;
            game.lastAction = `${curPlayer.name} rolled ${val} — no moves!`;
            game = advanceTurn(game);
          }
        } else if (movable.length === 1 && val !== 6) {
          // Auto-move
          game = applyMove(game, curPlayer.color, movable[0].id, val);
        } else {
          game.phase = "pick";
        }

        await state.put("game", game);
        room.broadcast(JSON.stringify({ type: "sync", game }));
        break;
      }

      case "move": {
        let game = await state.get("game");
        if (!game || !game.started) return;
        const curPlayer = game.players[game.cur];
        if (curPlayer.wsId !== ws.id) return;
        if (game.phase !== "pick") return;
        if (!game.movable.includes(msg.pieceId)) return;

        game = applyMove(game, curPlayer.color, msg.pieceId, game.dice);
        await state.put("game", game);
        room.broadcast(JSON.stringify({ type: "sync", game }));
        break;
      }

      case "restart": {
        await state.delete("game");
        room.broadcast(JSON.stringify({ type: "waiting" }));
        break;
      }
    }
  },

  onClose(ws, room) {
    // Mark player as disconnected but keep their slot
    room.storage.get("game").then(async (game) => {
      if (!game) return;
      const player = game.players.find(p => p.wsId === ws.id);
      if (player) {
        player.connected = false;
        await room.storage.put("game", game);
        room.broadcast(JSON.stringify({ type: "sync", game }));
      }
    });
  },
};

// ─── Game Logic ─────────────────────────────

const COLORS = ["red", "green", "blue", "yellow"];
const TRACK_LEN = 52;
const START_IDX = { red: 0, blue: 13, green: 24, yellow: 36 };
const SAFE = new Set([0, 8, 13, 21, 24, 32, 36, 44]);

function createGame(hostName, numPlayers) {
  const order = COLORS.slice(0, numPlayers);
  return {
    numPlayers,
    order,
    started: false,
    cur: 0,
    phase: "roll",
    dice: null,
    movable: [],
    winner: null,
    sixRun: 0,
    lastAction: `${hostName} created the room`,
    players: order.map((color, i) => ({
      color,
      name: i === 0 ? hostName : `Player ${i + 1}`,
      wsId: i === 0 ? null : null, // filled on join
      connected: true,
      pieces: Array.from({ length: 4 }, (_, j) => ({
        id: j, state: "yard", ti: -1, hi: -1,
      })),
    })),
  };
}

function stepsFromStart(color, ti) {
  return (ti - START_IDX[color] + TRACK_LEN) % TRACK_LEN;
}

function getMovable(game, color, roll) {
  const player = game.players.find(p => p.color === color);
  return player.pieces.filter(pc => {
    if (pc.state === "yard")  return roll === 6;
    if (pc.state === "track") return stepsFromStart(color, pc.ti) + roll <= 56;
    if (pc.state === "home")  return pc.hi + roll <= 5;
    return false;
  });
}

function applyMove(game, color, pid, roll) {
  const player = game.players.find(p => p.color === color);
  const pc = player.pieces.find(p => p.id === pid);

  if (pc.state === "yard") {
    pc.state = "track";
    pc.ti = START_IDX[color];
    game.lastAction = `${player.name} enters the board!`;
  } else if (pc.state === "track") {
    const steps = stepsFromStart(color, pc.ti);
    const newSteps = steps + roll;
    if (newSteps > 50) {
      pc.state = "home";
      pc.hi = newSteps - 51;
      pc.ti = -1;
      if (pc.hi >= 5) { pc.state = "done"; pc.hi = 5; game.lastAction = `🏁 ${player.name}'s piece is home!`; }
      else game.lastAction = `${player.name} enters the home stretch!`;
    } else {
      pc.ti = (pc.ti + roll) % TRACK_LEN;
      if (!SAFE.has(pc.ti)) {
        game.players.forEach(op => {
          if (op.color === color) return;
          op.pieces.forEach(opc => {
            if (opc.state === "track" && opc.ti === pc.ti) {
              opc.state = "yard"; opc.ti = -1;
              game.lastAction = `💥 ${player.name} captures ${op.name}!`;
            }
          });
        });
      }
    }
  } else if (pc.state === "home") {
    pc.hi += roll;
    if (pc.hi >= 5) { pc.state = "done"; pc.hi = 5; game.lastAction = `🏁 ${player.name}'s piece is home!`; }
  }

  // Check win
  if (player.pieces.every(p => p.state === "done")) {
    game.winner = color;
    game.phase = "done";
    game.lastAction = `🏆 ${player.name} wins!`;
    return game;
  }

  // Roll again on 6
  if (roll === 6) {
    game.sixRun = (game.sixRun || 0) + 1;
    if (game.sixRun < 3) {
      game.phase = "roll";
      game.movable = [];
      return game;
    } else {
      game.sixRun = 0;
    }
  } else {
    game.sixRun = 0;
  }

  game = advanceTurn(game);
  return game;
}

function advanceTurn(game) {
  game.cur = (game.cur + 1) % game.players.length;
  game.phase = "roll";
  game.dice = null;
  game.movable = [];
  return game;
}
