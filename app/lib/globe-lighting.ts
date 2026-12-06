export const LIGHTING_CANVAS_SIZE = 160;
// Sphere disk occupies 86% of canvas width, leaving a 14% outer ring for gradient limb atmosphere halo
export const SPHERE_DISK_RATIO = 0.86;

const SIZE = LIGHTING_CANVAS_SIZE;
const HALF = SIZE / 2;
const RADIUS = HALF * SPHERE_DISK_RATIO;

// Precomputed per-pixel geometry lookup tables
function buildGeometry() {
  const pixelR = new Float32Array(SIZE * SIZE);
  const pixelNx = new Float32Array(SIZE * SIZE);
  const pixelNy = new Float32Array(SIZE * SIZE);
  const pixelNz = new Float32Array(SIZE * SIZE);

  for (let y = 0; y < SIZE; y += 1) {
    const dy = (y + 0.5 - HALF) / RADIUS;
    for (let x = 0; x < SIZE; x += 1) {
      const dx = (x + 0.5 - HALF) / RADIUS;
      const r2 = dx * dx + dy * dy;
      const idx = y * SIZE + x;
      const r = Math.sqrt(r2);
      pixelR[idx] = r;
      if (r <= 1.0) {
        pixelNx[idx] = dx;
        pixelNy[idx] = -dy; // screen Y goes down, 3D north Y goes up
        pixelNz[idx] = Math.sqrt(Math.max(0, 1.0 - r2));
      } else {
        // Normalized radial direction on the limb for outer atmospheric scattering
        pixelNx[idx] = dx / r;
        pixelNy[idx] = -dy / r;
        pixelNz[idx] = 0;
      }
    }
  }
  return { pixelR, pixelNx, pixelNy, pixelNz };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export class GlobeLightingRenderer {
  private ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  private geometry = buildGeometry();
  private imageData: ImageData;
  private data: Uint8ClampedArray;

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) throw new Error("2D canvas context unavailable for globe lighting");
    this.ctx = ctx;
    this.imageData = ctx.createImageData(SIZE, SIZE);
    this.data = this.imageData.data;
  }

  /**
   * Renders spherical day/night shading from UTC subsolar estimation:
   * - Terminator shaded via surface-normal & light-vector dot product (N · L, cosine of zenith angle)
   * - Gradient twilight band approximation along the terminator
   * - Gradient atmospheric limb glow modulated by local sunlight
   *
   * @param lx Right-pointing component of unit vector toward Sun in camera space
   * @param ly Up-pointing (north) component of unit vector toward Sun in camera space
   * @param lz Out-of-screen (toward viewer) component of unit vector toward Sun in camera space
   * @param dayNightOn Whether UTC solar day/night shading is active
   */
  render(lx: number, ly: number, lz: number, dayNightOn: boolean): void {
    const out = this.data;
    const { pixelR, pixelNx, pixelNy, pixelNz } = this.geometry;

    // Normalize light vector; when day/night is off, illuminate gently from viewer front-left
    let sunX = lx;
    let sunY = ly;
    let sunZ = lz;
    if (!dayNightOn) {
      sunX = -0.28;
      sunY = 0.25;
      sunZ = 0.926;
    } else {
      const len = Math.hypot(sunX, sunY, sunZ) || 1;
      sunX /= len;
      sunY /= len;
      sunZ /= len;
    }

    for (let i = 0; i < SIZE * SIZE; i += 1) {
      const r = pixelR[i];
      const o = i * 4;

      if (r <= 1.0) {
        const nx = pixelNx[i];
        const ny = pixelNy[i];
        const nz = pixelNz[i];

        // Exact 3D cosine of solar zenith angle on the sphere
        const ndl = nx * sunX + ny * sunY + nz * sunZ;

        // Fresnel limb factor (0 at center, 1 at horizon edge)
        const fresnel = Math.pow(1.0 - nz, 3.0);

        if (!dayNightOn) {
          // Subtle scientific spherical shading + soft atmospheric blue rim
          const limbShade = Math.pow(1.0 - nz, 2.2) * 0.28;
          const rimBlue = fresnel * 0.42;
          const totalA = clamp01(limbShade + rimBlue);
          if (totalA < 0.004) {
            out[o + 3] = 0;
          } else {
            const wRim = rimBlue / totalA;
            const wDark = limbShade / totalA;
            out[o] = Math.round(125 * wRim + 4 * wDark);
            out[o + 1] = Math.round(196 * wRim + 14 * wDark);
            out[o + 2] = Math.round(248 * wRim + 28 * wDark);
            out[o + 3] = Math.round(totalA * 255);
          }
          continue;
        }

        // Day/night spherical shadow curve (starts gently before geometric sunset, deepens smoothly into astronomical night)
        // ndl = +0.16 -> 0 (full day), ndl = 0.0 -> ~0.35 (sunset/sunrise), ndl = -0.22 -> 0.86 (deep night)
        const nightFactor = 1.0 - smoothstep(-0.22, 0.14, ndl);
        const nightAlpha = nightFactor * 0.86;

        // Subtle atmospheric scattering twilight glow right along the terminator (-0.08 .. +0.08)
        const twilightPeak = Math.exp(-Math.pow((ndl + 0.015) / 0.068, 2));
        const warmTwilight = twilightPeak * 0.13;

        // Atmospheric blue limb scattering — strictly modulated by local sunlight so the dark side vanishes into space
        const sunlitLimb = smoothstep(-0.14, 0.35, ndl);
        const rimAlpha = fresnel * sunlitLimb * 0.56;

        // Subtle specular daylight atmosphere veil near subsolar horizon
        const dayVeil = smoothstep(0.45, 1.0, ndl) * 0.05;

        // Anti-aliased soft edge at r = 0.985..1.000
        const diskMask = 1.0 - smoothstep(0.985, 1.0, r);

        // Composite twilight + rim + night cleanly
        let cr = 2;
        let cg = 8;
        let cb = 19;
        let ca = nightAlpha;

        // Blend subtle warm amber/rose atmospheric scatter into the twilight zone
        if (warmTwilight > 0.002) {
          const wt = warmTwilight;
          const na = ca + wt * (1 - ca);
          if (na > 0) {
            cr = (218 * wt + cr * ca * (1 - wt)) / na;
            cg = (118 * wt + cg * ca * (1 - wt)) / na;
            cb = (62 * wt + cb * ca * (1 - wt)) / na;
            ca = na;
          }
        }

        // Blend gradient sky-blue limb rim on top
        if (rimAlpha > 0.002) {
          const ra = rimAlpha;
          const na = ca + ra * (1 - ca);
          if (na > 0) {
            cr = (128 * ra + cr * ca * (1 - ra)) / na;
            cg = (202 * ra + cg * ca * (1 - ra)) / na;
            cb = (255 * ra + cb * ca * (1 - ra)) / na;
            ca = na;
          }
        }

        // Subtle sunlit atmospheric haze
        if (dayVeil > 0.002) {
          const da = dayVeil;
          const na = ca + da * (1 - ca);
          if (na > 0) {
            cr = (210 * da + cr * ca * (1 - da)) / na;
            cg = (236 * da + cg * ca * (1 - da)) / na;
            cb = (255 * da + cb * ca * (1 - da)) / na;
            ca = na;
          }
        }

        // Also blend thin outer rim glow right at the transition edge (0.985..1.0)
        const edgeOuter = (1.0 - diskMask) * sunlitLimb * 0.42;
        if (edgeOuter > 0.002) {
          const finalA = clamp01(ca * diskMask + edgeOuter);
          const wIn = (ca * diskMask) / finalA;
          const wOut = edgeOuter / finalA;
          out[o] = Math.round(cr * wIn + 92 * wOut);
          out[o + 1] = Math.round(cg * wIn + 174 * wOut);
          out[o + 2] = Math.round(cb * wIn + 245 * wOut);
          out[o + 3] = Math.round(finalA * 255);
        } else {
          out[o] = Math.round(cr);
          out[o + 1] = Math.round(cg);
          out[o + 2] = Math.round(cb);
          out[o + 3] = Math.round(clamp01(ca) * 255);
        }
      } else if (r < 1.15) {
        // Outer gradient atmospheric halo extending beyond the sphere edge on the sun-facing limb
        const nx = pixelNx[i];
        const ny = pixelNy[i];
        const ndlLimb = nx * sunX + ny * sunY;
        const sunlitHalo = dayNightOn ? smoothstep(-0.18, 0.45, ndlLimb) : 0.72;
        if (sunlitHalo <= 0.005) {
          out[o + 3] = 0;
        } else {
          const dist = (r - 1.0) / 0.15; // 0 at surface -> 1 at outer halo edge
          const falloff = Math.pow(1.0 - dist, 2.8);
          const alpha = falloff * sunlitHalo * 0.48;
          out[o] = 84;
          out[o + 1] = 166;
          out[o + 2] = 242;
          out[o + 3] = Math.round(clamp01(alpha) * 255);
        }
      } else {
        out[o + 3] = 0;
      }
    }

    this.ctx.putImageData(this.imageData, 0, 0);
  }
}
