// Loads schedule data and applies edits as commits (with automatic retry on concurrent edits).

import { buildIcs, normalizeData } from "./core.js";
import { ConflictError } from "./github.js";

export const DATA_PATH = "data/schedule.json";
export const ICS_PATH = "calendar.ics";
const MAX_RETRIES = 3;

export async function loadPublic() {
  const res = await fetch(`${DATA_PATH}?t=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Cannot load ${DATA_PATH} (${res.status})`);
  return normalizeData(await res.json());
}

export class RepoStore {
  constructor(client, branch, siteUrl) {
    this.client = client;
    this.branch = branch;
    this.siteUrl = siteUrl;
  }

  async loadAt(head) {
    const text = await this.client.readText(DATA_PATH, head.commitSha);
    return normalizeData(text ? JSON.parse(text) : {});
  }

  async load() {
    return this.loadAt(await this.client.getHead(this.branch));
  }

  /**
   * Apply `fn(data) -> newData` on the latest data and commit it.
   * extra: { files: [{path, sha}], deletes: [path] } — blobs must already be created.
   */
  async mutate(fn, message, extra = {}) {
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      const head = await this.client.getHead(this.branch);
      const current = await this.loadAt(head);
      const next = normalizeData(fn(current));
      const [jsonSha, icsSha] = await Promise.all([
        this.client.createBlob(JSON.stringify(next, null, 2) + "\n"),
        this.client.createBlob(buildIcs(next, this.siteUrl)),
      ]);
      try {
        await this.client.commit(
          this.branch,
          head,
          {
            files: [{ path: DATA_PATH, sha: jsonSha }, { path: ICS_PATH, sha: icsSha }, ...(extra.files || [])],
            deletes: extra.deletes || [],
          },
          message,
        );
        return next;
      } catch (e) {
        if (!(e instanceof ConflictError) || attempt === MAX_RETRIES - 1) throw e;
      }
    }
    throw new ConflictError("Too many concurrent edits");
  }

  async uploadPdf(file) {
    const b64 = await fileToBase64(file);
    return this.client.createBlob(b64, "base64");
  }
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
