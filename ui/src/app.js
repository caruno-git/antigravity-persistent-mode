import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

const app = new App({ name: 'Persistent Mode', version: '1.0.0' }, {});

let state = {
  snap: null,
  loading: true,
  busy: false,
  error: null,
};

const root = document.getElementById('root');

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtDate(ms) {
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

function statusBadge(s) {
  if (s.status === 'active') return '<span class="status-tag status-active">Активна</span>';
  if (s.status === 'resting') return '<span class="status-tag status-rest">Ожидание (0 токенов)</span>';
  if (s.status === 'completed') return '<span class="status-tag status-done">Завершена</span>';
  return '<span class="status-tag status-stop">Остановлена</span>';
}

function render() {
  if (state.error && !state.snap) {
    root.innerHTML = `
      <main class="app">
        <div class="banner-error" role="alert">
          <span>Не удалось загрузить состояние Persistent Mode: ${esc(state.error)}</span>
          <button type="button" class="btn" id="btn-retry">Повторить</button>
        </div>
      </main>`;
    document.getElementById('btn-retry')?.addEventListener('click', refresh);
    return;
  }

  if (!state.snap) {
    root.innerHTML = `
      <main class="app">
        <div class="state-box" role="status" aria-live="polite">
          <div>Загрузка состояния сессий Persistent Mode...</div>
        </div>
      </main>`;
    return;
  }

  const snap = state.snap;
  const presetsDur = [30, 120, 240, 720, 1440];
  const presetsIter = [10, 20, 50, 100];

  root.innerHTML = `
    <div class="app">
      <header class="topbar">
        <div class="title-wrap">
          <span class="inf-mark ${snap.globalEnabled ? 'on' : ''}" aria-hidden="true">∞</span>
          <div>
            <h1>Persistent Mode</h1>
            <div class="sub">Обновлено: ${fmtDate(snap.now)}</div>
          </div>
        </div>
        <button type="button" class="btn" id="btn-refresh" ${state.loading ? 'disabled' : ''}>
          ${state.loading ? 'Обновление...' : 'Обновить'}
        </button>
      </header>

      <main>
        ${
          state.error
            ? `<div class="banner-error" role="alert">
                <span>${esc(state.error)}</span>
                <button type="button" class="btn" id="btn-retry">Повторить</button>
              </div>`
            : ''
        }

        <section class="hero-card ${snap.globalEnabled ? 'hero-on' : ''}" aria-labelledby="global-heading">
          <div class="hero-row">
            <div>
              <h2 class="hero-title" id="global-heading">Глобальный автономный режим</h2>
              <p class="hero-desc">
                ${
                  snap.globalEnabled
                    ? 'Включён для всех чатов: Stop-хук удерживает выполнение до реальной проверки и переводит ожидание фоновых задач в режим без траты токенов.'
                    : 'Выключен глобально: активируется только в чатах, запущенных через /persistent-mode или persistent_start.'
                }
              </p>
            </div>
            <button
              type="button"
              id="btn-toggle-global"
              class="inf-toggle ${snap.globalEnabled ? 'on' : ''}"
              aria-pressed="${snap.globalEnabled ? 'true' : 'false'}"
              ${state.busy ? 'disabled' : ''}
            >
              <span class="inf-sym" aria-hidden="true">∞</span>
              <span>${snap.globalEnabled ? 'Режим включён' : 'Включить режим'}</span>
            </button>
          </div>

          <div class="config-grid">
            <div class="cfg-block">
              <div class="cfg-label" id="dur-label">Бюджет времени (до 24 часов)</div>
              <div class="chip-row" role="group" aria-labelledby="dur-label">
                ${presetsDur
                  .map(
                    (m) => `
                  <button
                    type="button"
                    class="chip ${snap.defaultDurationMinutes === m ? 'active' : ''}"
                    aria-pressed="${snap.defaultDurationMinutes === m ? 'true' : 'false'}"
                    data-dur="${m}"
                    ${state.busy ? 'disabled' : ''}
                  >
                    ${m >= 60 ? `${m / 60} ч` : `${m} мин`}
                  </button>`
                  )
                  .join('')}
              </div>
            </div>

            <div class="cfg-block">
              <div class="cfg-label" id="iter-label">Лимит авто-итераций Stop-хука</div>
              <div class="chip-row" role="group" aria-labelledby="iter-label">
                ${presetsIter
                  .map(
                    (c) => `
                  <button
                    type="button"
                    class="chip ${snap.defaultMaxContinuations === c ? 'active' : ''}"
                    aria-pressed="${snap.defaultMaxContinuations === c ? 'true' : 'false'}"
                    data-iter="${c}"
                    ${state.busy ? 'disabled' : ''}
                  >
                    ${c}
                  </button>`
                  )
                  .join('')}
              </div>
            </div>
          </div>

          <div class="chip-row" role="group" aria-label="Поведение хуков">
            <button
              type="button"
              class="chip ${snap.currentTimeReminder ? 'active' : ''}"
              aria-pressed="${snap.currentTimeReminder ? 'true' : 'false'}"
              id="btn-time-rem"
              ${state.busy ? 'disabled' : ''}
            >
              Напоминание времени: ${snap.currentTimeReminder ? 'Вкл' : 'Выкл'}
            </button>
            <button
              type="button"
              class="chip ${snap.nonBlockingInput ? 'active' : ''}"
              aria-pressed="${snap.nonBlockingInput ? 'true' : 'false'}"
              id="btn-nonblock"
              ${state.busy ? 'disabled' : ''}
            >
              Без остановок на вопросы: ${snap.nonBlockingInput ? 'Вкл' : 'Выкл'}
            </button>
          </div>
        </section>

        <section class="panel" aria-labelledby="sessions-heading" style="margin-top:16px">
          <div class="panel-head">
            <h2 id="sessions-heading">Сессии (${snap.sessions.length})</h2>
            <span class="muted">Активных: ${snap.activeCount}</span>
          </div>

          ${
            snap.sessions.length === 0
              ? `<div class="state-box">
                  <div>Активных или завершённых сессий пока нет.</div>
                  <div class="muted">Включите глобальный режим выше или вызовите <code>/persistent-mode</code> в нужном чате.</div>
                </div>`
              : `<div class="sessions">
                  ${snap.sessions
                    .map(
                      (s) => `
                    <article class="sess-row">
                      <div class="sess-top">
                        <div class="sess-id">
                          ${statusBadge(s)}
                          <span class="mono">${esc(s.conversationId.slice(0, 8))}</span>
                          <span class="muted">Итерации: ${s.continuations}/${s.maxContinuations} · Осталось: ${esc(s.remainingLabel)}</span>
                        </div>
                        <div class="sess-actions">
                          ${
                            s.status === 'active' || s.status === 'resting'
                              ? `<button type="button" class="btn-sm" data-act="complete" data-id="${esc(s.conversationId)}" ${state.busy ? 'disabled' : ''}>Завершить</button>
                                 <button type="button" class="btn-sm" data-act="stop" data-id="${esc(s.conversationId)}" ${state.busy ? 'disabled' : ''}>Стоп</button>`
                              : `<button type="button" class="btn-sm" data-act="resume" data-id="${esc(s.conversationId)}" ${state.busy ? 'disabled' : ''}>Возобновить</button>`
                          }
                          <button type="button" class="btn-sm btn-del" data-act="delete" data-id="${esc(s.conversationId)}" aria-label="Удалить сессию ${esc(s.conversationId.slice(0, 8))}" ${state.busy ? 'disabled' : ''}>Удалить</button>
                        </div>
                      </div>
                      ${s.goal ? `<div class="sess-goal">${esc(s.goal)}</div>` : ''}
                      ${s.verifyCommand ? `<div class="sess-meta">Проверка: <code>${esc(s.verifyCommand)}</code></div>` : ''}
                      ${s.summary ? `<div class="sess-meta">Итог: ${esc(s.summary)}</div>` : ''}
                    </article>`
                    )
                    .join('')}
                </div>`
          }
        </section>
      </main>
    </div>
  `;

  bindEvents();
}

function bindEvents() {
  document.getElementById('btn-refresh')?.addEventListener('click', refresh);
  document.getElementById('btn-retry')?.addEventListener('click', refresh);

  document.getElementById('btn-toggle-global')?.addEventListener('click', () => {
    updateGlobal({ globalEnabled: !state.snap.globalEnabled });
  });

  document.getElementById('btn-time-rem')?.addEventListener('click', () => {
    updateGlobal({ currentTimeReminder: !state.snap.currentTimeReminder });
  });

  document.getElementById('btn-nonblock')?.addEventListener('click', () => {
    updateGlobal({ nonBlockingInput: !state.snap.nonBlockingInput });
  });

  root.querySelectorAll('[data-dur]').forEach((el) => {
    el.addEventListener('click', () => {
      updateGlobal({ defaultDurationMinutes: Number(el.getAttribute('data-dur')) });
    });
  });

  root.querySelectorAll('[data-iter]').forEach((el) => {
    el.addEventListener('click', () => {
      updateGlobal({ defaultMaxContinuations: Number(el.getAttribute('data-iter')) });
    });
  });

  root.querySelectorAll('[data-act]').forEach((el) => {
    el.addEventListener('click', async () => {
      const action = el.getAttribute('data-act');
      const conversationId = el.getAttribute('data-id');
      if (!action || !conversationId) return;
      state.busy = true;
      state.error = null;
      render();
      try {
        const res = await app.callServerTool({
          name: 'app_manage_session',
          arguments: { action, conversationId },
        });
        if (res?.structuredContent) state.snap = res.structuredContent;
      } catch (err) {
        state.error = err?.message || String(err);
      } finally {
        state.busy = false;
        render();
      }
    });
  });
}

async function updateGlobal(patch) {
  state.busy = true;
  state.error = null;
  render();
  try {
    const res = await app.callServerTool({
      name: 'app_toggle_global',
      arguments: patch,
    });
    if (res?.structuredContent) state.snap = res.structuredContent;
  } catch (err) {
    state.error = err?.message || String(err);
  } finally {
    state.busy = false;
    render();
  }
}

async function refresh() {
  state.loading = true;
  state.error = null;
  render();
  try {
    const res = await app.callServerTool({ name: 'app_get_state', arguments: {} });
    if (res?.structuredContent) state.snap = res.structuredContent;
  } catch (err) {
    state.error = err?.message || String(err);
  } finally {
    state.loading = false;
    render();
  }
}

let gotInitial = false;
app.ontoolresult = (result) => {
  gotInitial = true;
  if (result?.structuredContent) {
    state.snap = result.structuredContent;
    state.loading = false;
    state.error = null;
    render();
  }
};
app.onhostcontextchanged = (ctx) => {
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

async function init() {
  render();
  await app.connect();
  const ctx = app.getHostContext();
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  setTimeout(() => {
    if (!gotInitial && !state.snap) refresh();
  }, 250);
}

init().catch((err) => {
  state.error = `Ошибка подключения MCP App: ${err?.message || err}`;
  render();
});
