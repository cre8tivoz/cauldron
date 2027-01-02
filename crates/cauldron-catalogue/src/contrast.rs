//! WCAG 2.1 colour parsing, alpha compositing, luminance, and contrast math.
//!
//! Thresholds are locked to Cauldron's approved accessibility standards and must
//! never be weakened.

/// Minimum contrast ratio for normal body text (< 24px).
pub const TEXT_CONTRAST: f64 = 4.5;
/// Minimum contrast ratio for large text (24px+ or 18.66px+ bold).
pub const LARGE_TEXT_CONTRAST: f64 = 3.0;
/// Minimum contrast ratio for button labels against their fill.
pub const BUTTON_CONTRAST: f64 = 4.5;
/// Minimum contrast ratio for visible keyboard focus indicators.
pub const FOCUS_CONTRAST: f64 = 3.0;

/// An RGBA colour with RGB channels in `0.0..=255.0` and alpha in `0.0..=1.0`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rgba {
    /// Red channel (`0..=255`).
    pub r: f64,
    /// Green channel (`0..=255`).
    pub g: f64,
    /// Blue channel (`0..=255`).
    pub b: f64,
    /// Alpha channel (`0.0..=1.0`).
    pub a: f64,
}

impl Rgba {
    /// Constructs an opaque RGBA colour from 8-bit channels.
    pub const fn rgb(r: u8, g: u8, b: u8) -> Self {
        Self {
            r: r as f64,
            g: g as f64,
            b: b as f64,
            a: 1.0,
        }
    }
}

/// Parses a CSS colour string (`#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`,
/// `rgb(...)`, `rgba(...)`, `hsl(...)`, `hsla(...)`, or basic named colour).
pub fn parse_colour(value: &str) -> Option<Rgba> {
    let text = value.trim().to_ascii_lowercase();
    match text.as_str() {
        "transparent" => {
            return Some(Rgba {
                r: 0.0,
                g: 0.0,
                b: 0.0,
                a: 0.0,
            });
        }
        "black" => return Some(Rgba::rgb(0, 0, 0)),
        "white" => return Some(Rgba::rgb(255, 255, 255)),
        "red" => return Some(Rgba::rgb(255, 0, 0)),
        "blue" => return Some(Rgba::rgb(0, 0, 255)),
        "green" => return Some(Rgba::rgb(0, 128, 0)),
        "grey" | "gray" => return Some(Rgba::rgb(128, 128, 128)),
        _ => {}
    }

    if let Some(hex) = text.strip_prefix('#') {
        return parse_hex(hex);
    }
    if let Some(inner) = strip_fn(&text, "rgba").or_else(|| strip_fn(&text, "rgb")) {
        return parse_rgb_fn(inner);
    }
    if let Some(inner) = strip_fn(&text, "hsla").or_else(|| strip_fn(&text, "hsl")) {
        return parse_hsl_fn(inner);
    }
    None
}

fn strip_fn<'a>(text: &'a str, name: &str) -> Option<&'a str> {
    let rest = text.strip_prefix(name)?;
    let rest = rest.strip_prefix('(')?;
    rest.strip_suffix(')')
}

fn parse_hex(digits: &str) -> Option<Rgba> {
    if !digits.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let bytes = digits.as_bytes();
    match bytes.len() {
        3 | 4 => {
            let nibble = |idx: usize| -> Option<u8> {
                let ch = char::from(*bytes.get(idx)?);
                let v = ch.to_digit(16)?;
                u8::try_from(v * 17).ok()
            };
            let a = if bytes.len() == 4 {
                f64::from(nibble(3)?) / 255.0
            } else {
                1.0
            };
            Some(Rgba {
                r: f64::from(nibble(0)?),
                g: f64::from(nibble(1)?),
                b: f64::from(nibble(2)?),
                a,
            })
        }
        6 | 8 => {
            let pair = |idx: usize| -> Option<u8> {
                let slice = digits.get(idx * 2..idx * 2 + 2)?;
                u8::from_str_radix(slice, 16).ok()
            };
            let a = if bytes.len() == 8 {
                f64::from(pair(3)?) / 255.0
            } else {
                1.0
            };
            Some(Rgba {
                r: f64::from(pair(0)?),
                g: f64::from(pair(1)?),
                b: f64::from(pair(2)?),
                a,
            })
        }
        _ => None,
    }
}

fn parse_alpha_token(tok: &str) -> Option<f64> {
    let val = if let Some(pct) = tok.strip_suffix('%') {
        pct.parse::<f64>().ok()? / 100.0
    } else {
        tok.parse::<f64>().ok()?
    };
    val.is_finite().then(|| val.clamp(0.0, 1.0))
}

fn parse_rgb_channel(tok: &str) -> Option<f64> {
    let val = if let Some(pct) = tok.strip_suffix('%') {
        pct.parse::<f64>().ok()? * 2.55
    } else {
        tok.parse::<f64>().ok()?
    };
    val.is_finite().then(|| val.clamp(0.0, 255.0))
}

fn parse_rgb_fn(inner: &str) -> Option<Rgba> {
    let raw: Vec<&str> = inner
        .split(|c: char| c.is_ascii_whitespace() || c == ',' || c == '/')
        .filter(|s| !s.is_empty())
        .collect();
    if raw.len() != 3 && raw.len() != 4 {
        return None;
    }
    let r = parse_rgb_channel(raw[0])?;
    let g = parse_rgb_channel(raw[1])?;
    let b = parse_rgb_channel(raw[2])?;
    let a = match raw.get(3) {
        None => 1.0,
        Some(tok) => parse_alpha_token(tok)?,
    };
    Some(Rgba { r, g, b, a })
}

fn parse_hsl_hue_deg(tok: &str) -> Option<f64> {
    let deg = if let Some(v) = tok.strip_suffix("turn") {
        v.parse::<f64>().ok()? * 360.0
    } else if let Some(v) = tok.strip_suffix("grad") {
        v.parse::<f64>().ok()? * 0.9
    } else if let Some(v) = tok.strip_suffix("rad") {
        v.parse::<f64>().ok()?.to_degrees()
    } else {
        tok.trim_end_matches("deg").parse::<f64>().ok()?
    };
    deg.is_finite().then_some(deg)
}

fn parse_hsl_fn(inner: &str) -> Option<Rgba> {
    let raw: Vec<&str> = inner
        .split(|c: char| c.is_ascii_whitespace() || c == ',' || c == '/')
        .filter(|s| !s.is_empty())
        .collect();
    if raw.len() != 3 && raw.len() != 4 {
        return None;
    }
    let hue = parse_hsl_hue_deg(raw[0])?;
    let sat = (raw[1].trim_end_matches('%').parse::<f64>().ok()? / 100.0).clamp(0.0, 1.0);
    let light = (raw[2].trim_end_matches('%').parse::<f64>().ok()? / 100.0).clamp(0.0, 1.0);
    if !sat.is_finite() || !light.is_finite() {
        return None;
    }
    let chroma = (1.0 - (2.0 * light - 1.0).abs()) * sat;
    let sector = hue.rem_euclid(360.0) / 60.0;
    let second = chroma * (1.0 - ((sector % 2.0) - 1.0).abs());
    let (r1, g1, b1) = if sector < 1.0 {
        (chroma, second, 0.0)
    } else if sector < 2.0 {
        (second, chroma, 0.0)
    } else if sector < 3.0 {
        (0.0, chroma, second)
    } else if sector < 4.0 {
        (0.0, second, chroma)
    } else if sector < 5.0 {
        (second, 0.0, chroma)
    } else {
        (chroma, 0.0, second)
    };
    let m = light - chroma / 2.0;
    let to_byte = |v: f64| ((v + m) * 255.0 + 0.5).floor().clamp(0.0, 255.0);
    let alpha = match raw.get(3) {
        None => 1.0,
        Some(tok) => parse_alpha_token(tok)?,
    };
    Some(Rgba {
        r: to_byte(r1),
        g: to_byte(g1),
        b: to_byte(b1),
        a: alpha,
    })
}

/// Composites a foreground colour over an opaque background colour.
pub fn over(front: Rgba, behind: Rgba) -> Rgba {
    let a = front.a.clamp(0.0, 1.0);
    if a >= 1.0 {
        return Rgba { a: 1.0, ..front };
    }
    Rgba {
        r: front.r * a + behind.r * (1.0 - a),
        g: front.g * a + behind.g * (1.0 - a),
        b: front.b * a + behind.b * (1.0 - a),
        a: 1.0,
    }
}

/// Computes relative WCAG 2.1 luminance in `0.0..=1.0`.
pub fn luminance(colour: Rgba) -> f64 {
    let channel = |v: f64| {
        let s = v / 255.0;
        if s <= 0.03928 {
            s / 12.92
        } else {
            ((s + 0.055) / 1.055).powf(2.4)
        }
    };
    0.2126 * channel(colour.r) + 0.7152 * channel(colour.g) + 0.0722 * channel(colour.b)
}

/// Computes the WCAG contrast ratio between two CSS colour strings (`0.0` if invalid).
pub fn contrast_ratio(foreground: &str, background: &str) -> f64 {
    let (Some(front), Some(back)) = (parse_colour(foreground), parse_colour(background)) else {
        return 0.0;
    };
    contrast_ratio_rgba(front, back)
}

/// Computes the WCAG contrast ratio between two parsed RGBA colours.
pub fn contrast_ratio_rgba(front: Rgba, back: Rgba) -> f64 {
    let painted = over(front, back);
    let l1 = luminance(painted);
    let l2 = luminance(back);
    let light = l1.max(l2);
    let dark = l1.min(l2);
    (light + 0.05) / (dark + 0.05)
}

/// Rounds a positive contrast ratio to 1 decimal place matching JS `Math.round(v * 10) / 10`.
pub fn round1(value: f64) -> f64 {
    (value * 10.0 + 0.5).floor() / 10.0
}

/// Returns `#ffffff` or `#000000`, whichever has stronger contrast on `primary`.
pub fn on_primary(primary: &str) -> &'static str {
    if contrast_ratio("#ffffff", primary) >= contrast_ratio("#000000", primary) {
        "#ffffff"
    } else {
        "#000000"
    }
}

/// Linearly blends two 6-digit hex colours (`#rrggbb`), fraction `t` toward `to`.
#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
pub fn mix_hex(from: &str, to: &str, t: f64) -> Option<String> {
    let a = parse_colour(from)?;
    let b = parse_colour(to)?;
    let blend = |va: f64, vb: f64| -> u8 {
        let mixed = (va * (1.0 - t) + vb * t + 0.5).floor();
        mixed.clamp(0.0, 255.0) as u8
    };
    Some(format!(
        "#{:02x}{:02x}{:02x}",
        blend(a.r, b.r),
        blend(a.g, b.g),
        blend(a.b, b.b),
    ))
}

/// Returns a solid fill derived from `primary` that achieves at least `4.6:1`
/// against `on_primary(primary)` for small button/badge text.
pub fn solid_primary(primary: &str) -> String {
    let on = on_primary(primary);
    if contrast_ratio(on, primary) >= 4.6 {
        return primary.to_string();
    }
    let away = if on == "#ffffff" {
        "#000000"
    } else {
        "#ffffff"
    };
    let mut t = 0.02_f64;
    while t <= 1.0 {
        if let Some(mixed) = mix_hex(primary, away, t)
            && contrast_ratio(on, &mixed) >= 4.6
        {
            return mixed;
        }
        t += 0.02;
    }
    primary.to_string()
}

#[cfg(test)]
#[allow(clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn black_on_white_is_21_to_1() {
        assert!((contrast_ratio("#000000", "#ffffff") - 21.0).abs() < 1e-6);
    }

    #[test]
    fn on_primary_picks_higher_contrast_ink() {
        assert_eq!(on_primary("#b84b30"), "#ffffff");
        assert_eq!(on_primary("#bef264"), "#000000");
    }

    #[test]
    fn solid_primary_guarantees_readable_small_text() {
        let adjusted = solid_primary("#b84b30");
        assert!(contrast_ratio(on_primary("#b84b30"), &adjusted) >= 4.6);
    }

    #[test]
    fn parses_percentage_rgb_and_clamps_alpha() {
        let black = parse_colour("rgb(0%, 0%, 0%)").expect("percentage rgb parses");
        assert!((black.r - 0.0).abs() < 1e-6);
        assert!((black.a - 1.0).abs() < 1e-6);
        assert!((contrast_ratio("rgb(0%, 0%, 0%)", "#ffffff") - 21.0).abs() < 1e-6);

        let clamped = parse_colour("rgba(0, 0, 0, 2)").expect("clamped alpha parses");
        assert!((clamped.a - 1.0).abs() < 1e-6);
        assert!((contrast_ratio("rgba(0, 0, 0, 2)", "#ffffff") - 21.0).abs() < 1e-6);

        let pct_alpha = parse_colour("rgb(0% 0% 0% / 50%)").expect("percentage alpha parses");
        assert!((pct_alpha.a - 0.5).abs() < 1e-6);
    }

    #[test]
    fn parses_percentage_alpha_in_hsl_and_rejects_malformed_alpha() {
        let half = parse_colour("hsl(0 0% 0% / 50%)").expect("hsl percentage alpha parses");
        assert!((half.a - 0.5).abs() < 1e-6);
        let ratio = contrast_ratio("hsl(0 0% 0% / 50%)", "#ffffff");
        assert!(ratio > 3.9 && ratio < 4.1, "expected ~3.98, got {ratio}");
        assert!(parse_colour("hsl(0 0% 0% / bogus)").is_none());
    }
}
