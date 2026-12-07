"use strict";

// A readable fallback remains if modules or WebGL are unavailable.
const viewer = document.querySelector("#viewer");
if (viewer) {
  if (location.protocol === "file:") {
    document.querySelector("#viewer-message").textContent = "The 3D viewer needs a local web server or GitHub Pages. The figures and results remain available below.";
  } else {
    window.setTimeout(() => {
      if (viewer.dataset.state === "loading") {
        document.querySelector("#viewer-message").textContent = "Still loading the 3D model. You can try a smaller assembly from the gallery above.";
      }
    }, 20000);
  }
}
