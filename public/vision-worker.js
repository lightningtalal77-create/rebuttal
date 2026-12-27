// Finds the face, shoulders and hands in each camera frame, off the main thread so the page stays smooth.
// Uses Google's MediaPipe models (Apache-2.0). Frames are read here, on the visitor's device, and dropped.
const VERSION = "1.4.0";
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;
const MODELS = "https://storage.googleapis.com/mediapipe-models";

let face, pose, hands;

async function load() {
  const { FilesetResolver, FaceLandmarker, PoseLandmarker, HandLandmarker } = await import(`${CDN}/vision_bundle.mjs`);
  // MediaPipe expects a fresh factory for every tracker, but a module only runs once. Hand it over each time.
  self.import = async (url) => {
    self.ModuleFactory = (await import(url)).default;
  };
  const files = await FilesetResolver.forVisionTasks(`${CDN}/wasm`, true);

  const plan = [
    [
      FaceLandmarker,
      "face_landmarker/face_landmarker/float16/1/face_landmarker.task",
      { numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true },
    ],
    [PoseLandmarker, "pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task", { numPoses: 1 }],
    [
      HandLandmarker,
      "hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
      { numHands: 2, minHandDetectionConfidence: 0.6, minTrackingConfidence: 0.6 },
    ],
  ];
  // Download together, then set up one at a time, because the trackers share one global while starting.
  const models = plan.map(([, path]) =>
    fetch(`${MODELS}/${path}`).then(async (r) => {
      if (!r.ok) throw new Error(`Model download failed (${r.status})`);
      return new Uint8Array(await r.arrayBuffer());
    }),
  );
  await Promise.all(models);
  const tasks = [];
  for (const [i, [Task, , options]] of plan.entries()) {
    const modelAssetBuffer = await models[i];
    const make = (delegate) =>
      Task.createFromOptions(files, { baseOptions: { modelAssetBuffer, delegate }, runningMode: "VIDEO", ...options });
    tasks.push(await make("GPU").catch(() => make("CPU")));
  }
  [face, pose, hands] = tasks;
}

/** The first look through each tracker is slow, so do it on a blank picture before saying we are ready. */
function warmUp() {
  const blank = new OffscreenCanvas(640, 360);
  blank.getContext("2d").fillRect(0, 0, 640, 360);
  for (const tracker of [face, pose, hands]) tracker.detectForVideo(blank, ++last);
}

let last = -1;
const ready = load().then(warmUp).then(
  () => self.postMessage({ type: "ready" }),
  (e) => self.postMessage({ type: "failed", message: String(e?.message ?? e) }),
);

const point = ({ x, y, z, visibility }) => ({ x, y, z, visibility });

self.onmessage = async ({ data }) => {
  await ready;
  const { bitmap, t } = data;
  try {
    // MediaPipe needs whole milliseconds that always go up.
    const ms = (last = Math.max(last + 1, Math.round(t * 1000)));
    const f = face.detectForVideo(bitmap, ms);
    const p = pose.detectForVideo(bitmap, ms);
    const h = hands.detectForVideo(bitmap, ms);
    const marks = f.faceLandmarks[0];
    let seen = null;
    if (marks && f.facialTransformationMatrixes[0] && f.faceBlendshapes[0]) {
      const xs = marks.map((m) => m.x);
      const ys = marks.map((m) => m.y);
      const [x, y] = [Math.min(...xs), Math.min(...ys)];
      seen = {
        matrix: Array.from(f.facialTransformationMatrixes[0].data),
        blend: Object.fromEntries(f.faceBlendshapes[0].categories.map((c) => [c.categoryName, c.score])),
        box: [x, y, Math.max(...xs) - x, Math.max(...ys) - y],
      };
    }
    self.postMessage({
      type: "frame",
      frame: {
        t,
        aspect: bitmap.width / bitmap.height,
        face: seen,
        pose: p.landmarks[0]?.map(point) ?? null,
        hands: h.landmarks.map((image, i) => ({ image: image.map(point), world: h.worldLandmarks[i].map(point) })),
      },
    });
  } catch (e) {
    self.postMessage({ type: "failed", message: String(e?.message ?? e) });
  } finally {
    bitmap.close();
  }
};
