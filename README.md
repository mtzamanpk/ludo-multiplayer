# 🎲 Ludo Multiplayer — Deploy Guide

Online multiplayer Ludo using **PartyKit** (real-time WebSockets) + **Vercel** (static frontend). Both have generous free tiers.

---

## Architecture

```
Browser  ←──WebSocket──→  PartyKit Server  (game logic, rooms)
   │                            │
   └──── loads from ────→  Vercel (static HTML/CSS/JS)
```

---

## Step 1 — Deploy the PartyKit Server (10 min)

PartyKit handles all real-time WebSocket connections and game state.

```bash
# Install Node.js 18+ if you haven't already

# In the ludo-multiplayer folder:
npm install

# Login to PartyKit (free account)
npx partykit login

# Deploy the server
npx partykit deploy
```

After deploying you'll get a URL like:
```
https://ludo-multiplayer.YOUR_USERNAME.partykit.dev
```

**Save this URL — you need it in Step 2.**

---

## Step 2 — Update the Frontend Config

Open `public/index.html` and find line ~120:

```javascript
const PARTYKIT_HOST = typeof PARTYKIT_HOST_ENV !== 'undefined'
  ? PARTYKIT_HOST_ENV
  : 'YOUR_PROJECT.YOUR_USERNAME.partykit.dev';
```

Replace `YOUR_PROJECT.YOUR_USERNAME.partykit.dev` with your actual PartyKit URL (without `https://`):

```javascript
  : 'ludo-multiplayer.johndoe.partykit.dev';
```

---

## Step 3 — Deploy Frontend to Vercel

### Option A — Vercel CLI

```bash
npm install -g vercel
vercel
```

### Option B — Drag & Drop

1. Go to [vercel.com/new](https://vercel.com/new)
2. Drag the entire `ludo-multiplayer` folder onto the page
3. Click Deploy

### Option C — GitHub

1. Push this folder to a GitHub repo
2. Import on [vercel.com](https://vercel.com)
3. Deploy (auto-detects static site)

---

## How to Play

1. Open your Vercel URL
2. Enter your name → **Create Room**
3. Share the 5-letter room code with friends
4. Friends enter the code → **Join Room**
5. Host clicks **Start Game** when everyone is in
6. Play! Each player can only move on their own turn

---

## Features

- Real-time multiplayer (2–4 players)
- Room codes (share with friends)
- Auto-reconnect if connection drops
- Full Ludo rules: roll 6 to enter, captures, safe squares, home column, bonus rolls
- Works on mobile and desktop

---

## Troubleshooting

**"Room not found"** — Make sure the PARTYKIT_HOST in index.html matches your deployed URL

**Can't connect** — PartyKit free tier is shared; try again in a moment

**Pieces not moving** — Only the current player can roll/move. Check whose turn it is.
