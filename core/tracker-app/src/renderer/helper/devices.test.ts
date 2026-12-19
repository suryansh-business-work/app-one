import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { photo, place } from './devices.ts';

describe('the camera', () => {
  const stop = vi.fn();
  const getUserMedia = vi.fn();
  const drawImage = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    getUserMedia.mockResolvedValue({ getTracks: () => [{ stop }, { stop }] });
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    Object.defineProperties(HTMLVideoElement.prototype, { srcObject: { configurable: true, writable: true, value: null }, videoWidth: { configurable: true, value: 640 }, videoHeight: { configurable: true, value: 480 } });
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,AAAA');
  });
  afterEach(() => vi.useRealTimers());

  const take = async () => {
    const taken = photo();
    await vi.advanceTimersByTimeAsync(1000);
    return taken;
  };

  it('takes one small picture, never sound, and lets go of it', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as null);
    expect(await take()).toBe('data:image/jpeg;base64,AAAA');
    expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({ video: { width: 640, height: 480 }, audio: false });
    expect(drawImage).toHaveBeenCalledWith(expect.any(HTMLVideoElement), 0, 0, 320, 240);
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it('lets go of it also when nothing can be drawn', async () => {
    expect(await take()).toBeNull();
    expect(stop).toHaveBeenCalledTimes(2);
  });
});

describe('the place', () => {
  it('is what the system says, or nothing', async () => {
    const getCurrentPosition = vi.fn();
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
    getCurrentPosition.mockImplementationOnce((found: (position: unknown) => void) => found({ coords: { latitude: 1, longitude: 2, accuracy: 30, altitude: 9 } }));
    expect(await place()).toEqual({ latitude: 1, longitude: 2, accuracy: 30 });
    getCurrentPosition.mockImplementationOnce((_: unknown, refused: () => void) => refused());
    expect(await place()).toBeNull();
  });
});
