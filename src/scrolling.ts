const AT_MOST = 2000; // milliseconds
const BY_HAND = ["wheel", "touchstart", "pointerdown", "keydown"];

/** Scroll there, also while the page still grows because its lists are on their way. Ends after
 * a moment, or once you scroll yourself. Returns how to end it before. */
export function keepScrolledTo(top: number): () => void {
  scrollTo(0, top);
  if (top === 0) return () => {};
  const observer = new ResizeObserver(() => scrollTo(0, top));
  const timer = setTimeout(stop, AT_MOST);
  function stop() {
    observer.disconnect();
    clearTimeout(timer);
    for (const event of BY_HAND) removeEventListener(event, stop);
  }
  observer.observe(document.body);
  for (const event of BY_HAND) addEventListener(event, stop, { passive: true });
  return stop;
}
