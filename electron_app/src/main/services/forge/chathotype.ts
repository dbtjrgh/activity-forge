/**
 * **영어 칸의 호별 유형을 대화가 먼저 확인한다** (2026-11-17).
 *
 * 영어는 같은 칸을 호마다 두 모듈이 번갈아 맡는다(Create Word Lv2 — 행성 찾기 CreateWordLv2 · 인형 뽑기 E36).
 * 배치표는 9-29 모듈표의 「1 · 3 · 5 · 7호면 이 모듈」로 적었는데 순서가 중간에 바뀐다 — 10호(M09)에서
 * ENL2M09W1S3(E09 → E33) · ENL2M09W3S2(CreateWordLv2 → E36)가 틀렸고, 사람이 받을 리소스를 보고서야 알았다.
 * 정본은 그 활동 기획서 앞쪽의 **호별 사용 유형 표**다(01호 My Feelings 행성 찾기 · 02호 Pretty colors 인형 뽑기 …, 「NN호」는 M 번호).
 * 그 표를 `pdftotext -enc UTF-8` 로 읽어 호마다 유형을 얻고, 같은 칸 앞 호들이 실제로 쓴 모듈과 맞대어 **이 호 유형을 쓴 앞 호의 모듈**을 셈한다.
 * 그것이 배치표 모듈과 다르면 사람에게 굵게 알리고 Claude 가 만들기 전에 묻게 한다(수학의 기획서 1쪽 모듈 `chatmodule.ts` 와 같은 자리).
 * 표를 못 읽으면 그 쪽 그림과 앞 호 기록을 주고 Claude 가 보게 한다.
 * 배치표를 바꾸는 것은 사람 몫이다 — 여기서는 알리고 묻게만 한다.
 *
 * 앞 호가 한 모듈만 썼으면(붙박이 칸) 아무것도 안 한다.
 *
 * Electron 을 import 하지 않는다(services 규칙).
 */

import fs from 'node:fs'
import path from 'node:path'
import type { ChatCtx } from './chatprep'
import { pagePng, pageText, poppler } from './poppler'
import type { Forge } from './runtime'
import { plansOf } from './shot'

/** 호별 표를 찾아볼 앞쪽 쪽수 — 표지 · 이력 다음(Create Word 는 3쪽) */
const PAGES = 8
/** 표 제목 — 「Lv2. Create Word 호별 사용 유형」 */
const TYPE_PAGE = /호별\s*사용\s*유형/
/** 제목이 없는 판도 호 줄은 있다 — 「09호 Wonderful Weather」 */
const HO_ROW = /^\s*(0[1-9]|1[0-2])\s*호?\s+[A-Za-z]/gm
const HO_ROWS_MIN = 6
/** 표 한 줄 — 「09호 Wonderful Weather     인형 뽑기」. 칸 사이는 빈칸 둘 넘게, 첫 줄 끝에는 「유형1. …」 칸이 더 붙는다 */
// poppler 판마다 「01호 My Feelings」 · 「01 호   My Feelings」로 빈칸이 다르다 — 호 뒤 나머지를 빈칸 둘로 가른다
const ROW = /^\s*(\d\d)\s*호\s+(.*)$/

export type HoType = {
  /** 같은 칸 앞 호들이 쓴 모듈 — M 번호 차례 */
  history: { issue: string; module: string }[]
  /** 호별 표 쪽 — 못 찾았으면 null */
  page: { plan: string; page: number; image: string } | null
  /** 표에서 읽은 이 호 유형과 그 유형을 쓴 앞 호들의 모듈 — 하나로 모이면 `module`, 못 읽었으면 null */
  read: { type: string; module: string; peers: string[] } | null
}

/** 표 글에서 호마다 유형 — 「NN호」는 M 번호다 */
function typesOf(text: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const line of text.split(/\r?\n/)) {
    const m = ROW.exec(line)
    if (!m) continue
    // [제목, 유형, (첫 줄만) 「유형1. …」]
    const cols = (m[2] ?? '').trim().split(/\s{2,}/)
    if (cols[1]) out.set(m[1] as string, cols[1].trim())
  }
  return out
}

/** 그 쪽이 호별 표인가 */
const isTypePage = (text: string): boolean => TYPE_PAGE.test(text) || (text.match(HO_ROW)?.length ?? 0) >= HO_ROWS_MIN

/** 이 학습코드 기획서에서 호별 표 쪽을 찾아 그림으로 — 못 찾으면 null */
function typePageOf(forge: Forge, code: string, rsc: string): { page: NonNullable<HoType['page']>; text: string } | null {
  if (!poppler().tools.length) return null
  for (const f of plansOf(rsc)) {
    const file = path.join(rsc, f)
    for (let p = 1; p <= PAGES; p++) {
      const got = pageText(file, p)
      if ('why' in got) break
      if (!isTypePage(got.text)) continue
      const out = path.join(forge.paths.REPO_ROOT, '_recipe', '_planpage')
      fs.mkdirSync(out, { recursive: true })
      const image = pagePng(file, p, path.join(out, `${code}-hotype-${p}`))
      return image ? { page: { plan: file, page: p, image }, text: got.text } : null
    }
  }
  return null
}

/** 영어이고 앞 호들이 이 칸을 두 모듈 넘게 만들었으면 그 기록과 호별 표 쪽 — 아니면 null */
export function hoTypeOf(forge: Forge, code: string, rsc: string): HoType | null {
  const m = /^EN(L\dM(\d\d)W\dS\d)$/.exec(code)
  if (!m) return null
  // ENL2M09W3S2 → L2W3S2
  const slot = `L${code[3]}W${code[8]}S${code[10]}`
  const history = forge.layout
    .scanCells('EN')
    // M11(6호 방학호) · M12 는 칸 짜임이 달라 견주지 않는다 — 호별 표도 01~10호다
    .filter((c) => c.slot === slot && c.issue !== m[2] && c.issue <= '10' && c.module)
    // 한 학습코드가 같은 모듈을 두 번 들이면 「E39+E39」로 온다
    .map((c) => ({ issue: c.issue, module: [...new Set(c.module.split('+'))].join('+') }))
    .sort((a, b) => a.issue.localeCompare(b.issue))
  if (new Set(history.map((h) => h.module)).size < 2) return null
  const got = typePageOf(forge, code, rsc)
  const types = got ? typesOf(got.text) : new Map<string, string>()
  const type = types.get(m[2])
  let read: HoType['read'] = null
  if (type) {
    const peers = history.filter((h) => types.get(h.issue) === type)
    const mods = [...new Set(peers.map((h) => h.module))]
    if (mods.length === 1) read = { type, module: mods[0] as string, peers: peers.map((h) => `M${h.issue}`) }
  }
  return { history, page: got?.page ?? null, read }
}

/** 읽기 폴더에 더할 것 — 호별 표 그림 자리 */
export const hoTypeDirs = (t: HoType | null | undefined): string[] => (t?.page ? [path.dirname(t.page.image)] : [])

/** 대화 칸 첫 글 — 사람이 봐야 한다 */
export function hoTypeSaid(c: ChatCtx): string {
  const t = c.hoType
  if (!t) return ''
  const mods = [...new Set(t.history.map((h) => h.module))].join(', ')
  if (t.read && t.read.module !== c.module)
    return `**기획서 호별 유형 표에서 이 호는 「${t.read.type}」이고, 같은 유형인 ${t.read.peers.join(' · ')} 은 ${t.read.module} 모듈입니다. 배치표는 ${c.module} 모듈입니다.** Claude 가 만들기 전에 어느 모듈로 할지 묻습니다. 배치표를 바꾸면 대화를 처음부터 다시 시작해 주세요.`
  if (t.read) return `기획서 호별 유형 표에서 이 호는 「${t.read.type}」이고 배치표 모듈(${c.module})과 맞습니다.`
  return t.page
    ? `앞 호들이 이 칸을 호마다 다른 모듈(${mods})로 만들었습니다. Claude 가 기획서 ${t.page.page}쪽 호별 유형 표로 이 호 모듈을 먼저 확인합니다.`
    : `**앞 호들이 이 칸을 호마다 다른 모듈(${mods})로 만들었는데, 기획서에서 호별 유형 표를 찾지 못했습니다.** 배치표 모듈(${c.module})이 맞는지 기획서로 확인해 주세요.`
}

/** 첫 지시 — 기획서 · 배치표 모듈 글(`planLines`) 바로 뒤에 둔다 */
export function hoTypeLines(c: ChatCtx): string[] {
  const t = c.hoType
  if (!t) return []
  const issue = c.code.slice(5, 7)
  const rel = (x: string): string => x.split(path.sep).join('/')
  return [
    '',
    '## 이 호의 활동 유형을 기획서 호별 표로 먼저 확인한다',
    `같은 칸을 앞 호들이 호마다 다른 모듈로 만들었다. 앱이 받은 배치표 모듈 ${c.module} 은 「몇 호면 이 모듈」 규칙으로 짐작한 것이라 틀릴 수 있다(10호 ENL2M09W1S3 · W3S2 가 틀렸다).`,
    `- 앞 호가 쓴 모듈: ${t.history.map((h) => `M${h.issue}=${h.module}`).join(' · ')}`,
    ...(t.read
      ? [
          `- 기획서 호별 유형 표(${t.page ? `${rel(t.page.plan)} ${t.page.page}쪽` : '기획서'})를 앱이 읽었다: 이 호(M${issue})는 「${t.read.type}」. 같은 유형인 ${t.read.peers.join(' · ')} 이 ${t.read.module} 모듈이다.`,
          t.read.module === c.module
            ? `- 배치표 모듈 ${c.module} 과 맞다. 묻지 않고 만든다.`
            : `- **배치표 모듈 ${c.module} 과 다르다.** 만들기 전에 ask 로 먼저 묻는다. ${t.read.module} · ${c.module} 두 모듈을 고를 답으로 두고 표의 그 줄을 질문에 적는다. ${t.read.module} 로 정해지면 같은 유형 앞 호(${t.read.peers.join(' · ')}) 완성본을 원본처럼 본다(모든 호 저장소는 읽기로 열려 있다).`
        ]
      : t.page
      ? [
          `- 호별 유형 표: ${rel(t.page.image)} (기획서 ${rel(t.page.plan)} ${t.page.page}쪽) — Read 로 연다. 앱이 표 글을 읽지 못했다`,
          `- 표의 「NN호」는 M 번호다. 이 학습코드는 M${issue} 이라 「${issue}호」 줄을 본다. 같은 유형 이름의 앞 호가 쓴 모듈이 이 호 모듈이다.`,
          `- 그 모듈이 ${c.module} 과 다르면 만들기 전에 ask 로 먼저 묻는다. 두 모듈을 고를 답으로 두고, 표의 그 줄(호 · 제목 · 유형)과 같은 유형을 쓴 앞 호를 질문에 적는다. 같으면 묻지 않고 만든다.`
        ]
      : [
          `- 기획서에서 호별 유형 표 쪽을 찾지 못했다. 기획서 앞쪽(3쪽 안팎)을 Read 로 열어 「${issue}호」 줄의 유형을 찾는다.`,
          `- 찾았는데 ${c.module} 과 다른 유형이면 만들기 전에 ask 로 묻는다. 못 찾았으면 ${c.module} 로 만들고, 끝 보고 맨 앞에 굵게 「호별 유형 표로 모듈을 확인하지 못했다」고 적는다.`
        ])
  ]
}
