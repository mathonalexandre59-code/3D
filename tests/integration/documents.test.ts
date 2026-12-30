import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAX_DOCUMENTS, type NewDocument } from "@/domain/documents";
import { LocalDocumentStore } from "@/server/documents/local-store";
import { documentService } from "@/server/documents/service";
import type { DocumentStore } from "@/server/documents/store";
import { SupabaseDocumentStore } from "@/server/documents/supabase-store";
import { LocalProjectRepository } from "@/server/projects/local-repository";
import { SupabaseProjectRepository } from "@/server/projects/supabase-repository";
import { PNG_FILE, pdfFile } from "../files";
import { anonymous, hasSupabase, horizon, newColleague, newUser } from "./helpers";

const PDF = pdfFile(["Plan du RDC"]);
const plan = (name = "Plan du RDC"): NewDocument => ({ id: crypto.randomUUID(), name, format: "pdf", size: PDF.length });
const ONE_DAY_LATER = () => new Date(Date.now() + 25 * 60 * 60 * 1000);

/** Envoie un fichier comme le fait le navigateur, avec la seule adresse reçue. */
type Send = (target: { url: string; contentType: string }, content: Uint8Array<ArrayBuffer>) => Promise<number>;
const sendToSupabase: Send = async ({ url, contentType }, content) =>
  (await fetch(url, { method: "PUT", body: content, headers: { "Content-Type": contentType } })).status;

interface Setup {
  store: DocumentStore;
  newProject: () => Promise<string>;
  send: Send;
  read: (address: string) => Promise<Buffer>;
}

/** Les deux stockages doivent se comporter exactement de la même façon. */
function storeContract(open: () => Promise<Setup>) {
  let setup: Setup;
  let store: DocumentStore;
  beforeAll(async () => {
    setup = await open();
    store = setup.store;
  });
  const bytes = (content: Buffer) => new Uint8Array(content);

  async function add(projectId: string, document = plan(), content: Buffer = PDF) {
    const service = documentService(store, projectId);
    const prepared = await service.prepare(document);
    if (prepared.status !== "ready") throw new Error(prepared.message);
    expect(await setup.send(prepared.upload, bytes(content))).toBeLessThan(300);
    return service.complete(document.id);
  }

  it("enregistre un PDF, puis le relit à l'identique", async () => {
    const projectId = await setup.newProject();
    const document = plan();
    const added = await add(projectId, document);
    expect(added).toMatchObject({ status: "saved", documents: [document] });
    expect(await store.list(projectId)).toEqual(added.status === "saved" && added.documents);
    const address = await store.address(projectId, document.id, { download: false });
    expect((await setup.read(address!)).equals(PDF)).toBe(true);
  });

  it("n'affiche pas un document tant que son fichier n'est pas arrivé", async () => {
    const projectId = await setup.newProject();
    const service = documentService(store, projectId);
    const document = plan();
    const prepared = await service.prepare(document);
    expect(prepared.status).toBe("ready");
    expect(await store.list(projectId)).toEqual([]);
    expect(await service.complete(document.id)).toMatchObject({ status: "error" });
    // Nouvel essai avec la même réservation, après une coupure par exemple.
    expect(await add(projectId, document)).toMatchObject({ status: "saved", documents: [{ id: document.id }] });
    expect(await store.list(projectId)).toHaveLength(1);
  });

  it("refuse et efface un fichier dont le contenu n'est pas celui annoncé", async () => {
    const projectId = await setup.newProject();
    const document = plan("Faux plan");
    expect(await add(projectId, document, PNG_FILE)).toMatchObject({ status: "error" });
    expect(await store.received(projectId, document.id)).toBeNull();
    expect(await store.list(projectId)).toEqual([]);
  });

  it("retient la taille réelle, pas la taille annoncée", async () => {
    const projectId = await setup.newProject();
    expect(await add(projectId, { ...plan(), size: 12 })).toMatchObject({ documents: [{ size: PDF.length }] });
  });

  it("refuse de remplacer un fichier déjà vérifié", async () => {
    const projectId = await setup.newProject();
    const document = plan();
    const prepared = await documentService(store, projectId).prepare(document);
    if (prepared.status !== "ready") throw new Error(prepared.message);
    await setup.send(prepared.upload, bytes(PDF));
    await documentService(store, projectId).complete(document.id);
    expect(await setup.send(prepared.upload, bytes(PNG_FILE))).toBeGreaterThanOrEqual(400);
    const address = await store.address(projectId, document.id, { download: false });
    expect((await setup.read(address!)).equals(PDF)).toBe(true);
  });

  it("classe du plus récent au plus ancien, renomme et supprime", async () => {
    const projectId = await setup.newProject();
    const service = documentService(store, projectId);
    const [first, second] = [plan("Ancien"), { ...plan("Façade"), format: "png" as const, size: PNG_FILE.length }];
    await add(projectId, first);
    await add(projectId, second, PNG_FILE);
    const names = async () => (await store.list(projectId)).map((d) => d.name);
    expect(await names()).toEqual(["Façade", "Ancien"]);
    expect(await service.rename(first.id, "  Plan du R+1 ")).toMatchObject({ status: "saved" });
    expect(await service.rename(first.id, "   ")).toMatchObject({ status: "error" });
    expect(await names()).toEqual(["Façade", "Plan du R+1"]);
    expect(await service.remove(second.id)).toMatchObject({ status: "saved", documents: [{ id: first.id }] });
    expect(await service.remove(second.id)).toMatchObject({ status: "saved" });
    expect(await service.rename(second.id, "X")).toMatchObject({ status: "error" });
    expect(await store.received(projectId, second.id)).toBeNull();
    expect(await store.address(projectId, second.id, { download: false })).toBeNull();
  });

  it("limite le nombre de documents, et libère la place des envois abandonnés", async () => {
    const projectId = await setup.newProject();
    const kept = plan();
    await add(projectId, kept);
    for (let i = 1; i < MAX_DOCUMENTS; i++) expect(await store.reserve(projectId, plan(`Plan ${i}`))).toBe("saved");
    expect(await store.reserve(projectId, plan("De trop"))).toBe("limit");
    expect(await store.reserve(projectId, plan("Lendemain"), ONE_DAY_LATER())).toBe("saved");
    expect((await store.list(projectId)).map((d) => d.id)).toEqual([kept.id]);
  });

  it("ne mélange pas les documents de deux projets", async () => {
    const [p1, p2] = [await setup.newProject(), await setup.newProject()];
    const document = plan();
    await add(p1, document);
    expect(await store.list(p2)).toEqual([]);
    expect(await store.address(p2, document.id, { download: false })).toBeNull();
    expect(await store.rename(p2, document.id, "Volé")).toBe(false);
    expect(await store.remove(p2, document.id)).toBe(false);
    expect(await store.list(p1)).toMatchObject([{ name: "Plan du RDC" }]);
  });

  it("refuse un projet inconnu et les demandes mal formées", async () => {
    expect(await store.reserve(crypto.randomUUID(), plan())).toBe("forbidden");
    const service = documentService(store, await setup.newProject());
    for (const wrong of [
      { ...plan(), id: "../../etc/passwd" },
      { ...plan(), format: "exe" },
      { ...plan(), size: 60 * 1024 * 1024 },
      { ...plan(), name: "" },
    ]) {
      expect(await service.prepare(wrong as NewDocument)).toMatchObject({ status: "error" });
    }
    expect(await service.remove("../x")).toMatchObject({ status: "error" });
    expect(await service.address("../x", { download: true })).toBeNull();
  });

  it("efface tous les fichiers d'un projet avant sa suppression", async () => {
    const projectId = await setup.newProject();
    const [first, pending] = [plan(), plan("En attente")];
    await add(projectId, first);
    await store.reserve(projectId, pending);
    expect(await store.clearProject(projectId)).toBe(true);
    expect(await store.received(projectId, first.id)).toBeNull();
    expect(await store.clearProject(projectId)).toBe(true);
  });
}

describe("documents en local (fichiers)", () => {
  let directory: string;
  storeContract(async () => {
    directory = await mkdtemp(path.join(tmpdir(), "archi-"));
    const store = new LocalDocumentStore(directory);
    const projects = new LocalProjectRepository(path.join(directory, "projects"));
    return {
      store,
      newProject: () => projects.create(horizon()),
      send: async ({ url }, content) => {
        const [projectId, id] = url.split("/").slice(-2);
        const body = new Blob([content]).stream();
        return (await store.writeContent(projectId, id, body)) ? 204 : 409;
      },
      read: async (address) => {
        const [projectId, id] = address.split("/").slice(-2);
        const { readFile } = await import("node:fs/promises");
        return readFile((await store.content(projectId, id))!.file);
      },
    };
  });
  it("refuse un identifiant qui sort du dossier des données", async () => {
    const store = new LocalDocumentStore(directory);
    await expect(store.list("../projects")).rejects.toThrow();
    await expect(store.remove(crypto.randomUUID(), "../../x")).rejects.toThrow();
  });
  afterAll(async () => {
    const files = await readdir(directory, { recursive: true });
    expect(files.filter((f) => f.endsWith(".tmp"))).toEqual([]);
    await rm(directory, { recursive: true });
  });
});

describe.skipIf(!hasSupabase)("documents dans Supabase", () => {
  storeContract(async () => {
    const client = await newUser("Contrat");
    const projects = new SupabaseProjectRepository(client);
    return {
      store: new SupabaseDocumentStore(client),
      newProject: () => projects.create(horizon()),
      send: sendToSupabase,
      read: async (address) => Buffer.from(await (await fetch(address)).arrayBuffer()),
    };
  });

  describe("isolation entre organisations", () => {
    let alice: SupabaseClient, bob: SupabaseClient;
    let projectId: string;
    let document: NewDocument;
    const files = (client: SupabaseClient) => client.storage.from("documents");
    const place = () => `${projectId}/${document.id}`;

    beforeAll(async () => {
      [alice, bob] = await Promise.all([newUser("Bailleur A"), newUser("Bailleur B")]);
      projectId = await new SupabaseProjectRepository(alice).create(horizon());
      document = plan();
      const service = documentService(new SupabaseDocumentStore(alice), projectId);
      const prepared = await service.prepare(document);
      if (prepared.status !== "ready") throw new Error(prepared.message);
      await sendToSupabase(prepared.upload, new Uint8Array(PDF));
      expect(await service.complete(document.id)).toMatchObject({ status: "saved" });
    });

    it("cache les documents d'Alice à Bob, fiche et fichier", async () => {
      const store = new SupabaseDocumentStore(bob);
      expect(await store.list(projectId)).toEqual([]);
      expect(await store.address(projectId, document.id, { download: false })).toBeNull();
      expect((await bob.from("documents").select("id")).data).toEqual([]);
      expect((await files(bob).createSignedUrl(place(), 60)).error).not.toBeNull();
      expect((await files(bob).download(place())).error).not.toBeNull();
      expect((await files(bob).list(projectId)).data).toEqual([]);
      expect((await files(alice).list(projectId)).data).toMatchObject([{ name: document.id }]);
    });

    it("empêche Bob d'envoyer, de modifier ou de supprimer un document d'Alice", async () => {
      const store = new SupabaseDocumentStore(bob);
      expect(await store.reserve(projectId, plan("Intrus"))).toBe("forbidden");
      // Réutiliser l'identifiant d'un document d'Alice, chez elle ou dans son propre projet.
      expect(await store.reserve(projectId, document)).toBe("forbidden");
      const own = await new SupabaseProjectRepository(bob).create(horizon());
      expect(await store.reserve(own, document)).toBe("forbidden");
      expect((await files(bob).createSignedUploadUrl(place())).error).not.toBeNull();
      expect((await files(bob).createSignedUploadUrl(`${own}/${document.id}`)).error).not.toBeNull();
      expect((await files(bob).upload(place(), PDF, { contentType: "application/pdf", upsert: true })).error).not.toBeNull();
      expect((await files(bob).move(place(), `${own}/${crypto.randomUUID()}`)).error).not.toBeNull();
      expect(await store.rename(projectId, document.id, "Volé")).toBe(false);
      expect(await store.remove(projectId, document.id)).toBe(false);
      expect(await store.clearProject(projectId)).toBe(false);

      const kept = new SupabaseDocumentStore(alice);
      expect(await kept.list(projectId)).toMatchObject([{ name: "Plan du RDC" }]);
      expect((await kept.received(projectId, document.id))!.size).toBe(PDF.length);
    });

    it("refuse un fichier sans réservation, d'un autre format ou déplacé", async () => {
      const send = (at: string, contentType: string) => files(alice).upload(at, PDF, { contentType });
      for (const at of [`${projectId}/${crypto.randomUUID()}`, "libre.pdf", `${place()}/annexe`, `${projectId}/${projectId}`]) {
        expect((await send(at, "application/pdf")).error).not.toBeNull();
      }
      const reserved = plan();
      expect(await new SupabaseDocumentStore(alice).reserve(projectId, reserved)).toBe("saved");
      expect((await send(`${projectId}/${reserved.id}`, "text/html")).error).not.toBeNull();
      // Un fichier vérifié ne se remplace pas, même par son propriétaire.
      const replace = await files(alice).upload(place(), PNG_FILE, { contentType: "image/png", upsert: true });
      expect(replace.error).not.toBeNull();
      expect((await files(alice).move(place(), `${projectId}/${reserved.id}`)).error).not.toBeNull();
    });

    it("n'attribue pas un document à quelqu'un d'autre, ni comme déjà vérifié", async () => {
      const { data: user } = await bob.auth.getUser();
      const row = { id: crypto.randomUUID(), project_id: projectId, name: "X", format: "pdf", size_bytes: 10 };
      const insert = async (values: object) => (await alice.from("documents").insert({ ...row, ...values })).error?.code;
      expect(await insert({ created_by: user.user!.id })).toBe("42501");
      expect(await insert({ is_ready: true })).toBe("42501");
      expect(await insert({ format: "exe" })).toBe("23514");
      expect(await insert({ size_bytes: 60_000_000 })).toBe("23514");
      const own = await new SupabaseProjectRepository(alice).create(horizon());
      expect((await alice.from("documents").update({ project_id: own }).eq("id", document.id)).error?.code).toBe("42501");
    });

    it("laisse un lecteur consulter, sans rien modifier", async () => {
      const viewer = await newColleague(alice, "viewer");
      const store = new SupabaseDocumentStore(viewer);
      expect(await store.list(projectId)).toMatchObject([{ id: document.id }]);
      const address = await store.address(projectId, document.id, { download: true });
      const response = await fetch(address!);
      expect(response.headers.get("content-disposition")).toContain("Plan%20du%20RDC.pdf");
      expect(Buffer.from(await response.arrayBuffer()).equals(PDF)).toBe(true);
      expect(await store.reserve(projectId, plan())).toBe("forbidden");
      expect(await store.rename(projectId, document.id, "X")).toBe(false);
      expect(await documentService(store, projectId).remove(document.id)).toMatchObject({ status: "error" });
      expect(await store.clearProject(projectId)).toBe(false);
      expect((await files(alice).list(projectId)).data).toMatchObject([{ name: document.id }]);
    });

    it("laisse un collègue éditeur importer et supprimer, mais pas vider le projet", async () => {
      const editor = await newColleague(alice, "editor");
      const store = new SupabaseDocumentStore(editor);
      const added = plan("Plan du collègue");
      expect(await store.reserve(projectId, added)).toBe("saved");
      await sendToSupabase(await store.uploadTarget(projectId, added.id, "pdf"), new Uint8Array(PDF));
      expect(await documentService(store, projectId).complete(added.id)).toMatchObject({ status: "saved" });
      expect((await new SupabaseDocumentStore(alice).list(projectId)).map((d) => d.id)).toEqual([added.id, document.id]);
      expect(await store.clearProject(projectId)).toBe(false);
      expect(await store.remove(projectId, added.id)).toBe(true);
    });

    it("refuse tout à un visiteur non connecté, et n'a aucune adresse publique", async () => {
      const visitor = anonymous();
      expect((await visitor.from("documents").select("*")).error?.code).toBe("42501");
      expect((await visitor.rpc("can_delete_project", { p_project_id: projectId })).error?.code).toBe("42501");
      expect((await files(visitor).createSignedUrl(place(), 60)).error).not.toBeNull();
      expect((await files(visitor).createSignedUploadUrl(place())).error).not.toBeNull();
      expect((await fetch(files(visitor).getPublicUrl(place()).data.publicUrl)).ok).toBe(false);
    });
  });
});
