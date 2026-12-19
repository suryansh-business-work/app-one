const PHOTO_WIDTH = 320;
/** The first frames of most cameras are dark. */
const WARM_UP_MS = 800;
const PLACE_OPTIONS = { enableHighAccuracy: true, maximumAge: 60_000, timeout: 15_000 };

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Opens the camera, takes one small picture and lets go of it at once. No sound is ever asked for. */
export async function photo(): Promise<string | null> {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false });
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    await wait(WARM_UP_MS);
    const canvas = document.createElement('canvas');
    canvas.width = PHOTO_WIDTH;
    canvas.height = Math.round((PHOTO_WIDTH * video.videoHeight) / video.videoWidth);
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    for (const track of stream.getTracks()) track.stop();
  }
}

/** Where the system says this computer is, or null. */
export const place = (): Promise<{ latitude: number; longitude: number; accuracy: number } | null> =>
  new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords: { latitude, longitude, accuracy } }) => resolve({ latitude, longitude, accuracy }),
      () => resolve(null),
      PLACE_OPTIONS,
    );
  });
