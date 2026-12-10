// Paints the #f5f5f5 twin of a white photo, in memory. The product pixels stay
// untouched: only the white background connected to the edges is repainted.
// webp.mjs encodes the result straight to *-gray.webp; there is no gray PNG.

import { PNG } from "pngjs";

const WHITE_MIN = 248;

// pngBuffer: the bytes of a *-white.png. Returns the bytes of the painted PNG.
export function paintGray(pngBuffer) {
  const png = PNG.sync.read(pngBuffer);
  const { width: w, height: h, data } = png;
  const bg = new Uint8Array(w * h);
  const stack = [];
  const consider = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const k = y * w + x;
    if (bg[k]) return;
    const i = k * 4;
    if (data[i] >= WHITE_MIN && data[i + 1] >= WHITE_MIN && data[i + 2] >= WHITE_MIN) {
      bg[k] = 1;
      stack.push(x, y);
    }
  };
  for (let x = 0; x < w; x++) { consider(x, 0); consider(x, h - 1); }
  for (let y = 0; y < h; y++) { consider(0, y); consider(w - 1, y); }
  while (stack.length) {
    const y = stack.pop();
    const x = stack.pop();
    consider(x + 1, y); consider(x - 1, y); consider(x, y + 1); consider(x, y - 1);
  }
  for (let k = 0; k < w * h; k++) {
    if (!bg[k]) continue;
    const i = k * 4;
    data[i] = data[i + 1] = data[i + 2] = 245;
  }
  return PNG.sync.write(png);
}
