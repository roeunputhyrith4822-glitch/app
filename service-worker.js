const CACHE_NAME = 'rith-cut-mobile-v9';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './style.css',
  './script.js',
  './manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS_TO_CACHE))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});

// ==========================================
// AI 1: Smart Auto-Enhance (Luma Analyzer)
// ==========================================
const aiAutoEnhanceBtn = document.getElementById('aiAutoEnhanceBtn');
const aiEnhanceStatus = document.getElementById('aiEnhanceStatus');

if (aiAutoEnhanceBtn) {
  aiAutoEnhanceBtn.addEventListener('click', () => {
    if (!isMediaReady()) {
      if (aiEnhanceStatus) aiEnhanceStatus.textContent = 'សូម Import វីដេអូ ឬរូបភាពជាមុនសិន';
      return;
    }

    // Sample pixels from current canvas at small step to keep CPU/RAM super light
    const w = canvas.width;
    const h = canvas.height;
    const sampleData = ctx.getImageData(0, 0, w, h).data;

    let sumLuma = 0;
    let count = 0;
    const step = 16; // sample every 4th pixel across rows/cols

    for (let y = 0; y < h; y += 4) {
      for (let x = 0; x < w; x += step) {
        const idx = (y * w + x) * 4;
        const r = sampleData[idx];
        const g = sampleData[idx + 1];
        const b = sampleData[idx + 2];
        sumLuma += 0.299 * r + 0.587 * g + 0.114 * b;
        count++;
      }
    }

    const avgLuma = count > 0 ? sumLuma / count : 128;

    let targetBrightness = 104;
    let targetContrast = 122;
    let targetSaturation = 122;
    let targetSharpen = 45;

    if (avgLuma < 85) {
      // Dark scene -> boost brightness & gentle contrast
      targetBrightness = 124;
      targetContrast = 126;
      targetSaturation = 125;
      targetSharpen = 40;
    } else if (avgLuma > 175) {
      // Bright scene -> slightly lower brightness, boost contrast
      targetBrightness = 94;
      targetContrast = 125;
      targetSaturation = 118;
      targetSharpen = 45;
    }

    const aiValues = {
      sharpen: targetSharpen,
      contrast: targetContrast,
      brightness: targetBrightness,
      saturation: targetSaturation,
      denoise: 12
    };

    Object.keys(aiValues).forEach((key) => {
      settings[key] = aiValues[key];
      const inputEl = document.getElementById(key);
      const valEl = document.getElementById(`${key}Val`);
      if (inputEl) inputEl.value = aiValues[key];
      if (valEl) valEl.textContent = `${aiValues[key]}%`;
    });

    if (aiEnhanceStatus) {
      aiEnhanceStatus.textContent = `AI បានកែរួច (ពន្លឺមធ្យម ${Math.round(avgLuma)}/255)`;
    }
    renderOnce();
  });
}

// ==========================================
// AI 2: Auto Caption & Hashtag Generator
// ==========================================
const aiPostPlatform = document.getElementById('aiPostPlatform');
const aiGenCaptionBtn = document.getElementById('aiGenCaptionBtn');
const aiCopyCaptionBtn = document.getElementById('aiCopyCaptionBtn');
const aiSocialCaptionBox = document.getElementById('aiSocialCaptionBox');

if (aiGenCaptionBtn && aiSocialCaptionBox) {
  aiGenCaptionBtn.addEventListener('click', () => {
    const platform = aiPostPlatform ? aiPostPlatform.value : 'tiktok';
    const baseText = (settings.captionText || '').trim();
    const watermarkTag = (settings.watermark || 'Rith').trim().replace(/\s+/g, '');

    const introKh = baseText
      ? `${baseText}`
      : 'ស្នាដៃកាត់តថ្មីពី Rith Cut! មើលហើយកុំភ្លេច Comment';

    const hashtags = platform === 'facebook'
      ? `#RithCut #${watermarkTag} #KhmerVideo #Edit #Reels #Facebook`
      : `#RithCut #${watermarkTag} #TikTokKhmer #CapCut #Edit #ForYou`;

    aiSocialCaptionBox.value = `${introKh}\n\n${hashtags}`;
  });
}

if (aiCopyCaptionBtn && aiSocialCaptionBox) {
  aiCopyCaptionBtn.addEventListener('click', async () => {
    const txt = aiSocialCaptionBox.value.trim();
    if (!txt) return;
    try {
      await navigator.clipboard.writeText(txt);
      aiCopyCaptionBtn.textContent = '✅ Copied';
      setTimeout(() => {
        aiCopyCaptionBtn.textContent = '📋 Copy';
      }, 1500);
    } catch (err) {
      aiSocialCaptionBox.select();
      document.execCommand('copy');
    }
  });
}