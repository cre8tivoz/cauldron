import { useEffect, useRef, useState } from 'react';

type Props = {
  site: CauldronSite | null;
  direction: CauldronDirectionSummary | null;
  selection?: CauldronSelection | null;
  onApplyAttribute?: (name: string, value: string | null) => void;
};

export function AssetTray({
  site,
  direction: _direction,
  selection,
  onApplyAttribute,
}: Props) {
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const siteRootRef = useRef<string | null>(site?.root ?? null);
  siteRootRef.current = site?.root ?? null;
  const onApplyAttributeRef = useRef(onApplyAttribute);
  onApplyAttributeRef.current = onApplyAttribute;
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleFile = (file: File) => {
    const isImage = file.type
      ? file.type.startsWith('image/')
      : /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(file.name);
    if (!isImage) {
      setStatusMessage('Please choose an image file (PNG, JPG, SVG, WebP).');
      return;
    }
    const originSiteRoot = site?.root ?? null;
    const originSelectionId = selection?.name === 'img' ? selection.id : null;
    const reader = new FileReader();
    reader.onerror = () => {
      if (!mountedRef.current || siteRootRef.current !== originSiteRoot) return;
      const problem = `Could not read ${file.name}.`;
      console.error(problem, reader.error);
      setStatusMessage(problem);
    };
    reader.onload = async () => {
      if (!mountedRef.current || siteRootRef.current !== originSiteRoot) return;
      try {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const commaIndex = result.indexOf(',');
        const base64 = commaIndex === -1 ? '' : result.slice(commaIndex + 1);
        if (!base64) {
          const problem = `Could not read image data from ${file.name}.`;
          console.error(problem);
          setStatusMessage(problem);
          return;
        }
        const res = await window.cauldron.saveAssetImage({
          fileName: file.name,
          base64,
        });
        if (!mountedRef.current || siteRootRef.current !== originSiteRoot) {
          return;
        }
        if (res.ok) {
          setStatusMessage(`Saved ${file.name} to ${res.relativePath}`);
          const activeSel = selectionRef.current;
          if (
            originSelectionId !== null &&
            activeSel?.id === originSelectionId &&
            activeSel.name === 'img' &&
            onApplyAttributeRef.current
          ) {
            onApplyAttributeRef.current('src', res.relativePath);
          }
        } else {
          const problem = res.problem ?? 'Failed to save asset.';
          console.error(problem);
          setStatusMessage(problem);
        }
      } catch (error) {
        if (!mountedRef.current || siteRootRef.current !== originSiteRoot) {
          return;
        }
        const detail = error instanceof Error ? error.message : String(error);
        const problem = `Failed to save asset: ${detail}`;
        console.error(problem);
        setStatusMessage(problem);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  return (
    <div className="asset-tray-container">
      <div className="asset-tray-head">
        <span className="asset-tray-title">Site Images</span>
        <span className="asset-tray-caption">
          Upload images directly into your site&apos;s{' '}
          <code className="mono">public/images/</code> folder.
        </span>
      </div>

      {statusMessage && (
        <div className="notice asset-tray-notice" role="status">
          {statusMessage}
        </div>
      )}

      {/* Drag & Drop Target for local files */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        tabIndex={-1}
        aria-hidden="true"
        className="hidden"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (file) {
            handleFile(file);
          }
        }}
      />
      <div
        role="button"
        tabIndex={0}
        aria-label="Upload an image into public/images"
        className="asset-dropzone"
        data-dragging={isDragging}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setIsDragging(false);
          }
        }}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.repeat) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
      >
        <div className="asset-dropzone-title">
          Drag an image here, or click to upload
        </div>
        <div className="asset-dropzone-hint">
          Saved directly into <code className="mono">public/images/</code>
        </div>
      </div>
    </div>
  );
}
