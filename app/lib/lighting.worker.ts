import { GlobeLightingRenderer } from "./globe-lighting";
import type { LightingFrame } from "./lighting-surface";

let renderer: GlobeLightingRenderer;

self.onmessage = (event: MessageEvent<OffscreenCanvas | LightingFrame>) => {
  if (event.data instanceof OffscreenCanvas) {
    renderer = new GlobeLightingRenderer(event.data);
    return;
  }
  renderer.render(...event.data);
  self.postMessage(null);
};
