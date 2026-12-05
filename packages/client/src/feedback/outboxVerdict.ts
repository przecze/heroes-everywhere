// Messages kept in the browser for later (outbox.ts): what a server answer means for them.



/**
 * What a server answer means for a kept message: "sent" (gone), "refused" (this message itself is wrong and
 * never will be taken: drop it) or "later" (the server, the gate or a limit said not now: keep it and stop).
 */
export function verdict(status: number): "sent" | "refused" | "later" {
  if (status < 300) return "sent";
  return [400, 404, 405, 410, 413, 415, 422].includes(status) ? "refused" : "later";
}
