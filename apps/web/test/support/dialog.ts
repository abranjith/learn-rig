/**
 * jsdom has no modal `<dialog>`. This emulates what the shell relies on: `showModal` and `close`
 * toggle `open` and fire `close`, and an unhandled Escape sends `cancel` to the top open dialog
 * (closing it unless `cancel` is prevented), as browsers do.
 */
export function installDialogPolyfill() {
  const proto = HTMLDialogElement.prototype;
  if (typeof proto.showModal === "function") return;
  Object.defineProperty(proto, "showModal", {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.setAttribute("open", "");
      this.dataset.modal = "true";
    },
  });
  Object.defineProperty(proto, "close", {
    configurable: true,
    value(this: HTMLDialogElement) {
      if (!this.hasAttribute("open")) return;
      this.removeAttribute("open");
      delete this.dataset.modal;
      this.dispatchEvent(new Event("close"));
    },
  });
  window.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    const dialogs = document.querySelectorAll<HTMLDialogElement>("dialog[open][data-modal]");
    const top = dialogs[dialogs.length - 1];
    if (!top) return;
    const cancel = new Event("cancel", { cancelable: true });
    if (top.dispatchEvent(cancel)) top.close();
  });
}
