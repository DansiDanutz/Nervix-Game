# Controls

The full control map for the Nervix World client (desktop keyboard and mouse,
plus the touch pad). Tuning values are named constants in
`app/src/input/movement.ts` and `app/src/input/pointer.ts`; the key rules are
pure functions in `app/src/input/keys.ts`. Unit tests: `app/src/input/*.test.ts`.
E2E: `app/e2e/controls.spec.ts`.

Scroll down over the world to pull the camera back; scroll up or spread two fingers to move closer. Double-click or Z resets. Each new place starts at normal zoom. R still turns right. Details: [Camera zoom](#camera-zoom-ct6).

## Keyboard

| Key | Action | Notes |
|---|---|---|
| W / ↑ | Walk forward | 4.2 m/s (`WALK_SPEED`), reached smoothly: the velocity eases in at `ACCELERATION` (9/s) and brakes at `DECELERATION` (18/s), so a released key stops within ~0.25 m |
| S / ↓ | Walk back | |
| A / ← | Strafe left | |
| D / → | Strafe right | Diagonals are normalised, never faster |
| Shift (held) | Run | × 1.7 (`RUN_MULTIPLIER`); Shift+W covers 1.6–1.8 × the distance of W |
| Q (held) | Turn left | 1.8 rad/s (`KEY_TURN_RATE`): 1 s ≈ +1.8 rad |
| R (held) | Turn right | 1 s ≈ −1.8 rad. Turning keeps the camera zoom |
| Z | Reset the camera zoom to the default camera | Ignored on auto-repeat, with a modifier and while typing |
| E | Enter the door in reach; otherwise collect a nearby seal | Ignored on auto-repeat |
| Enter | Enter the door in reach | **Pending the `useShellKeys` hookup** (today any Enter enters the door): never while a button, link or other control has focus, Enter belongs to that control |
| Esc | Close the open side menu or a visible panel; otherwise close the guide and leave the venue or house | **Pending the `useShellKeys` hookup** (today Esc always closes the guide and leaves). Only visible layers count, so the hidden side column never holds Esc back inside a house. Holding Esc only ever closes panels: a repeat never leaves |
| G | Toggle the district guide | |

### Rules that apply to every key

- **One typing filter** (`isTypingTarget`): nothing fires while focus is in an
  `INPUT`, `TEXTAREA`, `SELECT` or editable element. Esc in a field never leaves
  the house; W typed in a field never walks.
- **No stuck keys**: held keys clear on window blur, when the tab is hidden
  (`visibilitychange`) and on any Meta press or release (macOS drops keyups
  while ⌘ is held). A key held into a text field still releases.
- **Modifiers**: ⌘/Ctrl/Alt + a shell key (E, Enter, Esc, G) does nothing, so
  browser shortcuts never walk through a door.
- Input changes are timed between render frames. Movement is collision-checked in steps of at most 0.05 s (`MAX_FRAME_DELTA`), with at most 0.25 s of catch-up after a stall. Blur, Meta, a hidden tab or cancelled pad input stops coasting.

### Hookup status

The rules above live in `app/src/input/keys.ts` (`shellKeyActions`),
`app/src/input/shellInput.ts` and `app/src/input/useShellKeys.ts`. The running
app still calls the pre-CT1 `app/src/shell/useWorldKeys.ts` until the lead
applies the hookup patch (`useWorldKeys` re-exports `useShellKeys`, and
`SideMenu` registers an Esc layer and an `EscapeVisibility` provider). The
typing filter and the no-stuck-keys rules for movement are already live.

## Mouse

| Input | Action | Notes |
|---|---|---|
| Drag on the world (any button) | Orbit the camera: horizontal turns, vertical pitches | 0.005 rad per px; dragging right turns right; pitch clamped |
| Click a door (press and release within 6 px) | Enter that door | `CLICK_MAX_TRAVEL_PX` |
| Wheel over the world | Zoom the camera: down moves out, up moves in | Multiplicative: a 100 px notch scales the level by e^0.2 ≈ 1.22 (`WHEEL_ZOOM_PER_PX`), level 0.35–3.5; page scroll elsewhere is untouched |
| Double-click the world | Reset the zoom | |

### Camera zoom (CT6)

Level 1 is exactly the judged default camera. Zooming out lengthens the boom
and, outdoors, tilts it up (`ZOOM_PITCH_LIFT`); above level 1.6
(`AERIAL_ZOOM`) the outdoor camera is aerial: blockers without a manifest height are
taken as roofline-tall (`AERIAL_ROOF_Y`, 9.5 m), so the boom passes over a roof
only once it is really above it and is still pulled in before a facade. Indoors the walls always pull the boom in. The zoom eases
(`ZOOM_EASE_RATE`) unless reduced motion is on, and resets to 1 on Z, on a
double-click and in every new place. The level belongs to the place's canvas
(`bindZoom`), not the document: the keyed per-place canvas remounts the player
controller, so a new place starts at level 1 with no shared store to reset.
Code: `app/src/input/zoom.ts`, `app/src/input/pinchZoom.ts`,
`app/src/player/zoomRig.ts`. E2E: `app/e2e/zoom.spec.ts`,
`app/e2e/zoom-gestures.spec.ts`.

A press is either a drag or a click, never both: the look-drag threshold
(`LOOK_DRAG_THRESHOLD_PX`) equals the door click guard and a unit test keeps
them equal. Clicking the world moves focus off any button, so E and Enter go
back to the world.

## Touch

The on-screen pad (▲ ◀ ▼ ▶) appears when a door is in reach and drives the same
movement as W/A/S/D, with Enter/Exit buttons for the door. A two-finger pinch
on the world zooms the camera (spread moves in) and never turns it: looking is
suspended until every finger has lifted. One finger only looks around. Touch rework
(always-mounted pad, run toggle, turn buttons, `pointercancel`) is CT4.

## Player state

Every frame the controller publishes `{ x, z, yaw, tMs }` to
`app/src/player/playerState.ts` after the position update; readers get a frozen
snapshot with derived ground speed. `yaw` is the look yaw, with forward =
(−sin yaw, −cos yaw), the same value the `__nervixPlayer` dev hook reports.

Pending in the same hookup patch: `nextSnapshot` reports speed 0 for a step
faster than `MAX_GROUND_SPEED` (20 m/s), so a teleport or door transition is
not read as a one-frame run burst. Until it lands, speed spikes for one frame
on a teleport.
