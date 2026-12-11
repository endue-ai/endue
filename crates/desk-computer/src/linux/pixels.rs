//! Pixels between the forms the OS hands over and `Screenshot`'s: an X ZPixmap or a PNG from the
//! Screenshot portal into straight RGBA, cut to a region and scaled down to what `Capture` asks.
//! Pure.

use super::numbers::{index, pixel_edge, pixel_in};
use crate::{Error, ErrorCode, Rect, invalid};

/// RGBA pixels, `width * 4` bytes a row, top row first.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Image {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}

/// An X `GetImage` answer in ZPixmap form, least significant byte first: 32 bits a pixel (blue,
/// green, red, unused) or 24 (blue, green, red), each row padded to `pad` bits. Opaque RGBA.
pub(crate) fn from_x(
    data: &[u8],
    width: u32,
    height: u32,
    bits_per_pixel: u8,
    pad: u8,
) -> Result<Image, Error> {
    let bytes = match bits_per_pixel {
        32 => 4,
        24 => 3,
        other => {
            return Err(Error::new(
                ErrorCode::Unsupported,
                format!(
                    "the X server's {other}-bit pixels cannot be captured; use a 24-bit display"
                ),
            ));
        }
    };
    let pad = usize::from(pad.max(8));
    let (w, h) = (index(width), index(height));
    let row_bits = w * bytes * 8;
    let stride = row_bits.div_ceil(pad) * pad / 8;
    if data.len() < stride * h {
        return Err(invalid(format!(
            "{} bytes are not a {width}×{height} image",
            data.len()
        )));
    }
    let mut rgba = Vec::with_capacity(w * h * 4);
    for row in data.chunks(stride).take(h) {
        for pixel in row[..w * bytes].chunks(bytes) {
            rgba.extend_from_slice(&[pixel[2], pixel[1], pixel[0], 255]);
        }
    }
    Ok(Image {
        width,
        height,
        rgba,
    })
}

/// A PNG file (the Screenshot portal's) as RGBA.
pub(crate) fn from_png(bytes: &[u8]) -> Result<Image, Error> {
    let failed = |e: png::DecodingError| {
        Error::new(ErrorCode::IoError, format!("reading the screenshot: {e}"))
    };
    let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info().map_err(failed)?;
    let size = reader.output_buffer_size().unwrap_or(0);
    let mut buffer = vec![0; size];
    let info = reader.next_frame(&mut buffer).map_err(failed)?;
    buffer.truncate(info.buffer_size());
    let (width, height) = (info.width, info.height);
    let rgba = match info.color_type {
        png::ColorType::Rgba => buffer,
        png::ColorType::Rgb => buffer
            .chunks(3)
            .flat_map(|p| [p[0], p[1], p[2], 255])
            .collect(),
        png::ColorType::GrayscaleAlpha => buffer
            .chunks(2)
            .flat_map(|p| [p[0], p[0], p[0], p[1]])
            .collect(),
        png::ColorType::Grayscale => buffer.iter().flat_map(|&g| [g, g, g, 255]).collect(),
        png::ColorType::Indexed => {
            return Err(invalid("the screenshot's palette was not expanded"));
        }
    };
    Ok(Image {
        width,
        height,
        rgba,
    })
}

impl Image {
    /// The pixels of `x, y, width, height`, which must lie inside.
    pub(crate) fn crop(&self, x: u32, y: u32, width: u32, height: u32) -> Result<Image, Error> {
        if width == 0 || height == 0 || x + width > self.width || y + height > self.height {
            return Err(invalid(format!(
                "({x}, {y}) {width}×{height} is not inside the {}×{} screenshot",
                self.width, self.height
            )));
        }
        let mut rgba = Vec::with_capacity(index(width) * index(height) * 4);
        for row in y..y + height {
            let start = (index(row) * index(self.width) + index(x)) * 4;
            rgba.extend_from_slice(&self.rgba[start..start + index(width) * 4]);
        }
        Ok(Image {
            width,
            height,
            rgba,
        })
    }

    /// At `width` × `height`, each pixel the average of the pixels it covers (never larger).
    pub(crate) fn scaled(self, width: u32, height: u32) -> Image {
        if (width, height) == (self.width, self.height) || width == 0 || height == 0 {
            return self;
        }
        let (sw, sh) = (index(self.width), index(self.height));
        let (tw, th) = (index(width), index(height));
        let mut rgba = Vec::with_capacity(tw * th * 4);
        for ty in 0..th {
            let y0 = ty * sh / th;
            let y1 = ((ty + 1) * sh / th).max(y0 + 1).min(sh);
            for tx in 0..tw {
                let x0 = tx * sw / tw;
                let x1 = ((tx + 1) * sw / tw).max(x0 + 1).min(sw);
                let mut sum = [0u64; 4];
                for y in y0..y1 {
                    for x in x0..x1 {
                        let at = (y * sw + x) * 4;
                        for (total, &channel) in sum.iter_mut().zip(&self.rgba[at..at + 4]) {
                            *total += u64::from(channel);
                        }
                    }
                }
                // Linux's usize has at most 64 bits, and an average of bytes is a byte.
                let count = u64::try_from((y1 - y0) * (x1 - x0)).unwrap_or(u64::MAX);
                rgba.extend(
                    sum.map(|total| u8::try_from((total + count / 2) / count).unwrap_or(u8::MAX)),
                );
            }
        }
        Image {
            width,
            height,
            rgba,
        }
    }
}

/// The pixels of `region` (global points) in an image of `display` (global points), as `x, y,
/// width, height`; `None` when they do not meet.
pub(crate) fn region_pixels(
    display: Rect,
    image_width: u32,
    image_height: u32,
    region: Rect,
) -> Option<(u32, u32, u32, u32)> {
    if !display.is_usable() || display.overlap(region) <= 0.0 {
        return None;
    }
    let sx = f64::from(image_width) / display.width;
    let sy = f64::from(image_height) / display.height;
    let left = (region.x.max(display.x) - display.x) * sx;
    let top = (region.y.max(display.y) - display.y) * sy;
    let right = ((region.x + region.width).min(display.x + display.width) - display.x) * sx;
    let bottom = ((region.y + region.height).min(display.y + display.height) - display.y) * sy;
    let (x, y) = (pixel_in(left), pixel_in(top));
    let width = pixel_edge(right).min(image_width).saturating_sub(x);
    let height = pixel_edge(bottom).min(image_height).saturating_sub(y);
    (width > 0 && height > 0).then_some((x, y, width, height))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn x_images_turn_into_rgba() {
        // Two 32-bit pixels a row: blue, green, red, unused.
        let data = [1, 2, 3, 0, 4, 5, 6, 0, 7, 8, 9, 0, 10, 11, 12, 0];
        let image = from_x(&data, 2, 2, 32, 32).unwrap();
        assert_eq!(
            image.rgba,
            [3, 2, 1, 255, 6, 5, 4, 255, 9, 8, 7, 255, 12, 11, 10, 255]
        );
        // One 24-bit pixel a row, padded to 32 bits.
        let data = [1, 2, 3, 0, 4, 5, 6, 0];
        let image = from_x(&data, 1, 2, 24, 32).unwrap();
        assert_eq!(image.rgba, [3, 2, 1, 255, 6, 5, 4, 255]);
        assert_eq!(
            from_x(&data, 4, 4, 32, 32).unwrap_err().code,
            ErrorCode::InvalidParams
        );
        assert_eq!(
            from_x(&data, 1, 1, 16, 32).unwrap_err().code,
            ErrorCode::Unsupported
        );
    }

    #[test]
    fn a_capture_is_cropped_and_scaled() {
        let pixels: Vec<u8> = (0..16u8).flat_map(|i| [i * 10, 0, 0, 255]).collect();
        let png = crate::screen::encode_png(4, 4, &pixels).unwrap();
        let image = from_png(&png).unwrap();
        assert_eq!((image.width, image.height), (4, 4));
        assert_eq!(image.rgba, pixels);
        let cut = image.crop(1, 1, 2, 2).unwrap();
        assert_eq!(
            cut.rgba,
            [50, 0, 0, 255, 60, 0, 0, 255, 90, 0, 0, 255, 100, 0, 0, 255]
        );
        assert!(image.crop(3, 3, 2, 2).is_err());
        let half = image.clone().scaled(2, 2);
        // The top left 2×2 block: 0, 10, 40, 50.
        assert_eq!(&half.rgba[..4], &[25, 0, 0, 255]);
        assert_eq!((half.width, half.height), (2, 2));
        let display = Rect::new(0.0, 0.0, 2.0, 2.0);
        assert_eq!(
            region_pixels(display, 4, 4, Rect::new(0.5, 0.5, 1.0, 10.0)),
            Some((1, 1, 2, 3))
        );
        assert_eq!(
            region_pixels(display, 4, 4, Rect::new(5.0, 5.0, 1.0, 1.0)),
            None
        );
    }
}
