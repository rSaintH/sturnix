// Barramento simples para abrir o command palette de qualquer lugar (ex.: botão
// da topbar) sem prop drilling nem estado global.
export const PALETTE_EVENT = "workaegis:open-palette";

export function openCommandPalette() {
  window.dispatchEvent(new Event(PALETTE_EVENT));
}
