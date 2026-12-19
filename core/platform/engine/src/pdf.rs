//! A small PDF writer for letters, contracts, payslips and other papers of text: A4 pages in the PDF's own Times faces,
//! so nothing has to be embedded but pictures (JPEG images go in as they are). Headings, paragraphs, lists, tables
//! whose head repeats on every page, and page numbers.
//!
//! Those faces print Western letters. The rupee sign is written "Rs."; a text with other letters (Hindi, Arabic) is
//! refused with the first one that cannot be printed ([`Printed`]), never printed with wrong letters.

use crate::error::{ApiError, ApiResult};
use axum::http::StatusCode;
use std::fmt::Write;

const PAGE: (f64, f64) = (595.0, 842.0);
const MARGIN: f64 = 62.0;
const BODY: f64 = 11.0;
/// The height of a line, in font sizes.
const LEAD: f64 = 1.4;
/// What a table leaves free between two columns.
const GAP: f64 = 8.0;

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

/// A picture: its bytes (a colour JPEG, see [`colour_jpeg`]), width and height.
pub type Image = (Vec<u8>, u32, u32);

/// What was printed, or the first letter that cannot be.
pub type Printed<T = ()> = Result<T, char>;

/// The answer to a text with a letter the PDF lacks: what to do instead. `what` names the paper ("payslip").
pub fn or_print<T>(printed: Printed<T>, what: &str) -> ApiResult<T> {
    printed.map_err(|c| {
        ApiError::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            format!(
                "The PDF cannot print “{c}” yet. Use Print in your browser to save this {what} as a PDF."
            ),
        )
    })
}

/// A stretch of text in one weight.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Run {
    pub text: String,
    pub bold: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Kind {
    Heading,
    Text,
    /// A list item with its marker: "•" or "3.".
    Item(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Block {
    pub kind: Kind,
    pub runs: Vec<Run>,
}

impl Block {
    pub fn plain(&self) -> String {
        self.runs.iter().map(|r| r.text.as_str()).collect()
    }
}

/// A column of a table: its title, the share of the width it takes, and whether its cells stand on the right (amounts).
#[derive(Debug, Clone, Copy)]
pub struct Column<'a> {
    pub title: &'a str,
    pub share: f64,
    pub right: bool,
}

/// A row of a table, bold for a total.
#[derive(Debug, Clone, Default)]
pub struct Row {
    pub cells: Vec<String>,
    pub bold: bool,
}

impl Row {
    pub fn new<const N: usize>(cells: [String; N]) -> Self {
        Self {
            cells: cells.to_vec(),
            bold: false,
        }
    }

    pub fn total<const N: usize>(cells: [String; N]) -> Self {
        Self {
            bold: true,
            ..Self::new(cells)
        }
    }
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

/// A piece of a set line: where it starts, its text and its weight.
type Piece = (f64, Vec<u8>, bool);
type Line = Vec<Piece>;
/// A row of a table as it is set: the lines of each cell.
type Cells = Vec<Vec<Line>>;

/// Words set left to right in lines of at most `room`; a word wider than a line is cut. Always at least one line.
fn set(words: Vec<Word>, size: f64, room: f64) -> Vec<Line> {
    let mut lines = Vec::new();
    let mut line = Line::new();
    let mut x = 0.0;
    for w in words {
        let mut text = w.text;
        let mut wide = width(&text, w.bold, size);
        if w.spaced && x > 0.0 {
            x += width(b" ", w.bold, size);
        }
        if x > 0.0 && x + wide > room {
            lines.push(std::mem::take(&mut line));
            x = 0.0;
        }
        while wide > room {
            let mut n = text.len();
            while n > 1 && width(&text[..n], w.bold, size) > room {
                n -= 1;
            }
            let rest = text.split_off(n);
            line.push((0.0, text, w.bold));
            lines.push(std::mem::take(&mut line));
            text = rest;
            wide = width(&text, w.bold, size);
        }
        line.push((x, text, w.bold));
        x += wide;
    }
    lines.push(line);
    lines
}

/// Where a set line ends.
fn end_of(line: &Line, size: f64) -> f64 {
    line.last()
        .map_or(0.0, |(x, text, bold)| x + width(text, *bold, size))
}

/// The lines of a row's tallest cell.
fn tall(row: &Cells) -> usize {
    row.iter().map(Vec::len).max().unwrap_or(1)
}

/// The columns of a table as they stand on the page: how wide each is.
struct Grid<'a> {
    columns: &'a [Column<'a>],
    size: f64,
}

impl Grid<'_> {
    fn wide(&self, c: &Column<'_>) -> f64 {
        let shares: f64 = self.columns.iter().map(|c| c.share).sum();
        (PAGE.0 - 2.0 * MARGIN) * c.share / shares
    }

    fn set(&self, row: &Row) -> Printed<Cells> {
        let each = self.columns.iter().zip(&row.cells);
        each.map(|(c, text)| {
            let words = words(&[run(text, row.bold)])?;
            Ok(set(words, self.size, self.wide(c) - GAP))
        })
        .collect()
    }
}

/// A PDF being written from the top down; a new page starts by itself when one is full.
#[derive(Debug)]
pub struct Pdf {
    /// The pages already full, and the one being written.
    full: Vec<String>,
    page: String,
    images: Vec<Image>,
    y: f64,
}

impl Default for Pdf {
    fn default() -> Self {
        Self::new()
    }
}

impl Pdf {
    pub fn new() -> Self {
        Self {
            full: Vec::new(),
            page: String::new(),
            images: Vec::new(),
            y: PAGE.1 - MARGIN,
        }
    }

    /// Goes on with a new page.
    pub fn turn(&mut self) {
        self.full.push(std::mem::take(&mut self.page));
        self.y = PAGE.1 - MARGIN;
    }

    /// Moves down by `height` points, onto a new page when it no longer fits.
    pub fn down(&mut self, height: f64) {
        if self.y - height < MARGIN {
            self.turn();
        }
        self.y -= height;
    }

    /// A thin line across the page, with room around it.
    pub fn rule(&mut self) {
        self.down(8.0);
        self.stroke();
        self.down(6.0);
    }

    fn stroke(&mut self) {
        let (y, right) = (self.y, PAGE.0 - MARGIN);
        let _ = writeln!(
            self.page,
            "0.6 G 0.5 w {MARGIN:.1} {y:.1} m {right:.1} {y:.1} l S 0 G"
        );
    }

    fn draw(&mut self, left: f64, line: &Line, size: f64) {
        for (x, text, bold) in line {
            self.page += &drawn(left + x, self.y, text, *bold, size);
        }
    }

    /// Words inside the margins, after an optional marker.
    fn flow(&mut self, words: Vec<Word>, size: f64, marker: Option<&[u8]>) {
        let left = MARGIN + if marker.is_some() { 24.0 } else { 0.0 };
        let lines = set(words, size, PAGE.0 - MARGIN - left);
        for (i, line) in lines.iter().enumerate() {
            self.down(size * LEAD);
            if let Some(m) = marker.filter(|_| i == 0) {
                self.page += &drawn(MARGIN + 6.0, self.y, m, false, size);
            }
            self.draw(left, line, size);
        }
    }

    /// One text in one weight and size, over as many lines as it needs.
    pub fn line(&mut self, text: &str, bold: bool, size: f64) -> Printed {
        self.flow(words(&[run(text, bold)])?, size, None);
        Ok(())
    }

    /// A heading, a paragraph or a list item.
    pub fn block(&mut self, block: &Block) -> Printed {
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

    /// A picture at the left, at most 180 by 54 points (a signature, a logo).
    pub fn image(&mut self, image: &Image) {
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

    /// Rows under their column titles, which repeat on every page the table needs. Long cells go over several lines, and
    /// a row stays on one page. Columns without any title make a table without a head.
    pub fn table(&mut self, columns: &[Column<'_>], rows: &[Row], size: f64) -> Printed {
        let grid = Grid { columns, size };
        let titles = Row {
            cells: columns.iter().map(|c| c.title.to_owned()).collect(),
            bold: true,
        };
        let head = columns.iter().any(|c| !c.title.is_empty());
        let head = head.then(|| grid.set(&titles)).transpose()?;
        self.head(&grid, head.as_ref());
        for row in rows {
            let row = grid.set(row)?;
            #[allow(clippy::cast_precision_loss)]
            let height = tall(&row) as f64 * size * LEAD;
            if self.y - height < MARGIN && height < PAGE.1 / 2.0 {
                self.turn();
                self.head(&grid, head.as_ref());
            }
            self.row(&grid, &row);
            self.down(2.0);
        }
        Ok(())
    }

    fn head(&mut self, grid: &Grid<'_>, titles: Option<&Cells>) {
        if let Some(titles) = titles {
            self.row(grid, titles);
            self.down(4.0);
            self.stroke();
            self.down(2.0);
        }
    }

    fn row(&mut self, grid: &Grid<'_>, row: &Cells) {
        for i in 0..tall(row) {
            self.down(grid.size * LEAD);
            let mut left = MARGIN;
            for (c, lines) in grid.columns.iter().zip(row) {
                let wide = grid.wide(c);
                if let Some(line) = lines.get(i) {
                    let shift = if c.right {
                        wide - end_of(line, grid.size)
                    } else {
                        0.0
                    };
                    self.draw(left + shift, line, grid.size);
                }
                left += wide;
            }
        }
    }

    /// The file's bytes. Every page ends with `left` and its number, and `right` in bold ("Draft, not signed").
    pub fn finish(mut self, left: &str, right: &str) -> Printed<Vec<u8>> {
        self.turn();
        let total = self.full.len();
        let banner = encode(right)?;
        for (i, page) in self.full.iter_mut().enumerate() {
            let label = encode(&format!("{left}   Page {} of {total}", i + 1))?;
            *page += &drawn(MARGIN, 34.0, label.trim_ascii_start(), false, 8.0);
            let x = PAGE.0 - MARGIN - width(&banner, true, 8.0);
            *page += &drawn(x, 34.0, &banner, true, 8.0);
        }
        Ok(write(&self.full, &self.images))
    }
}

fn run(text: &str, bold: bool) -> Run {
    Run {
        text: text.to_owned(),
        bold,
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

/// Objects: catalog, page tree, two fonts, the images, then each page with its drawing.
fn write(pages: &[String], images: &[Image]) -> Vec<u8> {
    let mut f = File {
        bytes: b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n".to_vec(),
        starts: Vec::new(),
    };
    let (total, first) = (pages.len(), 5 + images.len());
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
    for (i, (bytes, wide, high)) in images.iter().enumerate() {
        let _ = write!(shown, "/I{} {} 0 R ", i + 1, 5 + i);
        let dict = format!(
            "/Type /XObject /Subtype /Image /Width {wide} /Height {high} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode"
        );
        f.stream(&dict, bytes);
    }
    for (i, page) in pages.iter().enumerate() {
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
    f.finish()
}

/// A JPEG the PDF can show as it is, in three colours: its width and height.
pub fn colour_jpeg(bytes: &[u8]) -> Option<(u32, u32)> {
    if !bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return None;
    }
    let size = crate::files::dimensions(bytes)?;
    // The frame header: precision (8 bits), height (2), width (2), then how many colours.
    let [h, w] = [size.1, size.0].map(|n| u16::try_from(n).unwrap_or_default().to_be_bytes());
    let frame = [8, h[0], h[1], w[0], w[1], 3];
    bytes.windows(6).any(|x| x == frame).then_some(size)
}

#[cfg(test)]
mod tests {
    use super::*;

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

    fn text(body: &str) -> Block {
        Block {
            kind: Kind::Text,
            runs: vec![run(body, false)],
        }
    }

    fn paper(blocks: &[Block]) -> Vec<u8> {
        let mut p = Pdf::default();
        for b in blocks {
            p.block(b).unwrap();
        }
        p.finish("CTR-1", "").unwrap()
    }

    #[test]
    fn writes_text_over_as_many_pages_as_it_needs() {
        let short = paper(&[
            Block {
                kind: Kind::Heading,
                runs: vec![run("Rent", true)],
            },
            text("Rs (100) a month"),
        ]);
        assert!(short.starts_with(b"%PDF-1.4"));
        assert_eq!(pages(&short), 1);
        assert!(has(&short, "(\\(100\\)) Tj"));
        assert!(has(&short, "(CTR-1   Page 1 of 1) Tj"));
        check_table(&short);

        let clause = Block {
            kind: Kind::Item("1.".into()),
            ..text("A clause that says something")
        };
        assert_eq!(clause.plain(), "A clause that says something");
        let long = paper(&vec![clause; 120]);
        assert!(pages(&long) > 2);
        check_table(&long);

        // A text that is one word wider than the page is cut over lines, not lost.
        let wide = paper(&[text(&"x".repeat(300))]);
        assert_eq!(pages(&wide), 1);
        // "xref", "startxref" and "MediaBox" have the other three.
        assert_eq!(wide.iter().filter(|b| **b == b'x').count(), 300 + 3);
    }

    #[test]
    fn repeats_the_head_of_a_table_and_wraps_its_cells() {
        let columns = [
            Column {
                title: "What",
                share: 3.0,
                right: false,
            },
            Column {
                title: "Amount",
                share: 1.0,
                right: true,
            },
        ];
        let name = "A long name of something paid ".repeat(6);
        let mut rows = vec![Row::new([name, "₹5".into()]); 40];
        rows.push(Row::total(["Total".into(), "₹200".into()]));
        // One cell taller than a page goes on over the pages it needs.
        rows.push(Row::new(["word ".repeat(2000), String::new()]));
        let mut p = Pdf::new();
        p.table(&columns, &rows, 10.0).unwrap();
        let pdf = p.finish("", "Draft").unwrap();
        check_table(&pdf);
        let n = pages(&pdf);
        assert!(n > 4, "{n}");
        let count = |text: &str| {
            let all = pdf.windows(text.len());
            all.filter(|w| *w == text.as_bytes()).count()
        };
        assert!(count("(Amount) Tj") > 2);
        assert_eq!(count("(Draft) Tj"), n);
        // Amounts end at the right margin.
        let start = PAGE.0 - MARGIN - width(b"200", true, 10.0);
        assert!(has(&pdf, &format!("BT /B 10.0 Tf {start:.2} ")));

        let bare = [Column {
            title: "",
            ..columns[0]
        }];
        let mut p = Pdf::new();
        p.table(&bare, &[Row::new(["Asha".into()])], 10.0).unwrap();
        let pdf = p.finish("", "").unwrap();
        assert!(has(&pdf, "(Asha) Tj") && !has(&pdf, " l S 0 G"));
        let hindi = [Row::new(["आशा".into()])];
        assert_eq!(Pdf::new().table(&columns, &hindi, 10.0), Err('आ'));
    }

    #[test]
    fn prints_latin_letters_and_names_the_first_it_cannot() {
        assert_eq!(
            encode("₹5 “é” –\u{200b}").unwrap(),
            b"Rs. 5 \x93\xE9\x94 \x96"
        );
        assert_eq!(Pdf::new().block(&text("नमस्ते")), Err('न'));
        let refused = or_print(Pdf::new().line("नमस्ते", false, 10.0), "letter").unwrap_err();
        assert_eq!(refused.status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(
            refused.message,
            "The PDF cannot print “न” yet. Use Print in your browser to save this letter as a PDF."
        );
        assert!(width(b"\x97", false, 10.0) > width(b"\xC9", false, 10.0));
        assert!(width(b"\x95\x91", true, 10.0) > 0.0);
    }

    #[test]
    fn shows_a_jpeg_it_can() {
        let jpeg = [
            0xFF, 0xD8, 0xFF, 0xC0, 0, 17, 8, 0, 160, 2, 8, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1,
        ];
        assert_eq!(colour_jpeg(&jpeg), Some((520, 160)));
        let mut grey = jpeg;
        grey[11] = 1;
        assert_eq!(colour_jpeg(&grey), None);
        assert_eq!(colour_jpeg(b"no image"), None);
        let mut p = Pdf::new();
        p.rule();
        p.image(&(jpeg.to_vec(), 520, 160));
        let pdf = p.finish("", "").unwrap();
        assert!(has(&pdf, "/DCTDecode") && has(&pdf, "/I1 Do"));
        check_table(&pdf);
    }
}
