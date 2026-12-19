# Bundled PDF Fonts

- `LiberationSans-Regular.ttf`
- `LiberationSans-Bold.ttf`

Used exclusively by `Cartographer::PdfFont` (lazy-loaded with Prawn inside PDF generator method bodies) so team, race, route, and location names containing Unicode outside Windows-1252 render reliably without `Prawn::Errors::IncompatibleStringEncoding`.

Licensed under the SIL Open Font License, Version 1.1 (https://github.com/liberationfonts/liberation-fonts).
