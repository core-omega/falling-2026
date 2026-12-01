# Falling development

Start the development server from this directory with `npm run dev`.

To skip the intro and role menus and open a fully initialized arena, use either
development-only URL (replace the port if Vite selects another one):

- `http://127.0.0.1:5174/?dev=create` for Protect.
- `http://127.0.0.1:5174/?dev=destroy` for Destroy.

The **DEV · Add energy** panel accepts a positive whole amount and adds it to
stored energy. It remains available in the planet grid. To test persistent
defenses, first claim a neutral planet through the **Claim** site on the
**Domino track**, then build and save defenses during Fortify. Draw the track
through neighboring squares and choose **Tip first domino**. Claim chooses a
random neutral planet, then a random Destroy planet once none are neutral.
A run spends one domino per segment beyond
the starter. The stockpile refills by one per strategic year, up to eight.
A run that unlocks a bonus clears the 3D board and refreshes the bonus sites
after the final domino falls. Use **Switch to Destroy** to inspect the
committed track from the other role. Claimed planets send earned energy to
their owning avatar each strategic year. Planet reserves start empty.
The shortcuts are enabled only by the Vite development server. Production
builds start normally.

## itch.io HTML5 build

Run `npm run package:itch` with Python 3 installed to build the game and create
`release/falling-itch.zip`. To package an existing production build, run
`python scripts/package_itch.py`.

Upload the ZIP to itch.io with the project type set to **HTML Game**.
`index.html` is at the root of the archive.
