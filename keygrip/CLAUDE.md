# Keygrip

A studio for faceless vertical videos. Everything runs on the user's own computer and costs nothing. The Geometry Dash game in the folder above is another project: leave it alone.

## Our universe: Lull
A harbour town. Its hero is **Rook**: white hair, dark glasses, long black coat, chains with a key, blood-red umbrella. He stays calm, never says more than three words, and shows what he can do only when he has to. Nell, the girl in yellow, sees everything and nobody believes her. Every film has its own twist, and its end leads back into its start.

- `src/engine/stage/films/empty.ts`: "Empty", 1:54. Everyone in Lull is born with one pocket sewn shut. Rook's is empty.
- `src/engine/stage/films/rook.ts`: "It only rains on Rook", 1:09.

Each film is a list of shots. A shot is a pure function of time, so every picture can be made on its own and always comes out the same.

## Making a film on a graphics card
1. `npm install`, once.
2. `npm run films` packs both films with their voices and sound into `Render the films.html`. The voices and the sound are not in the repository: put the finished page into this folder first, they are taken out of it.
3. Open that file in Chrome or Edge. It saves a finished 1080x1920 MP4. Nothing else has to run.

**Power:** the page starts on "Gentle". Keep it there and try five seconds first. Ask before running anything that keeps the graphics card busy, AI video included, and never choose full speed without being told to.

`?from=10&until=14` makes only that part, `&samples=12` sets how fine it is, `&width=540` how large.

## Working on it
- `npx tsc --noEmit` and `npx tsc --noEmit -p tsconfig.lab.json` must be clean. `npm test` runs the tests. `npx vite` serves the app, `/lab/film.html?film=empty` the bare stage.
- `npm run setup` fetches the models for voices. They are not in the repository.
- The recorded voices and the finished sound of both films are in `lab/films` once `npm run films` has run. When a line or a length changes, they have to be made again.
- Interface: neutral greys, white main button, sentence case, no arrows, no emoji as icons.

## What comes next
1. Rate the finished films honestly with a fresh pair of eyes and redo the weakest shots.
2. Let Keygrip make films like these from any story, not only from these two files.
