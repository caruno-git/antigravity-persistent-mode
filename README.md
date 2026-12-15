# Persistent Mode (∞) for Antigravity

A plugin that brings GPT-6.3 Astra's Persistent Mode workflow to Google Antigravity using lifecycle hooks (`PreInvocation` and `Stop`), an MCP server, and an embedded control panel.

## What it does

- **Autonomous continuation (`Stop` hook):** Intercepts premature stops (`NO_TOOL_CALL`, `MAX_INVOCATIONS`, etc.) and returns `{"decision": "continue"}` until the agent verifies its work and calls `persistent_complete`, or hits the configured deadline or iteration cap.
- **Time budget & "keep going" self-check (`PreInvocation` hook):** Injects the task deadline (up to 24 hours), current local time, remaining budget, and the self-check prompt before ending a turn.
- **Non-blocking execution:** Instructs the agent not to pause for minor clarifications or `ask_question` prompts during autonomous runs.
- **Zero-token resting state:** When background commands, builds, or `schedule` timers are still running (`fullyIdle === false`), the `Stop` hook marks the session as resting and lets the turn sleep until Antigravity wakes it up.
- **Control panel (MCP App UI):** Accessible from the left sidebar (`global`) or side pane (`aux_pane`) with a global toggle, budget presets (30m to 24h), iteration caps, and live session status.

## Installation

1. Clone this repository into your Antigravity plugins directory:

```bash
git clone https://github.com/caruno-git/antigravity-persistent-mode.git ~/.gemini/config/plugins/persistent-mode
```

On Windows (PowerShell):

```powershell
git clone https://github.com/caruno-git/antigravity-persistent-mode.git "$env:USERPROFILE\.gemini\config\plugins\persistent-mode"
```

2. Install runtime dependencies:

```bash
cd ~/.gemini/config/plugins/persistent-mode
npm install --omit=dev
```

3. Antigravity picks up the plugin automatically. Invoke `/persistent-mode` in chat or open **Persistent Mode ∞** from the sidebar.

## Building the UI (optional)

`ui/dist/app.html` is prebuilt in the repository. To rebuild after editing `ui/src/app.js` or `ui/src/template.html`:

```bash
npm install
node ui/build.mjs
```

## Tools exposed by `persistent-mode_core`

- `open_persistent_mode`: Opens the control panel UI.
- `persistent_start`: Starts persistent mode for the current conversation with `goal`, `verifyCommand`, `durationMinutes` (5..1440), and `maxContinuations` (1..200).
- `persistent_status`: Returns elapsed/remaining time and iteration count.
- `persistent_complete`: Marks the goal verified and completed so the `Stop` hook exits cleanly.
- `persistent_stop`: Stops persistent mode without marking the goal complete.
