# DashApp explainer video

A 60-second, 1920 × 1080, 30 fps explainer for dashapp.cloud, made with Remotion. The DashApp logo sits in the bottom-right corner of every scene, and the video ends on the logo and a contact card for buildmymvp@dashapp.cloud.

```sh
npm ci
npm run studio      # preview and scrub in the browser
npm run render      # writes out/dashapp-explainer.mp4
npm run preview     # half-size render for quick checks
npm run typecheck
```

## Script

| Time | Scene | Says |
| --- | --- | --- |
| 0–4 s | Hook | Got an app idea? Building it the usual way is slow, costly and risky. |
| 4–11 s | Problem | Months before a real user, budget spent up front, features built on guesses, prototypes rebuilt. |
| 11–16 s | Reveal | The dashapp.cloud logo assembles. Build fast. Validate early. Scale confidently. |
| 16–21 s | What we build | We build your product, iOS app, Android app, web app, admin portal, MVP, in 30 days. |
| 21–30 s | 30-day build | A day counter from 0 to 30 across the six build phases, ending on Day 30 · Live. |
| 30–33.5 s | Native | One Kotlin Multiplatform codebase, two native apps. |
| 33.5–37 s | Stack | Rust, MongoDB, React portals, MCP, Docker and GitHub Actions. The MVP is the production codebase. |
| 37–43 s | Operations | Admin, CRM, analytics, marketing, email, SMS, WhatsApp and MCP tools. |
| 43–50 s | Validation | The sample funnel, then continue, improve, pivot or scale. |
| 50–54 s | Scale | MVP, then validation, growth and enterprise, all on the same app. |
| 54–60 s | End card | The logo, "Let's build your MVP", and buildmymvp@dashapp.cloud. |

The copy comes from `website/src/data/site.ts`. When the site's claims change, update the scenes in `src/scenes/` to match. To change how long a scene runs, edit `SCENES` in `src/Explainer.tsx`. The logo grid in `src/brand.ts` is a copy of `website/src/data/brand.ts`.

## Music

The soundtrack is original. `music/generate.mjs` synthesizes it in code, with no samples or licensed audio, and writes `public/music.mp3`. Run `npm run music` and then `npm run render` after changing the track. You need ffmpeg on your PATH.

The track runs at 120 BPM in A minor, so every scene cut falls on a beat:

| Time | Music |
| --- | --- |
| 0–4 s | Soft pad and plucks, rising into a hit at the first cut |
| 4–11 s | Tension: half-time kick, pulsing bass, hats, and a riser |
| 11 s | The drop, timed to the logo reveal |
| 11–50 s | Full groove: four-on-the-floor kick, claps, bass, 16th-note arpeggio and a lead hook. A whoosh plays on each cut |
| 50–54 s | Build-up: the snare roll speeds up and the kick drops out |
| 54–60 s | The final hit on the end card, a held A-minor chord, then a fade out |

If you change scene timings in `src/Explainer.tsx`, update `CUTS` at the top of the generator to match. To use a different track instead, replace `public/music.mp3` with one you're licensed to use. The video fades it in and out.
