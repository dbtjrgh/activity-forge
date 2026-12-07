/**
 * **figma 섹션 트리에서 받을 후보 고르기** (2026-11-30) — 요청 없이 트리만 본다. 바깥을 모른다.
 *
 * ENL1M07W1S3 에서 완성본 그림 24개로 재 보고 정한 규칙이다(이름으로 고르면 이닝마다 이름이 다른 바퀴 5장을 놓쳤다) —
 *
 * - **원본 그림 크기(±2px)와 같은 노드**를 고른다. 화면(최상위 FRAME · SECTION) 아래에서 **가장 얕은 것**만 —
 *   그 아래 같은 크기 조각은 안 본다. 원본이 2x 로 내보낸 그림이면 반 크기도 보지만, **1x 짝이 트리에 하나라도 있으면
 *   반 크기는 안 본다**(반 크기 장식 · 화면 판 · 어둡게 덮는 판이 후보로 낀다)
 * - **짜임이 같은 노드는 하나만** — 이닝마다 같은 단추가 화면 12장에 다 있다. 짜임은 종류 · 이름 · 크기 · 글자 ·
 *   채우기 · 자식 짜임으로 본다(카드처럼 이름이 같아도 그림이 다르면 따로 남는다)
 * - **글자(TEXT)가 든 후보는 조각으로 나눈다** — figma 카드는 낱말 글자가 카드 판 안에 있는데 완성본 카드는 글자가 없다
 *   (낱말 그림은 따로). 글자 아닌 조각과 글자 조각을 따로 받아 합칠 때 넣고 빼어 본다(`figmadiff.ts`). 글자 조각은 낱말 그림 후보다
 * - **디자이너가 묶어 둔 「리소스」 섹션의 바로 아래 것은 크기와 상관없이 다 후보다**(2026-11-30 ENL1M10W1S1) — 동물이 바뀐 호는
 *   동물 · 그림자 그림 크기가 원본과 달라 크기로는 10장을 다 놓쳤다. 11호 섹션 12개 가운데 11개에 「리소스」 · 「디자인 리소스」 ·
 *   「스티커 리소스」 섹션이 있다. 「리소스 다운X」(작업용)는 뺀다
 * - **반 크기로만 걸린 후보는 원본과 같을 때만 쓴다**(`half`) — 94px 닫기 단추의 반(47px)에 잎사귀 조각이 걸려 새 그림 13장 ·
 *   「달라짐」 2개가 거짓으로 나왔다(같은 날)
 *
 * Electron 을 import 하지 않는다(services 규칙).
 */

import type { FigmaNode } from './figmaget'

export type Size = { w: number; h: number }
export type Piece = { id: string; text: boolean }
export type Cand = { id: string; name: string; x: number; y: number; w: number; h: number; pieces: Piece[]; half: boolean }

const near = (a: number, b: number): boolean => Math.abs(a - b) <= 2
const shown = (o: FigmaNode): boolean => o.visible !== false

function hasText(o: FigmaNode): boolean {
  return o.type === 'TEXT' || (o.children ?? []).some((c) => shown(c) && hasText(c))
}

function sig(o: FigmaNode, top = false): string {
  const b = o.absoluteBoundingBox
  const fills = JSON.stringify((o.fills ?? []).map((f) => f.imageRef ?? f.color ?? f.type))
  const kids = (o.children ?? []).filter(shown).map((c) => sig(c)).join('|')
  // 맨 위 노드의 이름 · 컴포넌트와 그 인스턴스는 안 가린다 — 리소스 섹션에 같은 그림이 「Group 9664」(COMPONENT) · 「Group 13092」(INSTANCE)로 둘씩 있다
  const head = top ? [o.type === 'INSTANCE' ? 'COMPONENT' : o.type] : [o.type, o.name]
  return [...head, Math.round(b?.width ?? 0), Math.round(b?.height ?? 0), o.characters ?? '', fills, kids].join(';')
}

/** 디자이너가 리소스를 모아 둔 섹션 — 이름에 「리소스」가 들고 「다운X」(내려받지 말 것)가 아닌 것 */
const RES = /리소스/
const NO_DOWN = /다운\s*X/i
const resSections = (root: FigmaNode): FigmaNode[] =>
  (root.children ?? []).filter((c) => shown(c) && c.type === 'SECTION' && RES.test(c.name) && !NO_DOWN.test(c.name))

/**
 * figma 화면 판 — 섹션 바로 아래의 FRAME. 차례는 놓인 자리로(위 줄부터, 줄 안은 왼쪽부터) — 디자이너가 이닝 차례로 늘어놓는다.
 * 노드 차례는 레이어 쌓인 차례라 이닝 차례와 다를 수 있다
 */
export function screenNodes(root: FigmaNode): FigmaNode[] {
  const frames = (root.children ?? []).filter((c) => shown(c) && c.type === 'FRAME' && c.absoluteBoundingBox)
  const box = (o: FigmaNode): { x: number; y: number; width: number; height: number } => o.absoluteBoundingBox!
  return frames.sort((a, b) => {
    const row = Math.abs(box(a).y - box(b).y) < Math.min(box(a).height, box(b).height) / 2
    return row ? box(a).x - box(b).x : box(a).y - box(b).y
  })
}

function pieces(o: FigmaNode, out: Piece[]): Piece[] {
  if (!shown(o)) return out
  if (o.type === 'TEXT') out.push({ id: o.id, text: true })
  else if (!hasText(o)) out.push({ id: o.id, text: false })
  else for (const c of o.children ?? []) pieces(c, out)
  return out
}

/** 원본 그림 크기로 후보를 고른다. `root` 는 섹션 노드 */
export function pickCands(root: FigmaNode, sizes: Size[]): Cand[] {
  const boxes: { width: number; height: number }[] = []
  const collect = (o: FigmaNode): void => {
    if (!shown(o)) return
    if (o.absoluteBoundingBox && o.type !== 'TEXT') boxes.push(o.absoluteBoundingBox)
    for (const c of o.children ?? []) collect(c)
  }
  collect(root)
  const has1x = (s: Size): boolean => boxes.some((b) => near(b.width, s.w) && near(b.height, s.h))
  const halves = sizes.filter((s) => !has1x(s)).map((s) => ({ w: s.w / 2, h: s.h / 2 }))
  const want = [...sizes, ...halves]
  const hit = (o: FigmaNode, list: Size[]): boolean => {
    const b = o.absoluteBoundingBox
    return !!b && o.type !== 'TEXT' && list.some((s) => near(b.width, s.w) && near(b.height, s.h))
  }
  const fits = (o: FigmaNode): boolean => hit(o, want)

  const picks: FigmaNode[] = []
  const walk = (o: FigmaNode): void => {
    if (!shown(o)) return
    if (fits(o)) {
      picks.push(o)
      return
    }
    for (const c of o.children ?? []) walk(c)
  }
  for (const top of root.children ?? []) {
    if (!shown(top)) continue
    // 화면 판(FRAME) · 묶음(SECTION) 자체는 후보가 아니다 — 1920 화면이 3840 배경의 반 크기로 걸린다
    if (top.type !== 'FRAME' && top.type !== 'SECTION' && fits(top)) picks.push(top)
    else for (const c of top.children ?? []) walk(c)
  }

  // 리소스 섹션 바로 아래 것 — 크기로 이미 고른 것과 겹치면 짜임 셈이 하나로 줄인다. 크기로 고른 것을 앞에 둔다(반 크기 표시가 그쪽에서 정해진다)
  const res = resSections(root).flatMap((s) => (s.children ?? []).filter((c) => shown(c) && c.type !== 'TEXT' && c.absoluteBoundingBox))

  const seen = new Set<string>()
  const out: Cand[] = []
  for (const [o, fromRes] of [...picks.map((p) => [p, false] as const), ...res.map((p) => [p, true] as const)]) {
    const s = sig(o, true)
    if (seen.has(s)) continue
    seen.add(s)
    const b = o.absoluteBoundingBox!
    // 리소스 섹션 것은 반 크기여도 그 자체로 리소스다
    const half = !fromRes && !hit(o, sizes) && !res.includes(o)
    out.push({ id: o.id, name: o.name, x: b.x, y: b.y, w: Math.round(b.width), h: Math.round(b.height), pieces: pieces(o, []), half })
  }
  return out
}

/** 깊이 제한으로 잘린 묶음이 있나 — 묶음 종류인데 `children` 이 아예 없으면 figma 가 거기서 잘랐다(빈 묶음은 빈 배열) */
export function truncated(root: FigmaNode): boolean {
  const BOX = new Set(['GROUP', 'FRAME', 'INSTANCE', 'COMPONENT', 'COMPONENT_SET', 'SECTION', 'BOOLEAN_OPERATION'])
  const walk = (o: FigmaNode): boolean => (BOX.has(o.type) && !o.children) || (o.children ?? []).some(walk)
  return walk(root)
}

/** 받을 노드 — 후보마다 조각, 겹치지 않게 */
export const partIds = (cands: Cand[]): string[] => [...new Set(cands.flatMap((c) => c.pieces.map((p) => p.id)))]
