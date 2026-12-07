/**
 * **figma 조각 합치기 · 원본 그림과 같은가** (2026-11-30) — 픽셀만 본다. 바깥을 모른다.
 *
 * - **합치기** — 조각을 그 노드의 render bounds 자리에 겹친다(figma 는 노드를 render bounds 로 그려 준다).
 *   글자 조각이 있으면 넣은 판 · 뺀 판 두 벌을 만든다(`figmapick.ts`)
 * - **같은가** — 투명한 곳 색은 빼고(알파를 곱해) 화소마다 가장 크게 다른 채널이 48 을 넘는 점을 모은 뒤
 *   **한 겹 깎는다**(3×3 이 다 다른 점만 남김). ENL1M07W1S3 에서 재 보니 figma 와 완성본의 글자는 테두리만 반 화소쯤
 *   달라(fork 크게 다른 점 4%) 평균으로는 못 가르는데, 깎으면 같은 그림 23장이 모두 0점이고
 *   정말 다른 그림(가위 ↔ 우산 바퀴)은 19% 가 남는다. **남은 점이 `SAME_POINTS` 이하면 같다**
 * - 원본이 2x 로 내보낸 그림이면 원본을 반으로 줄여(2×2 평균) 비교한다. 크기가 ±2 안이면 겹치는 곳만 본다
 *
 * Electron 을 import 하지 않는다(services 규칙).
 */

import type { Forge } from './runtime'

/** forge `gen/png.ts` 의 그림 — forge 는 `runtime.ts` 로만 부른다 */
export type Bitmap = NonNullable<ReturnType<Forge['png']['readPng']>>

/** 깎은 뒤 남은 다른 점이 이만큼 이하면 같은 그림이다 — 같은 그림은 0, 다른 그림은 수만 점이었다 */
export const SAME_POINTS = 16
const BIG = 48

export type Placed = { bmp: Bitmap; x: number; y: number }

/** 조각들을 w×h 판에 겹친다(뒤엣것이 위) */
export function compose(w: number, h: number, parts: Placed[]): Bitmap {
  const out = new Float32Array(w * h * 4)
  for (const { bmp, x: ox, y: oy } of parts) {
    for (let y = 0; y < bmp.h; y++) {
      const ty = y + oy
      if (ty < 0 || ty >= h) continue
      for (let x = 0; x < bmp.w; x++) {
        const tx = x + ox
        if (tx < 0 || tx >= w) continue
        const s = (y * bmp.w + x) * 4
        const sa = bmp.data[s + 3] / 255
        if (!sa) continue
        const d = (ty * w + tx) * 4
        const da = out[d + 3]
        const oa = sa + da * (1 - sa)
        for (let c = 0; c < 3; c++) out[d + c] = (bmp.data[s + c] * sa + out[d + c] * da * (1 - sa)) / oa
        out[d + 3] = oa
      }
    }
  }
  const data = new Uint8Array(w * h * 4)
  for (let i = 0; i < out.length; i += 4) {
    data[i] = Math.round(out[i])
    data[i + 1] = Math.round(out[i + 1])
    data[i + 2] = Math.round(out[i + 2])
    data[i + 3] = Math.round(out[i + 3] * 255)
  }
  return { w, h, data }
}

/** 2×2 평균으로 반 크기 — 원본이 2x 로 내보낸 그림을 figma 1x 와 맞출 때 */
function half(b: Bitmap): Bitmap {
  const w = Math.floor(b.w / 2)
  const h = Math.floor(b.h / 2)
  const data = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let a = 0
      const acc = [0, 0, 0]
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const s = ((y * 2 + dy) * b.w + x * 2 + dx) * 4
        const sa = b.data[s + 3]
        a += sa
        for (let c = 0; c < 3; c++) acc[c] += b.data[s + c] * sa
      }
      const d = (y * w + x) * 4
      for (let c = 0; c < 3; c++) data[d + c] = a ? Math.round(acc[c] / a) : 0
      data[d + 3] = Math.round(a / 4)
    }
  }
  return { w, h, data }
}

const near = (a: number, b: number): boolean => Math.abs(a - b) <= 2

/** 비교할 수 있는 크기인가 — 같은 크기(±2) 또는 원본이 2x(±2) */
export function comparable(fig: { w: number; h: number }, ref: { w: number; h: number }): '1x' | '2x' | null {
  if (near(fig.w, ref.w) && near(fig.h, ref.h)) return '1x'
  if (near(fig.w * 2, ref.w) && near(fig.h * 2, ref.h)) return '2x'
  return null
}

/** 깎은 뒤 남은 다른 점 수 — 비교할 수 없는 크기면 null */
export function diffPoints(fig: Bitmap, ref: Bitmap): number | null {
  const how = comparable(fig, ref)
  if (!how) return null
  const r = how === '2x' ? half(ref) : ref
  const w = Math.min(fig.w, r.w)
  const h = Math.min(fig.h, r.h)
  const mask = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = (y * fig.w + x) * 4
      const b = (y * r.w + x) * 4
      const aa = fig.data[a + 3]
      const ba = r.data[b + 3]
      let m = Math.abs(aa - ba)
      for (let c = 0; c < 3; c++) m = Math.max(m, Math.abs((fig.data[a + c] * aa - r.data[b + c] * ba) / 255))
      if (m > BIG) mask[y * w + x] = 1
    }
  }
  let left = 0
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      if (!mask[y * w + x]) continue
      let all = true
      for (let dy = -1; dy <= 1 && all; dy++) for (let dx = -1; dx <= 1; dx++) if (!mask[(y + dy) * w + x + dx]) { all = false; break }
      if (all) left++
    }
  }
  return left
}
