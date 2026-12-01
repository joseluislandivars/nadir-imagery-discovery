/** Hiding the outline keeps the searched geometry. Showing it does not move the map. */
export function nextAoiShown(action: "hide" | "show" | "search" | "clear"): boolean {
  return action !== "hide";
}

export function northeastCorner(bbox: [number, number, number, number]): [number, number] {
  return [bbox[2], bbox[3]];
}
