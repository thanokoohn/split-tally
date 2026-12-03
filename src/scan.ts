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
 * Scan QR code from video stream using BarcodeDetector API
 */
async function scanWithBarcodeDetector(
  video: HTMLVideoElement,
  options: ScanOptions = {}
): Promise<ScanResult> {
  // TypeScript doesn't have BarcodeDetector types yet, but it's standard in modern browsers
  interface BarcodeDetector {
    detect(image: ImageBitmapSource): Promise<Array<{ rawValue: string }>>;
  }
  
  const BarcodeDetectorClass = (window as unknown as { BarcodeDetector: new (options: { formats: string[] }) => BarcodeDetector }).BarcodeDetector;
  const detector = new BarcodeDetectorClass({ formats: ['qr_code'] });
  
  return new Promise((resolve) => {
    let stopped = false;
    
    const scan = async () => {
      if (stopped) return;
      
      try {
        const barcodes = await detector.detect(video);
        if (barcodes.length > 0) {
          stopped = true;
          resolve({ data: barcodes[0].rawValue });
          return;
        }
      } catch (error) {
        if (options.onError) {
          options.onError(error as Error);
        }
      }
      
      requestAnimationFrame(scan);
    };
    
    scan();
  });
}

/**
 * Scan QR code from video stream using jsQR fallback
 */
async function scanWithJsQR(
  video: HTMLVideoElement,
  options: ScanOptions = {}
): Promise<ScanResult> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  
  if (!ctx) {
    throw new Error('Failed to get canvas context');
  }
  
  return new Promise((resolve) => {
    let stopped = false;
    
    const scan = () => {
      if (stopped) return;
      
      if (video.readyState === video.HAVE_ENOUGH_DATA) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        
        if (options.onFrame) {
          options.onFrame(canvas);
        }
        
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'dontInvert',
        });
        
        if (code) {
          stopped = true;
          resolve({ data: code.data });
          return;
        }
      }
      
      requestAnimationFrame(scan);
    };
    
    scan();
  });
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
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' }, // Prefer rear camera on mobile
      audio: false,
    });
    
    video.srcObject = stream;
    video.setAttribute('playsinline', 'true'); // Required for iOS
    await video.play();
    
    const scanMethod = hasBarcodeDetector() 
      ? scanWithBarcodeDetector 
      : scanWithJsQR;
    
    const result = scanMethod(video, options);
    
    const stop = () => {
      stream.getTracks().forEach(track => track.stop());
      video.srcObject = null;
    };
    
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
    
    img.onload = () => {
      canvas.width = img.width;
      canvas.height = img.height;
      ctx.drawImage(img, 0, 0);
      
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(imageData.data, imageData.width, imageData.height);
      
      if (code) {
        resolve({ data: code.data });
      } else {
        reject(new Error('No QR code found in image'));
      }
    };
    
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = URL.createObjectURL(file);
  });
}
