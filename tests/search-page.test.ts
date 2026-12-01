import { describe, expect, it } from "vitest";
import { capNote, cursorFromPage, pageContinues, sortDirection } from "@/lib/search-page";

describe("catalog pages", () => {
  it("keeps the existing newest cap note and pages oldest first", () => {
    expect(capNote(12, 43)).toBe("Showing the 12 newest of 43.");
    expect(capNote(24, 43)).toBe("Showing the 24 newest of 43.");
    expect(sortDirection("oldest")).toBe("asc");
    expect(sortDirection("newest")).toBe("desc");
    expect(sortDirection("sharpest")).toBe("desc");
  });

  it("follows the STAC next link and hides the control when the catalog is exhausted", () => {
    const first = cursorFromPage([{ rel: "next", body: { token: "page-2" } }], 12, 43, 1);
    expect(first).toEqual({ token: "page-2", page: null });
    expect(pageContinues(first, 12, 43)).toBe(true);
    expect(pageContinues(first, 43, 43)).toBe(false);
    const numbered = cursorFromPage([{ rel: "next", href: "https://example.test/search?page=3" }], 12, 30, 2);
    expect(numbered.page).toBe(3);
    expect(cursorFromPage(undefined, 7, 7, 1)).toEqual({ token: null, page: null });
    expect(cursorFromPage(undefined, 12, 20, 1).page).toBe(2);
  });
});
