const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

app.use(express.static(path.join(__dirname, 'public')));

let gameState = {
  players: {},
  horses: [],
  phase: 'betting',
  bettingEndsAt: null,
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
    speed: 0.75 + Math.random() * 0.7
  }));
}

function getPlayersList() {
  return Object.values(gameState.players).map(p => ({
    name: p.name,
    points: p.points,
    lastGain: p.lastGain || 0
  }));
}

function startBettingPhase() {
  gameState.phase = 'betting';
  gameState.horses = generateHorses();
  gameState.lastGains = {};
  Object.values(gameState.players).forEach(p => { p.bets = []; p.lastGain = 0; });
  gameState.bettingEndsAt = Date.now() + 60000;

  io.emit('phase', {
    phase: 'betting',
    endsAt: gameState.bettingEndsAt,
    horses: gameState.horses,
    players: getPlayersList()
  });

  setTimeout(() => {
    if (gameState.phase === 'betting') startCountdown();
  }, 60000);
}

function startCountdown() {
  gameState.phase = 'countdown';
  io.emit('phase', { phase: 'countdown' });

  let count = 5;
  const interval = setInterval(() => {
    io.emit('countdown', count);
    count--;
    if (count < 0) {
      clearInterval(interval);
      startRace();
    }
  }, 1000);
}

function startRace() {
  gameState.phase = 'racing';
  gameState.horses.forEach(h => h.progress = 0);
  io.emit('phase', { phase: 'racing' });

  const interval = setInterval(() => {
    gameState.horses.forEach(h => {
      h.progress += h.speed * 0.015 * (0.6 + Math.random() * 0.8);
      if (h.progress > 1.1) h.progress = 1.1;
    });
    io.emit('raceProgress', gameState.horses.map(h => ({
      id: h.id, progress: h.progress, color: h.color, name: h.name
    })));
  }, 150);

  setTimeout(() => {
    clearInterval(interval);
    finishRace();
  }, 55000);
}

function finishRace() {
  const ranking = [...gameState.horses].sort((a, b) => b.progress - a.progress);
  gameState.phase = 'results';

  Object.values(gameState.players).forEach(p => {
    let win = 0;
    (p.bets || []).forEach(bet => {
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
    p.lastGain = win;
    p.bets = [];
  });

  io.emit('phase', {
    phase: 'results',
    ranking: ranking.slice(0, 5).map(h => ({ id: h.id, name: h.name })),
    players: getPlayersList()
  });

  setTimeout(startBettingPhase, 10000);
}

io.on('connection', (socket) => {
  socket.on('join', (name) => {
    if (Object.keys(gameState.players).length >= 4) {
      socket.emit('error', 'Partie pleine');
      return;
    }
    const playerName = name || `Joueur ${Object.keys(gameState.players).length + 1}`;
    gameState.players[socket.id] = { name: playerName, points: 2000, bets: [], lastGain: 0 };

    socket.emit('joined', { myName: playerName });
    io.emit('playersUpdate', getPlayersList());

    if (gameState.phase === 'betting' && gameState.bettingEndsAt) {
      socket.emit('phase', {
        phase: 'betting',
        endsAt: gameState.bettingEndsAt,
        horses: gameState.horses,
        players: getPlayersList()
      });
    } else if (!gameState.bettingEndsAt) {
      startBettingPhase();
    }
  });

  socket.on('placeBet', (bet) => {
    const player = gameState.players[socket.id];
    if (!player || gameState.phase !== 'betting') return;
    if (bet.stake > player.points) return socket.emit('error', 'Pas assez de points');
    player.points -= bet.stake;
    player.bets.push(bet);
    socket.emit('betPlaced', { points: player.points, bets: player.bets });
    io.emit('playersUpdate', getPlayersList());
  });

  socket.on('disconnect', () => {
    delete gameState.players[socket.id];
    io.emit('playersUpdate', getPlayersList());
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log('Serveur prêt sur le port', PORT);
  startBettingPhase();
});
