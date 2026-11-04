/**
 * **앞 호들이 다 같은 소리를 쓰던 자리를 바꾼 것 짚기(참고)** (2026-11-04) — 기획서 녹음 표의 오기를 대화가 그대로 따랐다.
 * 9호 KOL3M09W1S3 의 기관사 「야호!」(`driver`)가 1호 KOL3M01W1S2 의 「오렌지를…」 녹음(`SL_ko_301_s2_nar13`)이 되었다.
 * 홀수 호(1 · 3 · 5 · 7 · 11)는 바이트까지 같은 `driver.mp3`, 짝수 호(2 · 4 · 6 · 8)는 `SL_ko_305_s3_nar06.mp3` 였다 — 같은 모듈도 짝 · 홀 판이 갈린다.
 * 이름은 기획서에 있었고 파일도 있어서 다른 검사(`chatforeign.ts` 포함)는 하나도 안 걸렸다.
 *
 * 같은 모듈(Activity.ts 가 import 하는 모듈이 같은) 개발 완료 완성본에서 같은 별칭의 소리를 바이트로 묶어, **두 곳 넘게 쓴 판들이
 * 그 별칭을 쓴 완성본의 `SHARE` 이상(`AGREE` 개 이상)을 덮는데** 이번 소리가 그 판 어느 것도 아니면 짚는다.
 * 판을 하나로만 세면 짝 · 홀 두 판이 서로를 가렸다. 호마다 새로 녹음하는 자리는 판이 다 한 곳씩이라 안 걸린다.
 * 그리고 이번 소리의 **이름 주인(`homeOf`)이 다른 호**일 때만 짚는다 — 이 호 이름이면 이번 호를 위해 녹음한 것이고(인트로 · 문제 내레이션은 호마다 바뀐다),
 * 주인을 모르는 공통 이름은 가를 수 없다. 이름(확장자 빼고)이 같고 바이트만 다른 것은 다시 녹음한 판이라 뺀다.
 * 2026-11-04 개발 완료 941개에 돌려 보니 16개(1.7%)가 걸렸다. 이 둘을 안 거르면 50개(5%)였다. 야호 자리를 옛 줄로 되돌리면 잡는다.
 * 다른 과목은 안 본다. 파일을 못 찾은 완성본은 세지 않는다.
 *
 * 막지 않는다 — 일부러 바꾼 것일 수 있다. 사람이 들어 보고 정한다.
 *
 * Electron 을 import 하지 않는다(services 규칙).
 */

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { activities, hallDirs } from './hallwalk'
import { homeOf } from './planreuse'
import type { Forge } from './runtime'

/** 몇 개 · 얼마만큼의 완성본이 같은 파일이어야 「늘 같은 소리」로 보나 */
const AGREE = 3
const SHARE = 0.75

/** 견줄 이름 — 확장자 · 대소문자 · 눈에 안 보이는 글자(U+200B, 함정)를 뺀다 */
const stem = (rel: string): string =>
  path
    .basename(rel)
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
const monthOf = (code: string | null): string | null => (code && /M(\d\d)W/.exec(code)?.[1]) || null

const SOUND = /alias:\s*["']([^"']+)["']\s*,\s*src:\s*`\$\{RscSoundPath\}\/([^`]+)`/g

/** AssetTable 의 소리 별칭 → `sounds/` 아래 경로 */
function soundsOf(act: string): Map<string, string> {
  const out = new Map<string, string>()
  let text = ''
  try {
    text = fs.readFileSync(path.join(act, 'AssetTable.ts'), 'utf8')
  } catch {
    return out
  }
  for (const m of text.matchAll(SOUND)) if (!out.has(m[1])) out.set(m[1], m[2])
  return out
}

const hashes = new Map<string, string | null>()
function hashOf(file: string): string | null {
  if (!hashes.has(file)) {
    try {
      hashes.set(file, createHash('md5').update(fs.readFileSync(file)).digest('hex'))
    } catch {
      hashes.set(file, null)
    }
  }
  return hashes.get(file) ?? null
}

const moduleKey = (forge: Forge, act: string): string =>
  forge.survey
    .modulesOf(act)
    .map((r) => r.module)
    .sort()
    .join('+')

/**
 * @param act 이 학습코드의 액티비티 폴더(`<작업 폴더>/sparkon_mNN/src/activity/<코드>`)
 * @param pub 이 학습코드의 호 저장소 리소스 자리(`public/sparklab/<코드>`)
 * @returns `driver: SL_ko_301_s2_nar13.mp3 (같은 모듈 완성본 9개 가운데 8개는 driver.mp3)` 꼴
 */
export function fixedSounds(forge: Forge, code: string, act: string, pub: string): string[] {
  const key = moduleKey(forge, act)
  const mine = soundsOf(act)
  if (!key || !mine.size) return []
  hashes.clear() // 대화마다 새로 잰다 — 그새 파일이 바뀌었을 수 있다

  const work = path.resolve(act, '..', '..', '..', '..')
  const hallOf = new Map(hallDirs(work).map((h) => [h.month, h.dir]))
  // 별칭 → 완성본마다의 지문과 파일 이름
  const seen = new Map<string, { hash: string; file: string }[]>()
  for (const a of activities(work)) {
    if (a.finished !== true || a.code === code || a.code.slice(0, 2) !== code.slice(0, 2)) continue
    const dir = hallOf.get(a.month)
    if (!dir) continue
    const other = path.join(dir, 'src', 'activity', a.code)
    if (moduleKey(forge, other) !== key) continue
    for (const [alias, rel] of soundsOf(other)) {
      if (!mine.has(alias)) continue
      const hash = hashOf(path.join(dir, 'public', 'sparklab', a.code, 'sounds', rel))
      if (hash) seen.set(alias, [...(seen.get(alias) ?? []), { hash, file: path.basename(rel) }])
    }
  }

  const out: string[] = []
  for (const [alias, rel] of mine) {
    const home = monthOf(homeOf(stem(rel)))
    if (!home || home === monthOf(code)) continue
    const list = seen.get(alias) ?? []
    const count = new Map<string, number>()
    for (const x of list) count.set(x.hash, (count.get(x.hash) ?? 0) + 1)
    // 두 곳 넘게 쓴 판들 — 그 판의 파일 이름 하나씩
    const kept = [...count].filter(([, c]) => c >= 2)
    const n = kept.reduce((sum, [, c]) => sum + c, 0)
    if (n < AGREE || n < list.length * SHARE) continue
    const files = kept.map(([h]) => list.find((x) => x.hash === h)?.file ?? '')
    const hash = hashOf(path.join(pub, 'sounds', rel))
    if (hash && !kept.some(([h]) => h === hash) && !files.some((f) => stem(f) === stem(rel)))
      out.push(`${alias}: ${path.basename(rel)} (같은 모듈 완성본 ${list.length}개 가운데 ${n}개는 ${files.join(' 또는 ')})`)
  }
  return out
}
