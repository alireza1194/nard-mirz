# Board artwork

Active game artwork is based on the user's attached reference photograph and is stored with this project:

- `docs/assets/board-mirz.webp`: the photographed wooden board, with pieces, cups and dice removed, cropped to the wooden edges.
- `docs/assets/checkers-classic.webp`: two isolated photographic resin checkers, ivory and black, with transparent backgrounds.

These assets were created with the built-in image generation tool. The final board was re-created as a wider physical board. The image and canvas both use its native 1448 × 1086 proportions; the side rails, medallion and circular details are not stretched. Gameplay points and hit testing are defined independently in `docs/src/geometry.js`.

Board prompt: preserve the reference's polished wooden frame, charcoal playing fields, ivory and wooden inlays and brass hinges; remove all checkers, cups and dice; restore the playing surface; overhead product photography, no lettering or UI.

Checker prompt: two equal circular physical resin backgammon checkers, ivory on the left and glossy black on the right, concentric rim groove and subtle embossed floral center; overhead product photography; transparent background.

The older `walnut.webp` and `light-wood.webp` textures are unused historical source assets, from Poly Haven (CC0, Jenelle van Heerden): https://polyhaven.com/a/walnut_veneer and https://polyhaven.com/a/natural_walnut_veneer.
