/**
 * **대화로 만들기에서 Claude 가 읽기만 할 폴더** (2026-11-10, `chatprep.ts` 가 200줄을 넘어 뗐다).
 *
 * 쓰는 곳은 호 저장소의 그 학습코드 폴더뿐이다(`aisessionio.ts` 의 `Edit(./**)`). 여기 폴더는 `--add-dir` 로 읽기만 연다.
 * 대화 안에서 사람이 「읽어도 된다」고 해도 도구 권한은 안 바뀐다 — 찾을 곳은 앱이 처음부터 연다.
 *
 * Electron 을 import 하지 않는다(services 규칙).
 */

import fs from 'node:fs'
import path from 'node:path'
import { planDirs } from './chatmodule'
import { hoTypeDirs } from './chathotype'
import type { ChatCtx } from './chatprep'
import { hallDirs } from './hallwalk'

/**
 * 넓게 찾아볼 폴더 — 모든 호 저장소의 액티비티 코드 · 리소스 자리와 리소스 폴더 전체.
 * MAL2M09W4S3 대화가 바닷속 배경 · 잠수함 엔딩을 못 찾고 「권한이 없다」로 두 번 멈췄다 — 같은 주 다른 레벨(MAL1M09W4S3)에 있었다.
 * 원본 · 같은 모듈 완성본(개발 완료만)만 열면 모듈이 다르거나 아직 안 끝난 학습코드가 가진 배경 · 로티를 못 본다
 */
export function wideDirsOf(ctx: ChatCtx): { work: string; acts: string[]; pubs: string[]; rscRoot: string } {
  // pub = <작업 폴더>/sparkon_mNN/public/sparklab/<코드>
  const work = path.dirname(path.dirname(path.dirname(path.dirname(ctx.pub))))
  const halls = hallDirs(work)
  return {
    work,
    acts: halls.map((h) => path.join(h.dir, 'src', 'activity')).filter((d) => fs.existsSync(d)),
    pubs: halls.map((h) => path.join(h.dir, 'public', 'sparklab')).filter((d) => fs.existsSync(d)),
    rscRoot: path.dirname(ctx.rsc)
  }
}

/** Claude 가 읽기만 할 폴더 — 있는 것만 */
export function readDirsOf(ctx: ChatCtx): string[] {
  const wide = wideDirsOf(ctx)
  const dirs = [
    ctx.rsc,
    ctx.origin.act,
    ctx.origin.rsc,
    ...ctx.others.flatMap((o) => [o.act, o.rsc]),
    ctx.moduleDir,
    path.dirname(ctx.specFile),
    ...planDirs(ctx.planModule),
    ...hoTypeDirs(ctx.hoType),
    ...wide.acts,
    ...wide.pubs,
    wide.rscRoot
  ]
  return [...new Set(dirs)].filter((d) => d && fs.existsSync(d))
}
