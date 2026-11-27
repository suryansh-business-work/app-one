# Shared marketing renderer

Install this renderer once for all product projects. Run the commands below from this directory using Node.js 24+.

```sh
npm ci
npm run typecheck
npm run studio
npm run render
```

Studio and render use the fictional Fieldnotes sample by default. The sample uses illustrated screens. Supply screenshots captured from the actual app for release assets.

## Use a product project

Copy `example/project.json` into the product's `marketing/` directory and place its screenshots in `marketing/assets/`. Set the display name, headline, brand colors and ordered walkthrough steps in the manifest. Each step has a caption and separate iOS and Android asset paths relative to `assets/`. Store separate manifest and asset directories per campaign or locale when needed.

```sh
npm run render -- "../my-product/marketing"
node render.mjs "../my-product/marketing" studio
```

The renderer writes the following files into the selected manifest directory's `output/`. Rerendering that directory updates its outputs.

| File | Default export |
| --- | --- |
| `Banner.png` | 1200 × 630 marketing banner using the headline and first iOS screenshot. |
| `AppStore.png` | 1320 × 2868 portrait artwork using the first iOS screenshot. |
| `PlayStore.png` | 1080 × 1920 portrait artwork using the first Android screenshot. |
| `Walkthrough.mp4` | 1280 × 720 captioned walkthrough using all iOS screenshots in sequence, 2.5 seconds per step. |

Choose store export sizes for the device class and listing being submitted. Follow the [app store compliance standard](../standards/APP_STORE_COMPLIANCE.md) for release artwork.
