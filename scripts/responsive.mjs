// Used at build time and by the storefront. Keep quality and layout choices out of component state.
const sizes = {
  cover: [192, 384, 544, 640],
  hero: [240, 480, 800, 1152, 1600],
  shot: [240, 480, 960],
};

export function variants(path) {
  const match = /^\/media\/(\d+)-(hero|cover|[123])\.webp$/.exec(path);
  if (!match) return [];
  const [, id, type] = match;
  const widths = sizes[type] || sizes.shot;
  return widths.map((width, index) => {
    if (index === widths.length - 1) {
      // Two original banners have fewer than 1600 pixels.
      if (type === 'hero' && id === '15') width = 1200;
      if (type === 'hero' && id === '16') width = 1446;
      return { src: path, width };
    }
    return { src: path.replace('.webp', '-' + width + 'w.webp'), width };
  });
}
