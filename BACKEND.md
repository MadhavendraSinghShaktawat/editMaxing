# Shifu Dojo backend plan

The engine runs on the user's Mac. The web UI and the Mac app are clients of the same local service.

Status key: `[x]` built and tested on a real run, `[~]` built but not yet tested on a real run because it needs something Dojo doesn't have here (noted on the line).

## 1. Foundation
- [x] Local engine in TypeScript on Node 24, bound to 127.0.0.1 only
- [x] Per-install token, Host and Origin checks to block other websites reaching it
- [x] SQLite with WAL and FTS5, plus versioned migrations
- [x] Content-addressed file store keyed by SHA-256, so nothing is processed twice
- [x] Live events over SSE with replay after reconnect
- [x] Priority job queue: one heavy job at a time per Mac, cancellable and resumable
- [x] Doctor screen: claude, ffmpeg, Python, git, the native helper and free disk

## 2. Claude accounts (the main thing)
- [x] Each account gets its own `CLAUDE_CONFIG_DIR`
- [~] Sign-in runs Claude's own `claude auth login`. Dojo never reads or stores tokens (isolation tested; a full second sign-in needs a person at the browser)
- [x] Real 5-hour, weekly and per-model limits, per account
- [x] Real model and effort lists from `supportedModels()`, per account
- [x] Manual account choice per chat. No automatic rotation between accounts
- [~] API key mode for accounts that use a Console key, stored in macOS Keychain (needs a Console key)

## 3. Chats
- [x] One unmodified `claude` process per chat through the Agent SDK
- [x] Streaming replies, tool activity, interrupt and resume after restart
- [x] Per-chat model, effort and account
- [x] Questions become decision cards; hard-to-undo actions wait for approval
- [x] Chats and messages survive a reload
- [x] Nothing stops an edit except publishing, paying, or changing source footage
- [x] One editor per video. No helper agents can be started

## 4. The editing brain (the only way videos are edited)
- [x] The explainer-editor skill is a tool pack, "Editing brain": a checkout of its public repo at one pinned commit, so only what that repo shares is ever installed (checked: the public copy has no brand answers, notes, footage or reference downloads)
- [x] The pack installs its Python tools and fetches its speech, face and hearing models up front, about 3 GB (run for real on 2026-12-03). The audio separation model is fetched by its own library into the Mac's Hugging Face cache
- [x] It installs itself when the engine starts on a Mac that has git, ffmpeg and Python. The Owner sees its progress under Settings → This Mac → Setup. An install cut off halfway starts again by itself, because only the installer's last step marks it installed (seen for real: restarted mid-install and it carried on)
- [x] `DOJO_MIND` points the engine at a checkout that is already set up, for development (tested live against the real skill)
- [x] Memory per person: brand answers and feedback live in `minds/member-<id>`, and nobody else's editor can read them. A video for a client uses `minds/client-<id>`, shared by everyone who edits for that client
- [x] The brain's built-in example styles are never offered: with a private memory folder its tools list no styles until the person teaches one (tested with the skill's own `memory.py`)
- [x] A style's brain files (numbers, brief, lessons, and any theme or script built for it) live in the style's own folder and follow the style's sharing. Shared for use: readable, not writable
- [x] Teach once: a style is studied the first time a video uses it, and every later video finds it studied
- [x] A style studied before it had a place on the board joins the style made later from the same video
- [x] New video won't start without a style or a reference. "None, the editor decides" is gone, and the style of the last video is already picked
- [x] No stops: the editor asks no intake questions and waits for no approval. It answers the brain's intake from the style, the footage and the message, shows a cut, and takes corrections on that. Asking for the plan first is one sentence in the prompt
- [x] A video gets only the steps it needs: a plain cut-down is a rough cut and nothing else
- [x] Learning from corrections, two places: the person's notes (taste, and `CHECK:` lines that are run before every cut is shown) and the style's lessons
- [x] `show_cut` pins a video the brain rendered at the top of the chat; `brain_status` tells the editor where things stand
- [x] Several edits at once: heavy steps (renders, mattes, stem separation) take turns through `library/plugin/bin/heavy`, one to three at a time by the Mac's cores (`DOJO_HEAVY_SLOTS` overrides). Everything else runs side by side (tested with two steps racing for one and two slots)
- [x] Approvals: the brain's tools and the person's own memory never ask. The shared brain folder stays read-only, and another person's memory still asks
- [x] On a Hub, a teammate's sandbox can read the brain and write only their own memory and the styles they may edit
- [x] `.gitignore` now carries the same rules as the brain's repo: no studio data, no taught memory, no renders or footage, no reference downloads, no paid sound packs, no secrets, no models
- [~] A full edit run by the brain from inside Dojo (needs a real video on a signed-in account)
- [x] One way to teach a style: start a video with a reference. It is studied in the chat, saved with `save_style`, and ready to use with no draft to approve
- [x] Until the brain is installed, an editor says so and edits nothing
- [x] Hearing tools in chats come from the brain's own copy of Earshot
- [x] Deleting a style deletes everything the brain learned about it
- [x] The earlier way of editing is removed: the Director, the Motion agent and Motion library, storyboards, the Edit Document and its renderer, the old style learner and style mixing, shared repo styles, reference marks, the Earshot, Motion, Depth and Camera tracking packs, the vendored motion and sound skills, and every native tool except frame analysis
- [ ] Old tables (edit documents, Motion library) are left in existing databases, unused

## 5. B-roll library
- [~] Upload and Google Drive import with de-duplication by hash and perceptual hash (upload tested; Drive tested only with mocked responses, needs a real public link)
- [x] Shot detection, colours, motion, sharpness, on-screen text, faces, filmstrips
- [x] Claude writes meaning cards in growing batches of 10, 20, 30, 40
- [x] Usage estimate after the first 10, and the user picks how many to analyze
- [x] Editors go first: indexing pauses while chats work or usage is low
- [~] OpenRouter embeddings for meaning cards, text only (tested with mocked responses, needs a key; the default model is confirmed on OpenRouter)
- [x] Hybrid search: vector, keyword and filters, fused and diversified
- [x] Generated category tree that never needs re-embedding
- [x] Taste memory from picks and rejections
- [~] Each card records the shot's role (literal, proof, metaphor, contrast, list, texture) and the layouts it fits; search can filter on both, and older cards without them still match (schema and filters tested; needs a real batch of cards)
- [x] Tools for the editor: search_broll, browse_library, view_filmstrip, find_similar, use_clip (hands the file and range to the edit plan), log_choice

## 6. Teams, Studio Hub and memory
- [x] Studio mode in Settings: Single user (default), Studio Hub, or Join a Hub. Owner only, from the Mac app on the Hub
- [x] Versioned migration: everything already on a Mac belongs to one Owner, with a "My B-roll" library (tested on a copy of a real studio)
- [x] Members with Owner, Admin and Editor roles. Only the Owner hands out admin rights
- [x] One-time invite links that expire in 7 days. The token sits after `#` and only its SHA-256 hash is stored
- [x] Passkey sign-in with SimpleWebAuthn: discoverable credentials, user verification required, `none` attestation
- [x] Sessions in an HttpOnly, SameSite=Strict cookie (`__Host-` and Secure on https), 30-day sliding expiry, revocable per device
- [x] Origin check on every change made with a cookie, Host allow-list, rate limits on sign-in, no-frame and no-plugin headers
- [x] Every request knows its person. Chats, Claude accounts, jobs, files, recipes and usage are private to their owner
- [x] Live events only reach the person they belong to
- [x] Admin Team section: invites, roles, removal, devices, clients and an activity log
- [x] Admin Users section: view and remove any member's chats, styles, memory, libraries and recipes, all logged. No editing
- [x] Members are told admins can see their work, on the invite page and in My account
- [x] Closing a Hub: 14 days to export, then access ends and data is archived, not deleted
- [x] Export of a person's work as a zip (chats with finished files, memory, styles, recipes, B-roll list)
- [x] Everyone brings their own Claude login. A chat can only run on an account its person owns. Epidemic keys are per person
- [x] Personal B-roll libraries, shared by their owner with chosen colleagues or the whole team, as "use" or "add"
- [x] A clip is analysed once however many libraries hold it; near-copies borrow the original's card without exposing it
- [x] Styles share the same way, as "use" or "edit"
- [x] Memory at three levels: personal, client, team. The most specific wins. Clients are created and assigned by admins
- [x] Memory learns with a small Claude call on the person's own login, after a chat goes quiet, from their messages, B-roll picks and version restores only
- [x] Lessons are suggestions until kept in one tap, or until they come up twice. Contradictions replace old rules; missed rules are flagged; unused rules are set aside after 120 days
- [x] B-roll taste: picks against the options passed over become taste rules, and ranking learns per person. With enough taste, the editor asks less
- [x] Admins see personal rules three or more people learned, and can make them team rules
- [~] Company Google Shared Drive through a service account: shared libraries upload with resumable chunks (signing and chunk flow tested with fakes; needs a real service account and Shared Drive)
- [~] Tailscale integration: status, use its https name as the Hub address, turn Tailscale Serve on or off (needs Tailscale installed)
- [~] Claude sign-in for a teammate on another computer, by pasting Claude's code back (needs a real remote sign-in)
- [~] Passkeys on the real Hub address (tested up to the passkey challenge on localhost; needs the https subdomain)
- [ ] A Mac member working locally with sync to the Hub. Needs a reachable Hub to build against; not started

## 7. Scrape Creators
- [x] Each person adds their own Scrape Creators API key in My account. It's checked with the free credit-balance call before it's saved, and stored in the Keychain
- [x] Paste a social link as raw footage or a reference in New video. The engine checks the link first, so an unsupported one is refused with the reason and costs nothing
- [x] Supported: TikTok, Instagram, Facebook, X, Threads, Reddit, Snapchat Spotlight, Pinterest, Bluesky, Truth Social, Twitch clips, Kick clips, Rumble. YouTube and LinkedIn are refused, because Scrape Creators returns only their details
- [x] Finds the video file in each response (no-watermark TikTok, HD Facebook, the highest-bitrate MP4 on X, Reddit's stream with sound), downloads it to the file store, and checks it has video
- [x] Only public https files are downloaded, and every redirect is checked, so a response can't point the engine at a private address
- [x] If the platform's CDN refuses, TikTok, Instagram and Truth Social retry once with Scrape Creators' permanent copy (about 10 credits)
- [~] Downloading from the CDN was tested with a real Instagram reel; the Scrape Creators API calls were tested with recorded and fake responses (needs a real key, and real video posts on X, Threads, Reddit, Snapchat, Pinterest, Bluesky, Twitch, Kick and Rumble, whose video fields the docs don't show)
- [~] Optional hosted Scrape Creators MCP in chats, turned on per person in Integrations, with the key passed through the environment as `x-api-key` (needs a real key)

## 8. Raw clips, scripts, drafts and downloads
- [x] New video takes many raw clips: dropped files, a Google Drive file or a whole shared folder, or social links
- [x] Optional script, pasted or uploaded (.txt, .md, .docx, .doc, .rtf, .odt through macOS textutil)
- [x] A message carries up to 200 attachments
- [x] New video keeps a draft in the engine per person, saved as you go, restored on open, cleared on start or Discard
- [x] Pasted links download as background jobs in their own lane, keep going when the window closes, and resume from the last byte after a crash
- [x] A link already fetched returns its file at once; the same link pasted again joins the running download
- [x] Dropped files are fingerprinted and skipped if that person uploaded them before
- [x] A reference the person already taught (the same file, or the same video downloaded again) brings its style

## 9. Compact context (as in T3 Code)
- [x] Context-window meter beside Send: a ring, and a popup with "Context Window", percent and tokens used of the window, the auto-compact line, and **Compact context** (disabled while the editor is working)
- [x] `/compact` typed in the chat runs Claude Code's own compact
- [x] Each compaction is a divider in the chat: "Compacting context", then "Context compacted 412k → 38k tokens", or "Context compaction failed"
- [x] A chat over 200,000 tokens that comes back after Claude's prompt cache expired (about an hour on a subscription, 5 minutes with an API key) shows a **Compact** chip by Send; Send becomes **Compact and send**, and the chip switches to **Keep**
- [x] The context reading comes from Claude Code after each turn and each compaction (checked on a real session: `/compact` emits compacting, success and the boundary with before and after tokens)
- [ ] Not built: T3 Code's "Auto-compact after" setting and "Compact idle threads" (Before the cache expires / When you return / Never)

## 10. Agents survive closing the app (as in T3 Code)
- [~] The engine runs as a launchd login service (`com.socialshifu.dojo.engine`), not as the app's child, so closing the window, quitting or a crashed app never stops editors. launchd starts it at login and again after a crash; logs go to `~/Library/Logs/Shifu Dojo/engine.log` (compiles; needs a real install)
- [~] After an update the app restarts an older engine, asking first when editors are working (needs a real install)
- [~] Closing the window keeps the app in the menu bar: who's working, Open Studio, Open in Browser, Stop or Start the engine (compiles; needs a real install)
- [x] After a restart, each cut-off turn continues by itself with T3 Code's "Continue where you left off…" message; the chat says "Shifu Dojo restarted and resumed this turn"
- [x] A chat that restarts 3 times within 5 minutes stops continuing and waits for a message
- [x] Awaited work a restart orphaned, like a render, is closed instead of showing as running forever
- [x] Settings → This Mac shows the background engine and who's working, with Stop for the Owner

## Rules for this build
- Claude's own login flow only. No token handling, no shared logins, no rotation.
- Every Claude call uses the unmodified `claude` binary.
- Local tools run without AI wherever a measurement can answer the question.
- Anything unverified is marked as unverified in the final report.
