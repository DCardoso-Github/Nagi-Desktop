"use strict";
for (const section of document.querySelectorAll(".feature")) {
  const choices = section.querySelector(".choices");
  const screens = section.querySelector(".screens");
  const buttons = [...choices.children];
  const select = (button) => {
    for (const tab of buttons) {
      tab.setAttribute("aria-pressed", tab === button);
      const panel = document.getElementById(tab.getAttribute("aria-controls"));
      panel.classList.toggle("inactive", tab !== button);
      panel.inert = tab !== button;
    }
  };
  for (const button of buttons) button.addEventListener("click", () => select(button));
  select(choices.querySelector('[aria-pressed="true"]'));
  screens.classList.add("ready");
  choices.hidden = false;
}

const dialog = document.querySelector("dialog");
const viewer = dialog.querySelector(".viewer");
const target = viewer.querySelector("img");
const zoom = dialog.querySelector(".zoom");
const links = [...document.querySelectorAll(".capture")];
let current = 0;
function enlarge(active) {
  viewer.classList.toggle("large", active);
  zoom.setAttribute("aria-pressed", active);
  zoom.setAttribute("aria-label", active ? "Reduzir" : "Ampliar");
  if (active) {
    viewer.scrollLeft = (viewer.scrollWidth - viewer.clientWidth) / 2;
    viewer.scrollTop = (viewer.scrollHeight - viewer.clientHeight) / 2;
  }
}
function show(index) {
  current = (index + links.length) % links.length;
  const link = links[current];
  dialog.querySelector("#nome").textContent = link.dataset.name;
  dialog.querySelector("small").textContent = current + 1 + " / " + links.length;
  enlarge(false);
  target.src = link.href;
  target.alt = link.querySelector("img").alt;
}
if (typeof dialog.showModal === "function") {
  links.forEach((link, i) => {
    link.setAttribute("aria-haspopup", "dialog");
    link.addEventListener("click", (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      show(i);
      dialog.showModal();
    });
  });
  dialog.querySelector(".close").onclick = () => dialog.close();
  dialog.querySelector(".next").onclick = () => show(current + 1);
  dialog.querySelector(".prev").onclick = () => show(current - 1);
  zoom.onclick = target.onclick = () => enlarge(!viewer.classList.contains("large"));
  dialog.onclick = (event) => {
    if (event.target === dialog || event.target === viewer) dialog.close();
  };
  dialog.onkeydown = (event) => {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      show(current + (event.key === "ArrowRight" ? 1 : -1));
    }
  };
}
