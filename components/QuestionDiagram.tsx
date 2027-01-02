import React, { useState, useEffect } from 'react';
import { RotateCw, ZoomIn, X } from 'lucide-react';
import { useBackHandler } from '../hooks/useBackHandler';

interface DiagramImageProps {
  src: string;
  alt: string;
  compact?: boolean;
  label?: string;
}

const DiagramImageBox: React.FC<DiagramImageProps> = ({
  src,
  alt,
  compact = false,
  label,
}) => {
  const [hasError, setHasError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [isZoomed, setIsZoomed] = useState(false);
  useBackHandler(() => { setIsZoomed(false); return true; }, isZoomed);

  // Reset error state whenever the src changes
  useEffect(() => {
    setHasError(false);
    setRetryCount(0);
    setIsZoomed(false);
  }, [src]);

  if (!src) return null;

  const handleRetry = (e: React.MouseEvent) => {
    e.stopPropagation();
    setHasError(false);
    setRetryCount(c => c + 1);
  };

  return (
    <>
      <div
        onClick={e => e.stopPropagation()}
        className={`w-full bg-white rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-xs ${
          compact ? 'my-2 p-2' : 'my-4 p-3'
        }`}
      >
        {label && (
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5 px-1">
            {label}
          </div>
        )}

        {hasError ? (
          <div className="flex flex-col items-center justify-center py-5 px-4 gap-2 text-center bg-slate-50 rounded-lg border border-dashed border-slate-200">
            <p className="text-xs font-medium text-slate-500">
              Diagram could not be loaded.
            </p>
            <button
              type="button"
              onClick={handleRetry}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold hover:bg-slate-700 active:scale-95 transition-all"
            >
              <RotateCw size={12} />
              Retry
            </button>
          </div>
        ) : (
          <div
            onClick={e => {
              e.stopPropagation();
              setIsZoomed(true);
            }}
            className="relative group cursor-zoom-in flex items-center justify-center bg-white"
            role="button"
            tabIndex={0}
            aria-label={`Tap to zoom ${alt}`}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setIsZoomed(true);
              }
            }}
          >
            <img
              key={retryCount}
              src={src}
              alt={alt}
              decoding="async"
              onError={() => setHasError(true)}
              className={`w-full max-w-full object-contain mx-auto select-none ${
                compact ? 'max-h-36 sm:max-h-48' : 'max-h-64 sm:max-h-80'
              }`}
            />
            <span className="absolute bottom-1.5 right-1.5 bg-slate-900/75 text-white text-[10px] font-bold px-2 py-1 rounded-md flex items-center gap-1 opacity-85 group-hover:opacity-100 transition-opacity pointer-events-none">
              <ZoomIn size={11} />
              Zoom
            </span>
          </div>
        )}
      </div>

      {isZoomed && !hasError && (
        <div
          onClick={e => {
            e.stopPropagation();
            setIsZoomed(false);
          }}
          className="fixed inset-0 z-[120] bg-black/85 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={alt}
        >
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              setIsZoomed(false);
            }}
            aria-label="Close zoomed diagram"
            className="fixed top-4 right-4 z-[121] w-10 h-10 rounded-full bg-white text-slate-900 flex items-center justify-center shadow-lg hover:bg-slate-100 active:scale-95 transition-transform"
          >
            <X size={20} />
          </button>

          <div
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl p-3 sm:p-4 max-w-3xl w-full max-h-[88dvh] flex items-center justify-center shadow-2xl overflow-auto"
          >
            <img
              src={src}
              alt={alt}
              className="w-full max-w-full max-h-[80dvh] object-contain"
            />
          </div>
        </div>
      )}
    </>
  );
};

/**
 * Ensures SVG text renders properly inside an <img> data URI while NEVER inserting SVG as HTML.
 */
export function buildSvgDataUri(rawSvg: string): string {
  const trimmed = rawSvg.trim();
  const normalized =
    trimmed.startsWith('<svg') && !/\bxmlns=/.test(trimmed)
      ? trimmed.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
      : trimmed;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(normalized)}`;
}

interface QuestionDiagramProps {
  diagramSvg?: string | null;
  diagramUrl?: string | null;
  compact?: boolean;
  alt?: string;
}

export const QuestionDiagram: React.FC<QuestionDiagramProps> = ({
  diagramSvg,
  diagramUrl,
  compact = false,
  alt = 'Question diagram',
}) => {
  const svgTrimmed = diagramSvg ? String(diagramSvg).trim() : '';
  const urlTrimmed = diagramUrl ? String(diagramUrl).trim() : '';

  // Priority: diagram_svg over diagram_url
  const resolvedSrc = svgTrimmed
    ? buildSvgDataUri(svgTrimmed)
    : urlTrimmed || '';

  if (!resolvedSrc) return null;

  return <DiagramImageBox src={resolvedSrc} alt={alt} compact={compact} />;
};

interface OptionDiagramProps {
  optionDiagramUrl?: string | null;
  compact?: boolean;
}

export const OptionDiagram: React.FC<OptionDiagramProps> = ({
  optionDiagramUrl,
  compact = false,
}) => {
  const src = optionDiagramUrl ? String(optionDiagramUrl).trim() : '';
  if (!src) return null;

  return (
    <DiagramImageBox
      src={src}
      alt="Options diagram (A to D)"
      compact={compact}
      label="Options Figure (A – D)"
    />
  );
};
