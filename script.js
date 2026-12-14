const video = document.getElementById('sourceVideo');
const canvas = document.getElementById('previewCanvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });

// UI Elements
const videoInput = document.getElementById('videoInput');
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

const settings = {
  sharpen: 0,
  contrast: 100,
  brightness: 100,
  saturation: 100,
  denoise: 0,
  speed: 1.0,
  aspectRatio: 'original',
  watermark: '',
  captionText: '',
  captionSize: 28
};

const presets = {
  default: { sharpen: 0, contrast: 100, brightness: 100, saturation: 100, denoise: 0 },
  '4k':    { sharpen: 65, contrast: 115, brightness: 103, saturation: 112, denoise: 15 },
  vivid:   { sharpen: 35, contrast: 118, brightness: 105, saturation: 138, denoise: 10 },
  cinema:  { sharpen: 45, contrast: 126, brightness: 96, saturation: 92, denoise: 20 },
  anime:   { sharpen: 80, contrast: 120, brightness: 104, saturation: 130, denoise: 25 }
};

function formatTime(sec) {
  if (!isFinite(sec)) return '00:00';
  const m = Math.floor(sec / 60).toString().padStart(2, '0');
  const s = Math.floor(sec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function loadVideoFile(file) {
  if (!file || !file.type.startsWith('video/')) return;
  const url = URL.createObjectURL(file);
  video.src = url;
  video.load();
}

videoInput.addEventListener('change', (e) => loadVideoFile(e.target.files[0]));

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

  const dur = video.duration;
  seekSlider.max = dur;
  trimStart.max = dur;
  trimEnd.max = dur;
  trimStart.value = 0;
  trimEnd.value = dur;
  trimStartVal.textContent = '0.0s';
  trimEndVal.textContent = `${dur.toFixed(1)}s`;

  updateCanvasDimensions();
  video.currentTime = 0;
});

function updateCanvasDimensions() {
  if (!isLoaded) return;
  const isRotated = rotation % 180 !== 0;
  let baseW = isRotated ? video.videoHeight : video.videoWidth;
  let baseH = isRotated ? video.videoWidth : video.videoHeight;

  if (settings.aspectRatio !== 'original') {
    const [rw, rh] = settings.aspectRatio.split(':').map(Number);
    const targetRatio = rw / rh;
    if (baseW / baseH > targetRatio) {
      baseW = Math.round(baseH * targetRatio);
    } else {
      baseH = Math.round(baseW / targetRatio);
    }
  }

  canvas.width = baseW;
  canvas.height = baseH;
}

function applySharpen(imageData, amount) {
  if (amount <= 0) return imageData;
  const w = imageData.width;
  const h = imageData.height;
  const src = imageData.data;
  const output = new ImageData(w, h);
  const dst = output.data;

  const mix = (amount / 100) * 1.4;
  const center = 1 + 4 * mix;
  const edge = -mix;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const val =
          src[i + c] * center +
          src[i - 4 + c] * edge +
          src[i + 4 + c] * edge +
          src[i - w * 4 + c] * edge +
          src[i + w * 4 + c] * edge;
        dst[i + c] = Math.min(255, Math.max(0, val));
      }
      dst[i + 3] = src[i + 3];
    }
  }
  return output;
}

function renderFrame() {
  if (!isLoaded) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const drawVideoLayer = (withFilters) => {
    ctx.save();
    if (withFilters) {
      const blurPx = (settings.denoise / 100) * 0.7;
      ctx.filter = `contrast(${settings.contrast}%) brightness(${settings.brightness}%) saturate(${settings.saturation}%) blur(${blurPx}px)`;
    } else {
      ctx.filter = 'none';
    }

    ctx.translate(w / 2, h / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(flipH ? -1 : 1, 1);

    const vw = video.videoWidth;
    const vh = video.videoHeight;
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
    const sharpened = applySharpen(frameData, settings.sharpen);
    ctx.putImageData(sharpened, 0, 0);
  }

  // Watermark
  if (settings.watermark.trim() !== '') {
    ctx.save();
    ctx.font = `bold ${Math.max(18, Math.round(h * 0.04))}px 'Khmer OS Battambang', sans-serif`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = 6;
    ctx.fillText(settings.watermark, 20, h - 20);
    ctx.restore();
  }

  // Auto-Caption Subtitle
  if (settings.captionText.trim() !== '') {
    ctx.save();
    const fontSize = Math.round((settings.captionSize / 720) * h);
    ctx.font = `bold ${Math.max(16, fontSize)}px 'Khmer OS Battambang', 'Segoe UI', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';

    const lines = settings.captionText.trim().split('\n');
    const lineHeight = fontSize * 1.35;
    const startY = h - Math.round(h * 0.08) - (lines.length - 1) * lineHeight;

    lines.forEach((line, idx) => {
      const y = startY + idx * lineHeight;
      const textWidth = ctx.measureText(line).width;
      const padX = 16;
      const padY = 8;

      ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
      ctx.beginPath();
      ctx.roundRect(w / 2 - textWidth / 2 - padX, y - fontSize - padY / 2, textWidth + padX * 2, fontSize + padY * 1.5, 8);
      ctx.fill();

      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 3;
      ctx.strokeText(line, w / 2, y);
      ctx.fillStyle = '#ffffff';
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
    const start = parseFloat(trimStart.value);
    const end = parseFloat(trimEnd.value);
    if (!video.paused && video.currentTime >= end) {
      video.currentTime = start;
    }
    seekSlider.value = video.currentTime;
    timeDisplay.textContent = `${formatTime(video.currentTime)} / ${formatTime(video.duration)}`;
  }

  requestAnimationFrame(renderFrame);
}

video.addEventListener('play', () => {
  playPauseBtn.textContent = '⏸';
  requestAnimationFrame(renderFrame);
});

video.addEventListener('pause', () => {
  playPauseBtn.textContent = '▶';
  renderFrame();
});

video.addEventListener('seeked', renderFrame);

playPauseBtn.addEventListener('click', () => {
  if (video.paused) {
    if (video.currentTime >= parseFloat(trimEnd.value)) {
      video.currentTime = parseFloat(trimStart.value);
    }
    video.play();
  } else {
    video.pause();
  }
});

seekSlider.addEventListener('input', () => {
  video.currentTime = parseFloat(seekSlider.value);
});

trimStart.addEventListener('input', () => {
  if (parseFloat(trimStart.value) >= parseFloat(trimEnd.value)) {
    trimStart.value = Math.max(0, parseFloat(trimEnd.value) - 0.5);
  }
  trimStartVal.textContent = `${parseFloat(trimStart.value).toFixed(1)}s`;
  video.currentTime = parseFloat(trimStart.value);
});

trimEnd.addEventListener('input', () => {
  if (parseFloat(trimEnd.value) <= parseFloat(trimStart.value)) {
    trimEnd.value = Math.min(video.duration, parseFloat(trimStart.value) + 0.5);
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
  renderFrame();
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
  renderFrame();
});

// Sliders & Presets
const sliderIds = ['sharpen', 'contrast', 'brightness', 'saturation', 'denoise'];
sliderIds.forEach((id) => {
  const el = document.getElementById(id);
  const label = document.getElementById(`${id}Val`);
  el.addEventListener('input', () => {
    settings[id] = Number(el.value);
    label.textContent = `${el.value}%`;
    renderFrame();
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
    renderFrame();
  });
});

document.getElementById('resetSlidersBtn').addEventListener('click', () => {
  document.querySelector('[data-preset="default"]').click();
});

document.getElementById('aspectRatio').addEventListener('change', (e) => {
  settings.aspectRatio = e.target.value;
  updateCanvasDimensions();
  renderFrame();
});

document.getElementById('rotateBtn').addEventListener('click', () => {
  rotation = (rotation + 90) % 360;
  updateCanvasDimensions();
  renderFrame();
});

document.getElementById('flipBtn').addEventListener('click', () => {
  flipH = !flipH;
  renderFrame();
});

document.getElementById('speedSlider').addEventListener('input', (e) => {
  settings.speed = Number(e.target.value);
  video.playbackRate = settings.speed;
  document.getElementById('speedVal').textContent = `${settings.speed.toFixed(1)}x`;
});

document.getElementById('watermarkText').addEventListener('input', (e) => {
  settings.watermark = e.target.value;
  renderFrame();
});

// Speech-to-Text (Auto Caption)
const micCaptionBtn = document.getElementById('micCaptionBtn');
const clearCaptionBtn = document.getElementById('clearCaptionBtn');
const captionLang = document.getElementById('captionLang');
const liveCaptionBox = document.getElementById('liveCaptionBox');
const captionSizeSlider = document.getElementById('captionSize');
const captionSizeVal = document.getElementById('captionSizeVal');

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let isListening = false;
let finalTranscript = '';

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.continuous = true;
  recognition.interimResults = true;

  recognition.onstart = () => {
    isListening = true;
    micCaptionBtn.textContent = '⏹ ឈប់';
    micCaptionBtn.classList.add('btn-recording');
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
    const displayChunk = combined.length > 90 ? '...' + combined.slice(-90) : combined;
    liveCaptionBox.value = displayChunk;
    settings.captionText = displayChunk;
    renderFrame();
  };

  recognition.onerror = (e) => {
    if (e.error === 'not-allowed') {
      alert('សូមអនុញ្ញាតសិទ្ធិប្រើមីក្រូហ្វូន (Allow Microphone) ក្នុង Browser!');
    }
  };

  recognition.onend = () => {
    if (isListening) {
      try { recognition.start(); } catch (err) {}
    } else {
      micCaptionBtn.textContent = '🎙️ បើកនិយាយ';
      micCaptionBtn.classList.remove('btn-recording');
    }
  };
} else {
  micCaptionBtn.disabled = true;
}

micCaptionBtn.addEventListener('click', () => {
  if (!recognition) return;
  if (!isListening) {
    recognition.lang = captionLang.value;
    finalTranscript = liveCaptionBox.value ? liveCaptionBox.value + ' ' : '';
    recognition.start();
  } else {
    isListening = false;
    recognition.stop();
  }
});

clearCaptionBtn.addEventListener('click', () => {
  finalTranscript = '';
  liveCaptionBox.value = '';
  settings.captionText = '';
  renderFrame();
});

liveCaptionBox.addEventListener('input', (e) => {
  settings.captionText = e.target.value;
  finalTranscript = e.target.value;
  renderFrame();
});

captionSizeSlider.addEventListener('input', (e) => {
  settings.captionSize = Number(e.target.value);
  captionSizeVal.textContent = `${e.target.value}px`;
  renderFrame();
});

// Video Export with Audio
function getSupportedMimeType() {
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4'
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
}

exportBtn.addEventListener('click', async () => {
  if (!isLoaded || isExporting) return;

  isExporting = true;
  video.pause();

  const modal = document.getElementById('exportModal');
  const progressFill = document.getElementById('exportProgress');
  const exportStatus = document.getElementById('exportStatus');
  modal.classList.remove('hidden');

  const start = parseFloat(trimStart.value);
  const end = parseFloat(trimEnd.value);
  const totalDuration = Math.max(0.1, end - start);

  const canvasStream = canvas.captureStream(30);
  const combinedTracks = [...canvasStream.getVideoTracks()];

  try {
    const audioStream = video.captureStream ? video.captureStream() : video.mozCaptureStream();
    if (audioStream) {
      combinedTracks.push(...audioStream.getAudioTracks());
    }
  } catch (err) {}

  const outputStream = new MediaStream(combinedTracks);
  const mimeType = getSupportedMimeType();
  const recorderOptions = mimeType
    ? { mimeType, videoBitsPerSecond: 14_000_000 }
    : { videoBitsPerSecond: 14_000_000 };

  const recorder = new MediaRecorder(outputStream, recorderOptions);
  const chunks = [];

  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  recorder.onstop = () => {
    const blob = new Blob(chunks, { type: mimeType || 'video/webm' });
    const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ClarityCut_Mobile_${Date.now()}.${ext}`;
    a.click();

    isExporting = false;
    modal.classList.add('hidden');
    renderFrame();
  };

  video.currentTime = start;
  await new Promise((r) => (video.onseeked = r));

  recorder.start();
  video.play();

  const trackProgress = setInterval(() => {
    const pct = Math.min(100, Math.round(((video.currentTime - start) / totalDuration) * 100));
    progressFill.style.width = `${pct}%`;
    exportStatus.textContent = `${pct}% - កំពុងរក្សាទុក...`;

    if (video.currentTime >= end || video.ended) {
      clearInterval(trackProgress);
      video.pause();
      recorder.stop();
    }
  }, 150);
});