# Library catalogue

What ships in the component browser today: 31 pieces in seven categories. 26 come from the section catalogue and five are the original credited starters (marked _starter_).

The source of truth is `src/main/library-pieces.ts` (and `src/main/library.ts` for the starters) — if this table and the code disagree, the code is right and this table is a bug. Adding a piece means adding a row here in the same pull request.

| Piece                                | Category     | What it is                                                                                                         | Script |
| ------------------------------------ | ------------ | ------------------------------------------------------------------------------------------------------------------ | ------ |
| **Gradient Headline**                | Text effects | A display headline filled with a slowly drifting multi-colour gradient and a soft glow                             | —      |
| **Shiny Sweep**                      | Text effects | A bright sheen sweeps across a headline on an endless loop                                                         | —      |
| **Marquee Strip**                    | Text effects | Two counter-scrolling rows — client wordmarks and discipline pills                                                 | —      |
| **Heading reveal** _starter_         | Text effects | A large heading whose lines settle into place as the page arrives; stops entirely for reduced motion               | —      |
| **Aurora Field**                     | Backgrounds  | A dark field with drifting aurora light and a headline over it                                                     | —      |
| **Dot Matrix**                       | Backgrounds  | A fading dot grid with a warm glow and a centred statement                                                         | —      |
| **Grain Gradient**                   | Backgrounds  | A rich gradient wash with a fine film-grain texture                                                                | —      |
| **Woven cloth background** _starter_ | Backgrounds  | A woven texture behind a quiet message, drawn with gradients instead of images or shaders                          | —      |
| **Spotlight Card**                   | Cards        | A card lit by a soft spotlight, with grain and a gradient border                                                   | —      |
| **Bento Grid**                       | Cards        | A bento of mixed-size cells — a stat, a quote, a glow, a list                                                      | —      |
| **Holo Card**                        | Cards        | An iridescent holographic card with a moving sheen                                                                 | —      |
| **Masonry Gallery**                  | Galleries    | Staggered columns of real prints with captions                                                                     | —      |
| **Coverflow**                        | Galleries    | A 3D carousel with perspective tilt and a floor reflection: arrows, swipe or click a side card to bring it forward | yes    |
| **Command Palette**                  | Navigation   | A keyboard command menu: type to filter, arrow keys to move, Enter to go, "/" to open it from anywhere             | yes    |
| **Dock Navigation**                  | Navigation   | A macOS-style dock of icon tiles on a glass shelf                                                                  | —      |
| **Pill Navigation**                  | Navigation   | A floating glass pill with an active indicator                                                                     | —      |
| **Specular Button**                  | Buttons      | A button with a gradient edge and a specular shine sweep                                                           | —      |
| **Glow Call to Action**              | Buttons      | A pulsing glow around a single decisive button                                                                     | —      |
| **Soft-light button** _starter_      | Buttons      | One button with a soft light behind it, for the single most important action on a page                             | —      |
| **Process Stepper**                  | Sections     | A numbered process with a live progress track and a highlighted current step                                       | —      |
| **Stat Band**                        | Sections     | Oversized figures in a glowing band with hairline dividers and trend chips                                         | —      |
| **Editorial Hero**                   | Sections     | A split hero — kicker, serif headline and actions beside a real photograph                                         | —      |
| **Pricing Ticket**                   | Sections     | A perforated ticket-stub price card, not a generic box                                                             | —      |
| **Pull Quote**                       | Sections     | One sentence from a client in large type, with their name and role under a hairline rule                           | —      |
| **FAQ List**                         | Sections     | Questions that open in place with native disclosure, a drawn plus that turns to a minus                            | —      |
| **Comparison Table**                 | Sections     | Three plans in a real table, the recommended one tinted; scrolls sideways inside itself on a phone                 | —      |
| **Team Grid**                        | Sections     | Three people with an initials monogram, name, role and one-line bio on even hairlines; one column on a phone       | —      |
| **Location & Opening Hours**         | Sections     | A real address with phone, email and a map link, beside the week of hours marked up as times                       | —      |
| **Post List**                        | Sections     | A dated journal index: kicker, linked title and summary per article; the whole row clicks through one link         | —      |
| **Editorial intro** _starter_        | Sections     | A calm opening: small label, large display heading, one short paragraph and a quiet action                         | —      |
| **Newsletter footer** _starter_      | Sections     | A quiet closing block with one field, one button and a line of reassurance                                         | —      |

## Where the gaps are

| Category     | Pieces |
| ------------ | ------ |
| Text effects | 4      |
| Backgrounds  | 4      |
| Cards        | 3      |
| Galleries    | 2      |
| Navigation   | 3      |
| Buttons      | 3      |
| Sections     | 12     |

Galleries (2) is the thinnest category. On the content side there is a pricing ticket, a process stepper, a pull quote, an FAQ list, a comparison table, a team grid, a location and opening-hours block and a post list. A suggestion for another everyday small-business block is welcome as an issue, no code required.

## How a piece is built

Each one is a single `cataloguePiece(...)` call: plain Astro markup and scoped CSS, built from the site's own tokens. See [../contributing/components.md](../contributing/components.md) for the four rules and how to prove a new one.
