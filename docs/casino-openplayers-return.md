# Casino seats and the OpenPlayers return

Players sit at a poker table in the OpenPlayers salon. The game opens the table
app (OpenPlayers, `https://dangg.live` unless `VITE_TABLE_APP_URL` is set) in
its own window. Closing that window, or pressing Esc / Leave table, stands the
player back on the same seat, still inside the salon.

Slots along the walls and the tournament desk are scenery. Nothing in the salon
takes a stake.

## What the game does

1. Walking up to a free chair offers **Take a seat**. The hostess's chip check
   (play money, `GET /casino/entry`) still has to admit the player first.
2. `E` or `Enter` opens the table app during that keypress, then asks the
   server to hold the chair (`POST /casino/seats/claim`). One player per seat.
   A refusal closes the window and steps the player back.
3. The launch URL is the table app plus a `return` query whose value is this
   page with `?resume=seat`. Example:
   `https://dangg.live/?return=https%3A%2F%2Fworld.nervixpay.live%2F%3Fresume%3Dseat`
4. The seat is saved on the account (`PUT /me/return`, pose taken from
   `shared/contracts/venues/openpoker_seats.json`, not from the browser) and
   copied into `localStorage` under `nervix.seatReturn`.
5. Closing the app window is seen by the game, which keeps the player on that
   chair. A full load of `?resume=seat` (the account row, or the local copy if
   the account cannot be read) puts them in the salon on that seat instead of
   the street spawn. Coming back to a game tab that had left the salon while a
   seat was still pending does the same.

## What OpenPlayers must do

The game cannot change OpenPlayers. For a player who leaves the table app
itself, OpenPlayers should:

1. Read the `return` query on its own URL. It is an https URL on the world
   origin with `resume=seat`. Refuse anything else (other origins, `javascript:`,
   credentials).
2. If this window was opened by the game (`window.opener` is set), focus the
   opener and close this window. The game is already watching `closed` and
   puts the player back on the seat. Do not navigate the opener.
3. If there is no opener (the player opened the app in the same tab), navigate
   this window to the `return` URL. The world restores the seat from the
   account, with the browser copy as fallback.

No token is passed. The player signs in inside OpenPlayers as they do today.
The world never reads that session.

## Deploy on the Mac

The public demo is the launchd pair in [DEPLOY.md](../DEPLOY.md), served from
the deploy checkout on Dan's Mac (Funnel in front, API on `127.0.0.1:28810`).
After this change is on `origin/main`:

```sh
git -C <deploy-checkout> fetch origin
git -C <deploy-checkout> checkout --detach origin/main
<deploy-checkout>/scripts/deploy/install.sh <deploy-checkout>
```

`install.sh` rebuilds the client, applies migration `035_world_return_points.sql`
to `nervix_world_demo`, and restarts the agents. No new environment variable
and no API key. Seat holds live in the API process (one process on that Mac);
a restart frees every chair. Return points survive a restart because they are
rows on the account.

Set `VITE_TABLE_APP_URL` only if the table app is not `https://dangg.live`.
The return query is added in the browser from the page the player is actually
on, so the public origin does not have to be baked into the client.
