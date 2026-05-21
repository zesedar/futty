const els = {
  installStatus: document.getElementById('installStatus'),
  installButton: document.getElementById('installButton'),
  timerDisplay: document.getElementById('timerDisplay'),
  toggleTimerButton: document.getElementById('toggleTimerButton'),
  lapButton: document.getElementById('lapButton'),
  resetTimerButton: document.getElementById('resetTimerButton'),
  counterDisplay: document.getElementById('counterDisplay'),
  incrementButton: document.getElementById('incrementButton'),
  decrementButton: document.getElementById('decrementButton'),
  resetCounterButton: document.getElementById('resetCounterButton'),
  enableMicButton: document.getElementById('enableMicButton'),
  calibrateButton: document.getElementById('calibrateButton'),
  whistleToggleButton: document.getElementById('whistleToggleButton'),
  whistleActionMode: document.getElementById('whistleActionMode'),
  ttsEnabledCheckbox: document.getElementById('ttsEnabledCheckbox'),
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
};

const STORAGE_KEY = 'whistle-stopwatch-state-v1';
const CALIBRATION_MS = 3200;
const MIN_WHISTLE_FREQ = 850;
const MAX_WHISTLE_FREQ = 4200;
const DEFAULT_BAND_HZ = 260;
const TRIGGER_COOLDOWN_MS = 950;
const REQUIRED_HIT_MS = 120;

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

function defaultState() {
  return {
    elapsedMs: 0,
    startedAt: 0,
    running: false,
    counter: 0,
    laps: [],
    calibratedFrequency: null,
    calibratedPeak: 0,
    bandHz: DEFAULT_BAND_HZ,
    sensitivity: 55,
    whistleActionMode: 'stop',
    ttsEnabled: true,
  };
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    return { ...defaultState(), ...saved, running: false, startedAt: 0 };
  } catch {
    return defaultState();
  }
}

function saveState() {
  const serializable = { ...state, running: false, startedAt: 0 };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
}

function formatTime(ms) {
  const safeMs = Math.max(0, Math.floor(ms));
  const minutes = Math.floor(safeMs / 60000);
  const seconds = Math.floor((safeMs % 60000) / 1000);
  const millis = safeMs % 1000;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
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
  els.counterDisplay.textContent = String(state.counter);
}

function renderCalibration() {
  const freq = state.calibratedFrequency;
  els.calibratedFreq.textContent = freq ? `${Math.round(freq)} Hz` : '–';
  els.freqRange.textContent = freq ? `${Math.max(0, Math.round(freq - state.bandHz))}–${Math.round(freq + state.bandHz)} Hz` : '–';
  els.whistleToggleButton.disabled = !freq || !analyser;
  els.whistleActionMode.value = state.whistleActionMode || 'stop';
  els.ttsEnabledCheckbox.checked = Boolean(state.ttsEnabled);
  els.sensitivityRange.value = String(state.sensitivity);
}

function renderLaps() {
  els.lapsList.innerHTML = '';
  if (!state.laps.length) {
    const empty = document.createElement('li');
    empty.innerHTML = '<span>Még nincs köridő</span><strong>–</strong>';
    els.lapsList.append(empty);
    return;
  }

  state.laps.forEach((lap, index) => {
    const item = document.createElement('li');
    item.innerHTML = `<span>#${state.laps.length - index}</span><strong>${formatTime(lap)}</strong>`;
    els.lapsList.append(item);
  });
}

function renderAll() {
  renderTimer();
  renderCounter();
  renderCalibration();
  renderLaps();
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
}

function stopTimer() {
  if (!state.running) return;
  state.elapsedMs = currentElapsed();
  state.running = false;
  state.startedAt = 0;
  cancelAnimationFrame(timerAnimationId);
  timerAnimationId = null;
  renderTimer();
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

function handleWhistleAction() {
  if (isTimerAtZero()) {
    startTimer();
    announce('Stopper elindítva.');
    return;
  }

  if (!state.running) {
    incrementCounter();
    startTimer();
    announce('Stopper elindítva.');
    return;
  }

  incrementCounter();

  if ((state.whistleActionMode || 'stop') === 'lap') {
    addLap('whistle');
    announce('Köridő mentve.');
    return;
  }

  stopTimer();
  announce('Stopper leállítva.');
}

function resetTimer() {
  stopTimer();
  state.elapsedMs = 0;
  renderTimer();
  saveState();
}

function addLap(source = 'manual') {
  if (!state.running) return;
  state.laps.unshift(Math.round(currentElapsed()));
  state.laps = state.laps.slice(0, 20);
  renderLaps();
  saveState();
  if (source === 'manual') announce('Köridő mentve.');
}

function clearLaps() {
  state.laps = [];
  renderLaps();
  saveState();
}

function incrementCounter(shouldRender = true) {
  state.counter += 1;
  if (shouldRender) renderCounter();
  saveState();
}

function decrementCounter() {
  state.counter -= 1;
  renderCounter();
  saveState();
}

function resetCounter() {
  state.counter = 0;
  renderCounter();
  saveState();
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
  const action = (state.whistleActionMode || 'stop') === 'lap' ? 'futás közben köridő mentése és számláló +1' : 'futás közben leállítás és számláló +1';
  setStatus(whistleEnabled ? `Füttyvezérlés bekapcsolva. 0:00-nál indítás, ${action}.` : 'Füttyvezérlés kikapcsolva.');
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
  els.resetTimerButton.addEventListener('click', resetTimer);
  els.lapButton.addEventListener('click', addLap);
  els.clearLapsButton.addEventListener('click', clearLaps);
  els.incrementButton.addEventListener('click', () => incrementCounter());
  els.decrementButton.addEventListener('click', decrementCounter);
  els.resetCounterButton.addEventListener('click', resetCounter);
  els.enableMicButton.addEventListener('click', enableMicrophone);
  els.calibrateButton.addEventListener('click', calibrateWhistle);
  els.whistleToggleButton.addEventListener('click', toggleWhistleControl);
  els.whistleActionMode.addEventListener('change', event => {
    state.whistleActionMode = event.target.value === 'lap' ? 'lap' : 'stop';
    saveState();
    if (whistleEnabled) {
      const action = state.whistleActionMode === 'lap' ? 'köridő mentése és számláló +1' : 'stopper leállítása és számláló +1';
      setStatus(`Fütty mód frissítve: ${action}.`);
    }
  });
  els.ttsEnabledCheckbox.addEventListener('change', event => {
    state.ttsEnabled = event.target.checked;
    saveState();
    setStatus(state.ttsEnabled ? 'TTS visszajelzés bekapcsolva.' : 'TTS visszajelzés kikapcsolva.');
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
  });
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
registerServiceWorker();
