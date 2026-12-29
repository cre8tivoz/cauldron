import { useLayoutEffect, useRef, useState } from 'react';

/** Scale the viewport, not the layout. A section's media queries still see its intended width. */
export function LibrarySpecimen({
  html,
  src,
  title,
  width = 768,
  height = 420,
  passive = false,
  interactive = false,
  fitHeight = false,
}: {
  html?: string;
  src?: string;
  title: string;
  width?: number;
  height?: number;
  passive?: boolean;
  interactive?: boolean;
  fitHeight?: boolean;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useLayoutEffect(() => {
    const element = stage.current;
    if (!element) return;
    // Only fit height when the parent has a fixed frame (such as grid cards).
    // In an auto-height detail canvas, reading parentElement.clientHeight feeds
    // back the specimen's own previous height and prevents widening from scaling back up.
    const resize = () => {
      const byWidth = element.clientWidth / width;
      if (fitHeight) {
        const available = element.parentElement?.clientHeight ?? 0;
        const byHeight = available > 0 ? available / height : 1;
        setScale(Math.max(0.1, Math.min(1, byWidth, byHeight)));
      } else {
        setScale(Math.max(0.1, Math.min(1, byWidth)));
      }
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    if (fitHeight && element.parentElement) {
      observer.observe(element.parentElement);
    }
    return () => observer.disconnect();
  }, [width, height, fitHeight]);
  return (
    <div
      className="library-specimen"
      ref={stage}
      inert={passive}
      style={{ height: height * scale }}
    >
      <iframe
        title={title}
        src={src}
        srcDoc={src ? undefined : (html ?? '')}
        sandbox={interactive && !passive ? 'allow-scripts' : ''}
        loading={passive ? 'lazy' : 'eager'}
        tabIndex={passive ? -1 : undefined}
        style={{ width, height, transform: `scale(${scale})` }}
      />
    </div>
  );
}
