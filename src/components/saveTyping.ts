/** Saves what is still being typed: leaving the field saves it, and not every tap leaves the field. */
export function saveTyping() {
  const field = document.activeElement
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.blur()
}
