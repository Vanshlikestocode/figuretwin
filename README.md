# FigureTwin

**[Try it live](https://figuretwin.vercel.app)**: no sign-up needed.

[![FigureTwin home page](docs/images/home.jpg)](https://figuretwin.vercel.app)

Check your own paper's figures for panels that look alike before you submit: reused, turned, flipped, resized or overlapping. Nothing leaves your device.

It shows look-alikes; you decide what they mean. No matches isn't proof, and it doesn't search published papers.

## How well it works

We planted 777 copies in open-access figures from 50 papers kept out of training. It caught 590 (76%; 71 to 80% allowing for luck) and flagged about one thing for every three untouched figures, counting repeats their authors meant. Copies were planted only in panels its own splitter found, so panels it misses aren't fully counted. The test set was run once. Panels under 80 pixels are its weak spot (39%).

The site shows every result. The paper list and per-paper results aren't published: no real paper is shown as suspect.

## Run it

    npm ci
    npm run dev        # http://localhost:3914
    npm test           # unit tests
    npm run build && npm run e2e

Set `NEXT_PUBLIC_SITE_URL` to the live address when building, for link previews. Nothing else needs setting.

## Pictures

The demo figures are made up by us, with planted repeats, from Wikimedia Commons pictures we cropped, turned and recoloured:

- [Liver tissue, cirrhosis](https://commons.wikimedia.org/wiki/File:Histopathology_of_chronic_alcoholic_cirrhosis.jpg), [cocci](https://commons.wikimedia.org/wiki/File:Histopathology_of_liver_with_cocci_and_granulomatous_inflammation.jpg) and [trichrome](https://commons.wikimedia.org/wiki/File:Trichrome_stain_of_chronic_alcoholic_cirrhosis.jpg): Mikael Häggström, CC0
- [Osteosarcoma cells](https://commons.wikimedia.org/wiki/File:Osteosarcoma_cells_stained_for_actin,_microtubules,_and_nuclei_(dark).png): Howard Vindin, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- [HeLa I](https://commons.wikimedia.org/wiki/File:HeLa-I.jpg) and [III](https://commons.wikimedia.org/wiki/File:HeLa-III.jpg): National Institutes of Health, public domain

The blots and the home page's tissue are drawn by computer. `Counter` is from React Bits and `FluidTabs` from Watermelon UI, both adapted.
