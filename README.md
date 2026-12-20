# Hollow House

A co-op horror party game for one TV and up to four phones. The TV shows a dark house from above.
Each player plans their move in secret on their own phone, then the TV plays out what happens.
Find the keys (two with two players, three with more) and get every survivor back to the front door.

## How a game starts

1. Open the game's address on the TV (or a laptop plugged into it) and press **START GAME**.
2. The TV shows a QR code, the address and a 4-letter code.
3. Each player scans the QR with their phone and picks Dad, Mia, Leo or Mom. Nobody needs an account.
4. Press **START WITH N PLAYERS** on the TV.

## Run it on your computer

You need Node.js 20 or newer.

```
npm install
npm run dev
```

Open http://localhost:8787 on the computer. Phones on the same Wi-Fi can join through the computer's
address, for example http://192.168.1.20:8787.

## Put it online (Cloudflare, like Manila Tycoon)

```
npx wrangler login      # once
npm run deploy
```

Wrangler prints the address, such as https://hollow-house.<your-subdomain>.workers.dev. Open it on the TV.
The free Workers plan is enough: it includes Durable Objects on SQLite.

## How it is built

- `public/` is the game itself. `index.html` is the TV, `play.html` is the phone, and `solo.html` is the
  one-screen pass-the-phone version. `game.js` holds the rules and drawing, `net.js` the TV and phone
  connection, `audio.js` the sound, and `map.js` the house.
- `src/worker.js` serves the pages, hands out free 4-letter codes (`POST /api/new`), draws the join
  QR (`/qr`), and sends each game's connections (`/ws?code=XXXX`) to that game's Durable Object.
- `src/room.js` is one game: one TV and its phones. It only passes messages along. The TV runs the rules.
  It keeps the latest message for each phone, so a phone that drops or reloads catches up at once.
  A TV that reloads keeps its code and picks up at the start of the same round.
  A game nobody comes back to is forgotten after 30 minutes.
