let pressed = false;
window.addEventListener(
  "pointerdown",
  () => {
    pressed = true;
  },
  true,
);
for (const end of ["pointerup", "pointercancel"])
  window.addEventListener(
    end,
    () => {
      pressed = false;
    },
    true,
  );

/** Runs now, or while a pointer is down once it lifts: a change in between moves what is being pressed, and the click misses it. */
export function afterPress(run: () => void) {
  if (!pressed) return run();
  const done = () => {
    window.removeEventListener("pointerup", done);
    window.removeEventListener("pointercancel", done);
    run();
  };
  window.addEventListener("pointerup", done);
  window.addEventListener("pointercancel", done);
}
