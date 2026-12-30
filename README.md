# Wensday cinema

Movie times from Phnom Penh cinemas in one place, made for our friend group.

- Pick a movie and see every showing at Legend, Fable, Prime and Sabay
- Star the "perfect" showings: set the start time, end time and 2D/3D
- Fade or hide premium halls (VIP, Gold, ScreenX and so on)
- Put your favourite brand and branches first
- Skip movies by country, and skip Khmer dubs
- Invite friends to a showing, and see who said yes
- Open any showing on its own page and share the link; chat apps preview it with the poster, time and cinema

Settings are saved in each person's own browser.

## Run it

Needs Node 20.12 or newer.

```
npm install
npm start
npm test
```

Then open http://localhost:3000.

## Put it online

Import this repo in Vercel and add `DATABASE_URL` (see below). `vercel.json` already has the settings.

## Guest list

Invite links let friends say yes and add their name. That needs a free [Neon](https://neon.tech) Postgres
database. Put its connection string in `DATABASE_URL`: copy `.env.example` to `.env` on your computer, and
add the same variable in Vercel's settings. The tables are created on first use. Without it, everything
else still works. A name is the only login, so anyone with the link can add or remove any name.

## How it works

Plain HTML, CSS and JavaScript in `public/`, with no framework. Browsers cannot read the cinema
sites directly, so a small piece of code in `lib/` collects the times and merges the same movie
across cinemas. The functions in `api/` run it on Vercel and `server.js` runs it locally. `api/share.js` fills in the
link preview for shared showings.

| Cinema | Source |
| --- | --- |
| Legend, Fable | legend.com.kh (MerlMovie as backup) |
| Prime | primecineplex.com |
| Sabay | cambodiamovietimes.com (MerlMovie) |

Times are refreshed every morning, and about every two hours while people visit. Each answer is saved in
Neon, and Legend is asked slowly, one question at a time, to go easy on those sites. Always check the cinema's own
page before you go. This is a fan project and is not connected to any of the cinemas.
