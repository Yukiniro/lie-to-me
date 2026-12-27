import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import type { FaceSample } from "./types";

let vision: Promise<FaceLandmarker> | null;
async function loadFace() {
  const set = await FilesetResolver.forVisionTasks(new URL("/wasm", location.href).href);
  return FaceLandmarker.createFromOptions(set, {
    baseOptions: { modelAssetPath: "/face.task" },
    runningMode: "VIDEO",
    numFaces: 1,
    outputFaceBlendshapes: true,
  });
}

export function getLandmarker() {
  vision ??= loadFace().catch((error) => {
    vision = null;
    throw error;
  });
  return vision;
}

export function sampleFace(
  model: FaceLandmarker,
  frame: VideoFrame | HTMLVideoElement,
  ms: number,
): FaceSample {
  const categories = model.detectForVideo(frame, performance.now()).faceBlendshapes[0]?.categories;
  if (!categories) return [ms];
  const scores = Object.fromEntries(
    categories.map(({ categoryName, score }) => [categoryName, score]),
  );
  const pair = (key: string) =>
    Number(((scores[key + "Left"] + scores[key + "Right"]) / 2).toFixed(3));
  return [
    ms,
    pair("eyeBlink"),
    Number(scores.browInnerUp.toFixed(3)),
    pair("mouthSmile"),
    pair("browDown"),
  ];
}
