const video = document.getElementById('sourceVideo');
const canvas = document.getElementById('previewCanvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });

// UI Elements
const videoInput = document.getElementById('videoInput');
const exportRes = document.getElementById('exportRes');
const emptyState = document.getElementById('emptyState');
const playPauseBtn = document.getElementById('playPauseBtn');
const seekSlider = document.getElementById('seekSlider');
const timeDisplay = document.getElementById('timeDisplay');
const trimStart = document.getElementById('trimStart');
const trimEnd = document.getElementById('trimEnd');
const trimStartVal = document.getElementById('trimStartVal');
const trimEndVal = document.getElementById('trimEndVal');
const compareToggle = document.getElementById('compareToggle');
const splitLine = document.getElementById('splitLine');
const exportBtn = document.getElementById('exportBtn');

// Mobile Bottom Tab Switching
document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach((t) => t.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(btn.dataset.tab).classList.add('active');
  });
});

// State
let isLoaded = false;
let isExporting = false;
let splitRatio = 0.5;
let isDraggingSplit = false;
let rotation = 0;
let flipH = false;
let rafId = null;
let lastRenderTime = 0;
let activeRecorder = null;
let activeProgressInterval = null;

// Crisp preview width while keeping mobile smooth
const MOBILE_PREVIEW_MAX_W = 1080;
const TARGET_FPS_MS = 1000 / 24;

const settings = {
  sharpen: 0,
  contrast: 100,
  brightness: 100,
  saturation: 100,
  denoise: 0,
  speed: 1.0,
  aspectRatio: 'original',
  watermark: 'Rith',
  captionText: '',
  captionSize: 28,
  captionPosition: 'bottom',
  captionColor: '#ffffff'
};

const watermarkInputEl = document.getElementById('watermarkText');
if (watermarkInputEl) {
  watermarkInputEl.value = settings.watermark;
}

const presets = {
  default: { sharpen: 0,  contrast: 100, brightness: 100, saturation: 100, denoise: 0 },
  '4k':    { sharpen: 65, contrast: 122, brightness: 104, saturation: 116, denoise: 10 },
  vivid:   { sharpen: 45, contrast: 124, brightness: 106, saturation: 142, denoise: 8 },
  cinema:  { sharpen: 50, contrast: 130, brightness: 98,  saturation: 105, denoise: 15 },
  anime:   { sharpen: 75, contrast: 126, brightness: 105, saturation: 135, denoise: 15 }
};

function formatTime(sec) {
  if (!isFinite(sec) || sec < 0) return '00:00';
  const m = Math.floor(sec / 60).toString().padStart(2, '0');
  const s = Math.floor(sec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function stopPlaybackLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function loadVideoFile(file) {
  if (!file || !file.type.startsWith('video/')) return;
  stopPlaybackLoop();
  video.pause();

  if (video.src && video.src.startsWith('blob:')) {
    URL.revokeObjectURL(video.src);
  }
  const url = URL.createObjectURL(file);
  video.src = url;
  video.playbackRate = settings.speed;
  video.load();
}

videoInput.addEventListener('change', (e) => {
  if (e.target.files && e.target.files[0]) {
    loadVideoFile(e.target.files[0]);
  }
});

video.addEventListener('loadedmetadata', () => {
  isLoaded = true;
  emptyState.classList.add('hidden');
  canvas.style.display = 'block';
  if (compareToggle.checked) splitLine.classList.remove('hidden');

  playPauseBtn.disabled = false;
  seekSlider.disabled = false;
  trimStart.disabled = false;
  trimEnd.disabled = false;
  exportBtn.disabled = false;

  const dur = Number.isFinite(video.duration) ? video.duration : 0;
  seekSlider.max = dur;
  seekSlider.value = 0;
  trimStart.max = dur;
  trimEnd.max = dur;
  trimStart.value = 0;
  trimEnd.value = dur;
  trimStartVal.textContent = '0.0s';
  trimEndVal.textContent = `${dur.toFixed(1)}s`;

  updateCanvasDimensions(video.videoWidth, video.videoHeight);
  video.currentTime = 0;
});

function computeTargetSize(srcW, srcH, maxWidth = MOBILE_PREVIEW_MAX_W) {
  const isRotated = rotation % 180 !== 0;
  let baseW = isRotated ? srcH : srcW;
  let baseH = isRotated ? srcW : srcH;

  if (!baseW || !baseH) {
    return { width: 640, height: 360 };
  }

  if (settings.aspectRatio !== 'original') {
    const [rw, rh] = settings.aspectRatio.split(':').map(Number);
    if (rw > 0 && rh > 0) {
      const targetRatio = rw / rh;
      if (baseW / baseH > targetRatio) {
        baseW = Math.round(baseH * targetRatio);
      } else {
        baseH = Math.round(baseW / targetRatio);
      }
    }
  }

  if (baseW > maxWidth) {
    const ratio = maxWidth / baseW;
    baseW = maxWidth;
    baseH = Math.round(baseH * ratio);
  }

  baseW = Math.max(2, baseW % 2 === 0 ? baseW : baseW - 1);
  baseH = Math.max(2, baseH % 2 === 0 ? baseH : baseH - 1);

  return { width: baseW, height: baseH };
}

function updateCanvasDimensions(srcW = video.videoWidth, srcH = video.videoHeight) {
  if (!isLoaded || !srcW || !srcH) return;
  const size = computeTargetSize(srcW, srcH, MOBILE_PREVIEW_MAX_W);
  if (canvas.width !== size.width || canvas.height !== size.height) {
    canvas.width = size.width;
    canvas.height = size.height;
  }
  renderOnce();
}

function applyClaritySharpen(imageData, amount) {
  if (amount <= 0) return imageData;
  const w = imageData.width;
  const h = imageData.height;
  if (w * h > 1920 * 1080) return imageData;

  const src = imageData.data;
  const output = new ImageData(w, h);
  const dst = output.data;

  const mix = Math.min(1.6, (amount / 100) * 1.55);
  const center = 1 + 4 * mix;
  const edge = -mix;

  for (let y = 1; y < h - 1; y++) {
    const rowOffset = y * w * 4;
    const prevRow = (y - 1) * w * 4;
    const nextRow = (y + 1) * w * 4;
    for (let x = 1; x < w - 1; x++) {
      const i = rowOffset + x * 4;
      for (let c = 0; c < 3; c++) {
        const val =
          src[i + c] * center +
          src[i - 4 + c] * edge +
          src[i + 4 + c] * edge +
          src[prevRow + x * 4 + c] * edge +
          src[nextRow + x * 4 + c] * edge;
        dst[i + c] = val < 0 ? 0 : val > 255 ? 255 : val;
      }
      dst[i + 3] = src[i + 3];
    }
  }
  return output;
}

function renderOnce() {
  if (!isLoaded || video.readyState < 2) return;

  if (!isExporting && typeof syncLyricsWithVideoTime === 'function') {
    syncLyricsWithVideoTime();
  }

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const drawVideoLayer = (withFilters) => {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (withFilters) {
      const blurPx = (settings.denoise / 100) * 0.35;
      const microContrast = (settings.sharpen / 100) * 18;
      const finalContrast = settings.contrast + microContrast;
      ctx.filter = `contrast(${finalContrast}%) brightness(${settings.brightness}%) saturate(${settings.saturation}%) blur(${blurPx}px)`;
    } else {
      ctx.filter = 'none';
    }

    ctx.translate(w / 2, h / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(flipH ? -1 : 1, 1);

    const vw = video.videoWidth || w;
    const vh = video.videoHeight || h;
    const isRotated = rotation % 180 !== 0;
    const targetW = isRotated ? h : w;
    const targetH = isRotated ? w : h;
    const scale = Math.max(targetW / vw, targetH / vh);

    ctx.drawImage(video, (-vw * scale) / 2, (-vh * scale) / 2, vw * scale, vh * scale);
    ctx.restore();
  };

  drawVideoLayer(true);

  if (settings.sharpen > 0) {
    const frameData = ctx.getImageData(0, 0, w, h);
    const sharpened = applyClaritySharpen(frameData, settings.sharpen);
    ctx.putImageData(sharpened, 0, 0);
  }

  // Watermark
  if (settings.watermark.trim() !== '') {
    ctx.save();
    ctx.font = `bold ${Math.max(16, Math.round(h * 0.04))}px 'Khmer OS Battambang', sans-serif`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 5;
    ctx.fillText(settings.watermark, 18, h - 18);
    ctx.restore();
  }

  // Khmer / Multilingual Auto-Caption & Sing-Along Subtitle (Position + Color)
  if (settings.captionText.trim() !== '') {
    ctx.save();
    const fontSize = Math.round((settings.captionSize / 720) * h);
    const safeFontSize = Math.max(15, fontSize);
    ctx.font = `bold ${safeFontSize}px 'Khmer OS Battambang', 'Segoe UI', sans-serif`;
    ctx.textAlign = 'center';

    const lines = settings.captionText.trim().split('\n');
    const lineHeight = safeFontSize * 1.35;
    const totalBlockHeight = lines.length * lineHeight;

    let startY;
    if (settings.captionPosition === 'top') {
      ctx.textBaseline = 'top';
      startY = Math.round(h * 0.08);
    } else if (settings.captionPosition === 'center') {
      ctx.textBaseline = 'middle';
      startY = h / 2 - totalBlockHeight / 2 + lineHeight / 2;
    } else {
      ctx.textBaseline = 'bottom';
      startY = h - Math.round(h * 0.08) - (lines.length - 1) * lineHeight;
    }

    lines.forEach((line, idx) => {
      const y = startY + idx * lineHeight;
      const textWidth = ctx.measureText(line).width;
      const padX = 14;
      const padY = 6;

      let boxTop;
      if (settings.captionPosition === 'top') {
        boxTop = y - padY / 2;
      } else if (settings.captionPosition === 'center') {
        boxTop = y - safeFontSize / 2 - padY / 2;
      } else {
        boxTop = y - safeFontSize - padY / 2;
      }

      ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
      ctx.beginPath();
      ctx.roundRect(
        w / 2 - textWidth / 2 - padX,
        boxTop,
        textWidth + padX * 2,
        safeFontSize + padY * 1.4,
        8
      );
      ctx.fill();

      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 3;
      ctx.strokeText(line, w / 2, y);
      ctx.fillStyle = settings.captionColor || '#ffffff';
      ctx.fillText(line, w / 2, y);
    });

    ctx.restore();
  }

  // Split-Screen Before/After
  if (compareToggle.checked && !isExporting) {
    const splitX = w * splitRatio;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, splitX, h);
    ctx.clip();
    drawVideoLayer(false);
    ctx.restore();
  }

  if (!isExporting) {
    const start = parseFloat(trimStart.value) || 0;
    const end = parseFloat(trimEnd.value) || video.duration || 0;
    if (!video.paused && end > start && video.currentTime >= end) {
      video.currentTime = start;
    }
    seekSlider.value = video.currentTime;
    timeDisplay.textContent = `${formatTime(video.currentTime)} / ${formatTime(video.duration)}`;
  }
}

function playbackLoop(now) {
  if (!isLoaded || isExporting || video.paused || video.ended) {
    rafId = null;
    return;
  }

  if (now - lastRenderTime >= TARGET_FPS_MS) {
    lastRenderTime = now;
    renderOnce();
  }

  rafId = requestAnimationFrame(playbackLoop);
}

function startLoopIfPlaying() {
  if (!video.paused && !isExporting && rafId === null) {
    lastRenderTime = performance.now();
    rafId = requestAnimationFrame(playbackLoop);
  }
}

video.addEventListener('play', () => {
  playPauseBtn.textContent = '⏸';
  startLoopIfPlaying();
});

video.addEventListener('pause', () => {
  playPauseBtn.textContent = '▶';
  stopPlaybackLoop();
  renderOnce();
});

video.addEventListener('seeked', () => {
  if (!isExporting) {
    renderOnce();
  }
});

playPauseBtn.addEventListener('click', () => {
  if (!isLoaded || isExporting) return;
  if (video.paused) {
    const start = parseFloat(trimStart.value) || 0;
    const end = parseFloat(trimEnd.value) || video.duration;
    if (video.currentTime >= end) {
      video.currentTime = start;
    }
    video.play().catch(() => {});
  } else {
    video.pause();
  }
});

seekSlider.addEventListener('input', () => {
  if (!isLoaded || isExporting) return;
  video.currentTime = parseFloat(seekSlider.value);
});

trimStart.addEventListener('input', () => {
  const startVal = parseFloat(trimStart.value);
  const endVal = parseFloat(trimEnd.value);
  if (startVal >= endVal) {
    trimStart.value = Math.max(0, endVal - 0.5);
  }
  trimStartVal.textContent = `${parseFloat(trimStart.value).toFixed(1)}s`;
  video.currentTime = parseFloat(trimStart.value);
});

trimEnd.addEventListener('input', () => {
  const startVal = parseFloat(trimStart.value);
  const endVal = parseFloat(trimEnd.value);
  if (endVal <= startVal) {
    trimEnd.value = Math.min(video.duration || 0, startVal + 0.5);
  }
  trimEndVal.textContent = `${parseFloat(trimEnd.value).toFixed(1)}s`;
});

// Touch & Mouse Split-Screen
function updateSplitFromClientX(clientX) {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width) return;
  let ratio = (clientX - rect.left) / rect.width;
  splitRatio = Math.min(0.98, Math.max(0.02, ratio));
  splitLine.style.left = `${splitRatio * 100}%`;
  renderOnce();
}

splitLine.addEventListener('mousedown', (e) => {
  e.preventDefault();
  isDraggingSplit = true;
});
splitLine.addEventListener('touchstart', (e) => {
  e.preventDefault();
  isDraggingSplit = true;
}, { passive: false });

window.addEventListener('mouseup', () => (isDraggingSplit = false));
window.addEventListener('touchend', () => (isDraggingSplit = false));

window.addEventListener('mousemove', (e) => {
  if (!isDraggingSplit) return;
  updateSplitFromClientX(e.clientX);
});
window.addEventListener('touchmove', (e) => {
  if (!isDraggingSplit || !e.touches.length) return;
  updateSplitFromClientX(e.touches[0].clientX);
}, { passive: false });

compareToggle.addEventListener('change', () => {
  splitLine.classList.toggle('hidden', !compareToggle.checked || !isLoaded);
  renderOnce();
});

// Sliders & Presets
const sliderIds = ['sharpen', 'contrast', 'brightness', 'saturation', 'denoise'];
sliderIds.forEach((id) => {
  const el = document.getElementById(id);
  const label = document.getElementById(`${id}Val`);
  el.addEventListener('input', () => {
    settings[id] = Number(el.value);
    label.textContent = `${el.value}%`;
    renderOnce();
  });
});

document.querySelectorAll('.preset-card').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.preset-card').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const p = presets[btn.dataset.preset];
    sliderIds.forEach((id) => {
      settings[id] = p[id];
      document.getElementById(id).value = p[id];
      document.getElementById(`${id}Val`).textContent = `${p[id]}%`;
    });
    renderOnce();
  });
});

document.getElementById('resetSlidersBtn').addEventListener('click', () => {
  document.querySelector('[data-preset="default"]').click();
});

document.getElementById('aspectRatio').addEventListener('change', (e) => {
  settings.aspectRatio = e.target.value;
  updateCanvasDimensions();
});

document.getElementById('rotateBtn').addEventListener('click', () => {
  rotation = (rotation + 90) % 360;
  updateCanvasDimensions();
});

document.getElementById('flipBtn').addEventListener('click', () => {
  flipH = !flipH;
  renderOnce();
});

document.getElementById('speedSlider').addEventListener('input', (e) => {
  settings.speed = Number(e.target.value);
  video.playbackRate = settings.speed;
  document.getElementById('speedVal').textContent = `${settings.speed.toFixed(1)}x`;
});

document.getElementById('watermarkText').addEventListener('input', (e) => {
  settings.watermark = e.target.value;
  renderOnce();
});

// ==========================================
// Khmer Speech-to-Text (Auto Caption)
// ==========================================
const micCaptionBtn = document.getElementById('micCaptionBtn');
const testCaptionBtn = document.getElementById('testCaptionBtn');
const clearCaptionBtn = document.getElementById('clearCaptionBtn');
const captionLang = document.getElementById('captionLang');
const captionStatus = document.getElementById('captionStatus');
const liveCaptionBox = document.getElementById('liveCaptionBox');
const captionPositionSelect = document.getElementById('captionPosition');
const captionColorSelect = document.getElementById('captionColor');
const captionSizeSlider = document.getElementById('captionSize');
const captionSizeVal = document.getElementById('captionSizeVal');

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let isListening = false;
let finalTranscript = '';

function setCaptionStatus(msg) {
  if (captionStatus) {
    captionStatus.textContent = `ស្ថានភាព៖ ${msg}`;
  }
}

function getMicLabel() {
  return captionLang.value === 'km-KH' ? '⏹ ឈប់និយាយ' : '⏹ Stop';
}

function getIdleMicLabel() {
  return captionLang.value === 'km-KH' ? '🎙️ និយាយខ្មែរ' : '🎙️ Speak';
}

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = captionLang.value;

  recognition.onstart = () => {
    isListening = true;
    micCaptionBtn.textContent = getMicLabel();
    micCaptionBtn.classList.add('btn-recording');
    setCaptionStatus('កំពុងស្តាប់សំឡេង... សូមនិយាយច្បាស់ៗ');
  };

  recognition.onresult = (event) => {
    let interimTranscript = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const transcript = event.results[i][0].transcript;
      if (event.results[i].isFinal) {
        finalTranscript += transcript + ' ';
      } else {
        interimTranscript += transcript;
      }
    }

    const combined = (finalTranscript + interimTranscript).trim();
    const displayChunk = combined.length > 95 ? '...' + combined.slice(-95) : combined;
    liveCaptionBox.value = displayChunk;
    settings.captionText = displayChunk;
    setCaptionStatus('កំពុងចាប់អក្សរបាន...');
    renderOnce();
  };

  recognition.onerror = (e) => {
    if (e.error === 'not-allowed') {
      isListening = false;
      micCaptionBtn.textContent = getIdleMicLabel();
      micCaptionBtn.classList.remove('btn-recording');
      setCaptionStatus('មិនបានអនុញ្ញាតមីក្រូហ្វូន (សូមចុច Allow)');
      alert('សូមអនុញ្ញាតសិទ្ធិប្រើមីក្រូហ្វូន (Allow Microphone) ក្នុង Browser!');
    } else if (e.error === 'language-not-supported' || e.error === 'no-speech') {
      setCaptionStatus(`មិនទទួលបានសំឡេង (${e.error}) - សាកវាយអក្សរក្នុងប្រអប់ខាងក្រោម`);
    } else {
      setCaptionStatus(`បញ្ហា៖ ${e.error}`);
    }
  };

  recognition.onend = () => {
    if (isListening) {
      try {
        recognition.start();
      } catch (err) {
        isListening = false;
        micCaptionBtn.textContent = getIdleMicLabel();
        micCaptionBtn.classList.remove('btn-recording');
      }
    } else {
      micCaptionBtn.textContent = getIdleMicLabel();
      micCaptionBtn.classList.remove('btn-recording');
      setCaptionStatus('បានផ្អាកការស្តាប់');
    }
  };
} else {
  micCaptionBtn.disabled = true;
  setCaptionStatus('Browser នេះមិនគាំទ្រ Speech Recognition ទេ (វាយអក្សរផ្ទាល់បាន)');
}

captionLang.addEventListener('change', () => {
  if (recognition) {
    recognition.lang = captionLang.value;
    if (isListening) {
      isListening = false;
      try { recognition.stop(); } catch (err) {}
    }
    micCaptionBtn.textContent = getIdleMicLabel();
    setCaptionStatus(`បានប្តូរភាសាទៅ ${captionLang.value}`);
  }
});

micCaptionBtn.addEventListener('click', () => {
  if (!recognition) return;
  if (!isListening) {
    try {
      recognition.lang = captionLang.value;
      finalTranscript = liveCaptionBox.value ? liveCaptionBox.value + ' ' : '';
      recognition.start();
    } catch (err) {
      setCaptionStatus('មិនអាចបើកមីក្រូហ្វូនបាន');
    }
  } else {
    isListening = false;
    try { recognition.stop(); } catch (err) {}
  }
});

if (testCaptionBtn) {
  testCaptionBtn.addEventListener('click', () => {
    const sample = 'សួស្តី! នេះជាអក្សរខ្មែរសាកល្បងលើវីដេអូ';
    finalTranscript = sample;
    liveCaptionBox.value = sample;
    settings.captionText = sample;
    setCaptionStatus('បានបង្ហាញអក្សរខ្មែរសាកល្បង');
    renderOnce();
  });
}

clearCaptionBtn.addEventListener('click', () => {
  finalTranscript = '';
  liveCaptionBox.value = '';
  settings.captionText = '';
  setCaptionStatus('បានលុបអក្សរ');
  renderOnce();
});

liveCaptionBox.addEventListener('input', (e) => {
  settings.captionText = e.target.value;
  finalTranscript = e.target.value;
  renderOnce();
});

if (captionPositionSelect) {
  captionPositionSelect.addEventListener('change', (e) => {
    settings.captionPosition = e.target.value;
    renderOnce();
  });
}

if (captionColorSelect) {
  captionColorSelect.addEventListener('change', (e) => {
    settings.captionColor = e.target.value;
    renderOnce();
  });
}

captionSizeSlider.addEventListener('input', (e) => {
  settings.captionSize = Number(e.target.value);
  captionSizeVal.textContent = `${e.target.value}px`;
  renderOnce();
});

// ==========================================
// Sing-Along Timed Lyrics & Click-to-Listen
// ==========================================
const lyricsInput = document.getElementById('lyricsInput');
const lyricsListEl = document.getElementById('lyricsList');
const stampTimeBtn = document.getElementById('stampTimeBtn');
const loadSampleLyricsBtn = document.getElementById('loadSampleLyricsBtn');
const clearLyricsBtn = document.getElementById('clearLyricsBtn');

let parsedLyrics = [];
let activeLyricIndex = -1;

function parseLyricsText(rawText) {
  const lines = rawText.split('\n');
  const items = [];

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    const match = trimmed.match(/^\[?(\d{1,2}):(\d{2})(?:\.\d+)?\]?\s*(.*)$/);
    if (match) {
      const mins = parseInt(match[1], 10);
      const secs = parseInt(match[2], 10);
      const timeSec = mins * 60 + secs;
      const text = (match[3] || '').trim();
      if (text) {
        items.push({ time: timeSec, text, lineIndex: idx });
      }
    } else {
      items.push({ time: items.length * 4, text: trimmed, lineIndex: idx });
    }
  });

  return items.sort((a, b) => a.time - b.time);
}

function renderLyricsList() {
  if (!lyricsListEl) return;
  lyricsListEl.innerHTML = '';

  parsedLyrics.forEach((item, idx) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `lyric-item${idx === activeLyricIndex ? ' active' : ''}`;

    const badge = document.createElement('span');
    badge.className = 'lyric-time-badge';
    badge.textContent = formatTime(item.time);

    const textSpan = document.createElement('span');
    textSpan.textContent = item.text;

    row.appendChild(badge);
    row.appendChild(textSpan);

    row.addEventListener('click', () => {
      if (!isLoaded) return;
      video.currentTime = item.time;
      activeLyricIndex = idx;
      settings.captionText = item.text;
      if (liveCaptionBox) liveCaptionBox.value = item.text;
      renderLyricsList();
      renderOnce();
      if (video.paused) {
        video.play().catch(() => {});
      }
    });

    lyricsListEl.appendChild(row);
  });
}

function syncLyricsWithVideoTime() {
  if (!parsedLyrics.length) return;
  const current = video.currentTime || 0;
  let foundIdx = -1;

  for (let i = 0; i < parsedLyrics.length; i++) {
    if (current >= parsedLyrics[i].time) {
      foundIdx = i;
    } else {
      break;
    }
  }

  if (foundIdx !== activeLyricIndex) {
    activeLyricIndex = foundIdx;
    const activeText = foundIdx >= 0 ? parsedLyrics[foundIdx].text : '';
    settings.captionText = activeText;
    if (liveCaptionBox && document.activeElement !== liveCaptionBox) {
      liveCaptionBox.value = activeText;
    }
    renderLyricsList();
  }
}

if (lyricsInput) {
  lyricsInput.addEventListener('input', (e) => {
    parsedLyrics = parseLyricsText(e.target.value);
    activeLyricIndex = -1;
    renderLyricsList();
    syncLyricsWithVideoTime();
    renderOnce();
  });
}

if (stampTimeBtn && lyricsInput) {
  stampTimeBtn.addEventListener('click', () => {
    const nowSec = Math.max(0, Math.floor(video.currentTime || 0));
    const stamp = `[${formatTime(nowSec)}]`;
    const lines = lyricsInput.value.split('\n');

    const targetIdx = lines.findIndex((l) => l.trim() && !/^\[\d{1,2}:\d{2}\]/.test(l.trim()));
    if (targetIdx !== -1) {
      lines[targetIdx] = `${stamp} ${lines[targetIdx].trim()}`;
    } else {
      lines.push(`${stamp} `);
    }

    lyricsInput.value = lines.join('\n');
    parsedLyrics = parseLyricsText(lyricsInput.value);
    renderLyricsList();
    syncLyricsWithVideoTime();
    renderOnce();
  });
}

if (loadSampleLyricsBtn && lyricsInput) {
  loadSampleLyricsBtn.addEventListener('click', () => {
    lyricsInput.value = [
      '[00:00] ចាប់ផ្តើមច្រៀង ស្ដាប់តាមអក្សរ',
      '[00:04] បទចម្រៀងរំលឹកអនុស្សាវរីយ៍',
      '[00:08] ចុចលើបន្ទាត់ណាមួយ ដើម្បីស្ដាប់ភ្លាម'
    ].join('\n');
    parsedLyrics = parseLyricsText(lyricsInput.value);
    activeLyricIndex = -1;
    renderLyricsList();
    syncLyricsWithVideoTime();
    renderOnce();
  });
}

if (clearLyricsBtn && lyricsInput) {
  clearLyricsBtn.addEventListener('click', () => {
    lyricsInput.value = '';
    parsedLyrics = [];
    activeLyricIndex = -1;
    settings.captionText = '';
    if (liveCaptionBox) liveCaptionBox.value = '';
    renderLyricsList();
    renderOnce();
  });
}

// ==========================================
// One-Tap PWA Install Button in Header
// ==========================================
const installAppBtn = document.getElementById('installAppBtn');
let deferredInstallPrompt = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (installAppBtn) {
    installAppBtn.classList.remove('hidden');
  }
});

if (installAppBtn) {
  installAppBtn.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    if (outcome === 'accepted') {
      installAppBtn.classList.add('hidden');
    }
  });
}

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  if (installAppBtn) {
    installAppBtn.classList.add('hidden');
  }
});

// ==========================================
// Video Export with Selected Resolution & Audio
// ==========================================
function getSupportedMimeType() {
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4'
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
}

function cleanupExport(prevW, prevH, exportRaf) {
  if (activeProgressInterval) {
    clearInterval(activeProgressInterval);
    activeProgressInterval = null;
  }
  if (exportRaf) {
    cancelAnimationFrame(exportRaf);
  }
  if (activeRecorder && activeRecorder.state !== 'inactive') {
    try { activeRecorder.stop(); } catch (err) {}
  }
  activeRecorder = null;
  canvas.width = prevW;
  canvas.height = prevH;
  isExporting = false;
  document.getElementById('exportModal').classList.add('hidden');
  renderOnce();
}

exportBtn.addEventListener('click', async () => {
  if (!isLoaded || isExporting) return;

  isExporting = true;
  stopPlaybackLoop();
  video.pause();

  const modal = document.getElementById('exportModal');
  const progressFill = document.getElementById('exportProgress');
  const exportStatus = document.getElementById('exportStatus');
  progressFill.style.width = '0%';
  exportStatus.textContent = '0% - កំពុងរៀបចំ...';
  modal.classList.remove('hidden');

  const [maxW] = exportRes.value.split('x').map(Number);
  const exportSize = computeTargetSize(video.videoWidth, video.videoHeight, maxW);
  const prevW = canvas.width;
  const prevH = canvas.height;
  canvas.width = exportSize.width;
  canvas.height = exportSize.height;

  const start = Math.max(0, parseFloat(trimStart.value) || 0);
  const end = Math.min(video.duration || 0, parseFloat(trimEnd.value) || video.duration || 0);
  const totalDuration = Math.max(0.2, end - start);

  let exportRaf = null;
  let streamTracks = [];

  try {
    const canvasStream = canvas.captureStream(24);
    streamTracks = [...canvasStream.getVideoTracks()];

    try {
      const audioStream = video.captureStream
        ? video.captureStream()
        : video.mozCaptureStream
        ? video.mozCaptureStream()
        : null;
      if (audioStream) {
        streamTracks.push(...audioStream.getAudioTracks());
      }
    } catch (err) {}

    const outputStream = new MediaStream(streamTracks);
    const mimeType = getSupportedMimeType();
    const bitrate = maxW >= 2560 ? 14_000_000 : maxW >= 1920 ? 9_000_000 : 6_000_000;
    const recorder = new MediaRecorder(
      outputStream,
      mimeType ? { mimeType, videoBitsPerSecond: bitrate } : { videoBitsPerSecond: bitrate }
    );
    activeRecorder = recorder;
    const chunks = [];

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    recorder.onstop = () => {
      streamTracks.forEach((t) => {
        try { t.stop(); } catch (err) {}
      });
      if (chunks.length > 0) {
        const blob = new Blob(chunks, { type: mimeType || 'video/webm' });
        const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Rith_${exportRes.value}_${Date.now()}.${ext}`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }
      cleanupExport(prevW, prevH, exportRaf);
    };

    video.currentTime = start;
    await new Promise((r) => {
      const onSeek = () => {
        video.removeEventListener('seeked', onSeek);
        r();
      };
      video.addEventListener('seeked', onSeek);
      setTimeout(() => {
        video.removeEventListener('seeked', onSeek);
        r();
      }, 1500);
    });

    const drawExportFrame = () => {
      if (!isExporting) return;
      renderOnce();
      exportRaf = requestAnimationFrame(drawExportFrame);
    };

    recorder.start(500);
    await video.play();
    exportRaf = requestAnimationFrame(drawExportFrame);

    activeProgressInterval = setInterval(() => {
      const elapsed = Math.max(0, video.currentTime - start);
      const pct = Math.min(100, Math.round((elapsed / totalDuration) * 100));
      progressFill.style.width = `${pct}%`;
      exportStatus.textContent = `${pct}% - កំពុងរក្សាទុក...`;

      if (video.currentTime >= end - 0.05 || video.ended || !isExporting) {
        clearInterval(activeProgressInterval);
        activeProgressInterval = null;
        if (exportRaf) {
          cancelAnimationFrame(exportRaf);
          exportRaf = null;
        }
        video.pause();
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
      }
    }, 150);
  } catch (err) {
    cleanupExport(prevW, prevH, exportRaf);
    alert('មិនអាច Export វីដេអូបានលើ Browser នេះទេ។ សូមសាក 720p ឬប្តូរ Browser។');
  }
});

// Pause loop when tab goes to background on mobile
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopPlaybackLoop();
  } else if (!video.paused && !isExporting) {
    startLoopIfPlaying();
  }
});