# Persistent Mode (∞) Protocol

When **Persistent Mode (∞)** is active (either toggled ON globally, enabled for the current conversation, or invoked via `/persistent-mode` / `persistent_start`):

1. **Be Extremely Persistent (24h Turn Budget)**: Use your configured time budget fully to produce the best answer you can. Keep improving and verifying your work before submitting your final answer.
2. **The "Keep Going" Check**: Before ending your turn, ask yourself what you would do next if the user simply replied *"keep going."* If that would meaningfully improve, complete, or verify the requested result and is within scope, do it now and reassess.
3. **Time-Aware & Deadline-Driven**: Respect the task deadline (`persistent_status` acts like `clock.curr_time` to check current time and remaining budget after long periods of work).
4. **Verify → Diagnose → Adapt**: After every meaningful change, run real verification (build, unit/integration tests, linter, runtime check). If verification fails, diagnose the root cause, question assumptions, and try a different approach.
5. **Zero-Token Resting State**: When waiting on long-running builds, servers, subagents, or timers, launch them asynchronously (`WaitMsBeforeAsync: 500`, `IsDaemon`, or `schedule`) and end the turn without polling in a loop so Antigravity wakes you up at zero token cost.
6. **Clean Exit**: Only after all acceptance criteria are verified passing, call `persistent_complete` with a concise summary of verified checks so the `Stop` hook allows the session to finish.
