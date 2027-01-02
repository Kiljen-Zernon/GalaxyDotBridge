# GalaxyDotBridge

An unofficial lightweight **local AI companion bridge** for Galaxy Unwritten. It uses the game’s companion interface to keep RED connected, inspect state and fleet, run explicitly requested in-game commands, and observe trade performance without running a local language model.

## Features
- RED connection verification, retry/backoff and explicit disconnect. An occupied seat is never taken over. A temporary failure to detect the running game process now pauses commands without discarding an already verified RED seat. Commands resume only after fresh game and authority verification; a real process change or an occupied seat remains a safe stop.
- Fresh state and ship-authority checks, operation IDs and a local order journal to avoid uncertain replays.
- Read-only fleet/trading observer, including cargo, damage, route visibility and partial matched trade margin.
- Short CLI commands, with trade-only as the default. Hybrid mission mode is explicit and experimental (Russian locale).
- Local filesystem queue, no web server, API keys or background telemetry.

## Quick start (Windows)

Requirements: a legitimate copy of Galaxy Unwritten with the AI companion interface, a compatible **user-supplied** ModKit MCP executable supporting the command `mcp pilot`, Node.js 20+ and Python 3.12+. The game and ModKit executables are **not included**. Compatibility is not guaranteed for every game version or locale.

1. Download or clone this source into a private writable folder.
2. Start Galaxy Unwritten, enable/invite a companion called RED, enable whole-company authority, and make sure the seat is waiting for a connection.
3. Open PowerShell in the project folder and run:
   ```powershell
   .\start-bridge.ps1 -ModKit 'C:\path\to\your\gu_modder.exe'
   ```
   Leave this console running.
4. In a second console:
   ```powershell
   node commands.js pilots
   node commands.js connect
   node commands.js fleet
   node commands.js dashboard --raw
   node commands.js status
   ```
5. An optional explicit order using a ship ID from the current fleet:
   ```powershell
   node commands.js trade 1234
   ```
   Replace 1234 with a verified **entrusted** ship ID. No native order is issued when switching mode on a ship already trading unless the game requires it.
6. To leave RED, run `node commands.js disconnect`, then close the bridge console. The game's last orders can continue; the bridge never restarts the game.

`node commands.js help` lists CLI commands. The public release omits campaign-specific purchase presets, old roster overrides, proprietary asset catalogs, saves, credentials and personal history. Generic purchase/other advanced operations remain experimental and require explicit in-game authority and caps where applicable. Never submit an uncertain order again with a new operation ID until you have checked the live game.

## Trade reports

The watcher reads the existing state and local autosaves, never edits saves or orders. Funds in motion are not net profit. Matched margin is partial and may be unavailable until a fresh compatible autosave and verifiable trade records exist. The native data format and language may vary; missing data are not assumed to be losses.

## Testing and status

`npm test` runs offline checks without opening or commanding the game. This is an early community source release derived from a live working bridge; the portable packaging has offline tests, not independent live-game certification on every machine.

The project is unofficial and is not affiliated with the game's developer. Galaxy Unwritten and its game assets belong to their respective owners. Please use only your own legitimate game and authorized ModKit tools. Do not post saves, private journals, credentials, or logs containing personal data in issues.

If you find it useful, a ⭐ on GitHub would be appreciated.

[Русская инструкция](README.ru.md)

## Personal fleet and faction controls

With verified whole-company RED authority, personal ship repair is available via `node commands.js repair-ship SHIP confirm-unpriced`. Finish any cargo delivery first. The bridge verifies ownership, visible safe sector, absence of active missions and at least 100,000 Cr available; the game calculates the final repair price, so explicit approval is required. Check the restored hull and armor before resuming `trade SHIP`.

Personal commodity purchases use the player’s budget, an explicit price cap, verified stock and route, and retain half the balance or at least 100,000 Cr. Unpriced rearm requires explicit approval and sufficient available funds. Faction spending retains its separate 5,000,000 Cr reserve. CEO goals, faction decisions, construction and territory management remain faction-only; the native companion capabilities are the authority on what is supported.

### Fleet damage monitoring

Every 60 seconds the read-only observer includes a `fleet_damage` section in `personal-trade-health.json` with hull, armor, shield, visible threats, damage changes and repair status for observed personal vessels (including the player ship as read-only). Repeated unchanged observations do not create new events. Shields below full are not automatically treated as permanent damage; out-of-sight or missing data remain unknown. Repair candidates require verified authority, empty cargo, no active missions and a visible safe sector. Monitoring never orders or pays for repairs automatically.

## In-game chat and mission workflows (0.1.1)

- RED reads both authorized native chat events and new lines from the game's chat history. It establishes a fresh baseline after reconnect, deduplicates messages, and never replays old commands. Messages from NPCs, explicitly other-addressed lines or messages without command authority are ignored. An explicit RED prefix is required for orders received through unaddressed history.
- Built-in Russian conversational replies cover status, balance, fleet, greetings and help without a language model. Local replies can use the game's own voice feature when enabled in the game. Complex questions go into a local review inbox (`node commands.js game-chat-inbox --raw`; after verified reply: `node commands.js game-chat-done REVIEW_ID --raw`). A review is not a completed order, and external AI review requires the operator's own integration.
- Short native waiting and periodic history verification run only while the companion session is valid and the request queue is idle. Orders and heartbeat/monitoring have priority.
- `trade SHIP` is trade only; `trade-missions SHIP` explicitly authorizes experimental hybrid mode. Existing paid cargo and active missions are preserved. Native offers, capacity, permissions, route visibility, deadlines and funds must be verified. No guaranteed sector lock, independent combat autopilot, universal mission support, or guaranteed completion; only native game capabilities are available.

## Optional autosave fleet map

Install Pillow (`python -m pip install Pillow`) and run on Windows: `python fleet-map.py --output reports`. It reads the newest `Sandbox_Auto*.sav` without changing it and renders a faction-colored schematic, ship IDs, confirmed next gates and estimated shortest routes. Use `--save-dir` for a different save directory or `--factions` for your own compatible faction palette JSON; defaults are approximate. Estimated routes are not safety recommendations or live navigation. This experimental parser supports the tested save layout only; a changing or incompatible save may be rejected. Generated reports, autosaves and local histories are private and must not be committed.

## Optional standing fleet doctrine

Enable the local configuration once to classify newly built personal ships, select native trade/mining, dynamically scout distinct eligible mission boards within at most two verified safe jumps (prefer zero or one) of nearby mission-capable ships once the fleet exceeds ten non-drone traders, and seek compatible corvette missions after an observed ten-minute external-order pause; if no suitable offer is visible, patrol the least recently checked reachable safe outposts. Hybrid sealed delivery now permits verified combat traders with enough free volume to retain ordinary cargo. See [standing fleet policy](fleet-doctrine-policy.md) for configuration, safety gates and limitations; specialized gas collection, mining scout homes and automatic faction replacement are not claimed as live-tested implementations. Public default remains disabled until explicitly enabled by the operator.

### RED session continuity

A transient failure to read the game process creation time no longer rotates the local session when the same bridge instance, PID, fleet identity and time progression still agree. Automatic writes remain disabled until process evidence returns. A confirmed process change, inconsistent fleet identity or time rollback still resets local continuity. Run `node scope-continuity-test.js` for the standalone offline regression checks.

Docking also recognizes the game's flat `ship`/`order` acknowledgement and blocks duplicate automated docking while the ship is already en route, including when the native `under_way` field is absent. Run `node dock-in-progress-test.js` to check the supported response shapes.

## Full fleet inventory (native list limit)

The observer now reconciles the live `you_lead.ships` count and the native `led_ships` identity list with the most recent stable local autosave once per minute. It writes `full-fleet-health.json` separately from the trade ledger, so a finance-snapshot race does not hide fleet growth. In a live game the native list returned only 40 entries even with whole-company authority; a successful reconciliation matched the entire larger personal fleet and all native identity anchors. Newly built ships not in the native list are shown as `unseen`; `unseen_saved_idle` identifies historical idle candidates for follow-up. Destroyed hulls, crew pods and the player-controlled ship are excluded from the remote fleet count.

This is **read-only** and experimental. The autosave can lag behind new launches; a count/identity mismatch or old save is marked as unverified instead of silently dropping ships. Saved records are never elevated to native command authority. Use fresh native state or the game's normal UI before assigning tasks to an unseen ship. It cannot guarantee automatic commands to ships omitted by the game's API. Run `python full_fleet_roster.py` for offline reconciliation checks. Keep `full-fleet-health.json` local; it can include private game state.

## Full and lightweight profiles

Run `node commands.js bridge-mode full` or `node commands.js bridge-mode lite`. Run `node commands.js bridge-mode` to compare the configured and currently active profile. Full is the default and retains the existing scheduling. Lite keeps economic ship jobs, idle recovery and safety checks, with a 15-second normal ship-automation target. It disables automatic mission acceptance, progression, and mission-board scouting, plus background game-chat polling and faction monitoring. Existing missions are not cancelled or reassigned. Changes take effect at an idle bridge boundary without restarting the game. Existing orders and authority checks are unchanged. The independent full-fleet inventory observer reconciles every 60 seconds in full and every 30 seconds in lite (native live rows remain limited by the game).

Priority supply for personal orders and construction requires verified outstanding material demand, a safe route and a confirmed recipient; a market quote alone does not prove a specific order deficit. The profiles do not bypass that limitation. The local reserve build was live-tested full → lite → full; mission automation was disabled during lite and registry reconciled 80/80 twice, 31 seconds apart. The offline mock confirmed no new acceptance or progression in lite; the public integration passed offline checks.

## All-ship income rate

The monitor calculates actual gross income receipts per game hour from the verified income ledger for all reconciled personal ship IDs, regardless of who enabled their jobs, including ships outside the 40-row native limit. A current order label is a separate observation (unseen ships use the stable autosave); past receipts are not attributed to a newly changed order. Unassigned mission rewards remain separate. Missing costs and incomplete windows are reported as unknown, not invented profit. Both profiles keep this read-only accounting. The local reserve also ranks verified safe sale alternatives by expected margin per hour; ordinary active jobs are not interrupted simply because a quote changes.

## Board-search idle recovery

For unaccepted mission offers, the hybrid trader moves to a verified adjacent sector and docks locally only after arrival. The bridge records the exact acknowledged navigation leg and, only after a queued successor is confirmed, the exact prior order. If the game drops that successor and the ship remains stopped for at least five minutes, an authorized healthy trader returns to trade after a fresh local safety and order check. Active missions, queued orders, manual holds and uncertain receipts remain protected. The reserve build demonstrated automatic recovery in a running game and then executed another delivery mission. The public port passed 16 guard checks, seven scheduler regression cases, the existing loaded-trader test and the mission self-test. Run `node search-leg-test.js` for the new regression suite.
