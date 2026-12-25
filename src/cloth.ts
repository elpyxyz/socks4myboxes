// Traffic drawn as knitting: one column of stitches per second or day, the newest on the
// right. Received data grows up from the middle seam, sent data down. Carried over from
// webui/public/cloth.js in the socks4mybox repository.

/** Bytes sent and received. */
export type Traffic = [sent: number, received: number];

const STITCH = 10; // the smallest width of one, in CSS pixels
const ROWS_ABOVE = 11;
const ROWS = 17; // the charts are sized by this, so that stitches stay square

const LINES = [10, 5, 0, -5]; // the rows on the axis, counted from the seam

// Colors of the theme, see theme.css.
const PLAIN = "--color-surface-2";
const ABOVE = "--color-accent";
const BELOW = "--color-accent-hover";

/** The next 1, 2 or 5 times a power of ten, so the scale reads well. */
function roundUp(value: number): number {
  const power = 10 ** Math.floor(Math.log10(value));
  return power * [1, 2, 5, 10].find((step) => step * power >= value * 0.999)!;
}

/** Draw as many seconds of `history` as fit in the frame of the canvas, which hides one
    more on the left. If `moved`, there is a new second, and the cloth glides there instead
    of jumping. */
export function drawMovingCloth(canvas: HTMLCanvasElement, history: Traffic[], moved: boolean) {
  const width = canvas.parentElement!.clientWidth;
  const seconds = Math.max(1, Math.min(history.length - 1, Math.floor(width / STITCH)));
  const stitch = width / seconds;
  canvas.style.width = `${width + stitch}px`;
  canvas.style.marginLeft = `${-stitch}px`;
  const perStitch = drawCloth(canvas, history.slice(-seconds - 1));
  if (moved && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    for (const glide of canvas.getAnimations()) glide.cancel();
    canvas.animate({ translate: [`${stitch}px`, "0px"] }, 1000);
  }
  return { perStitch, seconds };
}

/** Draw each of `visible` as a column; return how many bytes a stitch is. */
export function drawCloth(canvas: HTMLCanvasElement, visible: Traffic[]): number {
  const perRow = visible.map(([sent, received]) =>
    Math.max(received / ROWS_ABOVE, sent / (ROWS - ROWS_ABOVE)),
  );
  const perStitch = roundUp(Math.max(100, ...perRow));
  knit(canvas, visible.length, (column, row) => {
    const [sent, received] = visible[column]!;
    if (row < ROWS_ABOVE)
      return ROWS_ABOVE - row <= Math.ceil(received / perStitch) ? ABOVE : PLAIN;
    return row - ROWS_ABOVE < Math.ceil(sent / perStitch) ? BELOW : PLAIN;
  });
  return perStitch;
}

/** The lines across a cloth: how far down each is, from 0 to 1, and how many bytes it means. */
export const linesOf = (perStitch: number) =>
  LINES.map((row) => ({ at: (ROWS_ABOVE - row) / ROWS, bytes: Math.abs(row) * perStitch }));

/** Fill the canvas with stitches; `yarn` names the color of each. */
function knit(
  canvas: HTMLCanvasElement,
  columns: number,
  yarn: (column: number, row: number) => string,
) {
  const { width, height } = canvas.getBoundingClientRect();
  const ratio = devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const context = canvas.getContext("2d")!;
  const x = canvas.width / columns;
  const y = canvas.height / ROWS;
  const style = getComputedStyle(canvas);
  const color = (name: string) => style.getPropertyValue(name).trim();
  context.fillStyle = color("--color-surface-1");
  context.fillRect(0, 0, canvas.width, canvas.height);

  // One path per yarn: all its stitches are filled together.
  const yarns = new Map([PLAIN, ABOVE, BELOW].map((name) => [name, new Path2D()]));
  for (let column = 0; column < columns; column += 1) {
    for (let row = 0; row < ROWS; row += 1)
      addStitch(yarns.get(yarn(column, row))!, column * x, row * y, x, y);
  }
  for (const [name, path] of yarns) {
    context.fillStyle = color(name);
    context.fill(path);
  }

  for (const row of LINES) {
    context.fillStyle = color(row ? "--color-border" : "--color-text-muted");
    context.fillRect(0, Math.round((ROWS_ABOVE - row) * y), canvas.width, Math.ceil(ratio));
  }
}

/** A knit stitch: two slanted legs that meet at the bottom in a V. */
function addStitch(path: Path2D, left: number, top: number, width: number, height: number) {
  const middle = left + width / 2;
  const thick = height * 0.62;
  const slant = height * 0.42;
  for (const side of [-1, 1]) {
    const outer = middle + side * width * 0.45;
    const inner = middle + side * width * 0.05;
    path.moveTo(outer, top);
    path.lineTo(inner, top + slant);
    path.lineTo(inner, top + slant + thick);
    path.lineTo(outer, top + thick);
    path.closePath();
  }
}
