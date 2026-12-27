# Library catalogue

What ships in the component browser today: 33 pieces in seven categories. 28 come from the section catalogue and five are the original credited starters (marked _starter_).

The source of truth is `catalogue/pieces/index.json` and `catalogue/pieces/<category>/<id>.astro`, embedded at compile time by `crates/cauldron-catalogue/src/pieces.rs` — if this table and the code disagree, the code is right and this table is a bug. Adding a piece means adding a row here in the same pull request.

| Piece                                | Category     | What it is                                                                                                                     | Script |
| ------------------------------------ | ------------ | ------------------------------------------------------------------------------------------------------------------------------ | ------ |
| **Gradient Headline**                | Text effects | A display headline filled with a slowly drifting multi-colour gradient and an ambient pointer-tracked aura.                    | yes    |
| **Shiny Sweep**                      | Text effects | A bright sheen sweeps across a headline and rule on a deep studio stage.                                                       | —      |
| **Marquee Strip**                    | Text effects | Two counter-scrolling rows — client wordmarks and discipline pills, with hover pause and a keyboard pause toggle.              | yes    |
| **Heading reveal** _starter_         | Text effects | A large heading whose lines settle into place as the page arrives. Stops entirely for reduced motion.                          | —      |
| **Aurora Field**                     | Backgrounds  | A dark field with drifting, cursor-responsive aurora light and a crisp headline.                                               | yes    |
| **Dot Matrix**                       | Backgrounds  | A fading dot grid with a cursor-tracked glow and a centred statement.                                                          | yes    |
| **Grain Gradient**                   | Backgrounds  | A rich gradient wash with drifting orbs, subtle pointer parallax, and a fine film-grain texture.                               | yes    |
| **Woven cloth background** _starter_ | Backgrounds  | A woven cloth texture, drawn with gradients, carrying a heading on a solid paper panel.                                        | —      |
| **Spotlight Card**                   | Cards        | A card lit by a live cursor spotlight and a gleaming gradient rim.                                                             | yes    |
| **Bento Grid**                       | Cards        | An interactive bento of mixed-size cells — hover glows, animated metric bars, and clean hierarchy.                             | yes    |
| **Holo Card**                        | Cards        | An iridescent 3D holographic card with pointer tilt and an interactive foil glint.                                             | yes    |
| **Masonry Gallery**                  | Galleries    | Staggered columns of real prints with numbered captions and a click-to-inspect lightbox dialog.                                | yes    |
| **Coverflow**                        | Galleries    | A 3D carousel with perspective tilt and a floor reflection: arrows, swipe or click a side card to bring it forward.            | yes    |
| **Editorial Diptych**                | Galleries    | A two-up gallery strip pairing tall and wide prints with plate metadata, hover zoom, and series notes.                         | —      |
| **Command Palette**                  | Navigation   | A keyboard command menu: type to filter, arrow keys to move, Enter to go, "/" to open it from anywhere.                        | yes    |
| **Dock Navigation**                  | Navigation   | A floating dock with proximity wave magnification over the page it sits on.                                                    | yes    |
| **Pill Navigation**                  | Navigation   | A floating glass pill with a gliding hover indicator and crisp active badge.                                                   | yes    |
| **Specular Button**                  | Buttons      | A magnetic button with a gradient edge and a specular shine sweep.                                                             | yes    |
| **Glow Call to Action**              | Buttons      | A pulsing glow around a single decisive button with a pointer-reactive backdrop halo.                                          | yes    |
| **Split Action Bar**                 | Buttons      | A framed booking call-to-action card with an editorial kicker, primary action with gliding arrow, and secondary outlined link. | —      |
| **Soft-light button** _starter_      | Buttons      | A closing call to action: a short reason to book, with one soft-lit button as the decision.                                    | —      |
| **Process Stepper**                  | Sections     | An interactive four-stage process with a live progress track and keyboard navigation.                                          | yes    |
| **Stat Band**                        | Sections     | Oversized figures with viewport count-up and a subtle gradient backdrop.                                                       | yes    |
| **Editorial Hero**                   | Sections     | A split hero — kicker, display headline and two actions beside a reference photograph.                                         | —      |
| **Pricing Ticket**                   | Sections     | A perforated ticket-stub price card with live Project / Retainer billing toggle.                                               | yes    |
| **Pull Quote**                       | Sections     | One sentence from a client in a framed editorial card with an author medallion and fine top rule.                              | —      |
| **FAQ List**                         | Sections     | Smooth animated questions with an Expand all toggle and rotating badge indicators; works even without JavaScript.              | yes    |
| **Comparison Table**                 | Sections     | Three interactive plans side by side in a sticky-header table — click any plan column to highlight and compare.                | yes    |
| **Team Grid**                        | Sections     | Three studio profile cards with primary monogram medallions, tabular numbering, roles, and hover lift.                         | —      |
| **Location & Opening Hours**         | Sections     | Address, contact details, copy-address action, and opening hours that highlight today automatically.                           | yes    |
| **Post List**                        | Sections     | A dated journal index with category filter tabs and full-row clickable entries with gliding directional arrows.                | yes    |
| **Editorial intro** _starter_        | Sections     | A calm opening: small label, large display heading, one short paragraph and a quiet action.                                    | —      |
| **Newsletter footer** _starter_      | Sections     | A closing block with a labelled email field beside its button and a line of reassurance.                                       | —      |

## Where the gaps are

| Category     | Pieces |
| ------------ | ------ |
| Text effects | 4      |
| Backgrounds  | 4      |
| Cards        | 3      |
| Galleries    | 3      |
| Navigation   | 3      |
| Buttons      | 4      |
| Sections     | 12     |

Cards (3), Galleries (3), and Navigation (3) are the smallest categories. A suggestion for another everyday small-business block is welcome as an issue, no code required.

## How a piece is built

Each piece is a standalone `.astro` file under `catalogue/pieces/<category>/<id>.astro`, registered in `catalogue/pieces/index.json` and embedded into the binary via `crates/cauldron-catalogue/src/pieces.rs`. See [../contributing/components.md](../contributing/components.md) for the four rules and how to prove a new one.
