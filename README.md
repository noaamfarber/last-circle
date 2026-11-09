# Last Circle

A 3D third-person battle royale for the browser. Drop from an airship onto a procedurally generated island with
two cities, villages, a farm, a dockyard, a forest and a river, loot multi-floor buildings, and be the last one
standing as the circle closes in.

- **Real multiplayer** — a Node.js server runs authoritative matches over WebSockets (rooms with codes, host
  controls, client-side prediction, interpolation and lag compensation).
- **Bots are optional** — play *Solo vs Bots* (runs entirely in your browser), or tick *Fill the match with bots*
  in a multiplayer lobby.
- **4 guns** — SMG, Shotgun, Assault Rifle and Sniper Rifle, in five rarities, each with its own icon.
- **Heals** — Bandages, Medkits and Shield Potions. **Chests**, and **supply drops** that parachute in as the
  circle shrinks.
- **Complex buildings** — houses, apartments and a tower with hallways, rooms, windows, staircases and roof access,
  plus shops, warehouses with mezzanines, barns, gas station, containers and cranes.
- **Stealth** — crouch inside a bush or a wheat field to hide from other players and bots.
- **Sniper scope** — aiming with the sniper switches to a first-person scope.

## Run it

Requires [Node.js](https://nodejs.org) 18 or newer.

```bash
npm install
npm start
```

Open **http://localhost:3000** in Chrome, Edge or Firefox.

### Playing with friends

1. One person runs `npm start`.
2. Choose **Multiplayer → Create room**. The lobby shows a room code and an invite link.
3. Friends on the same Wi-Fi open the invite link (it uses the `http://<your-LAN-IP>:3000` address the server
   prints when it starts) and press **Join**.
4. The host can fill the match with bots, then presses **Start match**.

To play over the internet, run the server somewhere reachable — forward port 3000 on your router, or deploy the
folder to any Node.js host (it listens on the `PORT` environment variable).

## Controls

| Key | Action |
| --- | --- |
| WASD | Move |
| Ctrl | Sprint |
| Shift | Crouch — hide in bushes and wheat |
| Mouse / Left click | Aim / shoot |
| Right click | Aim down sights (Sniper: first-person scope) |
| Space | Jump · leave the airship · open the glider early |
| E | Open chests · pick up weapons |
| R | Reload |
| 1 2 3 / mouse wheel / Q | Switch weapon / last weapon |
| 4 5 6 / H | Bandage · Medkit · Shield Potion / best heal |
| M | Map |
| Esc | Menu |

The game asks for fullscreen and keyboard lock when you start, so Ctrl-sprinting can't trigger browser shortcuts
like Ctrl+W (you can turn this off in Settings — you'll then get a "leave site?" confirmation instead).

## Project layout

```
server.js          HTTP + WebSocket server, rooms and match loop
shared/sim.js      Shared simulation: world generator, physics, weapons, zone, bots (server + browser)
public/index.html  UI shell and styles
public/js/         Client: main (menus), game (input, prediction, camera), render (Three.js), hud, audio, net
tools/simtest.mjs  Headless bots-only match: node tools/simtest.mjs <seed>
tools/mptest.mjs   Two-client multiplayer smoke test (server must be running)
```
