// Minimal GitHub REST client: reads data and writes atomic multi-file commits.

const API = "https://api.github.com";

export class GitHubError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export class ConflictError extends Error {}

export class GitHubClient {
  constructor({ owner, repo, token }) {
    this.owner = owner;
    this.repo = repo;
    this.token = token;
  }

  async request(method, path, body, accept = "application/vnd.github+json") {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: {
        Accept: accept,
        Authorization: `Bearer ${this.token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    if (!res.ok) {
      let msg = res.statusText;
      try {
        msg = (await res.json()).message || msg;
      } catch {
        /* non-JSON error body */
      }
      throw new GitHubError(res.status, msg);
    }
    if (res.status === 204) return null;
    return accept.includes("raw") ? res.text() : res.json();
  }

  get repoPath() {
    return `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}`;
  }

  getUser() {
    return this.request("GET", "/user");
  }

  getRepo() {
    return this.request("GET", this.repoPath);
  }

  async getHead(branch) {
    const ref = await this.request("GET", `${this.repoPath}/git/ref/heads/${encodeURIComponent(branch)}`);
    const commit = await this.request("GET", `${this.repoPath}/git/commits/${ref.object.sha}`);
    return { commitSha: ref.object.sha, treeSha: commit.tree.sha };
  }

  async readText(path, ref) {
    try {
      return await this.request(
        "GET",
        `${this.repoPath}/contents/${path}?ref=${encodeURIComponent(ref)}`,
        null,
        "application/vnd.github.raw+json",
      );
    } catch (e) {
      if (e instanceof GitHubError && e.status === 404) return null;
      throw e;
    }
  }

  async createBlob(content, encoding = "utf-8") {
    const blob = await this.request("POST", `${this.repoPath}/git/blobs`, { content, encoding });
    return blob.sha;
  }

  /**
   * One commit on top of `head`. files: [{path, sha}] to add/replace, deletes: [path].
   * Throws ConflictError if the branch moved since `head` was read.
   */
  async commit(branch, head, { files = [], deletes = [] }, message) {
    const entry = (path, sha) => ({ path, mode: "100644", type: "blob", sha });
    let tree;
    try {
      tree = await this.request("POST", `${this.repoPath}/git/trees`, {
        base_tree: head.treeSha,
        tree: [...files.map((f) => entry(f.path, f.sha)), ...deletes.map((p) => entry(p, null))],
      });
    } catch (e) {
      // Deleting a path that does not exist fails; retry without deletes.
      if (!(e instanceof GitHubError && e.status === 422 && deletes.length)) throw e;
      tree = await this.request("POST", `${this.repoPath}/git/trees`, {
        base_tree: head.treeSha,
        tree: files.map((f) => entry(f.path, f.sha)),
      });
    }
    const commit = await this.request("POST", `${this.repoPath}/git/commits`, {
      message,
      tree: tree.sha,
      parents: [head.commitSha],
    });
    try {
      await this.request("PATCH", `${this.repoPath}/git/refs/heads/${encodeURIComponent(branch)}`, {
        sha: commit.sha,
        force: false,
      });
    } catch (e) {
      if (e instanceof GitHubError && (e.status === 422 || e.status === 409)) throw new ConflictError("Branch moved");
      throw e;
    }
    return commit.sha;
  }
}

export function describeError(e, t) {
  if (e instanceof GitHubError) {
    if (e.status === 401) return t("errTokenInvalid");
    if (e.status === 403) return `${t("errForbidden")} (${e.message})`;
    if (e.status === 404) return t("errNotFound");
    return `GitHub ${e.status}: ${e.message}`;
  }
  if (e instanceof ConflictError) return t("errConflict");
  return e?.message || String(e);
}

/** Detect owner/repo from a *.github.io URL. */
export function detectRepo(loc = window.location) {
  const host = loc.hostname;
  if (!host.endsWith(".github.io")) return null;
  const owner = host.replace(/\.github\.io$/, "");
  const first = loc.pathname.split("/").filter(Boolean)[0];
  return { owner, repo: first || `${owner}.github.io` };
}
