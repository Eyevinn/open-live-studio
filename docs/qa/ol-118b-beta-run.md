# OL-118b: beta run 3, a guest through join-live's page (new look)

This is the record of the third agent-run check of #393 (OL-118b, #372 and #321) on the
**openlivedev beta** (not production). Runs 1 and 2 are in the PR body. Run 2 put a guest on air
with a Python WHIP client. This run uses open-live's own guest page (join-live) in a real browser
with a fake camera and microphone.

- **Date:** 2026-12-29, 23:19–23:28 UTC.
- **Studio:** `olivedev-openlivedev.eyevinn-open-live-studio.auto.prod-se.osaas.io`, opened with
  `?look=new`. The beta runs `main`, so this PR's look button is not deployed there. The new
  look itself is the same code.
- **API:** `olivedev-openlivedev.eyevinn-open-live.auto.prod-se.osaas.io`, `/api/v1/status` →
  `{"db":true,"strom":true}`.
- **Browser:** Playwright's bundled Chromium (headless shell 161.0.8219.4) in the agent sandbox,
  started with `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`. It had two
  separate contexts: the operator (Studio, 1600x900) and the guest. Both got past the OSC gate
  with minted Service Access Token cookies. The operator context could use the clipboard, so
  **Copy link** worked this time.

## Setup (by API, not part of the check)

A throwaway production `qa-ol118b-r3` with Skate 1 on `video_in_0`, Skate 2 on `video_in_1` and
a guest slot (`Whip`, `returnFeed: program-minus`) on `video_in_15`.

## Steps

All operator steps used the new look. Times are UTC. The tally and `session/status` values come
from a poller that read `GET /api/v1/productions/:id` and
`GET /api/v1/guests/:inviteId/session/status` (with the invite token) about once a second. The
guest page's ON AIR badge (`#onair-badge`) and banner were read from its DOM every 0.5 s.

| Time | Step | Result |
|---|---|---|
| 23:21:10 | Control room → **Activate** → "Start qa-ol118b-r3?" → **Start anyway** | `status: active`, tally pgm `video_in_0`, pvw `video_in_1`. Row moved to "Running now". |
| 23:21 | Running now → **Open production** | Production screen. Multiviewer and Program showed video. "Guest 1 · In 16" was empty. |
| 23:22:12 | **Guests** → **Invite** (slot 1) → Guest label `qa guest joinlive`, Invite lifetime 1 hour → **Create invite** | Slot 1: "Invite expires in 60m", **Copy link**, **Revoke**. API: invite on `video_in_15` with that label. |
| 23:22 | Guests → **Copy link** | The clipboard held `…eyevinn-open-live…/guest/guest-invite-0738c10f-…#<token>`. That is the link opened below. |
| 23:22:35 | Guest context: open the link | join-live's page: "Join the broadcast". Camera `fake_device_0`, microphone "Fake Default Audio Input", banner "Camera and microphone ready. Press "Go live" when you're set.", **Go live** enabled, ON AIR badge hidden. |
| 23:22:58 | Guest page → **Go live** | Banner "Connecting…" (23:22:58.6), then "You are live. The studio can see and hear you." (23:23:01.1). `session/status` → `{"onAir":false}` (23:22:59). API guest session `state: joined` on `video_in_15`. |
| 23:23 | Studio, after Go live | The Guests panel changed to **"qa guest joinlive · Joined"** with Return (Program / Mix-minus) and **Remove guest**. Controller input 3 was renamed "qa guest joinlive". Multiviewer input 16 showed Chromium's fake-camera picture (green, moving pie, frame counter). |
| 23:24:00.7 | Controller → **qa guest joinlive 3** (to preview) | Tile "3 Next". Tally **pvw `video_in_15`**, pgm `video_in_0` (23:24:01.3). `session/status` `{"onAir":false}`. ON AIR badge still hidden. |
| 23:24:04.9 | Controller → **Take** | Tile "3 On air", Guests panel "On air". Tally **pgm `video_in_15`**, pvw `video_in_0` (23:24:06.0). `session/status` **`{"onAir":true}`** (23:24:06.0). Guest page: **ON AIR badge visible** and banner class `live onair` (23:24:06.1), `h1` text "Join the broadcast ON AIR". Program showed the guest's picture. |
| 23:24:19.3 | Controller → **Take** (back to Skate 1) | Tally pgm `video_in_0`, pvw `video_in_15`. `session/status` `{"onAir":false}` (23:24:19.4). Guests panel "Preview". ON AIR badge hidden again (23:24:21.1). |
| 23:24:30 | Guest page → **Leave** | "You have left the broadcast." API guest session `state: left`. Guests panel slot 1 "Free", with the invite still listed (expires in 58m). |
| 23:25:53 | Control room → **Deactivate** → confirm **Deactivate** | `status: ended`, `endedReason: deactivated`, tally cleared, `GET …/guests/invites` → `[]`. |

The `session/status` timeline for the run was `onAir` false → true → false:

```
23:22:59.3  {"onAir":false}  pgm video_in_0   pvw video_in_1    (after Go live)
23:24:01.3  {"onAir":false}  pgm video_in_0   pvw video_in_15   (guest on preview)
23:24:06.0  {"onAir":true}   pgm video_in_15  pvw video_in_0    (Take: guest on program)
23:24:19.4  {"onAir":false}  pgm video_in_0   pvw video_in_15   (Take: guest off program)
```

Before Go live and after Leave, `session/status` answered `401 Invalid or expired invite`. This
is expected: the route needs a live session for the token.

## Failed activation shows no error (follow-up #394)

The same throwaway production was then given the existing HTML source on `video_in_2` and
activated from the new-look control room. The beta Strom has no CEF, so the activation fails.
`POST …/activate` returned `200 {"status":"activating"}`, the row showed "Starting… /
Activating…" for about 1 s, and then it went back to **Activate**. For 60 s there was no error
text on the page and no alert or status region other than "Connected". open-live only logs the
reason. Filed as #394. It is not part of this PR.

## Cleanup

The production was deactivated, and the second activation left it `inactive`. Then it was
deleted (`DELETE` → 204, `GET` → 404). Both invites are gone with it. No `qa-ol118b-r3`
production remains. The source list and the other productions are as they were before the run.
The browser and the poller were stopped.

## Not checked in this run

- The look button on the deployed beta. It needs this PR deployed. The unit tests cover it.
- The guest's return audio and picture quality. Only the return video element was seen
  playing.
