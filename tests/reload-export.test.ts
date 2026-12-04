import { expect, it } from "vitest";
import { reloadFileFromExport } from "../src/reload-source";
import { demoPiece } from "../src/model";

const url = "https://example.org/files/study.nwc";
const piece = () => ({
  ...demoPiece(),
  source: "nwc" as const,
  website: { url, page: "https://example.org/scores", category: [] },
});
const exportText = (files: Record<string, string>) =>
  JSON.stringify({
    format: "ChoirStar website",
    catalogue: {
      url: "https://example.org/scores",
      title: "Scores",
      entries: [
        {
          url,
          title: "Study",
          filename: "study.nwc",
          format: "nwc",
          category: [],
        },
      ],
    },
    files,
  });

it("takes the piece's score from a website export made on the signed-in page", async () => {
  const f = reloadFileFromExport(
    piece(),
    exportText({ [url]: btoa("synthetic score") }),
  );
  expect(f.name).toBe("study.nwc");
  expect(await f.text()).toBe("synthetic score");
});

it("explains when the export lacks the score or the piece has no website", () => {
  expect(() => reloadFileFromExport(piece(), exportText({}))).toThrow(
    "does not contain this score",
  );
  expect(() =>
    reloadFileFromExport(demoPiece(), exportText({ [url]: btoa("x") })),
  ).toThrow("not imported from a website");
  expect(() => reloadFileFromExport(piece(), "{}")).toThrow();
});
