# Sidequest

Real-life side quests with your friends. Roll a quest that fits your time, budget and mood, go do it, post a photo and a line about it, and level up.

- **109 built-in quests** across nine types (Explore, Food, Social, Creative, Kindness, Challenge, Nature, Learn, Chaos) in four rarities: common, rare, epic and legendary.
- **Filters** for time, budget, solo or friends, inside or outside, and energy.
- **Daily quest**: the same one for everyone each day, worth 2× XP.
- **Party quests**: turn any active quest into a party, share the code or link, and everyone who finishes gets 1.5× XP. You can see who's done.
- **Friends**: add people by username, see their quests and photos in your feed, react with emoji, compare on a weekly leaderboard, and visit their profiles.
- **Progress**: XP, 15 level titles, day streaks (in your own time zone), 22 achievements and a journal with a 20-week activity map.
- **Quest Master** (optional): Claude invents a custom quest from a description like "rainy Sunday, small town, $5".
- **Your own quests**: add them to your deck and they come up when you roll.
- **Installs to your phone's home screen** as an app (PWA).

## Run it

Needs Node.js 22.5 or newer. There are **no dependencies** to install.

```sh
npm start
# open http://localhost:3000
```

`npm run dev` restarts on file changes. `npm test` runs the API test suite.

## Configure

Copy `.env.example` and set what you need, or pass the variables directly:

| Variable | What it does |
| --- | --- |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Store everything (including photos) in a hosted [Turso](https://turso.tech) database. Leave unset to use a local SQLite file. |
| `DATA_DIR` | Where the local database lives without Turso (default `./data`) |
| `PORT` | Port to listen on (default 3000) |
| `COOKIE_SECURE` | `true` when served over HTTPS |
| `TRUST_PROXY` | `true` behind a reverse proxy, so rate limits see real IPs |
| `ANTHROPIC_API_KEY` | Turns on the Quest Master |
| `QUEST_MASTER_MODEL` | Model for the Quest Master (default `claude-haiku-5-5`) |
| `SESSION_SECRET` | Long random string; keeps Quest Master quests valid across restarts |

## Deploy for free (Render + Turso)

1. **Make the database.** Sign up at [turso.tech](https://turso.tech), create a database, and copy two things from its page: the **database URL** (`libsql://…`) and a new **auth token**. The free plan is plenty for a group of friends.
2. **Deploy.** On [Render](https://render.com): New → Blueprint → pick this repo. Paste the URL and token when it asks. Leave `ANTHROPIC_API_KEY` blank unless you want the Quest Master.
3. **Open it** at the address Render gives you. On iPhone: Safari → Share → Add to Home Screen. On Android: Chrome → ⋮ → Install app.

On Render's free plan the server sleeps after 15 minutes without visitors and takes about a minute to wake on the next visit. Your data is safe in Turso the whole time. A paid Render plan ($7/month) stays awake.

**Anywhere with Docker** (Fly.io, Railway, a VPS):

```sh
docker build -t sidequest .
docker run -p 3000:3000 -v sidequest-data:/data -e COOKIE_SECURE=true -e TRUST_PROXY=true sidequest
```

Without Turso, mount a volume at `/data`, or the database resets when the container does. Run one instance: the rate limiter lives in memory.

## How it's built

```
server/
  index.js        starts the HTTP server
  app.js          routes: accounts, quests, parties, friends, feed, photos
  game.js         XP, levels, streaks, achievements, rolling, daily quest (pure functions)
  quests.js       the quest catalog, one quest per line
  questmaster.js  calls Claude for custom quests
  db.js           schema and storage: local SQLite (node:sqlite) or Turso over HTTP
  http.js         JSON, cookies, static files, rate limiting
public/           the web app: plain HTML, CSS and JavaScript, no build step
test/             API tests (node:test), run against both storage backends
```

Security notes:

- Passwords are hashed with scrypt. Sessions are random tokens in `HttpOnly`, `SameSite=Lax` cookies, stored hashed.
- Write requests must be JSON and same-origin, which blocks cross-site request forgery.
- Photos are checked to be real images, stored in the database under random names, and only shown to their owner and the owner's friends.
- Quest Master quests are signed by the server, so the browser can't make up a 500 XP quest.
- Strict Content Security Policy: no inline scripts, no third-party scripts.
- Sign-in, the Quest Master and party joins are rate limited.
- People can delete their account, which removes their quests, journal and photos.

## Adding quests

Edit `server/quests.js`. Each line is:

```
title|description|category|minutes|cost|with|where|energy|rarity
```

cost: 0 free, 1 under $10, 2 under $30, 3 more · with: s solo, f friends, b either · where: i inside, o outside, b either · energy: 1 to 3 · rarity: c, r, e, l.

A quest's ID comes from its title, so renaming a quest makes it a new quest. Past completions keep their own copy of the title.
