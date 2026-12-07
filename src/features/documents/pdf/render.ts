import "server-only";

import { createHash } from "node:crypto";
import { after } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { listCurrentDocumentsForClient } from "../queries";
import { FormalFormPdf, type FormPdfProps } from "./form-document";
import { DownPaymentReceiptPdf, type DownPaymentReceiptProps } from "./receipt-document";
import { registerPdfFonts } from "./fonts";
import { embedStorageImage, type EmbeddedImage } from "./images";
import { timed } from "../timing";
import { pdfCachePath, readCachedPdf, receiptCachePath, writeCachedPdf } from "./cache";

function generatedOnLabel() {
  return new Date().toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

type ClientDocRow = Awaited<ReturnType<typeof listCurrentDocumentsForClient>>[number];

function scheduleCacheWrite(path: string, pdf: Buffer) {
  try {
    after(() => writeCachedPdf(path, pdf));
  } catch {
    void writeCachedPdf(path, pdf);
  }
}

function documentsVersionSignature(docs: ClientDocRow[]): string {
  if (docs.length === 0) return "nodocs";
  const payload = docs
    .map((d) => `${d.id}:${d.storagePath}`)
    .sort()
    .join("|");
  return createHash("sha256").update(payload).digest("hex").slice(0, 12);
}

async function embedDocs(docs: ClientDocRow[], includeAppendix: boolean) {
  return timed("pdfEmbedDocs", async () => {
    const find = (
      ownerType: "CLIENT" | "KIN",
      docType: "PHOTO" | "CNIC_FRONT" | "CNIC_BACK" | "KIN_PHOTO",
    ) => {
      const row = docs.find((d) => d.ownerType === ownerType && d.docType === docType);
      if (!row) return Promise.resolve(null);
      return embedStorageImage(row.storagePath);
    };
    const portraits = [find("CLIENT", "PHOTO"), find("KIN", "KIN_PHOTO")] as const;
    if (!includeAppendix) {
      const [photo, kinPhoto] = await Promise.all(portraits);
      return {
        photo,
        kinPhoto,
        clientFront: null,
        clientBack: null,
        kinFront: null,
        kinBack: null,
      };
    }
    const [photo, kinPhoto, clientFront, clientBack, kinFront, kinBack] =
      await Promise.all([
        ...portraits,
        find("CLIENT", "CNIC_FRONT"),
        find("CLIENT", "CNIC_BACK"),
        find("KIN", "CNIC_FRONT"),
        find("KIN", "CNIC_BACK"),
      ]);
    return { photo, kinPhoto, clientFront, clientBack, kinFront, kinBack };
  });
}

export async function renderFormPdf(
  props: Omit<FormPdfProps, "generatedOn" | "photo" | "kinPhoto" | "appendix"> & {
    clientId: string;
    includeAppendix: boolean;
    cacheKey?: { kind: "booking" | "sale"; id: string; version: string };
  },
): Promise<Buffer> {
  return timed("renderFormPdf", async () => {
    const docs = await listCurrentDocumentsForClient(props.clientId);
    if (props.cacheKey) {
      const docSig = documentsVersionSignature(docs);
      const path = pdfCachePath(
        props.cacheKey.kind,
        props.cacheKey.id,
        `${props.cacheKey.version}-${docSig}`,
        props.includeAppendix,
      );
      const cached = await readCachedPdf(path);
      if (cached) return cached;
      const pdf = await renderFresh(props, docs);
      scheduleCacheWrite(path, pdf);
      return pdf;
    }
    return renderFresh(props, docs);
  });
}

async function renderFresh(
  props: Omit<FormPdfProps, "generatedOn" | "photo" | "kinPhoto" | "appendix"> & {
    clientId: string;
    includeAppendix: boolean;
  },
  docs: ClientDocRow[],
): Promise<Buffer> {
  registerPdfFonts();
  const images = await embedDocs(docs, props.includeAppendix);
  const appendix = {
    include: props.includeAppendix,
    clientFront: images.clientFront as EmbeddedImage | null,
    clientBack: images.clientBack as EmbeddedImage | null,
    kinFront: images.kinFront as EmbeddedImage | null,
    kinBack: images.kinBack as EmbeddedImage | null,
  };
  const buffer = await timed("reactPdfRender", () =>
    renderToBuffer(
      FormalFormPdf({
        ...props,
        generatedOn: generatedOnLabel(),
        photo: images.photo,
        kinPhoto: images.kinPhoto,
        appendix,
      }),
    ),
  );
  return Buffer.from(buffer);
}

export async function renderReceiptPdf(
  props: DownPaymentReceiptProps,
  cacheKey?: {
    kind: "booking" | "sale";
    id: string;
    version: string;
    signatoryId: string;
  },
): Promise<Buffer> {
  return timed("renderReceiptPdf", async () => {
    if (cacheKey) {
      const path = receiptCachePath(
        cacheKey.kind,
        cacheKey.id,
        cacheKey.version,
        cacheKey.signatoryId,
      );
      const cached = await readCachedPdf(path);
      if (cached) return cached;
      const pdf = await renderReceiptFresh(props);
      scheduleCacheWrite(path, pdf);
      return pdf;
    }
    return renderReceiptFresh(props);
  });
}

async function renderReceiptFresh(props: DownPaymentReceiptProps): Promise<Buffer> {
  registerPdfFonts();
  const buffer = await timed("reactPdfReceiptRender", () =>
    renderToBuffer(DownPaymentReceiptPdf(props)),
  );
  return Buffer.from(buffer);
}
