export const CARD_RATIO = 63 / 88;
export const TITLE = { x: 0.055, y: 0.042, w: 0.78, h: 0.075 };
export function cardRect(width: number, height: number) {
  const h = Math.min(height * 0.78, width * 0.78 / CARD_RATIO);
  const w = h * CARD_RATIO;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}
// Inverse of centered object-fit:cover. Both overlay and OCR use this rectangle.
export function sourceCardRect(vw: number, vh: number, width: number, height: number) {
  if ([vw, vh, width, height].some(n => !Number.isFinite(n) || n <= 0)) throw new Error('Fotocamera non ancora pronta.');
  const scale = Math.max(width / vw, height / vh);
  const rect = cardRect(width, height);
  return {
    x: (rect.x + (vw * scale - width) / 2) / scale,
    y: (rect.y + (vh * scale - height) / 2) / scale,
    w: rect.w / scale, h: rect.h / scale,
  };
}
