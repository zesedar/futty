const els = {
  installStatus: document.getElementById('installStatus'),
  installButton: document.getElementById('installButton'),
  timerDisplay: document.getElementById('timerDisplay'),
  toggleTimerButton: document.getElementById('toggleTimerButton'),
  lapButton: document.getElementById('lapButton'),
  resetTimerButton: document.getElementById('resetTimerButton'),
  counterDisplay: document.getElementById('counterDisplay'),
  targetStatus: document.getElementById('targetStatus'),
  targetLapsInput: document.getElementById('targetLapsInput'),
  enableMicButton: document.getElementById('enableMicButton'),
  calibrateButton: document.getElementById('calibrateButton'),
  whistleToggleButton: document.getElementById('whistleToggleButton'),
  whistleActionMode: document.getElementById('whistleActionMode'),
  ttsEnabledCheckbox: document.getElementById('ttsEnabledCheckbox'),
  ttsReadMode: document.getElementById('ttsReadMode'),
  idealLapSecondsInput: document.getElementById('idealLapSecondsInput'),
  sensitivityRange: document.getElementById('sensitivityRange'),
  micStatus: document.getElementById('micStatus'),
  levelMeter: document.getElementById('levelMeter'),
  currentPeak: document.getElementById('currentPeak'),
  calibratedFreq: document.getElementById('calibratedFreq'),
  freqRange: document.getElementById('freqRange'),
  calibrationProgress: document.getElementById('calibrationProgress'),
  calibrationHint: document.getElementById('calibrationHint'),
  lapsList: document.getElementById('lapsList'),
  clearLapsButton: document.getElementById('clearLapsButton'),
  exportLapsButton: document.getElementById('exportLapsButton'),
  keepAwakeCheckbox: document.getElementById('keepAwakeCheckbox'),
  wakeLockStatus: document.getElementById('wakeLockStatus'),
};

const STORAGE_KEY = 'whistle-stopwatch-state-v1';
const CALIBRATION_MS = 3200;
const MIN_WHISTLE_FREQ = 850;
const MAX_WHISTLE_FREQ = 4200;
const DEFAULT_BAND_HZ = 260;
const TRIGGER_COOLDOWN_MS = 950;
const REQUIRED_HIT_MS = 120;
const MAX_SAVED_LAPS = 1000;

let state = loadState();
let timerAnimationId = null;
let audioAnimationId = null;
let deferredInstallPrompt = null;
let audioContext = null;
let analyser = null;
let frequencyData = null;
let micStream = null;
let whistleEnabled = false;
let lastWhistleTrigger = 0;
let whistleHitStartedAt = 0;
let isCalibrating = false;
let wakeLockSentinel = null;
let wakeLockRequestPending = false;

function defaultState() {
  return {
    elapsedMs: 0,
    startedAt: 0,
    running: false,
    laps: [],
    targetLaps: 0,
    calibratedFrequency: null,
    calibratedPeak: 0,
    bandHz: DEFAULT_BAND_HZ,
    sensitivity: 55,
    whistleActionMode: 'stop',
    ttsEnabled: true,
    ttsReadMode: 'lap',
    idealLapMs: 0,
    keepAwake: true,
  };
}

function sanitizeState(candidate) {
  const merged = { ...defaultState(), ...(candidate || {}) };
  merged.running = false;
  merged.startedAt = 0;
  merged.elapsedMs = Number.isFinite(Number(merged.elapsedMs)) ? Math.max(0, Number(merged.elapsedMs)) : 0;
  merged.laps = Array.isArray(merged.laps)
    ? merged.laps.map(value => Math.max(0, Math.round(Number(value) || 0))).filter(value => value > 0)
    : [];
  merged.targetLaps = normalizeTargetLaps(merged.targetLaps);
  merged.bandHz = Number.isFinite(Number(merged.bandHz)) ? Math.max(50, Number(merged.bandHz)) : DEFAULT_BAND_HZ;
  merged.sensitivity = Math.max(0, Math.min(100, Number(merged.sensitivity) || 55));
  merged.whistleActionMode = merged.whistleActionMode === 'lap' ? 'lap' : 'stop';
  merged.ttsEnabled = Boolean(merged.ttsEnabled);
  merged.ttsReadMode = ['lap', 'total', 'both', 'ideal', 'previous'].includes(merged.ttsReadMode) ? merged.ttsReadMode : 'lap';
  merged.idealLapMs = normalizeIdealLapMsFromMs(merged.idealLapMs);
  merged.keepAwake = typeof merged.keepAwake === 'boolean' ? merged.keepAwake : true;
  return merged;
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    return sanitizeState(saved);
  } catch {
    return defaultState();
  }
}

function saveState() {
  const serializable = { ...state, running: false, startedAt: 0 };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
}

function normalizeTargetLaps(value) {
  const numeric = Math.floor(Number(value));
  if (!Number.isFinite(numeric) || numeric < 0) return 0;
  return Math.min(999, numeric);
}

function normalizeIdealLapMsFromMs(value) {
  const numeric = Math.round(Number(value));
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  return Math.min(24 * 60 * 60 * 1000, numeric);
}

function normalizeIdealLapMsFromSeconds(value) {
  const normalized = String(value ?? '').replace(',', '.');
  const numeric = Number(normalized);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  return normalizeIdealLapMsFromMs(numeric * 1000);
}

function formatSecondsInput(ms) {
  if (!ms) return '';
  return (Math.round(ms / 100) / 10).toFixed(1);
}

function getLapCount() {
  return state.laps.length;
}

function hasTarget() {
  return state.targetLaps > 0;
}

function targetReached() {
  return hasTarget() && getLapCount() >= state.targetLaps;
}

function formatTime(ms) {
  const safeMs = Math.max(0, Math.floor(ms));
  const hours = Math.floor(safeMs / 3600000);
  const minutes = Math.floor((safeMs % 3600000) / 60000);
  const seconds = Math.floor((safeMs % 60000) / 1000);
  const millis = safeMs % 1000;

  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
  }

  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

function formatTimeForSpeech(ms) {
  const tenths = Math.max(0, Math.round(ms / 100));
  const wholeSeconds = Math.floor(tenths / 10);
  const decimal = tenths % 10;

  if (decimal === 0) return `${wholeSeconds} másodperc`;
  return `${wholeSeconds} egész ${decimal} másodperc`;
}

function formatTenthsForDisplay(ms) {
  return `${(Math.round(Math.max(0, ms) / 100) / 10).toFixed(1)} mp`;
}

function formatSignedTenthsForDisplay(ms) {
  const sign = ms > 0 ? '+' : ms < 0 ? '-' : '±';
  return `${sign}${formatTenthsForDisplay(Math.abs(ms))}`;
}

function getLapDetails() {
  const chronologicalTotals = [...state.laps].reverse();
  const details = [];
  let previousTotal = 0;
  let previousSplit = null;

  chronologicalTotals.forEach((total, index) => {
    const cumulativeMs = Math.max(0, Math.round(Number(total) || 0));
    const splitMs = Math.max(0, cumulativeMs - previousTotal);
    details.push({
      number: index + 1,
      cumulativeMs,
      splitMs,
      previousSplitMs: previousSplit,
    });
    previousTotal = cumulativeMs;
    previousSplit = splitMs;
  });

  return details;
}

function getMostRecentLapSplit() {
  if (!state.laps.length) return null;
  const latestTotal = Math.max(0, Math.round(Number(state.laps[0]) || 0));
  const previousTotal = state.laps.length > 1 ? Math.max(0, Math.round(Number(state.laps[1]) || 0)) : 0;
  return Math.max(0, latestTotal - previousTotal);
}

function describeIdealDifference(diffMs) {
  const roundedTenths = Math.round(Math.abs(diffMs) / 100);
  if (roundedTenths === 0) return 'pont az ideális köridő.';
  const amount = formatTimeForSpeech(Math.abs(diffMs));
  return diffMs < 0
    ? `${amount} gyorsabb az ideális köridőnél.`
    : `${amount} lassabb az ideális köridőnél.`;
}

function describePreviousDifference(diffMs) {
  const roundedTenths = Math.round(Math.abs(diffMs) / 100);
  if (roundedTenths === 0) return 'azonos az előző körrel.';
  const amount = formatTimeForSpeech(Math.abs(diffMs));
  return diffMs < 0
    ? `${amount} jobb az előző körnél.`
    : `${amount} rosszabb az előző körnél.`;
}

function lapOrdinalForSpeech(number) {
  const names = {
    1: 'első',
    2: 'második',
    3: 'harmadik',
    4: 'negyedik',
    5: 'ötödik',
    6: 'hatodik',
    7: 'hetedik',
    8: 'nyolcadik',
    9: 'kilencedik',
    10: 'tizedik',
    11: 'tizenegyedik',
    12: 'tizenkettedik',
    13: 'tizenharmadik',
    14: 'tizennegyedik',
    15: 'tizenötödik',
    16: 'tizenhatodik',
    17: 'tizenhetedik',
    18: 'tizennyolcadik',
    19: 'tizenkilencedik',
    20: 'huszadik',
  };

  return names[number] ? `${names[number]} kör` : `${number}. kör`;
}

function currentElapsed() {
  if (!state.running) return state.elapsedMs;
  return state.elapsedMs + (performance.now() - state.startedAt);
}

function renderTimer() {
  els.timerDisplay.textContent = formatTime(currentElapsed());
  els.toggleTimerButton.textContent = state.running ? 'Megállítás' : 'Indítás';
  els.lapButton.disabled = !state.running;
}

function renderCounter() {
  const lapCount = getLapCount();
  els.counterDisplay.textContent = String(lapCount);
  if (hasTarget()) {
    els.targetStatus.textContent = `${lapCount} / ${state.targetLaps} kör`;
  } else {
    els.targetStatus.textContent = `${lapCount} kör, nincs cél beállítva.`;
  }
  els.targetLapsInput.value = String(state.targetLaps);
}

function renderCalibration() {
  const freq = state.calibratedFrequency;
  els.calibratedFreq.textContent = freq ? `${Math.round(freq)} Hz` : '–';
  els.freqRange.textContent = freq ? `${Math.max(0, Math.round(freq - state.bandHz))}–${Math.round(freq + state.bandHz)} Hz` : '–';
  els.whistleToggleButton.disabled = !freq || !analyser;
  els.whistleActionMode.value = state.whistleActionMode || 'stop';
  els.ttsEnabledCheckbox.checked = Boolean(state.ttsEnabled);
  els.ttsReadMode.value = state.ttsReadMode || 'lap';
  els.idealLapSecondsInput.value = formatSecondsInput(state.idealLapMs);
  els.sensitivityRange.value = String(state.sensitivity);
}

function renderLaps() {
  els.lapsList.innerHTML = '';
  els.exportLapsButton.disabled = !state.laps.length;

  if (!state.laps.length) {
    const empty = document.createElement('li');
    empty.innerHTML = '<span>Még nincs köridő</span><strong>–</strong>';
    els.lapsList.append(empty);
    return;
  }

  getLapDetails().reverse().forEach(detail => {
    const item = document.createElement('li');
    const comparisonParts = [];

    if (detail.previousSplitMs !== null) {
      const diff = detail.splitMs - detail.previousSplitMs;
      comparisonParts.push(`előzőhöz: ${formatSignedTenthsForDisplay(diff)}`);
    }

    if (state.idealLapMs > 0) {
      const diff = detail.splitMs - state.idealLapMs;
      comparisonParts.push(`ideálishoz: ${formatSignedTenthsForDisplay(diff)}`);
    }

    item.innerHTML = `
      <span class="lap-label">
        <strong>#${detail.number}</strong>
        <small>Tényleges kör: ${formatTime(detail.splitMs)} · ${formatTenthsForDisplay(detail.splitMs)}</small>
        ${comparisonParts.length ? `<small>${comparisonParts.join(' · ')}</small>` : ''}
      </span>
      <span class="lap-total">
        <small>Összesen</small>
        <strong>${formatTime(detail.cumulativeMs)}</strong>
      </span>
    `;
    els.lapsList.append(item);
  });
}

function renderAll() {
  renderTimer();
  renderCounter();
  renderCalibration();
  renderLaps();
  renderWakeLockStatus();
}

function tickTimer() {
  renderTimer();
  timerAnimationId = requestAnimationFrame(tickTimer);
}

function startTimer() {
  if (state.running) return;
  state.running = true;
  state.startedAt = performance.now();
  cancelAnimationFrame(timerAnimationId);
  tickTimer();
  updateWakeLockForCurrentState();
}

function stopTimer() {
  if (!state.running) return;
  state.elapsedMs = currentElapsed();
  state.running = false;
  state.startedAt = 0;
  cancelAnimationFrame(timerAnimationId);
  timerAnimationId = null;
  renderTimer();
  updateWakeLockForCurrentState();
  saveState();
}

function speak(message) {
  if (!state.ttsEnabled || !('speechSynthesis' in window)) return;

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(message);
  utterance.lang = 'hu-HU';
  utterance.rate = 1;
  utterance.pitch = 1;
  window.speechSynthesis.speak(utterance);
}

function announce(message) {
  setStatus(message);
  speak(message);
}


function wakeLockSupported() {
  return Boolean('wakeLock' in navigator && window.isSecureContext);
}

function shouldKeepWakeLockActive() {
  return Boolean(state.keepAwake && !document.hidden && (state.running || whistleEnabled));
}

function renderWakeLockStatus(message = null, tone = null) {
  if (!els.wakeLockStatus || !els.keepAwakeCheckbox) return;

  els.keepAwakeCheckbox.checked = Boolean(state.keepAwake);
  els.wakeLockStatus.classList.remove('active', 'warning');

  if (tone) els.wakeLockStatus.classList.add(tone);

  if (message) {
    els.wakeLockStatus.textContent = message;
    return;
  }

  if (!state.keepAwake) {
    els.wakeLockStatus.textContent = 'Ébren tartás: kikapcsolva';
    return;
  }

  if (!wakeLockSupported()) {
    els.wakeLockStatus.textContent = 'Ébren tartás: a böngésző nem támogatja vagy nem biztonságos kapcsolat';
    els.wakeLockStatus.classList.add('warning');
    return;
  }

  if (wakeLockSentinel && !wakeLockSentinel.released) {
    els.wakeLockStatus.textContent = 'Ébren tartás: aktív';
    els.wakeLockStatus.classList.add('active');
    return;
  }

  if (state.running || whistleEnabled) {
    els.wakeLockStatus.textContent = 'Ébren tartás: kérés folyamatban vagy rendszer által szüneteltetve';
    return;
  }

  els.wakeLockStatus.textContent = 'Ébren tartás: készenlétben';
}

async function requestWakeLock() {
  if (!shouldKeepWakeLockActive()) {
    renderWakeLockStatus();
    return;
  }

  if (!wakeLockSupported()) {
    renderWakeLockStatus('Ébren tartás: nem támogatott ebben a böngészőben vagy nem HTTPS/localhost', 'warning');
    return;
  }

  if (wakeLockSentinel && !wakeLockSentinel.released) {
    renderWakeLockStatus();
    return;
  }

  if (wakeLockRequestPending) return;
  wakeLockRequestPending = true;

  try {
    wakeLockSentinel = await navigator.wakeLock.request('screen');
    wakeLockSentinel.addEventListener('release', () => {
      wakeLockSentinel = null;
      renderWakeLockStatus();
      if (shouldKeepWakeLockActive()) {
        setTimeout(() => requestWakeLock(), 250);
      }
    });

    if (!shouldKeepWakeLockActive()) {
      await releaseWakeLock();
      return;
    }

    renderWakeLockStatus();
  } catch (error) {
    console.warn('Wake Lock request failed', error);
    renderWakeLockStatus('Ébren tartás: a rendszer elutasította, ellenőrizd az energiatakarékos módot', 'warning');
  } finally {
    wakeLockRequestPending = false;
  }
}

async function releaseWakeLock() {
  const sentinel = wakeLockSentinel;
  wakeLockSentinel = null;

  if (sentinel && !sentinel.released) {
    try {
      await sentinel.release();
    } catch (error) {
      console.warn('Wake Lock release failed', error);
    }
  }

  renderWakeLockStatus();
}

function updateWakeLockForCurrentState() {
  if (shouldKeepWakeLockActive()) {
    requestWakeLock();
  } else {
    releaseWakeLock();
  }
}

function isTimerAtZero() {
  return !state.running && currentElapsed() < 10;
}

function toggleTimer(source = 'manual') {
  if (state.running) {
    stopTimer();
    announce(source === 'whistle' ? 'Stopper leállítva.' : 'Stopper megállítva.');
  } else {
    startTimer();
    announce('Stopper elindítva.');
  }
}

function buildLapAnnouncement(lapNumber, lapSplitMs, cumulativeMs, previousSplitMs, stopped) {
  const prefix = `${lapOrdinalForSpeech(lapNumber)} mentve.`;
  let timingMessage = '';

  switch (state.ttsReadMode || 'lap') {
    case 'total':
      timingMessage = `Összesített idő: ${formatTimeForSpeech(cumulativeMs)}.`;
      break;
    case 'both':
      timingMessage = `Köridő: ${formatTimeForSpeech(lapSplitMs)}. Összesített idő: ${formatTimeForSpeech(cumulativeMs)}.`;
      break;
    case 'ideal':
      if (state.idealLapMs > 0) {
        timingMessage = `Köridő: ${formatTimeForSpeech(lapSplitMs)}. ${describeIdealDifference(lapSplitMs - state.idealLapMs)}`;
      } else {
        timingMessage = `Köridő: ${formatTimeForSpeech(lapSplitMs)}. Nincs ideális köridő beállítva.`;
      }
      break;
    case 'previous':
      if (previousSplitMs !== null) {
        timingMessage = `Köridő: ${formatTimeForSpeech(lapSplitMs)}. ${describePreviousDifference(lapSplitMs - previousSplitMs)}`;
      } else {
        timingMessage = `Köridő: ${formatTimeForSpeech(lapSplitMs)}. Ez az első kör, még nincs előző köridő.`;
      }
      break;
    case 'lap':
    default:
      timingMessage = `Köridő: ${formatTimeForSpeech(lapSplitMs)}.`;
      break;
  }

  let message = `${prefix} ${timingMessage}`;

  if (targetReached()) {
    message += ' Cél elérve. Stopper leállítva.';
  } else if (stopped) {
    message += ' Stopper leállítva.';
  }

  return message;
}

function addLap({ shouldStop = false, shouldAnnounce = true } = {}) {
  if (!state.running) return false;

  const cumulativeMs = Math.round(currentElapsed());
  const previousTotalMs = state.laps.length ? Math.max(0, Math.round(Number(state.laps[0]) || 0)) : 0;
  const previousSplitMs = getMostRecentLapSplit();
  const lapSplitMs = Math.max(0, cumulativeMs - previousTotalMs);

  state.laps.unshift(cumulativeMs);
  if (state.laps.length > MAX_SAVED_LAPS) state.laps.length = MAX_SAVED_LAPS;

  const lapNumber = getLapCount();
  const reachedTarget = hasTarget() && lapNumber >= state.targetLaps;
  const willStop = shouldStop || reachedTarget;

  if (willStop) {
    stopTimer();
  }

  renderTimer();
  renderCounter();
  renderLaps();
  saveState();

  if (shouldAnnounce) {
    announce(buildLapAnnouncement(lapNumber, lapSplitMs, cumulativeMs, previousSplitMs, willStop));
  }

  return true;
}

function handleWhistleAction() {
  if (isTimerAtZero()) {
    startTimer();
    announce('Stopper elindítva.');
    return;
  }

  if (!state.running) {
    startTimer();
    announce('Stopper elindítva.');
    return;
  }

  if ((state.whistleActionMode || 'stop') === 'lap') {
    addLap({ shouldStop: false, shouldAnnounce: true });
    return;
  }

  addLap({ shouldStop: true, shouldAnnounce: true });
}

function resetAll() {
  if (state.running) {
    state.elapsedMs = currentElapsed();
    state.running = false;
    state.startedAt = 0;
    cancelAnimationFrame(timerAnimationId);
    timerAnimationId = null;
  }

  state.elapsedMs = 0;
  state.laps = [];

  renderTimer();
  renderCounter();
  renderLaps();
  updateWakeLockForCurrentState();
  saveState();
  setStatus('Stopper és köridők nullázva.');
}

function clearLaps() {
  state.laps = [];
  renderCounter();
  renderLaps();
  saveState();
  setStatus('Köridők törölve.');
}

function csvEscape(value) {
  const stringValue = String(value ?? '');
  return `"${stringValue.replaceAll('"', '""')}"`;
}

function formatDateForFile(date = new Date()) {
  const pad = value => String(value).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`,
  ].join('-');
}

function exportLaps() {
  if (!state.laps.length) {
    setStatus('Nincs menthető köridő.');
    return;
  }

  const savedAt = new Date().toLocaleString('hu-HU');
  const rows = [
    [
      'Kör',
      'Tényleges köridő',
      'Tényleges köridő ms',
      'Tényleges köridő mp tizeddel',
      'Összesített idő',
      'Összesített idő ms',
      'Eltérés előző körhöz mp',
      'Eltérés ideális körhöz mp',
      'Mentés ideje',
      'Cél körszám',
      'Mentett körök száma',
    ],
    ...getLapDetails().map(detail => {
      const previousDiff = detail.previousSplitMs === null ? '' : ((detail.splitMs - detail.previousSplitMs) / 1000).toFixed(1);
      const idealDiff = state.idealLapMs > 0 ? ((detail.splitMs - state.idealLapMs) / 1000).toFixed(1) : '';

      return [
        detail.number,
        formatTime(detail.splitMs),
        Math.round(detail.splitMs),
        (Math.round(detail.splitMs / 100) / 10).toFixed(1),
        formatTime(detail.cumulativeMs),
        Math.round(detail.cumulativeMs),
        previousDiff,
        idealDiff,
        savedAt,
        state.targetLaps || 'nincs',
        state.laps.length,
      ];
    }),
  ];
  const csv = rows.map(row => row.map(csvEscape).join(',')).join('\n');
  const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `futty-stopper-koridok-${formatDateForFile()}.csv`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
  setStatus('Köridők CSV fájlba mentve.');
}

function setStatus(message) {
  els.micStatus.textContent = message;
}

function setMeter(value) {
  const pct = Math.max(0, Math.min(100, value));
  els.levelMeter.style.width = `${pct}%`;
}

async function enableMicrophone() {
  if (analyser) return;

  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });

    audioContext = new AudioContext();
    await audioContext.resume();

    const source = audioContext.createMediaStreamSource(micStream);
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 8192;
    analyser.smoothingTimeConstant = 0.72;
    source.connect(analyser);
    frequencyData = new Uint8Array(analyser.frequencyBinCount);

    els.enableMicButton.textContent = 'Mikrofon aktív';
    els.enableMicButton.disabled = true;
    els.calibrateButton.disabled = false;
    setStatus('Mikrofon aktív. Most indítható a kalibráció.');
    renderCalibration();

    cancelAnimationFrame(audioAnimationId);
    analyzeAudioLoop();
  } catch (error) {
    console.error(error);
    setStatus('Nem sikerült mikrofont elérni. Ellenőrizd a böngésző engedélyeit és a HTTPS/localhost futtatást.');
  }
}

function getFrequencyBinSize() {
  return audioContext.sampleRate / analyser.fftSize;
}

function getDominantFrequency(minFreq = MIN_WHISTLE_FREQ, maxFreq = MAX_WHISTLE_FREQ) {
  analyser.getByteFrequencyData(frequencyData);
  const binSize = getFrequencyBinSize();
  const startBin = Math.max(1, Math.floor(minFreq / binSize));
  const endBin = Math.min(frequencyData.length - 1, Math.ceil(maxFreq / binSize));

  let maxValue = 0;
  let maxIndex = startBin;
  let sum = 0;

  for (let i = startBin; i <= endBin; i += 1) {
    const value = frequencyData[i];
    sum += value;
    if (value > maxValue) {
      maxValue = value;
      maxIndex = i;
    }
  }

  return {
    frequency: maxIndex * binSize,
    peak: maxValue,
    average: sum / Math.max(1, endBin - startBin + 1),
  };
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * sorted.length)));
  return sorted[index];
}

async function calibrateWhistle() {
  if (!analyser || isCalibrating) return;
  isCalibrating = true;
  whistleEnabled = false;
  updateWhistleButton();

  const samples = [];
  const peaks = [];
  const started = performance.now();
  setStatus('Kalibráció folyamatban: fütyülj egyenletesen...');
  els.calibrateButton.disabled = true;

  await new Promise(resolve => {
    function collect() {
      const now = performance.now();
      const progress = Math.min(1, (now - started) / CALIBRATION_MS);
      els.calibrationProgress.style.width = `${progress * 100}%`;

      const reading = getDominantFrequency();
      const strongEnough = reading.peak > 80 && reading.peak > reading.average * 2.2;
      if (strongEnough) {
        samples.push(reading.frequency);
        peaks.push(reading.peak);
      }

      if (progress < 1) {
        requestAnimationFrame(collect);
      } else {
        resolve();
      }
    }
    collect();
  });

  els.calibrationProgress.style.width = '0%';
  els.calibrateButton.disabled = false;
  isCalibrating = false;

  if (samples.length < 12) {
    setStatus('Kevés stabil fütty mintát érzékeltem. Próbáld újra közelebb a mikrofonhoz vagy csendesebb helyen.');
    return;
  }

  const freq = median(samples);
  const peak = percentile(peaks, 60);
  const spread = percentile(samples, 85) - percentile(samples, 15);

  state.calibratedFrequency = freq;
  state.calibratedPeak = peak;
  state.bandHz = Math.max(180, Math.min(520, spread + DEFAULT_BAND_HZ));

  saveState();
  renderCalibration();
  setStatus(`Kalibrálva: kb. ${Math.round(freq)} Hz. Kapcsold be a füttyvezérlést.`);
}

function thresholdForCurrentSensitivity() {
  const sensitivity = Number(state.sensitivity) || 55;
  const normalized = sensitivity / 100;
  const base = Math.max(75, state.calibratedPeak * (1.05 - normalized * 0.38));
  return Math.min(220, base);
}

function shouldTriggerWhistle(reading) {
  if (!state.calibratedFrequency || !whistleEnabled || isCalibrating) return false;
  const now = performance.now();
  if (now - lastWhistleTrigger < TRIGGER_COOLDOWN_MS) return false;

  const distance = Math.abs(reading.frequency - state.calibratedFrequency);
  const inBand = distance <= state.bandHz;
  const threshold = thresholdForCurrentSensitivity();
  const strong = reading.peak >= threshold && reading.peak > reading.average * 2.0;

  if (inBand && strong) {
    if (!whistleHitStartedAt) whistleHitStartedAt = now;
    return now - whistleHitStartedAt >= REQUIRED_HIT_MS;
  }

  whistleHitStartedAt = 0;
  return false;
}

function analyzeAudioLoop() {
  if (!analyser) return;

  const minFreq = state.calibratedFrequency ? Math.max(MIN_WHISTLE_FREQ, state.calibratedFrequency - state.bandHz * 1.35) : MIN_WHISTLE_FREQ;
  const maxFreq = state.calibratedFrequency ? Math.min(MAX_WHISTLE_FREQ, state.calibratedFrequency + state.bandHz * 1.35) : MAX_WHISTLE_FREQ;
  const reading = getDominantFrequency(minFreq, maxFreq);

  els.currentPeak.textContent = `${Math.round(reading.frequency)} Hz / ${Math.round(reading.peak)}`;
  setMeter((reading.peak / 255) * 100);

  if (shouldTriggerWhistle(reading)) {
    lastWhistleTrigger = performance.now();
    whistleHitStartedAt = 0;
    handleWhistleAction();
  }

  audioAnimationId = requestAnimationFrame(analyzeAudioLoop);
}

function updateWhistleButton() {
  els.whistleToggleButton.textContent = `Füttyvezérlés: ${whistleEnabled ? 'BE' : 'KI'}`;
  els.whistleToggleButton.classList.toggle('primary', whistleEnabled);
}

function toggleWhistleControl() {
  if (!state.calibratedFrequency || !analyser) return;
  whistleEnabled = !whistleEnabled;
  updateWhistleButton();
  const action = (state.whistleActionMode || 'stop') === 'lap'
    ? 'futás közben köridő mentése és folytatás'
    : 'futás közben utolsó kör mentése és stopper leállítása';
  setStatus(whistleEnabled ? `Füttyvezérlés bekapcsolva. 0:00-nál indítás, ${action}.` : 'Füttyvezérlés kikapcsolva.');
  updateWakeLockForCurrentState();
}

function setupInstallPrompt() {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredInstallPrompt = event;
    els.installButton.hidden = false;
    els.installStatus.textContent = 'Telepíthető';
  });

  els.installButton.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    els.installButton.hidden = true;
  });

  window.addEventListener('appinstalled', () => {
    els.installStatus.textContent = 'Telepítve';
    els.installButton.hidden = true;
  });
}

function bindEvents() {
  els.toggleTimerButton.addEventListener('click', () => toggleTimer('manual'));
  els.resetTimerButton.addEventListener('click', resetAll);
  els.lapButton.addEventListener('click', () => addLap({ shouldStop: false, shouldAnnounce: true }));
  els.clearLapsButton.addEventListener('click', clearLaps);
  els.exportLapsButton.addEventListener('click', exportLaps);
  els.keepAwakeCheckbox.addEventListener('change', event => {
    state.keepAwake = event.target.checked;
    saveState();
    setStatus(state.keepAwake ? 'Képernyő ébren tartása bekapcsolva.' : 'Képernyő ébren tartása kikapcsolva.');
    updateWakeLockForCurrentState();
  });
  els.enableMicButton.addEventListener('click', enableMicrophone);
  els.calibrateButton.addEventListener('click', calibrateWhistle);
  els.whistleToggleButton.addEventListener('click', toggleWhistleControl);
  els.targetLapsInput.addEventListener('input', event => {
    state.targetLaps = normalizeTargetLaps(event.target.value);
    renderCounter();
    saveState();
  });
  els.whistleActionMode.addEventListener('change', event => {
    state.whistleActionMode = event.target.value === 'lap' ? 'lap' : 'stop';
    saveState();
    if (whistleEnabled) {
      const action = state.whistleActionMode === 'lap'
        ? 'köridő mentése és folytatás'
        : 'utolsó kör mentése és stopper leállítása';
      setStatus(`Fütty mód frissítve: ${action}.`);
    }
  });
  els.ttsEnabledCheckbox.addEventListener('change', event => {
    state.ttsEnabled = event.target.checked;
    saveState();
    setStatus(state.ttsEnabled ? 'TTS visszajelzés bekapcsolva.' : 'TTS visszajelzés kikapcsolva.');
  });
  els.ttsReadMode.addEventListener('change', event => {
    state.ttsReadMode = ['lap', 'total', 'both', 'ideal', 'previous'].includes(event.target.value) ? event.target.value : 'lap';
    saveState();
    setStatus('TTS köridő-felolvasási mód frissítve.');
  });
  els.idealLapSecondsInput.addEventListener('input', event => {
    state.idealLapMs = normalizeIdealLapMsFromSeconds(event.target.value);
    renderLaps();
    saveState();
  });
  els.sensitivityRange.addEventListener('input', event => {
    state.sensitivity = Number(event.target.value);
    saveState();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.running) {
      state.elapsedMs = currentElapsed();
      state.startedAt = performance.now();
    }

    if (document.hidden) {
      releaseWakeLock();
    } else {
      updateWakeLockForCurrentState();
    }
  });

  window.addEventListener('pageshow', updateWakeLockForCurrentState);
  window.addEventListener('focus', updateWakeLockForCurrentState);
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register('./service-worker.js');
  } catch (error) {
    console.warn('Service worker registration failed', error);
  }
}

if (!window.isSecureContext) {
  setStatus('A mikrofonhoz és telepíthetőséghez HTTPS vagy localhost szükséges.');
}

bindEvents();
setupInstallPrompt();
renderAll();
updateWakeLockForCurrentState();
registerServiceWorker();
