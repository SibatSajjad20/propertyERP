import path from "node:path";
import { Font } from "@react-pdf/renderer";

let registered = false;

function fontFile(name: string) {
  return path.join(process.cwd(), "src/features/documents/pdf/fonts", name);
}

export function registerPdfFonts() {
  if (registered) return;
  // Keep codes, names, and amounts on one line. Default hyphenation splits
  // "Agreement" and turns "ASSH-GF-…" into a double hyphen at the break.
  Font.registerHyphenationCallback((word) => [word]);
  Font.register({
    family: "Inter",
    fonts: [
      { src: fontFile("Inter-Regular.ttf"), fontWeight: 400 },
      { src: fontFile("Inter-Medium.ttf"), fontWeight: 500 },
      { src: fontFile("Inter-SemiBold.ttf"), fontWeight: 600 },
      { src: fontFile("Inter-Bold.ttf"), fontWeight: 700 },
    ],
  });
  registered = true;
}
