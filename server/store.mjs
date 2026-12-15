import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const MAX_DURATION_MINUTES = 1440; // 24 hours

const DEFAULT_STATE = {
  globalEnabled: true, // ON by default when plugin is enabled
  defaultDurationMinutes: 1440,
  defaultMaxContinuations: 25,
  blockAskQuestion: true,
  currentTimeReminder: true,
  conversations: {},
};

export function resolveDataDir(argv = process.argv.slice(2)) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--data-dir' && argv[i + 1]) return argv[i + 1];
    if (argv[i].startsWith('--data-dir=')) return argv[i].slice('--data-dir='.length);
  }
  return (
    process.env.PLUGIN_DATA ||
    path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data', 'persistent-mode')
  );
}

export function loadState(dataDir = resolveDataDir()) {
  const filePath = path.join(dataDir, 'state.json');
  try {
    if (fs.existsSync(filePath)) {
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return {
        ...DEFAULT_STATE,
        ...raw,
        conversations:
          raw.conversations && typeof raw.conversations === 'object'
            ? raw.conversations
            : {},
      };
    }
  } catch {
    // fallback
  }
  return structuredClone(DEFAULT_STATE);
}

export function saveState(state, dataDir = resolveDataDir()) {
  fs.mkdirSync(dataDir, { recursive: true });
  const filePath = path.join(dataDir, 'state.json');
  const tmpPath = `${filePath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
  return state;
}

export function clampDuration(minutes) {
  const n = Number(minutes);
  if (!Number.isFinite(n) || n <= 0) return 1440;
  return Math.min(MAX_DURATION_MINUTES, Math.max(5, Math.round(n)));
}

export function clampContinuations(maxC) {
  const n = Number(maxC);
  if (!Number.isFinite(n) || n <= 0) return 25;
  return Math.min(200, Math.max(1, Math.round(n)));
}

export function extractGoalSnippet(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const m = raw.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i);
  const clean = (m ? m[1] : raw).replace(/\s+/g, ' ').trim();
  return clean.length > 140 ? clean.slice(0, 139) + '…' : clean;
}

export function createSession(state, conversationId, opts = {}) {
  const now = Date.now();
  const durationMinutes = clampDuration(opts.durationMinutes ?? state.defaultDurationMinutes);
  const maxContinuations = clampContinuations(
    opts.maxContinuations ?? state.defaultMaxContinuations
  );
  const session = {
    conversationId,
    enabled: opts.enabled !== undefined ? Boolean(opts.enabled) : true,
    goal: typeof opts.goal === 'string' ? opts.goal.trim() : '',
    verifyCommand: typeof opts.verifyCommand === 'string' ? opts.verifyCommand.trim() : '',
    startedAt: now,
    deadlineAt: now + durationMinutes * 60_000,
    durationMinutes,
    maxContinuations,
    continuations: 0,
    turnKeepGoingChecks: 0,
    lastUserInputHash: '',
    dirtySinceLastVerify: false,
    editedInSession: false,
    lastCommandFailed: false,
    lastCommandError: '',
    lastCommandName: '',
    verifierRanSinceEdit: false,
    status: 'active', // 'active' | 'resting' | 'completed' | 'stopped'
    completedAt: null,
    summary: '',
    verificationEvidence: '',
    lastStopReason: '',
    lastUpdatedAt: now,
  };
  state.conversations[conversationId] = session;
  return session;
}

export function getOrInitEffectiveSession(state, conversationId, lastUserInput = '') {
  if (!conversationId) return null;
  let session = state.conversations[conversationId];
  const explicitlyTriggered =
    typeof lastUserInput === 'string' && /\/persistent-mode\b/i.test(lastUserInput);

  if (!session) {
    if (!state.globalEnabled && !explicitlyTriggered) return null;
    session = createSession(state, conversationId, {
      goal: extractGoalSnippet(lastUserInput),
      enabled: true,
    });
    return session;
  }

  // If a new user prompt arrives in an existing conversation, re-arm with current default budget & limits
  const inputHash = String(lastUserInput || '').slice(0, 200);
  if (inputHash && session.lastUserInputHash && inputHash !== session.lastUserInputHash) {
    session.lastUserInputHash = inputHash;
    session.turnKeepGoingChecks = 0;
    if (state.globalEnabled || explicitlyTriggered) {
      const dur = clampDuration(state.defaultDurationMinutes);
      session.enabled = true;
      session.status = 'active';
      session.durationMinutes = dur;
      session.deadlineAt = Date.now() + dur * 60_000;
      session.maxContinuations = clampContinuations(state.defaultMaxContinuations);
      session.continuations = 0;
      session.dirtySinceLastVerify = false;
      session.lastCommandFailed = false;
      session.goal = extractGoalSnippet(lastUserInput) || session.goal;
    }
  } else if (inputHash && !session.lastUserInputHash) {
    session.lastUserInputHash = inputHash;
  }

  return session;
}

export function formatRemaining(deadlineAt) {
  if (!deadlineAt) return 'без лимита';
  const diffMs = deadlineAt - Date.now();
  if (diffMs <= 0) return 'время истекло';
  const mins = Math.ceil(diffMs / 60_000);
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${h}ч ${m}м`;
  }
  return `${mins}м`;
}

export function isSessionActive(session) {
  if (!session || !session.enabled) return false;
  if (session.status === 'completed' || session.status === 'stopped') return false;
  return true;
}
