# Keygrip

A studio for faceless vertical videos that runs on your own computer and costs nothing.

Give it a topic or a finished script. Every line becomes a shot: a photo is turned into a 3D scene, a virtual camera moves through it, a voice speaks the line, captions follow each word, big words stand inside the picture, and music makes room for the voice. Then export a 1080p MP4, or let a channel make a whole batch.

It opens with a finished example, "What if you fell into Jupiter?". Press play, then change anything.

## Start

You need Node 22.18 or newer.

```sh
npm install
npm run setup    # downloads the open models once, about 150 MB
npm run build
npm start        # http://127.0.0.1:8787
```

`npm run dev` starts the same with live reload. Depth, voice and rendering all use the browser, so a computer with a graphics card exports much faster. Chrome or Edge work best.

Without the server, `VITE_STATIC=1 npm run build` makes a plain website in `dist/` that any static host can serve. Films then stay in the browser that made them.

## What is free, and how

| Step | Free way | If you want more |
| --- | --- | --- |
| Script | Any chat by copy and paste, the small model inside Chrome, or a model in Ollama or LM Studio on your computer | Claude with an API key |
| Voice | Kokoro, 23 voices in English, Hindi, Spanish, French, Italian and Portuguese, or your own reading of the script, all on your computer | ElevenLabs with an API key |
| Pictures | Openverse, Wikimedia Commons, NASA, your own, or Pexels with a free key | fal.ai with an API key |
| Generated pictures | A local Automatic1111 or a program that speaks the same API | fal.ai with an API key |
| Camera, effects, captions, music, export | Built in | |
| Several openings | Up to six first lines for one video, exported as one file each, to see which one holds people | |
| Cover | Words in the picture, saved for tall, wide and square | |
| Split screen | Five endless loops drawn by Keygrip, or a video of your own | |

Nothing that costs money runs unless you add a key for it under Connections.

## Settings

All optional, as environment variables:

| Name | Meaning |
| --- | --- |
| `PORT`, `HOST` | Where the server listens. The default is only this computer. |
| `KEYGRIP_DATA` | Folder for films, pictures and keys. Default `data/`. |
| `KEYGRIP_PASSWORD` | Asks for a password. Set one before you open the server to a network. |
| `KEYGRIP_ALLOWED_HOSTS` | Names the server answers to, separated by commas. |
| `KEYGRIP_MAX_UPLOAD_MB`, `KEYGRIP_CONCURRENCY` | Largest upload, and how many generations run at once. |
| `KEYGRIP_WRITER_URL`, `KEYGRIP_WRITER_MODEL`, `KEYGRIP_WRITER_KEY` | A local or compatible language model. Ollama and LM Studio are found without this. |
| `KEYGRIP_PAINTER_URL` | A local image model. Default `http://127.0.0.1:7860`. |
| `PEXELS_API_KEY`, `ANTHROPIC_API_KEY`, `ELEVENLABS_API_KEY`, `FAL_KEY` | Keys, if you would rather not enter them in the app. |
| `FFMPEG_PATH`, `FFPROBE_PATH` | Used for thumbnails of video files when present. |

## Before you post

- **Credits.** Some free photos ask for a credit. Keygrip writes the list into the post text, so keep it there.
- **Facts.** Language models get facts wrong, small ones more often. Read the script before you publish it.
- **Repetition.** YouTube, TikTok and Instagram limit or stop paying for mass-produced videos that all look alike. The batch is there to save you work, not to replace your judgement.

## Work on it

```sh
npm run typecheck
npm test                   # logic, server and sound
npm run test:browser       # every move, effect and look in a real browser; needs Playwright
node scripts/examples.mjs  # records the voice of the examples again
```

`src/engine` is the part without any interface: scenes, camera, effects, captions, sound and export. `src/app` is the studio. `server` keeps the library and talks to other services.

## Licences of what is inside

Kokoro 82M, Depth Anything V2 Small and U-2-Net are under Apache-2.0, MI-GAN and onnxruntime under MIT, mediabunny and its AAC encoder under MPL-2.0. The voice uses `phonemizer` and `@echogarden/espeak-ng-emscripten`, which contain eSpeak NG under **GPL-3.0**: that matters if you hand out the app itself, not for the videos you make with it. Archivo, Newsreader and Noto Sans Devanagari are under the SIL Open Font License. The pictures are listed in [public/samples/CREDITS.md](public/samples/CREDITS.md).
