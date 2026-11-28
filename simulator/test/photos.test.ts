import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import { generatePhoto } from '../src/photos';

async function jpegDimensions(buf: Buffer) {
  const meta = await sharp(buf).metadata();
  return { width: meta.width!, height: meta.height!, format: meta.format! };
}

describe('generatePhoto', () => {
  it('returns a non-empty Buffer for pothole', async () => {
    const buf = await generatePhoto('pothole');
    expect(buf).toBeInstanceOf(Buffer);
    expect(buf.byteLength).toBeGreaterThan(100);
  });

  it('pothole JPEG has correct dimensions (320×240)', async () => {
    const buf = await generatePhoto('pothole');
    const { width, height, format } = await jpegDimensions(buf);
    expect(format).toBe('jpeg');
    expect(width).toBe(320);
    expect(height).toBe(240);
  });

  it('speed_bump and manhole produce distinct buffers from pothole', async () => {
    const pothole = await generatePhoto('pothole');
    const speedBump = await generatePhoto('speed_bump');
    const manhole = await generatePhoto('manhole');
    expect(pothole.toString('hex')).not.toBe(speedBump.toString('hex'));
    expect(pothole.toString('hex')).not.toBe(manhole.toString('hex'));
    expect(speedBump.toString('hex')).not.toBe(manhole.toString('hex'));
  });

  it('all three types are valid JPEGs under 2 MB', async () => {
    for (const type of ['pothole', 'speed_bump', 'manhole'] as const) {
      const buf = await generatePhoto(type);
      expect(buf.byteLength).toBeLessThan(2 * 1024 * 1024);
      const { format } = await jpegDimensions(buf);
      expect(format).toBe('jpeg');
    }
  });
});
