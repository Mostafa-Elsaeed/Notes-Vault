export type Point = [x: number, y: number];

/** Points closer together than this on the screen add size to the file, but nothing to see. */
const MIN_STEP = 0.8;

const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits;

/** One line while it is being drawn, in the shape of Excalidraw's "freedraw" element. */
export class Stroke {
  readonly points: Point[] = [[0, 0]];
  readonly pressures: number[] = [];

  /** @param simulatePressure For fingers and mice, which have none: the speed decides about the width. */
  constructor(
    readonly x: number,
    readonly y: number,
    pressure: number,
    readonly strokeColor: string,
    readonly strokeWidth: number,
    readonly opacity: number,
    readonly simulatePressure: boolean,
  ) {
    if (!simulatePressure) this.pressures.push(round(pressure, 2));
  }

  /** Takes a position on the board; false when it is too close to the last one. */
  add(x: number, y: number, pressure: number, zoom: number) {
    const [lastX, lastY] = this.points[this.points.length - 1];
    const dx = x - this.x;
    const dy = y - this.y;
    if (Math.hypot(dx - lastX, dy - lastY) * zoom < MIN_STEP) return false;
    this.points.push([round(dx, 2), round(dy, 2)]);
    if (!this.simulatePressure) this.pressures.push(round(pressure, 2));
    return true;
  }

  /** What Excalidraw's own functions need to complete the element. */
  toElement(id: string) {
    // A dot: Excalidraw does not draw a line of one point.
    const points: Point[] = this.points.length > 1 ? this.points : [[0, 0], [0.0001, 0.0001]];
    const pressures = this.simulatePressure ? [] : points.map((_, i) => this.pressures[i] ?? this.pressures[0]);
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    return {
      type: "freedraw" as const,
      id,
      x: this.x,
      y: this.y,
      width: spread(xs),
      height: spread(ys),
      strokeColor: this.strokeColor,
      backgroundColor: "transparent",
      fillStyle: "solid" as const,
      strokeWidth: this.strokeWidth,
      opacity: this.opacity,
      points,
      pressures,
      simulatePressure: this.simulatePressure,
      lastCommittedPoint: points[points.length - 1],
    };
  }
}

function spread(values: number[]) {
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return max - min;
}

export function isInside([x, y]: Point, polygon: Point[]) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

interface Shape {
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  points?: readonly (readonly number[])[];
}

/** Whether most of a line or shape lies inside the drawn loop. */
export function isCaught(shape: Shape, loop: Point[]) {
  const { x, y, width, height, angle } = shape;
  const local: readonly (readonly number[])[] = shape.points ?? [[0, 0], [width, 0], [width, height], [0, height], [width / 2, height / 2]];
  // Lines can go to the left of, or above, where they start.
  const minX = shape.points ? Math.min(...shape.points.map((p) => p[0])) : 0;
  const minY = shape.points ? Math.min(...shape.points.map((p) => p[1])) : 0;
  const cx = x + minX + width / 2;
  const cy = y + minY + height / 2;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const caught = local.filter(([px, py]) => {
    const dx = x + px - cx;
    const dy = y + py - cy;
    return isInside([cx + dx * cos - dy * sin, cy + dx * sin + dy * cos], loop);
  }).length;
  return caught >= local.length * 0.6;
}
