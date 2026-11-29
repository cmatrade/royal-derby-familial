const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

let gameState = {
  players: {}, // socketId -> { name, points, bets: [] }
  horses: [],
  raceRunning: false,
  raceStartTime: null,
  ranking: null
};

function generateHorses() {
  const names = ["Éclair","Tonnerre","Vent Fou","Comète","Foudre","Tempête","Ouragan","Flèche","Étoile","Lune"];
  const colors = ["#ff6b35","#00e5a0","#ffd166","#4ecdc4","#ff9f1c","#ef476f","#2ec4b6","#f72585","#7209b7","#3a86ff"];
  return names.map((name, i) => ({
    id: i + 1,
    name,
    color: colors[i],
    winOdds: (1.8 + Math.random() * 8).toFixed(1),
    placeOdds: (1.3 + Math.random() * 2.5).toFixed(1)
  }));
}

function getPlayersList() {
  return Object.entries(gameState.players).map(([id, p]) => ({
    id, name: p.name, points: p.points
  }));
}

io.on('connection', (socket) => {
  console.log('Nouveau joueur connecté:', socket.id);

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
    if (gameState.horses.length === 0) {
      gameState.horses = generateHorses();
    }
    io.emit('playersUpdate', getPlayersList());
    socket.emit('gameState', {
      horses: gameState.horses,
      raceRunning: gameState.raceRunning,
      players: getPlayersList()
    });
    console.log(`${gameState.players[socket.id].name} a rejoint`);
  });

  socket.on('placeBet', (bet) => {
    const player = gameState.players[socket.id];
    if (!player || gameState.raceRunning) return;
    if (bet.stake > player.points) {
      socket.emit('error', 'Pas assez de points');
      return;
    }
    player.points -= bet.stake;
    player.bets.push(bet);
    io.emit('playersUpdate', getPlayersList());
    socket.emit('betPlaced', { points: player.points, bets: player.bets });
  });

  socket.on('startRace', () => {
    if (gameState.raceRunning) return;
    gameState.raceRunning = true;
    gameState.raceStartTime = Date.now();
    gameState.ranking = null;
    // Simule la course côté serveur pour le classement final
    setTimeout(() => {
      const ranking = [...gameState.horses].sort(() => Math.random() - 0.5);
      gameState.ranking = ranking;
      // Calcul des gains
      Object.values(gameState.players).forEach(p => {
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
        p.bets = [];
      });
      gameState.raceRunning = false;
      io.emit('raceResult', {
        ranking: ranking.slice(0, 5),
        players: getPlayersList()
      });
      // Nouvelle génération de chevaux pour la prochaine course
      gameState.horses = generateHorses();
      io.emit('newRace', { horses: gameState.horses });
    }, 60000); // 60 secondes

    io.emit('raceStarted', { duration: 60 });
  });

  socket.on('disconnect', () => {
    if (gameState.players[socket.id]) {
      console.log(`${gameState.players[socket.id].name} a quitté`);
      delete gameState.players[socket.id];
      io.emit('playersUpdate', getPlayersList());
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Serveur Royal Derby lancé sur http://localhost:${PORT}`);
  console.log(`Sur le réseau local, utilise l'adresse IP de cet ordinateur (ex: http://192.168.1.XX:${PORT})`);
});
