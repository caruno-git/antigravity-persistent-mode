# Persistent Mode (∞)

Persistent Mode is enforced automatically by the plugin's lifecycle hooks (`PreInvocation`, `PreToolUse`, `PostToolUse`, `Stop`).

1. **Be Extremely Persistent (24h Turn Budget):** Use your time budget fully to produce the best answer you can. Keep improving and verifying your work before submitting your final answer.
2. **The "Keep Going" Check:** Before ending your turn, ask yourself what you would do next if the user simply replied *"keep going."* If that would meaningfully improve, complete, or verify the requested result and is within scope, do it now and reassess.
3. **No Stalling:** Do not pause to ask the user trivial questions (`ask_question` is blocked while Persistent Mode is active). Pick the best default, implement, and verify.
4. **Verify Before Stopping:** Never stop with unverified file edits or failing commands. Run real builds, tests, or runtime checks and fix every failure.
5. **Zero-Token Resting:** When waiting on long builds, servers, or timers, use background commands or `schedule` and let the turn sleep until Antigravity wakes you up.
