(function () {
  if (document.getElementById("waChat")) return;

  var root = document.createElement("div");
  root.className = "wa-chat";
  root.id = "waChat";
  root.innerHTML =
    '<div class="wa-panel" id="waPanel" hidden>' +
      '<p class="wa-panel-title">Chat on WhatsApp</p>' +
      '<p class="wa-panel-note">Message the admin or co-admin directly.</p>' +
      '<a href="https://wa.me/9779862721955?text=Hello%2C%20I%20need%20help%20with%20my%20assignment" target="_blank" rel="noopener">Admin <span>Message</span></a>' +
      '<a href="https://wa.me/447407145567?text=Hello%2C%20I%20need%20help%20with%20my%20assignment" target="_blank" rel="noopener">Co-Admin <span>Message</span></a>' +
    "</div>" +
    '<button type="button" class="wa-launcher" id="waLauncher" aria-expanded="false" aria-controls="waPanel" aria-label="Open WhatsApp chat">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
        '<path fill="currentColor" d="M20.5 3.5A11 11 0 0 0 2.1 16.8L1 22.3l5.6-1.1A11 11 0 0 0 20.5 3.5zm-8.5 17a9.1 9.1 0 0 1-4.6-1.3l-.3-.2-3.4.7.7-3.3-.2-.3A9.1 9.1 0 1 1 12 20.5zm5-6.8c-.3-.1-1.6-.8-1.8-.9s-.4-.1-.6.1-.7.9-.8 1-.3.2-.6.1a7.4 7.4 0 0 1-2.2-1.4 8.2 8.2 0 0 1-1.5-1.9c-.2-.3 0-.4.1-.6l.4-.5.2-.3a.5.5 0 0 0 0-.5c0-.1-.6-1.4-.8-1.9s-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4.1 15 15 0 0 0 1.5.6 3.6 3.6 0 0 0 1.7.1 2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .2-1.2c-.1-.1-.3-.2-.6-.3z"/>' +
      "</svg>" +
    "</button>";
  document.body.appendChild(root);

  var launcher = document.getElementById("waLauncher");
  var panel = document.getElementById("waPanel");

  function setOpen(open) {
    panel.hidden = !open;
    launcher.setAttribute("aria-expanded", open ? "true" : "false");
    launcher.setAttribute("aria-label", open ? "Close WhatsApp chat" : "Open WhatsApp chat");
  }

  launcher.addEventListener("click", function () {
    setOpen(panel.hidden);
  });

  document.addEventListener("click", function (event) {
    if (!root.contains(event.target)) setOpen(false);
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") setOpen(false);
  });

  panel.addEventListener("click", function (event) {
    if (event.target.closest("a")) setOpen(false);
  });
})();
