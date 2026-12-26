/* Fits the sheet in the window and estimates the number of pages */
const root = document.documentElement;
const sheet = document.querySelector(".sheet");
const counter = document.getElementById("page-count");

if (window.top !== window.self) {
  root.classList.add("is-embedded");
}

function update() {
  const { width, minHeight, paddingTop, paddingBottom } = getComputedStyle(sheet);

  // Shrink the sheet instead of reflowing it, to always see the real line breaks
  const zoom = Math.min(1, (root.clientWidth - 24) / parseFloat(width));
  root.style.setProperty("--zoom", zoom.toFixed(3));

  // The rects are affected by the zoom, but the computed styles aren't
  const box = sheet.getBoundingClientRect();
  const scale = box.width / parseFloat(width);
  const bottom = Math.max(box.top, ...[...sheet.children].map((el) => el.getBoundingClientRect().bottom));
  const content = (bottom - box.top) / scale - parseFloat(paddingTop);
  const page = parseFloat(minHeight) - parseFloat(paddingTop) - parseFloat(paddingBottom);
  const pages = content / page;

  counter.textContent =
    pages <= 1 ? `1 page (${Math.round(pages * 100)}% full)` : `≈ ${pages.toFixed(1)} pages`;
  counter.classList.toggle("is-over", pages > 1);
}

if (sheet && counter) {
  new ResizeObserver(update).observe(sheet);
  addEventListener("resize", update);
}
