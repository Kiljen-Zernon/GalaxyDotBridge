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

Every 90 seconds the read-only observer includes a `fleet_damage` section in `personal-trade-health.json` with hull, armor, shield, visible threats, damage changes and repair status for observed personal vessels (including the player ship as read-only). Repeated unchanged observations do not create new events. Shields below full are not automatically treated as permanent damage; out-of-sight or missing data remain unknown. Repair candidates require verified authority, empty cargo, no active missions and a visible safe sector. Monitoring never orders or pays for repairs automatically.
