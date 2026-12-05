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
| E | Enter the door in reach; otherwise collect a nearby seal; otherwise, standing at the town guide, ask for the next tip | Ignored on auto-repeat |
| Enter | Enter the door in reach | **Pending the `useShellKeys` hookup** (today any Enter enters the door): never while a button, link or other control has focus, Enter belongs to that control |
| Esc | Close the open side menu or a visible panel; otherwise close the guide and leave the venue or house | **Pending the `useShellKeys` hookup** (today Esc always closes the guide and leaves). Only visible layers count, so the hidden side column never holds Esc back inside a house. Holding Esc only ever closes panels: a repeat never leaves |
| G | Toggle the district guide | |
| F | Read the plaque of the landmark in reach, and put it away again | Only where the prompt offers one: on the square, after the first steps, with no seal waiting there. Ignored on auto-repeat, with a modifier and while typing; Esc also closes it |
| M | Toggle the town map | On the square only. Ignored on auto-repeat, with a modifier and while typing; Esc also closes it |

### Rules that apply to every key

- **One typing filter** (`isTypingTarget`): nothing fires while focus is in an
  `INPUT`, `TEXTAREA`, `SELECT` or editable element. Esc in a field never leaves
  the house; W typed in a field never walks, and a click-to-move walk stops
  when a field takes the keyboard (T opens the chat).
- **No stuck keys**: held keys clear on window blur, when the tab is hidden
  (`visibilitychange`) and on any Meta press or release (macOS drops keyups
  while ⌘ is held). A key held into a text field still releases.
- **Modifiers**: ⌘/Ctrl/Alt + a shell key (E, Enter, Esc, G) does nothing, so
  browser shortcuts never walk through a door.
- Walking advances to the presented frame's time (`document.timeline.currentTime`), so every frame moves the player by exactly the interval it is shown for; an input edge stamped after that time counts from the next frame.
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
| Point while walking forward (W, Shift+W) | Steer: the cursor's distance left or right of the view centre sets the turn rate | On by default (Controls → "Steer with the mouse while walking", saved in this browser). See [Mouse steering](#mouse-steering) |
| Drag on the world (any button) | Orbit the camera: horizontal turns, vertical pitches | 0.005 rad per px; dragging right turns right; pitch clamped. Steering pauses while a button is held |
| Click a door (press and release within 6 px) | Enter that door | `CLICK_MAX_TRAVEL_PX` |
| Click the ground (press and release within 6 px) | Walk there; a gold ring marks the spot until arrival | Stops at a wall it cannot pass, and on a movement key, sitting down or a text field taking the keyboard (`app/src/player/clickToMove.ts`) |
| Wheel over the world | Zoom the camera: down moves out, up moves in | Multiplicative: a 100 px notch scales the level by e^0.2 ≈ 1.22 (`WHEEL_ZOOM_PER_PX`), level 0.35–3.5; page scroll elsewhere is untouched |
| Double-click the world | Reset the zoom | |

### Mouse steering

With W or Shift+W held and the cursor over the world, moving the cursor turns
the player toward the spot it points at: move it a little right and the player
turns a little right, then settles facing that spot as the view catches up
(no circling, no constant turn rate). Only real cursor movement while walking
steers. A cursor resting off centre (after a door, the HUD or a drag-look) and
the point where a drag-look is released are neutral, so holding W keeps the
heading the player chose. Cursor offsets `x` run from −1 at the left edge of
the view to +1 at the right; a move from `x₀` to `x₁` banks a turn of
`(h(x₁) − h(x₀))` × half the horizontal field of view, where `h` removes the
dead zone. Pure maths and tuning live in `app/src/input/mouseSteer.ts` (unit
tests `mouseSteer.test.ts`, E2E `app/e2e/mouse-steer.spec.ts`).

| Constant | Value | Meaning |
|---|---|---|
| `DEAD_ZONE` | 0.05 | \|x\| up to 5% of the half-width maps to no heading, so small moves near the centre never steer |
| `MAX_GAP` | 1 half-width | The most turn cursor moves can bank: never past the edge of the view |
| `STEER_TAU` | 0.18 s | The banked turn closes exponentially, so the turn eases out as the view reaches the cursor |
| `MAX_STEER_RATE` | 1.6 rad/s | Fastest steering turn (under the Q/R 1.8 rad/s), × look sensitivity |

Steering adds to Q/R turning and applies only while walking forward: never when
standing, walking back or only strafing, and cursor moves made then are not
saved for later. Letting go of W stops the turn at once. It never applies while
the cursor is over the HUD, the side menu, chat or a panel, while any panel or
the menu is open, while a mouse button is held (drag-look owns the mouse),
under pointer lock (which already looks), after the cursor leaves the world,
the window loses focus or the tab is hidden. In-world labels over the canvas,
such as merchant door labels, count as the world. Touch and pen are ignored, so
the touch pad and pinch are unchanged. Keyboard-only play is unchanged: the
E2E walking helpers hold W with the cursor wherever the last drag left it.
Turn it off in Controls; the choice is stored with the other control settings
(`nervix.controls.v1`, guarded storage).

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
