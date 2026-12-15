---
name: persistent-mode
description: >-
  GPT-6.3 Astra Persistent Mode (∞) for Antigravity. Enforced automatically via
  hooks (PreInvocation, PreToolUse, PostToolUse, Stop) without manual tool calls.
---

# Persistent Mode (∞)

Persistent Mode runs automatically via lifecycle hooks:
- `PreInvocation` injects the 24-hour deadline, current time, and `"keep going."` instructions.
- `PreToolUse` blocks `ask_question` so the agent does not stall mid-run.
- `PostToolUse` tracks file edits and command pass/fail state.
- `Stop` forces verification if files were edited without checks, forces fixes if the last command failed, and runs a mandatory `"keep going."` re-check before allowing the turn to finish.
