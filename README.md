# PDP paper website

A self-contained, anonymous research website. Plain HTML, CSS, and JavaScript;
no build step, package installation, API keys, analytics, or runtime CDN requests.
The Three.js renderer and Garamond font are included locally with their licenses.

## Publish on GitHub Pages

1. Create a fresh repository under an anonymous GitHub account. The account and
   repository names appear in the published URL, so use neutral names.
2. Copy **the contents of this folder** to the repository root, including the
   `.nojekyll` file. Start a fresh history; do not copy the research repository's
   Git history, source bundles, or identifying README.
3. Commit the files normally. These assets are ordinary files, not Git LFS
   pointers. The included `.gitattributes` keeps the media out of LFS.
4. In **Settings → Pages**, select **Deploy from a branch**, then **main** and
   **/(root)**. Save. GitHub will show the published address once deployment ends.

The site works at both a domain root and a project path such as
`https://anonymous-account.github.io/pdp/`; asset URLs are relative.
No custom domain or workflow is required.

Official instructions: [Configure a publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

## Preview locally

From this folder:

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000`. Use HTTP rather than opening `index.html` directly:
the browser needs it for JavaScript modules and 3D asset requests. Figures and
results remain usable without JavaScript.

## Contents

- `index.html`: project page, a visible gallery of selected assemblies, playback controls, results,
  results, and an overview of the method.
- `viewer.js`: the 3D replay, with one assembly play/pause button and progress slider,
  a separate rotation switch, drag/pinch camera controls, and playback speed.
  Thumbnail cards and Previous/Next controls browse the selected assemblies;
  the thumbnail strip supports touch scrolling and keyboard navigation.
  Dragging adjusts the viewpoint without turning automatic rotation off.
  Rotation starts on by default; assembly playback starts when requested. The
  sequence stops at completion and offers **Replay assembly**. The **Restart**
  button beside Play starts the sequence again immediately from the beginning,
  preserving the viewpoint and rotation setting.
- `assets/models/`: original indexed meshes and saved trajectory matrices for
  thirteen selected examples, including a 132-part telescoping climber, a
  120-part thrust-vector mount, a landing-leg mechanism, a gripper test
  platform, and several gearboxes. Transforms are exported as float32 for
  browser delivery.

The 3D viewer reverses the recorded removal order and all saved poses to show
assembly only. It interpolates between poses for display, beginning with the
base part; each new part appears at the start of its insertion. Presentation
timing is illustrative, not measured search time or a physical robot execution
schedule. No planning experiments are rerun.

**Explode assembly** is a separate visualization: it begins fully assembled and
extracts parts one at a time, parking each in clear space with every part visible.
It uses saved removal paths where continuously verified, with separately checked
path and ordering refinements where needed. These visualization refinements are
not experimental results. Each removal is truncated once the part has cleared
the remaining assembly bounding box. The added transfers preserve orientation and use straight
segments, with checked detours where needed. Every segment is checked over its
entire length using swept bounding boxes against the remaining assembly and
already parked parts. Parking positions avoid each later extraction envelope
(including centroid-linear / SLERP interpolation) and reserve escape corridors
for later parts. Final part bounding boxes are pairwise disjoint. Continuous
extraction verification checks the actual exported meshes and interpolated
motions: triangle separating-axis interval tests for translations, and minimum
surface distances with rigid-motion travel bounds and adaptive subdivision for
rotations. It rejects unresolved intervals rather than accepting sampled poses.
This checks geometry, not physical feasibility, graspability, or robot execution.
**Assembly view** restores the prior assembly playback position. The camera
automatically fits the growing layout, and rotation, pause, scrubbing, restart,
and replay remain available.

Exploded playback is currently available for eleven examples. The telescoping
climber and gripper test platform retain their original assembly playback; their
exploded controls are disabled because a complete continuously checked extraction
sequence has not been obtained. No unchecked exploded trajectory is shipped for
those two examples.

Run `.venv/bin/python scripts/prepare_exploded_views.py` after refreshing model
assets to rebuild the parking transfers in `assets/explosions/`. Then run
`.venv/bin/python scripts/certify_exploded_extractions.py`. If it reports a refined
visualization plan, rebuild the transfers and certify the exported motions again.
The certifier uses the checkout's COAL dependencies and `g++` for its translation
checker; these are offline tools, not website dependencies. Run
`.venv/bin/python scripts/check_exploded_views.py` for an independent check of all
transfer segments, interpolation envelopes, and final layouts. Both checks write
certificates tied to the actual geometry, motion, and layout. Packaging rejects
missing or stale certificates. The site contains only the selected 3D examples, with no
full benchmark gallery or bulk media collection.

## Maintain the research checkout

The parent research checkout contains `scripts/prepare_paper_website.py`, which
refreshes the figures, selected images, and 3D assets from
the saved evidence. It verifies the selected trial and mesh hashes before export.
Run `scripts/package_paper_website.py` from that checkout to create a ZIP whose
contents can be copied directly into a new Pages repository.

The paper and supplement are intentionally excluded from this website. The
packaging check rejects PDF files to prevent accidental republication.

Publication identity still depends on the GitHub account, commit author, and
repository history chosen when hosting. The site itself includes no author names,
affiliations, contact addresses, links to the research repository, or analytics.

## Third-party licenses

- Three.js r180: `assets/vendor/THREE-LICENSE.txt` (MIT).
- EB Garamond: `assets/fonts/OFL.txt` (SIL Open Font License).

Those credits refer to the third-party software and font, not this paper's authors.
