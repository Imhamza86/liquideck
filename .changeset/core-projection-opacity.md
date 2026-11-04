---
"@liquideck/core": minor
"@liquideck/testing": patch
---

`projectTree` reports how dimmed a picture is as `textOpacity`: the opacity
its first words are drawn at, under every element above them, from 0
(invisible) to 1 (full strength), rounded to hundredths. So `dim(tree, 0.35)`
and a group at 0.35 around the words both read 0.35, and a picture with no
words reads 1. A test asserts the look of a picture the parts do not draw
through `projectTree(live.key(row, column).shows)`: its words, main colour,
glow, how dimly its first words are drawn, and motion, without searching the tree as a string. A test that
compares a whole projection with `toEqual` now states `textOpacity` too (1
for a picture at full strength).
