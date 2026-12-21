import { useEffect, useRef } from 'react';
import { MAX_PIXEL_RATIO } from './scene/layout.ts';
import { paintBackdrop } from './scene/backdrop.ts';

/** Sizes a canvas to its CSS box at the device pixel ratio; returns the CSS size. */
function fitCanvas(canvas: HTMLCanvasElement): { w: number; h: number; ratio: number } {
  const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  canvas.width = Math.max(1, Math.round(w * ratio));
  canvas.height = Math.max(1, Math.round(h * ratio));
  return { w, h, ratio };
}

/** The four screen layers, back to front: backdrop, stage, overlay, controls. */
export function App() {
  const backdrop = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const paint = () => {
      const canvas = backdrop.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      const { w, h, ratio } = fitCanvas(canvas);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      paintBackdrop(ctx, w, h);
      if (stage.current) fitCanvas(stage.current);
    };
    paint();
    window.addEventListener('resize', paint);
    return () => window.removeEventListener('resize', paint);
  }, []);

  return (
    <main className="app">
      <canvas ref={backdrop} className="layer backdrop" aria-hidden="true" />
      <canvas ref={stage} className="layer stage" aria-hidden="true" />
      <svg className="layer overlay" aria-hidden="true" />
      <div className="layer controls">
        <h1 className="visually-hidden">Snowflake</h1>
        <p className="visually-hidden">Cut the paper. Then unfold it.</p>
      </div>
    </main>
  );
}
