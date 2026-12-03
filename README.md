<!--
  Shifu Dojo: an open-source AI video editing studio for Mac, powered by Claude.
  Raw footage in, finished edit out, in a style you taught it once.
  Runs locally with your own Claude login.
-->

<img src="assets/readme/hero.svg" width="1200" alt="Shifu Dojo: automated video editing with Claude, on your own Mac. A pixel-art editing studio on stilts over a lagoon at golden hour, where editors work at their screens." />

<h1 align="center">Shifu Dojo</h1>

<p align="center">
  <b>An open-source AI video editing studio for Mac, powered by <a href="https://claude.com/product/claude-code">Claude</a>.</b><br />
  Drop in raw footage, say what you want, and get a finished edit back.
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#see-it-in-action">Demo</a> ·
  <a href="#how-an-edit-works">How it works</a> ·
  <a href="#whats-inside">What's inside</a> ·
  <a href="#faq">FAQ</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/macOS-26%2B%20·%20Apple%20Silicon-18181B?logo=apple" alt="macOS 26 or newer on Apple Silicon" />
  <a href="https://claude.com/product/claude-code"><img src="https://img.shields.io/badge/Claude%20Code-Agent%20SDK-D97757" alt="Built on the Claude Agent SDK" /></a>
  <a href="engine/test/"><img src="https://img.shields.io/badge/tests-105%20passing-brightgreen" alt="105 tests passing" /></a>
</p>

**Shifu Dojo turns raw footage into a finished video, in a style you taught it once.** Drop in the footage, press Start, watch the cut, and say what's wrong. It learns from every correction, so the same mistake doesn't come back.

It was built for a creator and their team: everyone's videos edited in one place, several at a time, each person with their own styles and their own memory.

- **Basic cuts.** Removes retakes, false starts, fillers, breaths and dead air, and checks its own cut for a phrase said twice.
- **Camera, graphics and text.** Only where the script lists, explains, proves or marks a section, in one look for the whole video.
- **Sound.** Effects tied to what moves on screen, at levels measured against the voice.
- **B-roll.** Searches your own footage library by meaning and picks cutaways by association.
- **Style.** Start a video with a reference and the look is studied frame by frame, saved, and ready for every later video.

A video gets only the steps it needs. A plain cut-down is a rough cut and nothing else.

## See it in action

Every editor is a character in the studio. Pick one to talk to it, or start a new video and an editor walks in:

<img src="screenshots/mac-app.png" width="1200" alt="The Shifu Dojo studio at night: a 3D villa over a lagoon, with usage bars for the Claude plan along the top and the dock along the bottom." />

<img src="screenshots/chat-evening.png" width="1200" alt="A chat with an editor called Noor, reporting on the edit and asking which of three B-roll clips fits a line." />

> These screenshots are from an early build with sample data. The dock now has Styles, Prompts, B-roll and Settings.

## How an edit works

<img src="assets/readme/crew.svg" width="1200" alt="A pixel-art studio with one room for each part of an edit: cuts, B-roll, text, graphics and sound." />

1. **Drop in your footage.** The style of your last video is already picked. For a new look, add a video you want this one to look like.
2. **Press Start.** One editor does the whole video: it measures the footage, makes the rough cut, plans camera, graphics, text and sound from the script, builds them, and checks its own work frame by frame.
3. **Watch the cut.** Nothing waits for approval and nothing is asked up front. The first thing you see is a cut.
4. **Say what's wrong.** The editor fixes it, and saves the lesson: your taste goes to your notes, a note about a look goes to that style, and a fault it could have caught becomes a check it runs before every future cut.

Only three things ever stop an edit: publishing, paying, and changing your source footage.

### The editing brain

The editor works with the **editing brain**, the open-source [explainer-editor skill](https://github.com/MadhavendraSinghShaktawat/Claude-video-editing-skill-instagram-youtube). Its rules were measured frame by frame from real videos, every cut, zoom, graphic and sound needs a reason in the sentence under it, and every mistake that once reached a viewer became a permanent check. Shifu Dojo installs it by itself on first launch (about 3 GB, with its speech and sound models) and gives every person a private memory for it.

### Teams and privacy

- Each person brings their own Claude login, their own styles and their own memory. Nobody's editor can read anyone else's.
- A style is shared only when its owner shares it, to use or to edit.
- A video for a client uses that client's memory, shared by everyone who edits for them.
- Several edits run at once. Only the heavy steps (renders, cutouts, audio separation) take turns, so the Mac stays usable.
- Nothing a person taught the studio, and nobody's footage, is ever part of this repo.

## What's inside

<details>
<summary><b>B-roll library</b></summary>
<ul>
<li>Upload or import from Google Drive, with duplicates caught by hash</li>
<li>Shot detection, colour, motion, sharpness, on-screen text and faces, all measured locally</li>
<li>Claude writes a short meaning card for each clip, in batches you control</li>
<li>Search by meaning, keyword and filters together, and it learns from your picks</li>
</ul>
</details>
<details>
<summary><b>Accounts and limits</b></summary>
<ul>
<li>Each Claude account signs in through Claude's own login page. Shifu Dojo never reads or stores a token.</li>
<li>Your real 5-hour, weekly and per-model limits, shown for every account</li>
<li>Choose the account and model for each video</li>
</ul>
</details>
<details>
<summary><b>Studio Hub</b> (optional, for teams)</summary>
<ul>
<li>One Mac runs the studio; teammates join from a browser with a one-time invite and a passkey</li>
<li>Owner, Admin and Editor roles, clients, and an activity log</li>
<li>Personal, client and team memory</li>
</ul>
</details>

## Install

You need:

- An Apple Silicon Mac. Built and tested on macOS 26.
- [Claude Code](https://code.claude.com), signed in
- ffmpeg, Node.js and Python 3.10 or newer: `brew install ffmpeg node python@3.13`
- Xcode or the Xcode Command Line Tools, to build the Swift parts

Then build the app:

```bash
git clone https://github.com/MadhavendraSinghShaktawat/editMaxing.git
cd editMaxing
npm install
./scripts/build-mac.sh
open build/ShifuDojo.dmg
```

Drag **Shifu Dojo** to Applications and open it. On first launch it downloads the editing brain (about 3 GB). **Settings > This Mac** shows the progress, and editing starts when it's done.

<details>
<summary><b>Run from source</b></summary>
<br />

```bash
npm install
swift build -c release --package-path mac --product dojo-native
npm run build
npm run engine
```

Open the address the engine prints; it includes this Mac's sign-in link. For frontend work, leave the engine running and use `npm run dev`. Set `DOJO_MIND` to a checkout of the explainer-editor skill that is already set up to skip the download.

| Command | What it does |
|---|---|
| `npm run engine` | Starts the local engine on port 51791 |
| `npm test` | Runs the engine tests |
| `npx tsc -p engine/tsconfig.json` | Type-checks the engine |

</details>

<details>
<summary><b>Optional keys</b></summary>
<br />

Add these in **Settings**. They go to the macOS Keychain and are never shown again.

| Key | Used for | Needed? |
|---|---|---|
| OpenRouter | Embeddings for B-roll meaning search. Only text is sent. | For meaning search. Keyword search works without it. |
| Google | Listing Google Drive folders | Only for folder links. File links work without it. |
| Epidemic Sound | Music and effects | Optional. The brain's own free sound library is always there. |
| Scrape Creators | Paste a social video link as your footage or a reference. Each person adds their own key. | Optional. About 1 credit a link. |

</details>

**Your first edit:** click **New video**, drop in your footage and a video you want it to look like, and press Start.

## FAQ

<details>
<summary><b>What does it cost?</b></summary>
<br />

Shifu Dojo itself is free. Each video runs on your own Claude plan through Claude Code, so edits use your plan's limits, and the studio shows how much you have left.

</details>

<details>
<summary><b>Does my footage leave my Mac?</b></summary>
<br />

Your video files stay on your Mac, and transcription, cutouts and measuring run locally. Claude sees what the editor shows it, such as transcripts and still frames, the same as anything else you work on in Claude Code.

</details>

<details>
<summary><b>Can it edit like a specific creator?</b></summary>
<br />

Yes. Start a video with that creator's video as the reference. The look is studied once and saved as a style you can pick from then on. The first video in a new style takes longer, because that is when it's studied.

</details>

<details>
<summary><b>Does it colour grade?</b></summary>
<br />

No. Grade before you edit. The editor never changes the colour of your footage.

</details>

<details>
<summary><b>Good to know: limits</b></summary>
<br />

- **Signing.** The app is ad-hoc signed, so it runs on the Mac that built it. Sharing a build with others needs an Apple Developer ID and notarization.
- **What it's proven on.** The editing brain was built and corrected on talking-head explainers and short vertical reels.
- **Retakes.** Choosing between takes is a judgement. Doubtful ones are listed in the editor's summary with their times.

</details>

## Project layout

<details>
<summary><b>Where things live</b></summary>
<br />

| Path | Role |
|---|---|
| `engine/src/` | Local TypeScript engine: accounts, chats, jobs, B-roll library, styles, teams, memory |
| `engine/src/mind.ts` | The editing brain: installs the explainer-editor skill and keeps each person's memory of brand, feedback and styles private |
| `engine/src/claude/` | Accounts, chat runtime and permission policy |
| `engine/test/` | Engine tests |
| `library/plugin/` | The Claude Code plugin: how the editor works with the brain, and how it chooses B-roll |
| `mac/Sources/DojoNative/` | Swift frame analysis for the B-roll library |
| `mac/Sources/ShifuDojo/` | The Mac app that runs the engine and hosts the studio |
| `src/` | The studio: 3D world, characters, chat and boards |
| `assets/readme/` | These banners, and `make.py`, which draws them |

[BACKEND.md](BACKEND.md) lists what's built and what still needs a real-world test.

</details>

## Contributing

Pull requests are welcome. Run `npm test` and `npx tsc -p engine/tsconfig.json` before you open one, and say what you tested in the description.

## Credits

Built by **Maddy** at Social Shifu, with Claude.

The editing brain vendors [Leonxlnx/earshot](https://github.com/Leonxlnx/earshot) (MIT) for listening, and its free sounds come from [Kenney](https://kenney.nl) (CC0). Banner type is [Geist](https://vercel.com/font), under the SIL Open Font License.

<img src="assets/readme/credits.svg" width="1200" alt="Thanks for watching: the crew rows a little boat home across the lagoon under the moon." />
