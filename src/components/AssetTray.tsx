import { useEffect, useState, useRef } from 'react';
import { Button } from './ui/button';
import { Toggle } from './ui/toggle';

type Props = {
  site: CauldronSite | null;
  direction: CauldronDirectionSummary | null;
  selection?: CauldronSelection | null;
  onApplyAttribute?: (name: string, value: string | null) => void;
};

export function AssetTray({
  site: _site,
  direction,
  selection,
  onApplyAttribute,
}: Props) {
  const [photos, setPhotos] = useState<CauldronStockPhoto[]>([]);
  const [loading, setLoading] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const fetchPhotos = async (searchQuery = '', dirId?: string) => {
    setLoading(true);
    try {
      const results = await window.cauldron.stockPhotos(
        searchQuery,
        dirId || undefined,
      );
      setPhotos(results);
    } catch {
      // Fallback
      setPhotos([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchPhotos('', direction?.id);
  }, [direction?.id]);

  const handleFile = (file: File) => {
    const isImage = file.type
      ? file.type.startsWith('image/')
      : /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(file.name);
    if (!isImage) {
      setStatusMessage('Please choose an image file (PNG, JPG, SVG, WebP).');
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => {
      const problem = `Could not read ${file.name}.`;
      console.error(problem, reader.error);
      setStatusMessage(problem);
    };
    reader.onload = async () => {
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
        if (res.ok) {
          setStatusMessage(`Saved ${file.name} to ${res.relativePath}`);
          if (selection && onApplyAttribute && selection.name === 'img') {
            onApplyAttribute('src', res.relativePath);
          }
        } else {
          const problem = res.problem ?? 'Failed to save asset.';
          console.error(problem);
          setStatusMessage(problem);
        }
      } catch (error) {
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

  const handleSavePhotoToSite = async (photo: CauldronStockPhoto) => {
    setStatusMessage(`Importing ${photo.title}…`);
    try {
      const res = await window.cauldron.saveStockPhoto({
        photoId: photo.id,
        url: photo.fullUrl,
      });
      if (res.ok) {
        setStatusMessage(`Saved to ${res.relativePath}`);
        if (selection && onApplyAttribute && selection.name === 'img') {
          onApplyAttribute('src', res.relativePath);
        }
      } else {
        const problem = res.problem ?? 'Import failed.';
        console.error(problem);
        setStatusMessage(problem);
      }
    } catch (e) {
      const problem = `Download failed: ${e instanceof Error ? e.message : String(e)}`;
      console.error(problem);
      setStatusMessage(problem);
    }
  };

  // Derive categories
  const categories = [
    'All',
    ...Array.from(new Set(photos.map((p) => p.category))),
  ];
  const displayedPhotos =
    categoryFilter === 'All'
      ? photos
      : photos.filter((p) => p.category === categoryFilter);

  return (
    <div className="asset-tray-container">
      <div className="asset-tray-head">
        <span className="asset-tray-title">Photography &amp; Assets</span>
        <span className="asset-tray-caption">
          Local asset management (stock photography is coming soon).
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

      {/* Greyed-out Stock Photos & Live Search section with COMING SOON overlay */}
      <div aria-disabled="true" className="asset-coming-soon">
        <div aria-hidden="true" className="asset-coming-soon-inner">
          <div className="asset-stock-head">
            <span className="asset-stock-title">Stock Photography</span>
            <div className="asset-stock-search">
              <input
                type="text"
                tabIndex={-1}
                readOnly
                placeholder="Search Unsplash &amp; Pexels photos…"
                className="asset-stock-search-input"
              />
              <Button
                tabIndex={-1}
                disabled
                variant="outline"
                size="sm"
                type="button"
              >
                Search
              </Button>
            </div>
          </div>

          {categories.length > 1 && (
            <div className="asset-category-strip">
              {categories.map((cat) => (
                <Toggle
                  key={cat}
                  type="button"
                  variant="outline"
                  size="sm"
                  tabIndex={-1}
                  disabled
                  className="rounded-full px-2"
                  pressed={categoryFilter === cat}
                  onPressedChange={() => setCategoryFilter(cat)}
                >
                  {cat}
                </Toggle>
              ))}
            </div>
          )}

          {loading ? (
            <p className="hint asset-tray-loading">
              Loading stock photography…
            </p>
          ) : displayedPhotos.length > 0 ? (
            displayedPhotos.map((photo) => (
              <div key={photo.id} className="asset-photo-card">
                <img
                  src={photo.thumbUrl}
                  alt={photo.title}
                  loading="lazy"
                  className="asset-photo-thumb"
                />
                <div className="asset-photo-actions">
                  <Button
                    tabIndex={-1}
                    disabled
                    variant="outline"
                    size="sm"
                    type="button"
                    className="flex-1"
                    onClick={() => void handleSavePhotoToSite(photo)}
                  >
                    Save to /images/
                  </Button>
                  {selection &&
                    onApplyAttribute &&
                    selection.name === 'img' && (
                      <Button
                        tabIndex={-1}
                        disabled
                        size="sm"
                        type="button"
                        onClick={() => {
                          onApplyAttribute('src', photo.fullUrl);
                          setStatusMessage(`Applied ${photo.title} to image.`);
                        }}
                      >
                        Set as img src
                      </Button>
                    )}
                </div>
              </div>
            ))
          ) : (
            <div className="asset-skeleton-grid">
              {[1, 2, 3, 4].map((slot) => (
                <div key={slot} className="asset-skeleton-card">
                  <div className="asset-skeleton-media" />
                  <div className="asset-skeleton-body">
                    <div className="asset-skeleton-line" />
                    <div className="asset-skeleton-line asset-skeleton-line-short" />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="asset-coming-soon-overlay">
          <span className="asset-coming-soon-badge">COMING SOON</span>
          <span className="asset-coming-soon-title">
            Live Unsplash &amp; Pexels Stock Photos
          </span>
          <span className="asset-coming-soon-copy">
            Built-in stock photography is disabled until live Unsplash &amp;
            Pexels search is connected. Drag or upload your own images above for
            now.
          </span>
        </div>
      </div>
    </div>
  );
}
