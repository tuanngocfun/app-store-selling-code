# Storefront images

Each demo game has a 640 × 360 cover, a banner up to 1600 pixels wide and three 960 × 540 gallery images. The site serves the WebP files from `frontend/public/media`. Builds and page loads never contact Steam to obtain this artwork.

## Sources and rights

The catalog uses the fourteen product IDs and prices from the original SQL product rows. The descriptions are new. Most images come from the original repository at [ac4d077](https://github.com/tuanngocfun/app-store-selling-code/tree/ac4d0770684c8bb2961c861fe3af3b721bcc3505). Some source files referenced by that export were missing, and several banners did not fit a 16:9 cover.

The following publisher storefronts supplied additional stills and artwork. The exact source filenames are in [the conversion script](../scripts/media.mjs).

| Game                                                                          | Files sourced from Steam      |
| ----------------------------------------------------------------------------- | ----------------------------- |
| [Star Wars Battlefront II](https://store.steampowered.com/app/1237950/)       | Cover and banner              |
| [Suicide Squad](https://store.steampowered.com/app/315210/)                   | Cover and third gallery image |
| [Assassin’s Creed Valhalla](https://store.steampowered.com/app/2208920/)      | Cover, banner and gallery     |
| [Hogwarts Legacy](https://store.steampowered.com/app/990080/)                 | Cover and gallery             |
| [Red Dead Redemption 2](https://store.steampowered.com/app/1174180/)          | Cover, banner and gallery     |
| [Atomic Heart](https://store.steampowered.com/app/668580/)                    | Cover, banner and gallery     |
| [Marvel’s Spider-Man Remastered](https://store.steampowered.com/app/1817070/) | Cover, banner and gallery     |

The images and game names belong to their respective rights holders. These links document provenance. Before publishing the demo or using it commercially, confirm permission to display each asset or replace it with licensed artwork.

## Refreshing the bundled files

Run `pnpm media` from the repository root after installing development dependencies. This optional command overwrites the bundled demo images. It requires Git history containing `ac4d077` and network access to Steam’s image CDN. If the checkout is shallow, fetch the original commit first. A publisher may replace or remove an image, so review the generated files before committing them. The regular build does not need original files, extra Git history or the conversion step.
