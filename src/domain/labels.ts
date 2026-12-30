/** One label per exercise, numbered from its second appearance so that button names stay unique. */
export function exerciseLabels(exerciseIds: string[], names: Map<string, string>): string[] {
  return exerciseIds.map((id, index) => {
    const name = names.get(id) ?? 'Unknown exercise'
    const nth = exerciseIds.slice(0, index + 1).filter((other) => other === id).length
    return nth > 1 ? `${name} (${nth})` : name
  })
}
