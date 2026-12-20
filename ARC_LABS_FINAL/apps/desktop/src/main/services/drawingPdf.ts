/**
 * PDF of vector drawings, made by the browser engine of the application.
 *
 * The SVG pages of a drawing (made by the schematic/PCB module in the renderer) are laid out in
 * an HTML document, one page per drawing page, and printed with `printToPDF`. The result is a
 * vector PDF: paths stay paths, text stays text (the fonts are embedded as subsets), and every
 * page has the paper size of its drawing.
 *
 * The document is shown in a hidden window that runs no script, on its own in-memory session:
 * the only thing it can load is this document, served from memory under a private scheme; every
 * other request is cancelled and every permission refused. Nothing is written to disk on the way.
 */
import { BrowserWindow, session, type Session } from 'electron';
import { randomUUID } from 'node:crypto';
import { PRINT_SCHEME, printDocument, type PdfPage } from './printDocument';

export { PRINT_SCHEME, validatePdfPages, type PdfPage } from './printDocument';

const PARTITION = 'arc-labs-drawing-print';
const LOAD_TIMEOUT_MS = 30_000;

export class DrawingPdfRenderer {
  private readonly documents = new Map<string, string>();
  private printSession: Session | null = null;

  constructor(private readonly onBlocked: (url: string) => void = () => undefined) {}

  private session(): Session {
    if (this.printSession) return this.printSession;
    const printSession = session.fromPartition(PARTITION, { cache: false });
    printSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    printSession.setPermissionCheckHandler(() => false);
    printSession.setSpellCheckerEnabled(false);
    printSession.webRequest.onBeforeRequest((details, callback) => {
      if (details.url.startsWith(`${PRINT_SCHEME}://document/`)) {
        callback({});
        return;
      }
      this.onBlocked(details.url.slice(0, 200));
      callback({ cancel: true });
    });
    printSession.protocol.handle(PRINT_SCHEME, (request) => {
      const token = new URL(request.url).pathname.replace(/^\//, '');
      const html = this.documents.get(token);
      if (html === undefined) return new Response('Not found', { status: 404 });
      return new Response(html, {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
          'X-Content-Type-Options': 'nosniff',
        },
      });
    });
    this.printSession = printSession;
    return printSession;
  }

  /** Prints the pages to a PDF; every page keeps the paper size of the first. */
  async render(pages: readonly PdfPage[], title: string): Promise<Uint8Array> {
    const printSession = this.session();
    const token = randomUUID();
    this.documents.set(token, printDocument(pages, title));
    const window = new BrowserWindow({
      show: false,
      width: 1024,
      height: 768,
      webPreferences: {
        session: printSession,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        javascript: false,
        webgl: false,
        spellcheck: false,
        devTools: false,
      },
    });
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        window.loadURL(`${PRINT_SCHEME}://document/${token}`),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('The drawing could not be laid out in time')), LOAD_TIMEOUT_MS);
        }),
      ]);
      const pdf = await window.webContents.printToPDF({
        printBackground: true,
        preferCSSPageSize: true,
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        displayHeaderFooter: false,
        generateDocumentOutline: false,
      });
      return new Uint8Array(pdf.buffer, pdf.byteOffset, pdf.byteLength);
    } finally {
      if (timer) clearTimeout(timer);
      this.documents.delete(token);
      if (!window.isDestroyed()) window.destroy();
    }
  }
}
