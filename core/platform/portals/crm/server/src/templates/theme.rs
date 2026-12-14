//! The CRM's own email look (CRM › Email templates › Settings › Theme), Duncit's `crmEmailTheme.ts`.
//!
//! Every CRM email is drawn from the tokens in `mjml.rs`: the starter, the AI writer and the header and footer all
//! write those exact values. So the theme is applied when an email is rendered, as a remap from each token to the
//! CRM's choice: a theme change reaches every template, the preview and the next send at once, and a theme left at
//! its defaults renders exactly what it did before.

use super::mjml::{color as c, dark as d, space as s};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;

/// A font the theme can pick, stored by key so no CSS ever comes from input.
pub struct Font {
    pub key: &'static str,
    pub label: &'static str,
    pub stack: &'static str,
    /// A Google Fonts stylesheet for mail apps that load web fonts; the stack falls back.
    pub href: Option<&'static str>,
}

pub const FONTS: [Font; 7] = [
    Font {
        key: "inter",
        label: "Inter",
        stack: s::FAMILY,
        href: Some(
            "https://fonts.googleapis.com/css2?display=swap&family=Inter:wght@400;600;700;800",
        ),
    },
    Font {
        key: "poppins",
        label: "Poppins",
        stack: "Poppins, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
        href: Some(
            "https://fonts.googleapis.com/css2?display=swap&family=Poppins:wght@400;600;700;800",
        ),
    },
    Font {
        key: "montserrat",
        label: "Montserrat",
        stack: "Montserrat, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
        href: Some(
            "https://fonts.googleapis.com/css2?display=swap&family=Montserrat:wght@400;600;700;800",
        ),
    },
    Font {
        key: "lato",
        label: "Lato",
        stack: "Lato, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
        href: Some("https://fonts.googleapis.com/css2?display=swap&family=Lato:wght@400;700;900"),
    },
    Font {
        key: "playfair",
        label: "Playfair Display",
        stack: "'Playfair Display', Georgia, 'Times New Roman', serif",
        href: Some(
            "https://fonts.googleapis.com/css2?display=swap&family=Playfair+Display:wght@600;700;800",
        ),
    },
    Font {
        key: "helvetica",
        label: "Helvetica / Arial",
        stack: "Helvetica, Arial, sans-serif",
        href: None,
    },
    Font {
        key: "georgia",
        label: "Georgia",
        stack: "Georgia, 'Times New Roman', serif",
        href: None,
    },
];

pub fn font(key: &str) -> &'static Font {
    FONTS.iter().find(|f| f.key == key).unwrap_or(&FONTS[0])
}

fn is_font(key: &str) -> bool {
    FONTS.iter().any(|f| f.key == key)
}

/// The pixel ranges each number accepts: (field, label, min, max).
pub const RANGES: [(&str, &str, i64, i64); 4] = [
    ("baseFontSize", "Base font size", 13, 18),
    ("contentPadding", "Content padding", 16, 48),
    ("buttonRadius", "Button radius", 0, 28),
    ("panelRadius", "Panel radius", 0, 28),
];

/// The light colour fields, their label and the token each replaces.
pub const LIGHT: [(&str, &str, &str); 9] = [
    ("primaryColor", "Primary colour", c::PRIMARY),
    ("accentColor", "Accent colour", c::BRAND),
    ("headingColor", "Heading colour", c::INK),
    ("textColor", "Text colour", c::BODY),
    ("mutedColor", "Muted colour", c::MUTED),
    ("backgroundColor", "Background colour", c::CANVAS),
    ("cardColor", "Card colour", c::SURFACE),
    ("panelColor", "Panel colour", c::PANEL),
    ("borderColor", "Border colour", c::BORDER),
];

/// The dark colour fields, their label and the dark value each replaces.
pub const DARK: [(&str, &str, &str); 5] = [
    (
        "darkBackgroundColor",
        "Dark background colour",
        d::FILL[0].1,
    ),
    ("darkCardColor", "Dark card colour", d::FILL[1].1),
    ("darkHeadingColor", "Dark heading colour", d::TEXT[0].1),
    ("darkTextColor", "Dark text colour", d::TEXT[1].1),
    ("darkPrimaryColor", "Dark primary colour", d::TEXT[3].1),
];

/// The theme, every field filled.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Theme {
    pub primary_color: String,
    pub accent_color: String,
    pub heading_color: String,
    pub text_color: String,
    pub muted_color: String,
    pub background_color: String,
    pub card_color: String,
    pub panel_color: String,
    pub border_color: String,
    pub dark_background_color: String,
    pub dark_card_color: String,
    pub dark_heading_color: String,
    pub dark_text_color: String,
    pub dark_primary_color: String,
    pub body_font: String,
    pub heading_font: String,
    pub base_font_size: i64,
    pub content_padding: i64,
    pub button_radius: i64,
    pub panel_radius: i64,
    /// `AUTO` (follows the reader's dark mode) or `LIGHT` (always light).
    pub color_mode: String,
}

fn px(v: &str) -> i64 {
    v.trim_end_matches("px").parse().unwrap_or(0)
}

impl Default for Theme {
    fn default() -> Self {
        Self {
            primary_color: c::PRIMARY.into(),
            accent_color: c::BRAND.into(),
            heading_color: c::INK.into(),
            text_color: c::BODY.into(),
            muted_color: c::MUTED.into(),
            background_color: c::CANVAS.into(),
            card_color: c::SURFACE.into(),
            panel_color: c::PANEL.into(),
            border_color: c::BORDER.into(),
            dark_background_color: DARK[0].2.into(),
            dark_card_color: DARK[1].2.into(),
            dark_heading_color: DARK[2].2.into(),
            dark_text_color: DARK[3].2.into(),
            dark_primary_color: DARK[4].2.into(),
            body_font: "inter".into(),
            heading_font: "inter".into(),
            base_font_size: px(s::BODY_SIZE),
            content_padding: px(s::GUTTER),
            button_radius: px(s::BUTTON_RADIUS),
            panel_radius: px(s::PANEL_RADIUS),
            color_mode: "AUTO".into(),
        }
    }
}

/// `#rgb` / `#rrggbb` (any case) → `#rrggbb`, or None when it is not a colour.
pub fn normalize_hex(value: &str) -> Option<String> {
    let v = value.trim().to_ascii_lowercase();
    let hex = v.strip_prefix('#')?;
    if !hex.chars().all(|ch| ch.is_ascii_hexdigit()) {
        return None;
    }
    match hex.len() {
        6 => Some(v),
        3 => Some(format!(
            "#{}",
            hex.chars().flat_map(|ch| [ch, ch]).collect::<String>()
        )),
        _ => None,
    }
}

impl Theme {
    fn as_map(&self) -> Map<String, Value> {
        match serde_json::to_value(self) {
            Ok(Value::Object(m)) => m,
            _ => Map::new(),
        }
    }

    fn from_map(m: Map<String, Value>) -> Self {
        serde_json::from_value(Value::Object(m)).unwrap_or_default()
    }

    fn color(&self, field: &str) -> String {
        self.as_map()
            .get(field)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned()
    }

    /// A stored theme (possibly partial, from an older document) completed with the defaults; anything that is
    /// not valid is ignored.
    pub fn complete(stored: Option<&Value>) -> Self {
        let mut out = Self::default().as_map();
        let Some(Value::Object(stored)) = stored else {
            return Self::from_map(out);
        };
        for (field, _, _) in LIGHT.iter().chain(DARK.iter()) {
            if let Some(hex) = stored
                .get(*field)
                .and_then(Value::as_str)
                .and_then(normalize_hex)
            {
                out.insert((*field).into(), hex.into());
            }
        }
        for field in ["bodyFont", "headingFont"] {
            if let Some(f) = stored
                .get(field)
                .and_then(Value::as_str)
                .filter(|f| is_font(f))
            {
                out.insert(field.into(), f.into());
            }
        }
        for (field, _, min, max) in RANGES {
            if let Some(n) = stored
                .get(field)
                .and_then(Value::as_i64)
                .filter(|n| (min..=max).contains(n))
            {
                out.insert(field.into(), n.into());
            }
        }
        if let Some(m) = stored
            .get("colorMode")
            .and_then(Value::as_str)
            .filter(|m| *m == "AUTO" || *m == "LIGHT")
        {
            out.insert("colorMode".into(), m.into());
        }
        Self::from_map(out)
    }

    /// Checks a change (any subset of the fields) on top of `base`. Errors are keyed by field, in the words the
    /// settings page shows; the result is the whole new theme with colours normalised.
    pub fn validate(
        base: &Theme,
        input: &Map<String, Value>,
    ) -> Result<Theme, BTreeMap<String, String>> {
        let mut errors = BTreeMap::new();
        let mut out = base.as_map();
        let known: Vec<&str> = LIGHT
            .iter()
            .chain(DARK.iter())
            .map(|(f, _, _)| *f)
            .chain(["bodyFont", "headingFont", "colorMode"])
            .chain(RANGES.iter().map(|(f, ..)| *f))
            .collect();
        for key in input.keys() {
            if !known.contains(&key.as_str()) {
                errors.insert(key.clone(), "This is not a theme setting.".into());
            }
        }
        for (field, label, _) in LIGHT.iter().chain(DARK.iter()) {
            let Some(v) = input.get(*field) else { continue };
            match v.as_str().and_then(normalize_hex) {
                Some(hex) => {
                    out.insert((*field).into(), hex.into());
                }
                None => {
                    errors.insert(
                        (*field).into(),
                        format!("{label} must be a hex colour like #D10F49."),
                    );
                }
            }
        }
        for field in ["bodyFont", "headingFont"] {
            let Some(v) = input.get(field) else { continue };
            match v.as_str().filter(|f| is_font(f)) {
                Some(f) => {
                    out.insert(field.into(), f.into());
                }
                None => {
                    errors.insert(
                        field.into(),
                        format!("Unknown font \"{}\".", v.as_str().unwrap_or_default()),
                    );
                }
            }
        }
        for (field, _, min, max) in RANGES {
            let Some(v) = input.get(field) else { continue };
            match v.as_i64().filter(|n| (min..=max).contains(n)) {
                Some(n) => {
                    out.insert(field.into(), n.into());
                }
                None => {
                    errors.insert(
                        field.into(),
                        format!("Use a whole number from {min} to {max}."),
                    );
                }
            }
        }
        if let Some(v) = input.get("colorMode") {
            match v.as_str().filter(|m| *m == "AUTO" || *m == "LIGHT") {
                Some(m) => {
                    out.insert("colorMode".into(), m.into());
                }
                None => {
                    errors.insert(
                        "colorMode".into(),
                        "Colour mode must be AUTO or LIGHT.".into(),
                    );
                }
            }
        }
        if errors.is_empty() {
            Ok(Self::from_map(out))
        } else {
            Err(errors)
        }
    }

    pub fn is_default(&self) -> bool {
        *self == Self::default()
    }

    /// Puts the theme on an email's MJML (already wrapped in its fragment). A default theme changes nothing.
    pub fn apply(&self, source: &str) -> String {
        if self.is_default() {
            return source.to_owned();
        }
        let mut out = self.apply_shapes(source);
        out = self.apply_colors(&out);
        if self.color_mode == "LIGHT" {
            out = light_only(&out);
        }
        match out.find("</mj-head>") {
            Some(at) => format!("{}{}\n  {}", &out[..at], self.head_extras(), &out[at..]),
            None => out,
        }
    }

    fn apply_shapes(&self, source: &str) -> String {
        let size = self.base_font_size;
        let line = (size as f64 * 1.6).round() as i64;
        source
            .replace(
                &format!("font-family=\"{}\"", s::FAMILY),
                &format!("font-family=\"{}\"", font(&self.body_font).stack),
            )
            .replace(
                &format!(
                    "font-size=\"{}\" line-height=\"{}\" padding=\"0\"",
                    s::BODY_SIZE,
                    s::BODY_LINE
                ),
                &format!("font-size=\"{size}px\" line-height=\"{line}px\" padding=\"0\""),
            )
            .replace(
                &format!("border-radius=\"{}\"", s::BUTTON_RADIUS),
                &format!("border-radius=\"{}px\"", self.button_radius),
            )
            .replace(
                &format!("border-radius=\"{}\"", s::PANEL_RADIUS),
                &format!("border-radius=\"{}px\"", self.panel_radius),
            )
    }

    fn apply_colors(&self, source: &str) -> String {
        let mut light = BTreeMap::new();
        for (field, _, token) in LIGHT {
            if field != "cardColor" {
                light.insert(token.to_owned(), self.color(field));
            }
        }
        let mut fill = BTreeMap::new();
        fill.insert(c::SURFACE.to_owned(), self.card_color.clone());
        let mut both = light.clone();
        for (field, _, token) in DARK {
            both.insert(token.to_owned(), self.color(field));
        }
        let mut out = String::new();
        let mut cursor = 0;
        for (start, end) in dark_spans(source) {
            out.push_str(&remap_hex(&source[cursor..start], &light, &fill));
            out.push_str(&remap_hex(&source[start..end], &both, &fill));
            cursor = end;
        }
        out.push_str(&remap_hex(&source[cursor..], &light, &fill));
        out
    }

    fn head_extras(&self) -> String {
        let mut keys = vec![self.body_font.as_str()];
        if self.heading_font != self.body_font {
            keys.push(&self.heading_font);
        }
        let mut lines: Vec<String> = keys
            .into_iter()
            .map(font)
            .filter_map(|f| {
                f.href.map(|h| {
                    format!(
                        "    <mj-font name=\"{}\" href=\"{}\" />",
                        f.label,
                        h.replace('&', "&amp;")
                    )
                })
            })
            .collect();
        let gutter = format!("{}px", self.content_padding);
        lines.push("    <mj-style>".into());
        lines.push(format!(
            "      h1, h2, h3 {{ font-family: {} !important; }}",
            font(&self.heading_font).stack
        ));
        lines.push("      @media only screen and (min-width: 480px) {".into());
        lines.push(format!("        .gutter > table > tbody > tr > td {{ padding-left: {gutter} !important; padding-right: {gutter} !important; }}"));
        lines.push("      }".into());
        lines.push("    </mj-style>".into());
        lines.join("\n")
    }
}

const DARK_QUERY: &str = "@media (prefers-color-scheme: dark)";

/// Every `<style>…</style>` span holding the dark-mode query, front to back.
fn dark_spans(source: &str) -> Vec<(usize, usize)> {
    let mut spans = Vec::new();
    let mut cursor = 0;
    while let Some(at) = source[cursor..].find(DARK_QUERY).map(|a| a + cursor) {
        let Some(start) = source[..at].rfind("<style") else {
            break;
        };
        let Some(close) = source[at..].find("</style>").map(|c| c + at) else {
            break;
        };
        let end = close + "</style>".len();
        spans.push((start, end));
        cursor = end;
    }
    spans
}

/// Drops the dark stylesheet and tells mail apps the email is light only.
fn light_only(source: &str) -> String {
    let mut out = source.to_owned();
    for (start, end) in dark_spans(source).into_iter().rev() {
        out.replace_range(start..end, "");
    }
    out.replace("content=\"light dark\"", "content=\"light\"")
        .replace(
            "color-scheme: light dark; supported-color-schemes: light dark;",
            "color-scheme: light; supported-color-schemes: light;",
        )
}

/// Whether the text before `at` makes a colour there a fill (`background:`, `background-color:`, `bgcolor=`,
/// with an optional space and quote).
fn in_fill_context(before: &str) -> bool {
    let lower = before.to_ascii_lowercase();
    let mut t = lower.as_str();
    t = t.strip_suffix('"').unwrap_or(t);
    t = t.strip_suffix(' ').unwrap_or(t);
    let Some(rest) = t.strip_suffix(':').or_else(|| t.strip_suffix('=')) else {
        return false;
    };
    let rest = rest.strip_suffix(' ').unwrap_or(rest);
    rest.ends_with("background") || rest.ends_with("background-color") || rest.ends_with("bgcolor")
}

/// Replaces every listed hex in one pass, so a colour moved onto another token's value is never moved twice.
/// Case-insensitive, and never inside a longer hex. `fill` entries apply only where the colour is a fill.
fn remap_hex(
    source: &str,
    map: &BTreeMap<String, String>,
    fill: &BTreeMap<String, String>,
) -> String {
    let map: BTreeMap<&str, &str> = map
        .iter()
        .filter(|(k, v)| k != v)
        .map(|(k, v)| (k.as_str(), v.as_str()))
        .collect();
    let fill: BTreeMap<&str, &str> = fill
        .iter()
        .filter(|(k, v)| k != v)
        .map(|(k, v)| (k.as_str(), v.as_str()))
        .collect();
    if map.is_empty() && fill.is_empty() {
        return source.to_owned();
    }
    let bytes = source.as_bytes();
    let mut out = String::with_capacity(source.len());
    let mut last = 0;
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'#' && i + 7 <= bytes.len() {
            let cand = &source[i..i + 7];
            let longer = bytes.get(i + 7).is_some_and(|b| b.is_ascii_hexdigit());
            if cand.is_ascii() && !longer {
                let key = cand.to_ascii_lowercase();
                let hit = fill
                    .get(key.as_str())
                    .filter(|_| in_fill_context(&source[..i]))
                    .or_else(|| map.get(key.as_str()));
                if let Some(to) = hit {
                    out.push_str(&source[last..i]);
                    out.push_str(to);
                    i += 7;
                    last = i;
                    continue;
                }
            }
        }
        i += 1;
    }
    out.push_str(&source[last..]);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::templates::mjml;
    use serde_json::json;

    #[test]
    fn defaults_change_nothing() {
        let src = mjml::wrap(&mjml::starter(), &mjml::Brand::default());
        assert_eq!(Theme::default().apply(&src), src);
        assert_eq!(Theme::complete(None), Theme::default());
        assert_eq!(
            Theme::complete(Some(&json!({"primaryColor": "nope", "baseFontSize": 99}))),
            Theme::default()
        );
    }

    #[test]
    fn normalises_colours() {
        assert_eq!(normalize_hex("#ABC").as_deref(), Some("#aabbcc"));
        assert_eq!(normalize_hex(" #D10F49 ").as_deref(), Some("#d10f49"));
        assert_eq!(normalize_hex("red"), None);
        assert_eq!(normalize_hex("#12345"), None);
    }

    #[test]
    fn validates_with_reasons() {
        let base = Theme::default();
        let bad = json!({"primaryColor": "blue", "bodyFont": "comic", "panelRadius": 40, "colorMode": "DARK", "x": 1});
        let errors = Theme::validate(&base, bad.as_object().unwrap()).unwrap_err();
        assert_eq!(
            errors["primaryColor"],
            "Primary colour must be a hex colour like #D10F49."
        );
        assert_eq!(errors["bodyFont"], "Unknown font \"comic\".");
        assert_eq!(errors["panelRadius"], "Use a whole number from 0 to 28.");
        assert_eq!(errors["colorMode"], "Colour mode must be AUTO or LIGHT.");
        assert!(errors.contains_key("x"));
        let ok = json!({"primaryColor": "#0A0", "baseFontSize": 16});
        let t = Theme::validate(&base, ok.as_object().unwrap()).unwrap();
        assert_eq!(t.primary_color, "#00aa00");
        assert_eq!(t.base_font_size, 16);
    }

    #[test]
    fn remaps_tokens_once_and_only_fills_for_the_card() {
        let theme = Theme {
            primary_color: c::INK.into(), // moved onto another token's value: must not move again
            heading_color: "#111111".into(),
            card_color: "#222222".into(),
            ..Theme::default()
        };
        let src = format!(
            "<a style=\"color:{}\"></a><b style=\"color:{}\"></b><td bgcolor=\"{}\"><span style=\"color:{}\">{}80</span>",
            c::PRIMARY,
            c::INK,
            c::SURFACE,
            c::ON_PRIMARY,
            c::INK
        );
        let out = theme.apply_colors(&src);
        assert!(out.contains(&format!("<a style=\"color:{}\"", c::INK)));
        assert!(out.contains("<b style=\"color:#111111\""));
        assert!(out.contains("bgcolor=\"#222222\""));
        assert!(
            out.contains(&format!("color:{}\"", c::ON_PRIMARY)),
            "button text stays white"
        );
        assert!(
            out.contains(&format!("{}80", c::INK)),
            "longer hex untouched"
        );
    }

    #[test]
    fn applies_shapes_fonts_dark_and_light_only() {
        let src = mjml::wrap(&mjml::starter(), &mjml::Brand::default());
        let theme = Theme {
            body_font: "georgia".into(),
            heading_font: "poppins".into(),
            base_font_size: 16,
            button_radius: 4,
            dark_card_color: "#010101".into(),
            ..Theme::default()
        };
        let out = theme.apply(&src);
        assert!(out.contains("font-family=\"Georgia, 'Times New Roman', serif\""));
        assert!(out.contains("font-size=\"16px\" line-height=\"26px\""));
        assert!(out.contains("border-radius=\"4px\""));
        assert!(out.contains("#010101"), "dark stylesheet remapped");
        assert!(out.contains("<mj-font name=\"Poppins\""));
        assert!(
            mjml::compile(&out).errors.is_empty(),
            "{:?}",
            mjml::compile(&out).errors
        );
        let light = Theme {
            color_mode: "LIGHT".into(),
            ..theme
        }
        .apply(&src);
        assert!(!light.contains("prefers-color-scheme: dark"));
        assert!(light.contains("content=\"light\""));
        assert!(mjml::compile(&light).errors.is_empty());
    }
}
