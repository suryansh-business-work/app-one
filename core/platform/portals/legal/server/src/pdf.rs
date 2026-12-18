//! A legal text as a PDF: the organization, the title and number, the wording, and a signature page with who
//! signed, when and how. Written by hand in the PDF's own Times faces, so nothing has to be embedded but the
//! signatures themselves (JPEG images go in as they are).

use crate::html::{Block, Kind, Run};
use std::fmt::Write;

const PAGE: (f64, f64) = (595.0, 842.0);
const MARGIN: f64 = 62.0;
const BODY: f64 = 11.0;

/// Widths (thousandths of the font size) of the characters from space to `~` in Times-Roman and Times-Bold.
const ROMAN: [u16; 95] = [
    250, 333, 408, 500, 500, 833, 778, 180, 333, 333, 500, 564, 250, 333, 250, 278, 500, 500, 500,
    500, 500, 500, 500, 500, 500, 500, 278, 278, 564, 564, 564, 444, 921, 722, 667, 667, 722, 611,
    556, 722, 722, 333, 389, 722, 611, 889, 722, 722, 556, 722, 667, 556, 611, 722, 722, 944, 722,
    722, 611, 333, 278, 333, 469, 500, 333, 444, 500, 444, 500, 444, 333, 500, 500, 278, 278, 500,
    278, 778, 500, 500, 500, 500, 333, 389, 278, 500, 500, 722, 500, 500, 444, 480, 200, 480, 541,
];
const BOLD: [u16; 95] = [
    250, 333, 555, 500, 500, 1000, 833, 278, 333, 333, 500, 570, 250, 333, 250, 278, 500, 500, 500,
    500, 500, 500, 500, 500, 500, 500, 333, 333, 570, 570, 570, 500, 930, 722, 667, 722, 722, 667,
    611, 778, 778, 389, 500, 778, 667, 944, 722, 778, 611, 778, 722, 556, 667, 722, 722, 1000, 722,
    722, 667, 333, 278, 333, 581, 500, 333, 500, 556, 444, 556, 444, 333, 500, 556, 278, 333, 556,
    278, 833, 556, 500, 556, 556, 444, 389, 333, 556, 500, 722, 500, 500, 444, 394, 220, 394, 520,
];

/// A signature image: its bytes (a colour JPEG), width and height.
pub type Image = (Vec<u8>, u32, u32);

/// One person's row on the signature page.
#[derive(Debug, Clone, Default)]
pub struct Signed {
    pub image: Option<Image>,
    pub lines: Vec<String>,
}

#[derive(Debug, Clone, Default)]
pub struct Sheet {
    pub organization: String,
    pub title: String,
    pub number: String,
    /// Facts under the title: "With: Landlord LLP".
    pub facts: Vec<String>,
    /// Printed at the foot of every page ("Draft, not signed"); empty for none.
    pub banner: String,
    pub body: Vec<Block>,
    pub signatures: Vec<Signed>,
    /// Printed under the signatures: the wording's fingerprint.
    pub proof: String,
}

/// The character in the PDF's own encoding (Windows Latin); `None` when those faces do not have it.
fn latin(c: char) -> Option<u8> {
    Some(match c {
        ' '..='~' | '\u{a1}'..='\u{ff}' => u8::try_from(u32::from(c)).ok()?,
        '\u{a0}' | '\u{2007}' | '\u{2009}' | '\u{202f}' | '\t' => b' ',
        '€' => 0x80,
        '…' => 0x85,
        '‘' => 0x91,
        '’' => 0x92,
        '“' => 0x93,
        '”' => 0x94,
        '•' => 0x95,
        '–' | '‑' => 0x96,
        '—' => 0x97,
        '™' => 0x99,
        _ => return None,
    })
}

fn encode(text: &str) -> Result<Vec<u8>, char> {
    let mut out = Vec::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '₹' => out.extend(b"Rs. "),
            '\u{200b}' | '\u{200d}' | '\u{feff}' | '\u{ad}' | '\r' => {}
            _ => out.push(latin(c).ok_or(c)?),
        }
    }
    Ok(out)
}

fn width(text: &[u8], bold: bool, size: f64) -> f64 {
    let table = if bold { &BOLD } else { &ROMAN };
    let units: u32 = text
        .iter()
        .map(|b| {
            u32::from(match b {
                b' '..=b'~' => table[usize::from(b - b' ')],
                0x91 | 0x92 => 333,
                0x95 => 350,
                0x85 | 0x97 | 0x99 => 1000,
                0xC0..=0xDE => 722,
                _ => 500,
            })
        })
        .sum();
    f64::from(units) * size / 1000.0
}

/// A word with its weight, and whether a space goes before it.
struct Word {
    text: Vec<u8>,
    bold: bool,
    spaced: bool,
}

fn words(runs: &[Run]) -> Result<Vec<Word>, char> {
    let mut out: Vec<Word> = Vec::new();
    let mut spaced = false;
    for run in runs {
        let bytes = encode(&run.text)?;
        for (i, part) in bytes.split(|b| *b == b' ').enumerate() {
            spaced |= i > 0;
            if !part.is_empty() {
                out.push(Word {
                    text: part.to_vec(),
                    bold: run.bold,
                    spaced,
                });
                spaced = false;
            }
        }
    }
    Ok(out)
}

/// The drawing of one line of text, from its left end.
fn drawn(x: f64, y: f64, text: &[u8], bold: bool, size: f64) -> String {
    let face = if bold { "B" } else { "R" };
    let mut out = format!("BT /{face} {size:.1} Tf {x:.2} {y:.2} Td (");
    for b in text {
        match b {
            b'(' | b')' | b'\\' => {
                out.push('\\');
                out.push(char::from(*b));
            }
            b' '..=b'~' => out.push(char::from(*b)),
            _ => {
                let _ = write!(out, "\\{b:03o}");
            }
        }
    }
    out.push_str(") Tj ET\n");
    out
}

struct Layout {
    /// The pages already full, and the one being written.
    full: Vec<String>,
    page: String,
    images: Vec<Image>,
    y: f64,
}

impl Layout {
    fn new() -> Self {
        Self {
            full: Vec::new(),
            page: String::new(),
            images: Vec::new(),
            y: PAGE.1 - MARGIN,
        }
    }

    fn turn(&mut self) {
        self.full.push(std::mem::take(&mut self.page));
        self.y = PAGE.1 - MARGIN;
    }

    /// Moves down by `height`, onto a new page when it no longer fits.
    fn down(&mut self, height: f64) {
        if self.y - height < MARGIN {
            self.turn();
        }
        self.y -= height;
    }

    fn rule(&mut self) {
        self.down(8.0);
        let (y, right) = (self.y, PAGE.0 - MARGIN);
        let _ = writeln!(
            self.page,
            "0.6 G 0.5 w {MARGIN:.1} {y:.1} m {right:.1} {y:.1} l S 0 G"
        );
        self.down(6.0);
    }

    /// Words set left to right inside the margins, under an optional marker; a word wider than a line is cut.
    fn flow(&mut self, words: Vec<Word>, size: f64, marker: Option<&[u8]>) {
        let left = MARGIN + if marker.is_some() { 24.0 } else { 0.0 };
        let room = PAGE.0 - MARGIN - left;
        let lead = size * 1.4;
        self.down(lead);
        if let Some(m) = marker {
            self.page += &drawn(MARGIN + 6.0, self.y, m, false, size);
        }
        let mut x = 0.0;
        for w in words {
            let mut text = w.text;
            let mut wide = width(&text, w.bold, size);
            if w.spaced && x > 0.0 {
                x += width(b" ", w.bold, size);
            }
            if x > 0.0 && x + wide > room {
                self.down(lead);
                x = 0.0;
            }
            while wide > room {
                let mut n = text.len();
                while n > 1 && width(&text[..n], w.bold, size) > room {
                    n -= 1;
                }
                let rest = text.split_off(n);
                self.page += &drawn(left, self.y, &text, w.bold, size);
                self.down(lead);
                text = rest;
                wide = width(&text, w.bold, size);
            }
            self.page += &drawn(left + x, self.y, &text, w.bold, size);
            x += wide;
        }
    }

    fn line(&mut self, text: &str, bold: bool, size: f64) -> Result<(), char> {
        let run = Run {
            text: text.to_owned(),
            bold,
        };
        self.flow(words(&[run])?, size, None);
        Ok(())
    }

    fn block(&mut self, block: &Block) -> Result<(), char> {
        let set = words(&block.runs)?;
        match &block.kind {
            Kind::Heading => {
                self.down(8.0);
                self.flow(set, 13.0, None);
            }
            Kind::Text => {
                self.flow(set, BODY, None);
                self.down(4.0);
            }
            Kind::Item(marker) => {
                self.flow(set, BODY, Some(&encode(marker)?));
                self.down(2.0);
            }
        }
        Ok(())
    }

    fn image(&mut self, image: &Image) {
        let (w, h) = (f64::from(image.1.max(1)), f64::from(image.2.max(1)));
        let scale = (180.0 / w).min(54.0 / h);
        let (w, h) = (w * scale, h * scale);
        self.down(h + 4.0);
        self.images.push(image.clone());
        let (y, n) = (self.y, self.images.len());
        let _ = writeln!(
            self.page,
            "q {w:.2} 0 0 {h:.2} {MARGIN:.2} {y:.2} cm /I{n} Do Q"
        );
    }

    fn signatures(&mut self, s: &Sheet) -> Result<(), char> {
        self.turn();
        self.line("Signatures", true, 14.0)?;
        self.line(&format!("{} {}", s.title, s.number), false, 10.0)?;
        for person in &s.signatures {
            self.rule();
            if let Some(image) = &person.image {
                self.image(image);
            }
            for (i, text) in person.lines.iter().enumerate() {
                self.line(text, i == 0, 10.0)?;
            }
        }
        self.rule();
        self.line(&s.proof, false, 8.0)
    }
}

/// The file being put together: numbered objects and where each starts.
struct File {
    bytes: Vec<u8>,
    starts: Vec<usize>,
}

impl File {
    fn object(&mut self, content: &[u8]) {
        self.starts.push(self.bytes.len());
        let head = format!("{} 0 obj\n", self.starts.len());
        self.bytes.extend(head.bytes());
        self.bytes.extend(content);
        self.bytes.extend(b"\nendobj\n");
    }

    fn stream(&mut self, dict: &str, data: &[u8]) {
        let mut content = format!("<< {dict} /Length {} >>\nstream\n", data.len()).into_bytes();
        content.extend(data);
        content.extend(b"\nendstream");
        self.object(&content);
    }

    fn finish(mut self) -> Vec<u8> {
        let table = self.bytes.len();
        let size = self.starts.len() + 1;
        let mut tail = format!("xref\n0 {size}\n0000000000 65535 f \n");
        for start in &self.starts {
            let _ = writeln!(tail, "{start:010} 00000 n ");
        }
        let _ = write!(
            tail,
            "trailer\n<< /Size {size} /Root 1 0 R >>\nstartxref\n{table}\n%%EOF\n"
        );
        self.bytes.extend(tail.bytes());
        self.bytes
    }
}

/// The PDF's bytes, or the first letter its faces cannot print.
pub fn render(s: &Sheet) -> Result<Vec<u8>, char> {
    let mut l = Layout::new();
    l.line(&s.organization, false, 10.0)?;
    l.line(&s.title, true, 18.0)?;
    for fact in std::iter::once(&s.number).chain(&s.facts) {
        l.line(fact, false, 10.0)?;
    }
    l.rule();
    for block in &s.body {
        l.block(block)?;
    }
    if !s.signatures.is_empty() {
        l.signatures(s)?;
    }
    l.turn();
    let total = l.full.len();
    let banner = encode(&s.banner)?;
    for (i, page) in l.full.iter_mut().enumerate() {
        let label = encode(&format!("{}   Page {} of {total}", s.number, i + 1))?;
        *page += &drawn(MARGIN, 34.0, label.trim_ascii_start(), false, 8.0);
        let right = PAGE.0 - MARGIN - width(&banner, true, 8.0);
        *page += &drawn(right, 34.0, &banner, true, 8.0);
    }

    // Objects: catalog, page tree, two fonts, the images, then each page with its drawing.
    let mut f = File {
        bytes: b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n".to_vec(),
        starts: Vec::new(),
    };
    let first = 5 + l.images.len();
    let mut kids = String::new();
    for i in 0..total {
        let _ = write!(kids, "{} 0 R ", first + i * 2);
    }
    f.object(b"<< /Type /Catalog /Pages 2 0 R >>");
    f.object(format!("<< /Type /Pages /Count {total} /Kids [{kids}] >>").as_bytes());
    for face in ["Times-Roman", "Times-Bold"] {
        f.object(
            format!(
                "<< /Type /Font /Subtype /Type1 /BaseFont /{face} /Encoding /WinAnsiEncoding >>"
            )
            .as_bytes(),
        );
    }
    let mut shown = String::new();
    for (i, (bytes, wide, high)) in l.images.iter().enumerate() {
        let _ = write!(shown, "/I{} {} 0 R ", i + 1, 5 + i);
        let dict = format!(
            "/Type /XObject /Subtype /Image /Width {wide} /Height {high} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode"
        );
        f.stream(&dict, bytes);
    }
    for (i, page) in l.full.iter().enumerate() {
        let drawing = first + i * 2 + 1;
        f.object(
            format!(
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {} {}] /Contents {drawing} 0 R /Resources << /Font << /R 3 0 R /B 4 0 R >> /XObject << {shown}>> >> >>",
                PAGE.0, PAGE.1
            )
            .as_bytes(),
        );
        f.stream("", page.as_bytes());
    }
    Ok(f.finish())
}

/// A JPEG the PDF can show as it is, in three colours: its width and height.
pub fn colour_jpeg(bytes: &[u8]) -> Option<(u32, u32)> {
    if !bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return None;
    }
    let size = portal_engine::files::dimensions(bytes)?;
    // The frame header: precision (8 bits), height (2), width (2), then how many colours.
    let [h, w] = [size.1, size.0].map(|n| u16::try_from(n).unwrap_or_default().to_be_bytes());
    let frame = [8, h[0], h[1], w[0], w[1], 3];
    bytes.windows(6).any(|x| x == frame).then_some(size)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::html::blocks;

    fn sheet(body: &str) -> Sheet {
        Sheet {
            organization: "Acme".into(),
            title: "Office lease (2026)".into(),
            number: "CTR-000001".into(),
            facts: vec!["With: Landlord LLP".into()],
            body: blocks(body),
            ..Sheet::default()
        }
    }

    fn pages(pdf: &[u8]) -> usize {
        pdf.windows(12).filter(|w| w == b"/Type /Page ").count()
    }

    fn has(pdf: &[u8], text: &str) -> bool {
        pdf.windows(text.len()).any(|w| w == text.as_bytes())
    }

    /// Every entry of the cross-reference table points at its object.
    fn check_table(pdf: &[u8]) {
        let at = pdf
            .windows(10)
            .rposition(|w| w == b"startxref\n")
            .expect("startxref");
        let tail = std::str::from_utf8(&pdf[at + 10..]).unwrap();
        let table: usize = tail.lines().next().unwrap().parse().unwrap();
        let rows = std::str::from_utf8(&pdf[table..]).unwrap();
        for (i, row) in rows
            .lines()
            .skip(3)
            .take_while(|l| l.ends_with(" n "))
            .enumerate()
        {
            let start: usize = row[..10].parse().unwrap();
            let head = format!("{} 0 obj", i + 1);
            assert_eq!(&pdf[start..start + head.len()], head.as_bytes());
        }
    }

    #[test]
    fn writes_the_wording_over_as_many_pages_as_it_needs() {
        let short = render(&sheet("<h2>Rent</h2><p>Rs (100) a <b>month</b></p>")).unwrap();
        assert!(short.starts_with(b"%PDF-1.4"));
        assert_eq!(pages(&short), 1);
        assert!(has(&short, "(\\(100\\)) Tj"));
        assert!(has(&short, "Page 1 of 1"));
        check_table(&short);

        let clauses = "<ol><li>A clause that says something</li></ol>".repeat(120);
        let long = render(&sheet(&clauses)).unwrap();
        assert!(pages(&long) > 2);
        check_table(&long);

        // Text that is one word wider than the page is cut over lines, not lost.
        let wide = render(&sheet(&"x".repeat(300))).unwrap();
        assert_eq!(pages(&wide), 1);
        // "xref", "startxref" and "MediaBox" have the other three.
        assert_eq!(wide.iter().filter(|b| **b == b'x').count(), 300 + 3);
    }

    #[test]
    fn adds_a_signature_page_with_the_images() {
        let mut s = sheet("Text");
        s.banner = "Draft, not signed".into();
        s.proof = "Fingerprint abc".into();
        s.signatures = vec![Signed {
            image: Some((b"JPEGDATA".to_vec(), 520, 160)),
            lines: vec!["Asha Rao".into(), "Signed 2026-01-02".into()],
        }];
        let pdf = render(&s).unwrap();
        assert_eq!(pages(&pdf), 2);
        for text in ["/DCTDecode", "JPEGDATA", "/I1 Do", "(Draft, not signed) Tj"] {
            assert!(has(&pdf, text), "{text}");
        }
        check_table(&pdf);
    }

    #[test]
    fn prints_latin_letters_and_names_the_first_it_cannot() {
        assert_eq!(
            encode("₹5 “é” –\u{200b}").unwrap(),
            b"Rs. 5 \x93\xE9\x94 \x96"
        );
        assert_eq!(encode("नमस्ते"), Err('न'));
        assert_eq!(render(&sheet("नमस्ते")), Err('न'));
        assert!(width(b"\x97", false, 10.0) > width(b"\xC9", false, 10.0));
        assert!(width(b"\x95\x91", true, 10.0) > 0.0);
    }

    #[test]
    fn knows_a_jpeg_it_can_show() {
        let jpeg = [
            0xFF, 0xD8, 0xFF, 0xC0, 0, 17, 8, 0, 160, 2, 8, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1,
        ];
        assert_eq!(colour_jpeg(&jpeg), Some((520, 160)));
        let mut grey = jpeg;
        grey[11] = 1;
        assert_eq!(colour_jpeg(&grey), None);
        assert_eq!(colour_jpeg(b"no image"), None);
    }
}
