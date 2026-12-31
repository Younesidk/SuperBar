//! Finding the one colour a picture is about. The same algorithm as `ui/src/lib/design/seed.ts`.

use crate::contract::Seed;
use crate::picture::Picture;

const BINS: usize = 36;

fn to_linear(channel: u8) -> f64 {
    let v = f64::from(channel) / 255.0;
    if v <= 0.040_45 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
}

/// Lightness, chroma and hue (degrees) in OKLCH.
fn oklch(r: u8, g: u8, b: u8) -> (f64, f64, f64) {
    let (r, g, b) = (to_linear(r), to_linear(g), to_linear(b));
    let l = (0.412_221_470_8 * r + 0.536_332_536_3 * g + 0.051_445_992_9 * b).cbrt();
    let m = (0.211_903_498_2 * r + 0.680_699_545_1 * g + 0.107_396_956_6 * b).cbrt();
    let s = (0.088_302_461_9 * r + 0.281_718_837_6 * g + 0.629_978_700_5 * b).cbrt();
    let lightness = 0.210_454_255_3 * l + 0.793_617_785 * m - 0.004_072_046_8 * s;
    let a = 1.977_998_495_1 * l - 2.428_592_205 * m + 0.450_593_709_9 * s;
    let b = 0.025_904_037_1 * l + 0.782_771_766_2 * m - 0.808_675_766 * s;
    (lightness, a.hypot(b), b.atan2(a).to_degrees().rem_euclid(360.0))
}

/// The colour the user picked. `None` for a grey: it has no hue to build on.
pub fn seed_of_rgb(r: u8, g: u8, b: u8) -> Option<Seed> {
    let (_, chroma, hue) = oklch(r, g, b);
    (chroma >= 0.025).then(|| Seed { hue: hue.round() % 360.0, chroma: (chroma * 1000.0).round() / 1000.0 })
}

/// Hue is noise in near-greys, in near-black and in what is see-through.
fn has_hue(lightness: f64, chroma: f64, alpha: u8) -> bool {
    chroma >= 0.025 && lightness >= 0.12 && alpha >= 128
}

/// How much of a picture has a colour at all, 0 to 1.
pub fn colourful_share(picture: &Picture) -> f64 {
    let coloured = picture.bgra.chunks_exact(4).filter(|pixel| {
        let (l, c, _) = oklch(pixel[2], pixel[1], pixel[0]);
        has_hue(l, c, pixel[3])
    });
    coloured.count() as f64 / (picture.bgra.len() / 4).max(1) as f64
}

/// The hue most of the colourful pixels agree on. Colourful pixels count more than dull ones, so a black wallpaper
/// with a small neon sign gives the colour of the sign. `None` for grey pictures.
pub fn seed_of(picture: &Picture) -> Option<Seed> {
    let mut weight = [0.0; BINS];
    let mut chroma = [0.0; BINS];
    let mut x = [0.0; BINS];
    let mut y = [0.0; BINS];
    let mut total = 0.0;
    let count = picture.bgra.len() / 4;
    for pixel in picture.bgra.chunks_exact(4) {
        let (l, c, h) = oklch(pixel[2], pixel[1], pixel[0]);
        if !has_hue(l, c, pixel[3]) {
            continue;
        }
        let w = c.powf(1.5);
        let bin = (h / 360.0 * BINS as f64) as usize % BINS;
        weight[bin] += w;
        chroma[bin] += w * c;
        x[bin] += w * h.to_radians().cos();
        y[bin] += w * h.to_radians().sin();
        total += w;
    }
    if count == 0 || total / (count as f64) < 0.000_25 {
        return None;
    }
    // The busiest 30 degrees win: one bin and its neighbours.
    let around = |a: &[f64; BINS], i: usize| a[(i + BINS - 1) % BINS] + a[i] + a[(i + 1) % BINS];
    let best = (0..BINS).max_by(|a, b| around(&weight, *a).total_cmp(&around(&weight, *b)))?;
    let hue = around(&y, best).atan2(around(&x, best)).to_degrees().rem_euclid(360.0);
    Some(Seed {
        hue: hue.round() % 360.0,
        chroma: (around(&chroma, best) / around(&weight, best) * 1000.0).round() / 1000.0,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn picture(pixels: &[([u8; 3], usize)]) -> Picture {
        let bgra: Vec<u8> =
            pixels.iter().flat_map(|([r, g, b], n)| std::iter::repeat_n([*b, *g, *r, 255], *n)).flatten().collect();
        Picture { width: (bgra.len() / 4) as u32, height: 1, bgra }
    }

    #[test]
    fn a_small_neon_sign_colours_a_black_wallpaper() {
        let seed = seed_of(&picture(&[([0, 0, 0], 5000), ([255, 20, 190], 120)])).unwrap();
        assert!((320.0..=360.0).contains(&seed.hue), "{seed:?}");
        assert!(seed.chroma > 0.2);
    }

    #[test]
    fn black_and_grey_do_not_count_as_colour() {
        let share = colourful_share(&picture(&[([0, 0, 0], 700), ([90, 90, 92], 200), ([255, 20, 190], 100)]));
        assert!((share - 0.1).abs() < 1e-9, "{share}");
        assert!(colourful_share(&picture(&[])).abs() < f64::EPSILON);
    }

    #[test]
    fn grey_and_empty_pictures_have_no_colour() {
        assert_eq!(seed_of(&picture(&[([128, 128, 128], 900), ([20, 20, 20], 100)])), None);
        assert_eq!(seed_of(&picture(&[])), None);
    }

    #[test]
    fn hues_around_zero_do_not_average_to_the_opposite_side() {
        let seed = seed_of(&picture(&[([255, 60, 110], 100), ([255, 60, 140], 100)])).unwrap();
        assert!(seed.hue > 340.0 || seed.hue < 30.0, "{seed:?}");
    }

    #[test]
    fn the_larger_colour_wins() {
        let seed = seed_of(&picture(&[([40, 90, 200], 700), ([230, 120, 30], 150)])).unwrap();
        assert!((245.0..285.0).contains(&seed.hue), "{seed:?}");
    }
}
