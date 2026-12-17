import "server-only";

import { createHash } from "node:crypto";
import { after } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { listCurrentDocumentsForClients } from "../queries";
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

type ClientDocRow = Awaited<ReturnType<typeof listCurrentDocumentsForClients>>[number];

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

function selectDoc(
  docs: ClientDocRow[],
  ownerType: "CLIENT" | "KIN",
  docType: ClientDocRow["docType"],
  kinId?: string | null,
  clientId?: string | null,
) {
  const rows = docs.filter(
    (d) =>
      d.ownerType === ownerType &&
      d.docType === docType &&
      (!clientId || d.clientId === clientId),
  );
  if (ownerType === "KIN") {
    if (kinId) {
      const exact = rows.find((d) => d.kinId === kinId);
      if (exact) return exact;
      if (rows.length === 1 && !rows[0]!.kinId) return rows[0]!;
      return null;
    }
    return rows.length === 1 ? rows[0]! : null;
  }
  return rows[0] ?? null;
}

function withoutDuplicate(
  image: EmbeddedImage | null,
  originals: Array<EmbeddedImage | null>,
) {
  if (!image) return null;
  if (originals.some((other) => other && other.dataUrl === image.dataUrl)) return null;
  return image;
}

async function embedDocs(
  docs: ClientDocRow[],
  includeAppendix: boolean,
  kinId?: string | null,
  clientId?: string | null,
) {
  return timed("pdfEmbedDocs", async () => {
    const load = (
      ownerType: "CLIENT" | "KIN",
      docType: ClientDocRow["docType"],
      full = false,
    ) => {
      const row = selectDoc(docs, ownerType, docType, kinId, clientId);
      if (!row) return Promise.resolve(null);
      return embedStorageImage(row.storagePath, { full });
    };
    const portraits = [load("CLIENT", "PHOTO"), load("KIN", "KIN_PHOTO")] as const;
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
    const [photo, kinPhoto, clientFront, clientBack, kinFrontRaw, kinBackRaw] =
      await Promise.all([
        ...portraits,
        load("CLIENT", "CNIC_FRONT", true),
        load("CLIENT", "CNIC_BACK", true),
        load("KIN", "CNIC_FRONT", true),
        load("KIN", "CNIC_BACK", true),
      ]);
    const kinFront = withoutDuplicate(kinFrontRaw, [clientFront, clientBack]);
    const kinBack = withoutDuplicate(kinBackRaw, [clientFront, clientBack, kinFront]);
    return { photo, kinPhoto, clientFront, clientBack, kinFront, kinBack };
  });
}

export async function renderFormPdf(
  props: Omit<FormPdfProps, "generatedOn" | "photo" | "kinPhoto" | "appendix"> & {
    clientId: string;
    kinId?: string | null;
    includeAppendix: boolean;
    cacheKey?: { kind: "booking" | "sale"; id: string; version: string };
  },
): Promise<Buffer> {
  return timed("renderFormPdf", async () => {
    const clientIds = [
      props.clientId,
      ...(props.jointApplicants ?? []).map((party) => party.clientId ?? ""),
    ];
    const docs = await listCurrentDocumentsForClients(clientIds);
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

async function loadClientPhoto(docs: ClientDocRow[], clientId?: string | null) {
  if (!clientId) return null;
  const row = selectDoc(docs, "CLIENT", "PHOTO", null, clientId);
  if (!row) return null;
  return embedStorageImage(row.storagePath);
}

async function renderFresh(
  props: Omit<FormPdfProps, "generatedOn" | "photo" | "kinPhoto" | "appendix"> & {
    clientId: string;
    kinId?: string | null;
    includeAppendix: boolean;
  },
  docs: ClientDocRow[],
): Promise<Buffer> {
  registerPdfFonts();
  const images = await embedDocs(
    docs,
    props.includeAppendix,
    props.kinId,
    props.clientId,
  );
  const jointApplicants = await Promise.all(
    (props.jointApplicants ?? []).map(async (party) => ({
      ...party,
      photo: await loadClientPhoto(docs, party.clientId),
    })),
  );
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
        jointApplicants,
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
