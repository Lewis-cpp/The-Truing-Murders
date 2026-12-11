/** Scene hotspot positions, authored against each backdrop image in image-space
 *  percentages (0-100 of the 1600x900 art). Presentation data only: re-check the
 *  numbers whenever the matching backdrop art is replaced. Scenes without art or
 *  without an entry simply draw no hotspot. */
export interface HotspotPoint {
  x: number
  y: number
}

export interface Size {
  width: number
  height: number
}

const HOTSPOTS: Record<string, Record<string, Record<string, HotspotPoint>>> = {
  case_001: {
    S01: {
      A01: { x: 88, y: 50.5 },
      A02: { x: 63, y: 64 },
      A03: { x: 58, y: 31 },
      A04: { x: 94, y: 27 },
    },
    S02: {
      A05: { x: 60.5, y: 63 },
      A06: { x: 78, y: 59.5 },
    },
    S03: {
      A07: { x: 81, y: 65 },
      A08: { x: 68, y: 46 },
      A09: { x: 71, y: 75 },
    },
    S04: {
      A10: { x: 90, y: 32 },
      A11: { x: 64.5, y: 37 },
      A12: { x: 68.5, y: 74.5 },
    },
  },
}

export function hotspotFor(
  caseId: string | null | undefined,
  sceneId: string,
  actionId: string,
): HotspotPoint | undefined {
  if (!caseId) return undefined
  return HOTSPOTS[caseId]?.[sceneId]?.[actionId]
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Maps an image-space percentage through the image's `object-fit: cover` crop
 *  into container percentages, keeping pins inside a safe margin. Without layout
 *  (SSR, jsdom) the raw image percentage is returned unchanged. */
export function mapHotspot(point: HotspotPoint, image: Size, box: Size): HotspotPoint {
  if (!image.width || !image.height || !box.width || !box.height) return point
  const scale = Math.max(box.width / image.width, box.height / image.height)
  const drawnWidth = image.width * scale
  const drawnHeight = image.height * scale
  const left = ((box.width - drawnWidth) / 2 + (point.x / 100) * drawnWidth) / box.width
  const top = ((box.height - drawnHeight) / 2 + (point.y / 100) * drawnHeight) / box.height
  return { x: clamp(left * 100, 6, 94), y: clamp(top * 100, 8, 92) }
}
