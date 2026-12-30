// Dessine les polices de l'app (celles du Mac) au format LVGL 8, accents compris.
// Le résultat reste dans le dossier de compilation : les polices d'Apple ne sont pas à redistribuer.
import AppKit

// Les mêmes caractères que ceux acceptés par src/panel.js.
let ranges: [ClosedRange<Int>] = [0x20...0x7e, 0xa0...0xff]
let extras = [0x152, 0x153, 0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2026, 0x2039, 0x203a, 0x20ac, 0x2190, 0x2192, 0x2605, 0x2713]

func design(_ font: NSFont, _ design: NSFontDescriptor.SystemDesign) -> NSFont {
  guard let descriptor = font.fontDescriptor.withDesign(design) else { return font }
  return NSFont(descriptor: descriptor, size: font.pointSize) ?? font
}
let mono = { (size: CGFloat, weight: NSFont.Weight) in NSFont.monospacedSystemFont(ofSize: size, weight: weight) }
let fonts: [(String, NSFont)] = [
  ("font_ui12", .systemFont(ofSize: 12, weight: .regular)),
  ("font_ui15", .systemFont(ofSize: 15, weight: .regular)),
  ("font_mono11", mono(11, .bold)),
  ("font_mono13", mono(13, .regular)),
  ("font_mono15", mono(15, .bold)),
  ("font_mono24", mono(24, .semibold)),
  ("font_serif26", design(.systemFont(ofSize: 26, weight: .medium), .serif)),
]

var output = "#pragma once\n#include <lvgl.h>\n"
for (name, font) in fonts {
  let ascent = Int(ceil(font.ascender)), descent = Int(ceil(-font.descender))
  var bitmap: [UInt8] = []
  var glyphs = ["{0, 0, 0, 0, 0, 0}"]
  for code in ranges.flatMap({ Array($0) }) + extras {
    let string = String(UnicodeScalar(code)!) as CFString
    // La police de remplacement du système prend le relais pour les signes absents.
    let face = CTFontCreateForString(font as CTFont, string, CFRange(location: 0, length: 1))
    var character = UniChar(code), glyph = CGGlyph(0)
    CTFontGetGlyphsForCharacters(face, &character, &glyph, 1)
    var advance = CGSize.zero
    CTFontGetAdvancesForGlyphs(face, .horizontal, &glyph, &advance, 1)
    var bounds = CGRect.zero
    CTFontGetBoundingRectsForGlyphs(face, .horizontal, &glyph, &bounds, 1)
    var box = (w: 0, h: 0, x: 0, y: 0)
    let index = bitmap.count
    if bounds.width > 0 && bounds.height > 0 {
      let x0 = Int(floor(bounds.minX)) - 1, y0 = Int(floor(bounds.minY)) - 1
      let width = Int(ceil(bounds.maxX)) + 1 - x0, height = Int(ceil(bounds.maxY)) + 1 - y0
      var pixels = [UInt8](repeating: 0, count: width * height)
      pixels.withUnsafeMutableBytes { raw in
        let context = CGContext(data: raw.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width,
                                space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)!
        context.setFillColor(gray: 1, alpha: 1)
        context.setShouldSmoothFonts(false)
        var position = CGPoint(x: -x0, y: -y0)
        CTFontDrawGlyphs(face, &glyph, &position, 1, context)
      }
      box = (width, height, x0, y0)
      var half: UInt8? = nil
      for value in pixels {
        let nibble = UInt8((Int(value) + 8) / 17)
        if let high = half { bitmap.append(high << 4 | nibble); half = nil } else { half = nibble }
      }
      if let high = half { bitmap.append(high << 4) }
    }
    glyphs.append("{\(index), \(Int((advance.width * 16).rounded())), \(box.w), \(box.h), \(box.x), \(box.y)}")
  }
  let first = ranges[0].count + 1, second = first + ranges[1].count
  output += """
  static const uint8_t \(name)_bitmap[] = {\(bitmap.map(String.init).joined(separator: ","))};
  static const lv_font_fmt_txt_glyph_dsc_t \(name)_glyphs[] = {\(glyphs.joined(separator: ","))};
  static const uint16_t \(name)_extras[] = {\(extras.map { String($0 - extras[0]) }.joined(separator: ","))};
  static const lv_font_fmt_txt_cmap_t \(name)_cmaps[] = {
    {\(ranges[0].lowerBound), \(ranges[0].count), 1, NULL, NULL, 0, LV_FONT_FMT_TXT_CMAP_FORMAT0_TINY},
    {\(ranges[1].lowerBound), \(ranges[1].count), \(first), NULL, NULL, 0, LV_FONT_FMT_TXT_CMAP_FORMAT0_TINY},
    {\(extras[0]), \(extras.last! - extras[0] + 1), \(second), \(name)_extras, NULL, \(extras.count), LV_FONT_FMT_TXT_CMAP_SPARSE_TINY},
  };
  static lv_font_fmt_txt_glyph_cache_t \(name)_cache;
  static const lv_font_fmt_txt_dsc_t \(name)_dsc = { \(name)_bitmap, \(name)_glyphs, \(name)_cmaps, NULL, 0, 3, 4, 0, 0, &\(name)_cache };
  static const lv_font_t \(name) = { lv_font_get_glyph_dsc_fmt_txt, lv_font_get_bitmap_fmt_txt, \(ascent + descent), \(descent), 0, 0, 0, &\(name)_dsc, NULL, NULL };

  """
}
try! output.write(toFile: CommandLine.arguments[1], atomically: true, encoding: .utf8)
