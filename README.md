# Royal Grand Prix Derby - Version Multi-joueurs (Famille)

## Comment lancer le serveur

1. Ouvre un terminal dans le dossier `royal-derby-multi`
2. Installe les dépendances :
   ```bash
   npm install
   ```
3. Lance le serveur :
   ```bash
   npm start
   ```

## Comment jouer

- Sur l’ordinateur qui lance le serveur : ouvre `http://localhost:3000`
- Sur les téléphones (même réseau Wi-Fi) : trouve l’adresse IP de l’ordinateur (ex: `http://192.168.1.42:3000`) et ouvre-la dans le navigateur

Chaque joueur entre son nom et rejoint. Les scores de tout le monde sont visibles en haut.

Un joueur peut lancer la course. Après 60 secondes, les résultats arrivent et les points sont mis à jour pour tout le monde.

## Notes
- Maximum 4 joueurs
- Les chevaux et cotes sont générés par le serveur (mêmes pour tout le monde)
- Fonctionne uniquement sur le même réseau Wi-Fi local
