// Private, per-request working directory. Read only frames selected by Vega.
using System.Text.Json;
using Windows.Globalization;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage.Streams;

var supported = OcrEngine.AvailableRecognizerLanguages;
var language = supported.FirstOrDefault(l => l.LanguageTag.StartsWith("ru"))
    ?? supported.FirstOrDefault(l => l.LanguageTag.StartsWith("en"))
    ?? supported.FirstOrDefault();
if (language is null) return 2;
var recognizer = OcrEngine.TryCreateFromLanguage(language);
if (recognizer is null) return 2;
foreach (var name in args.Take(32)) {
    if (!System.Text.RegularExpressions.Regex.IsMatch(name, @"^v-[0-9]{1,4}\.jpg$")) continue;
    try {
        using var file = File.OpenRead(name);
        using var stream = file.AsRandomAccessStream();
        var decoder = await BitmapDecoder.CreateAsync(stream);
        using var bitmap = await decoder.GetSoftwareBitmapAsync(BitmapPixelFormat.Bgra8, BitmapAlphaMode.Ignore);
        var result = await recognizer.RecognizeAsync(bitmap);
        var lines = result.Lines.Where(line=>line.Words.Count!=0).Take(105).Select(line=>{
            var rects = line.Words.Select(word=>word.BoundingRect).ToArray();
            return new {
                t = line.Text.Substring(0, Math.Min(192, line.Text.Length)),
                x0 = Math.Round(rects.Min(r=>r.X)/bitmap.PixelWidth,5),
                y0 = Math.Round(rects.Min(r=>r.Y)/bitmap.PixelHeight,5),
                x1 = Math.Round(rects.Max(r=>r.Right)/bitmap.PixelWidth,5),
                y1 = Math.Round(rects.Max(r=>r.Bottom)/bitmap.PixelHeight,5)
            };
        }).ToArray();
        Console.WriteLine(JsonSerializer.Serialize(new {name,lines}));
    } catch(Exception) {
        Console.WriteLine(JsonSerializer.Serialize(new {name,lines=Array.Empty<object>()}));
    }
}
return 0;
