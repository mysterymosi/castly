/** Inter Tight's natural line, in ems: ascender 0.96875 plus descender 0.2421875. */
const NATURAL_LINE = 1.2109

/**
 * Sets display type on a CSS line height (the canvas's) without clipping on iOS.
 *
 * CSS centres the font's natural line inside a shorter line box; iOS instead puts the whole
 * difference above the glyphs and clips the ascenders and tone marks. So the line stays natural
 * and equal negative margins take the box back to the design's height, glyphs where CSS puts them.
 */
export function displayLine(fontSize: number, lineHeight?: number) {
  const natural = Math.round(fontSize * NATURAL_LINE * 10) / 10
  if (lineHeight === undefined || lineHeight >= natural) {
    return { fontSize, lineHeight: lineHeight ?? natural }
  }
  const trim = Math.round(((natural - lineHeight) / 2) * 10) / 10
  return { fontSize, lineHeight: natural, marginTop: -trim, marginBottom: -trim }
}
