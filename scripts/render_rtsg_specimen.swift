import Foundation
import CoreGraphics
import CoreText
import ImageIO
import UniformTypeIdentifiers

let args = CommandLine.arguments
let fontURL = URL(fileURLWithPath: args[1])
let outURL = URL(fileURLWithPath: args[2])
guard let provider = CGDataProvider(url: fontURL as CFURL), let cgfont = CGFont(provider) else { fatalError("Failed to open font") }
let W = 2000, H = 1440
let colorSpace = CGColorSpace(name: CGColorSpace.sRGB)!
let context = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W * 4, space: colorSpace, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
func color(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat) -> CGColor { CGColor(red:r,green:g,blue:b,alpha:1) }
let bg = color(0.028,0.028,0.035), fg = color(0.94,0.945,0.96), muted = color(0.56,0.59,0.64), accent = color(0.54,0.62,0.78), rule = color(0.19,0.20,0.23)
context.setFillColor(bg); context.fill(CGRect(x: 0,y: 0,width: W,height: H))
func text(_ string: String, _ x: CGFloat, _ y: CGFloat, _ size: CGFloat, custom: Bool = true, tint: CGColor = fg, kern: CGFloat = 0) {
    let font = custom ? CTFontCreateWithGraphicsFont(cgfont, size, nil, nil) : CTFontCreateWithName("HelveticaNeue" as CFString, size, nil)
    let attrs: [NSAttributedString.Key: Any] = [NSAttributedString.Key(kCTFontAttributeName as String):font, NSAttributedString.Key(kCTForegroundColorAttributeName as String):tint, NSAttributedString.Key(kCTKernAttributeName as String):kern]
    let line = CTLineCreateWithAttributedString(NSAttributedString(string: string, attributes: attrs))
    context.textPosition = CGPoint(x:x,y:CGFloat(H)-y); CTLineDraw(line, context)
}
func line(_ y: CGFloat) { context.setStrokeColor(rule); context.setLineWidth(1); context.move(to:CGPoint(x:100,y:CGFloat(H)-y)); context.addLine(to:CGPoint(x:1900,y:CGFloat(H)-y)); context.strokePath() }
func spread(_ chars: String, _ y: CGFloat, _ sz: CGFloat, _ columns: Int = 6) {
    let cell: CGFloat = 1800/CGFloat(columns)
    for (i, c) in chars.enumerated() {
        let font = CTFontCreateWithGraphicsFont(cgfont, sz, nil, nil)
        let attrs: [NSAttributedString.Key: Any] = [NSAttributedString.Key(kCTFontAttributeName as String):font]
        let ln = CTLineCreateWithAttributedString(NSAttributedString(string:String(c), attributes: attrs))
        let width = CGFloat(CTLineGetTypographicBounds(ln,nil,nil,nil))
        text(String(c), 100+CGFloat(i)*cell+(cell-width)/2, y, sz)
    }
}
text("RTSG EXTENDED / REGULAR", 100, 76, 23, custom:false, tint:accent, kern:4)
text("ORIGINAL DISPLAY TYPEFACE", 1520, 76, 19, custom:false, tint:muted, kern:2)
text("RTSG", 100, 260, 248)
line(312)
text("UPPERCASE", 100, 353, 19, custom:false, tint:muted, kern:3)
spread("ABCDEF", 484, 118)
spread("GHIJKL", 625, 118)
spread("MNOPQR", 766, 118)
spread("STUVWX", 907, 118)
spread("YZ", 1048, 118)
text("0123456789", 720, 1048, 69)
line(1100)
text("EXAMPLE / ALL-CAPS DISPLAY", 100, 1140, 19, custom:false, tint:muted, kern:3)
text("RESEARCH & TECHNICAL", 100, 1250, 56)
text("STUDIES GROUP", 100, 1350, 78)
let ctfont = CTFontCreateWithGraphicsFont(cgfont, 16,nil,nil)
let chars = Array("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789&?!".utf16)
var glyphs = [CGGlyph](repeating:0,count:chars.count)
let mapped = CTFontGetGlyphsForCharacters(ctfont, chars, &glyphs, chars.count)
print("Native CoreText font: \(CTFontCopyPostScriptName(ctfont)), all requested chars mapped: \(mapped), glyphs: \(CTFontGetGlyphCount(ctfont))")
guard let image=context.makeImage(), let dest=CGImageDestinationCreateWithURL(outURL as CFURL,UTType.png.identifier as CFString,1,nil) else { fatalError("image") }
CGImageDestinationAddImage(dest,image,nil); guard CGImageDestinationFinalize(dest) else { fatalError("write") }
