---
name: draw-a-key
description: This skill should be used when writing what a LiquiDeck key, dial slice or strip layer draws, on `@liquideck/core/next`. Typical triggers are a key's look, a look that changes with a status, a picture the framework's parts do not draw, motion such as a breathing ring or a sliding toast, and the deck's look by time of day or mode. It gives the drawing tree, the parts, declared animation, lookup tables for looks, and the deck style by role.
---

# Draw a key

What a control draws is a tree of nodes. It is a curated subset of SVG, plus
one framework node, `animate`, that the deck evaluates against its clock.
`show`, `strip` and `draw` are pure functions of what `read` returned, so a
picture depends only on the data, the UI state and the clock the control
read. `null` is a blank key, or a strip layer that is not showing.

A key draws into 144 × 144, a dial's strip slice into 200 × 100, and the
strip layer into 1200 × 100, which the deck cuts into the six slices. Nothing
may cross a slice boundary on the device.

## The frame form

{{jsx: Pictures are written as JSX. The project's `tsconfig.json` sets `"jsx": "react-jsx"` and `"jsxImportSource": "@liquideck/core/next"`, and a file that draws ends in `.tsx`. There is no React and no runtime dependency. `<rect width={10} height={10} />` is the node `{ type: "rect", width: 10, height: 10 }`, and `<Ring … />` is exactly `Ring({ … })`. Children are flattened, and the nothing a condition yields (`false`, `null`, `undefined`) is dropped, so `{count > 0 && <path … />}` draws the path only when there is a count. There are no hooks: a component is a function from props to a node. || objects: Pictures are written as plain node objects and component calls, with no JSX. A file that draws ends in `.ts`. An element of the subset is an object with its tag as `type`, `{ type: "rect", width: 10, height: 10 }`, and its children in `children`. A framework part is a function called with its props, `Ring({ … })`. A component of your own is a function from props to a `Node`. A child that is drawn only on a condition is spread into `children`, with `as const` on the literal so its `type` stays a tag: `...(count > 0 ? [{ type: "path", … } as const] : [])`.}}

The elements are `g`, `rect`, `circle`, `ellipse`, `line`, `path`, `polygon`,
`text`, `tspan`, `defs`, `linearGradient`, `radialGradient`, `stop` and
`clipPath`. They share paint (`fill`, `stroke`, `strokeWidth`,
`strokeLinecap`, `strokeDasharray`), `opacity`, a static `transform` and a
`clipPath`. Colours are hex. There is no canvas: anything the parts do not
draw is drawn as shapes, and even a game is many small positioned shapes.

## The parts

Draw with the framework's parts first. They follow the paint conventions the
deck style relies on:

- `Ring`: a ring in a colour with text inside and a label beneath. `glow` 0
  is dim and 1 is lit; `breathe` is a period.
- `Icon`: a named icon, with a label beneath and an optional mark above.
- `Words`: text fitted to the key, wrapped to three lines at most, with an
  optional label.
- `Lines`: a strip slice's lines of text, with an optional tint and bar.
- `Animate` and `Breathe`: motion (below).

A picture the parts do not draw is a component of your own, written once
and drawn by every control that needs it:

<!-- example: src/keys/meter#meter -->

## A look that varies by a status is a table

> When a key's look depends on a status, write a table from each status to
> its look (colour, label, glow, motion) and draw one shape from the row;
> keep conditionals for values that are not a status, such as a zero count
> or a stale mark.

The table is a `Record` keyed by the status, so a status the table misses
does not compile. With a status read from the world as `oneOf(...)`, the
table needs no cast:

<!-- example: src/keys/focus#views -->

Keys that differ only by which list, light or app they show are one factory
with one table, not one file each. A change to the look is then one edit.

## Motion is declared

An animation is a node in the tree, `animate` (`Animate` builds it), around
the nodes it moves. It declares:

- **what moves:** `rotate`, `translate`, `scale` or `opacity`, each between
  two ends. A clip is a static `clipPath` on any element.
- **when:** a `start`, and a `duration` for a one-shot or a `period` for one
  that runs there and back. Then an `easing`.
- **phase:** taken from the deck's clock, never from when the key was first
  drawn. Two keys breathing at one period breathe together. A periodic
  animation with no `start` runs from the clock's zero. A one-shot with no
  `start` never starts.

The `start` snaps to the beat unless it is `exact(...)`. Nesting animations
is nesting nodes. A key does not tick its own animation and does not read
`now` to move. It declares the motion, and the deck draws it on the frame
tick while it moves. `Breathe` and `Ring`'s `breathe` are built on this.

A picture that must change at a moment, such as a toast that leaves after
3 s, reads `now` in `read` and draws the motion from the moment it computes.
Reading `now` is what makes the control drawn again each beat:

<!-- example: src/keys/toast#toast -->

## The deck style, by role

The deck's look, by time of day or by a mode, is not written in any key. A
key names its role, and the style restyles every finished picture by its
role:

- `defineRoles(...)` gives typed roles, so a misspelt role does not
  compile.
- A key, dial or strip layer sets `role: roles.omnifocus`.
- `defineStyle(roles, { look, key, strip })` computes `look` once a frame
  from the view.
- `key(tree, role, look)` returns the tree to draw, or `null` for blank.
  `strip` does the same for the strip.
- The style sees only the finished tree, never a key's props, so it couples
  to no key's prop names. It changes a tree with `recolor` (every paint but
  black and `none`), `recolorWhite` (white paint only) and `dim` (a share of
  the opacity).
- The style is itself a table by look and role.

<!-- example: src/style -->

<!-- example: src/roles -->

A test reads what a key shows after the style, so a test of the night look
expects each key's own tree, restyled as the table says:

<!-- example: test/night.test -->
