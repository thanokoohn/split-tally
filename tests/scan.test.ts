import { describe, it, expect, vi, beforeEach } from 'vitest';
import { hasBarcodeDetector, scanFromImage } from '../src/scan';
import jsQR from 'jsqr';

// Mock jsQR
vi.mock('jsqr');

describe('scan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('hasBarcodeDetector', () => {
    it('should return false in Node.js environment', () => {
      expect(hasBarcodeDetector()).toBe(false);
    });
  });

  describe('scanFromImage', () => {
    it('should scan QR code from image file', async () => {
      // Mock Image
      const mockImage = {
        onload: null as any,
        onerror: null as any,
        width: 200,
        height: 200,
        src: '',
      };
      
      global.Image = vi.fn(() => mockImage) as any;
      
      // Mock canvas
      const mockImageData = {
        data: new Uint8ClampedArray(200 * 200 * 4),
        width: 200,
        height: 200,
      };
      
      const mockCanvas = {
        width: 0,
        height: 0,
        getContext: vi.fn(() => ({
          drawImage: vi.fn(),
          getImageData: vi.fn(() => mockImageData),
        })),
      };
      
      global.document = {
        createElement: vi.fn(() => mockCanvas),
      } as any;
      
      global.URL = {
        createObjectURL: vi.fn(() => 'blob:mock'),
      } as any;
      
      // Mock jsQR to return a valid code
      (jsQR as any).mockReturnValue({
        data: 'test-qr-data',
      });
      
      const mockFile = new File([''], 'test.png', { type: 'image/png' });
      
      const promise = scanFromImage(mockFile);
      
      // Trigger image load
      mockImage.onload();
      
      const result = await promise;
      
      expect(result.data).toBe('test-qr-data');
      expect(jsQR).toHaveBeenCalledWith(
        mockImageData.data,
        mockImageData.width,
        mockImageData.height
      );
    });

    it('should reject if no QR code found', async () => {
      const mockImage = {
        onload: null as any,
        onerror: null as any,
        width: 200,
        height: 200,
        src: '',
      };
      
      global.Image = vi.fn(() => mockImage) as any;
      
      const mockCanvas = {
        width: 0,
        height: 0,
        getContext: vi.fn(() => ({
          drawImage: vi.fn(),
          getImageData: vi.fn(() => ({
            data: new Uint8ClampedArray(200 * 200 * 4),
            width: 200,
            height: 200,
          })),
        })),
      };
      
      global.document = {
        createElement: vi.fn(() => mockCanvas),
      } as any;
      
      global.URL = {
        createObjectURL: vi.fn(() => 'blob:mock'),
      } as any;
      
      // Mock jsQR to return null (no QR code found)
      (jsQR as any).mockReturnValue(null);
      
      const mockFile = new File([''], 'test.png', { type: 'image/png' });
      
      const promise = scanFromImage(mockFile);
      
      // Trigger image load
      mockImage.onload();
      
      await expect(promise).rejects.toThrow('No QR code found in image');
    });

    it('should reject if image fails to load', async () => {
      const mockImage = {
        onload: null as any,
        onerror: null as any,
        src: '',
      };
      
      global.Image = vi.fn(() => mockImage) as any;
      
      global.document = {
        createElement: vi.fn(() => ({
          getContext: vi.fn(() => ({})),
        })),
      } as any;
      
      global.URL = {
        createObjectURL: vi.fn(() => 'blob:mock'),
      } as any;
      
      const mockFile = new File([''], 'test.png', { type: 'image/png' });
      
      const promise = scanFromImage(mockFile);
      
      // Trigger image error
      mockImage.onerror();
      
      await expect(promise).rejects.toThrow('Failed to load image');
    });
  });
});
