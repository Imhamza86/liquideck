---
"@liquideck/core": minor
"@liquideck/testing": patch
---

`projectTree` reports how dimmed a picture is as `opacity`: the first words'
opacity under their ancestors', rounded to hundredths, so `dim(tree, 0.35)`
and a group at 0.35 around the words both read 0.35, and a picture with no
words reads 1. A test asserts the look of a picture the parts do not draw
through `projectTree(live.key(row, column).shows)`: its words, main colour,
glow, dimming and motion, without searching the tree as a string.
