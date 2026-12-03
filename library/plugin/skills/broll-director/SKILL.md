---
name: broll-director
description: Choose B-roll the way a working editor does, by what a line means rather than the words in it. Use whenever a line needs cutaway footage, or someone asks to add, change or find B-roll.
---

# B-roll

An editor picks B-roll for what a line means, not the words in it. If the script says "coffee" and the point is hard work, a late-night desk may be better than a cup.

## For each line that needs a cutaway

1. Decide what the line is doing: what the viewer should feel or understand.
2. Write three to five search angles for `search_broll`:
   - **Literal:** what the words name
   - **Cause or effect:** what leads to it, or what it leads to
   - **Metaphor:** an image with the same feeling
   - **Contrast:** the opposite, when the line turns on a before and after
3. Pass filters only when they matter: `orientation`, `minSeconds`, `energy`, `role` (`literal`, `proof`, `metaphor`, `contrast`, `list` or `texture`) and `layout` when it won't be full screen.
4. If the results look close, use `view_filmstrip` on the top two or three. Never choose from a filmstrip you haven't seen when the choice matters.
5. Call `use_clip`. It gives you the file and the part of it to use, and records the pick. Put the shot in the edit plan on the words of that line, as the brain's plan describes.

Pick and move on. Ask with `ask_choice` only if two shots would change what the line means.

## Rules

- Don't cover the hook's first second, or lines that depend on the speaker's face.
- Don't use one clip twice, and don't let one location dominate.
- Hold a shot long enough to read. Use the style's numbers.
- Check `category` and `avoid` in each result.
- `find_similar` finds other takes of a shot that nearly works. `browse_library` shows what the library holds.
- `log_choice` records a shot that was wrong for a line, so it ranks lower next time.

## When the library has nothing

The raw clips are a B-roll library too: takes the cut didn't use, and the parts of used clips with no speech. Look for establishing shots, walking, hands on a keyboard or phone, a screen, the room. Check candidates with `view_frames` and pick by meaning, the same way.

Never fill a B-roll gap with a graphic. If even the raw clips have nothing, stay on the speaker and say in your summary what to shoot next time.

## Envato Elements

When `envato` tools are connected and nothing above fits, `search_stock_video` can suggest clips. Envato only searches: give the user up to three links in your summary and say which you'd use. Never describe an Envato item as placed, and never use a frame from its preview.
