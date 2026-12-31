import { ChangeSet, Text, type ChangeSpec } from '@codemirror/state'

/** The part that differs, without the text both have at the start and the end */
function changedPart(before: string, after: string, offset = 0): ChangeSpec[] {
  if (before === after) return []
  const most = Math.min(before.length, after.length)
  let start = 0
  while (start < most && before[start] === after[start]) start++
  let end = 0
  while (end < most - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++
  return [{ from: offset + start, to: offset + before.length - end, insert: after.slice(start, after.length - end) }]
}

/** Small changes that turn one text into the other, so cursors stay in place. Both use \n. */
export function changesBetween(before: string, after: string): ChangeSpec[] {
  const from = before.split('\n')
  const to = after.split('\n')
  if (from.length !== to.length) return changedPart(before, after)
  let offset = 0
  return from.flatMap((line, i) => {
    const change = changedPart(line, to[i], offset)
    offset += line.length + 1
    return change
  })
}

/** Puts what changed from `base` to `theirs` into `mine`, which was changed from the same base. All use \n. */
export function mergeText(base: string, mine: string, theirs: string): string {
  const ours = ChangeSet.of(changesBetween(base, mine), base.length)
  const other = ChangeSet.of(changesBetween(base, theirs), base.length)
  return other.map(ours).apply(Text.of(mine.split('\n'))).toString()
}
