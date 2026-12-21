// A cross-fade for a canvas that is about to change at once: a copy of what it shows now is laid
// over it and fades out over `ms`, then goes, so the new picture fades in underneath. Works for
// a 2D canvas, and for a WebGL one straight after it has rendered.

export function fadeFrom(canvas: HTMLCanvasElement, ms: number): void {
  const parent = canvas.parentElement;
  if (!parent || ms <= 0) return;
  const copy = document.createElement('canvas');
  copy.width = canvas.width;
  copy.height = canvas.height;
  copy.className = canvas.className;
  copy.setAttribute('aria-hidden', 'true');
  copy.style.pointerEvents = 'none';
  copy.style.opacity = '1';
  copy.style.transition = `opacity ${ms}ms ease-in-out`;
  copy.getContext('2d')?.drawImage(canvas, 0, 0);
  parent.insertBefore(copy, canvas.nextSibling);
  void copy.offsetWidth;
  copy.style.opacity = '0';
  setTimeout(() => copy.remove(), ms + 60);
}
