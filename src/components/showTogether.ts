/** The space that the styles keep free at the top and bottom of the page when something is scrolled into view. */
function visiblePart() {
  const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(document.documentElement)
  return window.innerHeight - (parseFloat(scrollPaddingTop) || 0) - (parseFloat(scrollPaddingBottom) || 0)
}

/** Brings the element into view, together with the title above it where both fit. Scrolls no further than it has to. */
export function showTogether(title: HTMLElement | null, element: HTMLElement) {
  const height = title ? element.getBoundingClientRect().bottom - title.getBoundingClientRect().top : Infinity
  // jsdom has no scrollIntoView.
  if (height <= visiblePart()) title!.scrollIntoView?.({ block: 'nearest' })
  element.scrollIntoView?.({ block: 'nearest' })
}
