/**
 * **학습코드 → figma 섹션 · 토큰** (2026-11-30). 바깥과 안 닿는다 — 파일만 읽는다.
 *
 * - **섹션 자리는 `_layout/figma.json`** — 콘텐츠 WBS 의 「산출물」 시트(한글 · 수학 · 영어) 디자인 칸 링크를
 *   학습코드 줄마다 뽑은 것이다. **파일 이름 · 링크 글자가 아니라 링크의 노드 번호를 믿는다** — 영어 M07(8호)
 *   줄의 링크 글자는 「영어_7호」이고 파일 이름도 「스파크온_영어-7호」인데 노드는 8호 섹션이다(호와 M 번호가 다르다,
 *   6호 · 12호가 방학호). 저장소에 두어 모든 PC 가 같은 표를 본다(링크는 비밀이 아니다)
 * - **토큰은 저장소 밖** — 환경변수 `FIGMA_TOKEN`, 없으면 `%USERPROFILE%/.figma/token.txt` 첫 줄.
 *   값을 화면 · 기록 · 로그에 싣지 않는다. 좌석이 View 라 한도가 작다(`figmaget.ts`)
 *
 * Electron 을 import 하지 않는다(services 규칙).
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export type FigmaLink = { file: string; node: string; name: string }

/** 섹션 표 파일 자리 — `<forge>/_layout/figma.json` */
export const linkFile = (repoRoot: string): string => path.join(repoRoot, '_layout', 'figma.json')

/** 그 학습코드의 figma 섹션. 표에 없거나 노드가 없으면 null */
export function figmaLink(repoRoot: string, code: string): FigmaLink | null {
  try {
    const all = JSON.parse(fs.readFileSync(linkFile(repoRoot), 'utf8')) as Record<string, Partial<FigmaLink>>
    const one = all[code]
    if (!one?.file || !one.node || !/^[A-Za-z0-9]+$/.test(one.file) || !/^\d+:\d+$/.test(one.node)) return null
    return { file: one.file, node: one.node, name: one.name ?? '' }
  } catch {
    return null
  }
}

/**
 * 그 섹션을 사람이 여는 주소 — 작업대 「figma 열기」(2026-11-30 사용자 「링크 걸어놔, 내가 들어가서 받게」).
 * API 가 잠겨도(429) 사람은 figma 에서 바로 내보낸다. 주소는 표의 파일 · 노드로만 짠다(렌더러 글은 안 받는다)
 */
export function figmaUrl(repoRoot: string, code: string): string {
  const link = figmaLink(repoRoot, code)
  return link ? `https://www.figma.com/design/${link.file}/?node-id=${link.node.replace(':', '-')}` : ''
}

/** figma 토큰 — 없으면 빈 글 */
export function figmaToken(): string {
  const env = process.env.FIGMA_TOKEN?.trim()
  if (env) return env
  try {
    return fs.readFileSync(path.join(os.homedir(), '.figma', 'token.txt'), 'utf8').split(/\r?\n/)[0].trim()
  } catch {
    return ''
  }
}
