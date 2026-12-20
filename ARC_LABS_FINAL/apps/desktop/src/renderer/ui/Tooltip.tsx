import { useEffect, useLayoutEffect, useRef, useState } from 'react';

interface Tip {
  text: string;
  x: number;
  y: number;
  below: boolean;
}

/**
 * One shared tooltip for every element carrying a `data-tip` attribute.
 * Event delegation keeps the cost independent of the number of controls.
 */
export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null);
  const element = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current: Element | null = null;
    const hide = (): void => {
      current = null;
      clearTimeout(timer);
      setTip(null);
    };
    const onPointerOver = (event: PointerEvent): void => {
      const target = event.target instanceof Element ? event.target.closest('[data-tip]') : null;
      if (target === current) return;
      clearTimeout(timer);
      setTip(null);
      current = target;
      if (!target) return;
      timer = setTimeout(() => {
        const text = target.getAttribute('data-tip');
        if (!text || !target.isConnected) return;
        const rect = target.getBoundingClientRect();
        const below = rect.top < 72;
        setTip({ text, x: rect.left + rect.width / 2, y: below ? rect.bottom + 6 : rect.top - 6, below });
      }, 450);
    };
    document.addEventListener('pointerover', onPointerOver);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('keydown', hide, true);
    document.addEventListener('scroll', hide, true);
    window.addEventListener('blur', hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerover', onPointerOver);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('keydown', hide, true);
      document.removeEventListener('scroll', hide, true);
      window.removeEventListener('blur', hide);
    };
  }, []);

  // Keep the tooltip inside the window.
  useLayoutEffect(() => {
    const node = element.current;
    if (!node || !tip) return;
    const half = node.offsetWidth / 2;
    const x = Math.min(window.innerWidth - half - 6, Math.max(half + 6, tip.x));
    node.style.left = `${x}px`;
    node.style.top = `${tip.y}px`;
  }, [tip]);

  if (!tip) return null;
  return (
    <div ref={element} className={`nl-tooltip${tip.below ? ' nl-tooltip--below' : ''}`} role="tooltip">
      {tip.text}
    </div>
  );
}
