// The headers every answer of the deployed server carries (serve.ts): what the browser may load and where the page
// may send anything (docs/supply-chain.md). A package in the bundle gone bad could still run in the page, but not
// load code from elsewhere, not send what it finds to a server of its own, not be framed by another site.
//   HEROES_CSP=report   the same policy, only reported (Content-Security-Policy-Report-Only): a way back in a minute if
//                     it ever blocks something the game needs (state/secrets.env, then restart the app)
//   HEROES_CSP=off      no policy at all
// Violations come to POST /__csp (a line in the app's log each, a few a minute at most).
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

/** Where the page itself connects beyond its own origin: the live words of voice notes (feedback/scribe.ts) and the
 *  on-device speech model's files (feedback/whisperWorker.ts: Hugging Face, which redirects to its *.hf.co storage). */
const CONNECT = ["https://huggingface.co", "https://*.huggingface.co", "https://*.hf.co"];

/** The policy of one answer. `nonce` is new for each: the only inline code and styles the page may run are our own
 *  pages' blocks that carry it (`withNonce`), and the script a proxy's bot check puts into the page (it copies the
 *  nonce it finds here onto its script). No 'unsafe-inline' (2026-11-25): no inline handlers (onclick=...), no style
 *  attributes in HTML; the game's scripts and styles are files, its stylesheets made in code are CSSOM (`addCss`). */
export const policy = (nonce: string) => [
  "default-src 'self'",
  // No code from elsewhere and no eval (Pixi's shader code is built without it: main.ts imports pixi.js/unsafe-eval);
  // WebAssembly for the speech model.
  `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval'`,
  "worker-src 'self' blob:",
  `style-src 'self' 'nonce-${nonce}'`,
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' ${CONNECT.join(" ")}`,
  "frame-src 'self'",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "report-uri /__csp",
].join("; ");

const NONCE = Symbol("cspNonce");
type WithNonce = ServerResponse & { [NONCE]?: string };

/** This answer's nonce ("" where no policy was set: the dev server). */
export const cspNonce = (res: ServerResponse) => (res as WithNonce)[NONCE] ?? "";

/** Our own page template with this answer's nonce on its bare `<script>` and `<style>` tags. Only for the server's
 *  own fixed templates, never for HTML with anything a user wrote in it (that would bless an injected script). */
export const withNonce = (template: string, res: ServerResponse) => {
  const n = cspNonce(res);
  return n ? template.replace(/<(script|style)>/g, `<$1 nonce="${n}">`) : template;
};

export function securityHeaders(res: ServerResponse) {
  const mode = process.env.HEROES_CSP ?? "on";
  if (mode === "off") return void baseHeaders(res);
  const nonce = randomBytes(16).toString("base64");
  (res as WithNonce)[NONCE] = nonce;
  res.setHeader(mode === "report" ? "content-security-policy-report-only" : "content-security-policy", policy(nonce));
  baseHeaders(res);
}

function baseHeaders(res: ServerResponse) {
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("referrer-policy", "strict-origin-when-cross-origin");
  res.setHeader("permissions-policy", "camera=(), geolocation=(), payment=(), usb=(), microphone=(self)");
}

/**
 * A page from a build made before the policy (an agent's older upload, a branch preview: their index.html has no
 * integrity marks) gets the policy only as a report: its Pixi still builds shaders with eval, which the policy forbids.
 * So does one built before 2026-11-25, with index.html's scripts still inline (a bare <script>), which it now forbids.
 */
export function oldBuildPolicy(res: ServerResponse, file: string, body: Buffer) {
  const csp = res.getHeader("content-security-policy");
  if (!csp || !file.endsWith(".html") || (body.includes('integrity="sha384-') && !body.includes("<script>"))) return;
  res.removeHeader("content-security-policy");
  res.setHeader("content-security-policy-report-only", csp);
}

let reported: number[] = [];
/** A browser's report of something the policy blocked: one log line (at most 10 a minute), nothing kept. */
export function cspReport(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== "POST") return void ((res.statusCode = 405), res.end());
  let body = "";
  req.on("data", (c) => body.length < 4096 && (body += c));
  req.on("end", () => {
    const now = Date.now();
    reported = reported.filter((t) => now - t < 60_000);
    if (reported.length < 10) {
      reported.push(now);
      try {
        const r = JSON.parse(body)["csp-report"] ?? {};
        console.warn(`[csp] ${r["violated-directive"] ?? r["effective-directive"] ?? "?"} blocked ${String(r["blocked-uri"] ?? "?").slice(0, 200)} on ${String(r["document-uri"] ?? "?").slice(0, 200)}`);
      } catch {
        console.warn("[csp] an unreadable report");
      }
    }
    res.statusCode = 204;
    res.end();
  });
}
