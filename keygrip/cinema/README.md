# Cinema: the block world in film quality

The page draws a film in real time. This folder turns the same film into pictures with Blender Cycles: real light, real glass, real motion blur.

1. `export/reel.mjs` plays the film in the browser and writes every frame as geometry, `render/pack.py` squeezes it into one small file per shot.
2. `render/stage.py` builds the set of a shot once and the moving part for every frame: `people.py` (figures and their materials), `town.py`, `weather.py` (rain, sea, wave, skies), `cloud.py` (the storm), `ruin.py` (a town that runs down a funnel block by block). `heavens` in `stage.py` drains Earth, Jupiter, the Sun and a galaxy.
   `moves.py` is the camera: keys in beats of the song, whips over the cuts, blows, a kick on every beat. `show.py` breaks things out of the street on the beat, `fx.py` lays motion graphics over the finished picture: ink frames on the drops, shock rings, lines of speed.
3. `render/play.py` renders frames here, `kit/` is the folder for somebody's own graphics card: double-click, pausable, with a power cap.
4. `export/words.mjs` draws the words, `sound/remix.py` takes a song apart on the beats of the film (repeats, tape stops, backwards, distortion) and makes crowds out of single shouts, `sound/fullmix.py` lays real recordings on the frames, and `sound/lastmix.py` mixes all of it with the voices and limits the peaks. Bring your own song: none is included.

`render/` runs inside Blender 5.3 or with `pip install bpy`; it needs only numpy. Recordings, voices and songs are not in this repository. Set `FILM_WORK` to the folder that holds them.
