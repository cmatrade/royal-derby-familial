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
  bettingEndsAt: null
};

function generateHorses() {
  const names = ["Éclair","Tonnerre","Vent Fou","Comète","Foudre","Tempête","Ouragan","Flèche","Étoile","Lune"];
  const colors = ["#ff6b35","#00e5a0","#ffd166","#4ecdc4","#ff9f1c","#ef476f","#2ec4b6","#f72585","#7209b7","#3a86ff"];
  return names.map((name, i) => ({
    id: i + 1,
    name,
    color: colors[i],
    winOdds: (1.8 + Math.random() * 9).toFixed(1),
    placeOdds: (1.2 + Math.random() * 2.8).toFixed(1),
    progress: 0,
    baseSpeed: 0.85 + Math.random() * 0.4,
    currentSpeed: 0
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
  Object.values(gameState.players).forEach(p => { 
    p.bets = []; 
    p.lastGain = 0; 
  });
  gameState.bettingEndsAt = Date.now() + 60000;

  io.emit('phase', {
    phase: 'betting',
    endsAt: gameState.bettingEndsAt,
    horses: gameState.horses,
    players: getPlayersList()
  });

  setTimeout(() => {
    if (gameState.phase === 'betting') startCountdown();
  }, 55000);
}

function startCountdown() {
  gameState.phase = 'countdown';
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
  gameState.horses.forEach(h => {
    h.progress = 0;
    h.currentSpeed = h.baseSpeed;
  });
  io.emit('phase', { phase: 'racing' });

  const raceDuration = 55000;
  const startTime = Date.now();

  const interval = setInterval(() => {
    const elapsed = Date.now() - startTime;
    const progressRatio = Math.min(1, elapsed / raceDuration);

    gameState.horses.forEach(h => {
      const variation = 0.7 + Math.random() * 0.6;
      h.currentSpeed = h.baseSpeed * variation;
      h.progress = Math.min(1.15, progressRatio * h.currentSpeed * 1.1);
    });

    io.emit('raceProgress', gameState.horses.map(h => ({
      id: h.id,
      name: h.name,
      color: h.color,
      progress: h.progress
    })));
  }, 200);

  setTimeout(() => {
    clearInterval(interval);
    finishRace();
  }, raceDuration);
}

function finishRace() {
  const ranking = [...gameState.horses].sort((a, b) => {
    if (Math.abs(b.progress - a.progress) < 0.02) return Math.random() - 0.5;
    return b.progress - a.progress;
  });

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

  setTimeout(startBettingPhase, 12000);
}

io.on('connection', (socket) => {
  socket.on('join', (name) => {
    if (Object.keys(gameState.players).length >= 4) {
      return socket.emit('error', 'Partie pleine (4 max)');
    }
    const playerName = (name || `Joueur${Object.keys(gameState.players).length + 1}`).slice(0, 12);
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
    } else if (gameState.phase === 'betting' && !gameState.bettingEndsAt) {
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
