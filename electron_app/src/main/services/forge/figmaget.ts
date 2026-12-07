/**
 * **figma 에서 받아 오고, 받은 것은 남긴다** (2026-11-30). 바깥과 닿는 자리는 여기 하나다.
 *
 * **아스펜(KICE editor_tool)과 같은 방법이다**(2026-11-30 사용자 — 「아스펜이랑 똑같은 방법으로」). 그쪽도 View 토큰이고
 * 2026-10-12 에 한 번 걸린 뒤 요청을 줄여 쓴다. figma 문서(2025-11-17 판)는 View 좌석 Tier 1(노드 · 그림)을 「한 달 20번까지」라 적지만
 * 아스펜은 그보다 훨씬 많이 부르며 그 뒤로 걸린 기록이 없다(그쪽 세션 답, 셈은 안 남김). 우리도 9월에 섹션 31개를 깊이 제한 없이
 * 따로따로 받다 `Retry-After` 4.6일을 맞았다(함정 문서). 그래서 —
 *
 *   ① **트리는 그 학습코드 섹션 하나만**, 깊이 6. `<forge>/_recipe/_figma/` 에 남겨 다시 안 부른다.
 *      처음에는 아스펜처럼 같은 파일 섹션을 12개까지 묶어 받았는데, 국어 Lv1 파일은 한 요청이 86MB(섹션 하나 30MB)라
 *      바로 다음 그림 요청이 429 로 4.5일 잠겼다(2026-11-30, 함정 문서). 한도는 응답 크기로 매긴다 — 안 쓸 섹션은 받지 않는다
 *   ② **그림은 학습코드마다 노드를 묶어 한 번**(KICE `courses/<ID>/figma-img.mjs`), 1x PNG. 그림 파일은 figma 가 준 S3 주소에서 받아 한도에 안 든다.
 *      받은 조각은 리소스 폴더 `_figmaapi/parts/` 에 남겨 다시 안 받는다. **`_figma` 와 다른 폴더다** — 그쪽은 사람이 붙인 figma 화면 자리라,
 *      같은 폴더에 두면 화면 목록에 끼고 정리할 때 화면까지 치운다. 요청 사이 3초(KICE `figma-assets.ts`)
 *   ③ **429 면 다시 부르지 않고 풀릴 때까지 아무 학습코드도 안 부른다** — 한도는 토큰 하나에 걸리므로 기록을
 *      저장소 밖 `%USERPROFILE%/.figma/blocked.json` 에 둔다. 시도를 되풀이하면 풀리는 날이 더 밀린다
 *
 * 토큰 값은 어디에도 싣지 않는다. Electron 을 import 하지 않는다(services 규칙).
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { toMessage } from '../../lib/errors'
import type { FigmaLink } from './figmalink'

const API = 'https://api.figma.com/v1'
/** 섹션 하나를 받을 깊이 — 2026-09-16 ENL1M07W1S3 에서 재 정했다(4 에서 6 으로 늘려도 1% 늘었다, 나무가 5층) */
const DEPTH = 6
/** 그림 주소 한 번에 묶을 노드 수(KICE 도구와 같다) */
const BATCH = 50
/** 학습코드 하나에 그림 주소를 부르는 상한 */
const MAX_IMAGE_CALLS = 2
const TIMEOUT = 120_000
const GAP = 3000
let lastCall = 0

const blockFile = (): string => path.join(os.homedir(), '.figma', 'blocked.json')

/** 한도에 걸려 쉬는 중이면 풀리는 때(ms), 아니면 0 */
export function blockedUntil(): number {
  try {
    const until = Number(JSON.parse(fs.readFileSync(blockFile(), 'utf8')).until)
    return until > Date.now() ? until : 0
  } catch {
    return 0
  }
}

const blockedText = (until: number): string =>
  `figma 요청 한도에 걸려 ${new Date(until).toLocaleString('ko-KR')}까지 figma 에서 받지 않습니다.`

/** 한 번 부른다. 429 면 쉬는 때를 적는다 */
async function call(url: string, token: string): Promise<{ ok: true; body: string } | { ok: false; error: string }> {
  const until = blockedUntil()
  if (until) return { ok: false, error: blockedText(until) }
  // 요청 사이 3초(KICE figma-assets.ts 와 같다)
  const wait = lastCall + GAP - Date.now()
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  lastCall = Date.now()
  let res: Response
  try {
    res = await fetch(url, { headers: { 'X-Figma-Token': token }, signal: AbortSignal.timeout(TIMEOUT) })
  } catch (e) {
    return { ok: false, error: `figma 에 닿지 못했습니다. ${toMessage(e)}` }
  }
  const body = await res.text()
  if (res.status === 429) {
    const sec = Number(res.headers.get('retry-after')) || 3600
    const next = Date.now() + sec * 1000
    // 어느 한도에 걸렸나 — 요금제(파일이 든 팀) · 한도 종류(low 면 View · Collab 좌석). 이것 없이는 「왜 아스펜은 안 걸리나」를 못 가린다(2026-11-30)
    const planTier = res.headers.get('x-figma-plan-tier') ?? ''
    const limitType = res.headers.get('x-figma-rate-limit-type') ?? ''
    try {
      fs.mkdirSync(path.dirname(blockFile()), { recursive: true })
      fs.writeFileSync(blockFile(), JSON.stringify({ until: next, at: Date.now(), url: url.replace(/\?.*/, ''), retryAfter: sec, planTier, limitType }))
    } catch {
      // 못 적어도 이번 결과는 알린다
    }
    return { ok: false, error: blockedText(next) }
  }
  if (res.status === 403) return { ok: false, error: 'figma 토큰으로 이 파일을 볼 수 없습니다(403). 토큰이 만료됐거나 그 계정이 파일에 초대되지 않았습니다.' }
  if (res.status === 404) return { ok: false, error: 'figma 에서 이 파일이나 노드를 찾지 못했습니다(404). WBS 산출물 시트의 링크를 확인하세요.' }
  if (!res.ok) return { ok: false, error: `figma 가 ${res.status} 로 답했습니다.` }
  return { ok: true, body }
}

export type FigmaNode = {
  id: string
  name: string
  type: string
  visible?: boolean
  characters?: string
  absoluteBoundingBox?: { x: number; y: number; width: number; height: number } | null
  absoluteRenderBounds?: { x: number; y: number; width: number; height: number } | null
  fills?: { type: string; imageRef?: string; color?: unknown }[]
  children?: FigmaNode[]
}

/** 섹션 트리를 남겨 두는 자리 — `<forge>/_recipe/_figma/<파일>-<노드>.json`(PC 마다, 저장소에 안 올림) */
export const treeFile = (cacheDir: string, file: string, node: string): string => path.join(cacheDir, `${file}-${node.replace(/:/g, '-')}.json`)

function readTree(f: string): FigmaNode | null {
  try {
    return (JSON.parse(fs.readFileSync(f, 'utf8')) as { root?: FigmaNode }).root ?? null
  } catch {
    return null
  }
}

/**
 * 섹션 트리 — 그 섹션 하나만 받아 남긴다(묶어 받지 않는다 — 위 ①)
 */
export async function getTree(cacheDir: string, link: FigmaLink, token: string): Promise<{ root: FigmaNode; requested: boolean } | { error: string }> {
  const kept = readTree(treeFile(cacheDir, link.file, link.node))
  if (kept) return { root: kept, requested: false }
  const ids = [link.node]
  const got = await call(`${API}/files/${link.file}/nodes?ids=${encodeURIComponent(ids.join(','))}&depth=${DEPTH}`, token)
  if (!got.ok) return { error: got.error }
  let nodes: Record<string, { document?: FigmaNode } | null> = {}
  try {
    nodes = (JSON.parse(got.body) as { nodes?: typeof nodes }).nodes ?? {}
  } catch {
    // 아래에서 알린다
  }
  fs.mkdirSync(cacheDir, { recursive: true })
  const at = new Date().toISOString()
  for (const id of ids) {
    const root = nodes[id]?.document
    if (root) fs.writeFileSync(treeFile(cacheDir, link.file, id), JSON.stringify({ file: link.file, node: id, at, root }))
  }
  const root = nodes[link.node]?.document
  return root ? { root, requested: true } : { error: 'figma 가 준 트리에 그 노드가 없습니다.' }
}

/** 받은 조각 그림 자리 */
export const partFile = (dir: string, id: string): string => path.join(dir, 'parts', `${id.replace(/:/g, '-')}.png`)

/**
 * 노드들을 1x PNG 로 — 남긴 것은 다시 안 받는다. 상한을 넘은 노드와 figma 가 못 그린 노드는 `missing` 으로 알린다
 */
export async function getParts(dir: string, link: FigmaLink, token: string, ids: string[]): Promise<{ requested: number; missing: string[]; error: string }> {
  const need = ids.filter((id) => !fs.existsSync(partFile(dir, id)))
  const missing: string[] = need.slice(BATCH * MAX_IMAGE_CALLS)
  let requested = 0
  fs.mkdirSync(path.join(dir, 'parts'), { recursive: true })
  for (let i = 0; i < Math.min(need.length, BATCH * MAX_IMAGE_CALLS); i += BATCH) {
    const part = need.slice(i, i + BATCH)
    const got = await call(`${API}/images/${link.file}?ids=${encodeURIComponent(part.join(','))}&format=png&scale=1`, token)
    requested++
    if (!got.ok) return { requested, missing: need.filter((id) => !fs.existsSync(partFile(dir, id))), error: got.error }
    let images: Record<string, string | null> = {}
    try {
      images = (JSON.parse(got.body) as { images?: Record<string, string | null> }).images ?? {}
    } catch {
      // 아래에서 빠진 것으로 센다
    }
    for (const id of part) {
      const u = images[id]
      if (!u) {
        missing.push(id)
        continue
      }
      try {
        const r = await fetch(u, { signal: AbortSignal.timeout(TIMEOUT) })
        if (!r.ok) throw new Error(String(r.status))
        fs.writeFileSync(partFile(dir, id), Buffer.from(await r.arrayBuffer()))
      } catch {
        missing.push(id)
      }
    }
  }
  return { requested, missing, error: '' }
}
