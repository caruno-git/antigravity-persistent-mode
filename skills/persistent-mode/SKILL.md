---
name: persistent-mode
description: >-
  GPT-6.3 Astra style Persistent Mode (∞) for Antigravity: autonomous,
  time-aware execution loop with self-correction, verification gates, zero-token
  resting between async checks, and an Infinity (∞) control panel. Use when the
  user invokes /persistent-mode, asks to enable persistent/infinity mode, or
  wants an agent to work autonomously until a complex goal is fully verified.
---

# Persistent Mode (∞)

Use the `persistent-mode_core` MCP tools to manage autonomous execution:

1. **Activate / Configure**:
   - Call `open_persistent_mode` to show the **Persistent Mode (∞)** control panel in the side pane (or sidebar).
   - Or call `persistent_start` directly with `goal`, optional `verifyCommand`, `durationMinutes` (default 240, max 1440 = 24h), and `maxContinuations` (default 20) to lock in persistent mode for the current conversation.
2. **Check Time Budget**:
   - Call `persistent_status` during long runs to inspect elapsed time, remaining budget before deadline, and continuation count.
3. **Verify & Adapt**:
   - Never stop with unverified changes. Run tests/builds/checks, diagnose failures, and iterate.
   - Use `schedule` or background tasks (`run_command` / `invoke_subagent`) to enter a zero-token **Resting** state while waiting.
4. **Complete**:
   - When every criterion is verified, call `persistent_complete` with `summary` and `verificationEvidence` so the `Stop` hook exits cleanly.
