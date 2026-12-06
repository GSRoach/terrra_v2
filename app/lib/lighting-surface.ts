import { GlobeLightingRenderer } from "./globe-lighting";

export type LightingFrame = [number, number, number, boolean];

export function createLightingSurface(host: HTMLElement) {
  function attachCanvas() {
    const canvas = document.createElement("canvas");
    canvas.className = "earth-lighting-canvas";
    host.replaceChildren(canvas);
    return canvas;
  }

  let worker: Worker | undefined;
  let fallback: GlobeLightingRenderer | undefined;
  let latest: LightingFrame | undefined;
  let inFlight: LightingFrame | undefined;
  let disposed = false;

  function startFallback() {
    worker?.terminate();
    worker = undefined;
    if (disposed) return;
    try {
      fallback = new GlobeLightingRenderer(attachCanvas());
      if (latest) fallback.render(...latest);
    } catch {
      // A browser without a 2D context can still display the map.
    }
  }

  function sendLatest() {
    if (worker && latest && !inFlight) {
      inFlight = latest;
      worker.postMessage(latest);
    }
  }

  try {
    const canvas = attachCanvas();
    const surface = canvas.transferControlToOffscreen();
    worker = new Worker(new URL("./lighting.worker.ts", import.meta.url), { type: "module" });
    worker.onerror = startFallback;
    worker.onmessage = () => {
      const painted = inFlight;
      inFlight = undefined;
      if (latest !== painted) sendLatest();
    };
    worker.postMessage(surface, [surface]);
  } catch {
    startFallback();
  }
  return {
    render(...frame: LightingFrame) {
      latest = frame;
      if (fallback) fallback.render(...frame);
      else sendLatest();
    },
    remove() {
      disposed = true;
      worker?.terminate();
      host.replaceChildren();
    },
  };
}
