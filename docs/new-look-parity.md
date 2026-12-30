# Classic and the new look: function by function

Part of OL-118 ([#321](https://github.com/Eyevinn/open-live-studio/issues/321)), made in
OL-118a ([#371](https://github.com/Eyevinn/open-live-studio/issues/371)).

Every page, panel, dialog and pop-out in Classic, where it is in the new look, and the result.
Built from the code on `main` at `d846ca1` (routes in `src/app.tsx`, `src/pages/*`, the
dialogs they open, and `src/pages/PanePage`), not from memory.

**Results**

- **present**: the new look has it, with its own new-look version.
- **present (Classic reused)**: the new look shows the same Classic component or dialog, so it
  works the same way.
  Since OL-124c ([#370](https://github.com/Eyevinn/open-live-studio/issues/370)) a reused
  dialog built on `ui/Modal` gets the new-look frame (popover surface, no frame lines, sans
  title) in the new look; its contents stay Classic.
- **present, restyle tracked in #365**: works in the new look, but still has the Classic style.
- **missing → own issue**: the new look does not have it. Filed as its own issue for the PM to accept.
- **intentionally dropped**: left out on purpose; the reason is quoted.

How the switch works: `ByLook` (`src/components/look/ByLook.tsx`) shows a screen's new version
in the new look, or the Classic version when there is none. State, API calls and WebSocket
commands are shared by both looks; only what is shown differs.

## Missing (each its own issue)

| # | Function | Classic | New look |
|---|---|---|---|
| 1 | Help ("i") text on each production-screen panel (Multiviewer, PGM, Controller, Looks, Clips, Guests, PiP, Audio) | `SectionLabel tooltip=…` in `ControllerPage/index.tsx`, text in `ControllerPage/panelHelp.ts` (`PANEL_HELP`) | **present** since [#382](https://github.com/Eyevinn/open-live-studio/issues/382): `NlPanel help=…` shows an "i" button (hover, focus or tap; Escape closes) on all eight panels, text in `NEW_LOOK_PANEL_HELP` (Classic's text where it still fits) |
| 2 | Help text on each production setting (`mix_latency`, `clock`, `pgm_*`, `bitrate`, `multiview_*`, `num_aux_buses`, `num_groups`, `ebu_main`, `num_pips`) | `PROP_TOOLTIPS` in `lib/production-property-help.ts`, shown as an "i" tooltip by `components/ui/ProductionConfigFields.tsx` | **present** since [#383](https://github.com/Eyevinn/open-live-studio/issues/383): `NlPropertyFields` shows the same text as an inline hint under each setting (`NEW_LOOK_PROPERTY_HINTS` first, so `multiview_layout` keeps its own hint), in edit and read-only mode, tied to the control with `aria-describedby`; covers Production options, New production and Saved settings |
| 3 | Shorter audio faders on tablet | `faderHeight={isTablet ? 160 : undefined}` on `AudioPanel` | **present** since [#384](https://github.com/Eyevinn/open-live-studio/issues/384): `NlAudioPanel faderHeight={isTablet ? 160 : undefined}` gives every strip (channels, Main, MON, groups, AUX and its sends) a 160 px meter and fader on tablet; to be checked on a real tablet after merge |

## App frame and routes

| Classic | Where in Classic | Where in the new look | Result |
|---|---|---|---|
| Routes `/` → `/productions`, `/productions`, `/setup/*`, `/studio`, `/pane/:pane` | `app.tsx` | Same routes; each page picks its look | present |
| Left menu (logo, I/O, Productions, active page) | `layout/NavBar.tsx` | Own menu (`NlNavBar`): purple mark, "Control room" / "Inputs and outputs" with icon and name, current page by tint, bar and `aria-current`; Control room always opens the list of productions (OL-124a, #368) | present |
| Connection status (Open Live, Strom, database) | `ui/ConnectionStatus.tsx` in the menu | `NlConnectionStatus` in the same file: dot and word, same polling, details on hover or focus (OL-124a, #368) | present |
| Page header | `layout/PageHeader.tsx` | Same header on Control room; Inputs and outputs and the production screen have their own | present (control room header restyle in #365) |
| Idle warning across pages ("Open mixer") | `layout/GlobalIdleBanner.tsx` | Same component, in `Shell`, with a new-look branch (OL-137 part 3, #405): warning colour with a clock icon like the mixer's own warning, sans font, "idle" in lower case, no orange; same countdown, texts and "Open mixer" link (new-look button style, visible focus) | present |
| Toasts | `ui/ToastContainer.tsx` | Same component, same strip and place (#398), with a new-look branch (OL-137 part 3, #405): sans font, no red, orange or monospace; an error has a warning-colour bar and warning icon (and "Error:" for screen readers), an info message a neutral bar and "i" icon; Reconnect and close are `NlButton`s with a visible focus; same lifetime, close and Reconnect | present |
| Error page | `ErrorBoundary.tsx` | Same | present (Classic reused) |
| OSC sign-in, connection check, keep-alive | `hooks/useOscAuth`, `useConnectionCheck`, `useSessionKeepAlive` in `Shell` | Same | present |
| Phone tier (read-only notice, tally strip) | `OperatorLiteNotice`, `PhoneTallyStrip` | Same branch in both looks | present (Classic reused) |

## Control room (Classic: Productions, `/productions`)

| Classic | Where in Classic | Where in the new look | Result |
|---|---|---|---|
| Productions tab: list, count, refreshing | `SetupPage/ProductionsPanel.tsx` | `ProductionsPage/control-room/NlControlRoom.tsx` ("Running now" / "Not running") | present |
| Activate | `ProductionsPanel` row | `NlControlRoom` "Activate", with a ready check first | present |
| Deactivate, and the stop dialog (people connected) | `ProductionsPanel` row and dialog | "Deactivate" on the running card → same question in `NlDialog` (OL-124c) | present |
| Activate/deactivate error | `ProductionsPanel` row | `NlControlRoom` card and row | present |
| Open the production screen (Studio link, click on an active row) | `ProductionsPanel` | "Open production" | present |
| Options (button, click on an inactive row) | `ProductionsPanel` | "Options" → Production options page | present |
| Recordings shortcut | `ProductionsPanel` row | More menu → Recordings | present |
| Save to file | `SaveProductionDialog` | More menu → same dialog, with new-look contents since OL-137 part 4 ([#406](https://github.com/Eyevinn/open-live-studio/issues/406)) | present |
| Delete, and its dialog | `ProductionsPanel` | More menu → same question in `NlDialog` (OL-124c) | present |
| Restore from file | `RestoreConfigDialog` | "Restore from file" → same dialog, with new-look contents in every step (#406) | present |
| Copy links (WHIP in, WHEP program, SRT out, WHEP outputs) | `ProductionEndpointPills` | Same, on the running card: new-look `InlineCopyButton`, labels in sentence case ("WHIP in", "WHEP out: Program", "SRT out") (#406) | present |
| On Air, people connected, idle countdown, "Idle timeout" | `ProductionsPanel` badges | `NlControlRoom` card and row | present |
| Deleted sources/outputs/graphics warnings, activation warnings, recording-without-output warning, secrets to set before going live | `ProductionsPanel` badges and tooltips | `NlControlRoom` text on card and row | present |
| "Production deactivated" / "went idle" dialog | `ProductionsPage/index.tsx` | Same notice in `NlDialog` (OL-124c) | present |
| Configs tab: list, new, edit, delete | `SetupPage/ConfigsPanel.tsx` | "Saved settings" tab, `control-room/NlSavedSettingsTab.tsx` | present |

### New production dialog → New production page

| Classic | Where in Classic | Where in the new look | Result |
|---|---|---|---|
| Name, air time | `ProductionsPanel:CreateProductionModal` | `NlProductionOptionsPage:NlNewProductionPage`, General | present |
| Sources (rows, + New input, at least two) | `SlotRow` | Sources section, `SlotRow` in its new-look version since [#404](https://github.com/Eyevinn/open-live-studio/issues/404) (new-look select and ✕, missing source in the warning colour with an icon); + new source from the page | present |
| Graphics (DSK) | `GfxSlotRow` | Graphics section, `GfxSlotRow` in its new-look version since [#404](https://github.com/Eyevinn/open-live-studio/issues/404) | present |
| Guest slots | `GuestSlotsField` | Guests section, `GuestSlotsField` in its new-look version since [#404](https://github.com/Eyevinn/open-live-studio/issues/404) (sentence case, no orange) | present |
| Outputs (+ New output) | `OutputSlotRow` | Outputs section, `OutputSlotRow` in its new-look version since [#404](https://github.com/Eyevinn/open-live-studio/issues/404) (Recording and TAMS tags without red or capitals, a refusal in the warning colour with an icon) | present |
| Settings groups (Strom, PGM, Multiviewer, Audio, PiP, AUX send routing) | `ProductionConfigFields` | Picture quality / Audio / PiP / Advanced, `NlPropertyFields` (all 13 settings) | present, with help text (#383) |
| Load saved config / save as config | `CreateProductionModal` | "Load saved settings" / "Save these settings" | present |
| Cancel / Create | `CreateProductionModal` | Back (asks about unsaved changes) / Create | present |

### Production options dialog → Production options page

| Classic | Where in Classic | Where in the new look | Result |
|---|---|---|---|
| Name, air time (read-only while live) | `ProductionsPanel:ProductionOptionsModal` | `NlProductionOptionsPage`, General | present |
| Sources: assign, unassign, remove, move, missing source, live list | `SlotRow`, `SourceAssignmentBadge` | Sources section, both in their new-look version since [#404](https://github.com/Eyevinn/open-live-studio/issues/404) (a missing source in the warning colour with an icon, not red); plus source check | present |
| Recording: program and per source, S3 and TAMS | `RecordTargets`, `CaptureFlowIndicator` | `NlRecordingGrid` (same targets). Since [#404](https://github.com/Eyevinn/open-live-studio/issues/404) the TAMS capture mark (`CaptureFlowIndicator`) and "Recording now" (`RecordingNowMark`) next to the boxes have their new-look version: sentence case, no red for a problem (writing is `--nl-next`, starting/stalled/error is `--nl-warning`, the label says which; "Recording now" has an `--nl-on-air` dot with the text). The rest of the grid is still to do | present |
| Graphics (DSK) | `GfxSlotRow` | Graphics section, new-look version since [#404](https://github.com/Eyevinn/open-live-studio/issues/404) | present |
| Guest slots with recording, read-only while live | `GuestSlotsField`, `GuestSlotBadge`, `RecordTargets` | Guests section, all in their new-look version since [#404](https://github.com/Eyevinn/open-live-studio/issues/404) (purple record boxes, an error in the warning colour with an icon, "Recording now" in sentence case with an on-air dot while live) | present |
| Outputs: assign, unassign, one Recording / one TAMS | `OutputSlotRow`, `RecordingTag`, `TamsTag` | Outputs section, new-look version since [#404](https://github.com/Eyevinn/open-live-studio/issues/404) | present |
| Settings (saved on Done), load saved config | `ProductionConfigFields` | `NlPropertyFields` sections, "Load saved settings" | present, with help text (#383) |
| Live notice, Done | `ProductionOptionsModal` | Banner and section notes, Done | present |

## Inputs and outputs (Classic: I/O, `/setup`)

| Classic | Where in Classic | Where in the new look | Result |
|---|---|---|---|
| Seven tabs, `?tab=`, `?edit=`, `?focus=`, `?production=` | `SetupPage/index.tsx` | `new-look/NlInputsOutputsPage.tsx` (same query handling) | present |
| Save configuration dialog | `SaveConfigDialog.tsx` | "Save to file" → same dialog, with new-look contents (#406) | present |
| Restore from file dialog (secrets step, edit links) | `RestoreConfigDialog.tsx` | "Restore from file" → same dialog, with new-look contents in every step, the secrets step included (#406) | present |
| **Sources**: list, type, gateway, uplink, warnings, copy address | `SourcesPanel.tsx` | `NlSourcesTab.tsx` | present |
| New source dialog (SRT/EFP/HTML/clip) | `SourcesPanel:NewSourceDialog` | Same dialog with new-look contents since OL-137 part 1 ([#403](https://github.com/Eyevinn/open-live-studio/issues/403)): "New source", sentence-case labels, new-look fields and buttons, the chosen type and Save in purple, errors and warnings in the warning colour with their text. The clip reference fields get the new look in [#401](https://github.com/Eyevinn/open-live-studio/issues/401) | present |
| Edit source dialog (SRT direction, clip and bucket browser, audio tracks, HTML sign-in window and credential) | `SourcesPanel` edit dialog, `SrtDirectionFields`, `ClipReferenceFields`, `BucketBrowserModal`, `AudioTracksFields` | `NlSourceEditPanel.tsx` (same fields); the SRT and audio track fields have new-look contents since #403 (`useFieldClasses`, `nlForm`), the clip fields and bucket browser in #401 | present |
| Audio streams dialog | `AudioStreamsModal.tsx` | "Tracks" → same dialog, with new-look contents (#406) | present |
| Delete source dialog | `SourcesPanel` | `NlDeleteDialog.tsx` (says where it is used) | present |
| **Gateways**: health, devices, inputs | `GatewaysPanel.tsx` | `NlGatewaysTab.tsx` | present |
| **Storage**: list, free space, new (S3 / TAMS), edit, test, delete | `StoragePanel.tsx`, `TamsStorageFields` | `NlStorageTab.tsx` (same `TamsStorageFields`, with new-look contents since #403) | present |
| **Intercom**: status, URL and keys, test, save, remove | `IntercomPanel.tsx` | `NlIntercomTab.tsx` | present |
| **Graphics**: list, new, edit, delete | `GraphicsPanel.tsx` (SetupPage) | `NlGraphicsTab.tsx` | present |
| **Outputs**: list, copy viewer address, status | `OutputsPanel.tsx` | `NlOutputsTab.tsx` | present |
| Output health "DOWN" | `OutputsPanel:StatusBadge` | `OutputStatusMark` | intentionally dropped: "The backend's `down` is not read as a Problem: it is also what every output of a production that is not running reads" (`lib/outputStatus.ts`) |
| New output dialog (SRT/EFP, RTMP, recording, TAMS) | `OutputsPanel:NewOutputDialog` | Same dialog with new-look contents since #403: "New output", sentence-case labels, new-look fields and buttons, the chosen type, platform and Save in purple, errors and warnings in the warning colour with their text | present |
| Edit output dialog | `OutputsPanel` | `NlOutputPanel.tsx:NlOutputEditPanel` (same fields); the SRT, RTMP, recording storage and TAMS fields have new-look contents since #403 | present |
| Delete output dialog | `OutputsPanel` | `NlDeleteDialog` | present |
| **Recordings**: filters, refresh, upload notices, download | `RecordingsPanel.tsx` | `NlRecordingsTab.tsx` (same hook) | present |
| Recording player dialog | `RecordingPlayerModal.tsx` | Same dialog, with new-look contents (#406) | present |
| Delete recording dialog | `RecordingsPanel` | `NlDeleteDialog` | present |

## Production screen (`/studio`)

| Classic | Where in Classic | Where in the new look | Result |
|---|---|---|---|
| Production name, panel show/hide buttons, LIVE | `ControllerPage/index.tsx` header | `new-look/NlTopBar.tsx` | present |
| Timer bar (program timer, start time, clock) | `TimerBar.tsx` | Same, in `NlTopBar` | present (Classic reused) |
| Idle warning with Keep active | `IdleWarningBanner.tsx` | Same | present (Classic reused) |
| Flow error banner | `FlowErrorBanner.tsx` | Same | present (Classic reused) |
| Panel help ("i") text | `SectionLabel tooltip=`, `ControllerPage/panelHelp.ts` | `NlPanel help=`, `NEW_LOOK_PANEL_HELP` in `ControllerPage/panelHelp.ts` (#382) | present |
| **Multiviewer panel**: picture, output picker, audio track, mute, full screen, pop out, hide | `ProgramPreview.tsx` and header | `new-look/MonitorPanels.tsx:NlMultiviewerPanel` (same picture), `ListenTo.tsx` | present |
| **PGM panel**: same controls | `PgmPreview.tsx` and header | `MonitorPanels.tsx:NlPgmPanel` | present |
| **Controller panel**: preview select, PiP select, Take, Auto, FTB, transition type and duration, tile badges | `TransitionPanel.tsx` | `new-look/NlControllerPanel.tsx` (FTB is a hold; can be turned off) | present |
| Label (OVL) slider | `TransitionPanel` | `new-look/LabelsControl.tsx`, on the Multiviewer | present (moved) |
| DSK | `DskPanel.tsx` | `NlControllerPanel:NlDskRow` | present |
| Macros | `MacroBar.tsx` | none | intentionally dropped: hidden in both looks, "Macros panel is deliberately hidden (implementation preserved in code, not wired into the UI yet)" (`MACROS_ENABLED = false`) |
| Controller options dialog (visible transitions, video and audio delay per source) | `ControllerOptionsContent` in `index.tsx` | `new-look/NlControllerSettings.tsx` (favourite transitions, delays) | present |
| Keyboard shortcuts dialog (rebind, reset, import/export) | `KeyboardShortcutsDialog.tsx`, `keymapFile.ts` | Same dialog, "Keys", with new-look contents (#406) | present |
| Shortcuts cheat sheet (`?`) | `ShortcutsHelpOverlay.tsx` | Same, "?", with new-look contents (#406) | present |
| **Looks panel**: effect per source and master | `LooksPanel.tsx` | `new-look/NlLooksPanel.tsx` | present |
| **Clips panel**: pick, cue, play, pause, stop, scrub | `ClipPanel.tsx` | `new-look/NlClipPanel.tsx` (same hook) | present |
| New clip dialog (and its "Clip added" step and bucket browser) | `NewClipDialog.tsx`, `ClipReferenceFields`, `BucketBrowserModal` | Same dialog, new-look fields and buttons ([#401](https://github.com/Eyevinn/open-live-studio/issues/401)) | present |
| **Guests panel**: invite, copy link, revoke, remove, return mode | `GuestPanel.tsx` | `new-look/NlGuestPanel.tsx` (same hook) | present |
| Talkback (hold, latch, listen, devices) | `GuestTalkback.tsx` | `NlGuestPanel` talkback | present |
| **PiP editor panel** | `PipPanel.tsx` | `new-look/NlPipPanel.tsx` (same editor hooks) | present |
| **Audio panel**: faders, On, AFV, PFL, AFL, groups, monitor, AUX, meters, loudness | `AudioPanel.tsx` | `new-look/NlAudioPanel.tsx` (same commands) | present |
| Shorter faders on tablet | `AudioPanel faderHeight` | `NlAudioPanel faderHeight` (#384) | present |
| Audio processing (gain, HPF, gate, compressor, EQ, limiter) | `ProcessingPanel.tsx` (slide-over) | `new-look/NlEffectsPanel.tsx`; its number fields (`ParamControl`) have the new style and the warning colour since #406 | present |
| Audio options dialog (AFV ramp up/down) | `index.tsx` Audio Options modal | `NlAudioPanel` settings, AFV fade times | present |
| Toasts (e.g. PiP without background on take) | `index.tsx` | Same | present |

## Pop-out windows (`/pane/:pane`)

| Classic | Where in Classic | Where in the new look | Result |
|---|---|---|---|
| Multiviewer pop-out | `PanePage` multiviewer | `PanePage:NewLookPane` → production screen with that panel | present |
| PGM pop-out | `PanePage` pgm | Same | present |
| Controller pop-out (with its options dialog) | `PanePage` controller | Same, with `NlControllerSettings` and all shortcuts | present |
| Audio pop-out (with Audio options) | `PanePage` audio | Same, with AFV fade times | present |
| PiP pop-out | `PanePage` pip | Same | present |
| — | — | Looks, Clips and Guests also pop out in the new look | new look only |

## Differences that are not gaps

- In Classic, clicking a row opens Studio, Options or Edit. In the new look, the buttons on the row do it.
- The new look checks that a production is ready before activating it, and asks before leaving unsaved changes.
- FTB is a hold in the new look (it can be turned off in the controller settings).
- The new look's delay fields accept whole milliseconds from 0 to 60000, as the server does.
- On a phone, the looks hide slightly different controls; both follow ADR-001.
