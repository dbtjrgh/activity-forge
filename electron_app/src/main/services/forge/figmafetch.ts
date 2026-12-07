/**
 * **figma 에서 그림 받기 — 앞 호와 같은 것은 빌리고, 다른 것만 figma 것으로** (2026-11-30, 사용자 —
 * 「똑같은 리소스는 넘어가고 이전 호껄로 빌려서 하면 되고 다른 것들만 가져와서 쓰는 형식」).
 *
 * 대화를 시작할 때(`chatprep.ts`) 한 번 돈다 —
 *   1. `_layout/figma.json` 의 섹션을 받는다 — 트리는 같은 figma 파일 섹션을 묶어 한 번, 그림은 학습코드마다 한 번(`figmaget.ts`, 아스펜과 같은 방법 · 남긴 것이 있으면 안 부름)
 *   2. 원본(앞 호 완성본) 그림 크기로 후보를 고른다(`figmapick.ts`)
 *   3. 원본 그림마다 figma 후보와 픽셀로 비교한다(`figmadiff.ts`). **같으면 원본 파일을 바이트 그대로 리소스 폴더에 빌려 놓는다**
 *      (원본이 2x 로 내보낸 그림이면 2x 그대로 — figma 1x 로 바꾸지 않는다). 가져온 것은 `carrylog.ts` 에 적어
 *      원본이 바뀌면 치운다. **사람이 넣은 같은 이름 파일은 안 덮는다**
 *   4. 어느 원본과도 같지 않은 figma 그림은 `_figmaapi/` 에 PNG 로 남기고 같은 크기 원본 이름을 붙여 둔다 —
 *      짝(별칭)은 대화 Claude 가 그림을 열어 보고 정한다(이름이 figma 레이어 이름이라 앱은 못 정한다)
 *
 * ENL1M07W1S3 을 자기 완성본에 대 본 결과(2026-11-30): 그림 24개 가운데 23개가 같음, 1개(5이닝 바퀴)는 figma 화면이
 * 완성본과 정말 달랐다(figma 쪽은 우산 자리에 가위). 소리 · 로티 · 영상은 figma 에 없다 — 공유 폴더 가져오기 몫.
 *
 * 링크 · 토큰이 없거나 figma 에 못 닿아도 대화는 그대로 시작한다 — 까닭 한 줄만 남긴다.
 * Electron 을 import 하지 않는다(services 규칙).
 */

import fs from 'node:fs'
import path from 'node:path'
import { encodePng } from '../../lib/pngwrite'
import { toTrash } from '../../lib/trash'
import { carriedRels, logCarried } from './carrylog'
import { compose, comparable, diffPoints, SAME_POINTS, type Bitmap, type Placed } from './figmadiff'
import { getParts, getTree, partFile, type FigmaNode } from './figmaget'
import { figmaLink, figmaToken } from './figmalink'
import { partIds, pickCands, truncated } from './figmapick'
import type { Forge } from './runtime'

export type FigmaFresh = { file: string; node: string; w: number; h: number; near: string[] }
export type FigmaResult = {
  /** 못 한 까닭 · 막힌 것 — 없으면 빈 글 */
  note: string
  /** figma 와 같아 원본 파일을 빌려 놓은 그림(원본 폴더 기준 경로) */
  borrowed: string[]
  /** figma 와 같은데 사람이 넣은 같은 이름 파일이 있어 안 빌린 것 */
  kept: string[]
  /** 어느 원본과도 같지 않은 figma 그림 — 리소스 폴더 기준 경로 */
  fresh: FigmaFresh[]
  /** figma 에서 다른 그림으로 바뀐 원본 그림(같은 크기 후보는 있는데 같지 않음) */
  changed: string[]
  /** figma 에 같은 크기 후보조차 없던 원본 그림 */
  missing: string[]
  /** figma 에 같은 그림이 있지만 같은 크기 묶음의 다른 그림은 바뀌어서 빌리지 않은 것(figma 에 앞 호 그림이 남았을 수 있다) */
  doubt: string[]
  /** 이번에 figma 를 부른 수 */
  requests: number
}

const empty = (note: string): FigmaResult => ({ note, borrowed: [], kept: [], fresh: [], changed: [], missing: [], doubt: [], requests: 0 })
const tick = (): Promise<void> => new Promise((r) => setImmediate(r))
const safe = (s: string): string => s.replace(/[​\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'node'

/** 원본 폴더의 그림(`images/` 아래) — 원본 폴더 기준 경로 */
function refImages(refDir: string): string[] {
  const out: string[] = []
  const walk = (rel: string): void => {
    let ents: fs.Dirent[] = []
    try {
      ents = fs.readdirSync(path.join(refDir, rel), { withFileTypes: true })
    } catch {
      return
    }
    for (const e of ents) {
      const r = path.join(rel, e.name)
      if (e.isDirectory()) walk(r)
      else if (/\.png$/i.test(e.name)) out.push(r.replace(/\\/g, '/'))
    }
  }
  walk('images')
  return out.sort()
}

type FigImg = { label: string; node: string; bmp: Bitmap; raw?: string; text: boolean; half: boolean }

/** 후보마다 figma 그림 — 조각 하나면 받은 그대로, 글자가 들었으면 넣은 판 · 뺀 판, 글자 조각은 따로 */
function figImages(forge: Forge, dir: string, root: FigmaNode, cands: ReturnType<typeof pickCands>, broken: string[]): FigImg[] {
  const nodes = new Map<string, FigmaNode>()
  const walk = (o: FigmaNode): void => {
    nodes.set(o.id, o)
    for (const c of o.children ?? []) walk(c)
  }
  walk(root)
  const read = (id: string): Bitmap | null => forge.png.readPng(partFile(dir, id))
  const out: FigImg[] = []
  for (const c of cands) {
    const texts = c.pieces.filter((p) => p.text)
    if (c.pieces.length === 1 && !texts.length) {
      const bmp = read(c.pieces[0].id)
      if (bmp) out.push({ label: c.name, node: c.id, bmp, raw: partFile(dir, c.pieces[0].id), text: false, half: c.half })
      continue
    }
    // 조각이 하나라도 없으면(상한에 걸림 · figma 가 못 그림 · 못 읽는 PNG) 그 후보는 버린다 — 빠진 채 합친 그림이 새 그림으로 나가면 안 된다.
    // render bounds 가 없는 조각은 그릴 것이 없는 빈 노드라 빠져도 된다
    const got: (Placed & { text: boolean })[] = []
    let whole = true
    for (const p of c.pieces) {
      const rb = nodes.get(p.id)?.absoluteRenderBounds
      if (!rb) continue
      const bmp = read(p.id)
      if (!bmp) {
        whole = false
        break
      }
      got.push({ bmp, x: Math.round(rb.x - c.x), y: Math.round(rb.y - c.y), text: p.text })
    }
    if (!whole) {
      broken.push(c.id)
      continue
    }
    out.push({ label: c.name, node: c.id, bmp: compose(c.w, c.h, got), text: false, half: c.half })
    if (texts.length) out.push({ label: `${c.name}-글자뺌`, node: c.id, bmp: compose(c.w, c.h, got.filter((g) => !g.text)), text: false, half: c.half })
    for (const t of texts) {
      const bmp = read(t.id)
      if (bmp) out.push({ label: nodes.get(t.id)?.characters ?? nodes.get(t.id)?.name ?? t.id, node: t.id, bmp, raw: partFile(dir, t.id), text: true, half: c.half })
    }
  }
  return out
}

/**
 * 그 학습코드의 figma 그림을 받아 원본(`refDir` — 원본 완성본의 `public/sparklab/<코드>`)과 가른다.
 * `refCode` 는 빌린 파일 기록에 남길 원본 학습코드
 */
export async function figmaFetch(forge: Forge, code: string, refDir: string, refCode: string, say: (line: string) => void = () => {}): Promise<FigmaResult> {
  const link = figmaLink(forge.paths.REPO_ROOT, code)
  if (!link) return empty('figma 섹션 링크가 없습니다(_layout/figma.json).')
  const token = figmaToken()
  if (!token) return empty('figma 토큰이 없습니다(%USERPROFILE%\\.figma\\token.txt).')
  const rsc = forge.files.rscDir(code)
  if (!rsc || !fs.existsSync(rsc)) return empty('리소스 폴더가 없습니다.')
  const refs = refImages(refDir)
  if (!refs.length) return empty('원본 완성본에 그림이 없어 figma 그림과 비교하지 않았습니다.')

  const dir = path.join(rsc, '_figmaapi')
  say('figma 섹션을 확인하고 있습니다.')
  const tree = await getTree(path.join(forge.paths.REPO_ROOT, '_recipe', '_figma'), link, token)
  if ('error' in tree) return empty(tree.error)
  let requests = tree.requested ? 1 : 0

  const sizes = refs.flatMap((r) => {
    const s = forge.png.pngSize(path.join(refDir, r))
    return s ? [s] : []
  })
  const cands = pickCands(tree.root, sizes)
  say('figma 에서 그림을 받고 있습니다.')
  const parts = await getParts(dir, link, token, partIds(cands))
  requests += parts.requested
  if (parts.error && parts.missing.length === partIds(cands).length) return { ...empty(parts.error), requests }

  const broken: string[] = []
  const figs = figImages(forge, dir, tree.root, cands, broken)
  say('figma 그림과 원본 그림을 비교하고 있습니다.')
  const notes = [parts.error, broken.length ? `figma 조각이 빠져 후보 ${broken.length}개(${broken.slice(0, 5).join(', ')})를 뺐습니다.` : '', truncated(tree.root) ? 'figma 트리가 깊이 6 에서 잘린 묶음이 있어 그 안은 못 봤습니다.' : ''].filter(Boolean)
  const result: FigmaResult = { ...empty(notes.join(' ')), requests }
  type Seen = { rel: string; w: number; h: number; any: boolean; sameNodes: string[] }
  const seen: Seen[] = []
  for (const rel of refs) {
    await tick()
    const ref = forge.png.readPng(path.join(refDir, rel))
    if (!ref) continue
    const one: Seen = { rel, w: ref.w, h: ref.h, any: false, sameNodes: [] }
    for (const fig of figs) {
      if (!comparable(fig.bmp, ref)) continue
      const points = diffPoints(fig.bmp, ref)
      const same = points !== null && points <= SAME_POINTS
      // 반 크기로만 걸린 후보는 같을 때만 센다 — 다르면 크기가 우연히 맞은 남의 그림이다(`figmapick.ts`)
      if (fig.half && !same) continue
      one.any = true
      // 가장 닮은 것 하나가 아니라 같은 것은 다 — 화면마다 있는 같은 배경 · 리소스 묶음의 사본도 새 그림이 아니다
      if (same) one.sameNodes.push(fig.node)
    }
    seen.push(one)
  }
  // **같은 크기 묶음(이닝 바퀴 6장 같은)에서 일부만 figma 와 같으면 그 같은 것도 이름을 붙여 빌리지 않는다** —
  // ENL1M07W1S3 figma 의 5이닝 화면 한 장에 앞 호(M05) 옷 바퀴가 그대로 남아 있어, M05 의 inning3_wheel 이 「같음」으로
  // 걸려 이번 호 3이닝 자리에 앞 호 그림이 들어갈 뻔했다(2026-11-30). 묶음이 통째로 같을 때만 믿는다
  const key = (s: Seen): string => `${s.w}x${s.h}`
  const mixed = new Set(seen.filter((s) => s.any && !s.sameNodes.length).map(key))
  /** 원본과 같았던 노드 — 그 노드의 다른 판(글자 넣은 판 · 뺀 판)도 새 그림으로 안 남긴다. 의심한 것은 새 그림으로 남긴다 */
  const same = new Set<string>()
  const carried = carriedRels(forge.paths.REPO_ROOT, code)
  const borrowRels: string[] = []
  for (const s of seen) {
    const rel = s.rel
    if (!s.any) {
      result.missing.push(rel)
      continue
    }
    if (!s.sameNodes.length) {
      result.changed.push(rel)
      continue
    }
    const to = path.join(rsc, rel)
    if (mixed.has(key(s))) {
      result.doubt.push(rel)
      // 지난번에 앱이 빌려 둔 것이면 거둔다 — 사람이 넣은 것은 안 건드린다
      if (carried.has(rel) && fs.existsSync(to) && fs.readFileSync(to).equals(fs.readFileSync(path.join(refDir, rel)))) await toTrash(to).catch(() => undefined)
      continue
    }
    for (const n of s.sameNodes) same.add(n)
    if (fs.existsSync(to)) {
      // 지난번에 빌려 둔 것(바이트가 원본과 같음)은 빌린 것으로, 사람이 다른 파일을 넣었으면 그 파일을 둔다
      if (fs.readFileSync(to).equals(fs.readFileSync(path.join(refDir, rel)))) result.borrowed.push(rel)
      else result.kept.push(rel)
      continue
    }
    fs.mkdirSync(path.dirname(to), { recursive: true })
    fs.copyFileSync(path.join(refDir, rel), to)
    borrowRels.push(rel)
    result.borrowed.push(rel)
  }
  logCarried(forge.paths.REPO_ROOT, code, refCode, rsc, borrowRels)

  // 새 그림은 바이트가 바뀔 때만 쓴다 — 다시 열 때마다 새로 쓰면 대화가 「새로 들어온 파일」로 알린다
  const taken = new Set<string>()
  for (const fig of figs) {
    if (same.has(fig.node) || fig.half) continue
    const name = `${safe(fig.label)}-${fig.node.replace(/:/g, '-')}.png`
    if (taken.has(name)) continue
    taken.add(name)
    const file = path.join(dir, name)
    const bytes = fig.raw ? fs.readFileSync(fig.raw) : encodePng(fig.bmp.w, fig.bmp.h, fig.bmp.data)
    if (!fs.existsSync(file) || !fs.readFileSync(file).equals(bytes)) fs.writeFileSync(file, bytes)
    const near = refs.filter((r) => {
      const s = forge.png.pngSize(path.join(refDir, r))
      if (!s) return false
      return fig.text ? Math.abs(s.h - fig.bmp.h) <= 4 || Math.abs(s.h - fig.bmp.h * 2) <= 8 : !!comparable(fig.bmp, s)
    })
    result.fresh.push({ file: `_figmaapi/${name}`, node: fig.node, w: fig.bmp.w, h: fig.bmp.h, near })
  }
  // 지난번에 남겼는데 이번에는 새 그림이 아닌 것은 휴지통으로 — 원본이 바뀌면 같고 다름이 바뀐다(받은 조각 · 트리는 그대로)
  for (const f of fs.readdirSync(dir)) if (/\.png$/i.test(f) && !taken.has(f)) await toTrash(path.join(dir, f)).catch(() => undefined)
  fs.writeFileSync(path.join(dir, 'list.json'), JSON.stringify({ at: new Date().toISOString(), origin: refCode, link, ...result }, null, 1))
  return result
}

/** 첫 지시에 실을 글 — 링크가 없는 학습코드면 아무것도 안 싣는다 */
export function figmaLines(r: FigmaResult | null | undefined): string[] {
  if (!r || (r.note && !r.borrowed.length && !r.fresh.length)) return r?.note ? ['', `figma 그림: ${r.note}`] : []
  const lines = ['', '## figma 에서 받은 그림 (앱이 받았다)']
  if (r.note) lines.push(`주의: ${r.note}`)
  lines.push(
    `- figma 섹션에 같은 그림이 있는 원본(앞 호) 그림 ${r.borrowed.length}개는 앱이 원본 파일을 리소스 폴더에 같은 이름으로 넣어 두었다(픽셀 비교 — 굵기 2px 이하의 가는 차이는 못 가린다): ${r.borrowed.join(', ') || '없음'}`,
    '  figma 에 앞 호 화면이 그대로 남아 있을 수 있다. 이닝 · 낱말마다 바뀌는 그림은 figma 화면과 기획서로 이번 호 그림이 맞는지 확인하고 쓴다.'
  )
  if (r.kept.length) lines.push(`- figma 와 같은데 사람이 같은 이름 파일을 넣어 두어 그 파일을 둔 것: ${r.kept.join(', ')}`)
  if (r.changed.length) lines.push(`- figma 에서 다른 그림으로 바뀐 원본 그림(아래 figma 그림 가운데 짝을 찾는다): ${r.changed.join(', ')}`)
  if (r.doubt.length) lines.push(`- **figma 에 같은 그림이 있지만 같은 크기 묶음의 다른 그림은 바뀌어 빌리지 않은 원본 그림**(figma 화면에 앞 호 그림이 남았을 수 있다 — 이번 호 그림인지 figma 화면과 기획서로 확인한다): ${r.doubt.join(', ')}`)
  if (r.missing.length) lines.push(`- figma 섹션에서 같은 크기 그림을 못 찾은 원본 그림(사람이 넣은 파일이나 figma 화면으로 판단): ${r.missing.join(', ')}`)
  if (r.fresh.length) {
    lines.push('- 원본과 다른 figma 그림(리소스 폴더 기준 경로 · 크기 · 같은 크기 원본 그림). Read 로 열어 보고 맞는 자리에 끝 덩어리 files 의 from 으로 쓴다.')
    lines.push('  「-글자뺌」은 글자 레이어를 뺀 판이다(완성본 카드처럼 낱말을 따로 쓰는 자리). 사람이 넣은 같은 자리 파일이 있으면 그것이 먼저다.')
    for (const f of r.fresh) lines.push(`  ${f.file}\t${f.w}x${f.h}\t${f.near.join(', ') || '-'}`)
  }
  return lines
}
