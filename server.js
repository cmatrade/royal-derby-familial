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
  return names.map((name, i) => {
    const strength = 0.82 + Math.random() * 0.35;
    return {
      id: i + 1,
      name,
      color: colors[i],
      winOdds: (1.4 + (1.2 / strength) + Math.random() * 2).toFixed(1),
      placeOdds: (1.15 + (0.6 / strength) + Math.random() * 1.2).toFixed(1),
      progress: 0,
      strength
    };
  });
}

function getPlayersList() {
  return Object.values(gameState.players)
    .map(p => ({ name: p.name, points: p.points, lastGain: p.lastGain || 0 }))
    .sort((a, b) => b.points - a.points);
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
  }, 50000);
}

function startCountdown() {
  gameState.phase = 'countdown';
  let count = 10;
  const timer = setInterval(() => {
    io.emit('countdown', count);
    count--;
    if (count < 0) {
      clearInterval(timer);
      startRace();
    }
  }, 1000);
}

  function startRace() {
  gameState.phase = 'racing';
  gameState.finishOrder = [];
  gameState.horses.forEach(h => {
    h.progress = 0;
    h.finished = false;
    h.speed = h.strength * (0.75 + Math.random() * 0.45);
  });
  io.emit('phase', { phase: 'racing' });

  const duration = 70000;
  const interval = setInterval(() => {
    gameState.horses.forEach(h => {
      if (h.finished) return;
      const variation = 0.7 + Math.random() * 0.6;
      h.progress += h.speed * variation * 0.0038;
      if (h.progress >= 1.25 && !h.finished) {
        h.finished = true;
        gameState.finishOrder.push(h.id);
      }
    });

    io.emit('raceProgress', gameState.horses.map(h => ({
      id: h.id, name: h.name, color: h.color, progress: Math.min(h.progress, 1.3), finished: h.finished
    })));

    // Fin anticipée dès que les 3 premiers sont arrivés
    if (gameState.finishOrder.length >= 3) {
      clearInterval(interval);
      setTimeout(finishRace, 2500);
    }
  }, 150);

  setTimeout(() => {
    clearInterval(interval);
    if (gameState.phase === 'racing') finishRace();
  }, duration);
}

function finishRace() {
  const finished = gameState.finishOrder.map(id => gameState.horses.find(h => h.id === id));
  const notFinished = gameState.horses
    .filter(h => !h.finished)
    .sort((a, b) => b.progress - a.progress);
  const ranking = [...finished, ...notFinished];

  gameState.phase = 'results';

  Object.values(gameState.players).forEach(p => {
    let gain = 0;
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
      if (won) gain += Math.round(bet.stake * parseFloat(bet.odds));
    });
    p.points += gain;
    p.lastGain = gain;
    p.bets = [];
  });

  io.emit('phase', {
    phase: 'results',
    ranking: ranking.slice(0, 3).map(h => ({ id: h.id, name: h.name, color: h.color })),
    players: getPlayersList()
  });

  setTimeout(startBettingPhase, 12000);
}

io.on('connection', (socket) => {
  socket.on('join', (name) => {
    if (Object.keys(gameState.players).length >= 4) {
      return socket.emit('error', 'Partie pleine');
    }
    const playerName = (name || 'Joueur').slice(0, 12);
    gameState.players[socket.id] = {
      name: playerName,
      points: 500,
      bets: [],
      lastGain: 0
    };

    socket.emit('joined');
    io.emit('playersUpdate', getPlayersList());

    if (gameState.phase === 'betting' && gameState.bettingEndsAt) {
      socket.emit('phase', {
        phase: 'betting',
        endsAt: gameState.bettingEndsAt,
        horses: gameState.horses,
        players: getPlayersList()
      });
    } else if (gameState.phase === 'betting') {
      startBettingPhase();
    }
  });

  socket.on('placeBet', (bet) => {
    const player = gameState.players[socket.id];
    if (!player || gameState.phase !== 'betting') return;

    if (bet.remove) {
      const idx = player.bets.findIndex(b => 
        b.type === bet.type && 
        JSON.stringify(b.horses) === JSON.stringify(bet.horses)
      );
      if (idx !== -1) {
        player.points += player.bets[idx].stake;
        player.bets.splice(idx, 1);
      }
    } else {
      if (bet.stake > player.points) return socket.emit('error', 'Pas assez de points');
      player.points -= bet.stake;
      player.bets.push(bet);
    }

    socket.emit('betConfirmed', { points: player.points, bets: player.bets });
    io.emit('playersUpdate', getPlayersList());
  });

  socket.on('disconnect', () => {
    delete gameState.players[socket.id];
    io.emit('playersUpdate', getPlayersList());
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log('Serveur lancé');
  startBettingPhase();
});
