/**
 * **figma 화면을 figma 에서 받아 `_figma` 에 둔다** (2026-11-30, ENL1M10W1S1 — 사람이 화면을 안 붙이면 Claude 가 「figma 화면을 넣어 달라」고 멈췄다).
 *
 * - 섹션 바로 아래 FRAME(1920 화면 판)을 1x PNG 로 받아 `_figma/figma-NN-<노드>.png` 로 둔다. 차례는 놓인 자리(`figmapick.ts` `screenNodes`)
 * - **사람이 붙인 화면이 하나라도 있으면 아무것도 안 한다** — 사람이 고른 화면 · 차례가 정본이다. 이름이 `figma-NN-` 인 것만 앱이 둔 것으로 본다
 * - 앱이 둔 것은 다시 받을 때 바이트가 바뀐 것만 쓰고, 이번에 없는 것은 휴지통으로
 * - 화면은 원본 고르기(배경 비교)보다 먼저 있어야 해서 `figmafetch.ts` 와 따로 부른다 — 그래서 학습코드 하나에 그림 요청이 하나 더 든다(조각은 받은 것을 남겨 다시 안 받는다)
 *
 * 받은 조각은 `_figmaapi/parts/` 에 남는다(`figmaget.ts`). Electron 을 import 하지 않는다(services 규칙).
 */

import fs from 'node:fs'
import path from 'node:path'
import { toTrash } from '../../lib/trash'
import { getParts, getTree, partFile } from './figmaget'
import { figmaLink, figmaToken } from './figmalink'
import { screenNodes } from './figmapick'
import type { Forge } from './runtime'
import { shotsOf } from './shot'

const OURS = /^figma-\d{2}-[\d-]+\.png$/

/** 받았으면 알릴 한 줄, 안 했으면 빈 글. 못 했으면 까닭 */
export async function figmaScreens(forge: Forge, code: string, say: (line: string) => void = () => {}): Promise<string> {
  const link = figmaLink(forge.paths.REPO_ROOT, code)
  const token = figmaToken()
  const rsc = forge.files.rscDir(code)
  if (!link || !token || !rsc || !fs.existsSync(rsc)) return ''
  const shotDir = path.join(rsc, '_figma')
  const now = shotsOf(rsc).map((r) => path.basename(r))
  if (now.some((f) => !OURS.test(f))) return ''

  say('figma 화면을 받고 있습니다.')
  const tree = await getTree(path.join(forge.paths.REPO_ROOT, '_recipe', '_figma'), link, token)
  if ('error' in tree) return `figma 화면을 받지 못했습니다. ${tree.error}`
  const frames = screenNodes(tree.root)
  if (!frames.length) return 'figma 섹션에 화면 판이 없어 화면을 받지 않았습니다.'
  const dir = path.join(rsc, '_figmaapi')
  const got = await getParts(dir, link, token, frames.map((f) => f.id))

  fs.mkdirSync(shotDir, { recursive: true })
  const keep = new Set<string>()
  frames.forEach((f, i) => {
    const from = partFile(dir, f.id)
    if (!fs.existsSync(from)) return
    const name = `figma-${String(i + 1).padStart(2, '0')}-${f.id.replace(/:/g, '-')}.png`
    keep.add(name)
    const to = path.join(shotDir, name)
    const bytes = fs.readFileSync(from)
    if (!fs.existsSync(to) || !fs.readFileSync(to).equals(bytes)) fs.writeFileSync(to, bytes)
  })
  for (const f of now) if (!keep.has(f)) await toTrash(path.join(shotDir, f)).catch(() => undefined)
  const lack = frames.length - keep.size
  return [
    keep.size ? `figma 화면 ${keep.size}장을 figma 에서 받아 _figma 에 넣었습니다.` : '',
    lack ? `화면 ${lack}장은 받지 못했습니다.` : '',
    got.error
  ].filter(Boolean).join(' ')
}
