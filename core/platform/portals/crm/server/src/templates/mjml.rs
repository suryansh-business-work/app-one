//! The email design every CRM template renders in (Duncit's `catalogue/tokens.ts`, `mjml.head.ts`, the "service"
//! header and footer fragment and the starter body, restated with the dashapp palette), plus the placeholder rules
//! (`applyVars`, `detectVariables`), the slug rule and the MJML compile (mrml).
//!
//! A stored template is only its body (`<mj-body>`) and its title and preview line: the shared head (attributes,
//! phone layout, dark mode) and the header and footer are put around it when it is rendered, so a design change
//! reaches every template and a template stays small. The theme (`theme.rs`) is applied after that wrap, as a remap
//! of the token colours written below.

use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::sync::OnceLock;

/// The colours every CRM email is drawn with (light). The theme remaps each of them.
pub mod color {
    /// The page behind the card.
    pub const CANVAS: &str = "#f6f5f8";
    /// The card.
    pub const SURFACE: &str = "#ffffff";
    /// A quiet panel inside the card.
    pub const PANEL: &str = "#faf9fb";
    /// Hairlines and card edges.
    pub const BORDER: &str = "#e1dee6";
    /// Headings and values.
    pub const INK: &str = "#121016";
    /// Body copy.
    pub const BODY: &str = "#4f4a58";
    /// Captions, notes, the footer.
    pub const MUTED: &str = "#6a6573";
    /// The brand stripe over the header. Decoration only.
    pub const BRAND: &str = "#d10f49";
    /// Buttons and links.
    pub const PRIMARY: &str = "#b80c3f";
    /// Text on a button.
    pub const ON_PRIMARY: &str = "#ffffff";
}

/// The same palette for a reader whose mail app is in dark mode, keyed by the light value it replaces.
pub mod dark {
    use super::color as c;
    /// Fills, light to dark.
    pub const FILL: [(&str, &str); 3] = [
        (c::CANVAS, "#0d0c10"),
        (c::SURFACE, "#16141a"),
        (c::PANEL, "#1d1b22"),
    ];
    /// Text colours, light to dark.
    pub const TEXT: [(&str, &str); 4] = [
        (c::INK, "#f3f1f6"),
        (c::BODY, "#d6d2dc"),
        (c::MUTED, "#aaa5b3"),
        (c::PRIMARY, "#ff7d9f"),
    ];
    /// Hairlines, light to dark (the brand stripe melts into the dark card).
    pub const EDGE: [(&str, &str); 2] = [(c::BORDER, "#28252e"), (c::BRAND, "#16141a")];
}

/// The type scale and spacing.
pub mod space {
    pub const FAMILY: &str =
        "Inter, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
    pub const BODY_SIZE: &str = "15px";
    pub const BODY_LINE: &str = "24px";
    pub const GUTTER: &str = "32px";
    pub const GUTTER_NARROW: &str = "20px";
    pub const CARD_RADIUS: &str = "16px";
    pub const PANEL_RADIUS: &str = "12px";
    pub const BUTTON_RADIUS: &str = "10px";
    pub const BODY_WIDTH: &str = "600px";
    pub const LOGO_WIDTH: &str = "112px";
}

/// The longest MJML a template may hold (the module's long-text limit).
pub const MJML_MAX: usize = 10_000;

fn dark_css() -> String {
    let mut rules = String::new();
    for (light, dark) in dark::FILL {
        let _ = write!(
            rules,
            "[style*=\"background:{light}\"],[style*=\"background-color:{light}\"],[bgcolor=\"{light}\"]{{background:{dark}!important;background-color:{dark}!important}}"
        );
    }
    for (light, dark) in dark::TEXT {
        let _ = write!(
            rules,
            "[style^=\"color:{light}\"],[style*=\";color:{light}\"]{{color:{dark}!important}}"
        );
    }
    for (light, dark) in dark::EDGE {
        let _ = write!(
            rules,
            "[style*=\"solid {light}\"]{{border-color:{dark}!important}}"
        );
    }
    format!(
        "    <mj-raw><style type=\"text/css\">@media (prefers-color-scheme: dark) {{{rules}}}</style></mj-raw>"
    )
}

/// Everything the shared `<mj-head>` carries: the colour scheme, the default attributes, the phone layout and dark
/// mode. Put into every template's head when it is rendered.
pub fn head() -> &'static str {
    static HEAD: OnceLock<String> = OnceLock::new();
    HEAD.get_or_init(|| {
        use color as c;
        use space as s;
        format!(
            r#"    <mj-raw><meta name="color-scheme" content="light dark" /><meta name="supported-color-schemes" content="light dark" /></mj-raw>
    <mj-attributes>
      <mj-all font-family="{family}" />
      <mj-text color="{body}" font-size="{size}" line-height="{line}" padding="0" />
      <mj-button background-color="{primary}" color="{on}" border-radius="{radius}" font-size="{size}" font-weight="700" inner-padding="15px 32px" padding="0" />
    </mj-attributes>
    <mj-style>
      :root {{ color-scheme: light dark; supported-color-schemes: light dark; }}
      a {{ color: {primary}; }}
      h1 {{ margin: 0; }}
      @media only screen and (max-width: 479px) {{
        .gutter > table > tbody > tr > td {{ padding-left: {narrow} !important; padding-right: {narrow} !important; }}
        .cta table {{ width: 100% !important; }}
        .cta a {{ display: block !important; }}
      }}
    </mj-style>
{dark}"#,
            family = s::FAMILY,
            body = c::BODY,
            size = s::BODY_SIZE,
            line = s::BODY_LINE,
            primary = c::PRIMARY,
            on = c::ON_PRIMARY,
            radius = s::BUTTON_RADIUS,
            narrow = s::GUTTER_NARROW,
            dark = dark_css(),
        )
    })
}

/// The values the header and footer need, filled in like any other placeholder.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Brand {
    /// The email logo (the CRM's chosen one, else the organization's); None draws the brand name instead.
    pub logo_url: Option<String>,
    pub name: String,
    /// The footer's sentence (Settings › Email › Footer, else why the reader got this email).
    pub footer_note: String,
}

impl Brand {
    /// The brand placeholders: `brand_logo_url`, `brand_name`, `footer_note`.
    pub fn vars(&self) -> BTreeMap<String, String> {
        let mut v = BTreeMap::new();
        v.insert(
            "brand_logo_url".to_owned(),
            self.logo_url.clone().unwrap_or_default(),
        );
        v.insert("brand_name".to_owned(), escape(&self.name));
        v.insert("footer_note".to_owned(), escape(&self.footer_note));
        v
    }
}

/// The default footer sentence: a person writing to a person, inviting a reply.
pub fn default_footer_note(brand: &str) -> String {
    format!(
        "You are getting this email because you are in touch with {brand}. Just reply to it to reach us."
    )
}

/// The card's top: the brand stripe and the logo (or the brand name when there is no logo).
fn header(brand: &Brand) -> String {
    use color as c;
    use space as s;
    let mark = if brand.logo_url.is_some() {
        format!(
            r#"<mj-image src="{{{{brand_logo_url}}}}" alt="{{{{brand_name}}}}" width="{}" align="left" padding="0" />"#,
            s::LOGO_WIDTH
        )
    } else {
        format!(
            r#"<mj-text color="{}" font-size="18px" line-height="26px" font-weight="800" padding="0">{{{{brand_name}}}}</mj-text>"#,
            c::INK
        )
    };
    format!(
        r#"    <mj-section css-class="gutter" background-color="{surface}" border-top="4px solid {brand}" border-left="1px solid {border}" border-right="1px solid {border}" border-radius="{radius} {radius} 0 0" padding="24px {gutter} 8px {gutter}">
      <mj-column>{mark}</mj-column>
    </mj-section>"#,
        surface = c::SURFACE,
        brand = c::BRAND,
        border = c::BORDER,
        radius = s::CARD_RADIUS,
        gutter = s::GUTTER,
    )
}

/// The card's bottom: why the reader got this, and who sent it.
fn footer() -> String {
    use color as c;
    use space as s;
    format!(
        r#"    <mj-section css-class="gutter" background-color="{surface}" border-left="1px solid {border}" border-right="1px solid {border}" border-bottom="1px solid {border}" border-radius="0 0 {radius} {radius}" padding="16px {gutter} 24px {gutter}">
      <mj-column border-top="1px solid {border}" padding-top="16px">
        <mj-text align="center" font-size="12px" line-height="18px" color="{muted}">{{{{footer_note}}}}<br />{{{{brand_name}}}}</mj-text>
      </mj-column>
    </mj-section>"#,
        surface = c::SURFACE,
        border = c::BORDER,
        muted = c::MUTED,
        radius = s::CARD_RADIUS,
        gutter = s::GUTTER,
    )
}

/// The body a new template starts from: the real card (heading, greeting, a paragraph, a button and a closing
/// note), written with the tokens so the theme reaches it.
pub fn starter() -> String {
    use color as c;
    use space as s;
    format!(
        r#"<mjml>
  <mj-head>
    <mj-title>A note from {{{{ sender_name }}}}</mj-title>
    <mj-preview>A short line the inbox shows beside the subject.</mj-preview>
  </mj-head>
  <mj-body background-color="{canvas}" width="{width}">
    <mj-section css-class="gutter" background-color="{surface}" border-left="1px solid {border}" border-right="1px solid {border}" padding="20px {gutter} 8px {gutter}">
      <mj-column>
        <mj-text color="{ink}" padding="0 0 20px 0"><h1 style="margin:0;font-size:30px;line-height:38px;font-weight:800;color:{ink}">Your email heading</h1></mj-text>
        <mj-text color="{ink}" font-size="17px" line-height="26px" font-weight="700" padding="0 0 6px 0">Hi {{{{ first_name }}}},</mj-text>
        <mj-text padding="0 0 24px 0">Write the opening paragraph here: who you are, why you are writing, and what you would like them to do next.</mj-text>
        <mj-button css-class="cta" href="{{{{ website }}}}" align="left">Learn more</mj-button>
        <mj-text color="{muted}" padding="24px 0 0 0">Questions? Reply to this email and {{{{ sender_name }}}} will get back to you.</mj-text>
      </mj-column>
    </mj-section>
  </mj-body>
</mjml>
"#,
        canvas = c::CANVAS,
        width = s::BODY_WIDTH,
        surface = c::SURFACE,
        border = c::BORDER,
        gutter = s::GUTTER,
        ink = c::INK,
        muted = c::MUTED,
    )
}

/// The end of the opening tag `<name …>` at or after `from` (index after `>`), and whether it closes itself.
fn open_tag(source: &str, name: &str) -> Option<(usize, usize, bool)> {
    let lower = source.to_ascii_lowercase();
    let mut from = 0;
    while let Some(at) = lower[from..].find(&format!("<{name}")) {
        let start = from + at;
        let after = start + name.len() + 1;
        let next = lower[after..].chars().next();
        if matches!(next, Some(c) if c.is_whitespace() || c == '>' || c == '/') {
            let end = lower[after..].find('>')? + after + 1;
            let self_closing = source[..end].trim_end_matches('>').ends_with('/');
            return Some((start, end, self_closing));
        }
        from = after;
    }
    None
}

/// The template inside the shared head and the header and footer fragment. A document this cannot read (no
/// `<mjml>`) is left as it is, so the compile names the problem.
pub fn wrap(mjml: &str, brand: &Brand) -> String {
    let mut out = mjml.to_owned();
    // The head.
    match open_tag(&out, "mj-head") {
        Some((start, end, true)) => {
            out.replace_range(start..end, &format!("<mj-head>\n{}\n  </mj-head>", head()));
        }
        Some((_, end, false)) => out.insert_str(end, &format!("\n{}", head())),
        None => {
            if let Some((_, end, false)) = open_tag(&out, "mjml") {
                out.insert_str(end, &format!("\n  <mj-head>\n{}\n  </mj-head>", head()));
            }
        }
    }
    // The header and footer.
    if let Some((_, end, false)) = open_tag(&out, "mj-body") {
        let close = out.to_ascii_lowercase().rfind("</mj-body>");
        if let Some(close) = close.filter(|c| *c >= end) {
            out.insert_str(close, &format!("{}\n  ", footer()));
            out.insert_str(end, &format!("\n{}", header(brand)));
        }
    }
    out
}

/// What one compile gave: the HTML (empty when nothing could be built) and every problem found.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Compiled {
    pub html: String,
    pub errors: Vec<String>,
}

/// Compiles MJML to HTML. Problems are collected rather than thrown: a parse error leaves no HTML; unknown
/// attributes and elements are listed beside the HTML they did not stop.
pub fn compile(source: &str) -> Compiled {
    let parsed = match mrml::parse(source) {
        Ok(p) => p,
        Err(e) => {
            return Compiled {
                html: String::new(),
                errors: vec![format!("MJML could not be read: {e}")],
            };
        }
    };
    let mut errors: Vec<String> = parsed
        .warnings
        .iter()
        .map(|w| format!("{} at {}", w.kind, w.span))
        .collect();
    let opts = mrml::prelude::render::RenderOptions {
        disable_comments: true,
        ..Default::default()
    };
    let html = match parsed.element.render(&opts) {
        Ok(h) => h,
        Err(e) => {
            errors.push(format!("MJML could not be rendered: {e}"));
            String::new()
        }
    };
    if html.is_empty() && errors.is_empty() {
        errors.push("MJML produced no output".into());
    }
    Compiled { html, errors }
}

fn placeholder_re() -> &'static regex::Regex {
    static RE: OnceLock<regex::Regex> = OnceLock::new();
    RE.get_or_init(|| {
        regex::Regex::new(r"\{\{\s*([A-Za-z0-9_][A-Za-z0-9_.\-]*)\s*\}\}").expect("placeholder")
    })
}

/// Every `{{ name }}` (and `{{ custom.<key> }}`) the text uses, in order, without repeats.
pub fn detect_variables(text: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for c in placeholder_re().captures_iter(text) {
        let name = c[1].to_owned();
        if !out.contains(&name) {
            out.push(name);
        }
    }
    out
}

/// Fills the placeholders that have a value, up to four passes (a value may carry a placeholder of its own; the cap
/// stops one that names itself). Placeholders without a value stay as written.
pub fn apply_vars(source: &str, vars: &BTreeMap<String, String>) -> String {
    let mut out = source.to_owned();
    for _ in 0..4 {
        if !detect_variables(&out).iter().any(|k| vars.contains_key(k)) {
            break;
        }
        out = placeholder_re()
            .replace_all(&out, |c: &regex::Captures<'_>| {
                vars.get(&c[1]).cloned().unwrap_or_else(|| c[0].to_owned())
            })
            .into_owned();
    }
    out
}

/// A template's code key from its name: lower case, each run of other characters one dash, no dash at either end
/// ("Diwali Offer 2026" → "diwali-offer-2026"). Blank when the name has no letter or digit.
pub fn slugify(name: &str) -> String {
    let mut slug = String::new();
    let mut dash = false;
    for c in name.trim().to_lowercase().chars() {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            if dash && !slug.is_empty() {
                slug.push('-');
            }
            slug.push(c);
            dash = false;
        } else {
            dash = true;
        }
    }
    slug.chars()
        .take(120)
        .collect::<String>()
        .trim_end_matches('-')
        .to_owned()
}

/// Rendered HTML made to fit a message of at most `max` characters: first without the whitespace between tags,
/// then also without the Outlook-only conditional blocks (Outlook on Windows then draws the email narrower, every
/// other mail app the same). None when even that is too long.
pub fn fit(html: &str, max: usize) -> Option<String> {
    if html.chars().count() <= max {
        return Some(html.to_owned());
    }
    static GAP: OnceLock<regex::Regex> = OnceLock::new();
    static MSO: OnceLock<regex::Regex> = OnceLock::new();
    let gap = GAP.get_or_init(|| regex::Regex::new(r">\s+<").expect("gap"));
    let mso = MSO.get_or_init(|| {
        regex::Regex::new(r"(?s)<!--\[if (?:mso|lte mso 11|mso \| IE)\]>.*?<!\[endif\]-->")
            .expect("mso")
    });
    let tight = gap.replace_all(html, "><").into_owned();
    if tight.chars().count() <= max {
        return Some(tight);
    }
    let lean = mso.replace_all(&tight, "").into_owned();
    (lean.chars().count() <= max).then_some(lean)
}

/// Text safe inside HTML.
pub fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// An older plain-text or simple-HTML template body as MJML on the starter's card, so it opens in the editor.
pub fn from_body(body: &str) -> String {
    use color as c;
    use space as s;
    let looks_html = body.contains('<') && body.contains('>');
    let text = if looks_html {
        body.to_owned()
    } else {
        escape(body).replace('\n', "<br />")
    };
    format!(
        r#"<mjml>
  <mj-body background-color="{canvas}" width="{width}">
    <mj-section css-class="gutter" background-color="{surface}" border-left="1px solid {border}" border-right="1px solid {border}" padding="20px {gutter} 8px {gutter}">
      <mj-column>
        <mj-text>{text}</mj-text>
      </mj-column>
    </mj-section>
  </mj-body>
</mjml>
"#,
        canvas = c::CANVAS,
        width = s::BODY_WIDTH,
        surface = c::SURFACE,
        border = c::BORDER,
        gutter = s::GUTTER,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn brand() -> Brand {
        Brand {
            logo_url: Some("https://crm.example/logo.png".into()),
            name: "Acme & Co".into(),
            footer_note: "Reply any time.".into(),
        }
    }

    #[test]
    fn starter_compiles_cleanly_inside_the_fragment() {
        let wrapped = wrap(&starter(), &brand());
        let out = compile(&wrapped);
        assert!(out.errors.is_empty(), "{:?}", out.errors);
        assert!(out.html.contains("Your email heading"));
        assert!(out.html.contains("{{brand_logo_url}}"));
        assert!(out.html.contains("prefers-color-scheme: dark"));
        let filled = apply_vars(&out.html, &brand().vars());
        assert!(filled.contains("https://crm.example/logo.png"));
        assert!(filled.contains("Acme &amp; Co"));
        assert!(
            filled.contains("{{ first_name }}"),
            "unfilled placeholders stay"
        );
    }

    #[test]
    fn wraps_documents_without_a_head_or_with_a_closed_one() {
        let bare = "<mjml><mj-body><mj-section><mj-column><mj-text>Hi</mj-text></mj-column></mj-section></mj-body></mjml>";
        let w = wrap(bare, &Brand::default());
        assert!(w.contains("<mj-head>") && w.contains("mj-attributes"));
        assert!(
            w.contains("{{brand_name}}"),
            "no logo: the brand name is drawn"
        );
        assert!(compile(&w).errors.is_empty());
        let closed = "<mjml><mj-head /><mj-body></mj-body></mjml>";
        assert!(wrap(closed, &brand()).contains("<mj-head>\n"));
        assert_eq!(wrap("not mjml", &brand()), "not mjml");
    }

    #[test]
    fn reports_problems() {
        let broken = compile("<mjml><mj-body><mj-section>");
        assert!(broken.html.is_empty());
        assert!(broken.errors[0].starts_with("MJML could not be read"));
        let odd = compile(
            "<mjml><mj-body><mj-section><mj-column><mj-text foo=\"1\">x</mj-text></mj-column></mj-section></mj-body></mjml>",
        );
        assert!(!odd.html.is_empty());
    }

    #[test]
    fn fills_and_detects_placeholders() {
        let mut vars = BTreeMap::new();
        vars.insert("name".to_owned(), "Asha".to_owned());
        vars.insert("greeting".to_owned(), "Hi {{ name }}".to_owned());
        vars.insert("loop".to_owned(), "{{loop}}".to_owned());
        assert_eq!(
            apply_vars("{{greeting}}, {{ custom.size }}", &vars),
            "Hi Asha, {{ custom.size }}"
        );
        assert_eq!(apply_vars("{{loop}}", &vars), "{{loop}}");
        assert_eq!(
            detect_variables("{{ name }} {{custom.size}} {{name}} {{ bad key }}"),
            vec!["name", "custom.size"]
        );
    }

    #[test]
    fn makes_slugs() {
        assert_eq!(slugify("Diwali Offer 2026"), "diwali-offer-2026");
        assert_eq!(slugify("  --Hello__World!! "), "hello-world");
        assert_eq!(slugify("!!!"), "");
    }

    #[test]
    fn turns_old_bodies_into_mjml() {
        let m = from_body("Hi {{ name }}\nA & B");
        assert!(m.contains("Hi {{ name }}<br />A &amp; B"));
        assert!(compile(&wrap(&m, &brand())).errors.is_empty());
        assert!(from_body("<p>Hi</p>").contains("<p>Hi</p>"));
    }

    #[test]
    fn fits_a_message_by_dropping_whitespace_then_outlook_blocks() {
        let html = "<p>a</p>\n   <!--[if mso | IE]><table><tr><td><![endif]--><p>b</p><!--[if !mso]><!--><i>c</i><!--<![endif]-->";
        assert_eq!(fit(html, 1000).as_deref(), Some(html));
        let tight = fit(html, 105).unwrap();
        assert!(!tight.contains("\n") && tight.contains("if mso | IE"));
        let lean = fit(html, 70).unwrap();
        assert!(!lean.contains("if mso | IE") && lean.contains("if !mso"));
        assert_eq!(fit(html, 10), None);
        let starter = compile(&wrap(&starter(), &brand())).html;
        assert!(fit(&starter, MJML_MAX).is_some(), "the starter can be sent");
    }
}
