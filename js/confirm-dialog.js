export function siteConfirm({
  title = "Please confirm",
  message = "Are you sure?",
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = false
} = {}) {
  return new Promise((resolve) => {
    let back = document.getElementById("siteConfirmModal");
    if (!back) {
      back = document.createElement("div");
      back.id = "siteConfirmModal";
      back.className = "modal-back confirm-back hidden";
      back.setAttribute("role", "dialog");
      back.setAttribute("aria-modal", "true");
      back.innerHTML = `
        <div class="modal confirm-modal">
          <h3 id="siteConfirmTitle"></h3>
          <p id="siteConfirmMessage" class="sub"></p>
          <div class="row confirm-actions">
            <button type="button" class="btn secondary" id="siteConfirmCancel"></button>
            <button type="button" class="btn" id="siteConfirmOk"></button>
          </div>
        </div>
      `;
      document.body.appendChild(back);
    }

    const titleEl = back.querySelector("#siteConfirmTitle");
    const msgEl = back.querySelector("#siteConfirmMessage");
    const okBtn = back.querySelector("#siteConfirmOk");
    const cancelBtn = back.querySelector("#siteConfirmCancel");
    titleEl.textContent = title;
    msgEl.textContent = message;
    okBtn.textContent = confirmLabel;
    cancelBtn.textContent = cancelLabel;
    okBtn.classList.toggle("danger", danger);
    back.classList.remove("hidden");
    back.hidden = false;
    okBtn.focus();

    const finish = (ok) => {
      back.classList.add("hidden");
      back.hidden = true;
      back.removeEventListener("click", onBack);
      document.removeEventListener("keydown", onKey);
      okBtn.removeEventListener("click", onOk);
      cancelBtn.removeEventListener("click", onCancel);
      resolve(ok);
    };
    const onOk = () => finish(true);
    const onCancel = () => finish(false);
    const onBack = (e) => {
      if (e.target === back) finish(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") finish(false);
    };
    okBtn.addEventListener("click", onOk);
    cancelBtn.addEventListener("click", onCancel);
    back.addEventListener("click", onBack);
    document.addEventListener("keydown", onKey);
  });
}
