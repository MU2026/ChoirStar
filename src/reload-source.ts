import type { Piece } from "./model";
import {
  fetchLimited,
  parseWebsiteExport,
  type WebsiteCatalogue,
} from "./website";

export async function fetchReloadFile(
  piece: Piece,
  catalogues: WebsiteCatalogue[],
) {
  if (!piece.website)
    throw new Error("No source website is saved for this piece.");
  const response = await fetchLimited(piece.website.url, 20 * 1024 * 1024);
  if (/text\/html/i.test(response.headers.get("content-type") ?? ""))
    throw new Error(
      "The source returned a web page instead of a score. Sign in on the source website or choose the downloaded file.",
    );
  const entry = catalogues
    .flatMap((c) => c.entries)
    .find((e) => e.url === piece.website!.url);
  const path = new URL(piece.website.url).pathname;
  const filename = entry?.filename || path.split("/").at(-1) || "";
  const supported = /\.(mid|midi|nwc|nwctxt|musicxml|xml)$/i.test(filename);
  const extension =
    piece.source === "nwc"
      ? "nwc"
      : piece.source === "musicxml"
        ? "musicxml"
        : "mid";
  return new File(
    [await response.blob()],
    supported ? filename : `reload.${extension}`,
  );
}

/**
 * Take a piece's score from a ChoirStar website export. The website helper
 * runs on the signed-in source page, so this works when direct download
 * cannot use the source website's login.
 */
export function reloadFileFromExport(piece: Piece, text: string) {
  if (!piece.website)
    throw new Error(
      "This piece was not imported from a website. Choose the score file instead.",
    );
  const bundle = parseWebsiteExport(text);
  const url = piece.website.url;
  const data = bundle.files[url];
  if (!data)
    throw new Error(
      "This website export does not contain this score. Run the ChoirStar helper again on the source page that lists it.",
    );
  const entry = bundle.catalogue.entries.find((e) => e.url === url);
  const extension =
    piece.source === "nwc"
      ? "nwc"
      : piece.source === "musicxml"
        ? "musicxml"
        : "mid";
  const filename = /\.(mid|midi|nwc|nwctxt|musicxml|xml)$/i.test(
    entry?.filename ?? "",
  )
    ? entry!.filename
    : `reload.${extension}`;
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return new File([bytes], filename);
}
