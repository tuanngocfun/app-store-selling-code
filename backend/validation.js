export function check(condition, status, message) {
  if (!condition) throw Object.assign(new Error(message), { status });
}

export function text(value, field, max, min = 0) {
  check(typeof value === 'string', 400, `Invalid ${field}.`);
  const trimmed = value.trim();
  check(
    trimmed.length >= min && trimmed.length <= max && !trimmed.includes('\0'),
    400,
    `${field} must be ${min}–${max} characters.`,
  );
  return trimmed;
}

export function validId(id) {
  return Number.isInteger(id) && id > 0 && id <= 2147483647;
}

export function productId(param) {
  const id = Number(param);
  check(validId(id) && String(id) === param, 400, 'Invalid game ID.');
  return id;
}

export function productValidator(catalog) {
  const media = new Set(catalog.flatMap((p) => [p.cover, p.hero, ...(p.screenshots || [])]));
  function image(value) {
    const src = text(value, 'Image URL', 2048, 1);
    if (media.has(src) && /^\/media\/[a-zA-Z0-9_-]+\.webp$/.test(src)) return src;
    const url = URL.parse(src);
    check(
      url?.protocol === 'https:' && !url.username && !url.password,
      400,
      'Choose an existing catalog image or an HTTPS image URL.',
    );
    return url.href;
  }

  return (fields) => {
    const { priceCents, screenshots = [] } = fields;
    check(
      Number.isInteger(priceCents) && priceCents >= 0 && priceCents <= 999999,
      400,
      'Price must be an integer between 0 and 999999 cents.',
    );
    check(Array.isArray(screenshots) && screenshots.length <= 8, 400, 'Choose up to eight screenshots.');
    return {
      title: text(fields.title, 'Title', 120, 1),
      genre: text(fields.genre, 'Genre', 60, 1),
      description: text(fields.description ?? '', 'Description', 6000),
      descriptionVi: text(fields.descriptionVi ?? '', 'Vietnamese description', 6000),
      developer: text(fields.developer ?? '', 'Developer', 120),
      publisher: text(fields.publisher ?? '', 'Publisher', 120),
      priceCents,
      cover: image(fields.cover),
      hero: image(fields.hero || fields.cover),
      screenshots: screenshots.map(image),
    };
  };
}
