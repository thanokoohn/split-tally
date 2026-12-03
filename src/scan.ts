/**
 * Camera scanning for QR codes
 * Uses BarcodeDetector API when available, falls back to jsQR
 */

import jsQR from 'jsqr';

export interface ScanResult {
  data: string;
}

export interface ScanOptions {
  onFrame?: (canvas: HTMLCanvasElement) => void;
  onError?: (error: Error) => void;
}

/**
 * Check if BarcodeDetector API is available
 */
export function hasBarcodeDetector(): boolean {
  return typeof window !== 'undefined' && 'BarcodeDetector' in window;
}

/**
 * Read QR codes from the live video. Dense QRs (a tally half is about 600
 * characters) need two readers: the native BarcodeDetector when it works, and
 * jsQR on the full frame and on an enlarged centre square.
 */
async function scanVideo(
  video: HTMLVideoElement,
  options: ScanOptions,
  isStopped: () => boolean
): Promise<ScanResult> {
  interface Detector {
    detect(image: ImageBitmapSource): Promise<Array<{ rawValue: string }>>;
  }

  let detector: Detector | null = null;
  if (hasBarcodeDetector()) {
    try {
      const Cls = (window as unknown as { BarcodeDetector: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
      detector = new Cls({ formats: ['qr_code'] });
    } catch {
      detector = null;
    }
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx && !detector) {
    throw new Error('Failed to get canvas context');
  }

  const readWithJsQR = (sx: number, sy: number, sw: number, sh: number): string | null => {
    if (!ctx) return null;
    const scale = Math.min(1, 1200 / Math.max(sw, sh));
    canvas.width = Math.round(sw * scale);
    canvas.height = Math.round(sh * scale);
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    options.onFrame?.(canvas);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' });
    return code ? code.data : null;
  };

  return new Promise((resolve) => {
    let frame = 0;
    const scan = async () => {
      if (isStopped()) return;
      let found: string | null = null;
      try {
        if (video.readyState >= 2 && video.videoWidth > 0) {
          if (detector) {
            try {
              const codes = await detector.detect(video);
              if (codes.length > 0) found = codes[0].rawValue;
            } catch {
              detector = null; // listed but unusable on this device
            }
          }
          if (!found) {
            const w = video.videoWidth;
            const h = video.videoHeight;
            if (frame % 2 === 0) {
              found = readWithJsQR(0, 0, w, h);
            } else {
              const side = Math.round(Math.min(w, h) * 0.75);
              found = readWithJsQR(Math.round((w - side) / 2), Math.round((h - side) / 2), side, side);
            }
            frame++;
          }
        }
      } catch (error) {
        options.onError?.(error as Error);
      }
      if (found) {
        resolve({ data: found });
        return;
      }
      requestAnimationFrame(() => void scan());
    };
    void scan();
  });
}

const CAMERA_KEY = 'split-tally-camera';

function savedCamera(): string | null {
  try {
    return localStorage.getItem(CAMERA_KEY);
  } catch {
    return null;
  }
}

function rememberCamera(id: string): void {
  try {
    localStorage.setItem(CAMERA_KEY, id);
  } catch {
    // private mode: the choice just is not remembered
  }
}

async function openCamera(deviceId: string | null): Promise<MediaStream> {
  // High resolution: the default 640x480 is too coarse for dense QRs
  const size = { width: { ideal: 1920 }, height: { ideal: 1080 } };
  if (deviceId) {
    try {
      return await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: deviceId }, ...size }, audio: false });
    } catch {
      // the remembered camera is gone: fall back to any rear camera
    }
  }
  return navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', ...size }, audio: false });
}

async function rearCameras(): Promise<MediaDeviceInfo[]> {
  const all = (await navigator.mediaDevices.enumerateDevices?.()) ?? [];
  return all.filter(d => d.kind === 'videoinput' && /back|rear|environment|후면/i.test(d.label));
}

// Android labels read "camera2 0, facing back"; number 0 is the main lens with autofocus.
function mainCamera(cameras: MediaDeviceInfo[]): MediaDeviceInfo | undefined {
  return cameras.find(c => /camera2? 0\b/i.test(c.label));
}

function tune(stream: MediaStream): void {
  const track = stream.getVideoTracks?.()[0];
  if (!track) return;
  track.applyConstraints?.({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {});
  // Zoom in where supported, so the phone can stay far enough away to focus
  const zoom = (track.getCapabilities?.() as { zoom?: { max: number } } | undefined)?.zoom;
  if (zoom) {
    track.applyConstraints({ advanced: [{ zoom: Math.min(2, zoom.max) } as MediaTrackConstraintSet] }).catch(() => {});
  }
}

/**
 * Start camera stream and scan for QR code
 * @param videoElement Optional video element to use (creates one if not provided)
 * @param options Scan options
 * @returns Promise resolving to scan result and cleanup function
 */
export async function startScanning(
  videoElement?: HTMLVideoElement,
  options: ScanOptions = {}
): Promise<{ result: Promise<ScanResult>; stop: () => void }> {
  const video = videoElement ?? document.createElement('video');
  
  try {
    const saved = savedCamera();
    let stream = await openCamera(saved);
    
    // Labels are readable only after permission: switch to the main lens if the browser chose another
    const cameras = await rearCameras().catch(() => [] as MediaDeviceInfo[]);
    let currentId = stream.getVideoTracks?.()[0]?.getSettings?.().deviceId ?? '';
    const main = mainCamera(cameras);
    if (!saved && main && main.deviceId !== currentId) {
      stream.getTracks().forEach(t => t.stop());
      stream = await openCamera(main.deviceId);
      currentId = main.deviceId;
    }
    
    video.srcObject = stream;
    video.setAttribute('playsinline', 'true'); // Required for iOS
    await video.play();
    tune(stream);
    
    let stopped = false;
    const result = scanVideo(video, options, () => stopped);
    
    const stop = () => {
      stopped = true;
      stream.getTracks().forEach(track => track.stop());
      video.srcObject = null;
      switcher?.remove();
    };
    
    // Let the user step through the rear lenses if the picture stays blurry
    let switcher: HTMLButtonElement | null = null;
    if (cameras.length > 1 && video.parentElement) {
      switcher = document.createElement('button');
      switcher.type = 'button';
      switcher.className = 'btn-secondary';
      switcher.style.margin = '0.5rem';
      switcher.textContent = 'Blurry? Switch camera';
      switcher.addEventListener('click', async () => {
        const index = cameras.findIndex(c => c.deviceId === currentId);
        const next = cameras[(index + 1) % cameras.length];
        switcher!.disabled = true;
        try {
          stream.getTracks().forEach(t => t.stop());
          stream = await openCamera(next.deviceId);
          if (stopped) {
            stream.getTracks().forEach(t => t.stop());
            return;
          }
          currentId = next.deviceId;
          rememberCamera(currentId);
          video.srcObject = stream;
          await video.play();
          tune(stream);
          switcher!.textContent = `Blurry? Switch camera (${cameras.indexOf(next) + 1}/${cameras.length})`;
        } catch (error) {
          options.onError?.(error as Error);
        } finally {
          if (switcher) switcher.disabled = false;
        }
      });
      video.insertAdjacentElement('afterend', switcher);
    }
    
    // Auto-stop when scan completes
    result.then(stop, stop);
    
    return { result, stop };
  } catch (error) {
    if (options.onError) {
      options.onError(error as Error);
    }
    throw error;
  }
}

/**
 * Scan QR code from an image file
 */
export async function scanFromImage(file: File): Promise<ScanResult> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    
    if (!ctx) {
      reject(new Error('Failed to get canvas context'));
      return;
    }
    
    img.onload = async () => {
      if (hasBarcodeDetector()) {
        try {
          const Cls = (window as unknown as { BarcodeDetector: new (o: { formats: string[] }) => { detect(i: ImageBitmapSource): Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
          const codes = await new Cls({ formats: ['qr_code'] }).detect(img);
          if (codes.length > 0) {
            resolve({ data: codes[0].rawValue });
            return;
          }
        } catch {
          // fall through to jsQR
        }
      }
      
      // Camera photos are very large: try a few sizes
      const longest = Math.max(img.width, img.height);
      const scales = [...new Set([1600, 1000, 700].map(t => Math.min(1, t / longest)))];
      for (const scale of scales) {
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height);
        if (code) {
          resolve({ data: code.data });
          return;
        }
      }
      reject(new Error('No QR code found in image'));
    };
    
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = URL.createObjectURL(file);
  });
}
