/** Opens the share sheet where the file can be shared, and downloads it everywhere else. */
export async function shareFile(content: string, name: string, type: string) {
  const file = new File([content], name, { type })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      return await navigator.share({ files: [file] })
    } catch (e) {
      // The user closed the share sheet.
      if ((e as Error).name === 'AbortError') return
      console.error(e)
    }
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = name
  link.click()
  // Not at once: the browser may not have read the file yet.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}
