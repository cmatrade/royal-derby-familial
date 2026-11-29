const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

let gameState = {
  players: {},
  horses: [],
  raceRunning: false,
  bettingOpen: true,
  bettingEndsAt: null,
  ranking: null,
  lastGains: {}
};

function generateHorses() {
  const names = ["Éclair","Tonnerre","Vent Fou","Comète","Foudre","Tempête","Ouragan","Flèche","Étoile","Lune"];
  const colors = ["#ff6b35","#00e5a0","#ffd166","#4ecdc4","#ff9f1c","#ef476f","#2ec4b6","#f72585","#7209b7","#3a86ff"];
  return names.map((name, i) => ({
    id: i + 1,
    name,
    color: colors[i],
    winOdds: (1.8 + Math.random() * 8).toFixed(1),
    placeOdds: (1.3 + Math.random() * 2.5).toFixed(1),
    progress: 0,
    speed: 0.8 + Math.random() * 0.6
  }));
}

function getPlayersList() {
  return Object.entries(gameState.players).map(([id, p]) => ({
    id, name: p.name, points: p.points, lastGain: gameState.lastGains[id] || 0
  }));
}

function startBettingPhase() {
  gameState.bettingOpen = true;
  gameState.raceRunning = false;
  gameState.horses = generateHorses();
  gameState.lastGains = {};
  gameState.bettingEndsAt = Date.now() + 60000;
  io.emit('bettingStarted', { endsAt: gameState.bettingEndsAt, horses: gameState.horses });
  io.emit('playersUpdate', getPlayersList());

  setTimeout(() => {
    if (gameState.bettingOpen) startRace();
  }, 60000);
}

function startRace() {
  if (gameState.raceRunning) return;
  gameState.bettingOpen = false;
  gameState.raceRunning = true;
  gameState.horses.forEach(h => { h.progress = 0; });
  io.emit('raceStarted', { duration: 60 });

  const interval = setInterval(() => {
    gameState.horses.forEach(h => {
      h.progress += h.speed * 0.012 * (0.7 + Math.random() * 0.6);
      if (h.progress > 1.05) h.progress = 1.05;
    });
    io.emit('raceProgress', gameState.horses.map(h => ({ id: h.id, progress: h.progress, color: h.color })));
  }, 200);

  setTimeout(() => {
    clearInterval(interval);
    const ranking = [...gameState.horses].sort((a, b) => b.progress - a.progress);
    gameState.ranking = ranking;

    Object.entries(gameState.players).forEach(([id, p]) => {
      let win = 0;
      p.bets.forEach(bet => {
        let won = false;
        if (bet.type === 'win' && bet.horses[0] === ranking[0].id) won = true;
        else if (bet.type === 'place') {
          const pos = ranking.findIndex(h => h.id === bet.horses[0]);
          if (pos >= 0 && pos < 3) won = true;
        } else if (bet.type === 'quinella') {
          const a = ranking.findIndex(h => h.id === bet.horses[0]);
          const b = ranking.findIndex(h => h.id === bet.horses[1]);
          if (a >= 0 && a < 2 && b >= 0 && b < 2) won = true;
        }
        if (won) win += Math.round(bet.stake * parseFloat(bet.odds));
      });
      p.points += win;
      gameState.lastGains[id] = win;
      p.bets = [];
    });

    gameState.raceRunning = false;
    io.emit('raceResult', {
      ranking: ranking.slice(0, 5).map(h => ({ id: h.id, name: h.name })),
      players: getPlayersList()
    });

    setTimeout(startBettingPhase, 8000);
  }, 60000);
}

io.on('connection', (socket) => {
  socket.on('join', (name) => {
    if (Object.keys(gameState.players).length >= 4) {
      socket.emit('error', 'Partie pleine (4 joueurs max)');
      return;
    }
    gameState.players[socket.id] = {
      name: name || `Joueur ${Object.keys(gameState.players).length + 1}`,
      points: 2000,
      bets: []
    };
    if (!gameState.bettingEndsAt) startBettingPhase();
    socket.emit('gameState', {
      horses: gameState.horses,
      bettingOpen: gameState.bettingOpen,
      raceRunning: gameState.raceRunning,
      bettingEndsAt: gameState.bettingEndsAt,
      players: getPlayersList()
    });
    io.emit('playersUpdate', getPlayersList());
  });

  socket.on('placeBet', (bet) => {
    const player = gameState.players[socket.id];
    if (!player || !gameState.bettingOpen) return;
    if (bet.stake > player.points) {
      socket.emit('error', 'Pas assez de points');
      return;
    }
    player.points -= bet.stake;
    player.bets.push(bet);
    io.emit('playersUpdate', getPlayersList());
    socket.emit('betPlaced', { points: player.points, bets: player.bets });
  });

  socket.on('disconnect', () => {
    if (gameState.players[socket.id]) {
      delete gameState.players[socket.id];
      io.emit('playersUpdate', getPlayersList());
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Serveur lancé sur le port ${PORT}`);
  startBettingPhase();
});
