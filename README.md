# Fika Room

Real café footage with a mixer for café music and background sound.

**Live site:** https://kevinbaek.github.io/fika-room/

- Five styles of music (jazz trio, bossa nova, lo-fi, acoustic guitar, slow piano), written and played live in the browser from instrument samples
- 13 background sounds, each with its own switch and volume: restaurant chatter, a busy hall, rain, a log fire, a train, white noise and more
- Seven ready-made moods, saved mixes, a stop timer and a full-screen view

## Run it locally

The page loads its audio with `fetch`, so open it through a local server rather than by double-clicking the file:

```sh
python3 -m http.server 8000
```

Then go to http://localhost:8000.

## Files

| Path | What it is |
| --- | --- |
| `index.html` | Page, styles and controls |
| `music.js` | Music engine: composes each tune and plays the samples |
| `audio/` | Instrument samples and background loops. `index.json` maps notes to positions in each file |
| `video/` | Looping café footage and still frames |

There is no build step. Every push to `main` updates the live site.

## Credits

The recordings and footage belong to their authors and keep their own licences. They were trimmed, level-matched or edited to loop.

| Material | Source | Licence |
| --- | --- | --- |
| Piano | [Salamander Grand Piano](https://github.com/sfzinstruments/SalamanderGrandPiano), Alexander Holm | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Electric piano | [jRhodes3d](https://github.com/sfzinstruments/jlearman.jRhodes3d), Jeff Learman | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Guitar | [FreePats Spanish Classical Guitar](https://github.com/freepats/spanish-classical-guitar) | CC0 |
| Double bass | [D. Smolken Double Bass](https://github.com/sfzinstruments/dsmolken.double-bass) | CC0 |
| Drums and percussion | [Virtuosity Drums](https://github.com/sfzinstruments/virtuosity_drums), [Swirly Drums](https://github.com/sfzinstruments/karoryfer.swirly-drums) | CC0 |
| Ocean waves | [Luftrum](https://freesound.org/people/Luftrum/sounds/48412/), via [Blanket](https://github.com/rafaelmardojai/blanket) | CC BY |
| Stream | [gluckose](https://freesound.org/people/gluckose/sounds/333987/), via Blanket | CC0 |
| Forest birds | [kvgarlic](https://freesound.org/people/kvgarlic/sounds/156826/), via Blanket | CC0 |
| Other background recordings | [Moodist](https://github.com/remvze/moodist) | [Pixabay Content License](https://pixabay.com/service/license-summary/) or CC0 |
| Video: busy counter | [Kelly](https://www.pexels.com/video/bustling-coffee-shop-with-baristas-and-customers-29719125/) | [Pexels License](https://www.pexels.com/license/) |
| Video: at the table | [Kampus Production](https://www.pexels.com/video/people-in-a-coffee-shop-6828710/) | Pexels License |
| Video: night street | [Daneswara Eka](https://www.pexels.com/video/nighttime-urban-coffee-shop-scene-with-pedestrians-39681347/) | Pexels License |
| Typeface | [Pretendard](https://github.com/orioncactus/pretendard) | SIL Open Font License 1.1 |
