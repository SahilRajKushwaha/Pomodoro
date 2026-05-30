/* ═══════════════════════════════════════════════════
   PROMDORO — script.js
   Pomodoro timer + task queue with localStorage
   for JEE Main & Advanced study sessions

   v2.0 Features:
   - Pomodoro timer (50min study / 10min break)
   - Task queue with subject + priority tags
   - Subject-wise time donut chart
   - 30-day study heatmap
   - Study streak counter
   - Fullscreen mode
   ═══════════════════════════════════════════════════ */

'use strict';

// ─────────────────────────────────────────────
// 1. DOM Element References
// ─────────────────────────────────────────────
const $  = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const dom = {
  // Timer
  minutes:      $('#timer-minutes'),
  seconds:      $('#timer-seconds'),
  display:      $('#timer-display'),
  progressFill: $('#progress-fill'),
  statusDot:    $('#status-dot'),
  statusLabel:  $('#status-label'),
  sessionCount: $('#session-count'),

  // Timer buttons
  btnStudy:  $('#btn-study'),
  btnBreak:  $('#btn-break'),
  btnStart:  $('#btn-start'),
  btnPause:  $('#btn-pause'),
  btnReset:  $('#btn-reset'),

  // Focus tools
  btnFullscreen:  $('#btn-fullscreen'),

  // Tasks
  taskForm:       $('#task-form'),
  taskInput:      $('#task-input'),
  subjectSelect:  $('#subject-select'),
  prioritySelect: $('#priority-select'),
  taskList:       $('#task-list'),
  emptyState:     $('#empty-state'),
  taskCountBadge: $('#task-count-badge'),

  // Analytics
  donutChart:   $('#donut-chart'),
  donutTotal:   $('#donut-total'),
  donutLegend:  $('#donut-legend'),
  streakCount:  $('#streak-count'),
  heatmapGrid:  $('#heatmap-grid'),
};


// ─────────────────────────────────────────────
// 2. Timer State
// ─────────────────────────────────────────────

/**
 * Timer state object.
 * - `totalSeconds`: the full duration for the current mode (study or break).
 * - `remaining`: seconds left on the countdown.
 * - `intervalId`: reference to the setInterval so we can clear it on pause/reset.
 * - `isRunning` / `isPaused`: track the timer lifecycle.
 * - `mode`: either 'study' or 'break'.
 * - `sessionsToday`: cumulative completed study sessions.
 * - `currentSubject`: the subject selected when the timer started (for analytics).
 */
const timer = {
  totalSeconds: 50 * 60,   // default: 50-minute study block
  remaining:    50 * 60,
  intervalId:   null,
  isRunning:    false,
  isPaused:     false,
  mode:         'study',    // 'study' | 'break'
  sessionsToday: 0,
  currentSubject: null,     // tracks which subject is being studied
};


// ─────────────────────────────────────────────
// 3. localStorage Keys & Helpers
// ─────────────────────────────────────────────

/**
 * localStorage setup:
 * - 'promdoro_tasks': JSON array of task objects stored in the browser.
 *   Each task has: { id, text, subject, priority, completed, createdAt }
 * - 'promdoro_sessions': number of completed study sessions today.
 * - 'promdoro_sessions_date': date string to reset session count daily.
 * - 'promdoro_subject_time': { physics: N, chemistry: N, maths: N } — session
 *   counts per subject, used for the donut chart.
 * - 'promdoro_heatmap': { "YYYY-MM-DD": minutes } — daily study minutes
 *   for the last 90 days, used for the heatmap.
 * - 'promdoro_streak': { count: N, lastDate: "YYYY-MM-DD" } — current
 *   consecutive days with at least 1 study session.
 *
 * We read from localStorage on page load and write to it whenever
 * the task list changes. This ensures the task queue survives
 * accidental refreshes or tab closures.
 */
const STORAGE_KEYS = {
  TASKS:         'promdoro_tasks',
  SESSIONS:      'promdoro_sessions',
  SESSIONS_DATE: 'promdoro_sessions_date',
  SUBJECT_TIME:  'promdoro_subject_time',
  HEATMAP:       'promdoro_heatmap',
  STREAK:        'promdoro_streak',
};

/** Safely read a JSON value from localStorage. */
const storageGet = (key, fallback = null) => {
  try {
    const raw = localStorage.getItem(key);
    return raw !== null ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};

/** Write a JSON-serialisable value to localStorage. */
const storageSet = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    console.warn(`[promdoro] Could not write to localStorage (key: ${key})`);
  }
};


// ─────────────────────────────────────────────
// 4. Task Manager (CRUD + persistence)
// ─────────────────────────────────────────────

/** In-memory task list, hydrated from localStorage. */
let tasks = [];

/** Generate a unique-enough ID for each task. */
const uid = () => `task_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

/** Load tasks from localStorage into memory. */
const loadTasks = () => {
  tasks = storageGet(STORAGE_KEYS.TASKS, []);
};

/** Persist the current in-memory task list to localStorage. */
const saveTasks = () => {
  storageSet(STORAGE_KEYS.TASKS, tasks);
};

/**
 * Add a new task to the queue.
 * Now includes a `priority` field ('p1' | 'p2' | 'p3').
 */
const addTask = (text, subject, priority) => {
  const task = {
    id:        uid(),
    text:      text.trim(),
    subject,              // 'physics' | 'chemistry' | 'maths'
    priority,             // 'p1' | 'p2' | 'p3'
    completed: false,
    createdAt: Date.now(),
  };
  tasks.unshift(task);    // newest first
  saveTasks();
  renderTasks();
  return task;
};

/** Toggle a task's completed state. */
const toggleTask = (id) => {
  const task = tasks.find((t) => t.id === id);
  if (task) {
    task.completed = !task.completed;
    saveTasks();
    renderTasks();
  }
};

/** Delete a task from the queue permanently. */
const deleteTask = (id) => {
  tasks = tasks.filter((t) => t.id !== id);
  saveTasks();
  renderTasks();
};


// ─────────────────────────────────────────────
// 5. Task Rendering
// ─────────────────────────────────────────────

/** Map subject keys to display labels. */
const subjectLabels = {
  physics:   'PHY',
  chemistry: 'CHEM',
  maths:     'MATH',
};

/** Map priority keys to display labels. */
const priorityLabels = {
  p1: 'P1',
  p2: 'P2',
  p3: 'P3',
};

/**
 * Priority sort weight — P1 tasks float to the top.
 * Lower number = higher priority.
 */
const priorityWeight = { p1: 0, p2: 1, p3: 2 };

/**
 * Build and inject the task list HTML.
 * Sort order: active before completed, then by priority (P1 > P2 > P3).
 */
const renderTasks = () => {
  // Sort: active first, then by priority, then completed last
  const sorted = [...tasks].sort((a, b) => {
    // Completed tasks always go to the bottom
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    // Within active tasks, sort by priority (P1 first)
    const pa = priorityWeight[a.priority] ?? 1;
    const pb = priorityWeight[b.priority] ?? 1;
    if (pa !== pb) return pa - pb;
    return 0; // preserve insertion order within same group
  });

  const activeCount = tasks.filter((t) => !t.completed).length;

  // Update badge
  dom.taskCountBadge.textContent = `[${activeCount}]`;

  // Toggle empty state
  dom.emptyState.classList.toggle('visible', tasks.length === 0);
  dom.taskList.style.display = tasks.length === 0 ? 'none' : '';

  // Build list items — now with priority badge
  dom.taskList.innerHTML = sorted.map((task) => `
    <li class="task-item ${task.completed ? 'completed' : ''}" data-id="${task.id}">
      <span class="task-priority ${task.priority}">${priorityLabels[task.priority] || 'P2'}</span>
      <span class="task-badge ${task.subject}">${subjectLabels[task.subject]}</span>
      <span class="task-text">${escapeHTML(task.text)}</span>
      <div class="task-actions">
        <button class="btn-task done" data-action="toggle" data-id="${task.id}" title="${task.completed ? 'Undo' : 'Done'}">
          ${task.completed ? '↩' : '✓'}
        </button>
        <button class="btn-task delete" data-action="delete" data-id="${task.id}" title="Delete">
          ✕
        </button>
      </div>
    </li>
  `).join('');
};

/** Escape HTML to prevent XSS from task text. */
const escapeHTML = (str) =>
  str.replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;',
    '"': '&quot;', "'": '&#039;',
  }[c]));


// ─────────────────────────────────────────────
// 6. Timer Logic
// ─────────────────────────────────────────────

/**
 * Update the timer display (MM:SS) and progress ring.
 *
 * The progress ring uses SVG stroke-dashoffset:
 *   circumference = 2 × π × radius = 2 × π × 120 ≈ 753.98
 *   offset = circumference × (1 - elapsed / total)
 * When offset = circumference, the ring is empty (no progress).
 * When offset = 0, the ring is full (timer complete).
 */
const updateDisplay = () => {
  const mins = Math.floor(timer.remaining / 60);
  const secs = timer.remaining % 60;

  dom.minutes.textContent = String(mins).padStart(2, '0');
  dom.seconds.textContent = String(secs).padStart(2, '0');

  // Progress ring calculation
  const circumference = 2 * Math.PI * 120; // radius = 120
  const elapsed = timer.totalSeconds - timer.remaining;
  const progress = elapsed / timer.totalSeconds;
  const offset = circumference * (1 - progress);
  dom.progressFill.style.strokeDashoffset = offset;
};

/**
 * Start the countdown.
 *
 * We use setInterval with a 1-second tick. Each tick:
 *   1. Decrement `remaining` by 1.
 *   2. Update the display.
 *   3. If remaining hits 0, clear the interval and fire completion.
 *
 * Why setInterval over setTimeout chains or requestAnimationFrame?
 *   - setInterval is simple and sufficient for a 1s-resolution timer.
 *   - We don't need sub-second precision for a Pomodoro app.
 *   - The UI update cost is negligible (just text + SVG attribute).
 */
const startTimer = () => {
  if (timer.isRunning) return;

  timer.isRunning = true;
  timer.isPaused  = false;

  // Snapshot the current subject for analytics when starting study mode
  if (timer.mode === 'study') {
    timer.currentSubject = dom.subjectSelect.value;
  }

  updateTimerUI('running');

  // The interval fires every 1000ms.
  // Each tick decrements the counter and checks for completion.
  timer.intervalId = setInterval(() => {
    timer.remaining -= 1;
    updateDisplay();

    if (timer.remaining <= 0) {
      clearInterval(timer.intervalId);
      timer.intervalId = null;
      timer.isRunning  = false;
      onTimerComplete();
    }
  }, 1000);
};

/** Pause the countdown, preserving the remaining time. */
const pauseTimer = () => {
  if (!timer.isRunning) return;

  clearInterval(timer.intervalId);
  timer.intervalId = null;
  timer.isRunning  = false;
  timer.isPaused   = true;

  updateTimerUI('paused');
};

/** Reset the timer to the current mode's full duration. */
const resetTimer = () => {
  clearInterval(timer.intervalId);
  timer.intervalId = null;
  timer.isRunning  = false;
  timer.isPaused   = false;
  timer.remaining  = timer.totalSeconds;

  updateDisplay();
  updateTimerUI('idle');
};

/** Switch between Study and Break modes. */
const setMode = (mode) => {
  // Don't switch while running
  if (timer.isRunning) return;

  timer.mode = mode;
  timer.totalSeconds = mode === 'study' ? 50 * 60 : 10 * 60;
  timer.remaining    = timer.totalSeconds;
  timer.isPaused     = false;

  // Update mode button active states
  dom.btnStudy.classList.toggle('active', mode === 'study');
  dom.btnBreak.classList.toggle('active', mode === 'break');
  dom.btnStudy.setAttribute('aria-pressed', mode === 'study');
  dom.btnBreak.setAttribute('aria-pressed', mode === 'break');

  // Toggle break styling
  dom.btnStudy.classList.toggle('break', mode === 'break');
  dom.btnBreak.classList.toggle('break', mode === 'break');
  dom.progressFill.classList.toggle('break-mode', mode === 'break');
  dom.display.classList.toggle('break-mode', mode === 'break');

  updateDisplay();
  updateTimerUI('idle');
};

/**
 * Update the UI indicators (status dot, label, button states)
 * based on the timer's lifecycle state.
 */
const updateTimerUI = (state) => {
  // Status dot
  dom.statusDot.className = 'status-dot';
  dom.display.className   = 'timer-display';

  switch (state) {
    case 'running':
      dom.statusDot.classList.add(timer.mode === 'break' ? 'break' : 'running');
      dom.statusLabel.textContent = timer.mode === 'study' ? 'STUDYING' : 'ON BREAK';
      dom.display.classList.add('running');
      if (timer.mode === 'break') dom.display.classList.add('break-mode');
      dom.btnStart.disabled = true;
      dom.btnPause.disabled = false;
      break;

    case 'paused':
      dom.statusDot.classList.add('paused');
      dom.statusLabel.textContent = 'PAUSED';
      dom.display.classList.add('paused');
      dom.btnStart.disabled = false;
      dom.btnPause.disabled = true;
      break;

    case 'idle':
    default:
      dom.statusLabel.textContent = 'IDLE';
      dom.btnStart.disabled = false;
      dom.btnPause.disabled = true;
      break;
  }
};


// ─────────────────────────────────────────────
// 7. Timer Completion
// ─────────────────────────────────────────────

/**
 * Called when the timer reaches zero.
 * - Plays a notification beep via the Web Audio API.
 * - Shows a browser alert.
 * - If it was a study session, increments the session counter
 *   and updates analytics (subject time, heatmap, streak).
 */
const onTimerComplete = () => {
  // Play completion sound
  playBeep();

  // Increment session count for study blocks
  if (timer.mode === 'study') {
    timer.sessionsToday += 1;
    dom.sessionCount.textContent = timer.sessionsToday;
    storageSet(STORAGE_KEYS.SESSIONS, timer.sessionsToday);

    // ── Analytics tracking ──
    // Record subject time
    const subject = timer.currentSubject || 'physics';
    const subjectTime = storageGet(STORAGE_KEYS.SUBJECT_TIME, { physics: 0, chemistry: 0, maths: 0 });
    subjectTime[subject] = (subjectTime[subject] || 0) + 1;
    storageSet(STORAGE_KEYS.SUBJECT_TIME, subjectTime);

    // Record heatmap entry (50 minutes for this session)
    recordHeatmapEntry(50);

    // Update streak
    updateStreak();

    // Re-render analytics
    renderDonutChart();
    renderHeatmap();
    renderStreak();
  }

  // Update UI to idle
  updateTimerUI('idle');

  // Alert the student
  const message = timer.mode === 'study'
    ? '📖 Study block complete! Time for a break.'
    : '☕ Break over! Ready to study again?';

  // Use setTimeout so the beep plays before the blocking alert
  setTimeout(() => alert(message), 200);

  // Reset the timer to full duration
  timer.remaining = timer.totalSeconds;
  updateDisplay();
};

/**
 * Generate a short beep using the Web Audio API.
 * This avoids needing an external audio file.
 * We create a brief oscillator tone (440Hz) that fades out.
 */
const playBeep = () => {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();

    // Play 3 ascending beeps
    [0, 0.2, 0.4].forEach((delay, i) => {
      const osc  = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type      = 'sine';
      osc.frequency.value = 440 + (i * 110); // A4, C#5, E5 — ascending
      gain.gain.setValueAtTime(0.3, ctx.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + 0.15);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(ctx.currentTime + delay);
      osc.stop(ctx.currentTime + delay + 0.15);
    });
  } catch {
    // Web Audio not available — fail silently
    console.warn('[promdoro] Could not play notification sound.');
  }
};


// ─────────────────────────────────────────────
// 8. Session Counter Persistence
// ─────────────────────────────────────────────

/**
 * Load session count from localStorage.
 * We store the date alongside the count so we can reset it daily.
 */
const loadSessions = () => {
  const today = new Date().toDateString();
  const storedDate = storageGet(STORAGE_KEYS.SESSIONS_DATE, '');

  if (storedDate === today) {
    timer.sessionsToday = storageGet(STORAGE_KEYS.SESSIONS, 0);
  } else {
    // New day — reset counter
    timer.sessionsToday = 0;
    storageSet(STORAGE_KEYS.SESSIONS, 0);
    storageSet(STORAGE_KEYS.SESSIONS_DATE, today);
  }

  dom.sessionCount.textContent = timer.sessionsToday;
};


// ─────────────────────────────────────────────
// 9. Analytics — Donut Chart
// ─────────────────────────────────────────────

/**
 * Render the subject-wise time distribution as a CSS conic-gradient donut.
 *
 * How it works:
 *   1. Read cumulative session counts per subject from localStorage.
 *   2. Calculate percentage for each subject.
 *   3. Build a CSS conic-gradient string with the subject colors.
 *   4. Apply it as the background of the .donut-chart element.
 *   5. Populate the legend with session counts.
 *
 * The donut's "hole" is created by an absolutely-positioned inner circle
 * (.donut-center) in the HTML, not a mask — this keeps the total label
 * easily centerable.
 */
const renderDonutChart = () => {
  const data = storageGet(STORAGE_KEYS.SUBJECT_TIME, { physics: 0, chemistry: 0, maths: 0 });
  const total = data.physics + data.chemistry + data.maths;

  dom.donutTotal.textContent = total;

  if (total === 0) {
    // No data — show a neutral ring
    dom.donutChart.style.background = `conic-gradient(var(--text-muted) 0% 100%)`;
  } else {
    // Calculate percentages
    const pPhy  = (data.physics / total) * 100;
    const pChem = (data.chemistry / total) * 100;
    const pMath = (data.maths / total) * 100;

    // Build conic-gradient segments
    // Each segment starts where the previous one ended
    const s1 = pPhy;
    const s2 = s1 + pChem;
    // Maths fills the remainder to 100%

    dom.donutChart.style.background = `conic-gradient(
      var(--physics-text) 0% ${s1}%,
      var(--chemistry-text) ${s1}% ${s2}%,
      var(--maths-text) ${s2}% 100%
    )`;
  }

  // Populate legend
  dom.donutLegend.innerHTML = [
    { key: 'physics', label: 'Physics', count: data.physics },
    { key: 'chemistry', label: 'Chemistry', count: data.chemistry },
    { key: 'maths', label: 'Maths', count: data.maths },
  ].map(({ key, label, count }) => `
    <div class="legend-item">
      <span class="legend-dot ${key}"></span>
      <span>${label}</span>
      <span class="legend-count">${count}</span>
    </div>
  `).join('');
};


// ─────────────────────────────────────────────
// 10. Analytics — Heatmap
// ─────────────────────────────────────────────

/**
 * Get today's date as a "YYYY-MM-DD" string.
 */
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Record study minutes for today in the heatmap data.
 * We store a map of { "YYYY-MM-DD": totalMinutes }.
 * Old entries (> 90 days) are pruned to keep localStorage lean.
 */
const recordHeatmapEntry = (minutes) => {
  const heatmap = storageGet(STORAGE_KEYS.HEATMAP, {});
  const key = todayKey();
  heatmap[key] = (heatmap[key] || 0) + minutes;

  // Prune entries older than 90 days
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 90);
  const cutoffKey = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(cutoff.getDate()).padStart(2, '0')}`;
  for (const dateKey of Object.keys(heatmap)) {
    if (dateKey < cutoffKey) delete heatmap[dateKey];
  }

  storageSet(STORAGE_KEYS.HEATMAP, heatmap);
};

/**
 * Render a 30-day GitHub-style heatmap grid.
 *
 * Intensity levels:
 *   0 = no study, 1 = 1-49 min, 2 = 50-99 min, 3 = 100-149 min, 4 = 150+ min
 *
 * Each cell shows a tooltip with the date and minutes on hover.
 */
const renderHeatmap = () => {
  const heatmap = storageGet(STORAGE_KEYS.HEATMAP, {});
  const cells = [];

  for (let i = 29; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const mins = heatmap[key] || 0;

    // Determine intensity level
    let level = 0;
    if (mins >= 150) level = 4;
    else if (mins >= 100) level = 3;
    else if (mins >= 50)  level = 2;
    else if (mins >= 1)   level = 1;

    // Format date for tooltip
    const dateLabel = d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
    cells.push(`<span class="heatmap-cell" data-level="${level}" title="${dateLabel}: ${mins} min"></span>`);
  }

  dom.heatmapGrid.innerHTML = cells.join('');
};


// ─────────────────────────────────────────────
// 11. Analytics — Streak Counter
// ─────────────────────────────────────────────

/**
 * Update the study streak.
 *
 * A streak is maintained if the student completed at least 1 study
 * session today. The streak breaks if a full calendar day passes
 * with no sessions.
 *
 * Stored as: { count: number, lastDate: "YYYY-MM-DD" }
 */
const updateStreak = () => {
  const streak = storageGet(STORAGE_KEYS.STREAK, { count: 0, lastDate: '' });
  const today = todayKey();

  if (streak.lastDate === today) {
    // Already recorded today — no change
    return;
  }

  // Check if yesterday was the last active day
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayKey = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;

  if (streak.lastDate === yesterdayKey) {
    // Consecutive day — extend streak
    streak.count += 1;
  } else if (streak.lastDate === '') {
    // First ever session
    streak.count = 1;
  } else {
    // Streak broken — restart at 1
    streak.count = 1;
  }

  streak.lastDate = today;
  storageSet(STORAGE_KEYS.STREAK, streak);
};

/**
 * Render the streak count from localStorage.
 */
const renderStreak = () => {
  const streak = storageGet(STORAGE_KEYS.STREAK, { count: 0, lastDate: '' });

  // Check if the streak is still alive (last date is today or yesterday)
  const today = todayKey();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;

  if (streak.lastDate === today || streak.lastDate === yesterdayStr) {
    dom.streakCount.textContent = streak.count;
  } else {
    // Streak is dead
    dom.streakCount.textContent = 0;
  }
};


// ─────────────────────────────────────────────
// 12. Fullscreen Mode
// ─────────────────────────────────────────────

/**
 * Toggle fullscreen via the Fullscreen API.
 * Just 3 lines of real logic — massive focus payoff.
 */
const toggleFullscreen = () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch((err) => {
      console.warn(`[promdoro] Fullscreen failed: ${err.message}`);
    });
  } else {
    document.exitFullscreen();
  }
};


// ─────────────────────────────────────────────
// 13. Event Listeners
// ─────────────────────────────────────────────

const bindEvents = () => {
  // ── Mode selection ──
  dom.btnStudy.addEventListener('click', () => setMode('study'));
  dom.btnBreak.addEventListener('click', () => setMode('break'));

  // ── Timer controls ──
  dom.btnStart.addEventListener('click', startTimer);
  dom.btnPause.addEventListener('click', pauseTimer);
  dom.btnReset.addEventListener('click', resetTimer);

  // ── Focus tools ──
  dom.btnFullscreen.addEventListener('click', toggleFullscreen);

  // ── Task form submission (now includes priority) ──
  dom.taskForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = dom.taskInput.value.trim();
    if (!text) return;

    addTask(text, dom.subjectSelect.value, dom.prioritySelect.value);
    dom.taskInput.value = '';
    dom.taskInput.focus();
  });

  // ── Task list actions (event delegation) ──
  dom.taskList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;

    const { action, id } = btn.dataset;

    if (action === 'toggle') toggleTask(id);
    if (action === 'delete') deleteTask(id);
  });

  // ── Keyboard shortcuts ──
  document.addEventListener('keydown', (e) => {
    // Don't trigger shortcuts when typing in inputs
    if (e.target.matches('input, select, textarea')) return;

    switch (e.key.toLowerCase()) {
      case ' ':  // Space — toggle start/pause
        e.preventDefault();
        timer.isRunning ? pauseTimer() : startTimer();
        break;
      case 'r':  // R — reset
        resetTimer();
        break;
      case 's':  // S — study mode
        setMode('study');
        break;
      case 'b':  // B — break mode
        setMode('break');
        break;
      case 'f':  // F — fullscreen
        toggleFullscreen();
        break;
    }
  });

  // ── Update fullscreen button text on change ──
  document.addEventListener('fullscreenchange', () => {
    const isFS = !!document.fullscreenElement;
    dom.btnFullscreen.innerHTML = isFS
      ? '<span class="btn-icon">⛶</span> Exit FS'
      : '<span class="btn-icon">⛶</span> Fullscreen';
  });
};


// ─────────────────────────────────────────────
// 14. Initialization
// ─────────────────────────────────────────────

const init = () => {
  loadTasks();       // Hydrate tasks from localStorage
  loadSessions();    // Restore session count
  renderTasks();     // Draw the task list
  updateDisplay();   // Set initial timer display
  updateTimerUI('idle');

  // ── Render analytics ──
  renderDonutChart();
  renderHeatmap();
  renderStreak();

  bindEvents();      // Wire up all interactions

  console.log('[promdoro] v2.0 Ready. Shortcuts: Space=Start/Pause, R=Reset, S=Study, B=Break, F=Fullscreen');
};

// Fire when the DOM is ready
document.addEventListener('DOMContentLoaded', init);
