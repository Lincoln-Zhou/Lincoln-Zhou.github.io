import decode from 'exif-reader'

const label = (value) => {
  if (typeof value !== 'string') return
  const text = value.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (text && text.length <= 120) return text
}
const positive = (n) => Number.isFinite(n) && n > 0

// Only these six fields leave the importer. Never copy the raw EXIF or maker notes.
export function readExif(buffer) {
  if (!buffer?.length) return
  let tags
  try {
    tags = decode(buffer)
  } catch {
    return // A malformed optional metadata block should not prevent image import.
  }
  const image = tags.Image ?? {}
  const photo = tags.Photo ?? {}
  // Some exporters put the TIFF Model tag in the EXIF subdirectory.
  const camera = label(image.Model) || label(photo[0x0110])
  const lens = label(photo.LensModel)
  const iso = photo.ISOSpeed || photo.ISOSpeedRatings
  const exif = {}
  if (camera) exif.camera = camera
  if (lens) exif.lens = lens
  if (positive(photo.FocalLength)) exif.focalLength = +photo.FocalLength.toFixed(2)
  if (positive(photo.FNumber)) exif.aperture = +photo.FNumber.toFixed(2)
  if (positive(photo.ExposureTime)) exif.exposureTime = photo.ExposureTime
  if (positive(iso) && iso !== 65535) exif.iso = iso
  if (Object.keys(exif).length) return exif
}

function shutter(seconds) {
  const denominator = Math.round(1 / seconds)
  if (denominator > 1 && Math.abs(seconds * denominator - 1) < 0.01) return '1/' + denominator + ' s'
  return +seconds.toPrecision(3) + ' s'
}

export function exifText(exif) {
  if (!exif) return
  const { camera, lens, focalLength, aperture, exposureTime, iso } = exif
  const model = camera === 'NIKON Z5_2' ? 'Nikon Z5II' : camera
  // iPhone LensModel repeats the camera, focal length and aperture.
  const glass = /^iPhone .* back triple camera /i.test(lens) ? '后置三摄' : lens
  const gear = [model, glass].filter(Boolean).join('  ·  ')
  const settings = [
    focalLength && focalLength + ' mm',
    aperture && 'ƒ/' + aperture,
    exposureTime && shutter(exposureTime),
    iso && 'ISO ' + iso
  ].filter(Boolean).join('  ·  ')
  return [gear, settings].filter(Boolean).join('\n') || undefined
}
