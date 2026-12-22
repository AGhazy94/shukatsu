/** After a change that makes this a new page to the user: back to the top, with focus on the title so it is announced. */
export function moveToTitle() {
  window.scrollTo(0, 0);
  document.querySelector<HTMLElement>("main h1")?.focus({ preventScroll: true });
}
