import sys

# CSS: card-grid classes appended to the library index block
p = 'src/index.css'
src = open(p).read()

css_anchor = '''  .library-piece-list button {
    width: 100%;
'''
found = src.count(css_anchor)
if found != 1:
    sys.exit(f'css anchor x{found}')

grid_css = '''  .library-card-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 10px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .library-card {
    display: flex;
    flex-direction: column;
    border: 1px solid var(--hairline);
    border-radius: 8px;
    background: var(--panel);
    overflow: hidden;
    text-align: left;
    cursor: pointer;
    transition: border-color 0.12s ease;
  }

  .library-card:hover {
    border-color: var(--faint);
  }

  .library-card[data-selected='true'] {
    border-color: var(--primary);
  }

  .library-card-frame {
    position: relative;
    width: 100%;
    border-bottom: 1px solid var(--hairline);
    background: var(--panel-sunken);
  }

  .library-card-frame .library-specimen {
    position: absolute;
    inset: 0;
  }

  .library-card-meta {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 8px 10px;
  }

  .library-card-name {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text);
  }

  .library-card-cat {
    font-size: 11px;
    color: var(--muted);
  }

  .library-piece-list button {
    width: 100%;
'''
src = src.replace(css_anchor, grid_css)
open(p, 'w').write(src)
print('index.css: library card grid css added')

# JSX: replace the text list with the specimen card grid
p = 'src/components/LibraryPanel.tsx'
src = open(p).read()

old = '''          <ul className=\"library-piece-list\">
            {displayPieces.map((item) => (
              <li key={item.id}>
                <button
                  type=\"button\"
                  aria-pressed={item.id === piece?.id}
                  onClick={() => setSelected(item.id)}
                >
                  {item.name}
                </button>
              </li>
            ))}
          </ul>'''
new = '''          <ul className=\"library-card-grid\">
            {displayPieces.map((item) => (
              <li key={item.id}>
                <button
                  type=\"button\"
                  className=\"library-card\quot;
                  data-selected={item.id === piece?.id}
                  aria-pressed={item.id === piece?.id}
                  onClick={() => setSelected(item.id)}
                >
                  <span
                    className=\"library-card-frame\quot;
                    style={{ aspectRatio: libraryCardAspect(item.category) }}
                  >
                    <LibrarySpecimen
                      html={item.previewHtml}
                      title={}
                      width={640}
                      height={400}
                      passive
                    />
                  </span>
                  <span className=\"library-card-meta\quot;>
                    <span className=\"library-card-name\quot;>{item.name}</span>
                    <span className=\"library-card-cat\quot;>{item.category}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>'''
n = src.count(old)
if n != 1:
    sys.exit(f'grid jsx anchor x{n}')
src = src.replace(old, new)

old_imp = "import { LIBRARY_CATEGORIES, filterLibraryPieces } from '../library-filter';"
new_imp = '''import {
  LIBRARY_CATEGORIES,
  filterLibraryPieces,
  libraryCardAspect,
} from '../library-filter';'''
n = src.count(old_imp)
if n != 1:
    sys.exit(f'import anchor x{n}')
src = src.replace(old_imp, new_imp)

open(p, 'w').write(src)
print('LibraryPanel: text list -> specimen card grid')
