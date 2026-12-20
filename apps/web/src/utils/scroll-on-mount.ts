/** A ref that scrolls its element to the top once, when it mounts; module-level so a re-render does not scroll again. */
export const scrollOnMount = (element: HTMLElement | null) => {
  element?.scrollIntoView({ block: "start" });
};
