import sys

p = 'src/components/LibraryPanel.tsx'
src = open(p).read()

def swap(old, new, label):
    global src
    n = src.count(old)
    if n != 1:
        sys.exit(f'{label}: matched {n} times, expected 1')
    src = src.replace(old, new)

swap("import { ChevronDownIcon } from './Icons';",
     "import { ChevronDownIcon } from './Icons';\nimport { Button } from './ui/button';\nimport { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';",
     'imports')

# Back button
swap('''          <button
            className=\"button back-to-site-btn\"
            type=\"button\"
            onClick={onBack}
          >
            ← Back to the site
          </button>''',
     '''          <Button variant=\"ghost\" size=\"sm\" onClick={onBack}>
            ← Back to the site
          </Button>''',
     'back button')

# Undo library change
swap('''          <button
            className=\"button quiet-pill-btn\"
            type=\"button\"
            onClick={async () => {
              const result = await window.cauldron.undoRun(lastRun);
              setMessage(
                result.ok
                  ? 'Library change undone.'
                  : (result.problem ?? 'Undo refused.'),
                result.ok,
              );
              if (result.ok) setLastRun(null);
            }}
          >
            Undo library change
          </button>''',
     '''          <Button
            variant=\"outline\"
            size=\"sm\"
            onClick={async () => {
              const result = await window.cauldron.undoRun(lastRun);
              setMessage(
                result.ok
                  ? 'Library change undone.'
                  : (result.problem ?? 'Undo refused.'),
                result.ok,
              );
              if (result.ok) setLastRun(null);
            }}
          >
            Undo library change
          </Button>''',
     'undo button')

# Replace on page
swap('''                <button
                  className=\"button replace-comp-btn\"
                  type=\"button\"
                  onClick={() => void add(piece.id, piece.name, 'replace')}
                  disabled={!site || !pages.length || busy !== null}
                >
                  Replace on page
                </button>''',
     '''                <Button
                  variant=\"outline\"
                  type=\"button\"
                  onClick={() => void add(piece.id, piece.name, 'replace')}
                  disabled={!site || !pages.length || busy !== null}
                >
                  Replace on page
                </Button>''',
     'replace button')

# Add to page
swap('''                <button
                  className=\"button primary add-to-page-btn\"
                  type=\"button\"
                  onClick={() => void add(piece.id, piece.name)}
                  disabled={!site || !pages.length || busy !== null}
                >
                  {busy === piece.id ? 'Adding…' : 'Add to page'}
                </button>''',
     '''                <Button
                  type=\"button\"
                  onClick={() => void add(piece.id, piece.name)}
                  disabled={!site || !pages.length || busy !== null}
                >
                  {busy === piece.id ? 'Adding…' : 'Add to page'}
                </Button>''',
     'add to page')

# Desktop / Phone viewport toggle -> ToggleGroup
swap('''              <div
                className=\"library-viewport\"
                role=\"group\"
                aria-label=\"Preview width\"
              >
                <button
                  type=\"button\"
                  aria-pressed={!mobile}
                  onClick={() => setMobile(false)}
                >
                  Desktop
                </button>
                <button
                  type=\"button\"
                  aria-pressed={mobile}
                  onClick={() => setMobile(true)}
                >
                  Phone
                </button>''',
     '''              <ToggleGroup
                type=\"single\"
                value={mobile ? 'phone' : 'desktop'}
                onValueChange={(next) => setMobile(next === 'phone')}
                aria-label=\"Preview width\"
              >
                <ToggleGroupItem value=\"desktop\">Desktop</ToggleGroupItem>
                <ToggleGroupItem value=\"phone\">Phone</ToggleGroupItem>''',
     'viewport toggle')

# close the replaced div -> ToggleGroup
swap('''                {piece.id === 'heading-reveal' && (
                  <button
                    type=\"button\"
                    onClick={() => setReplay((value) => value + 1)}
                  >
                    Replay reveal
                  </button>
                )}
              </div>''',
     '''              </ToggleGroup>
              {piece.id === 'heading-reveal' && (
                <Button
                  variant=\"ghost\"
                  size=\"sm\"
                  onClick={() => setReplay((value) => value + 1)}
                >
                  Replay reveal
                </Button>
              )}''',
     'replay + close')

open(p, 'w').write(src)
print('LibraryPanel: 5 buttons + viewport toggle migrated')
