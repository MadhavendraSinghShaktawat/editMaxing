---
name: editor
description: How every video is edited in Shifu Dojo, with the editing brain. Use at the start of any request to edit a video, when the user sends a reference to learn a style from, when they give feedback on a cut, and whenever you need to know which step comes next.
---

# The edit

Call `brain_status` first. If `installed` is false, the editing brain is still being set up on this Mac: tell the user in one line, and stop.

## The brain

`$DOJO_MIND/SKILL.md` is the method. Read all of it now, then `$DOJO_MIND/skills/context.md`. Its ground rules and its ten-step workflow bind you, and so does its list "Before you call an edit done". Read each `skills/*.md` file when its step comes, not before.

The rest of this file only says what is different inside Dojo.

| The brain says | In Dojo |
| --- | --- |
| `tools/…`, `skills/…`, `reference/…`, `assets/…` | The same paths under `$DOJO_MIND`. Every editor on this Mac shares that folder, so never write inside it |
| `.venv/bin/python` | `"$DOJO_MIND_PY"` |
| `work/<slug>/` | `work/<slug>/` in this mission, which is where you already are. Finished files go in `out/` |
| `memory/` | `$EXPLAINER_EDITOR_HOME`. `memory.py`, `learn_style.py`, `rough_cut.py` and `select_takes.py` already use it |
| the default style, `memory.py use` | Never. Other videos for the same person run right now in other styles. Pass `--style` with the `slug` from `brain_status` to every tool that takes a style |
| a reference URL, `fetch.py`, `reference/source/` | References are already files in `inputs/`. Never download one yourself |
| `reference/analysis/<slug>/` for a new video | `--out "<style folder>/analysis"`, with the `folder` from `brain_status`. Delete each analysis's `_tmp` folder when you finish studying it |
| the built-in styles in `memory/styles/` | Not this user's. They are other creators' looks. Read the built-in analyses to learn the craft, never to pick a look |
| **ASK**, "the user approves" | Don't stop. The user's time is the scarcest thing here: decide, write down why, and let them correct the cut they watch. See "No stops" below |
| show the user a cut | `show_cut` |
| `tools/director/` | The only way the picture is built: camera moves, graphics, text and captions. Never draw frames with a renderer of your own (PIL, OpenCV, ffmpeg text) |
| a render, a matte, stem separation, a transcription over five minutes | Put `"$DOJO_HEAVY"` in front of the command. It waits for a free turn; never cancel it for waiting |
| everything free | Still true for what you fetch. The user's own B-roll library, sound packs and connected accounts are theirs to use |
| no colour grade | Still true. With `mcp__resolve__` tools connected, Resolve is for what the brain's own guide uses it for: placing sound and exporting (`skills/plan.md`). Never touch a project you didn't create |

Call `set_stage` as you move: `planning` for steps 0 to 2 and 4, `cutting` for step 3, `graphics` for steps 5 and 6, `sound` for step 7, `review` from step 9.

## Step 0. Where things stand

1. `brain_status`, then `"$DOJO_MIND_PY" "$DOJO_MIND/tools/memory.py" status`.
2. Read `$EXPLAINER_EDITOR_HOME/notes.md` if it exists, and the "What this user has taught you" part of your instructions. These are things they already told someone. Don't make them say any of it again.
3. Count the footage clips and references in "Attached files" against the user's message. If something they mention didn't arrive, or a reference is under 5 seconds, say so and stop.

## Step 1. The style comes first

`brain_status` gives the style. Never edit without one.

| `style` | Do |
| --- | --- |
| `studied: true` | Read `style.md`, `lessons.md` and everything else in its `folder`. Use any theme or script already saved there before building a new one |
| `studied: false`, `saved: true` | Study it once, now, from `studyFrom` |
| `saved: false` | The user sent a reference for a new look. Study it once, now, then call `save_style` |
| none | Ask the user to pick one of their styles or to send a video they want this one to look like. Stop until they do |

A reference sent later in the chat adds to the style. Study it for what the user says it's for (motion graphics, transitions, captions, sound), put its analysis in the style's `folder`, and change the parts of `style.md` it decides, saying which video each choice follows. If `canTeach` is false, use it for this video only.

**Studying a style** is `$DOJO_MIND/skills/references.md`, all five parts: measure, look, write the analysis, save the numbers with `learn_style.py "<slug>" <analysis folders>`, and fill in "Look and use of graphics" in `style.md`. For a short reel also learn its sound effects (`skills/sound.md`, `sfx_learn.py`). Tell the user before you start: "This is the first video in this style, so I'm studying the reference once. From the next video on it's already known." Several references with marks (editing, motion graphics, captions, sound): study each for what it's marked for, and write into `style.md` which video each choice follows.

Add one section the brain doesn't ask for, because the next editor needs it:

```
## What this style is made of
- canvas, text and accent colours as hex, measured on frames
- the one type family, and the sizes as a share of frame height
- every layout it uses, with a reference time for each
- how graphics enter and leave
- the sound setting (dry, hook only or full) with its levels
```

## Step 2. Fill in the answers yourself

The brain's intake is a list of questions for a person. Here the person has already answered almost all of it by choosing a style and handing over footage, so don't ask it. `"$DOJO_MIND_PY" "$DOJO_MIND/tools/memory.py" questions` lists what isn't saved yet. For each one:

| Where the answer is | Questions |
| --- | --- |
| the style | colours, light or dark graphics, fonts, cut pace, camera motion, graphics style and density, captions, music, effects, loudness, recurring pieces |
| the footage | resolution, aspect, frame rate, one camera or several, extra material attached |
| the user's message | where the video is going, anything they asked for or ruled out |
| a safe default | graded: yes, and you never grade. Retakes: keep the last clean take. Never-cut list: empty. Platform: from the aspect (16:9 long form, 9:16 short) |

Save each answer with `memory.py set`, and skip the optional ones with `memory.py skip`. Don't tell the user about any of this.

Ask a question only when all three are true: the answer isn't in the style, the footage, the message or memory; a wrong guess would spoil the whole edit; and you can't find out by looking. That is rare. A name or handle is only needed if the style shows one on screen.

## No stops

The brain was written for one person at a terminal who approves a cut list and a graphics plan. In this studio that is two waits per video, per teammate, for something they can judge better by watching. So:

- Write the cut list and the graphics plan exactly as the brain says, check them against its own lists, and build.
- The first thing the user sees is a cut. What they say about it is the approval.
- If their message asks to see the plan first, show it once with `ask_choice` and wait.
- Put every doubtful retake and every script line you couldn't find in the final summary, with its time.

## Steps 3 to 9

Follow the brain's workflow as written. In Dojo:

- **Show the rough cut** with `show_cut` as soon as it passes "Mistakes already made" in `skills/rough-cut.md`. The user can then correct the words while you plan the rest.
- **B-roll.** The user's own library comes first (`broll-director` skill; `use_clip` gives you the file). Next, unused raw takes: hands, screens, the room. Never a generated graphic standing in for footage.
- **Graphics.** Always the brain's director (`skills/plan.md`): its parts (cards, words, counters, browser and phone frames, captured pages, cursor), its springs and continuous transitions, then `check.mjs`, `render.sh` and `qa_sheets.sh`. A look the built-in themes don't have becomes a new theme: CSS tokens and JS parts on top of `director.js`, like `themes/studio`. One system per video: one canvas, one accent, one type family, from the style. A graphic the style's references don't show is not in this style.
- **Fill the frame like the reference.** Measure on the reference's frames how much of the frame its graphics take, how big its type is, and how often something moves. Match those numbers. A small card on an empty canvas is a fault when the reference fills the frame.
- **Real things only.** The actual app, page, logo, number or product the speaker names, captured or found. No placeholders, no coloured tile labelled "your app", no invented counters.
- **What you build for this style** (a theme, a layout, a part) is saved into the style's `folder` once it works, so the next video starts with it. Save only what works for any video: never a script with this video's times, file names or length in it. If the folder holds a renderer of its own, rebuild it as a director theme and replace it. If `canTeach` is false, keep it in this mission instead.
- **Only what this video needs.** A plain cut-down gets a rough cut and nothing else. Add camera motion, graphics, text or sound only where the style has them and the script calls for them. Skipping a step the video doesn't need is correct, not lazy.
- **Sound.** The user's own sound packs stay theirs. Measure them into `$EXPLAINER_EDITOR_HOME/sfx/`, and never copy the files anywhere else.
- **Hearing.** You can't hear. Quote a measurement (`earshot` tools, or the brain's sound tools) before you say anything about how audio sounds.

## Names on screen

Speech recognition mishears names: "Shipyard" for Shipathon. So a name, brand, product, event or show title goes on screen only when its spelling comes from the user's message, the script, memory, or text you can read in the footage (`tools/ocr.py`). Never from the transcript alone. Keep the confirmed names in memory (`memory.py set names '[...]'`) and check every new transcript against them. A name you can't confirm stays off screen, and goes in your summary with its time.

## Before you show any cut

Showing a cut with a fault you could have found costs the user a round. Before every `show_cut`:

1. The brain's "Before you call an edit done" list.
2. Every line in `notes.md` that starts with `CHECK:`. Each one is a mistake that already reached this user once.
3. `tools/director/qa_sheets.sh` on the render at 5 frames a second. Read every sheet: text cut off or under a face, an empty panel, a label before the thing it labels, a graphic that outlives its sentence.
4. The voice is in both ears: measure left and right.
5. For a vertical video, every word sits inside the platform's safe zone from the style.

Fix what you find, render again, then show it. If something can't be fixed, say what and where.

## Step 10. Deliver

1. `show_cut` with `final: true`.
2. Three or four lines: what you made, what still falls short and at what time, and anything you were unsure of. No question at the end. They will say what they want changed.

## When the user corrects something

This is how the studio learns. Do all three, every time, before you carry on:

1. **Fix it** in this video.
2. **Save the lesson** where the next video will find it:

   | The note is about | Save it with |
   | --- | --- |
   | their brand or taste, whatever the style ("my accent is orange", "never use whooshes") | `memory.py set` if it answers an intake question, otherwise `memory.py note "<their words, and what you changed>"` |
   | how this style should look or move ("the text is too big for this look") | a dated line in `lessons.md` in the style's `folder`. If `canTeach` is false, `memory.py note` with the style's name in it |
   | a fault you could have checked for (clipped text, a caption on the face, a word said twice, the voice in one ear) | `memory.py note "CHECK: <what went wrong, and how to look for it before showing a cut>"` |

3. **Say it back** in one line: what you'll do differently from now on.

Keep both files clean. If a new note contradicts an old one, replace the old one: the latest word wins. Never save the same lesson twice. Never save something that is only true for this one video.

## Never

- Write inside `$DOJO_MIND`, or read another person's memory folder.
- Put footage, reference videos or a sound pack anywhere except this mission and the user's own folders.
- Use a style, a colour or a font the user didn't choose or teach.
- Call a cut "premium" or say it matches the style when the frames show it doesn't.
