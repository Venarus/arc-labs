import { useEffect, useRef } from 'react';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import type { Engine3D } from '../../engine/Engine3D';

export interface Engine3DViewportProps {
  engine: Engine3D;
  className?: string;
  style?: CSSProperties;
  /** Called when the engine cannot be mounted (for example when WebGL 2 is unavailable). */
  onMountError?: (error: unknown) => void;
  /** Overlays such as toolbars. They are rendered next to the canvas, not inside it. */
  children?: ReactNode;
}

/**
 * Hosts the 3D viewport of an engine instance.
 * The engine is mounted when the component appears and unmounted when it disappears; the
 * engine itself (project, selection, camera) outlives the component.
 */
export function Engine3DViewport({ engine, className, style, onMountError, children }: Engine3DViewportProps): ReactElement {
  const hostRef = useRef<HTMLDivElement>(null);
  const errorHandler = useRef(onMountError);
  errorHandler.current = onMountError;

  useEffect(() => {
    const host = hostRef.current;
    if (!host || engine.isDisposed) {
      return undefined;
    }
    try {
      engine.mount(host);
    } catch (error) {
      errorHandler.current?.(error);
      return undefined;
    }
    return () => {
      if (!engine.isDisposed) {
        engine.unmount();
      }
    };
  }, [engine]);

  return (
    <div className={className ? `notreda-viewport-frame ${className}` : 'notreda-viewport-frame'} style={style}>
      <div ref={hostRef} className="notreda-viewport" data-notreda-viewport="" />
      {children}
    </div>
  );
}
