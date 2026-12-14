//! A QR code for the terminal, two modules per character cell, so a phone can open the sign-in link (or approve it
//! from the Crok app's "Link a computer").

use qrcode::{Color, QrCode};

const QUIET_ZONE: usize = 2;

/// The QR code for `data` as lines of text, dark modules on a light background. With `ansi`, the colours are set
/// explicitly (black on white) so the code scans on dark terminal themes too; without it, dark modules are drawn
/// with block characters and the background is left to the terminal.
pub fn render(data: &str, ansi: bool) -> Option<Vec<String>> {
    let code = QrCode::new(data.as_bytes()).ok()?;
    let width = code.width();
    let colors = code.to_colors();
    let size = width + 2 * QUIET_ZONE;
    let dark = |x: usize, y: usize| -> bool {
        if x < QUIET_ZONE || y < QUIET_ZONE || x >= width + QUIET_ZONE || y >= width + QUIET_ZONE {
            return false;
        }
        colors[(y - QUIET_ZONE) * width + (x - QUIET_ZONE)] == Color::Dark
    };
    let mut lines = Vec::with_capacity(size.div_ceil(2));
    for y in (0..size).step_by(2) {
        let mut line = String::new();
        if ansi {
            line.push_str("\x1b[38;5;16;48;5;231m");
        }
        for x in 0..size {
            let top = dark(x, y);
            let bottom = y + 1 < size && dark(x, y + 1);
            line.push(match (top, bottom) {
                (true, true) => '█',
                (true, false) => '▀',
                (false, true) => '▄',
                (false, false) => ' ',
            });
        }
        if ansi {
            line.push_str("\x1b[0m");
        }
        lines.push(line);
    }
    Some(lines)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_a_square_block() {
        let lines = render("https://crok.example/link?code=BCDF-GHJK", false).unwrap();
        let width = lines[0].chars().count();
        assert!(width >= 21 + 2 * QUIET_ZONE);
        assert!(lines.iter().all(|l| l.chars().count() == width));
        assert_eq!(lines.len(), width.div_ceil(2));
        assert!(lines.iter().any(|l| l.contains('█')));
    }

    #[test]
    fn ansi_wraps_each_line() {
        let lines = render("x", true).unwrap();
        assert!(
            lines
                .iter()
                .all(|l| l.starts_with("\x1b[") && l.ends_with("\x1b[0m"))
        );
    }

    /// Reads the modules back out of the half-block characters.
    fn modules(lines: &[String]) -> Vec<Vec<bool>> {
        let mut rows = Vec::new();
        for line in lines {
            let (mut top, mut bottom) = (Vec::new(), Vec::new());
            for c in line.chars() {
                let (t, b) = match c {
                    '█' => (true, true),
                    '▀' => (true, false),
                    '▄' => (false, true),
                    ' ' => (false, false),
                    other => panic!("unexpected {other:?}"),
                };
                top.push(t);
                bottom.push(b);
            }
            rows.push(top);
            rows.push(bottom);
        }
        rows
    }

    /// What is drawn is exactly the QR code of the data, with a quiet zone around it, so a phone can scan it.
    #[test]
    fn the_drawing_is_the_code_module_for_module() {
        let data = "https://crok.example/link?code=BCDF-GHJK";
        let code = QrCode::new(data.as_bytes()).unwrap();
        let width = code.width();
        let colors = code.to_colors();
        let drawn = modules(&render(data, false).unwrap());
        let size = width + 2 * QUIET_ZONE;
        for y in 0..size {
            for x in 0..size {
                let expected = x >= QUIET_ZONE
                    && y >= QUIET_ZONE
                    && x < width + QUIET_ZONE
                    && y < width + QUIET_ZONE
                    && colors[(y - QUIET_ZONE) * width + (x - QUIET_ZONE)] == Color::Dark;
                assert_eq!(drawn[y][x], expected, "module {x},{y}");
            }
        }
        // An odd number of rows: the last line's lower half is blank.
        if size % 2 == 1 {
            assert!(drawn[size].iter().all(|dark| !dark));
        }
    }

    #[test]
    fn the_same_data_draws_the_same_code_and_other_data_another() {
        let a = render("https://crok.example/a", false).unwrap();
        assert_eq!(a, render("https://crok.example/a", false).unwrap());
        assert_ne!(a, render("https://crok.example/b", false).unwrap());
        // The ANSI form is the same drawing with colours around each line.
        let ansi = render("https://crok.example/a", true).unwrap();
        let stripped: Vec<String> = ansi
            .iter()
            .map(|line| {
                line.trim_start_matches("\x1b[38;5;16;48;5;231m")
                    .trim_end_matches("\x1b[0m")
                    .to_string()
            })
            .collect();
        assert_eq!(stripped, a);
    }

    /// More than a QR code holds gives nothing to draw rather than a panic.
    #[test]
    fn too_much_data_draws_nothing() {
        assert_eq!(render(&"x".repeat(8000), false), None);
    }
}
